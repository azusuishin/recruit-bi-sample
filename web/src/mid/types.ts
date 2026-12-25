/** 中途採用の画面が受け取る数字の形（api/src/midcareer.ts と対応） */

export interface MidOptions {
  asOf: string;
  sampleData: boolean;
  planNote: string;
  formulaStatus: string;
  currentFy: number;
  rateBases: { key: string; label: string }[];
  rateBase: string;
  years: { fy: number; label: string }[];
  stages: { key: string; label: string; from: string }[];
  dims: { key: string; label: string; values: { value: string; count: number | null }[] }[];
  features: import('../api').Features;
  hasPlan: { targets: boolean; budget: boolean };
  tabs: { targets: boolean; budget: boolean; education: boolean };
}

export interface Hidden {
  suppressed: true;
  minCellSize: number;
}

export interface FlowStage {
  key: string;
  label: string;
  sub: string;
  from: string;
  count: number;
  prevCount: number;
  rate: number | null;
  prevRate: number | null;
  /** 率の分子・分母（割り方で変わる） */
  num: number;
  den: number;
  prevNum: number;
  prevDen: number;
  diff: number | null;
}

export interface Overview {
  suppressed: false;
  fy: number;
  fyLabel: string;
  prevLabel: string;
  samePeriod: boolean;
  flow: FlowStage[];
  worst: string | null;
  noFinal: number;
  kpis: {
    entry: { value: number; prev: number };
    offerRate: { value: number | null; prev: number | null };
    finalRate: { value: number | null; prev: number | null };
    accepted: { value: number; prev: number };
    jobs: number;
  };
  trends: { months: string[]; entries: { cur: (number | null)[]; prev: number[] }; offers: { cur: (number | null)[]; prev: number[] } };
  recent: { label: string; value: number; delta: number | null; deltaLabel: string }[];
}

export interface ChannelSum {
  suppressed: false;
  entry: number;
  offer: number;
  accept: number;
  rate: number | null;
  num: number;
  den: number;
  acceptRate: number | null;
  acceptNum: number;
  acceptDen: number;
}
export type Maybe<T> = (T & { suppressed: false }) | { suppressed: true };
export interface Channel {
  suppressed: false;
  total: Omit<ChannelSum, 'suppressed'>;
  byType: ({ label: string } & (ChannelSum | { suppressed: true }))[];
  byRoute: ({ type: string; route: string; agent: string } & (ChannelSum | { suppressed: true }))[];
  smallRate: number;
}

export interface Job {
  suppressed: false;
  columns: { key: string; label: string }[];
  total: number[];
  totalRate: number | null;
  byCat: ({ label: string } & ({ suppressed: false; entry: number; offer: number; rate: number | null; num: number; den: number } | { suppressed: true }))[];
  matrix: ({ dept: string; cat: string } & ({ suppressed: false; counts: number[] } | { suppressed: true }))[];
}

export interface MonthRow {
  label: string;
  suppressed: false;
  counts: number[];
  rates: (number | null)[];
  nums: number[];
  bases: number[];
  drops: number[];
  days: number | null;
}
export interface Monthly {
  suppressed: false;
  columns: { key: string; label: string }[];
  drops: string[];
  rows: (MonthRow | { label: string; suppressed: true })[];
  total: MonthRow | { label: string; suppressed: true };
  leadtimes: { label: string; total: boolean; median: number | null; avg: number | null; n: number }[];
  totalLabel: string;
}

export interface Tally {
  n: number;
  wait: number;
  pass: number;
  fail: number;
  decline: number;
  rate: number | null;
  num: number;
  den: number;
}
export interface Person {
  suppressed: false;
  rows: ({ name: string } & ({ suppressed: false; first: Tally; offer: number; offerRate: number | null; offerNum: number; offerDen: number; final: Tally } | { suppressed: true }))[];
  unassigned: number;
  smallRate: number;
}

export interface List {
  suppressed: false;
  views: { key: string; label: string }[];
  view: string;
  dateLabel: string;
  count: number;
  max: number;
  rows: { id: string; dept: string; cat: string; route: string; date: string; status: string }[];
}

export interface TargetRow {
  target: number;
  accepted: number;
  achievement: number | null;
  pace: number;
  forecast: number;
  shortage: number;
}
export type Target =
  | { suppressed: false; available: false; fyLabel: string }
  | {
      suppressed: false;
      available: true;
      fyLabel: string;
      elapsed: number;
      overall: TargetRow;
      rows: ({ dept: string; target: number } & (({ suppressed: false } & TargetRow) | { suppressed: true }))[];
      stages: { key: string; label: string; targetRate: number | null; actualRate: number | null; target: number; targetToDate: number; actual: number; gap: number }[];
      cumulative: { month: string; actual: number | null; target: number }[];
      planNote: string;
      plan: { byDept: Record<string, number>; stageRates?: Record<string, number> };
    };

export interface BudgetLine {
  group: string;
  name: string;
  cost: number;
  counts: number[];
  units: (number | null)[];
}
export type Budget =
  | Hidden
  | { suppressed: false; available: false; fyLabel: string }
  | {
      suppressed: false;
      available: true;
      fyLabel: string;
      kpi: { budget: number; spent: number; rate: number | null; left: number };
      pies: Record<'major' | 'minor' | 'kind', { label: string; value: number; pct: number | null }[]>;
      units: { stage: string; label: string; scope: 'all' | 'media'; target: number | null; show: boolean }[];
      tables: Record<'minor' | 'major' | 'routeType', BudgetLine[]>;
      total: BudgetLine;
      allocNote: string;
      others: { label: string; cost: number; link: string }[];
      planNote: string;
      plan: import('./PlanEditor').PlanBudget;
    };

export interface EduRow {
  label: string;
  suppressed: boolean;
  counts?: number[];
  rate?: number | null;
  num?: number;
  den?: number;
}
export interface Education {
  suppressed: false;
  columns: { key: string; label: string }[];
  total: { counts: number[]; rate: number | null; num: number; den: number };
  byBand: EduRow[];
  byGroup: EduRow[];
  coverage: { total: number; withSchool: number; matched: number; rate: number | null; missingSchools: number };
  tableRows: number;
}

/** リードタイム（段階と段階の間の日数）。stats は中央値・平均・人数 */
export interface LtStats {
  median: number | null;
  avg: number | null;
  n: number;
}
export interface Leadtime {
  suppressed: false;
  fyLabel: string;
  prevLabel: string;
  asOf: string;
  smallRate: number;
  intervals: { label: string; total: boolean; cur: LtStats; prev: LtStats; diff: number | null }[];
  byMonth: { month: string; label: string; values: (LtStats | null)[] }[];
  groups: { key: string; label: string; rows: ({ name: string } & ({ suppressed: false; count: number; values: LtStats[] } | { suppressed: true }))[] }[];
  dist: { label: string; count: number }[];
  totalLabel: string;
  stuck: { bands: string[]; rows: ({ name: string } & ({ suppressed: false; count: number; counts: number[] } | { suppressed: true }))[]; total: number; over14: number };
}

/** 選考フローのパターンごとの進み方 */
export interface PatternProgress {
  columns: { key: string; label: string }[];
  states: string[];
  daysLabel: string;
  smallRate: number;
  rows: ({ label: string } & ({ suppressed: false; count: number; counts: number[]; rates: (number | null)[]; nums: number[]; bases: number[]; states: number[]; days: number | null; daysN: number } | { suppressed: true }))[];
  rest: number;
  none: number;
}
