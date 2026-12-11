/**
 * 計算の速さのテスト。Cloudflare の無料プランは1回の計算時間が短いので、
 * 候補者が多い会社（2.5万人）でも、絞り込み1回分の集計が十分速く終わることを確かめる。
 * （CI の機械は遅いことがあるので、目安より余裕を持たせた上限にしている）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyFilters, parseFilters, prepare, SELECTION_METRICS } from '../src/selection.js';

test('2.5万人でも、指標1つの集計は速く終わる', () => {
  const base = JSON.parse(readFileSync('data/sample/genetec-28.json', 'utf8'));
  const formula = JSON.parse(readFileSync('config/formulas/genetec-28.json', 'utf8'));
  const candidates = Array.from({ length: 25000 }, (_, i) => ({ ...base.candidates[i % base.candidates.length], id: `C${i}` }));
  const p = prepare({ ...base, formula, candidates });
  for (const q of [{}, { gender: '男性' }]) {
    for (const [name, fn] of Object.entries(SELECTION_METRICS)) {
      fn({ p, rows: applyFilters(p, parseFilters(q)), minCellSize: 5 }); // 1回目は準備運動
      const t = performance.now();
      fn({ p, rows: applyFilters(p, parseFilters(q)), minCellSize: 5 });
      const ms = performance.now() - t;
      assert.ok(ms < 60, `${name} に ${ms.toFixed(1)} ミリ秒かかった（上限 60）`);
    }
  }
});
