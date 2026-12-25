import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Me } from './api';
import Dashboard from './Dashboard';
import { setViewerFavicon } from './favicon';
import { auth } from './firebase';
import Login from './Login';
import SelectionDashboard from './selection/SelectionDashboard';

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  if (user === undefined) return <div className="loading">読み込み中…</div>;
  return user ? <Home key={user.uid} /> : <Login />;
}

/** ログイン後：見られる会社の種類に合わせて画面を選ぶ */
function Home() {
  const [me, setMe] = useState<Me>();
  const [error, setError] = useState('');
  useEffect(() => {
    api<Me>('/api/me')
      .then((m) => {
        setMe(m);
        // 1社だけを見る人は、その会社のアイコンをタブに出す（URLで会社が決まっていないとき）
        if (m.clients.length === 1) setViewerFavicon(m.clients[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <div className="loading">
        <p>{error}</p>
        <p className="small">
          {auth.currentUser?.email} でログインしています。閲覧できるよう設定を依頼してください。{' '}
          <button className="link" onClick={() => signOut(auth)}>
            別のアカウントでログイン
          </button>
        </p>
      </div>
    );
  if (!me) return <div className="loading">読み込み中…</div>;
  if (me.clients.some((c) => c.dashboard === 'selection')) return <SelectionDashboard me={me} />;
  return <Dashboard />;
}
