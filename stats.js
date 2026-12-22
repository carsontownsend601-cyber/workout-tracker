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

// For each set of an exercise in a session: 'up', 'match', 'down', or null for warm-ups and sets with nothing to match.
export function setResults(session, sessions, exId, range) {
  const prev = lastEntry(sessions, exId, session.date), before = prev ? workingSets(prev.sets) : [];
  let n = 0;
  return session.entries[exId].sets.map(set => set.type === 'warmup' ? null : compareSet(set, before[n++], range));
}

// Counts of those results over a whole session. rangeOf(exId) gives the target range or null.
export function compareSession(session, sessions, rangeOf) {
  const out = { up: 0, match: 0, down: 0 };
  for (const exId of Object.keys(session.entries)) {
    for (const result of setResults(session, sessions, exId, rangeOf(exId))) if (result) out[result]++;
  }
  return out;
}

/* ---------- PRs ---------- */
// PRs use plain reps and the lower side of a unilateral set.
const lowReps = set => isUni(set) ? Math.min(set.rl, set.rr) : set.r;

// Every working set of an exercise from sessions before a date.
export const setsBefore = (sessions, exId, date) =>
  sessions.filter(s => s.date < date && s.entries[exId]).flatMap(s => workingSets(s.entries[exId].sets));

// For each set: { e1rm, weight } when it beats everything before it, else null. Unfilled sets are null.
// `weight` means the heaviest weight ever lifted for at least that many reps, when that rep count was done before.
export function prFlags(sets, earlier) {
  if (!earlier.length) return sets.map(() => null); // a first time is not a PR
  const seen = earlier.map(s => ({ w: s.w, reps: lowReps(s) }));
  return sets.map(set => {
    if (!set || set.type === 'warmup' || !lowReps(set)) return null;
    const w = set.w, reps = lowReps(set);
    const sameReps = seen.filter(s => s.reps >= reps).map(s => s.w);
    const flags = {
      e1rm: e1rm(w, reps) > Math.max(...seen.map(s => e1rm(s.w, s.reps))) + 1e-9,
      weight: sameReps.length > 0 && w > Math.max(...sameReps)
    };
    seen.push({ w, reps });
    return flags.e1rm || flags.weight ? flags : null;
  });
}

/* ---------- finish screen ---------- */
const topScore = sets => Math.max(...workingSets(sets).map(s => e1rm(s.w, averageReps(s))));

// Average percent change in best estimated 1RM, over exercises that also have an earlier session. Null if none do.
export function netProgression(session, sessions) {
  const changes = [];
  for (const [exId, entry] of Object.entries(session.entries)) {
    const prev = lastEntry(sessions, exId, session.date);
    if (!prev || !workingSets(entry.sets).length) continue;
    const before = topScore(prev.sets);
    if (before > 0) changes.push((topScore(entry.sets) - before) / before * 100);
  }
  return changes.length ? changes.reduce((a, b) => a + b, 0) / changes.length : null;
}

// Weight times reps over a whole session. Both sides of a unilateral set count.
export const totalVolume = session => Object.values(session.entries)
  .flatMap(e => workingSets(e.sets)).reduce((sum, s) => sum + s.w * (isUni(s) ? s.rl + s.rr : s.r), 0);

// Newest earlier session of the same day type with sets logged, or null.
export const lastSameDay = (session, sessions) => sessions.filter(s =>
  s.day === session.day && s.date < session.date && Object.keys(s.entries).length).pop() || null;

// Every PR in a session: [{ exId, name, set, flags }].
export const sessionPrs = (session, sessions) => Object.entries(session.entries).flatMap(([exId, { name, sets }]) =>
  prFlags(sets, setsBefore(sessions, exId, session.date)).map((flags, i) => ({ exId, name, set: sets[i], flags })).filter(p => p.flags));

// Seconds from the first checked set to Finish. Null for a workout logged for another day or left open for hours,
// where the clock says nothing about the workout.
export function workoutSeconds(startedAt, finishedAt, date) {
  if (!startedAt || dateKey(new Date(startedAt)) !== date) return null;
  const sec = Math.round((finishedAt - startedAt) / 1000);
  return sec <= 6 * 3600 ? sec : null;
}

// Note from the newest earlier session that has the exercise, or ''.
export function lastNote(sessions, exId, before) {
  const last = sessions.filter(s => s.date < before && (s.entries[exId] || s.notes?.[exId])).pop();
  return last?.notes?.[exId] ?? '';
}

/* ---------- one exercise ---------- */
// Heaviest set at each rep count done: [{ reps, set, date }], fewest reps first. The earliest wins a tie.
export function bestByReps(sessions, exId) {
  const best = new Map();
  for (const { date, entries } of sessions) for (const set of workingSets(entries[exId]?.sets ?? [])) {
    const reps = lowReps(set);
    if (reps && !(best.get(reps)?.set.w >= set.w)) best.set(reps, { reps, set, date });
  }
  return [...best.values()].sort((a, b) => a.reps - b.reps);
}

/* ---------- muscles ---------- */
export function weekStart(key) { return shiftKey(key, -((parseKey(key).getDay() + 6) % 7)); } // Monday

// Working sets per exercise in the week starting on a Monday: { [exId]: count }.
export function weekSets(sessions, monday) {
  const end = shiftKey(monday, 7), out = {};
  for (const { date, entries } of sessions) if (date >= monday && date < end) {
    for (const [exId, { sets }] of Object.entries(entries)) out[exId] = (out[exId] || 0) + workingSets(sets).length;
  }
  return out;
}
export const PRIMARY = 1, SECONDARY = 0.5;
// The same week per muscle: { [muscle]: sets }. A set counts in full for primary muscles and half for secondary ones.
export function muscleSets(sessions, library, monday) {
  const out = {};
  for (const [exId, n] of Object.entries(weekSets(sessions, monday))) {
    for (const m of library[exId].primary) out[m] = (out[m] || 0) + n * PRIMARY;
    for (const m of library[exId].secondary) out[m] = (out[m] || 0) + n * SECONDARY;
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
