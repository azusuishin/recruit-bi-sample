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
  /** google.com／microsoft.com／password など */
  provider: string;
  /** 以前の方式（Firebaseの権限の印）。あればこちらを優先する */
  claimRole?: string;
  claimClientId?: string;
}

export type VerifyToken = (token: string) => Promise<TokenInfo>;

/**
 * 画面から追加した閲覧者・編集者。GitHubには入れず、実データと同じ置き場に保存する。
 * email が「@genetec.co.jp」のように @ で始まるものは、そのドメインのメールアドレス全員を表す（ドメインでの許可）。
 */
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

/**
 * 誰が見ているかを決める：①権限の印 ②画面で追加した一覧（メール確認済みのみ。メールアドレスが一致する人 → ドメインが一致する人の順） ③自社ドメインのGoogleアカウント
 * Microsoftでのログインは、Firebaseが「確認済み」の印を付けないことがある。Microsoftは、会社が持ち主と確認していない
 * ドメインのメールアドレスを渡さない（2023年6月以降に登録したアプリの標準）ので、Microsoftから届いたメールは確認済みとして扱う。
 * ただし自社担当（③）になれるのは、今まで通りGoogleアカウントだけ。
 */
export async function resolveViewer(t: TokenInfo, store: UserStore, perms: Permissions): Promise<Viewer> {
  const base = { uid: t.uid, email: t.email };
  if (t.claimRole) return { ...base, role: t.claimRole, clientId: t.claimClientId };
  const email = t.email.toLowerCase();
  const list = mailTrusted(t) ? await store.list() : [];
  const entry = list.find((u) => u.email === email) ?? list.find((u) => isDomainEntry(u.email) && email.endsWith(u.email));
  const role = internalRole(perms, t.email, t.emailVerified, t.provider);
  // 自社ドメインの人は、全案件を見られる（自社担当）。一覧で「編集者」にした人だけは編集者のまま。
  // 一覧で1社だけの権限が付いていても、自社ドメインの人は全案件の閲覧を優先する
  if (role && !(entry && perms.roles[entry.role]?.canManageUsers)) return { ...base, role };
  if (entry && perms.roles[entry.role]) return { ...base, role: entry.role, clientId: entry.clientId };
  if (!role && !t.emailVerified && t.provider === 'password') return { ...base, role: '', unverified: true };
  return { ...base, role };
}

/** メールアドレスを本人のものとして扱ってよいか */
export function mailTrusted(t: TokenInfo): boolean {
  return t.emailVerified || (t.provider === 'microsoft.com' && t.email.includes('@'));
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

/**
 * 自社ドメイン（permissions.json の internalDomains）のメールアドレスの人は、権限の印が無くても自社担当として扱う。
 * 自社担当は全案件の数字を見られるが、ユーザー管理などの編集はできない。
 * 本人のアドレスと確かめられたログインだけ：Googleアカウント（確認済み）、またはパスワード登録後に確認メールを開いた人。
 * Microsoftは、自社ドメインを自社の持ち物として登録していないため対象にしない（なりすまし対策）
 */
export function internalRole(perms: Permissions, email: string, emailVerified: boolean, provider: string): string {
  const domain = email.toLowerCase().split('@')[1] ?? '';
  return emailVerified && (provider === 'google.com' || provider === 'password') && (perms.internalDomains ?? []).includes(domain) ? 'admin' : '';
}

const EMAIL = /^[^\s@]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/;
const DOMAIN = /^@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})*\.[a-z]{2,}$/;

/** 「@genetec.co.jp」のような、ドメインでの許可の行か */
export function isDomainEntry(email: string): boolean {
  return email.startsWith('@');
}

/** 誰でも作れるメールのドメイン。ここをドメインで許可すると誰でも見られてしまうので、受け付けない */
const PUBLIC_MAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.co.jp', 'yahoo.com', 'ymail.ne.jp', 'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp',
  'live.jp', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'protonmail.com', 'proton.me', 'docomo.ne.jp',
  'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'nifty.com', 'biglobe.ne.jp', 'ocn.ne.jp', 'so-net.ne.jp',
]);

/** ドメインでの許可を受け付けてよいか。だめなら理由を返す */
export function checkDomain(domainWithAt: string, perms: Permissions): string | null {
  if (!DOMAIN.test(domainWithAt)) return 'ドメインの形が正しくありません（例：@genetec.co.jp）';
  const d = domainWithAt.slice(1);
  if (PUBLIC_MAIL_DOMAINS.has(d)) return '誰でも作れるメールのドメインは、ドメインでは許可できません';
  if ((perms.internalDomains ?? []).includes(d)) return '自社のドメインは、もともと自社担当として見られます';
  return null;
}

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
    const r = typeof b.role === 'string' ? b.role : '';
    const clientId = typeof b.clientId === 'string' && b.clientId ? b.clientId : undefined;
    const rule = perms.roles[r];
    if (!rule) return deny('権限の指定が正しくありません', 400);
    let email: string;
    if (typeof b.domain === 'string') {
      // ドメインでの許可：そのドメインのメールアドレス（確認済み）の人は全員、指定の会社を見られる
      const raw = b.domain.trim().toLowerCase();
      email = raw.startsWith('@') ? raw : `@${raw.replace(/^.*@/, '')}`;
      const problem = checkDomain(email, perms);
      if (problem) return deny(problem, 400);
      // 編集者（ユーザー管理ができる権限）はドメインでは付けられない。1人ずつ追加する
      if (rule.canManageUsers) return deny('編集者は、ドメインではなくメールアドレスで1人ずつ追加してください', 400);
      // 全社を見られる権限（自社担当）は、自社のドメインのためのもの。間違って顧客のドメインに付けると他社の数字が見えるので、画面の確認を通したときだけ受け付ける
      if (rule.allClients && b.confirmAllClients !== true) return deny('全社の数字が見える権限です。自社のドメインか確かめてから、確認にチェックを入れてください', 400);
    } else {
      email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
      if (!EMAIL.test(email)) return deny('メールアドレスの形が正しくありません', 400);
    }
    if (!rule.allClients && (!clientId || !data.clients()[clientId])) return deny('会社を選んでください', 400);
    const entry: UserEntry = { email, role: r, ...(rule.allClients ? {} : { clientId }), addedBy: viewer.email, addedAt: new Date().toISOString() };
    const next = [...list.filter((u) => u.email !== email), entry];
    await store.save(next);
    console.log(JSON.stringify({ type: isDomainEntry(email) ? 'domain_added' : 'user_added', by: viewer.email, email, role: r, clientId, ...(isDomainEntry(email) && rule.allClients ? { allClients: true } : {}) }));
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
