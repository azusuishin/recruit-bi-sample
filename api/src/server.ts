import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp, type VerifyToken } from './app.js';
import { jsonDataSource } from './data.js';

// ローカルでは FIREBASE_AUTH_EMULATOR_HOST があればエミュレーターの証明を確かめる。
// Cloud Run上では、同じプロジェクトのFirebase Authenticationを接続用パスワードなしで使う。
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT });

const verify: VerifyToken = async (token) => {
  const t = await getAuth().verifyIdToken(token, true);
  return {
    uid: t.uid,
    email: t.email ?? '',
    role: typeof t.role === 'string' ? t.role : '',
    clientId: typeof t.clientId === 'string' ? t.clientId : undefined,
  };
};

const port = Number(process.env.PORT ?? 8080);
createApp({ verify, data: jsonDataSource() }).listen(port, () => {
  console.log(`API: http://localhost:${port}`);
});
