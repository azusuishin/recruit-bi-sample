/**
 * DONUTS様 28卒新卒の架空データ（手元・公開前の確認用）を作る。人・学校・経路はすべて架空。
 *   npm run sample:donuts-28 --workspace api
 */
import { writeFileSync } from 'node:fs';
import type { NgData, NgRow, NgStep } from '../src/clients/donuts-28/newgrad.js';

const AS_OF = '2026-12-24';
let seed = 20261224;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const weighted = <T>(list: [T, number][]): T => {
  let v = rnd() * list.reduce((a, x) => a + x[1], 0);
  for (const [x, w] of list) if ((v -= w) <= 0) return x;
  return list[list.length - 1][0];
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

const ROUTES: { name: string; big: string; w: number; q: number }[] = [
  { name: '直接応募', big: '直接応募', w: 30, q: 1.0 },
  { name: '紹介会社A', big: '人材紹介', w: 18, q: 1.1 },
  { name: '紹介会社B', big: '人材紹介', w: 14, q: 0.95 },
  { name: '紹介会社C', big: '人材紹介', w: 6, q: 1.2 },
  { name: '紹介会社D', big: '人材紹介', w: 4, q: 0.9 },
  { name: '専門媒体A', big: '専門媒体', w: 7, q: 1.15 },
  { name: 'スカウトA', big: 'スカウト', w: 6, q: 1.25 },
  { name: 'スカウトB', big: 'スカウト', w: 4, q: 1.05 },
  { name: 'ナビA', big: 'ナビ', w: 6, q: 0.7 },
  { name: '説明会', big: 'イベント・説明会', w: 3, q: 1.1 },
  { name: '社員紹介', big: '社員紹介', w: 1, q: 1.6 },
];
const JOBS: { job: string; areas: [string, number][]; w: number; task: number; second: number }[] = [
  { job: 'ビジネス', areas: [['東京', 1]], w: 44, task: 0, second: 0.45 },
  { job: 'エンジニア', areas: [['東京', 7], ['地方拠点A', 2], ['地方拠点B', 1]], w: 30, task: 0.85, second: 0.25 },
  { job: 'ゲーム', areas: [['東京', 1]], w: 17, task: 0.8, second: 0.3 },
  { job: '職種未定', areas: [['東京', 1]], w: 9, task: 0, second: 0 },
];
const UNIVS: { group: string; w: number; n: number }[] = [
  { group: '旧帝大・国公立上位', w: 12, n: 6 },
  { group: '早慶上位', w: 9, n: 3 },
  { group: '首都圏私立上位', w: 24, n: 6 },
  { group: '関西私立上位', w: 12, n: 4 },
  { group: 'その他国公立', w: 16, n: 9 },
  { group: 'その他私立', w: 24, n: 14 },
  { group: '高専・専門', w: 3, n: 3 },
];
const MONTHS: [string, number][] = [['2026-04', 38], ['2026-05', 62], ['2026-06', 118], ['2026-07', 150], ['2026-08', 132], ['2026-09', 116], ['2026-10', 172], ['2026-11', 158], ['2026-12', 92]];

/** 段階ごとの面接官（架空） */
const INTERVIEWERS: Record<string, [string, number][]> = {
  '★１次面接': [['面接官A', 9], ['面接官B', 7], ['面接官C', 6], ['面接官D', 4], ['面接官E', 2]],
  '★２次面接': [['面接官F', 3], ['面接官G', 2]],
  最終面接: [['面接官H', 5], ['面接官I', 2]],
};
// 面接官は別の乱数で決める（ほかの数字を変えないため）
let seed2 = 7;
const rnd2 = () => (seed2 = (seed2 * 48271) % 2147483647) / 2147483647;

const PREFS: [string, number][] = [['東京都', 34], ['神奈川県', 14], ['埼玉県', 9], ['千葉県', 9], ['大阪府', 9], ['京都府', 6], ['福岡県', 5], ['愛知県', 5], ['北海道', 5], ['宮城県', 4]];
const prefOf = () => {
  let v = rnd2() * PREFS.reduce((a, x) => a + x[1], 0);
  return (PREFS.find(([, w]) => (v -= w) <= 0) ?? PREFS[0])[0];
};

let school = 0;
const SCHOOLS = Object.fromEntries(UNIVS.map((u) => [u.group, Array.from({ length: u.n }, () => `架空${String(++school).padStart(2, '0')}大学`)]));

function build(i: number): NgRow {
  const intern = rnd() < 0.12;
  const month = weighted(MONTHS);
  const last = month === AS_OF.slice(0, 7) ? 23 : 28;
  const reg = `${month}-${String(between(1, last)).padStart(2, '0')}`;
  const j = weighted(JOBS.map((x) => [x, x.w] as [typeof x, number]));
  const r = weighted(ROUTES.map((x) => [x, x.w] as [typeof x, number]));
  const u = weighted(UNIVS.map((x) => [x, x.w] as [typeof x, number]));
  const steps: NgStep[] = [{ n: '情報登録' }];
  const row: NgRow = { p: `s${i}`, kind: intern ? 'intern' : 'main', job: intern && j.job === '職種未定' ? 'ビジネス' : j.job, area: weighted(j.areas), reg, route: r.name, school: SCHOOLS[u.group][Math.floor(rnd() * u.n)], univ: u.group, steps };
  if (rnd() < 0.05) return row;
  row.entry = addDays(reg, between(0, 3)) > AS_OF ? reg : addDays(reg, between(0, 3));
  steps.push({ n: 'エントリー' });
  if (rnd() < (intern ? 0.35 : 0.06)) return { ...row, pool: true };
  let day = row.entry;
  const q = r.q;
  /** 段階を1つ進める。結果の日が基準日より後なら選考中のまま。true なら通過 */
  const step = (n: string, pass: number, decline: number, wait: [number, number], date?: [number, number]): boolean => {
    const s: NgStep = { n };
    steps.push(s);
    if (date) {
      if (rnd() < 0.05 && Date.parse(AS_OF) - Date.parse(day) < 14 * 86400000) return false; // 予約前
      s.d = addDays(day, between(...date));
      if (s.d > addDays(AS_OF, 16)) {
        delete s.d;
        return false;
      }
      const by = INTERVIEWERS[n];
      if (by) {
        let v = rnd2() * by.reduce((a, x) => a + x[1], 0);
        s.by = [(by.find(([, w]) => (v -= w) <= 0) ?? by[0])[0]];
      }
      day = s.d;
    }
    const t = addDays(day, between(...wait));
    const v = rnd();
    if (t > AS_OF || (s.d && s.d >= AS_OF) || rnd() < 0.02) return false;
    s.r = v < pass ? 'pass' : v < pass + decline ? 'decline' : 'fail';
    s.t = t;
    day = t;
    return s.r === 'pass';
  };
  if (rnd() < 0.12) step('★面談　※追加ステップ用', 1, 0, [0, 1], [2, 8]);
  if (!step('★書類提出待ち', 0.5 * q, 0.34, [2, 26])) return row;
  if (!step('書類選考', 0.52 * q, 0.03, [1, 7])) return row;
  if (rnd() < j.task && !step('★課題選考', 0.62, 0.16, [5, 15])) return row;
  if (!step('★１次面接', 0.5 * q, 0.1, [1, 6], [4, 13])) return row;
  if (rnd() < j.second && !step('★２次面接', 0.55, 0.08, [1, 6], [4, 12])) return row;
  if (!step('最終面接', 0.6, 0.08, [1, 6], [5, 14])) return row;
  steps.push({ n: '内定' });
  row.offer = { d: day };
  const t = addDays(day, between(5, 28));
  if (t <= AS_OF) row.offer = { d: day, s: rnd() < 0.62 ? 'accept' : 'decline', t };
  return row;
}

const rows: NgRow[] = [];
for (let i = 1; i <= 1040; i++) rows.push(build(i));
// インターンのあと本選考に進んだ人、同じ人が2つの求人に応募した人（どちらも1人と数える）
for (const r of rows.filter((x) => x.kind === 'intern').slice(0, 14)) rows.push({ ...build(0), p: r.p, kind: 'main', pool: undefined, school: r.school, univ: r.univ });
for (const r of rows.filter((x) => x.kind === 'main' && !x.pool).slice(0, 18)) rows.push({ ...build(0), p: r.p, kind: 'main', pool: undefined, school: r.school, univ: r.univ });

for (const r of rows) if (rnd2() > 0.04) r.pref = prefOf();
// 同じ人の行は、同じ都道府県にそろえる
for (const r of rows) r.pref = rows.find((x) => x.p === r.p)!.pref;

const out: Omit<NgData, 'formula'> = { asOf: AS_OF, sample: true, routes: Object.fromEntries(ROUTES.map((r) => [r.name, { big: r.big, mid: r.name }])), rows };
writeFileSync('data/sample/donuts-28.json', JSON.stringify(out).replace(/\{"p":/g, '\n{"p":') + '\n');
console.log(`${rows.length}行を書き出しました`);
