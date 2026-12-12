window.__ModuleLoader__.load({
  id: "dsh-qtrans",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;

    const NS = "qtrans";
    const inject = ["slots", "locale"];

    // The Host sends these with every settings read. A page that reaches an older
    // Host — the browser half is a file on disk, the Host a process that has to be
    // restarted — still has to draw numbers instead of empty boxes, so the list is
    // restated here and test/routes.test.js keeps it equal to lib/settings.js.
    const AUTO_DEFAULTS = {
      enabled: false,
      detectSeconds: 300,
      debounceSeconds: 600,
      intervalMinutes: 1440,
      timeoutSeconds: 120,
      retrySeconds: 600,
      retryMaxSeconds: 3600,
    };

    // What a person calls one entry, not what DSH files it under. Rows show these
    // words; the entry id and its package stay out of the page and live in the row's
    // tooltip, which is where someone matching a profile patch still needs them.
    // The list is a glossary, not a schema: an id nobody translated gets a readable
    // spelling of itself, and a group heading to sit under.
    const ENTRY_NAMES = {
      zh: {
        "agent-default-model": "默认模型",
        "agent-preset-registry": "默认预设",
        "agent-loop": "代理循环",
        subagent: "子代理上限",
        "subagent-model-selection-settings": "子代理模型",
        "llm-pi-ai": "自定义提供商",
        "llm-deepseek": "官方 DeepSeek 接口",
        "plugin-market": "插件市场来源",
        "plugin-manager": "插件管理",
        "dsh-context": "上下文面板",
        permission: "权限预设",
        approval: "审批方式",
        sandbox: "沙箱",
        "fs-sandbox": "文件沙箱",
        "bash-sandbox": "命令沙箱",
        "pwsh-sandbox": "PowerShell 沙箱",
        "shell-env": "终端环境",
        "session-log-deepseek": "会话日志上传",
        "session-title": "会话标题",
        "mcp-manager": "MCP 服务",
        "web-search-deepseek": "联网搜索",
        "speech-to-text": "语音输入",
        "office-kit": "Office 工具",
        cua: "屏幕操作",
        "ptc-runtime": "PTC 运行时",
        "exec-host": "执行主机",
        "exec-host-ssh-config": "SSH 执行主机",
        "tool-exec-host": "执行主机工具",
        "workspace-files": "工作区文件",
        "ui-sidebar-documentpreview": "文档预览",
        "ui-settings": "设置页开关",
        "ui-settings-general": "通用设置状态",
        "ui-settings-account": "账号页状态",
        "ui-theme": "界面字号",
        "ui-chat": "对话显示",
        settings: "设置页",
        locale: "界面语言",
        shortcuts: "快捷键",
        "auto-review": "自动检查",
        "plan-mode": "计划模式",
        worktree: "工作树",
        goal: "目标",
      },
      en: {
        "agent-default-model": "Default model",
        "agent-preset-registry": "Default preset",
        "agent-loop": "Agent loop",
        subagent: "Subagent limits",
        "subagent-model-selection-settings": "Subagent model",
        "llm-pi-ai": "Custom providers",
        "llm-deepseek": "Official DeepSeek route",
        "plugin-market": "Plugin market sources",
        "plugin-manager": "Plugin management",
        "dsh-context": "Context panel",
        permission: "Permission presets",
        approval: "Approval mode",
        sandbox: "Sandbox",
        "fs-sandbox": "File sandbox",
        "bash-sandbox": "Command sandbox",
        "pwsh-sandbox": "PowerShell sandbox",
        "shell-env": "Shell environment",
        "session-log-deepseek": "Session log upload",
        "session-title": "Session titles",
        "mcp-manager": "MCP servers",
        "web-search-deepseek": "Web search",
        "speech-to-text": "Speech input",
        "office-kit": "Office tools",
        cua: "Screen control",
        "ptc-runtime": "PTC runtime",
        "exec-host": "Execution host",
        "exec-host-ssh-config": "SSH execution host",
        "tool-exec-host": "Execution host tools",
        "workspace-files": "Workspace files",
        "ui-sidebar-documentpreview": "Document preview",
        "ui-settings": "Settings page switch",
        "ui-settings-general": "General settings state",
        "ui-settings-account": "Account page state",
        "ui-theme": "Interface font size",
        "ui-chat": "Chat display",
        settings: "Settings page",
        locale: "Language",
        shortcuts: "Shortcuts",
        "auto-review": "Auto review",
        "plan-mode": "Plan mode",
        worktree: "Worktree",
        goal: "Goal",
      },
    };

    /** The row's own word: what the entry does, never the id it is filed under. */
    function entryName(id, lang) {
      const names = ENTRY_NAMES[lang] || ENTRY_NAMES.en;
      if (Object.hasOwn(names, id)) return names[id];
      // An id nobody translated still reads better as words than as a patch key;
      // the exact id stays in the row's tooltip for anyone matching it there.
      return String(id).replace(/[-_]+/g, " ").trim() || String(id);
    }

    const DICT = {
      zh: {
        title: "DSH 跃迁",
        panel: "跃迁",
        desc: "把 DSH 配置当作事实搬到另一台机器：中转站只存值，目标机按自己的版本与平台重新生成。密钥不进快照，只有环境变量名。",
        webdavUrl: "WebDAV 地址",
        webdavUrlHint: "例如 https://dav.example.com/remote.php/dav/files/me/",
        username: "用户名",
        password: "密码",
        passwordHint: "只存在本机 ~/.dsh/qtrans/credentials.json，不进快照",
        passwordSet: "已保存，留空不改",
        prefix: "远端目录",
        secStatus: "状态",
        secConn: "连接",
        connEdit: "编辑",
        connCollapse: "收起",
        connEmpty: "还没填连接信息",
        secSync: "同步",
        secUpdate: "插件更新",
        pillReady: "已连接",
        pillIdle: "未配置",
        pillDown: "不可达",
        saveHint: "保存会把上面的连接与存档设置写入本机",
        saveSyncHint: "和连接区的保存是同一个动作，一次写入整份设置",
        secAuto: "自动保存",
        autoOn: "开启自动保存",
        autoHint: "只把本机的改动传上去；拉取永远由你手动点",
        autoDetect: "检查改动（秒）",
        autoDebounce: "改动后等待（秒）",
        autoInterval: "定时比对（分钟，0 关）",
        autoTimeout: "单次上限（秒）",
        autoRetry: "失败重试（秒）",
        autoRetryMax: "重试上限（秒）",
        autoScope: "「改动」指同步范围里的两条配置与本机插件清单。qtrans 自己的文件不算，否则它会自己触发自己。",
        syncScope: "同步范围",
        scopeHint: "只同步这两条：它们在每台机器上都一样。其余配置由机器所在环境自己决定，不读、不比、不落地。",
        rangeProviders: "自定义提供商",
        rangeMarket: "插件市场来源",
        entryKeys: "{n} 项设置",
        pluginList: "插件清单",
        pluginHint: "中转站上的插件只列出来，不会自动安装：勾选要的，再点「安装选中」。",
        pluginPicked: "已选 {n} 个",
        pluginInstall: "安装选中",
        pluginInstalling: "安装中…",
        pluginNone: "中转站清单里没有别的插件",
        pluginEmpty: "中转站清单里还没有插件；本机上传一次就会带上",
        pluginNoSnapshot: "中转站还没有快照",
        pluginSame: "已一致",
        pluginInstallState: "可安装",
        pluginUpdate: "可更新",
        pluginSwitch: "开关不同",
        pluginLocal: "仅本机",
        pluginBlocked: "本机路径，装不了",
        pluginDone: "安装完成 {n} 个",
        pluginFailed: "有 {n} 个没装成",
        save: "保存",
        saving: "保存中…",
        test: "测试连接",
        testing: "测试中…",
        refresh: "刷新状态",
        refreshing: "刷新中…",
        push: "上传",
        pushing: "上传中…",
        pull: "拉取",
        pulling: "拉取中…",
        checkUpdates: "检查更新",
        checkingUpdates: "检查中…",
        applyUpdates: "更新插件",
        applyingUpdates: "更新中…",
        updateNone: "本插件不是从 Git 仓库安装的",
        updateReinstall: "（重装）",
        updateCurrent: "插件都是最新的",
        updateFound: "{n} 个可更新",
        updateUnknown: "{n} 个没能确认是否最新",
        unsentKept: "本机还有 {n} 条改动没有上传，这次拉取没有动它们",
        unsentWhy: "本机改过，还没有上传",
        updateBanner: "可更新：{list}",
        force: "允许覆盖（冲突也按这个方向解决）",
        saved: "已保存",
        testOk: "连接正常",
        loading: "加载中…",
        localLine: "本机",
        remoteLine: "中转站",
        baseLine: "上次同步",
        noRemote: "还没有快照",
        facts: "{n} 条共享配置",
        noDiff: "两边一致",
        uploaded: "已上传 {n} 条共享配置",
        wrote: "写入 {n} 条共享配置",
        restart: "重启 DSH 后配置生效",
        skippedCount: "跳过 {n} 项",
        reasonMissing: "本机没有这个条目",
        reasonName: "条目在本机换了名字",
        reasonUnaddressable: "这个插件不可寻址",
        reasonService: "本机没有对应的服务",
        reasonSame: "已经一致",
        actPush: "待上传",
        actPull: "待拉取",
        actConflict: "挂起",
        heldWhy: "两边都改过，取值不同，等你决定",
        outOfScope: "中转站另有 {n} 条旧版本留下的条目，不会落地",
        profile: "profile",
        archives: "中转站存档",
        archivesHint: "默认用中转站当前版本；选一个旧档就是回到那一刻",
        archiveLive: "中转站当前版本（最新）",
        archiveNone: "还没有存档",
        archiveSafety: "恢复前",
        forget: "删除选中的存档",
        forgetting: "删除中…",
        forgetHint: "删掉就不再占配额，也回不去了；中转站当前版本不受影响",
        forgotten: "已删除存档 {name}",
        keepPerSlot: "每档位保留",
        keepTotal: "总共保留",
        keepHint: "单位是档；0 表示不留档。一个档位是一台机器上的一个 profile",
        restored: "已恢复到存档 {name}",
        keptLeft: "本机独有的 {n} 条配置删不掉，已保留",
        safetySaved: "恢复前的状态存成 {name}",
      },
      en: {
        title: "DSH QTrans",
        panel: "QTrans",
        desc: "Moves DSH configuration as facts: the relay stores values, each machine fills them in for its own version and platform. Keys never travel, only environment variable names.",
        webdavUrl: "WebDAV URL",
        webdavUrlHint: "e.g. https://dav.example.com/remote.php/dav/files/me/",
        username: "Username",
        password: "Password",
        passwordHint: "Stays on this machine at ~/.dsh/qtrans/credentials.json; never travels",
        passwordSet: "Saved — leave blank to keep it",
        prefix: "Remote folder",
        secStatus: "Status",
        secConn: "Connection",
        connEdit: "Edit",
        connCollapse: "Collapse",
        connEmpty: "No connection yet",
        secSync: "Sync",
        secUpdate: "Plugin update",
        pillReady: "Connected",
        pillIdle: "Not set up",
        pillDown: "Unreachable",
        saveHint: "Save writes the connection and archive settings above",
        saveSyncHint: "Same save as the connection panel — one write for the whole settings file",
        secAuto: "Auto-save",
        autoOn: "Save automatically",
        autoHint: "Publishes what this machine changed; pulling stays something you press",
        autoDetect: "Look for changes (s)",
        autoDebounce: "Wait after a change (s)",
        autoInterval: "Compare on a timer (min, 0 off)",
        autoTimeout: "Limit per run (s)",
        autoRetry: "Retry after a failure (s)",
        autoRetryMax: "Retry ceiling (s)",
        autoScope: "A change means the two shared config entries or this machine's plugin list. qtrans's own files are left out, or it would trigger itself.",
        syncScope: "What travels",
        scopeHint: "Two entries travel: they are the same on every machine. Everything else is decided by the machine's own environment — not read, not compared, not written.",
        rangeProviders: "Custom providers",
        rangeMarket: "Plugin market sources",
        entryKeys: "{n} settings",
        pluginList: "Plugin list",
        pluginHint: "The relay's plugins are only listed here; nothing installs by itself. Tick what you want, then press Install.",
        pluginPicked: "{n} picked",
        pluginInstall: "Install picked",
        pluginInstalling: "Installing…",
        pluginNone: "No other plugins in the relay list",
        pluginEmpty: "The relay list has no plugins yet; upload once to publish this machine's",
        pluginNoSnapshot: "The relay has no snapshot yet",
        pluginSame: "In sync",
        pluginInstallState: "Available",
        pluginUpdate: "Can update",
        pluginSwitch: "Switch differs",
        pluginLocal: "This machine only",
        pluginBlocked: "Local path, cannot install",
        pluginDone: "Installed {n}",
        pluginFailed: "{n} failed",
        save: "Save",
        saving: "Saving…",
        test: "Test connection",
        testing: "Testing…",
        refresh: "Refresh",
        refreshing: "Refreshing…",
        push: "Upload",
        pushing: "Uploading…",
        pull: "Pull",
        pulling: "Pulling…",
        checkUpdates: "Check updates",
        checkingUpdates: "Checking…",
        applyUpdates: "Update plugins",
        applyingUpdates: "Updating…",
        updateNone: "This plugin was not installed from a Git repository",
        updateReinstall: " (reinstall)",
        updateCurrent: "Every plugin is current",
        updateFound: "{n} update(s) available",
        updateUnknown: "{n} could not be checked",
        unsentKept: "{n} change(s) here are not uploaded yet; this pull left them alone",
        unsentWhy: "changed here, not uploaded yet",
        updateBanner: "Update available: {list}",
        force: "Allow overwriting (conflicts resolve this way too)",
        saved: "Saved",
        testOk: "Connection works",
        loading: "Loading…",
        localLine: "Local",
        remoteLine: "Relay",
        baseLine: "Last sync",
        noRemote: "No snapshot yet",
        facts: "{n} shared settings",
        noDiff: "Both sides agree",
        uploaded: "Uploaded {n} shared settings",
        wrote: "Wrote {n} shared settings",
        restart: "Restart DSH for the configuration to take effect",
        skippedCount: "{n} skipped",
        reasonMissing: "this machine has no such entry",
        reasonName: "the entry was renamed here",
        reasonUnaddressable: "this plugin cannot be addressed",
        reasonService: "this machine has no such service",
        reasonSame: "already the same",
        actPush: "to upload",
        actPull: "to pull",
        actConflict: "held",
        heldWhy: "both sides changed it; waiting for you",
        outOfScope: "{n} more on the relay are outside the scope",
        profile: "profile",
        archives: "Relay archives",
        archivesHint: "The relay's current version is the default; an older one takes you back to that moment",
        archiveLive: "Relay version (newest)",
        archiveNone: "No archives yet",
        archiveSafety: "before restore",
        forget: "Delete the selected archive",
        forgetting: "Deleting…",
        forgetHint: "Gone for good and out of the quota; the relay's live snapshot is untouched",
        forgotten: "Deleted archive {name}",
        keepPerSlot: "Keep per slot",
        keepTotal: "Keep in total",
        keepHint: "Counted in archives; 0 keeps none. One slot is one machine on one profile",
        restored: "Restored archive {name}",
        keptLeft: "{n} config/plugin facts exist only here and have no removal, so they stayed",
        safetySaved: "The state it replaced was archived as {name}",
      },
    };

    // Every color is a host alias token: one file styles both themes, and the
    // page follows whatever the user picked in Settings → Appearance.
    const CSS = `
.qtr-screen{flex:1;min-height:0;overflow:auto;padding:28px 28px 48px}
.qtr-page{display:flex;flex-direction:column;gap:14px;max-width:720px;margin:0 auto;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}

.qtr-hero{display:flex;align-items:flex-start;gap:12px}
.qtr-hero-mark{display:inline-flex;flex:none;align-items:center;justify-content:center;width:36px;height:36px;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.qtr-hero-text{display:grid;gap:3px;flex:1;min-width:0}
.qtr-title{display:flex;align-items:baseline;gap:8px;font-size:15px;font-weight:600;line-height:1.4}
.qtr-ver{font-size:11px;font-weight:500;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.qtr-sub{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
.qtr-pill{flex:none;display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 10px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);font-size:11px;line-height:1;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.qtr-pill:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.qtr-pill[data-tone="idle"]{color:var(--dsw-alias-label-tertiary)}
.qtr-pill[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}
.qtr-pill[data-tone="warn"]{color:var(--dsw-alias-state-warn-label)}
.qtr-pill[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}

.qtr-panel{display:grid;gap:12px;padding:14px 16px 16px;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.qtr-panel-head{display:flex;align-items:center;gap:8px;min-height:22px}
.qtr-panel-title{flex:1;min-width:0;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.qtr-panel-note{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.qtr-panel-note[data-tone="warn"]{color:var(--dsw-alias-state-warn-label)}

.qtr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;border-radius:var(--dsw-radius-md);overflow:hidden;background:var(--dsw-alias-border-l1)}
.qtr-stat{display:grid;gap:2px;min-width:0;padding:10px 12px;background:var(--dsw-alias-bg-layer-1)}
.qtr-stat-label{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.qtr-stat-value{font-size:16px;font-weight:600;line-height:1.25;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.qtr-stat-value[data-kind="time"]{font-size:13px;font-weight:500;line-height:1.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qtr-stat-tail{font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

.qtr-meters{display:flex;flex-wrap:wrap;gap:6px}
.qtr-meter{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);font-size:11px;color:var(--dsw-alias-label-secondary)}
.qtr-meter b{font-weight:600;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.qtr-meter[data-kind="push"] b{color:var(--dsw-alias-state-business-primary)}
.qtr-meter[data-kind="pull"] b{color:var(--dsw-alias-state-warn-label)}
.qtr-meter[data-kind="conflict"] b{color:var(--dsw-alias-state-error-primary)}

.qtr-list{display:grid;gap:0;margin:0;padding:0;list-style:none;max-height:200px;overflow:auto}
.qtr-list li{display:grid;gap:2px;min-width:0;padding:5px 0;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1)}
.qtr-row-main{display:flex;align-items:baseline;gap:8px;min-width:0}
.qtr-row-note{color:var(--dsw-alias-label-tertiary)}
.qtr-list li:first-child{border-top:none}
.qtr-list code{flex:none;min-width:52px;font-family:var(--ds-font-family-code);font-size:10px;color:var(--dsw-alias-label-tertiary)}
.qtr-list span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

.qtr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
.qtr-field{display:grid;gap:5px;min-width:0}
.qtr-field--wide{grid-column:1/-1}
.qtr-label{font-size:11px;color:var(--dsw-alias-label-secondary)}
.qtr-hint{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary)}
.qtr-sep{height:1px;background:var(--dsw-alias-border-l1)}
.qtr-fold{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12px;line-height:1.5}
.qtr-fold-main{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.qtr-fold-tail{flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.qtr-fold-tail+.qtr-fold-tail:before{content:"";display:inline-block;width:3px;height:3px;margin:0 6px 2px 0;border-radius:50%;background:currentColor}
.qtr-input{width:100%;box-sizing:border-box;height:32px;padding:0 10px;border:none;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-size:12px;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);transition:box-shadow .12s ease}
.qtr-input::placeholder{color:var(--dsw-alias-label-caption)}
.qtr-input:focus{outline:none;box-shadow:inset 0 0 0 1.5px var(--dsw-alias-state-business-primary)}

.qtr-pick input:focus-visible,.qtr-check input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}

.qtr-keep{display:flex;flex-wrap:wrap;gap:10px 12px}
.qtr-keep .qtr-field{width:132px}
.qtr-picks{display:grid;gap:2px;max-height:300px;overflow:auto;margin:0 -4px}
.qtr-pick{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:var(--dsw-radius-md);font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.qtr-pick[data-on="on"]{background:var(--dsw-alias-button-ghost-active-fill);color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-button-ghost-active-border)}
.qtr-pick--fixed{cursor:default}
@media(hover:hover){.qtr-pick:hover:not([data-on]){background:var(--dsw-alias-interactive-bg-hover)}}
.qtr-pick input{flex:none;margin:0;accent-color:var(--dsw-alias-state-business-primary)}
.qtr-pick-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qtr-pick-tail{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}

.qtr-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.qtr-btn{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 14px;border:none;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-size:12px;cursor:pointer;transition:background .12s ease}
@media(hover:hover){.qtr-btn:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}
.qtr-btn:disabled{opacity:.45;cursor:default}
.qtr-btn--ghost{background:transparent;color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3)}
@media(hover:hover){.qtr-btn--ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.qtr-btn--sm{height:26px;padding:0 11px;font-size:11px}
.qtr-check{display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.qtr-check input{margin:0;accent-color:var(--dsw-alias-state-business-primary)}

.qtr-note{position:sticky;bottom:0;z-index:1;margin:0;padding:10px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);box-shadow:inset 3px 0 0 var(--dsw-alias-border-l3),0 0 0 1px var(--dsw-alias-border-l2),0 10px 24px -14px rgba(0,0,0,.5);font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}
.qtr-note[data-tone="ok"]{box-shadow:inset 3px 0 0 var(--dsw-alias-state-success-primary),0 0 0 1px var(--dsw-alias-border-l2),0 10px 24px -14px rgba(0,0,0,.5)}
.qtr-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary);box-shadow:inset 3px 0 0 var(--dsw-alias-state-error-primary),0 0 0 1px var(--dsw-alias-border-l2),0 10px 24px -14px rgba(0,0,0,.5)}

@media (max-width:560px){
.qtr-screen{padding:20px 16px 40px}
.qtr-stats{grid-template-columns:1fr}
.qtr-grid{grid-template-columns:1fr}
.qtr-pick{flex-wrap:wrap}
}
`;

    function styles(ctx) {
      ctx.effect(() => {
        const el = document.createElement("style");
        el.setAttribute("data-plugin-css", NS);
        el.textContent = CSS;
        document.head.appendChild(el);
        return () => el.remove();
      }, NS + ": styles");
    }

    async function callJson(url, init) {
      const res = await fetch(url, init);
      let data = {};
      try {
        data = await res.json();
      } catch {
        /* a non-JSON error body */
      }
      if (!res.ok || data.ok === false) throw new Error(data.error || "HTTP " + res.status);
      return data;
    }

    function formatTime(value) {
      if (!value) return "-";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString();
    }

    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (values[key] === undefined ? match : String(values[key])));
    }

    // Module scope on purpose: the first render's effect asks for the update hint,
    // and a helper captured from the component body would depend on declaration
    // order inside it — the kind of coupling that only breaks after a reorder.
    function behindOf(data) {
      return (data.rows || [])
        .filter((row) => row.status === "behind")
        .map((row) => row.name + " " + row.from + " → " + row.version)
        .join("、");
    }

    /**
     * What the update check reports back.
     *
     * "Everything is current" is a claim about every row, so it is made only when
     * every row makes it. A check that never reached GitHub is unknown, not up to
     * date — and saying otherwise is the one thing this line must not do.
     * @param data `{rows, applied}` from the update route.
     * @param t Locale lookup, passed in so this stays a pure function.
     */
    function describeUpdates(data, t) {
      const rows = data.rows || [];
      const behind = rows.filter((row) => row.status === "behind");
      const unknown = rows.filter((row) => row.status !== "current" && row.status !== "behind");
      const lines = [];
      if (rows.length === 0) lines.push(t("updateNone"));
      else if (behind.length > 0) {
        lines.push(fill(t("updateFound"), { n: behind.length }));
        for (const row of behind) lines.push("  " + row.name + "  " + row.from + " → " + row.version + (row.pinned ? "" : t("updateReinstall")));
      } else if (unknown.length > 0) lines.push(fill(t("updateUnknown"), { n: unknown.length }));
      else lines.push(t("updateCurrent"));
      for (const row of unknown) lines.push("  " + row.name + ": " + (row.error || row.status));
      for (const row of data.applied || []) {
        if (!row.ok) lines.push("  " + row.name + ": " + row.error);
        else lines.push("  " + row.name + " → " + row.to + (row.reinstalled ? t("updateReinstall") : ""));
      }
      return lines.join("\n");
    }

    // Two arrows trading places: the glyph for "move this machine's facts to
    // another one". The sidebar owns the row, its label and its selected state;
    // this only draws at the size it asks for, as a direct icon child.
    function QTransIcon(props) {
      const size = props.size || 16;
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 16 16",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.4,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          focusable: "false",
        },
        h("path", { d: "M5.4 3v9.4" }),
        h("path", { d: "M3 5.4 5.4 3l2.4 2.4" }),
        h("path", { d: "M10.6 13V3.6" }),
        h("path", { d: "M8.2 10.6 10.6 13l2.4-2.4" })
      );
    }

    function makeSettings(t, langOf) {
      return function QTransSettings() {
        const [settings, setSettings] = React.useState(null);
        const [meta, setMeta] = React.useState(null);
        const [status, setStatus] = React.useState(null);
        const [busy, setBusy] = React.useState("");
        const [note, setNote] = React.useState(null);
        const [force, setForce] = React.useState(false);
        const [updateHint, setUpdateHint] = React.useState("");
        const [archives, setArchives] = React.useState([]);
        const [picked, setPicked] = React.useState("");
        // Plugin names ticked in the catalog: installation is one deliberate press,
        // never a side effect of a pull.
        const [pluginPick, setPluginPick] = React.useState([]);
        // null means "the user has not decided": setup folds itself away once it
        // is filled in, and stays open while the machine has no relay yet.
        const [connOpen, setConnOpen] = React.useState(null);

        const refresh = React.useCallback(async () => {
          setBusy("refresh");
          setNote(null);
          try {
            setStatus(await callJson("/api/qtrans/status"));
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        }, []);

        // A second read of the relay for the picker alone: it never blocks the
        // status card, and an unreachable relay is already reported there.
        const loadArchives = React.useCallback(async () => {
          try {
            const data = await callJson("/api/qtrans/archives");
            const rows = data.rows || [];
            setArchives(rows);
            // A picked archive that was pruned in the meantime falls back to
            // the live version rather than 404 on the next pull.
            setPicked((current) => (current === "" || rows.some((row) => row.name === current) ? current : ""));
          } catch {
            setArchives([]);
          }
        }, []);

        React.useEffect(() => {
          let alive = true;
          callJson("/api/qtrans/settings")
            .then((data) => {
              if (!alive) return;
              setSettings(data.settings);
              setMeta(data.meta);
            })
            .catch((error) => {
              if (alive) setNote({ tone: "error", text: error.message });
            });
          return () => {
            alive = false;
          };
        }, []);

        React.useEffect(() => {
          if (!settings) return;
          refresh();
          loadArchives();
        }, [settings ? settings.webdav.url : null]);

        // One silent check when the page opens: a newer commit is worth a line,
        // an unreachable GitHub is not worth an error.
        React.useEffect(() => {
          let alive = true;
          callJson("/api/qtrans/update", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ apply: false }),
          })
            .then((data) => {
              if (alive) setUpdateHint(behindOf(data));
            })
            .catch(() => {});
          return () => {
            alive = false;
          };
        }, []);

        const webdav = (settings && settings.webdav) || {};
        const keep = (settings && settings.keep) || {};
        const auto = Object.assign({}, AUTO_DEFAULTS, (settings && settings.auto) || {});

        const patch = (next) => setSettings({ ...settings, ...next });
        const patchWebdav = (part) => patch({ webdav: { ...webdav, ...part } });
        const patchKeep = (part) => patch({ keep: { ...keep, ...part } });
        const patchAuto = (part) => patch({ auto: { ...auto, ...part } });

        const persist = async () => {
          const data = await callJson("/api/qtrans/settings", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ webdav, keep, auto }),
          });
          setSettings(data.settings);
          return data.settings;
        };

        const save = async () => {
          setBusy("save");
          setNote(null);
          try {
            await persist();
            setConnOpen(false);
            setNote({ tone: "ok", text: t("saved") });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const test = async () => {
          setBusy("test");
          setNote(null);
          try {
            await persist();
            const data = await callJson("/api/qtrans/ping", { method: "POST" });
            setNote({ tone: "ok", text: t("testOk") + " · " + data.ms + "ms · " + data.bytes + "B" });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const push = async () => {
          setBusy("push");
          setNote(null);
          try {
            await persist();
            const data = await callJson("/api/qtrans/push", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ force }),
            });
            const lines = [fill(t("uploaded"), { n: data.facts })];
            if (data.archive) lines.push(t("archives") + " +1 · " + data.archive);
            for (const row of data.warnings || []) lines.push(row);
            for (const row of data.resolved || []) lines.push("  " + row.key + " · " + row.note);
            for (const row of data.pending || []) lines.push("  " + row.key + " · " + t("heldWhy"));
            setNote({ tone: data.warnings && data.warnings.length ? "error" : "ok", text: lines.join("\n") });
            await refresh();
            await loadArchives();
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const pull = async () => {
          setBusy("pull");
          setNote(null);
          try {
            await persist();
            const data = await callJson("/api/qtrans/pull", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ force, archive: picked }),
            });
            const lines = [];
            if (data.restored) lines.push(fill(t("restored"), { name: data.archive }));
            lines.push(fill(t("wrote"), { n: data.wrote.length, m: data.removed.length }));
            const reasonOf = {
              "entry-missing": "reasonMissing",
              "name-changed": "reasonName",
              unaddressable: "reasonUnaddressable",
              "no-service": "reasonService",
              same: "reasonSame",
            };
            // The dictionary wins where it has a wording; a reason the page has not
            // been taught yet shows the fact layer's own line instead of a raw key.
            for (const row of data.skipped || []) lines.push("  " + row.key + "（" + (reasonOf[row.reason] ? t(reasonOf[row.reason]) : row.detail || row.reason) + "）");
            for (const row of data.failed || []) lines.push("  " + row.key + ": " + row.error);
            if (data.kept && data.kept.length > 0) lines.push(fill(t("keptLeft"), { n: data.kept.length }));
            if (data.safety) lines.push(fill(t("safetySaved"), { name: data.safety }));
            for (const row of data.warnings || []) lines.push(row);
            for (const row of data.resolved || []) lines.push("  " + row.key + " · " + row.note);
            for (const row of data.pending || []) lines.push("  " + row.key + " · " + t("heldWhy"));
            if (data.unsent && data.unsent.length > 0) {
              lines.push(fill(t("unsentKept"), { n: data.unsent.length }));
              for (const row of data.unsent) lines.push("  " + row.key + " · " + t("unsentWhy"));
            }
            if (data.wrote.length > 0) lines.push(t("restart"));
            setNote({ tone: data.failed && data.failed.length ? "error" : "ok", text: lines.join("\n") });
            await refresh();
            await loadArchives();
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        // Installing is its own act: the list is read-only knowledge, and a tick is
        // the only thing that turns it into a change on this machine.
        const installPlugins = async () => {
          const names = pluginPick.slice();
          if (names.length === 0) return;
          setBusy("install");
          setNote(null);
          try {
            const data = await callJson("/api/qtrans/plugins/install", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ names }),
            });
            const results = data.results || [];
            const done = results.filter((row) => row.ok);
            const failed = results.filter((row) => !row.ok);
            const lines = [];
            if (done.length > 0) lines.push(fill(t("pluginDone"), { n: done.length }));
            if (failed.length > 0) lines.push(fill(t("pluginFailed"), { n: failed.length }));
            for (const row of failed) lines.push("  " + row.name + " · " + row.error);
            setNote({ tone: failed.length > 0 ? "error" : "ok", text: lines.join("\n") });
            setPluginPick([]);
            await refresh();
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        // The picker already names one archive, so deleting needs no second
        // dialog: two deliberate acts (pick it, then press this) and a message
        // that says exactly what is gone.
        const forget = async () => {
          if (!picked) return;
          setBusy("forget");
          setNote(null);
          try {
            const data = await callJson("/api/qtrans/archives/remove", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: picked }),
            });
            setArchives(data.rows || []);
            setPicked("");
            setNote({ tone: "ok", text: fill(t("forgotten"), { name: data.removed }) });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const checkUpdates = async () => {
          setBusy("check");
          setNote(null);
          try {
            const data = await callJson("/api/qtrans/update", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ apply: false }),
            });
            setUpdateHint(behindOf(data));
            setNote({ tone: "ok", text: describeUpdates(data, t) });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const applyUpdates = async () => {
          setBusy("apply");
          setNote(null);
          try {
            const data = await callJson("/api/qtrans/update", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ apply: true }),
            });
            const applied = data.applied || [];
            setUpdateHint(behindOf(data));
            setNote({ tone: applied.some((row) => !row.ok) ? "error" : "ok", text: describeUpdates(data, t) });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        // A panel is the page's unit: one heading, one job, no nested cards.
        // Variadic, because a section usually has more than one row.
        const panel = (titleKey, action, ...children) =>
          h(
            "section",
            { className: "qtr-panel", key: titleKey },
            h("div", { className: "qtr-panel-head" }, h("span", { className: "qtr-panel-title" }, t(titleKey)), action || null),
            ...children
          );

        // Three numbers the page exists to answer: what is here, what the relay
        // holds, and when the two last agreed.
        const stat = (labelKey, value, tail, kind) =>
          h(
            "div",
            { className: "qtr-stat" },
            h("span", { className: "qtr-stat-label" }, t(labelKey)),
            h("span", { className: "qtr-stat-value", "data-kind": kind }, value),
            h("span", { className: "qtr-stat-tail", title: tail || "" }, tail || "")
          );

        const meter = (kind, labelKey, n) =>
          h("span", { className: "qtr-meter", "data-kind": kind }, t(labelKey), h("b", null, String(n)));

        const field = (labelKey, input) =>
          h(
            "label",
            { className: "qtr-field" + (input.wide ? " qtr-field--wide" : "") },
            h("span", { className: "qtr-label" }, t(labelKey)),
            h("input", {
              className: "qtr-input",
              type: input.type || "text",
              value: input.value || "",
              placeholder: input.placeholder || "",
              onChange: (event) => input.onChange(event.target.value),
              spellCheck: false,
              autoComplete: input.type === "password" ? "current-password" : "off",
            }),
            input.hint ? h("span", { className: "qtr-hint" }, input.hint) : null
          );


        const numberField = (label, value, min, max, onChange) =>
          h(
            "label",
            { className: "qtr-field" },
            h("span", { className: "qtr-label" }, t(label)),
            h("input", {
              className: "qtr-input",
              type: "number",
              min,
              max,
              value: value === undefined || value === null ? "" : String(value),
              onChange: (event) => onChange(Number(event.target.value)),
            })
          );

        // The picker is a radio list, not a menu: how many archives there are is
        // itself the thing worth seeing, and the first row is always the live one.
        const pick = (value, label, tail) =>
          h(
            "label",
            { className: "qtr-pick", key: value || "live", "data-on": picked === value ? "on" : undefined },
            h("input", {
              type: "radio",
              name: "qtrans-archive",
              checked: picked === value,
              onChange: () => setPicked(value),
            }),
            h("span", { className: "qtr-pick-label" }, label),
            tail ? h("span", { className: "qtr-pick-tail" }, tail) : null
          );

        if (!settings) {
          return h(
            "div",
            { className: "qtr-page" },
            h(
              "header",
              { className: "qtr-hero" },
              h("span", { className: "qtr-hero-mark" }, h(QTransIcon, { size: 18 })),
              h("div", { className: "qtr-hero-text" }, h("div", { className: "qtr-title" }, t("title")))
            ),
            panel("secStatus", null, h("div", { className: "qtr-panel-note" }, note ? note.text : t("loading")))
          );
        }

        const counts = (status && status.diff && status.diff.counts) || {};
        const rows = (status && status.diff && status.diff.rows) || [];
        const local = (status && status.local) || {};
        const lang = langOf();
        // The set is fixed: two entries, both shown even when this machine has not
        // set them, so the page states what travels instead of hiding it.
        const setConfigs = Array.isArray(local.configs) ? local.configs : [];
        const scopeRows = [
          { id: "llm-pi-ai", label: t("rangeProviders") },
          { id: "plugin-market", label: t("rangeMarket") },
        ].map((row) => {
          const found = setConfigs.find((item) => item.id === row.id);
          return { ...row, keys: found && Array.isArray(found.keys) ? found.keys.length : 0 };
        });
        const pluginView = status && status.plugins;
        const pluginRows = (pluginView && pluginView.rows) || [];
        const factLabel = (key) =>
          String(key).indexOf("config:") === 0 ? entryName(String(key).slice("config:".length), lang) : String(key);
        const remote = status && status.remote;
        // An old snapshot has no plugin list yet: showing every installed plugin as
        // "local only" would read as a broken catalog, so say what to do instead.
        const catalogReady = Boolean(remote && remote.plugins > 0);
        const hasDiff = Boolean(status && status.diff);
        const label = { push: "actPush", pull: "actPull", conflict: "actConflict" };
        const configured = Boolean(String(webdav.url || "").trim());
        const connExpanded = connOpen === null ? !configured : connOpen;
        // One dot, four meanings: nothing configured, unreachable, no snapshot, fine.
        const tone = !configured ? "idle" : status && status.remoteError ? "error" : remote ? "ok" : "warn";
        const toneKey = !configured ? "pillIdle" : status && status.remoteError ? "pillDown" : remote ? "pillReady" : "noRemote";

        return h(
          "div",
          { className: "qtr-page" },

          h(
            "header",
            { className: "qtr-hero" },
            h("span", { className: "qtr-hero-mark" }, h(QTransIcon, { size: 18 })),
            h(
              "div",
              { className: "qtr-hero-text" },
              h(
                "div",
                { className: "qtr-title" },
                t("title"),
                // Only the Host knows which build is installed; a page that
                // reached an older Host has no version to show and shows none.
                meta && meta.version ? h("span", { className: "qtr-ver" }, "v" + meta.version) : null
              ),
              h("p", { className: "qtr-sub" }, t("desc"))
            ),
            h("span", { className: "qtr-pill", "data-tone": tone }, t(toneKey))
          ),

          // 1. What each side holds, and how far apart they are.
          panel(
            "secStatus",
            h(
              "button",
              { type: "button", className: "qtr-btn qtr-btn--ghost qtr-btn--sm", onClick: refresh, disabled: Boolean(busy) },
              busy === "refresh" ? t("refreshing") : t("refresh")
            ),
            h(
              "div",
              { className: "qtr-stats" },
              stat(
                "localLine",
                String(local.facts || 0),
                (local.skipped || []).length > 0 ? fill(t("skippedCount"), { n: local.skipped.length }) : fill(t("facts"), { n: local.facts || 0 })
              ),
              stat(
                "remoteLine",
                remote ? String(remote.facts) : "—",
                status && status.remoteError
                  ? status.remoteError
                  : remote
                  ? formatTime(remote.createdAt) + " · " + remote.originProfile + " · dsh " + (remote.dsh || "?")
                  : t("noRemote")
              ),
              stat("baseLine", status && status.baseAt ? formatTime(status.baseAt) : "—", meta ? t("profile") + " " + meta.profile + " · " + meta.home : "", "time")
            ),
            hasDiff
              ? h(
                  "div",
                  { className: "qtr-meters" },
                  meter("push", "actPush", counts.push || 0),
                  meter("pull", "actPull", counts.pull || 0),
                  meter("conflict", "actConflict", counts.conflict || 0)
                )
              : null,
            remote && remote.outOfScope > 0
              ? h("div", { className: "qtr-panel-note" }, fill(t("outOfScope"), { n: remote.outOfScope }))
              : null,
            hasDiff && rows.length === 0 ? h("div", { className: "qtr-panel-note" }, t("noDiff")) : null,
            hasDiff && rows.length > 0
              ? h(
                  "ul",
                  { className: "qtr-list" },
                  rows.slice(0, 10).map((row) =>
                    h(
                      "li",
                      { key: row.key },
                      h("div", { className: "qtr-row-main" }, h("code", null, t(label[row.action] || row.action)), h("span", { title: row.key }, factLabel(row.key))),
                      row.note ? h("div", { className: "qtr-row-note" }, row.note) : null
                    )
                  )
                )
              : null
          ),

          // 2. Where the relay is, and who this machine is to it. Setup, not
          //    status: once it is filled in it folds to one line, and saving
          //    folds it again.
          panel(
            "secConn",
            h(
              "button",
              { type: "button", className: "qtr-btn qtr-btn--ghost qtr-btn--sm", onClick: () => setConnOpen(!connExpanded) },
              connExpanded ? t("connCollapse") : t("connEdit")
            ),
            connExpanded
              ? h(
                  "div",
                  { className: "qtr-grid" },
                  field("webdavUrl", { wide: true, value: webdav.url, placeholder: t("webdavUrlHint"), onChange: (value) => patchWebdav({ url: value }) }),
                  field("username", { value: webdav.username, onChange: (value) => patchWebdav({ username: value }) }),
                  field("prefix", { value: webdav.prefix, onChange: (value) => patchWebdav({ prefix: value }) }),
                  field("password", {
                    wide: true,
                    type: "password",
                    value: webdav.password,
                    hint: t(webdav.hasPassword ? "passwordSet" : "passwordHint"),
                    onChange: (value) => patchWebdav({ password: value }),
                  })
                )
              : h(
                  "div",
                  { className: "qtr-fold" },
                  h("span", { className: "qtr-fold-main", title: configured ? webdav.url : "" }, configured ? webdav.url : t("connEmpty")),
                  configured && webdav.username ? h("span", { className: "qtr-fold-tail" }, webdav.username) : null,
                  configured && webdav.prefix ? h("span", { className: "qtr-fold-tail" }, webdav.prefix) : null
                ),
            connExpanded
              ? h(
                  "div",
                  { className: "qtr-row" },
                  h("button", { type: "button", className: "qtr-btn", onClick: save, disabled: Boolean(busy) }, busy === "save" ? t("saving") : t("save")),
                  h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: test, disabled: Boolean(busy) }, busy === "test" ? t("testing") : t("test")),
                  h("span", { className: "qtr-hint" }, t("saveHint"))
                )
              : null
          ),

          // 3. What travels, how much history the relay keeps, and which version
          //    the pull button below applies.
          panel(
            "secSync",
            null,
            // The scope is fixed and stated, not configured: two entries travel, and
            // the plugin list below is a catalog a person installs from by hand.
            h("div", { className: "qtr-label" }, t("syncScope")),
            h("div", { className: "qtr-hint" }, t("scopeHint")),
            h(
              "div",
              { className: "qtr-picks" },
              scopeRows.map((row) =>
                h(
                  "div",
                  { key: row.id, className: "qtr-pick qtr-pick--fixed", "data-id": row.id, "data-on": "on" },
                  h("span", { className: "qtr-pick-label", title: row.id }, row.label),
                  h("span", { className: "qtr-pick-tail" }, row.keys > 0 ? fill(t("entryKeys"), { n: row.keys }) : "")
                )
              )
            ),
            h("div", { className: "qtr-sep" }),
            h(
              "div",
              { className: "qtr-row" },
              h("span", { className: "qtr-label" }, t("pluginList")),
              h("span", { className: "qtr-hint" }, pluginRows.length > 0 ? fill(t("pluginPicked"), { n: pluginPick.length }) : "")
            ),
            h("div", { className: "qtr-hint" }, t("pluginHint")),
            catalogReady && pluginRows.length > 0
              ? h(
                  "div",
                  { className: "qtr-picks" },
                  pluginRows.map((row) => {
                    const pickable = row.state === "install" || row.state === "update" || row.state === "switch";
                    const on = pluginPick.indexOf(row.name) >= 0;
                    const stateKey = {
                      install: "pluginInstallState",
                      update: "pluginUpdate",
                      switch: "pluginSwitch",
                      same: "pluginSame",
                      local: "pluginLocal",
                      blocked: "pluginBlocked",
                    }[row.state] || "pluginSame";
                    return h(
                      "label",
                      { key: row.name, className: "qtr-pick", "data-id": row.name, "data-on": on ? "on" : undefined, title: row.name + " · " + row.spec },
                      h("input", {
                        type: "checkbox",
                        checked: on,
                        disabled: !pickable,
                        onChange: (event) =>
                          setPluginPick((current) =>
                            event.target.checked ? current.concat([row.name]) : current.filter((name) => name !== row.name)
                          ),
                      }),
                      h("span", { className: "qtr-pick-label" }, row.name),
                      h("span", { className: "qtr-pick-tail" }, t(stateKey))
                    );
                  })
                )
              : h("div", { className: "qtr-panel-note" }, remote ? (catalogReady ? t("pluginNone") : t("pluginEmpty")) : t("pluginNoSnapshot")),
            h(
              "div",
              { className: "qtr-row" },
              h(
                "button",
                { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: installPlugins, disabled: Boolean(busy) || pluginPick.length === 0 },
                busy === "install" ? t("pluginInstalling") : t("pluginInstall")
              )
            ),
            h("div", { className: "qtr-sep" }),
            h(
              "div",
              { className: "qtr-keep" },
              numberField("keepPerSlot", keep.perSlot, 0, 50, (value) => patchKeep({ perSlot: value })),
              numberField("keepTotal", keep.total, 0, 200, (value) => patchKeep({ total: value }))
            ),
            h("div", { className: "qtr-hint" }, t("keepHint")),
            h(
              "div",
              { className: "qtr-row" },
              h("button", { type: "button", className: "qtr-btn", onClick: save, disabled: Boolean(busy) }, busy === "save" ? t("saving") : t("save")),
              h("span", { className: "qtr-hint" }, t("saveSyncHint"))
            ),
            h("div", { className: "qtr-sep" }),
            h("div", { className: "qtr-label" }, t("archives")),
            h(
              "div",
              { className: "qtr-picks" },
              pick("", t("archiveLive"), remote ? formatTime(remote.createdAt) : t("noRemote")),
              archives.map((row) =>
                pick(
                  row.name,
                  formatTime(row.at) + " · " + row.device + " · " + row.profile + (row.kind === "pre-restore" ? " · " + t("archiveSafety") : ""),
                  row.bytes ? Math.max(1, Math.round(row.bytes / 1024)) + " KB" : ""
                )
              ),
              archives.length === 0 ? h("div", { className: "qtr-panel-note" }, t("archiveNone")) : null
            ),
            h("div", { className: "qtr-hint" }, t("archivesHint")),
            h(
              "div",
              { className: "qtr-row" },
              h(
                "button",
                { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: forget, disabled: Boolean(busy) || !picked },
                busy === "forget" ? t("forgetting") : t("forget")
              ),
              h("span", { className: "qtr-hint" }, t("forgetHint"))
            ),
            h(
              "div",
              { className: "qtr-row" },
              h("button", { type: "button", className: "qtr-btn", onClick: push, disabled: Boolean(busy) }, busy === "push" ? t("pushing") : t("push")),
              h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: pull, disabled: Boolean(busy) }, busy === "pull" ? t("pulling") : t("pull")),
              h(
                "label",
                { className: "qtr-check" },
                h("input", { type: "checkbox", checked: force, onChange: (event) => setForce(event.target.checked) }),
                h("span", null, t("force"))
              )
            )
          ),

          // 4. One switch and six windows. Everything here describes when this
          //    machine speaks, never when it listens.
          panel(
            "secAuto",
            null,
            h(
              "label",
              { className: "qtr-check" },
              h("input", {
                type: "checkbox",
                checked: Boolean(auto.enabled),
                onChange: (event) => patchAuto({ enabled: event.target.checked }),
              }),
              h("span", null, t("autoOn"))
            ),
            h("div", { className: "qtr-hint" }, t("autoHint")),
            h(
              "div",
              { className: "qtr-keep" },
              numberField("autoDetect", auto.detectSeconds, 5, 300, (value) => patchAuto({ detectSeconds: value })),
              numberField("autoDebounce", auto.debounceSeconds, 5, 600, (value) => patchAuto({ debounceSeconds: value })),
              numberField("autoInterval", auto.intervalMinutes, 0, 1440, (value) => patchAuto({ intervalMinutes: value })),
              numberField("autoTimeout", auto.timeoutSeconds, 30, 600, (value) => patchAuto({ timeoutSeconds: value })),
              numberField("autoRetry", auto.retrySeconds, 10, 600, (value) => patchAuto({ retrySeconds: value })),
              numberField("autoRetryMax", auto.retryMaxSeconds, 60, 3600, (value) => patchAuto({ retryMaxSeconds: value }))
            ),
            h("div", { className: "qtr-hint" }, t("autoScope")),
            h(
              "div",
              { className: "qtr-row" },
              h("button", { type: "button", className: "qtr-btn", onClick: save, disabled: Boolean(busy) }, busy === "save" ? t("saving") : t("save")),
              h("span", { className: "qtr-hint" }, t("saveSyncHint"))
            )
          ),

          // 5. This plugin updates itself; every other bundle stays in the plugin page.
          panel(
            "secUpdate",
            null,
            updateHint
              ? h("div", { className: "qtr-panel-note", "data-tone": "warn" }, fill(t("updateBanner"), { list: updateHint }))
              : null,
            h(
              "div",
              { className: "qtr-row" },
              h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: checkUpdates, disabled: Boolean(busy) }, busy === "check" ? t("checkingUpdates") : t("checkUpdates")),
              h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: applyUpdates, disabled: Boolean(busy) }, busy === "apply" ? t("applyingUpdates") : t("applyUpdates"))
            )
          ),

          note ? h("div", { className: "qtr-note", "data-tone": note.tone }, note.text) : null
        );
      };
    }

    // The sidebar row and the main panel it selects share one id: the row's
    // label is the page's name, and selecting a row without a registered main
    // entry throws inside the layout.
    const PANEL_ID = "qtrans";

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, DICT), NS + ": locale");
      const t = ctx.locale.bind(NS);
      styles(ctx);

      // Read at render time: a locale switch re-renders the slot, so the entry
      // labels follow without this module subscribing to the locale itself.
      const langOf = () => ctx.locale.getLocale().active;
      const Settings = makeSettings(t, langOf);

      // A whole page, not a form inside a card: the main panel hands the
      // occupant its full height and no padding, so the screen scrolls itself.
      const Page = function QTransPage() {
        return h("div", { className: "qtr-screen" }, h(Settings));
      };

      ctx.slots.inject("plugins.bundle.config", () =>
        ctx.slots.register(
          {
            name: "plugins.bundle.config",
            key: "dsh-qtrans",
            locale: NS,
          },
          Settings
        )
      );

      ctx.slots.inject("main", () =>
        ctx.slots.register({ name: "main", key: PANEL_ID, locale: NS }, Page)
      );

      // Tail of the panel list: dsh-context also registers order 20, and equal
      // orders fall back to registration order — this bundle loads after it, so
      // the row lands below. The Plugins row sits at 0.
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 20,
            locale: NS,
            label: () => t("panel"),
          },
          QTransIcon
        )
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.describeUpdates = describeUpdates;
    return module.exports;
  },
});
