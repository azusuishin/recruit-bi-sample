/**
 * 中途採用（DONUTS様）の数え方・権限・取り込みのテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { type MidCandidate, type MidData, type MidFormula, midBudget, midOverview, midTarget, prepareMid } from '../src/midcareer.js';
import { convertJobcan, DEFAULT_RULES, splitRoute } from '../scripts/lib/jobcan.js';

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
  base('1'),
  base('2', { steps: { doc: { d: '2026-05-01', r: 'fail', n: '2026-05-05' } }, state: '見送り' }),
  base('3', { steps: { doc: { d: '2026-05-01', r: 'pass', n: '2026-05-04' }, first: { d: '2026-05-10', r: 'pass', n: '2026-05-12', by: '面接官X' } } }),
  // 書類選考のステップが無くても、1次面接があれば書類通過として数える
  base('4', {
    steps: {
      first: { d: '2026-05-10', r: 'pass', n: '2026-05-11', by: '面接官X' },
      final: { d: '2026-05-20', r: 'pass', n: '2026-05-22', by: '面接官Y' },
      offer: { d: '2026-05-23' },
      accept: { d: '2026-05-30' },
    },
    state: '内定承諾',
  }),
  // 最終面接を受けずに内定
  base('5', { dept: 'ジョブカン', routeType: '直接応募', route: '直接応募', steps: { doc: { d: '2026-05-01', r: 'pass' }, first: { d: '2026-05-10', r: 'pass', by: '面接官Z' }, offer: { d: '2026-05-20' } } }),
  // 前年度
  base('6', { reg: '2025-05-01', entry: '2025-05-01', steps: { doc: { d: '2025-05-01', r: 'pass' }, first: { d: '2025-05-10', r: 'pass' }, final: { d: '2025-05-20', r: 'pass' }, offer: { d: '2025-05-22' } }, state: '内定承諾' }),
];

const data = (over: Partial<MidData> = {}): MidData => ({ asOf: '2026-12-13', sampleData: true, formula, candidates: people, ...over });
const count = (r: any, key: string) => r.flow.find((s: any) => s.key === key).count;

test('段階ごとの人数：後ろの段階に着いた人は前の段階も数え、最終面接の率は1次通過から', () => {
  const p = prepareMid(data());
  const r: any = midOverview({ p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true });
  assert.equal(count(r, 'reg'), 5);
  assert.equal(count(r, 'entry'), 5);
  assert.equal(count(r, 'doc'), 4); // 2,3,4(1次から),5
  assert.equal(count(r, 'docPass'), 3);
  assert.equal(count(r, 'first'), 3);
  assert.equal(count(r, 'firstPass'), 3);
  assert.equal(count(r, 'final'), 1);
  assert.equal(r.flow.find((s: any) => s.key === 'final').from, '1次通過');
  assert.equal(count(r, 'offer'), 2);
  assert.equal(count(r, 'accept'), 1);
  assert.equal(r.noFinal, 1);
});

test('絞り込み：事業部を選ぶと、その事業部の人だけを数える', () => {
  const p = prepareMid(data());
  const r: any = midOverview({ p, f: { fy: 2026, values: { dept: ['ジョブカン'] } }, minCellSize: 0, canSeeCost: true });
  assert.equal(count(r, 'reg'), 1);
  assert.equal(count(r, 'offer'), 1);
});

test('今年度を見るときの前年度は、データ基準日の1年前まで（同時期）', () => {
  const p = prepareMid(data({ asOf: '2026-04-30' }));
  const r: any = midOverview({ p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true });
  assert.equal(r.flow[0].prevCount, 0); // 2025-05-01 の人は、2025-04-30 より後なので比べない
});

test('目標（段階2）：目標が無い年度は「まだ」と返し、ある年度は達成率と段階ごとの目標人数を返す', () => {
  const none: any = midTarget({ p: prepareMid(data()), f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true });
  assert.equal(none.available, false);
  const p = prepareMid(data({ targets: { '2026': { byDept: { ゲーム: 4 }, stageRates: { accept: 50, offer: 100 } } } }));
  const r: any = midTarget({ p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true });
  assert.equal(r.overall.target, 4);
  assert.equal(r.overall.accepted, 1);
  assert.equal(r.overall.achievement, 25);
  const offer = r.stages.find((s: any) => s.key === 'offer');
  assert.equal(offer.target, 8); // 承諾4 ÷ 50%
});

test('予算（段階3）：費用を見られない権限には返さず、全体の費用はエントリー数の割合で配る', () => {
  const budget = {
    '2026': {
      total: 100,
      media: [
        { cat: '人材紹介', name: '紹介会社A', cost: 30 },
        { cat: '求人掲載', name: '直接応募', cost: 10 },
      ],
      others: [{ label: 'RPO', cost: 50, link: 'all' }],
      alloc: 'entries' as const,
      units: [{ stage: 'entry', label: 'エントリー単価', scope: 'all' as const, show: true }],
    },
  };
  const p = prepareMid(data({ budget }));
  const hiddenForStaff: any = midBudget({ p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: false });
  assert.equal(hiddenForStaff.suppressed, true);
  const r: any = midBudget({ p, f: { fy: 2026, values: {} }, minCellSize: 0, canSeeCost: true });
  assert.equal(r.kpi.spent, 90);
  assert.equal(r.kpi.rate, 90);
  // エントリー：紹介会社A 4人、直接応募 1人 → RPO 50万円を 40万円／10万円に配る
  const a = r.tables.minor.find((x: any) => x.name === '紹介会社A');
  assert.equal(a.cost, 70);
  assert.equal(a.units[0], 175000); // 70万円 ÷ 4人
  assert.equal(r.total.units[0], 180000); // 90万円 ÷ 5人
});

test('取り込み：新卒・テスト用を除き、★１次面接などの名前の揺れをそろえ、内定承諾を読む', () => {
  const steps = (i: number) => [`選考ステップ${i} ステップ名`, `選考ステップ${i} 日時(開始)`, `選考ステップ${i} 選考担当者 名前`, `選考ステップ${i} 結果連絡日時`, `選考ステップ${i} ステータス`];
  const header = ['候補者ID', '氏名', '求人ID', '管理用求人名', '登録日時', '応募日時', '経路名', '採用担当者1 名前', ...steps(1), ...steps(2), ...steps(3), '現在のステップ', '内定 状態', '内定日時', '内定 結果連絡日時'];
  const row = (o: Record<string, string>) => header.map((h) => o[h] ?? '');
  const rows = [
    header,
    row({ 候補者ID: '100', 氏名: '架空 一郎', 求人ID: '9', 管理用求人名: '【ゲーム】エンジニア', 登録日時: '2026/05/01 10:00', 応募日時: '2026/05/01 10:00', 経路名: '株式会社エージェントA(担当太郎)',
      '選考ステップ1 ステップ名': '書類選考', '選考ステップ1 ステータス': '通過', '選考ステップ1 結果連絡日時': '2026/05/03',
      '選考ステップ2 ステップ名': '★１次面接', '選考ステップ2 日時(開始)': '2026/05/10 13:00', '選考ステップ2 選考担当者 名前': '面接官X', '選考ステップ2 ステータス': '通過',
      '選考ステップ3 ステップ名': '内定', '選考ステップ3 日時(開始)': '2026/05/20', 現在のステップ: '内定', '内定 状態': '内定承諾後', 内定日時: '2026/05/20', '内定 結果連絡日時': '2026/05/25' }),
    row({ 候補者ID: '101', 氏名: '架空 二郎', 求人ID: '8', 管理用求人名: '【ゲーム】28卒』総合職', 応募日時: '2026/05/01' }),
    row({ 候補者ID: '102', 氏名: 'AZUテスト', 求人ID: '9', 管理用求人名: '【ゲーム】エンジニア', 応募日時: '2026/05/01' }),
    row({ 候補者ID: '103', 氏名: '架空 三郎', 求人ID: '9', 管理用求人名: '【ゲーム】エンジニア', 応募日時: '2026/05/02', 経路名: '直接応募',
      '選考ステップ1 ステップ名': '書類選考', '選考ステップ1 ステータス': '辞退' }),
  ];
  const masters = { jobCategory: new Map([['9', 'ゲーム（エンジニア）']]), routeType: new Map([['エージェントA', '紹介会社']]), excludeJobs: new Set<string>() };
  const r = convertJobcan([rows], masters, DEFAULT_RULES);
  assert.equal(r.candidates.length, 2);
  assert.deepEqual(r.skipped, { notMid: 1, test: 1, noDate: 0 });
  const c = r.candidates.find((x) => x.id === '100')!;
  assert.equal(c.dept, 'ゲーム');
  assert.equal(c.cat, 'ゲーム（エンジニア）');
  assert.equal(c.route, 'エージェントA');
  assert.equal(c.agent, '担当太郎');
  assert.equal(c.routeType, '紹介会社');
  assert.equal(c.steps.first?.by, '面接官X');
  assert.equal(c.steps.first?.r, 'pass');
  assert.equal(c.steps.accept?.d, '2026-05-25');
  assert.equal(c.state, '内定承諾');
  assert.ok(!JSON.stringify(r.candidates).includes('架空'), '氏名は残さない');
  assert.equal(r.candidates.find((x) => x.id === '103')!.state, '辞退');
  assert.deepEqual(splitRoute('株式会社〇〇(山田)'), { route: '〇〇', agent: '山田' });
});

// ---- 権限（API を通して確かめる） ----
const viewers: Record<string, Viewer> = {
  'd-staff': { uid: '11', email: 'staff@donuts.test', role: 'staff', clientId: 'donuts-mid' },
  'd-manager': { uid: '12', email: 'hr@donuts.test', role: 'manager', clientId: 'donuts-mid' },
  'g-manager': { uid: '13', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
};
async function withServer(fn: (get: (path: string, who: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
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
  const get = async (path: string, who: string) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: `Bearer ${who}` } });
    return { status: r.status, body: await r.json() };
  };
  try {
    await fn(get);
  } finally {
    server.close();
  }
}

test('DONUTS様の採用担当には、予算（費用）と担当者別（面接官の名前）が返らない', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/midOverview', 'd-staff')).status, 200);
    assert.equal((await get('/api/metrics/midBudget', 'd-staff')).status, 403);
    assert.equal((await get('/api/metrics/midPerson', 'd-staff')).status, 403);
    const m = await get('/api/metrics/midBudget', 'd-manager');
    assert.equal(m.status, 200);
    assert.equal(m.body.available, true);
  }));

test('ほかの会社の人は、DONUTS様の数字を見られない（指定しても自分の会社しか使わない）', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/midOverview?client=donuts-mid', 'g-manager')).status, 403);
    assert.equal((await get('/api/metrics/midOverview', 'g-manager')).status, 403);
    assert.equal((await get('/api/metrics/progress?client=genetec-28', 'd-manager')).status, 403);
  }));

test('候補者一覧は多くても300件までで、氏名は持たない', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/midList?fy=2025&view=entry', 'd-manager');
    assert.equal(r.status, 200);
    assert.ok(r.body.rows.length <= 300);
    assert.ok(r.body.count > 300);
    assert.deepEqual(Object.keys(r.body.rows[0]).sort(), ['cat', 'date', 'dept', 'id', 'route', 'status']);
  }));
