import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildDataSource, type DataSource } from './data-core.js';
import type { MidFormula } from './midcareer.js';
import type { Formula } from './selection.js';

export * from './data-core.js';

/**
 * サンプル（またはローカルの集計済みJSON）を読むデータ元。
 * 実データは PRIVATE_DATA_DIR（GitHubに入れない場所）に置き、同じ名前のファイルがあればサンプルより優先する。
 */
export function jsonDataSource(
  dir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data/sample'),
  privateDir = process.env.PRIVATE_DATA_DIR,
  formulaDir = path.resolve(process.cwd(), 'config/formulas'),
): DataSource {
  const pick = (file: string) => (privateDir && existsSync(path.join(privateDir, file)) ? path.join(privateDir, file) : path.join(dir, file));
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  return buildDataSource(
    read(pick('clients.json')),
    (id) => (existsSync(pick(`${id}.json`)) ? read(pick(`${id}.json`)) : undefined),
    (name) => read(path.join(formulaDir, `${name}.json`)) as Formula | MidFormula,
    (key) => (existsSync(pick(key)) ? read(pick(key)) : undefined),
  );
}
