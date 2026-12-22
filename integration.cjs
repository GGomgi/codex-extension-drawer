const v = require("vscode");
const assert = require("node:assert/strict");
exports.run = async () => {
  const ext = v.extensions.getExtension("local-shelf.thread-shelf-kr");
  const api = await ext.activate();
  await v.commands.executeCommand("shelfKR.list.focus");
  await api.refresh();
  assert.equal(api.list().length, 27);
  console.log("SHELF_COUNT", api.list().length);
  const row = api.list().find((r) => r.name === "테스트 질문");
  assert.ok(row, "missing synthetic conversation");
  assert.equal(row.context?.percent, 50);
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
  assert.match(api.provider.getTreeItem(shortcutJob).description, /방금|초/);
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
  console.log("SHELF_RUNNING_OK");
  append({ type: "agent_message", message: "새 테스트 답변" });
  append({
    type: "task_complete",
    turn_id,
    last_agent_message: "새 테스트 답변",
  });
  await api.refresh();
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
  await v.commands.executeCommand("shelfKR.pin", row);
  assert.equal(api.roots().find((s) => s.id === "pins").items[0].id, row.id);
  const transfer = new v.DataTransfer();
  api.dragAndDropController.handleDrag([{ ...row, parent: "pins" }], transfer);
  await api.dragAndDropController.handleDrop(
    api.roots().find((s) => s.id === "recent"),
    transfer,
    { isCancellationRequested: false },
  );
  assert.equal(api.roots().find((s) => s.id === "pins").items.length, 0);
  console.log("SHELF_DROP_OK");
  assert.equal(api.roots().find((s) => s.id === "recent").items.length, 27);
  await v.commands.executeCommand("shelfKR.open", row);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const input = v.window.tabGroups.activeTabGroup.activeTab.input;
  console.log("SHELF_EDITOR", input.viewType, input.uri?.toString());
  assert.equal(input.viewType, "chatgpt.conversationEditor");
  assert.equal(input.uri.toString(), "openai-codex://route/local/" + row.id);
  console.log("SHELF_OK");
};
