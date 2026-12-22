// Pure functions only: no DOM and no Firebase. Every screen gets its numbers from here.

/* ---------- dates ---------- */
export function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
export function shiftKey(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }

/* ---------- sets ---------- */
export const isUni = set => set.rl !== undefined;
export const workingSets = sets => sets.filter(s => s.type !== 'warmup');
// Reps on one side of a unilateral set. Two-sided sets have one count, whatever the side.
const sideReps = (set, side) => isUni(set) ? (side === 'L' ? set.rl : set.rr) : set.r;
const averageReps = set => isUni(set) ? (set.rl + set.rr) / 2 : set.r;

export const e1rm = (w, reps) => w * (1 + reps / 30);
export const topWeight = sets => Math.max(...workingSets(sets).map(s => s.w));
export const bestE1rm = (sets, side) => Math.max(...workingSets(sets).map(s => e1rm(s.w, sideReps(s, side))));
export const volume = (sets, side) => workingSets(sets).reduce((sum, s) => sum + s.w * sideReps(s, side), 0);

/* ---------- targets ---------- */
// "6-8" is { min: 6, max: 8 }. Text without a number has no range.
export function repRange(text) {
  const nums = String(text).match(/\d+/g);
  return nums && { min: +nums[0], max: +nums[nums.length - 1] };
}

// Suggest more weight once every planned set hit the top of the range at one weight.
export function moveUp(ex, lastSets) {
  const range = repRange(ex.reps), sets = workingSets(lastSets);
  if (!range || !(ex.inc > 0) || !sets.length || sets.length < ex.sets) return null;
  const from = sets[0].w, top = range.max;
  const hitTop = s => isUni(s) ? s.rl >= top && s.rr >= top : s.r >= top;
  return sets.every(s => s.w === from && hitTop(s)) ? { from, to: from + ex.inc, top } : null;
}

/* ---------- comparing sessions ---------- */
// Newest session with working sets for the exercise. `before` is a date the session must be earlier than.
// Expects sessions sorted oldest first.
export function lastEntry(sessions, exId, before) {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const { date, entries } = sessions[i];
    if (before && date >= before) continue;
    if (entries[exId] && workingSets(entries[exId].sets).length) return { date, sets: entries[exId].sets };
  }
  return null;
}

// 'up', 'down' or 'match', or null when there is no earlier set to compare with.
export function compareSet(set, prev, range) {
  if (!prev) return null;
  if (range && set.w > prev.w && averageReps(set) >= range.min) return 'up';
  const useRir = set.rir != null && prev.rir != null;
  const score = s => e1rm(s.w, averageReps(s) + (useRir ? s.rir : 0));
  const diff = score(set) - score(prev);
  return Math.abs(diff) < 1e-9 ? 'match' : diff > 0 ? 'up' : 'down';
}

// Counts of working sets against each exercise's previous session. rangeOf(exId) gives the target range or null.
export function compareSession(session, sessions, rangeOf) {
  const out = { up: 0, match: 0, down: 0 };
  for (const [exId, entry] of Object.entries(session.entries)) {
    const prev = lastEntry(sessions, exId, session.date);
    if (!prev) continue;
    const before = workingSets(prev.sets);
    workingSets(entry.sets).forEach((set, i) => {
      const result = compareSet(set, before[i], rangeOf(exId));
      if (result) out[result]++;
    });
  }
  return out;
}

/* ---------- calendar and body weight ---------- */
// Trained days in a row since the last day without a session. Today only counts as rest once it's over.
export function daysSinceRest(trained, today) {
  let day = trained.has(today) ? today : shiftKey(today, -1), count = 0;
  while (trained.has(day)) { count++; day = shiftKey(day, -1); }
  return count;
}

// Sorted [{ date, t, lb, avg }] where avg is the mean of weigh-ins in the 7 days ending that date.
export function weightSeries(entries) {
  const pts = Object.entries(entries).map(([date, lb]) => ({ date, t: parseKey(date).getTime(), lb }))
    .sort((a, b) => a.t - b.t);
  for (const p of pts) {
    const start = shiftKey(p.date, -7);
    const week = pts.filter(q => q.date > start && q.date <= p.date);
    p.avg = week.reduce((sum, q) => sum + q.lb, 0) / week.length;
  }
  return pts;
}
