/**
 * 閲覧者に「会社」と「権限」の印を付ける（IDの発行・Googleログインの利用者の許可に使う）。
 * 社外の方は、メール/パスワードのIDを作るか、一度Googleでログインしてもらってから実行する。
 *   npm run set-viewer --workspace api -- --email someone@example.com --role manager --client genetec-28
 *   （パスワードのIDを新しく作るときは --create を付ける。初期パスワードは画面に表示する）
 */
import { randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { loadPermissions } from '../src/app.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce<[string, string][]>((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true')]);
    return acc;
  }, []),
);
const roles = loadPermissions().roles;
if (!args.email || !roles[args.role]) {
  console.error(`--email と --role（${Object.keys(roles).join(' / ')}）を指定してください`);
  process.exit(1);
}
if (args.role !== 'admin' && !args.client) {
  console.error('自社担当以外は --client（会社ID）が必要です');
  process.exit(1);
}
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT });
const auth = getAuth();

let uid: string;
try {
  uid = (await auth.getUserByEmail(args.email)).uid;
} catch {
  if (!args.create) {
    console.error('このメールアドレスのIDがありません。新しく作るときは --create を付けてください');
    process.exit(1);
  }
  const password = randomBytes(9).toString('base64url');
  uid = (await auth.createUser({ email: args.email, password })).uid;
  console.log(`IDを作成しました。初期パスワード: ${password}（本人に別の手段で伝えてください）`);
}
await auth.setCustomUserClaims(uid, { role: args.role, ...(args.client ? { clientId: args.client } : {}) });
// 次回の画面読み込みから新しい権限で表示される
await auth.revokeRefreshTokens(uid);
console.log(`設定しました: ${args.email} → ${roles[args.role].label}${args.client ? `（${args.client}）` : ''}`);
