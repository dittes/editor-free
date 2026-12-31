// The page /private-files/: says when the chosen editor is stored for offline use, and whether there is a connection.
const $ = id => document.getElementById(id);
const box = $('offline').dataset, app = $('proofApp'), open = $('proofOpen'), ready = $('stateReady'), net = $('stateNet');
const waiting = ready.textContent;
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, v) => { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, v); } catch {} };
const name = () => app.selectedOptions[0].textContent;
const say = (node, text, good) => { if (node.textContent !== text) node.textContent = text; node.classList.toggle('good', !!good); };

let since = 0;
function look() {
  if (!since) return;
  if (read(`editorfree.offline.${app.value}`)) { since = 0; say(ready, box.ready.replace('{name}', name()), true); } // set by shared/suite.js in the editor
  else if (Date.now() - since > 60000) say(ready, box.slow);
}
function choose() {
  since = 0;
  open.href = `/${app.value}/?keep`;
  open.textContent = box.open.replace('{name}', name());
  say(ready, waiting);
}
app.addEventListener('change', choose);
choose();   // the browser may have kept another choice from before a reload
const start = () => { write(`editorfree.offline.${app.value}`, null); since = Date.now(); say(ready, box.loading); };
open.addEventListener('click', start);
open.addEventListener('auxclick', e => e.button === 1 && start());
addEventListener('storage', look);
setInterval(look, 1000);

const online = () => say(net, navigator.onLine ? net.dataset.on : net.dataset.off, !navigator.onLine);
addEventListener('online', online); addEventListener('offline', online); online();

const count = $('count'), button = count.querySelector('button');
const counted = () => {
  const off = read('editorfree.nostats') === '1';
  count.querySelector('span').textContent = off ? count.dataset.off : count.dataset.on;
  button.textContent = off ? count.dataset.start : count.dataset.stop;
};
button.addEventListener('click', () => { write('editorfree.nostats', read('editorfree.nostats') === '1' ? null : '1'); counted(); });
counted(); count.hidden = false;
