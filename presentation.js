const icons = {
  "승인 대기": ["bell", "charts.orange"],
  "답변 대기": ["question", "charts.purple"],
  "진행 중": ["sync~spin", "charts.green"],
  오류: ["error", "errorForeground"],
  중단: ["debug-pause", "descriptionForeground"],
};
function waiting(status) {
  return status === "승인 대기" || status === "답변 대기";
}
function attention(rows, index) {
  const items = [...rows, ...index.values()].filter((r) => waiting(r.status));
  if (!items.length) return [];
  return [
    {
      kind: "attention",
      id: "attention",
      name: "확인 필요",
      items: items.sort((a, b) => b.updated - a.updated),
    },
  ];
}
function progress(sub, detail, showStatus) {
  const done = sub.filter((a) => a.status === "완료").length;
  const unknown = sub.filter(
    (a) => !a.status || ["대기", "상태 미확인", "시작됨"].includes(a.status),
  ).length;
  const active = sub.some((a) => waiting(a.status) || a.status === "진행 중");
  const count =
    !showStatus || unknown ? String(sub.length) : done + "/" + sub.length;
  const label = detail || (active && showStatus) ? "하위 " + count : "";
  const tooltip =
    "직속 하위 " +
    sub.length +
    "개" +
    (showStatus
      ? " · 완료 " +
        done +
        "개" +
        (unknown ? " · 상태 미확인 " + unknown + "개" : "")
      : "");
  return { label, tooltip };
}
// A separate server may see a saved turn but no live status or session file.
function resolver() {
  const cache = new Map();
  return async function resolve(rows, lookup, now = Date.now()) {
    const ids = new Set(rows.map((r) => r.id));
    for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    let budget = 10;
    const jobs = [];
    for (const row of rows) {
      if (row.status && !["대기", "상태 미확인"].includes(row.status)) {
        cache.delete(row.id);
        continue;
      }
      const prev = cache.get(row.id);
      if (prev && prev.updated === row.updated && prev.until > now) {
        if (prev.status) row.status = prev.status;
        continue;
      }
      if (budget-- <= 0) continue;
      jobs.push(row);
    }
    const queue = jobs.values();
    await Promise.all(
      [1, 2].map(async () => {
        for (const row of queue) {
          let status;
          try {
            const turn = await lookup(row.id);
            status = { completed: "완료", failed: "오류", interrupted: "중단" }[
              turn?.status
            ];
          } catch {}
          if (status) row.status = status;
          cache.set(row.id, {
            updated: row.updated,
            status,
            until: now + (status ? 3600000 : 300000),
          });
        }
      }),
    );
  };
}
module.exports = { icons, waiting, attention, progress, resolver };

function running(rows, records) {
  // Keep the oldest active job first so new tasks append instead of moving the others.
  const items = rows
    .filter((r) => r.status === "진행 중")
    .sort(
      (a, b) =>
        (records[a.id]?.since || 0) - (records[b.id]?.since || 0) ||
        a.id.localeCompare(b.id),
    );
  return items.length
    ? [{ kind: "running", id: "running", name: "작업 중", items }]
    : [];
}
function elapsed(start, now = Date.now()) {
  if (!Number.isFinite(start) || start > now) return "";
  const seconds = Math.floor((now - start) / 1000),
    minutes = Math.floor(seconds / 60),
    hours = Math.floor(minutes / 60);
  if (hours >= 24)
    return Math.floor(hours / 24) + "일 " + (hours % 24) + "시간";
  if (hours) return hours + "시간 " + (minutes % 60) + "분";
  if (minutes) return minutes + "분 " + (seconds % 60) + "초";
  return seconds ? seconds + "초" : "방금";
}
function shortcut(id) {
  return id === "attention" || id === "running";
}
module.exports.running = running;
module.exports.elapsed = elapsed;
module.exports.shortcut = shortcut;

// TreeItem descriptions can be clipped before the label. Keep the short
// measurements at the leading edge, without changing the stored title.
// undefined means hidden, null means no saved measurement.
function conversationLabel(title, context, time, detail) {
  const values = [];
  if (context !== undefined)
    values.push(context === null ? "—" : context + (detail ? "% 사용" : "%"));
  if (time) values.push(time.replaceAll(" ", ""));
  return values.length ? values.join(" · ") + " " + title : title;
}

function remainingText(context, week, now = Date.now()) {
  const parts = [];
  if (context !== undefined)
    parts.push("컨텍스트 " + (context === null ? "—" : 100 - context + "%"));
  const showWeek = week && (!week.end || week.end > now);
  if (showWeek) parts.push("주간 " + week.left + "%");
  const suffix = showWeek || Number.isFinite(context) ? " 남음" : "";
  return parts.join("  │  ") + suffix;
}
module.exports.conversationLabel = conversationLabel;
module.exports.remainingText = remainingText;
