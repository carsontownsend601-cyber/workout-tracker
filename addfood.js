// The add-food sheet: find a food, scan it or type it in, then pick the amount.
import { addEntries, esc, onFood, removeItem, savedFoodNamed, saveFood, saveItem, state } from './food-data.js';
import { openFoodForm } from './foodform.js';
import { macroLine, openBuilder } from './meals.js';
import { fmt, MEALS, mealServing, METRICS, missingMacros, recentFoods, foodFromOff } from './nutrition.js';
import { osu, osuDayIndex, osuItem, osuLoaded, osuLocations } from './osu.js';
import { findProduct, searchUsda } from './lookup.js';
import { scan, stopScan } from './scanner.js';
import { parseKey } from './stats.js';

const $ = id => document.getElementById(id);
const sheet = $('addSheet'), amount = $('amountForm').elements;
const RECENT = 30;
// meal: the last meal picked since the sheet opened. pick: the row on the amount screen.
// usda: { groups, message } while USDA results replace the tab's list.
const S = { date: null, tab: 'recent', meal: null, rows: [], pick: null, usda: null };

function show(view) {
  if (view !== 'scan') stopScan();
  sheet.querySelectorAll('[data-view]').forEach(v => { v.hidden = v.dataset.view !== view; });
}
export function openAddFood(date) {
  Object.assign(S, { date, meal: null, usda: null });
  $('foodSearch').value = '';
  showList();
  sheet.classList.add('open');
}
function close() { stopScan(); sheet.classList.remove('open'); }
function showList() { show('list'); drawList(); }

/* ---------- lists ---------- */
// A row is { item, kind, source }. kind says what the amount screen can do with it: 'food' and 'meal' can be
// edited (source is the saved one), 'found' can be saved to My foods, 'plain' can only be logged.
const TABS = {
  recent: { empty: 'Foods you log show up here.', groups: () => [['', recentFoods(state.days, RECENT).map(item => ({ item, kind: 'plain' }))]] },
  foods: { empty: 'No saved foods yet. Add one with New food.', groups: () => byCategory(state.settings.foods.map(f => ({ item: f, kind: 'food', source: f }))) },
  meals: { empty: 'No meals yet. Tap New meal to combine foods into one.', groups: () => byCategory(state.settings.meals.map(m => ({ item: mealServing(m), kind: 'meal', source: m }))) },
  osu: { empty: 'Nothing on this menu today. Try "Show all week".', groups: osuGroups }
};
function byCategory(rows) {
  rows.sort((a, b) => a.item.name.localeCompare(b.item.name));
  return [...MEALS, ''].map(cat => [cat || 'No category', rows.filter(r => (MEALS.includes(r.item.cat) ? r.item.cat : '') === cat)]);
}
function osuGroups() {
  if (!osu.data || $('osuLoc').value === '') return [];
  const menu = osu.data.locations[+$('osuLoc').value].menus[+$('osuMenu').value], day = osuDayIndex(), groups = new Map();
  for (const [food, station, days] of menu.items) {
    if (day !== null && !$('osuAllWeek').checked && !(days & (1 << day))) continue;
    const name = menu.stations[station] || 'Other';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ item: osuItem(food), kind: 'plain' });
  }
  return [...groups];
}

const rowHtml = (row, i) => `<button type="button" class="foodrow" data-row="${i}"><span>${esc(row.item.name)}${row.item.est ? ' <span class="est" title="Not listed on Nutrislice; estimated for a typical build">est.</span>' : ''}
  <span class="meta">${macroLine(row.item)}${row.item.serving ? ` · ${esc(row.item.serving)}` : ''}</span></span></button>`;
function tabGroups(q) {
  return TABS[S.tab].groups().map(([title, rows]) => [title, rows.filter(r => r.item.name.toLowerCase().includes(q.toLowerCase()))]);
}
function emptyText(q) {
  if (S.usda) return S.usda.message;
  return S.tab === 'osu' && $('osuLoc').value === '' ? 'Pick where you are eating.' : q ? 'No match here.' : TABS[S.tab].empty;
}
function drawList() {
  const q = $('foodSearch').value.trim(), groups = (S.usda ? S.usda.groups : tabGroups(q)).filter(([, rows]) => rows.length);
  S.rows = groups.flatMap(([, rows]) => rows);
  let i = 0;
  $('foodList').innerHTML = (groups.map(([title, rows]) => (title ? `<h3>${esc(title)}</h3>` : '') + rows.map(r => rowHtml(r, i++)).join('')).join('') || `<p class="empty">${esc(emptyText(q))}</p>`)
    + (S.usda?.needsKey ? '<button type="button" data-settings>Open Settings</button>' : '')
    + (q && !S.usda ? `<button type="submit" form="foodSearchForm">Search USDA for "${esc(q)}"</button>` : '');
  $('osuControls').hidden = S.tab !== 'osu' || !!S.usda;
  $('newMeal').hidden = S.tab !== 'meals' || !!S.usda;
  $('addTabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', !S.usda && b.dataset.tab === S.tab));
}

/* ---------- USDA search ---------- */
async function runSearch(e) {
  e.preventDefault();
  const query = $('foodSearch').value.trim(), key = state.settings.usdaKey;
  if (!query) return;
  const mine = S.usda = key ? { groups: [], message: 'Searching USDA…' } : { groups: [], message: 'Food search needs a free USDA key. Paste yours in Settings.', needsKey: true };
  drawList();
  if (!key) return;
  try {
    const { basic, packaged } = await searchUsda(query, key), rows = list => list.map(item => ({ item, kind: 'found' }));
    mine.groups = [['USDA basic foods', rows(basic)], ['USDA packaged foods', rows(packaged)]];
    mine.message = `USDA has no match for "${query}".`;
  } catch (err) { mine.message = 'Search failed: ' + err.message; }
  if (S.usda === mine) drawList(); // a newer search, or a tab, may have replaced it
}

/* ---------- amount ---------- */
function defaultMeal() {
  const h = new Date().getHours();
  return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h < 21 ? 'Dinner' : 'Snack';
}
function showAmount(row) {
  const { item, kind } = S.pick = row;
  show('amount');
  $('amountName').textContent = item.name;
  $('amountServing').textContent = item.serving ? `One serving is ${item.serving}.` : item.servingG ? `One serving is ${fmt(item.servingG)} g.` : '';
  $('unitWrap').hidden = !item.servingG;
  amount.unit.value = 'servings';
  amount.qty.value = 1;
  amount.meal.value = S.meal ?? (MEALS.includes(item.cat) ? item.cat : defaultMeal());
  $('keepWrap').hidden = kind !== 'found';
  const taken = !!savedFoodNamed(item.name);
  amount.keep.checked = !taken; // saving over numbers you already have is your call
  $('keepText').textContent = taken ? 'Replace the numbers in my foods' : 'Save to my foods';
  $('amountEdit').hidden = $('amountDelete').hidden = !['food', 'meal'].includes(kind);
  drawAmount();
  amount.qty.select();
}
const servings = () => amount.unit.value === 'g' ? +amount.qty.value / S.pick.item.servingG : +amount.qty.value;
function drawAmount() {
  $('amountTotals').innerHTML = METRICS.map(m => `<div><span>${m.name}</span><b>${fmt(S.pick.item[m.key] * servings())}${m.unit}</b></div>`).join('');
}
// Switching units keeps the same amount of food.
function changeUnit() {
  const g = S.pick.item.servingG, v = +amount.qty.value;
  amount.qty.value = +(amount.unit.value === 'g' ? v * g : v / g).toFixed(2);
  drawAmount();
}
function logPick(e) {
  e.preventDefault();
  const { item } = S.pick, meal = amount.meal.value;
  addEntries(S.date, [{ ...item, qty: servings(), meal }], `Added "${item.name}" to ${meal}`);
  if (S.pick.kind === 'found' && amount.keep.checked) saveFood({ ...item, cat: meal });
  S.meal = meal;
  showList();
}

/* ---------- new and edited foods ---------- */
// Ends on the amount screen. A food with a barcode is always saved, so the next scan finds it.
function newFood(item, note) {
  openFoodForm({
    title: 'New food', item, note, details: true, choice: !item.barcode,
    onSave: (food, save) => {
      if (!save) { showAmount({ item: food, kind: 'plain' }); return; }
      const saved = saveFood(food);
      showAmount({ item: saved, kind: 'food', source: saved });
    }
  });
}
function editPick() {
  const { kind, source } = S.pick;
  if (kind === 'meal') { editMeal(source); return; }
  openFoodForm({ title: 'Edit saved food', item: source, details: true, onSave: food => { saveItem('foods', food); showAmount({ item: food, kind, source: food }); } });
}
function editMeal(meal) { show('builder'); openBuilder(meal, showList); }
function deletePick() { removeItem(S.pick.kind + 's', S.pick.source.id); showList(); }

/* ---------- barcode ---------- */
async function startScan() {
  show('scan');
  $('scanMsg').textContent = 'Point the camera at a barcode.';
  try {
    const barcode = await scan($('scanVideo'));
    if (barcode) await openBarcode(barcode);
  } catch (e) {
    $('scanMsg').textContent = e.name === 'NotAllowedError' ? 'The camera is blocked for this site. Allow it in your browser settings.' : 'Scan failed: ' + e.message;
  }
}
const scanning = () => sheet.classList.contains('open') && !sheet.querySelector('[data-view=scan]').hidden;
async function openBarcode(barcode) {
  const mine = state.settings.foods.find(f => f.barcode === barcode);
  if (mine) { showAmount({ item: mine, kind: 'food', source: mine }); return; }
  $('scanMsg').textContent = `Looking up ${barcode}…`;
  const product = await findProduct(barcode);
  if (!scanning()) return; // closed while looking it up
  const food = product && { ...foodFromOff(product), barcode }, missing = food ? missingMacros(food) : [];
  if (food?.name && !missing.length) { showAmount({ item: food, kind: 'found' }); return; }
  showList();
  newFood(food || { name: '', barcode }, !product ? `Open Food Facts has no product for barcode ${barcode}. Type in the label.`
    : `Open Food Facts is missing ${missing.length ? missing.join(', ') : 'the name'} for this product. Check the label.`);
}

/* ---------- events ---------- */
$('addTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { S.tab = b.dataset.tab; S.usda = null; drawList(); } };
$('foodSearch').oninput = () => { S.usda = null; drawList(); };
$('foodSearchForm').onsubmit = runSearch;
$('foodList').onclick = e => {
  const b = e.target.closest('[data-row]');
  if (b) showAmount(S.rows[+b.dataset.row]);
  if (e.target.closest('[data-settings]')) $('openSettings').click();
};
$('newFood').onclick = () => newFood({ name: $('foodSearch').value.trim() });
$('newMeal').onclick = () => editMeal(null);
$('scanOpen').onclick = startScan;
$('addClose').onclick = close;
sheet.onclick = e => { if (e.target === sheet) close(); };
window.addEventListener('hashchange', close);
sheet.querySelectorAll('[data-back]').forEach(b => { b.onclick = showList; });
$('amountForm').onsubmit = logPick;
amount.qty.oninput = drawAmount;
$('unitWrap').onchange = changeUnit;
$('amountEdit').onclick = editPick;
$('amountDelete').onclick = deletePick;
amount.meal.innerHTML = MEALS.map(m => `<option>${m}</option>`).join('');
onFood(() => { if (sheet.classList.contains('open') && !sheet.querySelector('[data-view=list]').hidden) drawList(); });

$('osuLoc').onchange = () => {
  const menus = $('osuLoc').value === '' ? [] : osu.data.locations[+$('osuLoc').value].menus;
  $('osuMenu').innerHTML = menus.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join('');
  $('osuMenuWrap').hidden = menus.length < 2;
  const now = menus.findIndex(m => m.name.toLowerCase().includes(defaultMeal().toLowerCase()));
  if (now >= 0) $('osuMenu').value = now;
  drawList();
};
$('osuMenu').onchange = $('osuAllWeek').onchange = drawList;
osuLoaded.then(() => {
  $('osuLoc').insertAdjacentHTML('beforeend', osuLocations().map(([l, i]) => `<option value="${i}">${esc(l.name)}</option>`).join(''));
  const pulled = parseKey(osu.data.pulled).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  $('osuNote').textContent = `Numbers from OSU's Nutrislice menus, pulled ${pulled}. Items marked "est." had no numbers listed and are estimated for a typical build.`
    + (osuDayIndex() === null ? ' This snapshot is from a past week, so menus may have changed.' : '');
}, e => { $('osuNote').textContent = 'Could not load OSU menus: ' + e.message; $('osuLoc').disabled = true; });
