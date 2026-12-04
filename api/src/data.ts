import { readFileSync } from 'node:fs';
import path from 'node:path';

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
  hireTargetPerMonth: number;
}

export interface DataSource {
  clients(): Record<string, ClientInfo>;
  client(clientId: string): ClientData | undefined;
}

/** サンプル（またはローカルの集計済みJSON）を読むデータ元。 */
export function jsonDataSource(dir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data/sample')): DataSource {
  const raw = JSON.parse(readFileSync(path.join(dir, 'clients.json'), 'utf8')) as Record<string, unknown>;
  const clients: Record<string, ClientInfo> = {};
  const cache: Record<string, ClientData> = {};
  for (const [id, v] of Object.entries(raw)) {
    if (id.startsWith('_')) continue;
    // 会社IDは英小文字・数字・ハイフンのみ（ファイル名に使うため）
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`不正な会社ID: ${id}`);
    clients[id] = v as ClientInfo;
    cache[id] = JSON.parse(readFileSync(path.join(dir, `${id}.json`), 'utf8')) as ClientData;
  }
  return {
    clients: () => clients,
    client: (id) => cache[id],
  };
}
