/**
 * Cloudflare Workers 用の入り口。
 * - /api/* … ログインの証明（Firebase）を確かめ、api/src/core.ts と同じ判断で数字を返す
 * - それ以外 … 画面（web/dist）を返す
 * 実データは KV（PRIVATE）から読み、無ければ架空のサンプルを使う。
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import formulaDonutsMid from '../../api/config/formulas/donuts-mid.json';
import formulaGenetec28 from '../../api/config/formulas/genetec-28.json';
import permissionsJson from '../../api/config/permissions.json';
import sampleClients from '../../api/data/sample/clients.json';
import sampleDonutsMid from '../../api/data/sample/donuts-mid.json';
import sampleGenetec28 from '../../api/data/sample/genetec-28.json';
import sampleA from '../../api/data/sample/sample-a.json';
import sampleB from '../../api/data/sample/sample-b.json';
import { createRateLimiter, handleApi, handleUsers, resolveClientId, type Permissions, resolveViewer, type TokenInfo, type UserEntry, type UserStore, type Viewer } from '../../api/src/core';
import { buildDataSource, type DataSource, yearPartKeys } from '../../api/src/data-core';
import { type ClientSettings, handleSettings, type SettingsStore } from '../../api/src/settings';
import type { MidFormula } from '../../api/src/midcareer';
import type { Formula } from '../../api/src/selection';
import type { VersionedCell } from '../../api/src/versioned';

interface Env {
  ASSETS: Fetcher;
  PRIVATE?: KVNamespace;
  FIREBASE_PROJECT_ID: string;
}

const perms = permissionsJson as unknown as Permissions;
const formulas: Record<string, Formula | MidFormula> = { 'genetec-28': formulaGenetec28 as unknown as Formula, 'donuts-mid': formulaDonutsMid as unknown as MidFormula };
const samples: Record<string, unknown> = { 'genetec-28': sampleGenetec28, 'donuts-mid': sampleDonutsMid, 'sample-a': sampleA, 'sample-b': sampleB };
const limit = createRateLimiter(perms);

// Firebaseの証明の検証用の公開鍵（Googleが公開しているもの）
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

async function verify(token: string, projectId: string): Promise<TokenInfo> {
  const { payload: t } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
  });
  const fb = (t.firebase ?? {}) as { sign_in_provider?: string };
  return {
    uid: String(t.sub),
    email: typeof t.email === 'string' ? t.email : '',
    emailVerified: t.email_verified === true,
    provider: fb.sign_in_provider ?? '',
    claimRole: typeof t.role === 'string' && t.role ? t.role : undefined,
    claimClientId: typeof t.clientId === 'string' ? t.clientId : undefined,
  };
}

/**
 * KV のファイルを、版の番号つきの入れ物として扱う。版の番号は KV の「メタデータ」に入れる（中身の形は変えない）。
 * KV には「版が同じなら書く」が無いので、書く直前に読み直して確かめる。ほぼ同時（1秒以内）の保存はすり抜けることがある（api/src/versioned.ts）
 */
function kvCell<T>(env: Env, key: string, empty: T, onWrite: (v: T) => void): VersionedCell<T> {
  const read = async () => {
    if (!env.PRIVATE) return { value: empty, version: '0' };
    const r = await env.PRIVATE.getWithMetadata<T, { rev?: number }>(key, { type: 'json', cacheTtl: 60 });
    if (r.value === null) return { value: empty, version: '0' };
    return { value: r.value as T, version: String(r.metadata?.rev ?? 1) };
  };
  return {
    read,
    async write(value, ifVersion) {
      if (!env.PRIVATE) throw new Error('保存先がありません');
      if ((await read()).version !== ifVersion) return false;
      await env.PRIVATE.put(key, JSON.stringify(value), { metadata: { rev: Number(ifVersion) + 1 } });
      onWrite(value);
      return true;
    },
  };
}

/** 画面から追加した閲覧者・編集者の一覧（KV の users.json）。同じ入り口の中では30秒だけ覚えておく */
let usersCache: { at: number; list: UserEntry[] } | null = null;
function kvUserStore(env: Env): UserStore {
  const cell = kvCell<UserEntry[]>(env, 'users.json', [], (list) => (usersCache = { at: Date.now(), list }));
  return {
    async list() {
      if (usersCache && Date.now() - usersCache.at < 30_000) return usersCache.list;
      const list = ((env.PRIVATE ? await env.PRIVATE.get('users.json', 'json') : null) ?? []) as UserEntry[];
      usersCache = { at: Date.now(), list };
      return list;
    },
    cell: () => cell,
  };
}

/** 画面から保存した会社の設定（KV の settings-<会社ID>.json）。同じ入り口の中では30秒だけ覚えておき、保存したらすぐ差し替える */
const settingsCache = new Map<string, { at: number; value: ClientSettings | null }>();
function kvSettingsStore(env: Env): SettingsStore {
  return {
    async all(ids) {
      const out: Record<string, ClientSettings> = {};
      for (const id of ids) {
        let c = settingsCache.get(id);
        if (!c || Date.now() - c.at > 30_000) {
          c = { at: Date.now(), value: env.PRIVATE ? ((await env.PRIVATE.get(`settings-${id}.json`, 'json')) as ClientSettings | null) : null };
          settingsCache.set(id, c);
        }
        if (c.value) out[id] = c.value;
      }
      return out;
    },
    cell: (id) => kvCell<ClientSettings | null>(env, `settings-${id}.json`, null, (value) => settingsCache.set(id, { at: Date.now(), value })),
  };
}

// 実データは数分ごとに読み直す（取り込み後、しばらくすると画面に反映される）
let cached: { at: number; data: DataSource } | null = null;
async function loadData(env: Env): Promise<DataSource> {
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.data;
  const privateClients = env.PRIVATE ? await env.PRIVATE.get('clients.json', 'json') : null;
  const raw = (privateClients ?? sampleClients) as Record<string, unknown>;
  const files: Record<string, unknown> = {};
  const parts: Record<string, unknown> = {};
  for (const id of Object.keys(raw).filter((k) => !k.startsWith('_'))) {
    files[id] = (env.PRIVATE ? await env.PRIVATE.get(`${id}.json`, 'json') : null) ?? samples[id];
    // 年度ごとに分けて置いている会社（案A）は、目次にある年度のファイルも読む
    for (const key of yearPartKeys(id, files[id])) parts[key] = env.PRIVATE ? await env.PRIVATE.get(key, 'json') : null;
  }
  const data = buildDataSource(raw, (id) => files[id], (name) => formulas[name], (key) => parts[key] ?? undefined);
  cached = { at: Date.now(), data };
  return data;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** URLの絞り込み条件を、同じ名前が複数あれば配列にして渡す（Express と同じ形） */
function toQuery(params: URLSearchParams): Record<string, unknown> {
  const q: Record<string, string | string[]> = {};
  for (const [k, v] of params) {
    const cur = q[k];
    q[k] = cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v];
  }
  return q;
}

const SECURITY_HEADERS: Record<string, string> = {
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/health') return json(200, { ok: true });
      const isUsers = url.pathname === '/api/users';
      const isSettings = url.pathname === '/api/settings';
      const canWrite = (isUsers && (req.method === 'POST' || req.method === 'DELETE')) || (isSettings && req.method === 'POST');
      if (req.method !== 'GET' && !canWrite) return json(405, { error: '使えない操作です' });
      const auth = req.headers.get('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!token) return json(401, { error: 'ログインが必要です' });
      const users = kvUserStore(env);
      let viewer: Viewer;
      try {
        viewer = await resolveViewer(await verify(token, env.FIREBASE_PROJECT_ID), users, perms);
      } catch {
        return json(401, { error: 'ログインの有効期限が切れています' });
      }
      const limited = limit(viewer);
      if (limited) return json(limited.status, limited.body);
      if (isUsers || isSettings) {
        let body: unknown = null;
        if (req.method === 'POST') {
          const text = await req.text();
          if (text.length > (isSettings ? 100_000 : 10_000)) return json(413, { error: '内容が大きすぎます' });
          try {
            body = JSON.parse(text);
          } catch {
            return json(400, { error: '内容が読み取れません' });
          }
        }
        const data = await loadData(env);
        if (isSettings) {
          const role = perms.roles[viewer.role];
          const b = (body ?? {}) as { client?: unknown };
          const requested = url.searchParams.get('client') ?? (typeof b.client === 'string' ? b.client : undefined);
          const s = await handleSettings(viewer, role, resolveClientId(viewer, role, data, requested), req.method, body, kvSettingsStore(env), data);
          return json(s.status, s.body);
        }
        const u = await handleUsers(viewer, req.method, toQuery(url.searchParams), body, users, data, perms);
        return json(u.status, u.body);
      }
      const data = await loadData(env);
      // 設定は、見ている会社の分だけ読む（会社の指定が無ければ、その人の会社か一覧の最初の会社）
      const role = perms.roles[viewer.role];
      // /me は見られる会社すべての機能の範囲を返すので、全社分の設定を読む
      const isMe = url.pathname === '/api/me';
      const target = resolveClientId(viewer, role, data, url.searchParams.get('client') ?? undefined);
      const ids = isMe ? (role?.allClients ? Object.keys(data.clients()) : viewer.clientId ? [viewer.clientId] : []) : target ? [target] : [];
      const settings = await kvSettingsStore(env).all(ids);
      const r = handleApi(viewer, url.pathname.slice('/api/'.length), toQuery(url.searchParams), data, perms, settings);
      return json(r.status, r.body);
    }

    // 画面。見つからないパスは index.html を返す（画面側で切り替える）
    let res = await env.ASSETS.fetch(req);
    if (res.status === 404) res = await env.ASSETS.fetch(new Request(new URL('/', url), req));
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  },
};
