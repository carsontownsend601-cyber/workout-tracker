// One exercise: its chart, best weights, full history and muscles. Opened from any exercise name.
import { data, exInfo, nameOf, onLoaded, rangeOf, saveLibraryEntries, today, sd, fmt, esc, setText, setsText } from './lift-data.js';
import { bestByReps, bestE1rm, isUni, parseKey, prFlags, setResults, setsBefore, shiftKey, topWeight, volume, workingSets } from './stats.js';
import { MUSCLES } from './library.js';

const METRICS = {
  top: { label: 'Top weight', value: sets => topWeight(sets) },
  e1rm: { label: 'Est. 1RM', perSide: true, value: (sets, side) => Math.round(bestE1rm(sets, side) * 10) / 10 },
  vol: { label: 'Volume', perSide: true, value: (sets, side) => volume(sets, side) }
};
const RANGES = { '4W': 28, '12W': 84, '6M': 182, All: null };
const el = document.getElementById('exercise');
const S = { id: null, metric: 'e1rm', range: '12W', picked: null, editing: false };

/* ---------- chart ---------- */
function niceTicks(min, max) {
  const raw = (max - min) / 4, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}
const logged = () => data.sessions.filter(s => s.entries[S.id] && workingSets(s.entries[S.id].sets).length);

// Points in the chosen range: { date, sets, values, pr }. A unilateral lift has a value per side.
function points() {
  const metric = METRICS[S.metric], days = RANGES[S.range], from = days ? shiftKey(today(), -days) : '';
  const list = logged(), sides = metric.perSide && list.some(s => s.entries[S.id].sets.some(isUni)) ? ['L', 'R'] : [undefined];
  return list.filter(s => s.date > from).map(s => {
    const { sets } = s.entries[S.id];
    return { date: s.date, sets, values: sides.map(side => metric.value(sets, side)), pr: prFlags(sets, setsBefore(data.sessions, S.id, s.date)).some(Boolean) };
  });
}
function scales(pts, width) {
  const H = 230, L = 46, R = 14, T = 14, B = 28, all = pts.flatMap(p => p.values);
  const lo0 = Math.min(...all), hi0 = Math.max(...all), pad = (hi0 - lo0) * 0.12 || Math.max(hi0 * 0.05, 2);
  const ticks = niceTicks(Math.max(0, lo0 - pad), hi0 + pad), lo = ticks[0], hi = ticks[ticks.length - 1];
  const t = p => parseKey(p.date).getTime(), t0 = t(pts[0]), span = t(pts[pts.length - 1]) - t0;
  return { H, L, R, B, ticks, x: p => span ? L + 8 + (t(p) - t0) / span * (width - L - R - 8) : (L + width - R) / 2, y: v => T + (hi - v) / (hi - lo) * (H - T - B) };
}
// Dates to label: always the ends, then others only where there is room.
function dateLabels(pts, x) {
  const out = [pts[0]], last = pts[pts.length - 1];
  for (const p of pts) if (x(p) - x(out[out.length - 1]) > 76 && x(last) - x(p) > 76) out.push(p);
  return x(last) - x(pts[0]) > 60 ? [...out, last] : [last];
}
function chartSvg(pts, picked, width) {
  const { H, L, R, B, ticks, x, y } = scales(pts, width);
  const grid = ticks.map(v => `<line class="gl" x1="${L}" x2="${width - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('');
  const lines = pts[0].values.map((_, k) => `<path class="ln${k ? ' right' : ''}" d="${pts.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p.values[k]).toFixed(1)}`).join('')}"/>`).join('');
  const cross = `<line class="cross" x1="${x(picked)}" x2="${x(picked)}" y1="14" y2="${H - B}"/>`;
  const dots = pts.map(p => p.values.map((v, k) => `<circle class="pt${k ? ' right' : ''}${p.pr && v === Math.max(...p.values) ? ' pr-pt' : ''}" cx="${x(p).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${p === picked ? 6.5 : 4}"/>`).join('')).join('');
  const labels = dateLabels(pts, x).map(p => `<text class="ax" x="${x(p)}" y="${H - 8}" text-anchor="${pts.length > 1 && p === pts[pts.length - 1] ? 'end' : pts.length > 1 && p === pts[0] ? 'start' : 'middle'}">${sd(p.date)}</text>`).join('');
  return `<svg class="chart" tabindex="0" viewBox="0 0 ${width} ${H}" height="${H}" role="img" aria-label="${METRICS[S.metric].label}, ${pts.length} sessions. Left and right arrows move between them.">${grid}${cross}${lines}${dots}${labels}</svg>`;
}
const valueText = values => values.length > 1 ? `left ${fmt(values[0])} lb, right ${fmt(values[1])} lb` : `${fmt(values[0])} lb`;

function drawChart() {
  const box = document.getElementById('exChart');
  if (!box) return;
  const pts = points(), keepFocus = box.contains(document.activeElement);
  if (!pts.length) { box.innerHTML = '<p class="muted pad">No sessions in this range.</p>'; document.getElementById('exPicked').innerHTML = ''; return; }
  const picked = pts.find(p => p.date === S.picked) || pts[pts.length - 1];
  box.innerHTML = chartSvg(pts, picked, box.clientWidth)
    + `<div class="clegend">${pts[0].values.length > 1 ? '<span><i class="solid"></i>Left</span><span><i class="dash"></i>Right</span>' : ''}${pts.some(p => p.pr) ? '<span><i class="dot"></i>PR session</span>' : ''}</div>`;
  document.getElementById('exPicked').innerHTML = `<b>${sd(picked.date)}</b> ${METRICS[S.metric].label}: <b>${valueText(picked.values)}</b><br><span class="muted">${setsText(picked.sets)}</span>`;
  if (keepFocus) box.querySelector('svg').focus();
}
function pickNearest(e) {
  const box = document.getElementById('exChart');
  if (!box?.contains(e.target)) return;
  const pts = points();
  if (!pts.length) return;
  const { x } = scales(pts, box.clientWidth), at = e.clientX - box.getBoundingClientRect().left;
  const near = pts.reduce((a, b) => Math.abs(x(b) - at) < Math.abs(x(a) - at) ? b : a);
  if (near.date !== S.picked) { S.picked = near.date; drawChart(); }
}
function pickByKey(e) {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || !e.target.matches('svg.chart')) return;
  e.preventDefault();
  const pts = points(), i = pts.findIndex(p => p.date === S.picked), next = pts[(i < 0 ? pts.length - 1 : i) + by];
  if (next) { S.picked = next.date; drawChart(); }
}

/* ---------- page ---------- */
const segment = (act, options, on, label) => `<div class="seg" role="group" aria-label="${label}">${options.map(([v, text]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${v === on}">${text}</button>`).join('')}</div>`;

function bestTable() {
  return `<h2 class="sec">Best weight by reps</h2>${exInfo(S.id).uni ? '<p class="muted small">Reps count when both sides reach them.</p>' : ''}<table class="best"><thead><tr><th>Reps</th><th>Weight</th><th>Date</th></tr></thead><tbody>${bestByReps(data.sessions, S.id)
    .map(b => `<tr><td>${b.reps}</td><td>${fmt(b.set.w)} lb</td><td>${sd(b.date)}</td></tr>`).join('')}</tbody></table>`;
}
const ARROWS = { up: '▲', match: '=', down: '▼' }, WORDS = { up: 'up', match: 'matched', down: 'down' };
function historyRow(s) {
  const { sets } = s.entries[S.id], results = setResults(s, data.sessions, S.id, rangeOf(S.id)), prs = prFlags(sets, setsBefore(data.sessions, S.id, s.date));
  return `<li><div><span class="what">${sd(s.date)}</span><div class="setline">${sets.map((x, i) =>
    `<span>${setText(x)}${results[i] ? ` <span class="${results[i]}" title="${WORDS[results[i]]}">${ARROWS[results[i]]}</span>` : ''}${prs[i] ? ' <span class="pr">PR</span>' : ''}</span>`).join('')}</div>
    ${s.notes?.[S.id] ? `<p class="lastnote">${esc(s.notes[S.id])}</p>` : ''}</div></li>`;
}

function muscleSection() {
  const { primary, secondary } = data.library[S.id];
  if (!S.editing) return `<h2 class="sec">Muscles</h2><div class="muscle-line"><span>${primary.length + secondary.length
    ? `${primary.map(esc).join(', ') || 'No primary'}${secondary.length ? ` <span class="muted">and ${secondary.map(esc).join(', ')}</span>` : ''}` : '<span class="muted">None assigned</span>'}</span><button class="ghost" data-act="muscles">Edit</button></div>`;
  const state = m => primary.includes(m) ? 'primary' : secondary.includes(m) ? 'secondary' : 'off';
  return `<h2 class="sec">Muscles</h2><p class="muted small">Tap once for primary, twice for secondary, a third time to clear.</p>
    <div class="chips">${MUSCLES.map(m => `<button data-act="muscle" data-v="${m}" class="${state(m)}">${m}${{ primary: '<small>primary</small>', secondary: '<small>secondary</small>', off: '' }[state(m)]}</button>`).join('')}</div>
    <button class="ghost" data-act="muscles">Done</button>`;
}

function render() {
  if (!data.ready || el.hidden) return;
  const info = exInfo(S.id);
  if (!info) { el.innerHTML = '<p class="muted pad">That exercise is not in your library.</p>'; return; }
  const list = logged();
  el.innerHTML = `<h2 class="ex-title">${esc(nameOf(info))}</h2><p class="muted small">${esc(info.reps)} reps${info.uni ? ', unilateral' : ''}</p>
    ${list.length ? `${segment('metric', Object.entries(METRICS).map(([k, m]) => [k, m.label]), S.metric, 'Metric')}
      <div class="panel" id="exChart"></div>
      ${segment('range', Object.keys(RANGES).map(k => [k, k]), S.range, 'Range')}
      <p class="detail" id="exPicked"></p>` : '<p class="muted pad">No sets logged yet.</p>'}
    ${muscleSection()}
    ${list.length ? `${bestTable()}<h2 class="sec">History</h2><ul class="hist">${data.sessions.filter(s => s.entries[S.id]).reverse().map(historyRow).join('')}</ul>` : ''}`;
  drawChart();
}
export function showTab(page, id) {
  if (id !== S.id) { S.id = id; S.picked = null; }
  const entry = data.library[id];
  S.editing = !!entry && !entry.primary.length && !entry.secondary.length;
  render();
}

function cycleMuscle(m) {
  const entry = data.library[S.id], without = list => list.filter(x => x !== m);
  const wasPrimary = entry.primary.includes(m), wasSecondary = entry.secondary.includes(m);
  const primary = without(entry.primary), secondary = without(entry.secondary);
  if (wasPrimary) secondary.push(m); else if (!wasSecondary) primary.push(m);
  saveLibraryEntries({ [S.id]: { ...entry, primary, secondary } });
}
const ACTIONS = {
  metric: v => { S.metric = v; },
  range: v => { S.range = v; S.picked = null; },
  muscles: () => { S.editing = !S.editing; },
  muscle: cycleMuscle
};
el.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) { ACTIONS[b.dataset.act](b.dataset.v); render(); }
});
el.addEventListener('pointerdown', pickNearest);
el.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pickNearest(e); });
el.addEventListener('keydown', pickByKey);
window.addEventListener('resize', () => { if (!el.hidden) drawChart(); });
onLoaded(() => { if (!el.hidden) showTab('exercise', S.id); });
