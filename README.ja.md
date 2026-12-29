# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Dory の読み取り専用ワークスペース。対象バージョンは Elasticsearch 8 / 9。

インデックス、マッピング、設定を確認し、Query DSL と集計を実行できます。Elastic Cloud を含むクラスタのルート URL と Basic 認証またはエンコード済み API キーを指定します。各ページは 0〜200 件です。PIT と search_after はドライバーが管理します。スクリプトと任意の HTTP 呼び出しは使えません。

![Elasticsearch Studio](docs/workspace.png)

## 使い方

- 文書、マッピング、応答は `react-json-tree` で展開できます。Dory の Monaco で読み取り専用の JSON を表示し、折りたたみや Ctrl/Cmd + F での検索ができます。Query DSL では同じエディターで構文チェックとフィールドや演算子の補完が使え、Ctrl/Cmd + Enter で実行できます。
- 「探索」で `logs-production` を開き、`service` ごとに時系列グラフを分割します。ピークをドラッグし、フィールドを選ぶと上位の値や欠損数を確認できます。セルから絞り込み、詳細から同じトレースや前後 1 分間のイベントを表示できます。時間フィールドがない場合は直接検索できます。
- `products` の検索ラボで `title` と `description` の重みを変更し、同じ PIT の上位 20 件を比較します。単一インデックスでは順位を選んで現在のスコアを確認できます。テキスト分析には対応する権限が必要です。
- 集計のグループを選ぶと該当文書が開きます。「DSL で開く」で元の条件を残したまま別タブに複製します。手動のプロファイルは追加負荷を伴い、シャード別に処理時間を表示します。
- タブと履歴はセッション内のみです。保存したビューとお気に入りは接続別の個人領域を共有します（64 KiB）。秘密情報は保存しないでください。現在のページまたは集計結果は、ホストの権限に応じて CSV、JSON、JSONL に出力できます。

クラスタ、ノード、シャード、メタデータの参照には対応する権限が必要です。プレビューは合成データによる一部の処理の再現です。直近 8 ページまで戻れます。

## インストール

リモート API v2 対応の Dory で、App Center から対象環境の `dist/local` 内の `local.*.doryapp` を選び、ドライバーを確認して許可します。Desktop では接続を作成してテストします。セルフホスト Web では管理者がリモートデータソースを組織に割り当て、メンバーが選択します。

標準のレコード操作に対応したホストが必要です。画面とプレビューは引き続き読み取り専用です。ホストの承認とデータベース権限がある場合、Work は ID を指定して文書を 1 件ずつ追加、更新、削除できます。書き込み権限は必要な個別のインデックスに限定してください。追加には新しい ID を使います。更新と削除には `query` で読み取った `version` を渡します。変更があった場合は文書を確認してから再度書き込みを申請してください。

閲覧のみの場合はデータベースで読み取り専用権限と TLS を設定します。信頼できる環境でのみ内部ネットワークを許可します。編集時は設定の再入力が必要です。クラウド接続は利用環境で確認してください。

対象を選び、対応するエディターで Ctrl/Cmd + Enter を押すと実行できます。画像はサンプルです。

### Work · Chart · Report · Knowledge

Work では `searchTable` で検索順位付きの結果を取得し、`aggregateTable` で指標または指標付きのバケット群を取得します。どちらも `{index, body}` を受け取ります。上位 K 件の場合はツールとドライバーに同一の `topK` を指定します。バケットの省略、件数の誤差、近似カーディナリティは部分結果として扱います。Knowledge は `describeMetadata` でフィールドを取得します。エイリアスや複数インデックスのマッピングは部分情報です。

Dory 0.45.0 以降が必要です。Work は各ページのクエリと内容のバージョンを検証します。再実行可能な結果を手動で更新すると新しいスナップショットが作成されます。

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## 開発

`driver/src` の `defineDriver` は `dory.manifest.json` から機能の宣言を読み込み、接続の管理とリクエストの検証を行います。ドライバーにはデータベース操作を実装し、Work での承認と再読み込みによる検証はホストに任せます。

Node.js 24 と npm を使用します。`vendor/` で App Kit とドライバープロトコルを 1.2.0 に固定しています。Monaco エディターとサイドバーナビゲーションに対応するため、UI とブラウザー SDK は 1.0.0 を維持し、npm overrides でプロトコルを 1.2.0 に統一します。対象環境でビルドします。`npm run preview` はサンプルを使います。Ctrl+C で終了します。`npm run package` は未署名のカタログ案を作ります。ローカル版は別のアプリ ID とドライバー ID を使います。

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
