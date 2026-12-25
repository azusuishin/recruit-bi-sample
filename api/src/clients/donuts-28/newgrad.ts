/**
 * DONUTS様 28卒新卒の採用BIの計算。
 * 元はジョブカンの候補者データ（1行＝1人×1求人、選考ステップが並ぶ）。段階の決め方・率の式は、
 * 設定シート「新卒DNT 採用BI 設定シート」の 03_用語と計算の決まり に沿う（docs/donuts-28.md）。
 *
 * - 人数で数える：同じ人（p が同じ行）は1人。いちばん先まで進んだ求人の行で代表する
 * - 後ろの段階に着いた人は、前の段階は通過したものとみなす（課題・2次面接は通る人だけの段階なので、みなさない）
 * - 率は「前の段階に着き、結果が出た人」だけで割る（選考中の人は、その段階の率からだけ外す）
 */
import { type FlowPerson, type FlowSettings, flowKinds, flowPatterns, parseFlowPreview } from '../../flow.js';

export type StepRole = 'reg' | 'entry' | 'docGuide' | 'docPass' | 'task' | 'first' | 'second' | 'final' | 'offer' | 'pattern' | 'ignore';
export type RateMode = 'settled' | 'closed' | 'all';

/** 1つの選考ステップ。名前は元データのまま（どの段階に当てはめるかは表示するときに決める） */
export interface NgStep {
  n: string;
  /** 日時(開始)＝面接などの予約日 */
  d?: string;
  /** 結果を連絡した日 */
  t?: string;
  /** 通過／不合格／辞退。無ければ選考中 */
  r?: 'pass' | 'fail' | 'decline';
  /** 面接官の名前（面接のステップだけ）。面接官別のページ（上長以上）でだけ使う */
  by?: string[];
}

/** 1人×1求人。氏名・連絡先・住所は持たない。p は同じ人をまとめる鍵（元の値に戻せない形） */
export interface NgRow {
  p: string;
  kind: 'main' | 'intern';
  /** イベント案内・長期インターン説明会の求人：母集団としてだけ数える */
  pool?: boolean;
  job: string;
  area?: string;
  reg: string;
  entry?: string;
  /** 経路名（紹介会社の担当者名は取り込みで外す） */
  route: string;
  /** 現住所の都道府県だけ（それより細かい住所は持たない） */
  pref?: string;
  school?: string;
  univ?: string;
  steps: NgStep[];
  offer?: { d?: string; s?: 'accept' | 'decline'; t?: string };
}

export interface NgFormula {
  status: string;
  rateMode: RateMode;
  smallRate: number;
  steps: Record<string, StepRole>;
  mainStages: StageKey[];
  flow: FlowSettings;
}

export interface NgData {
  asOf: string;
  sample?: boolean;
  rows: NgRow[];
  /** 経路名 → 大分類・中分類（設定シートの 12_経路の分類表） */
  routes: Record<string, { big: string; mid: string }>;
  /** 取り込んだときの設定シートの内容。あれば formula より優先する */
  rules?: Partial<Pick<NgFormula, 'steps' | 'rateMode' | 'mainStages'>>;
  formula: NgFormula;
}

export const PHASES = [
  { key: 'pool', label: '母集団' },
  { key: 'doc', label: '書類' },
  { key: 'task', label: '課題', optional: true },
  { key: 'first', label: '1次面接' },
  { key: 'second', label: '2次面接', optional: true },
  { key: 'final', label: '最終面接' },
  { key: 'offer', label: '内定' },
] as const;
type PhaseKey = (typeof PHASES)[number]['key'];

const iv = (k: 'first' | 'second' | 'final', l: string) =>
  [
    { key: `${k}Guide`, label: `${l}-案内`, rate: '移行率', phase: k },
    { key: `${k}Book`, label: `${l}-予約`, rate: '予約率', phase: k },
    { key: `${k}Attend`, label: `${l}-参加`, rate: '参加率', phase: k },
    { key: `${k}Pass`, label: `${l}-合格`, rate: '合格率', phase: k },
  ] as const;

/** 細かい段階（左から右へ） */
export const STAGES = [
  { key: 'reg', label: '情報登録', rate: '', phase: 'pool' },
  { key: 'entry', label: 'エントリー', rate: 'エントリー率', phase: 'pool' },
  { key: 'docGuide', label: '書類-案内', rate: '移行率', phase: 'doc' },
  { key: 'docSubmit', label: '書類-提出', rate: '提出率', phase: 'doc' },
  { key: 'docPass', label: '書類-合格', rate: '合格率', phase: 'doc' },
  { key: 'task', label: '課題-案内', rate: '移行率', phase: 'task' },
  { key: 'taskPass', label: '課題-合格', rate: '合格率', phase: 'task' },
  ...iv('first', '1次'),
  ...iv('second', '2次'),
  ...iv('final', '最終'),
  { key: 'offer', label: '内定', rate: '内定率', phase: 'offer' },
  { key: 'accept', label: '内定承諾', rate: '承諾率', phase: 'offer' },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];
const STAGE_KEYS = STAGES.map((s) => s.key) as StageKey[];
const INDEX = Object.fromEntries(STAGE_KEYS.map((k, i) => [k, i])) as Record<StageKey, number>;
const PHASE_OF = Object.fromEntries(STAGES.map((s) => [s.key, s.phase])) as Record<StageKey, PhaseKey>;
const OPTIONAL = new Set<PhaseKey>(PHASES.filter((p) => 'optional' in p).map((p) => p.key));

/** 待ちの種類。under はその待ちの人数を下に出す段階 */
export const WAITS = [
  { key: 'docSubmit', label: '提出待ち', under: 'docGuide' },
  { key: 'docResult', label: '結果待ち', under: 'docSubmit' },
  { key: 'docNext', label: '次の案内待ち', under: 'docPass' },
  { key: 'taskResult', label: '結果待ち', under: 'task' },
  ...(['first', 'second', 'final'] as const).flatMap((k) => [
    { key: `${k}Book`, label: '予約前', under: `${k}Guide` },
    { key: `${k}Before`, label: '参加前', under: `${k}Book` },
    { key: `${k}Result`, label: '結果待ち', under: `${k}Attend` },
    { key: `${k}Next`, label: '次の案内待ち', under: `${k}Pass` },
  ]),
  { key: 'offerAnswer', label: '承諾待ち', under: 'offer' },
] as { key: string; label: string; under: StageKey }[];
const WAIT_KEYS = new Set(WAITS.map((w) => w.key));

/** 計算しやすい形にした1人分 */
export interface NgPerson {
  row: NgRow;
  routeBig: string;
  routeMid: string;
  entryMonth: string;
  /** 段階に着いた日（着いていなければ無い）。日付が分からないときは、次に分かる日 */
  at: Partial<Record<StageKey, string>>;
  /** まだ選考中（不合格・辞退・承諾・内定辞退のどれでもない） */
  active: boolean;
  /** 最終面接の直前の面接に合格したか（2次がある人は2次、無い人は1次） */
  prevPass: boolean;
  wait?: string;
  /** 最後に動いた日 */
  moved: string;
  end: '選考中' | '不合格' | '辞退' | '内定辞退' | '内定承諾';
  seq: string[];
}

export interface NgPrepared {
  data: NgData;
  /** 見方（本選考・インターン・合算）ごとの、1人1行にしたもの */
  people: Record<Kind, NgPerson[]>;
}
export type Kind = 'main' | 'intern' | 'all';

/** 比べるための形：全角・半角をそろえ、★と空白を外す */
export const normStep = (s: string) => s.normalize('NFKC').replace(/[★☆\s]/g, '');
/** 画面に出す名前：★と「※追加ステップ用」を外す */
const flowName = (s: string) => normStep(s).replace(/※.*$/, '');

const INTERVIEWS = ['first', 'second', 'final'] as const;

export function personOf(row: NgRow, data: NgData, roles: Map<string, StepRole>): NgPerson {
  const today = data.asOf;
  const by = new Map<StepRole, NgStep>();
  const seq: string[] = [];
  let failed = false;
  let declined = false;
  let moved = row.entry ?? row.reg;
  if (!row.pool)
    for (const s of row.steps) {
      const role = roles.get(normStep(s.n)) ?? 'pattern';
      if (role === 'ignore') continue;
      if (role !== 'reg' && role !== 'entry' && role !== 'docGuide' && role !== 'offer') seq.push(role === 'task' ? '課題選考' : flowName(s.n));
      for (const d of [s.d, s.t]) if (d && d <= today && d > moved) moved = d;
      if (role === 'pattern') {
        if (s.r === 'decline') declined = true;
        continue;
      }
      if (s.r === 'fail') failed = true;
      if (s.r === 'decline') declined = true;
      // 同じ段階が2回あるとき（課題が2つなど）は、先に進んだ方を使う
      const had = by.get(role);
      if (!had || (s.r === 'pass' && had.r !== 'pass')) by.set(role, s);
    }
  const own: Partial<Record<StageKey, string>> = { reg: row.reg };
  if (row.entry || by.has('entry')) own.entry = row.entry ?? row.reg;
  const day = (s: NgStep) => s.t ?? s.d ?? '';
  const guide = by.get('docGuide');
  if (guide) own.docGuide = guide.d ?? '';
  if (guide?.r === 'pass') own.docSubmit = day(guide);
  const doc = by.get('docPass');
  if (doc) own.docSubmit ??= doc.d ?? '';
  if (doc?.r === 'pass') own.docPass = day(doc);
  const task = by.get('task');
  if (task) own.task = task.d ?? '';
  if (task?.r === 'pass') own.taskPass = day(task);
  for (const k of INTERVIEWS) {
    const s = by.get(k);
    if (!s) continue;
    own[`${k}Guide`] = '';
    if (s.d) own[`${k}Book`] = '';
    // 参加＝日時が昨日以前で、辞退していない人。当日は参加前
    if (s.d && s.d < today && s.r !== 'decline') own[`${k}Attend`] = s.d;
    if (s.r === 'pass') own[`${k}Pass`] = day(s);
  }
  const offered = !row.pool && (by.has('offer') || !!row.offer);
  if (offered) own.offer = row.offer?.d ?? (by.get('offer') ? day(by.get('offer')!) : '');
  if (offered && row.offer?.s === 'accept') own.accept = row.offer.t ?? row.offer.d ?? '';

  // 後ろの段階に着いた人は、前の段階も通ったものとみなす。日付が無い段階は、次に分かる日を使う
  const at: NgPerson['at'] = {};
  let later = false;
  let laterDay = '';
  for (let i = STAGE_KEYS.length - 1; i >= 0; i--) {
    const k = STAGE_KEYS[i];
    const phase = PHASE_OF[k];
    const has = own[k] !== undefined;
    // 課題・2次は通る人だけの段階：その段階のステップがある人だけ、中の細かい段階をみなす
    const imply = OPTIONAL.has(phase) ? by.has(phase === 'task' ? 'task' : 'second') : true;
    if (!has && !(later && imply)) continue;
    const d = own[k] || laterDay || moved;
    at[k] = d;
    laterDay = laterDay && laterDay < d ? laterDay : d;
    later = true;
  }
  const accepted = at.accept !== undefined;
  const offerDeclined = offered && !accepted && (row.offer?.s === 'decline' || declined);
  const end = accepted ? '内定承諾' : offerDeclined ? '内定辞退' : declined ? '辞退' : failed ? '不合格' : '選考中';
  const active = end === '選考中' && !row.pool;
  const prevPass = by.has('second') ? at.secondPass !== undefined : at.firstPass !== undefined;

  let wait: string | undefined;
  if (active) {
    if (at.offer !== undefined) wait = 'offerAnswer';
    else {
      for (const k of ['final', 'second', 'first'] as const) {
        if (at[`${k}Guide`] === undefined || (k !== 'final' && !by.has(k))) continue;
        const s = by.get(k);
        wait = at[`${k}Pass`] !== undefined ? `${k}Next` : at[`${k}Attend`] !== undefined ? `${k}Result` : s?.d ? `${k}Before` : `${k}Book`;
        break;
      }
      if (!wait) {
        if (at.task !== undefined && at.taskPass === undefined) wait = 'taskResult';
        else if (at.docPass !== undefined) wait = 'docNext';
        else if (at.docSubmit !== undefined) wait = 'docResult';
        else if (at.docGuide !== undefined) wait = 'docSubmit';
      }
    }
  }
  const r = data.routes[row.route];
  return {
    row,
    routeBig: r?.big ?? '不明・その他',
    routeMid: r?.mid ?? (row.route || '不明'),
    entryMonth: (row.entry ?? row.reg).slice(0, 7),
    at,
    active,
    prevPass,
    wait,
    moved,
    end,
    seq,
  };
}

const depth = (p: NgPerson) => STAGE_KEYS.reduce((n, k, i) => (p.at[k] !== undefined ? i : n), 0);

/** 同じ人の行を1つにまとめる。いちばん先まで進んだ行（同じなら新しい行）で代表し、エントリーはいちばん早い日にする */
function onePerPerson(list: NgPerson[]): NgPerson[] {
  const by = new Map<string, NgPerson[]>();
  for (const p of list) by.set(p.row.p, [...(by.get(p.row.p) ?? []), p]);
  return [...by.values()].map((rows) => {
    if (rows.length === 1) return rows[0];
    const best = rows.reduce((a, b) => {
      const d = depth(b) - depth(a) || Number(!!a.row.pool) - Number(!!b.row.pool) || Number(b.active) - Number(a.active);
      return d > 0 || (d === 0 && b.moved > a.moved) ? b : a;
    });
    const reg = rows.map((r) => r.at.reg!).sort()[0];
    const entry = rows.map((r) => r.at.entry).filter((x): x is string => !!x).sort()[0];
    return { ...best, at: { ...best.at, reg, ...(entry ? { entry } : {}) }, entryMonth: (entry ?? reg).slice(0, 7) };
  });
}

export function prepareNewgrad(data: NgData): NgPrepared {
  const roles = new Map(Object.entries(data.rules?.steps ?? data.formula.steps).map(([k, v]) => [normStep(k), v]));
  const all = data.rows.map((r) => personOf(r, data, roles));
  return {
    data,
    people: {
      main: onePerPerson(all.filter((p) => p.row.kind === 'main')),
      intern: onePerPerson(all.filter((p) => p.row.kind === 'intern')),
      all: onePerPerson(all),
    },
  };
}

/* ---------- 絞り込み ---------- */
export const DIMS = [
  { key: 'job', label: '職種', get: (p: NgPerson) => p.row.job },
  { key: 'area', label: '拠点', get: (p: NgPerson) => p.row.area ?? '（拠点なし）' },
  { key: 'routeBig', label: '経路（大分類）', get: (p: NgPerson) => p.routeBig },
  { key: 'route', label: '経路', get: (p: NgPerson) => p.routeMid },
  { key: 'entryMonth', label: 'エントリー月', get: (p: NgPerson) => p.entryMonth },
  { key: 'pref', label: '都道府県', get: (p: NgPerson) => p.row.pref ?? '不明' },
  { key: 'univ', label: '大学群', get: (p: NgPerson) => p.row.univ ?? '不明' },
  { key: 'school', label: '学校名', get: (p: NgPerson) => p.row.school ?? '不明' },
  { key: 'end', label: 'いまの状態', get: (p: NgPerson) => p.end },
] as const;

export interface NgQuery {
  kind: Kind;
  mode: RateMode;
  stages: StageKey[];
  values: Record<string, string[]>;
  from?: string;
  to?: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter((x): x is string => typeof x === 'string' && x.length <= 100).slice(0, 200);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseNgQuery(q: Record<string, unknown>, p: NgPrepared): NgQuery {
  const { formula, rules } = p.data;
  const kind = (['main', 'intern', 'all'] as const).find((k) => k === q.kind) ?? 'main';
  const mode = (['settled', 'closed', 'all'] as const).find((k) => k === q.mode) ?? rules?.rateMode ?? formula.rateMode;
  const asked = new Set(list(q.stages));
  const stages = STAGE_KEYS.filter((k) => asked.has(k));
  const values: Record<string, string[]> = {};
  for (const d of DIMS) {
    const v = [...new Set(list(q[d.key]))].sort();
    if (v.length) values[d.key] = v;
  }
  const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : undefined);
  return { kind, mode, stages: stages.length > 1 ? stages : (rules?.mainStages ?? formula.mainStages), values, from: day(q.from), to: day(q.to) };
}

function select(p: NgPrepared, q: NgQuery, without?: string): NgPerson[] {
  const dims = DIMS.filter((d) => d.key !== without && q.values[d.key]).map((d) => ({ get: d.get, set: new Set(q.values[d.key]) }));
  return p.people[q.kind].filter((x) => {
    const e = x.at.entry ?? x.at.reg!;
    return (!q.from || e >= q.from) && (!q.to || e <= q.to) && dims.every((d) => d.set.has(d.get(x)));
  });
}

/* ---------- 人数と率 ---------- */
/** この段階の率の分母にする段階。同じまとまりの1つ前、無ければ、通る人だけの段階（課題・2次）を飛ばした1つ前 */
export function baseOf(stage: StageKey, shown: StageKey[]): StageKey | 'prevPass' | null {
  const before = shown.filter((k) => INDEX[k] < INDEX[stage]);
  const same = before.filter((k) => PHASE_OF[k] === PHASE_OF[stage]).at(-1);
  if (same) return same;
  // 最終面接は、直前の面接（2次がある人は2次、無い人は1次）の合格者から
  const last = before.at(-1);
  if (PHASE_OF[stage] === 'final' && (last === 'firstPass' || last === 'secondPass')) return 'prevPass';
  return before.filter((k) => !OPTIONAL.has(PHASE_OF[k])).at(-1) ?? null;
}

export interface Rate {
  num: number;
  den: number;
  v: number | null;
}
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/** 率＝進んだ人 ÷ 前の段階の人。母数の決め方は mode で変わる */
export function rateOf(people: NgPerson[], stage: StageKey, base: StageKey | 'prevPass', mode: RateMode): Rate {
  // エントリーと書類の案内には「待ち」の区別が無いので、全員で割る
  const noWait = stage === 'entry' || stage === 'docGuide';
  let num = 0;
  let den = 0;
  for (const p of people) {
    if (!(base === 'prevPass' ? p.prevPass : p.at[base] !== undefined)) continue;
    const reached = p.at[stage] !== undefined;
    if (mode === 'closed' && p.active) continue;
    if (mode === 'settled' && !noWait && !reached && p.active) continue;
    // 母集団だけの求人（イベント案内など）は、選考の率には入れない
    if (!reached && p.row.pool && stage !== 'entry') continue;
    den++;
    if (reached) num++;
  }
  return { num, den, v: pct(num, den) };
}

interface Group {
  label: string;
  counts: number[];
  rates: (Rate | null)[];
}
function groupOf(label: string, people: NgPerson[], q: NgQuery): Group {
  return {
    label,
    counts: q.stages.map((s) => people.reduce((n, p) => n + (p.at[s] !== undefined ? 1 : 0), 0)),
    rates: q.stages.map((s) => {
      const b = baseOf(s, q.stages);
      return b ? rateOf(people, s, b, q.mode) : null;
    }),
  };
}
function groupBy(people: NgPerson[], get: (p: NgPerson) => string) {
  const m = new Map<string, NgPerson[]>();
  for (const p of people) {
    const k = get(p);
    const l = m.get(k);
    if (l) l.push(p);
    else m.set(k, [p]);
  }
  return m;
}
/** 人数の多い順。「不明」は最後 */
const bySize = (a: [string, NgPerson[]], b: [string, NgPerson[]]) => Number(/^不明/.test(a[0])) - Number(/^不明/.test(b[0])) || b[1].length - a[1].length || a[0].localeCompare(b[0], 'ja');

/**
 * 画面に出す段階と、率の名前。
 * 細かい段階を省いて1つ前からの率になっていないとき（例：書類合格 → 1次参加）は、
 * 決まりの「1次参加率」（予約した人のうち参加した人）と取り違えないよう「1次-参加への移行率」と呼ぶ
 */
const stageInfo = (q: NgQuery) =>
  q.stages.map((k) => {
    const s = STAGES[INDEX[k]];
    const base = baseOf(k, q.stages);
    const exact = base === baseOf(k, STAGE_KEYS);
    const head = s.label.includes('-') ? `${s.label.split('-')[0]}-` : '';
    return { ...s, rate: !base ? '' : exact ? `${head}${s.rate}` : `${s.label}への移行率`, base: labelOfBase(base) };
  });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));

/** データのある最初の月から基準日の月まで、抜けなく並べる */
function monthsOf(people: NgPerson[], asOf: string): string[] {
  const first = people.map((p) => p.entryMonth).sort()[0];
  if (!first) return [];
  const out: string[] = [];
  let [y, m] = first.split('-').map(Number);
  for (let s = first; s <= asOf.slice(0, 7) && out.length < 60; s = `${y}-${String(m).padStart(2, '0')}`) {
    out.push(s);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
  return out;
}

type Ctx = { p: NgPrepared; q: NgQuery; minCellSize: number; flow?: FlowSettings; query: Record<string, unknown> };

export const NG_METRICS: Record<string, (c: Ctx) => unknown> = {
  /** 絞り込みの選択肢・段階の一覧・計算の設定 */
  ngOptions: ({ p, q }) => {
    const base = p.people[q.kind];
    const entries = base.map((x) => x.at.entry ?? x.at.reg!).sort();
    return {
      asOf: p.data.asOf,
      sampleData: !!p.data.sample,
      status: p.data.formula.status,
      smallRate: p.data.formula.smallRate,
      mode: p.data.rules?.rateMode ?? p.data.formula.rateMode,
      phases: PHASES,
      stages: STAGES,
      mainStages: p.data.rules?.mainStages ?? p.data.formula.mainStages,
      entryRange: { from: entries[0] ?? '', to: entries.at(-1) ?? '' },
      dims: DIMS.map((d) => {
        const m = [...groupBy(base, d.get)];
        m.sort(d.key === 'entryMonth' ? (a, b) => a[0].localeCompare(b[0]) : bySize);
        return { key: d.key, label: d.label, values: m.map(([value, l]) => ({ value, count: l.length })) };
      }),
    };
  },

  /** 選考状況：主な人数・選考フロー・止まっている人・エントリーの推移と内訳 */
  ngOverview: ({ p, q }) => {
    const people = select(p, q);
    const asOf = p.data.asOf;
    const before = addDays(asOf, -30);
    const months = monthsOf(people, asOf);
    const count = (k: StageKey, until?: string) => people.reduce((n, x) => n + (x.at[k] !== undefined && (!until || x.at[k]! <= until) ? 1 : 0), 0);
    const waits = groupBy(
      people.filter((x) => x.wait && WAIT_KEYS.has(x.wait)),
      (x) => x.wait!,
    );
    const g = groupOf('全体', people, q);
    const entered = people.filter((x) => x.at.entry !== undefined);
    return {
      total: people.length,
      cards: (['entry', 'docPass', 'firstAttend', 'accept'] as StageKey[]).map((k) => ({ key: k, label: STAGES[INDEX[k]].label.replace('-', ''), count: count(k), prev: count(k, before) })),
      flow: {
        stages: stageInfo(q).map((s, i) => ({ ...s, rateLabel: s.rate, count: g.counts[i], rate: g.rates[i] })),
        waits: WAITS.map((w) => ({ key: w.key, label: w.label, under: w.under, count: waits.get(w.key)?.length ?? 0 })),
      },
      ends: (['選考中', '不合格', '辞退', '内定辞退', '内定承諾'] as const).map((label) => ({ label, count: people.filter((x) => !x.row.pool && x.end === label).length })),
      poolOnly: people.filter((x) => x.row.pool).length,
      stuck: WAITS.map((w) => {
        const l = (waits.get(w.key) ?? []).map((x) => daysBetween(x.moved, asOf)).sort((a, b) => a - b);
        return {
          key: w.key,
          stage: PHASES.find((x) => x.key === PHASE_OF[w.under])!.label,
          label: w.label,
          count: l.length,
          median: l.length ? (l.length % 2 ? l[(l.length - 1) / 2] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2) : null,
          over14: l.filter((d) => d > 14).length,
        };
      }).filter((x) => x.count > 0),
      trend: months.map((m) => ({ month: m, count: entered.filter((x) => x.at.entry!.slice(0, 7) === m).length })),
      last30: { count: count('entry') - count('entry', before), prev: count('entry', before) - count('entry', addDays(asOf, -60)) },
      routes: [...groupBy(entered, (x) => x.routeBig)].sort(bySize).map(([name, l]) => ({ name, count: l.length })),
    };
  },

  /** 歩留まり・時期別：エントリー月ごとに、どこまで進んだか */
  ngMonthly: ({ p, q }) => {
    const people = select(p, q);
    const m = groupBy(people, (x) => x.entryMonth);
    return {
      stages: stageInfo(q),
      groups: monthsOf(people, p.data.asOf).map((k) => ({ key: k, ...groupOf(k, m.get(k) ?? [], q) })),
      total: groupOf('総計', people, q),
    };
  },

  /** 経路別：大分類と、その中の経路 */
  ngRoutes: ({ p, q }) => {
    const people = select(p, q);
    return {
      stages: stageInfo(q),
      groups: [...groupBy(people, (x) => x.routeBig)].sort(bySize).map(([k, l]) => ({
        key: k,
        ...groupOf(k, l, q),
        children: [...groupBy(l, (x) => x.routeMid)].sort(bySize).map(([c, cl]) => ({ key: c, ...groupOf(c, cl, q) })),
      })),
      total: groupOf('総計', people, q),
    };
  },

  /** 職種別：職種と、その中の拠点 */
  ngJobs: ({ p, q }) => {
    const people = select(p, q);
    const area = (x: NgPerson) => x.row.area ?? '（拠点なし）';
    return {
      stages: stageInfo(q),
      groups: [...groupBy(people, (x) => x.row.job)].sort(bySize).map(([k, l]) => {
        const areas = [...groupBy(l, area)].sort(bySize);
        return { key: k, ...groupOf(k, l, q), children: areas.length > 1 ? areas.map(([c, cl]) => ({ key: c, ...groupOf(c, cl, q) })) : [] };
      }),
      areas: [...groupBy(people, area)].sort(bySize).map(([k, l]) => ({ key: k, ...groupOf(k, l, q) })),
      total: groupOf('総計', people, q),
    };
  },

  /** 学生別：大学群ごと・都道府県ごとと、人数の多い学校 */
  ngStudents: ({ p, q }) => {
    const people = select(p, q);
    const schools = [...groupBy(people, (x) => x.row.school ?? '不明')].sort(bySize);
    return {
      stages: stageInfo(q),
      groups: [...groupBy(people, (x) => x.row.univ ?? '不明')].sort(bySize).map(([k, l]) => ({ key: k, ...groupOf(k, l, q) })),
      prefs: [...groupBy(people, (x) => x.row.pref ?? '不明')].sort(bySize).map(([k, l]) => ({ key: k, ...groupOf(k, l, q) })),
      schools: schools.slice(0, 20).map(([k, l]) => ({ key: k, ...groupOf(k, l, q) })),
      schoolCount: schools.length,
      total: groupOf('総計', people, q),
    };
  },

  /**
   * 面接官別（実名。上長以上だけ：permissions.json）。
   * 担当＝その面接のステップに名前がある人。合格率は、参加して結果が出た人だけで割る（1人の面接に2人いれば、両方に数える）
   */
  ngPerson: ({ p, q }) => {
    const people = select(p, q).filter((x) => !x.row.pool);
    const roles = new Map(Object.entries(p.data.rules?.steps ?? p.data.formula.steps).map(([k, v]) => [normStep(k), v]));
    const table = (k: (typeof INTERVIEWS)[number]) => {
      const m = new Map<string, NgPerson[]>();
      let noName = 0;
      for (const x of people) {
        const mine = x.row.steps.filter((s) => roles.get(normStep(s.n)) === k);
        if (!mine.length) continue;
        const names = new Set(mine.flatMap((s) => s.by ?? []));
        if (!names.size) noName++;
        for (const n of names) m.set(n, [...(m.get(n) ?? []), x]);
      }
      const line = (label: string, l: NgPerson[]) => {
        const n = (f: (x: NgPerson) => boolean) => l.filter(f).length;
        const attend = n((x) => x.at[`${k}Attend`] !== undefined);
        const pass = n((x) => x.at[`${k}Pass`] !== undefined);
        const waiting = n((x) => x.wait === `${k}Result`);
        return { label, assigned: l.length, attend, pass, waiting, rate: { num: pass, den: attend - waiting, v: pct(pass, attend - waiting) }, offer: n((x) => x.at.offer !== undefined), accept: n((x) => x.at.accept !== undefined) };
      };
      return { key: k, label: PHASES.find((x) => x.key === k)!.label, noName, rows: [...m].sort(bySize).map(([n, l]) => line(n, l)), total: line('総計', people.filter((x) => x.row.steps.some((s) => roles.get(normStep(s.n)) === k))) };
    };
    return { stages: INTERVIEWS.map(table).filter((t) => t.total.assigned > 0) };
  },

  /** 選考フローのパターン */
  ngFlow: ({ p, q, flow, query, minCellSize }) => {
    const people: FlowPerson[] = select(p, q)
      .filter((x) => !x.row.pool && x.seq.length > 0)
      .map((x) => ({ seq: x.seq, offer: x.at.offer !== undefined, accept: x.at.accept !== undefined }));
    const kinds = flowKinds(people);
    const saved = flow ?? p.data.formula.flow;
    const preview = parseFlowPreview(query, new Set(kinds.map((k) => k.name)));
    return { suppressed: false, kinds, saved, preview: !!preview, ...flowPatterns(people, preview ?? saved, { minCellSize }) };
  },
};

function labelOfBase(b: StageKey | 'prevPass' | null): string | null {
  return b === null ? null : b === 'prevPass' ? '直前の面接-合格' : STAGES[INDEX[b]].label;
}
