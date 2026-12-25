/**
 * 中途DNTの個社カスタマイズ（12/24 遠藤さんとのすりあわせ）のテスト：
 * リードタイム（midLeadtime）と、選考フローのパターンごとの進み方（midFlow の progress）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { type MidCandidate, type MidFormula, midFlow, midLeadtime, prepareMid } from '../src/midcareer.js';

const formula = JSON.parse(readFileSync(new URL('../config/formulas/donuts-mid.json', import.meta.url), 'utf8')) as MidFormula;

const base = (id: string, over: Partial<MidCandidate> = {}): MidCandidate => ({
  id,
  reg: '2026-05-01',
  entry: '2026-05-01',
  dept: 'ゲーム',
  job: '【ゲーム】エンジニア',
  cat: 'ゲーム（エンジニア）',
  routeType: '紹介会社',
  route: '紹介会社A',
  state: '選考中',
  steps: {},
  ...over,
});

const people: MidCandidate[] = [
  // エントリー→承諾 29日、1次と最終を通った
  base('1', {
    steps: { doc: { d: '2026-05-01', r: 'pass', n: '2026-05-03' }, first: { d: '2026-05-10', r: 'pass', n: '2026-05-11' }, final: { d: '2026-05-20', r: 'pass', n: '2026-05-22' }, offer: { d: '2026-05-23' }, accept: { d: '2026-05-30' } },
    flow: ['書類選考', '1次面接', '最終面接'],
    state: '内定承諾',
  }),
  // エントリー→承諾 49日、カジュアル面談をはさむ（数える選考は1次と最終だけなので、同じパターン）
  base('2', {
    routeType: '直接応募',
    steps: { doc: { d: '2026-05-01', r: 'pass', n: '2026-05-05' }, first: { d: '2026-05-15', r: 'pass', n: '2026-05-16' }, final: { d: '2026-06-01', r: 'pass', n: '2026-06-03' }, offer: { d: '2026-06-05' }, accept: { d: '2026-06-19' } },
    flow: ['カジュアル面談', '書類選考', '1次面接', '最終面接'],
    state: '内定承諾',
  }),
  // 1次だけで選考中。最後の動きは 2026-11-20（データ基準日 12/13 の23日前）
  base('3', { steps: { doc: { d: '2026-11-01', r: 'pass', n: '2026-11-05' }, first: { d: '2026-11-20' } }, flow: ['書類選考', '1次面接'], current: '1次面接' }),
  // 書類で見送り
  base('4', { steps: { doc: { d: '2026-05-01', r: 'fail', n: '2026-05-02' } }, flow: ['書類選考'], state: '見送り' }),
  // 前年度同時期：エントリー→承諾 40日
  base('5', {
    reg: '2025-05-01',
    entry: '2025-05-01',
    steps: { first: { d: '2025-05-10', r: 'pass', n: '2025-05-11' }, final: { d: '2025-05-20', r: 'pass', n: '2025-05-21' }, offer: { d: '2025-05-25' }, accept: { d: '2025-06-10' } },
    flow: ['1次面接', '最終面接'],
    state: '内定承諾',
  }),
];

const p = prepareMid({ asOf: '2026-12-13', sampleData: true, formula, candidates: people });
const ctx = { p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true };

test('リードタイム：両方の日付がそろった人だけで中央値を出し、前年度同時期と比べる', () => {
  const r: any = midLeadtime(ctx);
  const total = r.intervals.find((i: any) => i.total);
  assert.equal(total.label, 'エントリー→内定承諾');
  assert.equal(total.cur.n, 2); // 承諾していない3・4は入れない
  assert.equal(total.cur.median, 39); // 29日と49日
  assert.equal(total.prev.median, 40);
  assert.equal(total.diff, -1);
  assert.equal(r.prevLabel, '2025年度同時期');
  // 書類の結果までの日数：1=2日、2=4日、3=4日、4=1日 → 中央値3日
  const doc = r.intervals.find((i: any) => i.label === 'エントリー→書類の結果');
  assert.deepEqual([doc.cur.n, doc.cur.median], [4, 3]);
});

test('リードタイム：経路の種類・選考フローのパターンごとに分け、分布と滞留も出す', () => {
  const r: any = midLeadtime(ctx);
  const ti = r.intervals.findIndex((i: any) => i.total);
  const route = r.groups.find((g: any) => g.key === 'routeType');
  assert.equal(route.rows.find((x: any) => x.name === '直接応募').values[ti].median, 49);
  const pattern = r.groups.find((g: any) => g.key === 'pattern');
  const both = pattern.rows.find((x: any) => x.name === '1次面接 → 最終面接');
  assert.equal(both.count, 2);
  assert.equal(both.values[ti].median, 39);
  assert.equal(r.dist.reduce((n: number, b: any) => n + b.count, 0), 2);
  // 滞留：選考中は3だけ。最後の動きから23日 → 「15〜30日」
  assert.equal(r.stuck.total, 1);
  assert.equal(r.stuck.over14, 1);
  assert.deepEqual(r.stuck.rows[0].counts, [0, 0, 1, 0]);
});

test('選考フローのパターンごとの進み方：段階ごとの人数・状態・日数', () => {
  const r: any = midFlow(ctx);
  const rows = r.progress.rows;
  assert.equal(rows[0].label, '1次面接 → 最終面接');
  const col = (key: string) => r.progress.columns.findIndex((c: any) => c.key === key);
  assert.equal(rows[0].counts[col('accept')], 2);
  assert.equal(rows[0].states[r.progress.states.indexOf('内定承諾')], 2);
  assert.equal(rows[0].days, 39);
  assert.equal(r.progress.none, 1); // 書類だけの4
  // 保存前のプレビューでは出さない
  const pv: any = midFlow({ ...ctx, query: { preview: '1', counted: ['1次面接'] } });
  assert.equal(pv.progress, null);
});

const viewers: Record<string, Viewer> = {
  'd-staff': { uid: '11', email: 'staff@donuts.test', role: 'staff', clientId: 'donuts-mid' },
  'g-manager': { uid: '13', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
};

test('リードタイムは DONUTS様の採用担当も見られ、ほかの会社の人は見られない', async () => {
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
  const get = (path: string, who: string) => fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: `Bearer ${who}` } });
  try {
    const ok = await get('/api/metrics/midLeadtime', 'd-staff');
    assert.equal(ok.status, 200);
    const body: any = await ok.json();
    assert.ok(body.intervals.length > 0);
    assert.equal((await get('/api/metrics/midLeadtime?client=donuts-mid', 'g-manager')).status, 403);
  } finally {
    server.close();
  }
});
