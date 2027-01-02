// viewer.js
// The build plate in 3D: draws the parts, picks and moves them, and holds the tools that work right on the model
// (gizmo for moving, turning and resizing; measuring; laying a face down; the cutting plane). Draws only when something changed.

import * as T from '../vendor/three/three.min.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { prefs, emit, len, toShown, unitName } from './store.js';
import { shaded } from './mesh.js';
import { I3, mul, apply, add, sub, diag, unit } from './math.js';
import { boxOf } from './doc.js';

const V3 = (a, b, c) => new T.Vector3(a, b, c), arr = v => [v.x, v.y, v.z];
const OVER = new T.Color('#e11d48');
export const MODES = ['move', 'rotate', 'scale', 'flat', 'measure', 'cut'];

const geoms = new WeakMap();
function geometry(mesh) {
  let g = geoms.get(mesh);
  if (!g) {
    g = new T.BufferGeometry();
    const s = shaded(mesh, 30);
    g.setAttribute('position', new T.BufferAttribute(s.position, 3)); g.setAttribute('normal', new T.BufferAttribute(s.normal, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    geoms.set(mesh, g);
  }
  return g;
}
const matrix = (m, p) => new T.Matrix4().set(m[0], m[1], m[2], p[0], m[3], m[4], m[5], p[1], m[6], m[7], m[8], p[2], 0, 0, 0, 1);

export class Viewer {
  constructor(host, actions) {
    this.host = host; this.actions = actions; this.doc = null; this.mode = 'move'; this.nodes = new Map(); this.cam = new Map();
    this.onChange = () => this.sync(); this.onSelect = () => { this.marks(); };
    this.labels = ['w', 'd', 'h'].map(k => el(`div.dim.dim-${k}`, { hidden: true }));
    this.hud = el('div.hud', { hidden: true, 'aria-live': 'off' }); this.tape = el('div.dim.dim-tape', { hidden: true });
    this.hint = el('div.v-hint', { hidden: true });
    this.buildViews();
    try {
      this.gl = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    } catch {
      host.append(el('div.no-gl', el('div', { html: icon('cube', 34) }), el('p', t('This browser cannot show 3D here. Turn on hardware acceleration in its settings, or try another browser.'))));
      return;
    }
    this.canvas = this.gl.domElement; this.canvas.className = 'gl';
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = T.PCFShadowMap; this.gl.localClippingEnabled = true; this.gl.toneMapping = T.NoToneMapping;
    this.gl.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    host.append(this.canvas, ...this.labels, this.tape, this.hud, this.hint, this.views);
    this.canvas.addEventListener('webglcontextrestored', () => this.draw());

    this.u = { over: { value: -9 }, cut: { value: 0 } };
    this.clip = new T.Plane(V3(0, 0, -1), 1e6); this.layer = null;
    this.scene = new T.Scene(); this.parts = new T.Group(); this.scene.add(this.parts);
    this.camera = new T.PerspectiveCamera(32, 1, 1, 6000); this.camera.up.set(0, 0, 1);
    this.scene.add(new T.HemisphereLight(0xffffff, 0x8f99ad, 1.9));
    this.sun = new T.DirectionalLight(0xffffff, 2.3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.35;
    this.fill = new T.DirectionalLight(0xffffff, 0.5); this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target);
    this.plateG = new T.Group(); this.scene.add(this.plateG);
    this.helpers = new T.Group(); this.scene.add(this.helpers);

    this.orbit = new T.OrbitControls(this.camera, this.canvas);
    Object.assign(this.orbit, { enableDamping: false, screenSpacePanning: true, zoomToCursor: true, minDistance: 3, maxDistance: 3000, maxPolarAngle: Math.PI * 0.97 });
    this.orbit.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.PAN };
    this.orbit.addEventListener('change', () => this.draw());
    this.pivot = new T.Object3D(); this.scene.add(this.pivot);
    this.giz = new T.TransformControls(this.camera, this.canvas); this.giz.setSize(0.85);
    this.gizmo = this.giz.getHelper?.() || this.giz; this.scene.add(this.gizmo);
    this.giz.addEventListener('change', () => this.draw());
    this.giz.addEventListener('dragging-changed', e => { this.orbit.enabled = !e.value; if (e.value) this.beginLive(); else this.endLive(); });
    this.giz.addEventListener('objectChange', () => this.gizmoMoved());
    this.ray = new T.Raycaster();
    this.events();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  // ─── View buttons ───
  buildViews() {
    const b = (ic, tip, run, id) => el('button.icon-btn', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), dataset: id ? { view: id } : {}, html: icon(ic, 18), onclick: run });
    this.layerIn = el('input.layer-range', { type: 'range', min: 0, max: 1000, value: 1000, orient: 'vertical', 'aria-label': t('Height of the view'), oninput: () => this.setLayer(+this.layerIn.value / 1000) });
    this.layerOut = el('span.layer-out');
    this.layerBox = el('div.layer-box', { hidden: true }, this.layerOut, this.layerIn);
    this.views = el('div.v-side', el('div.v-btns', { role: 'group', 'aria-label': t('View') },
      b('fit', 'Show everything', () => this.fit(), 'fit'), b('cube', 'From the front left', () => this.look('iso')), b('viewTop', 'From above', () => this.look('top')), b('viewFront', 'From the front', () => this.look('front')), b('viewSide', 'From the right', () => this.look('right')), el('hr'),
      b('overhang', 'Show overhangs', () => this.actions.toggleOver(), 'over'), b('layers', 'Look inside', () => this.toggleLayers(), 'layers')), this.layerBox);
  }
  syncViews() { for (const [k, on] of [['over', this.u?.over.value > -2], ['layers', !this.layerBox.hidden]]) { const b = this.views.querySelector(`[data-view="${k}"]`); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } }
  setOverhang(deg) { if (!this.gl) return; this.u.over.value = deg == null ? -9 : -Math.sin(deg * Math.PI / 180) - 0.005; this.syncViews(); this.draw(); }
  toggleLayers(on = this.layerBox.hidden) { this.layerBox.hidden = !on; this.layerIn.value = on ? 500 : 1000; this.setLayer(on ? 0.5 : null); this.syncViews(); }
  setLayer(f) {
    this.layer = f;
    const b = this.doc && boxOf(this.doc.visible), top = b ? b.max[2] : 1, h = f == null ? 1e6 : Math.max(0.01, top * f + (f >= 1 ? 0.01 : 0));
    this.clip.constant = h; this.u.cut.value = f == null ? 0 : 1;
    this.layerOut.textContent = f == null ? '' : len(Math.min(top, h));
    this.layerIn.style.setProperty('--p', `${(f ?? 1) * 100}%`);
    this.draw();
  }

  // ─── Document ───
  setDoc(doc) {
    if (this.doc) { this.doc.removeEventListener('change', this.onChange); this.doc.removeEventListener('select', this.onSelect); if (this.gl) this.cam.set(this.doc.id, [this.camera.position.clone(), this.orbit.target.clone()]); }
    this.doc = doc; this.cutPlane(null);
    if (!this.gl) return;
    for (const n of this.nodes.values()) this.parts.remove(n.node);
    this.nodes.clear(); this.tapePts = null;
    if (!doc) return;
    doc.addEventListener('change', this.onChange); doc.addEventListener('select', this.onSelect);
    this.plate = null; this.sync();
    const c = this.cam.get(doc.id);
    if (c) { this.camera.position.copy(c[0]); this.orbit.target.copy(c[1]); this.orbit.update(); } else { this.look('iso'); }
  }

  material(color) {
    const m = new T.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, side: T.DoubleSide, clippingPlanes: [this.clip], clipShadows: true });
    m.onBeforeCompile = s => {
      s.uniforms.uOver = this.u.over; s.uniforms.uCut = this.u.cut;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\nuniform float uOver;\nuniform float uCut;')
        .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 gN = normalize(cross(dFdx(vW), dFdy(vW)));\nif (uOver > -2.0 && gl_FrontFacing && gN.z < uOver && vW.z > 0.3) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${OVER.r.toFixed(3)}, ${OVER.g.toFixed(3)}, ${OVER.b.toFixed(3)}), 0.85);`)
        .replace('#include <opaque_fragment>', 'if (!gl_FrontFacing) outgoingLight = uCut > 0.5 ? diffuseColor.rgb * 0.7 + 0.06 : (mod(gl_FragCoord.x + gl_FragCoord.y, 14.0) < 7.0 ? vec3(0.78, 0.05, 0.12) : vec3(0.45, 0.02, 0.06));\n#include <opaque_fragment>');
    };
    return m;
  }

  sync() {
    if (!this.gl || !this.doc) return;
    const doc = this.doc, keep = new Set();
    for (const p of doc.parts) {
      keep.add(p.id);
      let n = this.nodes.get(p.id);
      if (!n) { const node = new T.Mesh(geometry(p.mesh), this.material(p.color)); node.matrixAutoUpdate = false; node.castShadow = node.receiveShadow = true; node.userData.id = p.id; this.parts.add(node); this.nodes.set(p.id, n = { node }); }
      if (n.part === p) continue;
      if (n.part?.mesh !== p.mesh) {
        n.node.geometry = geometry(p.mesh);
        if (n.lines) { n.node.remove(n.lines); n.lines.geometry.dispose(); n.lines = null; }
        if (p.mesh.info.lines?.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p.mesh.info.lines, 3)); n.lines = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xff1744, depthTest: false })); n.lines.renderOrder = 5; n.node.add(n.lines); }
      }
      n.node.material.color.set(p.color); n.node.visible = !p.hidden; n.node.matrix.copy(matrix(p.m, p.p)); n.node.matrixWorldNeedsUpdate = true; n.part = p;
    }
    for (const [id, n] of this.nodes) if (!keep.has(id)) { this.parts.remove(n.node); n.node.material.dispose(); this.nodes.delete(id); }
    if (this.plate !== doc.plate) this.buildPlate(doc.plate);
    this.placeLight();
    if (this.layer != null) this.setLayer(this.layer);
    this.marks();
  }

  buildPlate(pl) {
    this.plate = pl;
    for (const c of [...this.plateG.children]) { this.plateG.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    const dark = document.documentElement.dataset.theme === 'dark', w = pl.w / 2, d = pl.d / 2, fine = [], coarse = [], edge = [];
    for (let x = -Math.floor(w / 10) * 10; x <= w; x += 10) (x % 50 ? fine : coarse).push(x, -d, 0, x, d, 0);
    for (let y = -Math.floor(d / 10) * 10; y <= d; y += 10) (y % 50 ? fine : coarse).push(-w, y, 0, w, y, 0);
    edge.push(-w, -d, 0, w, -d, 0, w, -d, 0, w, d, 0, w, d, 0, -w, d, 0, -w, d, 0, -w, -d, 0);
    const box = []; for (const [x, y] of [[w, d], [w, -d], [-w, d], [-w, -d]]) box.push(x, y, 0, x, y, pl.h); box.push(-w, -d, pl.h, w, -d, pl.h, w, -d, pl.h, w, d, pl.h, w, d, pl.h, -w, d, pl.h, -w, d, pl.h, -w, -d, pl.h);
    const line = (pts, color, opacity) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); const l = new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); l.position.z = -0.06; this.plateG.add(l); return l; };
    const top = new T.Mesh(new T.PlaneGeometry(pl.w, pl.d), new T.MeshBasicMaterial({ color: dark ? 0x2b2b31 : 0xffffff, side: T.FrontSide })); top.position.z = -0.12; this.plateG.add(top);
    const sh = new T.Mesh(new T.PlaneGeometry(pl.w * 3, pl.d * 3), new T.ShadowMaterial({ opacity: dark ? 0.34 : 0.17 })); sh.position.z = -0.05; sh.receiveShadow = true; this.plateG.add(sh); this.shadowPlane = sh;
    const ink = dark ? 0xffffff : 0x1f2937;
    line(fine, ink, dark ? 0.07 : 0.08); line(coarse, ink, dark ? 0.16 : 0.17); line(edge, ink, 0.5); this.room = line(box, ink, 0.1);
  }
  retheme() { if (this.gl && this.doc) { this.buildPlate(this.doc.plate); this.draw(); } }

  placeLight() {
    const b = boxOf(this.doc.visible) || { min: [-40, -40, 0], max: [40, 40, 40] }, c = V3(...b.min.map((v, i) => (v + b.max[i]) / 2)), R = Math.max(20, Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 2);
    this.sun.position.copy(c).add(V3(-0.6, -0.75, 1.7).multiplyScalar(R * 2)); this.sun.target.position.copy(c);
    this.fill.position.copy(c).add(V3(1, 0.4, 0.4).multiplyScalar(R)); this.fill.target.position.copy(c);
    Object.assign(this.sun.shadow.camera, { left: -R * 1.15, right: R * 1.15, top: R * 1.15, bottom: -R * 1.15, near: 0.1, far: R * 6 }); this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = R * 0.005;
  }

  // ─── Marks on the selection ───
  marks() {
    if (!this.gl || !this.doc) return;
    const sel = this.doc.selected.filter(p => !p.hidden);
    for (const n of this.nodes.values()) { const on = this.doc.selection.has(n.part.id); n.node.material.emissive.set(on ? 0x2563eb : 0x000000); n.node.material.emissiveIntensity = on ? 0.07 : 0; }
    if (this.box) { this.helpers.remove(this.box); this.box.geometry.dispose(); this.box = null; }
    const b = this.live ? null : sel.length ? boxOf(sel) : null;
    this.selBox = b;
    if (b) {
      const [x, y, z] = b.min, [X, Y, Z] = b.max, pts = [x, y, z, X, y, z, X, y, z, X, Y, z, X, Y, z, x, Y, z, x, Y, z, x, y, z, x, y, Z, X, y, Z, X, y, Z, X, Y, Z, X, Y, Z, x, Y, Z, x, Y, Z, x, y, Z, x, y, z, x, y, Z, X, y, z, X, y, Z, X, Y, z, X, Y, Z, x, Y, z, x, Y, Z], g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
      this.box = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.55 })); this.helpers.add(this.box);
    }
    const gizmo = b && ['move', 'rotate', 'scale'].includes(this.mode) && !sel.some(p => p.locked);
    if (gizmo) {
      this.pivot.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, this.mode === 'rotate' ? (b.min[2] + b.max[2]) / 2 : b.min[2]);
      this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld();
      this.giz.setMode({ move: 'translate', rotate: 'rotate', scale: 'scale' }[this.mode]); this.snap(false);
      this.giz.attach(this.pivot);
    } else this.giz.detach();
    this.draw();
  }
  snap(fine) { const on = prefs('snap') !== false && !fine; this.giz.setTranslationSnap(on ? 1 : null); this.giz.setRotationSnap(on ? Math.PI / 12 : Math.PI / 180); this.giz.setScaleSnap(on ? 0.05 : null); }

  setMode(mode) {
    this.mode = mode; this.host.dataset.mode = mode;
    if (mode !== 'measure') { this.tapePts = null; this.drawTape(); }
    if (mode !== 'cut') this.cutPlane(null);
    this.hint.hidden = !['flat', 'measure'].includes(mode);
    this.hint.textContent = mode === 'flat' ? t('Click the side that should lie on the plate.') : mode === 'measure' ? t('Click two points to measure the distance.') : '';
    this.marks();
  }

  // ─── Moving, turning and resizing with the gizmo or by hand ───
  beginLive() { this.live = this.doc.selected.filter(p => !p.hidden && !p.locked); this.liveAt = arr(this.pivot.position); this.liveM = I3; this.liveD = [0, 0, 0]; this.liveAxis = this.giz.axis; if (this.box) this.box.visible = false; this.labels.forEach(l => { l.hidden = true; }); }
  showLive() { for (const p of this.live) { const n = this.nodes.get(p.id); n.node.matrix.copy(matrix(mul(this.liveM, p.m), add(add(this.liveAt, apply(this.liveM, sub(p.p, this.liveAt))), this.liveD))); n.node.matrixWorldNeedsUpdate = true; } this.draw(); }
  gizmoMoved() {
    if (!this.live) return;
    const q = this.pivot;
    if (this.mode === 'move') { this.liveD = sub(arr(q.position), this.liveAt); this.say(['X', 'Y', 'Z'].map((a, i) => (Math.abs(this.liveD[i]) > 1e-4 ? `${a} ${this.liveD[i] > 0 ? '+' : ''}${toShown(this.liveD[i])}` : '')).filter(Boolean).join('  '), unitName()); } else if (this.mode === 'rotate') {
      const e = new T.Matrix4().makeRotationFromQuaternion(q.quaternion).elements; this.liveM = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
      this.say(`${Math.round(2 * Math.acos(Math.min(1, Math.abs(q.quaternion.w))) * 180 / Math.PI)}°`);
    } else {
      const s = arr(q.scale).map(v => Math.max(0.01, Math.abs(v)));
      if (this.giz.axis === 'XYZ' || this.giz.axis?.length > 1 || this.uniform()) { const k = s.reduce((a, v) => (Math.abs(v - 1) > Math.abs(a - 1) ? v : a), 1); s.fill(k); }
      this.liveM = diag(...s); this.say(s[0] === s[1] && s[1] === s[2] ? `${Math.round(s[0] * 100)} %` : s.map((v, i) => `${'XYZ'[i]} ${Math.round(v * 100)} %`).filter((_, i) => s[i] !== 1).join('  '));
    }
    this.showLive();
  }
  uniform() { return prefs('ratio') !== false; }
  endLive() {
    const live = this.live; this.live = null; this.say('');
    if (!live) return;
    const ids = live.map(p => p.id), m = this.liveM, d = this.liveD, at = this.liveAt, still = m.every((v, i) => Math.abs(v - I3[i]) < 1e-9) && d.every(v => Math.abs(v) < 1e-6);
    if (!still) this.doc.change(this.mode === 'rotate' ? 'Turn' : this.mode === 'scale' ? 'Resize' : 'Move', doc => { if (this.mode === 'rotate' || this.mode === 'scale') { doc.apply(ids, m, at); if (prefs('down') !== false) doc.drop(ids); } else doc.move(ids, d); });
    for (const p of live) { const n = this.nodes.get(p.id); if (n) n.part = null; }
    this.sync();
  }
  say(text, unit = '') { this.hud.hidden = !text; this.hud.textContent = unit && text ? `${text} ${unit}` : text; }

  // ─── Pointer ───
  cast(e) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), this.camera);
    return this.ray;
  }
  hit(e) {
    const list = this.cast(e).intersectObjects([...this.nodes.values()].filter(n => n.node.visible).map(n => n.node), false);
    return list.find(h => this.layer == null || h.point.z <= this.clip.constant) || null;
  }
  events() {
    const c = this.canvas;
    let start = null;
    addEventListener('keydown', e => { if (e.key === 'Shift') this.snap(true); }); addEventListener('keyup', e => { if (e.key === 'Shift') this.snap(false); });
    c.addEventListener('pointerdown', e => {
      this.host.focus({ preventScroll: true });
      if (!this.doc || (e.pointerType === 'touch' && !e.isPrimary)) { if (start?.drag) this.stopDrag(start, true); start = null; return; }
      if (e.pointerType === 'touch' && this.giz.object) this.giz.pointerHover?.(this.giz._getPointer(e));     // fingers don't hover: ask the gizmo first
      if (e.button !== 0 || this.giz.axis) { start = e.button === 2 ? { x: e.clientX, y: e.clientY, right: true } : null; return; }
      const h = this.hit(e);
      start = { x: e.clientX, y: e.clientY, h, id: h?.object.userData.id };
      const part = this.doc.parts.find(p => p.id === start.id);
      if (part && this.doc.selection.has(part.id) && !part.locked && ['move', 'rotate', 'scale'].includes(this.mode)) {
        start.plane = new T.Plane(V3(0, 0, 1), -h.point.z); start.from = h.point.clone(); start.drag = 'ready';
        this.orbit.enabled = false; e.stopImmediatePropagation();
        c.setPointerCapture(e.pointerId);
      }
    }, true);
    c.addEventListener('pointermove', e => {
      if (!start) { if (e.pointerType === 'mouse' && !e.buttons) this.hover(e); return; }
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4 && start.drag !== 'on') return;
      start.moved = true;
      if (!start.drag) return;
      if (start.drag === 'ready') { start.drag = 'on'; this.mode0 = this.mode; this.mode = 'move'; this.beginLive(); this.giz.detach(); c.style.cursor = 'grabbing'; }
      const q = this.cast(e).ray.intersectPlane(start.plane, V3(0, 0, 0));
      if (!q) return;
      const k = prefs('snap') !== false && !e.shiftKey ? 1 : 0.01, far = 4 * Math.max(this.plate.w, this.plate.d);
      this.liveD = [0, 1].map(i => Math.round(Math.max(-far, Math.min(far, arr(q)[i] - arr(start.from)[i])) / k) * k).concat(0);
      this.say(`X ${toShown(this.liveD[0])}  Y ${toShown(this.liveD[1])}`, unitName()); this.showLive();
    });
    const end = e => {
      const s = start; start = null;
      if (!s) return;
      if (s.drag) this.stopDrag(s);
      if (s.moved || e.type === 'pointercancel') return;
      if (s.right) { const h = this.hit(e), id = h?.object.userData.id; if (id && !this.doc.selection.has(id)) this.doc.select(this.doc.family(id)); emit('partmenu', { x: e.clientX, y: e.clientY }); return; }
      this.click(e, s);
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('dblclick', e => { const h = this.hit(e), id = h?.object.userData.id; if (id && ['move', 'rotate', 'scale'].includes(this.mode)) this.doc.select([id]); });
  }
  stopDrag(s, cancel = false) { this.orbit.enabled = true; this.canvas.style.cursor = ''; if (s.drag !== 'on') return; if (cancel) this.liveD = [0, 0, 0]; this.endLive(); this.mode = this.mode0; this.marks(); }
  hover(e) {
    if (!this.doc || this.tris > 400000) return;
    const now = performance.now(); if (now - (this.hovered || 0) < 40) return; this.hovered = now;
    const id = this.hit(e)?.object.userData.id;
    this.canvas.style.cursor = this.mode === 'measure' || this.mode === 'flat' ? 'crosshair' : id ? (this.doc.selection.has(id) ? 'move' : 'pointer') : '';
  }
  get tris() { let n = 0; for (const x of this.nodes.values()) n += x.part?.mesh.idx.length / 3 || 0; return n; }

  click(e, s) {
    if (this.mode === 'measure') { if (s.h) this.measure(s.h, e); return; }
    if (this.mode === 'flat') { if (s.h) this.layDown(s.h); return; }
    if (this.mode === 'cut') return;
    const many = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!s.id) { if (!many) this.doc.select([]); return; }
    const fam = this.doc.family(s.id);
    if (!many) this.doc.select(fam);
    else { const on = fam.every(i => this.doc.selection.has(i)); this.doc.select(on ? [...this.doc.selection].filter(i => !fam.includes(i)) : [...this.doc.selection, ...fam]); }
  }

  layDown(h) {
    const id = h.object.userData.id, ids = this.doc.family(id), n = h.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(h.object.matrixWorld)).normalize();
    // The side as it is, not the shading: take the normal of the triangle itself
    const pos = h.object.geometry.attributes.position, [a, b, c] = [h.face.a, h.face.b, h.face.c].map(i => V3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(h.object.matrixWorld)), f = b.sub(a).cross(c.sub(a)).normalize();
    if (f.dot(n) < 0) f.negate();
    this.actions.putDown(ids, arr(f));
    this.actions.setMode('move');
  }

  measure(h, e) {
    // Corners attract the point
    const g = h.object.geometry.attributes.position, r = this.canvas.getBoundingClientRect(); let best = h.point, d = 12;
    for (const i of [h.face.a, h.face.b, h.face.c]) { const v = V3(g.getX(i), g.getY(i), g.getZ(i)).applyMatrix4(h.object.matrixWorld), s = v.clone().project(this.camera), q = Math.hypot((s.x + 1) / 2 * r.width + r.left - e.clientX, (1 - s.y) / 2 * r.height + r.top - e.clientY); if (q < d) { d = q; best = v; } }
    this.tapePts = this.tapePts?.length === 1 ? [...this.tapePts, best.clone()] : [best.clone()];
    this.drawTape();
  }
  drawTape() {
    if (this.tapeG) { this.helpers.remove(this.tapeG); this.tapeG.traverse(o => o.geometry?.dispose()); this.tapeG = null; }
    const p = this.tapePts;
    if (p?.length) {
      const g = this.tapeG = new T.Group(), mat = new T.LineBasicMaterial({ color: 0xdb2777, depthTest: false }), dot = new T.MeshBasicMaterial({ color: 0xdb2777, depthTest: false });
      for (const q of p) { const s = new T.Mesh(new T.SphereGeometry(this.camera.position.distanceTo(q) * 0.004, 12, 8), dot); s.position.copy(q); s.renderOrder = 9; g.add(s); }
      if (p.length === 2) { const l = new T.BufferGeometry().setFromPoints(p), n = new T.Line(l, mat); n.renderOrder = 9; g.add(n); const v = p[1].clone().sub(p[0]); this.tape.textContent = `${len(v.length())}  (X ${toShown(Math.abs(v.x))} · Y ${toShown(Math.abs(v.y))} · Z ${toShown(Math.abs(v.z))})`; }
      this.helpers.add(g);
    }
    this.draw();
  }

  /** The see-through plane of the cutting tool: { normal, at } or null. */
  cutPlane(c) {
    if (!this.gl) return;
    if (this.cutG) { this.helpers.remove(this.cutG); this.cutG.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); this.cutG = null; }
    this.cut = c;
    const parts = this.doc?.targets().length ? this.doc.targets() : this.doc?.visible, b = parts?.length ? boxOf(parts) : null;
    if (c && b) {
      const s = b.max.map((v, i) => v - b.min[i] + 16), ax = c.normal.findIndex(v => Math.abs(v) > 0.9), [u, v] = ax === 2 ? [s[0], s[1]] : ax === 1 ? [s[0], s[2]] : [s[2], s[1]], mid = b.min.map((q, i) => (i === ax ? c.at : (q + b.max[i]) / 2));
      const g = this.cutG = new T.Group(), pl = new T.Mesh(new T.PlaneGeometry(u, v), new T.MeshBasicMaterial({ color: 0xdb2777, transparent: true, opacity: 0.25, side: T.DoubleSide, depthWrite: false })), ed = new T.LineSegments(new T.BufferGeometry().setFromPoints([[-u, -v], [u, -v], [u, -v], [u, v], [u, v], [-u, v], [-u, v], [-u, -v]].map(([x, y]) => V3(x / 2, y / 2, 0))), new T.LineBasicMaterial({ color: 0xdb2777 }));
      g.add(pl, ed); if (ax === 0) g.rotation.y = Math.PI / 2; if (ax === 1) g.rotation.x = Math.PI / 2; g.position.set(...mid); this.helpers.add(g);
    }
    this.draw();
  }

  // ─── Camera ───
  look(dir) {
    if (!this.gl) return;
    const v = { iso: [-0.55, -1, 0.62], top: [0, -0.0001, 1], front: [0, -1, 0.0001], right: [1, 0, 0.0001], now: arr(this.camera.position.clone().sub(this.orbit.target)) }[dir];
    const all = this.doc?.visible || [], sel = dir === 'now' ? this.doc.selected.filter(p => !p.hidden) : [], parts = sel.length ? sel : all;
    const b = boxOf(parts) || { min: [-this.plate.w / 2.6, -this.plate.d / 2.6, 0], max: [this.plate.w / 2.6, this.plate.d / 2.6, 20] };
    this.frame(b, unit(v), this.camera, this.orbit.target); this.orbit.update(); this.draw();
  }
  fit() { this.look('now'); }
  /** Moves the camera so that the box just fits. */
  frame(b, dir, cam, target, margin = 0.78) {
    const c = V3(...b.min.map((v, i) => (v + b.max[i]) / 2)), R = Math.max(4, Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 2), pts = []; let far = R * 3;
    for (let i = 0; i < 8; i++) pts.push(V3(i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]));
    for (let k = 0; k < 24; k++) { cam.position.copy(c).addScaledVector(V3(...dir), far); cam.near = Math.max(0.1, far / 200); cam.far = far + 4000; cam.updateProjectionMatrix(); cam.lookAt(c); cam.updateMatrixWorld(); const m = Math.max(...pts.map(v => { const n = v.clone().project(cam); return Math.max(Math.abs(n.x), Math.abs(n.y)); })); far = Math.max(R * 1.05, far * (0.5 + 0.5 * m / margin)); }
    target?.copy(c);
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || !this.gl) return;
    this.gl.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.draw();
    if (this.doc && !this.sized) { this.sized = true; this.look('iso'); }
  }
  draw() { if (this.queued || !this.gl) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.render(); }); }
  render() {
    if (!this.doc || !this.host.clientWidth) return;
    const d = this.camera.position.distanceTo(this.orbit.target); this.camera.near = Math.max(0.1, d / 300); this.camera.far = d * 4 + 3000; this.camera.updateProjectionMatrix();
    this.room.visible = this.doc.visible.length > 0;
    this.gl.render(this.scene, this.camera);
    this.placeLabels();
  }
  project(x, y, z) { const v = V3(x, y, z).project(this.camera); return [(v.x + 1) / 2 * this.host.clientWidth, (1 - v.y) / 2 * this.host.clientHeight, v.z < 1]; }
  placeLabels() {
    const b = this.selBox, [w, d, h] = this.labels, show = b && !this.live && this.mode !== 'cut';
    for (const l of this.labels) l.hidden = !show;
    if (show) {
      const c = this.camera.position, Y = c.y < (b.min[1] + b.max[1]) / 2 ? b.min[1] : b.max[1], X = c.x < (b.min[0] + b.max[0]) / 2 ? b.min[0] : b.max[0], X2 = X === b.min[0] ? b.max[0] : b.min[0];
      const put = (n, v, at) => { const [x, y, ok] = this.project(...at); n.hidden = !ok; n.textContent = len(v); n.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`; };
      put(w, b.max[0] - b.min[0], [(b.min[0] + b.max[0]) / 2, Y, b.min[2]]); put(d, b.max[1] - b.min[1], [X, (b.min[1] + b.max[1]) / 2, b.min[2]]); put(h, b.max[2] - b.min[2], [X2, Y, (b.min[2] + b.max[2]) / 2]);
    }
    const p = this.tapePts; this.tape.hidden = !(p?.length === 2);
    if (p?.length === 2) { const [x, y] = this.project(...arr(p[0].clone().add(p[1]).multiplyScalar(0.5))); this.tape.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -140%)`; }
  }

  /** A picture of the parts alone, from any side: canvas. */
  shot({ w = 1600, h = 1200, dir = 'now', background = null, flat = false, shadow = true, margin = 0.86 } = {}) {
    if (!this.gl) return Object.assign(document.createElement('canvas'), { width: w, height: h });
    const v = { iso: [-0.55, -1, 0.62], top: [0, -0.0001, 1], front: [0, -1, 0.0001], right: [1, 0, 0.0001], now: unit(arr(this.camera.position.clone().sub(this.orbit.target))) }[dir];
    const b = boxOf(this.doc.visible) || { min: [-20, -20, 0], max: [20, 20, 20] }, cam = new T.PerspectiveCamera(flat ? 4 : 28, w / h, 1, 20000); cam.up.set(0, 0, 1);
    this.frame(b, unit(v), cam, null, margin); cam.near = Math.max(0.5, cam.position.length() / 100); cam.far = cam.position.length() * 3 + 3000; cam.updateProjectionMatrix();
    const ratio = this.gl.getPixelRatio(), vis = [this.helpers, this.gizmo].map(o => [o, o.visible]), lit = [...this.nodes.values()].map(n => n.node.material.emissiveIntensity), over = this.u.over.value, clip = this.clip.constant, cut = this.u.cut.value, plate = this.plateG.children.map(c => c.visible);
    vis.forEach(([o]) => { o.visible = false; }); this.plateG.children.forEach(c => { c.visible = c === this.shadowPlane && shadow; });
    for (const n of this.nodes.values()) { n.node.material.emissiveIntensity = 0; if (n.lines) n.lines.visible = false; } this.u.over.value = -9; this.clip.constant = 1e6; this.u.cut.value = 0;
    const out = Object.assign(document.createElement('canvas'), { width: w, height: h }), c = out.getContext('2d');
    try {
      this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); this.gl.render(this.scene, cam);
      if (background) { c.fillStyle = background; c.fillRect(0, 0, w, h); }
      c.drawImage(this.canvas, 0, 0, w, h);
    } finally {
      vis.forEach(([o, x]) => { o.visible = x; }); this.plateG.children.forEach((q, i) => { q.visible = plate[i]; }); [...this.nodes.values()].forEach((n, i) => { n.node.material.emissiveIntensity = lit[i]; if (n.lines) n.lines.visible = true; }); this.u.over.value = over; this.clip.constant = clip; this.u.cut.value = cut;
      this.gl.setPixelRatio(ratio); this.gl.setSize(this.host.clientWidth || 300, this.host.clientHeight || 200, false); this.render();
    }
    return out;
  }
}
