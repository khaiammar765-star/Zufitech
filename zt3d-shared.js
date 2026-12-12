/* ============================================================
   ZufiTech — helpers shared by the 3D sections (hero3d.js: phone, device3d.js: laptop + PC)
   All of it is about keeping scrolling smooth on modest graphics cards.
   ============================================================ */
import * as THREE from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// idleSlot(): resolves in a moment when the visitor is not scrolling and the browser is idle
// (or after maxWait anyway, so a long scroll cannot stall loading for ever). Heavy set-up work is
// done in these moments, a little at a time, so it never freezes the page mid-scroll.
let lastScrollAt = 0;
addEventListener('scroll', () => { lastScrollAt = performance.now(); }, { passive: true });
export function idleSlot(maxWait = 1500) {
  return new Promise((res) => {
    const t0 = performance.now();
    const go = () => (window.requestIdleCallback ? requestIdleCallback(() => res(), { timeout: 250 }) : setTimeout(res, 16));
    const check = () => { const now = performance.now(); if (now - lastScrollAt > 160 || now - t0 > maxWait) go(); else setTimeout(check, 60); };
    check();
  });
}

export const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'clearcoatNormalMap', 'transmissionMap'];

// Draw solid parts nearest-first. three.js groups them by material instead, which shades every hidden
// inner part of a teardown model in full; nearest-first lets the card skip pixels already covered.
export function nearestFirst(renderer) {
  renderer.setOpaqueSort((a, b) => (a.groupOrder - b.groupOrder) || (a.renderOrder - b.renderOrder) || (a.z - b.z) || (a.id - b.id));
}

// Plain float copy of an attribute (de-interleaved, de-quantized), so geometries can be transformed and merged
// safely. The compressed models store some attributes as packed integers; getX/Y/Z/W read those back as
// ordinary numbers for both plain and interleaved attributes (this three.js version has no getComponent on
// interleaved ones).
const GETTERS = ['getX', 'getY', 'getZ', 'getW'];
function plainAttr(a) {
  const n = a.count, s = a.itemSize;
  if (!a.isInterleavedBufferAttribute && !a.normalized && a.array instanceof Float32Array && a.array.length === n * s) {
    return new THREE.BufferAttribute(a.array.slice(), s);
  }
  const out = new Float32Array(n * s);
  for (let k = 0; k < s; k++) {
    const get = a[GETTERS[k]];
    for (let i = 0; i < n; i++) out[i * s + k] = get.call(a, i);
  }
  return new THREE.BufferAttribute(out, s);
}

// Many small parts that share a material and move together become one mesh: far fewer draw calls
// (phone 165 -> ~40, PC ~1100 -> ~100). `skip(mesh)` keeps a mesh as it is (hidden, see-through or
// changed later by the page). Merged meshes go into `group`, in its own space.
const ATTRS = [['normal', 3], ['uv', 2], ['uv1', 2]];
export function mergeByMaterial(group, skip = () => false) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const meshes = [];
  group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !skip(o)) meshes.push(o); });
  const buckets = new Map();
  for (const m of meshes) {
    const key = m.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: m.material, list: [] });
    buckets.get(key).list.push(m);
  }
  const m4 = new THREE.Matrix4();
  for (const { mat, list } of buckets.values()) {
    if (list.length < 2) continue; // nothing to gain
    const has = ATTRS.filter(([name]) => list.some((m) => m.geometry.attributes[name]));
    const geos = list.map((m) => {
      const src = m.geometry, n = src.attributes.position.count, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', plainAttr(src.attributes.position));
      has.forEach(([name, size]) => {
        const a = src.attributes[name];
        geo.setAttribute(name, a ? plainAttr(a) : new THREE.BufferAttribute(new Float32Array(n * size), size));
      });
      let idx;
      if (src.index) idx = Uint32Array.from(src.index.array);
      else { idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; }
      m4.multiplyMatrices(inv, m.matrixWorld);
      if (m4.determinant() < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.applyMatrix4(m4);
      if (!src.attributes.normal) geo.computeVertexNormals();
      return geo;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    list.forEach((m) => m.parent && m.parent.remove(m));
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'merged_' + (mat.name || 'mat');
    group.add(mesh);
  }
}

// Steady frame rate over sharpness. Feed it every frame's real interval; it returns a new pixel ratio
// when the canvas should change size, otherwise null. If too many frames miss the display's beat it
// draws fewer pixels; after a few calm seconds it gets some back (at most twice, so it never flickers).
// What one section learned is shared: once the phone had to draw fewer pixels, the laptop and PC start
// at the same share instead of stuttering for a few seconds while they find out for themselves.
let shareHint = 1;
export function makeGovernor(max, min) {
  const g = { pr: max, n: 0, late: 0, good: 0, ups: 0, warm: 0 };
  return {
    get pr() { const h = Math.max(min, Math.round(max * shareHint * 100) / 100); if (h < g.pr) g.pr = h; return g.pr; },
    reset() { g.warm = 0; g.n = 0; g.late = 0; },
    tick(raw) {
      if (g.warm < 30) { g.warm++; return null; } // the first frames after a start are not typical
      if (raw > 90) return null; // a hitch or a background tab says nothing about the drawing cost
      g.n++; if (raw > 20) g.late++;
      if (g.n < 40) return null;
      const lateShare = g.late / g.n; g.n = 0; g.late = 0;
      if (lateShare > 0.08 && g.pr > min) {
        g.pr = Math.max(min, Math.round(g.pr * 82) / 100); g.good = 0;
        shareHint = Math.min(shareHint, g.pr / max);
        return g.pr;
      }
      if (lateShare < 0.02 && g.pr < max && g.ups < 2 && ++g.good >= 4) {
        g.pr = Math.min(max, Math.round(g.pr * 112) / 100); g.good = 0; g.ups++;
        shareHint = Math.max(shareHint, g.pr / max);
        return g.pr;
      }
      return null;
    },
  };
}
