(function () {
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const percent = v => `${Math.round(v * 100)}%`;
  const depth = v => `${Math.round(v)}″`;
  const crowdWord = v => v < 35 ? "Quiet" : v < 55 ? "Moderate" : v < 75 ? "Busy" : "Packed";
  const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
  const closeButton = `<button class="close" aria-label="Close">${icon("close")}</button>`;

  const DATA = window.SKIIP_DATA;
  const season = createSeason(DATA);
  const { DAY, GEN, PASSES, STATES, REGIONS, months, month, wday, fmtDay, byId } = season;
  const metrics = {
    score: { name: "Best match", unit: "Match / 100", icon: "star" },
    powder: { name: "Most powder", unit: "Powder chance", factor: 100, suffix: "%", icon: "snow" },
    base: { name: "Deepest base", unit: "Base depth", suffix: "″", icon: "mountain" },
    quiet: { name: "Least crowded", unit: "Quiet / 100", factor: 100, icon: "crowds" }
  };
  let stored;
  try { stored = JSON.parse(localStorage.getItem("skiip")); } catch {}
  const state = season.restore(stored || {});
  let view = "calendar";
  let metric = "score";
  let results;
  let count = 6;
  const available = () => DATA.resorts.filter(r => season.onPass(r, state.passes));
  const saved = c => state.plan.some(p => p.r === c.r.id && p.start === c.start && p.n === c.n);
  const lengthLabel = n => `${n} ${n === 1 ? "day" : "days"}`;
  const rounded = c => Math.round(c[metric] * (metrics[metric].factor || 1));
  const value = c => c.blocked || `${rounded(c)}${metrics[metric].suffix || ""}`;
  let low, high;
  function level(c) {
    if (c.blocked) return "blocked";
    if (high === low) return 2;
    return Math.min(5, Math.max(0, Math.floor(6 * (rounded(c) - low) / (high - low))));
  }
  function label(start, n = state.trip) {
    const end = start + (n - 1) * DAY;
    return n === 1 ? fmtDay(start) : `${fmtDay(start)} – ${month(start) === month(end) ? new Date(end).getUTCDate() : fmtDay(end)}`;
  }
  function weekdays(start, n) {
    return n === 1 ? wday(start) : `${wday(start)} – ${wday(start + (n - 1) * DAY)}`;
  }
  function persist() {
    try { localStorage.setItem("skiip", JSON.stringify(state)); } catch {
      el("status").textContent = "Storage unavailable. Changes will last until you reload.";
    }
  }

  // Keep outgoing elements mounted until their transitions finish. A newer
  // interaction supersedes any pending hide or content replacement.
  const pending = new WeakMap();
  function exit(node, finish) {
    pending.set(node, finish);
    node.classList.add("leaving");
    // Wait a frame so the leaving transition is registered before we sample it.
    requestAnimationFrame(() => {
      if (pending.get(node) !== finish) return;
      const animations = node.getAnimations();
      if (!animations.length) return complete();
      Promise.allSettled(animations.map(a => a.finished)).then(complete);
    });
    function complete() {
      if (pending.get(node) !== finish) return;
      pending.delete(node);
      finish();
      node.classList.remove("leaving");
    }
  }
  function reveal(node) {
    pending.delete(node);
    node.classList.remove("leaving");
    if (node.matches("dialog")) {
      if (!node.open) node.showModal();
    } else node.hidden = false;
  }
  function replace(node, html, after) {
    function commit() {
      node.innerHTML = html;
      after?.();
    }
    if (node.childElementCount && node.getClientRects().length) exit(node, commit);
    else commit();
  }
  function dismiss(dialog) {
    exit(dialog, () => dialog.close());
  }
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.addEventListener("cancel", e => {
      e.preventDefault();
      if (openMenu) closeMenu(true);
      else dismiss(dialog);
    });
  });

  const fields = [
    ["passes", "pass", "Season pass"],
    ["locations", "pin", "Resort or region"],
    ["when", "calendar", "Start month"],
    ["trip", "sun", "Trip length"]
  ];
  el("fields").innerHTML = fields.map(([id, symbol, title]) => `
    <div class="field dropdown">
      <button type="button" class="filter" data-menu="${id}" aria-controls="${id}" aria-expanded="false">
        ${icon(symbol)}<span>${title}<strong id="${id}-value"></strong></span>${icon("down")}
      </button>
      <div class="menu" id="${id}" role="group" aria-label="${title}" hidden></div>
    </div>`).join("");

  function locationName() {
    const selected = results.resorts;
    if (!state.locations.length) return "All regions";
    if (selected.length === 1) return selected[0].name;
    const region = selected[0]?.region;
    if (region && selected.every(r => r.region === region) &&
        available().filter(r => r.region === region).length === selected.length) return region;
    return `${selected.length} resorts`;
  }
  function sync() {
    const name = locationName();
    const pass = state.passes.length === 1 ? PASSES[state.passes[0]] : `${state.passes.length} passes`;
    el("passes-value").textContent = pass;
    el("locations-value").textContent = name;
    el("when-value").textContent = state.when || "All season";
    el("trip-value").textContent = lengthLabel(state.trip);
    el("scope").textContent = name;
    el("pass-name").textContent = pass;
    el("length").textContent = lengthLabel(state.trip);
    el("period").textContent = view === "cards" ? ` · ${state.when || "All season"}` : "";
    el("weekend").checked = state.weekend;
    el("count").textContent = state.plan.length;
    el("heading").textContent = view === "calendar" ? "Ski calendar" : "Top trips";
    el("order").textContent = metrics[metric].name;
    document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
  }
  function option(text, selected, attr) {
    return `<button type="button" ${attr} aria-pressed="${selected}">${esc(text)}${icon("check")}</button>`;
  }
  function check(text, key, id, checked) {
    return `<label><input type="checkbox" data-check="${key}" value="${esc(id)}" ${checked ? "checked" : ""}>
      <span class="tick">${icon("check")}</span>${esc(text)}</label>`;
  }
  function menuItems(id) {
    const done = '<button type="button" class="done">Done</button>';
    if (id === "sortBy") return Object.entries(metrics).map(([k, m]) => option(m.name, k === metric, `data-sort="${k}"`)).join("");
    if (id === "trip") return Array.from({ length: 7 }, (_, i) => option(lengthLabel(i + 1), state.trip === i + 1, `data-length="${i + 1}"`)).join("");
    if (id === "when") return ["", ...months].map(m => option(m || "All season", m === state.when, `data-month="${m}"`)).join("");
    if (id === "passes") return Object.entries(PASSES).map(([k, text]) => check(text, "passes", k, state.passes.includes(k))).join("") + done;
    if (id === "locations") {
      const groups = REGIONS.map(region => {
        const resorts = available().filter(r => r.region === region);
        if (!resorts.length) return "";
        return `<div class="group">${check(region, "region", region, false)}
          ${resorts.map(r => check(r.name, "resort", r.id, false)).join("")}</div>`;
      });
      return `<div class="search">${icon("magnifier")}<input id="search" aria-label="Search resorts and regions" placeholder="Search resorts or regions" autocomplete="off"></div>
        ${option("All regions", !state.locations.length, 'class="all"')}
        ${groups.join("")}<p id="no-resorts" hidden>No matching resorts</p>${done}`;
    }
  }
  function syncChecks() {
    el("locations").querySelector(".all").setAttribute("aria-pressed", !state.locations.length);
    for (const box of el("locations").querySelectorAll("[data-check]")) {
      if (box.dataset.check === "resort") box.checked = state.locations.includes(box.value);
      else {
        const group = available().filter(r => r.region === box.value);
        const num = group.filter(r => state.locations.includes(r.id)).length;
        box.checked = num === group.length;
        box.indeterminate = num > 0 && !box.checked;
      }
    }
  }
  el("locations").oninput = e => {
    if (e.target.id !== "search") return;
    const term = e.target.value.toLowerCase().trim();
    let found = false;
    el("locations").querySelectorAll(".group").forEach(group => {
      const region = group.querySelector("input").value.toLowerCase();
      let match = false;
      group.querySelectorAll("[data-check=resort]").forEach(input => {
        const r = byId.get(input.value);
        const visible = `${region} ${r.name} ${STATES[r.state]}`.toLowerCase().includes(term);
        input.closest("label").hidden = !visible;
        match ||= visible;
      });
      group.hidden = !match;
      found ||= match;
    });
    el("no-resorts").hidden = found;
  };

  let openMenu;
  function closeMenu(focus = false) {
    if (!openMenu) return;
    const trigger = openMenu;
    openMenu = null;
    const menu = el(trigger.dataset.menu);
    trigger.setAttribute("aria-expanded", "false");
    menu.inert = true;
    exit(menu, () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
      menu.hidden = true;
    });
    if (focus) trigger.focus({ preventScroll: true });
  }
  // Hero menus open in the top layer because the results sheet paints over the hero.
  function placeMenu() {
    const menu = el(openMenu.dataset.menu);
    const field = openMenu.getBoundingClientRect();
    const docked = Boolean(openMenu.closest("#dock"));
    const form = (docked ? el("dock") : el("filters")).getBoundingClientRect();
    const narrow = innerWidth <= 760;
    const anchor = docked ? form : narrow ? field : form;
    const gap = narrow || docked ? 8 : 10;
    menu.style.width = narrow || docked ? `${form.width}px` : "";
    menu.style.maxHeight = "";
    menu.style.setProperty("--trigger", `${field.width}px`);
    const below = innerHeight - anchor.bottom - gap - 12;
    const above = anchor.top - gap - 12;
    const up = docked || (menu.offsetHeight > below && above > below);
    menu.style.maxHeight = `${Math.min(menu.offsetHeight, up ? above : below)}px`;
    const left = narrow || docked ? form.left : Math.min(field.left, innerWidth - menu.offsetWidth - 12);
    menu.style.left = `${left}px`;
    menu.style.top = `${up ? anchor.top - gap - menu.offsetHeight : anchor.bottom + gap}px`;
  }
  function toggleMenu(trigger) {
    const same = openMenu === trigger;
    closeMenu();
    if (same) return;
    openMenu = trigger;
    const id = trigger.dataset.menu;
    const menu = el(id);
    if (id === "locations" || id === "trip") trigger.parentNode.append(menu);
    if (id !== "other") menu.innerHTML = menuItems(id);
    if (id === "locations") syncChecks();
    trigger.setAttribute("aria-expanded", "true");
    menu.inert = false;
    const floating = Boolean(trigger.closest("#filters, #dock"));
    menu.popover = floating ? "manual" : null;
    menu.removeAttribute("style");
    reveal(menu);
    if (floating) {
      if (!menu.matches(":popover-open")) menu.showPopover();
      placeMenu();
    }
    menu.scrollTop = 0;
    const rect = trigger.getBoundingClientRect();
    menu.classList.toggle("above", !floating && rect.bottom + menu.offsetHeight + 24 > innerHeight && rect.top > menu.offsetHeight + 24);
    menu.querySelector("button, input").focus({ preventScroll: true });
    if (!floating) menu.scrollIntoView({ block: "nearest" });
  }
  function changeFilter(e) {
    const { value, checked, dataset } = e.target;
    if (!dataset.check) return;
    if (dataset.check === "passes") {
      state.passes = [...el("passes").querySelectorAll(":checked")].map(b => b.value);
      state.locations = state.locations.filter(id => season.onPass(byId.get(id), state.passes));
    } else {
      const ids = dataset.check === "region" ? available().filter(r => r.region === value).map(r => r.id) : [value];
      state.locations = state.locations.filter(id => !ids.includes(id));
      if (checked) state.locations.push(...ids);
      syncChecks();
    }
    update();
  }
  el("locations").onchange = changeFilter;
  el("passes").onchange = changeFilter;

  function update(after) {
    // A month is a jump target in the continuous calendar and a filter in Cards.
    results = season.build(view === "calendar" ? { ...state, when: "" } : state, metric);
    count = 6;
    render(after);
    persist();
  }

  function bookmark(c) {
    return `<button class="save" data-save="${c.key}" aria-pressed="${saved(c)}"
      aria-label="Save ${esc(c.r.name)}, ${label(c.start, c.n)}">${icon("bookmark")}</button>`;
  }
  function stats(c) {
    return `<span class="stats">
      <span>${icon("snow")}Powder chance<strong>${percent(c.powder)}</strong></span>
      <span>${icon("mountain")}Base depth<strong>${depth(c.base)}</strong></span>
      <span>${icon("crowds")}Crowds<strong>${crowdWord(100 - 100 * c.quiet)}</strong></span>
    </span>`;
  }
  function card(c, index) {
    const badge = `<span class="sticker">${icon(metrics[metric].icon)}${metrics[metric].name}</span>`;
    const resort = results.resorts.length === 1 ? "" : `<span class="trip-resort">
      <img src="photos/${c.r.id}.webp" alt="" loading="lazy">
      <span><strong>${esc(c.r.name)}</strong>${STATES[c.r.state]}</span>
    </span>`;
    return `<article class="card">
      <button class="pick" data-trip="${c.key}">
        <span class="trip-date">${weekdays(c.start, c.n)}<strong>${label(c.start)}</strong></span>
        ${resort}
        ${stats(c)}
        <span class="card-score"><span>Match <b>${c.score}</b>/100</span>${index === 0 ? badge : icon("arrow")}</span>
      </button>
      ${bookmark(c)}
    </article>`;
  }
  function cards() {
    if (!results.picks.length) return `<div class="empty">No trips fit these dates and pass limits. Try a shorter trip or another month.<button id="reset">Reset filters</button></div>`;
    const r = results.resorts[0];
    const banner = results.resorts.length === 1 ? `<div class="destination">
      <img src="photos/${r.id}.webp" alt=""><span class="location"><strong>${esc(r.name)}</strong>${icon("pin")}${STATES[r.state]}</span></div>` : "";
    return `${banner}<div class="cards">${results.picks.slice(0, count).map(card).join("")}</div>
      ${results.picks.length > count ? `<button id="more">Show more trips ${icon("down")}</button>` : ""}`;
  }

  function cell(t) {
    const entry = results.calendar.get(t);
    const date = new Date(t).getUTCDate();
    if (!entry) return `<span class="day unavailable" data-date="${t}" aria-label="${fmtDay(t)}, outside planning window"><span class="date">${date}</span></span>`;
    const { blocked } = entry;
    const description = blocked || `${metrics[metric].unit}: ${value(entry)}`;
    return `<button class="day${entry.all.some(saved) ? " marked" : ""}" data-level="${level(entry)}" data-date="${t}" data-start="${t}"
      tabindex="${t === GEN || date === 1 ? 0 : -1}" aria-label="${wday(t)} ${label(t)}, ${description}" aria-haspopup="dialog">
      <span class="date">${date}</span>${icon("bookmark")}
      <span class="score">${blocked ? `<span>${blocked}</span>` : `${icon(metrics[metric].icon)}${value(entry)}`}</span>
    </button>`;
  }
  function key() {
    if (view !== "calendar" || !results.resorts.length) return "";
    const days = [...results.calendar.values()];
    const reasons = [...new Set(days.map(d => d.blocked).filter(Boolean))];
    const levels = Array.from({ length: 6 }, (_, i) => `<i data-level="${i}"></i>`).join("");
    const unit = metrics[metric].suffix || "";
    return `${reasons.map(reason => `<span><i data-level="blocked"></i>${reason}</span>`).join("")}
      <span>${icon(metrics[metric].icon)}${metrics[metric].unit}${state.trip > 1 ? ` · ${state.trip}-day starts` : ""}</span>
      ${low < high ? `<span class="scale">${low}${unit}<span>${levels}</span>${high}${unit}</span>` : ""}`;
  }
  function calendar() {
    const scores = [...results.calendar.values()].filter(d => !d.blocked).map(rounded);
    low = Math.min(...scores);
    high = Math.max(...scores);
    const weekdays = [1, 2, 3, 4, 5, 6, 0].map(i => `<span>${season.WD[i]}</span>`).join("");
    const monday = t => (new Date(t).getUTCDay() + 6) % 7;
    // Include the first partial week, but skip full weeks outside the season.
    let t = GEN - Math.min(monday(GEN), new Date(GEN).getUTCDate() - 1) * DAY;
    return `<div class="calendar" data-metric="${metric}">${months.map((name, i) => {
      const [title, year] = name.split(" ");
      const cells = Array(monday(t)).fill('<span class="blank"></span>');
      for (; t <= season.SEASON_END && month(t) === name; t += DAY) cells.push(cell(t));
      return `<section class="month-grid" id="month-${i}" aria-labelledby="title-${i}" tabindex="-1">
          <div class="month-header">
            <h3 id="title-${i}">${title} <span>${year}</span></h3>
            <div class="week">${weekdays}</div>
          </div>
          <div class="days" role="group" aria-label="Trip starts. Use arrow keys to move by day or week.">${cells.join("")}</div>
        </section>`;
    }).join("")}</div>`;
  }
  function breakdown(entry, dialog = false) {
    const { start, all, blocked } = entry;
    const heading = `<p class="sub">${weekdays(start, state.trip)} · ${lengthLabel(state.trip)}</p>
      <div class="summary"><h3 ${dialog ? 'id="breakdown-title"' : ""}>${label(start)}</h3>
      <span data-level="${level(entry)}">${value(entry)}</span></div>`;
    if (blocked) return `${heading}<p class="notice">${blocked === "Blackout" ? "This trip includes a blackout date." : "This trip exceeds your pass limit."}</p>`;
    const summary = `${heading}${stats(entry)}`;
    if (all.length === 1) {
      const [c] = all;
      return `${summary}<div class="feature"><img src="photos/${c.r.id}.webp" alt="">
        <strong>${esc(c.r.name)}</strong><span>${c.coverage}</span></div>
        <button class="primary" data-trip="${c.key}">View details ${icon("arrow")}</button>`;
    }
    const groups = REGIONS.map(region => {
      const trips = all.filter(c => c.r.region === region);
      return { region, trips, ...season.aggregate(trips) };
    }).filter(g => g.trips.length).sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1));
    return `${summary}<div class="resort-scores">${groups.map(g => `
      <div class="region-title">${esc(g.region)}<span>${value(g)}</span></div>
      ${g.trips.map(c => `<button data-trip="${c.key}" ${c.blocked ? "disabled" : ""}>
        <img src="photos/${c.r.id}.webp" alt="">${esc(c.r.name)}
        <span class="rating" data-level="${level(c)}">${value(c)}</span>${icon("arrow")}</button>`).join("")}`).join("")}</div>`;
  }
  const preview = el("preview");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const hoverable = matchMedia("(hover: hover) and (pointer: fine)");
  let hoverDay;
  let scrolledAt = 0;
  let leaveTimer;
  let dismissed = false;
  let dismissedDay;
  const inspected = () => el("matches").querySelector(".inspected");
  const previewing = () => !preview.hidden && !preview.classList.contains("leaving");
  function unmark() {
    el("matches").querySelectorAll(".inspected, .range").forEach(b => b.classList.remove("inspected", "range"));
  }
  function hidePreview() {
    clearTimeout(leaveTimer);
    hoverDay = null;
    if (!previewing()) return;
    unmark();
    exit(preview, () => { preview.hidden = true; });
  }
  // After a dismissal, the date left under the pointer must not reopen the card.
  function dismissPreview() {
    dismissed = true;
    dismissedDay = inspected();
    if (preview.contains(document.activeElement)) dismissedDay?.focus({ preventScroll: true });
    hidePreview();
  }
  function animate(node, keyframes, duration) {
    return still.matches ? null : node.animate(keyframes, { duration, easing: "cubic-bezier(.22,.68,.18,1)" });
  }
  function placePreview(day) {
    const rect = day.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    const above = rect.top;
    const up = below < 450 && above > below;
    const left = (rect.left + rect.right - preview.offsetWidth) / 2;
    preview.classList.toggle("up", up);
    preview.style.setProperty("--room", `${up ? above : below}px`);
    preview.style.left = `${Math.max(12, Math.min(left, innerWidth - preview.offsetWidth - 12))}px`;
    preview.style.top = up ? "auto" : `${rect.bottom}px`;
    preview.style.bottom = up ? `${innerHeight - rect.top}px` : "auto";
  }
  function openPreview(day, html) {
    // Hiding first replays the entrance when the last card is still fading out elsewhere.
    preview.hidden = true;
    preview.getAnimations().forEach(a => a.cancel());
    preview.innerHTML = `<div class="bubble">${closeButton}<div class="pane">${html}</div></div>`;
    preview.classList.remove("leaving");
    preview.style.visibility = "hidden";
    preview.hidden = false;
    placePreview(day);
    preview.hidden = true;
    void preview.offsetWidth;
    preview.style.visibility = "";
    reveal(preview);
  }
  // The card glides to the new date while its content passes through in the same direction.
  function movePreview(from, day, html) {
    const bubble = preview.firstElementChild;
    const before = bubble.getBoundingClientRect();
    const a = from.getBoundingClientRect();
    const b = day.getBoundingClientRect();
    const shift = `${Math.sign(Math.round(b.left - a.left)) * 28}px ${Math.sign(Math.round(b.top - a.top)) * 20}px`;
    const back = shift.split(" ").map(v => `${-parseFloat(v)}px`).join(" ");

    bubble.querySelectorAll(".pane.old").forEach(p => p.remove());
    const old = bubble.querySelector(".pane");
    const height = old.offsetHeight;
    const scrolled = old.querySelector(".resort-scores")?.scrollTop || 0;
    old.insertAdjacentHTML("afterend", `<div class="pane">${html}</div>`);
    const pane = old.nextElementSibling;
    old.classList.add("old");
    old.inert = true;
    old.style.height = `${height}px`;

    preview.getAnimations().forEach(x => x.id === "glide" && x.cancel());
    bubble.getAnimations().forEach(x => x.cancel());
    placePreview(day);
    const list = pane.querySelector(".resort-scores");
    if (list) list.scrollTop = scrolled;
    const after = bubble.getBoundingClientRect();
    const dy = preview.classList.contains("up") ? before.bottom - after.bottom : before.top - after.top;
    const glide = animate(preview, { translate: [`${before.left - after.left}px ${dy}px`, "0 0"] }, 280);
    if (glide) glide.id = "glide";
    if (Math.abs(before.height - after.height) > 1) animate(bubble, { height: [`${before.height}px`, `${after.height}px`] }, 280);
    animate(pane, { opacity: [0, 1], translate: [shift, "0 0"] }, 280);
    const leave = animate(old, { opacity: 0, translate: back }, 160);
    if (leave) leave.onfinish = () => old.remove();
    else old.remove();
  }
  function inspect(b) {
    const entry = results.calendar.get(Number(b.dataset.start));
    if (!entry || !b.isConnected || openMenu || b.closest(".leaving") || document.querySelector("dialog[open]") || (dismissed && b === dismissedDay)) return hidePreview();
    clearTimeout(leaveTimer);
    const from = previewing() && inspected();
    if (from === b) return;
    unmark();
    dismissed = false;
    dismissedDay = null;
    b.classList.add("inspected");
    for (let i = 1; !entry.blocked && i < state.trip; i++) {
      document.querySelector(`[data-date="${entry.start + i * DAY}"]`)?.classList.add("range");
    }
    const html = breakdown(entry);
    if (from && from.parentNode === b.parentNode) movePreview(from, b, html);
    else openPreview(b, html);
  }
  function render(after) {
    hidePreview();
    sync();
    const html = !results.resorts.length ? `<div class="empty">Choose a season pass to see ski days.<button id="reset">Reset filters</button></div>`
      : view === "cards" ? cards() : calendar();
    replace(el("matches"), html, () => {
      el("key").innerHTML = key();
      el("status").textContent = `${view === "cards" ? `${results.picks.length} top trips` : "Season calendar"}, ${locationName()}, ${metrics[metric].name}`;
      after?.();
    });
  }
  function showDetail(c) {
    const box = el("detail");
    const { r, days, start, n } = c;
    const forecast = days.some(d => d.fc);
    const holiday = days.map(d => season.holidayFor(d.t)).find(Boolean);
    const row = (name, fn) => `<tr><th scope="row">${name}</th>${days.map(d => `<td>${fn(d)}</td>`).join("")}</tr>`;
    const alternatives = el("list").open ? [] : results.ranked.filter(t => t.r === r);
    const html = `<div class="pad">
      ${closeButton}
      <p class="sub">${STATES[r.state]} · ${label(start, n)}, ${new Date(start).getUTCFullYear()}</p>
      <h2 id="detail-title">${esc(r.name)}</h2>
      <p>${c.blocked || c.coverage}${holiday ? ` · ${holiday.tag}` : ""}</p>
      ${alternatives.length > 1 ? `<div class="other dropdown">Compare dates
        <button data-menu="other" aria-expanded="false" aria-controls="other">${label(start, n)} ${icon("down")}</button>
        <div class="menu" id="other" role="group" aria-label="Compare dates" hidden>
          ${alternatives.map(t => option(`${label(t.start)} · ${t.score}/100`, t.key === c.key, `data-other="${t.key}"`)).join("")}
        </div>
      </div>` : ""}
      <div class="table-scroll"><table>
        <thead><tr><th>Match ${c.score}/100</th>${days.map(d => `<th scope="col">${wday(d.t)} ${new Date(d.t).getUTCDate()}</th>`).join("")}</tr></thead>
        <tbody>
          ${row("Powder chance", d => percent(d.p))}
          ${row("New snow", d => `${d.snow.toFixed(1)}″`)}
          ${row("Base depth", d => depth(d.base))}
          ${row("Crowds", d => crowdWord(d.crowd))}
          ${forecast ? row("High / low", d => d.fc ? `${d.fc.hi}° / ${d.fc.lo}°F` : "—") : ""}
        </tbody>
      </table></div>
      <p class="source">${forecast ? `Open-Meteo forecast as of ${el("asof").textContent}${days.every(d => d.fc) ? "" : " & snow history"}` : "20-year snow history"} · SNOTEL ${esc(r.station.name)} (${r.station.km} km away). Crowds and pass access are estimates. <a href="${r.site}" target="_blank" rel="noopener">Check resort ↗</a></p>
      <button class="primary" data-save="${c.key}">${icon("bookmark")}${saved(c) ? "Remove from saved" : "Save dates"}</button>
    </div>`;
    box.classList.toggle("long", n > 3);
    if (box.open) replace(box.firstElementChild, html, () => box.querySelector("[data-menu]")?.focus());
    else {
      box.innerHTML = `<div class="panel">${html}</div>`;
      reveal(box);
    }
  }

  function showList() {
    const list = el("list");
    const counts = {};
    const items = state.plan.map(p => {
      const c = season.evaluate(byId.get(p.r), p.start, p.n, state);
      results.trips.set(c.key, c);
      counts[p.r] ??= new Set();
      c.days.forEach(d => counts[p.r].add(d.t));
      return `<div class="item">
        <button data-trip="${c.key}"><img src="photos/${p.r}.webp" alt="">
          <span>${esc(c.r.name)}<small>${label(p.start, p.n)} · ${weekdays(p.start, p.n)}</small></span>
        </button>${bookmark(c)}</div>`;
    });
    const html = `<div class="pad">${closeButton}<h2 id="list-title">Saved days</h2>
      ${items.length ? items.join("") + "<h3>Pass days planned</h3>" : "<p>Bookmark a trip to see it here.</p>"}
      ${Object.entries(counts).map(([id, dates]) => {
        const r = byId.get(id);
        const days = dates.size;
        const cap = Math.max(0, ...state.passes.map(p => season.limitFor(r, p)));
        const allowance = !cap ? "Off pass" : cap === Infinity ? "Unlimited" : days > cap ? `Over ${cap}-day limit` : `${cap} allowed`;
        return `<p class="usage${days > cap ? " over" : ""}">${esc(r.name)}<span>${lengthLabel(days)} · ${allowance}</span></p>`;
      }).join("")}</div>`;
    if (list.open) replace(list.firstElementChild, html, () => list.querySelector(".close").focus());
    else {
      list.innerHTML = `<div class="panel">${html}</div>`;
      reveal(list);
    }
  }
  function toggleSaved(c) {
    if (saved(c)) {
      state.plan = state.plan.filter(p => p.r !== c.r.id || p.start !== c.start || p.n !== c.n);
    } else if (!c.blocked) {
      state.plan.push({ r: c.r.id, start: c.start, n: c.n });
      state.plan.sort((a, b) => a.start - b.start);
    }
    persist();
    if (el("detail").open) dismiss(el("detail"));
    el("count").textContent = state.plan.length;
    el("status").textContent = saved(c) ? "Saved dates" : "Removed from saved";
    el("matches").querySelector(`[data-save="${c.key}"]`)?.setAttribute("aria-pressed", saved(c));
    const cell = el("matches").querySelector(`[data-start="${c.start}"]`);
    if (cell) cell.classList.toggle("marked", results.calendar.get(c.start).all.some(saved));
    if (el("list").open) showList();
  }

  function selectDay(b) {
    dismissed = true;
    dismissedDay = b;
    hidePreview();
    const entry = results.calendar.get(Number(b.dataset.start));
    if (!entry.blocked && entry.all.length === 1) return showDetail(entry.all[0]);
    const box = el("breakdown");
    box.innerHTML = `<div class="pad">${closeButton}${breakdown(entry, true)}</div>`;
    reveal(box);
  }
  function goToResults() {
    const target = el(`month-${months.indexOf(state.when)}`) || el("results");
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  }
  document.addEventListener("click", e => {
    if (!e.target.closest(".dropdown")) closeMenu();
    const b = e.target.closest("button");
    if (!b) {
      if (e.target.matches("dialog")) dismiss(e.target);
      return;
    }
    if (b.closest(".leaving")) return;
    const d = b.dataset;
    if (d.menu) toggleMenu(b);
    else if (b.matches(".all")) {
      state.locations = [];
      syncChecks();
      update();
    } else if (b.matches(".done")) closeMenu(true);
    else if (b.matches(".close")) preview.contains(b) ? dismissPreview() : dismiss(b.closest("dialog"));
    else if (d.about != null) reveal(el("about"));
    else if (b.id === "saved") showList();
    else if (d.start) selectDay(b);
    else if (d.trip) {
      if (preview.contains(b)) {
        inspected()?.focus({ preventScroll: true });
        hidePreview();
      }
      showDetail(results.trips.get(d.trip));
    }
    else if (d.save) toggleSaved(results.trips.get(d.save));
    else if (d.other) {
      closeMenu();
      showDetail(results.trips.get(d.other));
    } else if (d.length || d.month != null || d.sort) {
      if (d.length) state.trip = Number(d.length);
      if (d.month != null) state.when = d.month;
      if (d.sort) metric = d.sort;
      closeMenu(true);
      update();
    } else if (d.view && view !== d.view) {
      view = d.view;
      update(goToResults);
    } else if (b.id === "more") {
      const start = count;
      count += 6;
      render(() => document.querySelectorAll(".pick")[start]?.focus({ preventScroll: true }));
    } else if (b.id === "reset") {
      Object.assign(state, season.restore({ plan: state.plan }));
      update();
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && previewing()) dismissPreview();
    if (e.key === "Escape" && openMenu) {
      e.preventDefault();
      closeMenu(true);
    }
    const cell = e.target.closest("[data-start]");
    if (cell) {
      const days = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!days) return;
      e.preventDefault();
      document.querySelector(`[data-start="${Number(cell.dataset.start) + days * DAY}"]`)?.focus({ preventScroll: true });
    }
    if (!openMenu || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const controls = [...el(openMenu.dataset.menu).querySelectorAll("button,input")].filter(b => b.getClientRects().length);
    const index = controls.indexOf(document.activeElement);
    controls[(index + (e.key === "ArrowUp" ? -1 : 1) + controls.length) % controls.length].focus();
  });
  document.addEventListener("focusin", e => {
    if (openMenu && !openMenu.parentNode.contains(e.target)) closeMenu();
    const day = e.target;
    if (day.matches("[data-start]:focus-visible")) {
      // Tab moves between months; arrow keys move the tab stop within a month.
      const previous = day.parentNode.querySelector('[tabindex="0"]');
      if (previous) previous.tabIndex = -1;
      day.tabIndex = 0;
      day.scrollIntoView({ block: "nearest", behavior: "instant" });
      // Allow the focus scroll to dismiss the previous preview first.
      requestAnimationFrame(() => {
        if (document.activeElement === day && day !== dismissedDay && !dismissed) inspect(day);
      });
    } else if (!preview.contains(day)) hidePreview();
  });
  // Dates sliding under the pointer mid-scroll shouldn't open a card.
  el("matches").onpointermove = e => {
    const day = e.target.closest("[data-start]");
    if (!day || e.pointerType === "touch" || !hoverable.matches || day === hoverDay || performance.now() - scrolledAt < 120) return;
    hoverDay = day;
    if (dismissed && day === dismissedDay) return;
    dismissed = false;
    dismissedDay = null;
    inspect(day);
  };
  // Crossing the gap between two dates keeps the card open; anywhere else ends the hover.
  function leaveDate(e) {
    const next = e.relatedTarget;
    clearTimeout(leaveTimer);
    if (preview.contains(next)) return;
    const day = next?.closest?.("[data-start]");
    if (day && day.parentNode === inspected()?.parentNode) return;
    if (next?.matches?.(".days")) leaveTimer = setTimeout(hidePreview, 120);
    else hidePreview();
  }
  el("matches").onpointerout = e => {
    const day = e.target.closest("[data-start]");
    if (day && !day.contains(e.relatedTarget)) leaveDate(e);
  };
  preview.onpointerenter = () => clearTimeout(leaveTimer);
  preview.onpointerleave = leaveDate;
  const phone = matchMedia("(max-width: 760px)");
  const dock = el("dock");
  const context = document.querySelector(".context");
  const sortDrop = document.querySelector(".tools > .dropdown");
  const weekend = el("weekend").closest(".toggle");
  const tools = document.querySelector(".tools");
  const heading = document.querySelector(".heading");
  function placeFilters() {
    closeMenu();
    if (phone.matches) dock.append(context, sortDrop, weekend);
    else {
      heading.after(context);
      tools.prepend(weekend);
      tools.insertBefore(sortDrop, tools.querySelector(".views"));
    }
    layer();
  }
  function layer() {
    const edge = el("sheet").getBoundingClientRect().top;
    el("bar").classList.toggle("solid", edge <= el("bar").offsetHeight * .7);
    dock.hidden = !phone.matches;
    document.body.classList.toggle("docked", phone.matches);
    if (phone.matches) {
      const show = edge < innerHeight * .72;
      dock.classList.toggle("in", show);
      if (!show && openMenu?.closest("#dock")) closeMenu();
    } else dock.classList.remove("in");
    if (!openMenu?.closest("#filters, #dock")) return;
    if (openMenu.closest("#filters") && edge < openMenu.getBoundingClientRect().bottom) closeMenu();
    else placeMenu();
  }
  // A focused filter must not stay hidden behind the results sheet.
  el("filters").addEventListener("focusin", e => {
    if (e.target.getBoundingClientRect().bottom > el("sheet").getBoundingClientRect().top) scrollTo({ top: 0 });
  });
  window.addEventListener("resize", () => {
    hidePreview();
    layer();
  });
  window.addEventListener("scroll", () => {
    scrolledAt = performance.now();
    layer();
    if (!previewing()) return;
    if (hoverDay?.matches(":hover")) placePreview(inspected());
    else hidePreview();
  }, { passive: true });
  new ResizeObserver(() => {
    el("results").style.setProperty("--controls-height", `${el("controls").offsetHeight}px`);
  }).observe(el("controls"));
  new ResizeObserver(() => {
    el("hero").style.setProperty("--overflow", `${Math.min(0, innerHeight - el("hero").offsetHeight)}px`);
  }).observe(el("hero"));
  phone.addEventListener("change", placeFilters);
  placeFilters();
  el("weekend").onchange = e => {
    state.weekend = e.target.checked;
    update();
  };
  el("filters").onsubmit = e => {
    e.preventDefault();
    closeMenu();
    goToResults();
  };
  el("asof").textContent = `${fmtDay(GEN)}, ${new Date(GEN).getUTCFullYear()}`;
  update();
})();