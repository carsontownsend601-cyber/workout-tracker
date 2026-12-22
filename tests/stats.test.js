import test from 'node:test';
import assert from 'node:assert/strict';
import * as st from '../stats.js';

const range = { min: 6, max: 8 };
const ses = (date, sets, id = 'a') => ({ date, day: 'A', entries: { [id]: { name: id, sets } } });

test('dates shift across month and daylight saving changes', () => {
  assert.equal(st.shiftKey('2026-03-01', -1), '2026-02-28');
  assert.equal(st.shiftKey('2026-11-02', -1), '2026-11-01');
  assert.equal(st.dateKey(st.parseKey('2026-01-05')), '2026-01-05');
});

test('estimated 1RM, top weight and volume', () => {
  const sets = [{ w: 100, r: 6 }, { w: 90, r: 12 }];
  assert.equal(st.e1rm(100, 6), 120);
  assert.equal(st.topWeight(sets), 100);
  assert.ok(Math.abs(st.bestE1rm(sets) - 126) < 1e-9);
  assert.equal(st.volume(sets), 1680);
});

test('unilateral stats are per side', () => {
  const sets = [{ w: 30, rl: 10, rr: 5 }];
  assert.equal(st.bestE1rm(sets, 'L'), 40);
  assert.equal(st.bestE1rm(sets, 'R'), 35);
  assert.equal(st.volume(sets, 'L'), 300);
});

test('warm-ups are left out of stats, failed sets are kept', () => {
  const sets = [{ w: 200, r: 10, type: 'warmup' }, { w: 100, r: 6 }, { w: 100, r: 3, type: 'failed' }];
  assert.equal(st.topWeight(sets), 100);
  assert.equal(st.bestE1rm(sets), 120);
  assert.equal(st.volume(sets), 900);
});

test('rep range comes from the target text', () => {
  assert.deepEqual(st.repRange('6-8'), range);
  assert.deepEqual(st.repRange('10'), { min: 10, max: 10 });
  assert.equal(st.repRange('to failure'), null);
});

test('move up needs every planned set at the top of the range at one weight', () => {
  const ex = { sets: 2, reps: '6-8', inc: 5 };
  assert.deepEqual(st.moveUp(ex, [{ w: 100, r: 8 }, { w: 100, r: 9 }]), { from: 100, to: 105, top: 8 });
  assert.equal(st.moveUp(ex, [{ w: 100, r: 8 }, { w: 100, r: 7 }]), null);
  assert.equal(st.moveUp(ex, [{ w: 100, r: 8 }, { w: 95, r: 8 }]), null);
  assert.equal(st.moveUp(ex, [{ w: 100, r: 8 }]), null);
  assert.equal(st.moveUp({ ...ex, inc: 0 }, [{ w: 100, r: 8 }, { w: 100, r: 8 }]), null);
  assert.equal(st.moveUp(ex, [{ w: 30, rl: 8, rr: 7 }, { w: 30, rl: 8, rr: 8 }]), null);
  assert.equal(st.moveUp(ex, [{ w: 30, rl: 8, rr: 8 }, { w: 30, rl: 8, rr: 8 }]).to, 35);
  assert.equal(st.moveUp(ex, [{ w: 50, r: 5, type: 'warmup' }, { w: 100, r: 8 }, { w: 100, r: 8 }]).to, 105);
});

test('comparison: no earlier set is neutral', () => {
  assert.equal(st.compareSet({ w: 100, r: 8 }, undefined, range), null);
});

test('comparison: more weight inside the target range is up', () => {
  assert.equal(st.compareSet({ w: 105, r: 6 }, { w: 100, r: 10 }, range), 'up');
  assert.equal(st.compareSet({ w: 105, r: 5 }, { w: 100, r: 10 }, range), 'down');
});

test('comparison: otherwise estimated 1RM decides', () => {
  assert.equal(st.compareSet({ w: 100, r: 9 }, { w: 100, r: 8 }, range), 'up');
  assert.equal(st.compareSet({ w: 100, r: 7 }, { w: 100, r: 8 }, range), 'down');
  assert.equal(st.compareSet({ w: 100, r: 8 }, { w: 100, r: 8 }, range), 'match');
  assert.equal(st.compareSet({ w: 90, r: 10 }, { w: 100, r: 6 }, range), 'match');
});

test('comparison: RIR counts only when both sets have it', () => {
  assert.equal(st.compareSet({ w: 100, r: 8, rir: 2 }, { w: 100, r: 8, rir: 0 }, range), 'up');
  assert.equal(st.compareSet({ w: 100, r: 8, rir: 2 }, { w: 100, r: 8 }, range), 'match');
});

test('comparison: unilateral sets use the average of both sides', () => {
  assert.equal(st.compareSet({ w: 30, rl: 9, rr: 7 }, { w: 30, rl: 8, rr: 8 }, range), 'match');
  assert.equal(st.compareSet({ w: 35, rl: 7, rr: 5 }, { w: 30, rl: 12, rr: 12 }, range), 'up');
});

test('last entry skips empty sessions and respects the date for backdated ones', () => {
  const list = [ses('2026-01-01', [{ w: 100, r: 6 }]), ses('2026-01-05', [{ w: 110, r: 6 }]), { date: '2026-01-08', day: 'A', entries: {} }];
  assert.equal(st.lastEntry(list, 'a').date, '2026-01-05');
  assert.equal(st.lastEntry(list, 'a', '2026-01-05').date, '2026-01-01');
  assert.equal(st.lastEntry(list, 'a', '2026-01-01'), null);
  assert.equal(st.lastEntry(list, 'zzz'), null);
});

test('session comparison lines up working sets and skips warm-ups', () => {
  const prev = ses('2026-01-01', [{ w: 100, r: 8 }, { w: 100, r: 8 }]);
  const now = ses('2026-01-05', [{ w: 50, r: 10, type: 'warmup' }, { w: 100, r: 9 }, { w: 100, r: 8 }, { w: 100, r: 6 }]);
  assert.deepEqual(st.compareSession(now, [prev, now], () => range), { up: 1, match: 1, down: 0 });
  assert.deepEqual(st.compareSession(prev, [prev, now], () => range), { up: 0, match: 0, down: 0 });
  assert.deepEqual(st.compareSession({ date: '2026-01-09', day: 'A', entries: {} }, [prev, now], () => range), { up: 0, match: 0, down: 0 });
});

test('days since rest', () => {
  const trained = new Set(['2026-01-02', '2026-01-03', '2026-01-04']);
  assert.equal(st.daysSinceRest(trained, '2026-01-04'), 3);
  assert.equal(st.daysSinceRest(trained, '2026-01-05'), 3);
  assert.equal(st.daysSinceRest(trained, '2026-01-06'), 0);
});

test('7-day average covers seven days ending on the weigh-in', () => {
  const pts = st.weightSeries({ '2026-03-12': 184, '2026-03-05': 200, '2026-03-06': 180 });
  assert.deepEqual(pts.map(p => p.date), ['2026-03-05', '2026-03-06', '2026-03-12']);
  assert.equal(pts[2].avg, 182);
});

test('PRs: first time is not a PR', () => {
  assert.deepEqual(st.prFlags([{ w: 100, r: 8 }, { w: 110, r: 8 }], []), [null, null]);
});

test('PRs: best estimated 1RM and heaviest weight at a rep count', () => {
  const old = [{ w: 100, r: 8 }, { w: 120, r: 3 }];
  assert.deepEqual(st.prFlags([{ w: 105, r: 8 }], old), [{ e1rm: true, weight: true }]);
  assert.deepEqual(st.prFlags([{ w: 105, r: 5 }], old), [{ e1rm: false, weight: true }]);
  assert.deepEqual(st.prFlags([{ w: 100, r: 10 }], old), [{ e1rm: true, weight: false }]);
  assert.deepEqual(st.prFlags([{ w: 95, r: 7 }], old), [null], '100x8 already covers 95x7');
  assert.deepEqual(st.prFlags([{ w: 40, r: 20 }], old), [null], 'a light set at new reps is not a PR');
});

test('PRs: repeating a set in one workout counts once, unfilled and warm-up sets never do', () => {
  const flags = st.prFlags([null, { w: 300, r: 8, type: 'warmup' }, { w: 105, r: 8 }, { w: 105, r: 8 }], [{ w: 100, r: 8 }]);
  assert.deepEqual(flags.map(Boolean), [false, false, true, false]);
});

test('PRs: unilateral uses the lower side, and RIR never counts', () => {
  const old = [{ w: 30, rl: 8, rr: 8 }];
  assert.equal(st.prFlags([{ w: 30, rl: 12, rr: 8 }], old)[0], null);
  assert.equal(st.prFlags([{ w: 30, rl: 12, rr: 9 }], old)[0].e1rm, true);
  assert.equal(st.prFlags([{ w: 30, rl: 8, rr: 8, rir: 5 }], old)[0], null);
});

test('PRs: a backdated session only looks at earlier dates', () => {
  const list = [ses('2026-01-01', [{ w: 100, r: 8 }]), ses('2026-01-09', [{ w: 150, r: 8 }])];
  assert.equal(st.sessionPrs(ses('2026-01-05', [{ w: 110, r: 8 }]), list).length, 1);
  assert.equal(st.sessionPrs(ses('2026-01-10', [{ w: 110, r: 8 }]), list).length, 0);
});

test('net progression averages exercises that have an earlier session', () => {
  const prev = { date: '2026-01-01', day: 'A', entries: { a: { name: 'a', sets: [{ w: 100, r: 6 }] }, b: { name: 'b', sets: [{ w: 100, r: 6 }] } } };
  const now = { date: '2026-01-05', day: 'A', entries: { a: { name: 'a', sets: [{ w: 110, r: 6 }] }, b: { name: 'b', sets: [{ w: 100, r: 6 }] }, c: { name: 'c', sets: [{ w: 5, r: 5 }] } } };
  assert.ok(Math.abs(st.netProgression(now, [prev]) - 5) < 1e-9);
  assert.equal(st.netProgression(prev, [prev]), null);
});

test('total volume counts both sides, and compares with the same day type', () => {
  assert.equal(st.totalVolume(ses('2026-01-01', [{ w: 10, rl: 5, rr: 6 }, { w: 100, r: 5, type: 'warmup' }])), 110);
  const list = [ses('2026-01-01', [{ w: 1, r: 1 }]), { date: '2026-01-02', day: 'A', entries: {} }, { ...ses('2026-01-03', [{ w: 1, r: 1 }]), day: 'P' }];
  assert.equal(st.lastSameDay({ date: '2026-01-05', day: 'A' }, list).date, '2026-01-01');
  assert.equal(st.lastSameDay({ date: '2026-01-01', day: 'A' }, list), null);
});

test('workout time is kept only when it means something', () => {
  const at = (h, d = 5) => new Date(2026, 0, d, h).getTime();
  assert.equal(st.workoutSeconds(at(10), at(11), '2026-01-05'), 3600);
  assert.equal(st.workoutSeconds(null, at(11), '2026-01-05'), null);
  assert.equal(st.workoutSeconds(at(10), at(11), '2026-01-04'), null, 'backdated');
  assert.equal(st.workoutSeconds(at(10), at(10, 8), '2026-01-05'), null, 'left open for days');
});

test('last note comes from the last session with the exercise', () => {
  const list = [{ ...ses('2026-01-01', [{ w: 1, r: 1 }]), notes: { a: 'seat 4' } }, { date: '2026-01-02', day: 'P', entries: {} }];
  assert.equal(st.lastNote(list, 'a', '2026-01-05'), 'seat 4');
  assert.equal(st.lastNote(list, 'a', '2026-01-01'), '');
  assert.equal(st.lastNote([...list, ses('2026-01-03', [{ w: 1, r: 1 }])], 'a', '2026-01-05'), '');
});

test('set results line up with the earlier session', () => {
  const prev = ses('2026-01-01', [{ w: 100, r: 8 }, { w: 100, r: 8 }]);
  const now = ses('2026-01-05', [{ w: 50, r: 9, type: 'warmup' }, { w: 100, r: 9 }, { w: 100, r: 7 }, { w: 100, r: 7 }]);
  assert.deepEqual(st.setResults(now, [prev, now], 'a', range), [null, 'up', 'down', null]);
});

test('best weight at each rep count', () => {
  const list = [ses('2026-01-01', [{ w: 200, r: 8, type: 'warmup' }, { w: 100, r: 8 }, { w: 110, r: 5 }]), { date: '2026-01-02', day: 'A', entries: {} }, ses('2026-01-03', [{ w: 100, r: 8 }, { w: 30, rl: 9, rr: 5 }, { w: 105, r: 8 }])];
  assert.deepEqual(st.bestByReps(list, 'a').map(b => [b.reps, b.set.w, b.date]), [[5, 110, '2026-01-01'], [8, 105, '2026-01-03']]);
  assert.deepEqual(st.bestByReps(list, 'none'), []);
});

test('weeks start on Monday', () => {
  assert.equal(st.weekStart('2026-12-21'), '2026-12-21');
  assert.equal(st.weekStart('2026-12-27'), '2026-12-21');
  assert.equal(st.weekStart('2026-12-28'), '2026-12-28');
  assert.equal(st.weekStart('2027-01-01'), '2026-12-28');
});

test('weekly muscle sets: full for primary, half for secondary, no warm-ups', () => {
  const lib = { press: { primary: ['Chest'], secondary: ['Triceps'] }, push: { primary: ['Triceps'], secondary: [] }, none: { primary: [], secondary: [] } };
  const s = (date, entries) => ({ date, day: 'A', entries: Object.fromEntries(Object.entries(entries).map(([k, sets]) => [k, { name: k, sets }])) });
  const x = { w: 1, r: 1 };
  const list = [s('2026-12-20', { press: [x, x] }), s('2026-12-21', { press: [{ ...x, type: 'warmup' }, x, x, { ...x, type: 'failed' }], push: [x] }), s('2026-12-22', {}), s('2026-12-27', { press: [x], none: [x] }), s('2026-12-28', { press: [x] })];
  assert.deepEqual(st.muscleSets(list, lib, '2026-12-21'), { Chest: 4, Triceps: 3 });
  assert.deepEqual(st.muscleSets(list, lib, '2026-12-14'), { Chest: 2, Triceps: 1 });
  assert.deepEqual(st.muscleSets(list, lib, '2026-11-02'), {});
});
