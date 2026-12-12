# AGENTS.md

dsh-qtrans 是 DSH 插件：搬**两条共享配置**与插件清单到另一台机器；目标机用自己的 `configEditor` 与 `pluginManager` 重新生成文件，插件由人勾选手动安装。快照里没有 `cordis.patch.yml` 与锁文件。

## 仓库结构

```
package.json                仓库根即插件包：dsh.bundle、dsh.client、exports
index.mjs                   Host 半边：/qtrans 命令与路由挂载
client.js                   浏览器半边：设置页（plugins.bundle.config）与左栏行（sidebar.panellist）
lib/home.js                 DSH home、profile 与插件自己的目录
lib/scope.js                固定范围：哪两条配置跟着走，哪些键读的时候就丢掉
lib/settings.js · lib/credentials.js · lib/webdav.js  设置、本机凭据与 WebDAV 的最小实现
lib/port.js                 唯一的同步编排点：status / push / pull / install / ping
lib/state.js                读两条配置与插件清单，写快照与 base.json
lib/auto.js                 自动保存：便宜指纹、静默期、退避；只发布不应用
lib/archive.js              中转站存档：写档、列档、按配额剪枝、按名删除
lib/plan.js                 三方比较（本机 / 中转站 / 上次同步）
lib/materialize.js          把两条配置填回去；插件只在显式安装时动手
lib/update.js               本插件自更新（Git 安装，不经过 npm）
lib/routes.js               /api/qtrans/*，每个都转调 port.js
test/*.test.js              自跑测试，退出码就是结论
scripts/harness/            门禁，从 dsh-project-harness 复制而来
.agents/notes/              决策记录与冻结归档
```

## 命令

```sh
pnpm test                                      # 全部测试套件
pnpm check                                     # 文本门禁聚合，秒级
node scripts/harness/run-gates.ts check-all    # 全量：文本门禁 + 测试套件
```

没有安装与构建步骤：插件零依赖，只用 Node 内置模块，React 由宿主提供。

## 约定

- **零依赖**：包本体只用 Node 内置模块与宿主提供的服务；新增第三方包要连安装链路一起改，那是决策不是顺手。
- **包根就是安装单元**：`package.json` 在仓库根，装法是 `dsh plugin add github:Jevanzhu/dsh-qtrans`，不带 `path:` 与提交号。根上**不写 `"type"`**：`lib/` 与 `test/` 是 CommonJS，`index.mjs` 靠扩展名，`scripts/` 自带 `{"type":"module"}`；加上 `"type": "module"` 会让 `require` 全线失效。
- **事实不搬家**：快照只存值，目标机自己生成文件；不传 `cordis.patch.yml`、`node_modules`、`pnpm-lock.yaml`。
- **范围固定**：只有 `llm-pi-ai` 与 `plugin-market` 跟着走；其余条目、`AGENTS.md` 与 `skills/` 由每台机器自己决定。
- **一个编排点**：命令与 HTTP 路由都调 `port.js`；`routes.js` 只做 HTTP 适配，不写第二套同步逻辑。
- **密钥不出机器**：配置只带环境变量名（`apiKeyEnv`），快照里不得出现密钥值；中转站密码只存本机 `credentials.json`。
- **表示不了就记下来**：本机没有或改了名的条目写进 `base.json` 的 `declined` 并跳过，不得要求删除中转站上的那条。
- **两个半边都要重启**：改 Host 面或新增客户端文件后要完全退出 DSH 再启动，刷新不够。

## 门禁

改代码时只做必要的检查，提交前跑覆盖本次改动面的档，只有横跨整个仓库才跑 `check-all`；同一内容状态不重跑已经通过的检查。

```sh
node scripts/harness/run-gates.ts doc-quick   # 秒级：文档与决策记录
node scripts/harness/run-gates.ts check-all   # 全量：文本门禁 + 测试套件
```

CI 跑 `check-all`（[.github/workflows/check.yml](.github/workflows/check.yml)），分支保护要的那个聚合检查名就是 job 名 `check`。`lefthook` 钩子是可选的便利，本仓不装依赖，默认不存在。**门禁失败时不要绕过它**——要么改代码，要么在评审里论证门禁本身错了。改了 manifest 就制造一次违规确认它真的会红，再撤销：「什么都没申报」不等于「查过且干净」。

## 决策记录

有持久决策理由的改动（事实模型、不搬锁文件、跨 profile 对齐、跳过策略、安全规则）在同一个改动里写进 `.agents/notes/提案中|已实施/<class>/`。机械改动与局部 UI 调整豁免。

## 文档

文档层级、字数预算与「不写什么」见 [docs/AGENTS.md](docs/AGENTS.md)。文档链的索引在 [docs/index.md](docs/index.md)，未了结事项在 [docs/活账.md](docs/活账.md)；使用说明住在 [README.md](README.md)。

## 边界

- 不管会话：导出/导入是 DSH 自带功能，本插件不碰。
- 只支持 WebDAV 一种中转站，不做自建服务端，也不做账号体系。
- 自更新只管本插件，且只在它从 Git 安装时；别的插件与 registry 版本交给 DSH 插件页。不保证跨大版本 DSH 之间配置条目的 schema 兼容——搬不过去的事实按跳过规则处理。
- 不是备份工具：会话、附件、API 密钥文件、`storages/`、`logs/` 一律不进快照。

## 本文件的维护

本仓的工作语言在这里声明：**中文**——文档、提交信息与指令文件同一种语言，别处不再重复声明；换语言是一次显式迁移，不是逐文件漂移。**指令面永不配对**：本文件与 `docs/AGENTS.md` 各只有一份；需要双语的知识写进 `docs/` 或 `.agents/notes/`。

只放规则，不放决策。逐条问：「这条改了，需要谁点头？」没人点头、跑了门禁就绿的是规则，留在这里；需要有人被说服的是决策，写进决策记录，这里只留一句指针。

改这份文件：一条一到三行、各自链到它的家；上限在 `scripts/harness/doc-budgets.manifest.json`（`node scripts/harness/verify-doc-budgets.ts --list` 看用量），超限先搬家、再精简，确需空间才提高上限并在同一个改动里给出理由。
