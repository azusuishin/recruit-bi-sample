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
  /** パスワードで登録したが、メールの確認がまだ */
  unverified?: boolean;
}

/** ログインの証明そのものから分かること（権限はまだ決まっていない） */
export interface TokenInfo {
  uid: string;
  email: string;
  emailVerified: boolean;
  /** google.com／password など */
  provider: string;
  /** 以前の方式（Firebaseの権限の印）。あればこちらを優先する */
  claimRole?: string;
  claimClientId?: string;
}

export type VerifyToken = (token: string) => Promise<TokenInfo>;

/** 画面から追加した閲覧者・編集者（メールアドレスごと）。GitHubには入れず、実データと同じ置き場に保存する */
export interface UserEntry {
  email: string;
  role: string;
  clientId?: string;
  addedBy: string;
  addedAt: string;
}
export interface UserStore {
  list(): Promise<UserEntry[]>;
  save(list: UserEntry[]): Promise<void>;
}

/** 誰が見ているかを決める：①権限の印 ②画面で追加した一覧（メール確認済みのみ） ③自社ドメインのGoogleアカウント */
export async function resolveViewer(t: TokenInfo, store: UserStore, perms: Permissions): Promise<Viewer> {
  const base = { uid: t.uid, email: t.email };
  if (t.claimRole) return { ...base, role: t.claimRole, clientId: t.claimClientId };
  const email = t.email.toLowerCase();
  const entry = t.emailVerified ? (await store.list()).find((u) => u.email === email) : undefined;
  if (entry && perms.roles[entry.role]) return { ...base, role: entry.role, clientId: entry.clientId };
  const role = internalRole(perms, t.email, t.emailVerified, t.provider);
  if (!role && !t.emailVerified && t.provider === 'password') return { ...base, role: '', unverified: true };
  return { ...base, role };
}

/** メモリに持つ一覧（テスト・ローカル用） */
export function memoryUserStore(initial: UserEntry[] = []): UserStore {
  let list = [...initial];
  return { list: async () => list, save: async (l) => void (list = [...l]) };
}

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
    if (!role) return deny(viewer.unverified ? 'メールアドレスの確認が済んでいません。届いた確認メールのリンクを開いてから、もう一度ログインしてください' : '権限が設定されていません');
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
      body: {
        email: viewer.email,
        role: viewer.role,
        roleLabel: role.label,
        metrics: role.metrics,
        canSeeCost: role.canSeeCost,
        canManageUsers: !!role.canManageUsers,
        clients: list,
      },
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

const EMAIL = /^[^\s@]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/;

/**
 * 閲覧者・編集者の一覧と追加・削除（編集者だけ）。
 * GET users / POST users {email, role, clientId} / DELETE users?email=
 */
export async function handleUsers(
  viewer: Viewer,
  method: string,
  query: Record<string, unknown>,
  body: unknown,
  store: UserStore,
  data: DataSource,
  perms: Permissions,
): Promise<ApiResult> {
  const role = perms.roles[viewer.role];
  if (!role?.canManageUsers) return deny('閲覧者を管理する権限がありません');
  const list = await store.list();
  const roles = Object.entries(perms.roles).map(([key, r]) => ({ key, label: r.label, allClients: !!r.allClients }));
  const clients = Object.entries(data.clients()).map(([id, c]) => ({ id, name: c.name }));
  const view = (l: UserEntry[]) => ({ status: 200, body: { users: [...l].sort((a, b) => a.email.localeCompare(b.email)), roles, clients } });

  if (method === 'GET') return view(list);

  if (method === 'POST') {
    const b = (body ?? {}) as Record<string, unknown>;
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const r = typeof b.role === 'string' ? b.role : '';
    const clientId = typeof b.clientId === 'string' && b.clientId ? b.clientId : undefined;
    if (!EMAIL.test(email)) return deny('メールアドレスの形が正しくありません', 400);
    const rule = perms.roles[r];
    if (!rule) return deny('権限の指定が正しくありません', 400);
    if (!rule.allClients && (!clientId || !data.clients()[clientId])) return deny('会社を選んでください', 400);
    const entry: UserEntry = { email, role: r, ...(rule.allClients ? {} : { clientId }), addedBy: viewer.email, addedAt: new Date().toISOString() };
    const next = [...list.filter((u) => u.email !== email), entry];
    await store.save(next);
    console.log(JSON.stringify({ type: 'user_added', by: viewer.email, email, role: r, clientId }));
    return view(next);
  }

  if (method === 'DELETE') {
    const email = typeof query.email === 'string' ? query.email.toLowerCase() : '';
    if (email === viewer.email.toLowerCase()) return deny('自分自身は削除できません', 400);
    const next = list.filter((u) => u.email !== email);
    if (next.length === list.length) return deny('その閲覧者は見つかりません', 404);
    await store.save(next);
    console.log(JSON.stringify({ type: 'user_removed', by: viewer.email, email }));
    return view(next);
  }
  return deny('使えない操作です', 405);
}
