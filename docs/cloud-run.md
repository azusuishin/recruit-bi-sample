# Cloud Run 版：会社ごとのURLで公開する（まず DONUTS様 中途・新卒）

ゼネテック様は Cloudflare 版（https://recruit-bi.azu-rite.workers.dev/）のまま変えない。Cloud Run 版は会社ごとに別のURL・別の Google Cloud プロジェクト・別の置き場で公開する。

| 会社 | URL | プロジェクト | 置き場（Cloud Storage） |
| --- | --- | --- | --- |
| DONUTS様 中途 | https://az-bi-dnt-mid.web.app | `az-bi-dnt-mid` | `az-bi-dnt-mid-private`（東京） |
| DONUTS様 新卒（28卒） | https://az-bi-dnt-new.web.app | `az-bi-dnt-new` | `az-bi-dnt-new-private`（東京） |

DONUTS様の中途と新卒は、コンサルの担当も先方の担当者も別なので、**別の会社として扱い、プロジェクトも分ける**。置き場・ログインのユーザー・画面から保存する設定が最初から分かれるので、片方の作業がもう片方のデータを上書きすることはない。

## しくみ

```
ブラウザ ─ https://<プロジェクトID>.web.app（Firebase Hosting：画面）
              └ /api/** ─ Cloud Run「recruit-bi-api」（東京。api/src/server.ts、計算は Cloudflare 版と同じ core.ts）
                              └ 置き場 <プロジェクトID>-private をフォルダとしてつなぐ（/mnt/private）
                                 clients.json・<会社ID>.json・<会社ID>-fy<年度>.json・users.json・settings-<会社ID>.json
ログイン：同じプロジェクトの Firebase Authentication（ほかの会社とはユーザーも別）
```

- **1社だけ**：環境変数 `ONLY_CLIENT=<会社ID>`（中途は `donuts-mid`、新卒は `donuts-28`）で、自社担当がログインしてもその1社しか扱わない。会社の切り替えメニューも出ない。置き場も会社ごとなので、ほかの会社のデータはそもそも無い
- **読み直し**：置き場のファイルが変わると、5分以内に読み直す（取り込んだら置き場に入れるだけ）
- **止まらない工夫は不要**：Cloudflare 無料プランのような「1回10ミリ秒」の上限は無い。データはサーバーのメモリに持つ
- **費用の守り**：同時に動く台数は最大2台。誰も見ていなければ0台（最初の表示に数秒かかる）。予算アラートも設定する
- **公開**：GitHub の `main` に入ると、`.github/workflows/deploy-cloud-run.yml` が自動で公開する（Workload Identity 連携。接続用の鍵は GitHub に置かない）。準備が済むまでは何もしない

## 最初の準備（森さん。プロジェクトごとに1回だけ）

**まとめて行う台本があります（おすすめ）**：Google Cloud コンソール右上の「Cloud Shell」を開き、`deploy/setup-cloud-run.sh` の中身を `setup-cloud-run.sh` という名前で保存して、次を実行します。下の1〜3と4の値の表示までを、まとめて行います。途中で聞かれるのは課金アカウントだけです。最後に、残りの作業（GitHub に3つの値を入れる、Google でのログインを有効にする、Microsoft ログインの設定）が表示されます。

```bash
bash setup-cloud-run.sh az-bi-dnt-new DNT_NEW   # 新卒
bash setup-cloud-run.sh az-bi-dnt-mid DNT_MID   # 中途
```

台本を使わない場合は、下の1〜4を手で行います。

中途（`az-bi-dnt-mid`）と新卒（`az-bi-dnt-new`）で、それぞれ1〜5を行う。下の例は新卒（`az-bi-dnt-new`、GitHub の変数の名前は `_DNT_NEW`）。中途は `az-bi-dnt-mid`・`_DNT_MID` に読み替える。

ブラウザだけで行えます。コマンドは Google Cloud の画面右上の「Cloud Shell」に貼り付けます。

### 1. プロジェクトを作る

1. Google Cloud コンソールで新しいプロジェクトを作る。**プロジェクトID は `az-bi-dnt-new`**（中途は `az-bi-dnt-mid`。使われていて取れないときは、別のIDにして私に知らせてください。URL もそのIDになります）
2. 「お支払い」で、許可を取った課金アカウントにつなぐ
3. 「お支払い › 予算とアラート」で、月の予算（例：1,000円）とアラートを設定する

### 2. Firebase を足す

1. Firebase コンソールで「プロジェクトを追加」→ さきほどのプロジェクトを選ぶ（Google アナリティクスは不要）
2. Authentication を始め、ログイン方法で「Google」と「メール/パスワード」を有効にする
3. 「プロジェクトの設定 › マイアプリ」でウェブアプリを登録する（Hosting も設定する、にチェック）。表示される `apiKey` を控える
4. Hosting を始める（サイト `az-bi-dnt-new` ができ、URL は https://az-bi-dnt-new.web.app ）

### 3. Cloud Shell で、置き場・公開用のつなぎ方を作る

```bash
PROJECT_ID=az-bi-dnt-new   # 中途は az-bi-dnt-mid
KEY=DNT_NEW               # 中途は DNT_MID
BUCKET=gs://$PROJECT_ID-private
REPO=azusuishin/recruit-bi-sample
PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
RUNTIME=bi-runtime@$PROJECT_ID.iam.gserviceaccount.com
DEPLOY=bi-deploy@$PROJECT_ID.iam.gserviceaccount.com
gcloud config set project $PROJECT_ID

# 使う機能を有効にする
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  iamcredentials.googleapis.com firebasehosting.googleapis.com storage.googleapis.com identitytoolkit.googleapis.com

# 実データの置き場（東京・非公開）
gcloud storage buckets create $BUCKET --location asia-northeast1 \
  --uniform-bucket-level-access --public-access-prevention

# 動かす用・公開用のアカウント
gcloud iam service-accounts create bi-runtime --display-name "採用BI 実行用"
gcloud iam service-accounts create bi-deploy --display-name "採用BI 公開用（GitHub）"

# 動かす用：置き場の読み書きと、ログインの確認だけ
gcloud storage buckets add-iam-policy-binding $BUCKET --member serviceAccount:$RUNTIME --role roles/storage.objectUser
gcloud projects add-iam-policy-binding $PROJECT_ID --member serviceAccount:$RUNTIME --role roles/firebaseauth.viewer

# 公開用：Cloud Run と Hosting への公開
for r in roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.admin roles/storage.admin \
         roles/firebasehosting.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding $PROJECT_ID --member serviceAccount:$DEPLOY --role $r
done
gcloud iam service-accounts add-iam-policy-binding $RUNTIME --member serviceAccount:$DEPLOY --role roles/iam.serviceAccountUser
gcloud iam service-accounts add-iam-policy-binding $PROJECT_NUMBER-compute@developer.gserviceaccount.com \
  --member serviceAccount:$DEPLOY --role roles/iam.serviceAccountUser
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member serviceAccount:$PROJECT_NUMBER-compute@developer.gserviceaccount.com --role roles/run.builder

# GitHub とのつなぎ方（このリポジトリの main からだけ公開できる）
gcloud iam workload-identity-pools create github --location global --display-name "GitHub"
gcloud iam workload-identity-pools providers create-oidc recruit-bi --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition "assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding $DEPLOY --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

# GitHub に入れる値（下の4.で使う）
echo "GCP_WIF_PROVIDER_$KEY = projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/recruit-bi"
echo "GCP_DEPLOY_SA_$KEY    = $DEPLOY"
```

### 4. GitHub に値を入れる

GitHub のリポジトリ › Settings › Secrets and variables › Actions › **Variables**（Secrets ではない）に、プロジェクトごとに3つ入れる。どれも鍵やパスワードではない。

| 名前 | 値 |
| --- | --- |
| `GCP_WIF_PROVIDER_DNT_NEW` | 3.の最後に表示された `projects/…/providers/recruit-bi` |
| `GCP_DEPLOY_SA_DNT_NEW` | `bi-deploy@az-bi-dnt-new.iam.gserviceaccount.com` |
| `FIREBASE_API_KEY_DNT_NEW` | 2.で控えた `apiKey` |

中途は同じ3つを `_DNT_MID` の名前で入れる。

### 5. 置き場にデータを入れる

取り込み（`npm run import:jobcan`、[donuts-mid.md](donuts-mid.md)）で書き出したファイルと、会社の一覧を置く。下は中途の例（新卒の clients.json は新卒の画面ができたら手順書に足す）。

```bash
# clients.json（DONUTS様 中途だけ。置き場は az-bi-dnt-mid-private）
cat > clients.json <<'JSON'
{ "donuts-mid": { "name": "株式会社DONUTS", "dashboard": "mid", "formula": "donuts-mid", "cohortLabel": "中途", "minCellSize": 0,
  "features": { "range": "ats", "options": [] } } }
JSON
gcloud storage cp clients.json gs://az-bi-dnt-mid-private/
gcloud storage cp donuts-mid.json donuts-mid-fy*.json gs://az-bi-dnt-mid-private/
```

- 機能の範囲は「ATSデータのみ」から始め、画面の「機能」で足していく
- 閲覧者（users.json）は画面のユーザー管理から足す。自社の Google アカウントは最初から自社担当として入れる
- データを置かないまま公開すると、架空のサンプルが出る

### 6. 公開する

`main` に入ると自動で公開される。すぐ公開したいときは GitHub › Actions › 「Cloud Run 版の公開」› Run workflow（`main` を選ぶ）。数分で https://az-bi-dnt-mid.web.app （新卒は https://az-bi-dnt-new.web.app ）に出る。

公開の最後に、ログインなしの問い合わせに API が401（ログインが必要）で答えるかを自動で確かめる。403のときは Cloud Run の入口で断られている。

- 会社の Google Cloud には「社外の人に権限を渡せない」制限（`iam.allowedPolicyMemberDomains`）があるので、`--allow-unauthenticated` ではなく `--no-invoker-iam-check`（Cloud Run の入口の確認を切る）で公開する
- 入口の確認を切っても、数字を返すのは、API がログインの証明を確かめた人だけ

## 会社を足すとき

1. 上の1〜5を、新しいプロジェクトID（例：`az-bi-xxx`）で行う
2. `deploy/cloud-run.json` と `.github/workflows/deploy-cloud-run.yml` の一覧に1行ずつ足す（プルリクエストで）
3. GitHub の変数を `_XXX` の名前で3つ入れる

## ふだんの運用

- 取り込みのたびに、書き出されたファイル（目次と今年度、4〜6月は前年度も）を置き場に入れる
- ログインを無効にすると、すぐ見られなくなる（Cloudflare 版と違い、最大1時間待たない）
- 費用は Cloud Run の無料枠にほぼ収まる見込み。予算アラートで確かめる
