/**
 * APIの中身（どこで動かしても同じ）。Cloud Run（Express）とCloudflare Workersの両方から呼ぶ。
 * ここに「誰に・どの会社の・どの数字を返すか」の判断をまとめ、動かす場所ごとの差はログイン確認とデータの読み込みだけにする。
 */
import type { DataSource } from './data-core.js';
import { METRICS, type RoleRule } from './metrics.js';
import { applyFilters, parseFilters, SELECTION_METRICS } from './selection.js';

/** ログイン済みの証明（Firebase Authenticationのトークン）から分かる閲覧者の情報 */
export interface Viewer {
  uid: string;
  email: string;
  role: string;
  clientId?: string;
}

export type VerifyToken = (token: string) => Promise<Viewer>;

export interface Permissions {
  roles: Record<string, RoleRule>;
  minCellSize: number;
  rateLimit: { windowSeconds: number; maxRequests: number };
  internalDomains?: string[];
}

export interface ApiResult {
  status: number;
  body: unknown;
}

/** 回数制限：短時間に大量に取得させない（持ち出し対策） */
export function createRateLimiter(perms: Permissions) {
  const hits = new Map<string, number[]>();
  return (viewer: Viewer): ApiResult | null => {
    const now = Date.now();
    const windowMs = perms.rateLimit.windowSeconds * 1000;
    const list = (hits.get(viewer.uid) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= perms.rateLimit.maxRequests) {
      console.warn(JSON.stringify({ type: 'rate_limited', uid: viewer.uid, email: viewer.email }));
      return { status: 429, body: { error: '短時間のアクセスが多すぎます。しばらくしてからお試しください' } };
    }
    list.push(now);
    hits.set(viewer.uid, list);
    return null;
  };
}

const deny = (error: string, status = 403): ApiResult => ({ status, body: { error } });

/** ログイン確認と回数制限を通った後の処理。path は /api/ より後ろ（例：me、metrics/progress） */
export function handleApi(
  viewer: Viewer,
  path: string,
  query: Record<string, unknown>,
  data: DataSource,
  perms: Permissions,
): ApiResult {
  const role = perms.roles[viewer.role];
  const clients = data.clients();

  /** どの会社のデータを見せるかは、ブラウザの指定ではなく証明の中身で決める */
  function resolveClient(requested?: string): string | null {
    if (!role) return null;
    if (role.allClients) {
      const id = requested ?? Object.keys(clients)[0];
      return clients[id] ? id : null;
    }
    if (!viewer.clientId || !clients[viewer.clientId]) return null;
    // 自社担当以外が別の会社を指定してきても、証明に書かれた会社しか使わない
    if (requested && requested !== viewer.clientId) return null;
    return viewer.clientId;
  }

  if (path === 'me') {
    if (!role) return deny('権限が設定されていません');
    const ids = role.allClients ? Object.keys(clients) : viewer.clientId ? [viewer.clientId] : [];
    const list = ids
      .filter((id) => clients[id])
      .map((id) => {
        const info = clients[id];
        const dashboard = info.dashboard ?? 'monthly';
        const months = dashboard === 'monthly' ? Object.keys(data.client(id)?.months ?? {}).sort() : [];
        return { id, name: info.name, dashboard, cohortLabel: info.cohortLabel ?? '', months };
      });
    return {
      status: 200,
      body: { email: viewer.email, role: viewer.role, roleLabel: role.label, metrics: role.metrics, canSeeCost: role.canSeeCost, clients: list },
    };
  }

  const m = path.match(/^metrics\/([A-Za-z]+)$/);
  if (!m) return deny('見つかりません', 404);
  // 指標名だけを受け付け、グラフ1つ分の数字だけを返す
  const metric = m[1];
  if (!role || !role.metrics.includes(metric) || !(METRICS[metric] || SELECTION_METRICS[metric])) {
    return deny('この指標を見る権限がありません');
  }
  const clientId = resolveClient(typeof query.client === 'string' ? query.client : undefined);
  if (!clientId) return deny('この会社のデータを見る権限がありません');

  // 新卒の選考状況の画面：絞り込み条件を受け取り、グラフ1つ分の集計だけを返す
  const selection = data.selection(clientId);
  if (selection) {
    if (!SELECTION_METRICS[metric]) return deny('この指標を見る権限がありません');
    const filters = parseFilters(query);
    const minCellSize = role.allClients ? 0 : perms.minCellSize;
    console.log(JSON.stringify({ type: 'view', uid: viewer.uid, email: viewer.email, clientId, metric, filters }));
    return { status: 200, body: SELECTION_METRICS[metric]({ p: selection, rows: applyFilters(selection, filters), minCellSize }) };
  }
  if (!METRICS[metric]) return deny('この指標を見る権限がありません');
  const client = data.client(clientId)!;
  const month = typeof query.month === 'string' ? query.month : '';
  if (!client.months[month]) return deny('対象の月がありません', 400);

  // 閲覧の記録（誰が・いつ・どの会社の・何を見たか）
  console.log(JSON.stringify({ type: 'view', uid: viewer.uid, email: viewer.email, clientId, metric, month }));
  return { status: 200, body: METRICS[metric]({ client, info: clients[clientId], month, role, minCellSize: perms.minCellSize }) };
}

/** 自社ドメインのGoogleアカウント（メール確認済み）は、権限の印が無くても自社担当として扱う */
export function internalRole(perms: Permissions, email: string, emailVerified: boolean, provider: string): string {
  const domain = email.split('@')[1] ?? '';
  return emailVerified && provider === 'google.com' && (perms.internalDomains ?? []).includes(domain) ? 'admin' : '';
}
