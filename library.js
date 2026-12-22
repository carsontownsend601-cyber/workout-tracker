// The exercise library: every exercise ever used, with its muscles. Pure functions only.
import { isUni } from './stats.js';

const START_MUSCLES = {
  'leg-press': [['Quads'], ['Glutes']],
  'leg-extensions': [['Quads'], []],
  'smith-incline': [['Chest'], ['Front delts', 'Triceps']],
  'chest-fly': [['Chest'], ['Front delts']],
  'shoulder-press': [['Front delts'], ['Side delts', 'Triceps']],
  'sa-lat-raise': [['Side delts'], []],
  'sa-tricep-ext': [['Triceps'], []],
  'ab-crunch': [['Abs'], []],
  'lat-pulldown': [['Lats'], ['Upper back', 'Biceps']],
  'recline-curls': [['Biceps'], []],
  'reverse-curls': [['Forearms'], ['Biceps']],
  'close-grip-rows': [['Upper back'], ['Lats', 'Biceps']],
  'sldl': [['Hamstrings'], ['Glutes', 'Lower back']],
  'hamstring-curl': [['Hamstrings'], []],
  'calf-raises': [['Calves'], []],
  'adductors': [['Adductors'], []],
  'abductors': [['Glutes'], []]
};
export const MUSCLES = ['Chest', 'Front delts', 'Side delts', 'Triceps', 'Biceps', 'Forearms', 'Lats', 'Upper back', 'Lower back', 'Abs', 'Quads', 'Hamstrings', 'Glutes', 'Adductors', 'Calves'];
export const DEFAULT_REPS = '6-8', DEFAULT_INC = 5;

const muscles = id => { const [primary, secondary] = START_MUSCLES[id] || [[], []]; return { primary: [...primary], secondary: [...secondary] }; };

// A plan exercise's library entry. Muscles already chosen are kept.
export const entryFromPlan = (ex, old) => ({
  name: ex.name.trim() || 'Untitled', uni: !!ex.uni, reps: ex.reps, inc: ex.inc,
  primary: old ? old.primary : muscles(ex.id).primary, secondary: old ? old.secondary : muscles(ex.id).secondary
});

// First library, from past sessions (sorted oldest first) and then the plan, which knows more.
export function buildLibrary(plan, sessions) {
  const lib = {};
  for (const s of sessions) for (const [id, { name, sets }] of Object.entries(s.entries)) {
    lib[id] = { name, uni: sets.some(isUni), reps: DEFAULT_REPS, inc: DEFAULT_INC, ...muscles(id) };
  }
  for (const ex of [...plan.A, ...plan.P]) lib[ex.id] = entryFromPlan(ex);
  return lib;
}

// Search results for swapping: { same, other }, each [id, entry] by name. `same` shares a primary muscle.
export function findExercises(lib, { query, exclude, primary }) {
  const q = query.trim().toLowerCase();
  const list = Object.entries(lib).filter(([id, e]) => !exclude.includes(id) && e.name.toLowerCase().includes(q))
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const shares = ([, e]) => e.primary.some(m => primary.includes(m));
  return { same: list.filter(shares), other: list.filter(x => !shares(x)) };
}
