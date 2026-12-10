# かんりくんの自動取り込み（GitHub Actions）

入力シートに貼ったかんりくんの候補者一覧を、毎朝自動で本番のデータ置き場（Cloudflare の KV）に入れる仕組み。
手で行っていた「CSV を出力 → `npm run import:kanrikun` → KV に置く」の後ろ2つを、GitHub 上で代わりに行う。

```
入力シート（かんりくん貼り付け など）
   │ ① サービスアカウントで読む（読み取り専用）
   ▼
GitHub Actions（.github/workflows/auto-import.yml）
   │ ② 今ある取り込み処理（import-kanrikun）で氏名などを外す
   │ ③ 人数を確かめる（0人や、今の半分未満に減るときは止める）
   ▼
Cloudflare KV（recruit-bi-private）の genetec-28.json だけを置き換える
```

- プログラム：`api/scripts/auto-import.ts`（部品は `api/scripts/lib/`）
- どのタブを使うか：`api/config/auto-import.json`
- かんりくんから入力シートへの貼り付けは、今までどおり人が行う

## 守っていること

- 鍵やシートのIDはプログラムに書かず、GitHub の Secrets（鍵の保管場所）に入れる
- 候補者の中身はログに出さない。ログに出るのはタブ名・行数・人数・データ基準日だけ
- 読んだシートは実行中の一時フォルダにだけ置き、終わったら消す。GitHub にもファイルとして残さない
- 置き換えるのは `<会社ID>.json` だけ。`clients.json`・`users.json` にはさわらない
- 実データを手元のPCに置かないよう、GitHub Actions の外では動かない
- Cloudflare のトークンは「KV の編集」だけ。画面の公開（デプロイ）はできない

## はじめに1回だけ行う設定（森さん側）

### 1. 入力シートを読むためのサービスアカウント

1. Google Cloud（プロジェクトは `azu-recruit-bi` でよい）の「IAMと管理 › サービスアカウント」で、サービスアカウントを作る（例：`recruit-bi-import`）。ロールは付けなくてよい
2. 「APIとサービス」で **Google Sheets API** を有効にする
3. サービスアカウントの「鍵 › 鍵を追加 › JSON」で鍵を作り、ダウンロードする
4. 入力シート「【28卒_株式会社ゼネテック】採用BI 入力シート」を、サービスアカウントのメールアドレス（`…@….iam.gserviceaccount.com`）に **閲覧者** で共有する

### 2. KV に書き込むためのトークン

1. Cloudflare（azu-rite のアカウント）の「My Profile › API Tokens › Create Token › Custom token」
2. 権限は **Account › Workers KV Storage › Edit** だけにする
3. 対象のアカウントは azu-rite だけにする
4. アカウントID（ダッシュボード右側の「Account ID」）も控える

### 3. GitHub に入れる

リポジトリの「Settings › Secrets and variables › Actions」で：

| 種類 | 名前 | 中身 |
|---|---|---|
| Secret | `GOOGLE_SERVICE_ACCOUNT_JSON` | 1-3 の JSON ファイルの中身をそのまま |
| Secret | `GENETEC_28_SHEET_ID` | 入力シートのID（URL の `/d/` と `/edit` の間） |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | 2-4 のアカウントID |
| Secret | `CLOUDFLARE_API_TOKEN` | 2 のトークン |
| Variable | `AUTO_IMPORT_ENABLED` | `true`（4 で確かめてから入れる） |

ダウンロードした JSON の鍵は、GitHub に入れたらPCから消す。

### 4. 確かめてから、毎朝の自動実行を始める

1. GitHub の「Actions › かんりくん取り込み › Run workflow」を、**「本番の KV に置く」を外したまま**実行する
   → ログに、タブごとの行数と「新しいデータ：○人（データ基準日 …）」が出れば、読み込みと変換はできている
2. 人数が合っていれば、「本番の KV に置く」に印を付けてもう一度実行する
   → 本番の画面を開き直して、数字とデータ基準日が変わったことを確かめる
3. Variable `AUTO_IMPORT_ENABLED` を `true` にする。次の朝7時（日本時間）から毎日自動で動く

## 困ったとき

| ログの言葉 | 直し方 |
|---|---|
| 入力シートを開けません（403） | 入力シートがサービスアカウントに共有されていない |
| 入力シートにタブ「かんりくん貼り付け」がありません | タブ名が `api/config/auto-import.json` と違う。どちらかを合わせる |
| タブ「…」：無いので使わない | 任意のタブ（目標・分類など）が無い。必要ならタブ名を合わせる |
| 見出し行（ID・現在の選考段階）が見つかりません | かんりくんの貼り付けが見出しごと入っていない |
| 人数が ○人 → ○人 と大きく減ります | 貼り付け途中などで人数が減った。シートを直して再実行。本当に減ったなら、手動実行で `--force` を付ける変更が必要 |
| KV の「…」を書き換えられませんでした（403） | Cloudflare のトークンの権限・対象アカウントが違う |

自動実行をやめるときは、Variable `AUTO_IMPORT_ENABLED` を消すか `false` にする。
