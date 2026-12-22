// Routing: #tab, #tab/page or #tab/page/item. Each page belongs to one module, which draws it when shown.
import * as lift from './lift.js';
import * as workout from './workout.js';
import * as exercise from './exercise.js';
import * as muscles from './muscles.js';
import * as cal from './calories.js';
import * as home from './home.js';
import './settings.js';

const TABS = {
  home: { title: 'Home', pages: [{ id: 'home', section: 'home', module: home }] },
  train: { title: 'Train', pages: [
    { id: 'log', label: 'Log', section: 'workout', module: workout },
    { id: 'plan', label: 'Exercises', section: 'lift', module: lift }
  ] },
  food: { title: 'Food', pages: [
    { id: 'today', label: 'Today', section: 'cal', module: cal },
    { id: 'history', label: 'History', section: 'cal', module: cal }
  ] },
  progress: { title: 'Progress', pages: [
    { id: 'charts', label: 'Lifts', section: 'lift', module: lift },
    { id: 'muscles', label: 'Muscles', section: 'muscles', module: muscles },
    { id: 'weight', label: 'Weight', section: 'cal', module: cal },
    { id: 'calendar', label: 'Calendar', section: 'lift', module: lift },
    { id: 'sessions', label: 'Sessions', section: 'lift', module: lift },
    // Opened from other pages, so they have no button. `under` is the button to mark.
    { id: 'exercise', under: 'charts', section: 'exercise', module: exercise },
    { id: 'edit', under: 'sessions', section: 'workout', module: workout }
  ] }
};
const lastHash = {}; // tab -> hash, so a tab reopens where it was left
const $ = id => document.getElementById(id);

function drawSubnav(tab, pages, page) {
  $('subnav').hidden = pages.length === 1;
  $('subnav').innerHTML = pages.filter(p => p.label).map(p => `<button data-hash="${tab}/${p.id}" aria-pressed="${p.id === (page.under || page.id)}">${p.label}</button>`).join('');
}

function route() {
  const [hashTab, hashPage, item] = location.hash.slice(1).split('/').map(decodeURIComponent);
  const tab = TABS[hashTab] ? hashTab : 'home';
  const { title, pages } = TABS[tab];
  const page = pages.find(p => p.id === hashPage) || pages[0];
  lastHash[tab] = location.hash;
  $('title').textContent = title;
  drawSubnav(tab, pages, page);
  for (const id of ['home', 'workout', 'lift', 'exercise', 'muscles', 'cal']) $(id).hidden = id !== page.section;
  document.querySelectorAll('.navbtn').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  page.module.showTab(page.id, item);
  window.scrollTo(0, 0);
}

$('subnav').onclick = e => { const b = e.target.closest('[data-hash]'); if (b) location.hash = b.dataset.hash; };
// A tab reopens where it was left. Tapping the tab you are on goes to its first page.
document.querySelectorAll('.navbtn').forEach(b => b.onclick = () => {
  const open = b.getAttribute('aria-current') === 'page';
  location.hash = open ? b.dataset.tab : lastHash[b.dataset.tab] || b.dataset.tab;
});
window.addEventListener('hashchange', route);
route();
