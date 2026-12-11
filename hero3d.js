/* ============================================================
   ZufiTech — 3D showroom (home page)
   A procedural smartphone (no model files) that:
   - follows the hero slot and the mouse,
   - then comes apart layer by layer while the "stage" section is pinned.
   Loaded lazily by app.js. If anything fails, it removes the 3D classes
   and the page falls back to the static photo + price list.
   Realism comes from materials and detail, not from model files:
   measured PBR values, roughness/bump maps, a dense PCB texture, etched
   chips, shield cans, screws, a flex cable, a coated camera lens, a glass
   glare layer and soft contact shadows between the layers.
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
const SEG = lite ? { curve: 8, bevel: 2 } : { curve: 20, bevel: 4 };
const PCB_PX = lite ? 768 : 1024;

/* ---------- renderer / scene / camera ---------- */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(dpr);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const FOV = 32;
const CAM_Z = 9;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
camera.position.set(0, 0, CAM_Z);

const key = new THREE.DirectionalLight(0xfff3e8, 1.25);
key.position.set(3, 4, 5);
scene.add(key);
const rim = new THREE.DirectionalLight(0xff9158, 1.5);
rim.position.set(-4, 1.5, -3);
scene.add(rim);
scene.add(new THREE.AmbientLight(0xffffff, 0.08));

/* ---------- canvas helpers ---------- */
const F_DISPLAY = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const F_BODY = '"Barlow",system-ui,Arial,sans-serif';
let logoImg = null;      // original brand logo (colour)
let logoWhite = null;    // brand mark as a white decal (alpha from darkness)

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
function makeCanvasTexture(w, h, draw, opts) {
  const o = opts || {};
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  if (o.data !== true) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = lite ? 2 : 8;
  const redraw = () => { draw(c.getContext('2d'), w, h); tex.needsUpdate = true; };
  redraw();
  return { tex, redraw, canvas: c };
}
// Maps geometry made by ExtrudeGeometry (uv = raw x,y in model units) onto a 0..1 texture.
function fitUV(tex, w, h) { tex.repeat.set(1 / w, 1 / h); tex.offset.set(0.5, 0.5); return tex; }

// Fine grain used to break up reflections on metal and glass (roughness multiplier)
function noiseTexture(size, seed, lo, hi, rep) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const rnd = mulberry32(seed);
  for (let i = 0; i < size * size; i++) {
    const v = lo + (hi - lo) * rnd(), k = i * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep * 2);
  t.anisotropy = 4;
  return t;
}
const metalNoise = noiseTexture(256, 5, 150, 255, 5);
const glassNoise = noiseTexture(256, 9, 200, 255, 3);

/* ---------- textures ---------- */
const SCREEN_W = 512, SCREEN_H = 1115;
function drawScreen(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save();
  rrCtx(g, 0, 0, W, H, 70); g.clip();
  // wallpaper: deep indigo to warm ember, soft light blooms, fine grain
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
  // status bar
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.textAlign = 'left';
  g.font = '600 22px ' + F_BODY; g.fillText('ZufiTech', 54, 78);
  for (let i = 0; i < 4; i++) g.fillRect(W - 176 + i * 9, 78 - (i + 1) * 5.5, 6, (i + 1) * 5.5);
  g.font = '700 17px ' + F_BODY; g.fillText('5G', W - 128, 78);
  rrCtx(g, W - 94, 58, 40, 20, 6); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.stroke();
  rrCtx(g, W - 91.5, 60.5, 28, 15, 3.5); g.fill();
  g.fillRect(W - 52, 64, 3, 8);
  g.fillStyle = '#000'; g.beginPath(); g.arc(W / 2, 62, 14, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1.5; g.beginPath(); g.arc(W / 2, 62, 14.8, 0, Math.PI * 2); g.stroke();
  // date + clock (light weight, like a real lock screen)
  const d = new Date();
  g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.86)'; g.font = '500 27px ' + F_BODY;
  g.fillText(d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), W / 2, 196);
  g.fillStyle = 'rgba(255,255,255,0.96)'; g.font = '300 206px ' + F_BODY;
  g.fillText('9:41', W / 2, 372);
  // notification stack
  rrCtx(g, 70, 770, W - 140, 70, 30); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill();
  rrCtx(g, 56, 686, W - 112, 118, 32); g.fillStyle = 'rgba(28,28,34,0.62)'; g.fill();
  g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,255,255,0.16)'; g.stroke();
  rrCtx(g, 78, 708, 56, 56, 14); g.fillStyle = '#e8541f'; g.fill();
  if (logoWhite) g.drawImage(logoWhite, 88, 718, 36, 36);
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '700 22px ' + F_BODY; g.fillText('ZufiTech', 150, 733);
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '500 18px ' + F_BODY; g.textAlign = 'right'; g.fillText('now', W - 78, 733); g.textAlign = 'left';
  g.fillStyle = 'rgba(255,255,255,0.84)'; g.font = '500 21px ' + F_BODY; g.fillText('Your phone is ready to collect.', 150, 766);
  // lock-screen shortcuts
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

function drawCracks(g, W, H) {
  g.clearRect(0, 0, W, H);
  const rnd = mulberry32(7);
  const cx = 336, cy = 430;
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
      if (rnd() > 0.7) { // forks
        const b = [[x, y]]; let bx = x, by = y, ba = ang + (rnd() > 0.5 ? 0.7 : -0.7);
        for (let k = 0; k < 3 + Math.floor(rnd() * 3); k++) { ba += (rnd() - 0.5) * 0.5; bx += Math.cos(ba) * (20 + rnd() * 30); by += Math.sin(ba) * (20 + rnd() * 30); b.push([bx, by]); }
        lines.push({ p: b, w: 0.8 });
      }
    }
    lines.push({ p: pts, w: 1.5 });
  }
  [40, 92, 160, 250].forEach((r) => { // partial rings between the rays
    const a0 = rnd() * 6.28, span = 1.6 + rnd() * 3.2, pts = [];
    for (let s = 0; s <= 16; s++) { const a = a0 + (s / 16) * span, rr = r * (0.9 + rnd() * 0.2); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    lines.push({ p: pts, w: 0.9 });
  });
  g.save(); rrCtx(g, 0, 0, W, H, 70); g.clip();
  // crushed impact zone
  const ig = g.createRadialGradient(cx, cy, 2, cx, cy, 34);
  ig.addColorStop(0, 'rgba(255,255,255,0.55)'); ig.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = ig; g.beginPath(); g.arc(cx, cy, 34, 0, Math.PI * 2); g.fill();
  lines.forEach((l) => stroke(l.p.map((q) => [q[0] + 1.4, q[1] + 1.6]), l.w, 'rgba(0,0,0,0.55)')); // dark side of each fracture
  lines.forEach((l) => stroke(l.p, l.w, 'rgba(235,240,255,0.82)'));                                  // light edge
  g.restore();
}

function drawGlare(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.save(); rrCtx(g, 0, 0, W, H, 40); g.clip();
  const lg = g.createLinearGradient(0, 0, W * 1.1, H * 0.75);
  lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.2, 'rgba(255,255,255,0)');
  lg.addColorStop(0.29, 'rgba(255,255,255,0.20)'); lg.addColorStop(0.4, 'rgba(255,255,255,0.025)');
  lg.addColorStop(0.62, 'rgba(255,255,255,0)'); lg.addColorStop(0.7, 'rgba(255,255,255,0.07)'); lg.addColorStop(0.8, 'rgba(255,255,255,0)');
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  g.restore();
}

function drawShadow(g, W, H) {
  const gr = g.createRadialGradient(W / 2, H / 2, 4, W / 2, H / 2, W / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.7)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.clearRect(0, 0, W, H); g.fillStyle = gr; g.fillRect(0, 0, W, H);
}

/* --- circuit board: component layout shared by the texture and the 3D parts --- */
const BW = 0.82, BH = 1.05; // board size
const COMPS = [ // board-local coordinates (centre = 0,0)
  { x: -0.17, y: 0.18, w: 0.34, h: 0.26, d: 0.022, kind: 'shield' },
  { x: 0.19, y: 0.22, w: 0.21, h: 0.21, d: 0.018, kind: 'chip', label: ['ZT-S8920', 'A4  P2', '2439 KR'] },
  { x: 0.2, y: 0.0, w: 0.15, h: 0.11, d: 0.014, kind: 'chip', label: ['LPDDR5X', '12GB', '2438'] },
  { x: -0.17, y: -0.1, w: 0.22, h: 0.17, d: 0.02, kind: 'shield' },
  { x: 0.03, y: -0.17, w: 0.11, h: 0.11, d: 0.012, kind: 'chip', label: ['PMIC', 'B3', '2437'] },
  { x: -0.27, y: -0.36, w: 0.14, h: 0.08, d: 0.018, kind: 'shield' },
  { x: 0.2, y: -0.3, w: 0.08, h: 0.08, d: 0.01, kind: 'chip', label: ['AUD', '2439', ''] },
  { x: 0.0, y: 0.47, w: 0.3, h: 0.04, d: 0.012, kind: 'conn' },
  { x: 0.3, y: -0.45, w: 0.12, h: 0.04, d: 0.012, kind: 'conn' },
  { x: -0.3, y: 0.47, w: 0.08, h: 0.03, d: 0.01, kind: 'conn' },
];
const SCREWS = [[-0.37, 0.48], [0.37, 0.48], [-0.37, -0.47], [0.37, -0.47], [-0.3, 0.02], [0.36, 0.01]];
const insideAny = (x, y, m) => COMPS.some((c) => Math.abs(x - c.x) < c.w / 2 + m && Math.abs(y - c.y) < c.h / 2 + m);

function drawPCB(g, W, H) {
  const rnd = mulberry32(21);
  const px = (x) => ((x + BW / 2) / BW) * W, py = (y) => ((BH / 2 - y) / BH) * H, sx = W / BW;
  g.fillStyle = '#0a2622'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 300; i++) { // solder-mask mottling
    g.fillStyle = rnd() > 0.5 ? 'rgba(24,82,66,' + (0.05 + rnd() * 0.06) + ')' : 'rgba(4,16,14,' + (0.06 + rnd() * 0.07) + ')';
    g.fillRect(rnd() * W, rnd() * H, 50 + rnd() * 240, 40 + rnd() * 170);
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < 170; i++) { // routed traces with 45-degree jogs
    let x = rnd() * W, y = rnd() * H; g.beginPath(); g.moveTo(x, y);
    const horiz = rnd() > 0.5, segs = 2 + Math.floor(rnd() * 3);
    for (let s = 0; s < segs; s++) {
      const len = 40 + rnd() * 170, dir = rnd() > 0.5 ? 1 : -1;
      if (horiz) x += dir * len; else y += dir * len; g.lineTo(x, y);
      const j = 12 + rnd() * 16; x += j * dir; y += j * (rnd() > 0.5 ? 1 : -1); g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(184,148,76,' + (0.16 + rnd() * 0.22) + ')'; g.lineWidth = 1.6 + rnd() * 2.2; g.stroke();
  }
  for (let b = 0; b < 12; b++) { // parallel buses
    const x0 = rnd() * W * 0.8, y0 = rnd() * H * 0.9, n = 6 + Math.floor(rnd() * 9), len = 150 + rnd() * 280, horiz = rnd() > 0.5;
    for (let k = 0; k < n; k++) {
      g.beginPath();
      if (horiz) { g.moveTo(x0, y0 + k * 6.5); g.lineTo(x0 + len, y0 + k * 6.5); } else { g.moveTo(x0 + k * 6.5, y0); g.lineTo(x0 + k * 6.5, y0 + len); }
      g.strokeStyle = 'rgba(196,156,82,0.32)'; g.lineWidth = 2; g.stroke();
    }
  }
  COMPS.forEach((c) => { // footprints under the parts
    const x0 = px(c.x - c.w / 2), y0 = py(c.y + c.h / 2), w = c.w * sx, h = c.h * sx;
    g.strokeStyle = 'rgba(235,240,235,0.34)'; g.lineWidth = 1.4; g.strokeRect(x0 - 5, y0 - 5, w + 10, h + 10);
    if (c.kind === 'chip') {
      g.fillStyle = 'rgba(200,162,86,0.5)';
      for (let i = 0; i < w / 9; i++) for (let j = 0; j < h / 9; j++) g.fillRect(x0 + 6 + i * 9, y0 + 6 + j * 9, 4, 4);
    } else if (c.kind === 'conn') {
      g.fillStyle = 'rgba(205,165,88,0.55)';
      for (let i = 0; i < w / 8; i++) { g.fillRect(x0 + 4 + i * 8, y0 - 14, 3.5, 10); g.fillRect(x0 + 4 + i * 8, y0 + h + 4, 3.5, 10); }
    }
  });
  for (let i = 0; i < 280; i++) { // vias
    const x = rnd() * W, y = rnd() * H, r = 3.5 + rnd() * 2.5;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = 'rgba(190,152,80,0.6)'; g.fill();
    g.beginPath(); g.arc(x, y, r * 0.42, 0, Math.PI * 2); g.fillStyle = '#04100e'; g.fill();
  }
  SCREWS.forEach((s) => { // screw pads
    g.beginPath(); g.arc(px(s[0]), py(s[1]), 0.026 * sx, 0, Math.PI * 2); g.strokeStyle = 'rgba(205,168,92,0.55)'; g.lineWidth = 3; g.stroke();
  });
  g.fillStyle = 'rgba(236,240,236,0.5)'; g.font = '600 15px monospace';
  for (let i = 0; i < 46; i++) g.fillText(['C', 'R', 'L', 'TP', 'U', 'FB'][Math.floor(rnd() * 6)] + Math.floor(100 + rnd() * 900), rnd() * (W - 60), 20 + rnd() * (H - 30));
  for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(rnd() * W, rnd() * H, 5, 0, Math.PI * 2); g.fillStyle = 'rgba(214,176,92,0.6)'; g.fill(); } // test points
}

function drawChip(label) {
  return (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#16171b'); gr.addColorStop(1, '#0a0b0d');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 3; g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = 'rgba(214,220,228,0.55)'; g.font = '600 ' + Math.round(W * 0.11) + 'px monospace'; g.textAlign = 'left';
    label.forEach((t, i) => g.fillText(t, W * 0.12, H * (0.34 + i * 0.17)));
    g.beginPath(); g.arc(W * 0.86, H * 0.84, W * 0.03, 0, Math.PI * 2); g.fillStyle = 'rgba(214,220,228,0.55)'; g.fill();
  };
}

function drawShield(g, W, H) {
  const gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, '#aeb3bb'); gr.addColorStop(0.5, '#d3d7dd'); gr.addColorStop(1, '#9ea3ab');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const rnd = mulberry32(17);
  for (let y = 0; y < H; y += 2) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,' + rnd() * 0.12 + ')' : 'rgba(0,0,0,' + rnd() * 0.1 + ')'; g.fillRect(0, y, W, 2); }
  g.strokeStyle = 'rgba(60,64,72,0.55)'; g.lineWidth = 3; g.strokeRect(5, 5, W - 10, H - 10);
  g.fillStyle = 'rgba(40,44,52,0.55)';
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(W * (0.18 + i * 0.13), H * (0.25 + j * 0.17), 2.6, 0, Math.PI * 2); g.fill(); }
}

function drawBatteryLabel(g, W, H) {
  g.fillStyle = '#e6e9ec'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c0c5cb'; g.lineWidth = 3; g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = '#1b1d21'; g.textAlign = 'left';
  g.font = '700 30px ' + F_BODY; g.fillText('Li-ion Polymer Battery', 30, 58);
  g.font = '500 22px ' + F_BODY; g.fillStyle = '#3b3f46';
  g.fillText('Rechargeable  |  3.87 V  |  4500 mAh (17.4 Wh)', 30, 92);
  g.fillText('Charge limit 4.45 V', 30, 120);
  const rnd = mulberry32(11);
  let x = 30;
  while (x < W * 0.62) { const bw = 2 + Math.floor(rnd() * 5); g.fillStyle = '#1b1d21'; g.fillRect(x, 150, bw, 74); x += bw + 2 + Math.floor(rnd() * 4); }
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (rnd() > 0.48) { g.fillStyle = '#1b1d21'; g.fillRect(W - 128 + i * 9, 150 + j * 9, 8, 8); }
  g.fillStyle = '#5b606a'; g.font = '500 17px ' + F_BODY;
  ['Do not puncture, crush, short-circuit or heat above 60 C.', 'Dispose of at an authorised recycling point.', 'Replacement part for smartphone repair.'].forEach((t, i) => g.fillText(t, 30, 262 + i * 24));
  g.strokeStyle = '#3b3f46'; g.lineWidth = 2.5; // recycling / crossed-bin marks
  g.strokeRect(W - 150, 268, 26, 30); g.beginPath(); g.moveTo(W - 156, 264); g.lineTo(W - 118, 302); g.moveTo(W - 118, 264); g.lineTo(W - 156, 302); g.stroke();
  g.fillStyle = '#1b1d21'; g.font = '600 16px monospace'; g.fillText('S/N 2439-8820-5517', W - 230, H - 24);
}

function drawBackGlass(g, W, H) {
  const gr = g.createLinearGradient(0, 0, W * 0.25, H);
  gr.addColorStop(0, '#d2501f'); gr.addColorStop(0.55, '#bd4116'); gr.addColorStop(1, '#a3330f');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const rnd = mulberry32(41);
  for (let i = 0; i < 5200; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,200,150,' + rnd() * 0.05 + ')' : 'rgba(60,10,0,' + rnd() * 0.06 + ')'; g.fillRect(rnd() * W, rnd() * H, 1.6, 1.6); } // frosted-glass speckle
}

function drawLogoDecal(g, W, H) {
  g.clearRect(0, 0, W, H);
  if (logoWhite) { g.globalAlpha = 0.9; g.drawImage(logoWhite, 0, 0, W, H); g.globalAlpha = 1; }
}
function drawWordDecal(g, W, H) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.textAlign = 'center';
  g.font = '700 ' + Math.floor(H * 0.74) + 'px ' + F_DISPLAY;
  g.fillText('ZufiTech', W / 2, H * 0.78);
}

const screenT = makeCanvasTexture(SCREEN_W, SCREEN_H, drawScreen);
const crackT = makeCanvasTexture(SCREEN_W, SCREEN_H, drawCracks);
const glareT = makeCanvasTexture(256, 512, drawGlare);
const shadowT = makeCanvasTexture(128, 128, drawShadow);
const pcbT = fitUV(makeCanvasTexture(PCB_PX, Math.round(PCB_PX * BH / BW), drawPCB).tex, BW, BH);
const shieldT = makeCanvasTexture(256, 180, drawShield);
const batteryT = makeCanvasTexture(640, 400, drawBatteryLabel);
const backT = fitUV(makeCanvasTexture(512, 1050, drawBackGlass).tex, 1, 2.05);
const logoT = makeCanvasTexture(256, 256, drawLogoDecal);
const wordT = makeCanvasTexture(512, 112, drawWordDecal);
const chipTs = COMPS.filter((c) => c.kind === 'chip').map((c) => makeCanvasTexture(128, 128, drawChip(c.label)).tex);

const logo = new Image();
logo.onload = () => {
  logoImg = logo;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.drawImage(logo, 0, 0, 256, 256);
  try { // turn the colour logo into a white mark: alpha comes from how dark each pixel is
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
    Promise.all([document.fonts.load('300 100px "Barlow"'), document.fonts.load('600 30px "Barlow"'), document.fonts.load('700 100px "Barlow Condensed"')]),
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
function cyl(r, h, material, x, y, z, seg) { // cylinder whose axis points along z
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || (lite ? 18 : 36)), material);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z);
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
  const mats = new Set(), shadows = [];
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.renderOrder = o.userData.shadow ? order - 0.5 : (o.userData.decal ? order + 0.1 : order);
    [].concat(o.material).forEach((m) => {
      m.transparent = true; m.userData.base = m.opacity;
      if (o.userData.shadow) shadows.push(m); else mats.add(m);
    });
  });
  phone.add(g);
  L[name] = { g, mats: Array.from(mats), shadows, zA, zE, cur: 1, flip: 0, pop: 0 };
}
// soft contact shadow placed just behind a layer; it fades in as the layers separate
function shade(g, w, h, z, op) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.2, h * 1.12), new THREE.MeshBasicMaterial({ map: shadowT.tex, transparent: true, depthWrite: false, opacity: op, toneMapped: false }));
  m.position.z = z; m.userData.shadow = true; g.add(m);
}

const std = (p) => new THREE.MeshStandardMaterial(Object.assign({ envMapIntensity: 0.9 }, p));
const phys = (p) => new THREE.MeshPhysicalMaterial(Object.assign({ envMapIntensity: 0.9 }, p));

// 1) cover glass: nearly clear, with a bright edge, a soft glare sheen and a fracture overlay for the "Screen" chapter
layer('glass', 5, 0.049, 1.1, (g) => {
  g.add(slab(PW, PH, PR, 0.008, 0.002, phys({ color: 0xe9f0ff, roughness: 1, roughnessMap: glassNoise, metalness: 0, opacity: 0.09, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4, depthWrite: false })));
  g.add(ring(PW, PH, PR, 0.012, 0.009, 0.002, phys({ color: 0xffffff, roughness: 0.1, metalness: 0.1, opacity: 0.4, clearcoat: 1, envMapIntensity: 1.7, depthWrite: false })));
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(0.97, 2.0), new THREE.MeshBasicMaterial({ map: glareT.tex, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glare.position.z = 0.0052; glare.userData.decal = true; g.add(glare);
  shade(g, PW, PH, -0.01, 0.3);
});

// 2) display panel with the lock screen
layer('display', 4, 0.04, 0.74, (g) => {
  g.add(slab(0.925, 1.985, 0.125, 0.012, 0.003, phys({ color: 0x050506, roughness: 0.2, metalness: 0.5, clearcoat: 0.6 })));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.905, 1.965), new THREE.MeshBasicMaterial({ map: screenT.tex, toneMapped: false, transparent: true }));
  screen.position.z = 0.0066;
  g.add(screen);
  shade(g, 0.93, 1.99, -0.012, 0.5);
});

// 3) mid-frame: brushed graphite metal, antenna breaks, buttons, SIM tray slit, inner ledge
layer('frame', 3, 0.0, 0.3, (g) => {
  const metal = phys({ color: 0x3d3e43, metalness: 1, roughness: 0.62, roughnessMap: metalNoise, clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 1.15 });
  g.add(ring(PW, PH, PR, 0.04, 0.09, 0.006, metal));
  const ledge = ring(PW - 0.07, PH - 0.07, PR - 0.03, 0.014, 0.012, 0.002, std({ color: 0x1b1c1f, metalness: 0.9, roughness: 0.6, roughnessMap: metalNoise }));
  ledge.position.z = -0.026; g.add(ledge);
  const gap = std({ color: 0x050506, roughness: 0.6, metalness: 0.2 });
  [[-0.3, 1], [0.3, 1], [-0.3, -1], [0.3, -1]].forEach((p) => g.add(box(0.012, 0.042, 0.093, gap, p[0], p[1] * (PH / 2 - 0.02), 0)));
  const btn = phys({ color: 0x4b4c52, metalness: 1, roughness: 0.5, roughnessMap: metalNoise, clearcoat: 0.2, envMapIntensity: 1.2 });
  const power = slab(0.02, 0.26, 0.008, 0.05, 0.003, btn); power.position.set(PW / 2, 0.35, 0);
  const volA = slab(0.02, 0.15, 0.008, 0.05, 0.003, btn); volA.position.set(-PW / 2, 0.52, 0);
  const volB = slab(0.02, 0.15, 0.008, 0.05, 0.003, btn); volB.position.set(-PW / 2, 0.26, 0);
  g.add(power, volA, volB);
  g.add(box(0.004, 0.17, 0.014, gap, PW / 2 - 0.0005, -0.35, 0));
  shade(g, PW, PH, -0.05, 0.4);
});

// 4) logic board: dense PCB texture, shield cans, etched chips, passives, connectors, screws, flex cable, charging board
layer('board', 2, 0.006, -0.14, (g) => {
  const by = 0.45, top = 0.006;
  const pcb = slab(BW, BH, 0.06, 0.012, 0.002, std({ map: pcbT, bumpMap: pcbT, bumpScale: 0.5, roughness: 0.5, metalness: 0.1, color: 0xffffff }));
  pcb.position.y = by; g.add(pcb);
  const black = std({ color: 0x0c0c0e, roughness: 0.4, metalness: 0.3 });
  const shieldTop = phys({ map: shieldT.tex, color: 0xb4b8c0, metalness: 1, roughness: 0.62, roughnessMap: metalNoise, clearcoat: 0.1, envMapIntensity: 0.8 });
  const shieldSide = phys({ color: 0x8e939b, metalness: 1, roughness: 0.5, roughnessMap: metalNoise });
  const connBody = std({ color: 0x24262a, roughness: 0.55, metalness: 0.3 });
  const gold = std({ color: 0xd6ae48, metalness: 1, roughness: 0.28 });
  let chipI = 0;
  COMPS.forEach((c) => {
    const cx = c.x, cy = by + c.y;
    if (c.kind === 'shield') {
      g.add(box(c.w, c.h, c.d, shieldSide, cx, cy, top + c.d / 2));
      const lid = new THREE.Mesh(new THREE.PlaneGeometry(c.w * 0.96, c.h * 0.94), shieldTop); lid.position.set(cx, cy, top + c.d + 0.0004); g.add(lid);
    } else if (c.kind === 'chip') {
      g.add(box(c.w, c.h, c.d, black, cx, cy, top + c.d / 2));
      const lid = new THREE.Mesh(new THREE.PlaneGeometry(c.w * 0.94, c.h * 0.94), std({ map: chipTs[chipI++], roughness: 0.4, metalness: 0.2 }));
      lid.position.set(cx, cy, top + c.d + 0.0004); g.add(lid);
    } else {
      g.add(box(c.w, c.h, c.d, connBody, cx, cy, top + c.d / 2));
      const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.01, 0.004), gold, Math.floor(c.w / 0.012));
      const m = new THREE.Matrix4();
      for (let i = 0; i < pins.count; i++) { m.makeTranslation(cx - c.w / 2 + 0.008 + i * 0.012, cy, top + c.d + 0.002); pins.setMatrixAt(i, m); }
      g.add(pins);
    }
  });
  // passives (MLCC capacitors) clustered around the chips
  const mlcc = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.011, 0.008), std({ color: 0x8f7d5c, roughness: 0.5, metalness: 0.35 }), 96);
  const rnd = mulberry32(3), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zAxis = new THREE.Vector3(0, 0, 1);
  const clusters = [[0.19, 0.22, 0.36, 0.36], [0.2, 0, 0.3, 0.24], [0.03, -0.17, 0.22, 0.22], [-0.05, 0.4, 0.52, 0.12], [0.0, -0.42, 0.62, 0.1], [-0.32, 0.0, 0.14, 0.3]];
  let n = 0, guard = 0;
  while (n < 96 && guard++ < 4000) {
    const cl = clusters[Math.floor(rnd() * clusters.length)];
    const x = cl[0] + (rnd() - 0.5) * cl[2], y = cl[1] + (rnd() - 0.5) * cl[3];
    if (Math.abs(x) > BW / 2 - 0.03 || Math.abs(y) > BH / 2 - 0.03 || insideAny(x, y, 0.014)) continue;
    q.setFromAxisAngle(zAxis, rnd() > 0.5 ? Math.PI / 2 : 0);
    m4.compose(new THREE.Vector3(x, by + y, top + 0.004), q, one); mlcc.setMatrixAt(n++, m4);
  }
  mlcc.count = n; g.add(mlcc);
  // screws with cross recess
  const screws = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.016, 0.016, 0.009, 14), phys({ color: 0xb9bdc5, metalness: 1, roughness: 0.35 }), SCREWS.length);
  const slots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.004, 0.003), std({ color: 0x25272b, roughness: 0.6 }), SCREWS.length * 2);
  const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  SCREWS.forEach((s, i) => {
    m4.compose(new THREE.Vector3(s[0], by + s[1], top + 0.0045), qx, one); screws.setMatrixAt(i, m4);
    [0, Math.PI / 2].forEach((a, k) => { q.setFromAxisAngle(zAxis, a); m4.compose(new THREE.Vector3(s[0], by + s[1], top + 0.0102), q, one); slots.setMatrixAt(i * 2 + k, m4); });
  });
  g.add(screws, slots);
  // flex cable running down beside the battery to the charging board
  const flex = box(0.034, 0.79, 0.0016, std({ color: 0xa8742a, roughness: 0.6, metalness: 0.15 }), -0.425, -0.47, top - 0.003);
  g.add(flex);
  // charging / audio sub-board at the bottom
  const sub = slab(0.66, 0.12, 0.025, 0.01, 0.002, std({ color: 0x0c2a25, roughness: 0.5, metalness: 0.1 }));
  sub.position.set(0, -0.915, 0); g.add(sub);
  g.add(box(0.1, 0.034, 0.02, phys({ color: 0xc4c8cf, metalness: 1, roughness: 0.3 }), 0.0, -0.93, 0.015));
  g.add(box(0.07, 0.016, 0.012, black, 0.0, -0.93, 0.02));
  g.add(box(0.17, 0.08, 0.014, black, -0.22, -0.915, 0.012));
  g.add(box(0.05, 0.04, 0.01, black, 0.2, -0.9, 0.01));
  g.add(box(0.05, 0.04, 0.01, black, 0.28, -0.93, 0.01));
  shade(g, BW, BH, -0.012, 0.5);
});

// 5) battery: foil pouch, sealed edge, normal-sized label, adhesive pull tabs
layer('battery', 1, -0.02, -0.5, (g) => {
  const foil = phys({ color: 0xaeb4bd, metalness: 0.85, roughness: 0.55, roughnessMap: metalNoise, clearcoat: 0.2, envMapIntensity: 1.0 });
  const body = slab(0.66, 0.7, 0.03, 0.036, 0.006, foil); body.position.y = -0.5; g.add(body);
  g.add(box(0.62, 0.03, 0.003, std({ color: 0x8c929b, metalness: 0.8, roughness: 0.6 }), 0, -0.175, 0.0195));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.31), std({ map: batteryT.tex, roughness: 0.6, metalness: 0 }));
  label.position.set(0, -0.5, 0.0188); g.add(label);
  const tab = std({ color: 0xe9ebee, roughness: 0.7, metalness: 0 });
  g.add(box(0.05, 0.17, 0.0016, tab, -0.14, -0.755, 0.0188), box(0.05, 0.17, 0.0016, tab, 0.14, -0.755, 0.0188));
  g.add(box(0.16, 0.07, 0.012, std({ color: 0x1b1c20, roughness: 0.5, metalness: 0.3 }), 0, -0.135, -0.004));
  g.add(box(0.1, 0.02, 0.014, std({ color: 0xd6ae48, metalness: 1, roughness: 0.3 }), 0, -0.1, -0.004));
  shade(g, 0.66, 0.7, -0.015, 0.5);
});

// 6) back glass: frosted copper-orange glass, camera island with coated lenses, printed brand mark (outside faces -z; flips in its chapter)
layer('back', 0, -0.049, -0.98, (g) => {
  g.add(slab(PW, PH, PR, 0.008, 0.002, phys({ map: backT, color: 0xffffff, metalness: 0.3, roughness: 1, roughnessMap: glassNoise, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.15 })));
  const metal = phys({ color: 0xc9ccd2, metalness: 1, roughness: 0.28, clearcoat: 0.3, envMapIntensity: 1.3 });
  const isl = slab(0.4, 0.4, 0.1, 0.014, 0.003, phys({ color: 0x0d0e12, roughness: 0.12, metalness: 0.3, clearcoat: 1, envMapIntensity: 1.3 }));
  isl.position.set(-0.21, 0.78, -0.011); g.add(isl);
  const islRim = ring(0.4, 0.4, 0.1, 0.012, 0.016, 0.003, metal); islRim.position.set(-0.21, 0.78, -0.0115); g.add(islRim);
  const coat = phys({ color: 0x070b16, metalness: 0.2, roughness: 0.04, clearcoat: 1, iridescence: 0.9, iridescenceIOR: 1.45, envMapIntensity: 1.6 });
  const dark = std({ color: 0x020203, roughness: 0.2, metalness: 0.4 });
  [[-0.285, 0.855], [-0.285, 0.705], [-0.125, 0.78]].forEach((p) => {
    g.add(cyl(0.074, 0.012, metal, p[0], p[1], -0.024));
    const tor = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.006, 10, lite ? 24 : 48), metal); tor.position.set(p[0], p[1], -0.031); g.add(tor);
    g.add(cyl(0.056, 0.009, dark, p[0], p[1], -0.0305));
    g.add(cyl(0.05, 0.004, coat, p[0], p[1], -0.0345));
    g.add(cyl(0.022, 0.003, dark, p[0], p[1], -0.0375));
  });
  g.add(cyl(0.016, 0.006, std({ color: 0xf2e9c8, roughness: 0.3, metalness: 0.1, emissive: 0x403a20 }), -0.125, 0.9, -0.022));
  g.add(cyl(0.008, 0.004, dark, -0.06, 0.64, -0.021));
  const mark = new THREE.Mesh(new THREE.CircleGeometry(0.15, 48), std({ map: logoT.tex, transparent: true, roughness: 0.45, metalness: 0.2, depthWrite: false }));
  mark.rotation.y = Math.PI; mark.position.set(0, 0.0, -0.0052); mark.userData.decal = true; g.add(mark);
  const word = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.088), new THREE.MeshBasicMaterial({ map: wordT.tex, transparent: true, alphaTest: 0.04, depthWrite: false, toneMapped: false }));
  word.rotation.y = Math.PI; word.position.set(0, -0.2, -0.0052); word.userData.decal = true; g.add(word);
});

// fracture overlay: only shown in the "Screen" chapter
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
  stageEl.style.setProperty('--p', p.toFixed(4));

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
    for (let i = 0; i < l.shadows.length; i++) l.shadows[i].opacity = l.shadows[i].userData.base * l.cur * sp;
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
