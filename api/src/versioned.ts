/**
 * 同時に保存しても、ほかの人の保存を消さないためのしくみ。
 *
 * 置き場のファイル1つを「版の番号つきの入れ物」として扱う。保存は次の順で行う：
 *   1. 今の中身と版の番号を読む
 *   2. 読んだ中身に、今回の変更だけを当てる（ほかの人が直した部分はそのまま）
 *   3. 「版の番号が読んだときのままなら書く」。その間に誰かが書いていたら、1からやり直す
 * こうすると、AさんとBさんが同時に別の部分を保存しても両方残る。
 *
 * 置き場ごとの「版が同じなら書く」の確かさ：
 * - Cloud Storage（Cloud Run 版）：置き場が確かめる（ifGenerationMatch）。確実
 * - 手元のファイル・メモリ：1つのサーバーの中で確かめる。確実
 * - Cloudflare KV：KV には「版が同じなら書く」が無いため、書く直前に読み直して確かめる。ほぼ同時（1秒以内）の保存はすり抜けることがある
 */
export interface Versioned<T> {
  value: T;
  /** 版の番号。まだ無いファイルは '0' */
  version: string;
}

export interface VersionedCell<T> {
  read(): Promise<Versioned<T>>;
  /** 版が ifVersion のままなら書いて true。ほかの人が先に書いていたら書かずに false */
  write(value: T, ifVersion: string): Promise<boolean>;
}

/** 変更の結果：書くなら value を返す。書かない（入力の間違い・先に保存した人がいる）なら value を省く */
export interface Change<T, R> {
  value?: T;
  out: R;
}

/**
 * 今の中身に change を当てて保存する。ほかの人と重なったら、最新を読み直して当て直す（最大 tries 回）。
 * change は何度呼ばれてもよい形にする（読んだ中身だけから次の中身を作る）。
 */
export async function updateCell<T, R>(cell: VersionedCell<T>, change: (current: T) => Change<T, R>, tries = 5): Promise<R> {
  for (let i = 0; i < tries; i++) {
    const cur = await cell.read();
    const c = change(cur.value);
    if (c.value === undefined) return c.out;
    if (await cell.write(c.value, cur.version)) return c.out;
  }
  throw new Error('ほかの人の保存と重なりました。少し待ってからもう一度保存してください');
}

/** メモリの入れ物（手元・テスト用） */
export function memoryCell<T>(initial: T): VersionedCell<T> & { peek(): T } {
  let value = initial;
  let version = 0;
  return {
    read: async () => ({ value, version: String(version) }),
    write: async (v, ifVersion) => {
      if (ifVersion !== String(version)) return false;
      value = v;
      version++;
      return true;
    },
    peek: () => value,
  };
}

/** Cloud Storage の入れ物（Cloud Run 版）。版の番号は Cloud Storage の世代（generation） */
export function gcsCell<T>(bucket: string, name: string, empty: T, getToken: () => Promise<string>, fetchFn: typeof fetch = fetch): VersionedCell<T> {
  const base = 'https://storage.googleapis.com';
  const obj = encodeURIComponent(name);
  return {
    read: async () => {
      const res = await fetchFn(`${base}/storage/v1/b/${bucket}/o/${obj}?alt=media`, { headers: { authorization: `Bearer ${await getToken()}` } });
      if (res.status === 404) return { value: empty, version: '0' };
      if (!res.ok) throw new Error(`置き場を読めませんでした（${res.status}）`);
      return { value: (await res.json()) as T, version: res.headers.get('x-goog-generation') ?? '0' };
    },
    write: async (value, ifVersion) => {
      const url = `${base}/upload/storage/v1/b/${bucket}/o?uploadType=media&name=${obj}&ifGenerationMatch=${encodeURIComponent(ifVersion)}`;
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify(value, null, 2) + '\n',
      });
      if (res.status === 412) return false;
      if (!res.ok) throw new Error(`置き場に保存できませんでした（${res.status}）`);
      return true;
    },
  };
}

/** Cloud Run の中で、動かす用のアカウントの一時的な鍵を受け取る（鍵はメモリにだけ持つ） */
export function metadataToken(fetchFn: typeof fetch = fetch): () => Promise<string> {
  let cache: { token: string; until: number } | null = null;
  return async () => {
    if (cache && Date.now() < cache.until) return cache.token;
    const res = await fetchFn('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
    if (!res.ok) throw new Error('置き場の鍵を受け取れませんでした');
    const t = (await res.json()) as { access_token: string; expires_in: number };
    cache = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    return t.access_token;
  };
}
