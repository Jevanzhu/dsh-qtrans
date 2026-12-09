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

    // Entry ids named in words instead of package names. The list is not meant to be
    // exhaustive: an id nobody translated falls back to a readable group and then to
    // the id itself, which is what the profile patch shows and therefore what a person
    // can actually search for. One word may cover several entries — the list is a
    // glossary, not a schema.
    const ENTRY_NAMES = {
      zh: {
        "agent-default-model": "默认模型",
        "llm-pi-ai": "自定义提供商",
        "llm-deepseek": "DeepSeek 路由",
        "agent-preset-registry": "预设注册表",
        "ui-settings-general": "界面状态",
        "ui-settings-account": "账号页状态",
        "plugin-market": "插件",
        "plugin-manager": "插件",
        "dsh-context": "插件",
        permission: "权限",
        approval: "审批",
        sandbox: "沙箱",
        "fs-sandbox": "文件沙箱",
        "bash-sandbox": "命令沙箱",
        "pwsh-sandbox": "PowerShell 沙箱",
        "shell-env": "终端环境",
        "mcp-manager": "MCP 服务",
        "web-search-deepseek": "联网搜索",
        "speech-to-text": "语音输入",
        "subagent-model-selection-settings": "子代理模型",
        "office-kit": "Office 工具",
        cua: "屏幕操作",
        "ptc-runtime": "PTC 运行时",
        settings: "设置",
        locale: "界面语言",
        shortcuts: "快捷键",
        "auto-review": "自动检查",
        "plan-mode": "计划模式",
        worktree: "工作树",
        goal: "目标",
      },
      en: {
        "agent-default-model": "Default model",
        "llm-pi-ai": "Custom providers",
        "llm-deepseek": "DeepSeek route",
        "agent-preset-registry": "Preset registry",
        "ui-settings-general": "Interface state",
        "ui-settings-account": "Account page state",
        "plugin-market": "Plugins",
        "plugin-manager": "Plugins",
        "dsh-context": "Plugins",
        permission: "Permissions",
        approval: "Approvals",
        sandbox: "Sandbox",
        "fs-sandbox": "File sandbox",
        "bash-sandbox": "Command sandbox",
        "pwsh-sandbox": "PowerShell sandbox",
        "shell-env": "Shell environment",
        "mcp-manager": "MCP servers",
        "web-search-deepseek": "Web search",
        "speech-to-text": "Speech input",
        "subagent-model-selection-settings": "Subagent model",
        "office-kit": "Office tools",
        cua: "Screen control",
        "ptc-runtime": "PTC runtime",
        settings: "Settings",
        locale: "Language",
        shortcuts: "Shortcuts",
        "auto-review": "Auto review",
        "plan-mode": "Plan mode",
        worktree: "Worktree",
        goal: "Goal",
      },
    };

    // Coarse buckets for ids the glossary does not know. Longest prefixes first,
    // so "client-ui-" wins over "ui-" and "subagent" over "agent".
    const ENTRY_GROUPS = [
      ["client-ui-", "界面", "Interface"],
      ["ui-", "界面", "Interface"],
      ["subagent", "子代理", "Subagents"],
      ["agent-", "代理", "Agents"],
      ["llm-", "模型", "Models"],
      ["tool-", "工具", "Tools"],
      ["session", "会话", "Sessions"],
      ["skill", "技能", "Skills"],
      ["plugin", "插件", "Plugins"],
      ["sandbox", "沙箱", "Sandbox"],
      ["permission", "权限", "Permissions"],
      ["terminal", "终端", "Terminal"],
      ["office", "Office", "Office"],
      ["mcp", "MCP", "MCP"],
      ["web-", "联网", "Web"],
      ["cua", "屏幕操作", "Screen control"],
    ];

    /** The word this page shows for one config entry. */
    function entryLabel(id, lang) {
      const names = ENTRY_NAMES[lang] || ENTRY_NAMES.en;
      if (Object.hasOwn(names, id)) return names[id];
      const group = ENTRY_GROUPS.find((row) => String(id).indexOf(row[0]) === 0);
      if (!group) return id;
      return lang === "zh" ? group[1] : group[2];
    }

    // The entries that stay home unless someone says otherwise. A page that reaches
    // an older Host gets no `exclude` to mirror, so the list is restated here;
    // test/routes.test.js checks every default in lib/settings.js against it.
    const DEFAULT_HELD = ["agent-default-model", "ui-settings-account", "ui-settings-general", "session-log-deepseek", "agent-preset-registry", "permission", "llm-deepseek"];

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
        saveHint: "保存会把上面的连接、范围与存档设置写入本机",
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
        autoScope: "「改动」指整个 DSH：配置条目、插件、AGENTS.md 与 skills/。qtrans 自己的文件不算，否则它会自己触发自己。",
        include: "同步范围",
        excludeLabel: "跟着走的配置条目",
        excludeHint: "勾着的条目会上传、会比较；取消勾选就只留在这台机器上，中转站那份也不动",
        incConfig: "配置",
        incConfigHint: "模型、API 提供方、插件市场索引源",
        incPlugins: "插件",
        incPluginsHint: "按确切版本安装，本平台解析",
        incInstructions: "AGENTS.md",
        incInstructionsHint: "DSH 读的全局指令文件，按原文落地",
        incSkills: "技能",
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
        facts: "{n} 条事实",
        noDiff: "两边一致",
        uploaded: "已上传 {n} 条事实",
        wrote: "写入 {n} 条，删除 {m} 条",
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
        outOfScope: "另有 {n} 条不在同步范围",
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
        keptLeft: "本机独有的 {n} 条配置/插件事实删不掉，已保留",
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
        saveHint: "Save writes the connection, scope and archive settings above",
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
        autoScope: "A change means anything in DSH: config entries, plugins, AGENTS.md and skills/. qtrans's own files are left out, or it would trigger itself.",
        include: "What travels",
        excludeLabel: "Config entries that travel",
        excludeHint: "A ticked entry is uploaded and compared; untick it and it stays on this machine, with the relay's copy left alone",
        incConfig: "Configuration",
        incConfigHint: "Models, providers, plugin index sources",
        incPlugins: "Plugins",
        incPluginsHint: "Exact versions, resolved for this platform",
        incInstructions: "AGENTS.md",
        incInstructionsHint: "The global instruction file DSH reads, landed as written",
        incSkills: "Skills",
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
        facts: "{n} facts",
        noDiff: "Both sides agree",
        uploaded: "Uploaded {n} facts",
        wrote: "Wrote {n}, removed {m}",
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

.qtr-chips{display:flex;flex-wrap:wrap;gap:6px}
.qtr-chip{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 11px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);font-size:12px;color:var(--dsw-alias-label-tertiary);cursor:pointer;user-select:none}
.qtr-chip input{appearance:none;-webkit-appearance:none;flex:none;width:14px;height:14px;margin:0;border-radius:4px;background:transparent;box-shadow:inset 0 0 0 1.5px currentColor;cursor:pointer}
.qtr-chip input:checked{background-color:var(--dsw-alias-state-business-primary);background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-6.5' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");background-size:11px 11px;background-position:center;background-repeat:no-repeat;box-shadow:none}
.qtr-chip input:checked+span{color:var(--dsw-alias-label-primary)}
.qtr-chip input:focus-visible,.qtr-pick input:focus-visible,.qtr-check input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
@media(hover:hover){.qtr-chip:hover{color:var(--dsw-alias-label-secondary)}}

.qtr-keep{display:flex;flex-wrap:wrap;gap:10px 12px}
.qtr-keep .qtr-field{width:132px}
.qtr-picks{display:grid;gap:2px;max-height:232px;overflow:auto;margin:0 -4px}
.qtr-pick{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:var(--dsw-radius-md);font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.qtr-pick[data-on="on"]{background:var(--dsw-alias-button-ghost-active-fill);color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-button-ghost-active-border)}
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
        const include = (settings && settings.include) || {};
        const keep = (settings && settings.keep) || {};
        const auto = Object.assign({}, AUTO_DEFAULTS, (settings && settings.auto) || {});
        const exclude = Object.assign({}, (settings && settings.exclude) || {});

        const patch = (next) => setSettings({ ...settings, ...next });
        const patchWebdav = (part) => patch({ webdav: { ...webdav, ...part } });
        const patchInclude = (key, value) => patch({ include: { ...include, [key]: value } });
        const patchKeep = (part) => patch({ keep: { ...keep, ...part } });
        const patchAuto = (part) => patch({ auto: { ...auto, ...part } });
        // One click moves a whole word: the ids that share a label answer the same
        // question, so they cannot be half in and half out.
        const patchTravel = (ids, travels) => {
          let listed = Array.isArray(exclude.config) ? exclude.config.slice() : DEFAULT_HELD.slice();
          for (const id of ids) {
            if (travels) listed = listed.filter((value) => value !== id);
            else if (listed.indexOf(id) < 0) listed = listed.concat([id]);
          }
          patch({ exclude: { ...exclude, config: listed } });
        };

        const persist = async () => {
          const data = await callJson("/api/qtrans/settings", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ webdav, include, keep, auto, exclude }),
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

        // Chips, not a checkbox column: five short switches read as one row. The
        // long form of each label lives in the tooltip rather than the chip.
        const toggle = (key, labelKey, hintKey) =>
          h(
            "label",
            { className: "qtr-chip", title: hintKey ? t(hintKey) : undefined },
            h("input", {
              type: "checkbox",
              checked: Boolean(include[key]),
              onChange: (event) => patchInclude(key, event.target.checked),
            }),
            h("span", null, t(labelKey))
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
        // A switch belongs to an entry that can travel: the four that stay home are
        // settled, and listing them would crowd out the ones this machine might still
        // choose to share. An exclusion another machine set still shows up here, or it
        // could never be taken back.
        const held = Array.isArray(exclude.config) ? exclude.config : DEFAULT_HELD;
        const listed = (local.entries || []).filter((row) => DEFAULT_HELD.indexOf(row.id) < 0);
        const extras = held
          .filter((id) => DEFAULT_HELD.indexOf(id) < 0 && !listed.some((row) => row.id === id))
          .map((id) => ({ id }));
        const entryRows = listed.concat(extras);
        const groups = [];
        for (const row of entryRows) {
          const word = entryLabel(row.id, lang);
          const found = groups.find((group) => group.label === word);
          if (found) found.ids.push(row.id);
          else groups.push({ label: word, ids: [row.id] });
        }
        const travels = (id) => held.indexOf(id) < 0;
        const remote = status && status.remote;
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
                      h("div", { className: "qtr-row-main" }, h("code", null, t(label[row.action] || row.action)), h("span", { title: row.key }, row.key)),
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
            h("div", { className: "qtr-label" }, t("include")),
            h(
              "div",
              { className: "qtr-chips" },
              toggle("config", "incConfig", "incConfigHint"),
              toggle("plugins", "incPlugins", "incPluginsHint"),
              toggle("instructions", "incInstructions", "incInstructionsHint"),
              toggle("skills", "incSkills", null)
            ),
            entryRows.length > 0
              ? h(
                  "div",
                  null,
                  h("div", { className: "qtr-label" }, t("excludeLabel")),
                  h(
                    "div",
                    { className: "qtr-chips" },
                    groups.map((group) => {
                      const on = group.ids.every(travels);
                      return h(
                        "label",
                        { key: group.ids[0], className: "qtr-chip", title: group.ids.join(" · ") },
                        h("input", {
                          type: "checkbox",
                          checked: on,
                          onChange: (event) => patchTravel(group.ids, event.target.checked),
                        }),
                        h("span", null, group.label)
                      );
                    })
                  ),
                  h("div", { className: "qtr-hint" }, t("excludeHint"))
                )
              : null,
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
