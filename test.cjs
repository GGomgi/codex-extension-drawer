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
const { select, download, register } = require("./updates");
const bytes = Buffer.from("example");
const asset = {
  name: "codex-extension-drawer-0.10.0.vsix",
  size: bytes.length,
  id: 31,
  digest:
    "sha256:" +
    require("node:crypto").createHash("sha256").update(bytes).digest("hex"),
};
const release = { tag_name: "v0.10.0", assets: [asset] };
test("stable upgrades only, exact asset, digest required", () => {
  assert.equal(select(release, "0.9.0").next, "0.10.0");
  assert.equal(select(release, "0.10.0"), undefined);
  assert.equal(select(release, "1.0.0"), undefined);
  for (const change of [
    { draft: true },
    { prerelease: true },
    { assets: [] },
    { assets: [{ ...asset, digest: null }] },
  ])
    assert.throws(() => select({ ...release, ...change }, "0.3.0"));
});
test("private asset redirect drops auth and rejects corrupt bytes", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (String(url).startsWith("https://api.github.com/")) {
      assert.equal(opts.headers.Authorization, "Bearer fixture");
      return Response.redirect(
        "https://release-assets.githubusercontent.com/file",
      );
    }
    assert.equal(opts.headers, undefined);
    return new Response(bytes);
  });
  assert.deepEqual(await download(asset, "fixture"), bytes);
  await assert.rejects(
    download({ ...asset, digest: "sha256:" + "1".repeat(64) }, "fixture"),
    /검증/,
  );
});
test("manual approval installs verified bytes and cleans up on remote workspace", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("/latest") ? Response.json(release) : new Response(bytes),
  );
  const events = [];
  const ctx = {
    globalState: { update: async () => {} },
    secrets: { get: async () => "fixture" },
    subscriptions: [],
    globalStorageUri: "remote",
  };
  const v = {
    workspace: {
      getConfiguration: () => ({ get: () => true }),
      fs: {
        createDirectory: async () => {},
        writeFile: async (_, data) => {
          assert.deepEqual(data, bytes);
          events.push("write");
        },
        delete: async () => events.push("delete"),
      },
    },
    Uri: { joinPath: (p, n) => p + "/" + n },
    window: { showInformationMessage: async () => "업데이트" },
    commands: {
      executeCommand: async (cmd, uri) => {
        assert.match(uri, /^remote\/.+\.vsix$/);
        events.push(cmd);
      },
    },
  };
  const check = register(ctx, v);
  try {
    await check(true);
    assert.deepEqual(events, [
      "write",
      "workbench.extensions.installExtension",
      "delete",
    ]);
  } finally {
    ctx.subscriptions.forEach((x) => x.dispose());
  }
});
