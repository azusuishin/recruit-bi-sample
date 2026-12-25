import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { type FormEvent, useState } from 'react';
import { auth, googleProvider, isDemo, microsoftProvider } from './firebase';

const DEMO_USERS = [
  { email: 'tanaka@sample-a.test', label: 'A社 採用担当' },
  { email: 'sato@sample-a.test', label: 'A社 上長' },
  { email: 'suzuki@sample-b.test', label: 'B社 上長' },
  { email: 'admin@our-company.test', label: '自社担当' },
  { email: 'editor@our-company.test', label: '編集者' },
  { email: 'hr@genetec.test', label: 'ゼネテック様 上長' },
  { email: 'hr@donuts.test', label: 'DONUTS様 上長' },
  { email: 'staff@donuts.test', label: 'DONUTS様 採用担当' },
];

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [notice, setNotice] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'signup') {
        // 招待されたメールアドレスで、初回だけパスワードを決める。確認メールのリンクを開くまで数字は見られない
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(cred.user);
        await signOut(auth);
        setNotice('確認メールを送りました。メールのリンクを開いてから、ログインしてください。');
        setMode('login');
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (mode === 'signup') {
        setError(
          code.includes('email-already-in-use')
            ? 'このメールアドレスは登録済みです。ログインしてください。'
            : code.includes('weak-password')
              ? 'パスワードは8文字以上にしてください。'
              : '登録できませんでした。メールアドレスを確かめてください。',
        );
      } else {
        setError('IDまたはパスワードが違います。続けて間違えると、しばらくログインできなくなります。');
      }
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setError('');
    if (!email) return setError('メールアドレスを入れてから押してください。');
    try {
      await sendPasswordResetEmail(auth, email);
    } catch {
      /* 登録の有無は知らせない */
    }
    setNotice('登録されていれば、パスワード再設定のメールが届きます。');
  }

  async function google() {
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (!code.includes('popup-closed') && !code.includes('cancelled-popup')) setError('Googleでのログインに失敗しました。もう一度お試しください。');
    }
  }

  async function microsoft() {
    setError('');
    try {
      await signInWithPopup(auth, microsoftProvider);
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code.includes('popup-closed') || code.includes('cancelled-popup')) return;
      setError(
        code.includes('account-exists-with-different-credential')
          ? 'このメールアドレスは、別の方法（Googleまたはパスワード）で登録済みです。前回と同じ方法でログインしてください。'
          : code.includes('operation-not-allowed')
            ? 'Microsoftでのログインは、まだ準備中です。Googleかメールアドレスでログインしてください。'
            : 'Microsoftでのログインに失敗しました。「管理者の承認が必要」と表示された場合は、会社のIT担当の方にこのアプリの利用を一度承認してもらってください。',
      );
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <h1>採用分析</h1>
        <p className="muted">一度ログインすると、ログアウトするまでこのブラウザでは入力なしで開けます。</p>
        <button type="button" className="google" onClick={google}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z" />
            <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z" />
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
          </svg>
          Googleアカウントでログイン
        </button>
        <button type="button" className="google microsoft" onClick={microsoft}>
          <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
            <rect x="1" y="1" width="9" height="9" fill="#F25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
            <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
            <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
          </svg>
          Microsoftアカウントでログイン
        </button>
        <div className="or"><span>{mode === 'signup' ? '招待されたメールアドレスでパスワードを設定' : 'またはメールアドレスで'}</span></div>
        <label htmlFor="email">メールアドレス</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="password">パスワード</label>
        <input id="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? '処理中…' : mode === 'signup' ? 'パスワードを設定する' : 'ログイン'}
        </button>
        <div className="login-links">
          {mode === 'login' ? (
            <>
              <button type="button" className="link" onClick={() => { setMode('signup'); setError(''); setNotice(''); }}>
                初めての方（パスワードを設定）
              </button>
              <button type="button" className="link" onClick={reset}>
                パスワードを忘れた
              </button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => { setMode('login'); setError(''); }}>
              ログインに戻る
            </button>
          )}
        </div>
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
