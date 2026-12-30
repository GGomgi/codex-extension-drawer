const ui = require("./presentation");
const v = require("vscode");
const { randomUUID } = require("node:crypto");
const { connect, binary, route } = require("./history");
const { toggle, move, sections, drop } = require("./model");
const editor = "chatgpt.conversationEditor";
function activate(ctx) {
  const update = require("./updates").register(ctx, v);
  const state = ctx.workspaceState.get("layout2", { groups: [], pins: [] });
  const official = v.extensions.getExtension("openai.chatgpt");
  let rows = [],
    connection,
    loading,
    disposed = false;
  let agents = new Map(),
    index = new Map(),
    compact = "",
    weekly;
  const resolveAgents = ui.resolver();
  const docs = new v.EventEmitter();
  const scheme = "drawer-agent";
  ctx.subscriptions.push(
    docs,
    v.workspace.registerTextDocumentContentProvider(scheme, {
      onDidChange: docs.event,
      async provideTextDocumentContent(uri) {
        const agent = index.get(uri.query);
        if (!agent) return "현재 목록에서 확인할 수 없는 하위 에이전트입니다.";
        return server().transcript(agent);
      },
    }),
  );
  const activity = require("./activity");
  const records = ctx.workspaceState.get("activity1", {});
  const settings = () => v.workspace.getConfiguration("shelfKR");
  function selectedId() {
    const uri = v.window.tabGroups.activeTabGroup.activeTab?.input?.uri;
    if (uri?.scheme === scheme) return uri.query;
    if (uri?.scheme === "openai-codex" && uri.authority === "route")
      return /^\/local\/([^/]+)$/.exec(uri.path)?.[1];
  }
  function activeId() {
    return v.window.state.focused ? selectedId() : undefined;
  }
  function markRead(id) {
    if (!records[id]?.unread) return;
    records[id].unread = false;
    void ctx.workspaceState.update("activity1", records);
    view.update();
  }
  function track(list) {
    const current = activeId();
    const config = settings();
    const notices = [];
    let dirty = false,
      completed = false;
    for (const row of list) {
      const prev = records[row.id];
      const { record, notify } = activity.observe(
        prev,
        row,
        current === row.id,
      );
      if (notify === "완료" && !row.owner) completed = true;
      if (JSON.stringify(prev) !== JSON.stringify(record)) {
        records[row.id] = record;
        dirty = true;
      }
      if (
        notify &&
        config.get(
          notify === "승인 대기"
            ? "notifyApproval"
            : notify === "답변 대기"
              ? "notifyInput"
              : "notifyDone",
        ) &&
        (!row.owner || ui.waiting(notify))
      )
        notices.push({ row, notify });
    }
    if (completed && config.get("completionSound")) void panel.chime();
    if (dirty) void ctx.workspaceState.update("activity1", records);
    for (const status of ["승인 대기", "답변 대기", "완료"]) {
      const items = notices.filter((n) => n.notify === status);
      if (!items.length) continue;
      const first = items[0].row;
      const message =
        "확장서랍 · " +
        status +
        " · " +
        first.name +
        (items.length > 1 ? " 외 " + (items.length - 1) + "건" : "");
      void v.window
        .showInformationMessage(
          message,
          items.length > 1 ? "목록 보기" : "열기",
        )
        .then(async (choice) => {
          if (!choice) return;
          if (items.length > 1)
            return v.commands.executeCommand("shelfKR.list.focus");
          const found =
            rows.find((r) => r.id === first.id) || index.get(first.id);
          if (found) return v.commands.executeCommand("shelfKR.open", found);
        });
    }
  }
  async function bodySearch() {
    const query = (
      await v.window.showInputBox({
        prompt: "제목·경로·요청·응답 검색",
        placeHolder: "검색어 입력 후 Enter",
      })
    )
      ?.trim()
      .replace(/\s+/g, " ");
    if (!query) return;
    if (!rows.length) await refresh();
    const list = [...rows, ...index.values()];
    const hits = [];
    let skipped = 0;
    const done = await v.window.withProgress(
      {
        location: v.ProgressLocation.Notification,
        title: "확장서랍 · 대화 검색",
        cancellable: true,
      },
      async (p, token) => {
        for (const [i, row] of list.entries()) {
          if (token.isCancellationRequested) return false;
          p.report({
            message: i + 1 + " / " + list.length,
            increment: 100 / list.length,
          });
          let detail = activity.snippet(
            row.name + " " + (row.cwd || ""),
            query,
          );
          if (!detail)
            try {
              detail = await server().search(row, query, token);
            } catch {
              skipped++;
            }
          if (detail)
            hits.push({
              label: row.name,
              description: row.owner ? "하위 에이전트" : row.cwd,
              detail,
              row,
            });
        }
        return !token.isCancellationRequested;
      },
    );
    if (!done) return;
    const message =
      "검색 결과 " +
      hits.length +
      "건" +
      (skipped ? " · 조회 실패 " + skipped + "건" : "");
    if (!hits.length) return v.window.showInformationMessage(message);
    const pick = await v.window.showQuickPick(hits, {
      placeHolder: message,
      matchOnDetail: true,
      matchOnDescription: true,
    });
    if (
      pick &&
      (rows.some((r) => r.id === pick.row.id) || index.has(pick.row.id))
    )
      return open(pick.row);
  }
  // One status item also covers a dashboard restored in its collapsed state.
  const bottom = v.window.createStatusBarItem(
    "shelfKR.summary",
    v.StatusBarAlignment.Left,
    100,
  );
  bottom.name = "확장서랍 사용량";
  bottom.command = "shelfKR.usage.focus";
  ctx.subscriptions.push(bottom);
  function showSummary() {
    if (disposed) return;
    const id = selectedId();
    const row = id && (index.get(id) || rows.find((r) => r.id === id));
    const context =
      id && settings().get("contextUsage")
        ? (row?.context?.percent ?? null)
        : undefined;
    const remaining = ui.remainingText(context, weekly);
    const fallback = view.visible ? compact : "";
    const text = context === undefined && fallback ? fallback : remaining;
    if (!text) {
      bottom.text = "";
      bottom.hide();
      return;
    }
    bottom.text = text;
    const tips = [];
    if (context === null) tips.push("현재 대화의 컨텍스트 기록 없음");
    else if (context !== undefined) tips.push("컨텍스트는 현재 대화의 마지막 기록 기준");
    if (compact) tips.push(compact);
    else if (weekly) tips.push("주간 한도는 계정 기준");
    tips.push("사용량 및 갱신 열기");
    bottom.tooltip = tips.join("\n");
    bottom.show();
  }
  function describe() {
    view.description = String(rows.length);
    showSummary();
  }
  const roots = () => [
    ...(settings().get("showStatus") ? ui.attention(rows, index) : []),
    ...(settings().get("showStatus") && settings().get("showRunning")
      ? ui.running(rows, records)
      : []),
    ...sections(rows, state),
  ];
  const provider = {
    getChildren(parent) {
      if (!parent)
        return roots().filter((x) => x.items.length || x.kind === "recent");
      if (parent.kind === "groups") return parent.items;
      if (!parent.kind)
        return (agents.get(parent.id) || []).map((t) => ({
          ...t,
          parent: parent.parent + "/" + parent.id,
        }));
      return parent.items.map((t) => ({ ...t, parent: parent.id }));
    },
    getTreeItem(r) {
      const item = {
        label: r.name,
        collapsibleState: r.kind ? 2 : !ui.shortcut(r.parent) && agents.has(r.id) ? 1 : 0,
      };
      if (r.kind) {
        item.id = r.id;
        item.contextValue = r.kind;
        item.description = String(r.items.length);
        item.iconPath = new v.ThemeIcon(
          {
            attention: "bell",
            running: "sync~spin",
            group: "folder",
            groups: "folder-library",
            pins: "star-empty",
            recent: "history",
          }[r.kind],
          r.color ? new v.ThemeColor("charts." + r.color) : undefined,
        );
      } else {
        item.id = r.parent + "/" + r.id;
        const pinned = state.pins.includes(r.id);
        const member = state.groups.some((g) => g.id === r.parent);
        item.contextValue = member
          ? pinned
            ? "fixedMember"
            : "member"
          : pinned
            ? "fixed"
            : "plain";
        item.iconPath = new v.ThemeIcon(pinned ? "star-empty" : "comment");
        item.tooltip = [
          r.name,
          r.cwd,
          new Date(r.updated * 1000).toLocaleString(),
        ].join("\n");
        const config = settings();
        const detail = config.get("listMode") === "detail";
        const minutes = Math.floor((Date.now() / 1000 - r.updated) / 60);
        const age =
          minutes < 1
            ? "방금"
            : minutes < 60
              ? minutes + "분"
              : minutes < 1440
                ? Math.floor(minutes / 60) + "시간"
                : Math.floor(minutes / 1440) + "일";
        const timed =
          config.get("showStatus") &&
          (r.status === "진행 중" || ui.waiting(r.status));
        const duration =
          timed && config.get("showElapsed")
            ? ui.elapsed(records[r.id]?.since)
            : "";
        const time = duration || (config.get("showAge") ? age : "");
        if (duration)
          item.tooltip +=
            "\n" +
            (r.since === records[r.id]?.since
              ? "기록상 경과 "
              : "감지 후 경과 ") +
            duration;
        if (config.get("contextUsage")) {
          const c = r.context;
          item.tooltip +=
            "\n" +
            (c
              ? "컨텍스트 " + ui.remainingPercent(c.percent) + " 남음 · 사용 " +
                c.used.toLocaleString() +
                " / " +
                c.max.toLocaleString() +
                " 토큰"
              : "컨텍스트 기록 없음");
        }
        if (r.owner) {
          item.contextValue = "agent";
          item.iconPath = new v.ThemeIcon(
            r.status === "완료" ? "check" : "hubot",
          );
          item.description = r.role;
          item.tooltip = [
            r.name,
            r.role,
            r.status || "상태 미확인",
            "읽기 전용",
            item.tooltip,
          ]
            .filter(Boolean)
            .join("\n");
        }
        const parts = [];
        const status = config.get("showStatus") ? r.status : undefined;
        if (config.get("showUnread") && records[r.id]?.unread) {
          item.iconPath = new v.ThemeIcon(
            "circle-filled",
            new v.ThemeColor("charts.blue"),
          );
          item.tooltip += "\n읽지 않은 답변";
          parts.push("새 답변");
        }
        if (status) {
          if (!r.owner) item.tooltip += "\n" + status;
          if (ui.icons[status]) {
            const [icon, color] = ui.icons[status];
            item.iconPath = new v.ThemeIcon(icon, new v.ThemeColor(color));
          }
          if (ui.waiting(status)) {
            item.label = "[" + status + "] " + r.name;
          } else if (
            (detail || ["진행 중", "중단", "오류"].includes(status)) &&
            !(r.parent === "running" && duration)
          )
            parts.unshift(status);
        }
        if (ui.shortcut(r.parent)) {
          item.contextValue = "attentionItem";
          if (r.owner) parts.unshift("하위");
        }
        const sub = agents.get(r.id);
        if (sub && config.get("showAgentCount")) {
          const progress = ui.progress(sub, detail, config.get("showStatus"));
          parts.push(progress.label);
          item.tooltip += "\n" + progress.tooltip;
        }
        item.remaining = config.get("contextUsage")
          ? ui.remainingPercent(r.context?.percent)
          : "";
        item.time = time.replaceAll(" ", "");
        item.description = [...parts, item.description]
          .filter(Boolean)
          .join(" · ");
      }
      return item;
    },
  };
  async function moveRow(source, target) {
    if (
      ui.shortcut(source.parent) ||
      ui.shortcut(target.id) ||
      ui.shortcut(target.parent) ||
      (source.kind && source.kind !== "group")
    ) return;
    if (drop(state, source, target)) {
      await ctx.workspaceState.update("layout2", state);
      view.update();
    }
  }
  const view = require("./listView").register(ctx, v, provider, {
    moveRow,
    async setSectionMode(row, mode) {
      if (row.kind === "recent") state.hideGrouped = mode === "hide";
      else if (row.kind === "pins") state.pinSort = mode;
      else if (row.kind === "group") {
        const group = state.groups.find((g) => g.id === row.id);
        if (!group) return;
        group.sortMode = mode;
      }
      await ctx.workspaceState.update("layout2", state);
      view.update();
    },
    async setGroupsCollapsed(collapsed) {
      state.groupsCollapsed = collapsed;
      await ctx.workspaceState.update("layout2", state);
    },
    selectedId,
    onVisibility(visible) {
      describe();
      if (visible) refresh();
    },
  });
  const readUsage = require("./usage").reader();
  function server() {
    if (!connection)
      connection = connect(binary(official.extensionPath), () => {
        connection = undefined;
      });
    return connection;
  }
  const dashboard = require("./dashboard");
  const panel = dashboard.register(ctx, v, server, (s, week) => {
    compact = s;
    weekly = week;
    showSummary();
  });
  function refresh() {
    if (loading) return loading;
    loading = (async () => {
      if (!official) throw Error("같은 환경에 OpenAI Codex 확장을 설치하세요.");
      const only = v.workspace.getConfiguration("shelfKR").get("workspaceOnly");
      const dirs = only
        ? v.workspace.workspaceFolders?.map((f) => f.uri.fsPath)
        : undefined;
      if (only && !dirs?.length) throw Error("작업 폴더를 먼저 여세요.");
      const next = (await server().list(dirs)).filter((t) => !t.owner);
      const settings = v.workspace.getConfiguration("shelfKR");
      let warning;
      const sub = settings.get("showAgents")
        ? await server()
            .agents()
            .catch(() => {
              warning = "하위 에이전트 조회 실패";
              return [];
            })
        : [];
      const nested = require("./agents").children(next, sub, false);
      const related = [...nested.values()].flat();
      const combined = [...next, ...related];
      if (
        [
          "contextUsage",
          "showStatus",
          "showUnread",
          "notifyDone",
          "notifyApproval",
          "notifyInput",
          "hideCompletedAgents",
        ].some((k) => settings.get(k))
      )
        await readUsage(combined);
      else for (const row of combined) delete row.file;
      if (
        !disposed &&
        related.length &&
        (settings.get("showStatus") || settings.get("hideCompletedAgents"))
      )
        await resolveAgents(related, (id) => server().latestTurn(id));
      if (disposed) return;
      rows = next;
      agents = require("./agents").children(
        rows,
        related,
        settings.get("hideCompletedAgents"),
      );
      const previous = index;
      index = new Map([...agents.values()].flat().map((x) => [x.id, x]));
      track([...rows, ...index.values()]);
      for (const doc of v.workspace.textDocuments)
        if (
          doc.uri.scheme === scheme &&
          previous.get(doc.uri.query)?.updated !==
            index.get(doc.uri.query)?.updated
        )
          docs.fire(doc.uri);
      describe();
      view.message = rows.length
        ? warning
        : "대화가 없습니다. Codex 로그인, SSH 설치 위치와 작업 폴더 필터를 확인하세요.";
      view.update();
    })()
      .catch((e) => {
        if (!disposed) {
          rows = [];
          agents.clear();
          index.clear();
          showSummary();
          view.description = undefined;
          view.message = "목록 조회 실패 · " + e.message;
          view.update();
        }
        connection?.stop();
      })
      .finally(() => {
        loading = undefined;
      });
    return loading;
  }
  // A user-initiated refresh must include changes made during an earlier poll.
  async function refreshLatest() {
    if (loading) await loading;
    if (!disposed) return refresh();
  }
  async function open(row) {
    if (row.owner) {
      const agent = index.get(row.id);
      if (!agent) return;
      const uri = v.Uri.from({
        scheme,
        path:
          "/" +
          agent.name.replace(/[^가-힣a-zA-Z0-9 _-]/g, "_").slice(0, 55) +
          ".txt",
        query: agent.id,
      });
      if (
        v.workspace.textDocuments.some(
          (doc) => doc.uri.toString() === uri.toString(),
        )
      )
        docs.fire(uri);
      const doc = await v.workspace.openTextDocument(uri);
      await v.window.showTextDocument(doc, {
        viewColumn: v.ViewColumn.One,
        preview: false,
      });
      markRead(row.id);
      return;
    }
    const uri = v.Uri.parse(route(row.id));
    await official.activate();
    await v.commands.executeCommand("vscode.openWith", uri, editor, {
      viewColumn: v.ViewColumn.One,
      preview: false,
      preserveFocus: false,
    });
    markRead(row.id);
  }
  async function editGroup(group) {
    const name = (
      await v.window.showInputBox({
        prompt: "그룹 이름",
        value: group?.name,
        validateInput: (s) =>
          !s.trim() ||
          state.groups.some((g) => g !== group && g.name === s.trim())
            ? "중복되지 않는 이름을 입력하세요."
            : undefined,
      })
    )?.trim();
    if (!name) return;
    if (group) group.name = name;
    else {
      state.groups.push({ id: randomUUID(), name, ids: [] });
      state.groupsCollapsed = false;
    }
    return group || state.groups.at(-1);
  }
  async function handle(id, r) {
    if (r?.shelfKey) {
      r = view.lookup(r.shelfKey);
      if (!r) return;
    }
    if (Object.hasOwn(dashboard.commands, id)) return panel.action(id);
    if (id === "collapse") return view.collapse();
    if (id === "update") return update(true);
    if (id === "refresh") return refreshLatest();
    if (id === "fresh")
      return v.commands.executeCommand("chatgpt.newCodexPanel");
    if (id === "open") return open(r);
    if (id === "toggleRunning" || id === "toggleSound") {
      const config = settings();
      const key = id === "toggleRunning" ? "showRunning" : "completionSound";
      const enabled = !config.get(key);
      await config.update(key, enabled, v.ConfigurationTarget.Global);
      if (key === "completionSound" && enabled) await panel.chime(true);
      else
        void v.window.setStatusBarMessage(
          "확장서랍 · " +
            (key === "showRunning" ? "작업 중 모아보기" : "완료 알림음") +
            (enabled ? " 켜짐" : " 꺼짐"),
          3000,
        );
      return;
    }
    if (id === "changeMode") {
      const config = settings();
      return config.update(
        "listMode",
        config.get("listMode") === "detail" ? "compact" : "detail",
        v.ConfigurationTarget.Global,
      );
    }
    if (id === "bodySearch") return bodySearch();
    if (id === "display")
      return v.commands.executeCommand(
        "workbench.action.openSettings",
        "@ext:local-shelf.thread-shelf-kr",
      );
    if (id === "markAll") {
      for (const r of [...rows, ...index.values()])
        if (records[r.id]) records[r.id].unread = false;
      await ctx.workspaceState.update("activity1", records);
      view.update();
      return;
    }
    if (id === "find") {
      const pick = await v.window.showQuickPick(
        [...rows, ...index.values()].map((row) => ({
          label: row.name,
          description: row.owner
            ? "하위 에이전트 · " + (row.role || "")
            : row.cwd,
          row,
        })),
        { matchOnDescription: true },
      );
      if (pick) return open(pick.row);
      return;
    }
    const group = state.groups.find((g) => g.id === r?.id);
    if (id === "create") await editGroup();
    if (id === "color" && group) {
      const colors = {
        기본: null,
        파랑: "blue",
        초록: "green",
        노랑: "yellow",
        주황: "orange",
        빨강: "red",
        보라: "purple",
      };
      const label = await v.window.showQuickPick(Object.keys(colors), {
        placeHolder: group.name + " 그룹 색상",
      });
      if (!label) return;
      group.color = colors[label];
    }
    if (id === "rename" && group) await editGroup(group);
    if (id === "remove" && group) {
      if (
        (await v.window.showWarningMessage(
          "그룹만 삭제합니다. 원본 대화는 유지됩니다.",
          { modal: true },
          "삭제",
        )) !== "삭제"
      )
        return;
      state.groups = state.groups.filter((g) => g !== group);
    }
    if (
      (id === "pin" && !state.pins.includes(r.id)) ||
      (id === "unpin" && state.pins.includes(r.id))
    )
      state.pins = toggle(state.pins, r.id);
    if (id === "group") {
      const pick = await v.window.showQuickPick([
        { label: "$(new-folder) 새 그룹 만들기" },
        ...state.groups.map((g) => ({
          label: g.name,
          description: g.ids.includes(r.id) ? "그룹에서 제외" : "그룹에 추가",
          g,
        })),
      ]);
      if (!pick) return;
      const dest = pick.g || (await editGroup());
      if (dest) dest.ids = toggle(dest.ids, r.id);
    }
    if (id === "up" || id === "down") {
      const parent = state.groups.find((g) => g.id === r.parent);
      const list = group ? state.groups : parent?.ids || (r.parent === "pins" ? state.pins : null);
      if (!list || parent?.sortMode === "activity" ||
          (list === state.pins && state.pinSort === "activity")) return;
      move(list, group || r.id, id === "up" ? -1 : 1);
    }
    await ctx.workspaceState.update("layout2", state);
    view.update();
  }
  for (const { command } of require("./package.json").contributes.commands)
    ctx.subscriptions.push(
      v.commands.registerCommand(command, (r) =>
        handle(command.split(".")[1], r).catch((e) =>
          v.window.showErrorMessage("Codex 확장서랍 · " + e.message),
        ),
      ),
    );
  function needsContext() {
    return settings().get("contextUsage") && selectedId();
  }
  function tabChanged() {
    markRead(activeId());
    view.select();
    showSummary();
    const id = needsContext();
    if (id && !index.has(id) && !rows.some((r) => r.id === id)) refresh();
  }
  const timer = setInterval(() => {
    if (
      view.visible ||
      needsContext() ||
      ((settings().get("completionSound") ||
        settings().get("notifyDone") ||
        settings().get("notifyInput") ||
        settings().get("notifyApproval")) &&
        rows.length)
    )
      refresh();
  }, 15000);
  ctx.subscriptions.push(
    v.window.tabGroups.onDidChangeTabs(tabChanged),
    v.window.tabGroups.onDidChangeTabGroups(tabChanged),
    v.window.onDidChangeWindowState(() => markRead(activeId())),
    v.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("shelfKR")) refreshLatest();
    }),
    v.workspace.onDidChangeWorkspaceFolders(refresh),
    {
      dispose() {
        disposed = true;
        clearInterval(timer);
        connection?.stop();
      },
    },
  );
  view.message = "Codex 대화를 불러오는 중…";
  if (view.visible || needsContext()) refresh();
  if (ctx.extensionMode === v.ExtensionMode.Test)
    return {
      refresh: refreshLatest,
      list: () => rows,
      layout: state,
      statusText: () => bottom.text,
      roots,
      provider,
      listView: view,
      search: (r, q) => server().search(r, q, {}),
    };
}
module.exports = { activate };
