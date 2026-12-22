// Plan, sessions and exercise library: loading, saving and small text helpers shared by the lift pages.
import { F, userCol } from './firebase.js';
import { setStatus, clearStatus } from './status.js';
import { dateKey, isUni, repRange } from './stats.js';
import { buildLibrary, entryFromPlan, DEFAULT_INC } from './library.js';

export const DAY = { A: 'Anterior', P: 'Posterior' };
const SEED = {
  A: [['leg-press','Leg press',2,445,20],['leg-extensions','Leg extensions',2,250,10],['smith-incline','Smith incline press',2,110,5],['chest-fly','Chest fly',2,140,10],['shoulder-press','Shoulder press',2,110,5],['sa-lat-raise','SA cable lat raises',2,32.5,2.5],['sa-tricep-ext','SA tricep extension',2,32.5,2.5],['ab-crunch','Ab crunches',2,135,10]],
  P: [['lat-pulldown','Lat pulldown',2,180,10],['recline-curls','Recline curls',2,25,5],['reverse-curls','Reverse curls',1,32.5,2.5],['close-grip-rows','Close-grip rows',2,170,10],['sldl','SLDL',2,200,10],['hamstring-curl','Hamstring curl',2,130,10],['calf-raises','Calf raises',2,250,20],['adductors','Adductors',1,150,10],['abductors','Abductors',1,150,10]]
};
export const data = { ready: false, plan: null, sessions: [], library: {} };
let col, queue = Promise.resolve(), planTimer = null;

/* ---------- helpers ---------- */
export function today() { return dateKey(new Date()); }
export function sd(s) { const [y, m, d] = s.split('-').map(Number); const o = { month: 'short', day: 'numeric' }; if (y !== new Date().getFullYear()) o.year = 'numeric'; return new Date(y, m - 1, d).toLocaleDateString('en-US', o); }
export const fmt = n => String(Math.round(n * 100) / 100);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nameOf = ex => ex.name.trim() || 'Untitled';
export const setText = s => (s.type === 'warmup' ? 'W ' : '') + fmt(s.w) + '×' + (isUni(s) ? s.rl + 'L/' + s.rr + 'R' : s.r)
  + (s.type === 'failed' ? ' F' : '') + (s.rir != null ? ` (${fmt(s.rir)} RIR)` : '');
export const setsText = sets => sets.map(setText).join(', ');
export const exHref = id => `#progress/exercise/${encodeURIComponent(id)}`;
export const exLink = (id, name) => `<a class="exlink" href="${exHref(id)}">${esc(name)}</a>`;
const clone = o => JSON.parse(JSON.stringify(o));
const cmp = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1;
function seedPlan() {
  const mk = r => ({ id: r[0], name: r[1], sets: r[2], reps: '6-8', start: r[3], inc: r[4] });
  return { A: SEED.A.map(mk), P: SEED.P.map(mk) };
}
function seedInc(id) { const r = [...SEED.A, ...SEED.P].find(x => x[0] === id); return r ? r[4] : DEFAULT_INC; }

export function findEx(id) { return [...data.plan.A, ...data.plan.P].find(e => e.id === id); }
// Name, sides, target reps and jump for any exercise: from the plan when it is there, else the library.
export function exInfo(id) { return findEx(id) || data.library[id]; }
export function rangeOf(id) { return repRange(exInfo(id).reps); }

/* ---------- this device ---------- */
export function saveLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); clearStatus('local'); }
  catch (e) { setStatus('local', 'Could not keep your workout on this device: ' + e.message); }
}
export const readLocal = key => JSON.parse(localStorage.getItem(key));

/* ---------- Firestore ---------- */
// Writes run one at a time. An error stays on screen until that same thing saves.
function enqueue(name, fn) {
  const job = queue.then(fn);
  queue = job.then(() => clearStatus(name), e => setStatus(name, 'Could not save: ' + e.message));
  return job;
}
const shown = () => {}; // enqueue has already put the error on screen

const writeSession = s => { const { id, ...rest } = clone(s); return F.setDoc(F.doc(col, id), rest); };
// Resolves once Firestore has the session. A failed save changes nothing here, so it can be tried again.
export async function addSession(s) {
  await enqueue('session', () => writeSession(s));
  data.sessions = [...data.sessions, s].sort(cmp);
}
export async function replaceSession(s) {
  await enqueue(s.id, () => writeSession(s));
  data.sessions = data.sessions.map(x => x.id === s.id ? s : x).sort(cmp);
}
export async function deleteSession(id) {
  await enqueue(id, () => F.deleteDoc(F.doc(col, id)));
  data.sessions = data.sessions.filter(x => x.id !== id);
}

// Adds or updates only the given entries, so other exercises in the document are never touched.
export function saveLibraryEntries(entries) {
  Object.assign(data.library, entries);
  const snapshot = clone(entries);
  enqueue('library', () => F.setDoc(F.doc(col, 'library'), { exercises: snapshot }, { merge: true })).catch(shown);
}
function syncLibrary() {
  const changed = {};
  for (const ex of [...data.plan.A, ...data.plan.P]) {
    const old = data.library[ex.id], next = entryFromPlan(ex, old);
    if (!old || ['name', 'uni', 'reps', 'inc'].some(k => old[k] !== next[k])) changed[ex.id] = next;
  }
  if (Object.keys(changed).length) saveLibraryEntries(changed);
}

export function schedulePlanSave() {
  clearTimeout(planTimer);
  planTimer = setTimeout(flushPlan, 500);
}
export function flushPlan() {
  if (planTimer === null) return;
  clearTimeout(planTimer); planTimer = null;
  const snapshot = clone(data.plan);
  enqueue('plan', () => F.setDoc(F.doc(col, 'plan'), snapshot)).catch(shown);
  syncLibrary();
}
window.addEventListener('pagehide', flushPlan);

/* ---------- load ---------- */
async function load() {
  col = await userCol('docs');
  const docs = Object.fromEntries((await F.getDocsFromServer(col)).docs.map(d => [d.id, d.data()]));
  if (docs.plan && !(Array.isArray(docs.plan.A) && Array.isArray(docs.plan.P))) throw new Error('your exercise plan has an unexpected shape.');
  data.plan = docs.plan || seedPlan();
  [...data.plan.A, ...data.plan.P].forEach(ex => { if (ex.inc == null) ex.inc = seedInc(ex.id); });
  data.sessions = Object.entries(docs).filter(([id]) => id.startsWith('s-')).map(([id, s]) => ({ id, ...s })).sort(cmp);
  data.library = docs.library ? docs.library.exercises : {};
  // Builds the library the first time, and later adds any exercise it is missing.
  const missing = Object.entries(buildLibrary(data.plan, data.sessions)).filter(([id]) => !data.library[id]);
  if (missing.length) saveLibraryEntries(Object.fromEntries(missing));
  data.ready = true;
}
// Runs a page's setup once the data is here.
const loading = load();
export function onLoaded(fn) {
  loading.then(fn).catch(e => setStatus('lift-load', 'Could not load your lifts: ' + e.message));
}
