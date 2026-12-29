# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

A read-only Dory workspace for Elasticsearch 8 / 9.

Browse indexes, inspect mappings and settings, and use Query DSL and aggregations. Connect to the cluster root (including Elastic Cloud HTTPS) with Basic or an encoded API key. Use 0–200 hits per page. The driver manages PIT and search_after. Scripts and arbitrary HTTP calls are blocked.

![Elasticsearch Studio](docs/workspace.png)

## Workflows

- Inspect documents, mappings and responses in `react-json-tree` or use Dory’s read-only Monaco JSON viewer for folding and search (Ctrl/Cmd + F). Query DSL uses the same editor with syntax checks, field and operator suggestions, and Ctrl/Cmd + Enter to run.
- In Discover, select `logs-production`, split the timeline by `service`, drag across a peak, and select a field to inspect frequent or missing values. Choose a cell to include or exclude a value. Open a document to follow a trace or inspect a two-minute window. Without a time field, browse and filter directly.
- Open Search Lab on `products`. Adjust the weights for `title` and `description` and compare the first 20 hits on a shared point-in-time snapshot. Select a rank to explain a document against the current query. Explanations are available on individual indices. Text analysis depends on the granted privileges.
- Build an aggregation, then select a bucket to open matching documents. Use **Open in DSL** to fork a visual query without losing its filters. Run Profile explicitly to inspect timing by shard. This replays the query with extra overhead.
- Tabs and history last for the session. Save named queries and favorites in Dory's personal connection storage (64 KiB total). Keep secrets out of queries. The host controls export of the current page or aggregations to CSV, JSON and JSONL.

Cluster health, nodes, shards and index metadata require compatible read permissions. Preview simulates supported interactions using synthetic data. It does not reproduce the Elasticsearch scorer or the complete DSL. The last eight pages remain available while browsing a live cursor.

## Installation

Use a Dory build with remote API v2. In App Center install the matching `local.*.doryapp` from `dist/local` and approve the reviewed native driver. On Desktop, create and test a connection. On self-hosted Web, a platform administrator configures the source under Remote data sources and assigns it to an organization. Members select the assigned source.

This driver requires a host with standard record operations. The workspace and preview remain read-only. Work can insert, update or delete one document by ID with host approval and a database account authorized for the target. Restrict writes to the required concrete index. Inserts require a new ID. For updates and deletes, first call `query` and pass its `version`. If the document changed, inspect it again before requesting another write.

For browsing, grant read-only access at the database. Use TLS. Opt into private network access only for trusted deployments. Re-enter all settings when editing. Test cloud access in your own environment.

Select a resource and run either example in the corresponding editor with Ctrl/Cmd + Enter. The screenshot shows the sample preview.

### Work · Chart · Report · Knowledge

Work uses `searchTable` for ranked hits and `aggregateTable` for metrics or one bucket group with named metrics. Both take `{index, body}`. For an explicit top K, set the same `topK` in the tool and driver arguments. Omitted buckets, count uncertainty and approximate cardinalities yield partial results. Knowledge uses `describeMetadata` with the index name. Alias and multi-index mappings have partial coverage.

Requires Dory 0.45.0 or later. For stable tables, Work rechecks the query and content version across pages. A manual refresh on an eligible read creates a new snapshot.

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## Development

In `driver/src`, `defineDriver` reads capabilities from `dory.manifest.json` and manages the connection lifecycle and request validation. Implement database operations in the driver. Dory handles Work approvals and verification.

Node.js 24 and npm. `vendor/` pins App Kit and the driver protocol at 1.2.0. Studio retains its 1.0.0 UI and browser SDK for the Monaco editor and sidebar navigation. The npm override makes both SDKs share the same protocol. Build on the target OS and architecture. `npm run preview` uses fixtures. Stop it with Ctrl+C. `npm run package` prepares an unsigned catalog draft. The local build has its own app and driver IDs.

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
