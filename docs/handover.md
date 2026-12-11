# 引き継ぎ：このBIを編集・運用する人へ

このリポジトリを渡されたら、まずこのページを読んでください。AIに作業を頼むときも、AIはこのページと `AGENTS.md` を読んでから作業します。

## 1. 全体の地図

```
かんりくん（ATS）
   │ 毎朝6時：recruit-bi-import（非公開）の GitHub Actions がダウンロード
   ▼
氏名などを外して JSON にする（このリポジトリの api/scripts/import-kanrikun.ts）
   │
   ▼
Cloudflare KV「recruit-bi-private」 ← 本番のデータ置き場（GitHub には入れない）
   │
   ▼
Cloudflare Worker「recruit-bi」 ← このリポジトリの main を自動で公開
   │ ログイン：Firebase（プロジェクト azu-recruit-bi）
   ▼
https://recruit-bi.azu-rite.workers.dev/（顧客・社内が見る画面）
```

## 2. どこに何があるか・誰が触れるか

| もの | 場所 | 触れる人 | 備考 |
|---|---|---|---|
| プログラム・計算式・文書 | GitHub `azusuishin/recruit-bi-sample`（公開） | `azusuishin` アカウント | 実データ・鍵は入れない |
| 自動取り込みと鍵 | GitHub `azusuishin/recruit-bi-import`（非公開） | `azusuishin` アカウント | かんりくんのID・KVのトークンは Secrets にだけある |
| 本番の公開・データ置き場 | Cloudflare（アカウントID `ed00a5e8a239852f479e8cfe8f927ec6`） | 森（最上位の管理者）、宮木（Workers・KV の管理） | Worker `recruit-bi`、KV `recruit-bi-private` |
| ログイン | Firebase プロジェクト `azu-recruit-bi` | 森 | Google ログインとパスワードログイン。許可ドメインに workers.dev を登録済み |
| 閲覧者・編集者の一覧 | KV の `users.json` | 画面の「ユーザー管理」から編集者が追加・削除 | 自社（azu-rite.co.jp）の Google ログインは自動で自社担当 |
| 入力用スプレッドシート | 「【28卒_株式会社ゼネテック】採用BI 入力シート」 | 共有された人 | 目標数・偏差値・初回エントリー分類・過去承諾学校・大学群の修正 |
| 予算管理・DONUTS様の画面案 | Claude のデザインキャンバス「採用BI 画面モック」 | 森 | 実装はまだ。仕様は `docs/budget.md`・`docs/donuts-mid-data-flow.md` |

## 3. ふだんの変更の進め方

1. `main` から作業用のブランチを作る（例：`genetec-28-xxxx`）
2. 変更する。計算は「表示するときに API で決める」形にする（取り込み直しが要らなくなる）
3. `npm test` と `npm run build` が通ることを確かめる（プルリクエストでも GitHub が自動で確かめる）
4. プルリクエストを作る。本文に「何を変えたか」「本番の見た目・数字がどう変わるか」を書く
5. もう1人が中身を見てから `main` にマージする。マージすると数分で本番に出る
6. 本番の画面で確かめる

してはいけないこと：手元から `wrangler deploy` で本番に出す（`main` と本番がずれる）／実データや CSV をリポジトリ・チャットに入れる／`main` に直接プッシュする

## 4. よくある作業

| やりたいこと | すること |
|---|---|
| 画面の見た目・文言を直す | `web/src/selection/` を直す → 3の手順 |
| 計算式・段階を変える | `api/config/formulas/<会社ID>.json` と `api/src/selection.ts`、`api/test/` を直す。顧客と合意済みであることをプルリクエストに書く |
| 閲覧者を足す・外す | 本番の画面の「ユーザー管理」（編集者だけに出る） |
| 実データを今すぐ入れ替える | recruit-bi-import の「Actions › かんりくん取り込み › Run workflow」（「本番の KV に置く」に印） |
| 取り込みの変換処理を変えた | 変更を `main` に入れたあと、recruit-bi-import の `import.yml` の `RECRUIT_BI_SAMPLE_SHA` を新しいコミットIDにする |
| 会社を足す | `api/config/formulas/<会社ID>.json` を作り、KV の `clients.json` に会社を足し、取り込みを用意する（ATS が違えば取り込み処理も作る） |
| 手元で画面を確かめる | README の「ローカルで動かす」。手元は架空データなので本番と数字が違うのは正常 |

## 5. 決まっていること・まだのこと

- 決まっていること：ゼネテック様28卒の4ページ（採用分析・面接官別・職種別・学生別）とユーザー管理、毎朝の自動取り込み
- まだのこと：予算管理（`docs/budget.md`）、DONUTS様中途（`docs/donuts-mid-data-flow.md`）、計算式の顧客との最終合意、元の Looker Studio との数字の照合
- 古いもの：`sample-a`・`sample-b`（月別の試作画面 `web/src/Dashboard.tsx`）は最初の試作。ゼネテック様の画面とは別物
