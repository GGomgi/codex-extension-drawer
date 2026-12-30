const { randomBytes } = require("node:crypto");
const listClient = require("./listClient");
const { shortcut } = require("./presentation");

// Keep the full rows on the extension host. Only display fields cross into the
// webview, and all actions resolve against the latest snapshot.
function snapshot(provider) {
  const lookup = new Map();
  function project(row) {
    const item = provider.getTreeItem(row);
    const key = item.id;
    lookup.set(key, row);
    const entry = {
      key,
      label: item.label,
      section: item.contextValue,
      icon: item.iconPath.id,
      color: item.iconPath.color?.id,
      hint: item.tooltip,
      description: item.description,
    };
    if (row.kind === "groups") entry.collapsed = row.collapsed;
    if (row.kind === "pins" || row.kind === "group" || row.kind === "recent")
      entry.mode = row.mode;
    if (!row.kind) {
      entry.thread = row.id;
      entry.remaining = item.remaining;
      entry.time = item.time;
    }
    if (item.collapsibleState)
      entry.children = provider.getChildren(row).map(project);
    return entry;
  }
  return { roots: provider.getChildren().map(project), lookup };
}

function html() {
  const nonce = randomBytes(18).toString("base64");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
*{box-sizing:border-box}
body{padding:0;margin:0;color:var(--vscode-foreground);font:var(--vscode-font-size) var(--vscode-font-family);user-select:none}
#message{padding:6px 12px;white-space:pre-wrap;overflow-wrap:anywhere}
#message:empty{display:none}
#tree{display:grid;grid-template-columns:minmax(0,1fr) max-content max-content;container-type:inline-size;outline:none}
.row{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:center;min-height:1.7em;cursor:pointer;white-space:nowrap;outline:none}
.row:hover{background:var(--vscode-list-hoverBackground);color:var(--vscode-list-hoverForeground)}
.row[aria-selected=true]{background:var(--vscode-list-inactiveSelectionBackground);color:var(--vscode-list-inactiveSelectionForeground)}
.row:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.row[aria-selected=true]:focus{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
.row.over{box-shadow:inset 0 2px var(--vscode-focusBorder)}
.main{display:flex;align-items:center;min-width:0;overflow:hidden;padding-left:calc(4px + min(var(--level),4) * 11px)}
.group .main{grid-column:1/-1;padding-right:8px}
.group .detail{flex:none}
.title{min-width:0;overflow:hidden;text-overflow:ellipsis}
.detail{font-size:.93em;opacity:.78;overflow:hidden;text-overflow:ellipsis;margin-left:6px}
.title,.detail{unicode-bidi:isolate}
.value{color:var(--vscode-descriptionForeground);font-variant-numeric:tabular-nums;text-align:right;font-size:.95em}
.value:not(:empty){padding-left:9px}
.time{padding-right:10px}
.row:focus .value{color:inherit}
svg{width:16px;height:16px;flex:none;display:block}
.icon{margin:0 5px 0 1px}
/* Keep the 16px slot so changing from a star to a status icon never moves the title. */
.icon.favorite{transform:scale(calc(14 / 16))}
[data-thread] .icon.favorite{transform:scale(calc(11 / 16));stroke-width:1.5}
[aria-selected=false] .icon.favorite{color:var(--vscode-descriptionForeground)}
.twist{width:16px;flex:none}
[aria-expanded=true] .twist svg{transform:rotate(90deg)}
.spin{animation:spin 1.6s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
.actions{margin-left:auto;display:none;flex:none}
@container (min-width:256px){
 .row:hover .actions,.row:focus-within .actions{display:flex}
}
button{display:grid;place-items:center;color:inherit;background:none;border:0;padding:2px;cursor:pointer;border-radius:3px}
button:hover{background:var(--vscode-toolbar-hoverBackground)}
button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.section-menu{display:flex;gap:4px;flex:none;margin-left:auto;padding:2px 4px;color:var(--vscode-descriptionForeground);font:inherit;font-size:.9em}
.section-menu:hover,.section-menu:focus-visible,.row:focus .section-menu{color:inherit}
.section-menu.filtered{color:var(--vscode-textLink-foreground)}
#sort-menu{position:fixed;inset:auto;margin:0;padding:4px;max-width:100vw;max-height:100vh;border:1px solid var(--vscode-menu-border,var(--vscode-contrastBorder,transparent));border-radius:5px;box-shadow:0 2px 8px var(--vscode-widget-shadow);background:var(--vscode-menu-background,var(--vscode-editorWidget-background));color:var(--vscode-menu-foreground,var(--vscode-foreground))}
#sort-menu button{display:flex;width:100%;gap:5px;padding:5px 8px;font:inherit;text-align:left;word-break:keep-all}
#sort-menu button:hover,#sort-menu button:focus-visible{background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground));color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground))}
#sort-menu [aria-checked=false] svg{visibility:hidden}
@container (max-width:230px){.section-menu span{display:none}}
@container (max-width:255px){
 .main{padding-left:calc(1px + min(var(--level),2) * 5px)}
 .icon{margin-right:3px}
 .value:not(:empty){padding-left:5px}
 .time{padding-right:5px}
}
@container (max-width:185px){
 .main{padding-left:0}
 .row:not([aria-expanded]) .twist{display:none}
 .value{font-size:.9em}
 .row:not(.group) .main{grid-column:1/-1;min-height:1.5em}
 .row:not(.group) .value{grid-row:2;line-height:1.3}
 .row:not(.group) .percent{grid-column:1/3}
 .row:not(.group) .time{grid-column:3}
}
</style></head><body><div id="message" role="status"></div>
<div id="tree" role="tree" aria-label="대화 목록"></div>
<div id="sort-menu" popover="auto" role="menu" aria-label="대화 목록 옵션">
  <button role="menuitemradio"></button>
  <button role="menuitemradio"></button>
</div>
<script nonce="${nonce}">(${listClient.toString()})();</script></body></html>`;
}

function register(ctx, v, provider, { moveRow, setSectionMode, setGroupsCollapsed, selectedId, onVisibility }) {
  let view, description, message, ready = false, lookup = new Map();
  function send(data) {
    if (ready && view?.visible) void view.webview.postMessage(data);
  }
  function update() {
    if (!ready || !view?.visible) return;
    const next = snapshot(provider);
    lookup = next.lookup;
    send({ type: "rows", roots: next.roots, message, selected: selectedId() });
  }
  async function receive(data) {
    if (data?.type === "ready") {
      ready = true;
      update();
      return;
    }
    const row = lookup.get(data?.key);
    if (!row) return;
    if (data.type === "sectionMode") {
      if ((row.kind === "recent" && ["show", "hide"].includes(data.mode)) ||
          (["pins", "group"].includes(row.kind) && ["manual", "activity"].includes(data.mode)))
        await setSectionMode(row, data.mode);
    } else if (data.type === "groupsCollapsed" && row.kind === "groups" &&
               typeof data.collapsed === "boolean") {
      await setGroupsCollapsed(data.collapsed);
    } else if (data.type === "drop") {
      const target = lookup.get(data.target);
      if (target) await moveRow(row, target);
    } else if (data.type === "open" && !row.kind) {
      await v.commands.executeCommand("shelfKR.open", row);
    } else if (["pin", "unpin", "group"].includes(data.type) &&
               !row.kind && !row.owner && !shortcut(row.parent)) {
      await v.commands.executeCommand("shelfKR." + data.type, row);
    }
  }
  ctx.subscriptions.push(v.window.registerWebviewViewProvider("shelfKR.list", {
    resolveWebviewView(panel) {
      view = panel;
      ready = false;
      panel.description = description;
      panel.webview.options = { enableScripts: true, localResourceRoots: [] };
      const listener = panel.webview.onDidReceiveMessage((data) => {
        if (view === panel)
          receive(data).catch((e) => v.window.showErrorMessage("확장서랍 · " + e.message));
      });
      panel.onDidChangeVisibility(() => {
        onVisibility(panel.visible);
        update();
      });
      panel.onDidDispose(() => {
        listener.dispose();
        if (view !== panel) return;
        view = undefined;
        lookup.clear();
        onVisibility(false);
      });
      panel.webview.html = html();
      onVisibility(panel.visible);
    },
  }, { webviewOptions: { retainContextWhenHidden: true } }));
  return {
    get visible() { return !!view?.visible; },
    get webview() { return view?.webview; },
    set description(value) {
      description = value;
      if (view) view.description = value;
    },
    set message(value) { message = value; },
    update,
    lookup: (key) => lookup.get(key),
    select: () => send({ type: "select", selected: selectedId() }),
    collapse: () => send({ type: "collapse" }),
  };
}
module.exports = { register, html, snapshot };
