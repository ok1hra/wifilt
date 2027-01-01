// PULT: how a DATA page shares the window between its sections.
//
//   desktop  the waterfall across the top, under it up to three columns. Each
//            column holds blocks one under another; a block is one section, or
//            several as tabs. Nothing scrolls but the blocks. A block is taken by
//            its header (or its tab) with the mouse and dropped in another
//            column, above or below another block, or on its header as a tab.
//            Alt+Shift+arrows do the same from the keyboard.
//   tablet   one column, every section folds, as the HTML has it.
//   phone    navigation at the bottom, one view at a time under the waterfall.
//
// The page describes itself on <main>:
//   data-pult="traffic|reply|stations,inbox"   columns | blocks + tabs ,
//   data-pult-nav="band:Traffic:traffic;..."   icon:label:sections; the rest is
//                                              the last item, More
// and a section may carry data-tab, its short name for a tab.
//
// Pages open a section in two different senses, so there are two calls:
//   Pult.reveal(el)   the operator asked for what is in el: bring it on screen
//   Pult.notice(name) something new is in a section: a dot, never a switch,
//                     because they may be typing in another one
// A plain details.open = true still selects a tab.
(function () {
  "use strict";
  const main = document.querySelector("main[data-pult]");
  if (!main) return;
  const all = [...main.querySelectorAll("details.compact-section[data-section]")];
  const fixed = all.find(d => d.dataset.section === "spectrum");
  const list = all.filter(d => d !== fixed);
  const byName = new Map(list.map(d => [d.dataset.section, d]));
  const host = (fixed || list[0]).parentElement;
  const KEY = "wifilt.pult." + location.pathname.replace(/\.html$/, "").replace(/[^a-z0-9]+/gi, "_");
  const COLS = 3;
  const wide = matchMedia("(min-width: 1056px)"), narrow = matchMedia("(max-width: 671px)");
  const standard = parse(main.dataset.pult);
  const views = (main.dataset.pultNav || "").split(";").filter(Boolean).map(v => {
    const [icon, label, names] = v.split(":");
    return {icon, label, names: names.split(",")};
  });
  const placed = new Set(views.flatMap(v => v.names));
  views.push({icon: "more", label: "More", names: [...byName.keys()].filter(n => !placed.has(n)), more: true});

  const ICONS = {
    band: "M3 12h3l3-8 4 16 3-8h5", chat: "M4 5h16v11H9l-5 4z",
    place: "M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
    send: "M4 12l16-8-6 16-3-6z", file: "M6 3h8l4 4v14H6zM14 3v4h4",
    more: "M5 12h.01M12 12h.01M19 12h.01"
  };

  let mode = "", layout = load(), view = 0, drag = null;
  let flat = {};              // what was folded before the columns took over
  const noticed = new Set();
  const board = make("div", "pult"), nav = make("nav", "pult-nav");
  nav.setAttribute("aria-label", "Sections");
  const reset = make("button", "pult-reset");
  reset.type = "button"; reset.textContent = "Reset layout"; reset.hidden = true;
  reset.addEventListener("click", () => { layout = parse(main.dataset.pult); store(); paint(); });

  function make(tag, cls) { const el = document.createElement(tag); el.className = cls; return el; }
  function parse(text) {
    const cols = text.split("|").map(col => col.split("+").filter(Boolean)
      .map(block => { const tabs = block.split(","); return {tabs, on: tabs[0], shut: false}; }));
    while (cols.length < COLS) cols.push([]);
    return cols;
  }
  // A stored layout outlives a release: sections that are gone are dropped and
  // new ones join the last block, so nothing can become unreachable.
  function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (!Array.isArray(saved) || saved.length !== COLS || !saved.every(Array.isArray)) return parse(main.dataset.pult);
    const seen = new Set();
    const cols = saved.map(col => col.map(b => {
      const tabs = (b && Array.isArray(b.tabs) ? b.tabs : []).filter(n => byName.has(n) && !seen.has(n) && seen.add(n));
      return {tabs, on: tabs.includes(b && b.on) ? b.on : tabs[0], shut: Boolean(b && b.shut)};
    }).filter(b => b.tabs.length));
    const lost = [...byName.keys()].filter(n => !seen.has(n));
    if (lost.length) {
      const col = [...cols].reverse().find(c => c.length);
      if (!col) return parse(main.dataset.pult);
      col[col.length - 1].tabs.push(...lost);
    }
    return cols;
  }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch (e) {} }
  const shape = cols => JSON.stringify(cols.map(c => c.map(b => b.tabs)));
  const title = d => d.dataset.tab || d.querySelector("summary > span").textContent.trim();
  function find(name) {
    for (let c = 0; c < layout.length; c++) for (let b = 0; b < layout[c].length; b++)
      if (layout[c][b].tabs.includes(name)) return {c, b, block: layout[c][b]};
    return null;
  }
  const live = block => block.tabs.filter(n => !byName.get(n).hidden);

  // ---- desktop ------------------------------------------------------------
  function paint() {
    if (mode !== "wide") return;
    const focus = document.activeElement;
    const scrolls = new Map(list.map(d => [d, d.parentElement.scrollTop]));
    const next = document.createDocumentFragment();
    layout.forEach((col, c) => {
      const colEl = make("div", "pult-col");
      colEl.dataset.col = c;
      col.forEach((block, b) => {
        const names = live(block);
        const el = make("div", "pult-block"), body = make("div", "pult-body");
        el.dataset.col = c; el.dataset.block = b;
        if (!names.length) el.hidden = true;
        else if (!names.includes(block.on)) block.on = names[0];
        if (names.length > 1) {
          block.shut = false;
          el.classList.add("tabbed");
          const bar = make("div", "pult-tabs");
          bar.setAttribute("role", "tablist");
          for (const n of names) {
            const tab = make("button", "pult-tab");
            tab.type = "button"; tab.dataset.name = n; tab.textContent = title(byName.get(n));
            tab.title = "Drag to another column";
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-selected", String(n === block.on));
            tab.classList.toggle("noticed", noticed.has(n));
            bar.append(tab);
          }
          el.append(bar);
        }
        el.classList.toggle("shut", block.shut);
        for (const n of block.tabs) {
          const d = byName.get(n);
          d.open = names.length > 1 ? n === block.on : !block.shut;
          d.querySelector("summary > span").title = "Drag to another column";
          body.append(d);
        }
        el.append(body);
        colEl.append(el);
      });
      colEl.classList.toggle("empty", ![...colEl.children].some(x => !x.hidden));
      next.append(colEl);
    });
    board.replaceChildren(next);
    if (!board.isConnected) { if (fixed) fixed.after(board); else host.prepend(board); }
    for (const [d, top] of scrolls) if (top) d.parentElement.scrollTop = top;
    if (focus && focus !== document.activeElement && focus.isConnected) focus.focus({preventScroll: true});
    reset.hidden = shape(layout) === shape(standard);
    watcher.takeRecords();    // our own opening and closing is not news
    // Maps and the waterfall measure their box.
    window.dispatchEvent(new Event("resize"));
  }
  function select(name) {
    const at = find(name);
    if (!at) return;
    noticed.delete(name);
    at.block.on = name; at.block.shut = false;
    store(); paint();
  }

  // ---- phone --------------------------------------------------------------
  function show(i) {
    view = i;
    document.body.dataset.pultView = i;
    document.body.classList.toggle("pult-more", Boolean(views[i].more));
    for (const d of list) {
      const here = views[i].names.includes(d.dataset.section);
      d.classList.toggle("pult-off", !here);
      // A view of its own needs no folding: it would leave an empty screen.
      d.classList.toggle("pult-sole", !views[i].more && here);
      if (here) { if (!views[i].more) d.open = true; noticed.delete(d.dataset.section); }
    }
    [...nav.children].forEach((b, n) => {
      if (n === i) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      b.classList.toggle("noticed", views[n].names.some(x => noticed.has(x)));
    });
    watcher.takeRecords();
  }
  views.forEach((v, i) => {
    const b = make("button", "");
    b.type = "button";
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ICONS[v.icon] || ICONS.more) + '"/></svg>';
    b.append(v.label);
    b.addEventListener("click", () => { show(i); window.scrollTo(0, 0); });
    nav.append(b);
  });
  nav.style.gridTemplateColumns = "repeat(" + views.length + ", minmax(0, 1fr))";

  // ---- switching between the three ----------------------------------------
  function arrange() {
    const want = wide.matches ? "wide" : narrow.matches ? "narrow" : "flow";
    if (want === mode) return;
    cancel();
    if (mode === "wide") {
      let after = fixed;
      for (const d of list) {
        if (after) after.after(d); else host.prepend(d);
        after = d;
        d.open = Boolean(flat[d.dataset.section]);
      }
      board.remove();
    }
    for (const d of list) d.classList.remove("pult-off", "pult-sole");
    document.body.classList.remove("pult-more");
    nav.remove();
    if (want === "wide") for (const d of list) flat[d.dataset.section] = d.open;
    mode = want;
    document.body.classList.toggle("pult-wide", mode === "wide");
    host.classList.toggle("pult-host", mode === "wide");
    document.body.classList.toggle("pult-narrow", mode === "narrow");
    if (mode === "wide") paint(); else reset.hidden = true;
    if (mode === "narrow") { document.body.append(nav); show(view); }
    watcher.takeRecords();
  }

  const watcher = new MutationObserver(records => {
    let hiddenChanged = false;
    for (const r of records) {
      const d = r.target, name = d.dataset.section;
      if (r.attributeName === "hidden") { hiddenChanged = true; continue; }
      if (mode === "narrow" && d.classList.contains("pult-sole") && !d.open) d.open = true;
      if (mode !== "wide") continue;
      const at = find(name);
      if (!at) continue;
      if (live(at.block).length > 1) {
        if (d.open && at.block.on !== name) select(name);
        else if (!d.open && at.block.on === name) d.open = true;
      } else if (at.block.shut === d.open) {
        at.block.shut = !d.open;
        d.closest(".pult-block").classList.toggle("shut", at.block.shut);
        store();
      }
    }
    if (hiddenChanged) paint();
    watcher.takeRecords();
  });
  for (const d of list) watcher.observe(d, {attributes: true, attributeFilter: ["open", "hidden"]});

  // ---- moving blocks ------------------------------------------------------
  function take(name) {
    const at = find(name);
    at.block.tabs.splice(at.block.tabs.indexOf(name), 1);
    if (!at.block.tabs.length) layout[at.c].splice(at.b, 1);
    else if (at.block.on === name) at.block.on = live(at.block)[0] || at.block.tabs[0];
  }
  // to: {block, index} joins it as a tab, {col, before} makes a block of its own.
  function move(name, to) {
    take(name);
    if (to.block) {
      to.block.tabs.splice(Math.min(to.index, to.block.tabs.length), 0, name);
      to.block.on = name; to.block.shut = false;
    } else {
      const col = layout[to.col], at = to.before ? col.indexOf(to.before) : -1;
      col.splice(at < 0 ? col.length : at, 0, {tabs: [name], on: name, shut: false});
    }
    store(); paint();
  }

  const ghost = make("div", "pult-ghost"), mark = make("div", "pult-mark");
  function handle(target) {
    const tab = target.closest(".pult-tab");
    if (tab) return tab.dataset.name;
    const head = target.closest(".pult-block:not(.tabbed) .compact-section > summary");
    if (!head || target.closest("button, input, select, a, label, [role=button], .summary-flag")) return "";
    const d = head.parentElement;
    return byName.get(d.dataset.section) === d ? d.dataset.section : "";
  }
  function target(x, y, name) {
    const under = document.elementFromPoint(x, y);
    const colEl = under && under.closest(".pult-col");
    if (!colEl) return null;
    const c = Number(colEl.dataset.col), el = under.closest(".pult-block");
    if (!el) {
      const last = [...colEl.children].filter(b => !b.hidden).pop();
      const box = colEl.getBoundingClientRect(), top = last ? last.getBoundingClientRect().bottom : box.top;
      return {to: {col: c}, box: {left: box.left, top, width: box.width, height: box.bottom - top}};
    }
    const block = layout[c][Number(el.dataset.block)], box = el.getBoundingClientRect();
    const head = el.querySelector(".pult-tabs") || el.querySelector("summary");
    const bar = head.getBoundingClientRect(), own = block.tabs.length === 1 && block.tabs[0] === name;
    if (own) return null;
    if (y <= bar.bottom) {
      const tabs = [...el.querySelectorAll(".pult-tab")].filter(t => t.dataset.name !== name);
      const right = tabs.find(t => { const r = t.getBoundingClientRect(); return y < r.bottom && x < r.left + r.width / 2; });
      const others = block.tabs.filter(n => n !== name);
      return {to: {block, index: right ? others.indexOf(right.dataset.name) : others.length},
        box: {left: bar.left, top: bar.top, width: bar.width, height: bar.height}};
    }
    const low = y > box.top + box.height / 2;
    return {to: {col: c, before: low ? layout[c][Number(el.dataset.block) + 1] : block},
      box: {left: box.left, top: low ? box.top + box.height / 2 : box.top, width: box.width, height: box.height / 2}};
  }
  function cancel() {
    if (!drag) return;
    drag = null;
    document.body.classList.remove("pult-dragging");
    ghost.remove(); mark.remove();
  }
  board.addEventListener("pointerdown", event => {
    // A finger on a header scrolls or folds; moving blocks is for a mouse or a pen.
    if (event.button !== 0 || event.pointerType === "touch") return;
    const name = handle(event.target);
    if (name) drag = {name, x: event.clientX, y: event.clientY, on: false, drop: null};
  });
  window.addEventListener("pointermove", event => {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.on = true;
      document.body.classList.add("pult-dragging");
      ghost.textContent = title(byName.get(drag.name));
      document.body.append(mark, ghost);
    }
    event.preventDefault();
    ghost.style.transform = "translate(" + (event.clientX + 12) + "px," + (event.clientY + 12) + "px)";
    drag.drop = target(event.clientX, event.clientY, drag.name);
    mark.hidden = !drag.drop;
    if (drag.drop) for (const k in drag.drop.box) mark.style[k] = drag.drop.box[k] + "px";
  });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const {on, drop, name} = drag;
    cancel();
    if (!on) return;
    // The click that ends a drag must not fold the block or pick a tab.
    const swallow = event => { event.preventDefault(); event.stopPropagation(); };
    window.addEventListener("click", swallow, {capture: true, once: true});
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (drop) move(name, drop.to);
  });
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", cancel);
  window.addEventListener("keydown", event => {
    if (drag && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
  }, true);

  function headOf(name) {
    return board.querySelector('.pult-tab[data-name="' + name + '"]') || byName.get(name).querySelector("summary");
  }
  board.addEventListener("click", event => {
    const tab = event.target.closest(".pult-tab");
    if (tab) { select(tab.dataset.name); headOf(tab.dataset.name).focus({preventScroll: true}); }
  });
  board.addEventListener("keydown", event => {
    const name = /^Arrow/.test(event.key) ? handle(event.target) : "";
    if (!name) return;
    const at = find(name), side = {ArrowLeft: -1, ArrowRight: 1}[event.key] || 0;
    if (event.altKey && event.shiftKey) {
      event.preventDefault();
      if (side) {
        if (!layout[at.c + side]) return;
        move(name, {col: at.c + side});
      } else {
        const col = layout[at.c], up = event.key === "ArrowUp";
        if (at.block.tabs.length > 1) move(name, {col: at.c, before: up ? at.block : col[at.b + 1]});
        else if (up && at.b) move(name, {col: at.c, before: col[at.b - 1]});
        else if (!up && col[at.b + 1]) move(name, {col: at.c, before: col[at.b + 2]});
      }
      headOf(name).focus({preventScroll: true});
    } else if (side && !event.altKey && !event.ctrlKey && event.target.closest(".pult-tab")) {
      const names = live(at.block), next = names[(names.indexOf(name) + side + names.length) % names.length];
      event.preventDefault();
      select(next);
      headOf(next).focus({preventScroll: true});
    }
  });

  window.Pult = {
    // The columns decide what is open; the page must neither restore nor save it.
    managed: d => mode === "wide" && byName.get(d.dataset.section) === d,
    restore(d, open) { if (this.managed(d)) flat[d.dataset.section] = open; else if (!d.classList.contains("pult-sole")) d.open = open; },
    reveal(el) {
      const d = el && list.find(x => x === el || x.contains(el));
      if (!d) return;
      if (mode === "wide") select(d.dataset.section);
      else {
        if (mode === "narrow" && !views[view].names.includes(d.dataset.section))
          show(views.findIndex(v => v.names.includes(d.dataset.section)));
        d.open = true;
      }
    },
    notice(name) {
      const d = byName.get(name);
      if (!d) return;
      const at = find(name);
      if (mode === "flow") d.open = true;
      else if (mode === "narrow") { if (!views[view].names.includes(name)) { noticed.add(name); show(view); } }
      else if (at.block.on !== name) { noticed.add(name); paint(); }
      else if (at.block.shut) select(name);
    },
    layout: () => layout.map(c => c.map(b => b.tabs.slice())),
    select, move: (name, col) => move(name, {col})
  };

  const footer = document.querySelector(".js8-page-footer");
  if (footer) footer.append(reset);
  wide.addEventListener("change", arrange);
  narrow.addEventListener("change", arrange);
  arrange();
})();
