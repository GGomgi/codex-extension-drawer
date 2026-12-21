const { createHash, randomUUID } = require("node:crypto");
const { version } = require("./package.json");
const repo = "GGomgi/codex-extension-drawer";
const api = "https://api.github.com/repos/" + repo;
const enabled = "updates.enabled";
const key = "updates.readToken";
function select(release, current) {
  if (
    release.draft ||
    release.prerelease ||
    !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
  )
    throw Error("정식 버전 태그를 확인하세요.");
  const next = release.tag_name.slice(1);
  const parts = current.split(".").map(Number);
  const diff = next
    .split(".")
    .map((n, i) => Number(n) - parts[i])
    .find((n) => n !== 0);
  if (!diff || diff < 0) return;
  const asset = release.assets.find(
    (a) => a.name === "codex-extension-drawer-" + next + ".vsix",
  );
  if (
    !asset ||
    !Number.isSafeInteger(asset.id) ||
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > 20 * 1024 * 1024 ||
    !/^sha256:[0-9a-f]{64}$/.test(asset.digest)
  )
    throw Error("설치 파일 또는 GitHub 검증 정보가 없습니다.");
  return { asset, next };
}
async function request(endpoint, token, download = false) {
  const headers = {
    Authorization: "Bearer " + token,
    Accept: download
      ? "application/octet-stream"
      : "application/vnd.github+json",
    "User-Agent": "codex-extension-drawer",
  };
  const signal = AbortSignal.timeout(45000);
  let response = await fetch(api + endpoint, {
    headers,
    redirect: "manual",
    signal,
  });
  if (download && [301, 302, 303, 307, 308].includes(response.status)) {
    const target = new URL(response.headers.get("location"));
    if (
      target.protocol !== "https:" ||
      !target.hostname.endsWith(".githubusercontent.com")
    )
      throw Error("다운로드 주소를 확인할 수 없습니다.");
    // Never forward the GitHub credential to the storage endpoint.
    response = await fetch(target, { redirect: "error", signal });
  }
  if (!response.ok)
    throw Error(
      "GitHub " +
        response.status +
        " · 저장소 읽기 권한과 출시 버전을 확인하세요.",
    );
  return response;
}
async function download(asset, token) {
  const res = await request("/releases/assets/" + asset.id, token, true);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (
    bytes.length !== asset.size ||
    "sha256:" + createHash("sha256").update(bytes).digest("hex") !==
      asset.digest
  )
    throw Error("파일 검증 실패로 설치를 취소했습니다.");
  return bytes;
}
function register(ctx, v) {
  let busy = false;
  const ui = v.window,
    prefs = ctx.globalState;
  let pending;
  async function offerReload() {
    const choice = await ui.showInformationMessage(
      "v" +
        pending +
        " 설치 요청을 마쳤습니다. 작업을 저장하고 창을 다시 로드하면 새 버전이 적용됩니다.",
      "창 다시 로드",
      "나중에 적용",
    );
    if (choice === "창 다시 로드")
      await v.commands.executeCommand("workbench.action.reloadWindow");
  }
  async function check(manual = false) {
    if (busy) return;
    busy = true;
    try {
      if (pending) {
        if (manual) await offerReload();
        return;
      }
      const automatic = v.workspace
        .getConfiguration("shelfKR")
        .get("checkUpdates");
      if (!manual && (!automatic || !prefs.get(enabled))) return;
      let token = await ctx.secrets.get(key);
      if (!token) {
        const session = await v.authentication.getSession("github", ["repo"], {
          silent: true,
        });
        token = session?.accessToken;
      }
      if (manual && !token) {
        const choice = await ui.showInformationMessage(
          "비공개 확장서랍 업데이트를 위해 GitHub에 연결하세요. SSH에서는 신뢰하는 서버에서만 사용하세요.",
          "읽기 전용 토큰",
          "GitHub 로그인",
        );
        if (choice === "읽기 전용 토큰") {
          token = (
            await ui.showInputBox({
              password: true,
              ignoreFocusOut: true,
              prompt:
                "codex-extension-drawer 저장소만 선택한 Contents 읽기 전용 GitHub 토큰",
            })
          )?.trim();
          if (token) await ctx.secrets.store(key, token);
        } else if (choice === "GitHub 로그인") {
          token = (
            await v.authentication.getSession("github", ["repo"], {
              createIfNone: true,
            })
          ).accessToken;
        }
      }
      if (!token) return;
      const release = await (await request("/releases/latest", token)).json();
      const info = select(release, version);
      if (manual) await prefs.update(enabled, true);
      if (!info) {
        if (manual)
          await ui.showInformationMessage(
            "Codex 확장서랍 v" + version + " · 최신 버전입니다.",
          );
        return;
      }
      const { asset, next } = info;
      if (!manual && prefs.get("updates.notified") === next) return;
      const choice = await ui.showInformationMessage(
        "Codex 확장서랍 v" + version + " → v" + next + " 업데이트가 있습니다.",
        "업데이트",
        "변경 사항",
        "나중에",
      );
      if (choice === "변경 사항")
        return v.env.openExternal(
          v.Uri.parse("https://github.com/" + repo + "/releases/tag/v" + next),
        );
      if (choice !== "업데이트") {
        await prefs.update("updates.notified", next);
        return;
      }
      const bytes = await download(asset, token);
      const folder = ctx.globalStorageUri;
      await v.workspace.fs.createDirectory(folder);
      const uri = v.Uri.joinPath(folder, randomUUID() + ".vsix");
      try {
        await v.workspace.fs.writeFile(uri, bytes);
        await v.commands.executeCommand(
          "workbench.extensions.installExtension",
          uri,
          { donotSync: true },
        );
      } finally {
        await v.workspace.fs.delete(uri).catch(() => {});
      }
      pending = next;
      await offerReload();
    } catch (e) {
      if (manual)
        await ui
          .showWarningMessage(
            "확장서랍 업데이트 확인 실패 · " + e.message,
            "인증 초기화",
          )
          .then(async (a) => {
            if (a) {
              await ctx.secrets.delete(key);
              await prefs.update(enabled, false);
            }
          });
    } finally {
      busy = false;
    }
  }
  const startup = setTimeout(async () => {
    if (
      ctx.extensionMode !== v.ExtensionMode.Production ||
      !v.workspace.getConfiguration("shelfKR").get("checkUpdates")
    )
      return;
    if (prefs.get(enabled)) return check();
    if (prefs.get("updates.intro")) return;
    await prefs.update("updates.intro", true);
    if (
      (await ui.showInformationMessage(
        "Codex 확장서랍 · 비공개 GitHub 저장소에서 새 버전을 확인할까요?",
        "업데이트 설정",
        "나중에",
      )) === "업데이트 설정"
    )
      await check(true);
  }, 15000);
  const timer = setInterval(() => check(), 6 * 3600000);
  ctx.subscriptions.push({
    dispose() {
      clearTimeout(startup);
      clearInterval(timer);
    },
  });
  return check;
}
module.exports = { register, select, download };
