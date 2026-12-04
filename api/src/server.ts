import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp, loadPermissions, type VerifyToken } from './app.js';
import { jsonDataSource } from './data.js';

// ローカルでは FIREBASE_AUTH_EMULATOR_HOST があればエミュレーターの証明を確かめる。
// Cloud Run上では、同じプロジェクトのFirebase Authenticationを接続用パスワードなしで使う。
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT });

const permissions = loadPermissions();
const internalDomains = (permissions as { internalDomains?: string[] }).internalDomains ?? [];

const verify: VerifyToken = async (token) => {
  const t = await getAuth().verifyIdToken(token, true);
  const email = t.email ?? '';
  let role = typeof t.role === 'string' ? t.role : '';
  // 自社ドメインのGoogleアカウント（メール確認済み）は、権限の印が無くても自社担当として扱う
  const domain = email.split('@')[1] ?? '';
  if (!role && t.email_verified && t.firebase.sign_in_provider === 'google.com' && internalDomains.includes(domain)) {
    role = 'admin';
  }
  return { uid: t.uid, email, role, clientId: typeof t.clientId === 'string' ? t.clientId : undefined };
};

const port = Number(process.env.PORT ?? 8080);
createApp({ verify, data: jsonDataSource(), permissions }).listen(port, () => {
  console.log(`API: http://localhost:${port}`);
});
