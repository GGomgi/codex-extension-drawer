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
