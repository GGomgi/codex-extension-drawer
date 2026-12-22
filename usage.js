const { activity, apply } = require("./activity");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const hour = 3600000,
  day = 24 * hour;
function latest(lines) {
  for (const line of lines.split("\n").reverse()) {
    if (!line.includes("token_count") && !line.includes("compacted")) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (
      event.type === "compacted" ||
      event.payload?.type === "context_compacted"
    )
      return null;
    if (event.type !== "event_msg" || event.payload?.type !== "token_count")
      continue;
    const info = event.payload.info;
    const used = info?.last_token_usage?.total_tokens,
      max = info?.model_context_window;
    if (
      Number.isSafeInteger(used) &&
      used >= 0 &&
      Number.isSafeInteger(max) &&
      max > 0
    )
      return {
        used,
        max,
        percent: Math.min(100, Math.round((100 * used) / max)),
      };
  }
  return undefined;
}
// Only inspect bounded tails of the current account's session logs. Cache counts and task states only.
function reader(
  home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
) {
  const cache = new Map();
  async function one(row) {
    const file = row.file;
    if (
      !file ||
      !file.endsWith("-" + row.id + ".jsonl") ||
      !path.resolve(file).startsWith(path.resolve(home, "sessions") + path.sep)
    )
      return;
    const st = await fs.stat(file);
    if (!st.isFile()) return;
    const key = st.mtimeMs + "-" + st.size;
    if (cache.get(file)?.key === key) {
      apply(row, cache.get(file).info);
      return cache.get(file).value;
    }
    const handle = await fs.open(file, "r");
    try {
      const answered = new Set();
      let end = st.size,
        rest = "",
        value,
        info = { mtime: st.mtimeMs };
      for (
        let i = 0;
        i < 8 && end > 0 && (value === undefined || !info.state || !info.reply);
        i++
      ) {
        const size = Math.min(end, 65536);
        end -= size;
        const data = Buffer.alloc(size);
        await handle.read(data, 0, size, end);
        const chunk = data.toString() + rest;
        const pos = end ? chunk.indexOf("\n") : -1;
        if (end && pos < 0) {
          rest = chunk;
          continue;
        }
        if (value === undefined) value = latest(chunk.slice(pos + 1));
        if (!info.state || !info.reply) {
          const found = activity(chunk.slice(pos + 1), answered);
          if (!info.state && found.state) {
            info.state = found.state;
            info.turn = found.turn;
            info.since = found.since;
          }
          info.reply ??= found.reply;
        }
        rest = chunk.slice(0, pos);
      }
      cache.set(file, { key, value, info });
      apply(row, info);
      return value;
    } finally {
      await handle.close();
    }
  }
  return async (rows) => {
    const pending = rows.values();
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (const row of pending) {
          row.context = await one(row).catch(() => undefined);
          delete row.file;
        }
      }),
    );
  };
}
function duration(ms) {
  if (ms <= 0) return "갱신 대기";
  const mins = Math.ceil(ms / 60000);
  return [
    Math.floor(mins / 1440) + "일",
    (Math.floor(mins / 60) % 24) + "시간",
    (mins % 60) + "분",
  ]
    .filter((x) => !x.startsWith("0"))
    .join(" ");
}
function stamp(date, zone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return p.year + "-" + p.month + "-" + p.day + " " + p.hour + ":" + p.minute;
}
function instant(s, zone) {
  const parse = (x) => Date.parse(x.replace(" ", "T") + "Z");
  const target = parse(s);
  if (!Number.isFinite(target)) return NaN;
  let n = target;
  for (let i = 0; i < 3; i++) n += target - parse(stamp(n, zone));
  return stamp(n, zone) === s ? n : NaN;
}
function quotas(data) {
  const r = data?.rateLimitsByLimitId?.codex || data?.rateLimits;
  return [r?.primary, r?.secondary]
    .filter((x) => Number.isFinite(x?.usedPercent))
    .map((x) => ({
      title:
        { 300: "5시간", 10080: "주간" }[x.windowDurationMins] ||
        (x.windowDurationMins ? x.windowDurationMins + "분" : "사용"),
      left: Math.max(0, Math.min(100, Math.round(100 - x.usedPercent))),
      end: x.resetsAt * 1000,
    }));
}
function coupons(data, manual, now) {
  const info = data?.rateLimitResetCredits;
  const count = info?.availableCount;
  const credits = (count === 0 ? [] : info?.credits || []).filter(
    (c) => c.status === "available",
  );
  const dates = credits
    .filter((c) => c.expiresAt === null || c.expiresAt * 1000 > now)
    .map((c) => ({
      id: c.id,
      end: c.expiresAt === null ? Infinity : c.expiresAt * 1000,
    }));
  const missing = count == null || count > credits.length;
  if (manual > now && missing)
    dates.push({ id: "manual", end: manual, manual: true });
  return { count, missing, dates: dates.sort((a, b) => a.end - b.end) };
}
function alerts(data, prefs, now, zone) {
  const notices = [];
  for (const c of coupons(data, prefs.expiry, now).dates) {
    const remaining = c.end - now;
    const h = [3, 24, 72].find((h) => remaining <= h * hour);
    if (h)
      notices.push({
        id: "coupon-" + c.id + "-" + c.end + "-" + h,
        text:
          (c.manual ? "직접 입력한 " : "") +
          "초기화 쿠폰 만료까지 " +
          duration(remaining) +
          " 남았습니다.",
      });
  }
  const date = prefs.date;
  if (date && date >= stamp(now, zone).slice(0, 10)) {
    const d = [1, 3, 7].find(
      (d) =>
        now >=
        instant(
          new Date(Date.parse(date) - d * day).toISOString().slice(0, 10) +
            " 09:00",
          zone,
        ),
    );
    if (d)
      notices.push({
        id: "renew-" + date + "-" + d,
        text:
          date +
          " 요금제 갱신 예정 · " +
          (prefs.note || "결제 전에 플랜을 확인하세요."),
      });
  }
  return notices;
}
function calendar(data, prefs, now) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Codex Drawer//KR",
  ];
  const utc = (n) =>
    new Date(n).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  function add(title, start, alarm) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" +
        createHash("sha256")
          .update(title + start)
          .digest("hex")
          .slice(0, 24) +
        "@drawer",
      "DTSTAMP:" + utc(now),
      start,
      "SUMMARY:" + title,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + title,
      "TRIGGER:" + alarm,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  if (prefs.date)
    add(
      "ChatGPT 요금제 갱신 확인",
      "DTSTART;VALUE=DATE:" + prefs.date.replaceAll("-", ""),
      "-P3D",
    );
  for (const c of coupons(data, prefs.expiry, now).dates)
    if (Number.isFinite(c.end))
      add("Codex 초기화 쿠폰 만료", "DTSTART:" + utc(c.end), "-PT24H");
  if (lines.length === 3) return;
  return [...lines, "END:VCALENDAR", ""].join("\r\n");
}
module.exports = {
  reader,
  latest,
  quotas,
  coupons,
  duration,
  stamp,
  instant,
  alerts,
  calendar,
};
