// Exercises, lift charts, calendar and past sessions. Logging and editing sets live in workout.js.
import { data, DAY, deleteSession, findEx, flushPlan, nameOf, onLoaded, schedulePlanSave, today, sd, fmt, esc, setsText } from './lift-data.js';
import { bestE1rm, dateKey, daysSinceRest, isUni, topWeight, volume, workingSets } from './stats.js';
import { startEdit } from './workout.js';
import { DEFAULT_REPS, DEFAULT_INC } from './library.js';

const METRICS = {
  top: { label: 'Top weight', long: 'Heaviest set' },
  e1rm: { label: 'Est. 1RM', long: 'Estimated 1RM' },
  vol: { label: 'Volume', long: 'Volume (weight × reps)' }
};

const S = { tab: 'charts', day: 'A', metric: 'top', exId: null, selIdx: null, pending: null, calDay: null };

/* ---------- data helpers ---------- */
function metricVal(sets, side) {
  if (S.metric === 'top') return topWeight(sets);
  if (S.metric === 'e1rm') return Math.round(bestE1rm(sets, side) * 10) / 10;
  return volume(sets, side);
}
function loggedExercises() {
  const names = {};
  data.sessions.forEach(s => { for (const id in s.entries) names[id] = s.entries[id].name; });
  const out = [];
  [...data.plan.A, ...data.plan.P].forEach(e => { if (names[e.id]) { out.push({ id: e.id, name: nameOf(e) }); delete names[e.id]; } });
  Object.keys(names).forEach(id => out.push({ id, name: names[id] }));
  return out;
}
/* ---------- views ---------- */
function dayToggle() {
  return `<div class="seg" role="group" aria-label="Training day">${['A', 'P'].map(d => `<button data-act="day" data-v="${d}" aria-pressed="${S.day === d}">${DAY[d]}</button>`).join('')}</div>`;
}

function ticks(min, max) {
  const span = max - min, raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function chartSvg(pts, sel) {
  const W = 640, H = 300, L = 56, R = 20, T = 18, B = 36, pw = W - L - R, ph = H - T - B;
  const vals = pts.flatMap(p => p.vs);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const pad = (mx - mn) * 0.12 || Math.max(mx * 0.05, 2);
  const tk = ticks(mn - pad, mx + pad), lo = tk[0], hi = tk[tk.length - 1];
  const X = i => pts.length === 1 ? L + pw / 2 : L + i * pw / (pts.length - 1);
  const Y = v => T + ph - (v - lo) / (hi - lo) * ph;
  const grid = tk.map(v => `<line class="gl" x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ax" x="${L - 8}" y="${(Y(v) + 7).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`).join('');
  const paths = pts[0].vs.map((_, k) => `<path class="ln${k ? ' ln2' : ''}" d="${pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.vs[k]).toFixed(1)).join(' ')}"/>`).join('');
  const n = pts.length;
  const xi = [...new Set(n <= 4 ? pts.map((_, i) => i) : [0, Math.round((n - 1) / 3), Math.round(2 * (n - 1) / 3), n - 1])];
  const xl = xi.map(i => `<text class="ax" x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="${i && i === n - 1 ? 'end' : 'middle'}">${sd(pts[i].date)}</text>`).join('');
  const dots = pts.map((p, i) => p.vs.map((v, k) => `<circle class="${i === sel ? 'sel' : 'pt'}${k ? '2' : ''}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === sel ? 8 : 5}"/>`).join('')).join('');
  const hits = pts.map((p, i) => `<circle class="hit" tabindex="0" role="button" aria-label="${sd(p.date)}: ${fmt(p.v)} pounds" data-act="pt" data-i="${i}" cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="20"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Progress chart">${grid}${paths}${dots}${xl}${hits}</svg>`;
}

function chartsView() {
  const list = loggedExercises();
  if (!list.length) {
    return `<p class="muted pad">No sessions logged yet. Save one under Train and your lifts chart here.</p>`;
  }
  if (!list.some(e => e.id === S.exId)) { S.exId = list[0].id; S.selIdx = null; }
  const sess = data.sessions.filter(s => s.entries[S.exId] && workingSets(s.entries[S.exId].sets).length);
  const two = S.metric !== 'top' && sess.some(s => s.entries[S.exId].sets.some(isUni));
  const sides = two ? ['L', 'R'] : [null];
  const pts = sess.map(s => { const sets = s.entries[S.exId].sets, vs = sides.map(x => metricVal(sets, x)); return { date: s.date, sets, vs, v: Math.max(...vs) }; });
  const sel = S.selIdx !== null && S.selIdx < pts.length ? S.selIdx : pts.length - 1;
  const sum = sides.map((side, k) => {
    const vals = pts.map(p => p.vs[k]), f = vals[0], l = vals[vals.length - 1], best = Math.max(...vals);
    const lab = side ? (side === 'L' ? 'Left: ' : 'Right: ') : '';
    if (vals.length === 1) return `${lab}Logged once: ${fmt(l)} lb.`;
    const diff = l - f, pct = f ? Math.abs(diff / f * 100).toFixed(1) : '0.0';
    return `${lab}Latest ${fmt(l)} lb, ${diff >= 0 ? 'up' : 'down'} ${fmt(Math.abs(diff))} lb (${pct}%) since ${sd(pts[0].date)}. Best ${fmt(best)} lb.`;
  }).join('<br>');
  const p = pts[sel];
  return `<label class="field" style="margin-top:0"><span>Exercise</span>
      <select id="exsel">${list.map(e => `<option value="${e.id}"${e.id === S.exId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
    <div class="seg three" role="group" aria-label="Metric" style="margin-top:12px">${Object.keys(METRICS).map(k => `<button data-act="metric" data-v="${k}" aria-pressed="${S.metric === k}">${METRICS[k].label}</button>`).join('')}</div>
    <div class="panel">${chartSvg(pts, sel)}${two ? '<div class="clegend"><span><i class="solid"></i>Left</span><span><i class="dash"></i>Right</span></div>' : ''}</div>
    <p class="sumline">${sum}</p>
    <p class="detail"><b>${sd(p.date)}</b> ${setsText(p.sets)}. ${METRICS[S.metric].long}: ${two ? `left ${fmt(p.vs[0])} lb, right ${fmt(p.vs[1])} lb` : fmt(p.v) + ' lb'}.</p>`;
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
      <ul class="hist">${Object.keys(s.entries).map(id => `<li><span><span class="what">${esc(s.entries[id].name)}</span><br><span class="muted">${setsText(s.entries[id].sets)}</span></span></li>`).join('')}</ul>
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
  const views = { charts: chartsView, calendar: calendarView, sessions: sessionsView, plan: planView };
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
  if (t.id === 'exsel') { S.exId = t.value; S.selIdx = null; render(); }
});

function onAct(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (S.pending && !(act === 'delsess' || act === 'delex')) S.pending = null;
  if (act === 'day') { S.day = v; render(); }
  else if (act === 'editsess' || act === 'caledit') startEdit(id);
  else if (act === 'metric') { S.metric = v; render(); }
  else if (act === 'calday') { S.calDay = S.calDay === v ? null : v; render(); }
  else if (act === 'pt') { S.selIdx = +b.dataset.i; render(); }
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
      S.pending = null; S.selIdx = null;
      deleteSession(id).then(render, () => {}); // a failed delete shows its own error
    } else S.pending = 's:' + id;
    render();
  }
}
document.getElementById('lift').addEventListener('click', onAct);
document.getElementById('lift').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.hit')) { e.preventDefault(); onAct(e); }
});

onLoaded(render);
