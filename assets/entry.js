// Entry pages: pass the chosen or dropped files on to the editor (see /shared/handoff.js).
import { send, sweep } from '/shared/handoff.js';

const drop = document.getElementById('drop');
const choose = document.getElementById('choose');
const input = document.getElementById('file');
const label = choose.textContent;
let busy = false;

async function go(files) {
  if (!files.length || busy) return;
  busy = true;
  drop.classList.add('busy');
  choose.textContent = drop.dataset.busy;
  // The editor opens in the language of this page, as with every other link here (site.js).
  const lang = document.documentElement.lang;
  if (lang !== 'en') try { localStorage.setItem('editorfree.lang', lang); } catch { /* storage is switched off */ }
  const id = await send(input.multiple ? files : files.slice(0, 1));
  location.href = `${drop.dataset.app}?task=${drop.dataset.task}${id ? `&files=${id}` : ''}`;
}

choose.setAttribute('role', 'button');
choose.addEventListener('click', e => { e.preventDefault(); input.click(); });
choose.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); input.click(); } });
input.addEventListener('change', () => go([...input.files]));

// Files can be dropped anywhere on the page.
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
let depth = 0;
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; drop.classList.add('over'); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; drop.classList.remove('over'); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  drop.classList.remove('over');
  go([...e.dataTransfer.files]);
});

// Coming back with the browser's Back button shows the page as it was.
addEventListener('pageshow', () => { busy = false; drop.classList.remove('busy'); choose.textContent = label; input.value = ''; });
sweep();
