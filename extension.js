const v = require("vscode");
const { randomUUID } = require("node:crypto");
const { connect, binary, route } = require("./history");
const { toggle, move, sections, drop } = require("./model");
const editor = "chatgpt.conversationEditor";
function activate(ctx) {
  const update = require("./updates").register(ctx, v);
  const state = ctx.workspaceState.get("layout2", { groups: [], pins: [] });
  const event = new v.EventEmitter();
  const official = v.extensions.getExtension("openai.chatgpt");
  let rows = [],
    connection,
    loading,
    disposed = false;
  let agents = new Map(),
    index = new Map(),
    compact = "";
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
  function describe() {
    view.description = [String(rows.length), compact]
      .filter(Boolean)
      .join(" · ");
  }
  const roots = () => sections(rows, state);
  const provider = {
    onDidChangeTreeData: event.event,
    getChildren(parent) {
      if (!parent)
        return roots().filter((x) => x.kind === "group" || x.items.length);
      if (!parent.kind)
        return (agents.get(parent.id) || []).map((t) => ({
          ...t,
          parent: parent.parent + "/" + parent.id,
        }));
      return (
        roots()
          .find((s) => s.id === parent.id)
          ?.items.map((t) => ({ ...t, parent: parent.id })) || []
      );
    },
    getTreeItem(r) {
      const item = new v.TreeItem(
        r.name,
        r.kind ? 2 : agents.has(r.id) ? 1 : 0,
      );
      if (r.kind) {
        item.id = r.id;
        item.contextValue = r.kind;
        item.description = String(r.items.length);
        item.iconPath = new v.ThemeIcon(
          { group: "folder", pins: "pinned", recent: "history" }[r.kind],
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
        item.command = {
          command: "shelfKR.open",
          title: "공식 Codex에서 열기",
          arguments: [r],
        };
        item.iconPath = new v.ThemeIcon(pinned ? "pinned" : "comment");
        item.tooltip = [
          r.name,
          r.cwd,
          new Date(r.updated * 1000).toLocaleString(),
        ].join("\n");
        const minutes = Math.floor((Date.now() / 1000 - r.updated) / 60);
        item.description =
          minutes < 1
            ? "방금"
            : minutes < 60
              ? minutes + "분"
              : minutes < 1440
                ? Math.floor(minutes / 60) + "시간"
                : Math.floor(minutes / 1440) + "일";
        if (v.workspace.getConfiguration("shelfKR").get("contextUsage")) {
          const c = r.context;
          item.description =
            (c ? c.percent + "% 사용" : "—") + " · " + item.description;
          item.tooltip +=
            "\n" +
            (c
              ? "마지막 컨텍스트 " +
                c.used.toLocaleString() +
                " / " +
                c.max.toLocaleString() +
                " 토큰"
              : "컨텍스트 기록 없음");
          if (c)
            item.iconPath = new v.ThemeIcon(
              pinned ? "pinned" : "comment",
              new v.ThemeColor(
                c.percent >= 90
                  ? "errorForeground"
                  : c.percent >= 75
                    ? "editorWarning.foreground"
                    : c.percent >= 50
                      ? "charts.blue"
                      : "charts.green",
              ),
            );
        }
        if (r.owner) {
          item.contextValue = "agent";
          item.iconPath = new v.ThemeIcon(
            r.status === "완료" ? "check" : "hubot",
          );
          item.description = [
            r.role,
            r.status || "상태 미확인",
            item.description,
          ]
            .filter(Boolean)
            .join(" · ");
          item.tooltip = [
            r.name,
            r.role,
            r.status || "상태 미확인",
            "읽기 전용",
            item.tooltip,
          ]
            .filter(Boolean)
            .join("\n");
          item.command.title = "하위 에이전트 기록 보기";
        }
        if (agents.has(r.id))
          item.description =
            "하위 " + agents.get(r.id).length + " · " + item.description;
      }
      return item;
    },
  };
  const mime = "application/vnd.code.tree.shelfkr.list";
  const dragSession = randomUUID();
  const dragAndDropController = {
    dragMimeTypes: [mime],
    dropMimeTypes: [mime],
    handleDrag([row], transfer) {
      if (!row || row.owner || (row.kind && row.kind !== "group")) return;
      const { id, parent, kind } = row;
      transfer.set(
        mime,
        new v.DataTransferItem({ dragSession, id, parent, kind }),
      );
    },
    async handleDrop(target, transfer, token) {
      const source = transfer.get(mime)?.value;
      if (token.isCancellationRequested || source?.dragSession !== dragSession)
        return;
      if (
        !source.kind &&
        !roots()
          .find((g) => g.id === source.parent)
          ?.items.some((r) => r.id === source.id)
      )
        return;
      if (drop(state, source, target)) {
        await ctx.workspaceState.update("layout2", state);
        event.fire();
      }
    },
  };
  const view = v.window.createTreeView("shelfKR.list", {
    treeDataProvider: provider,
    dragAndDropController,
    showCollapseAll: true,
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
  const panel = dashboard.register(ctx, v, server, (s) => {
    compact = s;
    describe();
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
      if (v.workspace.getConfiguration("shelfKR").get("contextUsage"))
        await readUsage(combined);
      else for (const row of combined) delete row.file;
      if (disposed) return;
      rows = next;
      agents = require("./agents").children(
        rows,
        related,
        settings.get("hideCompletedAgents"),
      );
      const previous = index;
      index = new Map([...agents.values()].flat().map((x) => [x.id, x]));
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
      event.fire();
    })()
      .catch((e) => {
        if (!disposed) {
          rows = [];
          agents.clear();
          index.clear();
          view.description = undefined;
          view.message = "목록 조회 실패 · " + e.message;
          event.fire();
        }
        connection?.stop();
      })
      .finally(() => {
        loading = undefined;
      });
    return loading;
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
      return;
    }
    const uri = v.Uri.parse(route(row.id));
    await official.activate();
    await v.commands.executeCommand("vscode.openWith", uri, editor, {
      viewColumn: v.ViewColumn.One,
      preview: false,
      preserveFocus: false,
    });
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
    else state.groups.push({ id: randomUUID(), name, ids: [] });
    return group || state.groups.at(-1);
  }
  async function handle(id, r) {
    if (Object.hasOwn(dashboard.commands, id)) return panel.action(id);
    if (id === "update") return update(true);
    if (id === "refresh") return refresh();
    if (id === "fresh")
      return v.commands.executeCommand("chatgpt.newCodexPanel");
    if (id === "open") return open(r);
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
      const list = group
        ? state.groups
        : state.groups.find((g) => g.id === r.parent)?.ids || state.pins;
      move(list, group || r.id, id === "up" ? -1 : 1);
    }
    await ctx.workspaceState.update("layout2", state);
    event.fire();
  }
  for (const { command } of require("./package.json").contributes.commands)
    ctx.subscriptions.push(
      v.commands.registerCommand(command, (r) =>
        handle(command.split(".")[1], r).catch((e) =>
          v.window.showErrorMessage("Codex 확장서랍 · " + e.message),
        ),
      ),
    );
  const timer = setInterval(() => {
    if (view.visible) refresh();
  }, 15000);
  ctx.subscriptions.push(
    view,
    event,
    view.onDidChangeVisibility((e) => {
      if (e.visible) refresh();
    }),
    v.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("shelfKR")) refresh();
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
  if (view.visible) refresh();
  if (ctx.extensionMode === v.ExtensionMode.Test)
    return {
      refresh,
      list: () => rows,
      roots,
      provider,
      dragAndDropController,
    };
}
module.exports = { activate };
