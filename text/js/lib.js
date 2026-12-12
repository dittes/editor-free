// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin. Syntax highlighting, diff, formatting, encodings and
// hashing are plain JS in ops.js; only Markdown (marked) and YAML (js-yaml)
// are vendored, and they load the first time they are needed.

const V = new URL('../vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

/** marked: Markdown → HTML for the live preview and the HTML export. */
export const marked = once(async () => {
  const m = await import(`${V}/marked/marked.esm.js`);
  m.marked.setOptions({ gfm: true, breaks: false });
  return m.marked;
});

/** js-yaml: YAML validation and YAML ↔ JSON conversion. */
export const yaml = once(() => import(`${V}/js-yaml/js-yaml.mjs`));
