import { F, userCol } from './firebase.js';

// Reads from the server only, so an offline export fails instead of saving a partial file.
async function readAll(name) {
  const snap = await F.getDocsFromServer(await userCol(name));
  return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
}

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Everything under docs and cal in one file, without the USDA key.
export async function exportAll(date) {
  const [docs, cal] = await Promise.all([readAll('docs'), readAll('cal')]);
  if (cal.settings) delete cal.settings.usdaKey;
  download(`fitness-${date}-backup.json`, { kind: 'fitness-backup', exported: new Date().toISOString(), docs, cal });
  return { sessions: Object.keys(docs).filter(id => id.startsWith('s-')).length, days: Object.keys(cal).filter(id => id.startsWith('day-')).length };
}
