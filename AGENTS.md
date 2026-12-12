# このリポジトリで作業するAIへの指示（Codex・Claude共通）

採用コンサル会社が顧客企業に提供する採用BIのサンプル。作業の前に `docs/handover.md`（全体の地図・進め方）と README.md を読むこと。

## 必ず守ること

- 画面（`web/`）に数字やデータファイルを埋め込まない。数字は必ず `/api/metrics/<指標名>` から受け取る
- どの会社のデータを返すかは、APIがログインの証明（`clientId`・`role`）で決める。クエリやURLの会社指定を信用しない（自社担当 `admin` を除く）
- 新しい指標を足すときは、`api/src/metrics.ts` の関数、`api/config/permissions.json` の許可、画面の部品、`api/test/` のテストを同じ変更で直す
- 計算式は `docs/kpi-rules.md` の基本ルールに従う。ルールから外れる計算式は、合意済みであることをプルリクエストに書く
- 実データ、氏名・連絡先・メールアドレスなどの個人情報、接続用パスワードや鍵をコミットしない
- 変更後は `npm test` と `npm run build` が通ることを確認する

## 本番の公開とデータ（作業の前に必ず読むこと）

- 本番 https://recruit-bi.azu-rite.workers.dev/ は、GitHub の `main` に変更が入ると Cloudflare Workers Builds が自動で作り直して公開する。Cloudflare の設定は会社のアカウント（ID `ed00a5e8…`、メンバーは docs/handover.md）にある
- 公開のために `wrangler login`・`wrangler deploy` を実行しない（Cloudflare の権限がある人でも。`main` と本番がずれるため）。個人の Cloudflare アカウントで公開しない
- Firebase の接続情報は Cloudflare のビルドのコマンドで渡している。公開のために `web/.env` を作る必要はない（手元の確認用に作るのはよいが、コミットしない）
- `main` に入れると数分で顧客にも見える。作業はブランチで行い、プルリクエストを作り、作った人以外が中身を見てから `main` に入れる。`main` に直接プッシュしない
- 本番の実データは Cloudflare の KV（`recruit-bi-private`）にある：`clients.json`・`<会社ID>.json`・`users.json`。入れ替えは非公開リポジトリ `azusuishin/recruit-bi-import` の自動取り込み（毎朝6時）で行う。手で KV を書き換えない。実データ・CSV を手元やチャットにコピーしない
- 手元（localhost）は架空のサンプルデータで動く。本番と数字が違うのは正常
- 計算は、できるだけ「表示するときに API で決める」形にする（取り込み時に決めると、変えるたびに実データの取り込み直しが要るため）
- コミットの作成者は作業した本人にする（`git config` はこのリポジトリの中だけで設定し、`--global` は使わない）

- 取り込みの変換処理（`api/scripts/import-kanrikun.ts`・`auto-import.ts`）を変えたら、recruit-bi-import の `RECRUIT_BI_SAMPLE_SHA` を更新する必要があることをプルリクエストに書く

## 文章

- 画面の文言とドキュメントは日本語。専門用語はできるだけ平易に言い換える
