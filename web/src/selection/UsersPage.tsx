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
  // メールアドレスで1人ずつ足すか、ドメイン（@以下）で会社の人をまとめて許可するか
  const [mode, setMode] = useState<'email' | 'domain'>('email');
  const [role, setRole] = useState('manager');
  const [clientId, setClientId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState('');
  // 自社のドメインを「自社担当」で許可するときの確認（全社の数字が見えるため）
  const [okAll, setOkAll] = useState(false);

  useEffect(() => {
    api<UsersResponse>('/api/users')
      .then((d) => {
        setData(d);
        setClientId(d.clients[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  const allRoles = data ? ROLE_ORDER.map((k) => data.roles.find((r) => r.key === k)).filter((r): r is UsersResponse['roles'][number] => !!r) : [];
  // ドメインで許可できるのは、顧客の権限と「自社担当」まで（編集者は1人ずつ）
  const roles = mode === 'domain' ? allRoles.filter((r) => r.key !== 'editor') : allRoles;
  const isDomain = (e: string) => e.startsWith('@');
  const roleOf = (k: string) => data?.roles.find((r) => r.key === k);
  const needsClient = !roleOf(role)?.allClients;
  const domainAll = mode === 'domain' && !needsClient;
  const clientName = (id?: string) => (id ? (data?.clients.find((c) => c.id === id)?.name ?? id) : '全社');

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setDone('');
    try {
      const target = mode === 'domain' ? (email.trim().startsWith('@') ? email.trim() : `@${email.trim().replace(/^.*@/, '')}`) : email;
      const d = await apiSend<UsersResponse>(
        'POST',
        '/api/users',
        mode === 'domain'
          ? { domain: target, role, clientId: needsClient ? clientId : undefined, ...(domainAll ? { confirmAllClients: okAll } : {}) }
          : { email, role, clientId: needsClient ? clientId : undefined },
      );
      setData(d);
      setDone(mode === 'domain' ? `${target.toLowerCase()} のメールアドレスの人を全員許可しました` : `${email} を追加しました`);
      setEmail('');
      setOkAll(false);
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
        <div className="seg users-mode" aria-label="追加のしかた">
          <button type="button" aria-pressed={mode === 'email'} onClick={() => setMode('email')}>
            メールアドレスで1人ずつ
          </button>
          <button
            type="button"
            aria-pressed={mode === 'domain'}
            onClick={() => {
              setMode('domain');
              if (role === 'editor') setRole('staff');
            }}
          >
            ドメインで会社の人をまとめて
          </button>
        </div>
        <form onSubmit={add} className="users-form">
          {mode === 'email' ? (
            <label className="uf">
              <span>メールアドレス</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.co.jp" />
            </label>
          ) : (
            <label className="uf">
              <span>ドメイン（@ から後ろ）</span>
              <input type="text" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="@genetec.co.jp" />
            </label>
          )}
          <label className="uf">
            <span>権限</span>
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setOkAll(false);
              }}
            >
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
          <button className="primary uf-btn" type="submit" disabled={busy || !data || (domainAll && !okAll)}>
            追加
          </button>
          {domainAll && (
            <label className="uf-check">
              <input type="checkbox" checked={okAll} onChange={(e) => setOkAll(e.target.checked)} />
              <span>
                自社のドメインです（このドメインの人は<b>全社の数字</b>が見られます）
              </span>
            </label>
          )}
        </form>
        <p className="users-help">
          {mode === 'email'
            ? '追加した人は、GoogleアカウントかMicrosoftアカウント（会社用）でログインするか、ログイン画面の「初めての方（パスワードを設定）」から同じメールアドレスでパスワードを決めて使います。'
            : domainAll
              ? '自社のドメイン（例：@azurite123.onmicrosoft.com）を「自社担当」で許可すると、そのドメインのメールアドレスの人は全社の数字を見られます。顧客のドメインには付けないでください。ユーザー管理ができる「編集者」は、ドメインではなく1人ずつ追加します。'
              : 'このドメインのメールアドレスを持つ人は、1人ずつ追加しなくても、ログインすれば選んだ会社の数字を見られます（メールの確認が済んだ人だけ）。個別に追加した人は、その人の権限が優先されます。Gmail など誰でも作れるメールのドメインは指定できません。'}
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
                <th>メールアドレス・ドメイン</th>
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
                      {isDomain(u.email) ? (
                        <>
                          {u.email} <span className="muted small">の全員</span>
                        </>
                      ) : (
                        u.email
                      )}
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
