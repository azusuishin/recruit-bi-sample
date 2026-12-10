# 開発の手順

## ステップ1：手元で動かす（Google Cloud不要）

- README の「ローカルで動かす」のとおり起動する
- 画面の見た目・演出、指標、権限の出し分けをここで固める
- 社内のデモはこの状態で行える

## ステップ2：Google Cloudに開発用の環境を作る

前提：請求先アカウント（林さんが導入済みのものと同様のもの）の利用確認が済んでいること。

```bash
# 1) プロジェクトを作り、請求先アカウントを紐づける（管理部と相談）
gcloud projects create <PROJECT_ID>
gcloud config set project <PROJECT_ID>
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# 2) Firebaseを同じプロジェクトで有効にし、Authenticationで「メール/パスワード」をオンにする
#    （Firebaseコンソール。新規登録は管理画面からのみ行う運用にする）
npx firebase use --add <PROJECT_ID>

# 3) 実データ置き場（Cloud Storage）を作り、取り込み済みのファイルを置く（GitHubには入れない）
gcloud storage buckets create gs://<PROJECT_ID>-bi-private --location asia-northeast1 --uniform-bucket-level-access
gcloud storage cp api/data/private/*.json gs://<PROJECT_ID>-bi-private/

# 4) APIをCloud Runに公開（東京リージョン）。実データ置き場を読み取り専用でつなぐ
gcloud run deploy recruit-bi-api --source api --region asia-northeast1 --allow-unauthenticated \
  --add-volume name=private,type=cloud-storage,bucket=<PROJECT_ID>-bi-private,readonly=true \
  --add-volume-mount volume=private,mount-path=/mnt/private \
  --set-env-vars PRIVATE_DATA_DIR=/mnt/private
#    ※ 未ログインの要求はAPIが401で断る。ログイン確認はAPIの中で行う

# 5) 画面をビルドしてFirebase Hostingに公開（/api はCloud Runへ転送される）
cp web/.env.example web/.env   # Firebaseコンソールの値を記入
npm run build --workspace web
npx firebase deploy --only hosting
```

- 予算アラートを設定する（請求 › 予算とアラート）
- IDの発行は、当面はFirebaseコンソールで行い、`scripts/seed-emulator.ts` と同じく会社IDと権限の印を付ける（管理画面は後で作る）

## ステップ3：BigQueryと実データ

- データセットを会社ごとに作る（例：`client_genetec`、`client_chuto_dnt`）
- 取り込み処理（Cloud Runジョブ）で、氏名・連絡先を外して候補者IDに置き換え、共通の形（候補者ID・段階・順番・結果・日付）にそろえる
- Dataformで、合意シートどおりの計算式で集計表を作る
- APIの `api/src/data.ts` に、BigQueryの集計表を毎朝読み込むデータ元を追加する（形は `MonthData` と同じ）

## ステップ4：自動公開

- `.github/workflows/ci.yml` はテストとビルドを行う
- 公開の自動化は、GitHubとGoogle Cloudを接続用パスワードなしでつなぐ設定（Workload Identity連携）を行ってから追加する

## ステップ5：確認会と公開

- 実データの画面で確認会を行い、合意③をもらう
- 顧客のIDを発行し、権限を設定して公開する

## 社内用URL（無料版）：Cloudflare Workers

**ふだんの公開は `main` に入れるだけです。** Cloudflare Workers Builds が GitHub の `main` を見ていて、変更が入ると自動で作り直して公開します（森さんの会社アカウント azu-rite に設定済み）。下のコマンドは最初の1回の準備の記録で、ふだんは実行しません。個人の Cloudflare アカウントで実行すると、本番とは別の画面ができるだけです。

- ビルドのコマンド：`npm ci && VITE_FIREBASE_API_KEY=... VITE_FIREBASE_AUTH_DOMAIN=azu-recruit-bi.firebaseapp.com VITE_FIREBASE_PROJECT_ID=azu-recruit-bi npm run build --workspace web`
- 公開のコマンド：`npx wrangler deploy --config worker/wrangler.jsonc`
- 実データ（KV）の入れ替えは、ダッシュボードの Workers KV › `recruit-bi-private` から森さん側で行う

請求先の承認が下りるまでの間、画面とAPIを Cloudflare Workers の無料プランで出す。ログインは Firebase（無料プラン）。
APIの判断（誰に・どの会社の・どの数字を返すか）は `api/src/core.ts` で Cloud Run 版と共通。

```bash
cd worker
npx wrangler login                          # Cloudflareにログイン
npx wrangler kv namespace create PRIVATE    # 表示されたIDを wrangler.jsonc に書く
# 実データ（氏名なしの取り込み済みファイル）を置く
npx wrangler kv key put --binding PRIVATE --remote clients.json --path ../api/data/private/clients.json
npx wrangler kv key put --binding PRIVATE --remote genetec-28.json --path ../api/data/private/genetec-28.json
cp ../web/.env.example ../web/.env          # Firebaseの接続情報を記入
npm run deploy --workspace worker
```

- Firebase の Authentication › 設定 › 承認済みドメインに、公開先（`recruit-bi.<アカウント名>.workers.dev`）を追加する
- 無料版の違い：ログインを無効にしても、そのブラウザで閲覧が止まるまで最大1時間かかる（Cloud Run版はすぐ止まる）
