import { F, userCol } from './firebase.js';

const DAY = { A: 'Anterior', P: 'Posterior' };
const SEED = {
  A: [['leg-press','Leg press',2,445,20],['leg-extensions','Leg extensions',2,250,10],['smith-incline','Smith incline press',2,110,5],['chest-fly','Chest fly',2,140,10],['shoulder-press','Shoulder press',2,110,5],['sa-lat-raise','SA cable lat raises',2,32.5,2.5],['sa-tricep-ext','SA tricep extension',2,32.5,2.5],['ab-crunch','Ab crunches',2,135,10]],
  P: [['lat-pulldown','Lat pulldown',2,180,10],['recline-curls','Recline curls',2,25,5],['reverse-curls','Reverse curls',1,32.5,2.5],['close-grip-rows','Close-grip rows',2,170,10],['sldl','SLDL',2,200,10],['hamstring-curl','Hamstring curl',2,130,10],['calf-raises','Calf raises',2,250,20],['adductors','Adductors',1,150,10],['abductors','Abductors',1,150,10]]
};
const METRICS = {
  top: { label: 'Top weight', long: 'Heaviest set' },
  e1rm: { label: 'Est. 1RM', long: 'Estimated 1RM' },
  vol: { label: 'Volume', long: 'Volume (weight × reps)' }
};

export const TABS = ['log', 'progress', 'calendar', 'plan'];
function initialTab() { const h = location.hash.slice(1); return TABS.includes(h) ? h : 'log'; }
const S = { ready: false, plan: null, sessions: [], tab: initialTab(), day: 'A', date: today(), draft: {}, metric: 'top', exId: null, selIdx: null, pending: null, msg: '', err: '', calDay: null };
let store, queue = Promise.resolve(), planTimer = null;

/* ---------- helpers ---------- */
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function sd(s) { const [y, m, d] = s.split('-').map(Number); const o = { month: 'short', day: 'numeric' }; if (y !== new Date().getFullYear()) o.year = 'numeric'; return new Date(y, m - 1, d).toLocaleDateString('en-US', o); }
const fmt = n => String(Math.round(n * 100) / 100);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const cmp = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1;
const nameOf = ex => ex.name.trim() || 'Untitled';
function seedPlan() {
  const mk = r => ({ id: r[0], name: r[1], sets: r[2], reps: '6-8', start: r[3], inc: r[4] });
  return { A: SEED.A.map(mk), P: SEED.P.map(mk) };
}
function seedInc(id) { const r = [...SEED.A, ...SEED.P].find(x => x[0] === id); return r ? r[4] : 5; }
const isUni = s => s.rl !== undefined;
const UNIHEAD = '<div class="set uni sethead" aria-hidden="true"><span></span><span>Weight</span><span></span><span>Left</span><span>Right</span></div>';
function findEx(id) { return [...S.plan.A, ...S.plan.P].find(e => e.id === id); }

/* ---------- storage (Firebase) ---------- */
async function openStore() {
  const col = await userCol('docs');
  return {
    async load() {
      const snap = await F.getDocs(col);
      let plan = null; const sessions = [];
      snap.forEach(d => {
        const v = d.data();
        if (d.id === 'plan') plan = v;
        else if (d.id.startsWith('s-')) sessions.push({ id: d.id, ...v });
      });
      return { plan, sessions };
    },
    savePlan: p => F.setDoc(F.doc(col, 'plan'), p),
    saveSession: s => { const { id, ...rest } = s; return F.setDoc(F.doc(col, id), rest); },
    deleteSession: id => F.deleteDoc(F.doc(col, id))
  };
}
function renderStatus() {
  const el = document.getElementById('liftStatus');
  el.textContent = S.err;
  el.className = S.err ? 'err' : '';
}
function enqueue(fn) {
  queue = queue.then(fn).then(() => { if (S.err) { S.err = ''; renderStatus(); } }).catch(e => { S.err = (e && e.message) || 'Save failed.'; renderStatus(); });
}
function schedulePlanSave() {
  clearTimeout(planTimer);
  planTimer = setTimeout(flushPlan, 500);
}
function flushPlan() {
  if (planTimer === null) return;
  clearTimeout(planTimer); planTimer = null;
  const snapshot = clone(S.plan);
  enqueue(() => store.savePlan(snapshot));
}
window.addEventListener('pagehide', flushPlan);

/* ---------- data helpers ---------- */
function lastEntry(exId) {
  for (let i = S.sessions.length - 1; i >= 0; i--) {
    const e = S.sessions[i].entries[exId];
    if (e) return { date: S.sessions[i].date, sets: e.sets };
  }
  return null;
}
function topReps(ex) { const m = String(ex.reps).match(/(\d+)\s*$/); return m ? +m[1] : 8; }
function moveUp(ex) {
  const le = lastEntry(ex.id);
  if (!le || !(ex.inc > 0) || le.sets.length < ex.sets) return null;
  const w = le.sets[0].w, top = topReps(ex);
  if (!le.sets.every(s => s.w === w && (isUni(s) ? s.rl >= top && s.rr >= top : s.r >= top))) return null;
  return { from: w, to: w + ex.inc, top };
}
function prefill(ex, i) {
  const up = moveUp(ex);
  if (up) return fmt(up.to);
  const le = lastEntry(ex.id);
  if (le) return fmt((le.sets[i] || le.sets[le.sets.length - 1]).w);
  return ex.start === '' || ex.start == null ? '' : fmt(ex.start);
}
function getDraft(exId, i) {
  const d = S.draft[exId] && S.draft[exId][i];
  return d || { w: prefill(findEx(exId), i), r: '' };
}
/* Unsaved sets live on this device until the session is confirmed, so a page reload keeps them. */
const DRAFT_KEY = 'liftlog.draft';
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ day: S.day, date: S.date, draft: S.draft })); } catch (e) { /* storage blocked: draft stays in memory only */ }
}
function restoreDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (e) { /* storage blocked */ }
  if (!d || !Object.keys(d.draft).length) return;
  S.draft = d.draft; S.day = d.day; S.date = d.date;
}
function setDraft(exId, i, k, v) {
  const cur = getDraft(exId, i);
  (S.draft[exId] || (S.draft[exId] = []))[i] = { ...cur, [k]: v };
  saveDraft();
}
function repsOf(s, side) { return isUni(s) ? (side === 'L' ? s.rl : side === 'R' ? s.rr : Math.max(s.rl, s.rr)) : s.r; }
function metricVal(sets, side) {
  if (S.metric === 'top') return Math.max(...sets.map(s => s.w));
  if (S.metric === 'e1rm') return Math.round(Math.max(...sets.map(s => s.w * (1 + repsOf(s, side) / 30))) * 10) / 10;
  return sets.reduce((a, s) => a + s.w * repsOf(s, side), 0);
}
function loggedExercises() {
  const names = {};
  S.sessions.forEach(s => { for (const id in s.entries) names[id] = s.entries[id].name; });
  const out = [];
  [...S.plan.A, ...S.plan.P].forEach(e => { if (names[e.id]) { out.push({ id: e.id, name: nameOf(e) }); delete names[e.id]; } });
  Object.keys(names).forEach(id => out.push({ id, name: names[id] }));
  return out;
}
const setsText = sets => sets.map(s => fmt(s.w) + '×' + (isUni(s) ? s.rl + 'L/' + s.rr + 'R' : s.r)).join(', ');

/* ---------- views ---------- */
function dayToggle() {
  return `<div class="seg" role="group" aria-label="Training day">${['A', 'P'].map(d => `<button data-act="day" data-v="${d}" aria-pressed="${S.day === d}">${DAY[d]}</button>`).join('')}</div>`;
}

function logView() {
  if (S.review) return reviewView();
  const last = S.sessions[S.sessions.length - 1];
  const hint = last ? `Last session: ${DAY[last.day]}, ${sd(last.date)}.` : 'No sessions yet. Weights start from your plan.';
  const list = S.plan[S.day];
  const exs = list.map(ex => {
    const le = lastEntry(ex.id);
    const sub = `${ex.sets} ${ex.sets === 1 ? 'set' : 'sets'}, ${esc(ex.reps)} reps` + (le ? `. Last, ${sd(le.date)}: ${setsText(le.sets)}` : '');
    const rows = Array.from({ length: ex.sets }, (_, i) => {
      const d = getDraft(ex.id, i), ls = le && le.sets[i];
      const repIn = (k, ph, lab) => `<input inputmode="numeric" autocomplete="off" data-k="${k}" data-ex="${ex.id}" data-i="${i}" value="${esc(d[k] || '')}" placeholder="${ph}" aria-label="${esc(nameOf(ex))} set ${i + 1} ${lab}">`;
      const reps = ex.uni
        ? repIn('rl', ls && isUni(ls) ? ls.rl + ' L' : 'L', 'left reps') + repIn('rr', ls && isUni(ls) ? ls.rr + ' R' : 'R', 'right reps')
        : repIn('r', ls && !isUni(ls) ? ls.r : 'reps', 'reps');
      return `<div class="set${ex.uni ? ' uni' : ''}"><span class="sl">Set ${i + 1}</span>
        <input inputmode="decimal" autocomplete="off" data-k="w" data-ex="${ex.id}" data-i="${i}" value="${esc(d.w)}" aria-label="${esc(nameOf(ex))} set ${i + 1} weight in pounds">
        <span class="x">lb ×</span>${reps}</div>`;
    }).join('');
    const up = moveUp(ex);
    const upNote = up ? `<p class="up">You hit ${up.top} reps on every set at ${fmt(up.from)} lb. Move up to <b>${fmt(up.to)} lb</b> (+${fmt(ex.inc)}).</p>` : '';
    return `<section class="ex"><h2>${esc(nameOf(ex))}</h2><p class="sub">${sub}</p>${upNote}${ex.uni ? UNIHEAD : ''}${rows}</section>`;
  }).join('');
  return `${dayToggle()}
    <div class="meta"><span class="muted small">${hint}</span>
      <label><span class="small muted">Date</span><input type="date" id="date" value="${S.date}"></label></div>
    ${S.msg ? `<p class="msg" role="status">${esc(S.msg)}</p>` : ''}
    ${exs || '<p class="muted pad">No exercises for this day. Add some under Exercises.</p>'}
    <div class="savebar"><button class="primary" data-act="save">Save ${DAY[S.day].toLowerCase()} session</button></div>`;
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
  const xl = xi.map(i => `<text class="ax" x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${sd(pts[i].date)}</text>`).join('');
  const dots = pts.map((p, i) => p.vs.map((v, k) => `<circle class="${i === sel ? 'sel' : 'pt'}${k ? '2' : ''}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === sel ? 8 : 5}"/>`).join('')).join('');
  const hits = pts.map((p, i) => `<circle class="hit" tabindex="0" role="button" aria-label="${sd(p.date)}: ${fmt(p.v)} pounds" data-act="pt" data-i="${i}" cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="20"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Progress chart">${grid}${paths}${dots}${xl}${hits}</svg>`;
}

function progressView() {
  if (S.edit) return editView();
  const note = S.msg ? `<p class="msg" role="status" style="margin:0 0 12px">${esc(S.msg)}</p>` : '';
  const list = loggedExercises();
  const hist = historyHtml();
  if (!list.length) {
    return `<p class="muted pad">No sessions logged yet. Save a session on the Log tab and your lifts chart here.</p>`;
  }
  if (!list.some(e => e.id === S.exId)) { S.exId = list[0].id; S.selIdx = null; }
  const sess = S.sessions.filter(s => s.entries[S.exId]);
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
  return `${note}<label class="field" style="margin-top:0"><span>Exercise</span>
      <select id="exsel">${list.map(e => `<option value="${e.id}"${e.id === S.exId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
    <div class="seg three" role="group" aria-label="Metric" style="margin-top:12px">${Object.keys(METRICS).map(k => `<button data-act="metric" data-v="${k}" aria-pressed="${S.metric === k}">${METRICS[k].label}</button>`).join('')}</div>
    <div class="panel">${chartSvg(pts, sel)}${two ? '<div class="clegend"><span><i style="background:var(--accent)"></i>Left</span><span><i class="dash"></i>Right</span></div>' : ''}</div>
    <p class="sumline">${sum}</p>
    <p class="detail"><b>${sd(p.date)}</b> ${setsText(p.sets)}. ${METRICS[S.metric].long}: ${two ? `left ${fmt(p.vs[0])} lb, right ${fmt(p.vs[1])} lb` : fmt(p.v) + ' lb'}.</p>
    ${hist}`;
}

function historyHtml() {
  const rows = S.sessions.slice().reverse().map(s => {
    const n = Object.values(s.entries).reduce((a, e) => a + e.sets.length, 0);
    const armed = S.pending === 's:' + s.id;
    return `<li><span><span class="what">${DAY[s.day]}, ${sd(s.date)}</span><br><span class="muted small">${Object.keys(s.entries).length} exercises, ${n} sets</span></span>
      <span class="rowacts"><button class="link" data-act="editsess" data-id="${s.id}">Edit</button>
      <button class="link${armed ? ' danger' : ''}" data-act="delsess" data-id="${s.id}">${armed ? 'Confirm delete' : 'Delete'}</button></span></li>`;
  }).join('');
  return `<h2 class="sec">Sessions</h2><ul class="hist">${rows}</ul>`;
}

function dkey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

function streak(trained) {
  const d = new Date(); let count = 0, rest = 0;
  if (!trained.has(dkey(d))) d.setDate(d.getDate() - 1);
  const earliest = S.sessions.length ? S.sessions[0].date : dkey(d);
  while (dkey(d) >= earliest) {
    if (trained.has(dkey(d))) { count++; rest = 0; }
    else if (++rest > 1) break;
    d.setDate(d.getDate() - 1);
  }
  return count;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function yearBlock(y, trained, legend) {
  const lead = new Date(y, 0, 1).getDay();
  const n = Math.round((new Date(y + 1, 0, 1) - new Date(y, 0, 1)) / 864e5);
  const weeks = Math.ceil((lead + n) / 7);
  let cells = '<i class="hm-pad"></i>'.repeat(lead), count = 0;
  for (let i = 0; i < n; i++) {
    const key = dkey(new Date(y, 0, 1 + i));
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
  const trained = new Set(S.sessions.map(s => s.date));
  const now = new Date().getFullYear();
  const first = S.sessions.length ? Math.min(now, Number(S.sessions[0].date.slice(0, 4))) : now;
  let years = '';
  for (let y = now; y >= first; y--) years += yearBlock(y, trained, y === now);
  const flame = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2c.6 3.2-1.2 5-2.6 6.6C8 10.2 7 11.7 7 14a5 5 0 0 0 10 0c0-1.6-.6-3-1.5-4.2-.3 1.3-1 2.2-2 2.6.4-3.4-.4-7.4-1.5-10.4Zm0 18a2.6 2.6 0 0 1-2.6-2.6c0-1.3.8-2.3 1.7-3.2.2.9.7 1.6 1.5 2 .2-.9.6-1.6 1.2-2.2.5.8.8 1.6.8 2.4A2.6 2.6 0 0 1 12 20Z"/></svg>';
  const sel = S.calDay ? S.sessions.filter(s => s.date === S.calDay) : [];
  const detail = sel.length ? sel.map(s => !Object.keys(s.entries).length ? `<h2 class="sec">${DAY[s.day]}, ${sd(s.date)}</h2>
      <p class="muted">Gym day with no sets logged here.</p>` : `<h2 class="sec">${DAY[s.day]}, ${sd(s.date)}</h2>
      <ul class="hist">${Object.keys(s.entries).map(id => `<li><span><span class="what">${esc(s.entries[id].name)}</span><br><span class="muted">${setsText(s.entries[id].sets)}</span></span></li>`).join('')}</ul>
      <button class="link" data-act="caledit" data-id="${s.id}">Edit session</button>`).join('')
    : '<p class="muted small" style="margin-top:14px">Tap a red square to see that session.</p>';
  const st = streak(trained);
  return `<div class="hm">
      <div class="hm-top"><h2>Gym days</h2><span class="hm-streak" title="Day streak. One rest day in a row keeps it going.">${flame}${st}</span></div>
      ${years}
    </div>
    ${detail}`;
}

function go(tab) {
  flushPlan(); S.tab = tab; S.msg = '';
  if (location.hash !== '#' + tab) location.hash = tab;
  render(); window.scrollTo(0, 0);
}
export function showTab(tab) { if (tab !== S.tab) { flushPlan(); S.tab = tab; S.msg = ''; render(); } }

function planView() {
  const list = S.plan[S.day];
  const rows = list.map((ex, i) => {
    const armed = S.pending === 'x:' + ex.id;
    return `<div class="exrow">
      <input class="text name" data-f="name" data-ex="${ex.id}" value="${esc(ex.name)}" aria-label="Exercise name">
      <div class="trio">
        <label><span>Sets</span><select data-f="sets" data-ex="${ex.id}">${[1, 2, 3, 4, 5, 6].map(n => `<option${n === ex.sets ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label><span>Target reps</span><input class="text" data-f="reps" data-ex="${ex.id}" value="${esc(ex.reps)}"></label>
        <label><span>Start weight, lb</span><input class="text" inputmode="decimal" data-f="start" data-ex="${ex.id}" value="${ex.start === '' || ex.start == null ? '' : fmt(ex.start)}"></label>
        <label><span>Jump when you hit top reps, lb</span><input class="text" inputmode="decimal" data-f="inc" data-ex="${ex.id}" value="${ex.inc > 0 ? fmt(ex.inc) : ''}"></label>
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
    <p class="muted small" style="margin:12px 0 0">Renaming keeps an exercise’s history. Removing one keeps its past sessions in Progress. Start weight is used until you log the lift. When every set reaches the top of your target reps at one weight, the Log tab tells you to add the jump.</p>
    <div style="margin-top:10px">${rows}</div>
    <button class="ghost" data-act="add" style="margin-top:6px">Add exercise</button>`;
}

function render() {
  const app = document.getElementById('liftApp');
  document.querySelectorAll('#lift .subtab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.v === S.tab)));
  if (!S.ready) return;
  const views = { log: logView, progress: progressView, calendar: calendarView, plan: planView };
  app.innerHTML = views[S.tab]();
}

/* ---------- actions ---------- */
function saveSession() {
  const entries = {}; let n = 0;
  S.plan[S.day].forEach(ex => {
    const sets = [];
    for (let i = 0; i < ex.sets; i++) {
      const d = getDraft(ex.id, i), w = parseFloat(d.w);
      if (isNaN(w) || w < 0) continue;
      if (ex.uni) {
        const rl = parseInt(d.rl, 10) || 0, rr = parseInt(d.rr, 10) || 0;
        if (rl > 0 || rr > 0) sets.push({ w, rl, rr });
      } else {
        const r = parseInt(d.r, 10);
        if (r > 0) sets.push({ w, r });
      }
    }
    if (sets.length) { entries[ex.id] = { name: nameOf(ex), sets }; n += sets.length; }
  });
  if (!n) { S.msg = 'Enter weight and reps for at least one set.'; render(); return; }
  S.review = { date: S.date, day: S.day, entries, n };
  S.msg = '';
  render(); window.scrollTo(0, 0);
}

function commitSession() {
  const r = S.review;
  const s = { id: 's-' + r.date + '-' + Date.now().toString(36), date: r.date, day: r.day, entries: r.entries };
  S.sessions.push(s); S.sessions.sort(cmp);
  S.plan[r.day].forEach(ex => { delete S.draft[ex.id]; });
  enqueue(() => store.saveSession(clone(s)));
  S.msg = `Saved ${r.n} ${r.n === 1 ? 'set' : 'sets'}.`;
  S.day = r.day === 'A' ? 'P' : 'A';
  saveDraft();
  S.review = null;
  render(); window.scrollTo(0, 0);
}

function reviewView() {
  const r = S.review;
  const items = S.plan[r.day].filter(ex => r.entries[ex.id]).map(ex => `<li><span><span class="what">${esc(r.entries[ex.id].name)}</span><br><span class="muted">${setsText(r.entries[ex.id].sets)}</span></span></li>`).join('');
  const skipped = S.plan[r.day].filter(ex => !r.entries[ex.id]).map(ex => esc(nameOf(ex)));
  return `<h2 class="sec" style="margin-top:0">Review ${DAY[r.day].toLowerCase()} session</h2>
    <p class="muted small" style="margin:4px 0 0">${sd(r.date)}, ${r.n} ${r.n === 1 ? 'set' : 'sets'}</p>
    <ul class="hist">${items}</ul>
    ${skipped.length ? `<p class="muted small">Not logged: ${skipped.join(', ')}.</p>` : ''}
    <div class="savebar"><button class="primary" data-act="confirm">Confirm save</button>
      <button class="link" data-act="back" style="display:block;margin:10px auto 0">Back to editing</button></div>`;
}

function startEdit(id) {
  const s = S.sessions.find(x => x.id === id);
  const entries = {};
  Object.keys(s.entries).forEach(k => { entries[k] = { name: s.entries[k].name, sets: s.entries[k].sets.map(x => isUni(x) ? { w: fmt(x.w), rl: String(x.rl), rr: String(x.rr) } : { w: fmt(x.w), r: String(x.r) }) }; });
  S.edit = { id: s.id, day: s.day, date: s.date, entries };
  S.msg = '';
  render(); window.scrollTo(0, 0);
}

function saveEdit() {
  const entries = {}; let n = 0;
  Object.keys(S.edit.entries).forEach(id => {
    const en = S.edit.entries[id], sets = [];
    en.sets.forEach(x => {
      const w = parseFloat(x.w);
      if (isNaN(w) || w < 0) return;
      if ('rl' in x) { const rl = parseInt(x.rl, 10) || 0, rr = parseInt(x.rr, 10) || 0; if (rl > 0 || rr > 0) sets.push({ w, rl, rr }); }
      else { const r = parseInt(x.r, 10); if (r > 0) sets.push({ w, r }); }
    });
    if (sets.length) { entries[id] = { name: en.name, sets }; n += sets.length; }
  });
  if (!n) { S.msg = 'A session needs at least one set. Use Delete to remove the whole session.'; render(); return; }
  const s = { id: S.edit.id, date: S.edit.date, day: S.edit.day, entries };
  S.sessions = S.sessions.map(x => x.id === s.id ? s : x).sort(cmp);
  enqueue(() => store.saveSession(clone(s)));
  S.edit = null; S.selIdx = null; S.msg = 'Session updated.';
  render(); window.scrollTo(0, 0);
}

function editView() {
  const e = S.edit;
  const blocks = Object.keys(e.entries).map(id => {
    const en = e.entries[id];
    const rows = en.sets.map((x, i) => {
      const uni = 'rl' in x;
      const repIn = (k, ph, lab) => `<input inputmode="numeric" autocomplete="off" data-ek="${k}" data-ex="${id}" data-i="${i}" value="${esc(x[k])}" placeholder="${ph}" aria-label="${esc(en.name)} set ${i + 1} ${lab}">`;
      return `<div class="set${uni ? ' uni' : ''}"><span class="sl">Set ${i + 1}</span>
      <input inputmode="decimal" autocomplete="off" data-ek="w" data-ex="${id}" data-i="${i}" value="${esc(x.w)}" aria-label="${esc(en.name)} set ${i + 1} weight in pounds">
      <span class="x">lb ×</span>${uni ? repIn('rl', 'L', 'left reps') + repIn('rr', 'R', 'right reps') : repIn('r', 'reps', 'reps')}</div>`;
    }).join('');
    return `<section class="ex"><h2>${esc(en.name)}</h2>${en.sets.some(x => 'rl' in x) ? UNIHEAD : ''}${rows}<button class="link" data-act="addset" data-id="${id}">Add set</button></section>`;
  }).join('');
  return `<h2 class="sec" style="margin-top:0">Edit ${DAY[e.day].toLowerCase()} session</h2>
    <div class="meta"><span class="muted small">Clear a set’s reps to remove it.</span>
      <label><span class="small muted">Date</span><input type="date" id="editdate" value="${e.date}"></label></div>
    ${S.msg ? `<p class="msg" role="status">${esc(S.msg)}</p>` : ''}
    ${blocks}
    <div class="savebar"><button class="primary" data-act="saveedit">Save changes</button>
      <button class="link" data-act="canceledit" style="display:block;margin:10px auto 0">Cancel</button></div>`;
}

function move(id, dir) {
  const list = S.plan[S.day], i = list.findIndex(e => e.id === id), j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  schedulePlanSave(); render();
}

document.getElementById('liftApp').addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.ek) { S.edit.entries[t.dataset.ex].sets[+t.dataset.i][t.dataset.ek] = t.value; return; }
  if (t.id === 'editdate' && t.value) { S.edit.date = t.value; return; }
  if (t.dataset.k) { setDraft(t.dataset.ex, +t.dataset.i, t.dataset.k, t.value); return; }
  if (t.dataset.f) {
    const ex = findEx(t.dataset.ex), f = t.dataset.f;
    if (f === 'uni') ex.uni = t.checked;
    else if (f === 'sets') ex.sets = parseInt(t.value, 10);
    else if (f === 'start') { const v = parseFloat(t.value); ex.start = isNaN(v) ? '' : v; }
    else if (f === 'inc') { const v = parseFloat(t.value); ex.inc = isNaN(v) ? 0 : v; }
    else ex[f] = t.value;
    schedulePlanSave(); return;
  }
  if (t.id === 'date' && t.value) { S.date = t.value; saveDraft(); return; }
  if (t.id === 'exsel') { S.exId = t.value; S.selIdx = null; render(); }
});

function onAct(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (S.pending && !(act === 'delsess' || act === 'delex')) S.pending = null;
  if (act === 'tab') go(v);
  else if (act === 'day') { S.day = v; S.msg = ''; saveDraft(); render(); }
  else if (act === 'save') saveSession();
  else if (act === 'confirm') commitSession();
  else if (act === 'back') { S.review = null; render(); window.scrollTo(0, 0); }
  else if (act === 'editsess') startEdit(id);
  else if (act === 'saveedit') saveEdit();
  else if (act === 'canceledit') { S.edit = null; S.msg = ''; render(); window.scrollTo(0, 0); }
  else if (act === 'addset') { const sets = S.edit.entries[id].sets, l = sets[sets.length - 1]; sets.push(l && 'rl' in l ? { w: l.w, rl: '', rr: '' } : { w: l ? l.w : '', r: '' }); render(); }
  else if (act === 'metric') { S.metric = v; render(); }
  else if (act === 'calday') { S.calDay = S.calDay === v ? null : v; render(); }
  else if (act === 'caledit') { go('progress'); startEdit(id); }
  else if (act === 'pt') { S.selIdx = +b.dataset.i; render(); }
  else if (act === 'swapday') {
    const other = S.day === 'A' ? 'P' : 'A';
    const ex = S.plan[S.day].find(x => x.id === id);
    S.plan[S.day] = S.plan[S.day].filter(x => x.id !== id);
    S.plan[other].push(ex);
    schedulePlanSave(); render();
  }
  else if (act === 'up') move(id, -1);
  else if (act === 'down') move(id, 1);
  else if (act === 'add') {
    const ex = { id: 'x-' + Math.random().toString(36).slice(2, 8), name: 'New exercise', sets: 2, reps: '6-8', start: '' };
    S.plan[S.day].push(ex); schedulePlanSave(); render();
    const el = document.querySelector(`[data-f="name"][data-ex="${ex.id}"]`);
    if (el) { el.focus(); el.select(); }
  }
  else if (act === 'delex') {
    if (S.pending === 'x:' + id) {
      S.plan[S.day] = S.plan[S.day].filter(x => x.id !== id); S.pending = null; schedulePlanSave();
    } else S.pending = 'x:' + id;
    render();
  }
  else if (act === 'delsess') {
    if (S.pending === 's:' + id) {
      S.sessions = S.sessions.filter(x => x.id !== id); S.pending = null; S.selIdx = null;
      enqueue(() => store.deleteSession(id));
    } else S.pending = 's:' + id;
    render();
  }
}
document.getElementById('lift').addEventListener('click', onAct);
document.getElementById('lift').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.hit')) { e.preventDefault(); onAct(e); }
});

/* ---------- boot ---------- */
(async function () {
  try {
    store = await openStore();
    const d = await store.load();
    const p = d.plan;
    S.plan = p && Array.isArray(p.A) && Array.isArray(p.P) ? p : seedPlan();
    [...S.plan.A, ...S.plan.P].forEach(ex => { if (ex.inc == null) ex.inc = seedInc(ex.id); });
    S.sessions = d.sessions.sort(cmp);
    const last = S.sessions[S.sessions.length - 1];
    if (last) S.day = last.day === 'A' ? 'P' : 'A';
    restoreDraft();
    S.ready = true;
    renderStatus(); render();
  } catch (e) {
    document.getElementById('liftApp').innerHTML = '<p class="pad">Could not load your data: ' + esc((e && e.message) || 'unknown error') + '</p>';
  }
})();
render();
