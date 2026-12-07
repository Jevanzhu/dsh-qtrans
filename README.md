# dsh-qtrans

把 DSH 配置当作**事实**搬到另一台机器：本机读出来，中转站存一份，目标机按自己的客户端、DSH 版本和平台重新生成。不复制 `cordis.patch.yml`，不搬 `node_modules`，不搬密钥。

## 安装

仓库根就是插件包，地址不带 `path:`，也不带提交：

```sh
dsh plugin --profile web add github:Jevanzhu/dsh-qtrans
```

页面里走 插件 → 添加插件，填同一个地址；桌面端只能用页面。装完完全退出 DSH 再启动。不钉提交时插件页没有「更新」按钮，用 `/qtrans update` 升级。

## 搬什么

| 事实 | 键 | 目标机怎么落地 |
|---|---|---|
| 配置条目（模型、API 提供方、插件市场索引源…） | `config:<条目 id>` | 走 `configEditor`，由本机 DSH 校验并写补丁 |
| 插件 | `plugin:<包名>` | 走 `pluginManager`，装记录里的**确切版本**，本平台解析 |
| 指令文件 | `instruction:<文件名>` | 写文本 |
| Agent 预设 | `preset:<路径>` | 写文本 |
| 技能 | `skill:<路径>` | 写文本 |

密钥不进快照：配置里只有环境变量名，值在各自机器的 `.credentials.yaml`。快照不分 profile：desktop 可以填进另一台机器的 web。本机表示不了的事实（条目不存在、名字变了、插件不可寻址）会被记下并跳过，不会反过来要求删掉中转站那条。

## 界面

设置 → 插件 → **DSH 跃迁**：连接信息、远端目录、五组范围；状态卡片列事实条数与逐条差异；按钮是保存、测试连接、刷新、上传、拉取、检查更新、更新插件与「允许覆盖」。界面走 `/api/qtrans/*`，与命令共用 `lib/port.js`。

## 命令

| 命令 | 作用 |
|---|---|
| `/qtrans status` | 本机、中转站与上次同步的差异 |
| `/qtrans push [--force]` | 把本机事实上传 |
| `/qtrans pull [--force]` | 拉取并按本机版本填进来 |
| `/qtrans ping` | 测试 WebDAV 可达性 |
| `/qtrans update [--check]` | 更新由 Git 提交安装的插件 |

设置写在 `~/.dsh-qtrans/settings.json`；上次同步的事实存在同目录的 `base.json`。

## 不猜

三方比：本机、中转站、上次同步。两边都改过且不一样就是冲突，只有 `--force` 覆盖（拉取时含义是按中转站覆盖）。第一次拉取没有基线，不算冲突：按中转站填，本机独有的条目不删；第一次上传仍拒绝覆盖中转站独有的改动。

## 插件更新

本插件从 Git 安装时没有版本发现渠道：`/qtrans update` 读头提交的版本，更高才动。钉了提交的交给 `updateBundle`；只写仓库的按新提交重装，`expected` 让 DSH 在版本不符时撤销。同版本、更低、改名只报告；`--check` 只看不动。进页面自查一次，只碰自己，限流可设 `GITHUB_TOKEN`。

## 测试

`pnpm test` 跑五个套件（事实与三方比较、端到端同步、路由契约、插件更新、跨 profile），`pnpm check` 跑文档门禁。

## 已知限制

- 更新只接受更高的版本号；同版本的新提交只报告。
- 中转站只支持 WebDAV；不做服务端与账号体系。
- 只管理声明了 bundle patch 的插件。
