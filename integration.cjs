const v = require("vscode");
const assert = require("node:assert/strict");
exports.run = async () => {
  const ext = v.extensions.getExtension("local-shelf.thread-shelf-kr");
  const api = await ext.activate();
  const commands = await v.commands.getCommands(true);
  for (const id of ["shelfKR.openUsage", "shelfKR.openAccount"])
    assert.ok(commands.includes(id), "missing " + id);
  console.log("SHELF_USAGE_COMMANDS_OK");
  await v.commands.executeCommand("shelfKR.list.focus");
  await api.refresh();
  assert.equal(api.list().length, 27);
  console.log("SHELF_COUNT", api.list().length);
  const row = api.list().find((r) => r.name === "테스트 질문");
  assert.ok(row, "missing synthetic conversation");
  assert.equal(row.context?.percent, 50);
  const longTitle = "대화 제목이 길어져도 첫 부분 확인 ".repeat(8);
  const longItem = api.provider.getTreeItem({ ...row, name: longTitle });
  assert.equal(longItem.label, longTitle);
  assert.equal(longItem.remaining, "50%");
  assert.ok(longItem.time);
  const menu = await measure(api, row);
  await checkSections(api);
  assert.ok(longItem.tooltip.includes(longTitle));
  assert.equal(row.name, "테스트 질문");
  const children = api.provider.getChildren({ ...row, parent: "recent" });
  assert.equal(children.length, 2);
  assert.equal(children[0].status, "완료");
  assert.equal(api.provider.getTreeItem(row).collapsibleState, 1);
  const fs = require("node:fs");
  const home = process.env.CODEX_HOME;
  assert.match(home, /shelf-test-/);
  const dir = home + "/sessions/2026/12/20/";
  const log =
    dir + fs.readdirSync(dir).find((n) => n.endsWith(row.id + ".jsonl"));
  const append = (payload) =>
    fs.appendFileSync(
      log,
      JSON.stringify({
        timestamp: new Date().toISOString(),
        type: "event_msg",
        payload,
      }) + "\n",
    );
  const turn_id = require("node:crypto").randomUUID();
  append({ type: "task_started", turn_id });
  const description = () =>
    api.provider.getTreeItem(api.list().find((x) => x.id === row.id))
      .description;
  await api.refresh();
  assert.match(description(), /진행 중/);
  const jobs = api.provider.getChildren()[0];
  assert.equal(jobs.id, "running");
  const shortcutJob = api.provider.getChildren(jobs)[0];
  assert.equal(shortcutJob.id, row.id);
  assert.match(api.provider.getTreeItem(shortcutJob).time, /^(방금|[0-9]+초)/);
  assert.ok(
    api
      .roots()
      .find((x) => x.id === "recent")
      .items.some((r) => r.id === row.id),
  );
  await v.commands.executeCommand("shelfKR.toggleRunning");
  try {
    assert.ok(!api.roots().some((x) => x.id === "running"));
  } finally {
    await v.commands.executeCommand("shelfKR.toggleRunning");
  }
  const other = api.list().find((r) => r.id !== row.id);
  const otherLog = dir + fs.readdirSync(dir).find((n) => n.endsWith(other.id + ".jsonl"));
  const otherTurn = require("node:crypto").randomUUID();
  const otherEvent = (type) => fs.appendFileSync(otherLog, JSON.stringify({
    timestamp: new Date().toISOString(),
    type: "event_msg",
    payload: { type, turn_id: otherTurn },
  }) + "\n");
  await v.commands.executeCommand("shelfKR.pin", other);
  otherEvent("task_started");
  // One large record pushes the second start out of the context tail.
  fs.appendFileSync(otherLog, JSON.stringify({
    timestamp: new Date().toISOString(),
    type: "event_msg",
    payload: { type: "agent_message", phase: "commentary", message: "x".repeat(900000) },
  }) + "\n");
  await api.refresh();
  const running = () => api.roots().find((s) => s.id === "running")?.items || [];
  assert.deepEqual(new Set(running().map((r) => r.id)), new Set([row.id, other.id]));
  await checkSpinners(api, ["recent/" + row.id, "pins/" + other.id,
    "running/" + row.id, "running/" + other.id]);
  otherEvent("task_complete");
  await api.refresh();
  assert.deepEqual(running().map((r) => r.id), [row.id]);
  await checkSpinners(api, ["recent/" + row.id, "running/" + row.id]);
  await v.commands.executeCommand("shelfKR.unpin", other);
  console.log("SHELF_CONCURRENT_OK");
  console.log("SHELF_RUNNING_OK");
  append({ type: "agent_message", message: "새 테스트 답변" });
  append({
    type: "task_complete",
    turn_id,
    last_agent_message: "새 테스트 답변",
  });
  await api.refresh();
  await checkSpinners(api, []);
  assert.match(description(), /새 답변/);
  assert.ok(!api.roots().some((x) => x.id === "running"));
  assert.doesNotMatch(description(), /완료/);
  const current = api.list().find((x) => x.id === row.id);
  current.status = "답변 대기";
  const attention = api.provider.getChildren()[0];
  assert.equal(attention.kind, "attention");
  const shortcut = api.provider.getChildren(attention)[0];
  const waitItem = api.provider.getTreeItem(shortcut);
  assert.match(waitItem.label, /답변 대기/);
  assert.equal(waitItem.iconPath.id, "question");
  current.status = "승인 대기";
  assert.equal(api.provider.getTreeItem(current).iconPath.id, "bell");
  current.status = "완료";
  assert.ok(!api.roots().some((x) => x.id === "attention"));
  console.log("SHELF_ATTENTION_OK");
  await v.commands.executeCommand("shelfKR.markAll");
  assert.doesNotMatch(description(), /새 답변/);
  console.log("SHELF_ACTIVITY_OK");
  await v.commands.executeCommand("shelfKR.open", children[0]);
  const record = v.window.activeTextEditor.document;
  assert.equal(record.uri.scheme, "drawer-agent");
  assert.equal(api.statusText(), "컨텍스트 —");
  assert.match(record.getText(), /하위 작업 결과/);
  assert.match(await api.search(children[0], "하위 작업"), /하위 작업 결과/);
  assert.doesNotMatch(api.provider.getTreeItem(row).description, /하위/);
  await v.commands.executeCommand("shelfKR.changeMode");
  try {
    assert.match(api.provider.getTreeItem(row).description, /하위 2\/2/);
  } finally {
    await v.commands.executeCommand("shelfKR.changeMode");
  }
  console.log("SHELF_AGENT_OK", children.length);
  await v.commands.executeCommand("shelfKR.usage.focus");
  await v.commands.executeCommand("shelfKR.usageRefresh");
  console.log("SHELF_USAGE_OK");
  await v.commands.executeCommand("shelfKR.pin", menu);
  assert.equal(api.roots().find((s) => s.id === "pins").items[0].id, row.id);
  await api.listView.webview.postMessage({ type: "testDrop", key: "pins/" + row.id });
  await until(() => !api.roots().find((s) => s.id === "pins").items.length);
  assert.equal(api.roots().find((s) => s.id === "pins").items.length, 0);
  console.log("SHELF_DROP_OK");
  assert.equal(api.roots().find((s) => s.id === "recent").items.length, 27);
  await api.listView.webview.postMessage({ type: "testOpen", key: "recent/" + row.id });
  await until(() => v.window.tabGroups.activeTabGroup.activeTab?.input?.viewType === "chatgpt.conversationEditor");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const input = v.window.tabGroups.activeTabGroup.activeTab.input;
  console.log("SHELF_EDITOR", input.viewType, input.uri?.toString());
  assert.equal(input.viewType, "chatgpt.conversationEditor");
  assert.equal(input.uri.toString(), "openai-codex://route/local/" + row.id);
  assert.equal(api.statusText(), "컨텍스트 50% 남음");
  append({
    type: "token_count",
    info: { last_token_usage: { total_tokens: 39 }, model_context_window: 100 },
  });
  await api.refresh();
  assert.equal(api.statusText(), "컨텍스트 61% 남음");
  const refreshed = api.list().find((x) => x.id === row.id);
  assert.equal(api.provider.getTreeItem(refreshed).label, row.name);
  assert.equal(api.provider.getTreeItem(refreshed).remaining, "61%");
  const config = v.workspace.getConfiguration("shelfKR");
  const previous = config.inspect("contextUsage").globalValue;
  try {
    await config.update("contextUsage", false, v.ConfigurationTarget.Global);
    await api.refresh();
    assert.doesNotMatch(api.statusText(), /컨텍스트/);
    assert.equal(api.provider.getTreeItem(refreshed).remaining, "");
  } finally {
    await config.update("contextUsage", previous, v.ConfigurationTarget.Global);
  }
  await api.refresh();
  assert.equal(api.statusText(), "컨텍스트 61% 남음");
  const plain = await v.workspace.openTextDocument({ content: "일반 문서" });
  await v.window.showTextDocument(plain);
  assert.doesNotMatch(api.statusText(), /컨텍스트/);
  console.log("SHELF_REMAINING_OK");
  console.log("SHELF_OK");
};

// Run inside the real VS Code webview, with a synthetic session only.
function probe(api) {
  const tree = document.getElementById("tree");
  window.addEventListener("message", ({ data }) => {
    if (data.type === "clickFavorite") {
      const row = tree.querySelector('[data-key="' + data.key + '"]');
      const button = row.querySelector('[data-action="pin"],[data-action="unpin"]');
      const path = button.querySelector("path");
      api.postMessage({
        type: "favoriteAction", action: button.dataset.action, title: button.title,
        label: button.getAttribute("aria-label"), fill: getComputedStyle(path).fill,
        shape: path.getAttribute("d"),
      });
      button.click();
      return;
    }
    if (data.type === "favorites") {
      const stars = [...tree.querySelectorAll(".icon.favorite")].map((el) => {
        const row = el.closest(".row");
        const box = el.getBoundingClientRect();
        return { key: row.dataset.key, size: [box.width, box.height], fill: getComputedStyle(el).fill };
      });
      api.postMessage({ type: "favoriteReport", stars });
      return;
    }
    if (data.type === "chooseSort") {
      const button = tree.querySelector('[data-key="' + data.key + '"] .section-menu');
      const menu = document.querySelector("#sort-menu");
      const sample = tree.cloneNode(false);
      sample.style.cssText = "position:fixed;top:0;left:0;visibility:hidden";
      sample.append(button.closest(".row").cloneNode(true));
      document.body.append(sample);
      const widths = [340, 160].map((width) => {
        sample.style.width = width + "px";
        const trigger = sample.querySelector(".section-menu");
        return [trigger.querySelector("span")?.offsetWidth > 0, trigger.querySelector("svg").getBoundingClientRect().width > 0];
      });
      sample.remove();
      button.click();
      requestAnimationFrame(() => {
        const choice = menu.querySelector('[value="' + data.mode + '"]');
        const checked = menu.querySelector('[aria-checked=true]')?.value;
        const open = menu.matches(":popover-open");
        const child = tree.querySelector('[data-parent="' + data.key + '"]');
        const ctx = JSON.parse(child?.dataset.vscodeContext || "{}");
        choice.click();
        api.postMessage({ type: "sortReport", open, checked, widths, auto: !!ctx.shelfAutoOrder });
      });
      return;
    }
    if (data.type === "spinners") {
      const spins = [...tree.querySelectorAll("[data-thread] .spin")].map((icon) => ({
        key: icon.closest(".row").dataset.key,
        green: icon.style.color.includes("charts-green"),
        rotating: getComputedStyle(icon).animationName === "spin",
      }));
      api.postMessage({ type: "spinReport", spins });
      return;
    }
    if (!["measure", "testDrop", "testOpen"].includes(data.type)) return;
    try {
      const row = [...tree.children].find((r) => r.dataset.key === data.key);
      if (!row) throw Error("missing " + data.key);
      if (data.type === "testOpen") {
        row.querySelector(".title").click();
        return;
      }
      if (data.type === "testDrop") {
        const recent = tree.querySelector('[data-key="recent"]');
        const dataTransfer = new DataTransfer();
        for (const [target, type] of [[row, "dragstart"], [recent, "dragover"], [recent, "drop"], [row, "dragend"]])
          target.dispatchEvent(new DragEvent(type, { bubbles: true, dataTransfer }));
        return;
      }
      const sample = tree.cloneNode(false);
      sample.style.cssText = "position:fixed;top:0;left:0;visibility:hidden";
      document.body.append(sample);
      const clone = row.cloneNode(true);
      sample.append(clone);
      const title = clone.querySelector(".title");
      const percent = clone.querySelector(".percent");
      const time = clone.querySelector(".time");
      const original = [title.textContent, percent.textContent, time.textContent];
      title.textContent = "아주 긴 제목 테스트 ".repeat(20);
      percent.textContent = "100%";
      time.textContent = "23시간59분";
      const short = row.cloneNode(true);
      short.querySelector(".title").textContent = "짧은 대화";
      short.querySelector(".percent").textContent = "9%";
      short.querySelector(".time").textContent = "2일";
      sample.append(short);
      const sizes = [420, 270, 210, 186, 160, 130].map((width) => {
        sample.style.width = width + "px";
        const [t, p, h] = [title, percent, time].map((x) => x.getBoundingClientRect());
        return {
          width, title: t.width, pct: p.width, time: h.width,
          aligned: p.right === short.querySelector(".percent").getBoundingClientRect().right
            && h.right === short.querySelector(".time").getBoundingClientRect().right,
          twoLines: t.bottom <= p.top,
          clipped: title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === "ellipsis",
          order: (t.right <= p.left || t.bottom <= p.top) && p.right <= h.left && h.right <= width + 0.5,
          fits: percent.scrollWidth <= percent.clientWidth && time.scrollWidth <= time.clientWidth,
        };
      });
      sample.remove();
      api.postMessage({ type: "measurements", original, sizes, menu: JSON.parse(row.dataset.vscodeContext) });
    } catch (error) {
      api.postMessage({ type: "measurements", error: error.message });
    }
  });
}
async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error("목록 응답 시간 초과");
}
async function measure(api, row) {
  await until(() => api.listView.webview);
  const web = api.listView.webview;
  let mounted = false, report;
  const listener = web.onDidReceiveMessage((data) => {
    if (data.type === "ready") mounted = true;
    if (data.type === "measurements") report = data;
  });
  try {
    web.html = require("./listView").html().replace(
      "const api = acquireVsCodeApi();",
      () => "const api = acquireVsCodeApi();(" + probe.toString() + ")(api);",
    );
    await until(() => mounted);
    const key = "recent/" + row.id;
    await web.postMessage({ type: "measure", key });
    await until(() => report);
    assert.ifError(report.error);
    assert.equal(report.menu.shelfKey, key);
    assert.equal(report.original[0], row.name);
    assert.equal(report.original[1], "50%");
    assert.ok(report.original[2]);
    console.log("SHELF_LAYOUT", JSON.stringify(report.sizes));
    for (const size of report.sizes) {
      assert.ok(size.clipped && size.order && size.fits && size.aligned);
      assert.equal(size.twoLines, size.width <= 185);
      assert.ok(size.pct > 10 && size.time > 10);
    }
    assert.ok(report.sizes[0].title > report.sizes[2].title);
    return report.menu;
  } finally {
    listener.dispose();
  }
}

async function checkSections(api) {
  const web = api.listView.webview;
  const section = (key) => api.roots().flatMap((s) => s.kind === "groups" ? s.items : [s]).find((s) => s.id === key);
  const ids = (key = "pins") => section(key).items.map((r) => r.id);
  // The fixture files can all be indexed in the same second.
  const [oldest, newest] = api.list();
  oldest.updated = newest.updated - 60;
  let report, stars, action;
  const listener = web.onDidReceiveMessage((data) => {
    if (data.type === "sortReport") report = data;
    if (data.type === "favoriteReport") stars = data.stars;
    if (data.type === "favoriteAction") action = data;
  });
  async function clickFavorite(parent, pin) {
    action = undefined;
    await web.postMessage({ type: "clickFavorite", key: parent + "/" + newest.id });
    const destination = (pin ? "pins/" : "recent/") + newest.id;
    await until(() => action && api.listView.lookup(destination));
    assert.equal(action.action, pin ? "pin" : "unpin");
    assert.equal(action.title, pin ? "즐겨찾기에 추가" : "즐겨찾기에서 제거");
    assert.equal(action.label, action.title);
    assert.equal(action.fill, "none");
    assert.deepEqual(ids("g1"), [oldest.id, newest.id]);
    return action.shape;
  }
  async function choose(mode, key = "pins") {
    const previous = section(key).mode;
    report = undefined;
    await web.postMessage({ type: "chooseSort", mode, key });
    await until(() => report && section(key).mode === mode);
    assert.ok(report.open);
    assert.equal(report.checked, previous);
    assert.equal(report.auto, previous === "activity");
    assert.deepEqual(report.widths, [[previous !== "show", true], [false, true]]);
  }
  try {
    api.layout.groups = [
      { id: "g1", name: "포털 개발", ids: [oldest.id, newest.id], color: "green" },
      { id: "g2", name: "기타", ids: api.list().slice(2).map((r) => r.id) },
    ];
    await v.commands.executeCommand("shelfKR.pin", oldest);
    await v.commands.executeCommand("shelfKR.pin", newest);
    assert.deepEqual(ids(), [oldest.id, newest.id]);
    assert.deepEqual(api.provider.getChildren().slice(-3).map((r) => r.id), ["pins", "groups", "recent"]);
    await web.postMessage({ type: "favorites" });
    await until(() => stars);
    const expected = ["pins", ...["pins", "g1"].flatMap((key) => ids().map((id) => key + "/" + id))];
    assert.deepEqual(stars.map((s) => s.key), expected);
    for (const star of stars) {
      assert.equal(star.fill, "none");
      assert.deepEqual(star.size, star.key === "pins" ? [14, 14] : [11, 11]);
    }
    console.log("SHELF_FAVORITES_OK");
    const minus = await clickFavorite("g1", false);
    assert.deepEqual(ids(), [oldest.id]);
    const plus = await clickFavorite("recent", true);
    assert.deepEqual(ids(), [oldest.id, newest.id]);
    assert.notEqual(plus, minus);
    assert.equal(await clickFavorite("pins", false), minus);
    assert.equal(await clickFavorite("g1", true), plus);
    console.log("SHELF_FAVORITE_ACTIONS_OK");
    await choose("activity", "g1");
    assert.deepEqual(ids("g1"), [newest.id, oldest.id]);
    assert.deepEqual(ids(), [oldest.id, newest.id]);
    assert.equal(section("g2").mode, "manual");
    await v.commands.executeCommand("shelfKR.down", { ...oldest, parent: "g1" });
    await web.postMessage({ type: "testOpen", key: "groups" });
    await until(() => api.layout.groupsCollapsed);
    await choose("hide", "recent");
    assert.equal(ids("recent").length, 0);
    await choose("show", "recent");
    assert.equal(ids("recent").length, 25);
    await web.postMessage({ type: "testOpen", key: "groups" });
    await until(() => !api.layout.groupsCollapsed);
    await choose("manual", "g1");
    assert.deepEqual(ids("g1"), [oldest.id, newest.id]);
    console.log("SHELF_GROUPS_OK");
    await choose("activity");
    assert.deepEqual(ids(), [newest.id, oldest.id]);
    oldest.updated = newest.updated + 60;
    api.listView.update();
    assert.deepEqual(ids(), [oldest.id, newest.id]);
    await v.commands.executeCommand("shelfKR.down", { ...oldest, parent: "pins" });
    await api.refresh();
    await choose("manual");
    assert.deepEqual(ids(), [oldest.id, newest.id]);
    console.log("SHELF_PIN_SORT_OK");
  } finally {
    listener.dispose();
    api.layout.groups = [];
    await v.commands.executeCommand("shelfKR.unpin", oldest);
    await v.commands.executeCommand("shelfKR.unpin", newest);
  }
}

async function checkSpinners(api, keys) {
  const web = api.listView.webview;
  let spins;
  const listener = web.onDidReceiveMessage((data) => {
    if (data.type === "spinReport") spins = data.spins;
  });
  try {
    await web.postMessage({ type: "spinners" });
    await until(() => spins);
    assert.deepEqual(spins.map((s) => s.key).sort(), keys.sort());
    for (const spin of spins) assert.ok(spin.green && spin.rotating);
  } finally {
    listener.dispose();
  }
}
