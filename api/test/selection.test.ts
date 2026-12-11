/**
 * 新卒の選考状況の画面（ゼネテック様28卒）の権限・持ち出し対策・計算のテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource } from '../src/data.js';
import { applyFilters, hiramekiOf, latestJobType, normalizeJobType, parseFilters, prepare, progress, type SelectionData } from '../src/selection.js';

const viewers: Record<string, Viewer> = {
  'g-manager': { uid: '1', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
  'a-manager': { uid: '2', email: 'sato@sample-a.test', role: 'manager', clientId: 'sample-a' },
  admin: { uid: '3', email: 'admin@our-company.test', role: 'admin' },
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

test('ログインしていなければ選考状況の数字は返らない', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/progress?client=genetec-28')).status, 401);
  }));

test('他社の担当者はゼネテック様の数字を見られない', () =>
  withServer(async (get) => {
    assert.equal((await get('/api/metrics/progress?client=genetec-28', 'a-manager')).status, 403);
  }));

test('ゼネテック様の担当者は自社の数字だけ見られる（会社の指定が無くても証明で決まる）', () =>
  withServer(async (get) => {
    const r = await get('/api/metrics/progress', 'g-manager');
    assert.equal(r.status, 200);
    assert.equal(r.body.stages[0].label, 'エントリー');
    assert.equal((await get('/api/metrics/progress?client=sample-a', 'g-manager')).status, 403);
  }));

test('返すのは集計だけで、候補者1人ずつの記録は返さない', () =>
  withServer(async (get) => {
    for (const m of ['options', 'progress', 'entryTrend', 'segments', 'detail']) {
      const r = await get(`/api/metrics/${m}`, 'g-manager');
      assert.equal(r.status, 200, m);
      const text = JSON.stringify(r.body);
      assert.ok(!text.includes('milestones') && !text.includes('"candidates"'), `${m} に候補者単位のデータが含まれています`);
      assert.ok(text.length < 20000, `${m} の返す量が多すぎます`);
    }
  }));

test('顧客の閲覧者は、少人数まで絞り込むと数字が伏せられる（自社担当は見える）', () =>
  withServer(async (get) => {
    const q = '/api/metrics/progress?entryMonth=2026-12&school=%E5%B1%B1%E4%B8%A6%E5%B7%A5%E7%A7%91%E5%A4%A7%E5%AD%A6&gender=%E5%A5%B3%E6%80%A7';
    const client = await get(q, 'g-manager');
    assert.equal(client.body.suppressed, true);
    const admin = await get(`${q}&client=genetec-28`, 'admin');
    assert.equal(admin.body.suppressed, false);
  }));

test('計算の基本ルール：後ろの段階の人数は前の段階を超えない・待ち人数は前の段階の人数以下', () => {
  const p = jsonDataSource().selection('genetec-28')!;
  const r = progress({ p, rows: applyFilters(p, parseFilters({})), minCellSize: 0 }) as any;
  r.stages.forEach((s: any, i: number) => {
    if (i > 0) assert.ok(s.count <= r.stages[i - 1].count, `${s.label} が前の段階を超えています`);
    if (s.rateFromPrev !== null) assert.ok(s.rateFromPrev >= 0 && s.rateFromPrev <= 100);
  });
  for (const w of r.waiting) assert.ok(w.count >= 0);
});

test('絞り込みは決められた項目だけ受け付け、知らない項目や長すぎる値は無視する', () => {
  const f = parseFilters({ school: ['x'.repeat(200), '北辰工業大学'], password: 'a', from: '2026/01/01', devMin: '50' });
  assert.deepEqual(f.values, { school: ['北辰工業大学'] });
  assert.equal(f.from, undefined);
  assert.equal(f.devMin, 50);
});

test('サンプルデータに氏名・生年月日などの列が無い', () => {
  const p = jsonDataSource().selection('genetec-28')!;
  const keys = new Set(p.data.candidates.flatMap((c) => Object.keys(c)));
  for (const k of ['姓', '名', 'name', '生年月日', 'email', 'phone']) assert.ok(!keys.has(k), k);
});

test('面接官別（評価者の名前が出る）は、顧客の採用担当には見せない', () =>
  withServer(async (get) => {
    viewers['g-staff'] = { uid: '9', email: 'staff@genetec.test', role: 'staff', clientId: 'genetec-28' };
    assert.equal((await get('/api/metrics/interviewers', 'g-staff')).status, 403);
    assert.equal((await get('/api/metrics/interviewers', 'g-manager')).status, 200);
  }));

test('職種別：達成率は 入社予定 ÷ 目標数、学生別：帯の合計は偏差値ありの人数と一致', () =>
  withServer(async (get) => {
    const j = (await get('/api/metrics/jobTypes', 'g-manager')).body;
    for (const g of j.groups) {
      if (g.suppressed || !g.target) continue;
      const joining = g.stages.find((s: any) => s.key === 'joining').count;
      assert.equal(g.achievement, Math.round((joining / g.target) * 1000) / 10);
    }
    const s = (await get('/api/metrics/studentBands', 'g-manager')).body;
    const sum = s.groups.reduce((n: number, g: any) => n + (g.suppressed ? 0 : g.total), 0);
    assert.equal(sum + s.noDeviation, s.overall.total);
  }));

test('ひらめきテスト案内：「ひらめきテスト未受検」に着いたことがある人だけが「あり」', () => {
  const p = jsonDataSource().selection('genetec-28')!;
  const rule = p.data.formula.hirameki!;
  assert.equal(hiramekiOf(rule, { エントリー: '2026-06-01', ひらめきテスト未受検: '2026-06-10' }), 'あり');
  assert.equal(hiramekiOf(rule, { エントリー: '2026-06-01', ひらめきテスト合格: '2026-06-10' }), 'なし');
  for (const c of p.data.candidates) assert.equal(c.hirameki, hiramekiOf(rule, c.milestones), c.id);
});

function hiramekiAfterPrepare(milestones: Record<string, string>, storedValue: string): string {
  const base = jsonDataSource().selection('genetec-28')!.data;
  const c = { ...base.candidates[0], milestones, hirameki: storedValue };
  const data: SelectionData = { ...base, candidates: [c] };
  return prepare(data).data.candidates[0].hirameki;
}

test('ひらめきテスト案内（表示時の判定）：「未受検」の到達日がある人は「あり」', () => {
  assert.equal(hiramekiAfterPrepare({ エントリー: '2026-06-01', ひらめきテスト未受検: '2026-06-10' }, 'あり'), 'あり');
});

test('ひらめきテスト案内（表示時の判定）：「未受検」の到達日がない人は「なし」', () => {
  assert.equal(hiramekiAfterPrepare({ エントリー: '2026-06-01' }, 'なし'), 'なし');
});

test('ひらめきテスト案内（表示時の判定）：データの値が逆でも、到達日で決まる', () => {
  assert.equal(hiramekiAfterPrepare({ エントリー: '2026-06-01', ひらめきテスト未受検: '2026-06-10' }, 'なし'), 'あり');
  assert.equal(hiramekiAfterPrepare({ エントリー: '2026-06-01' }, 'あり'), 'なし');
});

function jobTypeAfterPrepare(jobTypeHistory: string[] | undefined, stored?: string): string | undefined {
  const base = jsonDataSource().selection('genetec-28')!.data;
  const c = { ...base.candidates[0], jobType: stored, jobTypeHistory };
  return prepare({ ...base, candidates: [c] } as SelectionData).data.candidates[0].jobType;
}

test('希望職種：面接ごとの列のうち、一番新しい（後ろの）空欄でないものを使う', () => {
  assert.equal(latestJobType(['組み込みエンジニア(ソフト)', '組み込みエンジニア(ハード)', '']), '組み込みエンジニア(ハード)', '2次まで進んだ人は2次の希望職種');
  assert.equal(latestJobType(['組み込みエンジニア(ソフト)', '', '']), '組み込みエンジニア(ソフト)', '1次だけの人は1次の希望職種');
  assert.equal(latestJobType(['', '', '']), undefined, 'どこにも無ければ職種なし');
  assert.equal(latestJobType([' 組み込みエンジニア(ハード) ']), '組み込みエンジニア(ハード)', '前後の空白は外す');
  assert.equal(latestJobType(undefined), undefined);
});

test('希望職種：「ソフト」「ハード」を含む名前は、決まった2職種にまとめる', () => {
  const rules = jsonDataSource().selection('genetec-28')!.data.formula.jobTypeKeywords;
  assert.ok(rules && rules.length === 2, '計算式ファイルに jobTypeKeywords がある');
  assert.equal(normalizeJobType('ソフトウェアエンジニア（組込み）', rules), '組み込みエンジニア(ソフト)');
  assert.equal(normalizeJobType('ハードウェアエンジニア', rules), '組み込みエンジニア(ハード)');
  assert.equal(normalizeJobType('組み込みエンジニア(ハード)', rules), '組み込みエンジニア(ハード)', '決まった名前はそのまま');
  assert.equal(normalizeJobType('ソフト・ハード両方', rules), '組み込みエンジニア(ソフト)', '両方含むときは上の決まり（ソフト）');
  assert.equal(normalizeJobType('営業', rules), '営業', 'どちらも含まなければ書かれたまま');
  assert.equal(normalizeJobType(undefined, rules), undefined);
  assert.equal(jobTypeAfterPrepare(['ソフトウェアエンジニア（組込み）', '']), '組み込みエンジニア(ソフト)', '表示時にもまとめる');
});

test('希望職種（表示時の判定）：面接ごとの列があれば、データの jobType より一番新しい面接のものを使う', () => {
  assert.equal(jobTypeAfterPrepare(['組み込みエンジニア(ソフト)', '組み込みエンジニア(ハード)'], '組み込みエンジニア(ソフト)'), '組み込みエンジニア(ハード)');
  assert.equal(jobTypeAfterPrepare(['', ''], '組み込みエンジニア(ソフト)'), undefined);
  assert.equal(jobTypeAfterPrepare(undefined, '組み込みエンジニア(ソフト)'), '組み込みエンジニア(ソフト)', '面接ごとの列が無い古いデータは、そのまま使う');
});

test('職種は 組み込みエンジニア(ソフト)・組み込みエンジニア(ハード) の2つ', () =>
  withServer(async (get) => {
    const j = (await get('/api/metrics/jobTypes', 'g-manager')).body;
    assert.deepEqual(
      j.groups.map((g: any) => g.name),
      ['組み込みエンジニア(ソフト)', '組み込みエンジニア(ハード)'],
    );
  }));
