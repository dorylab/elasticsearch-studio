# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

A read-only Dory workspace for Elasticsearch 8 / 9.

Browse indexes, inspect mappings and settings, and use Query DSL and aggregations. Connect to the cluster root (including Elastic Cloud HTTPS) with Basic or an encoded API key. Use 0–200 hits per page. The driver manages PIT and search_after. Scripts and arbitrary HTTP calls are blocked.

![Elasticsearch Studio](docs/workspace.png)

## Installation

Use a Dory build with remote API v2. In App Center install the matching `local.*.doryapp` from `dist/local` and approve the reviewed native driver. On Desktop, create and test a connection. On self-hosted Web, a platform administrator configures the source under Remote data sources and assigns it to an organization. Members select the assigned source.

Grant read-only access at the database. Use TLS. Opt into private network access only for trusted deployments. Re-enter all settings when editing. Test cloud access in your own environment.

Select a resource and run either example in the corresponding editor with Ctrl/Cmd + Enter. The screenshot shows the sample preview.

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## Development

Node.js 24 and npm. `vendor/` pins Dory packages built from the matching pre-release workspace. Build on the target OS and architecture. `npm run preview` uses fixtures. Stop it with Ctrl+C. `npm run package` prepares an unsigned catalog draft. The local build has its own app and driver IDs.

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
