// Executed only inside the drawer webview. Never interpolate a title as HTML.
module.exports = function listClient() {
  const api = acquireVsCodeApi();
  const tree = document.getElementById("tree");
  const menu = document.getElementById("sort-menu");
  const toggled = new Set(api.getState()?.toggled || []);
  let roots = [], selected, cursor, dragging, pending, menuKey;
  const triggers = new Map();
  const star = "M8 1l2.1 4.4 4.9.7-3.5 3.5.8 4.9L8 12.2l-4.3 2.3.8-4.9L1 6.1l4.9-.7z";
  // Leave the lower-right corner open for the action sign.
  const starMinus = "M10.4 8.55 13.5 5.55 9 4.9 7 0.95 5 4.9 0.65 5.55 3.85 8.67 3.1 13.1 7 11 7.85 11.45 M9.8 12h5.4";
  const paths = {
    arrow: "M6 3l5 5-5 5",
    sort: "M4.5 14V2m-3 3 3-3 3 3M11.5 2v12m-3-3 3 3 3-3",
    comment: "M2 2h12v9H7l-4 3v-3H2z",
    folder: "M1 3h5l2 2h7v8H1z",
    "folder-library": "M1 4h5l2 2h7v8H1zM3 2h4l2 2h5",
    "star-minus": starMinus,
    "star-plus": starMinus + " M12.5 9.3v5.4",
    "star-empty": star,
    filter: "M1 2h14L9.5 8v5l-3 1V8z",
    more: "M3 8h.1M8 8h.1M13 8h.1",
    history: "M2 7a6 6 0 1 1 1 5M1 3v4h4M8 4v4l3 2",
    bell: "M2 12h12l-2-3V6a4 4 0 0 0-8 0v3zM7 14h2",
    question: "M5 5a3 3 0 1 1 5 2L8 9v1M8 13v.5",
    "sync~spin": "M2 7a6 6 0 0 1 11-2M13 1v4H9M14 9a6 6 0 0 1-11 2M3 15v-4h4",
    "debug-pause": "M5 2v12M11 2v12",
    error: "M8 2a6 6 0 1 1-.1 0M6 6l4 4M10 6l-4 4",
    "circle-filled": "M8 4a4 4 0 1 0 .01 0",
    hubot: "M2 5h12v8H2zM8 2v3M5 8v2M11 8v2",
    check: "M2 8l4 4 8-9",
  };
  function icon(name, color) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const path = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-width", name === "more" ? "2.5" : "1.25");
    svg.setAttribute("fill", name === "circle-filled" ? "currentColor" : "none");
    if (color) svg.style.color = "var(--vscode-" + color.replaceAll(".", "-") + ")";
    if (name === "sync~spin") svg.classList.add("spin");
    path.setAttribute("d", paths[name] || paths.comment);
    svg.append(path);
    return svg;
  }
  function span(cls, text = "") {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    return el;
  }
  const options = [...menu.querySelectorAll("button")];
  for (const option of options) {
    option.addEventListener("click", () => {
      menu.hidePopover();
      triggers.get(menuKey)?.focus({ preventScroll: true });
      if (option.getAttribute("aria-checked") !== "true")
        api.postMessage({ type: "sectionMode", key: menuKey, mode: option.value });
    });
  }
  function positionMenu() {
    if (!menu.matches(":popover-open")) return;
    const trigger = triggers.get(menuKey);
    if (!trigger) return menu.hidePopover();
    const rect = trigger.getBoundingClientRect();
    const top = rect.bottom + menu.offsetHeight <= window.innerHeight
      ? rect.bottom : Math.max(0, rect.top - menu.offsetHeight);
    menu.style.top = top + "px";
    menu.style.left = Math.max(0, rect.right - menu.offsetWidth) + "px";
  }
  menu.addEventListener("toggle", () => {
    if (!menu.matches(":popover-open")) return;
    positionMenu();
    menu.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      options.find((option) => option !== document.activeElement)?.focus();
    } else if (e.key === "Tab") menu.hidePopover();
  });
  window.addEventListener("resize", positionMenu);
  window.addEventListener("scroll", () => menu.hidePopover());
  function sectionButton({ key, section, label, mode }) {
    const recent = section === "recent";
    const choices = recent
      ? [["show", "그룹 대화 표시"], ["hide", "그룹 대화 숨기기"]]
      : [["manual", "사용자 지정순"], ["activity", "최근 활동순"]];
    const title = label + (recent ? " 표시 옵션" : " 정렬");
    const current = choices.find(([value]) => mode === value)[1];
    const button = document.createElement("button");
    triggers.set(key, button);
    button.dataset.mode = mode;
    button.className = "section-menu";
    button.popoverTargetElement = menu;
    button.setAttribute("aria-haspopup", "menu");
    button.title = title + " · " + current +
      (mode === "activity" ? "\n직접 순서를 바꾸려면 사용자 지정순을 선택하세요." : "");
    button.setAttribute("aria-label", button.title);
    if (mode === "hide") {
      button.classList.add("filtered");
      button.append(span("", "미분류만"), icon("filter"));
    } else if (recent) button.append(icon("more"));
    else button.append(span("", current.slice(0, -1)), icon("sort"));
    button.addEventListener("click", () => {
      menuKey = key;
      menu.setAttribute("aria-label", title);
      options.forEach((option, i) => {
        const [value, text] = choices[i];
        option.value = value;
        option.replaceChildren(icon("check"), document.createTextNode(text));
        option.setAttribute("aria-checked", String(value === mode));
      });
    });
    return button;
  }
  function select() {
    for (const row of tree.children) {
      if (row.dataset.thread)
        row.setAttribute("aria-selected", String(row.dataset.thread === selected));
    }
  }
  function focus(row) {
    if (!row) return;
    const old = tree.querySelector('[tabindex="0"]');
    if (old) old.tabIndex = -1;
    cursor = row.dataset.key;
    row.tabIndex = 0;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }
  function render() {
    const hadFocus = tree.contains(document.activeElement);
    const triggerKey = document.activeElement?.closest(".section-menu")?.closest(".row").dataset.key;
    triggers.clear();
    const scroll = document.documentElement.scrollTop;
    const fragment = document.createDocumentFragment();
    function add(entry, level, parent, auto = false) {
      const { key, label, section, children, thread } = entry;
      const group = !thread;
      const expanded = group !== toggled.has(key);
      const row = document.createElement("div");
      row.className = group ? "row group" : "row";
      row.dataset.key = key;
      if (parent) row.dataset.parent = parent;
      if (thread) row.dataset.thread = thread;
      row.dataset.vscodeContext = JSON.stringify({
        webviewSection: section, shelfKey: key, preventDefaultContextMenuItems: true,
        shelfAutoOrder: auto,
      });
      row.setAttribute("role", "treeitem");
      row.setAttribute("aria-level", level + 1);
      row.tabIndex = -1;
      row.title = entry.hint || label;
      if (auto)
        row.title += "\n최근 활동순 · 순서를 바꾸려면 사용자 지정순을 선택하세요.";
      row.style.setProperty("--level", level);
      const main = span("main");
      const twist = span("twist");
      if (children) {
        row.setAttribute("aria-expanded", expanded);
        twist.append(icon("arrow"));
      }
      const glyph = icon(entry.icon, entry.color);
      glyph.classList.add("icon");
      if (entry.icon === "star-empty") glyph.classList.add("favorite");
      main.append(twist, glyph, span("title", label));
      if (entry.description) main.append(span("detail", entry.description));
      if (entry.mode) main.append(sectionButton(entry));
      const editable = ["plain", "member", "fixed", "fixedMember"].includes(section);
      row.draggable = editable || section === "group";
      if (editable) {
        const actions = span("actions");
        const pinned = section === "fixed" || section === "fixedMember";
        for (const [action, title, shape] of [
          [pinned ? "unpin" : "pin", pinned ? "즐겨찾기에서 제거" : "즐겨찾기에 추가", pinned ? "star-minus" : "star-plus"],
          ["group", "그룹에 추가 또는 제외", "folder"],
        ]) {
          const button = document.createElement("button");
          button.title = title;
          button.setAttribute("aria-label", title);
          button.dataset.action = action;
          button.append(icon(shape));
          actions.append(button);
        }
        main.append(actions);
      }
      row.append(main);
      if (thread) {
        const pct = span("value percent", entry.remaining);
        if (entry.remaining) {
          pct.title = entry.remaining === "—" ? "컨텍스트 기록 없음" : "컨텍스트 " + entry.remaining + " 남음";
          pct.setAttribute("aria-label", pct.title);
        }
        row.append(pct, span("value time", entry.time));
      }
      fragment.append(row);
      if (children && expanded)
        for (const child of children) add(child, level + 1, key, entry.mode === "activity");
    }
    for (const root of roots) add(root, 0);
    tree.replaceChildren(fragment);
    select();
    const current = [...tree.children].find((r) => r.dataset.key === cursor) || tree.firstElementChild;
    if (current) current.tabIndex = 0;
    if (hadFocus) (triggers.get(triggerKey) || current)?.focus({ preventScroll: true });
    document.documentElement.scrollTop = scroll;
    positionMenu();
  }
  function save() {
    const groups = roots.find((r) => r.key === "groups");
    if (groups && toggled.has("groups") !== groups.collapsed) {
      groups.collapsed = toggled.has("groups");
      api.postMessage({ type: "groupsCollapsed", key: "groups", collapsed: groups.collapsed });
    }
    api.setState({ toggled: [...toggled] });
    render();
  }
  function toggle(row) {
    const key = row.dataset.key;
    if (toggled.has(key)) toggled.delete(key);
    else toggled.add(key);
    save();
  }
  tree.addEventListener("click", (e) => {
    const row = e.target.closest(".row");
    if (!row) return;
    if (e.target.closest(".section-menu")) return;
    focus(row);
    if (!row.dataset.thread || (row.hasAttribute("aria-expanded") && e.target.closest(".twist")))
      return toggle(row);
    const action = e.target.closest("button")?.dataset.action;
    api.postMessage({ type: action || "open", key: row.dataset.key });
  });
  tree.addEventListener("keydown", (e) => {
    const row = e.target.closest(".row");
    if (!row || e.target.closest("button")) return;
    const expanded = row.getAttribute("aria-expanded");
    switch (e.key) {
      case "Home": focus(tree.firstElementChild); break;
      case "End": focus(tree.lastElementChild); break;
      case "ArrowDown": focus(row.nextElementSibling); break;
      case "ArrowUp": focus(row.previousElementSibling); break;
      case "ArrowRight":
        if (expanded === "false") toggle(row);
        else if (row.nextElementSibling?.dataset.parent === row.dataset.key)
          focus(row.nextElementSibling);
        break;
      case "ArrowLeft":
        if (expanded === "true") toggle(row);
        else focus([...tree.children].find((r) => r.dataset.key === row.dataset.parent));
        break;
      case "Enter": case " ": row.click(); break;
      default: return;
    }
    e.preventDefault();
  });
  tree.addEventListener("dragstart", (e) => {
    const source = e.target.closest(".row");
    if (!source?.draggable || e.target.closest("button")) return e.preventDefault();
    dragging = source.dataset.key;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", "");
  });
  tree.addEventListener("dragover", (e) => {
    if (!dragging) return;
    e.preventDefault();
    tree.querySelector(".over")?.classList.remove("over");
    const target = e.target.closest(".row");
    const dest = target?.dataset.thread ? target.dataset.parent : target?.dataset.key;
    if (dragging.startsWith(dest + "/") && triggers.get(dest)?.dataset.mode === "activity") {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    target?.classList.add("over");
  });
  tree.addEventListener("drop", (e) => {
    e.preventDefault();
    const target = e.target.closest(".row")?.dataset.key;
    if (dragging && target) api.postMessage({ type: "drop", key: dragging, target });
  });
  tree.addEventListener("dragend", () => {
    dragging = undefined;
    tree.querySelector(".over")?.classList.remove("over");
    if (pending) {
      pending = false;
      render();
    }
  });
  window.addEventListener("message", ({ data }) => {
    if (data.type === "rows") {
      roots = data.roots;
      const groups = roots.find((r) => r.key === "groups");
      if (groups?.collapsed) toggled.add("groups");
      else toggled.delete("groups");
      selected = data.selected;
      document.getElementById("message").textContent = data.message || "";
      if (dragging) pending = true;
      else render();
    } else if (data.type === "select") {
      selected = data.selected;
      select();
    } else if (data.type === "collapse") {
      toggled.clear();
      for (const root of roots) toggled.add(root.key);
      save();
    }
  });
  api.postMessage({ type: "ready" });
};
