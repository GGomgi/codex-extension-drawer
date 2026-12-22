const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const valid = (id) =>
  typeof id === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function route(id) {
  if (!valid(id)) throw Error("대화 ID가 올바르지 않습니다.");
  return "openai-codex://route/local/" + id;
}
function binary(root) {
  const dir = path.join(root, "bin");
  const file = process.platform === "win32" ? "codex.exe" : "codex";
  const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];
  const platform =
    { win32: "windows", darwin: "macos" }[process.platform] || process.platform;
  for (const name of [
    platform + "-" + arch,
    process.platform + "-" + process.arch,
    ...(fs.existsSync(dir) ? fs.readdirSync(dir) : []),
  ]) {
    const exe = path.join(dir, name, file);
    if (fs.existsSync(exe)) return exe;
  }
  return file;
}
async function readPages(call, cwd, agents = false) {
  const ids = new Map(),
    seen = new Set();
  let cursor = null;
  do {
    const result = await call("thread/list", {
      cursor,
      limit: 100,
      archived: false,
      sortKey: "updated_at",
      currentAccountOnly: true,
      ...(agents ? { sourceKinds: ["subAgentThreadSpawn", "subAgent"] } : {}),
      ...(cwd ? { cwd } : {}),
    });
    for (const t of result.data) {
      if (!valid(t.id) || ids.has(t.id)) continue;
      const name = (t.name?.trim() || t.preview?.trim() || "제목 없는 대화")
        .replace(/\s+/g, " ")
        .slice(0, 160);
      ids.set(t.id, {
        id: t.id,
        name,
        updated: t.updatedAt || 0,
        cwd: t.cwd,
        file: t.path,
        ...require("./agents").metadata(t),
      });
    }
    cursor = result.nextCursor;
    if (cursor && seen.has(cursor))
      throw Error("대화 목록 페이지가 반복됩니다.");
    seen.add(cursor);
  } while (cursor);
  return [...ids.values()].sort((a, b) => b.updated - a.updated);
}
function connect(exe, onClose) {
  const child = spawn(exe, ["app-server", "--listen", "stdio://"], {
    cwd: os.homedir(),
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const requests = new Map();
  let seq = 0,
    closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    for (const item of requests.values())
      item.reject(
        Error(
          "Codex 실행이 종료되었습니다. 공식 확장의 설치 위치를 확인하세요.",
        ),
      );
    requests.clear();
    child.kill();
    onClose();
  }
  child.once("error", stop);
  child.once("exit", stop);
  child.stdin.on("error", stop);
  const send = (data) => child.stdin.write(JSON.stringify(data) + "\n");
  createInterface({ input: child.stdout }).on("line", (line) => {
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      return;
    }
    if (data.method) return;
    const item = requests.get(data.id);
    if (!item) return;
    requests.delete(data.id);
    if (data.error) item.reject(Error(data.error.message));
    else item.resolve(data.result);
  });
  function call(method, params) {
    if (closed) return Promise.reject(Error("Codex 연결 종료"));
    const id = ++seq;
    const timer = setTimeout(stop, 30000);
    return new Promise((resolve, reject) => {
      requests.set(id, { resolve, reject });
      send({ id, method, params });
    }).finally(() => clearTimeout(timer));
  }
  let ready;
  return {
    stop,
    async ready() {
      ready ??= call("initialize", {
        clientInfo: {
          name: "thread_shelf",
          title: require("./package.json").displayName,
          version: require("./package.json").version,
        },
        capabilities: { experimentalApi: true },
      }).then(() => send({ method: "initialized" }));
      await ready;
    },
    async list(cwd) {
      await this.ready();
      return readPages(call, cwd);
    },
    async agents() {
      await this.ready();
      return readPages(call, undefined, true);
    },
    async latestTurn(threadId) {
      await this.ready();
      const page = await call("thread/turns/list", {
        threadId,
        itemsView: "summary",
        deferImages: true,
        sortDirection: "desc",
        limit: 1,
      });
      return page.data?.[0];
    },
    async search(row, query, token) {
      await this.ready();
      return require("./activity").search(call, row, query, token);
    },
    async transcript(row) {
      await this.ready();
      return require("./agents").transcript(call, row);
    },
    async account() {
      await this.ready();
      return call("account/read", { refreshToken: false });
    },
    async limits() {
      await this.ready();
      return call("account/rateLimits/read", {});
    },
  };
}
module.exports = { connect, binary, route, readPages };
