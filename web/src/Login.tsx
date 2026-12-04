import { signInWithEmailAndPassword } from 'firebase/auth';
import { type FormEvent, useState } from 'react';
import { auth, isDemo } from './firebase';

const DEMO_USERS = [
  { email: 'tanaka@sample-a.test', label: 'A社 採用担当' },
  { email: 'sato@sample-a.test', label: 'A社 上長' },
  { email: 'suzuki@sample-b.test', label: 'B社 上長' },
  { email: 'admin@our-company.test', label: '自社担当' },
];

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch {
      setError('IDまたはパスワードが違います。続けて間違えると、しばらくログインできなくなります。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <h1>採用ダッシュボード</h1>
        <p className="muted">発行されたIDとパスワードでログインしてください。</p>
        <label htmlFor="email">ID（メールアドレス）</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="password">パスワード</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'ログイン中…' : 'ログイン'}
        </button>
        {isDemo && (
          <div className="demo">
            <p className="muted">試し用のID（パスワードはすべて password123）</p>
            <div className="demo-list">
              {DEMO_USERS.map((u) => (
                <button
                  type="button"
                  key={u.email}
                  onClick={() => {
                    setEmail(u.email);
                    setPassword('password123');
                  }}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </main>
  );
}
