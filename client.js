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

    const DICT = {
      zh: {
        title: "DSH 跃迁",
        desc: "把 DSH 配置当作事实搬到另一台机器：中转站只存值，目标机按自己的版本与平台重新生成。密钥不进快照，只有环境变量名。",
        webdavUrl: "WebDAV 地址",
        webdavUrlHint: "例如 https://dav.example.com/remote.php/dav/files/me/",
        username: "用户名",
        passwordEnv: "密码环境变量名",
        passwordEnvHint: "密码本身不写进配置：这里填环境变量名，两台机器各自设置一次",
        prefix: "远端目录",
        include: "同步范围",
        incConfig: "配置（模型、API 提供方、插件市场索引源）",
        incPlugins: "插件（按确切版本装）",
        incInstructions: "指令文件",
        incPresets: "Agent 预设",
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
        pending: "待上传 {push}，待拉取 {pull}，冲突 {conflict}",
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
        actConflict: "冲突",
        profile: "profile",
      },
      en: {
        title: "DSH QTrans",
        desc: "Moves DSH configuration as facts: the relay stores values, each machine fills them in for its own version and platform. Keys never travel, only environment variable names.",
        webdavUrl: "WebDAV URL",
        webdavUrlHint: "e.g. https://dav.example.com/remote.php/dav/files/me/",
        username: "Username",
        passwordEnv: "Password env var",
        passwordEnvHint: "The password stays off the wire: name an environment variable and set it on each machine",
        prefix: "Remote folder",
        include: "What travels",
        incConfig: "Configuration (models, providers, plugin index sources)",
        incPlugins: "Plugins (exact versions)",
        incInstructions: "Instruction files",
        incPresets: "Agent presets",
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
        pending: "{push} to upload, {pull} to pull, {conflict} conflicts",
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
        actConflict: "conflict",
        profile: "profile",
      },
    };

    const CSS = `
.qtr-page{display:grid;gap:14px;max-width:640px}
.qtr-h{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}
.qtr-p{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.qtr-field{display:grid;gap:6px}
.qtr-label{font-size:12px;color:var(--dsw-alias-label-primary)}
.qtr-hint{font-size:11px;color:var(--dsw-alias-label-secondary)}
.qtr-input{width:100%;box-sizing:border-box;height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px}
.qtr-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.qtr-btn{height:32px;padding:0 16px;border-radius:8px;border:1px solid transparent;background:var(--dsw-alias-brand-primary);color:#fff;font-size:13px;cursor:pointer}
.qtr-btn:disabled{opacity:.55;cursor:default}
.qtr-btn--ghost{background:transparent;color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.qtr-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.qtr-check{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--dsw-alias-label-primary)}
.qtr-check input{margin-top:2px}
.qtr-card{display:grid;gap:6px;padding:12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.qtr-line{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);word-break:break-all}
.qtr-line b{color:var(--dsw-alias-label-primary);font-weight:500}
.qtr-note{margin:6px 0 0;font-size:12px;line-height:1.5;white-space:pre-wrap;color:var(--dsw-alias-label-secondary)}
.qtr-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
.qtr-note[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}
.qtr-list{margin:4px 0 0;padding:0;list-style:none;font-size:11px;line-height:1.7;color:var(--dsw-alias-label-secondary);word-break:break-all}
.qtr-list code{color:var(--dsw-alias-label-primary);margin-right:6px}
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

    function makeSettings(t) {
      return function QTransSettings() {
        const [settings, setSettings] = React.useState(null);
        const [meta, setMeta] = React.useState(null);
        const [status, setStatus] = React.useState(null);
        const [busy, setBusy] = React.useState("");
        const [note, setNote] = React.useState(null);
        const [force, setForce] = React.useState(false);
        const [updateHint, setUpdateHint] = React.useState("");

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
          if (settings) refresh();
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

        const patch = (next) => setSettings({ ...settings, ...next });
        const patchWebdav = (part) => patch({ webdav: { ...webdav, ...part } });
        const patchInclude = (key, value) => patch({ include: { ...include, [key]: value } });

        const persist = async () => {
          const data = await callJson("/api/qtrans/settings", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ webdav, include }),
          });
          setSettings(data.settings);
          return data.settings;
        };

        const save = async () => {
          setBusy("save");
          setNote(null);
          try {
            await persist();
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
            setNote({ tone: "ok", text: fill(t("uploaded"), { n: data.facts }) });
            await refresh();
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
              body: JSON.stringify({ force }),
            });
            const lines = [fill(t("wrote"), { n: data.wrote.length, m: data.removed.length })];
            const reasonOf = {
              "entry-missing": "reasonMissing",
              "name-changed": "reasonName",
              unaddressable: "reasonUnaddressable",
              "no-service": "reasonService",
              same: "reasonSame",
            };
            for (const row of data.skipped || []) lines.push("  " + row.key + "（" + t(reasonOf[row.reason] || row.reason) + "）");
            for (const row of data.failed || []) lines.push("  " + row.key + ": " + row.error);
            if (data.wrote.length > 0) lines.push(t("restart"));
            setNote({ tone: data.failed && data.failed.length ? "error" : "ok", text: lines.join("\n") });
            await refresh();
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const behindOf = (data) =>
          (data.rows || [])
            .filter((row) => row.status === "behind")
            .map((row) => row.name + " " + row.from + " → " + row.version)
            .join("、");

        const describeUpdates = (data) => {
          const rows = data.rows || [];
          const behind = rows.filter((row) => row.status === "behind");
          const lines = [];
          if (rows.length === 0) lines.push(t("updateNone"));
          else if (behind.length === 0) lines.push(t("updateCurrent"));
          else {
            lines.push(fill(t("updateFound"), { n: behind.length }));
            for (const row of behind) lines.push("  " + row.name + "  " + row.from + " → " + row.version + (row.pinned ? "" : t("updateReinstall")));
          }
          for (const row of rows) {
            if (row.status === "current" || row.status === "behind") continue;
            lines.push("  " + row.name + ": " + (row.error || row.status));
          }
          for (const row of data.applied || []) {
            if (!row.ok) lines.push("  " + row.name + ": " + row.error);
            else lines.push("  " + row.name + " → " + row.to + (row.reinstalled ? t("updateReinstall") : ""));
          }
          return lines.join("\n");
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
            setNote({ tone: "ok", text: describeUpdates(data) });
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
            setNote({ tone: applied.some((row) => !row.ok) ? "error" : "ok", text: describeUpdates(data) });
          } catch (error) {
            setNote({ tone: "error", text: error.message });
          } finally {
            setBusy("");
          }
        };

        const field = (label, hint, value, onChange) =>
          h(
            "label",
            { className: "qtr-field" },
            h("span", { className: "qtr-label" }, t(label)),
            h("input", {
              className: "qtr-input",
              value: value || "",
              onChange: (event) => onChange(event.target.value),
              spellCheck: false,
            }),
            hint ? h("span", { className: "qtr-hint" }, t(hint)) : null
          );

        const toggle = (key, labelKey) =>
          h(
            "label",
            { className: "qtr-check" },
            h("input", {
              type: "checkbox",
              checked: Boolean(include[key]),
              onChange: (event) => patchInclude(key, event.target.checked),
            }),
            h("span", null, t(labelKey))
          );

        if (!settings) {
          return h("div", { className: "qtr-page" }, h("div", { className: "qtr-h" }, t("title")), h("p", { className: "qtr-p" }, note ? note.text : t("loading")));
        }

        const counts = (status && status.diff && status.diff.counts) || {};
        const rows = (status && status.diff && status.diff.rows) || [];
        const local = (status && status.local) || {};
        const remote = status && status.remote;
        const label = { push: "actPush", pull: "actPull", conflict: "actConflict" };

        return h(
          "div",
          { className: "qtr-page" },
          h("div", { className: "qtr-h" }, t("title")),
          h("p", { className: "qtr-p" }, t("desc")),

          field("webdavUrl", "webdavUrlHint", webdav.url, (value) => patchWebdav({ url: value })),
          field("username", null, webdav.username, (value) => patchWebdav({ username: value })),
          field("passwordEnv", "passwordEnvHint", webdav.passwordEnv, (value) => patchWebdav({ passwordEnv: value })),
          field("prefix", null, webdav.prefix, (value) => patchWebdav({ prefix: value })),

          h(
            "div",
            { className: "qtr-field" },
            h("span", { className: "qtr-label" }, t("include")),
            toggle("config", "incConfig"),
            toggle("plugins", "incPlugins"),
            toggle("instructions", "incInstructions"),
            toggle("presets", "incPresets"),
            toggle("skills", "incSkills")
          ),

          h(
            "div",
            { className: "qtr-row" },
            h("button", { type: "button", className: "qtr-btn", onClick: save, disabled: Boolean(busy) }, busy === "save" ? t("saving") : t("save")),
            h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: test, disabled: Boolean(busy) }, busy === "test" ? t("testing") : t("test")),
            h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: refresh, disabled: Boolean(busy) }, busy === "refresh" ? t("refreshing") : t("refresh"))
          ),

          h(
            "div",
            { className: "qtr-card" },
            h(
              "div",
              { className: "qtr-line" },
              h("b", null, t("localLine") + " "),
              fill(t("facts"), { n: local.facts || 0 }),
              (local.skipped || []).length > 0 ? " · " + fill(t("skippedCount"), { n: local.skipped.length }) : ""
            ),
            h(
              "div",
              { className: "qtr-line" },
              h("b", null, t("remoteLine") + " "),
              status && status.remoteError
                ? status.remoteError
                : remote
                ? formatTime(remote.createdAt) + " · " + remote.originProfile + " · " + remote.platform + " · dsh " + (remote.dsh || "?") + " · " + fill(t("facts"), { n: remote.facts })
                : t("noRemote")
            ),
            h("div", { className: "qtr-line" }, h("b", null, t("baseLine") + " "), formatTime(status && status.baseAt)),
            status && status.diff
              ? h("div", { className: "qtr-line" }, fill(t("pending"), { push: counts.push || 0, pull: counts.pull || 0, conflict: counts.conflict || 0 }))
              : null,
            !status || !status.diff
              ? null
              : rows.length === 0
              ? h("div", { className: "qtr-line" }, t("noDiff"))
              : h(
                  "ul",
                  { className: "qtr-list" },
                  rows.slice(0, 10).map((row) => h("li", { key: row.key }, h("code", null, t(label[row.action] || row.action)), row.key))
                ),
            meta ? h("div", { className: "qtr-line" }, t("profile") + " " + meta.profile + " · " + meta.home) : null
          ),

          h(
            "label",
            { className: "qtr-check" },
            h("input", { type: "checkbox", checked: force, onChange: (event) => setForce(event.target.checked) }),
            h("span", null, t("force"))
          ),

          h(
            "div",
            { className: "qtr-row" },
            h("button", { type: "button", className: "qtr-btn", onClick: push, disabled: Boolean(busy) }, busy === "push" ? t("pushing") : t("push")),
            h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: pull, disabled: Boolean(busy) }, busy === "pull" ? t("pulling") : t("pull"))
          ),

          updateHint ? h("div", { className: "qtr-line" }, fill(t("updateBanner"), { list: updateHint })) : null,

          h(
            "div",
            { className: "qtr-row" },
            h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: checkUpdates, disabled: Boolean(busy) }, busy === "check" ? t("checkingUpdates") : t("checkUpdates")),
            h("button", { type: "button", className: "qtr-btn qtr-btn--ghost", onClick: applyUpdates, disabled: Boolean(busy) }, busy === "apply" ? t("applyingUpdates") : t("applyUpdates"))
          ),

          note ? h("div", { className: "qtr-note", "data-tone": note.tone }, note.text) : null
        );
      };
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, DICT), NS + ": locale");
      const t = ctx.locale.bind(NS);
      styles(ctx);

      const Settings = makeSettings(t);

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
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
