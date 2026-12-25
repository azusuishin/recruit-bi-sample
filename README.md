# 採用BI サンプル（recruit-bi-sample）

選考の歩留まり・母集団形成を顧客企業ごとに見せる採用BIの、実際の技術で動くサンプルです。
数字はすべて架空です。実データは絶対にこのリポジトリに入れないでください。

## 最初に読むこと（本番の公開とデータ）

| 知りたいこと | 答え |
| --- | --- |
| 本番のURL | https://recruit-bi.azu-rite.workers.dev/ （社内・顧客向け） |
| 本番に出すには | `main` に入れるだけ。Cloudflare Workers Builds が自動で作り直して公開する |
| 手で `wrangler deploy` する？ | しない。個人の Cloudflare アカウントでの公開や、Cloudflare への招待も不要 |
| `web/.env` は要る？ | 公開には不要（接続情報は Cloudflare のビルドのコマンドで渡している）。手元の確認用に作る場合もコミットしない |
| `main` に入れてよい人 | 森さん（編集者）。ほかの人はブランチで作業し、プルリクエストで確認を頼む |
| 本番の実データはどこ？ | Cloudflare の KV（`recruit-bi-private`）の `clients.json`・`<会社ID>.json`・`users.json`・`settings-<会社ID>.json`（画面から保存した目標・予算・選考フローの数え方）。GitHub には入れない |
| 実データの入れ替え（取り込み直し） | 森さん側で行う。元のCSVもそこにある |
| 手元（localhost）の数字が本番と違う | 正常。手元は架空のサンプルデータで動く |
| BIの型と機能の範囲 | ATSデータだけの基本の型に、会社ごとに「＋KPI比較 → ＋予算管理」とオプション（偏差値）を足す。`api/src/features.ts`、初めの値は `clients.json` の `features`、画面の「機能」から変更（自社担当・編集者）。説明は [docs/donuts-mid.md](docs/donuts-mid.md) の0章 |
| 会社ごとのURL（Cloud Run 版） | DONUTS様は https://az-bi-dnt.web.app （準備中）。会社ごとに Google Cloud のプロジェクト・URL・置き場を分ける。ゼネテック様は Cloudflare 版のまま。手順は [docs/cloud-run.md](docs/cloud-run.md) |
| 会社ごとの説明 | [docs/genetec-28.md](docs/genetec-28.md)（ゼネテック様28卒）、[docs/donuts-mid.md](docs/donuts-mid.md)（DONUTS様 中途） |


| 部分 | 技術 | ローカル | いまの本番（無料版） | 将来の本番 |
| --- | --- | --- | --- | --- |
| 画面 | React＋ECharts（`web/`） | Vite（http://localhost:5173） | Cloudflare Workers（`worker/`） | Firebase Hosting |
| API | `api/src/core.ts`（共通） | Express（http://localhost:8080） | Cloudflare Workers（`worker/`） | Cloud Run |
| ログイン | Firebase Authentication（Google・Microsoft・IDとパスワード） | Firebaseエミュレーター | Firebase Authentication | 同左 |
| データ | 氏名なしの取り込み済みJSON | 架空データ（`api/data/sample/`） | Cloudflare KV | BigQuery＋Dataform |

## 守りの仕組み（ここを崩さないこと）

1. 画面のファイルには数字を入れない。数字は `/api/metrics/<指標名>` からグラフ1つ分ずつ受け取る
2. どの会社の数字を返すかは、ログインの証明（会社IDと権限）でサーバーが決める。ブラウザからの指定は信用しない
3. 権限ごとに見られる指標と費用の表示を `api/config/permissions.json` で決める
4. 短時間の大量アクセスは止め、誰が何を見たかを記録する
5. 少人数の区分は数字を伏せる
6. `api/test/permissions.test.ts` が通らない変更は公開しない

## ローカルで動かす（Google Cloudのアカウント不要）

必要なもの：Node.js 22、Java 11以上（Firebaseエミュレーター用）

```bash
npm install
npm run emulators     # ターミナル1：ログインの模擬環境（http://127.0.0.1:4000 で管理画面）
npm run seed          # ターミナル2：試し用のIDを作る（最初の1回）
npm run dev           # ターミナル2：APIと画面を起動
```

http://localhost:5173 を開き、試し用のIDでログインします（パスワードはすべて `password123`）。

| ID | 会社 | 権限 | 確かめられること |
| --- | --- | --- | --- |
| tanaka@sample-a.test | A社 | 採用担当 | 媒体の費用・採用単価が見えない |
| sato@sample-a.test | A社 | 上長 | 費用・採用単価まで見える |
| suzuki@sample-b.test | B社 | 上長 | B社の選考段階（適性検査あり）だけが見える。少人数の媒体は伏せられる |
| admin@our-company.test | 自社 | 自社担当 | 会社を切り替えて見られる（新卒と中途は右下で切り替え） |
| hr@donuts.test | DONUTS様（架空） | 上長 | 中途採用の画面。目標・予算（ダミー）まで見える |
| staff@donuts.test | DONUTS様（架空） | 採用担当 | 予算と担当者別のタブが出ない |

テスト：`npm test`

## 開発の手順

詳しくは [docs/dev-steps.md](docs/dev-steps.md)。

1. 手元で動かす（いまここ）
2. Google Cloudに開発用の環境を作り、Cloud RunとFirebase Hostingに公開する
3. BigQueryを入れて、テスト案件の実データ（氏名・連絡先を外したもの）につなぐ
4. GitHub Actionsで、テストに合格したものだけを自動で公開する
5. 確認会で合意をもらい、顧客に公開する

## 何人か・何か所かで同時に作業するときの決まり

GitHub のアカウント（azusuishin）は何人かで使っています。同じ名前でも同じ人とは限りません。編集が消えないように、次の決まりで作業します。

| 場所 | 決まり |
| --- | --- |
| コードの置き場所 | 会社ごとに変える部分（個社カスタマイズ）は、会社ごとの場所に置く：計算式・初めの設定は `api/config/formulas/<会社ID>.json`、画面の会社ごとの部品は `web/src/clients/<会社ID>/`、説明は `docs/<会社ID>.md`。共通の土台（`api/src/core.ts`・`selection.ts`・`midcareer.ts` など）は、どの会社にも効く変更だけにする |
| プルリクエスト | 1つのプルリクエストでは「共通の土台」か「1つの会社」の片方だけを直す。両方にまたがるときは、共通の部分を先に別のプルリクエストにする |
| ブランチ | 名前は `<会社の略称>/<内容>`（例：`dnt-mid/leadtime`）か `base/<内容>`（共通）。会社IDそのもの（`donuts-mid` など）は、同じ名前の古いブランチがあると作れないため使わない。数日で `main` に入れる。作業中は毎日 `main` を取り込む。プルリクエストを3段以上積み重ねない |
| 作業を始める前 | 最新の `main` を取り込み、開いているプルリクエストが同じファイルを触っていないか確かめる |
| 画面からの保存（設定・閲覧者） | 版の番号を確かめてから書く（`api/src/versioned.ts`）。2人が同時に別の部分を保存しても両方残る。同じ部分を同時に直したときは、後の人に「ほかの人が先に保存しました」と出て、上書きしない |
| 取り込み | 取り込みが書くのは候補者のファイル（`<会社ID>.json`・`<会社ID>-fy<年度>.json`）だけ。画面から保存した設定（`settings-<会社ID>.json`）は書き換えない |

- Cloudflare 版（ゼネテック様）の KV には「版が同じなら書く」しくみが無いため、ほぼ同時（1秒以内）の保存はすり抜けることがあります。Cloud Run 版（DONUTS様など）は Cloud Storage が確かめるので確実です

## 会社ごとのタブのアイコン（favicon）

- 画像は `web/public/favicons/<会社ID>.png`（正方形・背景は透明、64×64）
- どのURLがどの会社かは `web/src/favicon.ts` の `SITE_CLIENT` に書く（会社ごとのURLを足したら1行足す）。画像を足したら `HAS_ICON` にも会社IDを足す
- 一覧にないURL（手元など）では、1社だけを見る人がログインしたときに、その会社のアイコンを出す

## 設計書

- [docs/genetec-28.md](docs/genetec-28.md)：ゼネテック様 28卒の全体像
- [docs/budget.md](docs/budget.md)：予算管理（設計・要件・仕様）
- [docs/donuts-mid.md](docs/donuts-mid.md)：DONUTS様 中途採用（機能解放の3段階、ジョブカンの取り込み）

## 計算式のルール

[docs/kpi-rules.md](docs/kpi-rules.md)。計算式を変えるときは、先に合意シートで顧客と合意してから直します。
