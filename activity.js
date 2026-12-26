// Only retain event identifiers and timestamps, never message content.
function activity(chunk, answered = new Set()) {
  const result = {};
  for (const line of chunk.split("\n").reverse()) {
    if (!line.includes("event_msg") && !line.includes("function_call"))
      continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    // Scan newest to oldest, including matching tool results across read boundaries.
    if (event.type === "response_item" && !result.state) {
      const call = event.payload;
      if (call?.call_id && call.type === "function_call_output")
        answered.add(call.call_id);
      if (
        call?.call_id &&
        call.type === "function_call" &&
        call.name === "request_user_input" &&
        !answered.has(call.call_id)
      ) {
        result.state = "답변 대기";
        if (event.timestamp) result.since = Date.parse(event.timestamp);
      }
      continue;
    }
    if (event.type !== "event_msg" || !event.payload) continue;
    const p = event.payload;
    const status = {
      task_started: "시작됨",
      turn_started: "시작됨",
      task_complete: "완료",
      turn_complete: "완료",
      turn_aborted: "중단",
    }[p.type];
    if (status && !result.state) {
      result.state = status;
      if (status === "시작됨" && event.timestamp)
        result.since = Date.parse(event.timestamp);
      result.turn = p.turn_id || event.timestamp;
    }
    if (
      !result.reply &&
      ((p.type === "agent_message" && p.phase !== "commentary" && p.message) ||
        (status === "완료" && p.last_agent_message))
    )
      result.reply = event.timestamp || p.turn_id;
    if (result.state && result.reply) break;
  }
  return result;
}
const recent = (mtime) => Date.now() - mtime < 5 * 60 * 1000;
function apply(row, info) {
  row.reply = info.reply;
  row.turn = info.turn;
  // A separate app-server can report idle for work owned by the editor.
  // Explicit approval/input and error signals always win.
  if (row.status === "답변 대기" && info.state === "답변 대기")
    row.since = info.since;
  if (row.status && !["대기", "진행 중"].includes(row.status)) return;
  if (info.state === "답변 대기") {
    row.status = info.state;
    row.since = info.since;
    return;
  }
  if (info.state === "시작됨") {
    if (row.status === "진행 중" || recent(info.mtime)) {
      row.status = "진행 중";
      row.since = info.since;
    } else if (!row.status) row.status = "상태 미확인";
  } else if (row.status !== "진행 중" && info.state) row.status = info.state;
}
function observe(previous, row, focused, now = Date.now()) {
  const reply = row.reply || previous?.reply;
  const changed = !!previous && !!row.reply && previous.reply !== row.reply;
  const unread = !focused && (changed || !!previous?.unread);
  const status = row.status;
  const timed =
    status === "진행 중" || require("./presentation").waiting(status);
  const same =
    previous?.status === status &&
    !(row.turn && previous?.turn && previous.turn !== row.turn);
  const stamp =
    Number.isFinite(row.since) && row.since > 0 && row.since <= now
      ? row.since
      : undefined;
  const since = timed
    ? (stamp ??
      (same && previous.since > 0 && previous.since <= now
        ? previous.since
        : now))
    : undefined;
  const approval =
    require("./presentation").waiting(status) && previous?.status !== status;
  const completed =
    previous &&
    status === "완료" &&
    (previous.status !== status || (row.turn && previous.turn !== row.turn)) &&
    (changed ||
      ["진행 중", "승인 대기", "답변 대기"].includes(previous.status) ||
      (previous.turn && row.turn !== previous.turn));
  return {
    record: { status, reply, turn: row.turn, unread, since },
    notify: approval || completed ? status : undefined,
  };
}
function snippet(text, query) {
  const clean = text.replace(/\s+/g, " ").trim();
  const i = clean.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) return;
  return (
    (i > 35 ? "…" : "") +
    clean.slice(Math.max(0, i - 35), i + query.length + 60) +
    (clean.length > i + query.length + 60 ? "…" : "")
  );
}
async function search(call, row, query, token) {
  let cursor = null;
  const seen = new Set();
  do {
    if (token.isCancellationRequested) return;
    const page = await call("thread/turns/list", {
      threadId: row.id,
      itemsView: "full",
      deferImages: true,
      sortDirection: "desc",
      limit: 20,
      cursor,
    });
    for (const turn of page.data) {
      for (const item of turn.items || []) {
        const text =
          item.type === "agentMessage"
            ? item.text
            : item.type === "userMessage"
              ? item.content
                  .filter((x) => x.type === "text")
                  .map((x) => x.text)
                  .join(" ")
              : null;
        const match = text && snippet(text, query);
        if (match) return match;
      }
    }
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw Error("검색 페이지 반복");
    seen.add(cursor);
  } while (cursor);
}
module.exports = { activity, apply, observe, search, snippet, recent };
