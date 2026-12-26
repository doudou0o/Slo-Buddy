import test from "node:test";
import assert from "node:assert/strict";
import { baziContext } from "../src/bazi-context.mjs";
const p = {
  calendar: "solar",
  year: 2022,
  month: 3,
  day: 9,
  hour: 20,
  minute: 51,
  timezone: "Asia/Shanghai",
  chartSex: "male",
};
test("minute-based starting age matches upstream published fixture", () => {
  const c = baziContext(p, { date: "2031-01-01" });
  assert.equal(c.luck.firstStart.slice(0, 10), "2030-12-12");
  assert.deepEqual(
    { ...c.luck.offset, hours: 0 },
    { years: 8, months: 9, days: 2, hours: 0 },
  );
  assert.equal(c.luck.direction, "顺行");
  assert.ok(c.luck.currentCycle);
});
test("female fixture uses the confirmed sex parameter and correct starting date", () => {
  const c = baziContext(
    {
      ...p,
      year: 2018,
      month: 6,
      day: 11,
      hour: 9,
      minute: 30,
      chartSex: "female",
    },
    { date: "2026-12-07" },
  );
  assert.equal(c.luck.firstStart.slice(0, 10), "2020-03-21");
  assert.equal(c.luck.direction, "逆行");
});
test("missing chart sex, invalid dates and dates before birth are rejected", () => {
  assert.throws(() => baziContext({ ...p, chartSex: undefined }));
  assert.throws(() => baziContext(p, { date: "2026-02-30" }));
  assert.throws(() => baziContext(p, { date: "2020-01-01" }));
});
test("cycle membership is unique and before first cycle is explicit", () => {
  const first = baziContext(p, { date: "2026-12-07" });
  assert.equal(first.luck.currentCycle, null);
  for (const date of ["2031-01-01", "2041-01-01", "2051-01-01"]) {
    const c = baziContext(p, { date });
    assert.equal(c.luck.cycles.filter((x) => x.active).length, 1);
    assert.equal(
      c.luck.currentCycle.index,
      c.luck.cycles.find((x) => x.active).index,
    );
  }
});
test("structural material never claims that comprehensive judgement is finished", () => {
  const c = baziContext(p, { date: "2026-12-07" });
  assert.equal(c.assessment.status, "not_implemented");
  assert.equal(c.assessment.shouldNotify, false);
  assert.equal(c.natal.pillars.length, 4);
  assert.equal(c.layers.length, 4);
  assert.ok(
    c.natal.pillars.every((p) =>
      p.hiddenStems.every((s) => s.tenGod && s.element),
    ),
  );
});
test("solar-term change day is explicit, rather than presenting noon as all day", () => {
  const c = baziContext(p, { date: "2024-02-04" });
  assert.equal(c.boundaryDay.yearChanges, true);
  assert.equal(c.boundaryDay.monthChanges, true);
  assert.equal(c.boundaryDay.before.year, "癸卯");
  assert.equal(c.boundaryDay.after.year, "甲辰");
});
test("solar-term boundary includes actual transition time", () => {
  const c = baziContext(p, { date: "2024-02-04" });
  assert.ok(
    c.boundaryDay.transitions.some(
      (t) => t.name === "立春" && t.at.startsWith("2024-02-04"),
    ),
  );
});
