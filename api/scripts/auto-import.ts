/**
 * かんりくんの自動取り込み：入力シートを読む → 取り込み処理（import-kanrikun）で氏名などを外す → Cloudflare の KV に置く。
 * 非公開リポジトリ azusuishin/recruit-bi-import の GitHub Actions から動かす（鍵はそちらにだけ置く）。
 *
 * 使い方:
 *   npx tsx scripts/auto-import.ts --client genetec-28                              … 確認だけ（KV は書き換えない）
 *   npx tsx scripts/auto-import.ts --client genetec-28 --upload                     … KV の <会社ID>.json を置き換える
 *   npx tsx scripts/auto-import.ts --client genetec-28 --kanrikun-csv <ファイル>    … かんりくんの一覧はファイルから読む
 *   npx tsx scripts/auto-import.ts --client genetec-28 --deviation-file <ファイル>  … 偏差値マスタはファイルから読む
 *     ↑ ほかのタブも同じく --<名前>-file で渡せる（名前は config/auto-import.json の tabs：targets・class-rules など）
 *     （非公開リポジトリ azusuishin/recruit-bi-import が、かんりくんから直接ダウンロードして渡す）
 *
 * 必要な Secrets（環境変数）:
 *   GOOGLE_SERVICE_ACCOUNT_JSON … 入力シートを共有したサービスアカウントの鍵（JSON）
 *   INPUT_SHEET_ID              … 入力シートのID（URLの /d/ と /edit の間）
 *     ↑ --kanrikun-csv のときは無くても動く（目標数・偏差値マスタなどのタブは使わない）
 *   CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN … --upload のときだけ。KV の編集だけを許したトークン
 *
 * 守ること:
 *   - セルの中身・候補者の中身はログに出さない。出すのはタブ名・行数・人数だけ
 *   - 読んだシートは一時フォルダに置き、終わったら消す。リポジトリには何も書き込まない（data/private/ は .gitignore 済み）
 *   - 置き換えるのは <会社ID>.json だけ。clients.json・users.json にはさわらない
 *   - 実データを手元のPCに置かないため、GitHub Actions の外では動かさない（--local を付けたときだけ動く）
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fetchTab, getAccessToken, toCsv, type ServiceAccount } from './lib/sheets.js';
import { checkBeforeUpload, getKv, putKv, type KvTarget } from './lib/kv.js';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} がありません（GitHub の Secrets に入れてください）`);
  return v;
}

async function main() {
  const clientId = opt('client') ?? '';
  if (!/^[a-z0-9-]+$/.test(clientId)) throw new Error('--client に会社ID（英小文字・数字・ハイフン）を指定してください');
  if (process.env.GITHUB_ACTIONS !== 'true' && !flag('local')) {
    throw new Error('実データを手元に置かないため、GitHub Actions の外では動かしません（どうしても必要なら --local）');
  }
  const upload = flag('upload');

  const config = JSON.parse(readFileSync(path.resolve('config/auto-import.json'), 'utf8'));
  const client = config.clients?.[clientId];
  if (!client) throw new Error(`config/auto-import.json に「${clientId}」の設定がありません`);

  const kanrikunCsv = opt('kanrikun-csv');
  const hasSheet = Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON && process.env.INPUT_SHEET_ID);
  if (!kanrikunCsv && !hasSheet) need('GOOGLE_SERVICE_ACCOUNT_JSON');

  const work = mkdtempSync(path.join(tmpdir(), 'auto-import-'));
  try {
    // 1. かんりくんの一覧（ファイルで渡されたらそれを使う）と、入力シートのタブを CSV にする
    const importArgs = ['--client', clientId];
    if (kanrikunCsv) {
      importArgs.push('--csv', path.resolve(kanrikunCsv));
      console.log('- かんりくんの一覧：渡されたファイルを使う');
    }
    const token = hasSheet ? await getAccessToken(JSON.parse(need('GOOGLE_SERVICE_ACCOUNT_JSON')) as ServiceAccount) : '';
    const sheetId = process.env.INPUT_SHEET_ID ?? '';
    for (const [arg, tab] of Object.entries(client.tabs as Record<string, string>)) {
      if (arg === 'csv' && kanrikunCsv) continue;
      // ファイルで渡されたら、入力シートのタブより優先する
      const given = arg === 'csv' ? undefined : opt(`${arg}-file`);
      if (given) {
        importArgs.push(`--${arg}`, path.resolve(given));
        console.log(`- タブ「${tab}」の代わりに、渡されたファイルを使う`);
        continue;
      }
      if (!hasSheet) {
        console.log(`- タブ「${tab}」：入力シートの鍵が無いので使わない`);
        continue;
      }
      const rows = await fetchTab(sheetId, tab, token);
      if (rows === null) {
        if ((client.required as string[]).includes(arg)) throw new Error(`入力シートにタブ「${tab}」がありません`);
        console.log(`- タブ「${tab}」：無いので使わない`);
        continue;
      }
      const file = path.join(work, `${arg}.csv`);
      writeFileSync(file, toCsv(rows));
      importArgs.push(`--${arg}`, file);
      console.log(`- タブ「${tab}」：${rows.length}行`);
    }

    // 2. 今ある取り込み処理で、氏名などを外した形にする（手で取り込むときと同じ処理）
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/import-kanrikun.ts', ...importArgs], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('取り込み処理が失敗しました');

    const outFile = path.resolve('data/private', `${clientId}.json`);
    const body = readFileSync(outFile, 'utf8');
    const next = JSON.parse(body) as { asOf: string; candidates: unknown[] };
    console.log(`新しいデータ：${next.candidates.length}人（データ基準日 ${next.asOf}）`);

    const hasKv = Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
    if (!upload && !hasKv) {
      console.log('確認だけのため、KV は書き換えていません（置くときは --upload）');
      return;
    }

    // 3. いまの本番の人数を読む（確認だけのときも、鍵があれば読むだけ行う＝鍵が使えるかの確認になる）
    const kv: KvTarget = {
      accountId: need('CLOUDFLARE_ACCOUNT_ID'),
      token: need('CLOUDFLARE_API_TOKEN'),
      namespaceId: process.env.KV_NAMESPACE_ID || config.kvNamespaceId,
    };
    const key = `${clientId}.json`;
    const currentText = await getKv(kv, key);
    const current = currentText ? (JSON.parse(currentText) as { asOf?: string; candidates?: unknown[] }) : null;
    const currentCount = current?.candidates?.length ?? null;
    console.log(`いまの本番：${currentCount ?? 'なし'}人（データ基準日 ${current?.asOf ?? '-'}）`);
    const problem = checkBeforeUpload(next.candidates.length, currentCount);
    if (!upload) {
      if (problem) console.log(`注意：${problem}。このまま置くと止まります`);
      console.log('確認だけのため、KV は書き換えていません（Cloudflare の鍵で本番を読めることは確かめました）');
      return;
    }

    // 4. KV に置く。人数が0人や大きく減るときは止める
    if (problem && !flag('force')) throw new Error(`${problem}。入力シートを確かめてください（それでも置くなら --force）`);
    await putKv(kv, key, body);
    console.log(`KV の「${key}」を置き換えました。本番の画面は次に開いたときから新しい数字になります`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(`止めました：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
