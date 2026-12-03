// Pure math shared by the lift log and the calorie tracker.
// No DOM or Firebase in this file, so it runs under `node --test`.

const DAY_MS = 86400000;
const LB_TO_KG = 0.453592;
const IN_TO_CM = 2.54;
const KCAL_PER_LB = 3500;

// ---------- dates ----------
export function dateKey(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
export function parseKey(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); }

// ---------- lifting ----------
// Epley estimated one-rep max.
export function e1rm(weight, reps) { return weight * (1 + reps / 30); }

// Top of the rep range: "6-8" -> 8. Defaults to 8 when the range has no number.
export function topReps(reps) { const m = String(reps).match(/(\d+)\s*$/); return m ? +m[1] : 8; }

// Double progression: once every planned set hits the top of the rep range at one weight,
// the next session adds the exercise's increment. Returns null when not ready.
export function nextWeight(ex, lastSets) {
  if (!lastSets || !(ex.inc > 0) || lastSets.length < ex.sets) return null;
  const w = lastSets[0].w, top = topReps(ex.reps);
  const hit = s => s.rl !== undefined ? s.rl >= top && s.rr >= top : s.r >= top;
  if (!lastSets.every(s => s.w === w && hit(s))) return null;
  return { from: w, to: w + ex.inc, top };
}

// Axis ticks at 1, 2, 2.5, 5 or 10 times a power of ten, about four steps across the range.
export function ticks(min, max) {
  const span = max - min, raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

// ---------- energy balance ----------
// Mifflin-St Jeor BMR times activity factor, rounded to 10 kcal.
export function maintenance(pr) {
  const kg = pr.weight * LB_TO_KG, cm = pr.heightIn * IN_TO_CM;
  const bmr = 10 * kg + 6.25 * cm - 5 * pr.age + (pr.sex === "male" ? 5 : -161);
  return Math.round(bmr * pr.activity / 10) * 10;
}

// Protein 1 g/lb, fat 25% of calories, carbs fill the rest. Overridden values are kept.
export function macrosFor(goal, pr, ov) {
  const p = ov.p != null ? ov.p : Math.round(pr.weight);
  const f = ov.f != null ? ov.f : Math.round(goal * 0.25 / 9);
  const c = ov.c != null ? ov.c : Math.max(0, Math.round((goal - p * 4 - f * 9) / 4));
  return { p, c, f };
}

export function tierFor(off) {
  if (off <= -750) return "Aggressive cut";
  if (off <= -400) return "Moderate cut";
  if (off <= -100) return "Light cut";
  if (off <= 50) return "Maintenance";
  if (off <= 300) return "Lean bulk";
  if (off <= 600) return "Moderate bulk";
  return "Aggressive bulk";
}

// Expected weight change from a daily calorie offset, in lb per week.
export function expectedRate(offset) { return offset * 7 / KCAL_PER_LB; }

// ---------- weigh-ins ----------
// Sorted [{ date, t, lb, avg }] where avg is the mean of weigh-ins in the 7 days ending that date.
export function weightSeries(entries) {
  const pts = Object.entries(entries).map(([date, lb]) => ({ date, t: parseKey(date).getTime(), lb }))
    .sort((a, b) => a.t - b.t);
  for (const p of pts) {
    const win = pts.filter(q => q.t <= p.t && q.t > p.t - 7 * DAY_MS);
    p.avg = win.reduce((s, q) => s + q.lb, 0) / win.length;
  }
  return pts;
}

// Change in the 7-day average per week, measured from the latest point back to the newest
// point at least a week older. Null until a week of data exists.
export function weeklyRate(pts) {
  if (!pts.length) return null;
  const last = pts[pts.length - 1];
  const weekAgo = [...pts].reverse().find(p => p.t <= last.t - 7 * DAY_MS);
  return weekAgo ? (last.avg - weekAgo.avg) / ((last.t - weekAgo.t) / (7 * DAY_MS)) : null;
}
