/**
 * 新卒の選考状況（候補者1人1行・段階ごとの到達日）から、BIの各グラフの数字を作る。
 * 計算式は会社ごとの設定ファイル（config/formulas/*.json）に書き、ここは共通の数え方だけを持つ。
 */
import { type FlowPerson, type FlowSettings, flowKinds, flowPatterns, parseFlowPreview } from './flow.js';

/** 取り込み後の候補者1人分（氏名・連絡先・生年月日は持たない） */
export interface Candidate {
  /** 取り込み時に作り直した番号（かんりくんのIDそのものではない） */
  id: string;
  entryDate: string; // YYYY-MM-DD
  school: string;
  faculty: string;
  gender: string;
  pref: string;
  bunri: string;
  univGroup: string;
  deviation: number | null;
  firstEntryClass: string;
  firstEntryRoute: string;
  /** 現在の選考段階（かんりくん） */
  status: string;
  /** 選考状況：選考中／不合格／選考辞退／内定承諾 */
  selectionState?: string;
  /** ひらめきテスト案内：あり／なし（表示時に、計算式ファイルの hirameki と到達日で決め直す） */
  hirameki: string;
  pastAccept: string;
  /** 1次面接官 */
  interviewer1?: string;
  /** 希望職種。jobTypeHistory があるときは、表示時にその中の一番新しいものに決め直す */
  jobType?: string;
  /**
   * 面接ごとの希望職種（かんりくんの「希望職種（人事のみ記載）」の列を、並び順＝選考の早い順に並べたもの。空欄も含む）
   * 例：1次・2次・最終の3列なら ['組み込みエンジニア(ソフト)', '組み込みエンジニア(ハード)', '']
   */
  jobTypeHistory?: string[];
  /** 到達点の名前 → 到達日（YYYY-MM-DD） */
  milestones: Record<string, string>;
}

type Band = { label: string; min?: number; below?: number; missing?: boolean };

export interface Formula {
  status: string;
  stages: { key: string; label: string; reachedBy: string[] }[];
  stopMilestones: string[];
  waiting: { key: string; label: string; kind: 'before' | 'info'; column: string; statuses: string[] }[];
  deviationBands: Band[];
  studentBands?: Band[];
  jobTypes?: string[];
  /** 希望職種の書き方の揺れをまとめる決まり。上から順に見て、最初に含まれる言葉の職種にする（どれも含まなければ書かれたまま） */
  jobTypeKeywords?: JobTypeKeyword[];
  dev52?: { threshold: number };
  hirameki?: HiramekiRule;
  /** 選考フローのパターンに使う選考の種類：その選考の到達点のどれかに着いていれば「通った」とし、最初の到達日で並べる */
  flowSteps?: { name: string; milestones: string[] }[];
  /** 選考フローの数え方（画面で保存した設定が無いときに使う） */
  flow?: FlowSettings;
  /** パターンごとの結果に使う段階（内定・内定承諾にあたる段階の key） */
  flowOutcome?: { offer: string; accept: string };
}

export interface JobTypeKeyword {
  /** 希望職種にこの言葉が含まれていれば */
  contains: string;
  /** この職種として数える */
  jobType: string;
}

/** 希望職種を、決まり（jobTypeKeywords）で集計用の職種名にする。例：「ソフトウェアエンジニア（組込み）」→「組み込みエンジニア(ソフト)」 */
export function normalizeJobType(raw: string | undefined, rules: JobTypeKeyword[] | undefined): string | undefined {
  if (!raw) return raw;
  const hit = rules?.find((r) => raw.includes(r.contains));
  return hit ? hit.jobType : raw;
}

export interface HiramekiRule {
  /** この到達点のどれかに着いたことがあればguided（あり） */
  guidedIf: string[];
  guided: string;
  notGuided: string;
}

/** ひらめきテスト案内：決められた到達点に着いたことがあればguided（あり）、無ければ notGuided（なし） */
export function hiramekiOf(rule: HiramekiRule, milestones: Record<string, string>): string {
  return rule.guidedIf.some((m) => milestones[m]) ? rule.guided : rule.notGuided;
}

/** 面接ごとの希望職種のうち、一番新しい（一番後ろの、空欄でない）もの。2次面接まで進んだ人は2次の希望職種になる */
export function latestJobType(history: string[] | undefined): string | undefined {
  if (!history) return undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    const v = (history[i] ?? '').trim();
    if (v) return v;
  }
  return undefined;
}

export interface SelectionData {
  cohortLabel: string;
  asOf: string;
  sampleData: boolean;
  formula: Formula;
  candidates: Candidate[];
  /** 職種ごとの採用目標数（入力用スプレッドシートから） */
  targets?: Record<string, number>;
  /** 目標（段階ごとの人数）と予算。KPI比較・予算管理を使う会社だけ。サンプルではダミーを入れている */
  plan?: SelectionPlan;
}

/** 新卒の目標と予算（金額は円） */
export interface SelectionPlan {
  note?: string;
  /** 段階 key → 目標人数 */
  targets?: Record<string, number>;
  budget?: {
    totalYen: number;
    /** 今の時点で使っている予定の割合（%）。消化のペースを比べるのに使う */
    planRate?: number;
    /** 媒体ごとの費用。媒体名は初回エントリー経路と同じ書き方にする */
    media: { name: string; costYen: number }[];
    /** 単価を出す段階と、その目標単価（円） */
    unitStage: string;
    unitTargetYen?: number;
  };
}

/** 絞り込みに使える項目。画面のプルダウンと1対1（元のBIと同じ並び） */
export const FILTER_DIMS = [
  { key: 'entryMonth', label: 'エントリー月' },
  { key: 'univGroup', label: '大学群' },
  { key: 'school', label: '学校名' },
  { key: 'faculty', label: '学部名' },
  { key: 'bunri', label: '文理区分' },
  { key: 'pref', label: '現住所都道府県' },
  { key: 'gender', label: '性別' },
  { key: 'status', label: '現在の選考ステータス' },
  { key: 'selectionState', label: '選考状況' },
  { key: 'firstEntryClass', label: '初回エントリー分類' },
  { key: 'firstEntryRoute', label: '初回エントリー経路' },
  { key: 'hirameki', label: 'ひらめきテスト案内' },
  { key: 'pastAccept', label: '過去承諾学校（年度）' },
  { key: 'dev52', label: '偏差値区分' },
] as const;
export type DimKey = (typeof FILTER_DIMS)[number]['key'];

export interface Filters {
  values: Partial<Record<DimKey, string[]>>;
  from?: string;
  to?: string;
  devMin?: number;
  devMax?: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** クエリ文字列から絞り込み条件を作る。知らない項目は無視し、値の長さと数を制限する。 */
export function parseFilters(q: Record<string, unknown>): Filters {
  const values: Filters['values'] = {};
  for (const d of FILTER_DIMS) {
    const raw = q[d.key];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw])
      .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80)
      .slice(0, 50);
    if (list.length) values[d.key] = list;
  }
  const num = (v: unknown) => (typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  return {
    values,
    from: typeof q.from === 'string' && DATE.test(q.from) ? q.from : undefined,
    to: typeof q.to === 'string' && DATE.test(q.to) ? q.to : undefined,
    devMin: num(q.devMin),
    devMax: num(q.devMax),
  };
}

/**
 * 読み込み時に1回だけ、候補者ごとに「どの段階まで進んだか」と絞り込み用の値を決めておく。
 * 計算時間を短くするため（Cloudflare の無料プランは1回の計算時間が短い）、
 * 段階は数値の印（ビット）で持ち、人数は候補者を1回なめるだけで数える。
 */
export interface Prepared {
  data: SelectionData;
  rows: Row[];
  /** 段階の key → 印（ビット） */
  stageBit: Record<string, number>;
}
interface Row {
  c: Candidate;
  /** 着いた段階の印の合計（stages[i] に着いていれば 1 << i） */
  mask: number;
  devBand: string;
  dev52: string;
  entryMonth: string;
  selectionState: string;
  /** 絞り込み項目ごとの値（FILTER_DIMS と同じ並び） */
  dims: string[];
  /** 学生別分析の帯（formula.studentBands）に入っているかの印（i 番目の帯なら 1 << i） */
  bands: number;
}

/** 段階 key に着いているか */
function has(p: Prepared, r: Row, key: string): boolean {
  const b = p.stageBit[key];
  return b !== undefined && (r.mask & b) !== 0;
}

/** 段階ごとの人数を、候補者を1回なめるだけで数える（stages の並び） */
function countStages(p: Prepared, rows: Row[]): number[] {
  const n = p.data.formula.stages.length;
  const counts = new Array<number>(n).fill(0);
  for (const r of rows) {
    let m = r.mask;
    for (let i = 0; m !== 0 && i < n; i++, m >>>= 1) if (m & 1) counts[i]++;
  }
  return counts;
}

/** 値ごとにまとめる（最初に出てきた順） */
function groupBy(rows: Row[], keyOf: (r: Row) => string): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export function prepare(data: SelectionData): Prepared {
  const { stages, deviationBands } = data.formula;
  const threshold = data.formula.dev52?.threshold ?? 52;
  // ひらめきテスト案内は、データに入っている値ではなく、到達日から表示時に決め直す
  // （取り込み直しをしなくても、計算式ファイルの hirameki の決め方がそのまま効くように）
  const rule = data.formula.hirameki;
  // 希望職種は、面接ごとの列があれば一番新しい面接のものにする（表示時に決めるので、決め方を変えても取り込み直しは要らない）
  const candidates = data.candidates.map((c) => ({
    ...c,
    hirameki: rule ? hiramekiOf(rule, c.milestones) : c.hirameki,
    jobType: normalizeJobType(c.jobTypeHistory ? latestJobType(c.jobTypeHistory) : c.jobType, data.formula.jobTypeKeywords),
  }));
  if (stages.length > 31) throw new Error('段階が多すぎます（31まで）');
  const stageBit: Record<string, number> = {};
  stages.forEach((s, i) => (stageBit[s.key] = 1 << i));
  const rows = candidates.map((c) => {
    // 後ろの段階に着いていれば、前の段階も通ったものとして数える
    let mask = 0;
    let later = false;
    for (let i = stages.length - 1; i >= 0; i--) {
      const s = stages[i];
      if (later || s.reachedBy.some((m) => c.milestones[m])) {
        mask |= 1 << i;
        later = true;
      }
    }
    const dev52 = c.deviation === null ? '偏差値なし' : c.deviation >= threshold ? `${threshold}以上` : `${threshold}未満`;
    const accepted = stageBit.accepted !== undefined && (mask & stageBit.accepted) !== 0;
    const selectionState = accepted ? '内定承諾' : c.selectionState || '選考中';
    let bands = 0;
    (data.formula.studentBands ?? []).forEach((b, i) => {
      if (i < 31 && inBand(c.deviation, b)) bands |= 1 << i;
    });
    const row: Row = { c, mask, devBand: bandOf(c.deviation, deviationBands), dev52, entryMonth: c.entryDate.slice(0, 7), selectionState, dims: [], bands };
    row.dims = FILTER_DIMS.map((d) => dimValue(row, d.key));
    return row;
  });
  return { data: { ...data, candidates }, rows, stageBit };
}

function inBand(dev: number | null, b: Band): boolean {
  if (b.missing) return dev === null;
  if (dev === null) return false;
  return (b.min === undefined || dev >= b.min) && (b.below === undefined || dev < b.below);
}

function bandOf(dev: number | null, bands: Band[]): string {
  return bands.find((b) => inBand(dev, b))?.label ?? '偏差値なし';
}

function dimValue(r: Row, key: DimKey): string {
  if (key === 'dev52') return r.dev52;
  if (key === 'entryMonth') return r.entryMonth;
  if (key === 'selectionState') return r.selectionState;
  return (r.c[key] as string) || '（空欄）';
}

const DIM_INDEX = Object.fromEntries(FILTER_DIMS.map((d, i) => [d.key, i])) as Record<DimKey, number>;

export function applyFilters(p: Prepared, f: Filters): Row[] {
  const checks = (Object.entries(f.values) as [DimKey, string[]][]).map(([k, list]) => [DIM_INDEX[k], new Set(list)] as const);
  return p.rows.filter((r) => {
    for (const [i, set] of checks) {
      if (!set.has(r.dims[i])) return false;
    }
    if (f.from && r.c.entryDate < f.from) return false;
    if (f.to && r.c.entryDate > f.to) return false;
    if (f.devMin !== undefined && (r.c.deviation === null || r.c.deviation < f.devMin)) return false;
    if (f.devMax !== undefined && (r.c.deviation === null || r.c.deviation > f.devMax)) return false;
    return true;
  });
}

const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** 最初のエントリー月からデータ基準日の月まで（データごとに1回だけ求める） */
const monthsCache = new WeakMap<Prepared, string[]>();
function monthsOf(p: Prepared): string[] {
  let months = monthsCache.get(p);
  if (!months) {
    let first = '';
    for (const r of p.rows) if (!first || r.entryMonth < first) first = r.entryMonth;
    months = first ? monthsBetween(first, p.data.asOf.slice(0, 7)) : [];
    monthsCache.set(p, months);
  }
  return months;
}

export interface SelectionCtx {
  p: Prepared;
  rows: Row[];
  /** これより少ない人数の区分は数字を伏せる（自社担当は0で伏せない） */
  minCellSize: number;
}

/** 段階ごとの人数・通過率と、待ち人数（現在の選考段階がその状態の人） */
function funnelOf(p: Prepared, rows: Row[]) {
  const n = countStages(p, rows);
  const counts = p.data.formula.stages.map((s, i) => ({ key: s.key, label: s.label, count: n[i] }));
  const stages = counts.map((s, i) => ({ ...s, rateFromPrev: i === 0 ? null : rate(s.count, counts[i - 1].count) }));
  const byStatus = new Map<string, number>();
  for (const r of rows) if (r.selectionState === '選考中') byStatus.set(r.c.status, (byStatus.get(r.c.status) ?? 0) + 1);
  const waiting = p.data.formula.waiting.map((w) => ({
    key: w.key,
    label: w.label,
    kind: w.kind,
    column: w.column,
    count: [...new Set(w.statuses)].reduce((sum, st) => sum + (byStatus.get(st) ?? 0), 0),
  }));
  return { total: rows.length, stages, waiting };
}

const hidden = (minCellSize: number) => ({ suppressed: true as const, minCellSize });

/** 全体進捗 */
export function progress({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  return { suppressed: false, ...funnelOf(p, rows) };
}

/** エントリー推移：月ごとのエントリー数、前月・直近30日との比較、初回エントリー分類の内訳 */
export function entryTrend({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const asOf = p.data.asOf;
  const months = monthsOf(p);
  const byMonth = new Map<string, number>();
  for (const r of rows) byMonth.set(r.entryMonth, (byMonth.get(r.entryMonth) ?? 0) + 1);
  const series = months.map((m) => ({ month: m, entries: byMonth.get(m) ?? 0 }));

  const thisMonth = asOf.slice(0, 7);
  const prevMonth = months.length > 1 ? months[months.length - 2] : '';
  const d = new Date(`${asOf}T00:00:00Z`);
  const ago = (n: number) => new Date(d.getTime() - n * 86400000).toISOString().slice(0, 10);
  const d30 = ago(30);
  const d60 = ago(60);
  let last30 = 0;
  let prior30 = 0;
  for (const r of rows) {
    const e = r.c.entryDate;
    if (e > d30 && e <= asOf) last30++;
    else if (e > d60 && e <= d30) prior30++;
  }

  const byClass = new Map<string, number>();
  for (const r of rows) byClass.set(r.c.firstEntryClass, (byClass.get(r.c.firstEntryClass) ?? 0) + 1);
  const breakdown = [...byClass.entries()]
    .map(([name, count]) => ({ name, count: count < minCellSize ? null : count }))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));

  return {
    suppressed: false,
    asOf,
    series,
    thisMonth: { month: thisMonth, entries: byMonth.get(thisMonth) ?? 0, prev: byMonth.get(prevMonth) ?? 0 },
    last30: { entries: last30, prior: prior30 },
    breakdown,
  };
}

const SEGMENT_KEYS = ['entry', 'seminarBooked', 'finalPassed', 'accepted'];

/** セグメント分析：エントリー月別・初回エントリー分類別の主要段階と内定承諾率 */
export function segments({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const stageList = p.data.formula.stages;
  const labels = stageList.filter((s) => SEGMENT_KEYS.includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
  const idx = labels.map((l) => stageList.findIndex((s) => s.key === l.key));
  const group = (keyOf: (r: Row) => string) => {
    return [...groupBy(rows, keyOf).entries()].map(([name, rs]) => {
      if (rs.length < minCellSize) return { name, suppressed: true as const };
      const n = countStages(p, rs);
      const counts = Object.fromEntries(labels.map((l, i) => [l.key, n[idx[i]]]));
      return { name, suppressed: false as const, counts, acceptRate: rate(counts.accepted, counts.finalPassed) };
    });
  };
  const entryOf = (r: { suppressed: boolean; counts?: Record<string, number> }) => (r.suppressed ? 0 : r.counts!.entry);
  return {
    suppressed: false,
    columns: labels,
    byMonth: group((r) => r.entryMonth).sort((a, b) => a.name.localeCompare(b.name)),
    byClass: group((r) => r.c.firstEntryClass).sort((a, b) => entryOf(b) - entryOf(a)),
  };
}

/** 詳細分析：エントリー月ごとの全段階の人数と通過率、総計 */
export function detail({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const stages = p.data.formula.stages.map((s) => ({ key: s.key, label: s.label }));
  const make = (name: string, rs: Row[]) => {
    if (rs.length < minCellSize) return { name, suppressed: true as const };
    const counts = countStages(p, rs);
    return { name, suppressed: false as const, counts, rates: counts.map((c, i) => (i === 0 ? null : rate(c, counts[i - 1]))) };
  };
  const byMonth = groupBy(rows, (r) => r.entryMonth);
  const months = [...byMonth.keys()].sort();
  return {
    suppressed: false,
    stages,
    rows: months.map((m) => make(m, byMonth.get(m)!)),
    total: make('総計', rows),
  };
}

const AFTER_FIRST = ['first1Attended', 'first1Passed', 'second2Booked', 'second2Attended', 'second2Passed', 'finalBooked', 'finalAttended', 'finalPassed', 'accepted', 'joining'];

/** 面接官別分析：1次面接官ごとの、1次参加以降の人数・通過率と、1次合格からの到達率 */
export function interviewers({ p, rows, minCellSize }: SelectionCtx) {
  const stageList = p.data.formula.stages;
  const stages = stageList.filter((s) => AFTER_FIRST.includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
  const idx = stages.map((st) => stageList.findIndex((s) => s.key === st.key));
  const attended = rows.filter((r) => has(p, r, 'first1Attended'));
  const byName = groupBy(
    attended.filter((r) => !!r.c.interviewer1),
    (r) => r.c.interviewer1!,
  );
  const mk = (name: string, rs: Row[]) => {
    if (rs.length < minCellSize) return { name, suppressed: true as const };
    const n = countStages(p, rs);
    const counts = idx.map((i) => n[i]);
    const at = (k: string) => counts[stages.findIndex((s) => s.key === k)];
    return {
      name,
      suppressed: false as const,
      counts,
      rates: counts.map((c, i) => (i === 0 ? null : rate(c, counts[i - 1]))),
      fromPass: {
        second2Passed: rate(at('second2Passed'), at('first1Passed')),
        finalPassed: rate(at('finalPassed'), at('first1Passed')),
        accepted: rate(at('accepted'), at('first1Passed')),
        joining: rate(at('joining'), at('first1Passed')),
      },
    };
  };
  const list = [...byName.entries()].map(([n, rs]) => mk(n, rs)).sort((a, b) => ('counts' in b ? b.counts![0] : 0) - ('counts' in a ? a.counts![0] : 0));
  return { suppressed: false, stages, rows: list, total: mk('全体', attended), unassigned: attended.filter((r) => !r.c.interviewer1).length };
}

/** 職種別分析：全体と職種ごとの進捗、目標数と達成率（入社予定 ÷ 目標数） */
export function jobTypes({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const targets = p.data.targets ?? {};
  const names = [...new Set([...(p.data.formula.jobTypes ?? []), ...rows.map((r) => r.c.jobType).filter((v): v is string => !!v)])];
  const joiningOf = (f: ReturnType<typeof funnelOf>) => f.stages.find((s) => s.key === 'joining')?.count ?? 0;
  const mk = (name: string, rs: Row[], target: number | null) => {
    if (rs.length > 0 && rs.length < minCellSize) return { name, suppressed: true as const, target };
    const f = funnelOf(p, rs);
    return { name, suppressed: false as const, target, achievement: target ? rate(joiningOf(f), target) : null, ...f };
  };
  const sumTarget = names.reduce((n, k) => n + (targets[k] ?? 0), 0);
  return {
    suppressed: false,
    overall: mk('全体進捗', rows, sumTarget || null),
    groups: (() => {
      const byJob = groupBy(rows, (r) => r.c.jobType ?? '');
      return names.map((n) => mk(n, byJob.get(n) ?? [], targets[n] ?? null));
    })(),
    noJobType: rows.filter((r) => !r.c.jobType).length,
  };
}

/** 学生別分析：偏差値の帯ごとの進捗 */
export function studentBands({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const bands = p.data.formula.studentBands ?? [];
  const mk = (name: string, rs: Row[]) => (rs.length > 0 && rs.length < minCellSize ? { name, suppressed: true as const } : { name, suppressed: false as const, ...funnelOf(p, rs) });
  return {
    suppressed: false,
    overall: mk('全体進捗', rows),
    groups: bands.map((b, i) => mk(b.label, i < 31 ? rows.filter((r) => (r.bands & (1 << i)) !== 0) : rows.filter((r) => inBand(r.c.deviation, b)))),
    noDeviation: rows.filter((r) => r.c.deviation === null).length,
  };
}

/** 絞り込みの選択肢（件数つき）。少人数の値も選べるが、件数は伏せる。 */
const optionsCache = new WeakMap<Prepared, Map<number, unknown>>();
export function options(ctx: SelectionCtx) {
  // 選択肢は絞り込みに関係なく同じなので、データと伏せる人数ごとに1回だけ作る
  let byMin = optionsCache.get(ctx.p);
  if (!byMin) optionsCache.set(ctx.p, (byMin = new Map()));
  if (!byMin.has(ctx.minCellSize)) byMin.set(ctx.minCellSize, buildOptions(ctx));
  return byMin.get(ctx.minCellSize);
}

function buildOptions({ p, minCellSize }: SelectionCtx) {
  const dims = FILTER_DIMS.map((d, di) => {
    const m = new Map<string, number>();
    for (const r of p.rows) m.set(r.dims[di], (m.get(r.dims[di]) ?? 0) + 1);
    const values = [...m.entries()]
      .map(([value, count]) => ({ value, count: count < minCellSize ? null : count }))
      .sort((a, b) => (d.key === 'entryMonth' || d.key === 'pastAccept' ? a.value.localeCompare(b.value) : (b.count ?? 0) - (a.count ?? 0) || a.value.localeCompare(b.value)));
    return { key: d.key, label: d.label, values };
  });
  const devs = p.rows.map((r) => r.c.deviation).filter((v): v is number => v !== null);
  const dates = p.rows.map((r) => r.c.entryDate).sort();
  return {
    cohortLabel: p.data.cohortLabel,
    asOf: p.data.asOf,
    sampleData: p.data.sampleData,
    formulaStatus: p.data.formula.status,
    dims,
    deviation: { min: devs.length ? Math.floor(Math.min(...devs)) : 0, max: devs.length ? Math.ceil(Math.max(...devs)) : 0 },
    entryRange: { from: dates[0] ?? '', to: dates[dates.length - 1] ?? '' },
  };
}

/** 選考フローのパターン（設定画面のプレビューにも使う） */
export function selectionFlow(p: Prepared, rows: Row[], saved: FlowSettings | undefined, query: Record<string, unknown>, minCellSize: number) {
  const steps = p.data.formula.flowSteps ?? [];
  const out = p.data.formula.flowOutcome;
  const people: FlowPerson[] = rows.map((r) => {
    const seq = steps
      .map((st) => ({ name: st.name, d: st.milestones.map((m) => r.c.milestones[m]).filter(Boolean).sort()[0] }))
      .filter((x): x is { name: string; d: string } => !!x.d)
      .sort((a, b) => a.d.localeCompare(b.d))
      .map((x) => x.name);
    return { seq, offer: !!out && has(p, r, out.offer), accept: !!out && has(p, r, out.accept) };
  });
  const kinds = flowKinds(people);
  const current = saved ?? p.data.formula.flow ?? { counted: kinds.map((k) => k.name), merge: [] };
  const preview = parseFlowPreview(query, new Set(kinds.map((k) => k.name)));
  return { suppressed: false, kinds, saved: current, preview: !!preview, ...flowPatterns(people, preview ?? current, { minCellSize }) };
}

/* ---------- 画面上段のカード・累計グラフ・目標・予算 ---------- */

/** カードに出す段階（formula にある key だけ使う）と、カードでの呼び名 */
const CARD_KEYS: [string, string][] = [
  ['entry', 'エントリー'],
  ['seminarAttended', '説明会参加'],
  ['finalPassed', '内定'],
  ['accepted', '内定承諾'],
];
/** 累計グラフに出す段階 */
const CUMULATIVE_KEY = 'seminarAttended';

const shiftDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

/** 段階ごとに、その人が着いた日（後ろの段階に着いていれば、その日までに前の段階も通ったものとする）。着いていなければ '' */
function stageDates(p: Prepared, r: Row): string[] {
  const st = p.data.formula.stages;
  const out = new Array<string>(st.length).fill('');
  let later = '';
  for (let i = st.length - 1; i >= 0; i--) {
    const own = st[i].reachedBy.map((m) => r.c.milestones[m]).filter(Boolean).sort()[0] ?? '';
    const d = own && later ? (own < later ? own : later) : own || later;
    out[i] = d;
    if (d) later = d;
  }
  // 着いた印はあるのに日付が無い段階は、エントリー日で数える（取り込み元に日付が無いことがある）
  for (let i = 0; i < st.length; i++) if (!out[i] && (r.mask & (1 << i))) out[i] = r.c.entryDate;
  return out;
}

/** 上段のカード（今と30日前の人数）と、累計グラフ（月末時点の累計） */
export function selCards({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const asOf = p.data.asOf;
  const before = shiftDays(asOf, -30);
  const idx = Object.fromEntries(p.data.formula.stages.map((s, i) => [s.key, i]));
  const keys = CARD_KEYS.filter(([k]) => idx[k] !== undefined);
  const dates = rows.map((r) => stageDates(p, r));
  const countAt = (i: number, day: string) => dates.reduce((n, d) => n + (d[i] && d[i] <= day ? 1 : 0), 0);
  const cards = keys.map(([key, label]) => ({ key, label, count: countAt(idx[key], asOf), prev: countAt(idx[key], before) }));
  const ci = idx[CUMULATIVE_KEY];
  const months = monthsOf(p);
  const monthEnd = (m: string) => {
    const [y, mo] = m.split('-').map(Number);
    const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
    return last < asOf ? last : asOf;
  };
  const cumulative =
    ci === undefined
      ? null
      : { key: CUMULATIVE_KEY, label: p.data.formula.stages[ci].label.replace('-', ''), series: months.map((m) => ({ month: m, count: countAt(ci, monthEnd(m)) })) };
  return { suppressed: false, asOf, compareTo: before, cards, cumulative };
}

/** 目標（KPI比較を使う会社だけ）。カードの段階と累計グラフの段階の目標人数 */
export function selTarget({ p }: SelectionCtx) {
  const t = p.data.plan?.targets;
  if (!t) return { suppressed: false, available: false as const };
  const keys = [...CARD_KEYS.map(([k]) => k), CUMULATIVE_KEY];
  return { suppressed: false, available: true as const, note: p.data.plan?.note ?? '', targets: Object.fromEntries(keys.filter((k) => typeof t[k] === 'number').map((k) => [k, t[k]])) };
}

/** 予算（予算管理を使う会社だけ・費用を見られる権限だけ）：消化率と、媒体ごとの単価 */
export function selBudget({ p, rows, minCellSize }: SelectionCtx) {
  const b = p.data.plan?.budget;
  if (!b) return { suppressed: false, available: false as const };
  const si = p.data.formula.stages.findIndex((s) => s.key === b.unitStage);
  const usedYen = b.media.reduce((n, m) => n + m.costYen, 0);
  const byRoute = groupBy(rows, (r) => r.c.firstEntryRoute);
  const media = b.media.map((m) => {
    const rs = byRoute.get(m.name) ?? [];
    const small = rs.length < minCellSize;
    const reached = si < 0 ? 0 : rs.filter((r) => (r.mask & (1 << si)) !== 0).length;
    const unitYen = small || reached === 0 ? null : Math.round(m.costYen / reached);
    return { name: m.name, costYen: m.costYen, entries: small ? null : rs.length, reached: small ? null : reached, unitYen, over: unitYen !== null && b.unitTargetYen !== undefined && unitYen > b.unitTargetYen };
  });
  return {
    suppressed: false,
    available: true as const,
    totalYen: b.totalYen,
    usedYen,
    usedRate: b.totalYen > 0 ? Math.round((usedYen / b.totalYen) * 1000) / 10 : null,
    planRate: b.planRate ?? null,
    unitStage: b.unitStage,
    unitLabel: si < 0 ? '' : p.data.formula.stages[si].label.replace('-', ''),
    unitTargetYen: b.unitTargetYen ?? null,
    media,
  };
}

export const SELECTION_METRICS: Record<string, (ctx: SelectionCtx) => unknown> = {
  options,
  progress,
  entryTrend,
  segments,
  detail,
  interviewers,
  jobTypes,
  studentBands,
  selCards,
  selTarget,
  selBudget,
  // 選考フローのパターンは設定と画面の指定を使うので、core.ts で selectionFlow を呼ぶ（ここは権限の確認用の印）
  flowPatterns: () => null,
};
