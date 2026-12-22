import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLibrary, entryFromPlan, findExercises, MUSCLES } from '../library.js';

const plan = { A: [{ id: 'leg-press', name: 'Leg press', sets: 2, reps: '8-10', start: 1, inc: 20 }], P: [{ id: 'x-1', name: 'My row', sets: 1, reps: '6-8', start: '', inc: 5, uni: true }] };
const sessions = [
  { date: '2026-01-01', day: 'A', entries: { old: { name: 'Old lift', sets: [{ w: 5, rl: 5, rr: 5 }] }, 'leg-press': { name: 'LP', sets: [{ w: 5, r: 5 }] } } },
  { date: '2026-01-02', day: 'A', entries: {} }
];

test('library holds plan and retired exercises', () => {
  const lib = buildLibrary(plan, sessions);
  assert.deepEqual(lib['leg-press'], { name: 'Leg press', uni: false, reps: '8-10', inc: 20, primary: ['Quads'], secondary: ['Glutes'] });
  assert.deepEqual(lib.old, { name: 'Old lift', uni: true, reps: '6-8', inc: 5, primary: [], secondary: [] });
  assert.deepEqual(lib['x-1'].primary, [], 'muscles are never guessed');
});

test('starting muscles are all known muscles', () => {
  const ids = ['leg-press', 'leg-extensions', 'smith-incline', 'chest-fly', 'shoulder-press', 'sa-lat-raise', 'sa-tricep-ext', 'ab-crunch', 'lat-pulldown', 'recline-curls', 'reverse-curls', 'close-grip-rows', 'sldl', 'hamstring-curl', 'calf-raises', 'adductors', 'abductors'];
  for (const id of ids) {
    const e = entryFromPlan({ id, name: id, reps: '6-8', inc: 5 });
    assert.ok(e.primary.length, id);
    for (const m of [...e.primary, ...e.secondary]) assert.ok(MUSCLES.includes(m), m);
  }
});

test('a plan change keeps chosen muscles', () => {
  assert.deepEqual(entryFromPlan({ id: 'a', name: 'New name', reps: '5', inc: 1 }, { primary: ['Abs'], secondary: [] }).primary, ['Abs']);
});

test('swap search puts the same primary muscle first and leaves out today', () => {
  const e = (name, primary) => ({ name, primary, secondary: [] });
  const lib = { a: e('Bench', ['Chest']), b: e('Curl', ['Biceps']), c: e('Fly', ['Chest']), d: e('Dip', ['Chest']) };
  const r = findExercises(lib, { query: '', exclude: ['a'], primary: ['Chest'] });
  assert.deepEqual([r.same.map(x => x[0]), r.other.map(x => x[0])], [['d', 'c'], ['b']]);
  assert.equal(findExercises(lib, { query: 'cur', exclude: [], primary: ['Chest'] }).other.length, 1);
});
