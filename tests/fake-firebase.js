// In-memory stand-in for firebase.js, served by tests/ui.mjs. All data here is made up.
// It lives in sessionStorage so a page reload keeps it. window.fakeDb lets a test read it or make saves fail.
import { dateKey, shiftKey } from '/stats.js';

const KEY = 'fake-firestore', ago = n => shiftKey(dateKey(new Date()), -n);

function sample() {
  const db = {};
  const plan = {
    A: [
      { id: 'leg-press', name: 'Leg press', sets: 2, reps: '6-8', start: 200, inc: 20 },
      { id: 'smith-incline', name: 'Smith incline press', sets: 2, reps: '6-8', start: 100, inc: 5 },
      { id: 'sa-lat-raise', name: 'SA cable lat raises', sets: 2, reps: '10-12', start: 20, inc: 2.5, uni: true }
    ],
    P: [
      { id: 'lat-pulldown', name: 'Lat pulldown', sets: 2, reps: '6-8', start: 120, inc: 10 },
      { id: 'sldl', name: 'SLDL', sets: 2, reps: '6-8', start: 150, inc: 10 }
    ]
  };
  db['docs/plan'] = plan;
  for (let i = 0; i < 16; i++) {
    const day = i % 2 ? 'A' : 'P', date = ago(1 + (15 - i) * 3), entries = {}, step = Math.floor(i / 4);
    for (const ex of plan[day]) {
      const w = ex.start + step * ex.inc, r = 6 + (i % 3);
      entries[ex.id] = { name: ex.name, sets: ex.uni ? [{ w, rl: r + 4, rr: r + 3 }, { w, rl: r + 3, rr: r + 3 }] : [{ w, r }, { w, r: r - 1 }] };
    }
    if (i === 3) entries['old-lift'] = { name: 'Retired lift', sets: [{ w: 50, r: 10 }] };
    db[`docs/s-${date}-t${i}`] = { date, day, entries };
  }
  db[`docs/s-${ago(2)}-empty`] = { date: ago(2), day: 'A', entries: {} };
  const food = (name, cal, p, c, f, extra) => ({ id: name.toLowerCase().replace(/\W/g, ''), name, cal, p, c, f, fib: null, sug: null, na: null, sat: null, k: null, chol: null, ...extra });
  const foods = [food('Greek yogurt', 120, 20, 8, 0, { cat: 'Breakfast' }), food('Chicken burrito bowl with extra rice', 780, 52, 90, 22, { cat: 'Lunch', na: 1200 }), food('Protein shake', 160, 30, 5, 2)];
  db['cal/settings'] = {
    targets: { cal: 2800, p: 180, c: 350, f: 75, fib: 38, sug: 50, na: 2300, sat: 31, k: 3400, chol: 300 },
    profile: { weight: 180, age: 22, heightIn: 71, sex: 'male', activity: 1.55, offset: 250 },
    macroOverrides: {}, foods, waterGoal: 128, futureField: 'keep me',
    meals: [{ id: 'm1', name: 'Post-lift plate', cat: 'Dinner', items: [{ ...foods[1], qty: 1 }, { ...foods[2], qty: 2 }] }]
  };
  for (let i = 0; i < 9; i++) if (i !== 4) {
    db[`cal/day-${ago(i)}`] = { date: ago(i), entries: [{ ...foods[0], id: `a${i}`, qty: 1, meal: 'Breakfast' }, { ...foods[1], id: `b${i}`, qty: 1 + i % 3, meal: 'Lunch' }], water: [16, 32] };
  }
  const entries = {};
  for (let i = 0; i < 40; i += 2) entries[ago(i)] = Math.round((182 - i * 0.05 + (i % 3) * 0.4) * 10) / 10;
  db['cal/weights'] = { entries };
  return db;
}

const db = JSON.parse(sessionStorage.getItem(KEY)) || sample();
if (sessionStorage.getItem('fake-bad-plan')) db['docs/plan'] = { A: 'broken' };
const silent = sessionStorage.getItem('fake-silent'); // the document that never arrives
const listeners = [];
const copy = v => JSON.parse(JSON.stringify(v));
window.fakeDb = { data: db, failSaves: false };

function checkFields(v, path) {
  if (v === undefined) throw new Error(`Unsupported field value: undefined (${path})`);
  if (v && typeof v === 'object') for (const k in v) checkFields(v[k], `${path}.${k}`);
}
const isMap = v => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(a, b) {
  if (!isMap(a) || !isMap(b)) return b;
  const out = { ...a };
  for (const k in b) out[k] = deepMerge(a[k], b[k]);
  return out;
}
async function write(change) {
  await new Promise(r => setTimeout(r, 20));
  if (window.fakeDb.failSaves) throw new Error('fake save failure');
  change();
  sessionStorage.setItem(KEY, JSON.stringify(db));
  listeners.forEach(l => l());
}
const docSnap = path => ({ id: path.split('/').pop(), exists: () => path in db, data: () => path in db ? copy(db[path]) : undefined, metadata: { fromCache: false } });
function colSnap(name) {
  const docs = Object.keys(db).filter(p => p.startsWith(name + '/')).map(docSnap);
  return { docs, forEach: fn => docs.forEach(fn), metadata: { fromCache: false } };
}
const byDate = snap => ({ ...snap, docs: snap.docs.filter(d => d.data().date).sort((a, b) => a.data().date < b.data().date ? 1 : -1) });

export const fs = {};
export const F = {
  doc: (col, id) => ({ path: `${col.name}/${id}` }),
  setDoc: async (ref, data, { merge } = {}) => { checkFields(data, ref.path); const saved = copy(data); return write(() => { db[ref.path] = merge ? deepMerge(db[ref.path], saved) : saved; }); },
  deleteDoc: ref => write(() => { delete db[ref.path]; }),
  getDocsFromServer: async col => colSnap(col.name),
  orderBy: () => null, limit: () => null,
  query: col => ({ query: col.name }),
  onSnapshot(target, next) {
    if (silent && target.path === silent) return;
    const send = () => next(target.query ? byDate(colSnap(target.query)) : docSnap(target.path));
    listeners.push(send);
    setTimeout(send, 30);
  }
};
export const session = Promise.resolve({ uid: 'test', email: 'test@example.com' }).then(u => {
  document.getElementById('account').textContent = u.email;
  document.getElementById('signout').hidden = false;
  return u;
});
export const userCol = async name => { await session; return { name }; };
