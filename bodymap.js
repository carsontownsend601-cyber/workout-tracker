// Front and back body map drawn from simple shapes. Each figure is half a body, drawn twice.
export const SCALE = [
  { from: 0, color: '#47474F', label: '0' },
  { from: 0.5, color: '#28528F', label: 'under 5' },
  { from: 5, color: '#3672C8', label: '5 to 9' },
  { from: 10, color: '#5F9DF2', label: '10 to 14' },
  { from: 15, color: '#B4D5FF', label: '15+' }
];
const colorFor = sets => SCALE.findLast(s => sets >= s.from).color;

const oval = (cx, cy, rx, ry) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`;
const shape = d => `<path d="${d}"/>`;
const BODY = oval(0, 17, 10, 13) + shape('M0 28h5l2 8 16 3q12 4 11 17l-7 6-3 38 3 22-27 4z')
  + oval(34, 70, 6, 17) + oval(38, 99, 5.5, 18) + oval(40, 119, 4, 6) + shape('M1 120l26-1q2 32-5 58l1 22-4 34 3 6H9l-1-40-2-24z');
const FRONT = {
  'Chest': shape('M1 45l17-2q6 9 2 19-9 7-19 3z'),
  'Front delts': oval(24.5, 46, 5.5, 7),
  'Side delts': oval(32, 51, 3.8, 8.5),
  'Biceps': oval(34, 72, 4.4, 11.5),
  'Forearms': oval(38, 98, 4, 14),
  'Abs': '<rect x="1" y="70" width="10" height="43" rx="4"/>',
  'Quads': oval(16, 150, 7.6, 24),
  'Adductors': oval(5, 138, 2.8, 14)
};
const BACK = {
  'Upper back': shape('M1 37l19 5q2 14-8 23l-11 4z'),
  'Side delts': oval(31, 50, 4.6, 8.5),
  'Triceps': oval(34, 72, 4.4, 11.5),
  'Forearms': oval(38, 98, 4, 14),
  'Lats': shape('M24 58l-2 28-12 11-6-23 9-6z'),
  'Lower back': shape('M1 80l6 19 6 2v12l-12 1z'),
  'Glutes': oval(12.5, 127, 11, 10.5),
  'Hamstrings': oval(16, 161, 7.4, 20),
  'Calves': oval(15.5, 204, 5.8, 17)
};

function figure(cx, muscles, sets, title) {
  const half = flip => `<g transform="translate(${cx} 0)${flip ? ' scale(-1 1)' : ''}"><g class="body">${BODY}</g></g>`;
  const muscle = ([name, art]) => `<a href="#progress/muscles/${encodeURIComponent(name)}" aria-label="${name}, ${sets[name] || 0} sets" fill="${colorFor(sets[name] || 0)}"><title>${name}: ${sets[name] || 0} sets</title>
    <g transform="translate(${cx} 0)">${art}</g><g transform="translate(${cx} 0) scale(-1 1)">${art}</g></a>`;
  return half(false) + half(true) + Object.entries(muscles).map(muscle).join('') + `<text x="${cx}" y="254" text-anchor="middle">${title}</text>`;
}
// sets: { [muscle]: weekly sets }
export function bodyMap(sets) {
  return `<svg class="bodymap" viewBox="0 0 220 260" role="group" aria-label="Weekly sets by muscle, front and back">${figure(55, FRONT, sets, 'Front')}${figure(165, BACK, sets, 'Back')}</svg>
    <div class="scale" aria-label="Sets this week">${SCALE.map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>`;
}
