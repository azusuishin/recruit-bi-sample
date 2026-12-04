export interface Options {
  cohortLabel: string;
  asOf: string;
  sampleData: boolean;
  formulaStatus: string;
  dims: { key: string; label: string; values: { value: string; count: number | null }[] }[];
  deviation: { min: number; max: number };
}

interface Suppressed {
  suppressed: true;
  minCellSize: number;
}

export type Progress =
  | Suppressed
  | {
      suppressed: false;
      total: number;
      stages: { key: string; label: string; count: number; rateFromPrev: number | null }[];
      waiting: { key: string; label: string; kind: 'before' | 'info'; count: number }[];
    };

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
export type Segments =
  | Suppressed
  | { suppressed: false; columns: { key: string; label: string }[]; byMonth: SegRow[]; byClass: SegRow[] };

type DetailRow = { name: string; suppressed: true } | { name: string; suppressed: false; counts: number[]; rates: (number | null)[] };
export type Detail = Suppressed | { suppressed: false; stages: { key: string; label: string }[]; rows: DetailRow[]; total: DetailRow };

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
