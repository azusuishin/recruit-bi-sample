import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DataSource } from './data.js';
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

interface Permissions {
  roles: Record<string, RoleRule>;
  minCellSize: number;
  rateLimit: { windowSeconds: number; maxRequests: number };
}

export function loadPermissions(
  file = process.env.PERMISSIONS_FILE ?? path.resolve(process.cwd(), 'config/permissions.json'),
): Permissions {
  return JSON.parse(readFileSync(file, 'utf8')) as Permissions;
}

type Authed = Request & { viewer?: Viewer };

export function createApp(opts: { verify: VerifyToken; data: DataSource; permissions?: Permissions }) {
  const perms = opts.permissions ?? loadPermissions();
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. ログインの確認：証明が本物で期限内か
  app.use('/api', async (req: Authed, res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'ログインが必要です' });
    try {
      req.viewer = await opts.verify(token);
      next();
    } catch {
      res.status(401).json({ error: 'ログインの有効期限が切れています' });
    }
  });

  // 2. 回数制限：短時間に大量に取得させない（持ち出し対策）
  const hits = new Map<string, number[]>();
  app.use('/api', (req: Authed, res: Response, next: NextFunction) => {
    const now = Date.now();
    const windowMs = perms.rateLimit.windowSeconds * 1000;
    const list = (hits.get(req.viewer!.uid) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= perms.rateLimit.maxRequests) {
      console.warn(JSON.stringify({ type: 'rate_limited', uid: req.viewer!.uid, email: req.viewer!.email }));
      return res.status(429).json({ error: '短時間のアクセスが多すぎます。しばらくしてからお試しください' });
    }
    list.push(now);
    hits.set(req.viewer!.uid, list);
    next();
  });

  /** どの会社のデータを見せるかは、ブラウザの指定ではなく証明の中身で決める */
  function resolveClient(viewer: Viewer, requested?: string): string | null {
    const role = perms.roles[viewer.role];
    if (!role) return null;
    if (role.allClients) {
      const id = requested ?? Object.keys(opts.data.clients())[0];
      return opts.data.clients()[id] ? id : null;
    }
    if (!viewer.clientId || !opts.data.clients()[viewer.clientId]) return null;
    // 自社担当以外が別の会社を指定してきても、証明に書かれた会社しか使わない
    if (requested && requested !== viewer.clientId) return null;
    return viewer.clientId;
  }

  app.get('/api/me', (req: Authed, res: Response) => {
    const v = req.viewer!;
    const role = perms.roles[v.role];
    if (!role) return res.status(403).json({ error: '権限が設定されていません' });
    const clientIds = role.allClients ? Object.keys(opts.data.clients()) : v.clientId ? [v.clientId] : [];
    const clients = clientIds
      .filter((id) => opts.data.clients()[id])
      .map((id) => {
        const info = opts.data.clients()[id];
        const dashboard = info.dashboard ?? 'monthly';
        const months = dashboard === 'monthly' ? Object.keys(opts.data.client(id)!.months).sort() : [];
        return { id, name: info.name, dashboard, cohortLabel: info.cohortLabel ?? '', months };
      });
    res.json({ email: v.email, role: v.role, roleLabel: role.label, metrics: role.metrics, canSeeCost: role.canSeeCost, clients });
  });

  // 3. 指標名だけを受け付け、グラフ1つ分の数字だけを返す
  app.get('/api/metrics/:metric', (req: Authed, res: Response) => {
    const v = req.viewer!;
    const role = perms.roles[v.role];
    const metric = req.params.metric;
    if (!role || !role.metrics.includes(metric) || !(METRICS[metric] || SELECTION_METRICS[metric])) {
      return res.status(403).json({ error: 'この指標を見る権限がありません' });
    }
    const clientId = resolveClient(v, typeof req.query.client === 'string' ? req.query.client : undefined);
    if (!clientId) return res.status(403).json({ error: 'この会社のデータを見る権限がありません' });
    res.set('Cache-Control', 'no-store');

    // 新卒の選考状況の画面：絞り込み条件を受け取り、グラフ1つ分の集計だけを返す
    const selection = opts.data.selection(clientId);
    if (selection) {
      if (!SELECTION_METRICS[metric]) return res.status(403).json({ error: 'この指標を見る権限がありません' });
      const filters = parseFilters(req.query as Record<string, unknown>);
      const minCellSize = role.allClients ? 0 : perms.minCellSize;
      console.log(JSON.stringify({ type: 'view', uid: v.uid, email: v.email, clientId, metric, filters }));
      return res.json(SELECTION_METRICS[metric]({ p: selection, rows: applyFilters(selection, filters), minCellSize }));
    }
    if (!METRICS[metric]) return res.status(403).json({ error: 'この指標を見る権限がありません' });
    const client = opts.data.client(clientId)!;
    const month = typeof req.query.month === 'string' ? req.query.month : '';
    if (!client.months[month]) return res.status(400).json({ error: '対象の月がありません' });

    // 4. 閲覧の記録（誰が・いつ・どの会社の・何を見たか）
    console.log(JSON.stringify({ type: 'view', uid: v.uid, email: v.email, clientId, metric, month }));
    res.json(
      METRICS[metric]({ client, info: opts.data.clients()[clientId], month, role, minCellSize: perms.minCellSize }),
    );
  });

  return app;
}
