const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { route, readPages } = require("./history");
const { sections, toggle, move } = require("./model");
const a = randomUUID(),
  b = randomUUID(),
  c = randomUUID();
test("route validates IDs", () => {
  assert.equal(route(a), "openai-codex://route/local/" + a);
  assert.throws(() => route("../new"));
});
test("includes older pages, sorts by activity, deduplicates and ignores invalid ids", async () => {
  const list = await readPages(async (method, p) => {
    assert.equal(method, "thread/list");
    assert.equal(p.currentAccountOnly, true);
    return p.cursor
      ? { data: [{ id: b, updatedAt: 5, name: "둘" }, { id: a }] }
      : {
          data: [{ id: a, updatedAt: 2, preview: "하나" }, { id: "bad" }],
          nextCursor: "x",
        };
  });
  assert.deepEqual(
    list.map((x) => x.name),
    ["둘", "하나"],
  );
});
test("pinned order independent of recency, groups act as shortcuts", () => {
  const rows = [a, b, c].map((id) => ({ id }));
  const pins = toggle([a], c);
  move(pins, c, -1);
  const result = sections(rows, {
    groups: [{ name: "개발", ids: [b, c] }],
    pins,
  });
  assert.deepEqual(
    result.map((s) => s.items.map((x) => x.id)),
    [[b, c], [c, a], [b]],
  );
  assert.deepEqual(toggle(pins, c), [a]);
});
