/**
 * ジョブカン採用管理の候補者CSV（四半期ごとの「元データ」）を、中途採用BIが読む形に変える。
 * 個人情報（氏名・連絡先・職歴・コメント本文など）は読み込まない。出力先は GitHub に入らない data/private/。
 *
 * 使い方（森さん側で実行）:
 *   npm run import:jobcan --workspace api -- --client donuts-mid \
 *     --csv "元データ 202404-202406.csv,元データ 202407-202409.csv,…（古い順）" \
 *     --jobs 求人カテゴリ対応表.csv --routes 媒体名分解シート.csv [--exclude-jobs 新卒求人記載.csv] \
 *     [--plan 目標と予算.json] [--as-of 2026-12-13]
 *
 *   --jobs   … 1列目 求人ID、2列目 求人名、3列目 求人カテゴリ（④ 求人カテゴリ対応表）
 *   --routes … 1列目 経路（会社名）、2列目 経路の種類（③ 媒体名分解シート の 経路詳細名・経路種別名）
 *   --plan   … 目標（段階2）と予算（段階3）。省略すると data/sample/donuts-mid-plan.json のダミーを入れる
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv, readText } from './lib/csv.js';
import { convertJobcan, type Masters } from './lib/jobcan.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce<[string, string][]>((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] ?? '']);
    return acc;
  }, []),
);
if (!args.csv || !args.client) {
  console.error('--csv と --client を指定してください');
  process.exit(1);
}
if (!/^[a-z0-9-]+$/.test(args.client)) throw new Error('会社IDは英小文字・数字・ハイフンのみ');

const table = (file?: string) => (file ? parseCsv(readText(file)).filter((r) => r.some((c) => c.trim())) : []);
const masters: Masters = {
  jobCategory: new Map(table(args.jobs).slice(1).map((r) => [r[0].trim(), (r[2] ?? '').trim()] as [string, string]).filter(([, v]) => v)),
  routeType: new Map(table(args.routes).slice(1).map((r) => [r[0].normalize('NFKC').trim(), (r[1] ?? '').trim()] as [string, string]).filter(([, v]) => v)),
  excludeJobs: new Set(table(args['exclude-jobs']).slice(1).map((r) => r[0].trim()).filter(Boolean)),
};

const files = args.csv.split(',').map((f) => f.trim()).filter(Boolean);
const result = convertJobcan(files.map((f) => table(f)), masters);
const { candidates, skipped } = result;

// ログには件数と段階の名前だけを出す（候補者の中身は出さない）
console.log(`読み込んだファイル：${files.length}件、中途の候補者：${candidates.length}人`);
console.log(`除いた行：新卒・インターン ${skipped.notMid}、テスト用 ${skipped.test}、日付なし ${skipped.noDate}`);
console.log(`求人カテゴリが対応表に無い：${result.noCategory}人、経路の種類が対応表に無い：${result.noRouteType}人`);
if (result.unknownSteps.size) {
  console.log(`段階に当てはめなかったステップ名（選考フローのパターンには使います）：${[...result.unknownSteps].map(([k, n]) => `${k}（${n}）`).join('、')}`);
}

const planFile = args.plan || path.resolve(process.cwd(), 'data/sample/donuts-mid-plan.json');
const plan = existsSync(planFile) ? JSON.parse(readFileSync(planFile, 'utf8')) : {};
if (!args.plan) console.log('目標と予算：ダミー（data/sample/donuts-mid-plan.json）を入れました');

const asOf = args['as-of'] || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const outDir = path.resolve(process.cwd(), process.env.PRIVATE_DATA_DIR ?? 'data/private');
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `${args.client}.json`);
writeFileSync(
  out,
  JSON.stringify({ asOf, sampleData: false, planNote: plan.planNote ?? '', targets: plan.targets, budget: plan.budget, candidates }),
);
console.log(`書き出しました：${out}（KV の ${args.client}.json に入れると本番に出ます）`);
