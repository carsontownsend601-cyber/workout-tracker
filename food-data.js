// Food, water and body weight: loading, saving and the changes that several screens share.
import { F, fs, userCol } from './firebase.js';
import { setStatus, clearStatus } from './status.js';
import { showToast } from './toast.js';
import { nutrients } from './nutrition.js';

export const state = {
  settings: null,     // the whole cal/settings document
  days: new Map(),    // date -> entries[]
  water: new Map(),   // date -> oz amounts[]
  weights: {},        // date -> lb
  ready: false        // true once all of the above came from the server
};

const listeners = [];
export const onFood = fn => { listeners.push(fn); }; // runs after every change
function changed() {
  listeners.forEach(fn => fn());
  document.dispatchEvent(new Event('datachange'));
}

export const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- storage ---------- */
let col = null; // users/{uid}/cal
const settingsRef = () => F.doc(col, 'settings');
const weightsRef = () => F.doc(col, 'weights');
const dayRef = date => F.doc(col, 'day-' + date);

const queues = {};
// Writes to one document run in order. Every write replaces the whole document, so none may start before the load.
function writeDoc(ref, data) {
  if (!state.ready) throw new Error('Tried to save before your data loaded.');
  const prev = queues[ref.path] || Promise.resolve();
  queues[ref.path] = prev.then(() => F.setDoc(ref, data))
    .then(() => clearStatus(ref.path), e => setStatus(ref.path, 'Could not save: ' + e.message));
}

// The loaded settings, or null until they arrive.
export const getSettings = () => state.ready ? state.settings : null;
export function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  writeDoc(settingsRef(), state.settings);
  changed();
}
export function saveWeights(entries) {
  state.weights = entries;
  writeDoc(weightsRef(), { entries });
  changed();
}
function saveDay(date) {
  writeDoc(dayRef(date), { date, entries: entriesOn(date), water: state.water.get(date) || [] });
  changed();
}
export const entriesOn = date => state.days.get(date) || [];
function saveEntries(date, entries) { state.days.set(date, entries); saveDay(date); }
export function saveWater(date, water) { state.water.set(date, water); saveDay(date); }

// Put an item back at its old position in a list.
const insertAt = (list, i, item) => [...list.slice(0, i), item, ...list.slice(i)];

/* ---------- log entries ---------- */
// items: [{ name, nutrients, qty, meal, servingG? }]
export function addEntries(date, items, message) {
  const added = items.map(i => ({ id: uid(), name: i.name, ...nutrients(i), qty: i.qty, meal: i.meal, ...(i.servingG && { servingG: i.servingG }) }));
  const ids = new Set(added.map(e => e.id));
  saveEntries(date, [...entriesOn(date), ...added]);
  showToast(message, () => saveEntries(date, entriesOn(date).filter(e => !ids.has(e.id))));
}
export function removeEntry(date, id) {
  const list = entriesOn(date), i = list.findIndex(e => e.id === id);
  saveEntries(date, list.filter(e => e.id !== id));
  showToast(`Deleted "${list[i].name}" from the log`, () => saveEntries(date, insertAt(entriesOn(date), i, list[i])));
}

/* ---------- My foods and My meals ---------- */
// Both lists live in the settings document. `list` is 'foods' or 'meals'.
export function saveItem(list, item) {
  const saved = state.settings[list].some(x => x.id === item.id) ? state.settings[list].map(x => x.id === item.id ? item : x) : [...state.settings[list], item];
  saveSettings({ [list]: saved });
}
export function removeItem(list, id) {
  const items = state.settings[list], i = items.findIndex(x => x.id === id);
  saveSettings({ [list]: items.filter(x => x.id !== id) });
  showToast(`Deleted "${items[i].name}" from My ${list}`, () => saveSettings({ [list]: insertAt(state.settings[list], i, items[i]) }));
}
export const savedFoodNamed = name => state.settings.foods.find(f => f.name.toLowerCase() === name.toLowerCase());
// Saves a food to My foods. A name is only used once, so the same name replaces the old numbers. Returns the saved food.
export function saveFood({ name, cat, servingG, barcode, ...rest }) {
  const old = savedFoodNamed(name);
  const food = { ...old, id: old?.id ?? uid(), name, ...nutrients(rest), cat, ...(servingG && { servingG }), ...(barcode && { barcode }) };
  if (!servingG) delete food.servingG; // the new numbers are for a serving of unknown weight
  saveItem('foods', food);
  return food;
}

/* ---------- startup ---------- */
// Loads a backup from the Claude version of the tracker.
export async function importBackup(file) {
  const o = JSON.parse(await file.text());
  if (o.kind !== 'calorie-backup') throw new Error('That file is not a calorie tracker backup.');
  const batch = F.writeBatch(fs);
  batch.set(settingsRef(), o.settings);
  batch.set(weightsRef(), o.weights);
  for (const [id, d] of Object.entries(o.days)) batch.set(F.doc(col, id), d);
  await batch.commit();
}

async function start() {
  col = await userCol('cal');
  const waiting = new Set(['settings', 'weights', 'days']);
  setStatus('cal-load', 'Loading your food log…', 'info');
  const timer = setTimeout(() => setStatus('cal-load', "Your food log can't be reached yet. Check your connection."), 10000);
  // Ready only when all three have come from the server, because every save replaces a whole document.
  function loaded(part, snap) {
    if (!snap.metadata.fromCache && waiting.delete(part) && !waiting.size) {
      clearTimeout(timer);
      clearStatus('cal-load');
      state.ready = true;
    }
    changed();
  }
  function onError(e) {
    clearTimeout(timer);
    setStatus('cal-load', 'Could not load your food log: ' + e.message);
  }
  F.onSnapshot(settingsRef(), snap => {
    // Keep every stored field, so saving the document never drops one this code doesn't know.
    state.settings = { targets: null, profile: null, macroOverrides: {}, foods: [], meals: [], waterGoal: null, ...snap.data() };
    loaded('settings', snap);
  }, onError);
  F.onSnapshot(weightsRef(), snap => {
    state.weights = { ...snap.data()?.entries };
    loaded('weights', snap);
  }, onError);
  F.onSnapshot(F.query(col, F.orderBy('date', 'desc'), F.limit(400)), snap => {
    const docs = snap.docs.map(doc => doc.data()).filter(d => d.date);
    state.days = new Map(docs.map(d => [d.date, d.entries || []]));
    state.water = new Map(docs.map(d => [d.date, d.water || []]));
    loaded('days', snap);
  }, onError);
}
start();
