const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { route, readPages } = require("./history");
const { sections, toggle, move } = require("./model");
const { releaseNotes } = require("./.github/release-notes.cjs");

test("release notes include only the exact version and its subsections", () => {
  const log = [
    "# 변경 기록", "## 0.11.10 · 2026-12-26", "다음 버전",
    "## 0.11.1 · 2026-12-26", "- 동시 실행", "### 안내", "목록 개선",
    "## 0.11.0 · 2026-12-25", "이전 버전",
  ].join("\r\n");
  const notes = releaseNotes(log, "0.11.1", "owner/repo");
  assert.match(notes, /^## v0\.11\.1 변경 사항\n\n- 동시 실행\n### 안내\n목록 개선/);
  assert.ok(notes.includes("https://github.com/owner/repo/blob/main/README.md#업데이트-내역"));
  assert.doesNotMatch(notes, /이전 버전|다음 버전/);
});

test("release notes reject missing, duplicate or empty entries", () => {
  const entry = "## 1.0.0 · 2026-12-26\n- 변경\n";
  assert.throws(() => releaseNotes(entry, "1.0.1", "owner/repo"), /정확히 하나/);
  assert.throws(() => releaseNotes(entry.repeat(2), "1.0.0", "owner/repo"), /정확히 하나/);
  assert.throws(() => releaseNotes("## 1.0.0\n\n## 0.9.0\n- 이전", "1.0.0", "owner/repo"), /비어/);
});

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
  assert.deepEqual(result.map((s) => s.name), ["즐겨찾기", "그룹", "최근 대화"]);
  assert.equal(result[1].collapsed, false);
  assert.equal(result[1].items[0].mode, "manual");
  assert.deepEqual(result[0].items.map((x) => x.id), [c, a]);
  assert.deepEqual(result[1].items[0].items.map((x) => x.id), [b, c]);
  assert.deepEqual(result[2].items.map((x) => x.id), [b]);
  assert.deepEqual(toggle(pins, c), [a]);
});
test("pinned activity sort follows updates and leaves the saved order and other sections intact", () => {
  const rows = [
    { id: "x", updated: 6 }, { id: b, updated: 5 }, { id: c, updated: 5 },
    { id: a, updated: 1 }, { id: "y", updated: 0 },
  ];
  const state = { groups: [{ id: "group", ids: [a, b] }], pins: [a, "hidden", c, b] };
  const lists = (s) => {
    const [favorites, groups, recent] = sections(rows, s);
    return [favorites, ...groups.items, recent].map((g) => g.items.map((r) => r.id));
  };
  const manual = [[a, c, b], [a, b], ["x", "y"]];
  assert.equal(sections(rows, state)[0].mode, "manual");
  assert.deepEqual(lists(state), manual);
  state.pinSort = "activity";
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(lists(restored), [[c, b, a], [a, b], ["x", "y"]]);
  rows[3].updated = 8;
  assert.deepEqual(lists(restored)[0], [a, c, b]);
  rows[2].updated = 12;
  assert.deepEqual(lists(restored)[0], [c, a, b]);
  restored.pinSort = "manual";
  assert.deepEqual(lists(restored), manual);
  assert.deepEqual(restored.pins, [a, "hidden", c, b]);
});
test("group sort is independent and the recent filter is reversible across overlapping groups", () => {
  const rows = [c, b, a].map((id, i) => ({ id, updated: 3 - i }));
  const state = { pins: [a], groupsCollapsed: true, hideGrouped: true, groups: [
    { id: "g1", color: "green", ids: [a, "missing", b], sortMode: "activity" },
    { id: "g2", ids: [a, b] },
  ] };
  const [, groups, recent] = sections(rows, state);
  assert.equal(groups.collapsed, true);
  assert.equal(groups.items[0].color, "green");
  assert.deepEqual(groups.items.map((g) => g.items.map((r) => r.id)), [[b, a], [a, b]]);
  assert.deepEqual(recent.items, [rows[0]]);
  state.groups[1].ids.push(c);
  assert.deepEqual(sections(rows, state)[2].items, []);
  state.hideGrouped = false;
  state.groups[0].sortMode = "manual";
  const restored = sections(rows, state);
  assert.deepEqual(restored[2].items, rows.slice(0, 2));
  assert.deepEqual(restored[1].items[0].items.map((r) => r.id), [a, b]);
  assert.deepEqual(state.groups[0].ids, [a, "missing", b]);
});
test("dropping in an activity-sorted group keeps manual positions and appends newcomers", () => {
  const { drop } = require("./model");
  const x = { id: "x", ids: [c] }, y = { id: "y", ids: [a, b], sortMode: "activity" };
  const state = { groups: [x, y], pins: [c] };
  const dest = { id: a, parent: "y" };
  assert.equal(drop(state, { id: b, parent: "y" }, dest), false);
  assert.ok(drop(state, { id: c, parent: "x" }, dest));
  assert.deepEqual(y.ids, [a, b, c]);
  assert.deepEqual(x.ids, []);
  assert.deepEqual(state.pins, [c]);
  assert.ok(drop(state, { id: "x", kind: "group" }, { id: "recent", kind: "recent" }));
  assert.deepEqual(state.groups, [y, x]);
});
test("activity sort guards manual positions while allowing new pins, unpinning and group moves", () => {
  const { drop } = require("./model");
  const group = { id: "g", ids: [a, b, c] };
  const state = { groups: [group], pins: [a, b], pinSort: "activity" };
  const first = { id: a, parent: "pins" };
  const second = { id: b, parent: "pins" };
  assert.equal(drop(state, second, first), false);
  assert.equal(drop(state, first, { id: "pins", kind: "pins" }), false);
  assert.equal(drop(state, { id: b, parent: "g" }, first), false);
  assert.ok(drop(state, { id: c, parent: "recent" }, first));
  assert.deepEqual(state.pins, [a, b, c]);
  assert.ok(drop(state, { id: c, parent: "g" }, { id: a, parent: "g" }));
  assert.deepEqual(group.ids, [c, a, b]);
  assert.ok(drop(state, first, { id: "recent", kind: "recent" }));
  assert.deepEqual(state.pins, [b, c]);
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
// Installer tests need a version newer than the running extension.
const [major, minor] = require("./package.json").version.split(".").map(Number);
const nextVersion = major + "." + (minor + 1) + ".0";
const upgrade = {
  tag_name: "v" + nextVersion,
  assets: [{ ...asset, name: "codex-extension-drawer-" + nextVersion + ".vsix" }],
};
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
    url.endsWith("/latest") ? Response.json(upgrade) : new Response(bytes),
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
const {
  latest,
  quotas,
  duration,
  coupons,
  instant,
  stamp,
  alerts,
  calendar,
} = require("./usage");
const { html } = require("./dashboard");
const zone = "Asia/Seoul",
  now = Date.parse("2027-01-03T00:00:00Z"),
  hour = 3600000;
const credit = (id, h) => ({
  id,
  status: "available",
  expiresAt: h == null ? null : (now + h * hour) / 1000,
});
const data = {
  rateLimits: {
    primary: {
      usedPercent: 6,
      windowDurationMins: 10080,
      resetsAt: (now + hour) / 1000,
    },
  },
  rateLimitResetCredits: {
    availableCount: 3,
    credits: [credit("a", 48), credit("b", 2), credit("c", null)],
  },
};
test("last context only, missing and compacted states", () => {
  const row = JSON.stringify({
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        model_context_window: 100,
        last_token_usage: { total_tokens: 60 },
        total_token_usage: { total_tokens: 500 },
      },
    },
  });
  assert.equal(latest(row + "\n{").percent, 60);
  assert.equal(latest(row + '\n{"type":"compacted"}'), null);
  assert.equal(latest(""), undefined);
});
test("week-only plans and 5 hour countdown", () => {
  assert.deepEqual(quotas(data), [
    { title: "주간", left: 94, end: now + hour },
  ]);
  assert.equal(
    quotas({
      rateLimits: { secondary: { windowDurationMins: 300, usedPercent: 80 } },
    })[0].title,
    "5시간",
  );
  assert.equal(duration(26 * hour + 120000), "1일 2시간 2분");
});
test("available count, partial details, manual expiry, zero and unknown", () => {
  assert.deepEqual(
    coupons(data, null, now).dates.map((c) => c.id),
    ["b", "a", "c"],
  );
  assert.equal(coupons(null, null, now).count, undefined);
  assert.equal(
    coupons(
      { rateLimitResetCredits: { availableCount: 0, credits: [] } },
      now + hour,
      now,
    ).dates.length,
    0,
  );
  const partial = coupons(
    { rateLimitResetCredits: { availableCount: 2, credits: null } },
    now + hour,
    now,
  );
  assert.equal(partial.dates[0].manual, true);
  assert.equal(partial.count, 2);
});
test("only most urgent unexpired notification per coupon; used coupons excluded", () => {
  assert.deepEqual(
    alerts(data, {}, now, zone).map((x) => x.id.split("-").at(-1)),
    ["3", "72"],
  );
  assert.equal(alerts(data, {}, now + 49 * hour, zone).length, 0);
  const used = {
    rateLimitResetCredits: {
      availableCount: 0,
      credits: [{ ...credit("d", 1), status: "redeemed" }],
    },
  };
  assert.deepEqual(alerts(used, {}, now, zone), []);
});
test("09:00 KST and missed renewal notifications, invalid dates and timezone conversion", () => {
  const prefs = { date: "2027-01-10" };
  assert.equal(alerts(null, prefs, now - 1, zone).length, 0);
  assert.equal(alerts(null, prefs, now, zone).length, 1);
  assert.match(alerts(null, prefs, now + 6 * 24 * hour, zone)[0].id, /-1$/);
  assert.equal(alerts(null, prefs, now + 8 * 24 * hour, zone).length, 0);
  assert.equal(instant(stamp(now, zone), zone), now);
  assert.ok(isNaN(instant("2027-02-31 10:20", zone)));
});
test("calendar and dashboard omit notes in export and escape untrusted text", () => {
  const prefs = { note: "<script>bad</script>", date: "2027-01-04" };
  const output = html(data, prefs, now, zone, "ok");
  assert.match(output, /94% 남음/);
  assert.match(output, /D-1/);
  assert.doesNotMatch(output, /<script>|5시간 한도/);
  const ics = calendar(data, prefs, now);
  assert.doesNotMatch(ics, /bad|Infinity/);
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 3);
  assert.match(ics, /DTSTART;VALUE=DATE:20270104/);
});
test("coupon links follow available resets in all three dashboard layouts", () => {
  function links(availableCount, credits) {
    const page = html(
      { rateLimitResetCredits: { availableCount, credits } },
      { expiry: now + hour }, now, zone, "ok",
    );
    return (page.match(/href="command:shelfKR\.openUsage"[^>]*>쿠폰 사용 ↗/g) || []).length;
  }
  assert.equal(links(1, [credit("soon", 0.25)]), 3);
  assert.equal(links(1, [credit("never", null)]), 3);
  assert.equal(links(2, [credit("one", 2), credit("two", 3)]), 3);
  assert.equal(links(1, []), 3);
  assert.equal(links(1, [credit("expired", 0)]), 0);
  assert.equal(links(0, [credit("stale", 1)]), 0);
  assert.equal(links(undefined, []), 0);
});
test("usage and account commands open fixed browser URLs without any Codex calls", async () => {
  const { contributes } = require("./package.json");
  const urls = [], warnings = [];
  const ctx = { subscriptions: [], extensionMode: 2 };
  const v = {
    ExtensionMode: { Production: 1 },
    Uri: { parse: (url) => new URL(url) },
    env: { openExternal: async (uri) => urls.push(uri.href) === 1 },
    window: {
      registerWebviewViewProvider: () => ({ dispose() {} }),
      showWarningMessage: (text) => warnings.push(text),
    },
  };
  const panel = require("./dashboard").register(ctx, v, () => assert.fail("unexpected account access"));
  try {
    for (const id of ["openUsage", "openAccount"]) {
      const command = "shelfKR." + id;
      assert.ok(contributes.commands.some((c) => c.command === command));
      assert.ok(contributes.menus["view/title"].some((c) =>
        c.command === command && c.when === "view == shelfKR.usage" && c.group.startsWith("navigation")));
      await panel.action(id, "https://example.org");
    }
    assert.deepEqual(urls, ["https://chatgpt.com/settings/usage", "https://chatgpt.com/#settings/Account"]);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes(urls[1]));
  } finally {
    ctx.subscriptions.forEach((s) => s.dispose());
  }
});
test("dashboard scopes reminders by user, suppresses duplicates in shared storage, survives missing rate data", async () => {
  const fs = require("node:fs/promises");
  const dir = await fs.mkdtemp(
    require("node:path").join(require("node:os").tmpdir(), "drawer-alerts-"),
  );
  const globalState = new Map();
  globalState.get = (key, fallback) =>
    Map.prototype.get.call(globalState, key) ?? fallback;
  globalState.update = async (k, v) => globalState.set(k, v);
  const ctx = {
    globalState,
    globalStorageUri: { fsPath: dir },
    subscriptions: [],
    extensionMode: 2,
  };
  const messages = [];
  const answers = [
    stamp(Date.now() + 36 * hour, zone).slice(0, 10),
    "plan reminder",
  ];
  let identity = "one";
  const v = {
    ExtensionMode: { Production: 1 },
    workspace: {
      getConfiguration: () => ({
        get: (k, d) => (k === "timeZone" ? zone : d),
      }),
    },
    window: {
      registerWebviewViewProvider: () => ({ dispose() {} }),
      showWarningMessage: (s) => messages.push(s),
      showInputBox: async () => answers.shift(),
    },
  };
  const server = () => ({
    account: async () => ({ userId: identity, account: { type: "chatgpt" } }),
    limits: async () => {
      throw Error("unavailable");
    },
  });
  const panel = require("./dashboard").register(ctx, v, server);
  try {
    await panel.action("billing");
    assert.equal(messages.length, 1);
    for (const key of globalState.keys())
      if (key.endsWith(".sent")) globalState.delete(key);
    await panel.refresh();
    assert.equal(messages.length, 1);
    identity = "two";
    await panel.refresh();
    assert.equal(messages.length, 1);
  } finally {
    ctx.subscriptions.forEach((x) => x.dispose());
    await fs.rm(dir, { recursive: true });
  }
});
const { children, metadata, transcript, lastState } = require("./agents");
const { summary } = require("./dashboard");
test("compact summary follows plan, limits, urgent coupon and billing date", () => {
  const snapshot = {
    ...data,
    rateLimits: { ...data.rateLimits, planType: "pro" },
  };
  assert.equal(
    summary(snapshot, { date: "2027-01-10" }, now, zone),
    "PRO 200 · 주간 94% (1H) · 쿠폰 3! (2H) · 결제 D-7",
  );
  assert.equal(summary(undefined, {}, now, zone), "사용량 및 갱신");
});
test("plan numbers only apply to individual Pro tiers", () => {
  for (const [planType, label] of [
    ["prolite", "PRO 100"], ["pro", "PRO 200"], ["promax", "PRO 500"],
    ["plus", "PLUS"], ["self_serve_business_prolite", "SELF_SERVE_BUSINESS_PROLITE"],
    ["edu_pro", "EDU_PRO"], ["unknown", ""], [null, ""],
  ]) {
    const sample = { rateLimits: { ...data.rateLimits, planType } };
    const usage = "주간 94% (1H)";
    assert.equal(summary(sample, {}, now, zone), label ? label + " · " + usage : usage);
    assert.equal(summary(sample, {}, now, zone, false), usage);
  }
});
test("collapsed panel retains summary in the native title when descriptions disappear", async () => {
  let provider, changed, weekly;
  const store = new Map();
  store.get = (k, d) => Map.prototype.get.call(store, k) ?? d;
  store.update = async (k, v) => store.set(k, v);
  const ctx = { globalState: store, subscriptions: [], extensionMode: 2 };
  const v = {
    ExtensionMode: { Production: 1 },
    workspace: {
      getConfiguration: () => ({
        get: (k, d) => (k === "timeZone" ? zone : false),
      }),
    },
    window: {
      registerWebviewViewProvider: (key, p) => {
        provider = p;
        return { dispose() {} };
      },
    },
  };
  const panel = {
    visible: true,
    webview: {},
    onDidDispose() {},
    onDidChangeVisibility(fn) {
      changed = fn;
    },
  };
  const client = {
    account: async () => ({ userId: "fixture", account: { type: "chatgpt", planType: "pro" } }),
    limits: async () => ({
      ...data,
      rateLimits: { primary: { usedPercent: 7, windowDurationMins: 10080 } },
    }),
  };
  const dashboard = require("./dashboard").register(ctx, v, () => client, (_, week) => {
    weekly = week;
  });
  try {
    provider.resolveWebviewView(panel);
    await dashboard.refresh();
    assert.ok(panel.webview.options.enableCommandUris.includes("shelfKR.openUsage"));
    assert.equal(panel.title, "사용량 및 갱신");
    assert.equal(panel.description, "PRO 200");
    panel.visible = false;
    changed();
    assert.match(panel.title, /^PRO 200 · 주간 93% · 쿠폰 3/);
    assert.equal(weekly.left, 93);
    client.limits = async () => ({
      rateLimitsByLimitId: {
        codex: {
          planType: "prolite",
          primary: { windowDurationMins: 300, usedPercent: 77 },
          secondary: { windowDurationMins: 10080, usedPercent: 24 },
        },
      },
    });
    await dashboard.refresh();
    assert.equal(weekly.left, 76);
    assert.match(panel.title, /^PRO 100 · /);
    panel.visible = true;
    changed();
    assert.equal(panel.description, "PRO 100");
    panel.visible = false;
    changed();
    client.limits = async () => ({ rateLimits: {
      primary: { windowDurationMins: 300, usedPercent: 10 },
    } });
    await dashboard.refresh();
    assert.equal(weekly, undefined);
    panel.visible = true;
    changed();
    assert.equal(panel.title, "사용량 및 갱신");
    client.account = async () => ({ account: null });
    await dashboard.refresh();
    assert.equal(panel.description, "");
  } finally {
    ctx.subscriptions.forEach((x) => x.dispose());
  }
});
test("nested agents: legacy spawn metadata, filtering, orphan exclusion and task status", () => {
  const child = {
    id: b,
    ...metadata({
      source: {
        subAgent: {
          thread_spawn: { parent_thread_id: a, agent_nickname: "Maple" },
        },
      },
    }),
  };
  const nested = {
    id: c,
    ...metadata({
      parentThreadId: b,
      status: { type: "active", activeFlags: ["waitingOnApproval"] },
    }),
  };
  const result = children(
    [{ id: a }],
    [nested, child, { id: "u", owner: "z" }],
    false,
  );
  assert.equal(result.size, 2);
  assert.equal(result.get(a)[0].name, "Maple");
  assert.equal(result.get(b)[0].status, "승인 대기");
  child.status = lastState(
    '{"type":"event_msg","payload":{"type":"task_complete"}}',
  );
  assert.equal(children([{ id: a }], [child, nested], true).size, 0);
});
test("transcript reads only visible text and requests no new turns", async () => {
  const result = await transcript(
    async (m, p) => {
      assert.equal(m, "thread/turns/list");
      return p.cursor
        ? {
            data: [
              {
                items: [
                  {
                    type: "userMessage",
                    content: [{ type: "text", text: "question" }],
                  },
                ],
              },
            ],
          }
        : {
            nextCursor: "old",
            data: [
              {
                items: [
                  { type: "reasoning", text: "private" },
                  { type: "agentMessage", text: "response" },
                ],
              },
            ],
          };
    },
    { id: a, name: "Maple" },
  );
  assert.match(result, /question[\s\S]*response/);
  assert.doesNotMatch(result, /private/);
});
test("collapsed reset and earliest coupon expiration use separate clocks", () => {
  const limits = {
    primary: {
      usedPercent: 10,
      windowDurationMins: 10080,
      resetsAt: (now + 135.5 * hour) / 1000,
    },
  };
  const snapshot = {
    rateLimits: limits,
    rateLimitResetCredits: {
      availableCount: 1,
      credits: [credit("first", 107)],
    },
  };
  assert.equal(
    summary(snapshot, {}, now, zone),
    "주간 90% (5D 15H) · 쿠폰 1 (4D 11H)",
  );
  assert.equal(
    summary(snapshot, {}, now + 107 * hour - 5000, zone),
    "주간 90% (1D 4H) · 쿠폰 1! (<1M)",
  );
  assert.equal(
    summary({ rateLimits: limits }, {}, now + 136 * hour, zone),
    "주간 갱신 중",
  );
  assert.equal(
    summary(
      {
        rateLimitResetCredits: {
          availableCount: 1,
          credits: [credit("a", null)],
        },
      },
      {},
      now,
      zone,
    ),
    "쿠폰 1",
  );
});
test("drag preserves pin across groups and leaves agents alone", () => {
  const { drop } = require("./model");
  const x = { kind: "group", id: "x", ids: ["a"], color: "blue" },
    y = { kind: "group", id: "y", ids: ["b"] };
  const state = { groups: [x, y], pins: ["a", "b"] };
  assert.ok(drop(state, y, x));
  assert.equal(state.groups[1].color, "blue");
  assert.ok(drop(state, { id: "a", parent: "x" }, { id: "b", parent: "y" }));
  assert.deepEqual(x.ids, []);
  assert.deepEqual(y.ids, ["a", "b"]);
  assert.ok(
    drop(state, { id: "b", parent: "pins" }, { id: "a", parent: "pins" }),
  );
  assert.deepEqual(state.pins, ["b", "a"]);
  assert.ok(
    drop(state, { id: "a", parent: "pins" }, { kind: "recent", id: "recent" }),
  );
  assert.deepEqual(state.pins, ["b"]);
  assert.equal(drop(state, { id: "a", parent: "y", owner: "z" }, x), false);
  assert.deepEqual(y.ids, ["a", "b"]);
});
test("later defers reload and avoids repeat downloads until manual reload", async (t) => {
  const bytes = Buffer.from("test");
  const asset = {
    name: "codex-extension-drawer-9.0.0.vsix",
    id: 42,
    size: bytes.length,
    digest:
      "sha256:" +
      require("node:crypto").createHash("sha256").update(bytes).digest("hex"),
  };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    return url.endsWith("/latest")
      ? Response.json({ tag_name: "v9.0.0", assets: [asset] })
      : new Response(bytes);
  });
  const commands = [],
    choices = ["업데이트", "나중에 적용", "창 다시 로드"];
  const ctx = {
    subscriptions: [],
    globalStorageUri: "tmp",
    secrets: { get: async () => "fixture" },
    globalState: { get: () => true, update: async () => {} },
  };
  const v = {
    workspace: {
      getConfiguration: () => ({ get: () => true }),
      fs: {
        createDirectory: async () => {},
        writeFile: async () => {},
        delete: async () => {},
      },
    },
    Uri: { joinPath: require("node:path").join },
    commands: { executeCommand: async (cmd) => commands.push(cmd) },
    window: {
      showInformationMessage: async (msg, ...options) => {
        const choice = choices.shift();
        assert.ok(options.includes(choice));
        return choice;
      },
    },
  };
  const check = require("./updates").register(ctx, v);
  t.after(() => ctx.subscriptions.forEach((x) => x.dispose()));
  await check(true);
  await check(false);
  assert.deepEqual(commands, ["workbench.extensions.installExtension"]);
  await check(true);
  assert.equal(calls, 2);
  assert.deepEqual(commands, [
    "workbench.extensions.installExtension",
    "workbench.action.reloadWindow",
  ]);
});
test("manual check supersedes hidden update prompt without duplicate installation", async (t) => {
  let dismiss, opened;
  const shown = new Promise((resolve) => (opened = resolve));
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.ok(url.endsWith("/latest"));
    return Response.json(upgrade);
  });
  const ctx = {
    subscriptions: [],
    secrets: { get: async () => "test" },
    globalState: { get: () => true, update: async () => {} },
  };
  const v = {
    workspace: { getConfiguration: () => ({ get: () => true }) },
    ProgressLocation: { Notification: 15 },
    window: {
      withProgress: async (o, fn) => {
        messages.push(o.title);
        return fn({ report() {} });
      },
      showInformationMessage: async (msg, opts) => {
        if (opts?.modal) {
          messages.push(msg);
          return "나중에";
        }
        opened();
        return new Promise((resolve) => (dismiss = resolve));
      },
    },
  };
  const check = register(ctx, v);
  t.after(() => ctx.subscriptions.forEach((x) => x.dispose()));
  const initial = check();
  await shown;
  await check(true);
  dismiss("업데이트");
  await initial;
  assert.match(messages[0], /업데이트 확인 중/);
  assert.ok(messages[1].endsWith("최신 v" + nextVersion));
});
test("GitHub failure surfaces HTTP status and retries", async (t) => {
  let calls = 0,
    done = false;
  t.mock.method(globalThis, "fetch", async () =>
    ++calls === 1
      ? new Response("", { status: 403 })
      : Response.json({ tag_name: "v0.1.0" }),
  );
  const ctx = {
    subscriptions: [],
    secrets: { get: async () => "test" },
    globalState: { update: async () => {} },
  };
  const check = register(ctx, {
    window: {
      showWarningMessage: async (msg) => {
        assert.match(msg, /403/);
        return "재시도";
      },
      showInformationMessage: (msg) => {
        done = msg.includes("최신 버전");
      },
    },
  });
  t.after(() => ctx.subscriptions.forEach((x) => x.dispose()));
  await check(true);
  assert.equal(done, true);
  assert.equal(calls, 2);
});
test("download progress reflects streamed byte count", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(bytes.subarray(0, 3));
            c.enqueue(bytes.subarray(3));
            c.close();
          },
        }),
      ),
  );
  const progress = [];
  await download(asset, "test", (n) => progress.push(n));
  assert.deepEqual(progress, [42, 100]);
});
const { activity, apply, observe, search } = require("./activity");
test("completion, unseen answers, focused tabs and duplicate refreshes", () => {
  const initial = observe(
    undefined,
    { status: "완료", turn: "a", reply: "1" },
    false,
  );
  assert.equal(initial.notify, undefined);
  assert.equal(initial.record.unread, false);
  const next = { status: "완료", turn: "b", reply: "2" };
  const change = observe(initial.record, next, false);
  assert.equal(change.notify, "완료");
  assert.equal(change.record.unread, true);
  const same = observe(change.record, next, false);
  assert.equal(same.notify, undefined);
  assert.equal(same.record.unread, true);
  assert.equal(observe(same.record, next, true).record.unread, false);
  assert.equal(observe(initial.record, next, true).record.unread, false);
});
test("approval requires active flag, takes precedence and is announced once", () => {
  const row = metadata({
    status: { type: "active", activeFlags: ["waitingOnApproval"] },
  });
  apply(row, { state: "완료" });
  const waiting = observe(undefined, row, false);
  assert.equal(waiting.notify, "승인 대기");
  assert.equal(observe(waiting.record, row, false).notify, undefined);
  assert.equal(
    metadata({
      status: { type: "active", activeFlags: ["waitingOnUserInput"] },
    }).status,
    "답변 대기",
  );
  const stale = {};
  apply(stale, { state: "시작됨", mtime: 0 });
  assert.equal(stale.status, "상태 미확인");
});
test("bounded activity ignores tool and progress text, retains only event stamps", () => {
  const chunk = [
    { type: "task_started", turn_id: "abc" },
    { type: "agent_message", message: "secret", phase: "commentary" },
    { type: "token_count" },
  ]
    .map((payload) => JSON.stringify({ type: "event_msg", payload }))
    .join("\n");
  const info = activity(chunk);
  assert.deepEqual(info, { state: "시작됨", turn: "abc" });
  const row = {};
  apply(row, { ...info, mtime: Date.now() });
  assert.equal(row.status, "진행 중");
  assert.equal(
    activity(chunk + '\n{"type":"event_msg","payload":{"type":"turn_aborted"}}')
      .state,
    "중단",
  );
});
test("body search follows pages, ignores tools and stops on cancel", async () => {
  let calls = 0;
  const call = async (method, p) => {
    assert.equal(method, "thread/turns/list");
    calls++;
    return p.cursor
      ? {
          data: [
            {
              items: [
                {
                  type: "userMessage",
                  content: [{ type: "text", text: "테스트 AbC" }],
                },
              ],
            },
          ],
        }
      : {
          data: [{ items: [{ type: "commandExecution", text: "abc" }] }],
          nextCursor: "two",
        };
  };
  assert.equal(await search(call, { id: a }, "abc", {}), "테스트 AbC");
  assert.equal(
    await search(call, { id: a }, "abc", { isCancellationRequested: true }),
    undefined,
  );
  assert.equal(calls, 2);
});
const presentation = require("./presentation");
test("attention shortcuts track approval and input only without moving conversations", () => {
  const rows = [
    { id: a, status: "진행 중" },
    { id: b, status: "답변 대기", updated: 1 },
  ];
  const index = new Map([[c, { id: c, status: "승인 대기", updated: 2 }]]);
  assert.deepEqual(
    presentation.attention(rows, index)[0].items.map((x) => x.id),
    [c, b],
  );
  assert.deepEqual(
    rows.map((x) => x.id),
    [a, b],
  );
  const alert = observe(undefined, rows[1], false);
  assert.equal(alert.notify, "답변 대기");
  assert.equal(observe(alert.record, rows[1], false).notify, undefined);
  rows[1].status = "완료";
  assert.deepEqual(presentation.attention(rows, new Map()), []);
});
test("unresolved children do not imply zero completed and terminal states are cached", async () => {
  const resolve = presentation.resolver();
  const list = [
    { id: a, updated: 1 },
    { id: b, updated: 1, status: "대기" },
    { id: c, status: "답변 대기" },
  ];
  const calls = [];
  const lookup = async (id) => {
    calls.push(id);
    if (id === b) throw Error("offline");
    return { status: "completed" };
  };
  await resolve(list, lookup, 100);
  assert.deepEqual(calls, [a, b]);
  assert.equal(list[0].status, "완료");
  assert.equal(list[2].status, "답변 대기");
  assert.equal(presentation.progress(list, true, true).label, "하위 3");
  assert.match(presentation.progress(list, true, true).tooltip, /미확인 1/);
  const cached = [{ id: a, updated: 1 }];
  await resolve(cached, lookup, 101);
  assert.equal(cached[0].status, "완료");
  assert.equal(calls.length, 2);
  assert.equal(presentation.progress(cached, false, true).label, "");
  assert.equal(presentation.progress(cached, true, true).label, "하위 1/1");
  const changed = [{ id: a, updated: 2 }];
  await resolve(changed, async () => ({ status: "interrupted" }), 102);
  assert.equal(changed[0].status, "중단");
});
test("unanswered requests honor newer outputs across chunks and terminal events", () => {
  const call = JSON.stringify({
    type: "response_item",
    payload: {
      type: "function_call",
      name: "request_user_input",
      call_id: "one",
    },
  });
  const output = JSON.stringify({
    type: "response_item",
    payload: { type: "function_call_output", call_id: "one" },
  });
  const answered = new Set();
  activity(output, answered);
  assert.equal(activity(call, answered).state, undefined);
  assert.equal(activity(call).state, "답변 대기");
  assert.equal(
    activity(call + '\n{"type":"event_msg","payload":{"type":"task_complete"}}')
      .state,
    "완료",
  );
  const row = { status: "승인 대기" };
  apply(row, activity(call));
  assert.equal(row.status, "승인 대기");
});
test("running group remains stable when updates arrive and excludes waiting rows", () => {
  const records = { [a]: { since: 100 }, [b]: { since: 200 } };
  const rows = [
    { id: b, status: "진행 중" },
    { id: c, status: "답변 대기" },
    { id: a, status: "진행 중" },
  ];
  const list = () => presentation.running(rows, records);
  assert.deepEqual(
    list()[0].items.map((x) => x.id),
    [a, b],
  );
  assert.equal(rows[0].id, b);
  rows[2].status = "완료";
  assert.deepEqual(
    list()[0].items.map((x) => x.id),
    [b],
  );
  rows[0].status = "승인 대기";
  assert.deepEqual(list(), []);
  assert.equal(presentation.shortcut("running"), true);
});
test("timing follows task and wait transitions, not last activity", () => {
  const start = activity(
    JSON.stringify({
      timestamp: new Date(now).toISOString(),
      type: "event_msg",
      payload: { type: "task_started", turn_id: "A" },
    }),
  );
  const row = {};
  apply(row, { ...start, mtime: Date.now() });
  const work = observe(undefined, row, false, now + 10000).record;
  assert.equal(work.since, now);
  const waiting = observe(
    work,
    { status: "승인 대기", turn: "A" },
    false,
    now + 15000,
  ).record;
  const later = observe(
    waiting,
    { status: "승인 대기", turn: "A" },
    false,
    now + 90000,
  ).record;
  assert.equal(presentation.elapsed(later.since, now + 90000), "1분 15초");
  assert.equal(
    observe(later, { status: "완료" }, false).record.since,
    undefined,
  );
  assert.equal(presentation.elapsed(now, now + 26 * hour), "1일 2시간");
  assert.equal(
    observe(work, { status: "진행 중", turn: "B" }, false, now + 60000).record
      .since,
    now + 60000,
  );
});
test("compact dashboard retains bar, countdown, coupon and billing warnings without duplicate plan", () => {
  const sample = {
    ...data,
    rateLimits: { ...data.rateLimits, planType: "pro" },
    rateLimitResetCredits: { availableCount: 1, credits: [credit("x", 72)] },
  };
  const page = html(sample, { date: "2027-01-04" }, now, zone, "ok");
  assert.match(page, /class="mini"[\s\S]*?role="meter"/);
  assert.match(page, /class="row soon"><b>쿠폰/);
  assert.match(page, /class="row urgent"><b>다음 결제/);
  assert.doesNotMatch(page, /PRO|<script/);
  assert.match(
    html(sample, {}, now + 48 * hour, zone, "ok"),
    /class="row urgent"><b>쿠폰/,
  );
  assert.match(
    html(sample, { date: "2027-01-10" }, now, zone, "ok"),
    /class="row soon"><b>다음 결제/,
  );
});
test("sound is opt-in and only the nonce-bearing webview player can execute", () => {
  const output = html(
    data,
    { note: "</script><script>alert(1)</script>" },
    now,
    zone,
    "ok",
    true,
  );
  const nonce = output.match(/script-src 'nonce-([^']+)'/)[1];
  assert.ok(output.includes('<script nonce="' + nonce + '">'));
  assert.equal(output.match(/<script/g).length, 1);
  assert.match(output, /AudioContext/);
  assert.doesNotMatch(output, /unsafe-eval/);
});

test("context remainder matches the status bar with missing data and both endpoints", () => {
  for (const [used, label] of [[0, "100%"], [57, "43%"], [100, "0%"], [null, "—"], [undefined, "—"]])
    assert.equal(presentation.remainingPercent(used), label);
});

test("drawer keeps labels separate from measurements and excludes private fields", () => {
  const { snapshot, html } = require("./listView");
  const row = { id: a, name: "<script>invalid()</script>", file: "/hidden", body: "private" };
  const { roots, lookup } = snapshot({
    getChildren: () => [row],
    getTreeItem: (r) => ({
      id: "recent/" + r.id, label: r.name, remaining: "43%", time: "7시간",
      iconPath: { id: "comment" },
    }),
  });
  assert.equal(lookup.get("recent/" + a), row);
  assert.equal(roots[0].label, row.name);
  assert.equal(roots[0].remaining, "43%");
  assert.equal(roots[0].time, "7시간");
  assert.doesNotMatch(JSON.stringify(roots), /hidden|private/);
  const page = html();
  assert.doesNotMatch(page, /innerHTML|invalid\(\)|unsafe-eval/);
  assert.ok(page.includes('script-src \'nonce-'));
  assert.equal(page.match(/<script/g).length, 1);
});

test("status uses context remaining and weekly remaining, including zero and missing data", () => {
  const text = presentation.remainingText;
  const week = { left: 76, end: now + 1 };
  assert.equal(text(39, week, now), "컨텍스트 61%  │  주간 76% 남음");
  assert.equal(text(0, week, now + 1), "컨텍스트 100% 남음");
  assert.equal(text(100), "컨텍스트 0% 남음");
  assert.equal(text(null), "컨텍스트 —");
  assert.equal(text(undefined, { left: 0 }), "주간 0% 남음");
  assert.equal(text(undefined), "");
  assert.equal(text(null, week, now), "컨텍스트 —  │  주간 76% 남음");
});

test("recent task events override an idle snapshot but never approval, input, or error", () => {
  const event = { state: "시작됨", since: now, mtime: Date.now() };
  const idle = { status: "대기" };
  apply(idle, event);
  assert.equal(idle.status, "진행 중");
  assert.equal(idle.since, now);
  for (const status of ["승인 대기", "답변 대기", "오류"]) {
    const row = { status };
    apply(row, event);
    assert.equal(row.status, status);
    assert.equal(row.since, undefined);
  }
  const stopped = { status: "대기" };
  apply(stopped, { ...event, mtime: Date.now() - 300001 });
  assert.notEqual(stopped.status, "진행 중");
});

test("two long sessions retain independent start times and stop one at a time", async (t) => {
  const fs = require("node:fs/promises");
  const path = require("node:path");
  const home = await fs.mkdtemp(path.join(require("node:os").tmpdir(), "drawer-tasks-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  await fs.mkdir(path.join(home, "sessions"));
  const file = (id) => path.join(home, "sessions", "rollout-" + id + ".jsonl");
  const event = (type, turn_id, extra) => JSON.stringify({
    timestamp: new Date(now + (turn_id === b ? 5000 : 0)).toISOString(),
    type: "event_msg", payload: { type, turn_id, ...extra },
  }) + "\n";
  const huge = JSON.stringify({ type: "response_item", payload: {
    type: "function_call_output", output: "x".repeat(900000),
  } }) + "\n";
  const tokens = event("token_count", a, { info: {
    last_token_usage: { total_tokens: 64 }, model_context_window: 100,
  } });
  const read = require("./usage").reader(home);
  const list = async () => {
    const rows = [a, b].map((id) => ({ id, file: file(id) }));
    await read(rows);
    return rows;
  };
  await fs.writeFile(file(a), event("task_started", a) + huge + tokens);
  await fs.writeFile(file(b), tokens + event("turn_started", b) + huge);
  const initial = await list();
  assert.deepEqual(initial.map((r) => r.since), [now, now + 5000]);
  assert.equal(initial[0].context.percent, 64);
  assert.equal(initial[1].context, undefined);
  assert.deepEqual(initial.map((r) => r.status), ["진행 중", "진행 중"]);
  await fs.appendFile(file(b), event("token_count", b));
  await fs.appendFile(file(a), event("task_complete", a));
  const midway = await list();
  assert.deepEqual(midway.map((r) => r.status), ["완료", "진행 중"]);
  assert.equal(midway[1].since, now + 5000);
  await fs.appendFile(file(b), event("turn_aborted", b));
  assert.deepEqual((await list()).map((r) => r.status), ["완료", "중단"]);
  await fs.writeFile(file(a), tokens);
  assert.equal((await list())[0].status, undefined);
});
