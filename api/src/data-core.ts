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
  /** 'selection' は新卒の選考状況（候補者1人1行）から作る画面。'mid' は中途採用（選考ステップごとの日時と結果）の画面 */
  dashboard?: 'monthly' | 'selection' | 'mid';
  /** selection のとき：計算式ファイル名（config/formulas/<formula>.json） */
  formula?: string;
  cohortLabel?: string;
  /** これより少ない人数の区分は数字を伏せる（会社ごとに合意して変える。無ければ permissions.json の値） */
  minCellSize?: number;
}

export interface DataSource {
  clients(): Record<string, ClientInfo>;
  client(clientId: string): ClientData | undefined;
  selection(clientId: string): Prepared | undefined;
  mid(clientId: string): MidPrepared | undefined;
}

/** 会社一覧と各ファイルの中身から、データ元を組み立てる（ファイルの読み方は動かす場所ごとに渡す） */
export function buildDataSource(
  raw: Record<string, unknown>,
  readClientFile: (id: string) => unknown,
  readFormula: (name: string) => Formula | MidFormula,
): DataSource {
  const clients: Record<string, ClientInfo> = {};
  const cache: Record<string, ClientData> = {};
  const selections: Record<string, Prepared> = {};
  const mids: Record<string, MidPrepared> = {};
  for (const [id, v] of Object.entries(raw)) {
    if (id.startsWith('_')) continue;
    // 会社IDは英小文字・数字・ハイフンのみ（ファイル名に使うため）
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`不正な会社ID: ${id}`);
    const info = v as ClientInfo;
    if (info.dashboard === 'mid') {
      if (!info.formula || !/^[a-z0-9-]+$/.test(info.formula)) throw new Error(`計算式の指定が不正です: ${id}`);
      const body = readClientFile(id) as Omit<MidData, 'formula'> | undefined;
      if (!body) continue;
      mids[id] = prepareMid({ ...body, formula: readFormula(info.formula) as MidFormula });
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
  return { clients: () => clients, client: (id) => cache[id], selection: (id) => selections[id], mid: (id) => mids[id] };
}
