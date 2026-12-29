# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Dory 只读工作台，适用于 Elasticsearch 8 / 9。

浏览索引，查看字段映射和设置，运行 Query DSL 和聚合。填写集群根地址（含 Elastic Cloud HTTPS），支持 Basic 和已编码的 API Key。每页 0–200 条，驱动管理 PIT 和 search_after。不开放脚本和任意 HTTP 请求。

![Elasticsearch Studio](docs/workspace.png)

## 使用流程

- 文档、字段映射和响应支持 `react-json-tree` 树形浏览。切换到 Dory 的 Monaco 只读 JSON 视图，可以折叠节点并按 Ctrl/Cmd + F 查找。Query DSL 复用同一编辑器，支持语法检查、字段与操作符补全，按 Ctrl/Cmd + Enter 运行。
- 在「探索」选择 `logs-production`，按 `service` 拆分时间图，拖选峰值，再点击字段查看高频值和缺失数。单击单元格可包含或排除值，打开详情可以按调用链或前后一分钟查找事件。无时间字段时直接浏览和筛选文档。
- 在 `products` 的「搜索实验室」调整 `title` 和 `description` 的权重，比较同一 PIT 快照的前 20 条命中。点击名次，使用当前数据解释单索引文档评分。分词测试需要相应权限。
- 在「聚合」中选择分组和指标，点击桶可在新标签查看文档。「在 DSL 中打开」会创建独立草稿，保留原来的筛选。手动执行「性能分析」查看各分片耗时，分析会带来额外开销。
- 标签和历史记录保留在会话中。命名视图与收藏保存在 Dory 的个人连接存储中，共用 64 KiB 容量，请勿写入密钥。宿主按权限提供当前页或聚合结果的 CSV、JSON 和 JSONL 导出。

集群健康、节点、分片和元数据依赖相应的读取权限。预览基于合成数据模拟主要操作，不等同于完整的 Elasticsearch 评分和 DSL 引擎。游标分页时保留最近八页用于回看。

## 安装

使用支持远程数据源 API v2 的 Dory。在应用中心从本地文件安装 `dist/local` 中对应平台的 `local.*.doryapp`，审核后允许原生驱动。Desktop 用户可直接新建并测试连接。自托管 Web 由平台管理员在“远程数据源”中配置并分配给组织，成员创建连接时选择已授权的数据源。

此驱动需要支持通用记录读写协议的宿主。插件界面和预览仍然只读。Work 获得宿主批准且数据库账号有相应权限后，可以按 ID 新增、更新或删除单条文档。请仅授权需要写入的具体索引。新增必须使用新 ID。更新和删除前先用 `query` 读取文档并传入返回的 `version`。如文档已变更，重新核对后再申请写入。

仅浏览时请在数据库端限制为只读权限，启用 TLS。仅对可信部署开启内网访问。编辑时需要重新填写配置。云端连通性请在目标环境验证。

选择资源后，在相应编辑器中按 Ctrl/Cmd + Enter 运行下面的示例。截图来自样例数据预览。

### Work · Chart · Report · Knowledge

Work 使用 `searchTable` 读取排名命中，使用 `aggregateTable` 读取指标或一组带指标的聚合桶。两者均接收 `{index, body}`。明确要求前 K 项时，工具与驱动参数的 `topK` 应相同。遗漏分组、计数不确定或近似基数均标记为部分结果。Knowledge 通过 `describeMetadata` 读取索引字段，别名或多索引映射按部分覆盖处理。

需要 Dory 0.45.0 或更高版本。跨页读取时 Work 会重新核对查询和内容版本。对可重跑的结果手动刷新会生成新快照。

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## 开发

`driver/src` 中的 `defineDriver` 从 `dory.manifest.json` 读取能力声明，统一管理连接生命周期和请求校验。驱动负责数据库操作，Work 审批与回读验证由宿主处理。

使用 Node.js 24 和 npm。`vendor/` 固定 App Kit 和驱动协议为 1.2.0。Studio 保留了支持 Monaco 编辑器和侧栏导航的 1.0.0 界面库与浏览器 SDK，通过 npm overrides 共用 1.2.0 协议。请在目标系统和架构上构建。`npm run preview` 使用样例数据，按 Ctrl+C 退出。`npm run package` 生成未签名的目录草稿。本地安装包使用独立的应用和驱动 ID。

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
