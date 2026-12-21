function sections(rows, state) {
  const map = new Map(rows.map((t) => [t.id, t]));
  const resolve = (ids) => ids.map((id) => map.get(id)).filter(Boolean);
  const pinned = new Set(state.pins);
  return [
    ...state.groups.map((g) => ({
      ...g,
      kind: "group",
      items: resolve(g.ids),
    })),
    { id: "pins", name: "고정 대화", kind: "pins", items: resolve(state.pins) },
    {
      id: "recent",
      name: "최근 대화",
      kind: "recent",
      items: rows.filter((t) => !pinned.has(t.id)),
    },
  ];
}
function toggle(ids, id) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}
function move(ids, id, step) {
  const i = ids.indexOf(id),
    j = i + step;
  if (i >= 0 && j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]];
}
module.exports = { sections, toggle, move };

// Only change shortcuts. Recent is always sorted by Codex activity.
function drop(state, source, target) {
  if (!source || !target || source.owner || target.owner) return false;
  const groups = state.groups;
  if (source.kind === "group") {
    const from = groups.findIndex((g) => g.id === source.id);
    if (from < 0 || !target.kind || source.id === target.id) return false;
    const to =
      target.kind === "group"
        ? groups.findIndex((g) => g.id === target.id)
        : groups.length;
    if (to < 0) return false;
    const [group] = groups.splice(from, 1);
    groups.splice(to > from ? to - 1 : to, 0, group);
    return true;
  }
  if (source.kind) return false;
  const id = source.id;
  const dest = target.kind ? target.id : target.parent;
  const list = (key) =>
    key === "pins" ? state.pins : groups.find((g) => g.id === key)?.ids;
  const old = list(source.parent);
  if (source.parent !== "recent" && !old?.includes(id)) return false;
  if (dest === "recent") {
    if (!old) return false;
    old.splice(old.indexOf(id), 1);
    return true;
  }
  const ids = list(dest);
  if (!ids || (!target.kind && (id === target.id || !ids.includes(target.id))))
    return false;
  if (old && old !== ids && dest !== "pins" && source.parent !== "pins")
    old.splice(old.indexOf(id), 1);
  if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);
  ids.splice(target.kind ? ids.length : ids.indexOf(target.id), 0, id);
  return true;
}
module.exports.drop = drop;
