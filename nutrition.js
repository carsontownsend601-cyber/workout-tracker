// Food math. Pure functions only: no DOM and no Firebase.
import { shiftKey } from './stats.js';

export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
export const METRICS = [
  { key: 'cal', name: 'Calories', unit: '', color: 'var(--ink)' },
  { key: 'p', name: 'Protein', unit: 'g', color: 'var(--p)' },
  { key: 'c', name: 'Carbs', unit: 'g', color: 'var(--c)' },
  { key: 'f', name: 'Fat', unit: 'g', color: 'var(--f)' }
];
// kind "min": a goal to reach. kind "max": a limit to stay under.
export const MICROS = [
  { key: 'fib', name: 'Fiber', unit: 'g', kind: 'min' },
  { key: 'sug', name: 'Sugar', unit: 'g', kind: 'max' },
  { key: 'na', name: 'Sodium', unit: 'mg', kind: 'max' },
  { key: 'sat', name: 'Sat fat', unit: 'g', kind: 'max' },
  { key: 'k', name: 'Potassium', unit: 'mg', kind: 'min' },
  { key: 'chol', name: 'Cholesterol', unit: 'mg', kind: 'max' }
];
export const NUTRIENTS = [...METRICS, ...MICROS];

export const round = n => Math.round(n * 10) / 10;
export const fmt = n => String(round(n));

// Micros may be null (unknown). They add 0 here, and the item is counted in `missing`.
export function sum(entries) {
  const t = { missing: 0 };
  for (const n of NUTRIENTS) t[n.key] = 0;
  for (const e of entries) {
    for (const n of NUTRIENTS) t[n.key] += (e[n.key] ?? 0) * e.qty;
    if (MICROS.some(n => e[n.key] == null)) t.missing++;
  }
  return t;
}
// Only the nutrient fields of an object, with unknown ones as null.
export const nutrients = o => Object.fromEntries(NUTRIENTS.map(n => [n.key, o[n.key] ?? null]));

// One serving of a saved meal. A micro that no item knows stays unknown.
export function mealServing(meal) {
  const total = sum(meal.items), item = { name: meal.name, cat: meal.cat };
  for (const { key } of NUTRIENTS) item[key] = meal.items.some(i => i[key] != null) ? round(total[key] / (meal.yield ?? 1)) : null;
  return item;
}

// The last different foods logged, newest first. days: Map of date -> entries.
export function recentFoods(days, limit) {
  const seen = new Map();
  for (const date of [...days.keys()].sort().reverse()) for (const e of [...days.get(date)].reverse()) {
    const key = e.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.set(key, { name: e.name, ...nutrients(e), cat: e.meal, ...(e.servingG && { servingG: e.servingG }) });
    if (seen.size === limit) return [...seen.values()];
  }
  return [...seen.values()];
}

// Average day in the week starting on a Monday, counting only days with food: { days, average }.
export function weekAverage(days, monday) {
  const logged = Array.from({ length: 7 }, (_, i) => days.get(shiftKey(monday, i))).filter(list => list?.length);
  const total = sum(logged.flat());
  return { days: logged.length, average: Object.fromEntries(NUTRIENTS.map(n => [n.key, logged.length ? total[n.key] / logged.length : 0])) };
}

/* ---------- Open Food Facts ---------- */
const OFF_FIELDS = { cal: 'energy-kcal', p: 'proteins', c: 'carbohydrates', f: 'fat', fib: 'fiber', sug: 'sugars', na: 'sodium', sat: 'saturated-fat', k: 'potassium', chol: 'cholesterol' };
const STORED_IN_MG = MICROS.filter(n => n.unit === 'mg').map(n => n.key);
const toNumber = v => v == null || v === '' || isNaN(v) ? null : +v;

// One serving of an Open Food Facts product. Its numbers are per 100 g or 100 ml, and all weights are in grams.
export function foodFromOff(product) {
  const amount = toNumber(product.serving_quantity) || 100;
  const unit = product.serving_quantity ? product.serving_quantity_unit : product.product_quantity_unit;
  const brand = product.brands?.split(',')[0].trim();
  const food = { name: [product.product_name?.trim(), brand && `(${brand})`].filter(Boolean).join(' '), serving: `${fmt(amount)} ${unit === 'ml' ? 'ml' : 'g'}` };
  if (unit !== 'ml') food.servingG = amount;
  for (const [key, field] of Object.entries(OFF_FIELDS)) {
    const per100 = toNumber(product.nutriments?.[field + '_100g']);
    food[key] = per100 === null ? null : Math.round(per100 * amount / 100 * (STORED_IN_MG.includes(key) ? 1000 : 1) * 100) / 100;
  }
  return food;
}
/* ---------- USDA FoodData Central ---------- */
// Nutrient ids for each field, best first. Foundation foods list calories as 2047 and sugar as 1063.
const USDA_IDS = { cal: [1008, 2047], p: [1003], c: [1005], f: [1004], fib: [1079], sug: [2000, 1063], na: [1093], sat: [1258], k: [1092], chol: [1253] };
const usdaUnit = n => n.key === 'cal' ? 'KCAL' : n.unit.toUpperCase();

// 100 g (or 100 ml for a packaged drink) of a USDA search result. A value in another unit counts as unknown.
export function foodFromUsda(result) {
  const drink = /^ml/i.test(result.servingSizeUnit ?? ''), brand = result.brandName || result.brandOwner;
  const food = { name: brand ? `${result.description} (${brand})` : result.description, serving: drink ? '100 ml' : '100 g', ...(!drink && { servingG: 100 }) };
  for (const n of NUTRIENTS) {
    const hits = USDA_IDS[n.key].map(id => result.foodNutrients.find(x => x.nutrientId === id && x.unitName === usdaUnit(n) && x.value != null));
    const hit = hits.find(Boolean);
    food[n.key] = hit ? Math.max(0, hit.value) : null; // carbs worked out "by difference" can come out just below 0
  }
  return food;
}
// The names of calories or macros a food does not know. A food can only be logged when this is empty.
export const missingMacros = food => METRICS.filter(m => food[m.key] == null).map(m => m.name.toLowerCase());
