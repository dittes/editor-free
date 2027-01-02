// thumbs.mjs: renders the small pictures of all ready-made models into 3d/templates/<id>.webp.
// node 3d/tests/thumbs.mjs [id …]      SHEET=<folder> writes contact sheets to look at instead.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_DIR || path.join(execSync('npm root -g').toString().trim(), 'playwright'));
const root = path.resolve(import.meta.dirname, '../..'), TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.ttf': 'font/ttf' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><body>'); } const f = path.join(root, u); if (!f.startsWith(root) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
p.on('pageerror', e => console.log('page:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
const ids = await p.evaluate(async () => {
  const [T, { makeKit }, { MODELS, settings, damage }, { shaded }, Module, ot, qg] = await Promise.all([import('/3d/vendor/three/three.min.js'), import('/3d/js/kit.js'), import('/3d/js/models/index.js'), import('/3d/js/mesh.js'), import('/3d/vendor/manifold/manifold.js'), import('/3d/vendor/opentype/opentype.module.js'), import('/3d/vendor/qrcodegen/qrcodegen.js')]);
  const lib = await Module.default(); lib.setup();
  const otf = ot.default?.parse ? ot.default : ot, Q = (qg.default || qg).QrCode;
  const k = makeKit(lib, { loadFont: async f => otf.parse(await (await fetch('/3d/vendor/fonts/' + f)).arrayBuffer()), qr: t => { const q = Q.encodeText(t, Q.Ecc.MEDIUM); return { size: q.size, get: (x, y) => q.getModule(x, y) }; } });
  const W = 320, H = 240, r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.setPixelRatio(1); r.shadowMap.enabled = true; r.toneMapping = T.NoToneMapping;
  window.shot = async id => {
    const md = MODELS.get(id), P = settings(md); await k.useFont('archivo'); if (P.font) await k.useFont(P.font);
    const sc = new T.Scene(), box = new T.Box3();
    const src = md.build ? md : MODELS.get(P.kind);
    for (const x of src.build(k, md.build ? P : settings(src))) {
      const g = x.m.getMesh(), raw = { pos: g.vertProperties.slice(), idx: g.triVerts.slice() }, s = shaded(md.build ? raw : damage(raw), 30), geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(s.position, 3)); geo.setAttribute('normal', new T.BufferAttribute(s.normal, 3)); geo.computeBoundingBox(); box.union(geo.boundingBox);
      const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color: k.COLORS[x.color] || k.COLORS.orange, roughness: 0.62, metalness: 0.02, side: T.DoubleSide })); mesh.castShadow = mesh.receiveShadow = true; sc.add(mesh);
    }
    k.free();
    const c = box.getCenter(new T.Vector3()), q = box.getSize(new T.Vector3()), R = q.length() / 2, cam = new T.PerspectiveCamera(24, W / H, R * 0.1, R * 30);
    cam.up.set(0, 0, 1);
    const flat = q.z < Math.min(q.x, q.y) * 0.25, dir = new T.Vector3(...(md.look || (flat ? [-0.28, -0.8, 1.15] : [-0.55, -1, 0.62]))).normalize();
    sc.add(new T.HemisphereLight(0xffffff, 0x9aa3b5, 1.9));
    const L = new T.DirectionalLight(0xffffff, 2.4); L.position.copy(c).add(new T.Vector3(-0.7, -0.75, 1.7).multiplyScalar(R * 2)); L.target.position.copy(c); L.castShadow = true; L.shadow.mapSize.set(1024, 1024); Object.assign(L.shadow.camera, { left: -R * 1.2, right: R * 1.2, top: R * 1.2, bottom: -R * 1.2, near: 0.1, far: R * 6 }); L.shadow.bias = -0.0005; L.shadow.normalBias = R * 0.006; sc.add(L, L.target);
    const floor = new T.Mesh(new T.PlaneGeometry(R * 20, R * 20), new T.ShadowMaterial({ opacity: 0.16 })); floor.position.z = box.min.z - R * 0.002; floor.receiveShadow = true; sc.add(floor);
    // As close as possible with every corner inside the picture
    let far = R * 2; const pts = []; for (let i = 0; i < 8; i++) pts.push(new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    for (let t = 0; t < 40; t++) { cam.position.copy(c).addScaledVector(dir, far); cam.lookAt(c); cam.updateMatrixWorld(); const m = Math.max(...pts.map(v => { const n = v.clone().project(cam); return Math.max(Math.abs(n.x), Math.abs(n.y)); })); far *= 0.5 + 0.5 * m / 0.9; }
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/webp', 0.82);
    sc.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    return url;
  };
  return [...MODELS.keys()];
});
const only = process.argv.slice(2), todo = ids.filter(i => !only.length || only.includes(i)), pics = {};
for (const id of todo) try { pics[id] = await p.evaluate(i => window.shot(i), id); } catch (e) { console.log(id, e.message.split('\n')[0]); }
if (process.env.SHEET) {
  const s = await b.newPage({ viewport: { width: 1600, height: 1250 } }), all = Object.entries(pics);
  for (let i = 0; i < all.length; i += 30) { await s.setContent(`<style>body{margin:0;background:#fff;display:grid;grid-template-columns:repeat(6,1fr);font:13px sans-serif;text-align:center}img{width:100%}</style>${all.slice(i, i + 30).map(([n, u]) => `<div><img src="${u}"><br>${n}</div>`).join('')}`); await s.screenshot({ path: `${process.env.SHEET}/sheet${i / 30}.png` }); }
} else { fs.mkdirSync(`${root}/3d/templates`, { recursive: true }); for (const [n, u] of Object.entries(pics)) fs.writeFileSync(`${root}/3d/templates/${n}.webp`, Buffer.from(u.split(',')[1], 'base64')); }
console.log(Object.keys(pics).length, 'pictures');
await b.close(); srv.close();
