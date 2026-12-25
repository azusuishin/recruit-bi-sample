import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Me } from './api';
import Dashboard from './Dashboard';
import { setViewerFavicon } from './favicon';
import { auth } from './firebase';
import NewgradDashboard from './clients/donuts-28/NewgradDashboard';
import Login from './Login';
import MidDashboard from './mid/MidDashboard';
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
  return <Screens me={me} />;
}

/**
 * 会社の画面の種類（新卒の選考状況／中途採用）ごとに画面を選ぶ。
 * 自社担当のように種類の違う会社を見られる人には、右下に切り替えを出す。
 */
function Screens({ me }: { me: Me }) {
  const kinds = [...new Set(me.clients.map((c) => c.dashboard))].filter((k) => k !== 'monthly');
  const [kind, setKind] = useState(() => kinds.find((k) => k === new URLSearchParams(window.location.search).get('screen')) ?? kinds[0]);
  const switcher =
    kinds.length > 1 ? (
      <label className="screen-switch">
        画面
        <select
          value={kind}
          onChange={(e) => {
            const k = e.target.value as typeof kind;
            setKind(k);
            window.history.replaceState(null, '', `?screen=${k}`);
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k === 'mid' ? '中途採用' : '新卒採用'}（{me.clients.filter((c) => c.dashboard === k).map((c) => c.name.replace(/株式会社|（サンプル）/g, '')).join('・')}）
            </option>
          ))}
        </select>
      </label>
    ) : null;
  if (kind === 'mid')
    return (
      <>
        <MidDashboard me={me} />
        {switcher}
      </>
    );
  if (kind === 'newgrad')
    return (
      <>
        <NewgradDashboard me={me} />
        {switcher}
      </>
    );
  if (kind === 'selection')
    return (
      <>
        <SelectionDashboard me={me} />
        {switcher}
      </>
    );
  return <Dashboard />;
}
