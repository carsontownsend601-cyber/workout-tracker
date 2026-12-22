import test from 'node:test';
import assert from 'node:assert/strict';
import * as n from '../nutrition.js';

const food = (name, cal, extra) => ({ name, cal, p: 10, c: 5, f: 1, fib: null, sug: null, na: null, sat: null, k: null, chol: null, ...extra });

test('Open Food Facts: grams become milligrams, scaled to one serving', () => {
  const f = n.foodFromOff({ product_name: 'Cereal', brands: 'Acme, Other', serving_quantity: 30, serving_quantity_unit: 'g',
    nutriments: { 'energy-kcal_100g': 400, proteins_100g: 10, carbohydrates_100g: 80, fat_100g: 5, sodium_100g: 0.5, potassium_100g: '0.3', cholesterol_100g: 0.01, 'saturated-fat_100g': 1 } });
  assert.deepEqual(f, { name: 'Cereal (Acme)', serving: '30 g', servingG: 30, cal: 120, p: 3, c: 24, f: 1.5, fib: null, sug: null, na: 150, sat: 0.3, k: 90, chol: 3 });
});

test('Open Food Facts: no serving size means 100 g, and a drink has no gram weight', () => {
  const nutriments = { 'energy-kcal_100g': 42, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0 };
  assert.deepEqual([n.foodFromOff({ product_name: 'A', nutriments })].map(f => [f.servingG, f.cal, f.serving]), [[100, 42, '100 g']]);
  const cola = n.foodFromOff({ product_name: 'Cola', serving_quantity: '330', serving_quantity_unit: 'ml', nutriments });
  assert.deepEqual([cola.servingG, cola.cal, cola.serving], [undefined, 138.6, '330 ml']);
});

test('missing calories and macros are named, and zero is not missing', () => {
  assert.deepEqual(n.missingMacros(n.foodFromOff({ product_name: 'X', nutriments: { fat_100g: 0, proteins_100g: 1 } })), ['calories', 'carbs']);
  assert.deepEqual(n.missingMacros(n.foodFromOff({})), ['calories', 'protein', 'carbs', 'fat']);
});

test('a meal divides by its yield, and missing yield means 1', () => {
  const items = [food('a', 300, { qty: 2, na: 100 }), food('b', 100, { qty: 1 })];
  assert.deepEqual([n.mealServing({ name: 'm', items }).cal, n.mealServing({ name: 'm', items, yield: 4 }).cal], [700, 175]);
  assert.deepEqual([n.mealServing({ name: 'm', items, yield: 4 }).na, n.mealServing({ name: 'm', items }).k], [50, null]);
});

test('recent foods: newest first, each name once, limited', () => {
  const days = new Map([['2026-01-01', [food('Rice', 1, { qty: 1, meal: 'Lunch' }), food('Eggs', 2, { qty: 1, meal: 'Breakfast' })]], ['2026-01-02', [food('rice', 3, { qty: 1, meal: 'Dinner', servingG: 50 })]]]);
  assert.deepEqual(n.recentFoods(days, 30).map(f => [f.name, f.cal, f.cat, f.servingG]), [['rice', 3, 'Dinner', 50], ['Eggs', 2, 'Breakfast', undefined]]);
  assert.equal(n.recentFoods(days, 1).length, 1);
});

test('week average counts only days with food', () => {
  const days = new Map([['2026-12-20', [food('x', 9999, { qty: 1 })]], ['2026-12-21', [food('x', 2000, { qty: 1 })]], ['2026-12-22', []], ['2026-12-27', [food('x', 500, { qty: 2 })]], ['2026-12-28', [food('x', 9999, { qty: 1 })]]]);
  const w = n.weekAverage(days, '2026-12-21');
  assert.deepEqual([w.days, w.average.cal, w.average.p], [2, 1500, 15]);
  assert.deepEqual(n.weekAverage(new Map(), '2026-12-21').days, 0);
});

// Numbers copied from real USDA search responses.
const usda = (description, dataType, values, extra) => ({ description, dataType, foodNutrients: values.map(([nutrientId, unitName, value]) => ({ nutrientId, unitName, value })), ...extra });

test('USDA: Foundation foods use other ids, and unknown micros stay null', () => {
  const f = n.foodFromUsda(usda('Chicken, breast, meat and skin, raw', 'Foundation', [[2047, 'KCAL', 127], [2048, 'KCAL', 133], [1003, 'G', 21.4], [1004, 'G', 4.78], [1005, 'G', -0.428]]));
  assert.deepEqual(f, { name: 'Chicken, breast, meat and skin, raw', serving: '100 g', servingG: 100, cal: 127, p: 21.4, c: 0, f: 4.78, fib: null, sug: null, na: null, sat: null, k: null, chol: null });
  assert.equal(n.foodFromUsda(usda('Lunchmeat', 'Foundation', [[1063, 'G', 1.14]])).sug, 1.14);
});

test('USDA: kilojoules are not calories, and a packaged drink has no gram weight', () => {
  assert.deepEqual(n.missingMacros(n.foodFromUsda(usda('x', 'SR Legacy', [[1062, 'kJ', 500], [1003, 'G', 1], [1004, 'G', 0], [1005, 'G', 0]]))), ['calories']);
  const soda = n.foodFromUsda(usda('SODA', 'Branded', [[1008, 'KCAL', 42], [1093, 'MG', 4]], { brandOwner: 'Acme', servingSize: 355, servingSizeUnit: 'MLT' }));
  assert.deepEqual([soda.name, soda.serving, soda.servingG, soda.cal, soda.na], ['SODA (Acme)', '100 ml', undefined, 42, 4]);
});
