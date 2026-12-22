import { dateKey } from './stats.js';
import { getSettings, saveSettings } from './food-data.js';
import { exportAll } from './backup.js';

export const DEFAULT_REST_SEC = 120;
const $ = id => document.getElementById(id);
const say = (text, isError) => { $('settingsMsg').textContent = text; $('settingsMsg').className = 'note' + (isError ? ' warn' : ''); };

function open() {
  const s = getSettings(), f = $('settingsForm').elements;
  f.rest.value = s ? s.defaultRestSec ?? DEFAULT_REST_SEC : '';
  f.usdaKey.value = s ? s.usdaKey ?? '' : '';
  for (const el of [f.rest, f.usdaKey, $('settingsSave')]) el.disabled = !s;
  say(s ? '' : 'Your settings have not loaded yet.');
  $('settings').classList.add('open');
}
function close() { $('settings').classList.remove('open'); }

async function runExport() {
  $('exportAll').disabled = true;
  say('Reading your data…');
  try {
    const n = await exportAll(dateKey(new Date()));
    say(`Exported ${n.sessions} workouts and ${n.days} food days.`);
  } catch (e) { say('Export failed: ' + e.message, true); }
  $('exportAll').disabled = false;
}

$('openSettings').onclick = open;
$('settingsClose').onclick = close;
$('settings').onclick = e => { if (e.target === $('settings')) close(); };
$('exportAll').onclick = runExport;
$('settingsForm').onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  saveSettings({ defaultRestSec: +f.rest.value, usdaKey: f.usdaKey.value.trim() });
  close();
};
