/**
 * 新卒の画面の上段カード・累計グラフ・目標・予算（selCards / selTarget / selBudget）のテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { memorySettingsStore } from '../src/settings.js';

const viewers: Record<string, Viewer> = {
  'g-manager': { uid: '1', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
  'g-staff': { uid: '2', email: 'staff@genetec.test', role: 'staff', clientId: 'genetec-28' },
  editor: { uid: '3', email: 'editor@our-company.test', role: 'editor' },
};

async function withServer(fn: (call: (method: string, p: string, who: string, body?: unknown) => Promise<{ status: number; body: any }>) => Promise<void>) {
  const app = createApp({
    data: jsonDataSource(),
    settings: memorySettingsStore(),
    verify: async (token) => {
      const v = viewers[token];
      if (!v) throw new Error('invalid');
      return { uid: v.uid, email: v.email, emailVerified: true, provider: 'password', claimRole: v.role, claimClientId: v.clientId };
    },
  });
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const call = async (method: string, p: string, who: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, {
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

test('上段カード：今の人数と30日前の人数。30日前の方が多いことはない', async () => {
  await withServer(async (call) => {
    const r = await call('GET', '/api/metrics/selCards', 'g-manager');
    assert.equal(r.status, 200);
    assert.deepEqual(
      r.body.cards.map((c: any) => c.key),
      ['entry', 'seminarAttended', 'finalPassed', 'accepted'],
    );
    for (const c of r.body.cards) assert.ok(c.prev <= c.count, `${c.key} の30日前が今より多い`);
    const progress = await call('GET', '/api/metrics/progress', 'g-manager');
    const entry = progress.body.stages.find((s: any) => s.key === 'entry').count;
    assert.equal(r.body.cards[0].count, entry, 'エントリーのカードは全体進捗と同じ人数');
    const s = r.body.cumulative.series;
    for (let i = 1; i < s.length; i++) assert.ok(s[i].count >= s[i - 1].count, '累計は減らない');
  });
});

test('目標はKPI比較、予算は予算管理を使う会社だけ。予算は費用を見られる権限だけ', async () => {
  await withServer(async (call) => {
    const t = await call('GET', '/api/metrics/selTarget', 'g-staff');
    assert.equal(t.status, 200);
    assert.equal(t.body.available, true);
    assert.equal(typeof t.body.targets.entry, 'number');
    const staff = await call('GET', '/api/metrics/selBudget', 'g-staff');
    assert.equal(staff.status, 403, '採用担当は費用を見られない');
    const b = await call('GET', '/api/metrics/selBudget', 'g-manager');
    assert.equal(b.status, 200);
    assert.equal(b.body.usedYen, b.body.media.reduce((n: number, m: any) => n + m.costYen, 0));
    for (const m of b.body.media) if (m.unitYen !== null) assert.equal(m.unitYen, Math.round(m.costYen / m.reached));

    // 基本の型（ATSデータのみ）に戻すと、目標も予算も返さない
    const off = await call('POST', '/api/settings', 'editor', { client: 'genetec-28', section: 'features', value: { range: 'ats', options: ['deviation'] } });
    assert.equal(off.status, 200);
    assert.equal((await call('GET', '/api/metrics/selTarget?client=genetec-28', 'editor')).status, 403);
    assert.equal((await call('GET', '/api/metrics/selBudget?client=genetec-28', 'editor')).status, 403);
    assert.equal((await call('GET', '/api/metrics/selCards?client=genetec-28', 'editor')).status, 200, 'カードは基本の型でも使える');
  });
});
