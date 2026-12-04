/**
 * かんりくんの候補者一覧（CSV）を、BIが読む形に変える。
 * - 氏名・生年月日・評価者・コメントなど、集計に要らない列は読み込まない（個人情報を持たない）
 * - かんりくんのIDも持たず、取り込みのたびに通し番号を振り直す
 * - 出力先は GitHub に入らない data/private/（.gitignore 済み）
 *
 * 使い方:
 *   npm run import:kanrikun --workspace api -- --csv <候補者一覧.csv> --client genetec-28 \
 *     [--deviation <偏差値マスタ_出力結果.csv>] [--as-of 2026-12-04]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import type { Candidate } from '../src/selection.js';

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
const body = rows.slice(headerAt + 1);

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
  school: col('学校名'),
  faculty: col('学部名'),
  gender: col('性別'),
  pref: col('現住所都道府県', '現住所（都道府県）', '都道府県'),
  bunri: col('文理区分', '文理'),
  univGroup: col('大学群', '学校群'),
  referrer: col('紹介会社'),
  route: col('エントリー経路', '初回エントリー経路'),
  hirameki: col('ひらめきテスト案内'),
  pastAccept: col('過去承諾学校（年度）', '過去承諾学校'),
};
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

// 初回エントリー分類（計算式ファイルのルール）
const formula = JSON.parse(readFileSync(path.resolve(process.cwd(), `config/formulas/${clientId}.json`), 'utf8'));
type Rule = { class: string; referrerContains?: string[]; referrerNotEmpty?: boolean; routeIn?: string[] };
function classify(referrer: string, route: string): string {
  for (const r of formula.firstEntryClass.rules as Rule[]) {
    if (r.referrerContains && r.referrerContains.some((k) => referrer.includes(k))) return r.class;
    if (r.referrerNotEmpty && referrer) return r.class;
    if (r.routeIn && r.routeIn.includes(route)) return r.class;
  }
  return formula.firstEntryClass.otherwise;
}

const candidates: Candidate[] = [];
for (const r of body) {
  const milestones: Record<string, string> = {};
  for (const m of milestoneCols) {
    const d = toDate(get(r, m.i));
    if (d) milestones[m.name] = d;
  }
  const entryDate = milestones['エントリー'];
  if (!entryDate) continue; // エントリー日が無い行は数えない
  const school = get(r, C.school);
  const faculty = get(r, C.faculty);
  candidates.push({
    id: '',
    entryDate,
    school,
    faculty,
    gender: get(r, C.gender),
    pref: get(r, C.pref),
    bunri: get(r, C.bunri),
    univGroup: get(r, C.univGroup),
    deviation: deviationOf(school, faculty),
    firstEntryClass: classify(get(r, C.referrer), get(r, C.route)),
    firstEntryRoute: get(r, C.route),
    status: get(r, C.status),
    hirameki: get(r, C.hirameki),
    pastAccept: get(r, C.pastAccept) || 'なし',
    milestones,
  });
}
candidates.sort((a, b) => a.entryDate.localeCompare(b.entryDate));
candidates.forEach((c, i) => (c.id = `C${String(i + 1).padStart(5, '0')}`));

const asOf = args['as-of'] || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const outDir = path.resolve(process.cwd(), 'data/private');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, `${clientId}.json`), JSON.stringify({ asOf, sampleData: false, candidates }) + '\n');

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
console.log(`到達点の列: ${milestoneCols.map((m) => m.name).join('、')}`);
