# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Dory 只读工作台，适用于 Elasticsearch 8 / 9。

浏览索引，查看字段映射和设置，运行 Query DSL 和聚合。填写集群根地址（含 Elastic Cloud HTTPS），支持 Basic 和已编码的 API Key。每页 0–200 条，驱动管理 PIT 和 search_after。不开放脚本和任意 HTTP 请求。

![Elasticsearch Studio](docs/workspace.png)

## 安装

使用支持远程数据源 API v2 的 Dory。在应用中心从本地文件安装 `dist/local` 中对应平台的 `local.*.doryapp`，审核后允许原生驱动。Desktop 用户可直接新建并测试连接。自托管 Web 由平台管理员在“远程数据源”中配置并分配给组织，成员创建连接时选择已授权的数据源。

请在数据库端限制为只读权限，启用 TLS。仅对可信部署开启内网访问。编辑时需要重新填写配置。云端连通性请在目标环境验证。

选择资源后，在相应编辑器中按 Ctrl/Cmd + Enter 运行下面的示例。截图来自样例数据预览。

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## 开发

使用 Node.js 24 和 npm。`vendor/` 固定了配套的预发布版 Dory 依赖。请在目标系统和架构上构建。`npm run preview` 使用样例数据，按 Ctrl+C 退出。`npm run package` 生成未签名的目录草稿。本地安装包使用独立的应用和驱动 ID。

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
