import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp, loadPermissions, type VerifyToken } from './app.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { memoryUserStore, type UserEntry, type UserStore } from './core.js';
import { jsonDataSource, onlyClient, reloadingDataSource } from './data.js';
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

/**
 * 置き場（Cloud Run では Cloud Storage をフォルダとしてつないだもの）のJSONを読み書きする。
 * 読むたびに置き場へ取りに行くと遅いので30秒だけ覚えておき、書いたらすぐ差し替える。
 */
function jsonFile<T>(file: string, empty: T) {
  let cache: { at: number; value: T } | null = null;
  return {
    /** fresh なら覚えておいた値を使わない（保存の直前に読み直す） */
    read: (fresh = false): T => {
      if (!fresh && cache && Date.now() - cache.at < 30_000) return cache.value;
      const value = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : empty;
      cache = { at: Date.now(), value };
      return value;
    },
    write: (value: T) => {
      writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
      cache = { at: Date.now(), value };
    },
  };
}

const dir = process.env.PRIVATE_DATA_DIR;

// 画面から追加した閲覧者の一覧。実データと同じ置き場（GitHubに入らない）に保存する
const usersFile = dir ? jsonFile<UserEntry[]>(path.join(dir, 'users.json'), []) : null;
const users: UserStore = usersFile ? { list: async (fresh) => usersFile.read(fresh), save: async (l) => usersFile.write(l) } : memoryUserStore();

// 画面から保存した会社の設定（目標・予算・選考フローの数え方・機能の範囲）。同じ置き場に settings-<会社ID>.json で保存する
const settingsFiles = new Map<string, ReturnType<typeof jsonFile<ClientSettings | null>>>();
const settingsFile = (id: string) => {
  if (!settingsFiles.has(id)) settingsFiles.set(id, jsonFile<ClientSettings | null>(path.join(dir!, `settings-${id}.json`), null));
  return settingsFiles.get(id)!;
};
const settings: SettingsStore = dir
  ? {
      all: async (ids, fresh) => Object.fromEntries(ids.map((id) => [id, settingsFile(id).read(fresh)] as const).filter((x): x is [string, ClientSettings] => !!x[1])),
      save: async (id, s) => settingsFile(id).write(s),
    }
  : memorySettingsStore();

// データ：置き場のファイルが変わったら数分で読み直す。ONLY_CLIENT があれば、その1社だけを扱う（会社ごとの公開先）
const onlyClientId = process.env.ONLY_CLIENT;
const data = reloadingDataSource(() => {
  const ds = jsonDataSource();
  return onlyClientId ? onlyClient(ds, onlyClientId) : ds;
}, process.env.PRIVATE_DATA_DIR);
if (onlyClientId && !data.clients()[onlyClientId]) console.error(JSON.stringify({ type: 'only_client_missing', clientId: onlyClientId }));

const port = Number(process.env.PORT ?? 8080);
createApp({ verify, data, permissions, users, settings }).listen(port, () => {
  console.log(`API: http://localhost:${port}`);
});
