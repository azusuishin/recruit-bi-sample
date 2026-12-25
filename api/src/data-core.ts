import { type NgData, type NgFormula, type NgPrepared, prepareNewgrad } from './clients/donuts-28/newgrad.js';
import type { Features } from './features.js';
import { type MidData, type MidFormula, type MidPrepared, prepareMid } from './midcareer.js';
import { type Formula, type Prepared, prepare, type SelectionData } from './selection.js';

/**
 * 毎朝の集計結果（1社・1か月分）の形。
 * 本番ではBigQueryの集計表から同じ形で読み込み、Cloud Runが手元に持つ。
 */
export interface MonthData {
  funnel: number[];
  media: { name: string; applicants: number; hires: number; costManYen: number }[];
  leadtime: { name: string; days: number }[];
  applyToAcceptDays: number;
}

export interface ClientData {
  stages: string[];
  months: Record<string, MonthData>;
}

export interface ClientInfo {
  name: string;
  hireTargetPerMonth?: number;
  /** 'selection' は新卒の選考状況（候補者1人1行）から作る画面。'mid' は中途採用（選考ステップごとの日時と結果）の画面。'newgrad' はジョブカンの新卒（DONUTS様 28卒）の画面 */
  dashboard?: 'monthly' | 'selection' | 'mid' | 'newgrad';
  /** selection のとき：計算式ファイル名（config/formulas/<formula>.json） */
  formula?: string;
  cohortLabel?: string;
  /** これより少ない人数の区分は数字を伏せる（会社ごとに合意して変える。無ければ permissions.json の値） */
  minCellSize?: number;
  /** 使う機能の範囲とオプションの初めの値（features.ts）。画面から変えたものは会社の設定の方を使う */
  features?: Features;
  /**
   * selection のとき：左メニューに「使っている機能」と「選考フロー」を出すか。
   * 書いていなければ出さない（前から公開しているゼネテック様の画面を変えないため）
   */
  showFlowAndFeatures?: boolean;
}

export interface DataSource {
  clients(): Record<string, ClientInfo>;
  client(clientId: string): ClientData | undefined;
  selection(clientId: string): Prepared | undefined;
  mid(clientId: string): MidPrepared | undefined;
  newgrad(clientId: string): NgPrepared | undefined;
}

/** 年度ごとに分けて置いた候補者データ（案A）の名前：<会社ID>-fy<年度>.json */
export const yearPartKey = (id: string, fy: number) => `${id}-fy${fy}.json`;

/** 目次（<会社ID>.json）に years があれば、読むべき年度ごとのファイル名を返す */
export function yearPartKeys(id: string, index: unknown): string[] {
  const years = (index as { years?: unknown } | undefined)?.years;
  return Array.isArray(years) ? years.filter((y): y is number => Number.isInteger(y)).map((y) => yearPartKey(id, y)) : [];
}

/**
 * 年度ごとに分けて置いたデータを1つにする。目次に years が無ければ（今までの1ファイルの形）そのまま使う。
 * 締めた年度のファイルは取り込みで書き換えないので、読むだけになる。
 */
export function joinYearParts(id: string, index: unknown, readPart: (key: string) => unknown): unknown {
  const keys = yearPartKeys(id, index);
  if (!keys.length) return index;
  const candidates: unknown[] = [];
  for (const key of keys) {
    const part = readPart(key) as { candidates?: unknown[] } | undefined;
    if (!part?.candidates) throw new Error(`年度ごとのファイルがありません: ${key}`);
    candidates.push(...part.candidates);
  }
  return { ...(index as object), candidates };
}

/** 会社一覧と各ファイルの中身から、データ元を組み立てる（ファイルの読み方は動かす場所ごとに渡す） */
export function buildDataSource(
  raw: Record<string, unknown>,
  readClientFile: (id: string) => unknown,
  readFormula: (name: string) => Formula | MidFormula | NgFormula,
  /** 年度ごとのファイル（<会社ID>-fy<年度>.json）を読む */
  readPart: (key: string) => unknown = () => undefined,
): DataSource {
  const clients: Record<string, ClientInfo> = {};
  const cache: Record<string, ClientData> = {};
  const selections: Record<string, Prepared> = {};
  const mids: Record<string, MidPrepared> = {};
  const newgrads: Record<string, NgPrepared> = {};
  for (const [id, v] of Object.entries(raw)) {
    if (id.startsWith('_')) continue;
    // 会社IDは英小文字・数字・ハイフンのみ（ファイル名に使うため）
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`不正な会社ID: ${id}`);
    const info = v as ClientInfo;
    if (info.dashboard === 'mid') {
      if (!info.formula || !/^[a-z0-9-]+$/.test(info.formula)) throw new Error(`計算式の指定が不正です: ${id}`);
      const body = joinYearParts(id, readClientFile(id), readPart) as Omit<MidData, 'formula'> | undefined;
      if (!body) continue;
      mids[id] = prepareMid({ ...body, formula: readFormula(info.formula) as MidFormula });
    } else if (info.dashboard === 'newgrad') {
      if (!info.formula || !/^[a-z0-9-]+$/.test(info.formula)) throw new Error(`計算式の指定が不正です: ${id}`);
      const body = readClientFile(id) as Omit<NgData, 'formula'> | undefined;
      if (!body) continue;
      newgrads[id] = prepareNewgrad({ ...body, formula: readFormula(info.formula) as NgFormula });
    } else if (info.dashboard === 'selection') {
      if (!info.formula || !/^[a-z0-9-]+$/.test(info.formula)) throw new Error(`計算式の指定が不正です: ${id}`);
      const body = readClientFile(id) as Omit<SelectionData, 'formula' | 'cohortLabel'> | undefined;
      if (!body) continue; // データが置かれていない会社は出さない
      selections[id] = prepare({ ...body, formula: readFormula(info.formula) as Formula, cohortLabel: info.cohortLabel ?? '' });
    } else {
      const body = readClientFile(id) as ClientData | undefined;
      if (!body) continue;
      cache[id] = body;
    }
    clients[id] = info;
  }
  return { clients: () => clients, client: (id) => cache[id], selection: (id) => selections[id], mid: (id) => mids[id], newgrad: (id) => newgrads[id] };
}
