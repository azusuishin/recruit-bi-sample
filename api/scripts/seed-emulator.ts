/**
 * ローカルのFirebaseエミュレーターに、試し用のIDを作る（本番では使わない）。
 * 本番では、自社の管理画面からIDを発行し、同じように会社と権限の印を付ける。
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('エミュレーター以外では実行しないでください');
}
initializeApp({ projectId: 'demo-recruit-bi' });
const auth = getAuth();

const users = [
  { email: 'tanaka@sample-a.test', role: 'staff', clientId: 'sample-a', name: '田中（A社・採用担当）' },
  { email: 'sato@sample-a.test', role: 'manager', clientId: 'sample-a', name: '佐藤（A社・上長）' },
  { email: 'suzuki@sample-b.test', role: 'manager', clientId: 'sample-b', name: '鈴木（B社・上長）' },
  { email: 'admin@our-company.test', role: 'admin', clientId: undefined, name: '自社担当' },
  { email: 'editor@our-company.test', role: 'editor', clientId: undefined, name: '編集者' },
  { email: 'hr@donuts.test', role: 'manager', clientId: 'donuts-mid', name: 'DONUTS様（上長・架空）' },
  { email: 'staff@donuts.test', role: 'staff', clientId: 'donuts-mid', name: 'DONUTS様（採用担当・架空）' },
  { email: 'hr@donuts-new.test', role: 'staff', clientId: 'donuts-28', name: 'DONUTS様 新卒（採用担当・架空）' },
  { email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28', name: 'ゼネテック様（上長・架空）' },
];

for (const u of users) {
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(u.email)).uid;
  } catch {
    uid = (await auth.createUser({ email: u.email, password: 'password123', displayName: u.name })).uid;
  }
  await auth.setCustomUserClaims(uid, { role: u.role, ...(u.clientId ? { clientId: u.clientId } : {}) });
  console.log(`作成: ${u.email} / password123 （${u.name}）`);
}
