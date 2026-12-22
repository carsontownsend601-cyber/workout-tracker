// The sheet for choosing an exercise from the library, or making a new one.
import { data, esc } from './lift-data.js';
import { findExercises, MUSCLES, DEFAULT_REPS, DEFAULT_INC } from './library.js';

const $ = id => document.getElementById(id);
const form = $('newExercise');
let ask = null; // { exclude, primary, resolve } while open

function drawList() {
  const { same, other } = findExercises(data.library, { query: $('pickSearch').value, ...ask });
  const rows = list => list.map(([id, e]) => `<button type="button" data-pick="${esc(id)}"><b>${esc(e.name)}</b><span class="note">${esc(e.primary.join(', '))}</span></button>`).join('');
  $('pickList').innerHTML = (same.length ? `<h3>Same muscle</h3>${rows(same)}` : '')
    + (other.length ? `<h3>${same.length ? 'Everything else' : 'Your exercises'}</h3>${rows(other)}` : '')
    + (same.length + other.length ? '' : '<p class="note">No match. Make it with New exercise.</p>');
}
function showNew(on) {
  form.hidden = !on; $('pickExisting').hidden = on;
  if (on) { form.reset(); form.elements.name.value = $('pickSearch').value.trim(); form.elements.muscle.value = ask.primary[0] || ''; $('pickMsg').textContent = ''; form.elements.name.focus(); }
}
function finish(result) { $('picker').classList.remove('open'); ask.resolve(result); ask = null; }

// Resolves to an exercise id with its library entry, or null when closed. `isNew` marks one to save.
export function pickExercise(title, { exclude, primary }) {
  $('pickTitle').textContent = title;
  $('pickSearch').value = '';
  $('picker').classList.add('open');
  return new Promise(resolve => { ask = { exclude, primary, resolve }; showNew(false); drawList(); });
}

form.elements.muscle.innerHTML = '<option value="">Not set</option>' + MUSCLES.map(m => `<option>${m}</option>`).join('');
form.elements.reps.placeholder = DEFAULT_REPS;
$('pickSearch').oninput = drawList;
$('pickNew').onclick = () => showNew(true);
$('pickBack').onclick = () => showNew(false);
$('pickClose').onclick = () => finish(null);
$('picker').onclick = e => { if (e.target === $('picker')) finish(null); };
$('pickList').onclick = e => {
  const b = e.target.closest('[data-pick]');
  if (b) finish({ id: b.dataset.pick, entry: data.library[b.dataset.pick], isNew: false });
};
form.onsubmit = e => {
  e.preventDefault();
  const f = form.elements, name = f.name.value.trim();
  if (Object.values(data.library).some(x => x.name.toLowerCase() === name.toLowerCase())) { $('pickMsg').textContent = `You already have "${name}". Go back and pick it.`; return; }
  finish({
    id: 'x-' + Math.random().toString(36).slice(2, 8), isNew: true,
    entry: { name, uni: f.uni.checked, reps: f.reps.value.trim() || DEFAULT_REPS, inc: +f.inc.value || DEFAULT_INC, primary: f.muscle.value ? [f.muscle.value] : [], secondary: [] }
  });
};
