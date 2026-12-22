// The one place errors and loading messages show. Each message has a name so it can be cleared later.
const messages = new Map();

function draw() {
  const box = document.getElementById('status');
  box.replaceChildren(...[...messages.values()].map(m => {
    const p = document.createElement('p');
    p.className = m.kind;
    p.textContent = m.text;
    return p;
  }));
}
export function setStatus(name, text, kind = 'error') { messages.set(name, { text, kind }); draw(); }
export function clearStatus(name) { if (messages.delete(name)) draw(); }
