const { test } = require("node:test");
const assert = require("node:assert/strict");
const createSeason = require("../season.js");
global.window = {};
require("../skiip-data.js");
const season = createSeason(window.SKIIP_DATA);
const { DAY, SEASON_END, build, restore, byId, evaluate } = season;
const date = Date.parse;

test("the default covers each remaining day and averages eligible Ikon resorts", () => {
  const { resorts, calendar } = build(restore(), "score");
  assert.ok(resorts.length > 1 && resorts.every(r => r.passes.ikon));
  for (let day = season.GEN; day <= SEASON_END; day += DAY) {
    const entry = calendar.get(day);
    assert.equal(entry.all.length, resorts.length);
    assert.equal(entry.score, Math.round(entry.all.reduce((s, c) => s + c.score, 0) / resorts.length));
  }
});

test("three-day starts include midweek, month boundaries and the last valid start", () => {
  const state = restore({ trip: 3, locations: ["alta"] });
  const { calendar, picks } = build(state, "score");
  assert.equal(calendar.get(date("2027-01-31")).all[0].days[2].t, date("2027-02-02"));
  assert.ok(calendar.has(SEASON_END - 2 * DAY));
  assert.ok(!calendar.has(SEASON_END - DAY));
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
