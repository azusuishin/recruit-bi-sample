import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp, loadPermissions, type VerifyToken } from './app.js';
import path from 'node:path';
import { memoryUserStore, type UserEntry, type UserStore } from './core.js';
import { jsonDataSource, onlyClient, reloadingDataSource } from './data.js';
import { type ClientSettings, memorySettingsStore, type SettingsStore } from './settings.js';
import { gcsCell, metadataToken, type VersionedCell } from './versioned.js';
import { fileCell } from './versioned-file.js';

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

const dir = process.env.PRIVATE_DATA_DIR;

// 画面から保存するもの（閲覧者の一覧・会社の設定）は、版の番号つきの入れ物で読み書きする（同時に保存しても消えない。api/src/versioned.ts）
// Cloud Run 版は PRIVATE_BUCKET（Cloud Storage の置き場の名前）があれば、置き場の版（世代）で確かめる。無ければ手元のファイルで確かめる
const bucket = process.env.PRIVATE_BUCKET;
const token = bucket ? metadataToken() : null;
function cellFor<T>(name: string, empty: T): VersionedCell<T> {
  if (bucket) return gcsCell<T>(bucket, name, empty, token!);
  return fileCell<T>(path.join(dir!, name), empty);
}
/** 表示用の読み出しは30秒だけ覚えておく。保存したら覚えた内容を捨てる */
function cachedRead<T>(cell: VersionedCell<T>): { read: () => Promise<T>; cell: VersionedCell<T> } {
  let cache: { at: number; value: T } | null = null;
  return {
    read: async () => {
      if (cache && Date.now() - cache.at < 30_000) return cache.value;
      const value = (await cell.read()).value;
      cache = { at: Date.now(), value };
      return value;
    },
    cell: {
      read: () => cell.read(),
      write: async (v, ifVersion) => {
        const ok = await cell.write(v, ifVersion);
        if (ok) cache = { at: Date.now(), value: v };
        return ok;
      },
    },
  };
}

// 画面から追加した閲覧者の一覧。実データと同じ置き場（GitHubに入らない）に保存する
const usersCell = dir || bucket ? cachedRead(cellFor<UserEntry[]>('users.json', [])) : null;
const users: UserStore = usersCell ? { list: usersCell.read, cell: () => usersCell.cell } : memoryUserStore();

// 画面から保存した会社の設定（目標・予算・選考フローの数え方・機能の範囲）。同じ置き場に settings-<会社ID>.json で保存する
const settingsCells = new Map<string, ReturnType<typeof cachedRead<ClientSettings | null>>>();
const settingsCell = (id: string) => {
  if (!settingsCells.has(id)) settingsCells.set(id, cachedRead(cellFor<ClientSettings | null>(`settings-${id}.json`, null)));
  return settingsCells.get(id)!;
};
const settings: SettingsStore =
  dir || bucket
    ? {
        all: async (ids) => Object.fromEntries((await Promise.all(ids.map(async (id) => [id, await settingsCell(id).read()] as const))).filter((x): x is [string, ClientSettings] => !!x[1])),
        cell: (id) => settingsCell(id).cell,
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
