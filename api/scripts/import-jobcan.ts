/**
 * ジョブカン採用管理の候補者CSV（四半期ごとの「元データ」）を、中途採用BIが読む形に変える。
 * 個人情報（氏名・連絡先・職歴・コメント本文など）は読み込まない。出力先は GitHub に入らない data/private/。
 *
 * 使い方（森さん側で実行）:
 *   npm run import:jobcan --workspace api -- --client donuts-mid \
 *     --csv "元データ 202404-202406.csv,元データ 202407-202409.csv,…（古い順）" \
 *     --jobs 求人カテゴリ対応表.csv --routes 媒体名分解シート.csv [--exclude-jobs 新卒求人記載.csv] \
 *     [--deviation 偏差値表.csv] [--fy 2026] [--plan 目標と予算.json] [--as-of 2026-12-13]
 *
 *   データは年度ごと（4月始まり、情報登録日で分ける）のファイルに書き出す（案A）：
 *     <会社ID>.json          … 目次（データ基準日・年度の一覧・外部データなど）。毎回書き換える
 *     <会社ID>-fy<年度>.json … その年度の候補者。書き出すのは --fy の年度だけ
 *   --fy を省くと「今年度」と、年度を締めてから3か月の間（4〜6月）は「前年度」も書き出す。
 *   締めた年度のファイルは書き換えないので、読むだけになる。最初にまとめて入れるときは --fy 2024,2025,2026 のように指定する。
 *   --deviation … オプション「偏差値」の外部データ。1列目 学校名、2列目 偏差値、3列目 大学群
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

// 年度ごとに分ける
const startMonth = Number(args['start-month'] || 4);
const asOf = args['as-of'] || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const fyOf = (d: string) => (Number(d.slice(5, 7)) >= startMonth ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
const current = fyOf(asOf);
const monthsSinceClose = (Number(asOf.slice(5, 7)) - startMonth + 12) % 12; // 年度が始まってから何か月目か（0始まり）
const targetYears = args.fy ? args.fy.split(',').map((y) => Number(y.trim())).filter((y) => y > 2000) : [current, ...(monthsSinceClose < 3 ? [current - 1] : [])];
const outside = candidates.filter((c) => !targetYears.includes(fyOf(c.reg))).length;
if (outside) console.log(`書き出す年度（${targetYears.join('・')}年度）の外の候補者 ${outside}人は、ファイルを書き換えずにそのまま残します`);

// オプション「偏差値」の外部データ
const deviation = args.deviation
  ? table(args.deviation)
      .slice(1)
      .map((r) => ({ school: r[0].normalize('NFKC').trim(), dev: Number(r[1]), group: (r[2] ?? '').trim() || undefined }))
      .filter((x) => x.school && Number.isFinite(x.dev))
  : undefined;
if (deviation) console.log(`偏差値表：${deviation.length}校`);

// 目標と予算は画面から入力する。まとめて入れたいときだけ --plan で渡す
const plan = args.plan ? JSON.parse(readFileSync(args.plan, 'utf8')) : {};

const outDir = path.resolve(process.cwd(), process.env.PRIVATE_DATA_DIR ?? 'data/private');
mkdirSync(outDir, { recursive: true });
const indexFile = path.join(outDir, `${args.client}.json`);
const prev = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
const written: string[] = [];
for (const fy of targetYears) {
  const list = candidates.filter((c) => fyOf(c.reg) === fy);
  if (!list.length) {
    console.log(`${fy}年度：候補者がいないので書き出しません`);
    continue;
  }
  const key = `${args.client}-fy${fy}.json`;
  writeFileSync(path.join(outDir, key), JSON.stringify({ fy, importedAt: asOf, candidates: list }));
  written.push(key);
  console.log(`${fy}年度：${list.length}人 → ${key}`);
}
const years = [...new Set([...(Array.isArray(prev.years) ? prev.years : []), ...written.map((k) => Number(k.match(/fy(\d{4})/)![1]))])].sort();
writeFileSync(
  indexFile,
  JSON.stringify({
    asOf,
    sampleData: false,
    years,
    imported: { ...(prev.imported ?? {}), ...Object.fromEntries(written.map((k) => [k.match(/fy(\d{4})/)![1], asOf])) },
    planNote: plan.planNote ?? prev.planNote ?? '',
    targets: plan.targets ?? prev.targets,
    budget: plan.budget ?? prev.budget,
    external: { ...(prev.external ?? {}), ...(deviation ? { deviation } : {}) },
  }),
);
written.unshift(`${args.client}.json`);
console.log(`KV に入れるファイル：${written.join('、')}（締めた年度のファイルはそのまま）`);
