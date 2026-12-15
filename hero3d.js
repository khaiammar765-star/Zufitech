/* ============================================================
   ZufiTech — 3D showroom (home page)
   A real, licensed phone model (assets/models/iphone12, CC BY 4.0,
   "iPhone 12 Teardown" by Peter_D — credited in the footer) that:
   - follows the hero slot and the mouse,
   - then comes apart layer by layer while the "stage" section is pinned.
   The model keeps its original materials (that is what makes it look real).
   Only changes: a white finish, ZufiTech lock screen instead of the stock home
   screen, maker logo on the back hidden and replaced by the ZufiTech mark,
   textures/geometry slimmed for the web.
   Each chapter slides the part it is about out of the stack and brings it
   to the front, like a real teardown (no see-through "x-ray" layers).
   Loaded lazily by app.js, on phones too (the compressed model is ~2 MB, ~4 MB with textures).
   If anything fails, it removes the 3D classes and the page falls back to
   the static photo + price list.
   ============================================================ */
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.js'; // the models are meshopt-compressed (gltfpack)
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
// same release as this file (app.js loads it as hero3d.js?v=...), so the shared helpers are never an older copy
const { idleSlot, TEX_KEYS, nearestFirst, mergeByMaterial, makeGovernor } = await import('./zt3d-shared.js' + new URL(import.meta.url).search);

const root = document.documentElement;
const canvas = document.getElementById('scene3d');
const heroSlot = document.querySelector('[data-slot="hero"]');
const stageEl = document.getElementById('showroom'); // the phone section (the laptop/PC sections reuse its classes)
const stageSlot = document.querySelector('[data-slot="stage"]');
const stepEls = stageEl ? Array.from(stageEl.querySelectorAll('.stage-step')) : [];
if (!canvas || !heroSlot || !stageEl || !stageSlot) throw new Error('3D markup missing');

const FORCE = /[?&]3d=force/.test(location.search); // testing aid: never auto-disable, load on any device
// The body material uses glass "transmission", which makes three.js draw the whole phone a second time
// every frame. A matching opaque finish looks the same at this size and halves the work. ?glass=real keeps it.
const REAL_GLASS = /[?&]glass=real/.test(location.search);
const GOV_TEST = /[?&]gov\b/.test(location.search); // testing aid: keep the frame-rate control on with 3d=force
// Compressed with gltfpack 1.3 (meshopt; part and material names kept; positions and UVs left as floats):
// 15 MB -> 3.4 MB. Originals are in git history before this change.
const MODEL_URL = 'assets/models/iphone12/model.gltf';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// frame-rate independent easing factor: covers ~63% of the gap every `tau` seconds, at 60 or 144 Hz alike
const damp = (dt, tau) => 1 - Math.exp(-dt / (tau * 1000));

/* ---------- device gate ---------- */
// The 3D runs on every device that asked for it. The want-3d check in the page <head> already skips
// data-saver, browsers without WebGL and "reduce motion", which is all the gating we want. We no longer
// turn the 3D off just because a phone reports low memory: the frame-rate governor below quietly drops
// the resolution to keep it smooth instead, and only a device too slow even at the lowest resolution
// (perfTick, well under ~10 fps) falls back to the static photo.
// 1.5x is sharp on retina screens at about half the pixel cost of 2x (the canvas covers the whole window)
let dpr = Math.min(devicePixelRatio || 1, 1.5);

/* ---------- renderer / scene / camera ---------- */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(dpr);
nearestFirst(renderer);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const FOV = 32;
const CAM_Z = 9;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
camera.position.set(0, 0, CAM_Z);

// Neutral studio light (white key, soft fill, cool rim) so the materials read true, like a product shot.
const key = new THREE.DirectionalLight(0xffffff, 1.1);
key.position.set(5, 7, 1.5); // high and to the side, so its hot spot does not land on the screen glass
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.45);
fill.position.set(-4, -1, 3);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xeef3ff, 1.1);
rim.position.set(-3, 3, -4);
scene.add(rim);

/* ---------- canvas textures: lock screen, cracks, logo mark ---------- */
const F_BODY = '"Barlow",system-ui,Arial,sans-serif';
let logoWhite = null; // brand mark as a white decal (alpha from darkness)

function rrCtx(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeCanvasTexture(w, h, draw, flipY) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (flipY === false) tex.flipY = false;
  const redraw = () => { draw(c.getContext('2d'), w, h); tex.needsUpdate = true; };
  redraw();
  return { tex, redraw };
}

// Lock screen, drawn in a 512 x 1115 design space.
const SW = 512, SH = 1115;
function drawLock(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save();
  rrCtx(g, 0, 0, W, H, 70); g.clip();
  const bg = g.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, '#0d1120'); bg.addColorStop(0.5, '#1a1220'); bg.addColorStop(1, '#2a1209');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  let rg = g.createRadialGradient(W * 0.25, H * 0.18, 10, W * 0.25, H * 0.18, W * 0.9);
  rg.addColorStop(0, 'rgba(70,90,170,0.34)'); rg.addColorStop(1, 'rgba(70,90,170,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  rg = g.createRadialGradient(W * 0.78, H * 0.86, 10, W * 0.78, H * 0.86, W * 1.0);
  rg.addColorStop(0, 'rgba(240,110,50,0.62)'); rg.addColorStop(0.5, 'rgba(200,60,40,0.2)'); rg.addColorStop(1, 'rgba(200,60,40,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const rnd = mulberry32(31);
  for (let i = 0; i < 2600; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.012 + rnd() * 0.02) + ')'; g.fillRect(rnd() * W, rnd() * H, 1.4, 1.4); }
  // status bar (the notch hides the middle)
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.textAlign = 'left';
  g.font = '600 22px ' + F_BODY; g.fillText('ZufiTech', 46, 60);
  for (let i = 0; i < 4; i++) g.fillRect(W - 150 + i * 9, 60 - (i + 1) * 5.5, 6, (i + 1) * 5.5);
  rrCtx(g, W - 96, 40, 40, 20, 6); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.stroke();
  rrCtx(g, W - 93.5, 42.5, 28, 15, 3.5); g.fill();
  g.fillRect(W - 54, 46, 3, 8);
  // date + clock
  const d = new Date();
  g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.86)'; g.font = '500 27px ' + F_BODY;
  g.fillText(d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), W / 2, 196);
  g.fillStyle = 'rgba(255,255,255,0.96)'; g.font = '300 206px ' + F_BODY;
  g.fillText('9:41', W / 2, 372);
  // notification
  rrCtx(g, 70, 770, W - 140, 70, 30); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill();
  rrCtx(g, 56, 686, W - 112, 118, 32); g.fillStyle = 'rgba(28,28,34,0.62)'; g.fill();
  g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,255,255,0.16)'; g.stroke();
  rrCtx(g, 78, 708, 56, 56, 14); g.fillStyle = '#e8541f'; g.fill();
  if (logoWhite) g.drawImage(logoWhite, 88, 718, 36, 36);
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '700 22px ' + F_BODY; g.fillText('ZufiTech', 150, 733);
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '500 18px ' + F_BODY; g.textAlign = 'right'; g.fillText('now', W - 78, 733); g.textAlign = 'left';
  g.fillStyle = 'rgba(255,255,255,0.84)'; g.font = '500 21px ' + F_BODY; g.fillText('Your phone is ready to collect.', 150, 766);
  // shortcuts
  [[88, H - 128, 'torch'], [W - 88, H - 128, 'cam']].forEach((b) => {
    g.beginPath(); g.arc(b[0], b[1], 36, 0, Math.PI * 2); g.fillStyle = 'rgba(20,20,24,0.55)'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round';
    if (b[2] === 'torch') {
      g.beginPath(); g.moveTo(b[0] - 7, b[1] - 15); g.lineTo(b[0] + 7, b[1] - 15); g.lineTo(b[0] + 5, b[1] - 4); g.lineTo(b[0] - 5, b[1] - 4); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(b[0] - 5, b[1] - 4); g.lineTo(b[0] - 5, b[1] + 15); g.lineTo(b[0] + 5, b[1] + 15); g.lineTo(b[0] + 5, b[1] - 4); g.stroke();
    } else {
      rrCtx(g, b[0] - 16, b[1] - 10, 32, 22, 5); g.stroke();
      g.beginPath(); g.arc(b[0], b[1] + 1, 6, 0, Math.PI * 2); g.stroke();
    }
  });
  rrCtx(g, W / 2 - 70, H - 30, 140, 6, 3); g.fillStyle = 'rgba(255,255,255,0.62)'; g.fill();
  g.restore();
}
// The model's screen samples the LEFT half of a square texture (u 0..0.5). Its UVs expect the image
// upside down (flipY = false), so the lock screen is drawn flipped vertically.
function drawScreenAtlas(g, W, H) {
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.save(); g.translate(0, H); g.scale(1, -1); g.scale((W / 2) / SW, H / SH); drawLock(g, SW, SH); g.restore();
}

function drawCracks(g, W, H) {
  g.clearRect(0, 0, W, H);
  const rnd = mulberry32(7);
  const cx = W * 0.66, cy = H * 0.39;
  const stroke = (pts, w, col) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.lineWidth = w; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
  };
  const lines = [];
  const n = 13;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const len = 90 + Math.pow(rnd(), 1.4) * 560;
    const pts = [[cx, cy]];
    const steps = 9 + Math.floor(rnd() * 5);
    let x = cx, y = cy, ang = a;
    for (let s = 1; s <= steps; s++) {
      ang += (rnd() - 0.5) * 0.34;
      const seg = (len / steps) * (0.7 + rnd() * 0.6);
      x += Math.cos(ang) * seg; y += Math.sin(ang) * seg;
      pts.push([x, y]);
      if (rnd() > 0.7) {
        const b = [[x, y]]; let bx = x, by = y, ba = ang + (rnd() > 0.5 ? 0.7 : -0.7);
        for (let k = 0; k < 3 + Math.floor(rnd() * 3); k++) { ba += (rnd() - 0.5) * 0.5; bx += Math.cos(ba) * (20 + rnd() * 30); by += Math.sin(ba) * (20 + rnd() * 30); b.push([bx, by]); }
        lines.push({ p: b, w: 0.8 });
      }
    }
    lines.push({ p: pts, w: 1.5 });
  }
  [40, 92, 160, 250].forEach((r) => {
    const a0 = rnd() * 6.28, span = 1.6 + rnd() * 3.2, pts = [];
    for (let s = 0; s <= 16; s++) { const a = a0 + (s / 16) * span, rr = r * (0.9 + rnd() * 0.2); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    lines.push({ p: pts, w: 0.9 });
  });
  g.save(); rrCtx(g, 0, 0, W, H, 60); g.clip();
  const ig = g.createRadialGradient(cx, cy, 2, cx, cy, 34);
  ig.addColorStop(0, 'rgba(255,255,255,0.55)'); ig.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = ig; g.beginPath(); g.arc(cx, cy, 34, 0, Math.PI * 2); g.fill();
  lines.forEach((l) => stroke(l.p.map((q) => [q[0] + 1.4, q[1] + 1.6]), l.w, 'rgba(0,0,0,0.55)'));
  lines.forEach((l) => stroke(l.p, l.w, 'rgba(235,240,255,0.82)'));
  g.restore();
}

function drawLogoDecal(g, W, H) {
  g.clearRect(0, 0, W, H);
  if (logoWhite) { g.globalAlpha = 0.85; g.drawImage(logoWhite, 0, 0, W, H); g.globalAlpha = 1; }
}

const screenT = makeCanvasTexture(2048, 2048, drawScreenAtlas, false);
const crackT = makeCanvasTexture(SW, SH, drawCracks);
const logoT = makeCanvasTexture(256, 256, drawLogoDecal);

const logo = new Image();
logo.onload = () => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.drawImage(logo, 0, 0, 256, 256);
  try { // colour logo -> white mark: alpha from how dark each pixel is
    const d = g.getImageData(0, 0, 256, 256), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const lum = a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11;
      const al = clamp((235 - lum) / 110) * (a[i + 3] / 255);
      a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = Math.round(al * 255);
    }
    g.putImageData(d, 0, 0); logoWhite = c;
  } catch (e) { logoWhite = null; }
  screenT.redraw(); logoT.redraw();
};
logo.src = 'assets/logo.png';
if (document.fonts && document.fonts.load) {
  Promise.race([
    Promise.all([document.fonts.load('300 100px "Barlow"'), document.fonts.load('600 30px "Barlow"')]),
    new Promise((r) => setTimeout(r, 2500)),
  ]).then(() => screenT.redraw()).catch(() => {});
}

/* ---------- rig ---------- */
// rig: positioned/rotated per frame. fit: turns the model so its screen (+X in the file) faces the camera (+Z) and scales it to ~2.05 units tall.
const rig = new THREE.Group();
rig.rotation.order = 'YXZ';
const fit = new THREE.Group();
fit.rotation.y = -Math.PI / 2;
rig.add(fit);
scene.add(rig);

/* ---------- layers: which model parts move together ---------- */
// Explosion offsets are in world units along the phone's depth (+ = towards the screen side).
const LAYER_DEF = [
  { name: 'screen', order: 5, off: 1.05, parts: ['front_panel', 'glue_sticker'] },
  { name: 'board', order: 4, off: 0.62, parts: ['motherboard', 'motherboard_cover', 'motherboard_cables_cover', 'back_cam', 'back_cam_cover', 'flashlight', 'flashlight_dummy', 'inside_cam_holder', 'front_cam', 'front_cam_bracket', 'front_sensor', 'wifi_antenn', 'antenn', 'Screw10', 'Screw11', 'Screw12', 'Screw13', 'Screw14', 'Screw15', 'Screw_special_01', 'Screw_special_02', 'Screw19', 'Screw20'] },
  { name: 'battery', order: 3, off: 0.3, parts: ['battery'] },
  { name: 'frame', order: 2, off: 0, parts: null }, // everything not listed elsewhere
  { name: 'coil', order: 1, off: -0.42, parts: ['wireless_charge', 'magnets'] },
  { name: 'back', order: 0, off: -0.85, parts: ['back_cover'] },
];
const L = {};
let S = 1; // model metres -> world units
let crackMat = null;
// In a chapter the part being described is lifted to the front of the stack (FRONT_OFF, world units),
// swinging out sideways (SIDE) on the way so it never passes through the parts in front of it.
const FRONT_OFF = 1.6, SIDE = 1.2;
let FRONT_M = 0;

function prepModel(gltf) {
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  S = 2.05 / size.y;
  fit.scale.setScalar(S);
  fit.position.set(0, 0, 0);
  model.position.sub(ctr); // centre the phone on the rig origin
  model.updateMatrixWorld(true);
  fit.add(model);
  fit.updateMatrixWorld(true);

  const body = model.getObjectByName('body');
  const named = {};
  model.traverse((o) => { if (o.name && !(o.name in named)) named[o.name] = o; });

  // materials: the model's own finish, in white (the file's purple is only in these colour values;
  // the back-glass texture is neutral), and the ZufiTech screen image
  const fixed = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (fixed.has(m)) return; fixed.add(m);
    if (m.name === 'mat_color_housing') { m.color.set(0xeeeef0); m.metalness = 0.35; m.roughness = 0.3; } // satin white frame
    if (m.name === 'mat_color_plastic') m.color.set(0xe6e6e8);
    if (m.name === 'mat_color_body') { m.color.set(0xf5f5f6); m.metalness = 0.1; } // white back glass
    if (m.name === 'mat_screen') {
      m.map = screenT.tex; m.emissiveMap = screenT.tex; m.emissive.setHex(0xffffff); m.emissiveIntensity = 0.9;
      m.color.setHex(0x222222); m.roughness = 0.08; m.metalness = 0;
    }
    if (!REAL_GLASS && m.transmission > 0) { m.transmission = 0; m.transmissionMap = null; }
    m.needsUpdate = true;
  });

  // hide the maker logo on the back (a separate small part)
  model.traverse((o) => { if (o.isMesh && o.name === 'back_cover_mat_metal_0') o.visible = false; });

  // group parts into layer wrappers, each pivoting on its own centre
  const claimed = new Set();
  LAYER_DEF.forEach((d) => {
    if (!d.parts) return;
    d.parts.forEach((n) => { if (named[n]) claimed.add(named[n]); });
  });
  LAYER_DEF.forEach((d) => {
    const nodes = d.parts ? d.parts.map((n) => named[n]).filter(Boolean)
      : (body ? body.children.slice().filter((c) => !claimed.has(c)) : []);
    const g = new THREE.Group(); g.name = 'layer_' + d.name;
    const b = new THREE.Box3();
    nodes.forEach((n) => b.expandByObject(n));
    const c = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3());
    model.add(g);
    g.position.copy(model.worldToLocal(c.clone()));
    g.updateMatrixWorld(true);
    nodes.forEach((n) => g.attach(n));
    L[d.name] = { g, home: g.position.clone(), off: d.off / S, side: d.off < LAYER_DEF[0].off ? SIDE / S : 0, /* the front layer needs no swing */ lift: 0, flip: 0 };
  });
  FRONT_M = FRONT_OFF / S;

  // boxes in the model's own space (metres; +X = screen side). fit turns by exactly 90 degrees, so this stays tight.
  const toModel = model.matrixWorld.clone().invert();
  const mbox = (o) => new THREE.Box3().setFromObject(o).applyMatrix4(toModel);
  const into = (g, v) => g.worldToLocal(model.localToWorld(v.clone()));

  // ZufiTech mark on the back glass, where the maker logo was
  const back = L.back;
  if (back) {
    const glass = named.back_cover_1 || named.back_cover;
    const gb = mbox(glass);
    let logoMesh = null; model.traverse((o) => { if (o.isMesh && o.name === 'back_cover_mat_metal_0') logoMesh = o; });
    const lc = (logoMesh ? mbox(logoMesh) : gb).getCenter(new THREE.Vector3());
    // The back panel has a logo-shaped hole that the (hidden) maker logo used to fill. Cover it with a
    // round plate in the phone's own finish, so no maker silhouette shows; the ZufiTech mark sits on it.
    let bodyMat = null;
    glass.traverse((o) => { if (!bodyMat && o.isMesh && o.material.name === 'mat_color_body') bodyMat = o.material; });
    const plateMat = bodyMat ? bodyMat.clone() : new THREE.MeshPhysicalMaterial({ color: 0xf5f5f6 });
    ['map', 'aoMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'transmissionMap'].forEach((k) => { plateMat[k] = null; });
    plateMat.transmission = 0; plateMat.transparent = false; plateMat.opacity = 1; plateMat.depthWrite = true;
    plateMat.roughness = 0.35; plateMat.side = THREE.DoubleSide;
    plateMat.polygonOffset = true; plateMat.polygonOffsetFactor = -1;
    const plate = new THREE.Mesh(new THREE.CircleGeometry(0.0108, 64), plateMat);
    plate.rotation.y = -Math.PI / 2;
    back.g.add(plate); plate.position.copy(into(back.g, new THREE.Vector3(gb.min.x - 0.00002, lc.y, lc.z)));
    // the mark texture is white; tinted dark grey so it reads on the white glass
    const mark = new THREE.Mesh(new THREE.CircleGeometry(0.0095, 48), new THREE.MeshStandardMaterial({ map: logoT.tex, color: 0x3a3a3e, transparent: true, roughness: 0.4, metalness: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    mark.rotation.y = -Math.PI / 2; // face -X (outside of the back)
    back.g.add(mark); mark.position.copy(into(back.g, new THREE.Vector3(gb.min.x - 0.00005, lc.y, lc.z)));
  }

  // crack overlay on the front glass, shown only in the "Screen" chapter
  const scr = L.screen;
  if (scr) {
    let sm = null; model.traverse((o) => { if (o.isMesh && o.name === 'front_panel_mat_screen_0') sm = o; });
    const sb = mbox(sm || named.front_panel);
    const fb = mbox(named.front_panel);
    const ss = sb.getSize(new THREE.Vector3()), sc = sb.getCenter(new THREE.Vector3());
    crackMat = new THREE.MeshBasicMaterial({ map: crackT.tex, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(ss.z, ss.y), crackMat);
    crack.rotation.y = Math.PI / 2; // face +X (the screen side)
    scr.g.add(crack); crack.position.copy(into(scr.g, new THREE.Vector3(fb.max.x + 0.00005, sc.y, sc.z)));
    crack.renderOrder = 6;
  }
}

/* ---------- chapters ---------- */
const CHAPTERS = [
  { layers: ['screen'], crack: true },
  { layers: ['battery'] },
  { layers: ['back'], flip: true },
  { layers: ['board'] },
];
const CH_START = 0.2, CH_LEN = 0.2;

let activeIdx = -2;
function setActive(i) {
  if (i === activeIdx) return;
  activeIdx = i;
  stepEls.forEach((el, k) => el.classList.toggle('is-active', k === i));
}
stepEls.forEach((el, k) => {
  const head = el.querySelector('.stage-step-head');
  if (!head) return;
  head.addEventListener('click', () => {
    const top = scrollY + stageEl.getBoundingClientRect().top;
    const range = stageEl.offsetHeight - innerHeight;
    window.scrollTo({ top: top + range * (CH_START + (k + 0.5) * CH_LEN), behavior: 'smooth' });
  });
});

/* ---------- pointer ---------- */
let mx = 0, my = 0, mxs = 0, mys = 0;
// mouse only: on a touch screen a tap or swipe would leave the model tilted toward the finger
addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mx = (e.clientX / innerWidth) * 2 - 1; my = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });

/* ---------- per-frame update ---------- */
let curW = 0, curH = 0;
// The phone follows a smoothed copy of the scroll position, so mouse-wheel steps become one glide
// instead of jumps. `lag` = how many px the visuals trail the real scroll.
let sySm = null, lastP = '';
const shift = (r, dy) => ({ left: r.left, width: r.width, height: r.height, top: r.top + dy, bottom: r.bottom + dy });
function resize(w, h) {
  curW = w; curH = h;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
function slotTarget(r, extW, extH, cw, ch) {
  const wpp = (2 * Math.tan((FOV * Math.PI) / 360) * CAM_Z) / ch; // world units per CSS px at z = 0
  return {
    x: (r.left + r.width / 2 - cw / 2) * wpp,
    y: -(r.top + r.height / 2 - ch / 2) * wpp,
    s: Math.min(r.width / extW, r.height / extH) * wpp,
  };
}
const INSIDE = ['board', 'battery', 'coil', 'back'];
const toCam = new THREE.Vector3(), screenDir = new THREE.Vector3();
function update(ts, dt) {
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (cw !== curW || ch !== curH) resize(cw, ch);
  const t = ts * 0.001;

  const sy = scrollY;
  if (sySm === null || Math.abs(sy - sySm) > ch * 2) sySm = sy; // big jumps (links, reload): no long fly-by
  sySm += (sy - sySm) * damp(dt, 0.1);
  if (Math.abs(sy - sySm) < 0.05) sySm = sy;
  const lag = sy - sySm;

  const realSr = stageEl.getBoundingClientRect();
  const hs = shift(heroSlot.getBoundingClientRect(), lag);
  const ss = shift(stageSlot.getBoundingClientRect(), lag);
  const sr = shift(realSr, lag);
  // once the showroom has scrolled away, the rest of the page covers this canvas: stop drawing it
  // (it used to keep going for another third of a screen, on top of the laptop section's own drawing)
  const visible = realSr.bottom > 0;

  const enter = clamp(1 - sr.top / ch);
  const w = smooth(0.1, 0.92, enter);
  const p = clamp(-sr.top / Math.max(1, sr.height - ch));
  const sp = easeInOut(smooth(0, CH_START, p));
  const dimK = smooth(0.17, 0.26, p);
  const chProg = clamp((p - CH_START) / (1 - CH_START));
  const idx = p < 0.08 ? -1 : clamp(Math.floor((p - CH_START) / CH_LEN), 0, CHAPTERS.length - 1);
  setActive(idx);
  const pStr = p.toFixed(3);
  if (pStr !== lastP) { lastP = pStr; stageEl.style.setProperty('--p', pStr); } // only touch styles when it changed

  const A = slotTarget(hs, 1.25, 2.15, cw, ch);
  const narrow = ss.width / Math.max(1, ss.height) < 0.9;
  // narrow (phone screens): a little smaller and nudged right, because the opened stack reaches further left
  const B = narrow ? slotTarget({ left: ss.left + ss.width * 0.04, width: ss.width, top: ss.top, height: ss.height }, 3.0, 2.7, cw, ch)
    : slotTarget(ss, 2.85, 2.55, cw, ch);
  const bob = Math.sin(t * 1.1) * 0.025 * (1 - w * 0.6);
  rig.position.set(lerp(A.x, B.x, w), lerp(A.y, B.y, w) + bob, 0);
  rig.scale.setScalar(lerp(A.s, B.s, w));

  const km = damp(dt, 0.25);
  mxs += (mx - mxs) * km; mys += (my - mys) * km;
  const pose = Math.max(w, sp);
  const sway = Math.sin(t * 0.7) * 0.05;
  rig.rotation.y = lerp(-0.5, -0.92 + 0.32 * chProg, pose) + mxs * 0.32 * (1 - 0.5 * sp) + sway;
  rig.rotation.x = lerp(0.08, 0.2, pose) - mys * 0.18;
  rig.rotation.z = lerp(-0.05, 0.02, sp);

  const ch0 = idx >= 0 && dimK > 0 ? CHAPTERS[idx] : null;
  const k1 = damp(dt, 0.08), kLift = damp(dt, 0.18), kFlip = damp(dt, 0.17);
  let moving = false;
  for (const name in L) {
    const l = L[name];
    const isAct = !!ch0 && ch0.layers.indexOf(name) !== -1;
    l.lift += ((isAct ? dimK : 0) - l.lift) * kLift;
    if (l.lift < 0.0005) l.lift = 0;
    const e = easeInOut(clamp(l.lift));
    l.flip += ((isAct && ch0.flip ? Math.PI : 0) - l.flip) * kFlip;
    // depth: exploded spot -> front of the stack; sideways: swing out (toward screen-right) on the way,
    // and end centred in front of the stack (cancel the sideways drift the camera angle gives to depth)
    const centre = -0.55 * FRONT_OFF * Math.tan(rig.rotation.y); // 0.55 tuned by eye: lands over the stack
    l.g.position.x = l.home.x + lerp(l.off * sp, FRONT_M, e);
    l.g.position.z = l.home.z - (Math.sin(Math.PI * e) * l.side + e * centre / S);
    l.g.rotation.y = l.flip;
    if (l.lift > 0.001 || Math.abs(l.flip) > 0.001) moving = true;
  }
  if (crackMat) crackMat.opacity += (((ch0 && ch0.crack) ? 0.95 : 0) - crackMat.opacity) * k1;
  // While the phone is closed and its screen faces the viewer, the parts inside (and the back) cannot be
  // seen at all: skip drawing them. That is ~40% of the phone's triangles, a big saving on older cards.
  toCam.copy(camera.position).sub(rig.position).normalize();
  const facing = screenDir.set(0, 0, 1).applyQuaternion(rig.quaternion).dot(toCam) > 0.3;
  const hideInside = !moving && sp < 0.001 && facing;
  INSIDE.forEach((n) => { if (L[n]) L[n].g.visible = !hideInside; });
  return visible;
}

/* ---------- loop, perf guard, fallback ---------- */
let running = false, rafId = 0, last = 0, shown = false, loaded = false;
const pf = { n: 0, sum: 0, rounds: 0 };

function fail(reason) {
  stop();
  console.warn('[3D] disabled:', reason);
  root.classList.remove('is-3d', 'want-3d');
  canvas.style.display = 'none';
  try { renderer.dispose(); } catch (e) { /* ignore */ }
}
function perfTick(dt) {
  if (FORCE || pf.rounds >= 2) return;
  pf.n++;
  if (pf.n > 20) pf.sum += dt;
  if (pf.n >= 140) {
    const avg = pf.sum / 120;
    pf.n = 0; pf.sum = 0; pf.rounds++;
    if (avg > 95) { fail('slow (' + avg.toFixed(0) + ' ms/frame)'); return; } // keeping sharpness smooth is govern()'s job; this only catches a device that can't manage ~10 fps at the lowest resolution
  }
}
// Steady frame rate over sharpness: if frames miss the display's beat the canvas draws fewer pixels.
const gov = makeGovernor(dpr, Math.min(dpr, 0.7));
function govern(raw) {
  if (FORCE && !GOV_TEST) return;
  const pr = gov.tick(raw);
  if (pr) { dpr = pr; curW = 0; }
}
function loop(ts) {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  const raw = last ? ts - last : 16;
  const dt = Math.min(raw, 100);
  last = ts;
  const vis = update(ts, dt);
  renderer.render(scene, camera);
  if (!shown) { shown = true; requestAnimationFrame(() => root.classList.add('is-3d')); }
  if (!vis) { stop(); return; }
  perfTick(dt);
  govern(raw);
}
function start() {
  if (!loaded || running) return;
  if (!FORCE || GOV_TEST) { const pr = gov.pr; if (pr !== dpr) { dpr = pr; curW = 0; } }
  running = true; last = 0; gov.reset(); rafId = requestAnimationFrame(loop);
}
function stop() { running = false; cancelAnimationFrame(rafId); }

addEventListener('scroll', () => {
  if (!running && stageEl.getBoundingClientRect().bottom > 0) start();
}, { passive: true });
addEventListener('resize', () => { curW = 0; if (!running) start(); });
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('context lost'); });

// Getting the model ready is done in small pieces, each in a moment the browser is idle and the visitor
// is not scrolling, so loading never freezes the page: shaders compile in the background, and textures
// go to the GPU one at a time (all at once they blocked the page for ~0.4 s).
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(MODEL_URL, async (gltf) => {
  try {
    await idleSlot();
    prepModel(gltf);
    // parts of a layer that share a material become one mesh (165 draw calls -> ~40); the screen, the
    // see-through glass and anything hidden stay as they are
    const keepAsIs = (m) => !m.visible || m.material.transparent || m.material.name === 'mat_screen';
    for (const name in L) { await idleSlot(400); mergeByMaterial(L[name].g, keepAsIs); }
    resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight);
    update(performance.now(), 16);
    const tex = new Set();
    scene.traverse((o) => { if (o.isMesh) TEX_KEYS.forEach((k) => { if (o.material[k]) tex.add(o.material[k]); }); });
    const list = [...tex]; // several small ones per idle moment, up to ~12 ms of work
    while (list.length) {
      await idleSlot(400); // the phone is the first thing on the page: don't hold it back long
      const s0 = performance.now();
      do renderer.initTexture(list.shift());
      while (list.length && performance.now() - s0 < 12);
    }
    // Shaders: compiled in the background, then one full draw while the page is still at the top. Every
    // layer is shown for it, also the inside ones the closed phone skips, so the graphics driver does its
    // first-draw work now rather than the moment the phone opens mid-scroll.
    for (const name in L) L[name].g.visible = true;
    await renderer.compileAsync(scene, camera);
    await idleSlot();
    renderer.render(scene, camera);
    await idleSlot();
    loaded = true;
    if (FORCE) window.__zt3d = { renderer, scene, camera }; // testing aid only (?3d=force)
    start();
  } catch (e) { fail('model setup: ' + (e && e.message)); }
}, undefined, (e) => fail('model load: ' + (e && e.message ? e.message : e)));

export const ready = true;
