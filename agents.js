function metadata(t) {
  const spawn = (t.source?.subAgent || t.source?.subagent)?.thread_spawn;
  const owner = t.parentThreadId || spawn?.parent_thread_id;
  if (!owner) return {};
  const flags = t.status?.activeFlags || [];
  const status = flags.includes("waitingOnApproval")
    ? "승인 대기"
    : flags.includes("waitingOnUserInput")
      ? "답변 대기"
      : { active: "진행 중", idle: "대기", systemError: "오류" }[
          t.status?.type
        ];
  return {
    owner,
    nick: t.agentNickname || spawn?.agent_nickname,
    role: t.agentRole || spawn?.agent_role,
    status,
  };
}
function children(rows, agents, hideDone) {
  const result = new Map(),
    allowed = new Set(rows.map((r) => r.id)),
    byParent = new Map();
  for (const agent of agents) {
    if (!agent.owner) continue;
    if (!byParent.has(agent.owner)) byParent.set(agent.owner, []);
    byParent.get(agent.owner).push(agent);
  }
  for (const id of allowed) {
    for (const a of byParent.get(id) || []) {
      if (allowed.has(a.id) || (hideDone && a.status === "완료")) continue;
      allowed.add(a.id);
      if (!result.has(id)) result.set(id, []);
      result.get(id).push({ ...a, name: a.nick || a.role || a.name });
    }
  }
  return result;
}
function lastState(chunk) {
  for (const line of chunk.split("\n").reverse()) {
    if (
      !/task_complete|task_started|turn_aborted|turn_complete|turn_started/.test(
        line,
      )
    )
      continue;
    try {
      const e = JSON.parse(line);
      if (e.type !== "event_msg") continue;
      const s = {
        task_complete: "완료",
        turn_complete: "완료",
        turn_aborted: "중단",
        task_started: "시작됨",
        turn_started: "시작됨",
      }[e.payload.type];
      if (s) return s;
    } catch {}
  }
}
async function transcript(call, row) {
  let cursor = null,
    lines = [],
    size = 0;
  const seen = new Set();
  do {
    const page = await call("thread/turns/list", {
      threadId: row.id,
      itemsView: "full",
      deferImages: true,
      sortDirection: "desc",
      limit: 20,
      cursor,
    });
    const chunk = [];
    for (const turn of [...page.data].reverse()) {
      for (const item of turn.items || []) {
        const text =
          item.type === "agentMessage"
            ? item.text
            : item.type === "userMessage"
              ? item.content
                  .filter((x) => x.type === "text")
                  .map((x) => x.text)
                  .join("\n")
              : null;
        if (!text) continue;
        chunk.push(
          (item.type === "agentMessage" ? "응답" : "요청") + "\n" + text,
        );
        size += text.length;
      }
    }
    lines = chunk.concat(lines);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) break;
    seen.add(cursor);
  } while (cursor && size < 1000000 && seen.size < 50);
  if (!lines.length) lines.push("저장된 요청이나 응답이 없습니다.");
  if (cursor) lines.unshift("긴 기록의 최근 부분만 표시합니다.");
  return [
    row.name + " · " + (row.role || "하위 에이전트") + " · 읽기 전용",
    ...lines,
  ].join("\n\n");
}
module.exports = { metadata, children, lastState, transcript };
