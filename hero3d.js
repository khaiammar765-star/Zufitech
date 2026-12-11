/* ============================================================
   ZufiTech — 3D showroom (home page)
   A procedural smartphone (no model files) that:
   - follows the hero slot and the mouse,
   - then comes apart layer by layer while the "stage" section is pinned.
   Loaded lazily by app.js. If anything fails, it removes the 3D classes
   and the page falls back to the static photo + price list.
   ============================================================ */
import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

const root = document.documentElement;
const canvas = document.getElementById('scene3d');
const heroSlot = document.querySelector('[data-slot="hero"]');
const stageEl = document.querySelector('.stage');
const stageSlot = document.querySelector('[data-slot="stage"]');
const stepEls = Array.from(document.querySelectorAll('.stage-step'));
if (!canvas || !heroSlot || !stageEl || !stageSlot) throw new Error('3D markup missing');

const FORCE = /[?&]3d=force/.test(location.search); // testing aid: never auto-disable
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---------- quality profile ---------- */
const coarse = matchMedia('(pointer: coarse)').matches;
const small = innerWidth < 768;
const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const lite = coarse || small || lowEnd;
let dpr = Math.min(devicePixelRatio || 1, lite ? 1.5 : 2);
const SEG = lite ? { curve: 6, bevel: 1 } : { curve: 14, bevel: 3 };

/* ---------- renderer / scene / camera ---------- */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(dpr);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const FOV = 32;
const CAM_Z = 9;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
camera.position.set(0, 0, CAM_Z);

const key = new THREE.DirectionalLight(0xfff1e6, 1.5);
key.position.set(3, 4, 5);
scene.add(key);
const rim = new THREE.DirectionalLight(0xff7a3d, 2.4);
rim.position.set(-4, 1.5, -3);
scene.add(rim);
scene.add(new THREE.AmbientLight(0xffffff, 0.12));

/* ---------- canvas textures ---------- */
const F_DISPLAY = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const F_BODY = '"Barlow",Arial,sans-serif';
let logoImg = null;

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
function makeCanvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = lite ? 2 : 8;
  const redraw = () => { draw(c.getContext('2d'), w, h); tex.needsUpdate = true; };
  redraw();
  return { tex, redraw };
}

const SCREEN_W = 512, SCREEN_H = 1115;
function drawScreen(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save();
  rrCtx(g, 0, 0, W, H, 70);
  g.clip();
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#17110f'); bg.addColorStop(0.55, '#241109'); bg.addColorStop(1, '#3a1408');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const rg = g.createRadialGradient(W * 0.5, H * 0.94, 10, W * 0.5, H * 0.94, H * 0.55);
  rg.addColorStop(0, 'rgba(255,110,50,0.95)'); rg.addColorStop(0.45, 'rgba(220,70,30,0.38)'); rg.addColorStop(1, 'rgba(220,70,30,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  // status bar
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.font = '600 26px ' + F_BODY; g.textAlign = 'left'; g.fillText('ZufiTech', 52, 74);
  for (let i = 0; i < 4; i++) g.fillRect(W - 168 + i * 11, 74 - (i + 1) * 6, 7, (i + 1) * 6);
  rrCtx(g, W - 108, 52, 46, 22, 6); g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.stroke();
  rrCtx(g, W - 105, 55, 30, 16, 3); g.fill();
  // punch-hole camera
  g.fillStyle = '#000'; g.beginPath(); g.arc(W / 2, 64, 15, 0, Math.PI * 2); g.fill();
  // date + time
  const d = new Date();
  const dateText = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.82)'; g.font = '500 32px ' + F_BODY; g.fillText(dateText, W / 2, 226);
  g.fillStyle = '#fff'; g.font = '800 236px ' + F_DISPLAY; g.fillText('9:41', W / 2, 430);
  // brand mark
  if (logoImg) {
    g.save(); g.beginPath(); g.arc(W / 2, 640, 78, 0, Math.PI * 2); g.clip();
    g.drawImage(logoImg, W / 2 - 78, 640 - 78, 156, 156); g.restore();
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(W / 2, 640, 80, 0, Math.PI * 2); g.stroke();
  }
  // notification card
  rrCtx(g, 52, 790, W - 104, 150, 34); g.fillStyle = 'rgba(255,255,255,0.13)'; g.fill();
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke();
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '800 44px ' + F_DISPLAY; g.fillText('Repair complete', 88, 856);
  g.fillStyle = 'rgba(255,255,255,0.74)'; g.font = '500 27px ' + F_BODY; g.fillText('Tested and ready to collect', 88, 904);
  g.beginPath(); g.arc(W - 96, 865, 26, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(W - 108, 866); g.lineTo(W - 99, 876); g.lineTo(W - 83, 855); g.stroke();
  // home indicator
  rrCtx(g, W / 2 - 80, H - 36, 160, 8, 4); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fill();
  g.restore();
}

function drawCracks(g, W, H) {
  g.clearRect(0, 0, W, H);
  const rnd = mulberry32(7);
  const cx = 340, cy = 420;
  const strokeAll = (pts, w, col) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.lineWidth = w; g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
  };
  const rays = [];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    const len = 150 + rnd() * 520;
    const pts = [[cx, cy]];
    const steps = 7 + Math.floor(rnd() * 4);
    let x = cx, y = cy, ang = a;
    for (let s = 1; s <= steps; s++) {
      ang += (rnd() - 0.5) * 0.28;
      const seg = len / steps;
      x += Math.cos(ang) * seg; y += Math.sin(ang) * seg;
      pts.push([x, y]);
    }
    rays.push(pts);
    // small branch
    if (rnd() > 0.35) {
      const k = 2 + Math.floor(rnd() * 3);
      const b = [pts[k]];
      let bx = pts[k][0], by = pts[k][1], ba = ang + (rnd() > 0.5 ? 0.9 : -0.9);
      for (let s = 0; s < 3; s++) { ba += (rnd() - 0.5) * 0.4; bx += Math.cos(ba) * 46; by += Math.sin(ba) * 46; b.push([bx, by]); }
      rays.push(b);
    }
  }
  const rings = [];
  [46, 104, 178, 262].forEach((r) => {
    const a0 = rnd() * 6.28, span = 2.2 + rnd() * 2.6;
    const pts = [];
    for (let s = 0; s <= 14; s++) {
      const a = a0 + (s / 14) * span;
      const rr = r * (0.92 + rnd() * 0.16);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    rings.push(pts);
  });
  g.save();
  rrCtx(g, 0, 0, W, H, 70); g.clip();
  const all = rays.concat(rings);
  all.forEach((p) => strokeAll(p.map((q) => [q[0] + 1.5, q[1] + 1.5]), 1.4, 'rgba(0,0,0,0.45)'));
  g.shadowColor = 'rgba(255,255,255,0.9)'; g.shadowBlur = 7;
  all.forEach((p) => strokeAll(p, 2.2, 'rgba(255,255,255,0.88)'));
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drawBatteryLabel(g, W, H) {
  g.fillStyle = '#eceff3'; g.fillRect(0, 0, W, H);
  const band = g.createLinearGradient(0, 0, W, 0);
  band.addColorStop(0, '#d8441f'); band.addColorStop(1, '#f0643a');
  g.fillStyle = band; g.fillRect(0, 0, W, 150);
  g.fillStyle = '#fff'; g.textAlign = 'left';
  g.font = '800 70px ' + F_DISPLAY; g.fillText('Li-ion Polymer', 44, 92);
  g.font = '600 28px ' + F_BODY; g.fillText('Rechargeable battery', 46, 130);
  g.fillStyle = '#1d1f23'; g.font = '800 120px ' + F_DISPLAY; g.fillText('4500', 44, 300);
  g.font = '700 46px ' + F_DISPLAY; g.fillText('mAh', 292, 300);
  g.font = '600 34px ' + F_BODY; g.fillStyle = '#3b3f46';
  g.fillText('3.87 V  ·  17.4 Wh', 46, 362);
  const rnd = mulberry32(11);
  let x = 46;
  while (x < W - 70) {
    const bw = 3 + Math.floor(rnd() * 7);
    g.fillStyle = '#1d1f23'; g.fillRect(x, 430, bw, 96);
    x += bw + 3 + Math.floor(rnd() * 5);
  }
  g.fillStyle = '#5b606a'; g.font = '500 26px ' + F_BODY;
  g.fillText('Do not puncture, crush or heat.', 46, 590);
  g.fillText('Replacement part for smartphone repair.', 46, 628);
  g.strokeStyle = '#c3c8cf'; g.lineWidth = 3; g.strokeRect(24, 24, W - 48, H - 48);
}

function drawBackLogo(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save(); g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 4, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, W, H);
  if (logoImg) g.drawImage(logoImg, 0, 0, W, H);
  g.restore();
}
function drawBackWord(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.textAlign = 'center';
  g.font = '800 ' + Math.floor(H * 0.78) + 'px ' + F_DISPLAY;
  g.fillText('ZufiTech', W / 2, H * 0.78);
}

const screenT = makeCanvasTexture(SCREEN_W, SCREEN_H, drawScreen);
const crackT = makeCanvasTexture(SCREEN_W, SCREEN_H, drawCracks);
const batteryT = makeCanvasTexture(640, 800, drawBatteryLabel);
const logoT = makeCanvasTexture(256, 256, drawBackLogo);
const wordT = makeCanvasTexture(512, 112, drawBackWord);

const logo = new Image();
logo.onload = () => { logoImg = logo; screenT.redraw(); logoT.redraw(); };
logo.src = 'assets/logo.png';
if (document.fonts && document.fonts.load) {
  Promise.race([
    Promise.all([document.fonts.load('800 100px "Barlow Condensed"'), document.fonts.load('500 30px "Barlow"')]),
    new Promise((r) => setTimeout(r, 2500)),
  ]).then(() => { screenT.redraw(); batteryT.redraw(); wordT.redraw(); }).catch(() => {});
}

/* ---------- geometry helpers ---------- */
function rrPath(P, w, h, r) {
  const p = new P();
  const x = -w / 2, y = -h / 2;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  p.lineTo(x + w, y + h - r);
  p.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  p.lineTo(x + r, y + h);
  p.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(x, y + r);
  p.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}
function extrude(shape, d, b) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(d - 2 * b, 0.0004), bevelEnabled: true, bevelThickness: b, bevelSize: b,
    bevelOffset: 0, bevelSegments: SEG.bevel, curveSegments: SEG.curve,
  });
  geo.translate(0, 0, -(d - 2 * b) / 2);
  return geo;
}
function slab(w, h, r, d, b, material) {
  const shape = rrPath(THREE.Shape, w - 2 * b, h - 2 * b, Math.max(r - b, 0.004));
  return new THREE.Mesh(extrude(shape, d, b), material);
}
function ring(w, h, r, wall, d, b, material) {
  const shape = rrPath(THREE.Shape, w - 2 * b, h - 2 * b, Math.max(r - b, 0.004));
  shape.holes.push(rrPath(THREE.Path, w - 2 * wall + 2 * b, h - 2 * wall + 2 * b, Math.max(r - wall + b, 0.01)));
  return new THREE.Mesh(extrude(shape, d, b), material);
}
function box(w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

/* ---------- the phone ---------- */
const PW = 1.0, PH = 2.05, PR = 0.15;
const rig = new THREE.Group();
rig.rotation.order = 'YXZ';
const phone = new THREE.Group();
rig.add(phone);
scene.add(rig);

const L = {}; // name -> layer state
function layer(name, order, zA, zE, build) {
  const g = new THREE.Group();
  g.name = name;
  build(g);
  const mats = new Set();
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.renderOrder = o.userData.decal ? order + 0.1 : order; // decals draw just after the surface they sit on
    [].concat(o.material).forEach((m) => { m.transparent = true; m.userData.base = m.opacity; mats.add(m); });
  });
  phone.add(g);
  L[name] = { g, mats: Array.from(mats), zA, zE, cur: 1, flip: 0, pop: 0 };
}

const std = (p) => new THREE.MeshStandardMaterial(p);
const phys = (p) => new THREE.MeshPhysicalMaterial(p);

// glass (front)
layer('glass', 5, 0.049, 1.1, (g) => {
  g.add(slab(PW, PH, PR, 0.008, 0.002, phys({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3, depthWrite: false })));
});

// display
layer('display', 4, 0.04, 0.74, (g) => {
  g.add(slab(0.925, 1.985, 0.125, 0.012, 0.003, std({ color: 0x060607, roughness: 0.25, metalness: 0.6 })));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.905, 1.965), new THREE.MeshBasicMaterial({ map: screenT.tex, toneMapped: false, transparent: true }));
  screen.position.z = 0.0066;
  g.add(screen);
});

// frame (mid-chassis)
layer('frame', 3, 0.0, 0.3, (g) => {
  g.add(ring(PW, PH, PR, 0.04, 0.09, 0.006, std({ color: 0x2a2b2f, metalness: 1, roughness: 0.32 })));
  const orange = std({ color: 0xe8541f, metalness: 0.8, roughness: 0.35 });
  const power = slab(0.02, 0.26, 0.008, 0.05, 0.003, orange); power.position.set(PW / 2, 0.35, 0);
  const volA = slab(0.02, 0.15, 0.008, 0.05, 0.003, orange); volA.position.set(-PW / 2, 0.52, 0);
  const volB = slab(0.02, 0.15, 0.008, 0.05, 0.003, orange); volB.position.set(-PW / 2, 0.26, 0);
  g.add(power, volA, volB);
});

// logic board
layer('board', 2, 0.006, -0.14, (g) => {
  const pcb = std({ color: 0x0f4f3a, roughness: 0.55, metalness: 0.15 });
  const black = std({ color: 0x0b0b0d, roughness: 0.35, metalness: 0.4 });
  const silver = std({ color: 0xc9ced6, metalness: 1, roughness: 0.28 });
  const gold = std({ color: 0xd8b04a, metalness: 1, roughness: 0.3 });
  const by = 0.45;
  const board = slab(0.82, 1.05, 0.06, 0.012, 0.002, pcb);
  board.position.y = by;
  g.add(board);
  g.add(box(0.34, 0.24, 0.022, silver, -0.17, by + 0.13, 0.017));
  g.add(box(0.22, 0.22, 0.02, black, 0.2, by + 0.19, 0.016));
  g.add(box(0.14, 0.1, 0.016, black, 0.24, by - 0.05, 0.014));
  g.add(box(0.1, 0.1, 0.014, black, -0.2, by - 0.15, 0.013));
  g.add(box(0.2, 0.05, 0.02, silver, -0.12, by - 0.38, 0.016));
  // surface-mount parts and edge pads, instanced (one draw call each)
  const rnd = mulberry32(3);
  const parts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.016, 0.01), gold, 34);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 34; i++) {
    m4.makeTranslation(-0.36 + rnd() * 0.72, by - 0.46 + rnd() * 0.88, 0.011);
    parts.setMatrixAt(i, m4);
  }
  g.add(parts);
  const pads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.05, 0.006), gold, 10);
  for (let i = 0; i < 10; i++) { m4.makeTranslation(-0.2 + i * 0.044, by - 0.5, 0.009); pads.setMatrixAt(i, m4); }
  g.add(pads);
});

// battery
layer('battery', 1, -0.02, -0.5, (g) => {
  const body = slab(0.66, 0.8, 0.035, 0.032, 0.004, std({ color: 0xbfc6cf, metalness: 0.85, roughness: 0.35 }));
  body.position.y = -0.57;
  g.add(body);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.76), std({ map: batteryT.tex, roughness: 0.55, metalness: 0 }));
  label.position.set(0, -0.57, 0.0166);
  g.add(label);
  g.add(box(0.16, 0.07, 0.012, std({ color: 0x1b1c20, roughness: 0.5, metalness: 0.3 }), 0, -0.135, -0.004));
  g.add(box(0.1, 0.02, 0.014, std({ color: 0xd8b04a, metalness: 1, roughness: 0.3 }), 0, -0.1, -0.004));
});

// back glass (outside faces -z; it flips around in its chapter)
layer('back', 0, -0.049, -0.98, (g) => {
  const backMat = phys({ color: 0xd8441f, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 });
  g.add(slab(PW, PH, PR, 0.008, 0.002, backMat));
  const island = std({ color: 0x15161a, metalness: 0.5, roughness: 0.3 });
  const isl = slab(0.4, 0.4, 0.1, 0.014, 0.003, island);
  isl.position.set(-0.21, 0.78, -0.011);
  g.add(isl);
  const lensGlass = phys({ color: 0x06080d, metalness: 0.9, roughness: 0.08, clearcoat: 1 });
  const lensRing = std({ color: 0xcfd3da, metalness: 1, roughness: 0.25 });
  [[-0.285, 0.855], [-0.285, 0.705], [-0.125, 0.78]].forEach((p) => {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.02, lite ? 20 : 36), lensGlass);
    lens.rotation.x = Math.PI / 2; lens.position.set(p[0], p[1], -0.026);
    const rg = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.009, 10, lite ? 24 : 40), lensRing);
    rg.position.set(p[0], p[1], -0.034);
    g.add(lens, rg);
  });
  const logoMesh = new THREE.Mesh(new THREE.CircleGeometry(0.15, 48), std({ map: logoT.tex, roughness: 0.4, metalness: 0.1 }));
  logoMesh.rotation.y = Math.PI; logoMesh.position.set(0, 0.0, -0.0052);
  logoMesh.userData.decal = true;
  g.add(logoMesh);
  const word = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.1), new THREE.MeshBasicMaterial({ map: wordT.tex, transparent: true, alphaTest: 0.04, depthWrite: false, toneMapped: false }));
  word.rotation.y = Math.PI; word.position.set(0, -0.2, -0.0052);
  word.userData.decal = true;
  g.add(word);
});

// shattered-glass overlay: only shown in the "Screen" chapter
const crackMat = new THREE.MeshBasicMaterial({ map: crackT.tex, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
const crack = new THREE.Mesh(new THREE.PlaneGeometry(0.905, 1.965), crackMat);
crack.position.z = 0.0042;
crack.renderOrder = 6;
L.glass.g.add(crack);

/* ---------- chapters (what is highlighted while pinned) ---------- */
const CHAPTERS = [
  { layers: ['glass', 'display'], crack: true },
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
if (!coarse) {
  addEventListener('pointermove', (e) => { mx = (e.clientX / innerWidth) * 2 - 1; my = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
}

/* ---------- per-frame update ---------- */
let curW = 0, curH = 0;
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

const stageProgressEl = stageEl;
function update(ts, dt) {
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (cw !== curW || ch !== curH) resize(cw, ch);
  const t = ts * 0.001;

  const hs = heroSlot.getBoundingClientRect();
  const ss = stageSlot.getBoundingClientRect();
  const sr = stageEl.getBoundingClientRect();
  const visible = sr.bottom > -ch * 0.3;

  const enter = clamp(1 - sr.top / ch);
  const w = smooth(0.1, 0.92, enter);
  const p = clamp(-sr.top / Math.max(1, sr.height - ch));
  const sp = easeInOut(smooth(0, CH_START, p));
  const dimK = smooth(0.17, 0.26, p);
  const chProg = clamp((p - CH_START) / (1 - CH_START));
  const idx = p < 0.08 ? -1 : clamp(Math.floor((p - CH_START) / CH_LEN), 0, CHAPTERS.length - 1);
  setActive(idx);
  stageProgressEl.style.setProperty('--p', p.toFixed(4));

  // position / scale follow the DOM slots
  const A = slotTarget(hs, 1.25, 2.15, cw, ch);
  const narrow = ss.width / Math.max(1, ss.height) < 0.9; // phones in portrait: the stack is wider than the slot
  const B = narrow ? slotTarget(ss, 2.75, 2.7, cw, ch) : slotTarget(ss, 2.85, 2.55, cw, ch);
  const bob = Math.sin(t * 1.1) * 0.025 * (1 - w * 0.6);
  rig.position.set(lerp(A.x, B.x, w), lerp(A.y, B.y, w) + bob, 0);
  rig.scale.setScalar(lerp(A.s, B.s, w));

  // orientation: idle sway + mouse, then a fixed three-quarter view for the explosion
  mxs += (mx - mxs) * 0.06; mys += (my - mys) * 0.06;
  const pose = Math.max(w, sp);
  const sway = Math.sin(t * 0.7) * (coarse ? 0.12 : 0.05);
  rig.rotation.y = lerp(-0.5, -0.92 + 0.32 * chProg, pose) + mxs * 0.32 * (1 - 0.5 * sp) + sway;
  rig.rotation.x = lerp(0.08, 0.2, pose) - mys * 0.18;
  rig.rotation.z = lerp(-0.05, 0.02, sp);

  // layers
  const ch0 = idx >= 0 && dimK > 0 ? CHAPTERS[idx] : null;
  const k1 = Math.min(1, dt * 0.012), k2 = Math.min(1, dt * 0.009);
  for (const name in L) {
    const l = L[name];
    const isAct = !!ch0 && ch0.layers.indexOf(name) !== -1;
    const targetOp = ch0 && !isAct ? lerp(1, 0.16, dimK) : 1;
    l.cur += (targetOp - l.cur) * k1;
    l.pop += ((isAct ? 0.16 * dimK : 0) - l.pop) * k2;
    l.flip += ((isAct && ch0.flip ? Math.PI : 0) - l.flip) * Math.min(1, dt * 0.007);
    l.g.position.z = lerp(l.zA, l.zE, sp) + l.pop;
    l.g.rotation.y = l.flip;
    for (let i = 0; i < l.mats.length; i++) l.mats[i].opacity = l.mats[i].userData.base * l.cur;
  }
  crackMat.opacity += (((ch0 && ch0.crack) ? 0.95 : 0) - crackMat.opacity) * k1;
  return visible;
}

/* ---------- loop, perf guard, fallback ---------- */
let running = false, rafId = 0, last = 0, shown = false;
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
    if (avg > 48) { fail('slow (' + avg.toFixed(0) + ' ms/frame)'); return; }
    if (avg > 32 && dpr > 1) { dpr = 1; curW = 0; }
  }
}
function loop(ts) {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  const dt = last ? Math.min(ts - last, 100) : 16;
  last = ts;
  const vis = update(ts, dt);
  renderer.render(scene, camera);
  if (!shown) { shown = true; requestAnimationFrame(() => root.classList.add('is-3d')); }
  if (!vis) { stop(); return; }
  perfTick(dt);
}
function start() { if (running) return; running = true; last = 0; rafId = requestAnimationFrame(loop); }
function stop() { running = false; cancelAnimationFrame(rafId); }

addEventListener('scroll', () => {
  if (!running && stageEl.getBoundingClientRect().bottom > -innerHeight * 0.3) start();
}, { passive: true });
addEventListener('resize', () => { curW = 0; if (!running) start(); });
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('context lost'); });

start();
export const ready = true;
