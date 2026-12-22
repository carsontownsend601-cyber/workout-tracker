// OSU dining menus, from osu-menus.json.
// { pulled, weekStart, foods: [[name, cal, p, c, f, serving, estimated, ...micros]], locations: [{ name, menus: [{ name, stations, items: [[foodIdx, stationIdx, dayMask]] }] }] }
import { dateKey, parseKey } from './stats.js';

export const osu = { data: null };

export function osuItem(i) {
  const [name, cal, p, c, f, serving, est, fib, sug, na, sat, k, chol] = osu.data.foods[i];
  return { name, cal, p, c, f, serving, est, fib, sug, na, sat, k, chol };
}
// Today's place in the menu week, or null when the file is from another week.
export function osuDayIndex() {
  const days = Math.round((parseKey(dateKey(new Date())) - parseKey(osu.data.weekStart)) / 86400000);
  return days >= 0 && days < 7 ? days : null;
}
// [[location, index]] by name
export const osuLocations = () => osu.data.locations.map((l, i) => [l, i]).sort((a, b) => a[0].name.localeCompare(b[0].name));

async function load() {
  const res = await fetch('osu-menus.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  osu.data = await res.json();
}
export const osuLoaded = load();
