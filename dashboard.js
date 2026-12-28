const { createHash } = require("node:crypto");
const {
  quotas,
  coupons,
  duration,
  stamp,
  instant,
  alerts,
  calendar,
} = require("./usage");
const commands = {
  openUsage: "Codex 사용량 및 쿠폰 열기",
  openAccount: "ChatGPT 계정 설정 열기",
  usageRefresh: "사용량 새로고침",
  billing: "결제일 설정",
  expiry: "쿠폰 만료일 설정",
  calendar: "캘린더로 내보내기",
};
const pages = {
  openUsage: "https://chatgpt.com/settings/usage",
  openAccount: "https://chatgpt.com/#settings/Account",
};
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const link = (id, text) =>
  '<a href="command:shelfKR.' + id + '">' + text + "</a>";
function countdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const text = days
    ? days + "D " + (hours % 24) + "H"
    : hours
      ? hours + "H" + (minutes % 60 ? " " + (minutes % 60) + "M" : "")
      : minutes
        ? minutes + "M"
        : "<1M";
  return " (" + text + ")";
}
function planLabel(data) {
  // Prefer the current quota snapshot over the sign-in account's plan.
  const type = [
    data?.rateLimitsByLimitId?.codex?.planType,
    data?.rateLimits?.planType,
    data?.accountPlanType,
  ].find((value) => typeof value === "string" && value && value !== "unknown");
  switch (type) {
    case "prolite": return "PRO 100";
    case "pro": return "PRO 200";
    case "promax": return "PRO 500";
    default: return type?.toUpperCase() || "";
  }
}
function summary(data, prefs, now, zone, includePlan = true) {
  const parts = quotas(data).map(
    (q) =>
      q.title +
      " " +
      (q.end && q.end <= now
        ? "갱신 중"
        : q.left + "%" + countdown(q.end - now)),
  );
  const { count, dates } = coupons(data, prefs.expiry, now);
  const soon = dates[0]?.end - now <= 86400000;
  if (count != null)
    parts.push(
      "쿠폰 " + count + (soon ? "!" : "") + countdown(dates[0]?.end - now),
    );
  if (prefs.date) {
    const days =
      (Date.parse(prefs.date) - Date.parse(stamp(now, zone).slice(0, 10))) /
      86400000;
    parts.push(
      days > 0 ? "결제 D-" + days : days === 0 ? "오늘 결제" : "결제 확인",
    );
  }
  const plan = planLabel(data);
  if (!parts.length) parts.push("사용량 및 갱신");
  if (plan && includePlan) parts.unshift(plan);
  return parts.join(" · ");
}
function urgency(days, warning = 3) {
  return days <= 1 ? "urgent" : days <= warning ? "soon" : "";
}
function html(data, prefs, now, zone, status, sound = false) {
  const nonce = sound
    ? require("node:crypto").randomBytes(18).toString("base64")
    : "";
  const limits = quotas(data);
  const { count, dates, missing } = coupons(data, prefs.expiry, now);
  const date = prefs.date;
  const days = date
    ? (Date.parse(date) - Date.parse(stamp(now, zone).slice(0, 10))) / 86400000
    : 0;
  const billing = date
    ? days > 0
      ? "D-" + days
      : days === 0
        ? "오늘"
        : "날짜 확인"
    : "";
  const billTone = date ? urgency(days, 7) : "";
  const couponTone = urgency((dates[0]?.end - now) / 86400000);
  const countText = count == null ? "조회 불가" : count + "개";
  const first = dates[0];
  const redeem = count > 0 && (missing || first)
    ? '<a class="redeem" href="command:shelfKR.openUsage" title="브라우저에서 사용량을 열고 쿠폰 사용을 직접 확인합니다">쿠폰 사용 ↗</a>'
    : "";
  const expires = first
    ? Number.isFinite(first.end)
      ? duration(first.end - now)
      : "만료 없음"
    : missing
      ? link("expiry", "만료일 설정")
      : "";
  function quota(q, compact) {
    const pending = q.end && q.end <= now;
    const percent = pending ? "갱신 대기" : q.left + "% 남음";
    const value = pending ? 0 : q.left;
    const remain = q.end && !pending ? duration(q.end - now) : "";
    const bar =
      '<div class="bar" role="meter" aria-label="' +
      escape(q.title) +
      ' 잔여율" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
      value +
      '"><div style="width:' +
      value +
      "%;background:var(--vscode-" +
      (q.left <= 10 ? "errorForeground" : "progressBar-background") +
      ')"></div></div>';
    const tip = q.end ? stamp(q.end, zone) + " " + escape(zone) : "";
    if (compact)
      return (
        '<div class="row" title="' +
        tip +
        '"><b>' +
        escape(q.title) +
        " " +
        percent +
        "</b><span>" +
        remain +
        "</span></div>" +
        bar
      );
    return (
      "<section><b>" +
      escape(q.title) +
      " 한도</b><strong>" +
      percent +
      "</strong>" +
      bar +
      (remain
        ? '<small title="' + tip + '">남은 시간 · ' + remain + "</small>"
        : "") +
      "</section>"
    );
  }
  const blocks = limits.map((q) => quota(q, false)).join("");
  const short = limits.map((q) => quota(q, true)).join("");
  const inline = summary(data, prefs, now, zone, false);
  const summaryHeight = limits.length > 1 ? 101 : 71;
  const miniHeight = limits.length > 1 ? 251 : 192;
  const soundButton = sound ? '<button id="testSound">소리 확인</button>' : "";
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'${sound ? ";script-src 'nonce-" + nonce + "'" : ""}">
 <style>
 body{margin:0;padding:0 14px 6px;font:var(--vscode-font-size) var(--vscode-font-family);line-height:1.55;color:var(--vscode-foreground)}
 section{padding:7px 0;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}
 b{font-weight:550}strong{float:right;font-weight:500}small{display:block;color:var(--vscode-descriptionForeground);font-size:.92em}
 .bar,.bar div{height:5px;border-radius:4px}.bar{background:var(--vscode-textBlockQuote-background);margin:5px 0}
 footer{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;font-size:.93em}
 .soon,.soon a{color:var(--vscode-charts-yellow,#cca700)}
 .urgent,.urgent a{color:var(--vscode-errorForeground,#e55);font-weight:600}
 .coupon{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 6px}
 .coupon .redeem{margin-left:auto}
 a.redeem{white-space:nowrap;font-size:.93em;font-weight:500;color:var(--vscode-textLink-foreground)}
 a.redeem:hover{color:var(--vscode-textLink-activeForeground)}
 button{background:none;border:0;padding:0;font:inherit;color:var(--vscode-textLink-foreground);cursor:pointer;text-decoration:underline}
 .compact,.inline{display:none}
 .row{display:flex;align-items:baseline;justify-content:space-between;gap:5px;font-variant-numeric:tabular-nums}
 .row span{font-size:.94em}
 .row b{white-space:nowrap}
 .row:has(.redeem){flex-wrap:wrap;row-gap:0}
 @media(max-height:${miniHeight}px){
 body{padding:1px 11px;line-height:1.4}
 .details{display:none}
 .compact{display:block}
 .bar,.bar div{height:4px}
 .bar{margin:3px 0 5px}
 .compact footer{margin-top:5px}
 }
 @media(max-height:${limits.length > 1 ? 123 : 96}px){.compact footer{display:none}}
 @media(max-height:${summaryHeight}px){
 .compact .mini{display:none}
 .inline{display:flex;align-items:baseline;gap:6px}
 .inline span{font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
 }
 @media(min-height:${miniHeight + 1}px) and (max-height:300px){
 section{padding:4px 0}
 footer{margin-top:4px}
 body{line-height:1.42}
 }
 </style></head><body>
 <div class="compact">
 <div class="inline"><span title="${escape(inline)}">${escape(inline)}</span>${redeem}</div>
 <div class="mini">
 ${short || "<small>" + escape(status) + "</small>"}
 <div class="row ${couponTone}"><b>쿠폰 ${countText}</b><span title="${Number.isFinite(first?.end) ? stamp(first.end, zone) + " " + escape(zone) : ""}">${expires ? (Number.isFinite(first?.end) ? "만료 " : "") + expires : ""}</span>${redeem}</div>
 <div class="row ${billTone}"><b>다음 결제</b><span>${link("billing", date ? escape(date.slice(5).replace("-", "/")) + " · " + billing : "날짜 등록")}</span></div>
 <footer>${link("calendar", "캘린더 내보내기")} ${link("usageRefresh", "새로고침")}</footer></div></div>
 <div class="details">
 <small>${escape(status)}</small>
 ${blocks || "<section>한도 정보 없음</section>"}
 <section><b>초기화 쿠폰</b><strong class="${couponTone}">${countText}</strong>
 <div class="coupon"><div>${dates.map((c) => '<small class="' + urgency((c.end - now) / 86400000) + '" title="' + (Number.isFinite(c.end) ? stamp(c.end, zone) + " " + escape(zone) : "") + '">' + (c.manual ? "직접 입력 · " : "") + (Number.isFinite(c.end) ? "만료까지 " + duration(c.end - now) : "만료 없음") + "</small>").join("")}</div>${redeem}</div>
 ${missing ? "<small>상세 정보 일부 또는 전체 미제공 · " + link("expiry", "만료일 설정") + "</small>" : ""}</section>
 <section class="${billTone}"><b>다음 결제</b><strong>${billing}</strong>
 <small>${link("billing", date ? escape(date) + " · 수정" : "날짜 등록")} ${escape(prefs.note || "")}</small></section>
 <footer>${link("calendar", "캘린더 내보내기")} ${link("usageRefresh", "새로고침")} ${soundButton}</footer>
 </div>${sound ? '<script nonce="' + nonce + '">' + require("./sound").toString() + ";soundClient()</script>" : ""}</body></html>`;
}
function register(ctx, v, server, onSummary = () => {}) {
  let view,
    data,
    scope,
    prefs = {},
    status = "계정 확인 중…",
    busy,
    last = 0,
    disposed = false;
  const store = ctx.globalState,
    ui = v.window;
  function zone() {
    const z =
      v.workspace.getConfiguration("shelfKR").get("timeZone") || "Asia/Seoul";
    try {
      stamp(Date.now(), z);
      return z;
    } catch {
      return "Asia/Seoul";
    }
  }
  const soundEnabled = () =>
    v.workspace.getConfiguration("shelfKR").get("completionSound", false);
  let ready = false,
    queuedUntil = 0,
    blocked = false;
  async function chime(preview = false) {
    if (disposed || !soundEnabled()) return;
    try {
      if (preview) {
        queuedUntil = Date.now() + 5000;
        if (!view?.visible)
          await v.commands.executeCommand("shelfKR.usage.focus");
        if (!queuedUntil) return;
      }
      if (!view || !ready) {
        if (view) queuedUntil = Date.now() + 5000;
        return;
      }
      queuedUntil = 0;
      await view.webview.postMessage("chime");
    } catch {
      /* A disposed panel cannot play sound. */
    }
  }
  function render() {
    const title = summary(data, prefs, Date.now(), zone());
    onSummary(
      view || title === "사용량 및 갱신" ? "" : title,
      quotas(data).find((q) => q.title === "주간"),
    );
    if (!view) return;
    // VS Code hides the description when collapsed. Only the title survives.
    view.title = view.visible ? "사용량 및 갱신" : title;
    if (!view.visible) return;
    view.description = planLabel(data);
    ready = false;
    view.webview.html = html(
      data,
      prefs,
      Date.now(),
      zone(),
      status,
      soundEnabled(),
    );
  }
  async function notify() {
    if (
      !scope ||
      !v.workspace.getConfiguration("shelfKR").get("reminders", true)
    )
      return;
    const key = scope + ".sent";
    const sent = store.get(key, []);
    const now = Date.now();
    const pending = alerts(data, prefs, now, zone()).filter(
      (n) => !sent.includes(n.id),
    );
    for (const q of quotas(data)) {
      if (q.left <= 10 && q.end > now) {
        const id = q.title + q.end;
        if (!sent.includes(id))
          pending.push({
            id,
            text: q.title + " 한도가 " + q.left + "% 남았습니다.",
          });
      }
    }
    if (!pending.length) return;
    // Claim each notification across VS Code windows sharing a storage directory.
    const fs = require("node:fs/promises");
    const path = require("node:path");
    const unique = [];
    for (const item of pending) {
      const name = createHash("sha256")
        .update(key + item.id)
        .digest("hex");
      try {
        const dir = path.join(ctx.globalStorageUri.fsPath, "reminders");
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, name), "", { flag: "wx" });
      } catch (e) {
        if (e.code === "EEXIST") continue;
      }
      unique.push(item.text);
    }
    await store.update(key, [...sent, ...pending.map((n) => n.id)].slice(-100));
    if (!disposed && unique.length)
      void ui.showWarningMessage("Codex 확장서랍 · " + unique.join(" / "));
  }
  function refresh() {
    if (busy) return busy;
    busy = (async () => {
      const client = server();
      const account = await client.account();
      if (disposed) return;
      const identity = account.userId || account.account?.email;
      scope = identity
        ? "usage." + createHash("sha256").update(identity).digest("hex")
        : undefined;
      prefs = scope ? store.get(scope, {}) : {};
      data = undefined;
      if (account.account?.type === "chatgpt") {
        const limits = await client.limits().catch(() => undefined);
        data = { ...limits, accountPlanType: account.account.planType };
        status = limits
          ? "확인 " + stamp(Date.now(), zone()).slice(11) + " · " + zone()
          : "사용량 조회 실패 · 다시 시도하세요";
      } else status = "공식 Codex에서 ChatGPT로 로그인하세요.";
      last = Date.now();
      if (!disposed) {
        render();
        await notify().catch(() => {});
      }
    })()
      .catch(() => {
        scope = undefined;
        prefs = {};
        data = undefined;
        status = "계정 확인 실패 · 새로고침하세요";
        render();
      })
      .finally(() => {
        busy = undefined;
      });
    return busy;
  }
  async function action(id) {
    if (Object.hasOwn(pages, id)) {
      const url = pages[id];
      if (!(await v.env.openExternal(v.Uri.parse(url))))
        return ui.showWarningMessage("브라우저에서 직접 열어 주세요. " + url);
      return;
    }
    if (id === "usageRefresh") return refresh();
    await refresh();
    if (id === "calendar") {
      const content = calendar(data, prefs, Date.now());
      if (!content)
        return ui.showInformationMessage(
          "내보낼 결제일이나 쿠폰 만료일이 없습니다.",
        );
      const uri = await ui.showSaveDialog({
        filters: { Calendar: ["ics"] },
        saveLabel: "일정 저장",
      });
      if (uri)
        await v.workspace.fs.writeFile(uri, Buffer.from(content + "\r\n"));
      return;
    }
    if (!scope)
      return ui.showWarningMessage(
        "계정별 저장을 위해 공식 Codex에서 ChatGPT로 로그인 후 새로고침하세요.",
      );
    const owner = scope,
      z = zone(),
      billing = id === "billing";
    const value = billing
      ? prefs.date
      : prefs.expiry
        ? stamp(prefs.expiry, z)
        : "";
    const answer = await ui.showInputBox({
      value: value || "",
      prompt:
        (billing ? "다음 결제일 YYYY-MM-DD" : "쿠폰 만료 YYYY-MM-DD HH:mm") +
        " · " +
        z +
        " · 비우면 알림 종료",
      validateInput: (s) => {
        if (!s) return;
        const time = instant(billing ? s + " 00:00" : s, z);
        if (!Number.isFinite(time)) return "날짜와 형식을 확인하세요.";
        if (
          billing ? s < stamp(Date.now(), z).slice(0, 10) : time <= Date.now()
        )
          return "이미 지난 날짜입니다.";
      },
    });
    if (answer === undefined) return;
    const next = { ...prefs };
    if (billing) {
      next.date = answer;
      next.note = answer
        ? await ui.showInputBox({
            prompt: "요금제 변경 메모 (선택)",
            value: prefs.note || "",
          })
        : "";
      if (next.note === undefined) return;
    } else next.expiry = answer ? instant(answer, z) : undefined;
    if (scope !== owner) return;
    await store.update(owner, next);
    prefs = next;
    render();
    await notify();
  }
  ctx.subscriptions.push(
    ui.registerWebviewViewProvider(
      "shelfKR.usage",
      {
        resolveWebviewView(panel) {
          view = panel;
          ready = false;
          void store.update("usage.started", true);
          panel.webview.options = {
            enableScripts: true,
            localResourceRoots: [],
            enableCommandUris: Object.keys(commands).map(
              (id) => "shelfKR." + id,
            ),
          };
          const listener = panel.webview.onDidReceiveMessage?.((type) => {
            if (view !== panel || !soundEnabled()) return;
            if (type === "soundReady") {
              ready = true;
              if (queuedUntil > Date.now()) void chime();
            }
            if (type === "audioBlocked" && !blocked) {
              blocked = true;
              void ui.showWarningMessage(
                "완료 알림음이 차단됐습니다. 사용량 및 갱신을 크게 펼쳐 소리 확인을 눌러 주세요.",
              );
            }
          });
          panel.onDidDispose(() => {
            listener?.dispose();
            if (view === panel) {
              view = undefined;
              if (!disposed) render();
            }
          });
          panel.onDidChangeVisibility(() => {
            render();
            if (panel.visible && Date.now() - last > 60000) refresh();
          });
          render();
          refresh();
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );
  const timer = setInterval(() => {
    if (!view?.visible && !scope && !store.get("usage.started")) return;
    if (
      Date.now() - last >= 300000 ||
      quotas(data).some((q) => q.end && q.end <= Date.now() && last < q.end) ||
      coupons(data, prefs.expiry, last).dates.some((c) => c.end <= Date.now())
    )
      refresh();
    else if (!busy) {
      render();
      void notify().catch(() => {});
    }
  }, 60000);
  const startup = setTimeout(() => {
    // The status bar needs the weekly quota even before the first panel open.
    if (!last && !busy && ctx.extensionMode === v.ExtensionMode.Production)
      refresh();
  }, 8000);
  ctx.subscriptions.push({
    dispose() {
      clearTimeout(startup);
      disposed = true;
      clearInterval(timer);
    },
  });
  if (ctx.extensionMode === v.ExtensionMode.Production)
    ctx.subscriptions.push(
      v.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("shelfKR.completionSound")) {
          queuedUntil = 0;
          blocked = false;
          if (view && !view.visible) {
            ready = false;
            view.webview.html = "";
          }
          render();
        } else if (e.affectsConfiguration("shelfKR.timeZone")) render();
      }),
    );
  return { action, refresh, chime };
}
module.exports = { register, html, commands, summary };
