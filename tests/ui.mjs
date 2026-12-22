// Browser checks against made-up data. Run with: node tests/ui.mjs [screenshot folder]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { dateKey, shiftKey, weekStart } from '../stats.js';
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
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const PAGES = ['home', 'train/log', 'train/plan', 'food/today', 'food/history', 'progress/charts', 'progress/exercise/leg-press', 'progress/exercise/sa-lat-raise', 'progress/muscles', 'progress/muscles/Quads', 'progress/weight', 'progress/calendar', 'progress/sessions'];

async function open(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, acceptDownloads: true });
  ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  page.problems = [];
  page.on('console', m => { if (m.type() === 'error') page.problems.push(m.text()); });
  page.on('pageerror', e => page.problems.push(e.message));
  await page.route(/\/firebase\.js/, async r => r.fulfill({ contentType: 'text/javascript', body: await readFile(new URL('tests/fake-firebase.js', ROOT)) }));
  await page.route(/gstatic|googleapis/, r => r.fulfill({ contentType: 'text/css', body: '' }));
  // The scanner library: it reads whatever window.fakeScan says. The camera is Chromium's fake one.
  await page.route(/cdn\.jsdelivr\.net/, r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `export const setZXingModuleOverrides = () => {};
    export class BarcodeDetector { async detect() { return window.fakeScan ? [window.fakeScan] : []; } }` }));
  page.lookups = [];
  await page.route(/openfoodfacts\.org/, r => {
    const code = r.request().url().match(/product\/(\d+)/)[1], product = page.products?.[code];
    page.lookups.push(code);
    return r.fulfill({ status: product ? 200 : 404, headers: { 'access-control-allow-origin': '*' }, json: product ? { status: 1, product } : { status: 0 } });
  });
  await page.addInitScript(() => {
    const media = navigator.mediaDevices, original = media.getUserMedia.bind(media);
    window.tracks = [];
    media.getUserMedia = async c => { const s = await original(c); window.tracks.push(...s.getTracks()); return s; };
  });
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

for (const width of [360, 390, 1280]) check(`every page fits at ${width}px`, async () => {
  const page = await open(width);
  for (const hash of PAGES) {
    await go(page, hash);
    if (hash === 'food/today') {
      await page.click('#fab');
      const fits = async name => {
        assert.equal(await sideways(page) <= 0, true, `${name} scrolls sideways`);
        assert.deepEqual(await small(page), [], `small controls on ${name}`);
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.sheet-view:not([hidden])')].filter(v => v.scrollWidth > v.clientWidth + 1).length), 0, `${name} is cut off`);
        if (shots) await page.screenshot({ path: `${shots}/${width}-add-${name}.png` });
      };
      for (const tab of ['recent', 'foods', 'meals', 'osu']) { await page.click(`#addTabs [data-tab=${tab}]`); await fits(tab); }
      await page.selectOption('#osuLoc', { index: 3 }); await page.check('#osuAllWeek'); await fits('osu-menu');
      await page.click('#addTabs [data-tab=foods]');
      await page.click('.foodrow'); await fits('amount');
      await page.click('#amountForm [data-back]');
      await page.click('#newFood'); await fits('new-food'); await page.click('#foodCancel');
      await page.click('#addTabs [data-tab=meals]'); await page.click('.foodrow'); await page.click('#amountEdit'); await fits('builder');
      await page.click('#addClose');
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

// Helpers for the Log page.
const setBox = (page, ex, i, k) => page.locator(`.ex[data-id="${ex}"] .set[data-i="${i}"] [data-k="${k}"]`);
const act = (page, ex, name, i) => page.click(`.ex[data-id="${ex}"] ${i === undefined ? '' : `.set[data-i="${i}"] `}[data-act="${name}"]`);
const result = (page, ex, i) => page.getAttribute(`.ex[data-id="${ex}"] .set[data-i="${i}"]`, 'data-result');
const mark = (page, ex, i) => page.textContent(`.ex[data-id="${ex}"] .set[data-i="${i}"] .mark`);
const order = page => page.locator('#workout .ex').evaluateAll(l => l.map(x => x.dataset.id));
async function startAnterior(page) {
  await page.click('#startWorkout');
  await page.click('#workout [data-act=day][data-v=A]');
  await page.waitForSelector('.ex[data-id="leg-press"]');
}

// Sample data: last Anterior session is leg press 260x6 then 260x5, incline 115x6 then 115x5, lat raise 27.5 at 10/9 twice.
check('workout: log, swap, reload halfway, failed save, finish', async () => {
  const page = await open(390);
  const before = Object.keys(await db(page));
  await startAnterior(page);
  await setBox(page, 'leg-press', 0, 'r').fill('8');
  assert.equal(await result(page, 'leg-press', 0), 'up');
  assert.match(await mark(page, 'leg-press', 0), /Last 260×6.*▲ Up/);
  await setBox(page, 'leg-press', 0, 'rir').fill('1');
  await act(page, 'leg-press', 'check', 0);
  assert.equal(await page.isVisible('#restbar'), true);
  assert.match(await page.textContent('#restLeft'), /^(2:00|1:59)$/);
  await act(page, 'leg-press', 'check', 1); // empty reps copy last session's
  assert.equal(await setBox(page, 'leg-press', 1, 'r').inputValue(), '5');
  assert.equal(await result(page, 'leg-press', 1), 'match');
  await act(page, 'leg-press', 'addset');
  await setBox(page, 'leg-press', 2, 'r').fill('3');
  await act(page, 'leg-press', 'type', 2); await act(page, 'leg-press', 'type', 2);
  assert.equal(await page.textContent('.ex[data-id="leg-press"] .set[data-i="2"] .num'), 'F');
  await page.fill('.ex[data-id="leg-press"] [data-note]', 'Seat 4');
  await shot(page, '390-log-midway');

  // swap a taken machine for one from the library
  await act(page, 'smith-incline', 'swap');
  await page.fill('#pickSearch', 'pull');
  if (shots) await page.screenshot({ path: `${shots}/390-picker.png` });
  assert.deepEqual(await small(page), []);
  await page.click('[data-pick="lat-pulldown"]');
  assert.deepEqual(await order(page), ['leg-press', 'lat-pulldown', 'sa-lat-raise']);
  assert.match(await mark(page, 'lat-pulldown', 0), /Last 150×8/);
  await act(page, 'lat-pulldown', 'down');

  await page.reload();
  await page.waitForSelector('.ex[data-id="leg-press"]');
  assert.deepEqual(await order(page), ['leg-press', 'sa-lat-raise', 'lat-pulldown']);
  assert.equal(await setBox(page, 'leg-press', 0, 'r').inputValue(), '8');
  assert.equal(await page.inputValue('.ex[data-id="leg-press"] [data-note]'), 'Seat 4');
  assert.equal(await page.isVisible('#restbar'), true, 'timer survives a reload');
  await go(page, 'home');
  assert.equal(await page.textContent('#startWorkout'), 'Continue');
  await page.click('#startWorkout');
  await setBox(page, 'lat-pulldown', 0, 'w').fill('140'); await setBox(page, 'lat-pulldown', 0, 'r').fill('6');
  assert.equal(await result(page, 'lat-pulldown', 0), 'down');
  await page.click('[data-act=finish]');
  await page.waitForSelector('[data-act=confirm]');
  const review = await page.textContent('#workout');
  assert.match(review, /1 up.*= 1 matched/s); assert.match(review, /1 down/); assert.match(review, /Skipped: SA cable lat raises/); assert.match(review, /Time/);
  await shot(page, '390-review');

  await page.evaluate(() => { window.fakeDb.failSaves = true; });
  await page.click('[data-act=confirm]');
  await page.waitForSelector('#status .error');
  assert.match(await page.textContent('#status'), /fake save failure/);
  assert.ok(await page.evaluate(() => localStorage.getItem('liftlog.draft').includes('leg-press')), 'draft kept');
  await page.evaluate(() => { window.fakeDb.failSaves = false; });
  await page.click('[data-act=confirm]');
  await page.waitForSelector('#workout .msg');
  assert.equal(await page.textContent('#status'), '');
  assert.equal(await page.isVisible('#restbar'), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('liftlog.draft').includes('leg-press')), false);

  const after = await db(page), added = Object.keys(after).filter(k => !before.includes(k) && k !== 'docs/library');
  assert.equal(added.length, 1);
  const { date, durationSec, ...rest } = after[added[0]];
  assert.match(added[0], new RegExp(`^docs/s-${date}-`));
  assert.ok(Number.isInteger(durationSec) && durationSec < 60);
  assert.deepEqual(rest, { day: 'A', notes: { 'leg-press': 'Seat 4' }, entries: {
    'leg-press': { name: 'Leg press', sets: [{ w: 260, r: 8, rir: 1 }, { w: 260, r: 5 }, { w: 260, r: 3, type: 'failed' }] },
    'lat-pulldown': { name: 'Lat pulldown', sets: [{ w: 140, r: 6 }] }
  } });
  assert.deepEqual(after['docs/plan'].A.map(x => x.id), ['leg-press', 'smith-incline', 'sa-lat-raise'], 'plan unchanged');
  assert.deepEqual(page.problems, []);
});

check('colors, PRs, warm-ups and unilateral sets update while typing', async () => {
  const page = await open(390);
  await startAnterior(page);
  const r = setBox(page, 'leg-press', 0, 'r');
  assert.equal(await result(page, 'leg-press', 0), '');
  await r.fill('5'); assert.equal(await result(page, 'leg-press', 0), 'down');
  await r.fill('6'); assert.equal(await result(page, 'leg-press', 0), 'match');
  await setBox(page, 'leg-press', 0, 'w').fill('300');
  assert.equal(await result(page, 'leg-press', 0), 'up'); assert.match(await mark(page, 'leg-press', 0), /PR/);
  await shot(page, '390-pr');
  await act(page, 'leg-press', 'type', 0); // warm-up: no color, no PR, next row becomes set 1
  assert.equal(await result(page, 'leg-press', 0), ''); assert.doesNotMatch(await mark(page, 'leg-press', 0), /PR|Last/);
  assert.match(await mark(page, 'leg-press', 1), /Last 260×6/);
  await setBox(page, 'sa-lat-raise', 0, 'rl').fill('10'); await setBox(page, 'sa-lat-raise', 0, 'rr').fill('9');
  assert.equal(await result(page, 'sa-lat-raise', 0), 'match');
  await setBox(page, 'sa-lat-raise', 0, 'rl').fill('11');
  assert.equal(await result(page, 'sa-lat-raise', 0), 'up');
  // a backdated workout compares with what came before it
  const now = await page.textContent('.ex[data-id="leg-press"] .sub');
  const back = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 6); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); });
  await page.fill('#workout #date', back);
  assert.notEqual(await page.textContent('.ex[data-id="leg-press"] .sub'), now);
  assert.equal(await setBox(page, 'sa-lat-raise', 0, 'rl').inputValue(), '11', 'typed sets survive a date change');
  await page.click('[data-act=discard]'); await page.click('[data-act=discard]');
  assert.equal(await setBox(page, 'leg-press', 0, 'r').inputValue(), '');
  assert.deepEqual(page.problems, []);
});

check('a set without a weight stops Finish, and swaps keep sets already done', async () => {
  const page = await open(390);
  await startAnterior(page);
  await setBox(page, 'leg-press', 0, 'r').fill('8');
  await setBox(page, 'leg-press', 0, 'w').fill('');
  await page.click('[data-act=finish]');
  assert.match(await page.textContent('#workout .msg'), /Enter a weight for Leg press, set 1/);
  await setBox(page, 'leg-press', 0, 'w').fill('260');
  await act(page, 'leg-press', 'swap');
  assert.equal(await page.locator('#pickList h3').count(), 1);
  await page.click('#pickNew');
  await page.fill('#newExercise [name=name]', 'Hack squat');
  assert.equal(await page.inputValue('#newExercise [name=muscle]'), 'Quads');
  await shot(page, '390-new-exercise');
  assert.deepEqual(await small(page), []);
  await page.click('#newExercise [type=submit]');
  const ids = await order(page);
  assert.equal(ids.length, 4); assert.equal(ids[0], 'leg-press');
  assert.equal(await page.locator('.ex[data-id="leg-press"] .set[data-i]').count(), 1);
  await setBox(page, ids[1], 0, 'w').fill('90'); await setBox(page, ids[1], 0, 'r').fill('10');
  assert.doesNotMatch(await mark(page, ids[1], 0), /PR|▲/, 'first time is neutral');
  await page.waitForTimeout(80);
  const lib = (await db(page))['docs/library'].exercises;
  assert.deepEqual(lib[ids[1]], { name: 'Hack squat', uni: false, reps: '6-8', inc: 5, primary: ['Quads'], secondary: [] });
  assert.equal(lib['old-lift'].name, 'Retired lift');
  assert.deepEqual(page.problems, []);
});

check('rest timer: adjust, skip, own rest time, ends on its own', async () => {
  const page = await open(390);
  await go(page, 'train/plan');
  await page.click('#lift [data-act=day][data-v=A]');
  await page.fill('[data-f=restSec][data-ex="leg-press"]', '45');
  await page.waitForTimeout(650);
  assert.equal((await db(page))['docs/plan'].A[0].restSec, 45);
  await go(page, 'home');
  await startAnterior(page);
  await act(page, 'leg-press', 'check', 0);
  assert.match(await page.textContent('#restLeft'), /^0:4[45]$/);
  await page.click('[data-rest="15"]');
  assert.match(await page.textContent('#restLeft'), /^(1:00|0:59)$/);
  assert.deepEqual(await small(page), []);
  await page.click('[data-rest=skip]');
  assert.equal(await page.isVisible('#restbar'), false);
  await act(page, 'leg-press', 'check', 1);
  for (let i = 0; i < 3; i++) await page.click('[data-rest="-15"]');
  await page.waitForTimeout(100);
  assert.equal(await page.isVisible('#restbar'), false);
  assert.deepEqual(page.problems, []);
});

check('an unsaved workout from the previous version still opens', async () => {
  const page = await open(390);
  await page.evaluate(() => { const d = new Date(); localStorage.setItem('liftlog.draft', JSON.stringify({ day: 'A', date: new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), draft: { 'leg-press': [null, { w: '265', r: '7' }] } })); });
  await page.reload();
  await go(page, 'train/log');
  await page.waitForSelector('.ex[data-id="leg-press"]');
  assert.equal(await setBox(page, 'leg-press', 1, 'w').inputValue(), '265');
  assert.equal(await setBox(page, 'leg-press', 1, 'r').inputValue(), '7');
  assert.deepEqual(page.problems, []);
});

check('editing a session keeps RIR, set types, notes and time', async () => {
  const page = await open(390);
  await page.evaluate(() => {
    const id = Object.keys(window.fakeDb.data).filter(k => k.startsWith('docs/s-') && window.fakeDb.data[k].entries['leg-press']).sort().pop();
    const s = window.fakeDb.data[id];
    Object.assign(s, { durationSec: 3000, notes: { 'leg-press': 'Seat 4', skipped: 'Machine broken' } });
    s.entries['leg-press'].sets = [{ w: 100, r: 5, type: 'warmup' }, { w: 260, r: 6, rir: 2 }, { w: 260, r: 5, type: 'failed' }];
    sessionStorage.setItem('fake-firestore', JSON.stringify(window.fakeDb.data));
    window.name = id;
  });
  await page.reload();
  await go(page, 'progress/calendar');
  await page.locator('[data-act=calday]').last().click();
  await page.click('[data-act=caledit]');
  await page.waitForSelector('[data-act=saveedit]');
  assert.equal(await page.evaluate(() => location.hash), '#progress/edit');
  await setBox(page, 'leg-press', 1, 'r').fill('9');
  await shot(page, '390-edit');
  await page.click('[data-act=saveedit]');
  await page.waitForSelector('#lift .hist');
  const s = await page.evaluate(() => window.fakeDb.data[window.name]);
  assert.deepEqual(s.entries['leg-press'].sets, [{ w: 100, r: 5, type: 'warmup' }, { w: 260, r: 9, rir: 2 }, { w: 260, r: 5, type: 'failed' }]);
  assert.equal(s.durationSec, 3000); assert.deepEqual(s.notes, { 'leg-press': 'Seat 4', skipped: 'Machine broken' });
  await page.goBack(); await page.waitForTimeout(80);
  assert.equal(await page.isVisible('#lift .hist'), true, 'going back to a closed edit shows Sessions');
  assert.deepEqual(page.problems, []);
});

check('exercise page: chart, PRs, ranges, best weights, history', async () => {
  const page = await open(390);
  await go(page, 'train/log');
  await page.click('#workout .ex h2 a');
  await page.waitForSelector('#exChart svg');
  assert.match(await page.evaluate(() => location.hash), /^#progress\/exercise\/lat-pulldown$/);
  assert.equal(await page.textContent('#subnav [aria-pressed=true]'), 'Lifts');
  await go(page, 'progress/exercise/leg-press');
  // The Lifts list and the chart agree on the stronger side.
  await go(page, 'progress/charts');
  assert.match(await page.textContent('#lift a[href$="sa-lat-raise"]'), /38/);
  await go(page, 'progress/exercise/leg-press');
  // 8 anterior sessions, 6 days apart: the newest is yesterday.
  const dots = () => page.locator('#exChart .pt').count();
  assert.equal(await dots(), 8);
  await page.click('[data-act=range][data-v="4W"]');
  assert.equal(await dots(), 5);
  assert.ok(await page.locator('#exChart .pr-pt').count() > 0);
  await page.click('[data-act=metric][data-v=top]');
  assert.match(await page.textContent('#exPicked'), /Top weight: 260 lb/);
  await page.locator('#exChart svg').focus();
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  assert.match(await page.textContent('#exPicked'), /Top weight: 240 lb/);
  const best = await page.locator('.best tbody tr').evaluateAll(l => l.map(r => [r.cells[0].textContent, r.cells[1].textContent]));
  assert.deepEqual(best, [['5', '260 lb'], ['6', '260 lb'], ['7', '260 lb'], ['8', '240 lb']]);
  assert.equal(await page.locator('#exercise .hist li').count(), 8);
  assert.ok(await page.locator('#exercise .hist .up').count() > 0 && await page.locator('#exercise .hist .down').count() > 0);
  await go(page, 'progress/exercise/sa-lat-raise');
  await page.click('[data-act=metric][data-v=vol]');
  assert.equal(await page.locator('#exChart .ln').count(), 2);
  await go(page, 'progress/exercise/nope');
  assert.match(await page.textContent('#exercise'), /not in your library/);
  assert.deepEqual(page.problems, []);
});

check('muscles page: weekly counts, weeks, assign, edit', async () => {
  const page = await open(390);
  await go(page, 'progress/muscles');
  await page.click('[data-week="-7"]');
  // Every whole week of made-up data has 2 sets per exercise in each session.
  const saved = await db(page), lib = saved['docs/library'].exercises, monday = weekStart(shiftKey(dateKey(new Date()), -7));
  const inWeek = Object.values(saved).filter(d => d.entries && d.day && d.date >= monday && d.date < shiftKey(monday, 7));
  const want = m => inWeek.flatMap(d => Object.keys(d.entries)).reduce((n, id) => n + (lib[id].primary.includes(m) ? 2 : lib[id].secondary.includes(m) ? 1 : 0), 0);
  const got = m => page.locator('#muscles .hist li', { has: page.locator(`a:text-is("${m}")`) }).locator('b').textContent();
  for (const m of ['Quads', 'Glutes', 'Lats', 'Triceps', 'Calves']) assert.equal(Number(await got(m)), want(m), m);
  assert.match(await page.textContent('#muscles'), /Assign muscles[^]*Retired lift/);
  await shot(page, '390-muscles-last-week');
  await page.click('#muscles a:text-is("Retired lift")');
  await page.click('.chips [data-v=Chest]'); await page.click('.chips [data-v=Biceps]'); await page.click('.chips [data-v=Biceps]');
  await page.waitForTimeout(80);
  await shot(page, '390-assign');
  const after = (await db(page))['docs/library'].exercises;
  assert.deepEqual([after['old-lift'].primary, after['old-lift'].secondary], [['Chest'], ['Biceps']]);
  assert.deepEqual(after['leg-press'], lib['leg-press']);
  await go(page, 'progress/muscles');
  assert.ok(!(await page.textContent('#muscles')).includes('Assign muscles'));
  await page.locator('.bodymap a[aria-label^="Quads"] ellipse').first().click();
  await page.waitForSelector('.bars');
  assert.equal(await page.locator('.bars > div').count(), 8);
  assert.match(await page.textContent('#muscles .hist'), /Leg press/);
  assert.deepEqual(page.problems, []);
});

check('opening an exercise keeps the workout and the session edit', async () => {
  const page = await open(390);
  await startAnterior(page);
  await setBox(page, 'leg-press', 0, 'r').fill('9');
  await page.click('.ex[data-id="leg-press"] h2 a');
  await page.click('.navbtn[data-tab=train]');
  assert.equal(await setBox(page, 'leg-press', 0, 'r').inputValue(), '9');
  await go(page, 'progress/sessions');
  await page.locator('[data-act=editsess]').first().click();
  await page.waitForSelector('#workout .ex');
  const id = await page.locator('#workout .ex').first().getAttribute('data-id');
  await setBox(page, id, 0, 'w').fill('77');
  await page.locator('#workout .ex h2 a').first().click();
  await page.waitForSelector('#exercise h2');
  await page.goBack();
  assert.equal(await setBox(page, id, 0, 'w').inputValue(), '77');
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
  await page.click('#fab'); await page.click('[data-tab=foods]');
  await page.click('.foodrow:has-text("Greek yogurt")'); await page.click('#amountForm .primary');
  assert.match(await page.textContent('#toastText'), /Added/);
  await page.waitForTimeout(400);
  await shot(page, '390-toast');
  await page.click('#addClose');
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

const today = dateKey(new Date()), pick = (page, name) => page.click(`.foodrow:has-text("${name}")`);
const logged = async (page, date = today) => (await db(page))[`cal/day-${date}`]?.entries ?? [];
const totals = page => page.locator('#amountTotals b').allTextContents();
const saves = page => page.waitForTimeout(100);

check('add food: recent, search, amount, grams, new food, edit, delete', async () => {
  const page = await open(390), before = (await logged(page)).length;
  await go(page, 'food/today');
  await page.click('#fab');
  assert.equal(await page.locator('.foodrow').count(), 2); // Recent has each food once
  await page.click('[data-tab=foods]');
  await page.fill('#foodSearch', 'burr');
  assert.equal(await page.locator('.foodrow').count(), 1);
  await pick(page, 'burrito');
  await page.fill('#amountForm [name=qty]', '1.5');
  assert.deepEqual(await totals(page), ['1170', '78g', '135g', '33g']);
  await page.selectOption('#amountForm [name=meal]', 'Snack');
  await page.click('#amountForm .primary'); await saves(page);
  let last = (await logged(page)).at(-1);
  assert.deepEqual([last.name, last.qty, last.meal, last.na, last.k, 'servingG' in last], ['Chicken burrito bowl with extra rice', 1.5, 'Snack', 1200, null, false]);
  // A new food with a serving weight can be logged in grams. The meal picked before is kept.
  await page.fill('#foodSearch', 'Rice, cooked'); await page.click('#newFood');
  for (const [k, v] of Object.entries({ servingG: 200, cal: 260, p: 5, c: 57, f: 0.5, na: 2 })) await page.fill(`#foodForm [name=${k}]`, String(v));
  await page.click('#foodForm .primary');
  await page.click('#unitWrap label:nth-child(2)');
  assert.equal(await page.inputValue('#amountForm [name=qty]'), '200');
  await page.fill('#amountForm [name=qty]', '150');
  assert.deepEqual(await totals(page), ['195', '3.8g', '42.8g', '0.4g']);
  assert.equal(await page.inputValue('#amountForm [name=meal]'), 'Snack');
  await shot(page, '390-grams');
  await page.click('#amountForm .primary'); await saves(page);
  last = (await logged(page)).at(-1);
  assert.deepEqual([last.name, last.qty, last.servingG, last.fib], ['Rice, cooked', 0.75, 200, null]);
  let foods = (await db(page))['cal/settings'].foods;
  assert.deepEqual([foods.length, foods.at(-1).servingG, foods.at(-1).k], [4, 200, null]);
  // Edit, then delete with undo.
  await pick(page, 'Rice, cooked'); await page.click('#amountEdit');
  await page.fill('#foodForm [name=servingG]', ''); await page.fill('#foodForm [name=cal]', '250'); await page.click('#foodForm .primary');
  assert.deepEqual((await totals(page))[0], '250');
  await saves(page); foods = (await db(page))['cal/settings'].foods;
  assert.deepEqual([foods.length, foods.at(-1).cal, 'servingG' in foods.at(-1)], [4, 250, false]);
  await page.click('#amountDelete'); await saves(page);
  assert.equal((await db(page))['cal/settings'].foods.length, 3);
  await page.click('#toastUndo'); await saves(page);
  assert.equal((await db(page))['cal/settings'].foods.length, 4);
  await page.click('#addClose');
  assert.match(await page.textContent('#log'), /Rice, cooked 150 g/);
  assert.equal((await logged(page)).length, before + 2);
  assert.deepEqual(page.problems, []);
});

check('barcode: found, saved, not found, missing calories, camera stops', async () => {
  const page = await open(390);
  page.products = {
    '0012345678905': { product_name: 'Oat bar', brands: 'Acme', serving_quantity: 40, serving_quantity_unit: 'g', nutriments: { 'energy-kcal_100g': 450, proteins_100g: 10, carbohydrates_100g: 60, fat_100g: 15, sodium_100g: 0.25 } },
    '96385074': { product_name: 'Mystery', nutriments: { proteins_100g: 3 } }
  };
  const live = () => page.evaluate(() => window.tracks.filter(t => t.readyState === 'live').length);
  const scan = async code => { await page.evaluate(c => { window.fakeScan = c; }, code); await page.click('#scanOpen'); };
  await go(page, 'food/today');
  await page.click('#fab');
  await page.click('#scanOpen'); await page.waitForFunction(() => window.tracks.some(t => t.readyState === 'live'));
  if (shots) await page.screenshot({ path: `${shots}/390-scan.png` });
  await page.click('#addClose'); await page.waitForTimeout(250);
  assert.equal(await live(), 0, 'closing the sheet stops the camera');
  await page.click('#fab');
  await scan({ rawValue: '0012345678905', format: 'ean_13' });
  await page.waitForSelector('#amountForm:not([hidden])');
  assert.equal(await page.textContent('#amountName'), 'Oat bar (Acme)');
  assert.deepEqual(await totals(page), ['180', '4g', '24g', '6g']);
  assert.equal(await live(), 0);
  await page.click('#amountForm .primary'); await saves(page);
  const food = (await db(page))['cal/settings'].foods.at(-1);
  assert.deepEqual([food.barcode, food.servingG, food.na, food.k, 'serving' in food], ['0012345678905', 40, 100, null, false]);
  await scan({ rawValue: '0012345678905', format: 'ean_13' });
  await page.waitForSelector('#amountForm:not([hidden])');
  assert.deepEqual(page.lookups, ['0012345678905'], 'a saved barcode is not looked up again');
  await page.click('#amountForm [data-back]');
  await scan({ rawValue: '96385074', format: 'ean_8' });
  await page.waitForSelector('#foodDialog.open');
  assert.match(await page.textContent('#foodWhy'), /missing calories, carbs, fat/);
  assert.equal(await page.inputValue('#foodForm [name=p]'), '3');
  if (shots) await page.screenshot({ path: `${shots}/390-barcode-form.png` });
  await page.click('#foodCancel');
  await scan({ rawValue: '4006381333931', format: 'ean_13' });
  await page.waitForSelector('#foodDialog.open');
  assert.match(await page.textContent('#foodWhy'), /no product for barcode 4006381333931/);
  for (const [k, v] of Object.entries({ name: 'Label food', cal: 100, p: 1, c: 2, f: 3 })) await page.fill(`#foodForm [name=${k}]`, String(v));
  await page.click('#foodForm .primary'); await saves(page);
  assert.equal((await db(page))['cal/settings'].foods.at(-1).barcode, '4006381333931');
  assert.equal(page.lookups.length, 3);
  assert.deepEqual(page.problems.filter(p => !p.includes('404')), []); // the browser itself reports the missing product
});

check('USDA search: needs a key, runs on submit, logs grams, shows errors', async () => {
  const page = await open(390), asked = [];
  let status = 200;
  const food = (description, dataType, cal, extra) => ({ description, dataType, foodNutrients: [[dataType === 'Foundation' ? 2047 : 1008, 'KCAL', cal], [1003, 'G', 20], [1004, 'G', 2], [1005, 'G', 0]].map(([nutrientId, unitName, value]) => ({ nutrientId, unitName, value })), ...extra });
  await page.route(/api\.nal\.usda\.gov/, r => {
    asked.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: status === 200 ? { foods: [food('CHICKEN STRIPS', 'Branded', 210, { brandOwner: 'Acme', servingSizeUnit: 'g' }), food('Chicken, breast, raw', 'Foundation', 106), { description: 'No numbers', dataType: 'SR Legacy', foodNutrients: [] }] } : { error: {} } });
  });
  await go(page, 'food/today');
  await page.click('#fab');
  await page.fill('#foodSearch', 'chicken'); await page.press('#foodSearch', 'Enter');
  assert.match(await page.textContent('#foodList'), /needs a free USDA key/);
  if (shots) await page.screenshot({ path: `${shots}/390-usda-nokey.png` });
  await page.click('[data-settings]');
  await page.fill('[name=usdaKey]', 'MY-KEY'); await page.click('#settingsSave');
  assert.equal(asked.length, 0);
  await page.fill('#foodSearch', 'chicken breast');
  await page.waitForTimeout(100);
  assert.equal(asked.length, 0, 'typing does not search');
  await page.click('#foodList button[type=submit]');
  await page.waitForSelector('.foodrow:has-text("breast, raw")');
  assert.deepEqual([asked.length, asked[0].get('query'), asked[0].get('api_key')], [1, 'chicken breast', 'MY-KEY']);
  assert.deepEqual(await page.locator('#foodList h3').allTextContents(), ['USDA basic foods', 'USDA packaged foods']);
  assert.equal(await page.locator('.foodrow').count(), 2);
  assert.deepEqual(await small(page), []);
  if (shots) await page.screenshot({ path: `${shots}/390-usda.png` });
  await pick(page, 'breast, raw');
  await page.click('#unitWrap label:nth-child(2)'); await page.fill('#amountForm [name=qty]', '170');
  assert.deepEqual((await totals(page)).slice(0, 2), ['180.2', '34g']);
  await page.click('#amountForm .primary'); await saves(page);
  const last = (await logged(page)).at(-1), saved = (await db(page))['cal/settings'].foods.at(-1);
  assert.deepEqual([last.qty, last.servingG, last.fib, saved.name, saved.servingG], [1.7, 100, null, 'Chicken, breast, raw', 100]);
  for (const [code, text] of [[403, /did not accept your key/], [429, /search limit/]]) {
    status = code;
    await page.fill('#foodSearch', 'x' + code); await page.press('#foodSearch', 'Enter');
    await page.waitForFunction(() => document.getElementById('foodList').textContent.includes('Search failed'));
    assert.match(await page.textContent('#foodList'), text);
  }
  await page.click('[data-tab=foods]');
  assert.match(await page.textContent('#foodList'), /No match here/);
  assert.deepEqual(page.problems.filter(p => !/40\d|429/.test(p)), []);
});

check('recipes: yield splits the total, and old meals stay one serving', async () => {
  const page = await open(390);
  await go(page, 'food/today');
  await page.click('#fab'); await page.click('[data-tab=meals]');
  await pick(page, 'Post-lift plate');
  assert.deepEqual(await totals(page), ['1100', '112g', '100g', '26g']);
  await page.click('#amountEdit');
  assert.equal(await page.inputValue('#bYield'), '1');
  await page.fill('#bYield', '4');
  assert.match(await page.textContent('#bTotal'), /^275 cal/);
  await page.locator('#bResults .foodrow').first().click();
  assert.equal(await page.locator('#bItems .bi').count(), 3);
  await page.locator('[data-bremove]').last().click();
  await page.click('#bSave'); await saves(page);
  const meal = (await db(page))['cal/settings'].meals[0];
  assert.deepEqual([meal.id, meal.yield, meal.items.length, meal.cat], ['m1', 4, 2, 'Dinner']);
  await pick(page, 'Post-lift plate'); await page.fill('#amountForm [name=qty]', '2'); await page.click('#amountForm .primary'); await saves(page);
  const last = (await logged(page)).at(-1);
  assert.deepEqual([last.cal, last.qty, last.na, last.k], [275, 2, 300, null]);
  await page.click('#newMeal'); await page.click('#bSave');
  assert.match(await page.textContent('#bMsg'), /name/);
  assert.deepEqual(page.problems, []);
});

check('copy a meal from yesterday, copy a day, weekly average', async () => {
  const page = await open(390), start = await logged(page);
  await go(page, 'food/today');
  await page.click('[data-copymeal=Lunch]'); await saves(page);
  let now = await logged(page);
  const source = (await logged(page, shiftKey(today, -1))).filter(e => e.meal === 'Lunch');
  assert.equal(now.length, start.length + 1);
  const { cat, ...plain } = source[0];
  assert.deepEqual({ ...now.at(-1), id: 0 }, { ...plain, id: 0 });
  assert.notEqual(now.at(-1).id, source[0].id);
  await page.click('#toastUndo'); await saves(page);
  assert.deepEqual(await logged(page), start);
  await go(page, 'food/history');
  await page.click(`[data-copyday="${shiftKey(today, -2)}"]`); await saves(page);
  now = await logged(page);
  assert.equal(now.length, start.length + 2);
  assert.equal(await page.evaluate(() => location.hash), '#food/history');
  assert.deepEqual((await db(page))[`cal/day-${today}`].water, [16, 32]);
  const saved = await db(page), monday = weekStart(today);
  const days = Array.from({ length: 7 }, (_, i) => saved[`cal/day-${shiftKey(monday, i)}`]?.entries).filter(l => l?.length);
  const cal = days.flat().reduce((n, e) => n + e.cal * e.qty, 0) / days.length;
  assert.ok((await page.textContent('#weekAvg')).includes(String(Math.round(cal * 10) / 10)));
  assert.match(await page.textContent('#weekNote'), new RegExp(`^${days.length} day`));
  assert.deepEqual(page.problems, []);
});

check('nothing can be saved until weights have loaded', async () => {
  const page = await open(390);
  await page.evaluate(() => sessionStorage.setItem('fake-silent', 'cal/weights'));
  await page.reload();
  await go(page, 'food/today');
  await page.waitForTimeout(200);
  for (const id of ['#waterGoal', '#editTargets', '[data-water="8"]', '#fab']) assert.equal(await page.locator(id).first().isDisabled(), true, id);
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
