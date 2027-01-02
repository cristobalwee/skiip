const { test } = require("node:test");
const assert = require("node:assert/strict");
const createSeason = require("../season.js");
global.window = {};
require("../skiip-data.js");
// Pin the date so weekly data refreshes don't move the dates these tests use.
const DATA = { ...window.SKIIP_DATA, generated: "2027-01-02" };
const season = createSeason(DATA, new Date(2027, 0, 2));
const { DAY, SEASON_END, build, restore, byId, evaluate } = season;
const date = Date.parse;

test("the default covers each remaining day and averages eligible Ikon resorts", () => {
  const { resorts, calendar } = build(restore(), "score");
  assert.ok(resorts.length > 1 && resorts.every(r => r.passes.ikon));
  for (let day = season.START; day <= SEASON_END; day += DAY) {
    const entry = calendar.get(day);
    const open = resorts.filter(r => season.closes(r) >= day);
    assert.deepEqual(new Set(entry.all.map(c => c.r)), new Set(open));
    assert.equal(entry.score, Math.round(entry.all.reduce((s, c) => s + c.score, 0) / open.length));
  }
});

test("three-day starts include midweek, month boundaries and the last valid start", () => {
  const state = restore({ trip: 3, locations: ["alta"] });
  const { calendar, picks } = build(state, "score");
  assert.equal(calendar.get(date("2027-01-31")).all[0].days[2].t, date("2027-02-02"));
  const closing = season.closes(byId.get("alta"));
  assert.ok(calendar.has(closing - 2 * DAY));
  assert.ok(!calendar.has(closing - DAY));
  assert.ok(picks.length > 1 && picks.length <= 18);
  assert.ok(picks.some(c => c.days.every(d => !["Sat", "Sun"].includes(season.wday(d.t)))));
  for (const c of picks) {
    assert.equal(c.r.id, "alta");
    assert.equal(c.days.length, 3);
    assert.ok(picks.every(p => p === c || Math.abs(p.start - c.start) >= 3 * DAY));
  }
});

test("weekend weight changes match, never snow, and does not exclude weekdays", () => {
  const r = byId.get("alta");
  for (const [start, bonus] of [["2027-02-06", 15], ["2027-02-09", 0]]) {
    const base = evaluate(r, date(start), 2, restore());
    const weighted = evaluate(r, date(start), 2, restore({ weekend: true }));
    assert.equal(weighted.score, Math.min(100, base.score + bonus));
    assert.equal(weighted.powder, base.powder);
  }
});

test("blackouts apply across a whole trip; averages exclude blocked resorts", () => {
  const start = date("2027-01-15");
  const blocked = build(restore({ passes: ["ikonBase"], trip: 2 }), "score");
  assert.equal(blocked.calendar.get(start).blocked, "Blackout");
  assert.ok(!blocked.ranked.some(c => c.start === start));
  const mixed = build(restore({ passes: ["ikonBase", "mc"], locations: ["alta", "solitude"], trip: 2 }), "score");
  const day = mixed.calendar.get(start);
  assert.equal(day.all.filter(c => !c.blocked).length, 1);
  assert.equal(day.score, day.all.find(c => c.r.id === "alta").score);
  assert.equal(build(restore({ passes: ["mc"], trip: 3 }), "score").picks.length, 0);
});

test("each ranking picks its own winner within the chosen start month", () => {
  for (const metric of ["score", "powder", "quiet", "base"]) {
    const { picks, ranked } = build(restore({ when: "January 2027", locations: ["alta", "snowbird"] }), metric);
    assert.equal(picks[0][metric], Math.max(...ranked.map(c => c[metric])));
    assert.ok(picks.every(c => season.month(c.start) === "January 2027"));
  }
});

test("Friday-anchored bookmarks migrate once without shifting saved dates", () => {
  const f = date("2027-01-08");
  const plan = [2, 3, "fri", "sat", "sun"].map(n => ({ f, n, r: "alta" }));
  const migrated = restore({ plan });
  assert.deepEqual(migrated.plan.map(c => [c.start, c.n]), [[f + DAY, 2], [f, 3], [f, 1], [f + DAY, 1], [f + 2 * DAY, 1]]);
  assert.deepEqual(restore(migrated).plan, migrated.plan);
});

test("the calendar starts today and runs until the last chosen resort closes", () => {
  const later = createSeason(DATA, new Date(2027, 1, 10, 23));
  assert.equal(Math.min(...later.build(later.restore(), "score").calendar.keys()), date("2027-02-10"));
  const taos = build(restore({ locations: ["taos"] }), "score");
  assert.equal(Math.max(...taos.calendar.keys()), season.closes(byId.get("taos")));
  assert.deepEqual(season.monthsFor(restore({ locations: ["taos"] })), ["January 2027", "February 2027", "March 2027"]);
  assert.equal(evaluate(byId.get("taos"), season.closes(byId.get("taos")), 2, restore()).blocked, "Closed");
});

test("every resort has a closing date covered by snow history", () => {
  const first = date(`2026-${window.SKIIP_DATA.climStart}`);
  for (const r of window.SKIIP_DATA.resorts) {
    assert.match(r.closes, /^2027-\d\d-\d\d$/);
    assert.ok((season.closes(r) - first) / DAY < r.clim.length, r.id);
  }
});

test("2026-27 blackouts apply only on their dates and at their resorts", () => {
  const blocked = (id, day, pass) => evaluate(byId.get(id), date(day), 1, restore({ passes: [pass] })).blocked;
  assert.equal(blocked("mammoth", "2026-12-30", "ikonBase"), "Blackout");
  assert.equal(blocked("mammoth", "2026-12-31", "ikonBase"), undefined);
  assert.equal(blocked("vail", "2027-01-16", "epicLocal"), "Blackout");
  assert.equal(blocked("vail", "2027-01-17", "epicLocal"), undefined);
  assert.equal(blocked("breck", "2027-01-16", "epicLocal"), undefined);
  assert.equal(blocked("alta", "2027-01-20", "ikonBase"), "Off pass");
  assert.equal(blocked("mammoth", "2027-02-13", "ikon"), undefined);
});

test("Alta and Snowbird share one Ikon allowance", () => {
  assert.deepEqual(season.allowance(byId.get("alta"), ["ikon"]), { cap: 7, resorts: ["alta", "snowbird"] });
  assert.deepEqual(season.allowance(byId.get("alta"), ["mc"]), { cap: 2, resorts: ["alta"] });
});

test("data counts as stale only after a missed weekly refresh, during the season", () => {
  const stale = (...day) => createSeason(DATA, new Date(...day)).STALE;
  assert.equal(stale(2027, 0, 10), false);
  assert.equal(stale(2027, 0, 11), true);
  assert.equal(stale(2027, 6, 1), false);
});
