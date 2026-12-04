import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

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
export const isDemo = useEmulator;
