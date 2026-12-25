/**
 * 中途：率の割り方（結果が出た人だけ／選考中の人を除く／全員）のテスト。新卒DNTの決定にそろえる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { type MidCandidate, type MidFormula, midChannel, midMonthly, midOptions, midOverview, midPerson, parseMidFilters, prepareMid } from '../src/midcareer.js';

const formula = JSON.parse(readFileSync(new URL('../config/formulas/donuts-mid.json', import.meta.url), 'utf8')) as MidFormula;
let seq = 0;
const person = (state: string, steps: MidCandidate['steps']): MidCandidate => ({
  id: String(++seq), reg: '2026-05-01', entry: '2026-05-01', dept: 'ゲーム', job: '【ゲーム】A', cat: 'A', routeType: '紹介会社', route: '会社A', state, steps,
});
const times = (n: number, f: () => MidCandidate) => Array.from({ length: n }, f);
const doc = { d: '2026-05-01', r: 'pass' as const };
const first = (r?: 'pass' | 'fail' | 'decline') => ({ d: '2026-05-10', by: '面接官X', ...(r ? { r } : {}) });

// 設定シートの例：1次面接に着いた100人（合格50・不合格20・辞退10・結果待ち20）。合格50人のうち30人は最終の予約待ち、20人は見送り
const example = [
  ...times(30, () => person('選考中', { doc, first: first('pass') })),
  ...times(20, () => person('見送り', { doc, first: first('pass') })),
  ...times(20, () => person('見送り', { doc, first: first('fail') })),
  ...times(10, () => person('辞退', { doc, first: first('decline') })),
  ...times(20, () => person('選考中', { doc, first: first() })),
];
const ctx = (candidates: MidCandidate[], rateBase?: string) => ({
  p: prepareMid({ asOf: '2026-12-13', sampleData: true, formula, candidates }),
  f: parseMidFilters({ fy: '2026', ...(rateBase ? { rateBase } : {}) }), minCellSize: 0, canSeeCost: true,
});
const stage = (c: ReturnType<typeof ctx>, key: string) => (midOverview(c) as any).flow.find((s: any) => s.key === key);
const frac = (s: any) => [s.num, s.den];

test('初めの値は「結果が出た人だけ」：結果待ちは、その段階の率からだけ外す（50÷80）', () => {
  const c = ctx(example);
  assert.equal((midOptions(c) as any).rateBase, 'decided');
  assert.deepEqual(frac(stage(c, 'firstPass')), [50, 80]);
  assert.equal(stage(c, 'firstPass').rate, 62.5);
  assert.deepEqual(frac(stage(c, 'first')), [100, 100]); // 前の段階の率には結果待ちの人も入る
  assert.deepEqual(frac(stage(c, 'final')), [0, 20]); // 最終の予約待ち30人は外す
  assert.equal(stage(c, 'first').count, 100); // 人数は変わらない
});

test('選考中の人を除く・全員に切り替えられる。知らない値は初めの値に戻す', () => {
  assert.deepEqual(frac(stage(ctx(example, 'closed'), 'firstPass')), [20, 50]);
  assert.deepEqual(frac(stage(ctx(example, 'all'), 'firstPass')), [50, 100]);
  assert.deepEqual(frac(stage(ctx(example, 'xxx'), 'firstPass')), [50, 80]);
});

test('最終面接を受けずに内定した人は、最終通過→内定の率に入れない（100%を超えない）。返事待ちは承諾率から外す', () => {
  const list = [
    person('内定承諾', { doc, first: first('pass'), final: { d: '2026-05-20', r: 'pass' }, offer: { d: '2026-05-25' } }),
    person('選考中', { doc, first: first('pass'), offer: { d: '2026-05-25' } }),
    person('内定辞退', { doc, first: first('pass'), offer: { d: '2026-05-25' } }),
  ];
  const c = ctx(list);
  assert.equal(stage(c, 'offer').count, 3);
  assert.deepEqual(frac(stage(c, 'offer')), [1, 1]);
  assert.deepEqual(frac(stage(c, 'accept')), [1, 2]);
  assert.deepEqual(frac(stage(c, 'final')), [1, 3]); // 最終を受けずに内定した人は「最終に進まなかった」が決まっている
  assert.equal(stage(ctx(list, 'all'), 'offer').rate, 300);
});

test('結果の記録が抜けたまま先へ進んだ人は通過率から外し、選考中でも不通過が付いた人は決まったものとする', () => {
  const c = ctx([
    person('選考中', { doc, first: first(), final: { d: '2026-05-20' } }),
    person('選考中', { doc, first: first('fail') }),
    person('見送り', { doc, first: first() }), // 結果は空だが選考は終わっている
    person('見送り', { doc, first: first('pass') }),
  ]);
  assert.deepEqual(frac(stage(c, 'firstPass')), [1, 3]);
});

test('月ごと・経路・担当者別の率も同じ割り方になる', () => {
  const c = ctx(example);
  const m = midMonthly(c) as any;
  const i = m.columns.findIndex((x: any) => x.key === 'final');
  assert.equal(m.total.bases[i], 20);
  const p = (midPerson(c) as any).rows[0];
  assert.deepEqual([p.first.n, p.first.num, p.first.den, p.first.rate], [100, 50, 80, 62.5]);
  assert.equal((midPerson(ctx(example, 'all')) as any).rows[0].first.rate, 50);
  assert.deepEqual([(midChannel(c) as any).total.num, (midChannel(c) as any).total.den], [0, 50]);
});

test('APIで切り替えても、前の割り方の答えを使い回さない', async () => {
  const app = createApp({
    data: jsonDataSource(),
    verify: async () => ({ uid: '11', email: 'staff@donuts.test', emailVerified: true, provider: 'password', claimRole: 'staff', claimClientId: 'donuts-mid' }),
  });
  const server = app.listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    const get = async (b: string) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/metrics/midOverview?rateBase=${b}`, { headers: { authorization: 'Bearer x' } });
      assert.equal(res.status, 200);
      return ((await res.json()) as any).flow.find((s: any) => s.key === 'firstPass');
    };
    const [a, b, a2] = [await get('all'), await get('decided'), await get('all')];
    assert.equal(a.count, b.count);
    assert.ok(b.den < a.den);
    assert.deepEqual(a, a2);
  } finally {
    server.close();
  }
});
