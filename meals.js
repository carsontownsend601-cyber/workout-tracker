// The meal builder, inside the add-food sheet. A meal stores copies of its items' numbers.
import { esc, saveItem, state, uid } from './food-data.js';
import { openFoodForm } from './foodform.js';
import { fmt, MEALS, mealServing, METRICS, nutrients } from './nutrition.js';
import { osu, osuItem, osuLoaded, osuLocations } from './osu.js';

const $ = id => document.getElementById(id);
export const macroLine = f => `${fmt(f.cal)} cal · P ${fmt(f.p)} · C ${fmt(f.c)} · F ${fmt(f.f)}`;
let builder = null; // { meal, items, onDone } while open
let shown = [];     // foods listed under "Add items from"

export function openBuilder(meal, onDone) {
  builder = { meal, items: meal ? meal.items.map(i => ({ ...i })) : [], onDone };
  $('bName').value = meal ? meal.name : '';
  $('bCat').value = meal && MEALS.includes(meal.cat) ? meal.cat : '';
  $('bYield').value = meal?.yield ?? 1;
  $('bSearch').value = '';
  $('bMsg').textContent = '';
  drawItems();
  drawResults();
}
function done() { const { onDone } = builder; builder = null; onDone(); }

function drawItems() {
  $('bItems').innerHTML = builder.items.length ? builder.items.map((i, n) => `<div class="bi">
    <div><div>${esc(i.name)}</div><div class="meta">${macroLine(Object.fromEntries(METRICS.map(m => [m.key, i[m.key] * i.qty])))}</div></div>
    <input type="number" min="0.1" step="any" value="${i.qty}" aria-label="Servings of ${esc(i.name)}" data-bqty="${n}">
    <button type="button" data-bedit="${n}">Edit</button>
    <button type="button" class="ghost" data-bremove="${n}" aria-label="Remove ${esc(i.name)}">&times;</button>
  </div>`).join('') : '<div class="empty">No items yet. Add some below.</div>';
  drawTotal();
}
function drawTotal() {
  const servings = +$('bYield').value;
  $('bTotal').textContent = servings > 0 ? macroLine(mealServing({ items: builder.items, yield: servings })) : '-';
}

function candidates() {
  const source = $('bSource').value;
  if (source === 'mine') return state.settings.foods.map(f => ({ name: f.name, ...nutrients(f), note: '' }));
  const menu = osu.data.locations[+source].menus[+$('bMenu').value];
  const stations = new Map(menu.items.map(([food, station]) => [food, menu.stations[station]]));
  return [...stations].map(([food, station]) => { const it = osuItem(food); return { ...it, note: [station, it.serving].filter(Boolean).join(' · ') }; });
}
function drawResults() {
  const q = $('bSearch').value.trim().toLowerCase();
  shown = candidates().filter(x => x.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
  $('bResults').innerHTML = shown.length ? shown.map((x, n) => `<button type="button" class="foodrow" data-badd="${n}"><span>${esc(x.name)}${x.est ? ' <span class="est">est.</span>' : ''}
    <span class="meta">${macroLine(x)}${x.note ? ` · ${esc(x.note)}` : ''}</span></span><b>+</b></button>`).join('') : `<div class="empty">${q ? 'No match.' : 'Nothing here yet.'}</div>`;
}

function save() {
  const name = $('bName').value.trim(), servings = +$('bYield').value;
  const problem = !name ? 'Give the meal a name.' : !builder.items.length ? 'Add at least one item.' : !(servings > 0) ? 'Servings must be more than 0.' : '';
  $('bMsg').textContent = problem;
  if (problem) return;
  saveItem('meals', { ...builder.meal, id: builder.meal?.id ?? uid(), name, cat: $('bCat').value, yield: servings, items: builder.items });
  done();
}

$('bCat').innerHTML = '<option value="">None</option>' + MEALS.map(m => `<option>${m}</option>`).join('');
$('bSource').innerHTML = '<option value="mine">My foods</option>';
osuLoaded.then(() => {
  $('bSource').insertAdjacentHTML('beforeend', `<optgroup label="OSU dining">${osuLocations().map(([l, i]) => `<option value="${i}">${esc(l.name)}</option>`).join('')}</optgroup>`);
}, () => {}); // the OSU dining tab shows this error
$('bSource').onchange = () => {
  const menus = $('bSource').value === 'mine' ? [] : osu.data.locations[+$('bSource').value].menus;
  $('bMenu').innerHTML = menus.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join('');
  $('bMenu').hidden = menus.length < 2;
  drawResults();
};
$('bMenu').onchange = drawResults;
$('bSearch').oninput = drawResults;
$('bYield').oninput = drawTotal;
$('bCancel').onclick = done;
$('bSave').onclick = save;
$('bResults').onclick = e => {
  const b = e.target.closest('[data-badd]');
  if (!b) return;
  const x = shown[+b.dataset.badd];
  builder.items.push({ name: x.name, ...nutrients(x), qty: 1 });
  drawItems();
};
$('bItems').onclick = e => {
  const { bedit, bremove } = e.target.closest('button')?.dataset ?? {};
  if (bremove) { builder.items.splice(+bremove, 1); drawItems(); }
  if (bedit) openFoodForm({ title: 'Edit meal item', item: builder.items[+bedit], onSave: item => { builder.items[+bedit] = item; drawItems(); } });
};
$('bItems').onchange = e => {
  if (e.target.dataset.bqty && +e.target.value > 0) builder.items[+e.target.dataset.bqty].qty = +e.target.value;
  drawItems();
};
