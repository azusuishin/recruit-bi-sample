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
