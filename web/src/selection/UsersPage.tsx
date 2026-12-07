import { type FormEvent, useEffect, useState } from 'react';
import { api, apiSend } from '../api';

interface UserEntry {
  email: string;
  role: string;
  clientId?: string;
  addedBy: string;
  addedAt: string;
}
interface UsersResponse {
  users: UserEntry[];
  roles: { key: string; label: string; allClients: boolean }[];
  clients: { id: string; name: string }[];
}

// 画面で選べる権限の並び（上ほど広い）
const ROLE_ORDER = ['editor', 'admin', 'manager', 'staff'];
const ROLE_NOTE: Record<string, string> = {
  editor: '自社：全社を閲覧＋ユーザー管理',
  admin: '自社：全社を閲覧',
  manager: '顧客：自社の数字（面接官別も）',
  staff: '顧客：自社の数字（面接官別なし）',
};

/** ユーザー管理：閲覧者・編集者の追加と削除（編集者だけが開ける） */
export default function UsersPage({ myEmail }: { myEmail: string }) {
  const [data, setData] = useState<UsersResponse>();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('manager');
  const [clientId, setClientId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    api<UsersResponse>('/api/users')
      .then((d) => {
        setData(d);
        setClientId(d.clients[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const roles = data ? ROLE_ORDER.map((k) => data.roles.find((r) => r.key === k)).filter((r): r is UsersResponse['roles'][number] => !!r) : [];
  const roleOf = (k: string) => data?.roles.find((r) => r.key === k);
  const needsClient = !roleOf(role)?.allClients;
  const clientName = (id?: string) => (id ? (data?.clients.find((c) => c.id === id)?.name ?? id) : '全社');

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setDone('');
    try {
      const d = await apiSend<UsersResponse>('POST', '/api/users', { email, role, clientId: needsClient ? clientId : undefined });
      setData(d);
      setDone(`${email} を追加しました`);
      setEmail('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(target: string) {
    setBusy(true);
    setError('');
    setDone('');
    try {
      setData(await apiSend<UsersResponse>('DELETE', `/api/users?email=${encodeURIComponent(target)}`));
      setDone(`${target} を削除しました`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setConfirm('');
    }
  }

  return (
    <div className="users">
      <section className="card users-add">
        <h2 className="users-h">ユーザーを追加</h2>
        <form onSubmit={add} className="users-form">
          <label className="uf">
            <span>メールアドレス</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.co.jp" />
          </label>
          <label className="uf">
            <span>権限</span>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}（{ROLE_NOTE[r.key] ?? ''}）
                </option>
              ))}
            </select>
          </label>
          <label className="uf">
            <span>会社</span>
            <select value={needsClient ? clientId : ''} disabled={!needsClient} onChange={(e) => setClientId(e.target.value)}>
              {!needsClient && <option value="">全社</option>}
              {needsClient &&
                data?.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <button className="primary uf-btn" type="submit" disabled={busy || !data}>
            追加
          </button>
        </form>
        <p className="users-help">
          追加した人は、Googleアカウントでログインするか、ログイン画面の「初めての方（パスワードを設定）」から同じメールアドレスでパスワードを決めて使います。
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="notice" role="status">
            {done}
          </p>
        )}
      </section>

      <section className="card flush">
        <div className="tbl-wrap">
          <table className="dt roomy users-table">
            <thead>
              <tr>
                <th>メールアドレス</th>
                <th>権限</th>
                <th>会社</th>
                <th>追加した人</th>
                <th>追加日</th>
                <th aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <tr>
                  <td colSpan={6} className="muted">
                    読み込み中…
                  </td>
                </tr>
              ) : data.users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    まだ追加されたユーザーはいません
                  </td>
                </tr>
              ) : (
                data.users.map((u) => (
                  <tr key={u.email}>
                    <th scope="row" title={u.email}>
                      {u.email}
                    </th>
                    <td>{roleOf(u.role)?.label ?? u.role}</td>
                    <td>{clientName(u.clientId)}</td>
                    <td title={u.addedBy}>{u.addedBy}</td>
                    <td>{u.addedAt.slice(0, 10).replaceAll('-', '/')}</td>
                    <td>
                      <div className="users-op">
                      {u.email === myEmail.toLowerCase() ? (
                        <span className="muted small">自分</span>
                      ) : confirm === u.email ? (
                        <>
                          <button className="danger" disabled={busy} onClick={() => remove(u.email)}>
                            削除する
                          </button>
                          <button className="link" onClick={() => setConfirm('')}>
                            やめる
                          </button>
                        </>
                      ) : (
                        <button className="link" onClick={() => setConfirm(u.email)}>
                          削除
                        </button>
                      )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
