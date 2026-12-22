import { homeData as liftData, startWorkout } from './workout.js';
import { homeData as foodData } from './calories.js';

const el = document.getElementById('home');
const fmt = n => String(Math.round(n * 10) / 10);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const left = (goal, eaten) => eaten > goal ? `${Math.round(eaten - goal)}` : `${Math.round(goal - eaten)}`;

function workoutCard(d) {
  return `<section class="card">
    <h2>${d.started ? 'Workout in progress' : 'Next workout'}</h2>
    <p class="big">${d.day}</p>
    <p class="note">${count(d.exercises, 'exercise')}, ${count(d.sets, 'set')}</p>
    <button class="primary wide" id="startWorkout">${d.started ? 'Continue' : 'Start'}</button>
  </section>`;
}

function macro(name, color, goal, eaten) {
  const over = eaten > goal;
  return `<div><span class="macro-name"><i style="background:var(${color})"></i>${name}</span>
    <b${over ? ' class="over"' : ''}>${left(goal, eaten)}g</b><span class="note">${over ? 'over' : 'left'}</span></div>`;
}

function foodCard({ eaten, targets, water, waterGoal }) {
  const calories = targets
    ? `<p class="big${eaten.cal > targets.cal ? ' over' : ''}">${left(targets.cal, eaten.cal)} <small>calories ${eaten.cal > targets.cal ? 'over' : 'left'}</small></p>
      <div class="macros">${macro('Protein', '--p', targets.p, eaten.p)}${macro('Carbs', '--c', targets.c, eaten.c)}${macro('Fat', '--f', targets.f, eaten.f)}</div>`
    : `<p class="big">${Math.round(eaten.cal)} <small>calories eaten</small></p><p class="note">Set a goal under Food to see what is left.</p>`;
  return `<section class="card">
    <h2>Food today</h2>${calories}
    <div class="water-line"><span>Water</span><span><b>${fmt(water)}</b> / ${fmt(waterGoal)} oz</span></div>
    <div class="bar"><i style="width:${Math.min(100, water / waterGoal * 100)}%;background:var(--water)"></i></div>
  </section>`;
}

function weightCard(w) {
  return `<section class="card"><h2>Body weight</h2>${w
    ? `<p class="big">${fmt(w.lb)} <small>lb</small></p><p class="note">7-day avg ${fmt(w.avg)} lb</p>`
    : '<p class="note">No weigh-ins yet.</p>'}</section>`;
}

function restCard(days) {
  return `<section class="card"><h2>Since rest day</h2><p class="big">${days} <small>${days === 1 ? 'day' : 'days'}</small></p><p class="note">Trained days in a row</p></section>`;
}

function lastCard(last) {
  if (!last) return '';
  const { up, match, down } = last.result;
  const result = up + match + down
    ? `<div class="result"><span${up ? ' class="up"' : ''}>▲ <b>${up}</b> up</span><span>= <b>${match}</b> matched</span><span${down ? ' class="down"' : ''}>▼ <b>${down}</b> down</span></div>`
    : '<p class="note">Nothing earlier to compare with.</p>';
  return `<section class="card"><h2>Last session</h2><p>${last.day}, ${last.date}</p>${result}</section>`;
}

const loading = title => `<section class="card"><h2>${title}</h2><p class="note">Loading…</p></section>`;

function render() {
  if (el.hidden) return;
  const lift = liftData(), food = foodData();
  el.innerHTML = (lift ? workoutCard(lift) : loading('Next workout'))
    + (food ? foodCard(food) : loading('Food today'))
    + `<div class="pair">${food ? weightCard(food.weight) : loading('Body weight')}${lift ? restCard(lift.sinceRest) : loading('Since rest day')}</div>`
    + (lift ? lastCard(lift.last) : loading('Last session'));
}
export const showTab = render;

el.onclick = e => { if (e.target.id === 'startWorkout') startWorkout(); };
document.addEventListener('datachange', render);
