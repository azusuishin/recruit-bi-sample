/**
 * 入力用スプレッドシートを、Google のサービスアカウント（プログラム用のアカウント）で読む。
 * 追加のライブラリは使わず、Node の標準機能だけで書く。
 * セルの中身は画面やログに出さないこと（GitHub Actions のログは、リポジトリを見られる人なら読める）。
 */
import { createSign } from 'node:crypto';

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const TOKEN_URI = 'https://oauth2.googleapis.com/token';

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** Google に渡す「本人の証明」（JWT）を、サービスアカウントの秘密鍵で署名して作る */
export function signJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? TOKEN_URI, iat: nowSec, exp: nowSec + 3600 }),
  );
  const body = `${header}.${claims}`;
  const sig = createSign('RSA-SHA256').update(body).sign(sa.private_key);
  return `${body}.${b64url(sig)}`;
}

/** 読み取り専用の一時的な鍵（アクセストークン）をもらう */
export async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const res = await fetch(sa.token_uri ?? TOKEN_URI, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(sa) }),
  });
  if (!res.ok) throw new Error(`Google のログインに失敗しました（${res.status}）。サービスアカウントの鍵を確かめてください`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** タブ名を、シートの範囲の書き方（'タブ名'）にする。タブ名の ' は '' にする */
export function tabRange(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

/** タブの中身を、画面に見えているとおりの文字（日付も「2026/04/10」の形）で読む。タブが無ければ null */
export async function fetchTab(sheetId: string, tab: string, token: string): Promise<string[][] | null> {
  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/` +
    `${encodeURIComponent(tabRange(tab))}?valueRenderOption=FORMATTED_VALUE`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  // 存在しないタブは 400（範囲を読めない）で返ってくる
  if (res.status === 400) return null;
  if (res.status === 403 || res.status === 404) {
    throw new Error(`入力シートを開けません（${res.status}）。サービスアカウントに共有されているか確かめてください`);
  }
  if (!res.ok) throw new Error(`タブ「${tab}」を読めませんでした（${res.status}）`);
  const json = (await res.json()) as { values?: string[][] };
  return json.values ?? [];
}

/** 表をCSVの文字にする（取り込み処理がそのまま読める形） */
export function toCsv(rows: string[][]): string {
  const cell = (v: unknown) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}
