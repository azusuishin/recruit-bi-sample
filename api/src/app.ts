import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRateLimiter, handleApi, handleUsers, memoryUserStore, type Permissions, resolveViewer, type UserStore, type VerifyToken, type Viewer } from './core.js';
import type { DataSource } from './data-core.js';

export type { Permissions, TokenInfo, UserStore, VerifyToken, Viewer } from './core.js';

export function loadPermissions(
  file = process.env.PERMISSIONS_FILE ?? path.resolve(process.cwd(), 'config/permissions.json'),
): Permissions {
  return JSON.parse(readFileSync(file, 'utf8')) as Permissions;
}

type Authed = Request & { viewer?: Viewer };

/** Cloud Run（Express）用の入り口。中身は core.ts と共通 */
export function createApp(opts: { verify: VerifyToken; data: DataSource; permissions?: Permissions; users?: UserStore }) {
  const perms = opts.permissions ?? loadPermissions();
  const users = opts.users ?? memoryUserStore();
  const limit = createRateLimiter(perms);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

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

  app.get('/api/*', (req: Authed, res: Response) => {
    const limited = limit(req.viewer!);
    if (limited) return res.status(limited.status).json(limited.body);
    const r = handleApi(req.viewer!, req.path.replace(/^\/api\//, ''), req.query as Record<string, unknown>, opts.data, perms);
    res.set('Cache-Control', 'no-store');
    res.status(r.status).json(r.body);
  });

  return app;
}
