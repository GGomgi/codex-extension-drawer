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
  await v.commands.executeCommand("shelfKR.open", children[0]);
  const record = v.window.activeTextEditor.document;
  assert.equal(record.uri.scheme, "drawer-agent");
  assert.match(record.getText(), /하위 작업 결과/);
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
