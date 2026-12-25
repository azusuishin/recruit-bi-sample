export type Kind = 'main' | 'intern' | 'all';
export type RateMode = 'settled' | 'closed' | 'all';

export interface Stage {
  key: string;
  label: string;
  /** 率の名前（母数にする段階で変わる） */
  rate: string;
  /** 率の母数にした段階 */
  base: string | null;
  phase: string;
}
export interface Phase {
  key: string;
  label: string;
  optional?: boolean;
}
export interface Rate {
  num: number;
  den: number;
  v: number | null;
}
export interface Group {
  key?: string;
  label: string;
  counts: number[];
  rates: (Rate | null)[];
  children?: Group[];
}
export interface NgOptions {
  asOf: string;
  sampleData: boolean;
  status: string;
  smallRate: number;
  mode: RateMode;
  phases: Phase[];
  stages: Stage[];
  mainStages: string[];
  entryRange: { from: string; to: string };
  dims: { key: string; label: string; values: { value: string; count: number }[] }[];
}
export interface NgOverview {
  total: number;
  cards: { key: string; label: string; count: number; prev: number }[];
  flow: {
    stages: (Omit<Stage, 'rate'> & { rateLabel: string; count: number; rate: Rate | null })[];
    waits: { key: string; label: string; under: string; count: number }[];
  };
  ends: { label: string; count: number }[];
  poolOnly: number;
  stuck: { key: string; stage: string; label: string; count: number; median: number | null; over14: number }[];
  trend: { month: string; count: number }[];
  last30: { count: number; prev: number };
  routes: { name: string; count: number }[];
}
export interface NgTable {
  stages: Stage[];
  groups: Group[];
  total: Group;
}
export interface PersonLine {
  label: string;
  assigned: number;
  attend: number;
  pass: number;
  waiting: number;
  rate: Rate;
  offer: number;
  accept: number;
}
export interface NgPersons {
  stages: { key: string; label: string; noName: number; rows: PersonLine[]; total: PersonLine }[];
}
export type NgJobs = NgTable & { areas: Group[] };
export type NgStudents = NgTable & { prefs: Group[]; schools: Group[]; schoolCount: number };
