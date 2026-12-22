// One message with one Undo: the latest action. It hides after 8 seconds.
const $ = id => document.getElementById(id);
let timer = null;

function hide() { clearTimeout(timer); $('toast').hidden = true; }
export function showToast(text, undo) {
  clearTimeout(timer);
  $('toastText').textContent = text;
  $('toast').hidden = false;
  $('toastUndo').onclick = () => { hide(); undo(); };
  timer = setTimeout(hide, 8000);
}
$('toastClose').onclick = hide;
