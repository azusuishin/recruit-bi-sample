/** DONUTS様 28卒新卒の計算（設定シートの 03_用語と計算の決まり）のテスト */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { baseOf, NG_METRICS, type NgFormula, type NgRow, type NgStep, parseNgQuery, prepareNewgrad, rateOf, STAGES } from '../src/clients/donuts-28/newgrad.js';
import { jsonDataSource } from '../src/data.js';
import { memorySettingsStore } from '../src/settings.js';

const formula = JSON.parse(readFileSync('config/formulas/donuts-28.json', 'utf8')) as NgFormula;
const TODAY = '2026-12-24';
let n = 0;
const row = (steps: NgStep[], more: Partial<NgRow> = {}): NgRow => ({ p: `t${++n}`, kind: 'main', job: 'ビジネス', reg: '2026-10-01', entry: '2026-10-01', route: '直接応募', steps, ...more });
const prep = (rows: NgRow[]) => prepareNewgrad({ asOf: TODAY, rows, routes: { 紹介会社A: { big: '人材紹介', mid: '紹介会社A' } }, formula });
const doc: NgStep[] = [{ n: '★書類提出待ち', r: 'pass' }, { n: '書類選考', r: 'pass' }];
const run = (metric: string, rows: NgRow[], query: Record<string, unknown> = {}) => {
  const p = prep(rows);
  return NG_METRICS[metric]({ p, q: parseNgQuery(query, p), minCellSize: 0, query }) as any;
};

test('1次合格率：結果が出た80人だけで割る（合格50・不合格20・辞退10・選考中20 → 50÷80）', () => {
  const past = { d: '2026-12-01' };
  const make = (k: number, s: Partial<NgStep>) => Array.from({ length: k }, () => row([...doc, { n: '★１次面接', ...past, ...s }]));
  const people = prep([...make(50, { r: 'pass' }), ...make(20, { r: 'fail' }), ...make(10, { r: 'decline' }), ...make(20, {})]).people.main;
  assert.deepEqual(rateOf(people, 'firstPass', 'firstGuide', 'settled'), { num: 50, den: 80, v: 62.5 });
  assert.deepEqual(rateOf(people, 'firstPass', 'firstGuide', 'all'), { num: 50, den: 100, v: 50 });
  // 選考中の20人は、書類までの率には入る。まるごと除く方では入らない
  assert.equal(rateOf(people, 'docPass', 'docSubmit', 'settled').den, 100);
  assert.equal(rateOf(people, 'docPass', 'docSubmit', 'closed').den, 30, '1次に合格して次の案内を待つ50人も選考中');
});

test('参加前：当日と未来の予約は参加前。昨日以前は参加。辞退した人は参加に数えない', () => {
  const at = (d: string, r?: NgStep['r']) => prep([row([...doc, { n: '★１次面接', d, r }])]).people.main[0];
  assert.equal(at('2026-12-24').wait, 'firstBefore');
  assert.equal(at('2026-12-24').at.firstAttend, undefined);
  assert.equal(at('2026-12-30').wait, 'firstBefore');
  assert.equal(at('2026-12-23').wait, 'firstResult');
  assert.ok(at('2026-12-23').at.firstAttend);
  assert.equal(at('2026-12-20', 'decline').at.firstAttend, undefined);
  assert.equal(prep([row([...doc, { n: '★１次面接' }])]).people.main[0].wait, 'firstBook', '日程が無ければ予約前');
});

test('後ろの段階に着いた人は前の段階も通過とみなす。課題・2次は、通った人だけ', () => {
  const [p] = prep([row([{ n: '最終面接', d: '2026-12-01', r: 'pass' }])]).people.main;
  for (const k of ['docGuide', 'docSubmit', 'docPass', 'firstAttend', 'firstPass', 'finalAttend', 'finalPass'] as const) assert.ok(p.at[k] !== undefined, k);
  assert.equal(p.at.task, undefined);
  assert.equal(p.at.secondPass, undefined);
  const [q] = prep([row([...doc, { n: '★課題選考' }, { n: '★２次面接', d: '2026-12-01', r: 'pass' }, { n: '最終面接' }])]).people.main;
  assert.ok(q.at.taskPass !== undefined, '課題の結果が空でも、面接に進んでいれば合格');
  assert.ok(q.at.secondPass !== undefined);
});

test('エントリー率は、待ちの区別が無いので全員で割る', () => {
  const people = prep([row(doc), row([], { entry: undefined }), row([], { entry: undefined, steps: [{ n: '情報登録' }] })]).people.main;
  assert.deepEqual(rateOf(people, 'entry', 'reg', 'settled'), { num: 1, den: 3, v: 33.3 });
});

test('最終面接の母数は直前の面接の合格者（2次がある人は2次、無い人は1次）', () => {
  assert.equal(baseOf('finalGuide', ['docPass', 'firstPass', 'secondPass', 'finalGuide']), 'prevPass');
  assert.equal(baseOf('finalAttend', ['firstPass', 'finalAttend']), 'prevPass');
  assert.equal(baseOf('firstGuide', ['docPass', 'task', 'taskPass', 'firstGuide']), 'docPass', '課題は通る人だけなので、1次の母数は書類合格');
  const first = { n: '★１次面接', d: '2026-11-01', r: 'pass' as const };
  const people = prep([
    row([...doc, first, { n: '最終面接', d: '2026-12-01' }]),
    row([...doc, first, { n: '★２次面接', d: '2026-11-10', r: 'fail' }]), // 2次で不合格：最終の母数に入らない
    row([...doc, first, { n: '★２次面接', d: '2026-11-10', r: 'pass' }, { n: '最終面接', d: '2026-12-01' }]),
    row([...doc, first]), // 次の案内待ち：まだ母数に入れない
  ]).people.main;
  assert.deepEqual(rateOf(people, 'finalGuide', 'prevPass', 'settled'), { num: 2, den: 2, v: 100 });
  assert.equal(rateOf(people, 'finalGuide', 'prevPass', 'all').den, 3);
});

test('途中の段階を省いた率は「○○への移行率」と呼び、決まりの率と区別する', () => {
  const names = (stages: string[]) => run('ngMonthly', [row(doc)], { stages }).stages.map((s: any) => s.rate);
  assert.deepEqual(names(['docPass', 'firstAttend', 'firstPass']), ['', '1次-参加への移行率', '1次-合格率']);
  assert.deepEqual(names(['docPass', 'firstGuide', 'firstBook', 'firstAttend']), ['', '1次-移行率', '1次-予約率', '1次-参加率']);
});

test('内定辞退は、内定した人だけ。承諾率は承諾待ちを外す', () => {
  const pre = [...doc, { n: '最終面接', d: '2026-11-01', r: 'pass' as const }, { n: '内定' }];
  const people = prep([row(pre, { offer: { s: 'accept' } }), row(pre, { offer: { s: 'decline' } }), row(pre, { offer: {} }), row([...doc, { n: '★１次面接', r: 'decline' }])]).people.main;
  assert.deepEqual(people.map((p) => p.end), ['内定承諾', '内定辞退', '選考中', '辞退']);
  assert.equal(people[2].wait, 'offerAnswer');
  assert.deepEqual(rateOf(people, 'accept', 'offer', 'settled'), { num: 1, den: 2, v: 50 });
});

test('同じ人は1人。いちばん先まで進んだ求人で数え、職種ごとの合計が全体と合う', () => {
  const rows = [row(doc, { p: 'same', job: 'ゲーム' }), row([...doc, { n: '★１次面接', d: '2026-12-01' }], { p: 'same', job: 'エンジニア', entry: '2026-11-05' }), row([], { p: 'same', kind: 'intern', entry: '2026-07-01' }), row(doc)];
  const jobs = run('ngJobs', rows, { kind: 'main' });
  assert.deepEqual(jobs.groups.map((g: any) => [g.key, g.counts[0]]).sort(), [['エンジニア', 1], ['ビジネス', 1]]);
  assert.equal(jobs.total.counts[0], 2);
  assert.equal(run('ngOverview', rows, { kind: 'all' }).total, 2, '合算でも同じ人は1人');
  assert.equal(run('ngOverview', rows, { kind: 'intern' }).total, 1);
  assert.deepEqual(run('ngMonthly', rows, { kind: 'main' }).groups.map((g: any) => [g.key, g.counts[0]]), [['2026-10', 2], ['2026-11', 0], ['2026-12', 0]]);
});

test('エリア（都道府県）と大学群で絞り込める。空は「不明」', () => {
  const rows = [row(doc, { pref: '東京都', univ: 'A群' }), row(doc, { pref: '北海道', univ: 'A群' }), row(doc)];
  assert.equal(run('ngOverview', rows, { pref: '北海道', univ: 'A群' }).total, 1);
  assert.deepEqual(run('ngStudents', rows).prefs.map((g: any) => g.key).at(-1), '不明');
});

test('イベント案内などの求人は母集団だけに数え、選考の率に入れない', () => {
  const rows = [row([...doc, { n: '内定' }], { pool: true, offer: { s: 'accept' } }), row(doc)];
  const o = run('ngOverview', rows, { stages: ['entry', 'docGuide', 'docPass', 'offer', 'accept'] });
  assert.deepEqual(o.flow.stages.map((s: any) => s.count), [2, 1, 1, 0, 0]);
  assert.equal(o.poolOnly, 1);
  assert.deepEqual(o.flow.stages[1].rate, { num: 1, den: 1, v: 100 });
});

test('面接官別：合格率は参加して結果が出た人だけで割る。2人で担当した面接は両方に数え、総計は人数で数える', () => {
  const at = (r: NgStep['r'], by: string[], d = '2026-12-01') => row([...doc, { n: '★１次面接', d, r, by }]);
  const t = run('ngPerson', [at('pass', ['あ', 'い']), at('fail', ['あ']), at('decline', ['あ']), at(undefined, ['あ']), at(undefined, ['あ'], '2026-12-30'), at('pass', [])]).stages[0];
  const a = t.rows.find((x: any) => x.label === 'あ');
  assert.deepEqual([a.assigned, a.attend, a.pass, a.waiting], [5, 3, 1, 1]);
  assert.deepEqual(a.rate, { num: 1, den: 2, v: 50 });
  assert.equal(t.rows.find((x: any) => x.label === 'い').assigned, 1);
  assert.equal(t.total.assigned, 6);
  assert.equal(t.noName, 1);
});

test('取り込んだデータに設定シートの内容があれば、そちらで段階を決める', () => {
  const rows = [row([{ n: '特別選考', d: '2026-12-01', r: 'pass' }])];
  assert.equal(prep(rows).people.main[0].at.firstPass, undefined);
  const p = prepareNewgrad({ asOf: TODAY, rows, routes: {}, formula, rules: { steps: { ...formula.steps, 特別選考: 'first' } } });
  assert.ok(p.people.main[0].at.firstPass);
});

test('架空データ：どの段階も後ろほど人数が減り、率は0〜100%、待ちの合計は選考中の人数と合う', () => {
  const p = jsonDataSource().newgrad('donuts-28')!;
  const need = STAGES.filter((s) => s.phase !== 'task' && s.phase !== 'second').map((s) => s.key);
  for (const kind of ['main', 'intern', 'all'])
    for (const mode of ['settled', 'closed', 'all']) {
      const o = NG_METRICS.ngOverview({ p, q: parseNgQuery({ kind, mode, stages: need }, p), minCellSize: 0, query: {} }) as any;
      const c = o.flow.stages.map((s: any) => s.count);
      assert.deepEqual(c, [...c].sort((a, b) => b - a));
      for (const s of o.flow.stages) if (s.rate?.v != null) assert.ok(s.rate.v >= 0 && s.rate.v <= 100 && s.rate.num <= s.rate.den);
      const waiting = o.flow.waits.reduce((a: number, w: any) => a + w.count, 0);
      const active = o.ends.find((e: any) => e.label === '選考中').count;
      const noStep = p.people[kind as 'main'].filter((x) => x.active && !x.wait).length;
      assert.equal(waiting + noStep, active);
    }
});

const viewers: Record<string, Viewer> = {
  staff: { uid: 'n1', email: 'hr@donuts.test', role: 'staff', clientId: 'donuts-28' },
  manager: { uid: 'n3', email: 'boss@donuts.test', role: 'manager', clientId: 'donuts-28' },
  mid: { uid: 'n2', email: 'mid@donuts.test', role: 'manager', clientId: 'donuts-mid' },
};
test('API：新卒の担当は新卒だけ、中途の担当は新卒を見られない。個人が分かる値は返さない', async () => {
  const app = createApp({
    data: jsonDataSource(),
    settings: memorySettingsStore(),
    verify: async (t) => {
      const v = viewers[t];
      if (!v) throw new Error('invalid');
      return { uid: v.uid, email: v.email, emailVerified: true, provider: 'password', claimRole: v.role, claimClientId: v.clientId };
    },
  });
  const server = app.listen(0);
  const get = async (p: string, who?: string) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/${p}`, { headers: who ? { authorization: `Bearer ${who}` } : {} });
    return { status: r.status, text: await r.text() };
  };
  try {
    for (const m of Object.keys(NG_METRICS)) {
      assert.equal((await get(`metrics/${m}?client=donuts-28`)).status, 401);
      const r = await get(`metrics/${m}?client=donuts-28`, 'staff');
      assert.equal(r.status, m === 'ngPerson' ? 403 : 200, m);
      assert.ok(!r.text.includes('面接官A'), `${m} で採用担当に面接官の名前が出ない`);
      assert.ok(!/"s\d+"/.test(r.text), `${m} に個人の鍵が出ない`);
      assert.equal((await get(`metrics/${m}?client=donuts-28`, 'mid')).status, 403);
    }
    const person = await get('metrics/ngPerson?client=donuts-28', 'manager');
    assert.equal(person.status, 200);
    assert.ok(person.text.includes('面接官A'), '上長には実名で出す');
    assert.equal((await get('metrics/midOverview?client=donuts-mid', 'staff')).status, 403);
    assert.equal((await get('metrics/progress?client=genetec-28', 'staff')).status, 403);
  } finally {
    server.close();
  }
});
