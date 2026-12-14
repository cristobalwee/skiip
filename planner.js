(function () {
  const DATA = window.SKIIP_DATA;
  const DAY = 86400000;
  const ut = (s) => Date.parse(s + "T00:00:00Z");

  const GEN = ut(DATA.generated);
  const CLIM0 = ut("2026-" + DATA.climStart);
  const SEASON_END = ut("2027-04-11");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const STATES = { CO: "Colorado", UT: "Utah", CA: "California", WY: "Wyoming", MT: "Montana", ID: "Idaho", NM: "New Mexico", WA: "Washington" };
  const FRIDAYS = fridays();

  function fridays() {
    let f = GEN;
    while (new Date(f).getUTCDay() !== 5) f += DAY;
    const out = [];
    for (; f + 2 * DAY <= SEASON_END; f += 7 * DAY) out.push(f);
    return out;
  }

  const PASSES = { ikon: "Ikon Pass", ikonBase: "Ikon Base", epic: "Epic Pass", epicLocal: "Epic Local", mc: "Mountain Collective" };
  const BLACKOUTS = {
    ikonBase: [["2026-12-26", "2026-12-31"], ["2027-01-16", "2027-01-17"], ["2027-02-13", "2027-02-14"]],
    epicLocal: [["2026-11-27", "2026-11-28"], ["2026-12-26", "2026-12-31"], ["2027-02-13", "2027-02-14"]]
  };
  const REGIONS = ["Colorado", "Utah", "Tahoe & Sierra", "Northern Rockies", "Pacific Northwest"];

  const HOLIDAYS = [
    { from: "2026-12-24", to: "2027-01-02", tag: "Holidays", bump: 42 },
    { from: "2027-01-16", to: "2027-01-18", tag: "MLK weekend", bump: 26 },
    { from: "2027-02-13", to: "2027-02-15", tag: "Presidents' weekend", bump: 32 },
    { from: "2027-03-06", to: "2027-04-04", tag: "Spring break", bump: 10, spring: true }
  ];

  const el = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmtDay = (t) => { const d = new Date(t); return MONTHS[d.getUTCMonth()] + " " + d.getUTCDate(); };
  const wday = (t) => WD[new Date(t).getUTCDay()];
  const inRange = (t, a, b) => t >= ut(a) && t <= ut(b);

  function clim(r, t) {
    const i = clamp(Math.round((t - CLIM0) / DAY), 0, r.clim.length - 1);
    return r.clim[i];
  }
  function forecastDay(r, t) {
    const i = Math.round((t - ut(r.fc[0][0])) / DAY);
    if (i < 0 || i >= r.fc.length) return null;
    const prev = i > 0 ? r.fc[i - 1][1] : 0;
    return { lead: i, snow: r.fc[i][1], fresh: prev + r.fc[i][1] * 0.5, hi: r.fc[i][2], lo: r.fc[i][3] };
  }
  function powderChance(r, t, fc) {
    const p = clim(r, t)[1];
    if (!fc) return p;
    const f = fc.fresh >= 6 ? 0.85 : fc.fresh >= 3 ? 0.45 : 0.06;
    return fc.lead < 8 ? f : (f + p) / 2;
  }
  function baseDepth(r, t, fc) {
    if (!fc || !r.now) return clim(r, t)[2];
    const added = r.fc.slice(0, fc.lead + 1).reduce((s, d) => s + d[1], 0);
    return Math.round(r.now[1] + added * 0.35);
  }
  function holidayFor(t) {
    return HOLIDAYS.find((h) => inRange(t, h.from, h.to)) || null;
  }
  function crowd(r, t, fc) {
    const dow = new Date(t).getUTCDay();
    const weekend = dow === 6 ? 30 : dow === 0 ? 20 : dow === 5 ? 8 : 0;
    const marketScale = r.market === "drive" ? 1.3 : 0.65;
    const h = holidayFor(t);
    const holiday = h ? h.bump * (h.spring && r.market === "destination" ? 1.6 : 1) : 0;
    const early = t < ut("2026-12-19") ? -12 : 0;
    const late = t > ut("2027-04-04") ? -12 : 0;
    const pow = fc && fc.fresh >= 6 ? 10 : 0;
    return clamp(Math.round(28 + weekend * marketScale + holiday + early + late + pow), 5, 100);
  }

  const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const month = t => monthFormat.format(t);
  const windows = [...new Set(FRIDAYS.map(f => month(f + DAY)))];
  const lengths = { 2: "Sat – Sun", 3: "Fri – Sun", sat: "Saturday only", sun: "Sunday only", fri: "Friday only" };
  const offsets = { 2: [1, 2], 3: [0, 1, 2], fri: [0], sat: [1], sun: [2] };
  const byId = new Map(DATA.resorts.map(r => [r.id, r]));
  const percent = v => `${Math.round(v * 100)}%`;
  const depth = v => `${Math.round(v)}″`;
  const crowdWord = v => v < 35 ? "Quiet" : v < 55 ? "Moderate" : v < 75 ? "Busy" : "Packed";
  const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
  const closeButton = `<button class="close" aria-label="Close">${icon("close")}</button>`;

  // Keep saved weekends from the original planner, including their own trip length.
  function load() {
    let old = {};
    try { old = JSON.parse(localStorage.getItem("skiip")) || {}; } catch {}
    const passes = old.passes?.filter(p => Object.hasOwn(PASSES, p));
    const regions = old.regions?.filter(r => REGIONS.includes(r));
    return {
      passes: passes?.length ? passes : ["ikon"],
      regions: regions || [],
      off: old.off?.filter(id => byId.has(id)) || [],
      trip: Object.hasOwn(offsets, old.trip) ? old.trip : 2,
      when: windows.includes(old.when) || FRIDAYS.includes(old.when) ? old.when : "",
      plan: (old.plan || []).filter(p => byId.has(p.r) && FRIDAYS.includes(p.f) && Object.hasOwn(offsets, p.n))
    };
  }
  const state = load();
  function persist() {
    try { localStorage.setItem("skiip", JSON.stringify(state)); } catch {
      el("status").textContent = "Storage unavailable. Changes will last until you reload.";
    }
  }

  function tripDates(f, n = state.trip) {
    return offsets[n].map(i => f + DAY * i);
  }
  function label(f, n = state.trip) {
    const days = tripDates(f, n);
    const start = days[0], end = days.at(-1);
    if (start === end) return fmtDay(start);
    return fmtDay(start) + " – " + (month(start) === month(end) ? new Date(end).getUTCDate() : fmtDay(end));
  }
  const limitFor = (r, p) => r.passes[p] === "u" ? Infinity : r.passes[p] || 0;
  function access(r, days) {
    const allowed = state.passes.filter(p => r.passes[p] &&
      !BLACKOUTS[p]?.some(([from, to]) => days.some(t => inRange(t, from, to))));
    const pass = allowed.sort((a, b) => limitFor(r, b) - limitFor(r, a))[0];
    if (!pass) return { blocked: onPass(r) ? "Pass blackout" : "Not on your selected pass" };
    if (limitFor(r, pass) < days.length) return { blocked: "Exceeds pass limit" };
    return { coverage: `${PASSES[pass]} · ${r.passes[pass] === "u" ? "Unlimited" : `${r.passes[pass]} days`}` };
  }
  function evaluate(r, f, n = state.trip) {
    const dates = tripDates(f, n);
    const days = dates.map(t => {
      const fc = forecastDay(r, t);
      return { t, fc, p: powderChance(r, t, fc), base: baseDepth(r, t, fc), crowd: crowd(r, t, fc) };
    });
    const avg = key => days.reduce((s, d) => s + d[key], 0) / days.length;
    const powder = 1 - days.reduce((m, d) => m * (1 - d.p), 1);
    const base = avg("base");
    const quiet = 1 - avg("crowd") / 100;
    const spring = f >= ut("2027-03-26") ? 0.9 : 1;
    const snow = spring * (0.75 * Math.min(powder / 0.5, 1) + 0.25 * Math.min(base / 50, 1));
    const score = Math.round(60 * snow + 40 * quiet);
    return { r, f, n, days, powder, base, quiet, score, ...access(r, dates), key: `${r.id}-${f}-${n}` };
  }

  const fields = [
    ["passes", "pass", "Season pass"],
    ["regions", "pin", "Region"],
    ["when", "calendar", "Dates"],
    ["trip", "sun", "Trip length"]
  ];
  el("fields").innerHTML = fields.map(([id, symbol, title]) => `
    <div class="field">
      <button type="button" data-menu="${id}" aria-controls="${id}" aria-expanded="false">
        ${icon(symbol)}<span>${title}<strong id="${id}-value"></strong></span>${icon("down")}
      </button>
      <div class="menu" id="${id}" role="group" aria-label="${title}" hidden></div>
    </div>`).join("");

  const onPass = r => state.passes.some(p => r.passes[p] != null);
  const inRegion = r => !state.regions.length || state.regions.includes(r.region);
  const resorts = () => DATA.resorts.filter(r => onPass(r) && inRegion(r) && !state.off.includes(r.id));
  const fullSeason = "All season";
  function sync() {
    const { passes, regions, when, trip } = state;
    el("passes-value").textContent = !passes.length ? "Choose pass" : passes.length === 1 ? PASSES[passes[0]] : `${passes.length} passes`;
    const region = !regions.length || regions.length === REGIONS.length ? "All regions" : regions.length === 1 ? regions[0] : `${regions.length} regions`;
    const selected = resorts();
    el("regions-value").textContent = DATA.resorts.some(r => onPass(r) && inRegion(r) && state.off.includes(r.id))
      ? (selected.length === 1 ? selected[0].name : `${selected.length} resorts`) : region;
    el("when-value").textContent = typeof when === "number" ? label(when) : when || fullSeason;
    el("trip-value").textContent = lengths[trip];
  }

  function option(text, active, attrs) {
    return `<button type="button" ${attrs} aria-pressed="${active}">${esc(text)}${icon("check")}</button>`;
  }
  function menuItems(id) {
    if (id === "trip") {
      return Object.entries(lengths).map(([n, name]) => option(name, n == state.trip, `data-length="${n}"`)).join("");
    }
    if (id === "when") {
      return option(fullSeason, !state.when, 'data-date=""') + windows.map(m => `
        <div class="month-option">
          ${option(m, state.when === m, `data-date="${m}"`)}
          <details ${typeof state.when === "number" && month(state.when + DAY) === m ? "open" : ""}>
            <summary aria-label="Weekends in ${m}">${icon("down")}</summary>
            ${FRIDAYS.filter(f => month(f + DAY) === m).map(f => option(label(f), state.when === f, `data-date="${f}"`)).join("")}
          </details>
        </div>`).join("");
    }
    const check = (text, key, value, active) => `<label><input type="checkbox" data-check="${key}" value="${esc(value)}"${active ? " checked" : ""}>${esc(text)}</label>`;
    const done = '<button type="button" class="done">Done</button>';
    if (id === "passes") {
      return Object.entries(PASSES).map(([p, name]) => check(name, id, p, state.passes.includes(p))).join("") + done;
    }
    return option("All regions", !state.regions.length, 'class="all"')
      + REGIONS.map(name => {
        const group = DATA.resorts.filter(r => r.region === name && onPass(r));
        if (!group.length) return "";
        return `<div class="month-option">
          ${check(name, id, name, false)}
          <details>
            <summary aria-label="Resorts in ${esc(name)}">${icon("down")}</summary>
            ${group.map(r => check(r.name, "resort", r.id, false)).join("")}
          </details></div>`;
      }).join("") + done;
  }

  let openMenu;
  function closeMenu(focus = false) {
    if (!openMenu) return;
    el(openMenu.dataset.menu).hidden = true;
    openMenu.setAttribute("aria-expanded", "false");
    if (focus) openMenu.focus({ preventScroll: true });
    openMenu = null;
  }
  function toggleMenu(trigger) {
    const wasOpen = trigger === openMenu;
    closeMenu();
    if (wasOpen) return;
    openMenu = trigger;
    trigger.setAttribute("aria-expanded", "true");
    const id = trigger.dataset.menu;
    const menu = el(id);
    menu.innerHTML = menuItems(id);
    if (id === "regions") syncRegions();
    menu.hidden = false;
    menu.scrollTop = 0;
    menu.querySelector("button,input").focus({ preventScroll: true });
    menu.scrollIntoView({ block: "nearest" });
  }

  function toggle(list, value) {
    if (list.includes(value)) list.splice(list.indexOf(value), 1);
    else list.push(value);
  }
  function syncRegions() {
    el("regions").querySelector(".all").setAttribute("aria-pressed", !state.regions.length);
    for (const box of el("regions").querySelectorAll("input")) {
      if (box.dataset.check === "resort") {
        box.checked = state.regions.includes(byId.get(box.value).region) && !state.off.includes(box.value);
      } else {
        const group = DATA.resorts.filter(r => onPass(r) && r.region === box.value);
        const excluded = group.filter(r => state.off.includes(r.id)).length;
        box.checked = state.regions.includes(box.value) && excluded === 0;
        box.indeterminate = excluded > 0 && excluded < group.length;
      }
    }
  }
  el("filters").addEventListener("change", e => {
    const { value, checked, dataset } = e.target;
    const key = dataset.check;
    if (key === "passes") {
      toggle(state.passes, value);
    } else {
      if (key === "regions") {
        if (checked !== state.regions.includes(value)) toggle(state.regions, value);
        state.off = state.off.filter(id => byId.get(id).region !== value);
      } else if (key === "resort") {
        const r = byId.get(value);
        if (!state.regions.includes(r.region)) {
          state.regions.push(r.region);
          state.off.push(...DATA.resorts.filter(s => s.region === r.region && s !== r).map(s => s.id));
        } else toggle(state.off, value);
        if (!resorts().some(s => s.region === r.region)) {
          toggle(state.regions, r.region);
          state.off = state.off.filter(id => byId.get(id).region !== r.region);
        }
      }
      syncRegions();
    }
    update();
  });

  let view = "cards";
  let currentMonth;
  let rows;
  const pageSize = 6;
  let picks;
  const metric = () => el("sortBy").value;
  const compare = (a, b) => b[metric()] - a[metric()] || b.score - a.score || a.f - b.f;
  const saved = c => state.plan.some(p => p.r === c.r.id && p.f === c.f && p.n === c.n);
  const trips = new Map();

  function update() {
    sync();
    trips.clear();
    const dates = FRIDAYS.filter(f => !state.when || state.when === f || month(f + DAY) === state.when);
    rows = resorts().map(r => {
      const all = dates.map(f => evaluate(r, f));
      all.forEach(c => trips.set(c.key, c));
      const ranked = all.filter(c => !c.blocked).sort(compare);
      return { r, all, ranked };
    });
    picks = rows.flatMap(row => row.ranked.slice(0, 1)).sort(compare);
    if (!dates.some(f => month(f + DAY) === currentMonth)) currentMonth = month(dates[0] + DAY);
    render();
    persist();
  }

  function bookmark(c) {
    return `<button class="save" data-save="${c.key}" aria-pressed="${saved(c)}"
      aria-label="Save ${esc(c.r.name)}, ${label(c.f, c.n)}">${icon("bookmark")}</button>`;
  }
  function card(c) {
    return `<article class="card">
      <button class="pick" data-trip="${c.key}">
        <span class="photo">
          <img src="photos/${c.r.id}.webp" alt="" loading="lazy">
          <span class="date">${icon("calendar")}${label(c.f)}</span>
          <span class="location"><strong>${esc(c.r.name)}</strong>${icon("pin")}${STATES[c.r.state]}</span>
        </span>
        <span class="stats">
          <span>${icon("snow")}Powder chance<strong>${percent(c.powder)}</strong></span>
          <span>${icon("mountain")}Base depth<strong>${depth(c.base)}</strong></span>
          <span>${icon("crowds")}Crowds<strong>${crowdWord(100 - 100 * c.quiet)}</strong></span>
        </span>
      </button>
      ${bookmark(c)}
    </article>`;
  }
  function render() {
    const cards = view === "cards";
    el("heading").textContent = cards ? "Top picks" : "Calendar";
    el("order").textContent = el("sortBy").selectedOptions[0].text;
    document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
    el("count").textContent = state.plan.length;
    el("status").textContent = `${picks.length} resorts with available dates, ranked by ${el("order").textContent}`;
    if (!rows.length || (cards && !picks.length)) {
      const message = !state.passes.length ? "Choose a season pass to see your resorts." : !rows.length ? "No resorts selected for this pass." : rows[0].all[0].blocked === "Exceeds pass limit"
        ? "Your pass doesn’t cover this many days. Try a shorter trip." : "No available weekends. Try different dates or a shorter trip.";
      el("matches").innerHTML = `<div class="empty">${message}<button id="reset">Reset filters</button></div>`;
    } else if (cards) {
      el("matches").innerHTML = `<div class="cards">${picks.slice(0, pageSize).map(card).join("")}</div>
        ${picks.length > pageSize ? `<button id="more">Show more resorts ${icon("down")}</button>` : ""}`;
    } else renderCalendar();
  }

  function cellValue(c) {
    return { score: c.score, powder: percent(c.powder), base: depth(c.base), quiet: crowdWord(100 - c.quiet * 100) }[metric()];
  }
  function dateHeading(f) {
    const [m, days] = label(f).replace(" – ", "–").split(" ");
    return `<th scope="col"><span>${m}</span> ${days}</th>`;
  }
  function renderCalendar() {
    const idx = windows.indexOf(currentMonth);
    const dates = rows[0].all.filter(c => month(c.f + DAY) === currentMonth);
    const columns = dates.map(c => c.f);
    const monthly = rows.map(row => {
      const days = row.all.filter(c => columns.includes(c.f));
      return { ...row, days, best: days.filter(c => !c.blocked).sort(compare)[0] };
    }).sort((a, b) => a.best && b.best ? compare(a.best, b.best) : Number(!!b.best) - Number(!!a.best));
    const best = columns.map((_, i) => Math.max(...monthly.map(row => row.days[i].blocked ? -Infinity : row.days[i][metric()])));
    const legend = { score: "Match out of 100", powder: "Powder chance", base: "Base depth", quiet: "Crowds" };
    el("matches").innerHTML = `<div class="calendar">
      <div class="month">
        <button data-step="-1" aria-label="Previous month" ${state.when || !idx ? "disabled" : ""}>${icon("down")}</button>
        <h3>${currentMonth}</h3>
        <button data-step="1" aria-label="Next month" ${state.when || idx === windows.length - 1 ? "disabled" : ""}>${icon("down")}</button>
        ${state.when ? '<button id="all-dates">All season</button>' : ""}
      </div>
      <div class="key">${legend[metric()]} <span>Best each weekend</span></div>
      <div class="table-scroll"><table>
        <thead><tr><th scope="col">Resort</th>${columns.map(dateHeading).join("")}</tr></thead>
        <tbody>${monthly.map(({ r, days }) => `<tr>
          <th scope="row">${esc(r.name)}</th>
          ${days.map((c, i) => `<td><button data-trip="${c.key}" aria-label="${esc(r.name)}, ${label(c.f)}: ${c.blocked || cellValue(c)}" class="${c[metric()] === best[i] && !c.blocked ? "best" : ""}" ${c.blocked ? "disabled" : ""}>
          ${c.blocked || cellValue(c)}${saved(c) ? icon("bookmark") : ""}</button></td>`).join("")}
        </tr>`).join("")}</tbody>
      </table></div></div>`;
  }

  function showDetail(c) {
    const box = el("detail");
    const { r, days } = c;
    const forecast = days.some(d => d.fc);
    const holiday = days.map(d => holidayFor(d.t)).find(Boolean);
    const row = (name, fn) => `<tr><th scope="row">${name}</th>${days.map(d => `<td>${fn(d)}</td>`).join("")}</tr>`;
    const alternatives = el("list").open ? [] : rows.find(row => row.r === r).ranked;
    box.innerHTML = `<div class="pad">
      ${closeButton}
      <p class="sub">${STATES[r.state]} · ${label(c.f, c.n)}, ${new Date(days[0].t).getUTCFullYear()}</p>
      <h2 id="detail-title">${esc(r.name)}</h2>
      <p>${c.blocked || c.coverage}${holiday ? ` · ${holiday.tag}` : ""}</p>
      ${alternatives.length > 1 ? `<label class="other">Compare dates <select id="other">
        ${alternatives.map(t => `<option value="${t.key}" ${t.key === c.key ? "selected" : ""}>${label(t.f)} · ${t.score}/100</option>`).join("")}
      </select></label>` : ""}
      <table>
        <thead><tr><th>Match ${c.score}/100</th>${days.map(d => `<th scope="col">${wday(d.t)} ${new Date(d.t).getUTCDate()}</th>`).join("")}</tr></thead>
        <tbody>
          ${row("Powder chance", d => percent(d.p))}
          ${row("New snow", d => `${(d.fc ? d.fc.snow : clim(r, d.t)[0]).toFixed(1)}″`)}
          ${row("Base depth", d => depth(d.base))}
          ${row("Crowds", d => crowdWord(d.crowd))}
          ${forecast ? row("High / low", d => d.fc ? `${d.fc.hi}° / ${d.fc.lo}°F` : "—") : ""}
        </tbody>
      </table>
      <p class="source">${forecast ? `Open-Meteo forecast as of ${el("asof").textContent}` : "20-year snow history"} · SNOTEL ${esc(r.station.name)} (${r.station.km} km away). Crowds and pass access are estimates. <a href="${r.site}" target="_blank" rel="noopener">Check resort ↗</a></p>
      <button class="primary" data-save="${c.key}" ${c.blocked && !saved(c) ? "disabled" : ""}>${icon("bookmark")}${saved(c) ? "Remove from saved" : "Save dates"}</button>
    </div>`;
    if (!box.open) box.showModal();
    else el("other")?.focus();
  }

  function showList() {
    const list = el("list");
    const counts = {};
    const items = state.plan.map(p => {
      const c = evaluate(byId.get(p.r), p.f, p.n);
      trips.set(c.key, c);
      counts[p.r] ??= new Set();
      c.days.forEach(d => counts[p.r].add(d.t));
      return `<div class="item">
        <button data-trip="${c.key}"><img src="photos/${p.r}.webp" alt="">
          <span>${esc(c.r.name)}<small>${label(p.f, p.n)} · ${lengths[p.n]}</small></span>
        </button>${bookmark(c)}</div>`;
    });
    list.innerHTML = `<div class="pad">${closeButton}<h2 id="list-title">Saved days</h2>
      ${items.length ? items.join("") + "<h3>Pass days planned</h3>" : "<p>Bookmark a weekend to see it here.</p>"}
      ${Object.entries(counts).map(([id, dates]) => {
        const days = dates.size;
        const r = byId.get(id);
        const cap = Math.max(0, ...state.passes.map(p => limitFor(r, p)));
        const allowance = !cap ? "Off pass" : cap === Infinity ? "Unlimited" : days > cap ? `Over ${cap}-day limit` : `${cap} allowed`;
        return `<p class="usage${days > cap ? " over" : ""}">${esc(r.name)}<span>${days} ${days === 1 ? "day" : "days"} · ${allowance}</span></p>`;
      }).join("")}</div>`;
    if (!list.open) list.showModal();
  }
  function toggleSaved(c) {
    if (saved(c)) {
      state.plan = state.plan.filter(p => p.r !== c.r.id || p.f !== c.f || p.n !== c.n);
    } else if (!c.blocked) {
      state.plan.push({ r: c.r.id, f: c.f, n: c.n });
      state.plan.sort((a, b) => a.f - b.f);
    }
    persist();
    if (el("detail").open) el("detail").close();
    el("count").textContent = state.plan.length;
    el("status").textContent = saved(c) ? "Saved dates" : "Removed from saved";
    el("matches").querySelector(`[data-save="${c.key}"]`)?.setAttribute("aria-pressed", saved(c));
    const cell = el("matches").querySelector(`td [data-trip="${c.key}"]`);
    if (cell) cell.innerHTML = cellValue(c) + (saved(c) ? icon("bookmark") : "");
    if (el("list").open) {
      showList();
      el("list").querySelector(".close").focus({ preventScroll: true });
    }
  }

  document.addEventListener("click", e => {
    if (!e.target.closest(".field")) closeMenu();
    const b = e.target.closest("button");
    if (!b) {
      if (e.target.matches("dialog")) e.target.close();
      return;
    }
    const d = b.dataset;
    if (d.menu) toggleMenu(b);
    else if (b.matches(".all")) {
      state.regions = [];
      state.off = [];
      syncRegions();
      update();
    }
    else if (b.matches(".done")) closeMenu(true);
    else if (b.matches(".close")) b.closest("dialog").close();
    else if (d.about != null) el("about").showModal();
    else if (b.id === "saved") showList();
    else if (d.trip) showDetail(trips.get(d.trip));
    else if (d.save) toggleSaved(trips.get(d.save));
    else if (d.length || d.date != null || b.id === "all-dates") {
      if (d.length) state.trip = Number(d.length) || d.length;
      else state.when = Number(d.date) || d.date || "";
      closeMenu(true);
      update();
    } else if (d.view) {
      view = d.view;
      render();
    } else if (d.step) {
      currentMonth = windows[windows.indexOf(currentMonth) + Number(d.step)];
      renderCalendar();
      const next = document.querySelector(`[data-step="${d.step}"]:enabled`) || document.querySelector("[data-step]:enabled");
      next.focus({ preventScroll: true });
    } else if (b.id === "more") {
      const cards = document.querySelector(".cards");
      const start = cards.children.length;
      cards.insertAdjacentHTML("beforeend", picks.slice(start, start + pageSize).map(card).join(""));
      if (cards.children.length === picks.length) b.remove();
      cards.children[start].querySelector(".pick").focus({ preventScroll: true });
    } else if (b.id === "reset") {
      if (!state.passes.length) state.passes = ["ikon"];
      Object.assign(state, { regions: [], off: [], when: "", trip: 2 });
      update();
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeMenu(true);
  });
  document.addEventListener("focusin", e => {
    if (openMenu && !openMenu.parentNode.contains(e.target)) closeMenu();
  });
  el("sortBy").onchange = update;
  el("detail").onchange = e => showDetail(trips.get(e.target.value));
  el("filters").onsubmit = e => {
    e.preventDefault();
    closeMenu();
    el("results").focus({ preventScroll: true });
    el("results").scrollIntoView();
  };
  el("asof").textContent = `${fmtDay(GEN)}, ${new Date(GEN).getUTCFullYear()}`;
  update();
})();
