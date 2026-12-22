// Weekly working sets per muscle: the body map with a list, and a page for each muscle.
import { data, exLink, nameOf, onLoaded, today, sd, fmt } from './lift-data.js';
import { muscleSets, PRIMARY, SECONDARY, shiftKey, weekSets, weekStart } from './stats.js';
import { MUSCLES } from './library.js';
import { bodyMap } from './bodymap.js';

const el = document.getElementById('muscles');
const S = { muscle: null, week: weekStart(today()) };
const setsIn = monday => muscleSets(data.sessions, data.library, monday);
const count = n => `${fmt(n)} ${n === 1 ? 'set' : 'sets'}`;

function weekBar() {
  const now = weekStart(today()), name = S.week === now ? 'This week' : S.week === shiftKey(now, -7) ? 'Last week' : `Week of ${sd(S.week)}`;
  return `<div class="weekbar"><button class="ghost" data-week="-7" aria-label="Previous week">←</button>
    <div><b>${name}</b><span class="muted small">${sd(S.week)} to ${sd(shiftKey(S.week, 6))}</span></div>
    <button class="ghost" data-week="7" aria-label="Next week"${S.week === now ? ' disabled' : ''}>→</button></div>`;
}
// More sets is not the same as beating last time, so these arrows are never green or red.
function change(now, before) {
  const d = now - before;
  return `<span class="muted">${d > 0 ? `▲ ${fmt(d)}` : d < 0 ? `▼ ${fmt(-d)}` : '='}</span>`;
}

function unassigned() {
  const list = Object.entries(data.library).filter(([, e]) => !e.primary.length && !e.secondary.length);
  return list.length ? `<h2 class="sec">Assign muscles</h2><p class="muted small">These are not counted until you pick their muscles.</p>
    <ul class="hist">${list.map(([id, e]) => `<li>${exLink(id, nameOf(e))}</li>`).join('')}</ul>` : '';
}

function overview() {
  const now = setsIn(S.week), before = setsIn(shiftKey(S.week, -7));
  return `${weekBar()}<div class="panel">${bodyMap(now)}</div>
    <h2 class="sec">Sets per muscle</h2><p class="muted small">Change is against the week before. Secondary muscles count half.</p>
    <ul class="hist">${MUSCLES.map(m => `<li><a class="exlink" href="#progress/muscles/${encodeURIComponent(m)}">${m}</a><span class="setcount"><b>${fmt(now[m] || 0)}</b>${change(now[m] || 0, before[m] || 0)}</span></li>`).join('')}</ul>
    ${unassigned()}`;
}

function weekBars(muscle) {
  const weeks = Array.from({ length: 8 }, (_, i) => shiftKey(S.week, (i - 7) * 7)).map(w => ({ w, n: setsIn(w)[muscle] || 0 }));
  const max = Math.max(1, ...weeks.map(x => x.n));
  return `<div class="bars" role="img" aria-label="${weeks.map(x => `Week of ${sd(x.w)}: ${count(x.n)}`).join('. ')}">${weeks.map(({ w, n }) =>
    `<div title="Week of ${sd(w)}: ${count(n)}"><b>${fmt(n)}</b><i style="height:${n / max * 120}px"></i><span>${w.slice(5).split('-').map(Number).join('/')}</span></div>`).join('')}</div>`;
}
function musclePage(muscle) {
  const sets = weekSets(data.sessions, S.week), hits = Object.entries(data.library)
    .map(([id, e]) => ({ id, name: nameOf(e), primary: e.primary.includes(muscle), hit: e.primary.includes(muscle) || e.secondary.includes(muscle), n: sets[id] || 0 }))
    .filter(x => x.hit).sort((a, b) => b.primary - a.primary || b.n - a.n || a.name.localeCompare(b.name));
  return `<p><a class="back" href="#progress/muscles">← All muscles</a></p><h2 class="ex-title">${muscle}</h2>${weekBar()}
    <h2 class="sec">Sets, 8 weeks</h2><div class="panel">${weekBars(muscle)}</div>
    <h2 class="sec">Exercises</h2>${hits.length ? `<ul class="hist">${hits.map(x => `<li><span>${exLink(x.id, x.name)}<span class="muted small">${x.primary ? 'Primary' : 'Secondary, counts half'}</span></span>
      <span class="setcount"><b>${fmt(x.n * (x.primary ? PRIMARY : SECONDARY))}</b></span></li>`).join('')}</ul>` : '<p class="muted">No exercise in your library hits this muscle.</p>'}`;
}

function render() {
  if (!data.ready || el.hidden) return;
  el.innerHTML = S.muscle ? musclePage(S.muscle) : overview();
}
export function showTab(page, muscle) { S.muscle = MUSCLES.includes(muscle) ? muscle : null; render(); }
el.addEventListener('click', e => {
  const b = e.target.closest('[data-week]');
  if (b) { S.week = shiftKey(S.week, +b.dataset.week); render(); }
});
onLoaded(render);
