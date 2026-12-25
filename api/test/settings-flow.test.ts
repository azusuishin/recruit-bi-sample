/**
 * 画面から保存する設定（目標・予算・選考フローの数え方）と、選考フローのパターンのテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { flowKinds, flowPatterns, patternOf } from '../src/flow.js';
import { memorySettingsStore } from '../src/settings.js';

test('パターン：数える選考だけを残し、「続いたら1回」は続いている間だけ1回にする', () => {
  const seq = ['カジュアル面談', 'カジュアル面談', '書類選考', '1次面接', '2次面接', 'カジュアル面談', '最終面接'];
  assert.deepEqual(patternOf(seq, { counted: ['1次面接', '最終面接'], merge: [] }), ['1次面接', '最終面接']);
  assert.deepEqual(patternOf(seq, { counted: ['カジュアル面談', '1次面接', '最終面接'], merge: ['カジュアル面談'] }), ['カジュアル面談', '1次面接', 'カジュアル面談', '最終面接']);
  assert.deepEqual(patternOf(seq, { counted: ['カジュアル面談', '1次面接'], merge: [] }), ['カジュアル面談', 'カジュアル面談', '1次面接', 'カジュアル面談']);
});

test('パターンの数と、選考の種類の並び（ふつう先に来る順）', () => {
  const people = [
    { seq: ['カジュアル面談', '1次面接', '2次面接', '最終面接'], offer: true, accept: true },
    { seq: ['1次面接', '最終面接'], offer: true, accept: false },
    { seq: ['カジュアル面談', 'カジュアル面談', '1次面接'], offer: false, accept: false },
    { seq: ['書類選考'], offer: false, accept: false },
  ];
  const dnt = flowPatterns(people, { counted: ['1次面接', '最終面接'], merge: [] }, { minCellSize: 0 });
  assert.equal(dnt.patternCount, 2); // 1次→最終（2人）、1次だけ（1人）
  assert.equal(dnt.patterns[0].count, 2);
  assert.equal(dnt.patterns[0].offer, 2);
  assert.equal(dnt.none, 1);
  const all = flowPatterns(people, { counted: ['カジュアル面談', '1次面接', '2次面接', '最終面接'], merge: ['カジュアル面談'] }, { minCellSize: 0 });
  assert.equal(all.patternCount, 3);
  const kinds = flowKinds(people);
  assert.deepEqual(kinds.map((k) => k.name).slice(0, 2), ['カジュアル面談', '1次面接']);
  assert.equal(kinds.find((k) => k.name === 'カジュアル面談')!.repeated, 1);
});

const viewers: Record<string, Viewer> = {
  'd-staff': { uid: '1', email: 'staff@donuts.test', role: 'staff', clientId: 'donuts-mid' },
  'd-manager': { uid: '2', email: 'hr@donuts.test', role: 'manager', clientId: 'donuts-mid' },
  editor: { uid: '3', email: 'editor@our-company.test', role: 'editor' },
  'g-manager': { uid: '4', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
};

async function withServer(fn: (call: (method: string, path: string, who: string, body?: unknown) => Promise<{ status: number; body: any }>) => Promise<void>, data = jsonDataSource()) {
  const app = createApp({
    data,
    settings: memorySettingsStore(),
    verify: async (token) => {
      const v = viewers[token];
      if (!v) throw new Error('invalid');
      return { uid: v.uid, email: v.email, emailVerified: true, provider: 'password', claimRole: v.role, claimClientId: v.clientId };
    },
  });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const call = async (method: string, path: string, who: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { authorization: `Bearer ${who}`, ...(body ? { 'content-type': 'application/json' } : {}) },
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

test('設定を変えられるのは自社担当・編集者だけ。顧客の上長・採用担当は見るだけ', () =>
  withServer(async (call) => {
    const value = { byDept: { ゲーム: 3 } };
    assert.equal((await call('POST', '/api/settings', 'd-manager', { client: 'donuts-mid', section: 'targets', fy: '2026', value })).status, 403);
    assert.equal((await call('POST', '/api/settings', 'd-staff', { client: 'donuts-mid', section: 'flow', value: { counted: ['1次面接'], merge: [] } })).status, 403);
    const ok = await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'targets', fy: '2026', value });
    assert.equal(ok.status, 200);
    const g = await call('GET', '/api/settings?client=donuts-mid', 'd-manager');
    assert.equal(g.body.canEdit, false);
    assert.deepEqual(g.body.settings.targets['2026'].byDept, { ゲーム: 3 });
  }));

test('ほかの会社の設定は読めない・変えられない', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/settings?client=donuts-mid', 'g-manager')).status, 403);
    assert.equal((await call('POST', '/api/settings', 'g-manager', { client: 'donuts-mid', section: 'flow', value: { counted: [], merge: [] } })).status, 403);
  }));

test('おかしな値は保存しない（人数が負、予算が空）', () =>
  withServer(async (call) => {
    const bad1 = await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'targets', fy: '2026', value: { byDept: { ゲーム: -1 } } });
    assert.equal(bad1.status, 400);
    const bad2 = await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'budget', fy: '2026', value: { total: 0, media: [], alloc: 'none' } });
    assert.equal(bad2.status, 400);
    const bad3 = await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'targets', fy: '26', value: { byDept: {} } });
    assert.equal(bad3.status, 400);
  }));

test('保存した目標・予算がすぐ数字に効き、採用担当には予算が返らない', () =>
  withServer(async (call) => {
    await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'targets', fy: '2026', value: { byDept: { ゲーム: 7 } } });
    const t = await call('GET', '/api/metrics/midTarget?fy=2026', 'd-manager');
    assert.equal(t.body.overall.target, 7);
    assert.equal(t.body.planNote, '');
    const budget = { total: 500, media: [{ cat: '人材紹介', name: '紹介会社A', cost: 100 }], others: [], alloc: 'none', units: [{ stage: 'entry', label: 'エントリー単価', scope: 'all', target: null, show: true }] };
    assert.equal((await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'budget', fy: '2026', value: budget })).status, 200);
    const b = await call('GET', '/api/metrics/midBudget?fy=2026', 'd-manager');
    assert.equal(b.body.kpi.budget, 500);
    const staff = await call('GET', '/api/settings?client=donuts-mid', 'd-staff');
    assert.equal(staff.body.settings.budget, undefined);
  }));

test('選考フロー：保存前のプレビューと、保存した数え方', () =>
  withServer(async (call) => {
    const base = await call('GET', '/api/metrics/midFlow?fy=2025', 'd-staff');
    assert.deepEqual(base.body.saved.counted, ['1次面接', '最終面接']); // 計算式ファイルの初めの値
    assert.ok(base.body.patternCount <= 3);
    const pv = await call('GET', '/api/metrics/midFlow?fy=2025&preview=1&counted=カジュアル面談&counted=1次面接&counted=最終面接&merge=カジュアル面談', 'd-staff');
    assert.equal(pv.body.preview, true);
    assert.ok(pv.body.patternCount > base.body.patternCount);
    const pv2 = await call('GET', '/api/metrics/midFlow?fy=2025&preview=1&counted=カジュアル面談&counted=1次面接&counted=最終面接', 'd-staff');
    assert.ok(pv2.body.patternCount > pv.body.patternCount, '続いたら1回にまとめないと、パターンが増える');
    await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'flow', value: { counted: ['カジュアル面談', '1次面接', '最終面接'], merge: ['カジュアル面談'] } });
    const saved = await call('GET', '/api/metrics/midFlow?fy=2025', 'd-staff');
    assert.equal(saved.body.patternCount, pv.body.patternCount);
  }));

test('ゼネテック様には「使っている機能」と「選考フロー」を出さない（前からの画面を変えない）', () =>
  withServer(async (call) => {
    const me = await call('GET', '/api/me', 'g-manager');
    assert.equal(me.body.clients[0].showFlowAndFeatures, false);
    assert.equal((await call('GET', '/api/metrics/flowPatterns', 'g-manager')).status, 403);
    assert.equal((await call('GET', '/api/metrics/progress', 'g-manager')).status, 200, '今までの数字は今までどおり返す');
  }));

test('新卒で選考フローを出すと決めた会社：説明会・面接の到達日から並びを作る', () => {
  const base = jsonDataSource();
  const shown = { ...base, clients: () => ({ ...base.clients(), 'genetec-28': { ...base.clients()['genetec-28'], showFlowAndFeatures: true } }) };
  return withServer(async (call) => {
    assert.equal((await call('GET', '/api/me', 'g-manager')).body.clients[0].showFlowAndFeatures, true);
    const r = await call('GET', '/api/metrics/flowPatterns', 'g-manager');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.kinds.map((k: { name: string }) => k.name), ['説明会', '1次面接', '2次面接', '最終面接']);
    assert.ok(r.body.patternCount > 0);
  }, shown);
});
