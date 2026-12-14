import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp, loadPermissions, type VerifyToken } from './app.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { memoryUserStore, type UserEntry, type UserStore } from './core.js';
import { jsonDataSource } from './data.js';
import { type ClientSettings, memorySettingsStore, type SettingsStore } from './settings.js';

// ローカルでは FIREBASE_AUTH_EMULATOR_HOST があればエミュレーターの証明を確かめる。
// Cloud Run上では、同じプロジェクトのFirebase Authenticationを接続用パスワードなしで使う。
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT });

const permissions = loadPermissions();

const verify: VerifyToken = async (token) => {
  const t = await getAuth().verifyIdToken(token, true);
  return {
    uid: t.uid,
    email: t.email ?? '',
    emailVerified: !!t.email_verified,
    provider: t.firebase.sign_in_provider,
    claimRole: typeof t.role === 'string' && t.role ? t.role : undefined,
    claimClientId: typeof t.clientId === 'string' ? t.clientId : undefined,
  };
};

// 画面から追加した閲覧者の一覧。実データと同じ置き場（GitHubに入らない）に保存する
const usersFile = process.env.PRIVATE_DATA_DIR ? path.join(process.env.PRIVATE_DATA_DIR, 'users.json') : '';
const users: UserStore = usersFile
  ? {
      list: async () => (existsSync(usersFile) ? (JSON.parse(readFileSync(usersFile, 'utf8')) as UserEntry[]) : []),
      save: async (l) => writeFileSync(usersFile, JSON.stringify(l, null, 2) + '\n'),
    }
  : memoryUserStore();

// 画面から保存した会社の設定（目標・予算・選考フローの数え方）。同じ置き場に settings-<会社ID>.json で保存する
const dir = process.env.PRIVATE_DATA_DIR;
const settings: SettingsStore = dir
  ? {
      all: async (ids) =>
        Object.fromEntries(
          ids
            .map((id) => [id, path.join(dir, `settings-${id}.json`)] as const)
            .filter(([, f]) => existsSync(f))
            .map(([id, f]) => [id, JSON.parse(readFileSync(f, 'utf8')) as ClientSettings]),
        ),
      save: async (id, s) => writeFileSync(path.join(dir, `settings-${id}.json`), JSON.stringify(s, null, 2) + '\n'),
    }
  : memorySettingsStore();

const port = Number(process.env.PORT ?? 8080);
createApp({ verify, data: jsonDataSource(), permissions, users, settings }).listen(port, () => {
  console.log(`API: http://localhost:${port}`);
});
