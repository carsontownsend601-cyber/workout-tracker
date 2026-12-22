// The Log page: today's workout, its review step, and editing a past session with the same set rows.
import { data, DAY, addSession, replaceSession, saveLibraryEntries, exInfo, findEx, rangeOf, nameOf, onLoaded, saveLocal, readLocal, today, sd, fmt, esc, setText, setsText } from './lift-data.js';
import { compareSession, compareSet, daysSinceRest, isUni, lastEntry, lastNote, lastSameDay, moveUp, netProgression, prFlags, sessionPrs, setsBefore, totalVolume, workingSets, workoutSeconds } from './stats.js';
import { pickExercise } from './picker.js';
import { startRest, stopRest, keepAwake } from './rest.js';
import { getSettings } from './calories.js';
import { DEFAULT_REST_SEC } from './settings.js';

const DRAFT_KEY = 'liftlog.draft';
const el = document.getElementById('workout');
// workouts holds unsaved workouts by day type: { startedAt, items: [{ id, sets, note, entry? }] }. Set values are typed text.
// edit is a past session being changed, in the same shape plus the original session.
const T = { page: 'log', day: 'A', date: today(), workouts: {}, review: null, edit: null, saving: false, msg: '', confirmDiscard: false };

/* ---------- workout data ---------- */
const infoOf = item => item.uni === undefined ? exInfo(item.id) : { ...exInfo(item.id), uni: item.uni, name: item.name };
const dateOf = () => T.page === 'edit' ? T.edit.date : T.date;

function prefill(info, prev, i) {
  if (!prev) return info.start ? fmt(info.start) : '';
  const up = moveUp(info, prev.sets), sets = workingSets(prev.sets);
  return fmt(up ? up.to : (sets[i] || sets[sets.length - 1]).w);
}
function newItem(id, count) {
  const info = exInfo(id), prev = lastEntry(data.sessions, id, T.date);
  return { id, note: '', sets: Array.from({ length: count }, (_, i) => ({ w: prefill(info, prev, i) })) };
}
const freshWorkout = day => ({ startedAt: null, items: data.plan[day].map(ex => newItem(ex.id, ex.sets)) });
// Until something is typed, the page shows a fresh copy of the plan. The first change turns it into a stored workout.
const shown = () => T.page === 'edit' ? T.edit : T.workouts[T.day] || freshWorkout(T.day);
function change(fn) {
  if (T.page !== 'edit') T.workouts[T.day] ||= freshWorkout(T.day);
  const w = shown();
  fn(w);
  if (T.page !== 'edit') saveDraft();
}
function saveDraft() { saveLocal(DRAFT_KEY, { day: T.day, date: T.date, workouts: T.workouts }); }
const hasWorkout = () => Object.keys(T.workouts).length > 0;

function restoreDraft() {
  const d = readLocal(DRAFT_KEY);
  if (!d) return;
  if (d.draft) { d.workouts = fromOldDraft(d); }
  if (!Object.keys(d.workouts).length) return;
  T.day = d.day; T.date = d.date; T.workouts = d.workouts;
  // An exercise made during the workout travels with the draft, in case its library save never landed.
  const lost = Object.values(T.workouts).flatMap(w => w.items).filter(x => x.entry && !data.library[x.id]);
  if (lost.length) saveLibraryEntries(Object.fromEntries(lost.map(x => [x.id, x.entry])));
}
// Drafts from before swaps: { draft: { [exId]: sets } }, all for exercises in the plan.
function fromOldDraft({ date, draft }) {
  T.date = date;
  const out = {};
  for (const day of ['A', 'P']) if (data.plan[day].some(ex => draft[ex.id])) {
    out[day] = freshWorkout(day);
    for (const item of out[day].items) (draft[item.id] || []).forEach((set, i) => { item.sets[i] = { ...item.sets[i], ...set }; });
  }
  return out;
}

/* ---------- typed text to a stored set ---------- */
const TYPES = [undefined, 'warmup', 'failed'];
// Null until the set has a weight and reps.
function readSet(x, uni) {
  const w = parseFloat(x.w), int = v => parseInt(v, 10) || 0;
  if (!(w >= 0)) return null;
  const out = uni ? { w, rl: int(x.rl), rr: int(x.rr) } : { w, r: int(x.r) };
  if (!(uni ? out.rl || out.rr : out.r > 0)) return null;
  const rir = parseFloat(x.rir);
  if (rir >= 0) out.rir = rir;
  if (x.type) out.type = x.type;
  return out;
}
const hasReps = (x, uni) => uni ? +x.rl > 0 || +x.rr > 0 : +x.r > 0;
const typedSet = s => ({ ...s, w: fmt(s.w), ...(isUni(s) ? { rl: String(s.rl), rr: String(s.rr) } : { r: String(s.r) }), rir: s.rir == null ? '' : String(s.rir) });

// { entries, notes, count }, or throws with a message about a set that cannot be saved.
function collect(items) {
  const entries = {}, notes = {};
  let count = 0;
  for (const item of items) {
    const info = infoOf(item);
    const bad = item.sets.findIndex(x => hasReps(x, info.uni) && !readSet(x, info.uni));
    if (bad >= 0) throw new Error(`Enter a weight for ${nameOf(info)}, set ${bad + 1}.`);
    const sets = item.sets.map(x => readSet(x, info.uni)).filter(Boolean);
    if (sets.length) { entries[item.id] = { name: nameOf(info), sets }; count += sets.length; }
    if (item.note.trim()) notes[item.id] = item.note.trim();
  }
  if (!count) throw new Error('Enter weight and reps for at least one set.');
  return { entries, notes, count };
}

/* ---------- set rows ---------- */
const ARROWS = { up: '▲ Up', match: '= Match', down: '▼ Down' };
function prText({ e1rm, weight }) { return e1rm && weight ? 'Best 1RM and weight' : e1rm ? 'Best est. 1RM' : 'Heaviest for these reps'; }

// For each row: its number, last session's matching set, the comparison and any PR.
function rowMarks(item) {
  const info = infoOf(item), date = dateOf(), prev = lastEntry(data.sessions, item.id, date);
  const before = prev ? workingSets(prev.sets) : [], sets = item.sets.map(x => readSet(x, info.uni));
  const prs = prFlags(sets, setsBefore(data.sessions, item.id, date));
  let n = 0;
  return item.sets.map((x, i) => {
    if (x.type === 'warmup') return { label: 'W' };
    const last = before[n++];
    return { label: x.type === 'failed' ? 'F' : String(n), last, result: sets[i] && compareSet(sets[i], last, rangeOf(item.id)), pr: prs[i] };
  });
}
function markHtml({ last, result, pr }) {
  return `<span>${last ? 'Last ' + setText(last) : ''}</span>${pr ? `<span class="pr" title="${prText(pr)}">PR</span>` : ''}${result ? `<span class="${result}">${ARROWS[result]}</span>` : ''}`;
}
function refreshMarks(item) {
  const rows = el.querySelectorAll(`.ex[data-id="${item.id}"] .set[data-i]`);
  rowMarks(item).forEach((m, i) => { rows[i].dataset.result = m.result || ''; rows[i].querySelector('.mark').innerHTML = markHtml(m); });
}

function setRow(x, i, m, info) {
  const last = m.last || {}, name = esc(nameOf(info));
  const box = (k, ph, label, mode) => `<input inputmode="${mode}" autocomplete="off" data-k="${k}" value="${esc(x[k] ?? '')}" placeholder="${ph ?? ''}" aria-label="${name} set ${i + 1} ${label}">`;
  const reps = info.uni ? box('rl', last.rl, 'left reps', 'numeric') + box('rr', last.rr, 'right reps', 'numeric') : box('r', last.r, 'reps', 'numeric');
  const type = { W: 'warm-up', F: 'failed' }[m.label] || 'working';
  return `<div class="set${info.uni ? ' uni' : ''}" data-i="${i}" data-result="${m.result || ''}">
    <button class="num" data-act="type" aria-label="Set ${i + 1}, ${type}. Tap to change">${m.label}</button>
    ${box('w', '', 'weight in pounds', 'decimal')}${reps}${box('rir', '', 'reps in reserve', 'decimal')}
    ${T.page === 'edit' ? '' : `<button class="check" data-act="check" aria-pressed="${!!x.done}" aria-label="Check off set ${i + 1}">✓</button>`}
    <p class="mark">${markHtml(m)}</p></div>`;
}

function card(item, index, items) {
  const info = infoOf(item), date = dateOf(), editing = T.page === 'edit';
  const prev = lastEntry(data.sessions, item.id, date), up = !editing && prev && moveUp(info, prev.sets);
  const note = lastNote(data.sessions, item.id, date), marks = rowMarks(item);
  const head = ['', 'Weight', ...(info.uni ? ['Left', 'Right'] : ['Reps']), 'RIR', ''].map(t => `<span>${t}</span>`).join('');
  return `<section class="ex" data-id="${esc(item.id)}">
    <div class="ex-head"><h2>${esc(nameOf(info))}</h2>${editing ? '' : `<span class="ex-tools">
      <button data-act="swap">Swap</button>
      <button data-act="up" aria-label="Move ${esc(nameOf(info))} up"${index ? '' : ' disabled'}>↑</button>
      <button data-act="down" aria-label="Move ${esc(nameOf(info))} down"${index < items.length - 1 ? '' : ' disabled'}>↓</button></span>`}</div>
    <p class="sub">${esc(info.reps)} reps${prev ? `. Last on ${sd(prev.date)}` : ''}</p>
    ${up ? `<p class="tip">You hit ${up.top} reps on every set at ${fmt(up.from)} lb. Move up to <b>${fmt(up.to)} lb</b> (+${fmt(info.inc)}).</p>` : ''}
    <div class="set sethead${info.uni ? ' uni' : ''}" aria-hidden="true">${head}</div>
    ${item.sets.map((x, i) => setRow(x, i, marks[i], info)).join('')}
    <div class="acts"><button class="link" data-act="addset">Add set</button><button class="link" data-act="delset"${item.sets.length > 1 ? '' : ' disabled'}>Remove last set</button></div>
    ${note ? `<p class="lastnote">Last time: ${esc(note)}</p>` : ''}
    <input class="text note-in" data-note value="${esc(item.note)}" placeholder="Add a note" maxlength="200" aria-label="Note for ${esc(nameOf(info))}">
  </section>`;
}

/* ---------- pages ---------- */
const message = () => T.msg ? `<p class="msg" role="status">${esc(T.msg)}</p>` : '';
const dateField = date => `<label><span class="small muted">Date</span><input type="date" id="date" value="${date}"></label>`;

function logPage() {
  const last = data.sessions[data.sessions.length - 1], { items } = shown(), day = DAY[T.day].toLowerCase();
  return `<div class="seg" role="group" aria-label="Training day">${['A', 'P'].map(d => `<button data-act="day" data-v="${d}" aria-pressed="${T.day === d}">${DAY[d]}</button>`).join('')}</div>
    <div class="meta"><span class="muted small">${last ? `Last session: ${DAY[last.day]}, ${sd(last.date)}.` : 'No sessions yet. Weights start from your plan.'}</span>${dateField(T.date)}</div>
    ${items.map(card).join('') || '<p class="muted pad">No exercises for this day. Add some under Exercises.</p>'}
    <div class="acts"><button class="link" data-act="addex">Add an exercise for today</button>
      ${T.workouts[T.day] ? `<button class="link${T.confirmDiscard ? ' danger' : ''}" data-act="discard">${T.confirmDiscard ? `Discard this ${day} workout?` : 'Discard workout'}</button>` : ''}</div>
    ${message()}
    <button class="primary finish" data-act="finish">Finish ${day} workout</button>`;
}

const clock = sec => { const h = Math.floor(sec / 3600), m = Math.round(sec % 3600 / 60); return h ? `${h}h ${m}m` : `${m} min`; };
const stat = (name, value, sub) => `<div><span>${name}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
function changeText(pct) {
  const n = Math.round(pct * 10) / 10;
  return n > 0 ? `<i class="up">▲ ${n}%</i>` : n < 0 ? `<i class="down">▼ ${-n}%</i>` : '<i>= 0%</i>';
}

function reviewPage() {
  const { session: s, count } = T.review;
  const { up, match, down } = compareSession(s, data.sessions, rangeOf);
  const net = netProgression(s, data.sessions), same = lastSameDay(s, data.sessions), prs = sessionPrs(s, data.sessions);
  const vol = totalVolume(s), before = same && totalVolume(same);
  const { items } = T.workouts[s.day], skipped = items.filter(x => !s.entries[x.id]).map(x => esc(nameOf(infoOf(x))));
  return `<h2 class="sec" style="margin-top:0">Review ${DAY[s.day].toLowerCase()} workout</h2>
    <p class="muted small" style="margin:4px 0 0">${sd(s.date)}, ${count} ${count === 1 ? 'set' : 'sets'}</p>
    <div class="result"><span${up ? ' class="up"' : ''}>▲ <b>${up}</b> up</span><span>= <b>${match}</b> matched</span><span${down ? ' class="down"' : ''}>▼ <b>${down}</b> down</span></div>
    <div class="stats">
      ${stat('Net progression', net === null ? '-' : changeText(net), net === null ? 'Nothing earlier to compare' : 'Average change in est. 1RM')}
      ${stat('Volume', `${Math.round(vol).toLocaleString('en-US')} lb`, before ? `${changeText((vol - before) / before * 100)} vs ${sd(same.date)}` : 'First of this day type')}
      ${stat('PRs', prs.length ? `<i class="pr-num">${prs.length}</i>` : '0')}
      ${s.durationSec == null ? '' : stat('Time', clock(s.durationSec))}
    </div>
    ${prs.length ? `<h2 class="sec">New PRs</h2><ul class="hist">${prs.map(p => `<li><span><span class="what">${esc(p.name)}</span><br><span class="muted">${setText(p.set)}. ${prText(p.flags)}</span></span><span class="pr">PR</span></li>`).join('')}</ul>` : ''}
    <h2 class="sec">Sets</h2>
    <ul class="hist">${items.filter(x => s.entries[x.id]).map(x => `<li><span><span class="what">${esc(s.entries[x.id].name)}</span><br><span class="muted">${setsText(s.entries[x.id].sets)}</span></span></li>`).join('')}</ul>
    ${skipped.length ? `<p class="muted small">Skipped: ${skipped.join(', ')}.</p>` : ''}
    <div class="savebar"><button class="primary" data-act="confirm"${T.saving ? ' disabled' : ''}>${T.saving ? 'Saving…' : 'Confirm save'}</button>
      <button class="link" data-act="back"${T.saving ? ' disabled' : ''}>Back to editing</button></div>`;
}

function editPage() {
  const e = T.edit;
  return `<h2 class="sec" style="margin-top:0">Edit ${DAY[e.day].toLowerCase()} session</h2>
    <div class="meta"><span class="muted small">Clear a set’s reps to remove it.</span>${dateField(e.date)}</div>
    ${e.items.map(card).join('')}${message()}
    <div class="savebar"><button class="primary" data-act="saveedit"${T.saving ? ' disabled' : ''}>${T.saving ? 'Saving…' : 'Save changes'}</button>
      <button class="link" data-act="canceledit"${T.saving ? ' disabled' : ''}>Cancel</button></div>`;
}

function render() {
  if (!data.ready) return;
  el.innerHTML = T.page === 'edit' ? editPage() : T.review ? reviewPage() : logPage();
  document.dispatchEvent(new Event('datachange'));
}
export function showTab(page) {
  if (page === 'edit' && !T.edit) { location.hash = 'progress/sessions'; return; }
  T.page = page; T.msg = ''; T.confirmDiscard = false;
  render();
}

/* ---------- actions ---------- */
const toTop = () => { render(); window.scrollTo(0, 0); };

function finish() {
  try {
    const { entries, notes, count } = collect(shown().items);
    const sec = workoutSeconds(shown().startedAt, Date.now(), T.date);
    const session = { id: 's-' + T.date + '-' + Date.now().toString(36), date: T.date, day: T.day, entries };
    if (sec !== null) session.durationSec = sec;
    if (Object.keys(notes).length) session.notes = notes;
    T.review = { session, count }; T.msg = '';
    toTop();
  } catch (e) { T.msg = e.message; render(); }
}

// The workout is cleared only after Firestore confirms the save.
async function confirm() {
  const { session, count } = T.review;
  T.saving = true; render();
  try { await addSession(session); }
  catch { return; } // the error is on screen; the review stays open to try again
  finally { T.saving = false; render(); }
  T.review = null;
  T.day = session.day === 'A' ? 'P' : 'A';
  T.date = today();
  endWorkout(session.day);
  T.msg = `Saved ${count} ${count === 1 ? 'set' : 'sets'}.`;
  toTop();
}
function endWorkout(day) {
  delete T.workouts[day];
  T.confirmDiscard = false;
  saveDraft(); stopRest(); keepAwake(hasStarted());
}
const hasStarted = () => Object.values(T.workouts).some(w => w.startedAt);

export function startEdit(id) {
  const session = data.sessions.find(x => x.id === id);
  T.edit = {
    session, day: session.day, date: session.date,
    items: Object.entries(session.entries).map(([exId, { name, sets }]) => ({ id: exId, name, uni: sets.some(isUni), note: session.notes?.[exId] ?? '', sets: sets.map(typedSet) }))
  };
  location.hash = 'progress/edit';
}
async function saveEdit() {
  const { session, date, items } = T.edit;
  let next;
  try {
    const { entries, notes } = collect(items);
    // Notes on exercises that were skipped are not on this page, so they are carried over.
    const others = Object.fromEntries(Object.entries(session.notes || {}).filter(([id]) => !items.some(x => x.id === id)));
    next = { ...session, date, entries };
    delete next.notes;
    if (Object.keys({ ...others, ...notes }).length) next.notes = { ...others, ...notes };
  } catch (e) { T.msg = e.message; render(); return; }
  T.saving = true; render();
  try { await replaceSession(next); }
  catch { return; } // the error is on screen; the page stays open to try again
  finally { T.saving = false; render(); }
  leaveEdit();
}
function leaveEdit() { T.edit = null; location.hash = 'progress/sessions'; }

function check(item, i) {
  const info = infoOf(item), x = item.sets[i], last = rowMarks(item)[i].last;
  const keys = info.uni ? ['rl', 'rr'] : ['r'];
  if (!x.done) {
    if (!hasReps(x, info.uni) && last) for (const k of keys) if (last[k] !== undefined) x[k] = String(last[k]);
    if (!readSet(x, info.uni)) return x.w ? keys[0] : 'w'; // nothing to copy: point at the empty box
  }
  x.done = !x.done;
  return null;
}
function checkSet(id, i) {
  let missing = null, done = false;
  change(w => {
    const item = w.items.find(x => x.id === id);
    missing = check(item, i);
    done = !missing && item.sets[i].done;
    if (done) w.startedAt ||= Date.now();
  });
  render();
  if (missing) el.querySelector(`.ex[data-id="${id}"] .set[data-i="${i}"] [data-k="${missing}"]`).focus();
  if (done) { startRest(findEx(id)?.restSec ?? getSettings()?.defaultRestSec ?? DEFAULT_REST_SEC); keepAwake(true); }
}

function pickedItem({ id, entry, isNew }, count) {
  if (isNew) saveLibraryEntries({ [id]: entry });
  return { ...newItem(id, count), entry };
}
const todaysIds = () => shown().items.map(x => x.id);

// Sets already done stay on the old exercise. The new one takes the sets that are left.
async function swap(id) {
  const old = shown().items.find(x => x.id === id), info = infoOf(old);
  const picked = await pickExercise(`Swap ${nameOf(info)}`, { exclude: todaysIds(), primary: data.library[id]?.primary ?? [] });
  if (!picked) return;
  change(w => {
    const i = w.items.findIndex(x => x.id === id), item = w.items[i];
    const done = item.sets.filter(x => hasReps(x, info.uni));
    const next = pickedItem(picked, Math.max(1, item.sets.length - done.length));
    w.items.splice(i, 1, ...(done.length ? [{ ...item, sets: done }, next] : [next]));
  });
  render();
}
async function addExercise() {
  const picked = await pickExercise('Add an exercise', { exclude: todaysIds(), primary: [] });
  if (!picked) return;
  change(w => { w.items.push(pickedItem(picked, 2)); });
  render();
}

const onItem = (id, fn) => { change(w => fn(w.items.find(x => x.id === id), w.items)); render(); };
function moveItem(id, by) {
  onItem(id, (item, items) => { const i = items.indexOf(item); items.splice(i, 1); items.splice(i + by, 0, item); });
}

const ACTIONS = {
  day: b => { T.day = b.dataset.v; T.msg = ''; T.confirmDiscard = false; if (hasWorkout()) saveDraft(); render(); },
  type: (b, id, i) => onItem(id, item => { const next = TYPES[(TYPES.indexOf(item.sets[i].type) + 1) % 3]; if (next) item.sets[i].type = next; else delete item.sets[i].type; }),
  check: (b, id, i) => checkSet(id, i),
  addset: (b, id) => onItem(id, item => item.sets.push({ w: item.sets[item.sets.length - 1].w })),
  delset: (b, id) => onItem(id, item => item.sets.pop()),
  up: (b, id) => moveItem(id, -1),
  down: (b, id) => moveItem(id, 1),
  swap: (b, id) => swap(id),
  addex: addExercise,
  discard: () => { if (T.confirmDiscard) endWorkout(T.day); else T.confirmDiscard = true; render(); },
  finish, confirm,
  back: () => { T.review = null; toTop(); },
  saveedit: saveEdit,
  canceledit: leaveEdit
};
el.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) ACTIONS[b.dataset.act](b, b.closest('.ex')?.dataset.id, +b.closest('.set')?.dataset.i);
});
el.addEventListener('input', e => {
  const t = e.target, id = t.closest('.ex')?.dataset.id;
  if (t.id === 'date') {
    if (!t.value) return;
    if (T.page === 'edit') T.edit.date = t.value; else { T.date = t.value; if (hasWorkout()) saveDraft(); }
    render(); return;
  }
  change(w => {
    const item = w.items.find(x => x.id === id);
    if ('note' in t.dataset) { item.note = t.value; return; }
    item.sets[+t.closest('.set').dataset.i][t.dataset.k] = t.value;
    refreshMarks(item);
  });
});

/* ---------- Home ---------- */
// What the Home tab shows about lifting, or null until the data has loaded.
export function homeData() {
  if (!data.ready) return null;
  const logged = data.sessions.filter(s => Object.keys(s.entries).length), last = logged[logged.length - 1];
  const { items } = T.workouts[T.day] || freshWorkout(T.day);
  return {
    day: DAY[T.day], exercises: items.length, sets: items.reduce((n, x) => n + x.sets.length, 0), started: !!T.workouts[T.day],
    sinceRest: daysSinceRest(new Set(data.sessions.map(s => s.date)), today()),
    last: last ? { day: DAY[last.day], date: sd(last.date), result: compareSession(last, data.sessions, rangeOf) } : null
  };
}
export function startWorkout() {
  if (!hasWorkout()) T.date = today();
  location.hash = 'train/log';
}

onLoaded(() => {
  const last = data.sessions[data.sessions.length - 1];
  if (last) T.day = last.day === 'A' ? 'P' : 'A';
  restoreDraft();
  keepAwake(hasStarted());
  render();
});
