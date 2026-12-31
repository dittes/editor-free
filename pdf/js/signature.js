// signature.js
// Create a signature by drawing, typing or uploading an image. Signatures can
// be kept in this browser (localStorage) for next time.

import { el, dialog, checkboxEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

const KEY = 'pdfstudio.signatures';
const loadSaved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const storeSaved = list => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch { toast(t('Could not store the signature in this browser.'), { kind: 'warn' }); } };

const SCRIPT_FONTS = ['"Segoe Script"', '"Snell Roundhand"', '"Brush Script MT"', '"Apple Chancery"', '"Lucida Handwriting"', '"Bradley Hand"', '"Comic Sans MS"', 'cursive'];

function fontAvailable(family) {
  if (family === 'cursive') return true;
  const c = document.createElement('canvas').getContext('2d');
  const sample = 'Signature mmwwiill 0123';
  c.font = '40px monospace';
  const a = c.measureText(sample).width;
  c.font = `40px ${family}, monospace`;
  const b = c.measureText(sample).width;
  c.font = '40px serif';
  const a2 = c.measureText(sample).width;
  c.font = `40px ${family}, serif`;
  const b2 = c.measureText(sample).width;
  return a !== b || a2 !== b2;
}

/** Crop transparent (or near-white) margins and return a PNG. */
async function trimCanvas(canvas, removeWhite = false) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (removeWhite) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Fade light pixels to transparent so scanned paper disappears
        const a = Math.max(0, Math.min(255, (235 - l) * 255 / 110));
        d[i + 3] = Math.min(d[i + 3], a);
      }
      if (d[i + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (removeWhite) ctx.putImageData(img, 0, 0);
  if (x1 < 0) return null;
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  const blob = await new Promise(r => out.toBlob(r, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: out.width, h: out.height, dataUrl: out.toDataURL('image/png') };
}

function dataUrlBytes(url) {
  const bin = atob(url.split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function signatureDialog() {
  let saved = loadSaved();
  let tab = saved.length ? 'saved' : 'draw';
  let result = null;
  let color = '#1a1a2e';

  // Draw pad
  const pad = el('canvas.sig-pad', { width: 1040, height: 360 });
  const pctx = pad.getContext('2d');
  let strokes = [];
  const redraw = () => {
    pctx.clearRect(0, 0, pad.width, pad.height);
    pctx.lineCap = 'round'; pctx.lineJoin = 'round';
    for (const s of strokes) {
      pctx.strokeStyle = s.color;
      for (let i = 1; i < s.pts.length; i++) {
        const [x0, y0, w0] = s.pts[i - 1], [x1, y1, w1] = s.pts[i];
        pctx.lineWidth = (w0 + w1) / 2;
        pctx.beginPath(); pctx.moveTo(x0, y0); pctx.lineTo(x1, y1); pctx.stroke();
      }
      if (s.pts.length === 1) { const [x, y, w] = s.pts[0]; pctx.fillStyle = s.color; pctx.beginPath(); pctx.arc(x, y, w / 2, 0, 7); pctx.fill(); }
    }
  };
  pad.addEventListener('pointerdown', e => {
    pad.setPointerCapture(e.pointerId);
    const r = pad.getBoundingClientRect();
    const sx = pad.width / r.width;
    const stroke = { color, pts: [] };
    strokes.push(stroke);
    let last = null, lastT = 0;
    const add = ev => {
      const x = (ev.clientX - r.left) * sx, y = (ev.clientY - r.top) * sx;
      const now = ev.timeStamp;
      let w = 5.2;
      if (last) {
        const v = Math.hypot(x - last[0], y - last[1]) / Math.max(1, now - lastT);
        w = Math.max(2.4, Math.min(6.5, 6.5 - v * 1.6));
        w = last[2] * 0.6 + w * 0.4;
        if (ev.pressure && ev.pointerType === 'pen') w = 1.5 + ev.pressure * 6;
      }
      last = [x, y, w]; lastT = now;
      stroke.pts.push(last);
    };
    add(e);
    redraw();
    const mv = ev => { for (const ce of ev.getCoalescedEvents?.() || [ev]) add(ce); redraw(); placeholder.hidden = true; };
    const up = () => { pad.removeEventListener('pointermove', mv); pad.removeEventListener('pointerup', up); };
    pad.addEventListener('pointermove', mv);
    pad.addEventListener('pointerup', up);
  });
  const placeholder = el('div.sig-placeholder', t('Sign here'));
  const colors = el('div.row', ...['#1a1a2e', '#1c3faa', '#0b6e4f'].map(c => {
    const b = el('button.sw', { type: 'button', style: { '--c': c }, 'aria-label': c });
    b.addEventListener('click', () => { color = c; colors.querySelectorAll('.sw').forEach(x => x.classList.toggle('on', x === b)); for (const s of strokes) s.color = c; redraw(); typed.forEach(x => x.style.color = c); });
    if (c === color) b.classList.add('on');
    return b;
  }));
  const clearBtn = el('button.btn.sm', { type: 'button', onclick: () => { strokes = []; redraw(); placeholder.hidden = false; } }, t('Clear'));
  const drawView = el('div.sig-view', el('div.sig-pad-wrap', pad, placeholder, el('div.sig-line')), el('div.row.spread', colors, clearBtn));

  // Type
  const fonts = SCRIPT_FONTS.filter(fontAvailable).slice(0, 5);
  const nameInput = el('input.input', { placeholder: t('Type your name'), value: localStorage.getItem('pdfstudio.signame') || '' });
  let font = fonts[0];
  const typed = [];
  const fontList = el('div.sig-fonts', ...fonts.map(f => {
    const b = el('button.sig-font', { type: 'button', title: f, style: { fontFamily: f, color } });
    typed.push(b);
    b.addEventListener('click', () => { font = f; fontList.querySelectorAll('.sig-font').forEach(x => x.classList.toggle('on', x === b)); });
    if (f === font) b.classList.add('on');
    return b;
  }));
  const updateTyped = () => typed.forEach(b => { b.textContent = nameInput.value || t('Your Name'); });
  nameInput.addEventListener('input', updateTyped);
  updateTyped();
  const typeView = el('div.sig-view', nameInput, fontList);

  // Upload
  let uploaded = null;
  const preview = el('div.sig-upload-preview', el('span.muted', t('Choose an image of your signature (PNG or JPG).')));
  const removeBg = checkboxEl('Remove white background', true, () => uploaded && showUpload());
  const fileBtn = el('button.btn', { type: 'button', onclick: () => fileInput.click() }, el('span', { html: icon('image', 16) }), t('Choose image…'));
  const fileInput = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const showUpload = async () => {
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(uploaded.width, uploaded.height));
    c.width = Math.round(uploaded.width * scale); c.height = Math.round(uploaded.height * scale);
    c.getContext('2d').drawImage(uploaded, 0, 0, c.width, c.height);
    const res = await trimCanvas(c, removeBg.input.checked);
    preview.replaceChildren(res ? el('img', { src: res.dataUrl }) : el('span.muted', t('The image looks empty.')));
    preview.result = res;
  };
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (!f) return;
    uploaded = await createImageBitmap(f).catch(() => null);
    if (!uploaded) { toast(t('That image could not be read.'), { kind: 'error' }); return; }
    showUpload();
  });
  const uploadView = el('div.sig-view', el('div.row', fileBtn, removeBg), preview, fileInput);

  // Saved
  const savedView = el('div.sig-view.sig-saved');
  const renderSaved = () => {
    savedView.replaceChildren(...saved.map((s, i) => {
      const card = el('button.sig-card', { type: 'button' }, el('img', { src: s.dataUrl, alt: '' }),
        el('span.sig-del', { 'data-tip': 'Remove', html: icon('close', 12), onclick: e => { e.stopPropagation(); saved.splice(i, 1); storeSaved(saved); renderSaved(); if (!saved.length) switchTab('draw'); } }));
      card.addEventListener('click', () => { result = { bytes: dataUrlBytes(s.dataUrl), w: s.w, h: s.h }; closeFn?.(true); });
      return card;
    }));
    if (!saved.length) savedView.append(el('p.muted', t('No saved signatures yet.')));
  };
  renderSaved();

  const views = { saved: savedView, draw: drawView, type: typeView, upload: uploadView };
  const tabsEl = el('div.tabs-seg');
  const switchTab = id => {
    tab = id;
    tabsEl.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    Object.entries(views).forEach(([k, v]) => { v.hidden = k !== id; });
    keep.hidden = id === 'saved';
    if (id === 'type') nameInput.focus();
  };
  for (const [id, label] of [['saved', 'Saved'], ['draw', 'Draw'], ['type', 'Type'], ['upload', 'Upload']]) {
    if (id === 'saved' && !saved.length) continue;
    tabsEl.append(el('button', { type: 'button', dataset: { tab: id }, onclick: () => switchTab(id) }, t(label)));
  }
  const keep = checkboxEl('Remember this signature in this browser', true);
  const body = el('div.sig-dialog', tabsEl, ...Object.values(views), keep);
  let closeFn = null;

  const ok = await dialog({
    title: 'Add signature', body, width: 600,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Place signature', value: true, primary: true }],
    onOpen: (_, close) => { closeFn = close; switchTab(tab); },
    validate: async () => {
      if (tab === 'saved') return !!result;
      if (tab === 'draw') {
        if (!strokes.length) { toast(t('Draw your signature first.')); return false; }
        result = await trimCanvas(pad);
      } else if (tab === 'type') {
        const name = nameInput.value.trim();
        if (!name) { toast(t('Type your name first.')); nameInput.focus(); return false; }
        localStorage.setItem('pdfstudio.signame', name);
        const c = document.createElement('canvas');
        const ctx = c.getContext('2d');
        ctx.font = `120px ${font}`;
        const w = ctx.measureText(name).width;
        c.width = Math.ceil(w + 80); c.height = 220;
        ctx.font = `120px ${font}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.fillText(name, 40, 115);
        result = await trimCanvas(c);
      } else if (tab === 'upload') {
        result = preview.result || null;
        if (!result) { toast(t('Choose an image first.')); return false; }
      }
      if (!result) return false;
      if (keep.input.checked && tab !== 'saved') {
        const dataUrl = result.dataUrl || `data:image/png;base64,${btoa(String.fromCharCode(...result.bytes))}`;
        saved = [{ dataUrl, w: result.w, h: result.h }, ...saved.filter(s => s.dataUrl !== dataUrl)];
        storeSaved(saved);
      }
      return true;
    },
  });
  return ok && result ? result : null;
}
