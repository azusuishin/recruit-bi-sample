/**
 * かんりくんの自動取り込み（api/scripts/auto-import.ts）の部品のテスト。
 * Google・Cloudflare には実際にはつながず、手元で確かめられるところだけを見る。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { fetchTab, signJwt, tabRange, toCsv } from '../scripts/lib/sheets.js';
import { checkBeforeUpload } from '../scripts/lib/kv.js';

test('CSV：カンマ・改行・ダブルクォートを含むセルは囲む', () => {
  const csv = toCsv([
    ['ID', '現在の選考段階', 'メモ'],
    ['1', 'エントリー', 'a,b'],
    ['2', '説明会予約', '1行目\n2行目'],
    ['3', '1次面接予約', '"引用"'],
  ]);
  assert.equal(csv, 'ID,現在の選考段階,メモ\n1,エントリー,"a,b"\n2,説明会予約,"1行目\n2行目"\n3,1次面接予約,"""引用"""\n');
});

test('タブ名の範囲指定：前後を \' で囲み、中の \' は重ねる', () => {
  assert.equal(tabRange('かんりくん貼り付け'), "'かんりくん貼り付け'");
  assert.equal(tabRange("A'B"), "'A''B'");
});

test('Google に渡す証明（JWT）は、サービスアカウントの鍵で正しく署名される', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'bot@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  const jwt = signJwt(sa, 1_800_000_000);
  const [h, c, s] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.equal(claims.iss, sa.client_email);
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/spreadsheets.readonly', '読み取り専用の権限だけを求める');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')));
});

test('入力シートに無いタブは null、共有されていないときは分かる言葉で止める', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('{}', { status: 400 })) as typeof fetch;
    assert.equal(await fetchTab('sheet', '無いタブ', 't'), null);
    globalThis.fetch = (async () => new Response('{}', { status: 403 })) as typeof fetch;
    await assert.rejects(fetchTab('sheet', 'かんりくん貼り付け', 't'), /共有されているか/);
    globalThis.fetch = (async () => new Response(JSON.stringify({ values: [['ID'], ['1']] }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await fetchTab('sheet', 'かんりくん貼り付け', 't'), [['ID'], ['1']]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('KV に置く前の確認：0人や、今の半分未満に減るときは止める', () => {
  assert.match(checkBeforeUpload(0, 57) ?? '', /0人/);
  assert.match(checkBeforeUpload(20, 57) ?? '', /57人 → 20人/);
  assert.equal(checkBeforeUpload(55, 57), null);
  assert.equal(checkBeforeUpload(80, 57), null);
  assert.equal(checkBeforeUpload(10, null), null, '初めて置くときは比べない');
});

test('テスト用アカウント：氏名に「テスト」が入っている人を見分ける', async () => {
  const { isNameColumn, isTestAccount } = await import('../scripts/lib/test-accounts.js');
  assert.equal(isTestAccount(['AZUテスト']), true);
  assert.equal(isTestAccount(['', 'テスト太郎']), true, 'どの氏名の列でもよい');
  assert.equal(isTestAccount(['山田 花子', 'ヤマダ ハナコ']), false);
  assert.equal(isTestAccount([]), false, '氏名の列が無ければ除かない');
  assert.equal(isNameColumn('氏名'), true);
  assert.equal(isNameColumn('氏名（カナ）'), true);
  assert.equal(isNameColumn('姓'), true);
  assert.equal(isNameColumn('学校名'), false);
  assert.equal(isNameColumn('学部名'), false, '「名」で終わる列は氏名ではない');
});
