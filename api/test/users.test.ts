/**
 * 画面からの閲覧者・編集者の管理のテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type TokenInfo } from '../src/app.js';
import { memoryUserStore } from '../src/core.js';
import { jsonDataSource } from '../src/data.js';

const tokens: Record<string, TokenInfo> = {
  editor: { uid: 'e', email: 'editor@our-company.test', emailVerified: true, provider: 'google.com', claimRole: 'editor' },
  admin: { uid: 'a', email: 'admin@our-company.test', emailVerified: true, provider: 'google.com', claimRole: 'admin' },
  newbie: { uid: 'n', email: 'New.Person@genetec.test', emailVerified: true, provider: 'password' },
  unverified: { uid: 'u', email: 'new.person@genetec.test', emailVerified: false, provider: 'password' },
  internal: { uid: 'i', email: 'someone@azu-rite.co.jp', emailVerified: true, provider: 'google.com' },
  internalPw: { uid: 'ip', email: 'pw.person@azu-rite.co.jp', emailVerified: true, provider: 'password' },
  internalPwUnverified: { uid: 'iu', email: 'not.yet@azu-rite.co.jp', emailVerified: false, provider: 'password' },
  internalListed: { uid: 'il', email: 'listed@azu-rite.co.jp', emailVerified: true, provider: 'google.com' },
  internalEditor: { uid: 'ie', email: 'boss@azu-rite.co.jp', emailVerified: true, provider: 'google.com' },
  colleague: { uid: 'c', email: 'colleague@genetec.test', emailVerified: true, provider: 'google.com' },
  colleagueUnverified: { uid: 'cu', email: 'other@genetec.test', emailVerified: false, provider: 'password' },
  lookalike: { uid: 'l', email: 'x@evil-genetec.test', emailVerified: true, provider: 'google.com' },
  subdomain: { uid: 's', email: 'x@sub.genetec.test', emailVerified: true, provider: 'google.com' },
  // Microsoftでのログインは、Firebaseが「確認済み」の印を付けないことがある
  msColleague: { uid: 'm1', email: 'Ms.User@genetec.test', emailVerified: false, provider: 'microsoft.com' },
  msPerson: { uid: 'm2', email: 'ms.person@genetec.test', emailVerified: false, provider: 'microsoft.com' },
  msStranger: { uid: 'm3', email: 'x@other-company.test', emailVerified: false, provider: 'microsoft.com' },
  msInternal: { uid: 'm4', email: 'someone@azu-rite.co.jp', emailVerified: true, provider: 'microsoft.com' },
  msNoMail: { uid: 'm5', email: '', emailVerified: false, provider: 'microsoft.com' },
  msOurTenant: { uid: 'm6', email: 'staff005@our-tenant.test', emailVerified: false, provider: 'microsoft.com' },
};

async function withServer(fn: (call: (method: string, path: string, who: string, body?: unknown) => Promise<{ status: number; body: any }>) => Promise<void>) {
  const app = createApp({
    data: jsonDataSource(),
    users: memoryUserStore(),
    verify: async (t) => {
      if (!tokens[t]) throw new Error('invalid');
      return tokens[t];
    },
  });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const call = async (method: string, path: string, who: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { authorization: `Bearer ${who}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };
  try {
    await fn(call);
  } finally {
    server.close();
  }
}

test('編集者だけが閲覧者の一覧を見て、追加・削除できる', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/users', 'admin')).status, 403);
    assert.equal((await call('POST', '/api/users', 'internal', { email: 'x@y.jp', role: 'admin' })).status, 403);
    assert.equal((await call('GET', '/api/users', 'editor')).status, 200);
  }));

test('追加した人は、メール確認済みなら指定した会社の数字だけ見られる', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/me', 'newbie')).status, 403);
    const add = await call('POST', '/api/users', 'editor', { email: 'new.person@genetec.test', role: 'manager', clientId: 'genetec-28' });
    assert.equal(add.status, 200);
    const me = await call('GET', '/api/me', 'newbie');
    assert.equal(me.status, 200);
    assert.deepEqual(me.body.clients.map((c: any) => c.id), ['genetec-28']);
    assert.equal((await call('GET', '/api/metrics/progress?client=sample-a', 'newbie')).status, 403);
    // 確認メールを開いていない人は見られない
    const un = await call('GET', '/api/me', 'unverified');
    assert.equal(un.status, 403);
    assert.match(un.body.error, /確認/);
  }));

test('追加の入力は確かめる（メールの形・権限・会社）', () =>
  withServer(async (call) => {
    assert.equal((await call('POST', '/api/users', 'editor', { email: 'bad', role: 'manager', clientId: 'genetec-28' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { email: 'a@b.jp', role: 'owner' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { email: 'a@b.jp', role: 'manager' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { email: 'a@b.jp', role: 'manager', clientId: 'nope' })).status, 400);
    assert.equal((await call('DELETE', '/api/users?email=editor@our-company.test', 'editor')).status, 400);
  }));

test('削除すると見られなくなる', () =>
  withServer(async (call) => {
    await call('POST', '/api/users', 'editor', { email: 'new.person@genetec.test', role: 'staff', clientId: 'genetec-28' });
    assert.equal((await call('GET', '/api/me', 'newbie')).status, 200);
    assert.equal((await call('DELETE', '/api/users?email=new.person@genetec.test', 'editor')).status, 200);
    assert.equal((await call('GET', '/api/me', 'newbie')).status, 403);
  }));

test('ドメインで許可すると、そのドメインのメール確認済みの人は全員見られる', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/me', 'colleague')).status, 403);
    const add = await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'staff', clientId: 'genetec-28' });
    assert.equal(add.status, 200);
    assert.ok(add.body.users.some((u: any) => u.email === '@genetec.test'));
    const me = await call('GET', '/api/me', 'colleague');
    assert.equal(me.status, 200);
    assert.equal(me.body.role, 'staff');
    assert.deepEqual(me.body.clients.map((c: any) => c.id), ['genetec-28']);
    // メール未確認・似た名前のドメイン・下の階層のドメインは見られない
    assert.equal((await call('GET', '/api/me', 'colleagueUnverified')).status, 403);
    assert.equal((await call('GET', '/api/me', 'lookalike')).status, 403);
    assert.equal((await call('GET', '/api/me', 'subdomain')).status, 403);
  }));

test('メールアドレスで個別に足した人は、ドメインの許可より優先される', () =>
  withServer(async (call) => {
    await call('POST', '/api/users', 'editor', { domain: '@genetec.test', role: 'staff', clientId: 'genetec-28' });
    await call('POST', '/api/users', 'editor', { email: 'colleague@genetec.test', role: 'manager', clientId: 'genetec-28' });
    assert.equal((await call('GET', '/api/me', 'colleague')).body.role, 'manager');
  }));

test('ドメインでの許可は、誰でも作れるメール・自社のドメイン・自社の権限では受け付けない', () =>
  withServer(async (call) => {
    assert.equal((await call('POST', '/api/users', 'editor', { domain: 'gmail.com', role: 'staff', clientId: 'genetec-28' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { domain: 'azu-rite.co.jp', role: 'staff', clientId: 'genetec-28' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'admin' })).status, 400, '確認なしの自社担当は受け付けない');
    assert.equal((await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'editor' })).status, 400);
    assert.equal((await call('POST', '/api/users', 'editor', { domain: 'not a domain', role: 'staff', clientId: 'genetec-28' })).status, 400);
  }));

test('ドメインの許可を削除すると見られなくなる', () =>
  withServer(async (call) => {
    await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'staff', clientId: 'genetec-28' });
    assert.equal((await call('GET', '/api/me', 'colleague')).status, 200);
    assert.equal((await call('DELETE', '/api/users?email=' + encodeURIComponent('@genetec.test'), 'editor')).status, 200);
    assert.equal((await call('GET', '/api/me', 'colleague')).status, 403);
  }));

test('Microsoftでログインした人も、一覧のメールアドレスかドメインに一致すれば見られる', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/me', 'msPerson')).status, 403);
    await call('POST', '/api/users', 'editor', { email: 'ms.person@genetec.test', role: 'manager', clientId: 'genetec-28' });
    const me = await call('GET', '/api/me', 'msPerson');
    assert.equal(me.status, 200);
    assert.equal(me.body.role, 'manager');

    assert.equal((await call('GET', '/api/me', 'msColleague')).status, 403);
    await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'staff', clientId: 'genetec-28' });
    const col = await call('GET', '/api/me', 'msColleague');
    assert.equal(col.status, 200);
    assert.equal(col.body.role, 'staff');
    assert.equal((await call('GET', '/api/metrics/progress?client=sample-a', 'msColleague')).status, 403);
  }));

test('Microsoftでは、一覧に無い人・メールが届かない人は見られず、自社のドメインでも自社担当にならない', () =>
  withServer(async (call) => {
    await call('POST', '/api/users', 'editor', { domain: 'genetec.test', role: 'staff', clientId: 'genetec-28' });
    assert.equal((await call('GET', '/api/me', 'msStranger')).status, 403);
    assert.equal((await call('GET', '/api/me', 'msNoMail')).status, 403);
    assert.equal((await call('GET', '/api/me', 'msInternal')).status, 403);
    assert.equal((await call('GET', '/api/me', 'internal')).status, 200);
  }));

test('自社のドメインは、画面の確認を通せば「自社担当」でまとめて許可できる（編集者はできない）', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/me', 'msOurTenant')).status, 403);
    const add = await call('POST', '/api/users', 'editor', { domain: '@our-tenant.test', role: 'admin', confirmAllClients: true });
    assert.equal(add.status, 200);
    const row = add.body.users.find((u: any) => u.email === '@our-tenant.test');
    assert.equal(row.role, 'admin');
    assert.equal(row.clientId, undefined, '会社は持たない（全社）');
    const me = await call('GET', '/api/me', 'msOurTenant');
    assert.equal(me.status, 200);
    assert.equal(me.body.role, 'admin');
    assert.equal((await call('GET', '/api/metrics/funnel?month=2026-11&client=sample-b', 'msOurTenant')).status, 200, '全社を見られる');
    assert.equal((await call('GET', '/api/users', 'msOurTenant')).status, 403, 'ユーザー管理はできない');
    assert.equal((await call('POST', '/api/users', 'editor', { domain: '@our-tenant.test', role: 'editor', confirmAllClients: true })).status, 400);
    assert.equal((await call('POST', '/api/users', 'admin', { domain: '@our-tenant.test', role: 'admin', confirmAllClients: true })).status, 403, '自社担当は追加できない');
  }));

test('自社ドメイン（azu-rite.co.jp）の人は、全案件を見られるが編集はできない', () =>
  withServer(async (call) => {
    for (const who of ['internal', 'internalPw']) {
      const me = await call('GET', '/api/me', who);
      assert.equal(me.status, 200, who);
      assert.equal(me.body.role, 'admin', who);
      assert.equal((await call('GET', '/api/metrics/funnel?month=2026-11&client=sample-b', who)).status, 200, `${who}：他の案件も見られる`);
      assert.equal((await call('GET', '/api/users', who)).status, 403, `${who}：ユーザー管理は開けない`);
    }
    // 確認メールを開くまでは見られない
    assert.equal((await call('GET', '/api/me', 'internalPwUnverified')).body.role ?? '', '');
    // 一覧で1社だけの権限が付いていても、自社ドメインの人は全案件を見られる
    await call('POST', '/api/users', 'editor', { email: 'listed@azu-rite.co.jp', role: 'staff', clientId: 'genetec-28' });
    assert.equal((await call('GET', '/api/me', 'internalListed')).body.role, 'admin');
    // 一覧で編集者にした人は、編集者のまま
    await call('POST', '/api/users', 'editor', { email: 'boss@azu-rite.co.jp', role: 'editor' });
    assert.equal((await call('GET', '/api/me', 'internalEditor')).body.role, 'editor');
    assert.equal((await call('GET', '/api/users', 'internalEditor')).status, 200);
  }));
