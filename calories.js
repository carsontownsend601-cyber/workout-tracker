import { F, fs, userCol } from "./firebase.js";

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
const METRICS = [
  { key: "cal", name: "Calories", unit: "", color: "var(--cal)" },
  { key: "p", name: "Protein", unit: "g", color: "var(--p)" },
  { key: "c", name: "Carbs", unit: "g", color: "var(--c)" },
  { key: "f", name: "Fat", unit: "g", color: "var(--f)" },
];
// kind "min": a goal to reach. kind "max": a limit to stay under.
const MICROS = [
  { key: "fib", name: "Fiber", unit: "g", kind: "min" },
  { key: "sug", name: "Sugar", unit: "g", kind: "max" },
  { key: "na", name: "Sodium", unit: "mg", kind: "max" },
  { key: "sat", name: "Sat fat", unit: "g", kind: "max" },
  { key: "k", name: "Potassium", unit: "mg", kind: "min" },
  { key: "chol", name: "Cholesterol", unit: "mg", kind: "max" },
];
const NUTRIENTS = [...METRICS, ...MICROS];

const state = {
  settings: null,        // { targets: {cal,p,c,f} | null, foods: [] }
  days: new Map(),       // dateKey -> entries[]
  water: new Map(),      // dateKey -> oz amounts[]
  date: dateKey(new Date()),
  ready: false,
};

// ---------- helpers ----------
function dateKey(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function parseKey(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); }
function shiftKey(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }
function round(n) { return Math.round(n * 10) / 10; }
function fmt(n) { return Number.isInteger(round(n)) ? String(round(n)) : round(n).toFixed(1); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
// Micros may be null (unknown); they count as 0 and the item is tallied in t.missing.
function sum(entries) {
  const t = { missing: 0 };
  for (const n of NUTRIENTS) t[n.key] = 0;
  for (const e of entries) {
    for (const n of NUTRIENTS) t[n.key] += (e[n.key] ?? 0) * e.qty;
    if (MICROS.some(n => e[n.key] == null)) t.missing++;
  }
  return t;
}
// Copy every nutrient field from an object, keeping unknown micros as null.
function nutrients(o) {
  const out = {};
  for (const n of NUTRIENTS) out[n.key] = o[n.key] ?? null;
  return out;
}
function $(id) { return document.getElementById(id); }

function setBanner(text, isError) {
  const b = $("banner");
  if (!text) { b.hidden = true; return; }
  b.hidden = false; b.textContent = text; b.className = "banner" + (isError ? " err" : "");
}

// ---------- storage ----------
let col = null; // users/{uid}/cal
function settingsRef() { return F.doc(col, "settings"); }
function dayRef(k) { return F.doc(col, "day-" + k); }

const queues = {};
function writeDoc(ref, data) {
  const prev = queues[ref.path] || Promise.resolve();
  const next = prev.then(() => F.setDoc(ref, data)).catch(e => {
    if (e && e.code === "quota_exceeded") setBanner("Storage is full. Delete some old entries to keep logging.", true);
    else setBanner("Could not save: " + (e && e.message ? e.message : e), true);
  });
  queues[ref.path] = next;
  return next;
}

function saveSettings(patch) {
  const base = state.settings || { targets: null, foods: [] };
  const next = {
    ...base,
    foods: base.foods.map(f => ({ ...f })),
    meals: (base.meals || []).map(m => ({ ...m, items: m.items.map(i => ({ ...i })) })),
    ...patch,
  };
  state.settings = next;
  render();
  return writeDoc(settingsRef(), next);
}

function saveDay(k, entries) {
  state.days.set(k, entries);
  render();
  return writeDoc(dayRef(k), { date: k, entries, water: state.water.get(k) || [] });
}

// Water is a list of amounts in oz, so the last add can be undone.
function saveWater(k, water) {
  state.water.set(k, water);
  render();
  return writeDoc(dayRef(k), { date: k, entries: state.days.get(k) || [], water });
}

// ---------- actions ----------
function addEntry(item, qty, meal) {
  const k = state.date, id = uid();
  const entries = (state.days.get(k) || []).map(e => ({ ...e }));
  entries.push({ id, name: item.name, ...nutrients(item), qty, meal });
  saveDay(k, entries);
  showToast(`Added "${item.name}" to ${meal}`, () =>
    saveDay(k, (state.days.get(k) || []).filter(e => e.id !== id).map(e => ({ ...e }))));
}

// ---------- undo ----------
// One undo slot: the most recent delete. Shown as a toast for 8 seconds.
let undoTimer = null;
function offerUndo(label, restore) { showToast(`Deleted ${label}`, restore); }
function showToast(text, restore) {
  clearTimeout(undoTimer);
  $("toastText").textContent = text;
  $("toast").hidden = false;
  $("toastUndo").onclick = () => { hideToast(); restore(); };
  undoTimer = setTimeout(hideToast, 8000);
}
function hideToast() { clearTimeout(undoTimer); $("toast").hidden = true; }

// Put an item back at its old position in a list.
function insertAt(list, idx, item) { const out = list.slice(); out.splice(Math.min(idx, out.length), 0, item); return out; }

function removeEntry(id) {
  const k = state.date;
  const list = state.days.get(k) || [];
  const idx = list.findIndex(e => e.id === id);
  const removed = list[idx];
  saveDay(k, list.filter(e => e.id !== id).map(e => ({ ...e })));
  offerUndo(`"${removed.name}" from the log`, () =>
    saveDay(k, insertAt((state.days.get(k) || []).map(e => ({ ...e })), idx, removed)));
}

function removeFood(id) {
  const idx = state.settings.foods.findIndex(f => f.id === id);
  const removed = state.settings.foods[idx];
  saveSettings({ foods: state.settings.foods.filter(f => f.id !== id).map(f => ({ ...f })) });
  offerUndo(`"${removed.name}" from My foods`, () =>
    saveSettings({ foods: insertAt(state.settings.foods.map(f => ({ ...f })), idx, removed) }));
}

function copyMeals() { return state.settings.meals.map(m => ({ ...m, items: m.items.map(i => ({ ...i })) })); }

function removeMeal(id) {
  const idx = state.settings.meals.findIndex(m => m.id === id);
  const removed = state.settings.meals[idx];
  saveSettings({ meals: copyMeals().filter(m => m.id !== id) });
  offerUndo(`"${removed.name}" from My meals`, () => saveSettings({ meals: insertAt(copyMeals(), idx, removed) }));
}

// ---------- render ----------
function render() {
  const today = dateKey(new Date());
  const d = parseKey(state.date);
  $("dateLabel").textContent = state.date === today ? "Today" :
    d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  $("next").disabled = state.date >= today;
  $("today").disabled = state.date === today;

  const controlsOn = state.ready;
  document.querySelectorAll("#addForm button, #editTargets").forEach(b => b.disabled = !controlsOn);

  renderTotals();
  renderSaved();
  renderMeals();
  renderOsu();
  renderLog();
  renderHistory();
  renderWeight();
  renderWater();
}

const WATER_DEFAULT = 128; // 1 gallon
function waterGoal() { return (state.settings && state.settings.waterGoal) || WATER_DEFAULT; }
function waterOz(k) { return (state.water.get(k) || []).reduce((a, b) => a + b, 0); }

function renderWater() {
  const oz = waterOz(state.date), goal = waterGoal();
  $("waterNum").textContent = `${fmt(oz)} / ${fmt(goal)} oz`;
  $("waterSub").textContent = oz >= goal ? "Goal met" : `${fmt(goal - oz)} oz to go (${Math.round(oz / goal * 100)}%)`;
  if (document.activeElement !== $("waterGoal")) $("waterGoal").value = goal;
  $("waterForm").querySelectorAll("button").forEach(b => b.disabled = !state.ready);
  $("waterUndo").disabled = !state.ready || !(state.water.get(state.date) || []).length;
}

function addWater(oz) {
  if (!(oz > 0)) return;
  saveWater(state.date, [...(state.water.get(state.date) || []), round(oz)]);
}

function renderTotals() {
  const entries = state.days.get(state.date) || [];
  const t = sum(entries);
  const targets = state.settings && state.settings.targets;
  const cg = targets ? targets.cal : null;
  const cpct = cg ? Math.min(100, t.cal / cg * 100) : 0;
  const cover = cg != null && t.cal > cg;
  const R = 34, C = 2 * Math.PI * R;
  const hero = `<div class="hero">
      <div>
        <div class="hero-label">Calories ${cover ? "over" : "left"}</div>
        <div class="hero-num${cover ? " over" : ""}">${cg == null ? "-" : fmt(Math.abs(cg - t.cal))}</div>
      </div>
      <svg class="ring" viewBox="0 0 80 80" role="img" aria-label="${Math.round(cpct)}% of calorie goal">
        <circle cx="40" cy="40" r="${R}" class="ring-bg"/>
        <circle cx="40" cy="40" r="${R}" class="ring-fg${cover ? " over" : ""}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - cpct / 100)}" transform="rotate(-90 40 40)"/>
        <text x="40" y="45" text-anchor="middle">${Math.round(cg ? t.cal / cg * 100 : 0)}%</text>
      </svg>
    </div>
    <div class="hero-stats">
      <div><span>Goal</span><b>${cg == null ? "-" : fmt(cg)}</b></div>
      <div><span>Eaten</span><b>${fmt(t.cal)}</b></div>
      <div><span>${cover ? "Over" : "Left"}</span><b>${cg == null ? "-" : fmt(Math.abs(cg - t.cal))}</b></div>
    </div>`;
  // Row of small rings: protein, carbs, fat, then water.
  const small = [
    ...METRICS.filter(m => m.key !== "cal").map(m => ({ name: m.name, val: t[m.key], goal: targets ? targets[m.key] : null, unit: m.unit, color: m.color, overIsBad: true })),
    { name: "Water", val: waterOz(state.date), goal: waterGoal(), unit: " oz", color: "var(--water)", overIsBad: false },
  ];
  const r = 26, c = 2 * Math.PI * r;
  const rings = small.map(x => {
    const pct = x.goal ? Math.min(100, x.val / x.goal * 100) : 0;
    const over = x.overIsBad && x.goal != null && x.val > x.goal;
    const col = over ? "var(--over)" : x.color;
    return `<div class="mring">
      <svg viewBox="0 0 64 64" role="img" aria-label="${x.name}: ${fmt(x.val)}${x.unit}${x.goal != null ? ` of ${fmt(x.goal)}${x.unit}` : ""}">
        <circle cx="32" cy="32" r="${r}" class="ring-bg"/>
        <circle cx="32" cy="32" r="${r}" fill="none" stroke="${col}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 32 32)"/>
        <text x="32" y="37" text-anchor="middle">${Math.round(pct)}%</text>
      </svg>
      <div class="mring-name">${x.name}</div>
      <div class="mring-val${over ? " over" : ""}"><b>${fmt(x.val)}</b>${x.goal != null ? `/${fmt(x.goal)}` : ""}${x.unit.trim()}</div>
    </div>`;
  }).join("");
  $("totals").innerHTML = hero + `<div class="mrings">${rings}</div>`;
  $("microTotals").innerHTML = MICROS.map(m => {
    const goal = targets ? targets[m.key] : null;
    const pct = goal ? Math.min(100, (t[m.key] / goal) * 100) : 0;
    const over = m.kind === "max" && goal != null && t[m.key] > goal;
    const met = m.kind === "min" && goal != null && t[m.key] >= goal;
    const left = goal == null ? "No target set" :
      m.kind === "min" ? (met ? "Goal met" : `${fmt(goal - t[m.key])}${m.unit} to go`) :
      over ? `${fmt(t[m.key] - goal)}${m.unit} over` : `${fmt(goal - t[m.key])}${m.unit} left`;
    return `<div class="metric">
      <div class="name">${m.name} <span class="kind">${m.kind === "min" ? "goal" : "limit"}</span></div>
      <div class="num small">${fmt(t[m.key])}${m.unit}${goal != null ? ` <small>/ ${fmt(goal)}${m.unit}</small>` : ""}</div>
      <div class="bar"><i style="width:${pct}%; background:${over ? "var(--over)" : met ? "var(--c)" : "var(--muted)"}"></i></div>
      <div class="left${over ? " over" : ""}">${left}</div>
    </div>`;
  }).join("");
  const overCount = MICROS.filter(m => m.kind === "max" && targets && targets[m.key] != null && t[m.key] > targets[m.key]).length;
  const metCount = MICROS.filter(m => m.kind === "min" && targets && targets[m.key] != null && t[m.key] >= targets[m.key]).length;
  $("microSummary").textContent = !targets || targets.fib == null ? "" :
    [overCount ? `${overCount} over limit` : "All within limits", `${metCount}/2 goals met`].join(" · ");
  $("microNote").textContent = t.missing ? `${t.missing} logged item${t.missing === 1 ? " has" : "s have"} no micro data, so these totals may be low.` : "";
}

// Group items by their category (cat), in meal order. Items without a category go last under "No category".
function groupByCat(items) {
  const groups = [...MEALS, ""].map(cat => [cat, items.filter(i => (MEALS.includes(i.cat) ? i.cat : "") === cat)]);
  return groups.filter(([, list]) => list.length);
}
function catHeader(cat) { return `<h3 class="cat-head">${cat || "No category"}</h3>`; }
// Meal to log into: the picker's choice, or the item's own category when the picker says so.
function logMeal(pickerId, item) {
  const v = $(pickerId).value;
  return v === "cat" ? (MEALS.includes(item.cat) ? item.cat : defaultMeal()) : v;
}

function renderSaved() {
  const list = $("savedList");
  const foods = (state.settings && state.settings.foods) || [];
  const q = $("search").value.trim().toLowerCase();
  const shown = foods.filter(f => f.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  if (!foods.length) { list.innerHTML = `<div class="empty">No saved foods yet. Foods you add with "Save to my foods" checked show up here.</div>`; return; }
  if (!shown.length) { list.innerHTML = `<div class="empty">No match.</div>`; return; }
  list.innerHTML = groupByCat(shown).map(([cat, items]) => catHeader(cat) + items.map(f => `<div class="saved">
    <div><div>${esc(f.name)}</div><div class="meta">${fmt(f.cal)} cal · P ${fmt(f.p)} · C ${fmt(f.c)} · F ${fmt(f.f)}</div></div>
    <input type="number" min="0.1" step="any" value="1" aria-label="Servings" data-qty="${f.id}">
    <button class="primary" data-add="${f.id}" ${state.ready ? "" : "disabled"}>Add</button>
    <button data-editfood="${f.id}" ${state.ready ? "" : "disabled"}>Edit</button>
    <button class="ghost" data-delfood="${f.id}" title="Remove from my foods" ${state.ready ? "" : "disabled"}>&times;</button>
  </div>`).join("")).join("");
}

function renderLog() {
  const entries = state.days.get(state.date) || [];
  if (!entries.length) { $("log").innerHTML = `<div class="empty">Nothing logged for this day.</div>`; return; }
  $("log").innerHTML = MEALS.map(meal => {
    const items = entries.filter(e => e.meal === meal);
    if (!items.length) return "";
    const t = sum(items);
    return `<div class="meal">
      <h3><span>${meal}</span><span>${fmt(t.cal)} cal</span></h3>
      ${items.map(e => `<div class="entry">
        <div><div class="title">${esc(e.name)}${e.qty !== 1 ? ` <span class="meta">× ${fmt(e.qty)}</span>` : ""}</div>
        <div class="meta">${fmt(e.cal * e.qty)} cal · P ${fmt(e.p * e.qty)} · C ${fmt(e.c * e.qty)} · F ${fmt(e.f * e.qty)}</div></div>
        <button class="ghost" data-delentry="${e.id}" title="Delete" ${state.ready ? "" : "disabled"}>&times;</button>
      </div>`).join("")}
    </div>`;
  }).join("");
}

function renderHistory() {
  const today = dateKey(new Date());
  const goal = state.settings && state.settings.targets ? state.settings.targets.cal : null;
  const rows = [];
  let maxCal = goal || 1;
  for (let i = 0; i < 14; i++) {
    const k = shiftKey(today, -i);
    const t = sum(state.days.get(k) || []);
    maxCal = Math.max(maxCal, t.cal);
    rows.push({ k, t });
  }
  $("history").innerHTML = `<table>
    <thead><tr><th>Day</th><th>Calories</th><th></th><th>P</th><th>C</th><th>F</th><th>Water</th></tr></thead>
    <tbody>${rows.map(({ k, t }) => {
      const over = goal && t.cal > goal;
      const label = k === today ? "Today" : parseKey(k).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `<tr class="click" data-day="${k}">
        <td>${label}</td><td>${t.cal ? fmt(t.cal) : "-"}</td>
        <td class="histbar"><div class="bar"><i style="width:${(t.cal / maxCal) * 100}%; background:${over ? "var(--over)" : "var(--cal)"}"></i></div></td>
        <td>${t.cal ? fmt(t.p) : "-"}</td><td>${t.cal ? fmt(t.c) : "-"}</td><td>${t.cal ? fmt(t.f) : "-"}</td>
        <td>${waterOz(k) ? fmt(waterOz(k)) + " oz" : "-"}</td>
      </tr>`;
    }).join("")}</tbody></table>`;
}

// ---------- targets dialog ----------
// Draft state for the open dialog: which macros the user has typed over.
let overrides = {};

function readProfile() {
  const f = $("targetsForm").elements;
  const weight = +f.weight.value, age = +f.age.value, ft = +f.ft.value, inch = +f.in.value;
  if (!weight || !age || !ft || f.in.value === "") return null;
  return { weight, age, heightIn: ft * 12 + inch, sex: f.sex.value, activity: +f.activity.value, offset: +f.offset.value };
}

// Mifflin-St Jeor BMR times activity factor.
function maintenance(pr) {
  const kg = pr.weight * 0.453592, cm = pr.heightIn * 2.54;
  const bmr = 10 * kg + 6.25 * cm - 5 * pr.age + (pr.sex === "male" ? 5 : -161);
  return Math.round(bmr * pr.activity / 10) * 10;
}

// Protein 1 g/lb, fat 25% of calories, carbs fill the rest. Overridden values are kept.
function macrosFor(goal, pr, ov) {
  const p = ov.p != null ? ov.p : Math.round(pr.weight);
  const f = ov.f != null ? ov.f : Math.round(goal * 0.25 / 9);
  const c = ov.c != null ? ov.c : Math.max(0, Math.round((goal - p * 4 - f * 9) / 4));
  return { p, c, f };
}

// Fiber and potassium: adequate intakes for adults 19-50. Sodium 2,300 mg and sat fat 10% of calories: US Dietary Guidelines.
// Sugar 50 g and cholesterol 300 mg: common daily caps.
function microsFor(goal, pr, ov) {
  const male = pr.sex === "male";
  const auto = { fib: male ? 38 : 25, sug: 50, na: 2300, sat: Math.round(goal * 0.10 / 9), k: male ? 3400 : 2600, chol: 300 };
  const out = {};
  for (const m of MICROS) out[m.key] = ov[m.key] != null ? ov[m.key] : auto[m.key];
  return out;
}

// Full daily targets for a profile and a set of user overrides.
function targetsFor(pr, ov) {
  const goal = maintenance(pr) + pr.offset;
  return { cal: goal, ...macrosFor(goal, pr, ov), ...microsFor(goal, pr, ov) };
}

function tierFor(off) {
  if (off <= -750) return "Aggressive cut";
  if (off <= -400) return "Moderate cut";
  if (off <= -100) return "Light cut";
  if (off <= 50) return "Maintenance";
  if (off <= 300) return "Lean bulk";
  if (off <= 600) return "Moderate bulk";
  return "Aggressive bulk";
}

function updateGoal() {
  const f = $("targetsForm").elements;
  const pr = readProfile();
  const off = +f.offset.value;
  $("tierOut").textContent = tierFor(off);
  $("offsetOut").textContent = (off > 0 ? "+" : "") + off + " cal";
  const lbWeek = off * 7 / 3500;
  $("rateOut").textContent = off === 0 ? "Maintain weight" :
    `About ${lbWeek > 0 ? "+" : ""}${lbWeek.toFixed(2)} lb/week`;
  if (!pr) {
    $("maintOut").textContent = "-"; $("goalOut").textContent = "-"; $("macroNote").textContent = "";
    return null;
  }
  const maint = maintenance(pr), goal = maint + off;
  $("maintOut").textContent = maint + " cal";
  $("goalOut").textContent = goal + " cal";
  const m = macrosFor(goal, pr, overrides);
  for (const k of ["p", "c", "f"]) if (overrides[k] == null) f[k].value = m[k];
  const mi = microsFor(goal, pr, overrides);
  for (const n of MICROS) if (overrides[n.key] == null) f[n.key].value = mi[n.key];
  Object.assign(m, mi);
  const macroCal = m.p * 4 + m.c * 4 + m.f * 9;
  const diff = macroCal - goal;
  const note = $("macroNote");
  note.textContent = `Macros add up to ${macroCal} cal` + (Math.abs(diff) > 50 ? ` (${diff > 0 ? "+" : ""}${diff} vs goal)` : "");
  note.className = "note" + (Math.abs(diff) > 50 ? " warn" : "");
  return { pr, goal, m };
}

function openTargets() {
  const s = state.settings || {};
  const pr = s.profile;
  const f = $("targetsForm").elements;
  overrides = { ...(s.macroOverrides || {}) };
  f.weight.value = pr ? pr.weight : "";
  f.age.value = pr ? pr.age : "";
  f.ft.value = pr ? Math.floor(pr.heightIn / 12) : "";
  f.in.value = pr ? round(pr.heightIn % 12) : "";
  f.sex.value = pr ? pr.sex : "male";
  f.activity.value = pr ? String(pr.activity) : "1.55";
  f.offset.value = pr ? pr.offset : 0;
  for (const k of ["p", "c", "f", ...MICROS.map(n => n.key)]) f[k].value = overrides[k] != null ? overrides[k] : "";
  updateGoal();
  $("cancelTargets").hidden = !s.targets;
  $("targetsDialog").classList.add("open");
  f.weight.focus();
}
function closeTargets() { $("targetsDialog").classList.remove("open"); }

// ---------- events ----------
MEALS.forEach(m => {
  $("savedMeal").insertAdjacentHTML("beforeend", `<option>${m}</option>`);
  $("addForm").elements.meal.insertAdjacentHTML("beforeend", `<option>${m}</option>`);
});
function defaultMeal() {
  const h = new Date().getHours();
  return h < 11 ? "Breakfast" : h < 15 ? "Lunch" : h < 21 ? "Dinner" : "Snack";
}
$("addForm").elements.meal.value = defaultMeal();
$("savedMeal").insertAdjacentHTML("afterbegin", `<option value="cat">Its category</option>`);
$("savedMeal").value = "cat";

$("prev").onclick = () => { state.date = shiftKey(state.date, -1); render(); };
$("next").onclick = () => { state.date = shiftKey(state.date, 1); render(); };
$("today").onclick = () => { state.date = dateKey(new Date()); render(); };
$("editTargets").onclick = openTargets;
$("cancelTargets").onclick = closeTargets;
$("search").oninput = renderSaved;

document.querySelectorAll("#cal [data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll("#cal [data-tab]").forEach(x => x.classList.toggle("on", x === b));
  for (const t of ["new", "saved", "meals", "osu"]) $("tab-" + t).hidden = b.dataset.tab !== t;
});

$("targetsForm").addEventListener("input", e => {
  const k = e.target.name;
  if (["p", "c", "f", ...MICROS.map(n => n.key)].includes(k)) {
    if (e.target.value === "") delete overrides[k]; else overrides[k] = +e.target.value;
  }
  updateGoal();
});

$("resetMacros").onclick = () => { for (const k of ["p", "c", "f"]) delete overrides[k]; updateGoal(); };
$("resetMicros").onclick = () => { for (const n of MICROS) delete overrides[n.key]; updateGoal(); };

$("targetsForm").onsubmit = e => {
  e.preventDefault();
  const r = updateGoal();
  if (!r) return;
  saveSettings({
    profile: r.pr,
    macroOverrides: { ...overrides },
    targets: { cal: r.goal, ...r.m },
  });
  closeTargets();
};

$("addForm").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  const item = { name: f.name.value.trim(), cal: +f.cal.value, p: +f.p.value, c: +f.c.value, f: +f.f.value };
  for (const m of MICROS) item[m.key] = f[m.key].value === "" ? null : +f[m.key].value;
  if (!item.name) return;
  addEntry(item, +f.qty.value, f.meal.value);
  if (f.save.checked) {
    const foods = state.settings.foods.filter(x => x.name.toLowerCase() !== item.name.toLowerCase()).map(x => ({ ...x }));
    foods.push({ id: uid(), ...item, cat: f.meal.value });
    saveSettings({ foods });
  }
  const meal = f.meal.value, save = f.save.checked;
  e.target.reset();
  f.meal.value = meal; f.save.checked = save; f.qty.value = 1;
  f.name.focus();
};

$("savedList").onclick = e => {
  const add = e.target.closest("[data-add]");
  const del = e.target.closest("[data-delfood]");
  const edit = e.target.closest("[data-editfood]");
  if (edit) {
    const id = edit.dataset.editfood;
    openFoodEditor(state.settings.foods.find(f => f.id === id), "Edit saved food", updated =>
      saveSettings({ foods: state.settings.foods.map(f => f.id === id ? { ...f, ...updated } : { ...f }) }), true);
  } else if (add) {
    const food = state.settings.foods.find(f => f.id === add.dataset.add);
    const qty = +document.querySelector(`[data-qty="${add.dataset.add}"]`).value || 1;
    addEntry(food, qty, logMeal("savedMeal", food));
  } else if (del) removeFood(del.dataset.delfood);
};

$("log").onclick = e => {
  const del = e.target.closest("[data-delentry]");
  if (del) removeEntry(del.dataset.delentry);
};

$("history").onclick = e => {
  const row = e.target.closest("[data-day]");
  if (row) { state.date = row.dataset.day; render(); location.hash = "today"; }
};

// ---------- OSU dining ----------
// Data file: { pulled, weekStart, foods: [[name, cal, p, c, f, serving, estimated]], locations: [{name, slug, menus: [{name, stations, items: [[foodIdx, stationIdx, dayMask]]}]}] }
const osu = { data: null };

function osuItem(fi) {
  const [name, cal, p, c, f, sv, est, fib, sug, na, sat, k, chol] = osu.data.foods[fi];
  return { name, cal, p, c, f, sv, est, fib, sug, na, sat, k, chol };
}

function osuDayIndex() {
  const diff = Math.round((parseKey(dateKey(new Date())) - parseKey(osu.data.weekStart)) / 86400000);
  return diff >= 0 && diff < 7 ? diff : null;
}

function osuMenu() {
  const loc = osu.data.locations[+$("osuLoc").value];
  return loc.menus[+$("osuMenu").value];
}

function renderOsu() {
  if (!osu.data || $("osuLoc").value === "") { $("osuBody").hidden = true; return; }
  $("osuBody").hidden = false;
  const menu = osuMenu();
  const day = osuDayIndex();
  const allWeek = $("osuAllWeek").checked || day === null;
  const q = $("osuSearch").value.trim().toLowerCase();
  const byStation = new Map();
  for (const [fi, si, mask] of menu.items) {
    if (!allWeek && !(mask & (1 << day))) continue;
    const food = osu.data.foods[fi];
    if (q && !food[0].toLowerCase().includes(q)) continue;
    const st = menu.stations[si] || "Other";
    if (!byStation.has(st)) byStation.set(st, []);
    byStation.get(st).push(fi);
  }
  if (!byStation.size) {
    $("osuList").innerHTML = `<div class="empty">${q ? "No match." : "Nothing on this menu today. Try \"Show all week\"."}</div>`;
    return;
  }
  $("osuList").innerHTML = [...byStation].map(([st, fis]) => `<h3>${esc(st)}</h3>` + fis.map(fi => {
    const [name, cal, p, c, f, sv, est] = osu.data.foods[fi];
    return `<div class="saved">
      <div><div>${esc(name)}${est ? `<span class="est" title="Not listed on Nutrislice; estimated for a typical build">est.</span>` : ""}</div>
      <div class="meta">${fmt(cal)} cal · P ${fmt(p)} · C ${fmt(c)} · F ${fmt(f)}${sv ? ` · ${esc(sv)}` : ""}</div></div>
      <input type="number" min="0.1" step="any" value="1" aria-label="Servings" data-osuqty="${fi}">
      <button class="primary" data-osuadd="${fi}" ${state.ready ? "" : "disabled"}>Add</button>
    </div>`;
  }).join("")).join("");
}

function initOsu(data) {
  osu.data = data;
  fillBuilderSources();
  $("osuLoc").insertAdjacentHTML("beforeend", data.locations
    .map((l, i) => [l.name, i]).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join(""));
  const pulled = parseKey(data.pulled).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const day = osuDayIndex();
  $("osuNote").textContent = `Numbers from OSU's Nutrislice menus, pulled ${pulled}. Items marked "est." had no numbers listed and are estimated for a typical build.` +
    (day === null ? " This snapshot is from a past week, so menus may have changed." : "");
}

MEALS.forEach(m => $("osuMeal").insertAdjacentHTML("beforeend", `<option>${m}</option>`));
$("osuMeal").value = defaultMeal();

$("osuLoc").onchange = () => {
  const loc = osu.data.locations[+$("osuLoc").value];
  $("osuMenu").innerHTML = loc ? loc.menus.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join("") : "";
  $("osuMenuWrap").hidden = !loc || loc.menus.length < 2;
  if (loc) {
    const meal = $("osuMeal").value.toLowerCase();
    const match = loc.menus.findIndex(m => m.name.toLowerCase().includes(meal));
    if (match >= 0) $("osuMenu").value = match;
  }
  $("osuSearch").value = "";
  renderOsu();
};
$("osuMenu").onchange = renderOsu;
$("osuSearch").oninput = renderOsu;
$("osuAllWeek").onchange = renderOsu;
$("osuList").onclick = e => {
  const add = e.target.closest("[data-osuadd]");
  if (!add) return;
  const fi = +add.dataset.osuadd;
  const item = osuItem(fi);
  const qty = +document.querySelector(`[data-osuqty="${fi}"]`).value || 1;
  addEntry(item, qty, $("osuMeal").value);
};

fetch("osu-menus.json")
  .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then(initOsu)
  .catch(e => { $("osuNote").textContent = "Could not load OSU menus: " + e.message; $("osuLoc").disabled = true; });

// ---------- My meals ----------
// A meal stores copies of its items' numbers: { id, name, items: [{ name, cal, p, c, f, qty }] }
let builder = null; // { id: string|null, items: [] } while the builder is open

function mealTotal(items) { return sum(items); }

function renderMeals() {
  const meals = (state.settings && state.settings.meals) || [];
  const list = $("mealsList");
  if (!meals.length) { list.innerHTML = `<div class="empty">No meals yet. Tap "New meal" to combine foods into one.</div>`; return; }
  const sorted = [...meals].sort((a, b) => a.name.localeCompare(b.name));
  list.innerHTML = groupByCat(sorted).map(([cat, group]) => catHeader(cat) + group.map(m => {
    const t = mealTotal(m.items);
    return `<div class="saved" style="grid-template-columns: 1fr auto auto auto auto">
      <div><div>${esc(m.name)} <span class="meta">· ${m.items.length} item${m.items.length === 1 ? "" : "s"}</span></div>
      <div class="meta">${fmt(t.cal)} cal · P ${fmt(t.p)} · C ${fmt(t.c)} · F ${fmt(t.f)}</div></div>
      <input type="number" min="0.1" step="any" value="1" aria-label="Servings" data-mealqty="${m.id}">
      <button class="primary" data-logmeal="${m.id}" ${state.ready ? "" : "disabled"}>Add</button>
      <button data-editmeal="${m.id}" ${state.ready ? "" : "disabled"}>Edit</button>
      <button class="ghost" data-delmeal="${m.id}" title="Delete meal" ${state.ready ? "" : "disabled"}>&times;</button>
    </div>`;
  }).join("")).join("");
}

function openBuilder(meal) {
  builder = { id: meal ? meal.id : null, items: meal ? meal.items.map(i => ({ ...i })) : [] };
  $("bName").value = meal ? meal.name : "";
  $("bCat").value = meal && MEALS.includes(meal.cat) ? meal.cat : defaultMeal();
  $("bSearch").value = "";
  $("mealsView").hidden = true;
  $("builder").hidden = false;
  renderBuilderItems();
  renderBuilderResults();
  $("bName").focus();
}

function closeBuilder() {
  builder = null;
  $("builder").hidden = true;
  $("mealsView").hidden = false;
}

function renderBuilderItems() {
  const box = $("bItems");
  box.innerHTML = builder.items.length ? builder.items.map((i, idx) => `<div class="bi">
    <div><div>${esc(i.name)}</div><div class="meta">${fmt(i.cal * i.qty)} cal · P ${fmt(i.p * i.qty)} · C ${fmt(i.c * i.qty)} · F ${fmt(i.f * i.qty)}</div></div>
    <input type="number" min="0.1" step="any" value="${i.qty}" aria-label="Servings" data-bqty="${idx}">
    <button type="button" data-bedit="${idx}">Edit</button>
    <button class="ghost" data-bremove="${idx}" title="Remove">&times;</button>
  </div>`).join("") : `<div class="empty" style="padding:6px 0">No items yet. Add some below.</div>`;
  const t = mealTotal(builder.items);
  $("bTotal").textContent = `${fmt(t.cal)} cal · P ${fmt(t.p)} · C ${fmt(t.c)} · F ${fmt(t.f)}`;
}

function fillBuilderSources() {
  const opts = [`<option value="mine">My foods</option>`];
  if (osu.data) {
    opts.push(`<optgroup label="OSU dining">` + osu.data.locations
      .map((l, i) => [l.name, i]).sort((a, b) => a[0].localeCompare(b[0]))
      .map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join("") + `</optgroup>`);
  }
  const cur = $("bSource").value || "mine";
  $("bSource").innerHTML = opts.join("");
  $("bSource").value = cur;
}

// Candidate items for the current source: [{ name, cal, p, c, f, note, est }]
function builderCandidates() {
  const src = $("bSource").value;
  if (src === "mine") {
    return ((state.settings && state.settings.foods) || []).map(f => ({ name: f.name, ...nutrients(f), note: "", est: 0 }));
  }
  const menu = osu.data.locations[+src].menus[+$("bMenu").value];
  const seen = new Set();
  const out = [];
  for (const [fi, si] of menu.items) {
    if (seen.has(fi)) continue;
    seen.add(fi);
    const it = osuItem(fi);
    out.push({ name: it.name, ...nutrients(it), note: [menu.stations[si], it.sv].filter(Boolean).join(" · "), est: it.est });
  }
  return out;
}

let builderShown = [];
function renderBuilderResults() {
  const q = $("bSearch").value.trim().toLowerCase();
  builderShown = builderCandidates().filter(x => x.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
  $("bResults").innerHTML = builderShown.length ? builderShown.map((x, idx) => `<div class="saved" style="grid-template-columns: 1fr auto auto">
    <div><div>${esc(x.name)}${x.est ? `<span class="est">est.</span>` : ""}</div>
    <div class="meta">${fmt(x.cal)} cal · P ${fmt(x.p)} · C ${fmt(x.c)} · F ${fmt(x.f)}${x.note ? ` · ${esc(x.note)}` : ""}</div></div>
    <input type="number" min="0.1" step="any" value="1" aria-label="Servings" data-bresqty="${idx}">
    <button data-badd="${idx}">+ Add</button>
  </div>`).join("") : `<div class="empty">${q ? "No match." : "Nothing here yet."}</div>`;
}

MEALS.forEach(m => $("mealsMeal").insertAdjacentHTML("beforeend", `<option>${m}</option>`));
MEALS.forEach(m => $("bCat").insertAdjacentHTML("beforeend", `<option>${m}</option>`));
$("mealsMeal").insertAdjacentHTML("afterbegin", `<option value="cat">Its category</option>`);
$("mealsMeal").value = "cat";
$("bSource").innerHTML = `<option value="mine">My foods</option>`;

$("newMeal").onclick = () => openBuilder(null);
$("bCancel").onclick = closeBuilder;

$("bSource").onchange = () => {
  const src = $("bSource").value;
  const loc = src === "mine" ? null : osu.data.locations[+src];
  $("bMenu").innerHTML = loc ? loc.menus.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join("") : "";
  $("bMenu").hidden = !loc || loc.menus.length < 2;
  renderBuilderResults();
};
$("bMenu").onchange = renderBuilderResults;
$("bSearch").oninput = renderBuilderResults;

$("bResults").onclick = e => {
  const b = e.target.closest("[data-badd]");
  if (!b) return;
  const x = builderShown[+b.dataset.badd];
  const qty = +document.querySelector(`[data-bresqty="${b.dataset.badd}"]`).value || 1;
  builder.items.push({ name: x.name, ...nutrients(x), qty });
  renderBuilderItems();
};

$("bItems").onclick = e => {
  const ed = e.target.closest("[data-bedit]");
  if (ed) {
    const idx = +ed.dataset.bedit;
    openFoodEditor(builder.items[idx], "Edit meal item", updated => {
      builder.items[idx] = { ...builder.items[idx], ...updated };
      renderBuilderItems();
    });
    return;
  }
  const r = e.target.closest("[data-bremove]");
  if (!r) return;
  builder.items.splice(+r.dataset.bremove, 1);
  renderBuilderItems();
};
$("bItems").onchange = e => {
  const idx = e.target.dataset.bqty;
  if (idx == null) return;
  const v = +e.target.value;
  if (v > 0) builder.items[+idx].qty = v;
  renderBuilderItems();
};

$("bSave").onclick = () => {
  const name = $("bName").value.trim();
  if (!name) { $("bName").focus(); $("bName").placeholder = "Give the meal a name"; return; }
  if (!builder.items.length) { $("bSearch").focus(); return; }
  const meal = { id: builder.id || uid(), name, cat: $("bCat").value, items: builder.items.map(i => ({ ...i })) };
  const meals = state.settings.meals.filter(m => m.id !== meal.id).map(m => ({ ...m, items: m.items.map(i => ({ ...i })) }));
  meals.push(meal);
  saveSettings({ meals });
  closeBuilder();
};

$("mealsList").onclick = e => {
  const log = e.target.closest("[data-logmeal]");
  const edit = e.target.closest("[data-editmeal]");
  const del = e.target.closest("[data-delmeal]");
  const find = id => state.settings.meals.find(m => m.id === id);
  if (log) {
    const m = find(log.dataset.logmeal);
    const t = mealTotal(m.items);
    const qty = +document.querySelector(`[data-mealqty="${m.id}"]`).value || 1;
    const item = { name: m.name };
    for (const n of NUTRIENTS) item[n.key] = round(t[n.key]);
    addEntry(item, qty, logMeal("mealsMeal", m));
  } else if (edit) {
    openBuilder(find(edit.dataset.editmeal));
  } else if (del) {
    removeMeal(del.dataset.delmeal);
  }
};

// ---------- Weight page ----------
// Stored as one doc: data/users/<id>/weights = { entries: { "YYYY-MM-DD": lb } }
const weight = { entries: {}, range: 90 };
const DAY = 86400000;

function weightsRef() { return F.doc(col, "weights"); }

// Sorted [{ date, t, lb, avg }] where avg is the mean of weigh-ins in the 7 days ending that date.
function weightSeries() {
  const pts = Object.entries(weight.entries).map(([date, lb]) => ({ date, t: parseKey(date).getTime(), lb }))
    .sort((a, b) => a.t - b.t);
  for (const p of pts) {
    const win = pts.filter(q => q.t <= p.t && q.t > p.t - 7 * DAY);
    p.avg = win.reduce((s, q) => s + q.lb, 0) / win.length;
  }
  return pts;
}

function goalRate() {
  const pr = state.settings && state.settings.profile;
  return pr ? pr.offset * 7 / 3500 : null; // lb per week
}

function saveWeight(date, lb) {
  const entries = { ...weight.entries, [date]: lb };
  weight.entries = entries;
  renderWeight();
  writeDoc(weightsRef(), { entries });
  const latest = Object.keys(entries).sort().pop();
  const s = state.settings;
  if (date === latest && s && s.profile) {
    const pr = { ...s.profile, weight: lb };
    saveSettings({ profile: pr, targets: targetsFor(pr, s.macroOverrides || {}) });
  }
}

function writeWeights(entries) {
  weight.entries = entries;
  renderWeight();
  writeDoc(weightsRef(), { entries });
}

function deleteWeight(date) {
  const lb = weight.entries[date];
  const entries = { ...weight.entries };
  delete entries[date];
  writeWeights(entries);
  offerUndo(`the ${parseKey(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} weigh-in`,
    () => writeWeights({ ...weight.entries, [date]: lb }));
}

function signed(n, unit) { return (n > 0 ? "+" : n < 0 ? "−" : "") + fmt(Math.abs(n)) + unit; }

function renderWeightStats(pts) {
  const stat = (name, value, sub) => `<div class="metric"><div class="name">${name}</div><div class="num">${value}</div><div class="left">${sub}</div></div>`;
  if (!pts.length) { $("weightStats").innerHTML = `<div class="empty">Log your first weigh-in above.</div>`; return; }
  const last = pts[pts.length - 1];
  const weekAgo = [...pts].reverse().find(p => p.t <= last.t - 7 * DAY);
  const rate = weekAgo ? (last.avg - weekAgo.avg) / ((last.t - weekAgo.t) / (7 * DAY)) : null;
  const gr = goalRate();
  $("weightStats").innerHTML = [
    stat("Latest", `${fmt(last.lb)} lb`, parseKey(last.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })),
    stat("7-day average", `${fmt(last.avg)} lb`, "Smooths daily swings"),
    stat("Weekly rate", rate == null ? "-" : signed(round(rate * 10) / 10, " lb"), gr == null ? "Set a goal to compare" : `Goal ${signed(round(gr * 100) / 100, " lb")}/week`),
    stat("Since first", signed(round(last.lb - pts[0].lb), " lb"), `Over ${Math.round((last.t - pts[0].t) / DAY)} days`),
  ].join("");
}

function renderWeightTable(pts) {
  if (!pts.length) { $("weightTable").innerHTML = `<div class="empty">No weigh-ins yet.</div>`; return; }
  $("weightTable").innerHTML = `<table><thead><tr><th>Date</th><th>Weight</th><th>7-day avg</th><th></th></tr></thead><tbody>` +
    [...pts].reverse().map(p => `<tr><td>${parseKey(p.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</td>
      <td>${fmt(p.lb)} lb</td><td>${fmt(p.avg)} lb</td>
      <td><button class="ghost" data-delweight="${p.date}" title="Delete">&times;</button></td></tr>`).join("") + `</tbody></table>`;
}

let chartPts = [];
function renderChart(all) {
  const svg = $("chart");
  const W = svg.clientWidth || 700, H = 300, L = 44, R = 12, T = 12, B = 28;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const end = all.length ? all[all.length - 1].t : Date.now();
  const start = weight.range ? end - weight.range * DAY : (all.length ? all[0].t : end);
  const pts = all.filter(p => p.t >= start);
  chartPts = pts;
  const gr = goalRate();
  $("chartLegend").innerHTML =
    `<span><svg width="10" height="10"><circle cx="5" cy="5" r="4" fill="var(--muted)"/></svg>Weigh-in</span>` +
    `<span><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="var(--s-avg)" stroke-width="2"/></svg>7-day average</span>` +
    (gr != null ? `<span><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="var(--s-pace)" stroke-width="2" stroke-dasharray="5 4"/></svg>Goal pace (${signed(round(gr * 100) / 100, " lb")}/wk)</span>` : "");
  if (pts.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${pts.length ? "Log one more weigh-in to see a graph." : "No weigh-ins in this range."}</text>`;
    return;
  }
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  // Goal pace starts at the first point's 7-day average.
  const pace = gr == null ? null : t => pts[0].avg + gr * (t - t0) / (7 * DAY);
  const vals = pts.flatMap(p => [p.lb, p.avg]).concat(pace ? [pace(t0), pace(t1)] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(1, (hi - lo) * 0.1); lo -= pad; hi += pad;
  const x = t => L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const step = [0.5, 1, 2, 5, 10, 20].find(s => (hi - lo) / s <= 5) || 50;
  let grid = "";
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>` +
      `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  const ticks = Math.min(5, pts.length);
  for (let i = 0; i < ticks; i++) {
    const t = t0 + (t1 - t0) * i / (ticks - 1);
    grid += `<text x="${x(t)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === ticks - 1 ? "end" : "middle"}">${new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text>`;
  }
  const avgPath = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t)},${y(p.avg)}`).join("");
  const paceLine = pace ? `<line x1="${x(t0)}" y1="${y(pace(t0))}" x2="${x(t1)}" y2="${y(pace(t1))}" stroke="var(--s-pace)" stroke-width="2" stroke-dasharray="6 5"/>` : "";
  const dots = pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.lb)}" r="4" fill="var(--muted)" stroke="var(--card)" stroke-width="2"/>`).join("");
  svg.innerHTML = grid + paceLine +
    `<path d="${avgPath}" fill="none" stroke="var(--s-avg)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` + dots +
    `<line id="cross" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-dasharray="2 3" visibility="hidden"/>` +
    `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hit"/>`;
  svg.__geom = { x, pace, W };
}

function chartHover(e) {
  const svg = $("chart"), g = svg.__geom;
  if (!g || chartPts.length < 2) return;
  const r = svg.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (g.W / r.width);
  const p = chartPts.reduce((best, q) => Math.abs(g.x(q.t) - mx) < Math.abs(g.x(best.t) - mx) ? q : best);
  const cross = $("cross");
  cross.setAttribute("x1", g.x(p.t)); cross.setAttribute("x2", g.x(p.t)); cross.setAttribute("visibility", "visible");
  const tip = $("chartTip");
  tip.hidden = false;
  tip.innerHTML = `<b>${parseKey(p.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</b>
    Weigh-in ${fmt(p.lb)} lb<br>7-day avg ${fmt(p.avg)} lb${g.pace ? `<br>Goal pace ${fmt(g.pace(p.t))} lb` : ""}`;
  const px = g.x(p.t) * r.width / g.W;
  tip.style.left = Math.min(px + 12, r.width - tip.offsetWidth - 4) + "px";
  tip.style.top = "8px";
}
function chartLeave() {
  $("chartTip").hidden = true;
  const cross = $("cross"); if (cross) cross.setAttribute("visibility", "hidden");
}

function renderWeight() {
  if ($("page-weight").hidden) return;
  const pts = weightSeries();
  renderWeightStats(pts);
  renderChart(pts);
  renderWeightTable(pts);
  $("weightForm").querySelector("button").disabled = !state.ready;
}

export const TABS = ["today", "history", "weight"];
export function showTab(name) {
  document.querySelectorAll("#cal .subtab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.page === name)));
  for (const t of TABS) $("page-" + t).hidden = name !== t;
  $("datenav").hidden = name !== "today";
  $("fab").hidden = name !== "today";
  renderWeight();
}
$("fab").onclick = () => {
  if ($("addCard").classList.contains("collapsed")) $("addCard").querySelector("h2").click();
  $("addCard").scrollIntoView({ behavior: "smooth", block: "start" });
};

document.querySelectorAll("#cal .subtab").forEach(b => b.onclick = () => { location.hash = b.dataset.page; });
$("rangeTabs").onclick = e => {
  const b = e.target.closest("[data-range]");
  if (!b) return;
  weight.range = +b.dataset.range;
  $("rangeTabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
  renderWeight();
};
$("weightForm").elements.date.value = dateKey(new Date());
$("weightForm").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  saveWeight(f.date.value, round(+f.lb.value));
  f.lb.value = "";
  f.date.value = dateKey(new Date());
};
$("weightTable").onclick = e => {
  const d = e.target.closest("[data-delweight]");
  if (d) deleteWeight(d.dataset.delweight);
};
$("chartWrap").addEventListener("pointermove", chartHover);
$("chartWrap").addEventListener("pointerleave", chartLeave);
window.addEventListener("resize", renderWeight);

// ---------- Water ----------
$("waterForm").onclick = e => {
  const b = e.target.closest("[data-water]");
  if (b) addWater(+b.dataset.water);
};
$("waterForm").onsubmit = e => {
  e.preventDefault();
  addWater(+e.target.elements.oz.value);
  e.target.elements.oz.value = "";
};
$("waterUndo").onclick = () => saveWater(state.date, (state.water.get(state.date) || []).slice(0, -1));
$("waterGoal").onchange = e => {
  const v = +e.target.value;
  if (v > 0) saveSettings({ waterGoal: v });
};

// ---------- collapsible sections ----------
// Remembered per browser; a convenience only, so storage errors are ignored.
const UI_KEY = "calorie-tracker-ui";
function loadUi() { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch { return {}; } }
function saveUi(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch {} }
const ui = loadUi();

document.querySelectorAll("#cal section.card").forEach(sec => {
  const h2 = sec.querySelector("h2");
  let head = h2.parentElement;
  if (head === sec) {
    head = document.createElement("div");
    sec.insertBefore(head, h2);
    head.appendChild(h2);
  } else {
    head = h2.closest("section > *");
  }
  head.classList.add("card-head");
  const key = h2.textContent.trim();
  h2.insertAdjacentHTML("afterbegin", `<span class="chev" aria-hidden="true">&#9662;</span>`);
  h2.setAttribute("role", "button");
  h2.tabIndex = 0;
  const set = collapsed => {
    sec.classList.toggle("collapsed", collapsed);
    h2.setAttribute("aria-expanded", String(!collapsed));
  };
  const startsClosed = sec.id === "addCard";
  set(startsClosed || !!(ui.collapsed && ui.collapsed[key]));
  const toggle = () => {
    const collapsed = !sec.classList.contains("collapsed");
    set(collapsed);
    if (!startsClosed) { ui.collapsed = { ...(ui.collapsed || {}), [key]: collapsed }; saveUi(ui); }
    if (!collapsed) renderWeight();
  };
  h2.onclick = toggle;
  h2.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
});

$("microsDrop").open = ui.microsOpen === true;
$("microsDrop").addEventListener("toggle", () => { ui.microsOpen = $("microsDrop").open; saveUi(ui); });

// ---------- food editor ----------
// Shared dialog for editing a saved food or a meal item. onSave gets { name, ...nutrients }.
let foodEditorSave = null;
// withCat: show the Category picker (saved foods have one; meal items don't).
function openFoodEditor(item, title, onSave, withCat) {
  const f = $("foodForm").elements;
  $("foodCatWrap").hidden = !withCat;
  f.cat.value = MEALS.includes(item.cat) ? item.cat : defaultMeal();
  $("foodDialogTitle").textContent = title;
  f.name.value = item.name;
  for (const n of NUTRIENTS) f[n.key].value = item[n.key] ?? "";
  foodEditorSave = onSave;
  $("foodDialog").classList.add("open");
  f.name.focus();
}
function closeFoodEditor() { foodEditorSave = null; $("foodDialog").classList.remove("open"); }
$("foodCancel").onclick = closeFoodEditor;
MEALS.forEach(m => $("foodForm").elements.cat.insertAdjacentHTML("beforeend", `<option>${m}</option>`));
$("foodForm").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  const updated = { name: f.name.value.trim() };
  if (!$("foodCatWrap").hidden) updated.cat = f.cat.value;
  for (const n of METRICS) updated[n.key] = +f[n.key].value;
  for (const n of MICROS) updated[n.key] = f[n.key].value === "" ? null : +f[n.key].value;
  const save = foodEditorSave;
  closeFoodEditor();
  save(updated);
};

// ---------- startup ----------
render();

// ---------- import from the Claude version ----------
$("importGoal").onclick = () => { $("importCard").hidden = true; openTargets(); };
$("importFile").onchange = async e => {
  try {
    const o = JSON.parse(await e.target.files[0].text());
    if (o.kind !== "calorie-backup") throw new Error("That file is not a calorie tracker backup.");
    const b = F.writeBatch(fs);
    b.set(settingsRef(), o.settings);
    b.set(weightsRef(), o.weights);
    for (const [id, d] of Object.entries(o.days)) b.set(F.doc(col, id), d);
    await b.commit();
    $("importCard").hidden = true;
  } catch (err) { setBanner("Import failed: " + err.message, true); }
};
$("toastClose").onclick = hideToast;

(async function start() {
  col = await userCol("cal");

  let settingsLoaded = false, daysLoaded = false;
  const timer = setTimeout(() => setBanner("Your data can't be reached yet. Check your connection.", true), 10000);
  function maybeReady() {
    if (!settingsLoaded || !daysLoaded) return;
    clearTimeout(timer);
    if (!state.ready) {
      state.ready = true;
      setBanner(null);
      render();
      if (!state.settings.targets) $("importCard").hidden = false;
    }
  }
  function onError(e) {
    clearTimeout(timer);
    setBanner("Could not load your data: " + (e && e.message ? e.message : e), true);
  }

  F.onSnapshot(settingsRef(), snap => {
    const d = snap.exists() ? snap.data() : null;
    state.settings = {
      targets: d && d.targets ? { ...d.targets } : null,
      profile: d && d.profile ? { ...d.profile } : null,
      macroOverrides: d && d.macroOverrides ? { ...d.macroOverrides } : {},
      foods: d && d.foods ? d.foods.map(f => ({ ...f })) : [],
      meals: d && d.meals ? d.meals.map(m => ({ ...m, items: m.items.map(i => ({ ...i })) })) : [],
      waterGoal: d && d.waterGoal ? d.waterGoal : null,
    };
    if (state.settings.targets) $("importCard").hidden = true;
    if (!snap.metadata.fromCache) settingsLoaded = true;
    render(); maybeReady();
  }, onError);

  F.onSnapshot(weightsRef(), snap => {
    const d = snap.exists() ? snap.data() : null;
    weight.entries = d && d.entries ? { ...d.entries } : {};
    renderWeight();
  }, onError);

  F.onSnapshot(F.query(col, F.orderBy("date", "desc"), F.limit(400)), snap => {
    const days = new Map(), water = new Map();
    for (const doc of snap.docs) {
      const d = doc.data();
      if (!d || !d.date) continue;
      days.set(d.date, (d.entries || []).map(e => ({ ...e })));
      water.set(d.date, [...(d.water || [])]);
    }
    state.days = days;
    state.water = water;
    if (!snap.metadata.fromCache) daysLoaded = true;
    render(); maybeReady();
  }, onError);
})();
