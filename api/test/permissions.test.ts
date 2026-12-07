/**
 * 権限と持ち出し対策のテスト。修正のたびに必ず通すこと（ここが漏れると情報漏洩になる）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';

const viewers: Record<string, Viewer> = {
  'a-staff': { uid: '1', email: 'tanaka@sample-a.test', role: 'staff', clientId: 'sample-a' },
  'a-manager': { uid: '2', email: 'sato@sample-a.test', role: 'manager', clientId: 'sample-a' },
  'b-manager': { uid: '3', email: 'suzuki@sample-b.test', role: 'manager', clientId: 'sample-b' },
  'no-role': { uid: '4', email: 'x@sample-a.test', role: '', clientId: 'sample-a' },
  admin: { uid: '5', email: 'admin@our-company.test', role: 'admin' },
};

async function withServer(fn: (get: (path: string, who?: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  const app = createApp({
    data: jsonDataSource(),
    verify: async (token) => {
      const v = viewers[token];
      if (!v) throw new Error('invalid');
      return { uid: v.uid, email: v.email, emailVerified: true, provider: 'password', claimRole: v.role, claimClientId: v.clientId };
    },
  });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const get = async (path: string, who?: string) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: who ? { authorization: `Bearer ${who}` } : {} });
    return { status: r.status, body: await r.json() };
  };
  try {
    await fn(get);
  } finally {
    server.close();
  }
}

test('ログインしていなければ数字は返らない', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/funnel?month=2026-11')).status, 401);
    assert.equal((await get('/api/metrics/funnel?month=2026-11', 'forged-token')).status, 401);
  }));

test('A社の人がB社を指定しても、B社の数字は返らない', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/funnel?month=2026-11&client=sample-b', 'a-manager');
    assert.equal(r.status, 403);
  }));

test('A社の人にはA社の段階、B社の人にはB社の段階が返る', () =>
  withServer(async (get) => {
    const a = await get('/api/metrics/funnel?month=2026-11', 'a-manager');
    const b = await get('/api/metrics/funnel?month=2026-11', 'b-manager');
    assert.equal(a.body.stages[2].name, '一次面接通過');
    assert.equal(b.body.stages[2].name, '適性検査通過');
  }));

test('採用担当には媒体費用と採用単価が返らない', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/media?month=2026-11', 'a-staff');
    assert.equal(r.status, 200);
    assert.equal(r.body.costVisible, false);
    for (const row of r.body.rows) {
      assert.equal(row.costManYen, undefined);
      assert.equal(row.costPerHireManYen, undefined);
    }
  }));

test('上長には媒体費用が返る', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/media?month=2026-11', 'a-manager');
    assert.equal(r.body.rows[0].costManYen, 80);
  }));

test('少人数の区分は数字を伏せる', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/media?month=2026-11', 'b-manager');
    const referral = r.body.rows.find((x: any) => x.name === 'リファラル');
    assert.equal(referral.suppressed, true);
    assert.equal(referral.applicants, null);
    assert.equal(referral.costManYen, undefined);
  }));

test('権限のない人・一覧にない指標は断る', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/funnel?month=2026-11', 'no-role')).status, 403);
    assert.equal((await get('/api/metrics/raw?month=2026-11', 'a-manager')).status, 403);
  }));

test('返すのはグラフ1つ分（1か月分）だけ', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/funnel?month=2026-11', 'a-manager');
    assert.deepEqual(Object.keys(r.body).sort(), ['month', 'stages', 'worstStage']);
    assert.equal(r.body.month, '2026-11');
  }));

test('自社担当は会社を選んで見られる', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/funnel?month=2026-11&client=sample-b', 'admin');
    assert.equal(r.status, 200);
  }));

test('計算の基本ルール：通過率は0〜100%、人数は前の段階を超えない', () => {
  const data = jsonDataSource();
  for (const id of Object.keys(data.clients())) {
    if (!data.client(id)) continue; // 新卒の選考状況の画面は selection.test.ts で確かめる
    for (const m of Object.values(data.client(id)!.months)) {
      m.funnel.forEach((n, i) => {
        if (i > 0) assert.ok(n <= m.funnel[i - 1], `${id}: 段階${i}の人数が前の段階を超えています`);
      });
    }
  }
});
