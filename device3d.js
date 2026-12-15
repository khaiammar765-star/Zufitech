/* ============================================================
   ZufiTech — laptop + PC 3D sections (home page)
   Two licensed models (CC BY 4.0, credited in the footer):
   - assets/models/laptop: "Gaming Laptop" by Blue Lantern. The lid opens, the screen lights up
     with the ZufiTech screen, the keyboard lifts for the keyboard chapter.
   - assets/models/pc: "Dream Computer Setup" by Daniel Cardona. The glass comes off, then the
     graphics card, memory/storage, cooling and power supply each come out to the front.
   Brand marks on the models' textures were painted out when they were prepared for the site.
   Loaded by app.js after the phone showroom (hero3d.js) started, on phones too.
   Each section owns its canvas, loads its model when the visitor gets close, and only renders
   while something on it changes. If this file fails to load, app.js hides both sections
   (html.no-device3d); if one model fails, only its own section is hidden.
   ============================================================ */
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.js'; // the models are meshopt-compressed (gltfpack)
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
// same release as this file (app.js loads it as device3d.js?v=...), so the shared helpers are never an older copy
const { idleSlot, TEX_KEYS, nearestFirst, mergeByMaterial, makeGovernor } = await import('./zt3d-shared.js' + new URL(import.meta.url).search);

const root = document.documentElement;
const FORCE = /[?&]3d=force/.test(location.search);
const GOV_TEST = /[?&]gov\b/.test(location.search); // testing aid: keep the frame-rate control on with 3d=force
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (dt, tau) => 1 - Math.exp(-dt / (tau * 1000));

// Same rule as the phone: the 3D runs on every device that asked for it. We no longer skip low-memory
// phones — the governor drops the resolution to stay smooth, and only a device too slow even at the
// lowest resolution (the speed check in loop(), well under ~10 fps) falls back to the static section.
const sections = Array.from(document.querySelectorAll('[data-device3d]'));
if (!sections.length) throw new Error('no device sections');

/* ---------- shared bits ---------- */
let queue = Promise.resolve(); // models get ready one after the other, never two at once

// brand mark as a white decal (alpha from how dark each pixel is), same treatment as on the phone
let logoWhite = null;
const logoReady = [];
const logo = new Image();
logo.onload = () => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.drawImage(logo, 0, 0, 256, 256);
  try {
    const d = g.getImageData(0, 0, 256, 256), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const lum = a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11;
      const al = clamp((235 - lum) / 110) * (a[i + 3] / 255);
      a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = Math.round(al * 255);
    }
    g.putImageData(d, 0, 0); logoWhite = c;
  } catch (e) { logoWhite = null; }
  logoReady.forEach((f) => f());
};
logo.src = 'assets/logo.png';
const F_DISPLAY = '"Barlow Condensed","Barlow",system-ui,Arial,sans-serif';
const F_BODY = '"Barlow",system-ui,Arial,sans-serif';

function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Laptop desktop: same palette as the phone lock screen, ZufiTech mark in the middle.
function drawLaptopScreen(g, W, H) {
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0d1120'); bg.addColorStop(0.55, '#1a1220'); bg.addColorStop(1, '#2a1209');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  let rg = g.createRadialGradient(W * 0.2, H * 0.15, 10, W * 0.2, H * 0.15, W * 0.6);
  rg.addColorStop(0, 'rgba(70,90,170,0.30)'); rg.addColorStop(1, 'rgba(70,90,170,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  rg = g.createRadialGradient(W * 0.85, H * 0.9, 10, W * 0.85, H * 0.9, W * 0.7);
  rg.addColorStop(0, 'rgba(240,110,50,0.55)'); rg.addColorStop(0.5, 'rgba(200,60,40,0.18)'); rg.addColorStop(1, 'rgba(200,60,40,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  // mark + wordmark
  const cx = W / 2, cy = H * 0.44, s = H * 0.2;
  if (logoWhite) g.drawImage(logoWhite, cx - s / 2, cy - s * 0.75, s, s);
  g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '800 ' + Math.round(H * 0.11) + 'px ' + F_DISPLAY;
  g.fillText('ZufiTech', cx, cy + s * 0.62);
  g.fillStyle = 'rgba(255,255,255,0.62)'; g.font = '500 ' + Math.round(H * 0.04) + 'px ' + F_BODY;
  g.fillText('Repair  ·  Upgrade  ·  Nilai', cx, cy + s * 0.98);
  // a quiet status card, bottom right
  const cw = W * 0.27, chh = H * 0.15, x = W - cw - W * 0.035, y = H - chh - H * 0.06;
  rr(g, x, y, cw, chh, H * 0.025); g.fillStyle = 'rgba(20,20,26,0.66)'; g.fill();
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.14)'; g.stroke();
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '700 ' + Math.round(H * 0.036) + 'px ' + F_BODY;
  g.fillText('Diagnosis complete', x + cw * 0.08, y + chh * 0.42);
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = '500 ' + Math.round(H * 0.031) + 'px ' + F_BODY;
  g.fillText('Ready to collect', x + cw * 0.08, y + chh * 0.75);
  g.beginPath(); g.arc(x + cw * 0.86, y + chh * 0.5, H * 0.018, 0, Math.PI * 2); g.fillStyle = '#34c77b'; g.fill();
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const redraw = () => { draw(c.getContext('2d'), w, h); tex.needsUpdate = true; };
  redraw();
  return { tex, redraw };
}

/* ---------- per-model set-up ---------- */
// Each config has poses: [intro, ch0, ch1, ...] as {yaw, pitch}; setup(model) returns { jobs?, update(state) }.
// state: { intro (0..1 intro progress), act: per-chapter 0..1 "this part is out", idx, dt }
// update() returns true while a part is still moving, so the section knows it must keep drawing.
const MODELS = {
  laptop: {
    url: 'assets/models/laptop/model.gltf',
    chapters: 3,
    intro: 0.14,
    size: 3.3,
    turn: -Math.PI / 2, // the file's front is +X; turn it to face the camera
    poses: [
      { yaw: -0.55, pitch: 0.34 },  // closed, three-quarter view
      { yaw: -0.38, pitch: 0.16 },  // screen
      { yaw: -0.62, pitch: 0.3 },   // keyboard: low enough to see the gap under the lifted deck
      { yaw: 0.5, pitch: 0.2 },     // battery / upgrades: the other side, ports and vents
    ],
    frame: 0.95,
    setup(model) {
      const lid = model.getObjectByName('Cube001_1'); // "Cube.001_1" in the file; three.js drops the dot
      const kb = model.getObjectByName('Object_16');
      const screen = model.getObjectByName('Object_7');
      // lid hinge turns about its local Z: about -1.38 rad as authored (open), -PI lies flat (closed)
      const OPEN = lid ? lid.rotation.z + 0.08 : 0; // authored angle, opened a touch further back
      const CLOSED = -Math.PI + 0.035;
      let screenMat = null;
      if (screen) {
        // give the screen quad clean UVs (top of the panel = top of the image, as seen from the front)
        const p = screen.geometry.attributes.position, n = p.count;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < n; i++) { x0 = Math.min(x0, p.getX(i)); x1 = Math.max(x1, p.getX(i)); z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
        const uv = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) { uv[i * 2] = (z1 - p.getZ(i)) / (z1 - z0); uv[i * 2 + 1] = (x1 - p.getX(i)) / (x1 - x0); }
        screen.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        const aspect = (z1 - z0) / (x1 - x0);
        const H = 540, W = Math.round(H * aspect); // plenty for a screen a few hundred px wide on the page
        const st = canvasTexture(W, H, drawLaptopScreen);
        logoReady.push(st.redraw);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(st.redraw).catch(() => {});
        screenMat = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0xffffff, emissiveMap: st.tex, emissiveIntensity: 0, roughness: 0.12, metalness: 0 });
        screen.material = screenMat;
      }
      // the lid: the maker's emblem (Object_11) goes, a small ZufiTech mark takes its place;
      // the silver lid back is turned dark gunmetal so it matches the black base
      const emblem = model.getObjectByName('Object_11');
      if (emblem) emblem.visible = false;
      const lidBack = model.getObjectByName('Object_8');
      if (lidBack) { lidBack.material.color.set(0x3a3a40); lidBack.material.metalness = 0.85; lidBack.material.roughness = 0.42; }
      if (lid) {
        const mt = canvasTexture(256, 256, (g, w, h) => { g.clearRect(0, 0, w, h); if (logoWhite) { g.globalAlpha = 0.8; g.drawImage(logoWhite, 0, 0, w, h); } });
        logoReady.push(mt.redraw);
        const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshStandardMaterial({
          map: mt.tex, transparent: true, depthWrite: false, roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide,
          polygonOffset: true, polygonOffsetFactor: -2,
        }));
        mark.rotation.set(Math.PI / 2, 0, Math.PI / 2); // lies on the lid back (-y), top of the mark towards the hinge
        mark.position.set(-1.645, -0.0712, 0);
        lid.add(mark);
      }
      const kbHome = kb ? kb.position.clone() : null;
      let kbLift = 0;
      return {
        update(s) {
          const open = easeInOut(s.intro);
          if (lid) lid.rotation.z = lerp(CLOSED, OPEN, open);
          if (screenMat) screenMat.emissiveIntensity = 0.95 * smooth(0.55, 1, open);
          const kbTo = s.act[1] || 0, kbBusy = Math.abs(kbTo - kbLift) > 1e-4;
          kbLift += (kbTo - kbLift) * damp(s.dt, 0.18);
          if (!kbBusy) kbLift = kbTo;
          const ke = easeInOut(clamp(kbLift));
          if (kb) { kb.position.y = kbHome.y + ke * 0.45; kb.rotation.z = ke * 0.14; } // up, front edge first
          return kbBusy;
        },
      };
    },
  },

  pc: {
    url: 'assets/models/pc/model.gltf',
    chapters: 4,
    intro: 0.16,
    size: 3.3,
    maxDpr: 1.25, // lots of layered parts: keep the pixel count down
    turn: 0,
    poses: [
      { yaw: -0.5, pitch: 0.12 },   // glass on, three-quarter view
      { yaw: -0.36, pitch: 0.1 },   // graphics card
      { yaw: -0.3, pitch: 0.16 },   // memory and storage
      { yaw: -0.46, pitch: 0.08 },  // cooling
      { yaw: -0.34, pitch: 0.02 },  // power supply
    ],
    setup(model) {
      const LAYERS = {
        gpu: ['RTX2080ti'],
        mem: ['RAM', 'RAM1', 'RAM2', 'RAM3', 'M2', 'SSD'],
        cool: ['WaterCooling', 'Radiator', 'Corsair_Fan', 'Corsair_Fan1', 'Corsair_Fan2'],
        psu: ['PSU'],
        glass: ['GlassFront', 'GlassTop', 'GlassSide'],
      };
      const CH = ['gpu', 'mem', 'cool', 'psu'];
      const jobs = []; // the merges run later, one per idle moment
      // reference images and lights from the author's scene file are not part of the PC
      const junk = [];
      model.traverse((o) => { if (/^(imagePlane|directionalLight)/.test(o.name)) junk.push(o); });
      junk.forEach((o) => o.parent && o.parent.remove(o));
      model.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material;
        if (m.transmission > 0) { m.transmission = 0; m.needsUpdate = true; } // too costly per frame
        if (!m.transparent) m.side = THREE.FrontSide; // exported double-sided; one side looks the same and costs ~25% less
      });
      model.updateMatrixWorld(true);
      const toModel = model.matrixWorld.clone().invert();
      const mbox = (o) => new THREE.Box3().setFromObject(o).applyMatrix4(toModel);
      const all = mbox(model), centre = all.getCenter(new THREE.Vector3()), size = all.getSize(new THREE.Vector3());
      const L = {};
      for (const name in LAYERS) {
        const nodes = LAYERS[name].map((n) => model.getObjectByName(n)).filter(Boolean);
        if (!nodes.length) continue;
        const g = new THREE.Group(); g.name = 'layer_' + name;
        model.add(g);
        const b = new THREE.Box3(); nodes.forEach((n) => b.union(mbox(n)));
        g.position.copy(b.getCenter(new THREE.Vector3()));
        g.updateMatrixWorld(true);
        nodes.forEach((n) => g.attach(n));
        jobs.push(() => mergeByMaterial(g));
        L[name] = { g, home: g.position.clone(), k: 0 };
      }
      // the parts that stay (board, case) are merged too
      const rest = new THREE.Group(); rest.name = 'layer_rest'; model.add(rest);
      model.children.slice().forEach((c) => { if (c !== rest && !/^layer_/.test(c.name)) rest.attach(c); });
      jobs.push(() => mergeByMaterial(rest));
      // where a part is presented: well in front of the case, pulled towards the middle, turned to the camera
      const frontZ = all.max.z + size.z * 0.85;
      const glassMats = [];
      if (L.glass) L.glass.g.traverse((o) => { if (o.isMesh && !glassMats.includes(o.material)) { o.material.transparent = true; o.material.userData.op = o.material.opacity; glassMats.push(o.material); } });
      return {
        jobs,
        update(s) {
          // the glass slides off towards the viewer and fades during the intro
          const gl = L.glass;
          if (gl) {
            const off = easeInOut(clamp(s.intro * 1.15));
            gl.g.position.set(gl.home.x + off * size.x * 0.35, gl.home.y + off * size.y * 0.08, gl.home.z + off * size.z * 0.9);
            glassMats.forEach((m) => { m.opacity = m.userData.op * (1 - off); });
            gl.g.visible = off < 0.98;
          }
          let busy = false;
          CH.forEach((name, i) => {
            const l = L[name]; if (!l) return;
            const to = s.act[i] || 0;
            if (Math.abs(to - l.k) > 1e-4) busy = true;
            l.k += (to - l.k) * damp(s.dt, 0.2);
            if (Math.abs(to - l.k) <= 1e-4) l.k = to;
            const e = easeInOut(clamp(l.k));
            const h = l.home;
            l.g.position.set(lerp(h.x, lerp(h.x, centre.x, 0.7), e), lerp(h.y, lerp(h.y, centre.y, 0.6), e), lerp(h.z, frontZ, e));
            l.g.rotation.y = e * 0.32; // squares the part up to the camera
          });
          return busy;
        },
      };
    },
  },
};

/* ---------- one section ---------- */
function runSection(section, cfg) {
  const canvas = section.querySelector('.device-canvas');
  const steps = Array.from(section.querySelectorAll('.stage-step'));
  if (!canvas) return null;
  const N = cfg.chapters, CH_LEN = (1 - cfg.intro) / N;

  let renderer = null, scene, camera, rig, fit, ctrl = null;
  let loaded = false, running = false, rafId = 0, last = 0, onScreen = false;
  let sySm = null, lastP = '', activeIdx = -2, mx = 0, my = 0, mxs = 0, mys = 0;
  let yaw = cfg.poses[0].yaw, pitch = cfg.poses[0].pitch, radius = 1;
  let swayT = 0, lastSig = '';
  const act = new Array(N).fill(0);
  const pf = { n: 0, sum: 0, rounds: 0 };

  steps.forEach((el, k) => {
    const head = el.querySelector('.stage-step-head');
    if (head) head.addEventListener('click', () => {
      const top = scrollY + section.getBoundingClientRect().top;
      window.scrollTo({ top: top + (section.offsetHeight - innerHeight) * (cfg.intro + (k + 0.55) * CH_LEN), behavior: 'smooth' });
    });
  });
  // mouse only: on a touch screen a tap or swipe would leave the model tilted toward the finger
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mx = (e.clientX / innerWidth) * 2 - 1; my = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });

  function init() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    nearestFirst(renderer);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cfg.maxDpr || 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(4, 6, 3); scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.4); fill.position.set(-5, 0, 3); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xeef3ff, 1.4); rim.position.set(-3, 4, -5); scene.add(rim);
    rig = new THREE.Group(); rig.rotation.order = 'YXZ'; scene.add(rig);
    fit = new THREE.Group(); fit.rotation.y = cfg.turn; rig.add(fit);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('context lost'); });
  }

  // Getting ready happens in small pieces, each in a moment when the visitor is not scrolling, so it
  // never freezes the page (done in one go it blocked the page for 0.2-0.6 s right in the middle of a scroll).
  // Once the visitor is looking at this section and it is still not ready, stop waiting for scroll pauses.
  const slot = () => idleSlot(onScreen ? 120 : 1500);
  async function load() {
    if (!renderer) { await slot(); if (!renderer) init(); }
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(cfg.url);
    await slot();
    const model = gltf.scene;
    ctrl = cfg.setup(model);
    for (const job of ctrl.jobs || []) { await slot(); job(); }
    fit.add(model);
    // centre and scale: the closed/assembled device fills about `size` world units
    fit.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const S = cfg.size / Math.max(sz.x, sz.y, sz.z);
    fit.scale.setScalar(S);
    fit.position.copy(c).multiplyScalar(-S);
    radius = (sz.length() / 2) * S * (cfg.frame || 1); // bounding sphere of the whole device
    // textures go to the GPU a few at a time (up to ~12 ms of work per idle moment)
    const tex = new Set();
    scene.traverse((o) => { if (o.isMesh) TEX_KEYS.forEach((k) => { if (o.material[k]) tex.add(o.material[k]); }); });
    const list = [...tex];
    while (list.length) {
      await slot();
      const s0 = performance.now();
      do renderer.initTexture(list.shift());
      while (list.length && performance.now() - s0 < 12);
    }
    update(performance.now(), 16);
    await renderer.compileAsync(scene, camera); // shaders compile in the background where the browser can
    // The graphics driver finishes each shader on its first real draw (200+ ms for a whole model on an
    // older card), so the first frame is drawn a couple of parts at a time, in idle moments.
    const meshes = [];
    scene.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
    let i = 0;
    while (i < meshes.length) {
      await slot();
      const s0 = performance.now();
      do { // two meshes at a time, until ~12 ms of this idle moment is used
        meshes.forEach((m, k) => { m.visible = k >= i && k < i + 2; });
        renderer.render(scene, camera);
        i += 2;
      } while (i < meshes.length && performance.now() - s0 < 12);
    }
    meshes.forEach((m) => { m.visible = true; });
    await slot();
    renderer.render(scene, camera);
    loaded = true;
    if (FORCE) (window.__zt3dDevices = window.__zt3dDevices || {})[section.dataset.device3d] = { renderer, scene, camera, model };
    canvas.classList.add('is-ready');
    if (onScreen) start();
  }
  let loadP = null;
  function ensureLoad() {
    // one model at a time: the laptop first, then the PC
    if (!loadP) loadP = queue = queue.then(() => load()).catch((e) => fail('model: ' + (e && e.message ? e.message : e)));
    return loadP;
  }

  function fail(reason) {
    stop();
    console.warn('[3D] ' + section.dataset.device3d + ' disabled:', reason);
    section.style.display = 'none'; // only this section goes; the rest of the page carries on
    try { renderer.dispose(); } catch (e) { /* ignore */ }
  }

  function setActive(i) {
    if (i === activeIdx) return;
    activeIdx = i;
    steps.forEach((el, k) => el.classList.toggle('is-active', k === i));
  }

  function update(ts, dt) {
    // resize only when the canvas really changed size (three.js rounds down, so compare the same way:
    // a mismatch would resize, and so clear, the canvas on every frame)
    const cw = canvas.clientWidth, ch = canvas.clientHeight, pr = renderer.getPixelRatio();
    if (cw && ch && (canvas.width !== Math.floor(cw * pr) || canvas.height !== Math.floor(ch * pr))) {
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
    }
    const sy = scrollY;
    if (sySm === null || Math.abs(sy - sySm) > innerHeight * 2) sySm = sy;
    sySm += (sy - sySm) * damp(dt, 0.1);
    if (Math.abs(sy - sySm) < 0.05) sySm = sy;
    const r = section.getBoundingClientRect();
    const top = r.top + (sy - sySm);
    const p = clamp(-top / Math.max(1, r.height - innerHeight));
    const pStr = p.toFixed(3);
    if (pStr !== lastP) { lastP = pStr; section.style.setProperty('--p', pStr); }

    const intro = clamp(p / cfg.intro);
    const idx = p < cfg.intro * 0.5 ? -1 : clamp(Math.floor((p - cfg.intro) / CH_LEN), 0, N - 1);
    setActive(idx);
    const out = smooth(cfg.intro * 0.85, cfg.intro + CH_LEN * 0.25, p); // parts only come out once the intro is done
    for (let i = 0; i < N; i++) act[i] = i === idx ? out : 0;

    // pose: ease towards the current chapter's view, plus a slow sway and the mouse
    const pose = cfg.poses[idx + 1] || cfg.poses[0];
    const kp = damp(dt, 0.45);
    yaw += (pose.yaw - yaw) * kp; pitch += (pose.pitch - pitch) * kp;
    // The idle sway and the mouse follow only run while the section is pinned on screen. Sliding in or out
    // they pause where they are (and carry on from there later, no jump), so the picture holds still and
    // needs no new frames: two canvases drawing at once is what dropped frames between sections.
    if (p > 0 && p < 1) {
      const km = damp(dt, 0.25); mxs += (mx - mxs) * km; mys += (my - mys) * km;
      swayT += dt * 0.001;
    }
    rig.rotation.y = yaw + Math.sin(swayT * 0.6) * 0.04 + mxs * 0.18;
    rig.rotation.x = pitch - mys * 0.08;

    // camera distance that keeps the device (and the part that comes forward) in frame
    const fov = (camera.fov * Math.PI) / 180;
    const fitH = radius / Math.sin(fov / 2), fitW = radius / Math.sin(Math.atan(Math.tan(fov / 2) * camera.aspect));
    camera.position.set(0, 0, Math.max(fitH, fitW) * 1.08);
    camera.lookAt(0, 0, 0);

    const busy = ctrl ? ctrl.update({ intro, act, idx, dt }) : false;
    // anything new to draw since the last frame?
    const sig = p.toFixed(4) + rig.rotation.y.toFixed(5) + rig.rotation.x.toFixed(5) + camera.position.z.toFixed(4) + canvas.width + 'x' + canvas.height;
    const changed = busy || sig !== lastSig;
    lastSig = sig;
    return changed;
  }

  function loop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!root.classList.contains('want-3d')) { stop(); return; } // the phone showroom gave up: so do we
    const raw = last ? ts - last : 16;
    const frameMs = Math.min(raw, 100); // the real frame time, for the speed check below
    let dt = frameMs; // the time the animation moves by
    if (!last) { // waking up: if the canvas is still off-screen, settle at once (nobody sees the jump)
      const r = canvas.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight) { sySm = null; dt = 1e5; }
    }
    last = ts;
    // A new pixel ratio resizes (and so clears) the canvas: apply it here, right before drawing, so the
    // cleared canvas is never shown. The size change also makes update() report a change, so it is redrawn.
    if (nextPr) { renderer.setPixelRatio(nextPr); nextPr = 0; }
    if (update(ts, dt)) renderer.render(scene, camera); // a still picture stays on the canvas as it is
    if (!FORCE && pf.rounds < 2) { // last resort, same rule as the phone: a machine this slow loses the section
      pf.n++;
      if (pf.n > 20) pf.sum += frameMs;
      if (pf.n >= 140) {
        const avg = pf.sum / 120;
        pf.n = 0; pf.sum = 0; pf.rounds++;
        if (avg > 95) { fail('slow (' + avg.toFixed(0) + ' ms/frame)'); return; } // only a device under ~10 fps at the lowest resolution; the governor keeps everything else smooth
      }
    }
    govern(raw);
    if (!onScreen && sySm === scrollY) stop();
  }
  // Steady frame rate over sharpness (same rule as the phone): slow frames -> fewer pixels,
  // a few seconds of fast frames -> some back, at most twice so it never flickers between sizes.
  const DPR_MAX = Math.min(devicePixelRatio || 1, cfg.maxDpr || 1.5);
  const gov = makeGovernor(DPR_MAX, Math.min(DPR_MAX, 0.7));
  let nextPr = 0; // pixel ratio to switch to at the next frame (0: none)
  function govern(raw) {
    if (FORCE && !GOV_TEST) return;
    const pr = gov.tick(raw);
    if (pr) nextPr = pr;
  }
  function start() {
    if (!loaded || running) return;
    if (!FORCE || GOV_TEST) { const pr = gov.pr; if (pr !== renderer.getPixelRatio()) nextPr = pr; }
    running = true; last = 0; gov.reset(); rafId = requestAnimationFrame(loop);
  }
  function stop() { running = false; cancelAnimationFrame(rafId); }

  // If the visitor gets close before the early start below (a link straight down the page), start now.
  new IntersectionObserver((en, ob) => { if (en.some((e) => e.isIntersecting)) { ob.disconnect(); ensureLoad(); } }, { rootMargin: '100% 0px' }).observe(section);
  new IntersectionObserver((en) => {
    onScreen = en.some((e) => e.isIntersecting);
    if (onScreen) start();
  }, { rootMargin: '10% 0px' }).observe(section);
  addEventListener('resize', () => { if (loaded && onScreen) start(); });
  return { ensureLoad, prepare: () => { if (!renderer) init(); } };
}

const runners = sections.map((s) => (MODELS[s.dataset.device3d] ? runSection(s, MODELS[s.dataset.device3d]) : null)).filter(Boolean);
// Early start: once the visitor is in the phone showroom, get the laptop ready, then the PC, in page order,
// so each is done before the visitor arrives.
const showroom = document.getElementById('showroom');
// Earlier still: creating a 3D canvas costs ~0.2 s on an older graphics card, so both are made while the
// visitor is still at the top of the page (once the phone is up), not in the middle of a scroll.
(async () => {
  const t0 = performance.now();
  while (!root.classList.contains('is-3d') && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 250));
  for (const r of runners) { await idleSlot(); r.prepare(); }
})();
if (showroom) {
  new IntersectionObserver((en, ob) => {
    if (en.some((e) => e.isIntersecting)) { ob.disconnect(); runners.forEach((r) => r.ensureLoad()); }
  }).observe(showroom);
}

export const ready = true;
