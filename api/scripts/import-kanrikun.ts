/**
 * かんりくんの候補者一覧（CSV）を、BIが読む形に変える。
 * - 氏名・生年月日・評価者・コメントなど、集計に要らない列は読み込まない（個人情報を持たない）
 * - かんりくんのIDも持たず、取り込みのたびに通し番号を振り直す
 * - 出力先は GitHub に入らない data/private/（.gitignore 済み）
 *
 * 使い方:
 *   npm run import:kanrikun --workspace api -- --csv <候補者一覧.csv> --client genetec-28 \
 *     [--deviation <偏差値マスタ_出力結果.csv>] [--targets <職種別目標.csv>] [--past-accept <過去承諾学校.csv>]
 *     [--class-rules <初回エントリー分類.csv>] [--univ-overrides <大学群の追加・修正.csv>] [--as-of 2026-12-04]
 *   各CSVは「【28卒_株式会社ゼネテック】採用BI 入力シート」の同じ名前のタブ
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { hiramekiOf, latestJobType, type Candidate } from '../src/selection.js';
import { isNameColumn, isTestAccount, TEST_NAME_WORDS } from './lib/test-accounts.js';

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
const clientId = args.client;
if (!/^[a-z0-9-]+$/.test(clientId)) throw new Error('会社IDは英小文字・数字・ハイフンのみ');

/** Shift_JIS と UTF-8 のどちらでも読めるようにする */
function readText(file: string): string {
  const buf = readFileSync(file);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf).replace(/^﻿/, '');
  if (!utf8.includes('�')) return utf8;
  return new TextDecoder('shift_jis').decode(buf);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const norm = (s: string) => s.replace(/\s+/g, '').trim();
/** 「2026/04/10 15:09」などを「2026-04-10」に */
function toDate(v: string): string {
  const m = v.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

const rows = parseCsv(readText(args.csv)).filter((r) => r.some((c) => c.trim()));
const headerAt = rows.findIndex((r) => r.map(norm).includes('ID') && r.map(norm).includes('現在の選考段階'));
if (headerAt < 0) throw new Error('見出し行（ID・現在の選考段階）が見つかりません');
const header = rows[headerAt].map(norm);
// 氏名に「テスト」などが入っている人（ダミーのアカウント）は数えない。氏名は判定にだけ使い、残さない
const nameCols = header.map((h, i) => ({ h, i })).filter(({ h }) => isNameColumn(h)).map(({ i }) => i);
if (nameCols.length === 0) console.warn('注意：氏名の列が見つからないため、テスト用アカウントを除けません');
const allBody = rows.slice(headerAt + 1);
const body = allBody.filter((r) => !isTestAccount(nameCols.map((i) => r[i] ?? '')));
console.log(
  `テスト用として除いた人：${allBody.length - body.length}人（氏名に「${TEST_NAME_WORDS.join('」「')}」が入っている人。見た列：${nameCols.map((i) => `「${rows[headerAt][i]}」`).join('') || 'なし'}）`,
);

const col = (...names: string[]) => {
  for (const n of names) {
    const i = header.indexOf(norm(n));
    if (i >= 0) return i;
  }
  return -1;
};
const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

// 読み込む列（ここに無い列は捨てる）
const C = {
  status: col('現在の選考段階'),
  selectionState: col('選考状態', '選考状況'),
  jobType: col('希望職種（人事のみ記載）', '1次希望職種'),
  school: col('学校名'),
  faculty: col('学部名'),
  gender: col('性別'),
  pref: col('現住所都道府県', '現住所（都道府県）', '都道府県'),
  bunri: col('文理区分', '文理'),
  univGroup: col('大学群', '学校群'),
  referrer: col('紹介会社'),
  route: col('エントリー経路', '初回エントリー経路'),
  pastAccept: col('過去承諾学校（年度）', '過去承諾学校'),
};
// 希望職種の列（かんりくんでは面接ごとに「希望職種（人事のみ記載）」が並ぶ。1次・2次・最終…の順）。並び順＝選考の早い順として全部読む
// 名前が完全に一致する列だけを使う（「…コメント」の列や、学生が書く「希望職種」の列は使わない）
const JOB_TYPE_COL = '希望職種（人事のみ記載）';
const jobTypeCols = header.map((h, i) => ({ h, i })).filter(({ h }) => h === JOB_TYPE_COL).map(({ i }) => i);
if (jobTypeCols.length === 0 && C.jobType >= 0) jobTypeCols.push(C.jobType);
// 列の並びを確かめるため、見出しの名前だけをログに出す（上の行に区分名があれば一緒に出す。学生の値は出さない）
const groupRow = headerAt > 0 ? rows[headerAt - 1] : [];
console.log(
  `希望職種の列: ${jobTypeCols.map((i) => `${i + 1}列目「${rows[headerAt][i]}」${groupRow[i] ? `（区分「${groupRow[i]}」）` : ''}`).join('、') || 'なし'}`,
);

// 希望職種の列ごとに、書かれている値の種類と人数だけを出す（職種名は個人を特定しない。学生とは結びつけない）
const countValues = (i: number) => {
  const m = new Map<string, number>();
  for (const r of body) {
    if (r.every((v) => !v)) continue;
    const v = (r[i] ?? '').trim() || '（空欄）';
    m.set(v, (m.get(v) ?? 0) + 1);
  }
  const list = [...m].sort((a, b) => b[1] - a[1]);
  // 自由に書かれた長い文が並ぶのを避けるため、多い順に15種類まで・1つ40文字まで
  const shown = list.slice(0, 15).map(([v, n]) => `${v.length > 40 ? `${v.slice(0, 40)}…` : v} ${n}人`);
  return shown.join('、') + (list.length > 15 ? `、ほか${list.length - 15}種類` : '');
};
jobTypeCols.forEach((i, k) => console.log(`  希望職種の値（${k + 1}つ目・${i + 1}列目）: ${countValues(i)}`));
const selfJobTypeCol = header.indexOf('希望職種');
if (selfJobTypeCol >= 0) console.log(`  参考：「希望職種」（${selfJobTypeCol + 1}列目）の値: ${countValues(selfJobTypeCol)}`);

// 「〇〇・到達日」の列 = 到達点
const milestoneCols = header
  .map((h, i) => ({ name: h.endsWith('・到達日') ? h.slice(0, -'・到達日'.length) : '', i }))
  .filter((m) => m.name);

// 偏差値マスタ（大学名, 学部, …, 平均値）
const devMap = new Map<string, number>();
if (args.deviation) {
  const d = parseCsv(readText(args.deviation));
  const h = d[0].map(norm);
  const iu = h.indexOf('大学名');
  const ifa = h.indexOf('学部');
  const iav = h.indexOf('平均値');
  for (const r of d.slice(1)) {
    const v = Number(r[iav]);
    if (r[iu] && Number.isFinite(v)) devMap.set(`${norm(r[iu])}|${norm(r[ifa] ?? '')}`, v);
  }
}
const deviationOf = (school: string, faculty: string) => {
  // 「〇〇大学大学院」は「〇〇大学」として探す
  const s = norm(school).replace(/大学大学院$/, '大学');
  const f = norm(faculty).replace(/(学部|研究科)$/, '');
  return devMap.get(`${s}|${f}`) ?? devMap.get(`${s}|`) ?? null;
};

// 大学群（共通の対応表）。表に無い大学は、大学の種別（大学エリアリスト）で「その他国公立」「その他私立」に分ける
const univGroups = JSON.parse(readFileSync(path.resolve(process.cwd(), 'config/masters/univ-groups.json'), 'utf8')).map as Record<string, string>;
const univTypes = JSON.parse(readFileSync(path.resolve(process.cwd(), 'config/masters/univ-types.json'), 'utf8')).map as Record<string, string>;
const groupOf = (school: string) => {
  const s = norm(school).replace(/大学大学院$/, '大学');
  if (!s) return '';
  if (univGroups[s]) return univGroups[s];
  const t = univTypes[s] ?? '';
  return t === '国公立' ? 'その他国公立' : 'その他私立';
};

/** 2列のCSV（キー, 値）を読む。入力用スプレッドシートの各タブをCSVで書き出したもの */
function readPairs(file?: string): [string, string][] {
  if (!file) return [];
  return parseCsv(readText(file))
    .slice(1)
    .map((r) => [norm(r[0] ?? ''), (r[1] ?? '').trim()] as [string, string])
    .filter(([k, v]) => k && v && !k.startsWith('（記入例）'));
}
// 入力用スプレッドシート：初回エントリー分類（紹介会社名または経路 → 分類）と、大学群の追加・修正
const classRules = readPairs(args['class-rules']);
for (const [school, group] of readPairs(args['univ-overrides'])) univGroups[school] = group;
// 過去承諾学校（学校名, 年度）→ 学校ごとに「2024,2026」のような形にまとめる
const pastAcceptMap = new Map<string, string[]>();
for (const [school, year] of readPairs(args['past-accept'])) {
  pastAcceptMap.set(school, [...new Set([...(pastAcceptMap.get(school) ?? []), year])].sort());
}
// 職種ごとの目標数（職種, 目標数）
const targets = Object.fromEntries(readPairs(args.targets).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));

// 初回エントリー分類（計算式ファイルのルール）
const formula = JSON.parse(readFileSync(path.resolve(process.cwd(), `config/formulas/${clientId}.json`), 'utf8'));
type Rule = { class: string; referrerContains?: string[]; referrerNotEmpty?: boolean; routeIn?: string[] };
function classify(referrer: string, route: string): string {
  // 入力用スプレッドシートの表を先に見る（紹介会社名 → 経路の順）
  const ref = norm(referrer.split(/[（(]/)[0]);
  for (const key of [ref, norm(route)]) {
    if (!key) continue;
    const hit = classRules.find(([k]) => k === key) ?? classRules.find(([k]) => key.includes(k) || k.includes(key));
    if (hit) return hit[1];
  }
  for (const r of formula.firstEntryClass.rules as Rule[]) {
    if (r.referrerContains && r.referrerContains.some((k) => referrer.includes(k))) return r.class;
    if (r.referrerNotEmpty && referrer) return r.class;
    if (r.routeIn && r.routeIn.includes(route)) return r.class;
  }
  return formula.firstEntryClass.otherwise;
}

// 面接の開催日：かんりくんでは「1次面接予約」のように「・到達日」の付かない列に入っている（到達日は予約した日）
const eventCols = [...new Set((formula.stages as { attended?: { booked: string[] } }[]).flatMap((s) => s.attended?.booked ?? []))].map((name) => ({ name, i: col(name) }));

const candidates: Candidate[] = [];
for (const r of body) {
  const milestones: Record<string, string> = {};
  for (const m of milestoneCols) {
    const d = toDate(get(r, m.i));
    if (d) milestones[m.name] = d;
  }
  const eventDates: Record<string, string> = {};
  for (const e of eventCols) {
    const d = toDate(get(r, e.i));
    if (d) eventDates[e.name] = d;
  }
  const entryDate = milestones['エントリー'];
  if (!entryDate) continue; // エントリー日が無い行は数えない
  const school = get(r, C.school);
  const faculty = get(r, C.faculty);
  // 1次面接官：合否を付けた評価者（無ければ予約の評価者）
  const interviewer1 = ['1次面接合格', '1次面接不合格', '1次面接不参加', '1次面接予約']
    .map((m) => get(r, col(`${m}・評価者`)))
    .find((v) => v);
  // 初回エントリー経路：紹介会社経由なら紹介会社名（担当者名の括弧書きは外す）、それ以外はエントリー経路
  const referrer = get(r, C.referrer).split(/[（(]/)[0].trim();
  const route = referrer || get(r, C.route);
  const schoolKey = norm(school).replace(/大学大学院$/, '大学');
  candidates.push({
    id: '',
    entryDate,
    school,
    faculty,
    gender: get(r, C.gender),
    pref: get(r, C.pref),
    bunri: get(r, C.bunri),
    univGroup: get(r, C.univGroup) || groupOf(school),
    deviation: deviationOf(school, faculty),
    firstEntryClass: classify(get(r, C.referrer), get(r, C.route)),
    firstEntryRoute: route,
    status: get(r, C.status),
    selectionState: get(r, C.selectionState) || '選考中',
    hirameki: hiramekiOf(formula.hirameki, milestones),
    pastAccept: get(r, C.pastAccept) || pastAcceptMap.get(schoolKey)?.join(',') || 'なし',
    interviewer1: interviewer1 || undefined,
    jobType: latestJobType(jobTypeCols.map((i) => get(r, i))),
    jobTypeHistory: jobTypeCols.length > 1 ? jobTypeCols.map((i) => get(r, i)) : undefined,
    milestones,
    eventDates,
  });
}
candidates.sort((a, b) => a.entryDate.localeCompare(b.entryDate));
candidates.forEach((c, i) => (c.id = `C${String(i + 1).padStart(5, '0')}`));

const asOf = args['as-of'] || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const outDir = path.resolve(process.cwd(), 'data/private');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, `${clientId}.json`), JSON.stringify({ asOf, sampleData: false, targets, candidates }) + '\n');

// clients.json（実データ用）。サンプルの一覧を元に、この会社だけ実データ扱いにする
const clientsFile = path.join(outDir, 'clients.json');
const clients = existsSync(clientsFile)
  ? JSON.parse(readFileSync(clientsFile, 'utf8'))
  : JSON.parse(readFileSync(path.resolve(process.cwd(), 'data/sample/clients.json'), 'utf8'));
clients[clientId] = { ...(clients[clientId] ?? {}), dashboard: 'selection', formula: clientId };
if (clients[clientId].name) clients[clientId].name = String(clients[clientId].name).replace('（サンプル）', '');
writeFileSync(clientsFile, JSON.stringify(clients, null, 2) + '\n');

const noDev = candidates.filter((c) => c.deviation === null).length;
console.log(`取り込み: ${candidates.length}人（偏差値が見つからない人: ${noDev}人） → ${outDir}`);
// 開催日が読めているかを人数だけで確かめる（読めない人は、合否が付くまで参加に数えない）
for (const e of eventCols) {
  const booked = candidates.filter((c) => c.milestones[e.name]);
  const held = booked.filter((c) => c.eventDates?.[e.name]);
  console.log(
    `開催日（${e.name}）: 予約 ${booked.length}人のうち ${held.length}人で読めた（${asOf} より前 ${held.filter((c) => c.eventDates![e.name] < asOf).length}人、当日以降 ${held.filter((c) => c.eventDates![e.name] >= asOf).length}人）${e.i < 0 ? '　注意：列が見つからない' : ''}`,
  );
}
console.log(`到達点の列: ${milestoneCols.map((m) => m.name).join('、')}`);
