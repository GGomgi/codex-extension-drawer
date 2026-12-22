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
function apply(row, info) {
  row.reply = info.reply;
  row.turn = info.turn;
  if (info.state === "답변 대기" && (!row.status || row.status === "진행 중")) {
    row.status = "답변 대기";
    return;
  }
  if (row.status && row.status !== "대기") return;
  if (info.state === "시작됨") {
    if (!row.status)
      row.status = Date.now() - info.mtime < 300000 ? "진행 중" : "상태 미확인";
  } else if (info.state) row.status = info.state;
}
function observe(previous, row, focused) {
  const reply = row.reply || previous?.reply;
  const changed = !!previous && !!row.reply && previous.reply !== row.reply;
  const unread = !focused && (changed || !!previous?.unread);
  const status = row.status;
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
    record: { status, reply, turn: row.turn, unread },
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
module.exports = { activity, apply, observe, search, snippet };
