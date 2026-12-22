// The two outside food databases: Open Food Facts for barcodes and USDA FoodData Central for search.
import { foodFromUsda, missingMacros } from './nutrition.js';

// The Open Food Facts product for a barcode, or null when it has none.
export async function findProduct(barcode) {
  const fields = 'product_name,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit';
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=${fields}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts answered with error ${res.status}.`);
  return (await res.json()).product ?? null;
}

const USDA_ERRORS = { 403: 'USDA did not accept your key. Check it in Settings.', 429: 'You have reached the USDA search limit for now. Try again later.' };
// Foods matching a search: { basic, packaged }. Foods without calories or macros are left out.
export async function searchUsda(query, key) {
  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${new URLSearchParams({ api_key: key, query, pageSize: 50 })}`);
  if (!res.ok) throw new Error(USDA_ERRORS[res.status] || `USDA answered with error ${res.status}.`);
  const { foods } = await res.json(), usable = list => list.map(foodFromUsda).filter(f => !missingMacros(f).length);
  return { basic: usable(foods.filter(f => f.dataType !== 'Branded')), packaged: usable(foods.filter(f => f.dataType === 'Branded')) };
}
