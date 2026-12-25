/** 手元のファイルを、版の番号つきの入れ物として扱う（Node.js のサーバーだけ。Cloudflare 版では使わない） */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { VersionedCell } from './versioned.js';

/** 手元のファイルの入れ物。版の番号はファイルの更新時刻と大きさ */
export function fileCell<T>(file: string, empty: T): VersionedCell<T> {
  const versionOf = () => {
    if (!existsSync(file)) return '0';
    const st = statSync(file);
    return `${st.mtimeMs}-${st.size}`;
  };
  return {
    read: async () => {
      const version = versionOf();
      return { value: version === '0' ? empty : (JSON.parse(readFileSync(file, 'utf8')) as T), version };
    },
    write: async (value, ifVersion) => {
      if (versionOf() !== ifVersion) return false;
      writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
      return true;
    },
  };
}
