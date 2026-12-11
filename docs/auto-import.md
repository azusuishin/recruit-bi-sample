# かんりくんの自動取り込み

かんりくんの候補者一覧を、毎朝自動で本番のデータ置き場（Cloudflare の KV）に入れる仕組み。
今まで手で行っていた「CSV を出力 → `npm run import:kanrikun` → KV に置く」を、すべて GitHub 上で行う。

## 2つのリポジトリの分担

| リポジトリ | 公開 | 持っているもの |
|---|---|---|
| `azusuishin/recruit-bi-import` | **非公開** | かんりくんの自動操作、毎朝の実行（GitHub Actions）、すべての鍵（GitHub の Secrets） |
| `azusuishin/recruit-bi-sample`（ここ） | 公開 | 変換処理（`api/scripts/import-kanrikun.ts`・`api/scripts/auto-import.ts`）。鍵は持たない |

鍵（かんりくんのパスワード・KV のトークン・シートを読む鍵）は、非公開のリポジトリにだけ置く。
このリポジトリには自動実行の設定を置かない（公開リポジトリの実行記録は誰でも読めるため）。

## 流れ

```
recruit-bi-import（非公開・GitHub Actions・毎朝）
  ① かんりくんにログインし、学生データをダウンロードして CSV にする（Python・Playwright）
  ② このリポジトリの決まった版（コミットID で固定）を取ってきて、
     api/scripts/auto-import.ts --kanrikun-csv <①のCSV> で氏名などを外す
     （目標数・偏差値マスタなどは、鍵があれば入力シートから読む。
      --deviation-file <CSV> のようにファイルで渡すと、入力シートのタブより優先する）
  ③ 人数を確かめて（0人・今の半分未満なら止める）、KV の <会社ID>.json だけを置き換える
```

設定と使い方は、非公開リポジトリの README を見ること。

## このリポジトリの変換処理を変えたとき

非公開リポジトリは、このリポジトリを **コミットID で固定して** 使う（勝手に新しい版で動かないようにするため）。
変換処理を変えたら、非公開リポジトリの `.github/workflows/import.yml` の `RECRUIT_BI_SAMPLE_SHA` を新しいコミットIDに書き換え、
「確認だけ」で一度動かして人数を確かめてから、本番に置く。

## 守っていること（変換処理の側）

- 候補者の中身はログに出さない。出すのはタブ名・行数・人数・データ基準日だけ
- 読んだファイルは実行中の一時フォルダにだけ置き、終わったら消す
- 置き換えるのは `<会社ID>.json` だけ。`clients.json`・`users.json` にはさわらない
- 実データを手元のPCに置かないよう、GitHub Actions の外では動かない
