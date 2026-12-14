function createSeason(DATA) {
  const DAY = 86400000;
  const ut = (s) => Date.parse(s + "T00:00:00Z");

  const GEN = ut(DATA.generated);
  const CLIM0 = ut("2026-" + DATA.climStart);
  const SEASON_END = ut("2027-04-11");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const STATES = { CO: "Colorado", UT: "Utah", CA: "California", WY: "Wyoming", MT: "Montana", ID: "Idaho", NM: "New Mexico", WA: "Washington" };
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

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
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
  const byId = new Map(DATA.resorts.map(r => [r.id, r]));
  const limitFor = (r, p) => r.passes[p] === "u" ? Infinity : r.passes[p] || 0;
  const starts = [];
  for (let t = GEN; t <= SEASON_END; t += DAY) starts.push(t);
  const months = [...new Set(starts.map(month))];
  const onPass = (r, passes) => passes.some(p => r.passes[p]);
  const validLength = n => Number.isInteger(n) && n >= 1 && n <= 7;

  function restore(old = {}) {
    const list = value => Array.isArray(value) ? value : [];
    const passes = list(old.passes).filter(p => Object.hasOwn(PASSES, p));
    const selected = passes.length ? passes : ["ikon"];
    // Old bookmarks stored a Friday anchor, even for Saturday and Sunday trips.
    const plan = list(old.plan).map(p => {
      if (!p || !byId.has(p.r)) return null;
      const offset = { 2: 1, 3: 0, fri: 0, sat: 1, sun: 2 }[p.n];
      const start = p.start ?? p.f + offset * DAY;
      const n = typeof p.n === "string" ? 1 : p.n;
      if (!validLength(n) || !Number.isInteger(start / DAY) || start < CLIM0 || start + (n - 1) * DAY > SEASON_END) return null;
      return { r: p.r, start, n };
    }).filter(Boolean);
    const available = DATA.resorts.filter(r => onPass(r, selected));
    const locations = available.filter(r => Array.isArray(old.locations)
      ? old.locations.includes(r.id)
      : list(old.regions).includes(r.region) && !list(old.off).includes(r.id));
    return {
      passes: selected, locations: locations.map(r => r.id), plan,
      trip: validLength(old.trip) ? old.trip : 1,
      when: months.includes(old.when) ? old.when : "",
      weekend: old.weekend === true
    };
  }

  function access(r, days, passes) {
    const allowed = passes.filter(p => r.passes[p] &&
      !BLACKOUTS[p]?.some(([from, to]) => days.some(d => inRange(d.t, from, to))));
    const pass = allowed.sort((a, b) => limitFor(r, b) - limitFor(r, a))[0];
    if (!pass) return { blocked: onPass(r, passes) ? "Blackout" : "Off pass" };
    if (limitFor(r, pass) < days.length) return { blocked: "Pass limit" };
    return { coverage: `${PASSES[pass]} · ${r.passes[pass] === "u" ? "Unlimited" : `${r.passes[pass]} days`}` };
  }

  function evaluate(r, start, n, state) {
    const days = Array.from({ length: n }, (_, i) => {
      const t = start + i * DAY;
      const fc = forecastDay(r, t);
      return { t, fc, p: powderChance(r, t, fc), base: baseDepth(r, t, fc), crowd: crowd(r, t, fc), snow: fc?.snow ?? clim(r, t)[0] };
    });
    const powder = 1 - days.reduce((m, d) => m * (1 - d.p), 1);
    const base = days.reduce((s, d) => s + d.base, 0) / n;
    const quiet = 1 - days.reduce((s, d) => s + d.crowd, 0) / (100 * n);
    const spring = start >= ut("2027-03-26") ? 0.9 : 1;
    const snow = spring * (0.75 * Math.min(powder / 0.5, 1) + 0.25 * Math.min(base / 50, 1));
    const weekend = state.weekend ? days.filter(d => [0, 6].includes(new Date(d.t).getUTCDay())).length / n : 0;
    const score = Math.min(100, Math.round(60 * snow + 40 * quiet + 15 * weekend));
    return { r, start, n, days, powder, base, quiet, score, weekend, ...access(r, days, state.passes), key: `${r.id}-${start}-${n}` };
  }

  function aggregate(trips) {
    const eligible = trips.filter(c => !c.blocked);
    if (!eligible.length) return { blocked: trips[0]?.blocked || "Unavailable" };
    const mean = key => eligible.reduce((s, c) => s + c[key], 0) / eligible.length;
    return { score: Math.round(mean("score")), powder: mean("powder"), base: mean("base"), quiet: mean("quiet") };
  }

  function build(state, metric) {
    const resorts = DATA.resorts.filter(r => onPass(r, state.passes) &&
      (!state.locations.length || state.locations.includes(r.id)));
    const compare = (a, b) => b[metric] - a[metric] || b.weekend - a.weekend || b.score - a.score || a.start - b.start;
    const calendar = new Map();
    const ranked = [];
    const trips = new Map();
    for (const start of starts) {
      if (state.when && month(start) !== state.when) continue;
      if (start + (state.trip - 1) * DAY > SEASON_END) continue;
      const all = resorts.map(r => evaluate(r, start, state.trip, state)).sort(compare);
      for (const c of all) {
        trips.set(c.key, c);
        if (!c.blocked) ranked.push(c);
      }
      calendar.set(start, { start, all, ...aggregate(all) });
    }
    ranked.sort(compare);
    // Keep distinct stretches at a resort instead of repeating the same storm on adjacent cards.
    const picks = [];
    for (const c of ranked) {
      if (picks.some(p => p.r === c.r && Math.abs(p.start - c.start) < c.n * DAY)) continue;
      picks.push(c);
      if (picks.length === 18) break;
    }
    return { resorts, calendar, ranked, picks, trips };
  }

  return { DAY, GEN, SEASON_END, PASSES, REGIONS, STATES, WD, months, month, wday, fmtDay, holidayFor,
    byId, limitFor, onPass, restore, evaluate, aggregate, build };
}

if (typeof module !== "undefined") module.exports = createSeason;
