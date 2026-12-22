// The Exercises editor, the list of lifts, the calendar and past sessions. Logging and editing sets live in workout.js.
import { data, DAY, deleteSession, exHref, exInfo, exLink, findEx, flushPlan, nameOf, onLoaded, schedulePlanSave, today, sd, fmt, esc, setsText } from './lift-data.js';
import { bestE1rm, dateKey, daysSinceRest, lastEntry, workingSets } from './stats.js';
import { startEdit } from './workout.js';
import { DEFAULT_REPS, DEFAULT_INC } from './library.js';

const S = { tab: 'charts', day: 'A', pending: null, calDay: null };

/* ---------- lifts ---------- */
// Every exercise with working sets: today's plan first, then the rest by name.
function loggedExercises() {
  const ids = new Set(data.sessions.flatMap(s => Object.keys(s.entries).filter(id => workingSets(s.entries[id].sets).length)));
  const plan = [...data.plan.A, ...data.plan.P].map(ex => ex.id).filter(id => ids.delete(id));
  return [...plan, ...[...ids].sort((a, b) => nameOf(exInfo(a)).localeCompare(nameOf(exInfo(b))))];
}
function liftRow(id) {
  const sets = data.sessions.flatMap(s => s.entries[id]?.sets ?? []), best = Math.max(bestE1rm(sets, 'L'), bestE1rm(sets, 'R')); // the stronger side
  return `<li><a class="exlink row-link" href="${exHref(id)}"><span>${esc(nameOf(exInfo(id)))}<br><span class="muted small">Last ${sd(lastEntry(data.sessions, id).date)}</span></span>
    <span class="setcount"><b>${fmt(Math.round(best))}</b><span class="muted small">best 1RM</span></span></a></li>`;
}
function liftsView() {
  const list = loggedExercises();
  return list.length ? `<ul class="hist">${list.map(liftRow).join('')}</ul>`
    : '<p class="muted pad">No sessions logged yet. Save one under Train and your lifts show up here.</p>';
}

/* ---------- views ---------- */
function dayToggle() {
  return `<div class="seg" role="group" aria-label="Training day">${['A', 'P'].map(d => `<button data-act="day" data-v="${d}" aria-pressed="${S.day === d}">${DAY[d]}</button>`).join('')}</div>`;
}

function sessionRow(s) {
  const lifts = Object.values(s.entries), n = lifts.reduce((a, e) => a + workingSets(e.sets).length, 0);
  const armed = S.pending === 's:' + s.id;
  return `<li><span><span class="what">${DAY[s.day]}, ${sd(s.date)}</span><br><span class="muted small">${lifts.length ? `${lifts.length} exercises, ${n} sets` : 'Gym day, no sets logged'}</span></span>
      <span class="rowacts">${lifts.length ? `<button class="link" data-act="editsess" data-id="${s.id}">Edit</button>` : ''}
      <button class="link${armed ? ' danger' : ''}" data-act="delsess" data-id="${s.id}">${armed ? 'Confirm delete' : 'Delete'}</button></span></li>`;
}
function sessionsView() {
  if (!data.sessions.length) return '<p class="muted pad">No sessions logged yet.</p>';
  return `<ul class="hist">${data.sessions.slice().reverse().map(sessionRow).join('')}</ul>`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function yearBlock(y, trained, legend) {
  const lead = new Date(y, 0, 1).getDay();
  const n = Math.round((new Date(y + 1, 0, 1) - new Date(y, 0, 1)) / 864e5);
  const weeks = Math.ceil((lead + n) / 7);
  let cells = '<i class="hm-pad"></i>'.repeat(lead), count = 0;
  for (let i = 0; i < n; i++) {
    const key = dateKey(new Date(y, 0, 1 + i));
    if (trained.has(key)) {
      count++;
      cells += `<i class="hm-on${S.calDay === key ? ' hm-sel' : ''}" data-act="calday" data-v="${key}" title="${sd(key)}"></i>`;
    } else cells += '<i></i>';
  }
  const months = MON.map((m, i) => {
    const doy = Math.round((new Date(y, i, 1) - new Date(y, 0, 1)) / 864e5);
    return `<span style="grid-column:${Math.floor((lead + doy) / 7) + 1} / span 4">${m}</span>`;
  }).join('');
  return `<section class="hm-year" style="--w:${weeks}">
      <div class="hm-yhead"><h3>${y}</h3><span><b>${count}</b> workouts</span></div>
      <div class="hm-months" aria-hidden="true">${months}</div>
      <div class="hm-grid" role="img" aria-label="${y}: ${count} workouts">${cells}</div>
      ${legend ? '<div class="hm-legend"><span><i></i>Rest day</span><span><i class="hm-on"></i>Trained</span></div>' : ''}
    </section>`;
}

function calendarView() {
  const trained = new Set(data.sessions.map(s => s.date));
  const now = new Date().getFullYear();
  const first = data.sessions.length ? Math.min(now, Number(data.sessions[0].date.slice(0, 4))) : now;
  let years = '';
  for (let y = now; y >= first; y--) years += yearBlock(y, trained, y === now);
  const sel = S.calDay ? data.sessions.filter(s => s.date === S.calDay) : [];
  const detail = sel.length ? sel.map(s => !Object.keys(s.entries).length ? `<h2 class="sec">${DAY[s.day]}, ${sd(s.date)}</h2>
      <p class="muted">Gym day with no sets logged here.</p>` : `<h2 class="sec">${DAY[s.day]}, ${sd(s.date)}</h2>
      <ul class="hist">${Object.keys(s.entries).map(id => `<li><span>${exLink(id, s.entries[id].name)}<br><span class="muted">${setsText(s.entries[id].sets)}</span></span></li>`).join('')}</ul>
      <button class="link" data-act="caledit" data-id="${s.id}">Edit session</button>`).join('')
    : '<p class="muted small" style="margin-top:14px">Tap a filled square to see that session.</p>';
  const since = daysSinceRest(trained, today());
  return `<div class="hm">
      <div class="hm-top"><h2>Gym days</h2><span class="hm-rest"><b>${since}</b>${since === 1 ? 'day' : 'days'} since rest</span></div>
      ${years}
    </div>
    ${detail}`;
}

export function showTab(tab) {
  if (tab === S.tab) { render(); return; }
  flushPlan(); S.tab = tab; S.pending = null; render();
}

function planView() {
  const list = data.plan[S.day];
  const rows = list.map((ex, i) => {
    const armed = S.pending === 'x:' + ex.id;
    return `<div class="exrow">
      <input class="text name" data-f="name" data-ex="${ex.id}" value="${esc(ex.name)}" aria-label="Exercise name">
      <div class="trio">
        <label><span>Sets</span><select data-f="sets" data-ex="${ex.id}">${[1, 2, 3, 4, 5, 6].map(n => `<option${n === ex.sets ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label><span>Target reps</span><input class="text" data-f="reps" data-ex="${ex.id}" value="${esc(ex.reps)}"></label>
        <label><span>Start weight, lb</span><input class="text" inputmode="decimal" data-f="start" data-ex="${ex.id}" value="${ex.start === '' || ex.start == null ? '' : fmt(ex.start)}"></label>
        <label><span>Jump when you hit top reps, lb</span><input class="text" inputmode="decimal" data-f="inc" data-ex="${ex.id}" value="${ex.inc > 0 ? fmt(ex.inc) : ''}"></label>
        <label><span>Rest, seconds</span><input class="text" inputmode="numeric" data-f="restSec" data-ex="${ex.id}" value="${ex.restSec ?? ''}" placeholder="Default"></label>
      </div>
      <label class="chk"><input type="checkbox" data-f="uni" data-ex="${ex.id}"${ex.uni ? ' checked' : ''}> Unilateral: log left and right reps</label>
      <div class="acts">
        <a class="link" href="${exHref(ex.id)}">History and muscles</a>
        <button class="link" data-act="up" data-id="${ex.id}"${i === 0 ? ' disabled' : ''}>Move up</button>
        <button class="link" data-act="down" data-id="${ex.id}"${i === list.length - 1 ? ' disabled' : ''}>Move down</button>
        <button class="link" data-act="swapday" data-id="${ex.id}">Move to ${DAY[S.day === 'A' ? 'P' : 'A']}</button>
        <button class="link${armed ? ' danger' : ''}" data-act="delex" data-id="${ex.id}">${armed ? 'Confirm remove' : 'Remove'}</button>
      </div></div>`;
  }).join('');
  return `${dayToggle()}
    <p class="muted small" style="margin:12px 0 0">Renaming keeps an exercise’s history. Removing one keeps its past sessions in Progress. Start weight is used until you log the lift. When every set reaches the top of your target reps at one weight, the Log page tells you to add the jump.</p>
    <div style="margin-top:10px">${rows}</div>
    <button class="ghost" data-act="add" style="margin-top:6px">Add exercise</button>`;
}

function render() {
  const app = document.getElementById('liftApp');
  if (!data.ready) return;
  const views = { charts: liftsView, calendar: calendarView, sessions: sessionsView, plan: planView };
  app.innerHTML = views[S.tab]();
  document.dispatchEvent(new Event('datachange'));
}

/* ---------- actions ---------- */
function move(id, dir) {
  const list = data.plan[S.day], i = list.findIndex(e => e.id === id), j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  schedulePlanSave(); render();
}

document.getElementById('liftApp').addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f) {
    const ex = findEx(t.dataset.ex), f = t.dataset.f;
    if (f === 'uni') ex.uni = t.checked;
    else if (f === 'sets') ex.sets = parseInt(t.value, 10);
    else if (f === 'start') { const v = parseFloat(t.value); ex.start = isNaN(v) ? '' : v; }
    else if (f === 'inc') { const v = parseFloat(t.value); ex.inc = isNaN(v) ? 0 : v; }
    else if (f === 'restSec') { const v = parseInt(t.value, 10); if (v > 0) ex.restSec = v; else delete ex.restSec; }
    else ex[f] = t.value;
    schedulePlanSave(); return;
  }
});

function onAct(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (S.pending && !(act === 'delsess' || act === 'delex')) S.pending = null;
  if (act === 'day') { S.day = v; render(); }
  else if (act === 'editsess' || act === 'caledit') startEdit(id);
  else if (act === 'calday') { S.calDay = S.calDay === v ? null : v; render(); }
  else if (act === 'swapday') {
    const other = S.day === 'A' ? 'P' : 'A';
    const ex = data.plan[S.day].find(x => x.id === id);
    data.plan[S.day] = data.plan[S.day].filter(x => x.id !== id);
    data.plan[other].push(ex);
    schedulePlanSave(); render();
  }
  else if (act === 'up') move(id, -1);
  else if (act === 'down') move(id, 1);
  else if (act === 'add') {
    const ex = { id: 'x-' + Math.random().toString(36).slice(2, 8), name: 'New exercise', sets: 2, reps: DEFAULT_REPS, start: '', inc: DEFAULT_INC };
    data.plan[S.day].push(ex); schedulePlanSave(); render();
    const el = document.querySelector(`[data-f="name"][data-ex="${ex.id}"]`);
    if (el) { el.focus(); el.select(); }
  }
  else if (act === 'delex') {
    if (S.pending === 'x:' + id) {
      data.plan[S.day] = data.plan[S.day].filter(x => x.id !== id); S.pending = null; schedulePlanSave();
    } else S.pending = 'x:' + id;
    render();
  }
  else if (act === 'delsess') {
    if (S.pending === 's:' + id) {
      S.pending = null;
      deleteSession(id).then(render, () => {}); // a failed delete shows its own error
    } else S.pending = 's:' + id;
    render();
  }
}
document.getElementById('lift').addEventListener('click', onAct);

onLoaded(render);
