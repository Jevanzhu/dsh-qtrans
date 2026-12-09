# dsh-qtrans

[![check](https://github.com/Jevanzhu/dsh-qtrans/actions/workflows/check.yml/badge.svg)](https://github.com/Jevanzhu/dsh-qtrans/actions/workflows/check.yml) [![node](https://img.shields.io/badge/node-%E2%89%A524-informational)](https://nodejs.org/) [![license](https://img.shields.io/badge/license-MIT-informational)](LICENSE)

把 DSH 的配置当作**事实**搬到另一台机器：本机读出来，中转站（WebDAV）只存值，目标机用自己的 `configEditor` 与 `pluginManager` 重新生成。

## 快速开始

```sh
dsh plugin --profile web add github:Jevanzhu/dsh-qtrans
```

装完完全退出 DSH 再启动；桌面端走 插件 → 添加插件，填同一地址。

打开左栏 **跃迁** 填 WebDAV 地址与密码，保存后点「测试连接」。另一台照做，然后本机「上传」、另一台「拉取」。

## 搬什么

| 事实 | 键 | 目标机怎么落地 |
|---|---|---|
| 配置条目 | `config:<条目 id>` | 走 `configEditor`，由本机 DSH 校验后写进 profile 补丁 |
| 插件 | `plugin:<包名>` | 走 `pluginManager`，装记录里的**确切版本**，平台自己解析 |
| 文件事实 | `AGENTS.md`、`skills/<路径>` | 写文本 |

配置条目按来源分流：官方与实验性插件的设置跟着走（自定义提供商的 `providers`、插件市场的 `indexes` 都在其中），第三方插件（如 `dsh-context`）的设置暂不同步——那答的是「那个插件在这台怎么配」，目标机可能没装它。

留在家的是答「这台机器是什么」的几条：默认模型、两条引导状态、会话日志上传、预设选择、权限预设、关掉的官方路由；清单在 [lib/settings.js](lib/settings.js)，设置页可逐条改动。

快照不分 profile：desktop 的能填进另一台的 web。本机表示不了的事实（条目不存在、改名、不可寻址）记下并跳过，不会要求删掉中转站那条。

## 不搬什么

- 锁文件、`cordis.patch.yml`、`node_modules/`：目标机按自己的版本与平台生成。
- 会话、附件、`storages/`、`logs/`、`backups/`：搬家工具，不是备份工具。
- 密钥值：配置只带环境变量名，中转站密码只在本机 `credentials.json`（0600）。
- `link:` 与 `file:` 装的插件：那个路径只有本机有。

文件事实按原文落地，中转站上的内容等同于可执行输入——拉取前先看清它来自哪台机器。

## 冲突怎么判

三方比较：本机、中转站、上次同步。插件钉确切版本时版本高的直接赢，不算分歧；其余分歧逐条挂起：这一条不落地，两边各自保留，别的照常同步，`--force` 才是一边盖掉另一边。

上传会盖掉没见过的改动时整体拒绝；拉取不会，只取中转站动过的那几条，本机改过的留着等你上传。第一次拉取按中转站填，本机独有的不删。

## 界面

左栏 **跃迁** 是一页五块：

| 块 | 内容 |
|---|---|
| 状态 | 三个数与差异明细 |
| 连接 | 地址、账号、密码；填好即收起 |
| 同步 | 范围、逐条开关、保留档数、存档、上传 / 拉取 / 允许覆盖 |
| 自动保存 | 开关与六个窗口 |
| 插件更新 | 检查与更新本插件 |

插件页该 bundle 详情里是同一面板。逐条开关只列可能跟着走的条目，一个词管一组：`ui-chat`、`ui-theme`、`ui-settings` 都在「界面」下。

## 命令

| 命令 | 作用 |
|---|---|
| `/qtrans status` | 本机、中转站与上次同步的差异 |
| `/qtrans push [--force]` | 上传本机事实，顺手留档 |
| `/qtrans pull [--force]` | 拉取并按本机版本填进来 |
| `/qtrans archives` | 列出中转站存档 |
| `/qtrans restore <存档名>` | 回到某个存档，恢复前也留档 |
| `/qtrans delete <存档名>` | 删掉一个存档 |
| `/qtrans ping` | 测试 WebDAV 可达性 |
| `/qtrans update [--check]` | 从 Git 安装时更新本插件 |

设置写在 `~/.dsh/qtrans/settings.json`，密码在同目录 `credentials.json`，上次同步的事实在 `base.json`。

## 存档

每次上传成功，快照再往 `<远端目录>/archive/` 写一份，名字是 `时间__设备__profile__种类.json`。选一个旧档再拉取就是回到那一刻：先存 `pre-restore` 档，基准换成该档，档里没有的文件删掉，配置与插件条目留着并报出来。

保留量两档：每个 设备·profile 留几份（默认 5）、总共留几份（默认 30），都设成 0 就是不留档。旧档也能删，只认自己写过的档名。

## 自动保存

默认关闭。打开后：每 5 分钟 stat 一次本机（配置条目、插件、`AGENTS.md`、`skills/`），改完静默 10 分钟上传；每天一次完整比对兜底，失败按 10 分钟退避到 1 小时。它只发布不应用，拉取永远由你手动点。

## 插件更新

从 Git 安装时没有版本发现渠道：页头显示当前版本，`/qtrans update` 读头提交的版本，更高才动；只写仓库的按新提交重装，同版本、更低、改名只报告，`--check` 只看不动。

## 开发

```sh
pnpm test        # 五个测试套件
pnpm check       # 文本门禁
pnpm check:all   # 文本门禁 + 测试套件
```

插件零依赖，只用 Node 内置模块，React 由宿主提供；没有安装与构建步骤。

## 已知限制

- 更新只接受更高的版本号；同版本的新提交只报告。
- 版本裁决只认精确的 registry 版本；git 安装与两个预发布之间仍挂起等人工决定。
- 中转站只支持 WebDAV，且要支持 PROPFIND——没有它就列不出存档、剪不了枝。
- 只管理声明了 bundle patch 的插件。
- 只搬「设了什么」：`disabled` 不是事实，被禁用的路由不会跟着走；一条事实按整条落地，不能只挑子键。
