// The Food pages (today and history) and the body weight page. Adding food lives in addfood.js.
import { addEntries, entriesOn, esc, importBackup, onFood, removeEntry, saveSettings, saveWater, saveWeights, state } from "./food-data.js";
import { openAddFood } from "./addfood.js";
import { setStatus, clearStatus } from "./status.js";
import { showToast } from "./toast.js";
import { fmt, MEALS, METRICS, MICROS, round, sum, weekAverage } from "./nutrition.js";
import { dateKey, parseKey, shiftKey, weekStart, weightSeries } from "./stats.js";

const view = { date: dateKey(new Date()) }; // the day shown on the Today page
const $ = id => document.getElementById(id);
const shortDate = k => parseKey(k).toLocaleDateString(undefined, { month: "short", day: "numeric" });

// ---------- render ----------
function render() {
  const today = dateKey(new Date());
  const d = parseKey(view.date);
  $("dateLabel").textContent = view.date === today ? "Today" :
    d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  $("next").disabled = view.date >= today;
  $("today").disabled = view.date === today;

  const controlsOn = state.ready;
  $("editTargets").disabled = $("fab").disabled = !controlsOn;
  $("importCard").hidden = !controlsOn || !!state.settings.targets;

  renderTotals();
  renderLog();
  renderHistory();
  renderWeight();
  renderWater();
}

const WATER_DEFAULT = 128; // 1 gallon
function waterGoal() { return (state.settings && state.settings.waterGoal) || WATER_DEFAULT; }
function waterOz(k) { return (state.water.get(k) || []).reduce((a, b) => a + b, 0); }

function renderWater() {
  const oz = waterOz(view.date), goal = waterGoal();
  $("waterNum").textContent = `${fmt(oz)} / ${fmt(goal)} oz`;
  $("waterSub").textContent = oz >= goal ? "Goal met" : `${fmt(goal - oz)} oz to go (${Math.round(oz / goal * 100)}%)`;
  if (document.activeElement !== $("waterGoal")) $("waterGoal").value = goal;
  $("waterGoal").disabled = !state.ready;
  $("waterForm").querySelectorAll("button").forEach(b => b.disabled = !state.ready);
  $("waterUndo").disabled = !state.ready || !(state.water.get(view.date) || []).length;
}

function addWater(oz) {
  if (!(oz > 0)) return;
  saveWater(view.date, [...(state.water.get(view.date) || []), round(oz)]);
}

function renderTotals() {
  const entries = state.days.get(view.date) || [];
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
    { name: "Water", val: waterOz(view.date), goal: waterGoal(), unit: " oz", color: "var(--water)", overIsBad: false },
  ];
  const r = 26, c = 2 * Math.PI * r;
  const rings = small.map(x => {
    const pct = x.goal ? Math.min(100, x.val / x.goal * 100) : 0;
    const over = x.overIsBad && x.goal != null && x.val > x.goal;
    const col = over ? "var(--down)" : x.color;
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
      <div class="bar"><i style="width:${pct}%; background:${over ? "var(--down)" : met ? "var(--ink)" : "var(--muted)"}"></i></div>
      <div class="left${over ? " over" : ""}">${left}</div>
    </div>`;
  }).join("");
  const overCount = MICROS.filter(m => m.kind === "max" && targets && targets[m.key] != null && t[m.key] > targets[m.key]).length;
  const metCount = MICROS.filter(m => m.kind === "min" && targets && targets[m.key] != null && t[m.key] >= targets[m.key]).length;
  $("microSummary").textContent = !targets || targets.fib == null ? "" :
    [overCount ? `${overCount} over limit` : "All within limits", `${metCount}/2 goals met`].join(" · ");
  $("microNote").textContent = t.missing ? `${t.missing} logged item${t.missing === 1 ? " has" : "s have"} no micro data, so these totals may be low.` : "";
}

function renderLog() {
  const before = shiftKey(view.date, -1), from = view.date === dateKey(new Date()) ? "yesterday" : shortDate(before);
  $("log").innerHTML = MEALS.map(meal => {
    const items = entriesOn(view.date).filter(e => e.meal === meal), copies = entriesOn(before).filter(e => e.meal === meal).length;
    return `<div class="meal">
      <h3><span>${meal}</span><span>${fmt(sum(items).cal)} cal</span></h3>
      ${items.map(e => `<div class="entry">
        <div><div class="title">${esc(e.name)}${amountText(e)}</div>
        <div class="meta">${fmt(e.cal * e.qty)} cal · P ${fmt(e.p * e.qty)} · C ${fmt(e.c * e.qty)} · F ${fmt(e.f * e.qty)}</div></div>
        <button class="ghost" data-delentry="${e.id}" aria-label="Delete ${esc(e.name)}" ${state.ready ? "" : "disabled"}>&times;</button>
      </div>`).join("")}
      ${copies && state.ready ? `<button class="copy" data-copymeal="${meal}">Copy from ${from}</button>` : items.length ? "" : `<div class="empty">Nothing logged.</div>`}
    </div>`;
  }).join("");
}
function amountText(e) {
  const text = e.servingG ? `${fmt(e.qty * e.servingG)} g` : e.qty !== 1 ? `× ${fmt(e.qty)}` : "";
  return text && ` <span class="meta">${text}</span>`;
}
const count = n => `${n} food${n === 1 ? "" : "s"}`;
function copyMeal(meal) {
  const items = entriesOn(shiftKey(view.date, -1)).filter(e => e.meal === meal);
  addEntries(view.date, items, `Copied ${count(items.length)} to ${meal}`);
}
function copyDay(from) {
  const items = entriesOn(from);
  addEntries(dateKey(new Date()), items, `Copied ${count(items.length)} from ${shortDate(from)} to today`);
}

function renderWeek() {
  const monday = weekStart(dateKey(new Date())), { days, average } = weekAverage(state.days, monday), targets = state.settings?.targets;
  $("weekNote").textContent = days ? `${days} day${days === 1 ? "" : "s"} with food logged since ${shortDate(monday)}.` : "No food logged yet this week.";
  $("weekAvg").innerHTML = METRICS.map(m => {
    const goal = targets?.[m.key], now = average[m.key], diff = goal == null ? 0 : now - goal;
    return `<div class="metric"><div class="name">${m.name}</div>
      <div class="num">${days ? fmt(now) + m.unit : "-"}${goal == null ? "" : ` <small>/ ${fmt(goal)}${m.unit}</small>`}</div>
      <div class="bar"><i style="width:${goal ? Math.min(100, now / goal * 100) : 0}%; background:${m.color}"></i></div>
      <div class="left">${!days || goal == null ? "" : round(diff) === 0 ? "On target" : `${fmt(Math.abs(diff))}${m.unit} ${diff > 0 ? "over" : "under"}`}</div></div>`;
  }).join("");
}

function renderHistory() {
  renderWeek();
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
    <thead><tr><th>Day</th><th>Calories</th><th></th><th>P</th><th>C</th><th>F</th><th>Water</th><th></th></tr></thead>
    <tbody>${rows.map(({ k, t }) => {
      const over = goal && t.cal > goal;
      const label = k === today ? "Today" : parseKey(k).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `<tr class="click" data-day="${k}">
        <td>${label}</td><td>${t.cal ? fmt(t.cal) : "-"}</td>
        <td class="histbar"><div class="bar"><i style="width:${(t.cal / maxCal) * 100}%; background:${over ? "var(--down)" : "var(--muted)"}"></i></div></td>
        <td>${t.cal ? fmt(t.p) : "-"}</td><td>${t.cal ? fmt(t.c) : "-"}</td><td>${t.cal ? fmt(t.f) : "-"}</td>
        <td>${waterOz(k) ? fmt(waterOz(k)) + " oz" : "-"}</td>
        <td>${k !== today && state.ready && entriesOn(k).length ? `<button class="copy" data-copyday="${k}" aria-label="Copy ${label} to today">Copy<span class="wide"> day</span></button>` : ""}</td>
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
$("prev").onclick = () => { view.date = shiftKey(view.date, -1); render(); };
$("next").onclick = () => { view.date = shiftKey(view.date, 1); render(); };
$("today").onclick = () => { view.date = dateKey(new Date()); render(); };
$("editTargets").onclick = openTargets;
$("cancelTargets").onclick = closeTargets;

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

$("log").onclick = e => {
  const del = e.target.closest("[data-delentry]");
  const copy = e.target.closest("[data-copymeal]");
  if (del) removeEntry(view.date, del.dataset.delentry);
  if (copy) copyMeal(copy.dataset.copymeal);
};

$("history").onclick = e => {
  const copy = e.target.closest("[data-copyday]");
  if (copy) { copyDay(copy.dataset.copyday); return; }
  const row = e.target.closest("[data-day]");
  if (row) { view.date = row.dataset.day; render(); location.hash = "food/today"; }
};

// ---------- Weight page ----------
// Stored as one doc: data/users/<id>/weights = { entries: { "YYYY-MM-DD": lb } }
const weight = { range: 90 };
const DAY = 86400000;

function goalRate() {
  const pr = state.settings && state.settings.profile;
  return pr ? pr.offset * 7 / 3500 : null; // lb per week
}

function saveWeight(date, lb) {
  const entries = { ...state.weights, [date]: lb };
  saveWeights(entries);
  const latest = Object.keys(entries).sort().pop();
  const s = state.settings;
  if (date === latest && s && s.profile) {
    const pr = { ...s.profile, weight: lb };
    saveSettings({ profile: pr, targets: targetsFor(pr, s.macroOverrides || {}) });
  }
}

function deleteWeight(date) {
  const lb = state.weights[date];
  const entries = { ...state.weights };
  delete entries[date];
  saveWeights(entries);
  showToast(`Deleted the ${shortDate(date)} weigh-in`,
    () => saveWeights({ ...state.weights, [date]: lb }));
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
    `<span><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="var(--ink)" stroke-width="2"/></svg>7-day average</span>` +
    (gr != null ? `<span><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/></svg>Goal pace (${signed(round(gr * 100) / 100, " lb")}/wk)</span>` : "");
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
  const paceLine = pace ? `<line x1="${x(t0)}" y1="${y(pace(t0))}" x2="${x(t1)}" y2="${y(pace(t1))}" stroke="var(--muted)" stroke-width="2" stroke-dasharray="6 5"/>` : "";
  const dots = pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.lb)}" r="4" fill="var(--muted)" stroke="var(--card)" stroke-width="2"/>`).join("");
  svg.innerHTML = grid + paceLine +
    `<path d="${avgPath}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` + dots +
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
  const pts = weightSeries(state.weights);
  renderWeightStats(pts);
  renderChart(pts);
  renderWeightTable(pts);
  $("weightForm").querySelector("button").disabled = !state.ready;
}

const PAGES = ["today", "history", "weight"];
export function showTab(name) {
  for (const p of PAGES) $("page-" + p).hidden = name !== p;
  $("datenav").hidden = name !== "today";
  $("fab").hidden = name !== "today";
  renderWeight();
}

// What the Home tab shows about food and body weight, or null until the data has loaded.
export function homeData() {
  if (!state.ready) return null;
  const today = dateKey(new Date());
  const pts = weightSeries(state.weights);
  return {
    eaten: sum(state.days.get(today) || []), targets: state.settings.targets,
    water: waterOz(today), waterGoal: waterGoal(),
    weight: pts.length ? pts[pts.length - 1] : null,
  };
}
$("fab").onclick = () => openAddFood(view.date);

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
$("waterUndo").onclick = () => saveWater(view.date, (state.water.get(view.date) || []).slice(0, -1));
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
  set(!!(ui.collapsed && ui.collapsed[key]));
  const toggle = () => {
    const collapsed = !sec.classList.contains("collapsed");
    set(collapsed);
    ui.collapsed = { ...(ui.collapsed || {}), [key]: collapsed }; saveUi(ui);
    if (!collapsed) renderWeight();
  };
  h2.onclick = toggle;
  h2.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
});

$("microsDrop").open = ui.microsOpen === true;
$("microsDrop").addEventListener("toggle", () => { ui.microsOpen = $("microsDrop").open; saveUi(ui); });

// ---------- startup ----------
onFood(render);
render();

$("importGoal").onclick = openTargets;
$("importFile").onchange = async e => {
  try { await importBackup(e.target.files[0]); clearStatus("import"); }
  catch (err) { setStatus("import", "Import failed: " + err.message); }
};
