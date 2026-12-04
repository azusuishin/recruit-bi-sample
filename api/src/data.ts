import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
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
  /** 'selection' は新卒の選考状況（候補者1人1行）から作る画面 */
  dashboard?: 'monthly' | 'selection';
  /** selection のとき：計算式ファイル名（config/formulas/<formula>.json） */
  formula?: string;
  cohortLabel?: string;
}

export interface DataSource {
  clients(): Record<string, ClientInfo>;
  client(clientId: string): ClientData | undefined;
  selection(clientId: string): Prepared | undefined;
}

/**
 * サンプル（またはローカルの集計済みJSON）を読むデータ元。
 * 実データは PRIVATE_DATA_DIR（GitHubに入れない場所。本番はCloud Storageを読み取り専用で接続）に置き、
 * 同じ名前のファイルがあればサンプルより優先する。
 */
export function jsonDataSource(
  dir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data/sample'),
  privateDir = process.env.PRIVATE_DATA_DIR,
  formulaDir = path.resolve(process.cwd(), 'config/formulas'),
): DataSource {
  const pick = (file: string) => (privateDir && existsSync(path.join(privateDir, file)) ? path.join(privateDir, file) : path.join(dir, file));
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  const raw = read(pick('clients.json')) as Record<string, unknown>;
  const clients: Record<string, ClientInfo> = {};
  const cache: Record<string, ClientData> = {};
  const selections: Record<string, Prepared> = {};
  for (const [id, v] of Object.entries(raw)) {
    if (id.startsWith('_')) continue;
    // 会社IDは英小文字・数字・ハイフンのみ（ファイル名に使うため）
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`不正な会社ID: ${id}`);
    const info = v as ClientInfo;
    clients[id] = info;
    if (info.dashboard === 'selection') {
      if (!info.formula || !/^[a-z0-9-]+$/.test(info.formula)) throw new Error(`計算式の指定が不正です: ${id}`);
      const formula = read(path.join(formulaDir, `${info.formula}.json`)) as Formula;
      const body = read(pick(`${id}.json`)) as Omit<SelectionData, 'formula' | 'cohortLabel'>;
      selections[id] = prepare({ ...body, formula, cohortLabel: info.cohortLabel ?? '' });
    } else {
      cache[id] = read(pick(`${id}.json`)) as ClientData;
    }
  }
  return {
    clients: () => clients,
    client: (id) => cache[id],
    selection: (id) => selections[id],
  };
}
