/**
 * DONUTS様 中途の架空データ（手元・デモ用）を作る。実在の人・求人とは関係ない。
 * 目標と予算のダミーは data/sample/donuts-mid-plan.json から入れる。
 *
 *   npm run sample:donuts --workspace api
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MidCandidate, MidStep } from '../src/midcareer.js';

const AS_OF = '2026-12-13';
const START = '2024-04-01';

// 決まった並びの乱数（何度作っても同じデータになる）
let seed = 20261213;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)];
const weighted = <T>(list: [T, number][]): T => {
  const sum = list.reduce((a, x) => a + x[1], 0);
  let v = rnd() * sum;
  for (const [x, w] of list) if ((v -= w) <= 0) return x;
  return list[list.length - 1][0];
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

const JOBS: { dept: string; cat: string; name: string; w: number; second: boolean }[] = [
  { dept: 'ゲーム', cat: 'ゲーム（エンジニア）', name: 'サーバーサイドエンジニア', w: 9, second: true },
  { dept: 'ゲーム', cat: 'ゲーム（エンジニア）', name: 'クライアントエンジニア（Unity）', w: 8, second: true },
  { dept: 'ゲーム', cat: 'ゲーム（クリエイター）', name: '3Dキャラクターモデラー', w: 6, second: false },
  { dept: 'ゲーム', cat: 'ゲーム（クリエイター）', name: 'ゲームプランナー', w: 7, second: true },
  { dept: 'ジョブカン', cat: 'IT・Web（営業／コンサル）', name: 'インサイドセールス', w: 10, second: false },
  { dept: 'ジョブカン', cat: 'IT・Web（営業／コンサル）', name: 'カスタマーサクセス', w: 8, second: false },
  { dept: 'ジョブカン', cat: 'IT・Web（エンジニア）', name: 'Webアプリケーションエンジニア', w: 9, second: true },
  { dept: 'ジョブカン', cat: 'IT・Web（エンジニア）', name: 'QAエンジニア', w: 4, second: false },
  { dept: 'ミクチャ', cat: 'IT・Web（エンジニア）', name: 'iOSエンジニア', w: 5, second: true },
  { dept: 'ミクチャ', cat: 'IT・Web（企画／マーケ）', name: 'ライバーマネージャー', w: 6, second: false },
  { dept: '出版', cat: 'IT・Web（企画／マーケ）', name: 'Web編集者', w: 3, second: false },
  { dept: 'コーポレート', cat: 'コーポレート', name: '経理', w: 3, second: true },
  { dept: 'コーポレート', cat: 'コーポレート', name: '人事（採用）', w: 3, second: true },
  { dept: 'BACKS', cat: 'IT・Web（エンジニア）', name: 'インフラエンジニア', w: 4, second: true },
];

// 経路：種類・名前・紹介会社の担当者・重み・書類通過率・内定承諾率
const ROUTES: { type: string; name: string; agents: string[]; w: number; doc: number; acc: number }[] = [
  { type: '紹介会社', name: '紹介会社A', agents: ['担当者a', '担当者b'], w: 14, doc: 0.16, acc: 0.6 },
  { type: '紹介会社', name: '紹介会社B', agents: ['担当者c', '担当者d', '担当者e'], w: 12, doc: 0.12, acc: 0.5 },
  { type: '紹介会社', name: '紹介会社C', agents: ['担当者f'], w: 8, doc: 0.22, acc: 0.78 },
  { type: '紹介会社', name: '紹介会社D', agents: ['担当者g'], w: 6, doc: 0.17, acc: 0.6 },
  { type: '紹介会社', name: '紹介会社E', agents: ['チーム'], w: 5, doc: 0.1, acc: 0.4 },
  { type: '紹介会社', name: '紹介会社F', agents: ['担当者h'], w: 3, doc: 0.15, acc: 0.6 },
  { type: '直接応募', name: '直接応募', agents: [''], w: 16, doc: 0.14, acc: 0.8 },
  { type: '掲載媒体', name: '媒体A', agents: [''], w: 8, doc: 0.07, acc: 0.8 },
  { type: '掲載媒体', name: '媒体B', agents: [''], w: 6, doc: 0.06, acc: 0.85 },
  { type: '掲載媒体', name: '媒体C', agents: [''], w: 4, doc: 0.12, acc: 0.85 },
  { type: 'DR', name: 'スカウト媒体A', agents: [''], w: 6, doc: 0.3, acc: 0.6 },
  { type: 'DR', name: 'スカウト媒体B', agents: [''], w: 3, doc: 0.25, acc: 0.55 },
  { type: '社員紹介', name: '社員紹介', agents: [''], w: 3, doc: 0.6, acc: 0.9 },
  { type: 'その他', name: 'その他', agents: [''], w: 3, doc: 0.05, acc: 0.6 },
];

// 学校（すべて架空）。偏差値表（外部データ）には一部の学校が載っていない
const GROUPS: [string, number, number, number][] = [
  // 大学群, 偏差値の下限, 上限, 学校の数
  ['難関国立', 62, 68, 4],
  ['上位私立', 58, 65, 6],
  ['中堅国公立', 52, 58, 6],
  ['中堅私立', 47, 55, 10],
  ['その他大学', 38, 48, 10],
];
const SCHOOLS: { school: string; dev: number; group: string; w: number }[] = [];
let sn = 1;
for (const [group, lo, hi, n] of GROUPS)
  for (let i = 0; i < n; i++) SCHOOLS.push({ school: `架空大学${String(sn++).padStart(2, '0')}`, dev: lo + Math.round(((hi - lo) * i) / Math.max(1, n - 1)), group, w: group === 'その他大学' ? 2 : 3 });
const OTHER_SCHOOLS = ['架空専門学校A', '架空専門学校B', '架空高等専門学校', '架空大学（海外）'];

const INTERVIEWERS = Array.from({ length: 22 }, (_, i) => `面接官${String(i + 1).padStart(2, '0')}`);
const FINAL_INTERVIEWERS = INTERVIEWERS.slice(0, 7);
const OWNERS = ['求人担当者1', '求人担当者2', '求人担当者3', '求人担当者4', '求人担当者5'];

// 月ごとの多さ（4月始まり）
const SEASON = [1.15, 1.0, 1.0, 1.08, 0.95, 0.95, 1.15, 1.0, 0.85, 0.95, 1.0, 1.25];

const out: MidCandidate[] = [];
let no = 100000;
for (let d = START; d <= AS_OF; d = addDays(d, 1)) {
  const m = Number(d.slice(5, 7));
  const fy = m >= 4 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1;
  const perDay = (fy === 2024 ? 7.6 : fy === 2025 ? 8.2 : 7.9) * SEASON[(m + 8) % 12];
  const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
  const n = Math.round(perDay * (weekday === 0 || weekday === 6 ? 0.45 : 1.2) * (0.7 + rnd() * 0.6));
  for (let k = 0; k < n; k++) out.push(make(d, fy));
}

function make(reg: string, fy: number): MidCandidate {
  const job = weighted(JOBS.map((j) => [j, j.w]));
  const route = weighted(ROUTES.map((r) => [r, r.w]));
  const c: MidCandidate = {
    id: String(no++),
    reg,
    dept: job.dept,
    job: `【${job.dept}】${job.name}`,
    cat: job.cat,
    routeType: route.type,
    route: route.name,
    ...(route.agents[0] ? { agent: pick(route.agents) } : {}),
    owner: OWNERS[JOBS.indexOf(job) % OWNERS.length],
    state: '選考中',
    current: '情報登録',
    steps: {},
    flow: [],
  };
  // 最終学歴：3%は学校名なし、6%は偏差値表に無い学校
  const v = rnd();
  if (v >= 0.03) c.school = v < 0.09 ? pick(OTHER_SCHOOLS) : weighted(SCHOOLS.map((x) => [x.school, x.w]));
  const schoolDev = SCHOOLS.find((x) => x.school === c.school)?.dev ?? 48;
  // 偏差値が高いほど書類が通りやすい（架空の傾向）
  const devBoost = 0.75 + (schoolDev - 40) / 40;
  const flow = c.flow!;
  const add = (name: string, times = 1) => {
    for (let i = 0; i < times; i++) flow.push(name);
  };
  const stop = (state: string) => {
    c.state = state;
    return c;
  };
  // その日がデータ基準日より後なら、まだ起きていない
  const future = (d: string) => d > AS_OF;
  /** 選考ステップを1つ進める。結果：通過・不通過・辞退。基準日より後の結果は「選考中」 */
  const step = (key: 'doc' | 'first' | 'second' | 'final', label: string, start: string, pass: number, decline: number, by?: string): MidStep | null => {
    if (future(start)) return null;
    const s: MidStep = { d: start, ...(by ? { by } : {}) };
    c.steps[key] = s;
    add(key === 'doc' ? '書類選考' : key === 'first' ? '1次面接' : key === 'second' ? '2次面接' : '最終面接');
    c.current = label;
    const n = addDays(start, key === 'doc' ? between(2, 9) : between(1, 6));
    if (future(n)) return s;
    s.n = n;
    const v = rnd();
    s.r = v < pass ? 'pass' : v < pass + decline ? 'decline' : 'fail';
    return s;
  };

  // 情報登録だけで止まる人（ごく少し）
  if (rnd() < 0.002) return c;
  c.entry = reg;
  c.current = 'エントリー';
  if (rnd() < 0.015) return stop('辞退');
  // カジュアル面談（紹介会社・スカウト経由で多い。2〜3回続けて行う人もいる）
  if (rnd() < (route.type === '紹介会社' || route.type === 'DR' ? 0.35 : 0.1)) add('カジュアル面談', weighted([[1, 70], [2, 25], [3, 5]]));

  const doc = step('doc', '書類選考', c.entry, Math.min(0.9, route.doc * devBoost * (fy === 2026 ? 0.97 : 1)), 0.02);
  if (!doc || !doc.r) return c;
  if (doc.r !== 'pass') return stop(doc.r === 'decline' ? '辞退' : '見送り');

  if (rnd() < 0.18) return stop('辞退'); // 書類通過後、面接を組む前に辞退
  if (job.cat.includes('エンジニア') && rnd() < 0.45) add('適性検査');
  // 1次面接（今年度は通過率が少し下がっている）
  const first = step('first', '★１次面接', addDays(doc.n!, between(2, 12)), fy === 2026 ? 0.43 : 0.5, 0.08, pick(INTERVIEWERS));
  if (!first || !first.r) return c;
  if (first.r !== 'pass') return stop(first.r === 'decline' ? '辞退' : '見送り');

  let last = first;
  if (job.second && rnd() < 0.75) {
    const second = step('second', '★２次面接', addDays(first.n!, between(3, 12)), 0.62, 0.08, pick(INTERVIEWERS));
    if (!second || !second.r) return c;
    if (second.r !== 'pass') return stop(second.r === 'decline' ? '辞退' : '見送り');
    last = second;
    if (job.dept === 'コーポレート' && rnd() < 0.4) add('3次面接');
  }
  // 最終面接の前に、もう一度カジュアル面談をはさむ人（条件のすり合わせなど）
  if (rnd() < 0.08) add('カジュアル面談');
  // 最終面接を受けずに内定する人（ごく少し）
  const skipFinal = rnd() < 0.03;
  if (!skipFinal) {
    if (rnd() < 0.12) return stop('辞退');
    const final = step('final', '最終面接', addDays(last.n!, between(3, 14)), 0.56, 0.06, pick(FINAL_INTERVIEWERS));
    if (!final || !final.r) return c;
    if (final.r !== 'pass') return stop(final.r === 'decline' ? '辞退' : '見送り');
    last = final;
    if (rnd() < 0.04) add('最終面接2');
  }
  if (rnd() < 0.06) return stop('見送り');
  const offerDay = addDays(last.n!, between(0, 4));
  if (future(offerDay)) return c;
  c.steps.offer = { d: offerDay };
  c.current = '内定';
  const answer = addDays(offerDay, between(3, 16));
  if (future(answer)) return c; // 返事待ち
  if (rnd() < route.acc) {
    c.steps.accept = { d: answer };
    c.current = '内定承諾後';
    return stop('内定承諾');
  }
  return stop('内定辞退');
}

const plan = JSON.parse(readFileSync(path.resolve(process.cwd(), 'data/sample/donuts-mid-plan.json'), 'utf8'));
const body = {
  asOf: AS_OF,
  sampleData: true,
  planNote: plan.planNote,
  external: { deviation: SCHOOLS.map(({ school, dev, group }) => ({ school, dev, group })) },
  targets: plan.targets,
  budget: plan.budget,
  candidates: out,
};
const file = path.resolve(process.cwd(), 'data/sample/donuts-mid.json');
writeFileSync(file, JSON.stringify(body));
console.log(`${out.length}人分の架空データを書き出しました: ${file}`);
