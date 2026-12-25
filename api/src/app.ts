import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRateLimiter, handleApi, handleUsers, memoryUserStore, resolveClientId, type Permissions, resolveViewer, type UserStore, type VerifyToken, type Viewer } from './core.js';
import type { DataSource } from './data-core.js';
import { handleSettings, memorySettingsStore, type SettingsStore } from './settings.js';

export type { Permissions, TokenInfo, UserStore, VerifyToken, Viewer } from './core.js';

export function loadPermissions(
  file = process.env.PERMISSIONS_FILE ?? path.resolve(process.cwd(), 'config/permissions.json'),
): Permissions {
  return JSON.parse(readFileSync(file, 'utf8')) as Permissions;
}

type Authed = Request & { viewer?: Viewer };

/** Cloud Run（Express）用の入り口。中身は core.ts と共通 */
export function createApp(opts: { verify: VerifyToken; data: DataSource; permissions?: Permissions; users?: UserStore; settings?: SettingsStore }) {
  const perms = opts.permissions ?? loadPermissions();
  const users = opts.users ?? memoryUserStore();
  const settings = opts.settings ?? memorySettingsStore();
  const limit = createRateLimiter(perms);
  const app = express();
  app.disable('x-powered-by');
  // 予算の設定（媒体が多いとき）も入るよう、100kbまで
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ログインの確認：証明が本物で期限内か
  app.use('/api', async (req: Authed, res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'ログインが必要です' });
    try {
      req.viewer = await resolveViewer(await opts.verify(token), users, perms);
      next();
    } catch {
      res.status(401).json({ error: 'ログインの有効期限が切れています' });
    }
  });

  // 閲覧者・編集者の管理（編集者だけ）
  app.all('/api/users', async (req: Authed, res: Response) => {
    const r = await handleUsers(req.viewer!, req.method, req.query as Record<string, unknown>, req.body, users, opts.data, perms);
    res.set('Cache-Control', 'no-store');
    res.status(r.status).json(r.body);
  });

  // 会社の設定（目標・予算・選考フローの数え方）。読むのは閲覧できる人、変えるのは自社担当・編集者だけ
  app.all('/api/settings', async (req: Authed, res: Response) => {
    const viewer = req.viewer!;
    const role = perms.roles[viewer.role];
    const requested = typeof req.query.client === 'string' ? req.query.client : typeof req.body?.client === 'string' ? req.body.client : undefined;
    const clientId = resolveClientId(viewer, role, opts.data, requested);
    const r = await handleSettings(viewer, role, clientId, req.method, req.body, settings, opts.data);
    res.set('Cache-Control', 'no-store');
    res.status(r.status).json(r.body);
  });

  app.get('/api/*', async (req: Authed, res: Response) => {
    const limited = limit(req.viewer!);
    if (limited) return res.status(limited.status).json(limited.body);
    const all = await settings.all(Object.keys(opts.data.clients()));
    const r = handleApi(req.viewer!, req.path.replace(/^\/api\//, ''), req.query as Record<string, unknown>, opts.data, perms, all);
    res.set('Cache-Control', 'no-store');
    res.status(r.status).json(r.body);
  });

  return app;
}
