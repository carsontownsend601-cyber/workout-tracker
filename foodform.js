// The one form for a food's numbers: a new food, a saved food, or an item inside a meal.
import { MEALS, METRICS, MICROS, NUTRIENTS } from './nutrition.js';

const $ = id => document.getElementById(id);
const form = $('foodForm');
let current = null; // { item, details, onSave } while open

// `details` shows category and grams per serving. `choice` shows "Save to my foods". onSave gets (food, save).
export function openFoodForm({ title, item, details, choice, note, onSave }) {
  const f = form.elements;
  current = { item, details, onSave };
  $('foodDialogTitle').textContent = title;
  $('foodWhy').textContent = note || '';
  $('foodDetails').hidden = !details;
  $('foodSaveWrap').hidden = !choice;
  f.save.checked = true;
  f.name.value = item.name;
  f.cat.value = MEALS.includes(item.cat) ? item.cat : '';
  f.servingG.value = item.servingG ?? '';
  for (const n of NUTRIENTS) f[n.key].value = item[n.key] ?? '';
  $('foodDialog').classList.add('open');
  f.name.focus();
}
function close() { current = null; $('foodDialog').classList.remove('open'); }

form.elements.cat.innerHTML = '<option value="">None</option>' + MEALS.map(m => `<option>${m}</option>`).join('');
$('foodCancel').onclick = close;
form.onsubmit = e => {
  e.preventDefault();
  const f = form.elements, { item, details, onSave } = current, food = { ...item, name: f.name.value.trim() };
  if (!food.name) { f.name.value = ''; form.reportValidity(); return; }
  for (const n of METRICS) food[n.key] = +f[n.key].value;
  for (const n of MICROS) food[n.key] = f[n.key].value === '' ? null : +f[n.key].value;
  if (details) {
    food.cat = f.cat.value;
    if (+f.servingG.value > 0) food.servingG = +f.servingG.value; else delete food.servingG;
  }
  close();
  onSave(food, f.save.checked);
};
