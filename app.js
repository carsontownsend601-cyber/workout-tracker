// Routing: #tab or #tab/page. Each page belongs to one module, which draws it when shown.
import * as lift from './lift.js';
import * as workout from './workout.js';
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
    { id: 'weight', label: 'Weight', section: 'cal', module: cal },
    { id: 'calendar', label: 'Calendar', section: 'lift', module: lift },
    { id: 'sessions', label: 'Sessions', section: 'lift', module: lift },
    { id: 'edit', section: 'workout', module: workout } // opened from Sessions and Calendar, so it has no button
  ] }
};
const lastPage = {}; // tab -> page id, so a tab reopens where it was left
const $ = id => document.getElementById(id);

function drawSubnav(tab, pages, page) {
  $('subnav').hidden = pages.length === 1;
  $('subnav').innerHTML = pages.filter(p => p.label).map(p => `<button data-hash="${tab}/${p.id}" aria-pressed="${p === page}">${p.label}</button>`).join('');
}

function route() {
  const [hashTab, hashPage] = location.hash.slice(1).split('/');
  const tab = TABS[hashTab] ? hashTab : 'home';
  const { title, pages } = TABS[tab];
  const page = pages.find(p => p.id === (hashPage || lastPage[tab])) || pages[0];
  lastPage[tab] = page.id;
  $('title').textContent = title;
  drawSubnav(tab, pages, page);
  for (const id of ['home', 'workout', 'lift', 'cal']) $(id).hidden = id !== page.section;
  document.querySelectorAll('.navbtn').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  page.module.showTab(page.id);
  window.scrollTo(0, 0);
}

$('subnav').onclick = e => { const b = e.target.closest('[data-hash]'); if (b) location.hash = b.dataset.hash; };
document.querySelectorAll('.navbtn').forEach(b => b.onclick = () => { location.hash = b.dataset.tab; });
window.addEventListener('hashchange', route);
route();
