export interface Options {
  cohortLabel: string;
  asOf: string;
  sampleData: boolean;
  formulaStatus: string;
  dims: { key: string; label: string; values: { value: string; count: number | null }[] }[];
  deviation: { min: number; max: number };
  entryRange: { from: string; to: string };
}

export interface Suppressed {
  suppressed: true;
  minCellSize?: number;
}

export interface Stage {
  key: string;
  label: string;
  count: number;
  rateFromPrev: number | null;
}
export interface Waiting {
  key: string;
  label: string;
  kind: 'before' | 'info';
  column: string;
  count: number;
}
export interface Funnel {
  suppressed: false;
  total: number;
  stages: Stage[];
  waiting: Waiting[];
}

export type Progress = Suppressed | Funnel;

export type EntryTrend =
  | Suppressed
  | {
      suppressed: false;
      asOf: string;
      series: { month: string; entries: number }[];
      thisMonth: { month: string; entries: number; prev: number };
      last30: { entries: number; prior: number };
      breakdown: { name: string; count: number | null }[];
    };

export type SegRow = { name: string; suppressed: true } | { name: string; suppressed: false; counts: Record<string, number>; acceptRate: number | null };
/** 初回エントリー分類の行。routes は初回エントリー経路ごとの内訳（人数が伏せられた分類には無い） */
export type SegClassRow = SegRow & { routes?: SegRow[] };
export type Segments = Suppressed | { suppressed: false; columns: { key: string; label: string }[]; byMonth: SegRow[]; byClass: SegClassRow[] };

export type CountRow = { name: string; suppressed: true } | { name: string; suppressed: false; counts: number[]; rates: (number | null)[] };
export type Detail = Suppressed | { suppressed: false; stages: { key: string; label: string }[]; rows: CountRow[]; total: CountRow };

export type InterviewerRow =
  | { name: string; suppressed: true }
  | {
      name: string;
      suppressed: false;
      counts: number[];
      rates: (number | null)[];
      fromPass: { second2Passed: number | null; finalPassed: number | null; accepted: number | null; joining: number | null };
    };
export type Interviewers = { suppressed: false; stages: { key: string; label: string }[]; rows: InterviewerRow[]; total: InterviewerRow; unassigned: number };

export type Group = ({ name: string; suppressed: true } | ({ name: string } & Funnel)) & { target?: number | null; achievement?: number | null };
export type JobTypes = Suppressed | { suppressed: false; overall: Group; groups: Group[]; noJobType: number };
export type StudentBands = Suppressed | { suppressed: false; overall: Group; groups: Group[]; noDeviation: number };

export interface FilterState {
  values: Record<string, string[]>;
  from: string;
  to: string;
  devMin: string;
  devMax: string;
}

export const emptyFilters = (): FilterState => ({ values: {}, from: '', to: '', devMin: '', devMax: '' });

export function toQuery(f: FilterState, clientId: string): string {
  const q = new URLSearchParams();
  q.set('client', clientId);
  for (const [k, list] of Object.entries(f.values)) for (const v of list) q.append(k, v);
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  if (f.devMin) q.set('devMin', f.devMin);
  if (f.devMax) q.set('devMax', f.devMax);
  return q.toString();
}
