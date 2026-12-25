/**
 * 中途採用の選考状況（候補者1人1行・選考ステップごとの日時と結果）から、BIの各グラフの数字を作る。
 * 段階の数え方・日数の測り方は会社ごとの計算式ファイル（config/formulas/*.json）に書き、ここは共通の数え方だけを持つ。
 *
 * 機能解放の段階：
 *   段階1（基本）… ATSのデータだけ：選考の流れ・経路・求人・月ごと・担当者別・一覧（midOverview〜midList）
 *   段階2（目標）… データに targets（年度ごとの採用目標）があるときだけ midTarget が数字を返す
 *   段階3（予算）… データに budget（年度ごとの予算と費用）があるときだけ midBudget が数字を返す（費用を見られる権限のみ）
 */
import { type FlowPerson, type FlowSettings, flowKinds, flowPatterns, NO_STEP, parseFlowPreview, patternOf } from './flow.js';
import { allows, BASE_FEATURES, type Features, hasOption } from './features.js';
import type { ClientSettings } from './settings.js';

/** 選考ステップ1つ分。r が無いものは選考中（結果がまだ） */
export interface MidStep {
  /** 日時（面接は予約された日）YYYY-MM-DD */
  d: string;
  r?: 'pass' | 'fail' | 'decline';
  /** 結果連絡日 */
  n?: string;
  /** 選考担当者（面接官） */
  by?: string;
}

export type StepKey = 'doc' | 'first' | 'second' | 'final' | 'offer' | 'accept';

/** 取り込み後の候補者1人分（氏名・連絡先・職歴・コメント本文は持たない） */
export interface MidCandidate {
  /** ATSの候補者ID（一覧からATSの画面を開くため） */
  id: string;
  /** 情報登録日 */
  reg: string;
  /** エントリー（応募）日 */
  entry?: string;
  dept: string;
  job: string;
  cat: string;
  routeType: string;
  route: string;
  /** 紹介会社の担当者 */
  agent?: string;
  /** 求人担当者（採用担当者の1人目） */
  owner?: string;
  /** 選考中／見送り／辞退／内定辞退／内定承諾 */
  state: string;
  /** いまの段階（ATSの「現在のステップ」） */
  current?: string;
  steps: Partial<Record<StepKey, MidStep>>;
  /** 最終学歴の学校名（オプション「偏差値」で外部データと結ぶ） */
  school?: string;
  /** 通った選考ステップの名前（早い順。カジュアル面談・適性検査なども含む）。選考フローのパターンに使う */
  flow?: string[];
}

export interface MidStageRule {
  key: string;
  label: string;
  sub?: string;
  reachedBy: string[];
  impliedBy?: string[];
  from?: string;
}

export interface MidFormula {
  status: string;
  fiscalYearStartMonth: number;
  stages: MidStageRule[];
  drops: { key: string; label: string }[];
  leadtimes: { label: string; from: string; to: string; total?: boolean }[];
  smallRate?: number;
  /** 率の割り方の初めの値（画面のプルダウンで変えられる）。書いていない会社は all（全員で割る） */
  rateBase?: RateBase;
  /** 選考フローのパターンの数え方（画面で保存した設定が無いときに使う） */
  flow?: FlowSettings;
}

/** 段階2：年度ごとの採用目標（入力シートまたは設定画面から） */
export interface MidTarget {
  /** 事業部ごとの内定承諾の目標人数 */
  byDept: Record<string, number>;
  /** 段階ごとの目標通過率（%、from の段階から） */
  stageRates?: Record<string, number>;
}

/** 段階3：年度ごとの予算と費用（設定画面から）。金額は万円 */
export interface MidBudget {
  total: number;
  media: { cat: string; name: string; cost: number }[];
  others: { label: string; cost: number; link: string }[];
  /** 「全体」に紐付けた費用の配り方：none＝媒体別には入れない／entries＝エントリー数の割合／cost＝媒体費の割合 */
  alloc: 'none' | 'entries' | 'cost';
  units: { stage: string; label: string; scope: 'all' | 'media'; target?: number | null; show: boolean }[];
}

export interface MidData {
  asOf: string;
  sampleData: boolean;
  /** 目標・予算がダミーのときの注記 */
  planNote?: string;
  formula: MidFormula;
  candidates: MidCandidate[];
  targets?: Record<string, MidTarget>;
  budget?: Record<string, MidBudget>;
  /** オプションの外部データ。deviation：学校名 → 偏差値・大学群（取り込みで偏差値表から入れる） */
  external?: { deviation?: { school: string; dev: number; group?: string }[] };
}

/** 絞り込みに使える項目（画面の並び）。option のあるものは、そのオプションを使う会社だけに出す */
export const MID_DIMS = [
  { key: 'dept', label: '事業部' },
  { key: 'cat', label: '求人カテゴリ' },
  { key: 'job', label: '求人名' },
  { key: 'routeType', label: '経路の種類' },
  { key: 'route', label: '経路' },
  { key: 'owner', label: '求人担当者' },
  { key: 'devBand', label: '偏差値帯', option: 'deviation' },
  { key: 'uniGroup', label: '大学群', option: 'deviation' },
] as const;

/** 偏差値帯（下限、表示名）。表に無い学校・学校名の無い人は別の帯にする */
const DEV_BANDS: [number, string][] = [
  [65, '65〜'],
  [60, '60〜64'],
  [55, '55〜59'],
  [50, '50〜54'],
  [45, '45〜49'],
  [-Infinity, '〜44'],
];
export const DEV_NOT_FOUND = '偏差値表に無い学校';
export const DEV_NO_SCHOOL = '学校名なし';
const DEV_ORDER = [...DEV_BANDS.map(([, l]) => l), DEV_NOT_FOUND, DEV_NO_SCHOOL];
const normSchool = (s: string) => s.normalize('NFKC').replace(/\s/g, '');
export type MidDimKey = (typeof MID_DIMS)[number]['key'];

/**
 * 率の割り方。新卒DNTの決定（分子と分母の両方のデータがそろっている人だけで割る。ほかの2つも選べる）にそろえる。
 * - decided：その段階の結果が出た人だけで割る（結果待ちの人は、その段階の率からだけ外す）
 * - closed ：いま選考中の人を、すべての率から外す
 * - all    ：選考中の人も含めて全員で割る
 */
export const RATE_BASES = [
  { key: 'decided', label: '結果が出た人だけ' },
  { key: 'closed', label: '選考中の人を除く' },
  { key: 'all', label: '全員（選考中も含む）' },
] as const;
export type RateBase = (typeof RATE_BASES)[number]['key'];

export interface MidFilters {
  /** 年度（開始の年。2026 なら 2026年4月〜2027年3月） */
  fy?: number;
  /** 絞り込みの値。rateBase（率の割り方）は人数を絞り込まないが、答えの使い回し（core.ts の key は values を見る）が混ざらないようここに入れる */
  values: Partial<Record<MidDimKey | 'rateBase', string[]>>;
}

export function parseMidFilters(q: Record<string, unknown>): MidFilters {
  const values: MidFilters['values'] = {};
  for (const d of MID_DIMS) {
    const raw = q[d.key];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw])
      .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 120)
      .slice(0, 50);
    if (list.length) values[d.key] = list;
  }
  const rb = RATE_BASES.find((b) => b.key === q.rateBase);
  if (rb) values.rateBase = [rb.key];
  const fy = typeof q.fy === 'string' && /^\d{4}$/.test(q.fy) ? Number(q.fy) : undefined;
  return { fy, values };
}

interface Row {
  c: MidCandidate;
  mask: number;
  /** 外部データから結んだ偏差値（結べなければ undefined） */
  dev?: number;
  fy: number;
  /** 登録月 YYYY-MM */
  month: string;
  dims: string[];
}

export interface MidPrepared {
  data: MidData;
  rows: Row[];
  bit: Record<string, number>;
  /** stages の並びの、通過率の分母にする段階の位置（無ければ -1） */
  fromIdx: number[];
  currentFy: number;
}

export function fiscalYearOf(date: string, startMonth: number): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m >= startMonth ? y : y - 1;
}

function reached(c: MidCandidate, cond: string): boolean {
  if (cond === 'always') return true;
  const [kind, arg] = cond.split(':');
  if (kind === 'date') return !!(c as unknown as Record<string, unknown>)[arg];
  if (kind === 'step') return !!c.steps[arg as StepKey];
  if (kind === 'pass') return c.steps[arg as StepKey]?.r === 'pass';
  if (kind === 'state') return c.state === arg;
  return false;
}

export function prepareMid(data: MidData): MidPrepared {
  const { stages, fiscalYearStartMonth: start } = data.formula;
  if (stages.length > 31) throw new Error('段階が多すぎます（31まで）');
  const bit: Record<string, number> = {};
  stages.forEach((s, i) => (bit[s.key] = 1 << i));
  const fromIdx = stages.map((s) => (s.from ? stages.findIndex((x) => x.key === s.from) : -1));
  // オプション「偏差値」：学校名で結ぶ表（全角・半角と空白の違いはそろえる）
  const devTable = new Map((data.external?.deviation ?? []).map((x) => [normSchool(x.school), x]));
  const rows = data.candidates.map((c) => {
    let mask = 0;
    stages.forEach((s, i) => {
      if (s.reachedBy.some((r) => reached(c, r))) mask |= 1 << i;
    });
    // 後ろの段階（impliedBy）に着いていれば、この段階も通ったものとして数える。後ろから決めていく
    for (let i = stages.length - 1; i >= 0; i--) {
      const imp = stages[i].impliedBy ?? [];
      if (imp.some((k) => bit[k] !== undefined && (mask & bit[k]) !== 0)) mask |= 1 << i;
    }
    const row: Row = { c, mask, fy: fiscalYearOf(c.reg, start), month: c.reg.slice(0, 7), dims: [] };
    const ext = c.school ? devTable.get(normSchool(c.school)) : undefined;
    row.dev = ext?.dev;
    const band = !c.school ? DEV_NO_SCHOOL : !ext ? DEV_NOT_FOUND : DEV_BANDS.find(([min]) => ext.dev >= min)![1];
    row.dims = MID_DIMS.map((d) =>
      d.key === 'devBand' ? band : d.key === 'uniGroup' ? (ext?.group ?? (c.school ? DEV_NOT_FOUND : DEV_NO_SCHOOL)) : (c[d.key] as string | undefined) || '（空欄）',
    );
    return row;
  });
  return { data, rows, bit, fromIdx, currentFy: fiscalYearOf(data.asOf, start) };
}

const DIM_INDEX = Object.fromEntries(MID_DIMS.map((d, i) => [d.key, i])) as Record<MidDimKey, number>;

/** 年度以外の絞り込み */
function applyDims(p: MidPrepared, f: MidFilters): Row[] {
  const checks = (Object.entries(f.values) as [MidDimKey, string[]][]).filter(([k]) => k in DIM_INDEX).map(([k, list]) => [DIM_INDEX[k], new Set(list)] as const);
  if (!checks.length) return p.rows;
  return p.rows.filter((r) => checks.every(([i, set]) => set.has(r.dims[i])));
}

/** 割合（%）。率の低い段階（エントリー→内定 など）も見分けられるよう、小数2桁まで持つ */
const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 10000) / 100 : null);
const r1 = (n: number) => Math.round(n * 10) / 10;

function countStages(p: MidPrepared, rows: Row[]): number[] {
  const n = p.data.formula.stages.length;
  const out = new Array<number>(n).fill(0);
  for (const r of rows) {
    let m = r.mask;
    for (let i = 0; m !== 0 && i < n; i++, m >>>= 1) if (m & 1) out[i]++;
  }
  return out;
}

/** いま使う率の割り方：画面で選んだもの → 計算式の初めの値 → 全員 */
const rateBaseOf = (ctx: MidCtx): RateBase => (ctx.f.values.rateBase?.[0] as RateBase | undefined) ?? ctx.p.data.formula.rateBase ?? 'all';

/**
 * 段階 from から段階 to へ進んだかが、まだ決まっていない（データがそろっていない）人か。r は from に着いていて to に着いていない人。
 * - to が「通過」の段階：その選考の結果が空で、まだ選考中か、もう後ろの段階に進んでいる（結果の記録が抜けている）
 * - それ以外の段階：まだ選考中で、後ろの段階にも進んでおらず、不通過・辞退の結果も付いていない
 */
function undecided(p: MidPrepared, r: Row, to: number): boolean {
  const active = r.c.state === '選考中';
  const later = r.mask >>> (to + 1) !== 0;
  const pass = p.data.formula.stages[to].reachedBy.find((x) => x.startsWith('pass:'));
  if (pass) return !r.c.steps[pass.slice(5) as StepKey]?.r && (active || later);
  return active && !later && !Object.values(r.c.steps).some((s) => s?.r === 'fail' || s?.r === 'decline');
}

export interface Ratio {
  num: number;
  den: number;
  rate: number | null;
}
/** 段階 from から to への率（分子・分母つき）。割り方は画面で選んだもの */
function ratio(ctx: MidCtx, rows: Row[], to: number, from: number): Ratio {
  const { p } = ctx;
  if (to < 0 || from < 0) return { num: 0, den: 0, rate: null };
  const mode = rateBaseOf(ctx);
  // 情報登録（全員）からの率は、待ちの区別が無いので全員で割る
  const everyone = p.data.formula.stages[from].reachedBy.includes('always');
  const t = 1 << to;
  const f = 1 << from;
  let num = 0;
  let den = 0;
  for (const r of rows) {
    if (mode === 'all') {
      if (r.mask & t) num++;
      if (r.mask & f) den++;
      continue;
    }
    if (!(r.mask & f)) continue;
    if (mode === 'closed' && r.c.state === '選考中') continue;
    if (r.mask & t) num++;
    else if (mode === 'decided' && !everyone && undecided(p, r, to)) continue;
    den++;
  }
  return { num, den, rate: rate(num, den) };
}

const has = (p: MidPrepared, r: Row, key: string) => (r.mask & (p.bit[key] ?? 0)) !== 0;

function groupBy(rows: Row[], keyOf: (r: Row) => string): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r);
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const shiftYear = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function fyMonths(fy: number, start: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((start - 1 + i) % 12) + 1;
    const y = fy + (start - 1 + i >= 12 ? 1 : 0);
    return `${y}-${String(m).padStart(2, '0')}`;
  });
}

export interface MidCtx {
  p: MidPrepared;
  f: MidFilters;
  minCellSize: number;
  canSeeCost: boolean;
  /** 画面から保存した設定（目標・予算・選考フローの数え方） */
  settings?: ClientSettings;
  /** 一覧の種類など、指標ごとの追加の指定 */
  query?: Record<string, unknown>;
  /** その会社で使う機能の範囲とオプション */
  features?: Features;
}

/** 年度の目標・予算：画面で保存したものを優先し、無ければデータに入っているもの（ダミーなど） */
function planOf<K extends 'targets' | 'budget'>(ctx: MidCtx, key: K, fy: number) {
  const saved = ctx.settings?.[key]?.[String(fy)];
  if (saved) return { value: saved as NonNullable<MidData[K]>[string], fromSettings: true };
  const v = ctx.p.data[key]?.[String(fy)];
  return v ? { value: v as NonNullable<MidData[K]>[string], fromSettings: false } : null;
}

/**
 * 見ている年度と、比べる前年度の候補者。
 * 今年度を見ているときの前年度は「同時期」（データ基準日の1年前まで）にそろえる。
 */
function scope(ctx: MidCtx) {
  const { p, f } = ctx;
  const fy = f.fy ?? p.currentFy;
  const base = applyDims(p, f);
  const cur = base.filter((r) => r.fy === fy);
  const isCurrent = fy === p.currentFy;
  const cutoff = shiftYear(p.data.asOf, -1);
  const prev = base.filter((r) => r.fy === fy - 1 && (!isCurrent || r.c.reg <= cutoff));
  return { fy, base, cur, prev, isCurrent };
}

const hidden = (minCellSize: number) => ({ suppressed: true as const, minCellSize });
const fyLabel = (fy: number) => `${fy}年度`;

/** 絞り込みの選択肢と、年度の一覧 */
const optionsCache = new WeakMap<MidPrepared, Map<string, unknown>>();
export function midOptions(ctx: MidCtx) {
  let m = optionsCache.get(ctx.p);
  if (!m) optionsCache.set(ctx.p, (m = new Map()));
  const key = `${ctx.minCellSize}/${ctx.settings?.updatedAt ?? ''}/${JSON.stringify(ctx.features ?? '')}`;
  if (!m.has(key)) m.set(key, buildOptions(ctx));
  return m.get(key);
}
function buildOptions({ p, minCellSize, settings, features = BASE_FEATURES }: MidCtx) {
  const dims = MID_DIMS.map((d, di) => ({ d, di }))
    .filter(({ d }) => !('option' in d) || hasOption(features, d.option))
    .map(({ d, di }) => {
    const m = new Map<string, number>();
    for (const r of p.rows) m.set(r.dims[di], (m.get(r.dims[di]) ?? 0) + 1);
    return {
      key: d.key,
      label: d.label,
      values: [...m.entries()]
        .map(([value, count]) => ({ value, count: count < minCellSize ? null : count }))
        .sort((a, b) =>
          d.key === 'devBand' ? DEV_ORDER.indexOf(a.value) - DEV_ORDER.indexOf(b.value) : (b.count ?? 0) - (a.count ?? 0) || a.value.localeCompare(b.value),
        ),
    };
    });
  const years = [...new Set(p.rows.map((r) => r.fy))].sort((a, b) => b - a).map((fy) => ({ fy, label: fyLabel(fy) }));
  return {
    asOf: p.data.asOf,
    sampleData: p.data.sampleData,
    planNote: p.data.planNote ?? '',
    formulaStatus: p.data.formula.status,
    currentFy: p.currentFy,
    rateBases: RATE_BASES,
    rateBase: p.data.formula.rateBase ?? 'all',
    years,
    stages: p.data.formula.stages.map((st, i) => ({ key: st.key, label: st.label, from: p.fromIdx[i] < 0 ? '' : p.data.formula.stages[p.fromIdx[i]].label })),
    dims,
    /** 使う機能（範囲とオプション）と、目標・予算が入っているか */
    features,
    hasPlan: {
      targets: Object.keys(p.data.targets ?? {}).length > 0 || Object.keys(settings?.targets ?? {}).length > 0,
      budget: Object.keys(p.data.budget ?? {}).length > 0 || Object.keys(settings?.budget ?? {}).length > 0,
    },
    tabs: {
      targets: allows(features, 'midTarget'),
      budget: allows(features, 'midBudget'),
      education: allows(features, 'midEducation'),
    },
  };
}

/** 全体：選考の流れ（今年度と前年度）、主な数字、月ごとの推移、直近のエントリー */
export function midOverview(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { fy, base, cur, prev, isCurrent } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const st = p.data.formula.stages;
  const C = countStages(p, cur);
  const P = countStages(p, prev);
  const idx = (k: string) => st.findIndex((s) => s.key === k);
  const flow = st.map((s, i) => {
    const fi = p.fromIdx[i];
    const now = ratio(ctx, cur, i, fi);
    const before = ratio(ctx, prev, i, fi);
    const curRate = now.rate;
    const prevRate = before.rate;
    return {
      key: s.key,
      label: s.label,
      sub: s.sub ?? '',
      from: fi < 0 ? '' : st[fi].label,
      count: C[i],
      prevCount: P[i],
      rate: curRate,
      prevRate,
      num: now.num,
      den: now.den,
      prevNum: before.num,
      prevDen: before.den,
      diff: curRate !== null && prevRate !== null ? r1(curRate - prevRate) : null,
    };
  });
  // 前年度より一番下がった段階（エントリーより後ろ）
  let worst: string | null = null;
  let worstDiff = 0;
  for (const s of flow.slice(idx('entry') + 1)) {
    // 率が100%を超える段階（最終面接を受けずに内定した人を含む内定など）は、比べる対象にしない
    if (s.diff !== null && s.diff < worstDiff && (s.rate ?? 0) <= 100 && (s.prevRate ?? 0) <= 100) {
      worst = s.key;
      worstDiff = s.diff;
    }
  }
  const e = idx('entry');
  const o = idx('offer');
  const fp = idx('finalPass');
  const fn = idx('final');
  const a = idx('accept');
  const pick = (arr: number[], i: number) => (i >= 0 ? arr[i] : 0);
  const offerRateCur = ratio(ctx, cur, o, e).rate;
  const offerRatePrev = ratio(ctx, prev, o, e).rate;
  const finalRateCur = ratio(ctx, cur, fp, fn).rate;
  const finalRatePrev = ratio(ctx, prev, fp, fn).rate;
  const jobs = new Set(cur.filter((r) => has(p, r, 'entry')).map((r) => r.c.job)).size;
  const noFinal = cur.filter((r) => has(p, r, 'offer') && !r.c.steps.final).length;

  // 月ごとのエントリーと内定（日付の月で数える。前の年度に登録した人の内定も、内定した月に入れる）
  const months = fyMonths(fy, p.data.formula.fiscalYearStartMonth);
  const prevMonths = fyMonths(fy - 1, p.data.formula.fiscalYearStartMonth);
  const monthly = (rows: Row[], ms: string[], dateOf: (r: Row) => string | undefined) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      const d = dateOf(r);
      if (d) m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) ?? 0) + 1);
    }
    return ms.map((k) => m.get(k) ?? 0);
  };
  // 月の推移は、その月に起きた数（登録した年度に関係なく）で数える
  const curAll = base;
  const prevAll = base;
  const asOfMonth = p.data.asOf.slice(0, 7);
  const cut = (arr: number[]) => arr.map((v, i) => (isCurrent && months[i] > asOfMonth ? null : v));
  const trends = {
    months: months.map((m) => `${Number(m.slice(5))}月`),
    entries: { cur: cut(monthly(curAll, months, (r) => r.c.entry)), prev: monthly(prevAll, prevMonths, (r) => r.c.entry) },
    offers: { cur: cut(monthly(curAll, months, (r) => r.c.steps.offer?.d)), prev: monthly(prevAll, prevMonths, (r) => r.c.steps.offer?.d) },
  };

  // 直近のエントリー（年度に関係なく、データ基準日から数える）
  const asOf = p.data.asOf;
  const countBetween = (fromEx: string, toIn: string) => base.reduce((n, r) => n + (r.c.entry && r.c.entry > fromEx && r.c.entry <= toIn ? 1 : 0), 0);
  const day = countBetween(addDays(asOf, -1), asOf);
  const dayPrev = countBetween(addDays(asOf, -2), addDays(asOf, -1));
  const w7 = countBetween(addDays(asOf, -7), asOf);
  const w7p = countBetween(addDays(asOf, -14), addDays(asOf, -7));
  const d30 = countBetween(addDays(asOf, -30), asOf);
  const d30p = countBetween(addDays(asOf, -60), addDays(asOf, -30));
  const monthStart = `${asOf.slice(0, 7)}-01`;
  const thisMonth = countBetween(addDays(monthStart, -1), asOf);
  const recent = [
    { label: '前日', value: day, delta: day - dayPrev, deltaLabel: '前日より' },
    { label: '過去7日間', value: w7, delta: w7 - w7p, deltaLabel: '前の7日間より' },
    { label: '今月', value: thisMonth, delta: null, deltaLabel: '' },
    { label: '過去30日間', value: d30, delta: d30 - d30p, deltaLabel: '前の30日間より' },
  ];

  return {
    suppressed: false,
    fy,
    fyLabel: fyLabel(fy),
    prevLabel: fyLabel(fy - 1),
    samePeriod: isCurrent,
    flow,
    worst,
    noFinal,
    kpis: {
      entry: { value: pick(C, e), prev: pick(P, e) },
      offerRate: { value: offerRateCur, prev: offerRatePrev },
      finalRate: { value: finalRateCur, prev: finalRatePrev },
      accepted: { value: pick(C, a), prev: pick(P, a) },
      jobs,
    },
    trends,
    recent,
  };
}

/** 経路の種類ごと・経路と紹介会社の担当者ごとの、エントリー・内定・内定承諾 */
export function midChannel(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { cur } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const at = (k: string) => p.data.formula.stages.findIndex((s) => s.key === k);
  const [ei, oi, ai] = [at('entry'), at('offer'), at('accept')];
  const sum = (rows: Row[]) => {
    let entry = 0,
      offer = 0,
      accept = 0;
    for (const r of rows) {
      if (has(p, r, 'entry')) entry++;
      if (has(p, r, 'offer')) offer++;
      if (has(p, r, 'accept')) accept++;
    }
    const o = ratio(ctx, rows, oi, ei);
    const a = ratio(ctx, rows, ai, oi);
    return { entry, offer, accept, rate: o.rate, num: o.num, den: o.den, acceptRate: a.rate, acceptNum: a.num, acceptDen: a.den };
  };
  const total = sum(cur);
  const mk = (keys: Record<string, string>, rows: Row[]) =>
    rows.length < minCellSize ? { ...keys, suppressed: true as const } : { ...keys, suppressed: false as const, ...sum(rows) };
  const byType = [...groupBy(cur, (r) => r.c.routeType).entries()].map(([type, rs]) => mk({ label: type }, rs));
  const byRoute = [...groupBy(cur, (r) => `${r.c.routeType}\u0000${r.c.route}\u0000${r.c.agent ?? ''}`).entries()].map(([k, rs]) => {
    const [type, route, agent] = k.split('\u0000');
    return mk({ type, route, agent: agent || '—' }, rs);
  });
  const entryOf = (x: { suppressed: boolean; entry?: number }) => (x.suppressed ? 0 : (x.entry ?? 0));
  byType.sort((a, b) => entryOf(b) - entryOf(a));
  byRoute.sort((a, b) => entryOf(b) - entryOf(a));
  return { suppressed: false, total, byType, byRoute, smallRate: p.data.formula.smallRate ?? 5 };
}

const MATRIX_KEYS = ['entry', 'docPass', 'first', 'firstPass', 'second', 'final', 'finalPass', 'offer', 'accept'];

/** 求人カテゴリごと、事業部×求人カテゴリの選考の流れ */
export function midJob(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { cur } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const st = p.data.formula.stages;
  const cols = MATRIX_KEYS.map((k) => st.findIndex((s) => s.key === k)).filter((i) => i >= 0);
  const columns = cols.map((i) => ({ key: st[i].key, label: st[i].label }));
  const ei = st.findIndex((s) => s.key === 'entry');
  const oi = st.findIndex((s) => s.key === 'offer');
  const C = countStages(p, cur);
  const byCat = [...groupBy(cur, (r) => r.c.cat).entries()]
    .map(([label, rs]) => {
      if (rs.length < minCellSize) return { label, suppressed: true as const };
      const n = countStages(p, rs);
      return { label, suppressed: false as const, entry: n[ei], offer: n[oi], ...ratio(ctx, rs, oi, ei) };
    })
    .sort((a, b) => ('entry' in b ? b.entry! : 0) - ('entry' in a ? a.entry! : 0));
  const matrix = [...groupBy(cur, (r) => `${r.c.dept}\u0000${r.c.cat}`).entries()]
    .map(([k, rs]) => {
      const [dept, cat] = k.split('\u0000');
      if (rs.length < minCellSize) return { dept, cat, suppressed: true as const };
      const n = countStages(p, rs);
      return { dept, cat, suppressed: false as const, counts: cols.map((i) => n[i]) };
    })
    .sort((a, b) => a.dept.localeCompare(b.dept, 'ja') || ('counts' in b ? b.counts![0] : 0) - ('counts' in a ? a.counts![0] : 0));
  return { suppressed: false, columns, total: cols.map((i) => C[i]), totalRate: ratio(ctx, cur, oi, ei).rate, byCat, matrix };
}

const MONTH_KEYS = ['entry', 'docPass', 'first', 'final', 'finalPass', 'offer', 'accept'];

function dateRef(c: MidCandidate, ref: string): string | undefined {
  if (ref === 'reg') return c.reg;
  if (ref === 'entry') return c.entry;
  const [step, part] = ref.split('.');
  const s = c.steps[step as StepKey];
  if (!s) return undefined;
  return part === 'n' ? s.n : s.d;
}

function stats(list: number[]) {
  if (!list.length) return { median: null, avg: null, n: 0 };
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { median: r1(median), avg: r1(s.reduce((a, b) => a + b, 0) / s.length), n: s.length };
}

/** 月ごと（登録月）の人数・通過率、離脱の内訳、かかっている日数 */
export function midMonthly(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { fy, cur } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const st = p.data.formula.stages;
  const cols = MONTH_KEYS.map((k) => st.findIndex((s) => s.key === k)).filter((i) => i >= 0);
  const columns = cols.map((i) => ({ key: st[i].key, label: st[i].label }));
  const drops = p.data.formula.drops;
  const total = p.data.formula.leadtimes.find((l) => l.total);
  // 今年度は、データ基準日の月までを出す
  const months = fyMonths(fy, p.data.formula.fiscalYearStartMonth).filter((m) => fy !== p.currentFy || m <= p.data.asOf.slice(0, 7));
  const byMonth = groupBy(cur, (r) => r.month);
  const make = (label: string, rs: Row[]) => {
    if (rs.length > 0 && rs.length < minCellSize) return { label, suppressed: true as const };
    const n = countStages(p, rs);
    const counts = cols.map((i) => n[i]);
    const days = total
      ? rs
          .map((r) => {
            const a = dateRef(r.c, total.from);
            const b = dateRef(r.c, total.to);
            return a && b ? dayDiff(a, b) : null;
          })
          .filter((v): v is number => v !== null && v >= 0)
      : [];
    const ratios = cols.map((ci, i) => (i === 0 ? null : ratio(ctx, rs, ci, p.fromIdx[ci])));
    return {
      label,
      suppressed: false as const,
      counts,
      // 通過率は計算式の from の段階から（最終面接は1次通過から）
      rates: ratios.map((x) => x?.rate ?? null),
      nums: ratios.map((x) => x?.num ?? 0),
      bases: ratios.map((x) => x?.den ?? 0),
      drops: drops.map((d) => rs.filter((r) => r.c.state === d.key).length),
      days: stats(days).avg,
    };
  };
  const leadtimes = p.data.formula.leadtimes.map((l) => {
    const list: number[] = [];
    for (const r of cur) {
      const a = dateRef(r.c, l.from);
      const b = dateRef(r.c, l.to);
      if (a && b) {
        const d = dayDiff(a, b);
        if (d >= 0) list.push(d);
      }
    }
    return { label: l.label, total: !!l.total, ...stats(list) };
  });
  return {
    suppressed: false,
    columns,
    drops: drops.map((d) => d.label),
    rows: months.map((m) => make(`${Number(m.slice(5))}月`, byMonth.get(m) ?? [])),
    total: make('合計', cur),
    leadtimes,
    totalLabel: total?.label ?? '',
  };
}

/** 面接官ごとの1次面接・最終面接 */
export function midPerson(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { cur } = scope(ctx);
  const names = new Set<string>();
  for (const r of cur) {
    if (r.c.steps.first?.by) names.add(r.c.steps.first.by);
    if (r.c.steps.final?.by) names.add(r.c.steps.final.by);
  }
  const at = (k: string) => p.data.formula.stages.findIndex((s) => s.key === k);
  const mode = rateBaseOf(ctx);
  /** その面接の通過率。割り方は画面で選んだもの */
  const passRate = (rows: Row[], key: 'first' | 'final', passStage: string): Ratio => {
    let num = 0;
    let den = 0;
    for (const r of rows) {
      const ok = r.c.steps[key]!.r === 'pass';
      if (mode === 'closed' && r.c.state === '選考中') continue;
      if (mode === 'decided' && !ok && at(passStage) >= 0 && undecided(p, r, at(passStage))) continue;
      if (ok) num++;
      den++;
    }
    return { num, den, rate: rate(num, den) };
  };
  const tally = (rows: Row[], key: 'first' | 'final', passStage: string) => {
    const list = rows.map((r) => r.c.steps[key]!);
    let pass = 0,
      fail = 0,
      decline = 0,
      wait = 0;
    for (const s of list) {
      if (s.r === 'pass') pass++;
      else if (s.r === 'fail') fail++;
      else if (s.r === 'decline') decline++;
      else wait++;
    }
    return { n: list.length, wait, pass, fail, decline, ...passRate(rows, key, passStage) };
  };
  const rows = [...names].map((name) => {
    const firstRows = cur.filter((r) => r.c.steps.first?.by === name);
    const finalRows = cur.filter((r) => r.c.steps.final?.by === name);
    const n = firstRows.length + finalRows.length;
    if (n < minCellSize) return { name, suppressed: true as const };
    const offer = firstRows.filter((r) => has(p, r, 'offer')).length;
    const shown = ratio(ctx, firstRows, at('offer'), at('first'));
    return {
      name,
      suppressed: false as const,
      first: tally(firstRows, 'first', 'firstPass'),
      offer,
      offerRate: shown.rate,
      offerNum: shown.num,
      offerDen: shown.den,
      final: tally(finalRows, 'final', 'finalPass'),
    };
  });
  rows.sort((a, b) => ('first' in b ? b.first!.n : 0) - ('first' in a ? a.first!.n : 0));
  const unassigned = cur.filter((r) => r.c.steps.first && !r.c.steps.first.by).length;
  return { suppressed: false, rows, unassigned, smallRate: p.data.formula.smallRate ?? 5 };
}

export const LIST_VIEWS = [
  { key: 'entry', label: 'エントリー全件', dateLabel: 'エントリー日' },
  { key: 'offer', label: '内定者', dateLabel: '内定日' },
  { key: 'accept', label: '承諾者', dateLabel: '承諾日' },
  { key: 'waiting', label: '返事待ち', dateLabel: '内定日' },
] as const;
const LIST_MAX = 300;

/** 候補者一覧（氏名は出さない。候補者IDでATSの画面を開いて確認する）。多くても300件まで */
export function midList(ctx: MidCtx) {
  const { p } = ctx;
  const { cur } = scope(ctx);
  const view = LIST_VIEWS.find((v) => v.key === ctx.query?.view) ?? LIST_VIEWS[0];
  const pick = (r: Row): string | undefined => {
    if (view.key === 'entry') return has(p, r, 'entry') ? r.c.entry : undefined;
    if (view.key === 'offer') return has(p, r, 'offer') ? (r.c.steps.offer?.d ?? '') : undefined;
    if (view.key === 'accept') return has(p, r, 'accept') ? (r.c.steps.accept?.d ?? r.c.steps.offer?.d ?? '') : undefined;
    return has(p, r, 'offer') && r.c.state === '選考中' ? (r.c.steps.offer?.d ?? '') : undefined;
  };
  const list = cur
    .map((r) => ({ r, date: pick(r) }))
    .filter((x): x is { r: Row; date: string } => x.date !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date));
  return {
    suppressed: false,
    views: LIST_VIEWS.map((v) => ({ key: v.key, label: v.label })),
    view: view.key,
    dateLabel: view.dateLabel,
    count: list.length,
    max: LIST_MAX,
    rows: list.slice(0, LIST_MAX).map(({ r, date }) => ({
      id: r.c.id,
      dept: r.c.dept,
      cat: r.c.cat,
      route: r.c.route,
      date,
      status: r.c.current || r.c.state,
    })),
  };
}

/** その年度のうち、データ基準日までに過ぎた割合（過去の年度は1） */
function elapsedShare(p: MidPrepared, fy: number): number {
  if (fy < p.currentFy) return 1;
  if (fy > p.currentFy) return 0;
  const startM = p.data.formula.fiscalYearStartMonth;
  const s = `${fy}-${String(startM).padStart(2, '0')}-01`;
  const e = `${fy + 1}-${String(startM).padStart(2, '0')}-01`;
  return Math.min(1, Math.max(0, (dayDiff(s, p.data.asOf) + 1) / dayDiff(s, e)));
}

/** 段階2：目標との比較（進捗・達成率・見込み・足りない人数、段階ごとの目標人数） */
export function midTarget(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { fy, base, cur } = scope(ctx);
  const plan = planOf(ctx, 'targets', fy);
  if (!plan) return { suppressed: false, available: false as const, fyLabel: fyLabel(fy) };
  const t = plan.value;
  const st = p.data.formula.stages;
  const ai = st.findIndex((s) => s.key === 'accept');
  const share = elapsedShare(p, fy);

  // 見込み：選考中の人が、いまの段階から内定承諾まで進む割合（前年度の実績）を掛けて足す
  const lastYear = base.filter((r) => r.fy === fy - 1);
  const LY = countStages(p, lastYear);
  const convTo = st.map((_, i) => (LY[i] > 0 ? LY[ai] / LY[i] : 0));
  const furthest = (r: Row) => {
    for (let i = st.length - 1; i >= 0; i--) if (r.mask & (1 << i)) return i;
    return 0;
  };
  const forecastOf = (rs: Row[]) => {
    let accepted = 0;
    let expected = 0;
    for (const r of rs) {
      if (r.mask & (1 << ai)) accepted++;
      else if (r.c.state === '選考中') expected += convTo[furthest(r)];
    }
    return { accepted, forecast: Math.round(accepted + expected) };
  };

  const filterDepts = ctx.f.values.dept;
  const depts = Object.keys(t.byDept).filter((d) => !filterDepts || filterDepts.includes(d));
  const byDeptRows = groupBy(cur, (r) => r.c.dept);
  const rows = depts.map((dept) => {
    const rs = byDeptRows.get(dept) ?? [];
    const target = t.byDept[dept];
    if (rs.length > 0 && rs.length < minCellSize) return { dept, target, suppressed: true as const };
    const { accepted, forecast } = forecastOf(rs);
    return {
      dept,
      target,
      suppressed: false as const,
      accepted,
      achievement: rate(accepted, target),
      pace: Math.round(target * share * 10) / 10,
      forecast,
      shortage: Math.max(0, target - forecast),
    };
  });
  const inTarget = cur.filter((r) => t.byDept[r.c.dept] !== undefined);
  const targetSum = depts.reduce((n, d) => n + t.byDept[d], 0);
  const tot = forecastOf(inTarget);
  const overall = {
    target: targetSum,
    accepted: tot.accepted,
    achievement: rate(tot.accepted, targetSum),
    pace: Math.round(targetSum * share * 10) / 10,
    forecast: tot.forecast,
    shortage: Math.max(0, targetSum - tot.forecast),
  };

  // 段階ごとの目標人数：内定承諾の目標から、目標通過率で前の段階へさかのぼる
  const C = countStages(p, inTarget);
  const need: (number | null)[] = st.map(() => null);
  need[ai] = targetSum;
  for (let i = ai; i >= 0; ) {
    const fi = p.fromIdx[i];
    const rt = t.stageRates?.[st[i].key];
    if (fi < 0 || !rt || need[i] === null) break;
    need[fi] = need[i]! / (rt / 100);
    i = fi;
  }
  const stages = st
    .map((s, i) => ({ key: s.key, label: s.label, i }))
    .filter((s) => need[s.i] !== null)
    .map((s) => {
      const full = Math.round(need[s.i]!);
      const toDate = Math.round(need[s.i]! * share);
      return {
        key: s.key,
        label: s.label,
        targetRate: t.stageRates?.[s.key] ?? null,
        actualRate: ratio(ctx, inTarget, s.i, p.fromIdx[s.i]).rate,
        target: full,
        targetToDate: toDate,
        actual: C[s.i],
        gap: C[s.i] - toDate,
      };
    });

  // 月ごとの内定承諾（積み上げ）と、目標の線（年間を均等に配った場合）
  const months = fyMonths(fy, p.data.formula.fiscalYearStartMonth);
  const byM = new Map<string, number>();
  for (const r of inTarget) {
    if (!(r.mask & (1 << ai))) continue;
    const d = r.c.steps.accept?.d ?? r.c.steps.offer?.d ?? r.c.reg;
    byM.set(d.slice(0, 7), (byM.get(d.slice(0, 7)) ?? 0) + 1);
  }
  let acc = 0;
  const asOfMonth = p.data.asOf.slice(0, 7);
  const cumulative = months.map((m, i) => {
    acc += byM.get(m) ?? 0;
    return { month: `${Number(m.slice(5))}月`, actual: fy === p.currentFy && m > asOfMonth ? null : acc, target: Math.round((targetSum * (i + 1)) / 12 * 10) / 10 };
  });

  return {
    suppressed: false,
    available: true as const,
    fyLabel: fyLabel(fy),
    elapsed: Math.round(share * 1000) / 10,
    overall,
    rows,
    stages,
    cumulative,
    planNote: plan.fromSettings ? '' : (p.data.planNote ?? ''),
    /** 設定画面の初めの値に使う、この年度の目標そのもの */
    plan: t,
  };
}

/** 段階3：予算との比較（消化、費用の内訳、段階ごとの単価） */
export function midBudget(ctx: MidCtx) {
  const { p } = ctx;
  if (!ctx.canSeeCost) return { suppressed: true as const, minCellSize: 0 };
  const fy = ctx.f.fy ?? p.currentFy;
  const plan = planOf(ctx, 'budget', fy);
  if (!plan) return { suppressed: false, available: false as const, fyLabel: fyLabel(fy) };
  const b = plan.value;
  // 費用は会社全体でかかるので、事業部などの絞り込みはかけず、年度だけで数える
  const cur = p.rows.filter((r) => r.fy === fy);
  const st = p.data.formula.stages;
  const units = b.units.filter((u) => st.some((s) => s.key === u.stage));
  const unitIdx = units.map((u) => st.findIndex((s) => s.key === u.stage));
  const byRoute = groupBy(cur, (r) => r.c.route);
  const countsOf = (rs: Row[]) => {
    const n = countStages(p, rs);
    return unitIdx.map((i) => n[i]);
  };
  const routeType = new Map<string, string>();
  for (const r of cur) if (!routeType.has(r.c.route)) routeType.set(r.c.route, r.c.routeType);

  const mediaNames = new Set(b.media.map((m) => m.name));
  const mediaCost = b.media.reduce((a, m) => a + m.cost, 0);
  const othersAll = b.others.filter((o) => o.link === 'all' || !mediaNames.has(o.link));
  const allCost = othersAll.reduce((a, o) => a + o.cost, 0);
  const spent = mediaCost + b.others.reduce((a, o) => a + o.cost, 0);
  const totalEntries = b.media.reduce((a, m) => a + (byRoute.get(m.name) ?? []).filter((r) => has(p, r, 'entry')).length, 0);

  const media = b.media.map((m) => {
    const rs = byRoute.get(m.name) ?? [];
    const linked = b.others.filter((o) => o.link === m.name).reduce((a, o) => a + o.cost, 0);
    const entries = rs.filter((r) => has(p, r, 'entry')).length;
    let share = 0;
    if (b.alloc === 'entries' && totalEntries > 0) share = (allCost * entries) / totalEntries;
    if (b.alloc === 'cost' && mediaCost > 0) share = (allCost * m.cost) / mediaCost;
    return { cat: m.cat, name: m.name, type: routeType.get(m.name) ?? 'その他', costMedia: m.cost, costAll: m.cost + linked + share, counts: countsOf(rs) };
  });

  const unitOf = (costAll: number, costMedia: number, counts: number[]) =>
    units.map((u, i) => (counts[i] > 0 ? Math.round(((u.scope === 'media' ? costMedia : costAll) * 10000) / counts[i]) : null));
  const line = (group: string, name: string, costAll: number, costMedia: number, counts: number[]) => ({
    group,
    name,
    cost: Math.round(costAll * 10) / 10,
    counts,
    units: unitOf(costAll, costMedia, counts),
  });
  const sumBy = (keyOf: (m: (typeof media)[number]) => string) => {
    const g = new Map<string, (typeof media)[number][]>();
    for (const m of media) {
      const k = keyOf(m);
      g.set(k, [...(g.get(k) ?? []), m]);
    }
    return [...g.entries()].map(([k, ms]) => ({
      k,
      costAll: ms.reduce((a, m) => a + m.costAll, 0),
      costMedia: ms.reduce((a, m) => a + m.costMedia, 0),
      counts: ms.reduce((acc, m) => acc.map((v, i) => v + m.counts[i]), units.map(() => 0)),
    }));
  };
  const tables = {
    minor: media.map((m) => line(m.cat, m.name, m.costAll, m.costMedia, m.counts)),
    major: sumBy((m) => m.cat).map((g) => line(g.k, g.k, g.costAll, g.costMedia, g.counts)),
    routeType: sumBy((m) => m.type).map((g) => {
      // 経路の種類は、費用のかかっていない経路から来た人も数に入れる
      const counts = countsOf(cur.filter((r) => r.c.routeType === g.k));
      return line(g.k, g.k, g.costAll, g.costMedia, counts);
    }),
  };
  const totalCounts = countsOf(cur);
  const total = line('全体', '全体', spent, mediaCost, totalCounts);

  const pieOf = (list: { label: string; value: number }[]) => {
    const sum = list.reduce((a, x) => a + x.value, 0);
    return list.filter((x) => x.value > 0).map((x) => ({ ...x, pct: rate(x.value, sum) })).sort((a, c) => c.value - a.value);
  };
  const catSum = new Map<string, number>();
  for (const m of b.media) catSum.set(m.cat, (catSum.get(m.cat) ?? 0) + m.cost);
  const othersSum = b.others.reduce((a, o) => a + o.cost, 0);
  const allocNote =
    b.alloc === 'none'
      ? '「全体」に紐付けた費用は、全体の行にだけ入れています'
      : b.alloc === 'entries'
        ? '「全体」に紐付けた費用は、エントリー数の割合で各媒体に配っています'
        : '「全体」に紐付けた費用は、媒体費の割合で各媒体に配っています';

  return {
    suppressed: false,
    available: true as const,
    fyLabel: fyLabel(fy),
    kpi: { budget: b.total, spent: Math.round(spent * 10) / 10, rate: rate(spent, b.total), left: Math.round((b.total - spent) * 10) / 10 },
    pies: {
      major: pieOf([...[...catSum.entries()].map(([label, value]) => ({ label, value })), { label: '媒体以外の費用', value: othersSum }]),
      minor: pieOf(b.media.map((m) => ({ label: m.name, value: m.cost }))),
      kind: pieOf([{ label: '媒体費', value: mediaCost }, ...b.others.map((o) => ({ label: o.label, value: o.cost }))]),
    },
    units: units.map((u) => ({ stage: u.stage, label: u.label, scope: u.scope, target: u.target ?? null, show: u.show })),
    tables,
    total,
    allocNote,
    others: b.others.map((o) => ({ label: o.label, cost: o.cost, link: o.link === 'all' ? '全体' : o.link })),
    planNote: plan.fromSettings ? '' : (p.data.planNote ?? ''),
    /** 設定画面の初めの値に使う、この年度の予算そのもの */
    plan: b,
  };
}

const EDU_KEYS = ['entry', 'docPass', 'first', 'final', 'offer', 'accept'];

/** オプション「偏差値」：偏差値帯ごと・大学群ごとの歩留まり（学校名を外部データの偏差値表と結ぶ） */
export function midEducation(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { cur } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const st = p.data.formula.stages;
  const cols = EDU_KEYS.map((k) => st.findIndex((x) => x.key === k)).filter((i) => i >= 0);
  const ei = st.findIndex((x) => x.key === 'entry');
  const oi = st.findIndex((x) => x.key === 'offer');
  const table = (di: number, order?: string[]) =>
    [...groupBy(cur, (r) => r.dims[di]).entries()]
      .map(([label, rs]) => {
        if (rs.length < minCellSize) return { label, suppressed: true as const };
        const n = countStages(p, rs);
        return { label, suppressed: false as const, counts: cols.map((i) => n[i]), ...ratio(ctx, rs, oi, ei) };
      })
      .sort((a, b) => (order ? order.indexOf(a.label) - order.indexOf(b.label) : ('counts' in b ? b.counts![0] : 0) - ('counts' in a ? a.counts![0] : 0)));
  const devIdx = MID_DIMS.findIndex((d) => d.key === 'devBand');
  const grpIdx = MID_DIMS.findIndex((d) => d.key === 'uniGroup');
  const withSchool = cur.filter((r) => r.c.school);
  const matched = withSchool.filter((r) => r.dev !== undefined);
  const C = countStages(p, cur);
  return {
    suppressed: false,
    columns: cols.map((i) => ({ key: st[i].key, label: st[i].label })),
    total: { counts: cols.map((i) => C[i]), ...ratio(ctx, cur, oi, ei) },
    byBand: table(devIdx, DEV_ORDER),
    byGroup: table(grpIdx),
    coverage: {
      total: cur.length,
      withSchool: withSchool.length,
      matched: matched.length,
      rate: rate(matched.length, withSchool.length),
      missingSchools: new Set(withSchool.filter((r) => r.dev === undefined).map((r) => normSchool(r.c.school!))).size,
    },
    tableRows: p.data.external?.deviation?.length ?? 0,
  };
}

const STEP_LABELS: Record<string, string> = { doc: '書類選考', first: '1次面接', second: '2次面接', final: '最終面接' };
/** 選考ステップの並び。取り込みで flow があればそれを、無ければ5つの段階から作る */
function seqOf(c: MidCandidate): string[] {
  if (c.flow) return c.flow;
  return (['doc', 'first', 'second', 'final'] as const).filter((k) => c.steps[k]).map((k) => STEP_LABELS[k]);
}

/** 選考フローのパターン（設定画面のプレビューにも使う：preview=1 と counted・merge を渡すと、保存前の数え方で数える） */
export function midFlow(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { cur } = scope(ctx);
  const people: FlowPerson[] = cur.map((r) => ({ seq: seqOf(r.c), offer: has(p, r, 'offer'), accept: has(p, r, 'accept') }));
  const kinds = flowKinds(people);
  const saved = ctx.settings?.flow ?? p.data.formula.flow ?? { counted: kinds.map((k) => k.name), merge: [] };
  const preview = parseFlowPreview(ctx.query ?? {}, new Set(kinds.map((k) => k.name)));
  return {
    suppressed: false,
    kinds,
    saved,
    savedAt: ctx.settings?.flow ? (ctx.settings.updatedAt ?? '') : '',
    preview: !!preview,
    ...flowPatterns(people, preview ?? saved, { minCellSize }),
    // 中途：パターンごとの選考の進み方（保存前のプレビューでは出さない）
    progress: preview ? null : patternProgress(ctx, cur, saved),
  };
}

/** 選考の流れの表に出す段階（計算式にあるものだけ） */
const PROGRESS_KEYS = ['entry', 'docPass', 'first', 'firstPass', 'second', 'final', 'finalPass', 'offer', 'accept'];
const PROGRESS_TOP = 10;

/**
 * 選考フローのパターンごとに、段階ごとの人数・通過率・いまの状態・かかっている日数を出す。
 * 通過率は計算式の from の段階から（最終面接は1次通過から）。日数は計算式の total の区間（エントリー→内定承諾など）の中央値
 */
function patternProgress(ctx: MidCtx, rows: Row[], s: FlowSettings) {
  const { p, minCellSize } = ctx;
  const st = p.data.formula.stages;
  const cols = PROGRESS_KEYS.map((k) => st.findIndex((x) => x.key === k)).filter((i) => i >= 0);
  const total = p.data.formula.leadtimes.find((l) => l.total);
  const smallRate = p.data.formula.smallRate ?? 5;
  const groups = groupBy(rows, (r) => {
    const steps = patternOf(seqOf(r.c), s);
    return steps.length ? steps.join(' → ') : NO_STEP;
  });
  const make = (label: string, rs: Row[]) => {
    if (rs.length < minCellSize) return { label, suppressed: true as const };
    const n = countStages(p, rs);
    const ratios = cols.map((ci) => (p.fromIdx[ci] < 0 ? null : ratio(ctx, rs, ci, p.fromIdx[ci])));
    const lt = total ? stats(rs.map((r) => daysBetween(r.c, total.from, total.to)).filter((v): v is number => v !== null)) : null;
    return {
      label,
      suppressed: false as const,
      count: rs.length,
      counts: cols.map((i) => n[i]),
      rates: ratios.map((x) => x?.rate ?? null),
      nums: ratios.map((x) => x?.num ?? 0),
      bases: ratios.map((x) => x?.den ?? 0),
      states: STATE_ORDER.map((k) => rs.filter((r) => r.c.state === k).length),
      days: lt ? lt.median : null,
      daysN: lt ? lt.n : 0,
    };
  };
  const list = [...groups.entries()].filter(([k]) => k !== NO_STEP).sort((a, b) => b[1].length - a[1].length);
  return {
    columns: cols.map((i) => ({ key: st[i].key, label: st[i].label })),
    states: STATE_ORDER,
    daysLabel: total?.label ?? '',
    smallRate,
    rows: list.slice(0, PROGRESS_TOP).map(([k, rs]) => make(k, rs)),
    rest: list.length > PROGRESS_TOP ? list.slice(PROGRESS_TOP).reduce((n, [, rs]) => n + rs.length, 0) : 0,
    none: groups.get(NO_STEP)?.length ?? 0,
  };
}

const STATE_ORDER = ['選考中', '見送り', '辞退', '内定辞退', '内定承諾'];

/** 2つの日付の間の日数（両方そろっていて、順番が逆でない人だけ） */
function daysBetween(c: MidCandidate, from: string, to: string): number | null {
  const a = dateRef(c, from);
  const b = dateRef(c, to);
  if (!a || !b) return null;
  const d = dayDiff(a, b);
  return d >= 0 ? d : null;
}

/** いちばん新しい動き（登録・応募・選考の日時・結果連絡）の日 */
function lastActivity(c: MidCandidate): string {
  let last = c.reg;
  if (c.entry && c.entry > last) last = c.entry;
  for (const s of Object.values(c.steps)) {
    if (s?.d && s.d > last) last = s.d;
    if (s?.n && s.n > last) last = s.n;
  }
  return last;
}

const STUCK_BANDS: [number, string][] = [
  [7, '7日以内'],
  [14, '8〜14日'],
  [30, '15〜30日'],
  [Infinity, '31日以上'],
];
const DIST_BANDS: [number, string][] = [
  [14, '〜14日'],
  [30, '15〜30日'],
  [45, '31〜45日'],
  [60, '46〜60日'],
  [90, '61〜90日'],
  [Infinity, '91日〜'],
];
const LT_GROUPS = [
  { key: 'routeType', label: '経路の種類' },
  { key: 'dept', label: '事業部' },
  { key: 'cat', label: '求人カテゴリ' },
  { key: 'pattern', label: '選考フローのパターン' },
] as const;

/**
 * リードタイム（段階と段階の間にかかった日数）。中央値で示し、平均と人数も並べる（docs/kpi-rules.md：日数は暦日の中央値）。
 * - 区間は計算式の leadtimes（両方の日付がそろっている人だけで計算）
 * - 前年度（今年度を見ているときは同時期）と比べる
 * - 登録月ごと（その月に登録した人が、どれだけかかったか）
 * - 経路の種類・事業部・求人カテゴリ・選考フローのパターンごと
 * - いま選考中の人が、最後の動きから何日止まっているか（滞留）
 */
export function midLeadtime(ctx: MidCtx) {
  const { p, minCellSize } = ctx;
  const { fy, base, cur, prev, isCurrent } = scope(ctx);
  if (cur.length < minCellSize) return hidden(minCellSize);
  const lts = p.data.formula.leadtimes;
  const smallRate = p.data.formula.smallRate ?? 5;
  const listOf = (rs: Row[], i: number) => rs.map((r) => daysBetween(r.c, lts[i].from, lts[i].to)).filter((v): v is number => v !== null);
  const intervals = lts.map((l, i) => {
    const c = stats(listOf(cur, i));
    const b = stats(listOf(prev, i));
    return { label: l.label, total: !!l.total, cur: c, prev: b, diff: c.median !== null && b.median !== null ? r1(c.median - b.median) : null };
  });
  const months = fyMonths(fy, p.data.formula.fiscalYearStartMonth).filter((m) => !isCurrent || m <= p.data.asOf.slice(0, 7));
  const byMonthRows = groupBy(cur, (r) => r.month);
  const byMonth = months.map((m) => {
    const rs = byMonthRows.get(m) ?? [];
    return { month: m, label: `${Number(m.slice(5))}月`, values: lts.map((_, i) => (rs.length && rs.length < minCellSize ? null : stats(listOf(rs, i)))) };
  });
  const flowSettings = ctx.settings?.flow ?? p.data.formula.flow ?? { counted: [], merge: [] };
  const keyOf = (g: (typeof LT_GROUPS)[number]['key'], r: Row) => {
    if (g === 'pattern') {
      const steps = patternOf(seqOf(r.c), flowSettings);
      return steps.length ? steps.join(' → ') : NO_STEP;
    }
    return r.dims[DIM_INDEX[g]];
  };
  const groups = LT_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    rows: [...groupBy(cur, (r) => keyOf(g.key, r)).entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 30)
      .map(([name, rs]) => (rs.length < minCellSize ? { name, suppressed: true as const } : { name, suppressed: false as const, count: rs.length, values: lts.map((_, i) => stats(listOf(rs, i))) })),
  }));
  const totalIdx = lts.findIndex((l) => l.total);
  const dist = totalIdx < 0 ? [] : DIST_BANDS.map(([, label]) => ({ label, count: 0 }));
  if (totalIdx >= 0) for (const d of listOf(cur, totalIdx)) dist[DIST_BANDS.findIndex(([max]) => d <= max)].count++;
  // 滞留：年度に関係なく、いま選考中の人（絞り込みは効かせる）。最後の動きからデータ基準日までの日数
  const active = base.filter((r) => r.c.state === '選考中');
  const stuckBy = groupBy(active, (r) => r.c.current || '（いまの段階が空欄）');
  const stuck = {
    bands: STUCK_BANDS.map(([, l]) => l),
    rows: [...stuckBy.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([name, rs]) => {
        if (rs.length < minCellSize) return { name, suppressed: true as const };
        const counts = STUCK_BANDS.map(() => 0);
        for (const r of rs) counts[STUCK_BANDS.findIndex(([max]) => dayDiff(lastActivity(r.c), p.data.asOf) <= max)]++;
        return { name, suppressed: false as const, count: rs.length, counts };
      }),
    total: active.length,
    over14: active.filter((r) => dayDiff(lastActivity(r.c), p.data.asOf) > 14).length,
  };
  return {
    suppressed: false,
    fyLabel: fyLabel(fy),
    prevLabel: isCurrent ? `${fyLabel(fy - 1)}同時期` : fyLabel(fy - 1),
    asOf: p.data.asOf,
    smallRate,
    intervals,
    byMonth,
    groups,
    dist,
    totalLabel: totalIdx >= 0 ? lts[totalIdx].label : '',
    stuck,
  };
}

export const MID_METRICS: Record<string, (ctx: MidCtx) => unknown> = {
  midFlow,
  midLeadtime,
  midEducation,
  midOptions,
  midOverview,
  midChannel,
  midJob,
  midMonthly,
  midPerson,
  midList,
  midTarget,
  midBudget,
};
