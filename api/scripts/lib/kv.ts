/**
 * Cloudflare の KV（本番のデータ置き場）を、API トークンで読み書きする。
 * トークンは「Workers KV Storage：編集」だけを持つものを、GitHub の Secrets に入れて使う。
 */
export interface KvTarget {
  accountId: string;
  namespaceId: string;
  token: string;
}

function url(t: KvTarget, key: string): string {
  return (
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(t.accountId)}` +
    `/storage/kv/namespaces/${encodeURIComponent(t.namespaceId)}/values/${encodeURIComponent(key)}`
  );
}

/** いま置いてある中身を読む。無ければ null */
export async function getKv(t: KvTarget, key: string): Promise<string | null> {
  const res = await fetch(url(t, key), { headers: { authorization: `Bearer ${t.token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`KV の「${key}」を読めませんでした（${res.status}）。トークンの権限を確かめてください`);
  return res.text();
}

/** 上書きして置く */
export async function putKv(t: KvTarget, key: string, body: string): Promise<void> {
  const res = await fetch(url(t, key), {
    method: 'PUT',
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    body,
  });
  if (!res.ok) throw new Error(`KV の「${key}」を書き換えられませんでした（${res.status}）。トークンの権限を確かめてください`);
}

/**
 * 置いてよいかを確かめる。人数が0人、または今より大きく減るときは止める
 * （シートの貼り付け途中や、列名の変更で取り込みが壊れたまま本番に出るのを防ぐ）
 */
export function checkBeforeUpload(next: number, current: number | null, minRatio = 0.5): string | null {
  if (next === 0) return '取り込んだ人数が0人です';
  if (current !== null && current > 0 && next < current * minRatio) {
    return `人数が ${current}人 → ${next}人 と大きく減ります`;
  }
  return null;
}
