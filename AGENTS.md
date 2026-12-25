# このリポジトリで作業するAIへの指示（Codex・Claude共通）

採用コンサル会社が顧客企業に提供する採用BIのサンプル。構成と守りの仕組みは README.md を読むこと。

## 必ず守ること

- 画面（`web/`）に数字やデータファイルを埋め込まない。数字は必ず `/api/metrics/<指標名>` から受け取る
- どの会社のデータを返すかは、APIがログインの証明（`clientId`・`role`）で決める。クエリやURLの会社指定を信用しない（自社担当 `admin` を除く）
- 新しい指標を足すときは、`api/src/metrics.ts` の関数、`api/config/permissions.json` の許可、画面の部品、`api/test/` のテストを同じ変更で直す
- 計算式は `docs/kpi-rules.md` の基本ルールに従う。ルールから外れる計算式は、合意済みであることをプルリクエストに書く
- 実データ、氏名・連絡先・メールアドレスなどの個人情報、接続用パスワードや鍵をコミットしない
- 変更後は `npm test` と `npm run build` が通ることを確認する
- GitHub のアカウントは何人かで共用している。作業の前に最新の `main` を取り込み、開いているプルリクエストとぶつからないか確かめる。会社ごとの変更は会社ごとの場所に置き、1つのプルリクエストで「共通の土台」と「会社ごとの変更」を混ぜない（README.md「何人か・何か所かで同時に作業するときの決まり」）
- 画面から保存するものは `api/src/versioned.ts` の入れ物（版の番号つき）で読み書きする。置き場のファイルを丸ごと読んで書き戻すだけの保存は作らない

## 本番の公開とデータ（作業の前に必ず読むこと）

- 本番 https://recruit-bi.azu-rite.workers.dev/ は、GitHub の `main` に変更が入ると Cloudflare Workers Builds が自動で作り直して公開する。Cloudflare の設定は森さんの会社アカウント（azu-rite）にある
- 公開のために `wrangler login`・`wrangler deploy` を実行しない。個人の Cloudflare アカウントで公開しない。Cloudflare への招待も頼まない
- Firebase の接続情報は Cloudflare のビルドのコマンドで渡している。公開のために `web/.env` を作る必要はない（手元の確認用に作るのはよいが、コミットしない）
- `main` に入れると数分で顧客にも見える。作業はブランチで行い、プルリクエストを作って森さんの確認を受けてから `main` に入れる。自分でマージしない
- 本番の実データは Cloudflare の KV（`recruit-bi-private`）にある：`clients.json`・`<会社ID>.json`・`users.json`・`settings-<会社ID>.json`（画面から保存する目標・予算・選考フローの数え方）。取り込み（`npm run import:kanrikun`）と KV の入れ替えは森さん側で行う。実データ・CSV を手元やチャットにコピーしない
- DONUTS様は Cloud Run 版（https://az-bi-dnt.web.app 、プロジェクト `az-bi-dnt`、置き場は Cloud Storage `az-bi-dnt-private`）。`main` に入ると `.github/workflows/deploy-cloud-run.yml` が公開する。`gcloud run deploy`・`firebase deploy` を手で実行しない。手順は docs/cloud-run.md
- 手元（localhost）は架空のサンプルデータで動く。本番と数字が違うのは正常
- 計算は、できるだけ「表示するときに API で決める」形にする（取り込み時に決めると、変えるたびに実データの取り込み直しが要るため）
- コミットの作成者は作業した本人にする（`git config` はこのリポジトリの中だけで設定し、`--global` は使わない）

## 文章

- 画面の文言とドキュメントは日本語。専門用語はできるだけ平易に言い換える
