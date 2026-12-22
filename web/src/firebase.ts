import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, getAuth, GoogleAuthProvider, OAuthProvider, setPersistence } from 'firebase/auth';

const useEmulator = !import.meta.env.VITE_FIREBASE_API_KEY;

const app = initializeApp(
  useEmulator
    ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-recruit-bi' }
    : {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      },
);

export const auth = getAuth(app);
if (useEmulator) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

// 一度ログインしたら、ログアウトするまで同じブラウザではログイン状態を保つ（毎回の入力は不要）。
// 権限の取り消しや退職時は、管理側でログインを無効にすれば次の読み込みから見られなくなる。
setPersistence(auth, browserLocalPersistence).catch(() => undefined);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Microsoftの会社用アカウント（Microsoft 365・Entra ID）でのログイン。
// 個人用アカウントを通さないことは、Microsoft側のアプリの登録（対象：複数の組織のみ）で決まる。ここの tenant は画面の案内を合わせるため。
export const microsoftProvider = new OAuthProvider('microsoft.com');
microsoftProvider.setCustomParameters({ prompt: 'select_account', tenant: 'organizations' });
export const isDemo = useEmulator;
