function sections(rows, state) {
  const map = new Map(rows.map((t) => [t.id, t]));
  function ordered(ids, mode) {
    const items = ids.map((id) => map.get(id)).filter(Boolean);
    // Only sort the display copy. Equal timestamps retain manual order.
    if (mode === "activity")
      items.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
    return { items, mode: mode === "activity" ? "activity" : "manual" };
  }
  const excluded = new Set(state.pins);
  if (state.hideGrouped)
    for (const group of state.groups)
      for (const id of group.ids) excluded.add(id);
  return [
    { id: "pins", name: "즐겨찾기", kind: "pins", ...ordered(state.pins, state.pinSort) },
    {
      id: "groups",
      name: "그룹",
      kind: "groups",
      collapsed: !!state.groupsCollapsed,
      items: state.groups.map((g) => ({
        id: g.id, name: g.name, color: g.color, kind: "group",
        ...ordered(g.ids, g.sortMode),
      })),
    },
    {
      id: "recent",
      name: "최근 대화",
      kind: "recent",
      mode: state.hideGrouped ? "hide" : "show",
      items: rows.filter((t) => !excluded.has(t.id)),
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
        : target.kind === "recent" ? groups.length : -1;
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
  const mode = dest === "pins" ? state.pinSort : groups.find((g) => g.id === dest)?.sortMode;
  if (mode === "activity" && ids.includes(id)) return false;
  if (old && old !== ids && dest !== "pins" && source.parent !== "pins")
    old.splice(old.indexOf(id), 1);
  if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);
  ids.splice(target.kind || mode === "activity" ? ids.length : ids.indexOf(target.id), 0, id);
  return true;
}
module.exports.drop = drop;
