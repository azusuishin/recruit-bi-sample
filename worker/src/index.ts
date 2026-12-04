/**
 * Cloudflare Workers 用の入り口。
 * - /api/* … ログインの証明（Firebase）を確かめ、api/src/core.ts と同じ判断で数字を返す
 * - それ以外 … 画面（web/dist）を返す
 * 実データは KV（PRIVATE）から読み、無ければ架空のサンプルを使う。
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import formulaGenetec28 from '../../api/config/formulas/genetec-28.json';
import permissionsJson from '../../api/config/permissions.json';
import sampleClients from '../../api/data/sample/clients.json';
import sampleGenetec28 from '../../api/data/sample/genetec-28.json';
import sampleA from '../../api/data/sample/sample-a.json';
import sampleB from '../../api/data/sample/sample-b.json';
import { createRateLimiter, handleApi, internalRole, type Permissions, type Viewer } from '../../api/src/core';
import { buildDataSource, type DataSource } from '../../api/src/data-core';
import type { Formula } from '../../api/src/selection';

interface Env {
  ASSETS: Fetcher;
  PRIVATE?: KVNamespace;
  FIREBASE_PROJECT_ID: string;
}

const perms = permissionsJson as unknown as Permissions;
const formulas: Record<string, Formula> = { 'genetec-28': formulaGenetec28 as unknown as Formula };
const samples: Record<string, unknown> = { 'genetec-28': sampleGenetec28, 'sample-a': sampleA, 'sample-b': sampleB };
const limit = createRateLimiter(perms);

// Firebaseの証明の検証用の公開鍵（Googleが公開しているもの）
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

async function verify(token: string, projectId: string): Promise<Viewer> {
  const { payload: t } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
  });
  const email = typeof t.email === 'string' ? t.email : '';
  const fb = (t.firebase ?? {}) as { sign_in_provider?: string };
  const claimRole = typeof t.role === 'string' ? t.role : '';
  return {
    uid: String(t.sub),
    email,
    role: claimRole || internalRole(perms, email, t.email_verified === true, fb.sign_in_provider ?? ''),
    clientId: typeof t.clientId === 'string' ? t.clientId : undefined,
  };
}

// 実データは数分ごとに読み直す（取り込み後、しばらくすると画面に反映される）
let cached: { at: number; data: DataSource } | null = null;
async function loadData(env: Env): Promise<DataSource> {
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.data;
  const privateClients = env.PRIVATE ? await env.PRIVATE.get('clients.json', 'json') : null;
  const raw = (privateClients ?? sampleClients) as Record<string, unknown>;
  const files: Record<string, unknown> = {};
  for (const id of Object.keys(raw).filter((k) => !k.startsWith('_'))) {
    files[id] = (env.PRIVATE ? await env.PRIVATE.get(`${id}.json`, 'json') : null) ?? samples[id];
  }
  const data = buildDataSource(raw, (id) => files[id], (name) => formulas[name]);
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
      if (req.method !== 'GET') return json(405, { error: '使えない操作です' });
      if (url.pathname === '/api/health') return json(200, { ok: true });
      const auth = req.headers.get('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!token) return json(401, { error: 'ログインが必要です' });
      let viewer: Viewer;
      try {
        viewer = await verify(token, env.FIREBASE_PROJECT_ID);
      } catch {
        return json(401, { error: 'ログインの有効期限が切れています' });
      }
      const limited = limit(viewer);
      if (limited) return json(limited.status, limited.body);
      const r = handleApi(viewer, url.pathname.slice('/api/'.length), toQuery(url.searchParams), await loadData(env), perms);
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
