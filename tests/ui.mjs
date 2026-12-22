// Browser checks against made-up data. Run with: node tests/ui.mjs [screenshot folder]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = new URL('../', import.meta.url), shots = process.argv[2];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' };
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  const body = await readFile(new URL(path, ROOT)).catch(() => null);
  res.writeHead(body ? 200 : 404, { 'content-type': TYPES[path.split('.').pop()] || 'text/plain' });
  res.end(body);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const PAGES = ['home', 'train/log', 'train/plan', 'food/today', 'food/history', 'progress/charts', 'progress/weight', 'progress/calendar', 'progress/sessions'];

async function open(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, acceptDownloads: true });
  ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  page.problems = [];
  page.on('console', m => { if (m.type() === 'error') page.problems.push(m.text()); });
  page.on('pageerror', e => page.problems.push(e.message));
  await page.route('**/firebase.js', async r => r.fulfill({ contentType: 'text/javascript', body: await readFile(new URL('tests/fake-firebase.js', ROOT)) }));
  await page.route(/gstatic|googleapis/, r => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.goto(base);
  await page.waitForSelector('#startWorkout');
  await page.waitForSelector('#home .macros');
  return page;
}
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash).then(() => page.waitForTimeout(80));
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const db = page => page.evaluate(() => window.fakeDb.data);
const sideways = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
// Visible controls that are too small. Calendar squares and chart points are exempt.
const small = page => page.evaluate(() => [...document.querySelectorAll('button, select, input:not([type=checkbox]):not([type=range])')]
  .filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed')
  .map(e => ({ e, r: e.getBoundingClientRect() })).filter(({ e, r }) => r.width && (r.height < 43.5 || r.width < 43.5 || (e.matches('input, select') && parseFloat(getComputedStyle(e).fontSize) < 16)))
  .map(({ e, r }) => `${e.id || e.name || e.textContent.trim()} ${Math.round(r.width)}x${Math.round(r.height)} ${getComputedStyle(e).fontSize}`));

// Checks run side by side, each in its own browser context.
const checks = [];
function check(name, fn) {
  checks.push(fn().then(() => console.log('ok    ' + name), e => { process.exitCode = 1; console.log(`FAIL  ${name}\n${e.stack}`); }));
}

for (const width of [390, 1280]) check(`every page fits at ${width}px`, async () => {
  const page = await open(width);
  for (const hash of PAGES) {
    await go(page, hash);
    if (hash === 'food/today') for (const tab of ['new', 'saved', 'meals', 'osu']) {
      if (tab === 'new') await page.click('#fab');
      await page.click(`#cal [data-tab=${tab}]`);
      assert.equal(await sideways(page) <= 0, true, `${tab} scrolls sideways`);
      assert.deepEqual(await small(page), [], `small controls on ${tab}`);
      await shot(page, `${width}-add-${tab}`);
    }
    assert.equal(await sideways(page) <= 0, true, `${hash} scrolls sideways`);
    assert.deepEqual(await small(page), [], `small controls on ${hash}`);
    await shot(page, `${width}-${hash.replace('/', '-')}`);
  }
  await page.click('#openSettings');
  assert.deepEqual(await small(page), []);
  await page.waitForTimeout(50);
  if (shots) await page.screenshot({ path: `${shots}/${width}-settings.png` });
  await page.click('#settingsClose');
  await go(page, 'food/today');
  await page.click('#editTargets');
  if (shots) await page.screenshot({ path: `${shots}/${width}-goal.png` });
  assert.deepEqual(page.problems, []);
});

check('workout: start, reload halfway, failed save, finish', async () => {
  const page = await open(390);
  const before = Object.keys(await db(page));
  await page.click('#startWorkout');
  const fill = (ex, i, k, v) => page.fill(`[data-ex="${ex}"][data-i="${i}"][data-k="${k}"]`, v);
  await page.waitForSelector('[data-ex="lat-pulldown"]');
  await page.click('[data-act=day][data-v=A]');
  await fill('leg-press', 0, 'w', '260'); await fill('leg-press', 0, 'r', '8');
  await page.reload();
  await page.waitForSelector('[data-ex="leg-press"]');
  assert.equal(await page.inputValue('[data-ex="leg-press"][data-i="0"][data-k="r"]'), '8');
  await go(page, 'home');
  assert.equal(await page.textContent('#startWorkout'), 'Continue');
  await page.click('#startWorkout');
  await fill('leg-press', 1, 'r', '7');
  await fill('sa-lat-raise', 0, 'rl', '12'); await fill('sa-lat-raise', 0, 'rr', '11');
  await page.click('[data-act=save]');
  await shot(page, '390-review');

  await page.evaluate(() => { window.fakeDb.failSaves = true; });
  await page.click('[data-act=confirm]');
  await page.waitForSelector('#status .error');
  assert.match(await page.textContent('#status'), /fake save failure/);
  await shot(page, '390-save-error');
  assert.ok(await page.evaluate(() => localStorage.getItem('liftlog.draft').includes('leg-press')), 'draft kept');
  await page.evaluate(() => { window.fakeDb.failSaves = false; });
  await page.click('[data-act=confirm]');
  await page.waitForSelector('#liftApp .msg');
  assert.equal(await page.textContent('#status'), '');
  assert.equal(await page.evaluate(() => localStorage.getItem('liftlog.draft').includes('leg-press')), false);

  const after = await db(page), added = Object.keys(after).filter(k => !before.includes(k));
  assert.equal(added.length, 1);
  const { date, ...rest } = after[added[0]];
  assert.match(added[0], new RegExp(`^docs/s-${date}-`));
  assert.deepEqual(rest, { day: 'A', entries: {
    'leg-press': { name: 'Leg press', sets: [{ w: 260, r: 8 }, { w: 260, r: 7 }] },
    'sa-lat-raise': { name: 'SA cable lat raises', sets: [{ w: 27.5, rl: 12, rr: 11 }] }
  } });
  await go(page, 'home');
  assert.match(await page.textContent('#home'), /Last session.*Anterior/s);
  await shot(page, '390-home-after');
  assert.deepEqual(page.problems, []);
});

check('edit a session from the calendar', async () => {
  const page = await open(390);
  await go(page, 'progress/calendar');
  await page.locator('[data-act=calday]').first().click();
  await page.click('[data-act=caledit]');
  await page.waitForSelector('[data-act=saveedit]');
  assert.equal(await page.evaluate(() => location.hash), '#progress/sessions');
  await page.locator('[data-ek=r]').first().fill('9');
  await page.click('[data-act=saveedit]');
  await page.waitForTimeout(80);
  assert.ok(Object.values(await db(page)).some(d => d.entries && Object.values(d.entries).some(e => e.sets && e.sets[0].r === 9)));
  assert.deepEqual(page.problems, []);
});

check('settings save, keep unknown fields, export without the key', async () => {
  const page = await open(390);
  await page.click('#openSettings');
  assert.equal(await page.inputValue('[name=rest]'), '120');
  await page.fill('[name=rest]', '150'); await page.fill('[name=usdaKey]', 'SECRET-KEY');
  await page.click('#settingsSave');
  await go(page, 'food/today');
  await page.click('[data-water="16"]');
  await page.fill('#waterGoal', '120'); await page.press('#waterGoal', 'Tab');
  await page.waitForTimeout(80);
  const saved = await db(page), s = saved['cal/settings'];
  assert.deepEqual([s.defaultRestSec, s.usdaKey, s.waterGoal, s.futureField, s.foods.length, s.meals.length], [150, 'SECRET-KEY', 120, 'keep me', 3, 1]);
  await page.click('#openSettings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportAll')]);
  const text = await readFile(await dl.path(), 'utf8'), file = JSON.parse(text);
  assert.ok(!text.includes('SECRET-KEY') && !text.includes('usdaKey'));
  assert.equal(Object.keys(file.docs).length + Object.keys(file.cal).length, Object.keys(saved).length);
  for (const [path, data] of Object.entries(saved)) {
    const [col, id] = path.split('/'), { usdaKey, ...rest } = data;
    assert.deepEqual(file[col][id], rest);
  }
  assert.match(dl.suggestedFilename(), /-backup\.json$/);
  assert.deepEqual(page.problems, []);
});

check('food: add, undo, weigh-in, history link', async () => {
  const page = await open(390);
  await go(page, 'food/today');
  await page.click('#fab'); await page.click('[data-tab=saved]');
  await page.click('[data-add=greekyogurt]');
  assert.match(await page.textContent('#toastText'), /Added/);
  await page.waitForTimeout(400);
  await shot(page, '390-toast');
  await page.click('#toastUndo');
  await go(page, 'progress/weight');
  const count = async () => Object.keys((await db(page))['cal/weights'].entries).length, n = await count();
  await page.fill('[name=lb]', '183.4'); await page.click('#weightForm button');
  await page.waitForTimeout(80);
  assert.equal(await count(), n);
  await go(page, 'home');
  assert.match(await page.textContent('#home'), /183\.4/);
  await go(page, 'food/history');
  await page.locator('#history tr.click').nth(2).click();
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => location.hash), '#food/today');
  assert.deepEqual(page.problems, []);
});

check('nothing can be saved until weights have loaded', async () => {
  const page = await open(390);
  await page.evaluate(() => sessionStorage.setItem('fake-silent', 'cal/weights'));
  await page.reload();
  await go(page, 'food/today');
  await page.waitForTimeout(200);
  for (const id of ['#waterGoal', '#editTargets', '[data-water="8"]']) assert.equal(await page.locator(id).first().isDisabled(), true, id);
  await go(page, 'progress/weight');
  assert.equal(await page.locator('#weightForm button').isDisabled(), true);
  await page.click('#openSettings');
  assert.equal(await page.locator('#settingsSave').isDisabled(), true);
});

check('a damaged plan shows an error and is not replaced', async () => {
  const page = await open(390);
  await page.evaluate(() => sessionStorage.setItem('fake-bad-plan', '1'));
  await page.reload();
  await page.waitForSelector('#status .error');
  assert.match(await page.textContent('#status'), /unexpected shape/);
  await page.waitForTimeout(600);
  assert.deepEqual((await db(page))['docs/plan'], { A: 'broken' });
});

await Promise.all(checks);
await browser.close(); server.close();
