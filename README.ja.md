# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Dory の読み取り専用ワークスペース。対象バージョンは Elasticsearch 8 / 9。

インデックス、マッピング、設定を確認し、Query DSL と集計を実行できます。Elastic Cloud を含むクラスタのルート URL と Basic 認証またはエンコード済み API キーを指定します。各ページは 0〜200 件です。PIT と search_after はドライバーが管理します。スクリプトと任意の HTTP 呼び出しは使えません。

![Elasticsearch Studio](docs/workspace.png)

## インストール

リモート API v2 対応の Dory で、App Center から対象環境の `dist/local` 内の `local.*.doryapp` を選び、ドライバーを確認して許可します。Desktop では接続を作成してテストします。セルフホスト Web では管理者がリモートデータソースを組織に割り当て、メンバーが選択します。

データベースで読み取り専用権限と TLS を設定します。信頼できる環境でのみ内部ネットワークを許可します。編集時は設定の再入力が必要です。クラウド接続は利用環境で確認してください。

対象を選び、対応するエディターで Ctrl/Cmd + Enter を押すと実行できます。画像はサンプルです。

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## 開発

Node.js 24 と npm を使用します。`vendor/` は対応する先行版の Dory 依存関係です。対象環境でビルドします。`npm run preview` はサンプルを使います。Ctrl+C で終了します。`npm run package` は未署名のカタログ案を作ります。ローカル版は別のアプリ ID とドライバー ID を使います。

```sh
npm ci
npm ci --prefix driver --ignore-scripts
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check
npx playwright install chromium
npm run test:e2e
npm run build
npm run package:local
```
