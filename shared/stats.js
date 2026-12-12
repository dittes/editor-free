// stats.js (shared): privacy-friendly usage counts for editor-free.com.
// No cookies, no local IDs and no file data: only the page path, the referrer, the screen
// width and the language are sent, and named events such as "pdf/compress".
// Counting is off when CODE is null, on localhost, and for visitors who set
// localStorage['editorfree.nostats'] = '1'.

const CODE = 'editor-free'; // GoatCounter site code: editor-free.goatcounter.com

const off = !CODE || /^(localhost|127\.|\[::1\])/.test(location.hostname) || location.protocol === 'file:'
  || (() => { try { return localStorage.getItem('editorfree.nostats') === '1'; } catch { return false; } })();

function send(params) {
  if (off) return;
  const q = new URLSearchParams({ ...params, rnd: Math.random().toString(36).slice(2) });
  const img = new Image();
  img.referrerPolicy = 'no-referrer-when-downgrade';
  img.src = `https://${CODE}.goatcounter.com/count?${q}`;
}

/** Counts a page view of the current page. */
export function pageview() {
  send({ p: location.pathname, t: document.title, r: document.referrer || '', s: `${screen.width},${screen.height},${devicePixelRatio || 1}` });
}

/** Counts a named event, e.g. track('pdf/compress'). Never pass file names or content. */
export function track(name) {
  send({ p: String(name).slice(0, 100), t: String(name).slice(0, 100), e: 'true' });
}
