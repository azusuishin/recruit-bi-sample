import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { NgFormula } from './clients/donuts-28/newgrad.js';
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
    (name) => read(path.join(formulaDir, `${name}.json`)) as Formula | MidFormula | NgFormula,
    (key) => (existsSync(pick(key)) ? read(pick(key)) : undefined),
  );
}

/**
 * 会社ごとの公開先（Cloud Run版）で、1社だけを扱う。ほかの会社は、自社担当がログインしても「無いもの」として見える。
 * 置き場（Cloud Storage）も会社ごとに分けるので二重の守りになる。
 */
export function onlyClient(ds: DataSource, clientId: string): DataSource {
  return {
    clients: () => {
      const all = ds.clients();
      return all[clientId] ? { [clientId]: all[clientId] } : {};
    },
    client: (id) => (id === clientId ? ds.client(id) : undefined),
    selection: (id) => (id === clientId ? ds.selection(id) : undefined),
    mid: (id) => (id === clientId ? ds.mid(id) : undefined),
    newgrad: (id) => (id === clientId ? ds.newgrad(id) : undefined),
  };
}

/**
 * 置き場のファイルが変わったら読み直すデータ元（Cloud Run版）。取り込みで新しいファイルを置けば、数分で画面に出る。
 * 確かめるのは checkMs ごと。読み直しに失敗したら、前のデータのまま動き続ける。
 */
export function reloadingDataSource(make: () => DataSource, watchDir: string | undefined, checkMs = 5 * 60_000): DataSource {
  let current = make();
  let stamp = dirStamp(watchDir);
  let checkedAt = Date.now();
  const get = () => {
    if (Date.now() - checkedAt > checkMs) {
      checkedAt = Date.now();
      const s = dirStamp(watchDir);
      if (s !== stamp) {
        try {
          current = make();
          stamp = s;
          console.log(JSON.stringify({ type: 'data_reloaded' }));
        } catch (e) {
          console.error(JSON.stringify({ type: 'data_reload_failed', error: String(e) }));
        }
      }
    }
    return current;
  };
  return {
    clients: () => get().clients(),
    client: (id) => get().client(id),
    selection: (id) => get().selection(id),
    mid: (id) => get().mid(id),
    newgrad: (id) => get().newgrad(id),
  };
}

/** フォルダの中の .json の名前・更新日時・大きさをまとめた印（変わったかどうかだけを見る） */
export function dirStamp(dir: string | undefined): string {
  if (!dir || !existsSync(dir)) return '';
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const s = statSync(path.join(dir, f));
      return `${f}:${s.mtimeMs}:${s.size}`;
    })
    .join('|');
}
