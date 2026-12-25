/**
 * 新卒の選考状況（候補者1人1行・段階ごとの到達日）から、BIの各グラフの数字を作る。
 * 計算式は会社ごとの設定ファイル（config/formulas/*.json）に書き、ここは共通の数え方だけを持つ。
 */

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
  /** 面接の予約の名前（1次面接予約 など） → 面接の開催日（YYYY-MM-DD）。到達日（予約した日）とは別 */
  eventDates?: Record<string, string>;
}

type Band = { label: string; min?: number; below?: number; missing?: boolean };

export interface Formula {
  status: string;
  stages: { key: string; label: string; reachedBy: string[]; attended?: AttendedRule }[];
  /** 初回エントリー分類のうち、会社名で決めるもの（分類 → 初回エントリー経路の会社名）。取り込み時の分類より優先する */
  firstEntryClass?: { companies?: Record<string, string[]> };
  stopMilestones: string[];
  waiting: { key: string; label: string; kind: 'before' | 'info'; column: string; statuses: string[] }[];
  deviationBands: Band[];
  studentBands?: Band[];
  jobTypes?: string[];
  /** 希望職種の書き方の揺れをまとめる決まり。上から順に見て、最初に含まれる言葉の職種にする（どれも含まなければ書かれたまま） */
  jobTypeKeywords?: JobTypeKeyword[];
  dev52?: { threshold: number };
  hirameki?: HiramekiRule;
}

/** 面接の「参加」を「予約 − 不参加」で数える決まり。開催日の翌日から参加として数える */
export interface AttendedRule {
  /** 予約の列の名前（開催日が入っている、「・到達日」の付かない列） */
  booked: string[];
  /** 不参加の到達点 */
  absent: string;
}

/**
 * 面接に参加したものとして数えるか（予約 − 不参加）。
 * 予約は「1次面接予約」などの列にある開催日で見る。「1次面接予約・到達日」（予約した日）は使わない。
 * 開催日がデータ基準日より前で、不参加が付いていなければ参加。当日はまだ予約のまま。
 * 不参加が付いていても、今の選考段階が予約に戻っている人は、予約し直したものとして開催日で見る。
 * 予約の列が複数あるとき（最終のオンラインと対面）は、今の選考段階の予約、無ければ開催日の遅いほうで見る。
 */
export function attendedByDate(rule: AttendedRule, c: Pick<Candidate, 'milestones' | 'eventDates' | 'status'>, asOf: string): boolean {
  const dates = c.eventDates ?? {};
  const heldOn = dates[c.status] && rule.booked.includes(c.status) ? dates[c.status] : rule.booked.map((b) => dates[b] ?? '').sort().at(-1);
  if (!heldOn || heldOn >= asOf) return false;
  return !c.milestones[rule.absent] || rule.booked.includes(c.status);
}

/** 会社名の書き方の揺れ（全角半角・空白・株式会社の有無・担当者名の括弧書き）をそろえる */
const companyKey = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/株式会社|\(株\)/g, '')
    .replace(/\(.*$/, '')
    .replace(/\s+/g, '')
    .toLowerCase();

/** 初回エントリー経路の会社名から分類を決める。一覧に無ければ undefined */
export function classByCompany(route: string, companies: Record<string, string[]> | undefined): string | undefined {
  const key = companyKey(route);
  if (!key) return undefined;
  return Object.entries(companies ?? {}).find(([, names]) => names.some((n) => companyKey(n) === key))?.[0];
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

/** 読み込み時に1回だけ、候補者ごとに「どの段階まで進んだか」を決めておく */
export interface Prepared {
  data: SelectionData;
  rows: Row[];
}
interface Row {
  c: Candidate;
  reached: Set<string>;
  devBand: string;
  dev52: string;
  entryMonth: string;
  selectionState: string;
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
    firstEntryClass: classByCompany(c.firstEntryRoute, data.formula.firstEntryClass?.companies) ?? c.firstEntryClass,
    jobType: normalizeJobType(c.jobTypeHistory ? latestJobType(c.jobTypeHistory) : c.jobType, data.formula.jobTypeKeywords),
  }));
  const rows = candidates.map((c) => {
    const reached = new Set<string>();
    // 後ろの段階に着いていれば、前の段階も通ったものとして数える
    let later = false;
    for (let i = stages.length - 1; i >= 0; i--) {
      const s = stages[i];
      if (later || s.reachedBy.some((m) => c.milestones[m]) || (s.attended && attendedByDate(s.attended, c, data.asOf))) {
        reached.add(s.key);
        later = true;
      }
    }
    const dev52 = c.deviation === null ? '偏差値なし' : c.deviation >= threshold ? `${threshold}以上` : `${threshold}未満`;
    const selectionState = reached.has('accepted') ? '内定承諾' : c.selectionState || '選考中';
    return { c, reached, devBand: bandOf(c.deviation, deviationBands), dev52, entryMonth: c.entryDate.slice(0, 7), selectionState };
  });
  return { data: { ...data, candidates }, rows };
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

export function applyFilters(p: Prepared, f: Filters): Row[] {
  return p.rows.filter((r) => {
    for (const [k, list] of Object.entries(f.values) as [DimKey, string[]][]) {
      if (!list.includes(dimValue(r, k))) return false;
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

export interface SelectionCtx {
  p: Prepared;
  rows: Row[];
  /** これより少ない人数の区分は数字を伏せる（自社担当は0で伏せない） */
  minCellSize: number;
}

/** 段階ごとの人数・通過率と、待ち人数（現在の選考段階がその状態の人） */
function funnelOf(p: Prepared, rows: Row[]) {
  const counts = p.data.formula.stages.map((s) => ({ key: s.key, label: s.label, count: rows.filter((r) => r.reached.has(s.key)).length }));
  const stages = counts.map((s, i) => ({ ...s, rateFromPrev: i === 0 ? null : rate(s.count, counts[i - 1].count) }));
  const active = rows.filter((r) => r.selectionState === '選考中');
  const waiting = p.data.formula.waiting.map((w) => ({
    key: w.key,
    label: w.label,
    kind: w.kind,
    column: w.column,
    // 「参加前」は、もう参加として数えた人（開催日を過ぎて合否待ちの人）を除く
    count: active.filter((r) => w.statuses.includes(r.c.status) && !(w.kind === 'before' && r.reached.has(w.column))).length,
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
  const allMonths = p.rows.map((r) => r.entryMonth).sort();
  const months = allMonths.length ? monthsBetween(allMonths[0], asOf.slice(0, 7)) : [];
  const byMonth = new Map<string, number>();
  for (const r of rows) byMonth.set(r.entryMonth, (byMonth.get(r.entryMonth) ?? 0) + 1);
  const series = months.map((m) => ({ month: m, entries: byMonth.get(m) ?? 0 }));

  const thisMonth = asOf.slice(0, 7);
  const prevMonth = months.length > 1 ? months[months.length - 2] : '';
  const d = new Date(`${asOf}T00:00:00Z`);
  const ago = (n: number) => new Date(d.getTime() - n * 86400000).toISOString().slice(0, 10);
  const last30 = rows.filter((r) => r.c.entryDate > ago(30) && r.c.entryDate <= asOf).length;
  const prior30 = rows.filter((r) => r.c.entryDate > ago(60) && r.c.entryDate <= ago(30)).length;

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

/** セグメント分析：エントリー月別・初回エントリー分類別（内訳は初回エントリー経路別）の主要段階と内定承諾率 */
export function segments({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const labels = p.data.formula.stages.filter((s) => SEGMENT_KEYS.includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
  const group = (keyOf: (r: Row) => string, from: Row[] = rows) => {
    const m = new Map<string, Row[]>();
    for (const r of from) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    return [...m.entries()].map(([name, rs]) => {
      if (rs.length < minCellSize) return { name, suppressed: true as const };
      const counts = Object.fromEntries(labels.map((l) => [l.key, rs.filter((r) => r.reached.has(l.key)).length]));
      return { name, suppressed: false as const, counts, acceptRate: rate(counts.accepted, counts.finalPassed) };
    });
  };
  const entryOf = (r: { suppressed: boolean; counts?: Record<string, number> }) => (r.suppressed ? 0 : r.counts!.entry);
  // 経路の内訳。人数が伏せられた分類には付けない（経路の並びから人数を推し量れないように）
  const routesOf = (cls: string) =>
    group((r) => dimValue(r, 'firstEntryRoute'), rows.filter((r) => r.c.firstEntryClass === cls)).sort((a, b) => entryOf(b) - entryOf(a) || a.name.localeCompare(b.name));
  return {
    suppressed: false,
    columns: labels,
    byMonth: group((r) => r.entryMonth).sort((a, b) => a.name.localeCompare(b.name)),
    byClass: group((r) => r.c.firstEntryClass)
      .sort((a, b) => entryOf(b) - entryOf(a))
      .map((r) => (r.suppressed ? r : { ...r, routes: routesOf(r.name) })),
  };
}

/** 詳細分析：エントリー月ごとの全段階の人数と通過率、総計 */
export function detail({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return hidden(minCellSize);
  const stages = p.data.formula.stages.map((s) => ({ key: s.key, label: s.label }));
  const make = (name: string, rs: Row[]) => {
    if (rs.length < minCellSize) return { name, suppressed: true as const };
    const counts = stages.map((s) => rs.filter((r) => r.reached.has(s.key)).length);
    return { name, suppressed: false as const, counts, rates: counts.map((c, i) => (i === 0 ? null : rate(c, counts[i - 1]))) };
  };
  const months = [...new Set(rows.map((r) => r.entryMonth))].sort();
  return {
    suppressed: false,
    stages,
    rows: months.map((m) => make(m, rows.filter((r) => r.entryMonth === m))),
    total: make('総計', rows),
  };
}

const AFTER_FIRST = ['first1Attended', 'first1Passed', 'second2Booked', 'second2Attended', 'second2Passed', 'finalBooked', 'finalAttended', 'finalPassed', 'accepted', 'joining'];

/** 面接官別分析：1次面接官ごとの、1次参加以降の人数・通過率と、1次合格からの到達率 */
export function interviewers({ p, rows, minCellSize }: SelectionCtx) {
  const stages = p.data.formula.stages.filter((s) => AFTER_FIRST.includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
  const byName = new Map<string, Row[]>();
  for (const r of rows) {
    const name = r.c.interviewer1;
    if (!name || !r.reached.has('first1Attended')) continue;
    byName.set(name, [...(byName.get(name) ?? []), r]);
  }
  const mk = (name: string, rs: Row[]) => {
    if (rs.length < minCellSize) return { name, suppressed: true as const };
    const counts = stages.map((s) => rs.filter((r) => r.reached.has(s.key)).length);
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
  const all = rows.filter((r) => r.reached.has('first1Attended'));
  return { suppressed: false, stages, rows: list, total: mk('全体', all), unassigned: all.filter((r) => !r.c.interviewer1).length };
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
    groups: names.map((n) => mk(n, rows.filter((r) => r.c.jobType === n), targets[n] ?? null)),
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
    groups: bands.map((b) => mk(b.label, rows.filter((r) => inBand(r.c.deviation, b)))),
    noDeviation: rows.filter((r) => r.c.deviation === null).length,
  };
}

/** 絞り込みの選択肢（件数つき）。少人数の値も選べるが、件数は伏せる。 */
export function options({ p, minCellSize }: SelectionCtx) {
  const dims = FILTER_DIMS.map((d) => {
    const m = new Map<string, number>();
    for (const r of p.rows) m.set(dimValue(r, d.key), (m.get(dimValue(r, d.key)) ?? 0) + 1);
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

export const SELECTION_METRICS: Record<string, (ctx: SelectionCtx) => unknown> = {
  options,
  progress,
  entryTrend,
  segments,
  detail,
  interviewers,
  jobTypes,
  studentBands,
};
