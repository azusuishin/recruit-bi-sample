/**
 * BIの型（機能の範囲とオプション）と、候補者データを年度ごとに置く形（案A）のテスト。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp, type Viewer } from '../src/app.js';
import { jsonDataSource, joinYearParts } from '../src/data.js';
import { allows, featuresOf } from '../src/features.js';
import { memorySettingsStore } from '../src/settings.js';

test('機能の範囲：右の範囲を選ぶと左の機能も使え、オプションは別に足す', () => {
  const ats = featuresOf(undefined);
  assert.deepEqual(ats, { range: 'ats', options: [] });
  assert.equal(allows(ats, 'midOverview'), true);
  assert.equal(allows(ats, 'midTarget'), false);
  const kpi = featuresOf({ features: { range: 'kpi', options: [] } });
  assert.equal(allows(kpi, 'midTarget'), true);
  assert.equal(allows(kpi, 'midBudget'), false);
  const full = featuresOf({ features: { range: 'kpi', options: [] } }, { range: 'budget', options: ['deviation'] });
  assert.equal(allows(full, 'midBudget'), true, '画面で保存した設定の方を使う');
  assert.equal(allows(full, 'midEducation'), true);
  assert.deepEqual(featuresOf({ features: { range: 'xx' } }), { range: 'ats', options: [] }, 'おかしな値なら基本の型');
});

test('新卒の画面は、機能の設定が無くても偏差値を使える（前から公開している会社の画面を変えない）', () => {
  assert.deepEqual(featuresOf({ dashboard: 'selection' }), { range: 'ats', options: ['deviation'] });
  assert.deepEqual(featuresOf({ dashboard: 'mid' }), { range: 'ats', options: [] }, '中途は今までどおり基本の型');
  assert.deepEqual(featuresOf({ dashboard: 'selection', features: { range: 'ats', options: [] } }), { range: 'ats', options: [] }, '使わないと書いた会社では使わない');
  assert.deepEqual(featuresOf({ dashboard: 'selection' }, { range: 'ats', options: [] }), { range: 'ats', options: [] }, '画面で外したら使わない');
});

const viewers: Record<string, Viewer> = {
  'd-manager': { uid: '1', email: 'hr@donuts.test', role: 'manager', clientId: 'donuts-mid' },
  editor: { uid: '2', email: 'editor@our-company.test', role: 'editor' },
  'g-manager': { uid: '3', email: 'hr@genetec.test', role: 'manager', clientId: 'genetec-28' },
};
async function withServer(fn: (call: (method: string, p: string, who: string, body?: unknown) => Promise<{ status: number; body: any }>) => Promise<void>, data = jsonDataSource()) {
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

test('ゼネテック様の会社一覧に features が無くても、学生別分析と偏差値の絞り込みが使える', () => {
  const base = jsonDataSource();
  const { features: _omit, ...genetec } = base.clients()['genetec-28'];
  const noFeatures = { ...base, clients: () => ({ ...base.clients(), 'genetec-28': genetec }) };
  return withServer(async (call) => {
    const me = await call('GET', '/api/me', 'g-manager');
    assert.deepEqual(me.body.clients[0].features.options, ['deviation']);
    assert.equal((await call('GET', '/api/metrics/studentBands', 'g-manager')).status, 200);
    const all = await call('GET', '/api/metrics/studentBands', 'g-manager');
    const narrowed = await call('GET', '/api/metrics/studentBands?devMin=60', 'g-manager');
    assert.notDeepEqual(narrowed.body, all.body, '偏差値の絞り込みが効く');
  }, noFeatures);
});

test('範囲を「ATSデータのみ」に戻すと、目標・予算・学歴の数字は返らない。戻せばまた返る', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/metrics/midTarget', 'd-manager')).status, 200);
    const save = (value: unknown) => call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'features', value });
    assert.equal((await save({ range: 'ats', options: [] })).status, 200);
    assert.equal((await call('GET', '/api/metrics/midTarget', 'd-manager')).status, 403);
    assert.equal((await call('GET', '/api/metrics/midBudget', 'd-manager')).status, 403);
    assert.equal((await call('GET', '/api/metrics/midEducation', 'd-manager')).status, 403);
    assert.equal((await call('GET', '/api/metrics/midOverview', 'd-manager')).status, 200, '基本の型はいつも使える');
    const opts = await call('GET', '/api/metrics/midOptions', 'd-manager');
    assert.deepEqual(opts.body.tabs, { targets: false, budget: false, education: false });
    assert.ok(!opts.body.dims.some((d: { key: string }) => d.key === 'devBand'), '偏差値の絞り込みも出さない');
    assert.equal((await save({ range: 'kpi', options: ['deviation'] })).status, 200);
    assert.equal((await call('GET', '/api/metrics/midTarget', 'd-manager')).status, 200);
    assert.equal((await call('GET', '/api/metrics/midBudget', 'd-manager')).status, 403);
    const me = await call('GET', '/api/me', 'd-manager');
    assert.deepEqual(me.body.clients[0].features, { range: 'kpi', options: ['deviation'] });
  }));

test('機能を変えられるのは自社担当・編集者だけ', () =>
  withServer(async (call) => {
    const r = await call('POST', '/api/settings', 'd-manager', { client: 'donuts-mid', section: 'features', value: { range: 'budget', options: [] } });
    assert.equal(r.status, 403);
    const bad = await call('POST', '/api/settings', 'editor', { client: 'donuts-mid', section: 'features', value: { range: 'all', options: [] } });
    assert.equal(bad.status, 400);
  }));

test('オプション「偏差値」：学校名を偏差値表と結び、偏差値帯ごとに数える', () =>
  withServer(async (call) => {
    const r = await call('GET', '/api/metrics/midEducation?fy=2025', 'd-manager');
    assert.equal(r.status, 200);
    assert.ok(r.body.coverage.rate > 80);
    assert.ok(r.body.coverage.missingSchools > 0);
    assert.equal(r.body.byBand[0].label, '65〜');
    const sum = r.body.byBand.reduce((n: number, x: { counts?: number[] }) => n + (x.counts?.[0] ?? 0), 0);
    assert.equal(sum, r.body.total.counts[0], '帯の合計は全体と同じ');
  }));

test('新卒：オプション「偏差値」を外すと学生別分析が返らない', () =>
  withServer(async (call) => {
    assert.equal((await call('GET', '/api/metrics/studentBands', 'g-manager')).status, 200);
    await call('POST', '/api/settings', 'editor', { client: 'genetec-28', section: 'features', value: { range: 'ats', options: [] } });
    assert.equal((await call('GET', '/api/metrics/studentBands', 'g-manager')).status, 403);
  }));

// ---- 年度ごとに置く（案A） ----
test('目次に years があれば年度ごとのファイルを合わせ、無ければ今までの1ファイルのまま', () => {
  const index = { asOf: '2026-12-13', years: [2025, 2026] };
  const parts: Record<string, unknown> = { 'x-fy2025.json': { candidates: [1, 2] }, 'x-fy2026.json': { candidates: [3] } };
  const joined = joinYearParts('x', index, (k) => parts[k]) as { candidates: number[] };
  assert.deepEqual(joined.candidates, [1, 2, 3]);
  const old = { asOf: '2026-12-13', candidates: [9] };
  assert.equal(joinYearParts('x', old, () => undefined), old);
  assert.throws(() => joinYearParts('x', { years: [2024] }, () => undefined), /年度ごとのファイルがありません/);
});

test('取り込み：今年度（締め後3か月は前年度も）だけ書き出し、締めた年度のファイルは書き換えない', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jobcan-'));
  const out = path.join(dir, 'private');
  const header = ['候補者ID', '氏名', '求人ID', '管理用求人名', '登録日時', '応募日時', '経路名', '最終学歴 学校名', '選考ステップ1 ステップ名', '選考ステップ1 ステータス'];
  const csv = (rows: string[][]) => [header, ...rows].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
  const row = (id: string, date: string) => [id, '架空 太郎', '9', '【ゲーム】エンジニア', date, date, '直接応募', '架空大学01', '書類選考', '通過'];
  const f1 = path.join(dir, 'q1.csv');
  writeFileSync(f1, csv([row('1', '2024/06/01'), row('2', '2025/05/01'), row('3', '2026/04/20')]));
  const run = (args: string[]) =>
    execFileSync('npx', ['tsx', 'scripts/import-jobcan.ts', '--client', 'donuts-mid', ...args], { env: { ...process.env, PRIVATE_DATA_DIR: out }, encoding: 'utf8' });

  // 最初にまとめて入れる
  run(['--csv', f1, '--fy', '2024,2025,2026', '--as-of', '2026-05-10']);
  const index = JSON.parse(readFileSync(path.join(out, 'donuts-mid.json'), 'utf8'));
  assert.deepEqual(index.years, [2024, 2025, 2026]);
  assert.ok(!JSON.stringify(index).includes('架空 太郎'));
  const fy2024 = statSync(path.join(out, 'donuts-mid-fy2024.json')).mtimeMs;

  // 5月（締め後3か月以内）：今年度と前年度だけ書き出す
  const f2 = path.join(dir, 'q2.csv');
  writeFileSync(f2, csv([row('2', '2025/05/01'), row('3', '2026/04/20'), row('4', '2026/05/09')]));
  const log = run(['--csv', f2, '--as-of', '2026-05-10']);
  assert.match(log, /2026年度：2人/);
  assert.match(log, /2025年度：1人/);
  assert.equal(statSync(path.join(out, 'donuts-mid-fy2024.json')).mtimeMs, fy2024, '締めた年度は書き換えない');

  // 8月：今年度だけ
  const log2 = run(['--csv', f2, '--as-of', '2026-08-01']);
  assert.match(log2, /2026年度：2人/);
  assert.doesNotMatch(log2, /2025年度：/);

  // 読み込むと、年度ごとのファイルを合わせた人数になる
  writeFileSync(path.join(out, 'clients.json'), JSON.stringify({ 'donuts-mid': { name: '架空', dashboard: 'mid', formula: 'donuts-mid' } }));
  const ds = jsonDataSource(undefined, out);
  assert.equal(ds.mid('donuts-mid')!.rows.length, 4);
});
