// Rest timer bar and keeping the screen awake. The end time is stored, so it stays right after the phone locks.
import { saveLocal, readLocal } from './lift-data.js';

const KEY = 'liftlog.rest', bar = document.getElementById('restbar'), left = document.getElementById('restLeft');
const LATE_MS = 3000; // a page that wakes up later than this shows no sound
let end = readLocal(KEY), tick = null, audio = null;

function show(on) { bar.hidden = !on; document.body.classList.toggle('resting', on); }
function setEnd(t) { end = t; saveLocal(KEY, end); }

function beep() {
  for (const at of [0, 0.25]) {
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = 880; gain.gain.value = 0.2;
    osc.connect(gain).connect(audio.destination);
    osc.start(audio.currentTime + at); osc.stop(audio.currentTime + at + 0.15);
  }
}
function draw() {
  const ms = end - Date.now();
  if (ms <= 0) {
    if (audio && ms > -LATE_MS) beep();
    stopRest();
    return;
  }
  const s = Math.ceil(ms / 1000);
  left.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function run() { clearInterval(tick); tick = setInterval(draw, 250); show(true); draw(); }

// Call from a tap: browsers only allow sound that a tap set up.
export function startRest(seconds) {
  audio ??= new AudioContext();
  audio.resume();
  setEnd(Date.now() + seconds * 1000);
  run();
}
export function stopRest() { clearInterval(tick); show(false); setEnd(null); }

bar.onclick = e => {
  const b = e.target.closest('[data-rest]');
  if (!b) return;
  if (b.dataset.rest === 'skip') { stopRest(); return; }
  setEnd(end + b.dataset.rest * 1000); draw();
};
if (end) run();

/* ---------- screen ---------- */
let wanted = false, lock = null;
async function requestLock() {
  if (!wanted || lock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  // The phone may refuse, for example on low battery. The workout still works, the screen just sleeps.
  lock = await navigator.wakeLock.request('screen').catch(() => null);
  lock?.addEventListener('release', () => { lock = null; });
  if (!wanted) lock?.release();
}
export function keepAwake(on) { wanted = on; if (on) requestLock(); else lock?.release(); }
document.addEventListener('visibilitychange', requestLock);
