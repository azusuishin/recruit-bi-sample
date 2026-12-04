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
  status: string;
  hirameki: string;
  pastAccept: string;
  /** 到達点の名前 → 到達日（YYYY-MM-DD） */
  milestones: Record<string, string>;
}

export interface Formula {
  status: string;
  stages: { key: string; label: string; reachedBy: string[] }[];
  stopMilestones: string[];
  waiting: { key: string; label: string; kind: 'before' | 'info'; after: string; notYet: string; stoppedBy: string[] }[];
  deviationBands: { label: string; min?: number; below?: number; missing?: boolean }[];
}

export interface SelectionData {
  cohortLabel: string;
  asOf: string;
  sampleData: boolean;
  formula: Formula;
  candidates: Candidate[];
}

/** 絞り込みに使える項目。画面のプルダウンと1対1。 */
export const FILTER_DIMS = [
  { key: 'entryMonth', label: 'エントリー月' },
  { key: 'univGroup', label: '大学群' },
  { key: 'school', label: '学校名' },
  { key: 'faculty', label: '学部名' },
  { key: 'bunri', label: '文理区分' },
  { key: 'pref', label: '現住所都道府県' },
  { key: 'gender', label: '性別' },
  { key: 'status', label: '現在の選考ステータス' },
  { key: 'firstEntryClass', label: '初回エントリー分類' },
  { key: 'firstEntryRoute', label: '初回エントリー経路' },
  { key: 'hirameki', label: 'ひらめきテスト案内' },
  { key: 'pastAccept', label: '過去承諾学校（年度）' },
  { key: 'devBand', label: '偏差値区分' },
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
  rows: { c: Candidate; reached: Set<string>; stopped: Set<string>; devBand: string; entryMonth: string }[];
}

export function prepare(data: SelectionData): Prepared {
  const { stages, deviationBands } = data.formula;
  const rows = data.candidates.map((c) => {
    const reached = new Set<string>();
    // 後ろの段階に着いていれば、前の段階も通ったものとして数える
    let later = false;
    for (let i = stages.length - 1; i >= 0; i--) {
      const s = stages[i];
      if (later || s.reachedBy.some((m) => c.milestones[m])) {
        reached.add(s.key);
        later = true;
      }
    }
    const stopped = new Set(Object.keys(c.milestones).filter((m) => data.formula.stopMilestones.includes(m)));
    return { c, reached, stopped, devBand: bandOf(c.deviation, deviationBands), entryMonth: c.entryDate.slice(0, 7) };
  });
  return { data, rows };
}

function bandOf(dev: number | null, bands: Formula['deviationBands']): string {
  for (const b of bands) {
    if (b.missing) {
      if (dev === null) return b.label;
      continue;
    }
    if (dev === null) continue;
    if ((b.min === undefined || dev >= b.min) && (b.below === undefined || dev < b.below)) return b.label;
  }
  return '偏差値なし';
}

type Row = Prepared['rows'][number];

function dimValue(r: Row, key: DimKey): string {
  if (key === 'devBand') return r.devBand;
  if (key === 'entryMonth') return r.entryMonth;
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

function stageCounts(p: Prepared, rows: Row[]) {
  return p.data.formula.stages.map((s) => ({ key: s.key, label: s.label, count: rows.filter((r) => r.reached.has(s.key)).length }));
}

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

/** 全体進捗：段階ごとの人数と、1つ前の段階からの通過率。参加前などの待ち人数。 */
export function progress({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return { suppressed: true, minCellSize };
  const counts = stageCounts(p, rows);
  const stages = counts.map((s, i) => ({ ...s, rateFromPrev: i === 0 ? null : rate(s.count, counts[i - 1].count) }));
  const waiting = p.data.formula.waiting.map((w) => {
    const blockers = new Set(w.stoppedBy);
    const count = rows.filter(
      (r) => r.reached.has(w.after) && !r.reached.has(w.notYet) && ![...r.stopped].some((m) => blockers.has(m)),
    ).length;
    return { key: w.key, label: w.label, kind: w.kind, count };
  });
  return { suppressed: false, total: rows.length, stages, waiting };
}

/** エントリー推移：月ごとのエントリー数、前月・直近30日との比較、初回エントリー分類の内訳 */
export function entryTrend({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return { suppressed: true, minCellSize };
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

/** セグメント分析：エントリー月別・初回エントリー分類別の主要段階と内定承諾率 */
export function segments({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return { suppressed: true, minCellSize };
  const labels = p.data.formula.stages.filter((s) => SEGMENT_KEYS.includes(s.key)).map((s) => ({ key: s.key, label: s.label }));
  const group = (keyOf: (r: Row) => string) => {
    const m = new Map<string, Row[]>();
    for (const r of rows) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    return [...m.entries()].map(([name, rs]) => {
      if (rs.length < minCellSize) return { name, suppressed: true as const };
      const counts = Object.fromEntries(labels.map((l) => [l.key, rs.filter((r) => r.reached.has(l.key)).length]));
      return { name, suppressed: false as const, counts, acceptRate: rate(counts.accepted, counts.finalPassed) };
    });
  };
  return {
    suppressed: false,
    columns: labels,
    byMonth: group((r) => r.entryMonth).sort((a, b) => a.name.localeCompare(b.name)),
    byClass: group((r) => r.c.firstEntryClass).sort((a, b) => ('counts' in b ? b.counts!.entry : 0) - ('counts' in a ? a.counts!.entry : 0)),
  };
}

/** 詳細分析：エントリー月ごとの全段階の人数と通過率、総計 */
export function detail({ p, rows, minCellSize }: SelectionCtx) {
  if (rows.length < minCellSize) return { suppressed: true, minCellSize };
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

/** 絞り込みの選択肢（件数つき）。少人数の値も選べるが、件数は伏せる。 */
export function options({ p, minCellSize }: SelectionCtx) {
  const dims = FILTER_DIMS.map((d) => {
    const m = new Map<string, number>();
    for (const r of p.rows) m.set(dimValue(r, d.key), (m.get(dimValue(r, d.key)) ?? 0) + 1);
    const values = [...m.entries()]
      .map(([value, count]) => ({ value, count: count < minCellSize ? null : count }))
      .sort((a, b) => (d.key === 'entryMonth' ? a.value.localeCompare(b.value) : (b.count ?? 0) - (a.count ?? 0) || a.value.localeCompare(b.value)));
    return { key: d.key, label: d.label, values };
  });
  const devs = p.rows.map((r) => r.c.deviation).filter((v): v is number => v !== null);
  return {
    cohortLabel: p.data.cohortLabel,
    asOf: p.data.asOf,
    sampleData: p.data.sampleData,
    formulaStatus: p.data.formula.status,
    dims,
    deviation: { min: devs.length ? Math.min(...devs) : 0, max: devs.length ? Math.max(...devs) : 0 },
  };
}

export const SELECTION_METRICS: Record<string, (ctx: SelectionCtx) => unknown> = {
  options,
  progress,
  entryTrend,
  segments,
  detail,
};
