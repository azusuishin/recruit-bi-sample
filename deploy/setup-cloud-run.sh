#!/usr/bin/env bash
# Cloud Run 版の最初の準備を、Cloud Shell でまとめて行う（docs/cloud-run.md の手順1〜4）。
# 使い方（Google Cloud コンソール右上の Cloud Shell で）：
#   bash setup-cloud-run.sh az-bi-dnt-new DNT_NEW     # 新卒
#   bash setup-cloud-run.sh az-bi-dnt-mid DNT_MID     # 中途
# 何度実行しても大丈夫（できているものは飛ばす）。鍵やパスワードは作らない・表示しない。
# 最後に GitHub に入れる3つの値を表示する。
set -uo pipefail

PROJECT_ID=${1:?プロジェクトID（例：az-bi-dnt-new）を指定してください}
KEY=${2:?GitHub の変数の名前の後ろ（例：DNT_NEW）を指定してください}
REPO=azusuishin/recruit-bi-sample
REGION=asia-northeast1
BUCKET=gs://$PROJECT_ID-private
RUNTIME=bi-runtime@$PROJECT_ID.iam.gserviceaccount.com
DEPLOY=bi-deploy@$PROJECT_ID.iam.gserviceaccount.com

say() { printf '\n\033[1;34m▶ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ※ %s\033[0m\n' "$*"; }
token() { gcloud auth print-access-token; }
api() { curl -sS -H "Authorization: Bearer $(token)" -H "Content-Type: application/json" -H "x-goog-user-project: $PROJECT_ID" "$@"; }

# 1. プロジェクト ------------------------------------------------------------
say "1/8 プロジェクト $PROJECT_ID"
if gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
  echo "  もうあります"
else
  # プロジェクトの表示名に日本語は使えない（英数字・空白・ハイフンなど、30文字まで）
  ORG=$(gcloud organizations list --format='value(ID)' 2>/dev/null | head -1)
  if [ -n "$ORG" ]; then
    gcloud projects create "$PROJECT_ID" --name="Recruit BI $PROJECT_ID" --organization="$ORG" || exit 1
  else
    gcloud projects create "$PROJECT_ID" --name="Recruit BI $PROJECT_ID" || exit 1
  fi
fi
gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')

# 2. 課金（ここだけ森さんが選ぶ） ------------------------------------------------
say "2/8 課金アカウントにつなぐ"
if [ "$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)' 2>/dev/null)" = "True" ]; then
  echo "  もうつながっています"
else
  gcloud billing accounts list --filter=open=true --format='table(name.basename():label=ID,displayName:label=名前)'
  read -r -p "  使う課金アカウントの ID を貼り付けて Enter: " BILLING < /dev/tty
  gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING" || exit 1
fi
BILLING=$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingAccountName.basename())')

# 3. 使う機能 ----------------------------------------------------------------
say "3/8 使う機能を有効にする（1〜2分）"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  iamcredentials.googleapis.com firebase.googleapis.com firebasehosting.googleapis.com storage.googleapis.com \
  identitytoolkit.googleapis.com billingbudgets.googleapis.com cloudresourcemanager.googleapis.com || exit 1

# 予算アラート（月1,000円。50%・90%・100%で知らせる）
if ! gcloud billing budgets list --billing-account="$BILLING" --format='value(displayName)' 2>/dev/null | grep -qx "採用BI $PROJECT_ID"; then
  gcloud billing budgets create --billing-account="$BILLING" --display-name="採用BI $PROJECT_ID" \
    --budget-amount=1000JPY --filter-projects="projects/$PROJECT_ID" \
    --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0 >/dev/null \
    && echo "  予算アラートを作りました" || warn "予算アラートは作れませんでした（課金アカウントの通貨が円でない等）。お支払い › 予算とアラート で作ってください"
fi

# 4. Firebase（ログインと画面の公開先） ------------------------------------------
say "4/8 Firebase を足す"
if api "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID" | grep -q '"projectId"'; then
  echo "  もう足してあります"
else
  api -X POST "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID:addFirebase" -d '{}' >/dev/null
  for _ in $(seq 1 30); do api "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID" | grep -q '"projectId"' && break; sleep 5; done
fi
# ウェブアプリ（画面が使う公開の接続情報。鍵ではない）
APP_ID=$(api "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID/webApps" | python3 -c 'import sys,json; a=json.load(sys.stdin).get("apps",[]); print(a[0]["appId"] if a else "")')
if [ -z "$APP_ID" ]; then
  api -X POST "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID/webApps" -d '{"displayName":"採用BI"}' >/dev/null
  for _ in $(seq 1 30); do
    APP_ID=$(api "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID/webApps" | python3 -c 'import sys,json; a=json.load(sys.stdin).get("apps",[]); print(a[0]["appId"] if a else "")')
    [ -n "$APP_ID" ] && break; sleep 5
  done
fi
API_KEY=$(api "https://firebase.googleapis.com/v1beta1/projects/$PROJECT_ID/webApps/$APP_ID/config" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("apiKey",""))')
# 画面の公開先（https://<プロジェクトID>.web.app）
api -X POST "https://firebasehosting.googleapis.com/v1beta1/projects/$PROJECT_ID/sites?siteId=$PROJECT_ID" -d '{}' >/dev/null 2>&1 || true

# 5. ログインの方法（メール/パスワード）。Google と Microsoft は画面で行う --------------
say "5/8 ログイン（メール/パスワード）を有効にする"
api -X POST "https://identitytoolkit.googleapis.com/v2/projects/$PROJECT_ID/identityPlatform:initializeAuth" -d '{}' >/dev/null 2>&1 || true
api -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT_ID/config?updateMask=signIn.email.enabled,signIn.email.passwordRequired" \
  -d '{"signIn":{"email":{"enabled":true,"passwordRequired":true}}}' >/dev/null || warn "メール/パスワードは Firebase の Authentication で有効にしてください"

# 6. 置き場とアカウント -----------------------------------------------------------
say "6/8 実データの置き場（東京・非公開）と、動かす用・公開用のアカウント"
gcloud storage buckets describe "$BUCKET" >/dev/null 2>&1 || \
  gcloud storage buckets create "$BUCKET" --location "$REGION" --uniform-bucket-level-access --public-access-prevention || exit 1
# 古い版を残す（間違って上書き・削除しても、前の版に戻せる）
gcloud storage buckets update "$BUCKET" --versioning >/dev/null
gcloud iam service-accounts describe "$RUNTIME" >/dev/null 2>&1 || gcloud iam service-accounts create bi-runtime --display-name "採用BI 実行用"
gcloud iam service-accounts describe "$DEPLOY" >/dev/null 2>&1 || gcloud iam service-accounts create bi-deploy --display-name "採用BI 公開用（GitHub）"
sleep 10
q() { "$@" --quiet >/dev/null || warn "失敗：$*"; }
q gcloud storage buckets add-iam-policy-binding "$BUCKET" --member "serviceAccount:$RUNTIME" --role roles/storage.objectUser
q gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$RUNTIME" --role roles/firebaseauth.viewer --condition=None
for r in roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.admin roles/storage.admin \
         roles/firebasehosting.admin roles/serviceusage.serviceUsageConsumer; do
  q gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$DEPLOY" --role "$r" --condition=None
done
q gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --member "serviceAccount:$DEPLOY" --role roles/iam.serviceAccountUser
q gcloud iam service-accounts add-iam-policy-binding "$PROJECT_NUMBER-compute@developer.gserviceaccount.com" --member "serviceAccount:$DEPLOY" --role roles/iam.serviceAccountUser
q gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role roles/run.builder --condition=None

# 7. GitHub とのつなぎ方（このリポジトリの main からだけ公開できる。鍵は作らない） -----------
say "7/8 GitHub とのつなぎ方"
gcloud iam workload-identity-pools describe github --location global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github --location global --display-name "GitHub"
gcloud iam workload-identity-pools providers describe recruit-bi --location global --workload-identity-pool github >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc recruit-bi --location global --workload-identity-pool github \
    --issuer-uri https://token.actions.githubusercontent.com \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'"
q gcloud iam service-accounts add-iam-policy-binding "$DEPLOY" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

# 8. 森さんがあとで行うこと ---------------------------------------------------------
say "8/8 できました。あとは下の3つだけです"
cat <<EOF

【A】GitHub に値を入れる
    https://github.com/$REPO/settings/variables/actions → 「New repository variable」で3つ（Secrets ではなく Variables）

    GCP_WIF_PROVIDER_$KEY = projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/recruit-bi
    GCP_DEPLOY_SA_$KEY    = $DEPLOY
    FIREBASE_API_KEY_$KEY = $API_KEY

【B】Google でのログインを有効にする（画面で2クリック）
    https://console.firebase.google.com/project/$PROJECT_ID/authentication/providers
    →「Google」→ 有効にする → サポートメールを選んで保存
    （ここで「メール/パスワード」も有効になっているか見てください）

【C】Microsoft（Teams）でのログインを使う場合
    1) Microsoft Entra › アプリの登録 ›「採用BI ログイン」› Authentication › Web のリダイレクトURIに追加：
       https://$PROJECT_ID.firebaseapp.com/__/auth/handler
    2) 上の Firebase の画面で「Microsoft」→ 有効にする → アプリケーションIDと鍵（シークレット）を入れて保存
       （鍵はチャットや GitHub に書かない）

EOF
