const v = require("vscode");
const assert = require("node:assert/strict");
exports.run = async () => {
  const ext = v.extensions.getExtension("local-shelf.thread-shelf");
  const api = await ext.activate();
  await api.refresh();
  const row = api.list().find((r) => r.name === "테스트 질문");
  assert.ok(row, "missing synthetic conversation");
  await v.commands.executeCommand("shelfKR.open", row);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const input = v.window.tabGroups.activeTabGroup.activeTab.input;
  console.log("SHELF_EDITOR", input.viewType, input.uri?.toString());
  assert.equal(input.viewType, "chatgpt.conversationEditor");
  assert.equal(input.uri.toString(), "openai-codex://route/local/" + row.id);
  console.log("SHELF_OK");
};
