import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dateKey, parseKey, e1rm, topReps, nextWeight, ticks,
  maintenance, macrosFor, tierFor, expectedRate, weightSeries, weeklyRate,
} from "../calc.js";

test("dateKey and parseKey round-trip", () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(dateKey(parseKey("2026-12-31")), "2026-12-31");
});

test("e1rm uses the Epley formula", () => {
  assert.equal(e1rm(100, 0), 100);
  assert.equal(e1rm(225, 5), 262.5);
  assert.equal(e1rm(100, 30), 200);
});

test("topReps reads the top of a rep range", () => {
  assert.equal(topReps("6-8"), 8);
  assert.equal(topReps("10"), 10);
  assert.equal(topReps("AMRAP"), 8);
});

test("nextWeight adds the increment only when every set hits the top of the range", () => {
  const ex = { sets: 2, reps: "6-8", inc: 5 };
  assert.deepEqual(nextWeight(ex, [{ w: 100, r: 8 }, { w: 100, r: 8 }]), { from: 100, to: 105, top: 8 });
  assert.equal(nextWeight(ex, [{ w: 100, r: 8 }, { w: 100, r: 7 }]), null, "one set short");
  assert.equal(nextWeight(ex, [{ w: 100, r: 8 }]), null, "fewer sets than planned");
  assert.equal(nextWeight(ex, [{ w: 100, r: 8 }, { w: 95, r: 8 }]), null, "mixed weights");
  assert.equal(nextWeight({ ...ex, inc: 0 }, [{ w: 100, r: 8 }, { w: 100, r: 8 }]), null, "no increment");
  assert.equal(nextWeight(ex, null), null, "no history");
});

test("nextWeight requires both sides on unilateral sets", () => {
  const ex = { sets: 1, reps: "6-8", inc: 2.5 };
  assert.equal(nextWeight(ex, [{ w: 30, rl: 8, rr: 7 }]), null);
  assert.deepEqual(nextWeight(ex, [{ w: 30, rl: 8, rr: 8 }]), { from: 30, to: 32.5, top: 8 });
});

test("ticks picks round step sizes", () => {
  assert.deepEqual(ticks(0, 100), [0, 25, 50, 75, 100]);
  assert.deepEqual(ticks(92, 108), [90, 95, 100, 105, 110]);
});

test("maintenance matches Mifflin-St Jeor by hand", () => {
  // 180 lb = 81.647 kg, 70 in = 177.8 cm.
  // Male BMR = 816.47 + 1111.25 - 100 + 5 = 1832.7; x1.55 = 2840.7 -> 2840.
  assert.equal(maintenance({ weight: 180, heightIn: 70, age: 20, sex: "male", activity: 1.55 }), 2840);
  // Female BMR = 1832.7 - 166 = 1666.7; x1.2 = 2000.1 -> 2000.
  assert.equal(maintenance({ weight: 180, heightIn: 70, age: 20, sex: "female", activity: 1.2 }), 2000);
});

test("macrosFor splits calories and keeps overrides", () => {
  const pr = { weight: 180 };
  // p = 180 g; f = 2800 * 0.25 / 9 = 77.8 -> 78 g; c = (2800 - 720 - 702) / 4 = 344.5 -> 345 g.
  assert.deepEqual(macrosFor(2800, pr, {}), { p: 180, c: 345, f: 78 });
  assert.deepEqual(macrosFor(2800, pr, { p: 200 }), { p: 200, c: 325, f: 78 });
  assert.equal(macrosFor(500, { weight: 300 }, {}).c, 0, "carbs never go negative");
});

test("tierFor boundaries", () => {
  assert.equal(tierFor(-750), "Aggressive cut");
  assert.equal(tierFor(-749), "Moderate cut");
  assert.equal(tierFor(0), "Maintenance");
  assert.equal(tierFor(50), "Maintenance");
  assert.equal(tierFor(51), "Lean bulk");
  assert.equal(tierFor(601), "Aggressive bulk");
});

test("expectedRate uses 3500 kcal per lb", () => {
  assert.equal(expectedRate(500), 1);
  assert.equal(expectedRate(-250), -0.5);
});

test("weightSeries sorts and averages the trailing 7 days", () => {
  const pts = weightSeries({ "2026-01-08": 184, "2026-01-01": 180, "2026-01-03": 182 });
  assert.deepEqual(pts.map(p => p.date), ["2026-01-01", "2026-01-03", "2026-01-08"]);
  // Jan 8 window is (Jan 1, Jan 8], so Jan 1 drops out.
  assert.deepEqual(pts.map(p => p.avg), [180, 181, 183]);
});

test("weeklyRate compares 7-day averages a week apart", () => {
  const pts = weightSeries({ "2026-01-01": 180, "2026-01-03": 182, "2026-01-08": 184 });
  assert.equal(weeklyRate(pts), 3);
  assert.equal(weeklyRate(weightSeries({ "2026-01-01": 180, "2026-01-05": 181 })), null, "under a week of data");
  assert.equal(weeklyRate([]), null);
});
