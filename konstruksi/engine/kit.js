// 3D scene kit for construction & mining reels.
// Every scene is described in JSON (see konstruksi/PIPELINE.md); this file turns it into a three.js scene
// and renders any moment of it deterministically: window.setupScene(scene, duration) then window.frame(t).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 1080, H = 1920;
const V3 = THREE.Vector3;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- helpers
const C = {
  cat: 0xf2b705, catDark: 0xc98f00, dark: 0x2a2b2e, tire: 0x1c1c1e, steel: 0x8b929b, steelDark: 0x585e66,
  concrete: 0xc4beb3, concreteDark: 0x9a948a, rebar: 0x8a4b2c, glass: 0x6f9fc4, soil: 0x9a6a43, gravel: 0x8c8378,
  vest: 0xff6a00, skin: 0xd9a27a, white: 0xf3f3f0, red: 0xd23a2a, water: 0x2a6f99, grass: 0x6f8f3a, road: 0x3a3a3d,
};
const matCache = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0.05, flatShading: o.flat ?? false,
      transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.ei ?? 1, side: o.side ?? THREE.FrontSide, depthWrite: o.opacity === undefined || o.opacity > 0.6,
    }));
  }
  return matCache.get(key);
}
function mesh(geo, m, shadow = true) {
  const x = new THREE.Mesh(geo, m);
  x.castShadow = shadow; x.receiveShadow = true;
  return x;
}
function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const b = mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b;
}
function cyl(rt, rb, h, m, seg = 20) { return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); }
// beam between two points (for lattices, cables, rebar)
function beamGeo(a, b, r) {
  const dir = new V3().subVectors(b, a); const len = dir.length();
  const g = new THREE.BoxGeometry(r, len, r);
  const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q); const mid = a.clone().add(b).multiplyScalar(0.5); g.translate(mid.x, mid.y, mid.z);
  return g;
}
function rng(seed) { let s = (seed * 9301 + 49297) % 233280 || 1; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const easeIO = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x));
const lerp = (a, b, t) => a + (b - a) * t;

function strataTexture(kind) {
  if (Array.isArray(kind)) {
    // explicit layers, top to bottom: [[css colour, thickness], ...] scaled to the full depth
    const c = document.createElement('canvas'); c.width = 4; c.height = 1024; const g = c.getContext('2d');
    const tot = kind.reduce((a, l) => a + l[1], 0); let y = 0;
    for (const [col, th] of kind) { const h = (th / tot) * 1024; g.fillStyle = col; g.fillRect(0, Math.floor(y), 4, Math.ceil(h) + 1); y += h; }
    const r = rng(11); for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.06})`; g.fillRect(0, r() * 1024, 4, 1 + r() * 3); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; return t;
  }
  const pal = {
    laterite: ['#a4532a', '#c06a35', '#b25f30', '#cf8a4e', '#b98a5e', '#9c8068', '#8d7a68', '#7e7064'],
    coal: ['#6d5a45', '#8a7458', '#2b2623', '#7a6a55', '#1f1c1a', '#6a5c4b', '#26221f', '#5b5046'],
    rock: ['#a6977f', '#b5a68e', '#998a76', '#bfae95', '#8e8070', '#a29280', '#857a6c', '#968878'],
    soil: ['#9a6e45', '#b08458', '#a07a52', '#c09a6c', '#9c8670', '#a8957e', '#8a7c6c', '#7a6e62'],
  }[kind] || null;
  const p = pal || ['#7a5534', '#8f6a45', '#a07d55', '#7d6a55', '#8c7b66', '#6a5d50', '#57504a', '#4d4741'];
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const g = c.getContext('2d'); const r = rng(kind ? kind.length * 7 : 3);
  let y = 0, i = 0;
  while (y < 512) { const h = 55 + r() * 70; g.fillStyle = p[i % p.length]; g.fillRect(0, y, 4, h + 1); y += h; i++; }
  for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(0, r() * 512, 4, 1 + r() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; return t;
}
// v = 1 at ytop, 0 at ybottom; top band of texture = top of ground
function strataUV(geo, ybot, ytop) {
  const pos = geo.attributes.position; const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[2 * i] = 0.5; uv[2 * i + 1] = (pos.getY(i) - ybot) / (ytop - ybot); }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}
function textSprite(text, opts = {}) {
  const c = document.createElement('canvas'); const fs = 96;
  const g = c.getContext('2d'); g.font = `800 ${fs}px Inter, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 60; c.width = w; c.height = fs + 50;
  g.font = `800 ${fs}px Inter, sans-serif`;
  g.fillStyle = opts.bg || 'rgba(20,20,22,0.85)';
  g.beginPath(); g.roundRect(0, 0, w, c.height, 24); g.fill();
  g.fillStyle = opts.color || '#ffc400'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, c.height / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  const h = opts.size || 3; s.scale.set(h * w / c.height, h, 1); s.renderOrder = 999; return s;
}

// ---------------------------------------------------------------- objects
// Each factory: (spec, ctx) => { group, update(p, t) }   p = anim progress 0..1 (already mapped), t = seconds.
const F = {};

F.worker = (s) => {
  const g = new THREE.Group(); const vest = s.color ?? C.vest;
  const legL = box(0.2, 0.85, 0.22, mat(0x2d3a55)); legL.geometry.translate(0, -0.42, 0); legL.position.set(-0.13, 0.88, 0);
  const legR = legL.clone(); legR.position.x = 0.13;
  const torso = box(0.52, 0.62, 0.3, mat(vest), 0, 1.2, 0);
  const stripe = box(0.54, 0.06, 0.32, mat(0xe8e8e8, { emissive: 0x555555 }), 0, 1.12, 0);
  const head = mesh(new THREE.SphereGeometry(0.14, 16, 12), mat(C.skin)); head.position.y = 1.62;
  const hat = mesh(new THREE.SphereGeometry(0.17, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(s.hat ?? 0xffd000, { rough: 0.4 }));
  hat.position.y = 1.66; const brim = cyl(0.21, 0.21, 0.02, mat(s.hat ?? 0xffd000)); brim.position.y = 1.66;
  const armL = box(0.13, 0.62, 0.14, mat(vest)); armL.geometry.translate(0, -0.3, 0); armL.position.set(-0.33, 1.48, 0);
  const armR = armL.clone(); armR.position.x = 0.33;
  g.add(legL, legR, torso, stripe, head, hat, brim, armL, armR);
  return {
    group: g, update(p, t) {
      if (s.anim === 'cheer') { // both arms to the sky, pumping, small hop
        const k = Math.sin(t * 9 + (s.phase ?? 0)); armL.rotation.z = -(Math.PI * 0.85 + k * 0.2); armR.rotation.z = Math.PI * 0.85 + k * 0.2;
        g.position.y = (s.pos?.[1] ?? 0) + Math.max(0, k) * 0.12;
      }
      if (s.anim === 'walk' || s.anim === 'wave') {
        const sw = s.anim === 'walk' ? Math.sin(t * 7) * 0.5 : 0;
        legL.rotation.x = sw; legR.rotation.x = -sw; armL.rotation.x = -sw; armR.rotation.x = sw;
        if (s.anim === 'wave') armR.rotation.z = Math.PI * 0.85 + Math.sin(t * 8) * 0.25;
      }
    },
  };
};

F.excavator = (s) => {
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark, { rough: 0.6 });
  for (const z of [-1.3, 1.3]) {
    const tr = box(4.6, 0.95, 0.8, dk, 0, 0.48, z); g.add(tr);
    for (let i = 0; i < 5; i++) { const w = cyl(0.3, 0.3, 0.85, mat(C.steelDark)); w.rotation.x = Math.PI / 2; w.position.set(-1.8 + i * 0.9, 0.42, z); g.add(w); }
  }
  g.add(box(2.4, 0.5, 2.0, dk, 0, 0.95, 0));
  const house = new THREE.Group(); house.position.y = 1.2; g.add(house);
  house.add(box(3.4, 1.25, 2.6, yel, -0.35, 0.62, 0));
  house.add(box(1.0, 1.1, 2.6, mat(0x3a3a3a), -1.95, 0.55, 0)); // counterweight
  const cab = box(1.25, 1.35, 1.0, yel, 0.6, 1.9, 0.75); house.add(cab);
  house.add(box(1.0, 1.0, 0.04, mat(C.glass, { rough: 0.1, metal: 0.3 }), 0.68, 1.95, 1.26));
  house.add(box(0.04, 1.0, 0.8, mat(C.glass, { rough: 0.1, metal: 0.3 }), 1.24, 1.95, 0.75));
  const exh = cyl(0.07, 0.07, 0.6, dk); exh.position.set(-1.4, 1.5, -0.7); house.add(exh);
  // boom -> stick -> bucket (pivot groups)
  const boom = new THREE.Group(); boom.position.set(1.0, 0.9, -0.15); house.add(boom);
  const bl = 5.7, sl = 2.9;
  const bm = box(bl, 0.55, 0.5, yel); bm.geometry.translate(bl / 2, 0, 0); boom.add(bm);
  const cylH = cyl(0.11, 0.11, 2.6, mat(C.steel, { metal: 0.6, rough: 0.3 })); cylH.rotation.z = -1.1; cylH.position.set(1.3, -0.25, 0); boom.add(cylH);
  const stick = new THREE.Group(); stick.position.set(bl, 0, 0); boom.add(stick);
  const st = box(sl, 0.42, 0.4, yel); st.geometry.translate(sl / 2, 0, 0); stick.add(st);
  const bucket = new THREE.Group(); bucket.position.set(sl, 0, 0); stick.add(bucket);
  const bk = box(0.9, 1.0, 1.1, dk); bk.position.set(0.25, -0.45, 0); bucket.add(bk);
  for (let i = -2; i <= 2; i++) { const tooth = box(0.25, 0.12, 0.1, mat(C.steel, { metal: 0.6 })); tooth.position.set(0.75, -0.9, i * 0.22); bucket.add(tooth); }
  const pose = (b, k, c) => { boom.rotation.z = b; stick.rotation.z = k; bucket.rotation.z = c; };
  pose(0.6, -1.9, -0.9);
  return {
    group: g, update(p, t) {
      if (s.anim === 'dig' || s.anim === 'load') {
        const P = s.period ?? 7; const ph = ((t + (s.phase ?? 0)) % P) / P;
        // 0-.35 dig (boom down, stick in), .35-.5 lift, .5-.7 swing, .7-.8 dump, .8-1 swing back
        let b, k, c, sw;
        const swingTo = (s.swing ?? 70) * DEG;
        if (ph < 0.35) { const q = easeIO(ph / 0.35); b = lerp(0.35, -0.15, q); k = lerp(-1.3, -2.3, q); c = lerp(-0.2, -1.6, q); sw = 0; }
        else if (ph < 0.5) { const q = easeIO((ph - 0.35) / 0.15); b = lerp(-0.15, 0.55, q); k = -2.3; c = -1.6; sw = 0; }
        else if (ph < 0.7) { const q = easeIO((ph - 0.5) / 0.2); b = 0.55; k = -2.3; c = -1.6; sw = q * swingTo; }
        else if (ph < 0.8) { const q = easeIO((ph - 0.7) / 0.1); b = 0.55; k = lerp(-2.3, -1.4, q); c = lerp(-1.6, 0.3, q); sw = swingTo; }
        else { const q = easeIO((ph - 0.8) / 0.2); b = lerp(0.55, 0.35, q); k = lerp(-1.4, -1.3, q); c = lerp(0.3, -0.2, q); sw = lerp(swingTo, 0, q); }
        pose(b, k, c); house.rotation.y = sw;
      }
    },
  };
};

function truck(s, big) {
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark);
  const L = big ? 14.5 : 7.5, Wd = big ? 8.5 : 2.5, R = big ? 1.95 : 0.55, wW = big ? 1.4 : 0.35;
  const wheels = [];
  const axles = big ? [[L * 0.32, [Wd / 2 - wW / 2]], [-L * 0.25, [Wd / 2 - wW / 2, Wd / 2 - wW * 1.5 - 0.05]]]
    : [[L * 0.33, [Wd / 2 - wW / 2]], [-L * 0.12, [Wd / 2 - wW / 2]], [-L * 0.3, [Wd / 2 - wW / 2]]];
  for (const [x, zs] of axles) for (const zz of zs) for (const sg of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(x, R, sg * zz);
    const tire = cyl(R, R, wW, mat(C.tire, { rough: 0.95 }), 28); tire.rotation.x = Math.PI / 2; w.add(tire);
    const hub = cyl(R * 0.5, R * 0.5, wW + 0.04, mat(s.color ?? C.cat, { rough: 0.5 }), 16); hub.rotation.x = Math.PI / 2; w.add(hub);
    for (let i = 0; i < 6; i++) { const lug = box(R * 0.15, wW + 0.06, R * 0.15, dk); lug.position.set(Math.cos(i) * R * 0.3, 0, Math.sin(i) * R * 0.3); lug.rotation.x = Math.PI / 2; hub.add(lug); }
    g.add(w); wheels.push(w);
  }
  const fy = R * 1.15;
  const chassis = box(L * 0.9, R * 0.5, Wd * 0.45, dk, 0, fy, 0); g.add(chassis);
  // front deck + cab
  if (big) {
    g.add(box(2.6, 2.4, Wd - 0.6, yel, L * 0.36, fy + 1.4, 0));
    g.add(box(1.4, 0.15, Wd + 0.2, yel, L * 0.42, fy + 2.7, 0));
    g.add(box(2.0, 2.0, 2.0, yel, L * 0.38, fy + 3.8, -Wd / 2 + 1.4));
    g.add(box(0.05, 1.2, 1.7, mat(C.glass, { rough: 0.1, metal: 0.3 }), L * 0.38 + 1.02, fy + 4.0, -Wd / 2 + 1.4));
    g.add(box(0.3, 1.6, Wd - 1.2, mat(0x333333), L * 0.36 + 1.35, fy + 1.4, 0)); // grille
    for (const z of [-1.5, 1.5]) { const hl = box(0.1, 0.35, 0.6, mat(0xffffff, { emissive: 0xffffee, ei: 0.8 }), L * 0.36 + 1.5, fy + 2.2, z); g.add(hl); }
  } else {
    g.add(box(2.0, 2.2, Wd, yel, L * 0.36, fy + 1.15, 0));
    g.add(box(0.05, 0.9, Wd - 0.3, mat(C.glass, { rough: 0.1, metal: 0.3 }), L * 0.36 + 1.01, fy + 1.6, 0));
  }
  // dump bed pivoting at rear
  const bed = new THREE.Group(); bed.position.set(-L * 0.45, fy + R * 0.3, 0); g.add(bed);
  const bl = big ? L * 0.78 : L * 0.62, bh = big ? 3.2 : 1.4, bw = big ? Wd + 0.4 : Wd;
  const bedM = mat(s.bed ?? (big ? C.cat : 0xb8bcc2), { rough: 0.55 });
  bed.add(box(bl, 0.25, bw, bedM, bl / 2, 0.12, 0));
  bed.add(box(bl, bh, 0.25, bedM, bl / 2, bh / 2, bw / 2));
  bed.add(box(bl, bh, 0.25, bedM, bl / 2, bh / 2, -bw / 2));
  bed.add(box(0.25, bh * 1.25, bw, bedM, bl, bh * 0.62, 0));
  if (big) bed.add(box(2.6, 0.25, bw, bedM, bl + 1.2, bh * 1.25, 0)); // canopy over cab
  let load = null;
  if (s.loaded) { load = mesh(new THREE.ConeGeometry(Math.min(bl, bw) * 0.55, bh * 0.9, 9), mat(s.load_color ?? 0x8b4a2b, { flat: true, rough: 1 })); load.scale.set(bl / bw, 1, 1); load.position.set(bl / 2, bh * 0.75, 0); bed.add(load); }
  if (s.tarp) { const tp = box(bl * 0.98, 0.12, bw + 0.1, mat(s.tarp_color ?? 0x2f5d8a, { rough: 0.9 }), bl / 2, bh + 0.05, 0); bed.add(tp); }
  const steam = [];
  if (s.steam) { const sm = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, transparent: true, opacity: 0.4, depthWrite: false, roughness: 1 }); for (let k = 0; k < 10; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), sm.clone()); m.userData.k = k; bed.add(m); steam.push(m); } }
  // parts for the 'assemble' animation: start scattered on the ground, then get lifted into place
  const cabParts = g.children.filter((c) => c !== chassis && c !== bed && !wheels.includes(c));
  const home = new Map(); [...wheels, ...cabParts, bed].forEach((o) => home.set(o, o.position.clone()));
  const scatter = (o) => {
    if (wheels.includes(o)) { const h = home.get(o); return new V3(h.x * 1.3, R, Math.sign(h.z) * (Wd * 1.5 + Math.abs(h.z))); }
    if (o === bed) return new V3(-L * 0.75, R * 0.3 - fy, -Wd * 1.7);
    const h = home.get(o); return new V3(h.x + L * 0.75, h.y - fy, h.z - Wd * 0.4);
  };
  const assemble = (p) => {
    const seq = [[wheels, 0, 0.4], [cabParts, 0.35, 0.65], [[bed], 0.6, 0.95]];
    for (const [list, a, b] of seq) for (const o of list) {
      const q = easeIO((p - a) / (b - a)); const h = home.get(o);
      o.position.lerpVectors(scatter(o), h, q); o.position.y += Math.sin(Math.PI * q) * (list === wheels ? 2 : 6);
    }
  };
  const from = new V3(...(s.pos || [0, 0, 0])); const to = s.to ? new V3(...s.to) : null;
  if (to) g.rotation.y = Math.atan2(-(to.z - from.z), to.x - from.x);
  return {
    group: g, update(p, t) {
      if (to) {
        const q = s.ease === false ? p : easeIO(p); g.position.lerpVectors(from, to, q);
        const dist = from.distanceTo(to) * q; for (const w of wheels) w.rotation.z = -dist / R;
      }
      steam.forEach((m) => { const k = m.userData.k; const ph = (t * 0.35 + k / 10) % 1; m.position.set(bl * (0.15 + 0.7 * ((k * 0.37) % 1)), bh + 0.4 + ph * 4, ((k * 0.61) % 1 - 0.5) * bw * 0.7); m.scale.setScalar(0.6 + ph * 2.2); m.material.opacity = 0.45 * (1 - ph); });
      if (s.anim === 'assemble') assemble(p);
      if (s.anim === 'fill' && load) { const k = Math.max(smooth(p), 0.02); load.scale.set((bl / bw) * k, k, k); load.position.y = bh * (0.3 + 0.45 * k); }
      if (s.anim === 'dump') { const q = smooth(p / 0.6) - smooth((p - 0.8) / 0.2); bed.rotation.z = q * 0.85; if (load) load.visible = p < 0.55; }
    },
  };
}
F.haul_truck = (s) => truck(s, true);
F.dump_truck = (s) => truck(s, false);

F.car = (s) => {
  const g = new THREE.Group(); const body = mat(s.color ?? 0xd8dde3, { rough: 0.3, metal: 0.4 });
  g.add(box(4.4, 0.8, 1.8, body, 0, 0.75, 0));
  g.add(box(2.4, 0.65, 1.6, mat(0x334455, { rough: 0.15, metal: 0.5 }), -0.2, 1.45, 0));
  for (const x of [-1.4, 1.4]) for (const z of [-0.85, 0.85]) { const w = cyl(0.36, 0.36, 0.25, mat(C.tire)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.36, z); g.add(w); }
  return { group: g, update(p) { moveAlong(s, g, p); } };
};

F.house = (s) => {
  const g = new THREE.Group(); const w = s.w ?? 8, d = s.d ?? 7, h = s.h ?? 6;
  g.add(box(w, h, d, mat(s.color ?? 0xece3d2), 0, h / 2, 0));
  const roof = mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 3, 4), mat(0xa4472f, { flat: true })); roof.rotation.y = Math.PI / 4; roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d)); roof.position.y = h + 1.5; g.add(roof);
  for (const x of [-w / 4, w / 4]) for (const y of [h * 0.3, h * 0.72]) g.add(box(1.2, 1.2, 0.05, mat(C.glass, { rough: 0.2 }), x, y, d / 2 + 0.03));
  return { group: g, update() {} };
};

function mastLattice(h, mw = 2, sec = 3) {
  const gs = []; const n = Math.ceil(h / sec);
  for (let i = 0; i < n; i++) {
    const y0 = i * sec, y1 = y0 + sec; const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * mw / 2, b * mw / 2]);
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4];
      gs.push(beamGeo(new V3(x0, y0, z0), new V3(x0, y1, z0), 0.16));
      gs.push(beamGeo(new V3(x0, y0, z0), new V3(x1, y1, z1), 0.08));
      gs.push(beamGeo(new V3(x0, y1, z0), new V3(x1, y1, z1), 0.08));
    }
  }
  return mergeGeometries(gs);
}
function jibLattice(JL, sec = 3) {
  const gs = []; const n = Math.ceil(JL / sec);
  for (let i = 0; i < n; i++) {
    const x0 = i * sec, x1 = x0 + sec;
    for (const z of [-0.8, 0.8]) { gs.push(beamGeo(new V3(x0, 0, z), new V3(x1, 0, z), 0.14)); gs.push(beamGeo(new V3(x0, 0, z), new V3(x1, 1.6, 0), 0.07)); }
    gs.push(beamGeo(new V3(x0, 1.6, 0), new V3(x1, 1.6, 0), 0.12)); gs.push(beamGeo(new V3(x1, 0, -0.8), new V3(x1, 0, 0.8), 0.07));
  }
  return mergeGeometries(gs);
}
F.tower_crane = (s) => {
  // parts: {mast,top,jib,cj,apex,cab,hook} (default all true), cw = counterweight blocks 0..4, climb_frame, ties [y...] (tie_len, tie_dir deg),
  // anim climb (height→height_to) | jack (frame pushes top up one section, new section slides in) | swing | idle
  const g = new THREE.Group(); const red = mat(s.color ?? 0xf2b705, { rough: 0.5, metal: 0.2 });
  const P = Object.assign({ mast: true, top: true, jib: true, cj: true, apex: true, cab: true, hook: true }, s.parts || {});
  const sec = 3, mw = 2;
  const h0 = s.height ?? 40, h1 = s.anim === 'jack' ? h0 + sec : (s.height_to ?? h0);
  const mastFull = mesh(mastLattice(Math.max(h0, h1)), red); g.add(mastFull); mastFull.visible = P.mast;
  if (s.base !== false) g.add(box(4, 1, 4, mat(C.concrete), 0, -0.5, 0));
  let ins = null, frame = null;
  if (s.anim === 'jack') { ins = mesh(mastLattice(sec), mat(0xff7a00, { rough: 0.5, emissive: 0x552200 })); g.add(ins); }
  if (s.climb_frame || s.anim === 'jack') {
    frame = new THREE.Group(); g.add(frame); const bl = mat(s.frame_color ?? 0x2f6db5, { metal: 0.3, rough: 0.5 });
    const fg = []; const fw = mw + 0.9, fh = sec * 2.2;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) fg.push(beamGeo(new V3(a * fw / 2, -fh, b * fw / 2), new V3(a * fw / 2, 0, b * fw / 2), 0.22));
    for (const y of [-fh, -fh / 2, 0]) for (let k = 0; k < 4; k++) { const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; const [a, b] = c[k], [e, f] = c[(k + 1) % 4]; fg.push(beamGeo(new V3(a * fw / 2, y, b * fw / 2), new V3(e * fw / 2, y, f * fw / 2), 0.16)); }
    frame.add(mesh(mergeGeometries(fg), bl));
    // hydraulic jack (cylinder + rod) on the +x face
    const jc = cyl(0.22, 0.22, fh * 0.45, mat(0x333333, { metal: 0.6 }), 12); jc.position.set(fw / 2 + 0.3, -fh * 0.75, 0); frame.add(jc);
    const rod = cyl(0.1, 0.1, 1, mat(0xd8dde2, { metal: 0.8, rough: 0.2 }), 10); rod.geometry.translate(0, 0.5, 0); rod.position.set(fw / 2 + 0.3, -fh * 0.52, 0); frame.add(rod); frame.userData.rod = rod;
    frame.add(box(fw + 1.6, 0.12, 1.2, mat(0x777777), 0, -fh / 2, fw / 2 + 0.6)); // platform
  }
  const ties = [];
  if (s.ties) {
    const tl = s.tie_len ?? 8; const tm = mat(0xd23a2a, { metal: 0.3 });
    for (const y of s.ties) {
      const tg = new THREE.Group(); tg.position.y = y; tg.rotation.y = (s.tie_dir ?? 0) * DEG; g.add(tg);
      tg.add(box(mw + 0.7, 0.5, mw + 0.7, tm)); // collar
      tg.add(mesh(mergeGeometries([beamGeo(new V3(1.3, 0, -1.2), new V3(tl, 0, -2.5), 0.25), beamGeo(new V3(1.3, 0, 1.2), new V3(tl, 0, 2.5), 0.25), beamGeo(new V3(1.3, 0, 1.2), new V3(tl, 0, -2.5), 0.18)]), tm));
      ties.push(tg);
    }
  }
  const top = new THREE.Group(); g.add(top); top.visible = P.top;
  const slew = new THREE.Group(); top.add(slew);
  const JL = s.jib ?? 45, CJ = 14;
  slew.add(box(2.6, 1.2, 2.6, mat(0x3a3a3c, { metal: 0.4 }), 0, -0.6, 0)); // slewing ring / turntable
  const jibM = mesh(jibLattice(JL), red); slew.add(jibM); jibM.visible = P.jib;
  const cjM = box(CJ, 0.6, 2.2, red, -CJ / 2, 0.3, 0); slew.add(cjM); cjM.visible = P.cj;
  const ncw = s.cw ?? 4; for (let i = 0; i < 4; i++) { const b = box(1.0, 2.6, 2.2, mat(C.concrete), -CJ + 1 + i * 1.05, -1.0, 0); b.visible = P.cj && i < ncw; slew.add(b); }
  const apexGeo = mergeGeometries([beamGeo(new V3(-1, 0, -0.8), new V3(0, 7, 0), 0.18), beamGeo(new V3(1, 0, -0.8), new V3(0, 7, 0), 0.18),
    beamGeo(new V3(-1, 0, 0.8), new V3(0, 7, 0), 0.18), beamGeo(new V3(1, 0, 0.8), new V3(0, 7, 0), 0.18)]);
  const apex = mesh(apexGeo, red); slew.add(apex); apex.visible = P.apex;
  const stays = []; if (P.jib && P.apex) stays.push(beamGeo(new V3(0, 7, 0), new V3(JL * 0.7, 1.6, 0), 0.05)); if (P.cj && P.apex) stays.push(beamGeo(new V3(0, 7, 0), new V3(-CJ, 0.6, 0), 0.05));
  if (stays.length) slew.add(mesh(mergeGeometries(stays), red));
  const cab = new THREE.Group(); slew.add(cab); cab.visible = P.cab;
  cab.add(box(2.0, 2.0, 1.8, mat(s.color ?? 0xf2b705), 1.6, -1.3, 1.6));
  cab.add(box(0.05, 1.3, 1.5, mat(C.glass, { rough: 0.1 }), 2.62, -1.2, 1.6));
  const trolley = new THREE.Group(); slew.add(trolley); trolley.add(box(1.6, 0.5, 1.8, mat(C.dark), 0, -0.3, 0)); trolley.visible = P.jib && P.hook;
  const cable = cyl(0.04, 0.04, 1, mat(0x222222), 6); cable.geometry.translate(0, -0.5, 0); trolley.add(cable);
  const hook = new THREE.Group(); trolley.add(hook); hook.add(box(0.7, 0.9, 0.5, mat(C.cat)));
  let loadObj = null;
  if (s.load === 'beam') { loadObj = box(10, 0.6, 0.4, mat(0xb4462d, { metal: 0.4, rough: 0.5 }), 0, -2.4, 0); }
  else if (s.load === 'bucket') { loadObj = cyl(0.9, 0.6, 1.8, mat(0x6b737c, { metal: 0.4 }), 16); loadObj.position.y = -1.6; }
  else if (s.load === 'panel') { loadObj = box(6, 3.2, 0.3, mat(C.glass, { rough: 0.15, metal: 0.3 }), 0, -2.6, 0); }
  else if (s.load === 'test') { loadObj = box(2.4, 2.4, 2.4, mat(C.concrete), 0, -2.0, 0); loadObj.add(box(2.5, 0.5, 2.5, mat(0xd23a2a), 0, 0.6, 0)); }
  if (loadObj) hook.add(loadObj);
  return {
    group: g, update(p, t) {
      let h = s.anim === 'climb' ? lerp(h0, h1, easeIO(p)) : h0; let mh = h;
      if (s.anim === 'jack') { h = lerp(h0, h1, easeIO(p / 0.45)); mh = h0; const q = easeIO((p - 0.5) / 0.4); ins.position.set(lerp(5, 0, q), h0, 0); ins.visible = p > 0.45; if (p > 0.92) mh = h1; }
      const n = Math.max(h0, h1); mastFull.scale.y = Math.max(mh / n, 0.001); top.position.y = h;
      if (frame) { frame.position.y = h - 0.3; if (frame.userData.rod) frame.userData.rod.scale.y = 0.3 + (s.anim === 'jack' ? (h - h0) : 0); }
      ties.forEach((tg, i) => { tg.visible = s.ties[i] < mh - 1; });
      const sw = s.anim === 'swing' ? (s.swing ?? 90) * easeIO(p) : 0;
      slew.rotation.y = (s.slew ?? 0) * DEG + sw * DEG + (s.anim === 'idle' ? Math.sin(t * 0.3) * 0.05 : 0);
      const tr = lerp(s.trolley_from ?? JL * 0.75, s.trolley_to ?? (s.trolley_from ?? JL * 0.75), easeIO(p));
      trolley.position.x = tr;
      const drop = lerp(s.drop_from ?? h * 0.4, s.drop_to ?? (s.drop_from ?? h * 0.4), easeIO(p));
      cable.scale.y = drop; hook.position.y = -drop - 0.6;
      if (loadObj) loadObj.rotation.y = Math.sin(t * 0.7) * 0.15;
    },
  };
};

F.tc_found = (s) => {
  // tower-crane foundation: rebar cage + 4 anchor legs; anim cast fills it with concrete
  const g = new THREE.Group(); const w = s.w ?? 6, h = s.h ?? 1.5;
  const rm = mat(C.rebar, { metal: 0.6, rough: 0.45 }); const rg = [];
  for (let i = 0; i <= 10; i++) { const x = -w / 2 + i * w / 10; for (const y of [0.15, h - 0.15]) { rg.push(beamGeo(new V3(x, y, -w / 2), new V3(x, y, w / 2), 0.05)); rg.push(beamGeo(new V3(-w / 2, y, x), new V3(w / 2, y, x), 0.05)); } }
  g.add(mesh(mergeGeometries(rg), rm));
  const am = mat(s.color ?? 0xf2b705, { metal: 0.3 });
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(box(0.35, h + 0.8, 0.35, am, a, (h + 0.8) / 2 - 0.2, b));
  const conc = box(w, 1, w, mat(C.concrete, { rough: 0.9 })); conc.geometry.translate(0, 0.5, 0); g.add(conc);
  const fw = box(w + 0.3, h, w + 0.3, mat(0x8a5a2b, { opacity: 0.35 }), 0, h / 2, 0); fw.castShadow = false; g.add(fw);
  return { group: g, update(p) { const q = s.anim === 'cast' ? easeIO(p) : (s.filled ?? 1); conc.visible = q > 0.01; conc.scale.y = Math.max(q * h, 0.001); fw.visible = q < 0.99; } };
};

F.mobile_crane = (s) => {
  // all-terrain mobile crane: carrier along x (cab at +x), outriggers, telescopic boom (boom m, luff deg, slew deg), hook with load
  // load: mast | jib | cw | top | none.  anim lift: drop drop_from→drop_to, slew slew→slew_to, luff→luff_to
  const g = new THREE.Group(); const yel = mat(s.color ?? 0xd23a2a, { rough: 0.5 }); const dk = mat(C.dark);
  const L = 13, Wd = 2.8;
  for (let i = 0; i < 5; i++) for (const z of [-1, 1]) { const w = cyl(0.65, 0.65, 0.55, mat(C.tire), 18); w.rotation.x = Math.PI / 2; w.position.set(-L / 2 + 1.6 + i * 2.2 + (i > 1 ? 0.9 : 0), 0.65, z * (Wd / 2 - 0.2)); g.add(w); }
  g.add(box(L, 0.9, Wd, yel, 0, 1.5, 0));
  g.add(box(2.2, 1.8, Wd, yel, L / 2 - 1.1, 2.6, 0)); g.add(box(0.05, 1.0, Wd - 0.4, mat(C.glass, { rough: 0.1, metal: 0.3 }), L / 2 + 0.03, 2.9, 0));
  for (const x of [-L / 2 + 0.8, L / 2 - 2.8]) for (const z of [-1, 1]) {
    g.add(box(0.5, 0.4, 3.2, dk, x, 1.3, z * (Wd / 2 + 1.5))); g.add(box(0.3, 1.2, 0.3, dk, x, 0.7, z * (Wd / 2 + 3))); g.add(box(1.0, 0.15, 1.0, mat(0x555555), x, 0.08, z * (Wd / 2 + 3)));
  }
  const slew = new THREE.Group(); slew.position.set(-1.5, 2.0, 0); g.add(slew);
  slew.add(box(4.5, 1.4, 2.6, yel, -0.8, 0.7, 0)); slew.add(box(2.2, 0.8, 2.4, mat(C.concreteDark), -3.0, 0.9, 0));
  slew.add(box(1.4, 1.6, 1.0, yel, 1.0, 1.2, 1.4)); slew.add(box(0.05, 0.9, 0.8, mat(C.glass, { rough: 0.1 }), 1.72, 1.4, 1.4));
  const boomG = new THREE.Group(); boomG.position.set(-2.0, 1.8, 0); slew.add(boomG);
  const BL = s.boom ?? 30; const secs = 4; const segs = [];
  for (let i = 0; i < secs; i++) { const sz = 1.2 - i * 0.18; const seg = box(BL / secs + 1.5, sz, sz, i % 2 ? yel : mat(0xe8e8e8, { rough: 0.5 })); seg.geometry.translate((BL / secs + 1.5) / 2, 0, 0); seg.position.x = i * BL / secs; boomG.add(seg); segs.push(seg); }
  const cyl1 = cyl(0.25, 0.25, 4, mat(0xd8dde2, { metal: 0.7 }), 10); slew.add(cyl1);
  const hookG = new THREE.Group(); slew.add(hookG);
  const cable = cyl(0.04, 0.04, 1, mat(0x222222), 6); cable.geometry.translate(0, -0.5, 0); hookG.add(cable);
  const hk = new THREE.Group(); hookG.add(hk); hk.add(box(0.6, 0.8, 0.5, mat(C.cat)));
  const red = mat(0xf2b705, { rough: 0.5, metal: 0.2 }); let load = null;
  if (s.load === 'mast') { load = mesh(mastLattice(3), red); load.position.y = -4.2; }
  else if (s.load === 'jib') { load = new THREE.Group(); const j = mesh(jibLattice(s.load_len ?? 24), red); j.position.set(-(s.load_len ?? 24) / 2, -3, 0); load.add(j); }
  else if (s.load === 'cw') { load = box(1.0, 2.6, 2.2, mat(C.concrete), 0, -2.2, 0); }
  else if (s.load === 'top') { load = new THREE.Group(); load.add(box(2.6, 1.2, 2.6, mat(0x3a3a3c, { metal: 0.4 }), 0, -2.0, 0)); load.add(box(2.0, 2.0, 1.8, red, 1.2, -3.4, 1.2)); }
  if (load) { hk.add(load); }
  return {
    group: g, update(p, t) {
      const q = s.anim === 'lift' ? easeIO(p) : 0;
      const luff = lerp(s.luff ?? 60, s.luff_to ?? (s.luff ?? 60), q) * DEG;
      slew.rotation.y = lerp(s.slew ?? 0, s.slew_to ?? (s.slew ?? 0), q) * DEG;
      boomG.rotation.z = luff;
      const tip = new V3(-2.0 + Math.cos(luff) * (BL + 1.5), 1.8 + Math.sin(luff) * (BL + 1.5), 0);
      hookG.position.copy(tip);
      const ca = new V3(-2.0 + Math.cos(luff) * 6, 1.8 + Math.sin(luff) * 6, 0); const cb = new V3(-0.2, 0.6, 0);
      cyl1.position.copy(ca.clone().add(cb).multiplyScalar(0.5)); cyl1.scale.y = ca.distanceTo(cb) / 4; cyl1.rotation.z = Math.atan2(ca.y - cb.y, ca.x - cb.x) - Math.PI / 2;
      const drop = lerp(s.drop_from ?? 8, s.drop_to ?? (s.drop_from ?? 8), q);
      cable.scale.y = drop; hk.position.y = -drop - 0.5;
      if (load) load.rotation.y = Math.sin(t * 0.6) * 0.06 + (s.load_rot ?? 0) * DEG;
    },
  };
};

F.building = (s, ctx) => {
  const g = new THREE.Group(); const N = s.floors ?? 12, fh = s.floor_h ?? 3.6, w = s.w ?? 24, d = s.d ?? 18, span = s.span ?? 6;
  const conc = mat(C.concrete, { rough: 0.9 }); const glassM = mat(s.glass ?? C.glass, { rough: 0.12, metal: 0.55, emissive: ctx.night ? 0xffcc77 : 0x000000, ei: 0.35 });
  const nx = Math.round(w / span), nz = Math.round(d / span);
  const colGeo = []; for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const c = new THREE.BoxGeometry(0.6, fh, 0.6); c.translate(-w / 2 + i * w / nx, fh / 2, -d / 2 + j * d / nz); colGeo.push(c); }
  const colsG = mergeGeometries(colGeo);
  const floors = [];
  for (let k = 0; k < N; k++) {
    const fl = new THREE.Group(); fl.position.y = k * fh; g.add(fl);
    const cols = mesh(colsG, conc); fl.add(cols);
    const slab = box(w + 0.6, 0.35, d + 0.6, conc, 0, fh, 0); fl.add(slab);
    const fac = new THREE.Group(); fl.add(fac);
    fac.add(box(w + 0.4, fh - 0.4, 0.12, glassM, 0, fh / 2, d / 2 + 0.25)); fac.add(box(w + 0.4, fh - 0.4, 0.12, glassM, 0, fh / 2, -d / 2 - 0.25));
    fac.add(box(0.12, fh - 0.4, d + 0.4, glassM, w / 2 + 0.25, fh / 2, 0)); fac.add(box(0.12, fh - 0.4, d + 0.4, glassM, -w / 2 - 0.25, fh / 2, 0));
    // formwork + rebar look on the floor being built
    const form = box(w + 1.2, 0.5, d + 1.2, mat(0x8a5a2b), 0, fh + 0.05, 0); fl.add(form);
    floors.push({ fl, cols, slab, fac, form });
  }
  g.add(box(w + 4, 0.8, d + 4, mat(C.concreteDark), 0, -0.4, 0));
  return {
    group: g, height: N * fh, update(p) {
      if (s.anim !== 'build') { floors.forEach((f) => { f.fl.visible = true; f.form.visible = false; f.fac.visible = s.facade !== false; }); return; }
      const fb = p * (N + 3); // floors built (facade lags 3 floors behind)
      floors.forEach((f, k) => {
        const q = clamp(fb - k); f.fl.visible = q > 0;
        f.cols.scale.y = clamp(q / 0.6) || 0.001; f.slab.visible = q > 0.6; f.form.visible = q > 0.55 && q < 1;
        f.fac.visible = s.facade !== false && fb - k > 3; f.fac.scale.y = clamp(fb - k - 3) || 0.001;
      });
    },
  };
};

F.bridge = (s, ctx) => {
  const g = new THREE.Group(); const n = s.spans ?? 4, L = s.span_len ?? 40, hgt = s.deck_h ?? 16, dw = s.deck_w ?? 14;
  const conc = mat(C.concrete, { rough: 0.85 });
  const total = n * L; const piers = [], segs = [];
  for (let i = 0; i <= n; i++) {
    const x = -total / 2 + i * L; const pg = new THREE.Group(); pg.position.x = x; g.add(pg);
    const depth = ctx.world === 'sea' ? 12 : 0;
    for (const z of [-dw * 0.28, dw * 0.28]) { const c = cyl(1.3, 1.5, hgt + depth, conc); c.position.set(0, (hgt - depth) / 2, z); pg.add(c); }
    pg.add(box(3.4, 1.8, dw + 1, conc, 0, hgt - 0.9, 0));
    piers.push(pg);
  }
  const segL = 5; const nseg = Math.round(L / segL);
  for (let i = 0; i < n; i++) for (let k = 0; k < nseg; k++) {
    const x = -total / 2 + i * L + (k + 0.5) * segL;
    const sg = box(segL - 0.05, 2.0, dw, conc, x, hgt + 1.0, 0);
    const half = k < nseg / 2 ? k : nseg - 1 - k; // balanced cantilever order
    segs.push({ m: sg, order: half, span: i }); g.add(sg);
  }
  const rail = [];
  for (const z of [-dw / 2 + 0.3, dw / 2 - 0.3]) { const r = box(total, 1.0, 0.3, mat(0xdedad2), 0, hgt + 2.5, z); g.add(r); rail.push(r); }
  const road = box(total, 0.05, dw - 1.5, mat(C.road, { rough: 0.9 }), 0, hgt + 2.03, 0); g.add(road);
  let pylon = null;
  if (s.style === 'cable') {
    pylon = new THREE.Group(); g.add(pylon);
    const ph = s.pylon_h ?? 55;
    pylon.add(mesh(mergeGeometries([beamGeo(new V3(0, 0, -dw / 2 - 1), new V3(0, hgt + ph, 0), 1.6), beamGeo(new V3(0, 0, dw / 2 + 1), new V3(0, hgt + ph, 0), 1.6)]), conc));
    const cg = []; for (const z of [-dw / 2 + 0.5, dw / 2 - 0.5]) for (let k = 1; k <= 8; k++) for (const sg2 of [-1, 1]) cg.push(beamGeo(new V3(0, hgt + ph - k * 2.2, z * 0.15), new V3(sg2 * k * (total * 0.45 / 8), hgt + 2.5, z), 0.12));
    const cables = mesh(mergeGeometries(cg), mat(0xf0f0f0, { rough: 0.3 })); pylon.add(cables); pylon.userData.cables = cables;
  }
  return {
    group: g, update(p) {
      if (s.anim !== 'build') return;
      const pp = clamp(p / 0.35); piers.forEach((pg, i) => { const q = clamp(pp * (n + 1) - i * 0.6); pg.scale.y = q || 0.001; pg.visible = q > 0; });
      const dp = clamp((p - 0.35) / 0.55); const maxO = Math.ceil(nseg / 2);
      segs.forEach((sg) => { sg.m.visible = dp * (maxO + n * 0.5) - sg.span * 0.5 > sg.order; });
      const done = p > 0.92; rail.forEach((r) => (r.visible = done)); road.visible = done;
      if (pylon) { pylon.scale.y = clamp(p / 0.5) || 0.001; pylon.userData.cables.visible = p > 0.6; }
    },
  };
};

F.tbm = (s, ctx) => {
  // axis along +x. Origin = start of tunnel. Machine head advances from `pos` by `advance` m.
  const g = new THREE.Group(); const R = s.radius ?? 3.3, Lm = 11, adv = s.advance ?? 30;
  const machine = new THREE.Group(); g.add(machine);
  const shield = mesh(new THREE.CylinderGeometry(R, R, Lm, 40, 1, true), mat(s.color ?? 0x3d7fc4, { metal: 0.5, rough: 0.35, side: THREE.DoubleSide }));
  shield.rotation.z = Math.PI / 2; shield.position.x = -Lm / 2; machine.add(shield);
  const head = new THREE.Group(); head.position.x = 0.2; machine.add(head);
  const disk = cyl(R * 0.98, R * 0.98, 0.6, mat(0xd8a21c, { metal: 0.6, rough: 0.35 }), 40); disk.rotation.z = Math.PI / 2; head.add(disk);
  for (let i = 0; i < 6; i++) { const sp = box(0.3, R * 1.9, 0.5, mat(0x555a60, { metal: 0.6 })); sp.position.x = 0.35; sp.rotation.x = (i * Math.PI) / 6; head.add(sp); }
  for (let i = 0; i < 30; i++) { const a = i * 2.4, r = (0.3 + (i / 30) * 0.65) * R; const c = cyl(0.18, 0.18, 0.2, mat(C.steel, { metal: 0.8, rough: 0.2 }), 10); c.rotation.z = Math.PI / 2; c.position.set(0.7, Math.cos(a) * r, Math.sin(a) * r); head.add(c); }
  // gantry train
  for (let i = 0; i < 4; i++) { const gy = box(9, R * 0.9, R * 1.1, mat(i % 2 ? 0xe0e0e0 : 0x3d7fc4, { metal: 0.3, rough: 0.5 }), -Lm - 5 - i * 10, -R * 0.35, 0); machine.add(gy); }
  // tunnel lining rings (back half only, so we see inside) — appear behind the shield
  const ringW = 1.5, nRings = Math.ceil((adv + Lm + 45) / ringW);
  const rg = new THREE.CylinderGeometry(R * 0.97, R * 0.97, ringW - 0.08, 40, 1, true, Math.PI, Math.PI); rg.rotateZ(Math.PI / 2);
  const ringM = mat(0xb9b3a8, { side: THREE.DoubleSide, rough: 0.9 });
  const rings = []; for (let i = 0; i < nRings; i++) { const r = mesh(rg, ringM); r.position.x = -i * ringW - Lm; g.add(r); rings.push(r); }
  const rail = box(nRings * ringW, 0.15, 1.6, mat(0x444444), 0, -R * 0.82, 0); g.add(rail);
  // soil plug ahead of the machine (fills the half-tunnel notch in the cutaway)
  let plug = null;
  if (ctx.world === 'cutaway') {
    const pg = new THREE.CylinderGeometry(R + 0.02, R + 0.02, 1, 40, 1, false, Math.PI, Math.PI); pg.rotateZ(Math.PI / 2);
    pg.translate(0.5, 0, 0); strataUV(pg, -R - 4, R + 4);
    plug = mesh(pg, new THREE.MeshStandardMaterial({ map: ctx.strata, roughness: 1 })); g.add(plug);
  }
  const len = ctx.tunnelLen ?? 140;
  return {
    group: g, update(p, t) {
      const x = adv * (s.anim === 'bore' ? p : 1); machine.position.x = x; head.rotation.x = t * (s.spin ?? 1.4);
      rings.forEach((r, i) => { r.visible = r.position.x < x - Lm + 0.5 && r.position.x > -len; });
      rail.position.x = x - Lm - (nRings * ringW) / 2;
      if (plug) { const st = x + 0.8; plug.position.x = st; plug.scale.x = Math.max(0.01, len - st - g.position.x); }
    },
  };
};

F.blast = (s) => {
  // bench blast. Holes on a grid (cols × rows, spacing sp); each hole fires `seq` seconds after the previous (row by row from +x),
  // throwing its share of rocks and dust. slowmo: time factor (true = 0.3). at: moment (0..1 of scene; >1 = never, holes only).
  // hole_state: 'open' | 'charged' (orange top) | 'stemmed' (gravel top)
  const g = new THREE.Group(); const r = rng(s.seed ?? 7); const n = s.count ?? 220, sz = s.size ?? 1;
  const cols = s.cols ?? 6, rows = s.rows ?? 2, sp = (s.spacing ?? 2.8) * sz, seq = s.seq ?? 0.0;
  const slow = s.slowmo === true ? 0.3 : (s.slowmo || 1);
  const holes = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i - (cols - 1) / 2) * sp, z = (j - (rows - 1) / 2) * sp * 1.3;
    const hg = new THREE.Group(); hg.position.set(x, 0, z); g.add(hg);
    hg.add(cyl(0.22 * sz, 0.22 * sz, 0.06, mat(0x1a1a1a), 12));
    const st = s.hole_state ?? 'open';
    if (st === 'charged') { const c = cyl(0.2 * sz, 0.2 * sz, 0.1, mat(0xff7a1a, { emissive: 0x662200 }), 12); c.position.y = 0.05; hg.add(c); }
    if (st === 'stemmed') { const c = mesh(new THREE.ConeGeometry(0.4 * sz, 0.3 * sz, 8), mat(0x9a948a, { flat: true })); c.position.y = 0.15 * sz; hg.add(c); }
    // wire between holes (detonating line)
    if (s.wires !== false && i < cols - 1) { const w = box(sp, 0.03, 0.03, mat(0xffd000, { emissive: 0x554400 }), sp / 2, 0.05, 0); hg.add(w); }
    holes.push({ hg, x, z, order: (cols - 1 - i) + j * cols * 0.35 });
  }
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.6 * sz, 0), mat(s.rock ?? 0x7d6a58, { flat: true }), n);
  rocks.castShadow = true; g.add(rocks);
  const vel = []; for (let i = 0; i < n; i++) { const h = holes[i % holes.length]; const a = r() * Math.PI * 2, up = 6 + r() * 16; const out = 2 + r() * 8; vel.push([Math.cos(a) * out * 0.6 + (s.push ?? 6), up, Math.sin(a) * out * 0.6, r() * 5, r(), h]); }
  const dust = []; const dm = new THREE.MeshStandardMaterial({ color: s.dust ?? 0xb59d80, transparent: true, opacity: 0.8, roughness: 1, depthWrite: false });
  holes.forEach((h) => { for (let k = 0; k < 3; k++) { const d = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), dm.clone()); d.userData = { h, dx: (r() - 0.5) * 2, sp: 0.6 + r(), up: 0.3 + r() * 1.2 }; g.add(d); dust.push(d); } });
  const fires = holes.map((h) => { const f = new THREE.Mesh(new THREE.SphereGeometry(0.9 * sz, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9 })); f.position.set(h.x, 0.6 * sz, h.z); f.visible = false; g.add(f); return f; });
  const flash = new THREE.PointLight(0xffaa55, 0, 80 * sz, 1.5); flash.position.y = 4; g.add(flash);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  return {
    group: g, update(p, t) {
      const t0 = (s.at ?? 0.3) * ctx_dur(); const T = (t - t0) * slow; // blast-time (slowed)
      const fireT = (h) => h.order * seq;
      holes.forEach((h, i) => { const tt = T - fireT(h); h.hg.visible = tt < 0; const f = fires[i]; f.visible = tt >= 0 && tt < 0.25; if (f.visible) { f.scale.setScalar(0.5 + tt * 8); f.material.opacity = 0.9 * (1 - tt / 0.25); } });
      for (let i = 0; i < n; i++) {
        const [vx, vy, vz, spin, dl, h] = vel[i]; const tt = T - fireT(h) - dl * 0.06;
        if (tt < 0) { m4.makeScale(0.0001, 0.0001, 0.0001); }
        else {
          let y = vy * tt - 4.9 * tt * tt; let k = 1; if (y < 0) { y = 0; k = 0; }
          const tl = k ? tt : Math.max(vy / 4.9, 0);
          e.set(spin * tl, spin * 0.7 * tl, 0); q.setFromEuler(e);
          m4.compose(new V3(h.x + vx * tl * sz, y * sz + 0.5, h.z + vz * tl * sz), q, new V3(1, 1, 1).multiplyScalar(0.5 + dl));
        }
        rocks.setMatrixAt(i, m4);
      }
      rocks.instanceMatrix.needsUpdate = true;
      dust.forEach((d) => {
        const u = d.userData; const tt = T - fireT(u.h); if (tt < 0) { d.visible = false; return; } d.visible = true;
        const k = 1 - Math.exp(-tt * 1.4 * u.sp);
        const sc = (1.2 + 5 * k) * sz; d.scale.setScalar(sc); d.position.set(u.h.x + u.dx + k * 3 * sz, sc * 0.6 + u.up * k * 8 * sz, u.h.z);
        d.material.opacity = 0.85 * Math.exp(-tt * 0.15);
      });
      const first = Math.max(0, T); flash.intensity = T >= 0 ? 3000 * sz * Math.exp(-((T % Math.max(seq, 0.05)) * 10)) * (T < holes.length * seq + 0.3 ? 1 : 0) : 0;
    },
  };
};
let _dur = 5; const ctx_dur = () => _dur;

F.ore_pile = (s) => {
  const g = new THREE.Group(); const r = s.radius ?? 8, h = s.h ?? r * 0.7;
  const geo = new THREE.ConeGeometry(r, h, 14, 4); const pos = geo.attributes.position; const rr = rng(s.seed ?? 3);
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < h / 2 - 0.01) { pos.setX(i, pos.getX(i) * (0.9 + rr() * 0.2)); pos.setZ(i, pos.getZ(i) * (0.9 + rr() * 0.2)); }
  geo.computeVertexNormals(); const m = mesh(geo, mat(s.color ?? 0x8b4a2b, { flat: true, rough: 1 })); m.position.y = h / 2; g.add(m);
  return { group: g, update(p) { if (s.anim === 'grow') { const k = 0.2 + 0.8 * p; m.scale.set(k, k, k); m.position.y = (h / 2) * k; } } };
};

F.conveyor = (s) => {
  const g = new THREE.Group(); const L = s.length ?? 40, inc = (s.incline ?? 12) * DEG, hgt = s.h ?? 2;
  const belt = new THREE.Group(); belt.rotation.z = inc; belt.position.y = hgt; g.add(belt);
  belt.add(box(L, 0.3, 1.4, mat(0x222222), L / 2, 0, 0));
  belt.add(box(L, 0.5, 0.15, mat(C.cat), L / 2, 0.1, 0.8)); belt.add(box(L, 0.5, 0.15, mat(C.cat), L / 2, 0.1, -0.8));
  for (let x = 2; x < L; x += 6) { const y = hgt + Math.sin(inc) * x; const leg = box(0.3, y, 0.3, mat(C.steelDark), x * Math.cos(inc), y / 2, 0); g.add(leg); }
  const n = Math.floor(L / 1.6); const lumps = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.35, 0), mat(s.color ?? 0x8b4a2b, { flat: true }), n); belt.add(lumps);
  const m4 = new THREE.Matrix4();
  return { group: g, update(p, t) { for (let i = 0; i < n; i++) { const x = (i * 1.6 + t * (s.speed ?? 3)) % L; m4.makeTranslation(x, 0.4, ((i * 37) % 7 - 3) * 0.12); lumps.setMatrixAt(i, m4); } lumps.instanceMatrix.needsUpdate = true; } };
};

F.factory = (s, ctx) => {
  const g = new THREE.Group(); const w = s.w ?? 40, d = s.d ?? 24, h = s.h ?? 14;
  g.add(box(w, h, d, mat(s.color ?? 0xb7bfc6, { metal: 0.3, rough: 0.6 }), 0, h / 2, 0));
  const roof = mesh(new THREE.CylinderGeometry(d / 2, d / 2, w, 20, 1, false, 0, Math.PI), mat(0x8d969e, { metal: 0.4 })); roof.rotation.z = Math.PI / 2; roof.rotation.y = 0; roof.scale.set(1, 1, 0.35); roof.position.y = h; g.add(roof);
  const stacks = []; for (let i = 0; i < (s.chimneys ?? 3); i++) { const c = cyl(1.4, 1.8, h * 2.6, mat(0xd8d2c8), 16); c.position.set(-w / 2 + 6 + i * 7, h * 1.3, -d / 2 - 3); g.add(c); stacks.push(c); c.add(box(3.7, 1.2, 3.7, mat(C.red), 0, h * 1.1, 0)); }
  const smoke = []; const sm = new THREE.MeshStandardMaterial({ color: 0xe8e4de, transparent: true, opacity: 0.55, depthWrite: false, roughness: 1 });
  stacks.forEach((c, i) => { for (let k = 0; k < 8; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), sm.clone()); m.userData = { c, k }; g.add(m); smoke.push(m); } });
  if (ctx.night) for (let i = 0; i < 8; i++) g.add(box(2, 1.2, 0.1, mat(0xffd27a, { emissive: 0xffb84d, ei: 1.5 }), -w / 2 + 4 + i * (w - 8) / 7, h * 0.6, d / 2 + 0.06));
  return { group: g, update(p, t) { smoke.forEach((m) => { const { c, k } = m.userData; const ph = (t * 0.25 + k / 8) % 1; m.position.set(c.position.x + ph * 8, h * 2.6 + ph * 18, c.position.z); m.scale.setScalar(1 + ph * 3.5); m.material.opacity = 0.55 * (1 - ph); }); } };
};

F.trees = (s) => {
  const g = new THREE.Group(); const r = rng(s.seed ?? 11); const n = s.count ?? 40; const [ax, az] = s.area ?? [120, 120]; const hole = s.clear ?? 0;
  const tg = new THREE.ConeGeometry(2.2, 6, 7); tg.translate(0, 5, 0); const kg = new THREE.CylinderGeometry(0.3, 0.4, 2.5, 6); kg.translate(0, 1.2, 0);
  const crowns = new THREE.InstancedMesh(tg, mat(s.color ?? 0x4f7a32, { flat: true }), n), trunks = new THREE.InstancedMesh(kg, mat(0x6b4a2f), n);
  crowns.castShadow = trunks.castShadow = true;
  const m4 = new THREE.Matrix4(); let i = 0, guard = 0;
  while (i < n && guard++ < n * 20) { const x = (r() - 0.5) * ax, z = (r() - 0.5) * az; if (Math.hypot(x, z) < hole) continue; const sc = 0.7 + r() * 0.8; m4.compose(new V3(x, 0, z), new THREE.Quaternion(), new V3(sc, sc, sc)); crowns.setMatrixAt(i, m4); trunks.setMatrixAt(i, m4); i++; }
  crowns.count = trunks.count = i; g.add(crowns, trunks);
  if (!s.anim) return { group: g, update() {} };
  // anim fell: trees topple one after another from -x to +x (fall_dir deg). anim grow: saplings grow up staggered
  const base = []; for (let k = 0; k < i; k++) { crowns.getMatrixAt(k, m4); const p0 = new V3(), q0 = new THREE.Quaternion(), s0 = new V3(); m4.decompose(p0, q0, s0); base.push({ p: p0, s: s0.x, o: (p0.x / ax + 0.5) * 0.8 + r() * 0.15 }); }
  const fd = (s.fall_dir ?? 0) * DEG; const axis = new V3(Math.sin(fd), 0, Math.cos(fd));
  return { group: g, update(p) {
    base.forEach((b, k) => {
      let q = new THREE.Quaternion(), sc = b.s;
      if (s.anim === 'fell') { const f = easeIO((p - b.o) / 0.12); q.setFromAxisAngle(axis, -f * Math.PI / 2 * 0.96); }
      else if (s.anim === 'grow') { const f = easeIO((p - b.o * 0.6) / 0.4); sc = Math.max(b.s * f, 0.001); }
      m4.compose(b.p, q, new V3(sc, sc, sc)); crowns.setMatrixAt(k, m4); trunks.setMatrixAt(k, m4);
    });
    crowns.instanceMatrix.needsUpdate = trunks.instanceMatrix.needsUpdate = true;
  } };
};

F.city = (s, ctx) => {
  const g = new THREE.Group(); const r = rng(s.seed ?? 5); const n = s.count ?? 60; const [ax, az] = s.area ?? [300, 300]; const hole = s.clear ?? 50;
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
  const cols = [0xd9d4cc, 0xbfc7cf, 0xa9b4bf, 0xe6ddd0, 0x9aa6b2];
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, emissive: ctx.night ? 0x332200 : 0 }), n); im.castShadow = true; im.receiveShadow = true;
  const m4 = new THREE.Matrix4(); let i = 0, guard = 0;
  while (i < n && guard++ < n * 30) { const x = (r() - 0.5) * ax, z = (r() - 0.5) * az; if (Math.hypot(x, z) < hole) continue; const w = 10 + r() * 16, h = 12 + r() ** 2 * (s.max_h ?? 90); m4.compose(new V3(x, 0, z), new THREE.Quaternion(), new V3(w, h, w * (0.7 + r() * 0.6))); im.setMatrixAt(i, m4); im.setColorAt(i, new THREE.Color(cols[i % cols.length])); i++; }
  im.count = i; g.add(im); return { group: g, update() {} };
};

F.road = (s) => {
  const g = new THREE.Group(); const L = s.length ?? 100, w = s.w ?? 10;
  g.add(box(L, 0.1, w, mat(C.road, { rough: 0.95 }), 0, 0.05, 0));
  for (let x = -L / 2 + 2; x < L / 2; x += 8) g.add(box(4, 0.02, 0.25, mat(0xf2f2f2), x, 0.11, 0));
  return { group: g, update() {} };
};

F.pile = (s, ctx) => {
  // piles driven into the ground. In the cutaway world they show below ground.
  const g = new THREE.Group(); const n = s.count ?? 4, sp = s.spacing ?? 6, len = s.length ?? 20, r = s.radius ?? 0.5;
  const piles = []; for (let i = 0; i < n; i++) { const p = cyl(r, r, len, mat(C.concrete, { rough: 0.8 }), 16); p.position.set((i - (n - 1) / 2) * sp, 0, 0); g.add(p); piles.push(p); }
  const rig = new THREE.Group(); g.add(rig);
  rig.add(box(5, 1.4, 4, mat(s.color ?? C.cat), -2.2, 1.2, 0)); rig.add(box(5.5, 0.9, 4.2, mat(C.dark), -2.2, 0.45, 0));
  rig.add(box(0.8, len + 6, 0.8, mat(C.cat), 0, (len + 6) / 2 + 1, 0));
  const hammer = box(1.4, 3, 1.4, mat(C.dark), 0, 0, 0); rig.add(hammer);
  return {
    group: g, update(p, t) {
      const per = 1 / n;
      piles.forEach((pl, i) => { const q = clamp((p - i * per) / per); const depth = s.anim === 'drive' ? easeIO(q) : 1; pl.position.y = len / 2 + 1 - depth * len; });
      const cur = Math.min(n - 1, Math.floor(p * n)); rig.position.x = piles[cur].position.x;
      const top = piles[cur].position.y + len / 2; hammer.position.y = top + 1.6 + Math.abs(Math.sin(t * 5)) * 1.2;
    },
  };
};

F.column = (s) => {
  // reinforced concrete column cutaway: rebar cage + concrete pour rising (transparent shell)
  const g = new THREE.Group(); const w = s.w ?? 1.2, h = s.h ?? 6; const n = 3;
  const rb = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i % (n - 1) && j % (n - 1)) continue; const x = -w * 0.38 + (i * w * 0.76) / (n - 1), z = -w * 0.38 + (j * w * 0.76) / (n - 1); rb.push(beamGeo(new V3(x, 0, z), new V3(x, h + 0.8, z), 0.06)); }
  for (let y = 0.2; y < h; y += 0.3) { const a = w * 0.4; for (const [p0, p1] of [[[-a, -a], [a, -a]], [[a, -a], [a, a]], [[a, a], [-a, a]], [[-a, a], [-a, -a]]]) rb.push(beamGeo(new V3(p0[0], y, p0[1]), new V3(p1[0], y, p1[1]), 0.03)); }
  g.add(mesh(mergeGeometries(rb), mat(C.rebar, { metal: 0.6, rough: 0.5 })));
  const form = box(w + 0.1, h, w + 0.1, mat(0x9a6b3a, { opacity: 0.18 }), 0, h / 2, 0); form.castShadow = false; g.add(form);
  const conc = box(w, h, w, mat(0xa9a49b, { rough: 0.95 }), 0, h / 2, 0); conc.geometry.translate(0, -h / 2 + h / 2, 0); g.add(conc);
  conc.geometry = new THREE.BoxGeometry(w, h, w).translate(0, h / 2, 0); conc.position.y = 0;
  return { group: g, update(p) { const q = s.anim === 'pour' ? easeIO(p) : (s.filled ?? 0); conc.visible = q > 0.01; conc.scale.y = Math.max(q, 0.001); } };
};

F.dimension = (s) => {
  // vertical measurement: line from pos up to h, with a label
  const g = new THREE.Group(); const h = s.h ?? 10;
  const line = box(0.12 * (s.thick ?? 1), 1, 0.12 * (s.thick ?? 1), mat(0xffc400, { emissive: 0xffc400, ei: 0.6 }), 0, 0, 0); line.geometry.translate(0, 0.5, 0); line.castShadow = false; g.add(line);
  const t0 = box(1.4 * (s.thick ?? 1), 0.12, 0.12, line.material, 0, 0, 0); const t1 = t0.clone(); g.add(t0, t1); t0.castShadow = t1.castShadow = false;
  const lab = textSprite(s.label ?? `${h} m`, { size: s.label_size ?? h * 0.12 + 1 }); g.add(lab);
  return { group: g, update(p) { const q = s.anim === 'grow' ? easeIO(p / 0.7) : 1; line.scale.y = Math.max(h * q, 0.01); t1.position.y = h * q; lab.position.set(s.label_side ?? 0, h * q + (s.label_size ?? h * 0.12 + 1) * 0.7, 0); lab.visible = q > 0.6; } };
};

F.label = (s) => { const g = new THREE.Group(); const l = textSprite(s.text, { size: s.size ?? 3, color: s.color, bg: s.bg }); g.add(l); return { group: g, update(p) { l.visible = p >= (s.show_at ?? 0); } }; };

F.dam = (s) => {
  const g = new THREE.Group(); const L = s.length ?? 120, h = s.h ?? 40;
  const sh = new THREE.Shape(); sh.moveTo(-h * 0.45, 0); sh.lineTo(h * 0.2, 0); sh.lineTo(-h * 0.05, h); sh.lineTo(-h * 0.15, h); sh.lineTo(-h * 0.45, 0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false }); geo.translate(0, 0, -L / 2);
  const dm = mesh(geo, mat(C.concrete, { rough: 0.9 })); g.add(dm);
  const water = box(160, h * 0.85, L, mat(C.water, { rough: 0.15, metal: 0.2, opacity: 0.92 }), -80 - h * 0.3, h * 0.42, 0); g.add(water);
  const sp = box(h * 0.8, 0.6, 14, mat(0xd8f0ff, { opacity: 0.7, emissive: 0x88aacc, ei: 0.3 })); sp.position.set(h * 0.2, h * 0.3, 0); sp.rotation.z = -1.05; g.add(sp);
  return { group: g, update(p) { if (s.anim === 'build') { dm.scale.y = Math.max(easeIO(p), 0.001); water.scale.y = Math.max(clamp((p - 0.6) / 0.4), 0.001); water.position.y = h * 0.42 * water.scale.y; sp.visible = p > 0.95; } else sp.visible = s.spill !== false; } };
};

F.base_isolator = (s) => {
  // building on rubber bearings; anim quake: ground shakes, building sways less
  const g = new THREE.Group(); const ground = new THREE.Group(); g.add(ground);
  ground.add(box(30, 2, 24, mat(C.concreteDark), 0, -1, 0));
  const isos = []; for (const x of [-10, 0, 10]) for (const z of [-7, 7]) { const c = cyl(1.2, 1.2, 1.4, mat(0x222222, { rough: 0.8 }), 20); c.position.set(x, 0.7, z); g.add(c); isos.push(c); }
  const bld = new THREE.Group(); bld.position.y = 1.4; g.add(bld);
  const b = F.building({ floors: s.floors ?? 8, w: 26, d: 20 }, { night: false }); bld.add(b.group); b.update(1);
  return { group: g, update(p, t) { const on = s.anim === 'quake' ? smooth(p / 0.15) * (1 - smooth((p - 0.85) / 0.15)) : 0; const gx = Math.sin(t * 14) * 0.9 * on + Math.sin(t * 9.3) * 0.5 * on; ground.position.x = gx; isos.forEach((c) => { c.position.x = Math.round(c.position.x / 10) * 10 + gx * 0.5; c.rotation.z = -gx * 0.04; }); bld.position.x = gx * 0.12; } };
};


F.zone = (s) => {
  // translucent warning area on the ground (blind spot, danger zone)
  const g = new THREE.Group(); const w = s.w ?? 10, d = s.d ?? 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: s.color ?? 0xff3b2f, transparent: true, opacity: 0.45, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.14; g.add(m);
  return { group: g, update(p, t) { m.material.opacity = (s.anim === 'pulse' ? 0.3 + 0.2 * Math.sin(t * 5) : 0.45) * smooth(p / 0.15); } };
};

F.flag = (s) => {
  // safety whip flag mounted on light vehicles in mines (tall pole, flag + beacon)
  const g = new THREE.Group(); const h = s.h ?? 4.2;
  const pole = cyl(0.04, 0.05, h, mat(0xf2f2f2), 8); pole.position.y = 1.4 + h / 2; g.add(pole);
  const fl = box(0.02, 0.5, 0.75, mat(s.color ?? 0xff5a00, { emissive: 0x662200 }), 0, 1.4 + h - 0.3, -0.4); g.add(fl);
  const bc = mesh(new THREE.SphereGeometry(0.12, 10, 8), mat(0xffa000, { emissive: 0xff8800, ei: 2 })); bc.position.y = 1.4 + h + 0.1; g.add(bc);
  return { group: g, update(p, t) { fl.rotation.y = Math.sin(t * 6) * 0.25; bc.material.emissiveIntensity = Math.sin(t * 9) > 0 ? 3 : 0.3; } };
};

// ---------------------------------------------------------------- road building (pengaspalan)
// layer tops (m, exaggerated for visibility): sub 0, lpb 0.35, lpa 0.65, prime 0.67, acbc 0.83, acwc 0.95
const ROAD_LAYERS = [
  ['sub', -0.6, 0, 0x8a5a36, 'TANAH DASAR'], ['lpb', 0, 0.35, 0x8f8475, 'LPB'], ['lpa', 0.35, 0.65, 0xb3aa9c, 'LPA'],
  ['prime', 0.65, 0.67, 0x3a2a1c, 'PRIME COAT'], ['acbc', 0.67, 0.83, 0x2e2e31, 'AC-BC'], ['acwc', 0.83, 0.95, 0x1d1d20, 'AC-WC'],
];
F.road_layers = (s) => {
  // a road section along x. `layers`: finished layers; `build`: the layer being laid (front advances with progress).
  const g = new THREE.Group(); const L = s.length ?? 80, Wd = s.w ?? 7; const done = new Set(s.layers ?? ['sub']);
  const parts = []; const tags = [];
  ROAD_LAYERS.forEach(([name, y0, y1, col, tag], i) => {
    if (!done.has(name) && s.build !== name) return;
    const w = Wd + (ROAD_LAYERS.length - i) * 0.35;
    const m = mesh(new THREE.BoxGeometry(1, y1 - y0, w), mat(col, { rough: name === 'prime' ? 0.25 : 0.95, metal: name === 'prime' ? 0.2 : 0 }));
    m.geometry.translate(0.5, (y0 + y1) / 2, 0); m.position.x = -L / 2; m.scale.x = L; g.add(m);
    parts.push({ name, m });
    if (s.tags && (done.has(name) || s.build === name)) { const tg = textSprite(tag, { size: s.tag_size ?? 0.55 }); tg.position.set(-L / 2 - 0.4, (y0 + y1) / 2, (i % 2 ? 1 : -1) * (Wd / 2 - 0.6)); tg.center.set(i % 2 ? 0 : 1, 0.5); tg.position.y *= (s.ey ?? 1); tg.userData.tag = true; tags.push(tg); }
  });
  // vertical exaggeration for cross-section shots (tags are kept outside so they are not stretched)
  const body = new THREE.Group(); body.scale.y = s.ey ?? 1; [...g.children].forEach((c) => body.add(c)); g.add(body); tags.forEach((t) => g.add(t));
  const marks = [];
  if (done.has('marking') || s.build === 'marking') {
    const top = 0.96; const mm = mat(0xf4f4f0, { emissive: 0x333333 });
    for (let x = -L / 2 + 1; x < L / 2 - 2; x += 6) { const d = box(3, 0.02, 0.15, mm, x + 1.5, top, 0); body.add(d); marks.push(d); }
    for (const z of [-Wd / 2 + 0.3, Wd / 2 - 0.3]) { const e = box(1, 0.02, 0.15, mm, 0, top, z); e.geometry.translate(0.5, 0, 0); e.position.x = -L / 2; e.scale.x = L; body.add(e); marks.push(e); }
  }
  return {
    group: g, update(p) {
      const front = -L / 2 + L * clamp(p);
      for (const { name, m } of parts) if (name === s.build) { m.scale.x = Math.max(front + L / 2, 0.01); m.visible = p > 0.001; }
      if (s.build === 'marking') marks.forEach((d) => { if (d.scale.x > 1.5) d.scale.x = Math.max(front + L / 2, 0.01); else d.visible = d.position.x < front; });
    },
  };
};

function shuttle(s, g, t, extra) {
  // moves back and forth between pos and `to` (period s), returns signed speed sign
  if (!s.to) return 0; const P = s.period ?? 6; const a = new V3(...s.pos), b = new V3(...s.to);
  const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * (t + (s.phase ?? 0))) / P); g.position.lerpVectors(a, b, k);
  return Math.sin((2 * Math.PI * (t + (s.phase ?? 0))) / P) * a.distanceTo(b) * Math.PI / P;
}
function moveAlong(s, g, p) { if (!s.to) return; g.position.lerpVectors(new V3(...s.pos), new V3(...s.to), s.ease === false ? p : easeIO(p)); }

F.roller = (s) => {
  // kind: tandem (2 steel drums), pneumatic (rubber tyres), vibro (single drum soil compactor). anim: shuttle | drive
  const g = new THREE.Group(); const kind = s.kind ?? 'tandem'; const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const steel = mat(0x9aa1a8, { metal: 0.7, rough: 0.3 });
  const spin = [];
  const drum = (x, r, w) => { const d = cyl(r, r, w, steel, 28); d.rotation.x = Math.PI / 2; d.position.set(x, r, 0); g.add(d); spin.push([d, r]); g.add(box(0.25, r * 1.3, w + 0.3, yel, x, r * 1.25, 0)); };
  if (kind === 'tandem') { drum(1.5, 0.6, 1.7); drum(-1.5, 0.6, 1.7); g.add(box(2.6, 0.9, 1.6, yel, 0, 1.3, 0)); }
  else if (kind === 'vibro') { drum(1.9, 0.8, 2.1); g.add(box(1.2, 1.0, 2.0, yel, 0.9, 1.6, 0)); g.add(box(2.6, 1.2, 1.9, yel, -1.2, 1.5, 0));
    for (const z of [-0.95, 0.95]) { const t = cyl(0.75, 0.75, 0.55, mat(C.tire, { rough: 0.95 }), 24); t.rotation.x = Math.PI / 2; t.position.set(-1.4, 0.75, z); g.add(t); spin.push([t, 0.75]); } }
  else { for (const [x, n] of [[1.3, 4], [-1.3, 3]]) for (let i = 0; i < n; i++) { const t = cyl(0.5, 0.5, 0.32, mat(C.tire, { rough: 0.95 }), 20); t.rotation.x = Math.PI / 2; t.position.set(x, 0.5, -0.8 + (1.6 * i) / (n - 1)); g.add(t); spin.push([t, 0.5]); } g.add(box(3.6, 1.0, 2.0, yel, 0, 1.3, 0)); }
  // operator platform + canopy
  const cx = kind === 'vibro' ? -1.2 : 0; const top = kind === 'vibro' ? 2.1 : 1.75;
  g.add(box(0.5, 0.8, 0.5, mat(C.dark), cx, top + 0.4, 0));
  for (const [dx, dz] of [[-0.6, -0.7], [0.6, -0.7], [-0.6, 0.7], [0.6, 0.7]]) g.add(box(0.08, 1.6, 0.08, mat(C.dark), cx + dx, top + 0.8, dz));
  g.add(box(1.5, 0.1, 1.7, yel, cx, top + 1.6, 0));
  const beacon = mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(0xffa000, { emissive: 0xff8800, ei: 2 })); beacon.position.set(cx, top + 1.72, 0); g.add(beacon);
  let last = 0;
  return { group: g, update(p, t) {
    if (s.anim === 'shuttle') shuttle(s, g, t); else if (s.anim === 'drive') moveAlong(s, g, p);
    const x = g.position.x; spin.forEach(([o, r]) => { o.rotation.y = -x / r; }); last = x;
    if (s.vibrate !== false && kind !== 'pneumatic') g.position.y = (s.pos[1] ?? 0) + Math.sin(t * 90) * 0.012;
    beacon.material.emissiveIntensity = Math.sin(t * 8) > 0 ? 3 : 0.3;
  } };
};

F.grader = (s) => {
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark);
  const wheels = [];
  for (const x of [3.9, -1.8, -3.3]) for (const z of [-1.05, 1.05]) { const w = cyl(0.65, 0.65, 0.45, mat(C.tire, { rough: 0.95 }), 22); w.rotation.x = Math.PI / 2; w.position.set(x, 0.65, z); g.add(w); wheels.push(w); }
  g.add(box(5.2, 0.45, 0.5, yel, 1.6, 1.55, 0)); // long front frame
  g.add(box(1.0, 0.6, 1.9, yel, 3.9, 1.2, 0));
  g.add(box(3.2, 1.3, 1.9, yel, -2.6, 1.55, 0)); // engine
  g.add(box(1.5, 1.6, 1.7, yel, -0.9, 2.6, 0)); // cab
  g.add(box(1.3, 1.0, 0.04, mat(C.glass, { rough: 0.1, metal: 0.3 }), -0.9, 2.8, 0.87));
  g.add(box(0.04, 1.0, 1.4, mat(C.glass, { rough: 0.1, metal: 0.3 }), -0.14, 2.8, 0));
  const blade = box(0.25, 0.6, 3.6, mat(0x555a60, { metal: 0.5 }), 1.2, 0.35, 0); blade.rotation.y = 0.45; g.add(blade);
  g.add(box(0.3, 0.9, 0.3, yel, 1.2, 0.95, 0));
  return { group: g, update(p, t) { if (s.anim === 'shuttle') shuttle(s, g, t); else moveAlong(s, g, p); wheels.forEach((w) => (w.rotation.y = -g.position.x / 0.65)); } };
};

F.paver = (s) => {
  // asphalt finisher: hopper at the front (+x), screed at the back spreading the mat. Moves with `to` (keep ease:false).
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark); const W = s.screed_w ?? 7;
  for (const z of [-1.0, 1.0]) g.add(box(3.6, 0.7, 0.55, dk, 0.4, 0.35, z));
  g.add(box(3.4, 1.2, 2.6, yel, 0.2, 1.2, 0));
  // hopper (open box) at the front
  const hm = mat(s.color ?? C.cat, { rough: 0.5, side: THREE.DoubleSide });
  g.add(box(1.8, 0.12, 2.8, dk, 2.8, 1.0, 0)); g.add(box(1.8, 0.9, 0.1, hm, 2.8, 1.45, 1.45)); g.add(box(1.8, 0.9, 0.1, hm, 2.8, 1.45, -1.45));
  const mixload = box(1.6, 0.5, 2.6, mat(0x262628, { rough: 1 }), 2.8, 1.3, 0); g.add(mixload);
  // operator deck + canopy
  g.add(box(1.4, 0.15, 3.0, dk, -1.2, 1.9, 0));
  g.add(box(0.5, 0.9, 0.5, dk, -1.0, 2.4, 0.6));
  for (const [dx, dz] of [[-1.8, -1.4], [-0.6, -1.4], [-1.8, 1.4], [-0.6, 1.4]]) g.add(box(0.08, 1.8, 0.08, dk, dx, 2.8, dz));
  g.add(box(1.6, 0.1, 3.2, yel, -1.2, 3.7, 0));
  // screed at the back, as wide as the road
  g.add(box(1.0, 0.55, W, mat(0x3d3f44, { metal: 0.4 }), -2.3, 0.4, 0));
  g.add(box(0.15, 0.7, W, yel, -1.75, 0.6, 0));
  const augers = []; for (const z of [-1, 1]) { const a = cyl(0.18, 0.18, W / 2 - 1.3, mat(C.steel, { metal: 0.7 }), 10); a.rotation.x = Math.PI / 2; a.position.set(-1.6, 0.25, z * (W / 4 + 0.65)); g.add(a); augers.push(a); }
  const heat = []; const hmM = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false });
  for (let k = 0; k < 8; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), hmM.clone()); m.userData.k = k; g.add(m); heat.push(m); }
  return { group: g, update(p, t) {
    moveAlong({ ...s, ease: s.ease ?? false }, g, p); augers.forEach((a) => (a.rotation.y = t * 6));
    heat.forEach((m) => { const k = m.userData.k, ph = (t * 0.4 + k / 8) % 1; m.position.set(-3.2 - ph * 2, 0.5 + ph * 2.5, ((k * 0.53) % 1 - 0.5) * W * 0.8); m.scale.setScalar(0.6 + ph * 2); m.material.opacity = 0.3 * (1 - ph); });
  } };
};

F.sprayer = (s) => {
  // asphalt distributor (or water tanker with color): tank truck with a spray bar at the back
  const g = new THREE.Group(); const dk = mat(C.dark);
  const wheels = []; for (const x of [2.4, -1.4, -2.6]) for (const z of [-1.0, 1.0]) { const w = cyl(0.5, 0.5, 0.35, mat(C.tire), 20); w.rotation.x = Math.PI / 2; w.position.set(x, 0.5, z); g.add(w); wheels.push(w); }
  g.add(box(7, 0.35, 1.2, dk, 0, 0.9, 0));
  g.add(box(1.8, 2.0, 2.4, mat(s.cab ?? 0xe8e8e8), 2.7, 1.9, 0)); g.add(box(0.05, 0.8, 2.1, mat(C.glass, { rough: 0.1 }), 3.62, 2.3, 0));
  const tank = cyl(1.05, 1.05, 4.6, mat(s.color ?? 0x2b2b2e, { metal: 0.5, rough: 0.35 }), 24); tank.rotation.z = Math.PI / 2; tank.position.set(-0.6, 2.1, 0); g.add(tank);
  g.add(box(0.15, 0.15, 2.8, mat(C.steel, { metal: 0.6 }), -3.3, 0.6, 0));
  const spray = []; const sm = new THREE.MeshStandardMaterial({ color: s.spray_color ?? 0x3a2a1c, transparent: true, opacity: 0.55, depthWrite: false });
  for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 8, 1, true), sm); c.position.set(-3.3, 0.28, -1.3 + i * 0.325); g.add(c); spray.push(c); }
  return { group: g, update(p, t) { moveAlong({ ...s, ease: s.ease ?? false }, g, p); wheels.forEach((w) => (w.rotation.y = -g.position.x / 0.5)); const on = s.anim !== 'idle' && p > 0.01 && p < 0.999; spray.forEach((c, i) => { c.visible = on; c.scale.y = 0.85 + 0.15 * Math.sin(t * 30 + i); }); } };
};

F.amp = (s, ctx) => {
  // asphalt mixing plant: cold bins -> conveyor -> rotating dryer drum -> hot elevator -> mixing tower -> truck below
  const g = new THREE.Group(); const yel = mat(s.color ?? 0x2f6db5, { metal: 0.3, rough: 0.5 }); const grey = mat(0xb9bec4, { metal: 0.3 });
  for (let i = 0; i < 4; i++) { const b = mesh(new THREE.CylinderGeometry(2.2, 0.7, 3, 4), mat(C.cat, { flat: true })); b.rotation.y = Math.PI / 4; b.position.set(-26 + i * 5, 4.2, 0); g.add(b); g.add(box(0.3, 2.7, 0.3, mat(C.dark), -26 + i * 5, 1.35, 0)); }
  const conv = box(22, 0.4, 1.0, mat(C.dark), -12, 3.5, -4); conv.rotation.z = 0.12; g.add(conv);
  const drum = cyl(1.6, 1.6, 11, grey, 24); drum.rotation.z = Math.PI / 2 + 0.07; drum.position.set(-2, 4.2, -6); g.add(drum);
  for (const x of [-5, 1]) g.add(box(0.8, 3.0, 3.0, yel, x, 1.5, -6));
  const elev = box(1.2, 18, 1.2, yel, 5.5, 9, -6); g.add(elev);
  g.add(box(6, 6, 6, yel, 8, 15, -1)); g.add(box(5, 3, 5, grey, 8, 10.5, -1));
  for (const x of [5.6, 10.4]) for (const z of [-3.4, 1.4]) g.add(box(0.5, 9, 0.5, yel, x, 4.5, z));
  g.add(box(3.4, 4, 3.4, grey, 16, 12, -1)); for (const x of [14.6, 17.4]) g.add(box(0.4, 10, 0.4, grey, x, 5, -1));
  const stack = cyl(0.9, 1.1, 20, grey, 16); stack.position.set(-8, 10, -12); g.add(stack); g.add(box(8, 5, 4, grey, -8, 2.5, -12));
  const smoke = []; const sm = new THREE.MeshStandardMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.5, depthWrite: false, roughness: 1 });
  for (let k = 0; k < 10; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 1), sm.clone()); m.userData.k = k; g.add(m); smoke.push(m); }
  return { group: g, update(p, t) { drum.rotation.y = t * 1.5; smoke.forEach((m) => { const ph = (t * 0.22 + m.userData.k / 10) % 1; m.position.set(-8 + ph * 6, 20 + ph * 14, -12); m.scale.setScalar(1 + ph * 3); m.material.opacity = 0.5 * (1 - ph); }); } };
};

F.cones = (s) => {
  const g = new THREE.Group(); const n = s.count ?? 10, sp = s.spacing ?? 4;
  for (let i = 0; i < n; i++) { const c = mesh(new THREE.ConeGeometry(0.22, 0.75, 12), mat(0xff5a00)); c.position.set(i * sp, 0.37, 0); g.add(c); g.add(box(0.12, 0.02, 0.4, mat(0xffffff, { emissive: 0x666666 }), i * sp, 0.42, 0)); g.add(box(0.5, 0.06, 0.5, mat(0x222222), i * sp, 0.03, 0)); }
  return { group: g, update() {} };
};

// ---------------------------------------------------------------- concrete (pengecoran)
F.mixer_truck = (s) => {
  // truk molen: rotating drum, chute at the back (−x). `to` to drive, `anim: "pour"` tilts the chute + shows a concrete stream
  const g = new THREE.Group(); const dk = mat(C.dark);
  const wheels = []; for (const x of [2.9, -1.2, -2.6]) for (const z of [-1.0, 1.0]) { const w = new THREE.Group(); w.position.set(x, 0.55, z); const t = cyl(0.55, 0.55, 0.4, mat(C.tire, { rough: 0.95 }), 22); t.rotation.x = Math.PI / 2; w.add(t); const h = cyl(0.25, 0.25, 0.42, mat(0xd8d8d8), 12); h.rotation.x = Math.PI / 2; w.add(h); g.add(w); wheels.push(w); }
  g.add(box(8, 0.4, 1.3, dk, 0, 1.0, 0));
  g.add(box(1.9, 2.1, 2.45, mat(s.cab ?? 0xf2f2f0), 3.3, 2.1, 0)); g.add(box(0.05, 0.85, 2.15, mat(C.glass, { rough: 0.1 }), 4.26, 2.5, 0));
  g.add(box(0.15, 0.4, 2.3, mat(0x333333), 4.3, 1.4, 0));
  const drumG = new THREE.Group(); drumG.position.set(-0.6, 2.75, 0); drumG.rotation.z = 0.2; g.add(drumG);
  const spin = new THREE.Group(); drumG.add(spin);
  const prof = [[0.35, -3.0], [1.15, -2.1], [1.35, -0.6], [1.35, 0.6], [1.0, 1.9], [0.5, 2.6], [0.45, 2.9]].map(([r, y]) => new THREE.Vector2(r, y));
  const dg = new THREE.LatheGeometry(prof, 28); dg.rotateZ(Math.PI / 2);
  const drum = mesh(dg, mat(s.color ?? 0xe8edf2, { metal: 0.3, rough: 0.45 })); spin.add(drum);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 9; k++) { const x = -2.4 + k * 0.6; const a = k * 0.7 + i * Math.PI; const r = 1.36 - Math.abs(x) * 0.08; const st = box(0.5, 0.18, 0.18, mat(s.stripe ?? 0xd23a2a), x, Math.cos(a) * r, Math.sin(a) * r); st.rotation.x = a; spin.add(st); }
  g.add(box(0.5, 1.6, 0.5, mat(C.steelDark), -3.0, 1.9, 0)); g.add(box(0.5, 1.2, 0.5, mat(C.steelDark), 1.8, 1.8, 0));
  const chute = new THREE.Group(); chute.position.set(-3.6, 2.4, 0); g.add(chute);
  const ch = box(1.8, 0.1, 0.5, mat(0x9aa1a8, { metal: 0.6 })); ch.geometry.translate(-0.9, 0, 0); chute.add(ch);
  const stream = cyl(0.14, 0.2, 1, mat(0x8f8b84, { rough: 1 }), 10); stream.geometry.translate(0, -0.5, 0); stream.position.x = -1.75; chute.add(stream);
  const from = new V3(...(s.pos || [0, 0, 0])); const to = s.to ? new V3(...s.to) : null;
  if (to) g.rotation.y = Math.atan2(-(to.z - from.z), to.x - from.x);
  return { group: g, update(p, t) {
    if (to) { const q = s.ease === false ? p : easeIO(p); g.position.lerpVectors(from, to, q); wheels.forEach((w) => (w.rotation.z = -from.distanceTo(to) * q / 0.55)); }
    spin.rotation.x = t * (s.anim === 'pour' ? -1.6 : 1.0);
    const pour = s.anim === 'pour'; chute.rotation.z = pour ? 0.5 : -0.9; chute.rotation.y = pour ? 0 : 1.2;
    stream.visible = pour; stream.scale.y = pour ? 1.6 + Math.sin(t * 7) * 0.05 : 0.01;
  } };
};

F.slab = (s, ctx) => {
  // elevated floor slab on columns: formwork + rebar mesh, beams under it, concrete pour front advancing along +x
  const g = new THREE.Group(); const w = s.w ?? 20, d = s.d ?? 15, t = s.t ?? 0.12, H = s.h ?? 4, bs = s.beam_spacing ?? 5;
  const bw = 0.3, bd = 0.4; const top = H + t;
  const conc = mat(C.concrete, { rough: 0.95 }); const wet = mat(0x8f8b84, { rough: 0.55 }); const ply = mat(0xb07a45, { rough: 0.9 });
  // columns under the beam grid
  const colG = []; for (let x = -w / 2; x <= w / 2 + 0.01; x += bs) for (const z of [-d / 2, d / 2]) { const c = new THREE.BoxGeometry(0.4, H - bd, 0.4); c.translate(x, (H - bd) / 2, z); colG.push(c); }
  g.add(mesh(mergeGeometries(colG), conc));
  // scaffolding props
  const sg = []; for (let x = -w / 2 + 1.5; x < w / 2; x += 2.5) for (let z = -d / 2 + 1.5; z < d / 2; z += 2.5) sg.push(beamGeo(new V3(x, 0, z), new V3(x, H - 0.05, z), 0.06));
  const props = mesh(mergeGeometries(sg), mat(0x8a929b, { metal: 0.5 })); props.visible = s.props !== false; g.add(props);
  // formwork deck
  g.add(box(w + 0.6, 0.05, d + 0.6, ply, 0, H - 0.03, 0));
  // beam lines: perimeter + interior lines along z
  const beams = []; const addBeam = (x0, x1, z0, z1) => { const L = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)); const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const geo = new THREE.BoxGeometry(alongX ? L + bw : bw, bd, alongX ? bw : L + bw); const fm = mesh(geo, ply); fm.position.set((x0 + x1) / 2, H - bd / 2, (z0 + z1) / 2); fm.scale.set(1.15, 1.02, 1.15); fm.visible = !s.cured; g.add(fm);
    const cm = mesh(geo.clone(), wet); cm.position.copy(fm.position); g.add(cm); beams.push({ m: cm, x0: Math.min(x0, x1) - bw / 2, x1: Math.max(x0, x1) + bw / 2, alongX }); };
  addBeam(-w / 2, w / 2, -d / 2, -d / 2); addBeam(-w / 2, w / 2, d / 2, d / 2);
  for (let x = -w / 2; x <= w / 2 + 0.01; x += bs) addBeam(x, x, -d / 2, d / 2);
  // rebar mesh on top
  const rg = []; for (let x = -w / 2 + 0.3; x < w / 2; x += 0.6) rg.push(beamGeo(new V3(x, H + t * 0.6, -d / 2 + 0.1), new V3(x, H + t * 0.6, d / 2 - 0.1), 0.03));
  for (let z = -d / 2 + 0.3; z < d / 2; z += 0.6) rg.push(beamGeo(new V3(-w / 2 + 0.1, H + t * 0.6, z), new V3(w / 2 - 0.1, H + t * 0.6, z), 0.03));
  const rebar = mesh(mergeGeometries(rg), mat(C.rebar, { metal: 0.5, rough: 0.5 })); rebar.castShadow = false; g.add(rebar);
  // edge forms
  for (const z of [-d / 2 - 0.3, d / 2 + 0.3]) g.add(box(w + 0.6, 0.35, 0.05, ply, 0, H + 0.15, z));
  for (const x of [-w / 2 - 0.3, w / 2 + 0.3]) g.add(box(0.05, 0.35, d + 0.6, ply, x, H + 0.15, 0));
  // concrete slab (pour front)
  const slab = mesh(new THREE.BoxGeometry(1, t, d), wet); slab.geometry.translate(0.5, H + t / 2, 0); slab.position.x = -w / 2; g.add(slab);
  const cured = s.cured ? conc : wet; if (s.cured) { slab.material = conc; beams.forEach((b) => (b.m.material = conc)); }
  return { group: g, top, update(p) {
    const q = s.anim === 'pour' ? clamp(p) : (s.filled ?? 0); const front = -w / 2 + w * q;
    slab.scale.x = Math.max(w * q, 0.001); slab.visible = q > 0.001;
    beams.forEach((b) => { if (b.alongX) { const L = clamp((front - b.x0) / (b.x1 - b.x0)); b.m.visible = L > 0; b.m.scale.x = Math.max(L, 0.001); b.m.position.x = b.x0 + (b.x1 - b.x0) * L / 2; } else b.m.visible = front > b.x0; });
    rebar.visible = q < 0.999 || s.show_rebar === true;
  } };
};

F.pump_truck = (s) => {
  // concrete boom pump: 3-section boom from the truck to the point `reach` (world-relative to truck, [dx, dy, dz])
  const g = new THREE.Group(); const yel = mat(s.color ?? 0xf2b705, { rough: 0.45 }); const dk = mat(C.dark);
  for (const x of [3.2, 1.6, -1.6, -3.0]) for (const z of [-1.05, 1.05]) { const w = cyl(0.55, 0.55, 0.4, mat(C.tire), 20); w.rotation.x = Math.PI / 2; w.position.set(x, 0.55, z); g.add(w); }
  g.add(box(9, 0.6, 2.3, dk, 0, 1.2, 0)); g.add(box(1.8, 2.0, 2.45, mat(0xf2f2f0), 4.2, 2.1, 0));
  g.add(box(4.5, 0.9, 2.3, yel, -0.8, 1.9, 0));
  for (const x of [2.5, -3.5]) for (const z of [-1, 1]) { g.add(box(0.25, 0.25, 2.2, yel, x, 1.0, z * 2.0)); g.add(box(0.5, 0.15, 0.5, dk, x, 0.08, z * 3.0)); g.add(box(0.2, 1.0, 0.2, yel, x, 0.5, z * 3.0)); }
  const turret = new THREE.Group(); turret.position.set(1.5, 2.6, 0); g.add(turret); turret.add(cyl(0.7, 0.8, 0.8, yel, 16));
  const [dx, dy, dz] = s.reach ?? [16, 4, 0]; const yaw = Math.atan2(-dz, dx); turret.rotation.y = yaw;
  const hd = Math.hypot(dx, dz); const L = [8, 7.5, 6.5];
  // simple pose: first section climbs, second goes out, third drops to the target
  const segs = []; let base = new V3(0, 0.4, 0);
  const tip = new V3(hd, dy - 2.6 + 1.8, 0); // hose hangs 1.8 m
  const a1 = 0.95; const p1 = base.clone().add(new V3(Math.cos(a1) * L[0], Math.sin(a1) * L[0], 0));
  const dir = tip.clone().sub(p1); const D = dir.length();
  // solve 2-link from p1 to tip
  const l2 = L[1], l3 = L[2]; const dd = Math.min(D, l2 + l3 - 0.01); const ang = Math.atan2(dir.y, dir.x);
  const c2 = Math.acos(clamp((l2 * l2 + dd * dd - l3 * l3) / (2 * l2 * dd), -1, 1));
  const p2 = p1.clone().add(new V3(Math.cos(ang + c2) * l2, Math.sin(ang + c2) * l2, 0));
  const p3 = p1.clone().add(dir.clone().setLength(dd));
  for (const [a, b, r] of [[base, p1, 0.45], [p1, p2, 0.38], [p2, p3, 0.3]]) turret.add(mesh(beamGeo(a, b, r), yel));
  const hose = cyl(0.12, 0.12, 1.8, mat(0x222222), 8); hose.position.set(p3.x, p3.y - 0.9, 0); turret.add(hose);
  return { group: g, update(p, t) { hose.rotation.z = Math.sin(t * 2) * 0.12; } };
};

// ---------------------------------------------------------------- earthquake (gempa)
function quakeEnv(s, t) { const T = ctx_dur(); const a = (s.quake_from ?? 0.08) * T, b = (s.quake_to ?? 0.92) * T; return smooth((t - a) / 0.8) * (1 - smooth((t - b) / 0.8)); }
function groundShake(s, t) { const A = s.amp ?? 0.45; return A * quakeEnv(s, t) * (Math.sin(t * 13) * 0.7 + Math.sin(t * 8.1 + 1) * 0.45 + Math.sin(t * 21) * 0.2); }

F.quake_building = (s, ctx) => {
  // building on a shaking ground slab. isolated: sits on rubber bearings; damper: pendulum in the open top floors.
  const g = new THREE.Group(); const N = s.floors ?? 10, fh = s.floor_h ?? 3.4, w = s.w ?? 16, d = s.d ?? 14;
  const conc = mat(C.concrete, { rough: 0.9 }); const glassM = mat(s.glass ?? C.glass, { rough: 0.12, metal: 0.55, emissive: ctx.night ? 0xffcc77 : 0, ei: 0.3 });
  const ground = new THREE.Group(); g.add(ground);
  ground.add(box(w + 10, 1.2, d + 10, mat(C.concreteDark, { rough: 1 }), 0, -0.6, 0));
  const isoH = s.isolated ? 1.3 : 0; const isos = [];
  if (s.isolated) for (let x = -w / 2 + 1; x <= w / 2 - 1 + 0.01; x += (w - 2) / 3) for (let z = -d / 2 + 1; z <= d / 2 - 1 + 0.01; z += (d - 2) / 2) {
    const iso = new THREE.Group(); iso.position.set(x, 0, z); iso.matrixAutoUpdate = false; g.add(iso);
    for (let k = 0; k < 6; k++) iso.add(cyl(0.65, 0.65, isoH / 6, mat(k % 2 ? 0x8b939c : 0x1c1c1e, { rough: k % 2 ? 0.4 : 0.9, metal: k % 2 ? 0.6 : 0 }), 18).translateY((k + 0.5) * isoH / 6));
    isos.push(iso);
  }
  const span = 4; const nx = Math.round(w / span), nz = Math.round(d / span);
  const colGeo = []; for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const c = new THREE.BoxGeometry(0.55, fh, 0.55); c.translate(-w / 2 + (i * w) / nx, fh / 2, -d / 2 + (j * d) / nz); colGeo.push(c); }
  const colsG = mergeGeometries(colGeo);
  const openTop = s.damper ? 3 : 0;
  const floors = [];
  for (let k = 0; k < N; k++) {
    const fl = new THREE.Group(); fl.matrixAutoUpdate = false; g.add(fl);
    fl.add(mesh(colsG, conc)); fl.add(box(w + 0.5, 0.35, d + 0.5, conc, 0, fh, 0));
    if (k === 0) fl.add(box(w + 0.5, 0.35, d + 0.5, conc, 0, 0, 0));
    if (k < N - openTop) { fl.add(box(w + 0.3, fh - 0.4, 0.12, glassM, 0, fh / 2, d / 2 + 0.2)); fl.add(box(w + 0.3, fh - 0.4, 0.12, glassM, 0, fh / 2, -d / 2 - 0.2)); fl.add(box(0.12, fh - 0.4, d + 0.3, glassM, w / 2 + 0.2, fh / 2, 0)); fl.add(box(0.12, fh - 0.4, d + 0.3, glassM, -w / 2 - 0.2, fh / 2, 0)); }
    floors.push(fl);
  }
  let pend = null, cables = [];
  if (s.damper) {
    pend = new THREE.Group(); g.add(pend);
    const ball = mesh(new THREE.SphereGeometry(Math.min(w, d) * 0.22, 24, 16), mat(0xd9a521, { metal: 0.7, rough: 0.3 })); pend.add(ball); pend.userData.ball = ball;
    for (let i = 0; i < 4; i++) { const c = cyl(0.08, 0.08, 1, mat(0x222222), 6); c.geometry.translate(0, 0.5, 0); g.add(c); cables.push(c); }
  }
  const m = new THREE.Matrix4(), sh = new THREE.Matrix4();
  const fixedOff = (t, r, gx) => { const S = (s.sway ?? 2.2) * quakeEnv(s, t - 0.3) * Math.sin(t * 4.6); return gx + S * Math.pow(r, 1.3) * (s.damper ? 0.45 : 1); };
  return { group: g, update(p, t) {
    const gx = s.anim === 'quake' ? groundShake(s, t) : 0; ground.position.x = gx;
    const off = (r) => {
      if (s.anim !== 'quake') return 0;
      if (s.isolated) return 0.12 * quakeEnv(s, t - 0.4) * Math.sin(t * 2.2) + gx * 0.08;
      return fixedOff(t, r, gx); // base follows the ground, top sways most
    };
    const baseY = isoH;
    isos.forEach((iso) => { const top = off(0); const sx = (top - gx) / isoH; sh.makeShear(0, 0, sx, 0, 0, 0); m.makeTranslation(iso.position.x + gx, 0, iso.position.z).multiply(sh); iso.matrix.copy(m); });
    floors.forEach((fl, k) => {
      const o0 = s.isolated ? off(k / N) : (k === 0 ? gx : off(k / N)), o1 = s.isolated ? off((k + 1) / N) : off((k + 1) / N);
      sh.makeShear(0, 0, (o1 - o0) / fh, 0, 0, 0); m.makeTranslation(o0, baseY + k * fh, 0).multiply(sh); fl.matrix.copy(m);
    });
    if (pend) {
      const topY = baseY + N * fh; const topX = s.isolated ? off(1) : off(1); const L = fh * 2.2;
      const sw = -(s.anim === 'quake' ? (s.sway ?? 2.2) * 0.55 * quakeEnv(s, t - 0.6) * Math.sin(t * 4.6) : 0);
      pend.position.set(topX + sw, topY - L, 0);
      const r = Math.min(w, d) * 0.22;
      cables.forEach((c, i) => { const ax = topX + (i % 2 ? 1 : -1) * r * 0.6, az = (i < 2 ? 1 : -1) * r * 0.6; const a = new V3(ax, topY, az), b = new V3(pend.position.x, pend.position.y + r * 0.6, 0); const dir = b.clone().sub(a); c.position.copy(a); c.scale.set(1, dir.length(), 1); c.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir.normalize()); });
    }
  } };
};

F.isolator = (s) => {
  // close-up cutaway of a lead-rubber bearing: rubber/steel layers, lead core, steel flanges. anim: shear
  const g = new THREE.Group(); const R = s.radius ?? 1.4, n = s.layers ?? 12, h = s.h ?? 2.4, lh = h / n;
  const bot = box(R * 2.6, 0.3, R * 2.6, mat(0x5d646c, { metal: 0.7, rough: 0.35 }), 0, 0.15, 0); g.add(bot);
  const stack = []; const cut = Math.PI * 0.5;
  for (let k = 0; k < n; k++) { const rubber = k % 2 === 0; const geo = new THREE.CylinderGeometry(R, R, lh, 40, 1, false, cut, Math.PI * 2 - cut); const c = mesh(geo, mat(rubber ? 0x1e1e20 : 0xa7aeb6, { rough: rubber ? 0.85 : 0.3, metal: rubber ? 0 : 0.7, side: THREE.DoubleSide })); c.position.y = 0.3 + (k + 0.5) * lh; g.add(c); stack.push(c); }
  const core = cyl(R * 0.28, R * 0.28, h, mat(0x7d8288, { metal: 0.5, rough: 0.5 }), 20); core.position.y = 0.3 + h / 2; g.add(core);
  const top = box(R * 2.6, 0.3, R * 2.6, mat(0x5d646c, { metal: 0.7, rough: 0.35 }), 0, 0.3 + h + 0.15, 0); g.add(top);
  return { group: g, update(p, t) {
    const sx = s.anim === 'shear' ? 0.45 * R * Math.sin(t * 2.4) * smooth(p / 0.15) : 0;
    stack.forEach((c, k) => (c.position.x = sx * (k + 0.5) / n)); top.position.x = sx; core.position.x = sx / 2; core.rotation.z = -Math.atan2(sx, h);
  } };
};

// ---------------------------------------------------------------- materials (semen, pasir, molen kecil)
F.cube = (s) => {
  // a transparent measuring cube (default 1 m³) with yellow edges; `filled` 0..1 fills it with concrete (anim: fill)
  const g = new THREE.Group(); const a = s.size ?? 1;
  const glass = box(a, a, a, mat(0xffffff, { opacity: 0.12, rough: 0.2 }), 0, a / 2, 0); glass.castShadow = false; g.add(glass);
  const e = []; const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [x * a / 2, z * a / 2]);
  for (let i = 0; i < 4; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % 4]; for (const y of [0, a]) e.push(beamGeo(new V3(x0, y, z0), new V3(x1, y, z1), 0.025 * a)); e.push(beamGeo(new V3(x0, 0, z0), new V3(x0, a, z0), 0.025 * a)); }
  g.add(mesh(mergeGeometries(e), mat(0xffc400, { emissive: 0x664400 })));
  const fill = box(a * 0.98, 1, a * 0.98, mat(s.color ?? 0x9a958c, { rough: 0.9 })); fill.geometry.translate(0, 0.5, 0); g.add(fill);
  return { group: g, update(p) { const q = s.anim === 'fill' ? easeIO(p) : (s.filled ?? 0); fill.visible = q > 0.005; fill.scale.y = Math.max(q * a * 0.98, 0.001); } };
};

F.sacks = (s) => {
  // stack of cement sacks (50 kg ≈ 0.75 × 0.45 × 0.15 m). `count` sacks; anim "stack": they appear one by one; `half_last` shows the last one as a partial sack
  const g = new THREE.Group(); const n = s.count ?? 8; const per = s.per_layer ?? 4; const items = [];
  const col = s.color ?? 0x7a8a9a;
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / per), k = i % per; const rot = layer % 2; const sk = new THREE.Group();
    const bodyG = new THREE.BoxGeometry(0.75, 0.15, 0.45, 2, 1, 2); const pos = bodyG.attributes.position;
    for (let j = 0; j < pos.count; j++) { const y = pos.getY(j); if (Math.abs(y) > 0.07) { pos.setX(j, pos.getX(j) * 0.94); pos.setZ(j, pos.getZ(j) * 0.9); } }
    bodyG.computeVertexNormals(); const b = mesh(bodyG, mat(col, { rough: 0.95 })); sk.add(b);
    sk.add(box(0.5, 0.005, 0.3, mat(s.label_color ?? 0xd23a2a), 0, 0.077, 0));
    const x = rot ? (k % 2 - 0.5) * 0.47 : (k % 2 - 0.5) * 0.77, z = rot ? (Math.floor(k / 2) - 0.5) * 0.77 : (Math.floor(k / 2) - 0.5) * 0.47;
    sk.position.set(x, 0.075 + layer * 0.155, z); sk.rotation.y = rot ? Math.PI / 2 : 0;
    if (s.half_last && i === n - 1) sk.scale.x = 0.45;
    g.add(sk); items.push(sk);
  }
  return { group: g, update(p) { items.forEach((it, i) => { const q = s.anim === 'stack' ? clamp(p * (n + 1) - i) : 1; it.visible = q > 0; it.position.y = (0.075 + Math.floor(i / per) * 0.155) + (1 - easeIO(q)) * 1.2; }); } };
};

F.small_mixer = (s) => {
  // molen kecil (site concrete mixer on two wheels): tilted rotating drum
  const g = new THREE.Group(); const yel = mat(s.color ?? 0xe8a317, { rough: 0.5 });
  for (const z of [-0.55, 0.55]) { const w = cyl(0.3, 0.3, 0.12, mat(C.tire), 16); w.rotation.x = Math.PI / 2; w.position.set(-0.2, 0.3, z); g.add(w); }
  g.add(box(1.6, 0.1, 0.9, mat(C.dark), 0.1, 0.45, 0)); g.add(box(0.1, 0.8, 0.1, yel, 0.6, 0.85, 0.35)); g.add(box(0.1, 0.8, 0.1, yel, 0.6, 0.85, -0.35));
  g.add(box(0.5, 0.4, 0.5, mat(0x3a7d3a), -0.4, 0.7, 0)); g.add(box(0.1, 0.5, 0.1, mat(C.dark), 1.05, 0.25, 0));
  const tilt = new THREE.Group(); tilt.position.set(0.6, 1.3, 0); tilt.rotation.z = 0.55; g.add(tilt);
  const spin = new THREE.Group(); tilt.add(spin);
  const prof = [[0.2, -0.6], [0.55, -0.35], [0.6, 0], [0.5, 0.35], [0.3, 0.6]].map(([r, y]) => new THREE.Vector2(r, y));
  spin.add(mesh(new THREE.LatheGeometry(prof, 24), mat(s.drum ?? 0xd8a21c, { metal: 0.3, rough: 0.45, side: THREE.DoubleSide })));
  for (let i = 0; i < 6; i++) { const r = box(0.06, 0.5, 0.06, mat(0xb5841a), Math.cos(i) * 0.57, 0, Math.sin(i) * 0.57); spin.add(r); }
  const mix = mesh(new THREE.CircleGeometry(0.28, 16), mat(0x8a857c, { rough: 1 })); mix.rotation.x = -Math.PI / 2; mix.position.y = 0.55; tilt.add(mix);
  return { group: g, update(p, t) { spin.rotation.y = t * 3; } };
};

F.drum = (s) => {
  // water drum (200 L) — blue plastic, optional water level
  const g = new THREE.Group(); const d = cyl(0.29, 0.29, 0.88, mat(s.color ?? 0x2b6fc2, { rough: 0.5 }), 24); d.position.y = 0.44; g.add(d);
  for (const y of [0.3, 0.6]) { const r = cyl(0.3, 0.3, 0.03, mat(0x1f5aa0), 24); r.position.y = y; g.add(r); }
  return { group: g, update() {} };
};

// ---------------------------------------------------------------- rebar & piles (besi, tiang pancang)
F.rebar = (s) => {
  // `count` deformed bars of length `length` along x (a bundle when count > 1). `d` diameter in m (visual), ribs shown as rings.
  const g = new THREE.Group(); const L = s.length ?? 12, n = s.count ?? 1, r = (s.d ?? 0.013) / 2 * (s.thick ?? 6);
  const m = mat(s.color ?? C.rebar, { metal: 0.6, rough: 0.45 });
  const bars = [];
  const cols = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const b = cyl(r, r, L, m, 10); b.rotation.z = Math.PI / 2; const row = Math.floor(i / cols), c = i % cols;
    b.position.set(0, r + row * r * 1.9, (c - (cols - 1) / 2) * r * 2.05); g.add(b); bars.push(b);
    if (n <= 3) { const rg = []; for (let x = -L / 2 + 0.15; x < L / 2; x += Math.max(0.12, r * 3)) { const t = new THREE.TorusGeometry(r * 1.02, r * 0.12, 4, 10); t.rotateY(Math.PI / 2); t.translate(x, b.position.y, b.position.z); rg.push(t); } g.add(mesh(mergeGeometries(rg), m)); }
  }
  if (n > 3) for (const x of [-L / 3, 0, L / 3]) { const tie = new THREE.Mesh(new THREE.TorusGeometry(cols * r * 1.2, 0.02, 6, 16), mat(0x333333)); tie.rotation.y = Math.PI / 2; tie.position.set(x, cols * r, 0); g.add(tie); }
  return { group: g, update(p) { if (s.anim === 'grow') { const k = Math.max(easeIO(p), 0.01); g.scale.x = k; } } };
};

F.steel_frame = (s) => {
  // single-storey steel portal-frame factory: columns on a grid, gable rafters, purlins, optional roof sheet. anim build: frames rise along x
  const g = new THREE.Group(); const w = s.w ?? 60, d = s.d ?? 40, gx = s.gx ?? 7.5, gz = s.gz ?? 20, H = s.h ?? 8, rise = s.rise ?? 3;
  const steel = mat(s.color ?? 0x2f6db5, { metal: 0.5, rough: 0.45 }); const frames = [];
  const nz = Math.round(d / gz);
  for (let x = -w / 2; x <= w / 2 + 0.01; x += gx) {
    const fr = new THREE.Group(); fr.position.x = x; g.add(fr); const gs = [];
    for (let j = 0; j <= nz; j++) { const z = -d + j * gz; gs.push(beamGeo(new V3(0, 0, z), new V3(0, H, z), 0.45)); }
    gs.push(beamGeo(new V3(0, H, -d), new V3(0, H + rise, -d / 2), 0.4)); gs.push(beamGeo(new V3(0, H + rise, -d / 2), new V3(0, H, 0), 0.4));
    fr.add(mesh(mergeGeometries(gs), steel)); frames.push(fr);
  }
  const purl = []; for (let k = 0; k <= 8; k++) { const t = k / 8; const z = -d + t * d; const y = H + rise * (1 - Math.abs(2 * t - 1)); purl.push(beamGeo(new V3(-w / 2, y + 0.3, z), new V3(w / 2, y + 0.3, z), 0.15)); }
  const purlins = mesh(mergeGeometries(purl), mat(0x9aa1a8, { metal: 0.5 })); g.add(purlins);
  let roof = null;
  if (s.roof) { roof = new THREE.Group(); g.add(roof); const sl = Math.hypot(d / 2, rise); for (const side of [-1, 1]) { const r = box(w + 1, 0.08, sl + 0.6, mat(0xd8dde2, { metal: 0.4, rough: 0.4 })); r.position.set(0, H + rise / 2 + 0.45, -d / 2 + side * d / 4); r.rotation.x = side * Math.atan2(rise, d / 2); roof.add(r); } }
  return { group: g, update(p) {
    if (s.anim === 'build') { frames.forEach((f, i) => { const q = clamp(p * 1.4 * frames.length - i); f.visible = q > 0; f.scale.y = Math.max(easeIO(q), 0.01); }); purlins.visible = p > 0.75; if (roof) roof.visible = p > 0.9; }
  } };
};

F.pile_grid = (s) => {
  // pile caps on a column grid (gx × gz) over a w × d footprint at z ∈ [-d, 0], `per_col` piles under each cap, piles `length` deep.
  // floor_grid: extra floor-slab piles every N m. anim drive: piles appear row by row (progress), floor piles in the second half if `floor_from`.
  const g = new THREE.Group(); const w = s.w ?? 60, d = s.d ?? 40, gx = s.gx ?? 7.5, gz = s.gz ?? 20, n = s.per_col ?? 2, L = s.length ?? 18, r = s.radius ?? 0.2 * (s.thick ?? 1.5);
  const pm = mat(C.concrete, { rough: 0.8 }); const cm = mat(0xa9a49b, { rough: 0.9 }); const items = [];
  const offs = n === 1 ? [[0, 0]] : n === 2 ? [[-0.6, 0], [0.6, 0]] : n === 3 ? [[-0.6, -0.35], [0.6, -0.35], [0, 0.6]] : [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]];
  const nz = Math.round(d / gz);
  for (let x = -w / 2; x <= w / 2 + 0.01; x += gx) for (let j = 0; j <= nz; j++) {
    const z = Math.min(-0.9, -d + j * gz) ; const grp = new THREE.Group(); grp.position.set(x, 0, z); g.add(grp);
    for (const [ox, oz] of offs) { const p = cyl(r, r, L, pm, 12); p.position.set(ox * 1.2, -L / 2 - 0.6, oz * 1.2); grp.add(p); }
    grp.add(box(n === 1 ? 1.2 : 2.6, 0.9, n <= 2 ? 1.2 : 2.6, cm, 0, -0.45, 0));
    items.push({ grp, order: (x + w / 2) / w, floor: false });
  }
  if (s.floor_grid) { const fg = s.floor_grid; const geo = []; const fl = s.floor_length ?? L * 0.8;
    for (let x = -w / 2 + fg / 2; x < w / 2; x += fg) for (let z = -d + fg / 2; z < -0.5; z += fg) { const grp = new THREE.Group(); grp.position.set(x, 0, z); const p = cyl(r * 0.8, r * 0.8, fl, mat(0xc9b9a0, { rough: 0.8 }), 8); p.position.y = -fl / 2 - 0.3; grp.add(p); g.add(grp); items.push({ grp, order: (x + w / 2) / w, floor: true }); } }
  return { group: g, count: items.length, update(p) {
    items.forEach((it) => {
      let q = 1;
      if (s.anim === 'drive') { const ff = s.floor_from ?? 0; q = it.floor ? clamp((p - ff) / Math.max(1 - ff, 0.01) * 1.3 - it.order * 0.3) : clamp((ff > 0 ? p / ff : p) * 1.3 - it.order * 0.3); }
      if (it.floor && s.floor_show === false) q = 0;
      it.grp.visible = q > 0; it.grp.position.y = (1 - easeIO(q)) * 6;
    });
  } };
};

// ---------------------------------------------------------------- access road on sand (jalan akses anti ambles)
// Cross-section along x, visible at the +x end. Layers: emb (sand embankment), geo (geotextile), agg1, agg2 (crowned top), ditches.
F.haul_road = (s) => {
  const g = new THREE.Group(); const L = s.length ?? 60, w = s.w ?? 8, ey = s.ey ?? 1, crown = (s.crown ?? 0.035) * (s.crown_ex ?? 2.5);
  const done = new Set(s.layers ?? []); const parts = [];
  const prof = (pts) => { const sh = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y * ey) : sh.moveTo(z, y * ey))); return sh; };
  const COL = s.colors ?? {};
  const mk = (name, pts, color, o = {}) => {
    if (!done.has(name) && s.build !== name) return;
    color = COL[name] ?? color;
    const geo = new THREE.ExtrudeGeometry(prof(pts), { depth: 1, bevelEnabled: false });
    geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1)); geo.computeVertexNormals();
    const m = mesh(geo, mat(color, o)); m.position.x = -L / 2; m.scale.x = L; g.add(m); parts.push({ name, m });
  };
  const e = 0.6, hw = w / 2; const geoOn = done.has('geo') || s.build === 'geo';
  mk('emb', [[-hw - 2.2, 0], [hw + 2.2, 0], [hw + 0.6, e], [-hw - 0.6, e]], s.sand ?? 0xcdb27a, { rough: 1 });
  mk('geo', [[-hw - 0.5, e], [hw + 0.5, e], [hw + 0.5, e + 0.03], [-hw - 0.5, e + 0.03]], 0xeef0f2, { rough: 0.7 });
  const g0 = geoOn ? 0.03 : 0;
  mk('mat', [[-hw - 0.3, e + g0], [hw + 0.3, e + g0], [hw + 0.3, e + g0 + 0.15], [-hw - 0.3, e + g0 + 0.15]], 0x8a5a2b, { rough: 0.9 });
  const b = (done.has('mat') ? 0.15 : 0) + (geoOn ? 0.03 : 0);
  mk('agg1', [[-hw - 0.3, e + b], [hw + 0.3, e + b], [hw, e + b + 0.2], [-hw, e + b + 0.2]], 0x8f8475, { rough: 1, flat: true });
  mk('agg2', [[-hw, e + b + 0.2], [hw, e + b + 0.2], [hw - 0.2, e + b + 0.4], [0, e + b + 0.4 + hw * crown], [-hw + 0.2, e + b + 0.4]], 0xa39a8c, { rough: 1, flat: true });
  const ditches = [];
  if (done.has('ditch') || s.build === 'ditch') for (const sgn of [-1, 1]) {
    const d = box(1, 0.02, 1.4, mat(0x6b5a3e, { rough: 1 }), 0, 0.012, sgn * (hw + 3.4)); d.geometry.translate(0.5, 0, 0); d.position.x = -L / 2; d.scale.x = L; g.add(d);
    const wtr = box(1, 0.02, 0.7, mat(0x4f7f99, { rough: 0.1, metal: 0.3 }), 0, 0.025, sgn * (hw + 3.4)); wtr.geometry.translate(0.5, 0, 0); wtr.position.x = -L / 2; wtr.scale.x = L; g.add(wtr);
    ditches.push(d, wtr);
  }
  if (s.tags) {
    const T = [['emb', e / 2, 'TIMBUNAN PASIR'], ['geo', e + 0.015, 'GEOTEKSTIL'], ['mat', e + 0.08, 'MATRAS KAYU'], ['agg1', e + b + 0.1, 'BATU LAPIS 1'], ['agg2', e + b + 0.3, 'BATU LAPIS 2']];
    const TN = s.tag_names ?? {};
    T.forEach(([n, y, t], i) => { if (!done.has(n) && s.build !== n) return; t = TN[n] ?? t; const tg = textSprite(t, { size: s.tag_size ?? 0.32 }); tg.position.set(L / 2 + 0.5, y * ey, (i % 2 ? 1 : -1) * (hw + 0.8)); tg.center.set(i % 2 ? 0 : 1, 0.5); g.add(tg); });
    if (done.has('ditch') || s.build === 'ditch') { const tg = textSprite('PARIT', { size: s.tag_size ?? 0.32 }); tg.position.set(L / 2 + 0.5, 0.3, hw + 3.4); g.add(tg); }
  }
  return { group: g, top: (e + b + 0.4) * ey, update(p) {
    const front = -L / 2 + L * clamp(p);
    for (const { name, m } of parts) if (name === s.build) { m.scale.x = Math.max(front + L / 2, 0.01); m.visible = p > 0.001; }
    if (s.build === 'ditch') ditches.forEach((d) => (d.scale.x = Math.max(front + L / 2, 0.01)));
  } };
};

F.rain_puddles = (s) => {
  // muddy puddles + ruts on the ground (for the "ambles" shots)
  const g = new THREE.Group(); const r = rng(s.seed ?? 21); const n = s.count ?? 10; const [ax, az] = s.area ?? [20, 8];
  for (let i = 0; i < n; i++) { const p = mesh(new THREE.CircleGeometry(0.6 + r() * 1.6, 14), mat(i % 3 ? 0x5b4a33 : 0x56708a, { rough: i % 3 ? 1 : 0.08, metal: i % 3 ? 0 : 0.3 })); p.rotation.x = -Math.PI / 2; p.scale.y = 0.5 + r(); p.position.set((r() - 0.5) * ax, 0.015 + i * 0.001, (r() - 0.5) * az); g.add(p); }
  for (const z of [-1.0, 1.0]) { const rut = box(s.rut_len ?? 18, 0.02, 0.7, mat(0x4a3b28, { rough: 1 }), 0, 0.02, z + (s.rut_z ?? 0)); g.add(rut); }
  return { group: g, update() {} };
};

// ---------------------------------------------------------------- concrete cracks & curing (beton retak)
F.cracks = (s) => {
  // jagged crack lines over a w × d area at height y (on top of a slab). anim grow: cracks extend over the progress.
  const g = new THREE.Group(); const w = s.w ?? 20, d = s.d ?? 15, n = s.count ?? 14, r = rng(s.seed ?? 31); const m = mat(s.color ?? 0x2a2622, { rough: 1 });
  const cracks = [];
  for (let i = 0; i < n; i++) {
    const segs = []; let x = (r() - 0.5) * w * 0.9, z = (r() - 0.5) * d * 0.9, a = r() * Math.PI * 2; const len = 4 + r() * (s.max_len ?? 10);
    for (let k = 0; k < len; k++) {
      a += (r() - 0.5) * 1.1; const L = 0.4 + r() * 0.7; const nx = x + Math.cos(a) * L, nz = z + Math.sin(a) * L;
      if (Math.abs(nx) > w / 2 || Math.abs(nz) > d / 2) break;
      const sg = box(1, 0.012, (s.width ?? 0.06) * (1 - k / len * 0.6), m); sg.geometry.translate(0.5, 0, 0); sg.position.set(x, 0.006, z); sg.rotation.y = -a; sg.scale.x = L; sg.castShadow = false; g.add(sg); segs.push({ sg, L });
      x = nx; z = nz;
    }
    cracks.push({ segs, start: r() * 0.4 });
  }
  return { group: g, update(p) {
    cracks.forEach(({ segs, start }) => { const q = s.anim === 'grow' ? clamp((p - start) / 0.55) : 1; const show = q * segs.length;
      segs.forEach(({ sg, L }, k) => { const f = clamp(show - k); sg.visible = f > 0; sg.scale.x = Math.max(L * f, 0.001); }); });
  } };
};

F.evap = (s) => {
  // water evaporating from a fresh slab (light puffs rising over an area)
  const g = new THREE.Group(); const w = s.w ?? 20, d = s.d ?? 15, n = s.count ?? 40, r = rng(s.seed ?? 4);
  const puffs = []; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false })); m.userData = { x: (r() - 0.5) * w, z: (r() - 0.5) * d, o: r(), drift: s.wind ?? 1.5 }; g.add(m); puffs.push(m); }
  return { group: g, update(p, t) { puffs.forEach((m) => { const u = m.userData; const ph = (t * 0.45 + u.o) % 1; m.position.set(u.x + ph * u.drift * 3, 0.2 + ph * 3.5, u.z); m.scale.set(0.6 + ph * 2.2, 0.35 + ph * 0.8, 0.6 + ph * 2.2); m.material.opacity = 0.22 * Math.sin(Math.PI * ph); }); } };
};

F.cover = (s) => {
  // curing cover (wet burlap / plastic) unrolled along +x over w × d. anim: unroll
  const g = new THREE.Group(); const w = s.w ?? 20, d = s.d ?? 15;
  const c = box(1, 0.03, d, mat(s.color ?? 0x8f7550, { rough: s.plastic ? 0.15 : 1, metal: s.plastic ? 0.1 : 0, opacity: s.plastic ? 0.75 : undefined })); c.geometry.translate(0.5, 0.015, 0); c.position.x = -w / 2; c.castShadow = false; g.add(c);
  const roll = cyl(0.25, 0.25, d, mat(s.color ?? 0x8f7550), 12); roll.rotation.x = Math.PI / 2; roll.position.y = 0.25; g.add(roll);
  return { group: g, update(p) { const q = s.anim === 'unroll' ? easeIO(p) : 1; c.scale.x = Math.max(w * q, 0.01); roll.position.x = -w / 2 + w * q; roll.visible = q < 0.999; } };
};

F.joints = (s) => {
  // saw-cut control joints on a slab: straight grid every `spacing` m; anim: cut (lines appear one by one)
  const g = new THREE.Group(); const w = s.w ?? 20, d = s.d ?? 15, sp = s.spacing ?? 4; const m = mat(0x3a3632, { rough: 1 }); const lines = [];
  for (let x = -w / 2 + sp; x < w / 2 - 0.1; x += sp) { const l = box(0.05, 0.012, d, m, x, 0.006, 0); l.castShadow = false; g.add(l); lines.push(l); }
  for (let z = -d / 2 + sp; z < d / 2 - 0.1; z += sp) { const l = box(w, 0.012, 0.05, m, 0, 0.006, z); l.castShadow = false; g.add(l); lines.push(l); }
  return { group: g, update(p) { lines.forEach((l, i) => { const q = s.anim === 'cut' ? clamp(p * lines.length * 1.2 - i) : 1; l.visible = q > 0; if (l.geometry.parameters.depth > l.geometry.parameters.width) l.scale.z = Math.max(q, 0.01); else l.scale.x = Math.max(q, 0.01); }); } };
};

F.drill_rig = (s) => {
  // blasthole drill rig: crawler, cab, tall mast with rotating drill rod. anim: drill (rod goes down & spins)
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark);
  for (const z of [-1.2, 1.2]) g.add(box(5, 0.9, 0.8, dk, 0, 0.45, z));
  g.add(box(4.2, 1.4, 2.8, yel, -0.3, 1.6, 0)); g.add(box(1.6, 1.6, 1.4, yel, -1.6, 3.0, 0.6));
  g.add(box(0.05, 1.0, 1.1, mat(C.glass, { rough: 0.1 }), -0.78, 3.1, 0.6));
  const mastH = s.mast ?? 12; const mast = box(0.6, mastH, 0.6, yel, 2.2, 1.4 + mastH / 2, 0); g.add(mast);
  const rod = cyl(0.12, 0.12, mastH, mat(C.steel, { metal: 0.7, rough: 0.3 }), 10); rod.position.set(2.75, 1.4 + mastH / 2, 0); g.add(rod);
  const head = box(0.8, 0.8, 0.8, dk, 2.75, 1.4 + mastH, 0); g.add(head);
  const dust = []; for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), new THREE.MeshStandardMaterial({ color: 0xc8b49a, transparent: true, opacity: 0.5, depthWrite: false })); m.userData.k = k; g.add(m); dust.push(m); }
  return { group: g, update(p, t) {
    const on = s.anim === 'drill'; const down = on ? (Math.sin(t * 0.8) * 0.5 + 0.5) * 2.5 : 0;
    rod.position.y = 1.4 + mastH / 2 - down; head.position.y = 1.4 + mastH - down; rod.rotation.y = on ? t * 12 : 0;
    dust.forEach((m) => { const ph = (t * 0.6 + m.userData.k / 6) % 1; m.visible = on; m.position.set(2.75 + ph * 2, 0.3 + ph * 2.5, (m.userData.k % 3 - 1) * 0.5); m.scale.setScalar(0.5 + ph * 2); m.material.opacity = 0.5 * (1 - ph); });
  } };
};

// ---------------------------------------------------------------- landslide (longsor)
F.landslide = (s) => {
  // Place at the toe of a wall; local +z points away from the wall (towards the viewer / pit centre).
  // A soil/rock mass detaches from the top of the wall (height h), slides down, leaves a scar, forms a debris fan at the toe.
  const g = new THREE.Group(); const w = s.w ?? 30, h = s.h ?? 45, r = rng(s.seed ?? 17), sz = s.size ?? 1;
  const rockC = s.rock ?? 0x6e6255, soilC = s.soil ?? 0x75685a;
  const mH = h * 0.4, mD = 5 * sz;
  // sliding mass (slightly irregular block)
  const mg = new THREE.BoxGeometry(w, mH, mD, 6, 4, 2); const pos = mg.attributes.position;
  for (let i = 0; i < pos.count; i++) { pos.setX(i, pos.getX(i) + (r() - 0.5) * 1.2); pos.setY(i, pos.getY(i) + (r() - 0.5) * 1.2); pos.setZ(i, pos.getZ(i) + (r() - 0.5) * 0.8); }
  mg.computeVertexNormals(); const mass = mesh(mg, mat(soilC, { flat: true, rough: 1 })); g.add(mass);
  const m0 = new V3(0, h - mH / 2, -mD / 2 + 0.6); mass.position.copy(m0);
  // scar left on the wall
  const scar = box(w * 0.96, mH * 1.05, 0.4, mat(0x4f443a, { rough: 1, flat: true }), 0, h - mH / 2, 0.5); scar.visible = false; g.add(scar);
  // debris fan at the toe
  const fg = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); const fp = fg.attributes.position;
  for (let i = 0; i < fp.count; i++) { const k = 0.85 + r() * 0.3; fp.setX(i, fp.getX(i) * k); fp.setZ(i, fp.getZ(i) * k); }
  fg.computeVertexNormals(); const fan = mesh(fg, mat(soilC, { flat: true, rough: 1 })); fan.position.set(0, 0, 4); g.add(fan);
  // falling rocks
  const n = s.count ?? 90; const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.9 * sz, 0), mat(rockC, { flat: true }), n); rocks.castShadow = true; g.add(rocks);
  const rk = []; for (let i = 0; i < n; i++) rk.push({ x: (r() - 0.5) * w * 0.9, y0: h - r() * mH, delay: r() * 0.9, vz: 3 + r() * 9, spin: 2 + r() * 6, sc: 0.4 + r() * 1.1, roll: 0.3 + r() * 0.7 });
  // low dust
  const dust = []; const dm = new THREE.MeshStandardMaterial({ color: s.dust ?? 0xa89276, transparent: true, opacity: 0.6, depthWrite: false, roughness: 1 });
  for (let i = 0; i < 16; i++) { const d = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), dm.clone()); d.userData = { x: (r() - 0.5) * w, z: r() * 10, sp: 0.6 + r() * 0.8 }; g.add(d); dust.push(d); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  return { group: g, update(p, t) {
    const t0 = (s.at ?? 0.3) * ctx_dur(); const T = (t - t0) * (s.speed ?? 1);
    // pre-slide tremor: a hairline crack opening at the top
    const k = clamp(T / 2.2); const ke = k * k; // accelerating slide
    mass.visible = T < 2.6;
    if (T < 0) { mass.position.copy(m0).add(new V3(Math.sin(t * 40) * 0.05 * smooth((T + 1.5) / 1.5), 0, 0)); mass.rotation.set(0, 0, 0); }
    else { mass.position.set(0, m0.y - ke * (h - mH * 0.25), m0.z + ke * 14 * sz); mass.rotation.x = ke * 0.9; mass.scale.set(1, 1 - ke * 0.55, 1 + ke * 0.8); }
    scar.visible = T > 0.15;
    const fk = smooth((T - 0.9) / 1.8); fan.visible = fk > 0.01; fan.scale.set(w * 0.55 * Math.max(fk, 0.01), mH * 0.35 * Math.max(fk, 0.01), 12 * sz * Math.max(fk, 0.01));
    for (let i = 0; i < n; i++) {
      const R = rk[i]; const tt = T - R.delay * 0.8;
      if (tt < 0) { m4.makeScale(0.0001, 0.0001, 0.0001); rocks.setMatrixAt(i, m4); continue; }
      const tf = Math.sqrt(2 * R.y0 / 9.8); let y, z;
      if (tt < tf) { y = R.y0 - 4.9 * tt * tt; z = 1 + tt * 1.5; }
      else { const tr = tt - tf; y = 0.5 * R.sc + Math.abs(Math.sin(tr * 6)) * Math.exp(-tr * 3) * 1.5; z = 1 + tf * 1.5 + R.vz * R.roll * (1 - Math.exp(-tr * 1.2)); }
      e.set(tt * R.spin, tt * R.spin * 0.6, 0); q.setFromEuler(e);
      m4.compose(new V3(R.x, Math.max(y, 0.4 * R.sc), z), q, new V3(R.sc, R.sc, R.sc)); rocks.setMatrixAt(i, m4);
    }
    rocks.instanceMatrix.needsUpdate = true;
    dust.forEach((d) => { const u = d.userData; const tt = T - 0.8; if (tt < 0) { d.visible = false; return; } d.visible = true; const kk = 1 - Math.exp(-tt * u.sp); const sc = (1.5 + 4 * kk) * sz; d.scale.set(sc * 1.5, sc * 0.45, sc); d.position.set(u.x, sc * 0.3, 3 + u.z * kk * 2); d.material.opacity = 0.5 * Math.exp(-tt * 0.35); });
  } };
};

// ---------------------------------------------------------------- fill embankment (timbunan)
F.embankment = (s) => {
  // trapezoid fill along x, visible cross-section at +x end. lifts: number of layers (each lift_h m). bad: one thick lumpy dump.
  // topsoil: dark organic layer left underneath (not stripped). anim build: lifts appear one by one. settle: top sags + cracks.
  const g = new THREE.Group(); const L = s.length ?? 40, tw = s.top_w ?? 12, n = s.lifts ?? 8, lh = s.lift_h ?? 0.3, k = s.slope ?? 2, ey = s.ey ?? 1;
  const H = n * lh; const parts = [];
  const prism = (y0, y1, color, o = {}) => {
    const hw0 = tw / 2 + (H - y0) * k, hw1 = tw / 2 + (H - y1) * k;
    const sh = new THREE.Shape(); sh.moveTo(-hw0, y0 * ey); sh.lineTo(hw0, y0 * ey); sh.lineTo(hw1, y1 * ey); sh.lineTo(-hw1, y1 * ey); sh.lineTo(-hw0, y0 * ey);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false });
    geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1)); geo.computeVertexNormals();
    const m = mesh(geo, mat(color, o)); m.position.x = -L / 2; m.scale.x = L; g.add(m); return m;
  };
  if (s.topsoil) { const ts = prism(-0.35, 0, 0x3b2e22, { rough: 1 }); ts.position.y = 0; }
  const cols = s.colors ?? [0xa98a63, 0x9c7f5a];
  if (s.bad) { parts.push(prism(0, H, 0x8f7a5c, { rough: 1, flat: true })); }
  else for (let i = 0; i < n; i++) { const m = prism(i * lh, (i + 1) * lh - 0.004 / ey, cols[i % 2], { rough: 1 }); parts.push(m); }
  // settlement: a sagging dark wet patch + cracks on the top
  const sag = box(L * 0.5, 0.05, tw * 0.6, mat(0x5a4632, { rough: 0.5, metal: 0.1 }), 0, H * ey + 0.02, 0); sag.visible = false; g.add(sag);
  return { group: g, top: H * ey, update(p) {
    if (s.anim === 'build') parts.forEach((m, i) => { const q = clamp(p * parts.length * 1.05 - i); m.visible = q > 0; m.scale.x = Math.max(L * q, 0.01); });
    if (s.anim === 'settle') { const q = easeIO(p); parts.forEach((m, i) => { const f = (i + 1) / parts.length; m.position.y = -q * (s.sink ?? 0.6) * f * ey; }); sag.visible = q > 0.05; sag.position.y = H * ey - q * (s.sink ?? 0.6) * ey + 0.02; sag.scale.y = 1; }
  } };
};

F.coal_lump = (s) => {
  // a lump of coal built from a few chunks. color, shine 0..1 (dull lignite .. glossy bituminous), wood (fibre streaks),
  // drops (n water droplets; anim 'dry' shrinks them), anim 'crack' (slaking: chunks split apart, crumbs fall), spin
  const g = new THREE.Group(); const inner = new THREE.Group(); const r = s.r ?? 0.5; inner.position.y = r * 0.85; g.add(inner);
  const sh = s.shine ?? 0.3; const m = mat(s.color ?? 0x1c1a19, { rough: 0.95 - sh * 0.8, metal: sh * 0.12, flat: true });
  const rr = rng(s.seed ?? 7); const n = s.pieces ?? 6; const chunks = [];
  for (let i = 0; i < n; i++) {
    const geo = new THREE.IcosahedronGeometry(r * (0.5 + rr() * 0.15), 1); const pos = geo.attributes.position; const sd = rr() * 100;
    // displace by a hash of the vertex position, so shared corners move together and faces stay closed
    const hsh = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + sd) * 43758.5453; return v - Math.floor(v); };
    for (let k = 0; k < pos.count; k++) { const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k); const f = 0.85 + hsh(Math.round(x * 1e3), Math.round(y * 1e3), Math.round(z * 1e3)) * 0.3; pos.setXYZ(k, x * f, y * f * 0.85, z * f); }
    geo.computeVertexNormals();
    const a = (i / n) * Math.PI * 2 + rr(); const dir = new V3(Math.cos(a), (rr() - 0.4) * 0.8, Math.sin(a)).normalize();
    const c = mesh(geo, m); const home = dir.clone().multiplyScalar(r * 0.32); c.position.copy(home); c.rotation.set(rr() * 3, rr() * 3, rr() * 3);
    inner.add(c); chunks.push({ c, home, dir, rot: c.rotation.clone() });
  }
  if (s.wood) { const wm = mat(s.wood_color ?? 0x6b4a2e, { rough: 1 }); for (let i = 0; i < 5; i++) { const b = box(r * (0.6 + rr() * 0.4), 0.025 * r, 0.04 * r, wm, (rr() - 0.5) * r * 0.3, (rr() - 0.5) * r * 0.8, r * 0.66); b.rotation.z = (rr() - 0.5) * 0.25; b.castShadow = false; inner.add(b); } }
  const drops = [];
  if (s.drops) { const dm = mat(0x6fb6e8, { rough: 0.05, metal: 0.1, opacity: 0.85 }); for (let i = 0; i < s.drops; i++) { const d = mesh(new THREE.SphereGeometry(r * 0.07, 10, 8), dm, false); const a = rr() * Math.PI * 2, b = (rr() - 0.3) * 1.2; d.position.set(Math.cos(a) * Math.cos(b) * r * 0.78, Math.sin(b) * r * 0.6, Math.sin(a) * Math.cos(b) * r * 0.78); inner.add(d); drops.push(d); } }
  const crumbs = []; if (s.anim === 'crack') { for (let i = 0; i < 14; i++) { const c = mesh(new THREE.IcosahedronGeometry(r * (0.06 + rr() * 0.08), 0), m); const a = rr() * Math.PI * 2, d = r * (0.8 + rr() * 0.9); c.position.set(Math.cos(a) * d, r * 0.05, Math.sin(a) * d); c.visible = false; g.add(c); crumbs.push([c, rr()]); } }
  return { group: g, update(p, t) {
    if (s.spin) inner.rotation.y = t * (s.spin === true ? 0.35 : s.spin);
    if (s.anim === 'crack') { const q = easeIO(clamp((p - 0.15) / 0.7)); for (const k of chunks) { k.c.position.copy(k.home).addScaledVector(k.dir, q * r * 0.45); k.c.position.y -= q * r * 0.25 * (k.dir.y + 1); k.c.rotation.set(k.rot.x + q * k.dir.x * 0.6, k.rot.y, k.rot.z + q * k.dir.z * 0.6); } crumbs.forEach(([c, d]) => (c.visible = q > d * 0.9)); }
    if (s.anim === 'dry') { const q = 1 - clamp(p / 0.85); drops.forEach((d) => d.scale.setScalar(Math.max(q, 0.001))); }
  } };
};
F.streak = (s) => {
  // streak test: white porcelain tile, a line of colour drawn across it by a small coal chip (anim draw)
  const g = new THREE.Group(); const L = s.length ?? 0.9;
  g.add(box(1.2, 0.04, 0.5, mat(0xf4f4f0, { rough: 0.35 }), 0, 0.02, 0));
  const line = box(1, 0.004, 0.06, mat(s.color ?? 0x6b4a2e, { rough: 1 }), 0, 0.042, 0); line.geometry.translate(0.5, 0, 0); line.position.x = -L / 2; line.castShadow = false; g.add(line);
  const chip = mesh(new THREE.IcosahedronGeometry(0.09, 0), mat(s.chip ?? 0x2a2420, { rough: 0.8, flat: true })); g.add(chip);
  return { group: g, update(p) { const q = s.anim === 'draw' ? easeIO(clamp((p - 0.1) / 0.7)) : 1; line.scale.x = Math.max(L * q, 0.001); chip.position.set(-L / 2 + L * q, 0.11, 0); chip.rotation.z = -0.6; } };
};
F.bar = (s) => {
  // bar of a chart: grows to h (anim grow), label above when grown
  const g = new THREE.Group(); const h = s.h ?? 3;
  const b = box(s.w ?? 1, 1, s.d ?? 1, mat(s.color ?? 0xffc400, { rough: 0.6, emissive: s.glow ? s.color : 0, ei: 0.15 })); b.geometry.translate(0, 0.5, 0); g.add(b);
  const lab = s.label ? textSprite(s.label, { size: s.label_size ?? 0.45, color: s.label_color, bg: s.label_bg }) : null; if (lab) g.add(lab);
  return { group: g, update(p) { const q = s.anim === 'grow' ? easeIO(clamp(p / 0.8)) : (s.anim === 'shrink' ? 1 - 0.0 * p : 1); b.scale.y = Math.max(h * q, 0.001); if (lab) { lab.position.y = h * q + (s.label_size ?? 0.45) * 0.9; lab.visible = q > 0.85; } } };
};
F.calorimeter = (s) => {
  // bomb calorimeter on a lab bench; the reading appears at show_at
  const g = new THREE.Group(); const wm = mat(0xe9ecef, { rough: 0.4 }), st = mat(C.steel, { rough: 0.3, metal: 0.6 });
  g.add(box(3.2, 0.9, 1.6, mat(0x5b6670, { rough: 0.7 }), 0, 0.45, 0)); // bench
  g.add(box(1.3, 1.0, 1.0, wm, -0.6, 1.4, 0));
  const lid = cyl(0.32, 0.32, 0.25, st); lid.position.set(-0.6, 2.0, 0); g.add(lid);
  const bomb = cyl(0.18, 0.18, 0.5, st); bomb.position.set(0.55, 1.15, 0.2); g.add(bomb);
  g.add(box(0.9, 0.55, 0.06, mat(0x15191c, { rough: 0.3 }), -0.6, 1.5, 0.52));
  const disp = textSprite(s.text ?? '5.000 kcal/kg', { size: 0.15, color: '#5dff8a', bg: 'rgba(8,18,10,0.95)' }); disp.position.set(-0.6, 1.52, 0.6); g.add(disp);
  const tray = mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.08, 16), st); tray.position.set(1.05, 0.94, -0.2); g.add(tray);
  const powder = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 16), mat(0x1c1a19)); powder.position.set(1.05, 0.99, -0.2); g.add(powder);
  return { group: g, update(p) { disp.visible = p >= (s.show_at ?? 0.5); } };
};

F.smoke = (s) => {
  // rising grey puffs (engine smoke from a broken-down unit); size = puff radius, rate via count
  const g = new THREE.Group(); const n = s.count ?? 14, r0 = s.size ?? 0.6, H = s.h ?? 6; const rr = rng(s.seed ?? 4); const puffs = [];
  for (let i = 0; i < n; i++) { const m = mesh(new THREE.IcosahedronGeometry(r0, 1), mat(s.color ?? 0x55524e, { rough: 1, opacity: 0.55 }), false); g.add(m); puffs.push([m, rr(), (rr() - 0.5) * 0.6, (rr() - 0.5) * 0.6]); }
  return { group: g, update(p, t) { for (const [m, ph, dx, dz] of puffs) { const k = ((t * (s.speed ?? 0.35)) + ph) % 1; m.position.set(dx + k * (s.drift ?? 1.5), k * H, dz); m.scale.setScalar(0.4 + k * 1.6); m.material.opacity = 0.6 * (1 - k); } } };
};
F.dust = (s) => {
  // haul-road dust cloud over an area L (x) × W (z): billowing low puffs drifting along -x (behind a truck heading +x).
  // opacity: max puff opacity. anim settle: cloud fades out over the scene (watered road). anim rise: cloud builds up.
  const g = new THREE.Group(); const L = s.length ?? 30, W = s.w ?? 8, n = s.count ?? 40, H = s.h ?? 4; const rr = rng(s.seed ?? 7); const puffs = [];
  for (let i = 0; i < n; i++) { const m = mesh(new THREE.IcosahedronGeometry(1, 1), mat(s.color ?? 0xc2a882, { rough: 1, opacity: 0.5 }), false); m.castShadow = false; g.add(m); puffs.push([m, rr(), (rr() - 0.5) * W, rr()]); }
  return { group: g, update(p, t) {
    const f = s.anim === 'settle' ? 1 - easeIO(clamp((p - (s.from ?? 0.2)) / 0.5)) : s.anim === 'rise' ? easeIO(clamp(p / 0.4)) : 1;
    for (const [m, ph, z, h] of puffs) { const k = ((t * (s.speed ?? 0.08)) + ph) % 1; const sc = (s.size ?? 2.2) * (0.6 + k * 1.2) * (0.4 + 0.6 * f);
      m.position.set(L / 2 - k * L, sc * 0.5 + h * H * k, z); m.scale.set(sc * 1.4, sc * 0.8, sc); m.material.opacity = (s.opacity ?? 0.6) * f * Math.sin(Math.PI * Math.min(1, k * 1.15)); m.visible = f > 0.01; } } };
};
F.tire = (s) => {
  // giant OTR mining tyre standing upright, axle along z. r = outer radius (default 1.9 m = ~3.8 m tall), w = width.
  // anim hot: tread glows red, pulsing (overheated tyre). anim spin: rolls.
  const g = new THREE.Group(); const R = s.r ?? 1.9, W = s.w ?? 1.3; const wheel = new THREE.Group(); wheel.position.y = R; g.add(wheel);
  const rub = mat(C.tire, { rough: 0.95 });
  const body = cyl(R * 0.97, R * 0.97, W, rub, 40); body.rotation.x = Math.PI / 2; wheel.add(body);
  const side = cyl(R * 0.9, R * 0.9, W + 0.06, rub, 40); side.rotation.x = Math.PI / 2; wheel.add(side);
  const lugs = []; const n = s.lugs ?? 26;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; for (const z of [-1, 1]) { const l = box(0.32, 0.12, W * 0.46, rub); l.position.set(Math.cos(a) * R, Math.sin(a) * R, z * W * 0.25 + (i % 2 ? 0.06 : -0.06) * z); l.rotation.z = a + Math.PI / 2; wheel.add(l); lugs.push(l); } }
  const rimM = mat(s.rim ?? 0xf2b705, { rough: 0.5, metal: 0.3 });
  const rim = cyl(R * 0.5, R * 0.5, W + 0.1, rimM, 32); rim.rotation.x = Math.PI / 2; wheel.add(rim);
  const hub = cyl(R * 0.2, R * 0.2, W + 0.2, mat(C.dark), 16); hub.rotation.x = Math.PI / 2; wheel.add(hub);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; const b = cyl(0.04, 0.04, W + 0.26, mat(C.steel, { metal: 0.6 }), 6); b.rotation.x = Math.PI / 2; b.position.set(Math.cos(a) * R * 0.32, Math.sin(a) * R * 0.32, 0); wheel.add(b); }
  const glow = new THREE.MeshStandardMaterial({ color: C.tire, emissive: 0xff3300, emissiveIntensity: 0, roughness: 0.9 });
  if (s.anim === 'hot') { body.material = glow; lugs.forEach((l) => (l.material = glow)); }
  return { group: g, update(p, t) {
    if (s.anim === 'hot') glow.emissiveIntensity = clamp((p - (s.from ?? 0.1)) / 0.5) * (0.55 + 0.25 * Math.sin(t * 6));
    if (s.anim === 'spin') wheel.rotation.z = -t * (s.speed ?? 0.8);
  } };
};
F.drone = (s) => {
  // survey quadcopter: body, 4 arms, spinning rotors, camera; hovers (bob) and flies pos -> to (moveAlong); scale via `scale`
  const g = new THREE.Group(); const dk = mat(0x222222, { rough: 0.5 }); const wh = mat(s.color ?? 0xf2f2f2, { rough: 0.4 });
  g.add(box(0.5, 0.18, 0.5, wh, 0, 0, 0)); const cam = box(0.16, 0.14, 0.16, dk, 0.12, -0.16, 0); g.add(cam);
  const rot = [];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const arm = box(0.62, 0.05, 0.06, dk, x * 0.3, 0.04, z * 0.3); arm.rotation.y = x * z > 0 ? -Math.PI / 4 : Math.PI / 4; g.add(arm);
    const m = cyl(0.05, 0.05, 0.08, dk, 8); m.position.set(x * 0.5, 0.08, z * 0.5); g.add(m);
    const r = box(0.6, 0.01, 0.06, mat(0x444444), x * 0.5, 0.13, z * 0.5); g.add(r); rot.push(r);
  }
  const led = mesh(new THREE.SphereGeometry(0.04, 8, 6), mat(0xff2a2a, { emissive: 0xff0000, ei: 2 })); led.position.set(-0.26, 0.05, 0); g.add(led);
  g.scale.setScalar(s.scale ?? 1);
  return { group: g, update(p, t) { if (s.to) moveAlong(s, g, p); else g.position.y = s.pos?.[1] ?? 0; g.position.y += Math.sin(t * 2.2) * 0.08 * (s.scale ?? 1); rot.forEach((r, i) => { r.rotation.y = t * 40 + i; }); led.visible = Math.sin(t * 8) > 0; } };
};

F.meal = (s) => {
  // open styrofoam lunch box: rice dome, fried egg, greens, sambal
  const g = new THREE.Group(); const w = mat(0xf6f5f0, { rough: 0.6 });
  g.add(box(0.36, 0.02, 0.26, w, 0, 0.01, 0)); for (const [x, z, a, b] of [[0, 0.13, 0.36, 0.02], [0, -0.13, 0.36, 0.02], [0.18, 0, 0.02, 0.26], [-0.18, 0, 0.02, 0.26]]) g.add(box(a, 0.06, b, w, x, 0.04, z));
  const lid = box(0.36, 0.02, 0.26, w, 0, 0.14, -0.26); lid.rotation.x = -1.2; g.add(lid);
  const rice = mesh(new THREE.SphereGeometry(0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xffffff, { rough: 0.9 })); rice.position.set(-0.08, 0.02, 0); rice.scale.set(1, 0.8, 1.1); g.add(rice);
  const egg = cyl(0.055, 0.055, 0.012, mat(0xffffff)); egg.position.set(0.07, 0.03, -0.04); g.add(egg);
  const yolk = mesh(new THREE.SphereGeometry(0.025, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xffa500, { rough: 0.3 })); yolk.position.set(0.07, 0.036, -0.04); g.add(yolk);
  const veg = mesh(new THREE.IcosahedronGeometry(0.04, 0), mat(0x3f8a2e, { flat: true })); veg.position.set(0.08, 0.04, 0.06); veg.scale.set(1.3, 0.6, 1); g.add(veg);
  const sam = mesh(new THREE.SphereGeometry(0.022, 8, 6), mat(0xc0281b)); sam.position.set(0.0, 0.03, 0.08); g.add(sam);
  return { group: g, update() {} };
};

F.doc = (s) => {
  // upright document sheet (A4 ratio, `size` = height m) with a title, ruled lines, optional photo box; `stack` sheets behind;
  // `stamp` text + `stamp_color` (css) lands at stamp_at (anim stamp) or is shown when anim is absent; `folder` css colour adds a folder behind
  const g = new THREE.Group(); const H = s.size ?? 3, W = H * 0.707;
  const c = document.createElement('canvas'); c.width = 707; c.height = 1000; const x = c.getContext('2d');
  x.fillStyle = '#fbfaf6'; x.fillRect(0, 0, 707, 1000);
  x.fillStyle = s.head ?? '#1f4e8c'; x.fillRect(0, 0, 707, 150);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const t = s.title ?? 'DOKUMEN'; let fs = 92; x.font = `800 ${fs}px Inter, sans-serif`; while (x.measureText(t).width > 640 && fs > 30) { fs -= 4; x.font = `800 ${fs}px Inter, sans-serif`; }
  x.fillText(t, 353, 80);
  if (s.sub) { x.fillStyle = '#333'; x.font = '700 46px Inter, sans-serif'; x.fillText(s.sub, 353, 215); }
  x.fillStyle = '#c9c4b8'; const y0 = s.photo ? 300 : 280;
  if (s.photo) { x.fillStyle = '#b9c7d6'; x.fillRect(60, 270, 160, 200); x.fillStyle = '#c9c4b8'; for (let i = 0; i < 6; i++) x.fillRect(250, 290 + i * 32, 380 - (i % 3) * 50, 12); }
  for (let i = 0; i < 14; i++) { const yy = (s.photo ? 520 : y0) + i * 40; if (yy > 900) break; x.fillRect(60, yy, 587 - (i % 4) * 70, 12); }
  x.fillStyle = '#555'; x.fillRect(430, 930, 200, 4);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const front = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  const sheet = mesh(new THREE.BoxGeometry(W, H, 0.03), [mat(0xf0eee8), mat(0xf0eee8), mat(0xf0eee8), mat(0xf0eee8), front, mat(0xf0eee8)]);
  sheet.position.y = H / 2; g.add(sheet);
  for (let i = 1; i <= (s.stack ?? 0); i++) { const b = box(W, H, 0.03, mat(0xe8e5dc), i * 0.05 * H, H / 2 + i * 0.03 * H, -i * 0.06); b.rotation.z = -i * 0.04; g.add(b); }
  if (s.folder) { const f = box(W * 1.12, H * 1.06, 0.05, mat(new THREE.Color(s.folder).getHex(), { rough: 0.8 }), 0, H * 0.5, -0.25); g.add(f); }
  let st = null;
  if (s.stamp) {
    const sc = document.createElement('canvas'); sc.width = 600; sc.height = 220; const y = sc.getContext('2d'); const col = s.stamp_color ?? '#d23a2a';
    y.strokeStyle = col; y.lineWidth = 16; y.beginPath(); y.roundRect(12, 12, 576, 196, 26); y.stroke();
    y.fillStyle = col; y.textAlign = 'center'; y.textBaseline = 'middle'; let f2 = 120; y.font = `900 ${f2}px Inter, sans-serif`; while (y.measureText(s.stamp).width > 520 && f2 > 40) { f2 -= 4; y.font = `900 ${f2}px Inter, sans-serif`; }
    y.fillText(s.stamp, 300, 118);
    const stx = new THREE.CanvasTexture(sc); stx.colorSpace = THREE.SRGBColorSpace;
    st = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.85, W * 0.85 * 220 / 600), new THREE.MeshBasicMaterial({ map: stx, transparent: true, opacity: 0.92, depthWrite: false }));
    st.position.set(0, H * 0.32, 0.03); st.rotation.z = 0.18; g.add(st);
  }
  return { group: g, update(p) {
    if (!st) return; const a = s.stamp_at ?? 0.5;
    if (s.anim === 'stamp') { const q = clamp((p - a) / 0.08); st.visible = p >= a; st.scale.setScalar(lerp(2.2, 1, easeIO(q))); st.material.opacity = 0.92 * q; } else st.visible = true;
  } };
};

F.dozer = (s) => {
  // crawler bulldozer, blade at +x, ripper at rear. `to` drives it (anim push: blade lowered, soil heap grows in front)
  const g = new THREE.Group(); const yel = mat(s.color ?? C.cat, { rough: 0.45 }); const dk = mat(C.dark, { rough: 0.6 });
  for (const z of [-1.5, 1.5]) { g.add(box(5.2, 1.1, 0.9, dk, 0, 0.55, z)); for (const x of [-2.2, 2.2]) { const w = cyl(0.55, 0.55, 0.95, dk, 14); w.rotation.x = Math.PI / 2; w.position.set(x, 0.55, z); g.add(w); } }
  g.add(box(4.4, 1.3, 2.4, yel, -0.2, 1.75, 0)); g.add(box(1.8, 1.1, 2.0, yel, 1.3, 2.9, 0));
  g.add(box(1.9, 1.6, 2.0, yel, -1.0, 3.2, 0)); g.add(box(1.92, 1.0, 1.7, mat(C.glass, { rough: 0.1, metal: 0.3 }), -1.0, 3.4, 0));
  g.add(box(2.0, 0.15, 2.3, yel, -1.0, 4.05, 0)); const ex = cyl(0.12, 0.12, 1.0, dk, 8); ex.position.set(1.6, 3.9, 0.6); g.add(ex);
  const blade = new THREE.Group(); blade.position.set(3.3, 0, 0); g.add(blade);
  blade.add(box(0.35, 1.6, 4.0, yel, 0.25, 0.9, 0)); blade.add(box(0.15, 0.2, 4.0, mat(0x777777, { metal: 0.6 }), 0.45, 0.12, 0));
  for (const z of [-1.4, 1.4]) { const arm = box(2.6, 0.3, 0.3, yel, -1.2, 0.9, z); arm.rotation.z = 0.12; blade.add(arm); }
  g.add(box(0.3, 1.3, 0.3, dk, -3.0, 0.9, 0)); g.add(box(0.8, 0.3, 0.3, dk, -2.8, 1.5, 0));
  const heap = mesh(new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(s.soil ?? 0x6b4a2f, { flat: true, rough: 1 })); heap.position.set(4.4, 0, 0); heap.scale.set(1, 0.6, 1.9); g.add(heap); heap.visible = s.anim === 'push';
  const from = new V3(...(s.pos || [0, 0, 0])); const to = s.to ? new V3(...s.to) : null;
  if (to) g.rotation.y = Math.atan2(-(to.z - from.z), to.x - from.x);
  return { group: g, update(p, t) {
    if (to) g.position.lerpVectors(from, to, s.ease === false ? p : easeIO(p));
    blade.position.y = s.anim === 'push' ? 0 : 0.5;
    if (s.anim === 'push') { const k = 0.5 + 0.9 * clamp(p * 1.5); heap.scale.set(k, 0.6 * k, 1.9); }
    g.position.y = from.y + Math.sin(t * 9) * 0.03;
  } };
};

F.soil_layer = (s) => {
  // thin ground layer (topsoil / grass): `length` along x, `w`, `th`. anim strip: removed from -x toward +x; anim spread: laid from +x toward -x
  const g = new THREE.Group(); const L = s.length ?? 30, W = s.w ?? 20, th = s.th ?? 0.4;
  const m = box(L, th, W, mat(s.color ?? 0x3d2b1c, { rough: 1 })); m.geometry.translate(-L / 2, th / 2, 0); m.position.x = L / 2; g.add(m);
  return { group: g, update(p) {
    let k = 1; if (s.anim === 'strip') k = 1 - easeIO(p); else if (s.anim === 'spread') k = easeIO(p);
    m.visible = k > 0.005; m.scale.x = Math.max(k, 0.001);
  } };
};

// ---------------------------------------------------------------- worlds
const SKY = {
  day: { top: '#5f97d6', bottom: '#dfe9f1', sun: 3.2, hemi: 1.3, sunColor: 0xfff4e0, dir: [60, 90, 40], fog: 0xd9e4ee },
  golden: { top: '#3f5f9a', bottom: '#f6b46b', sun: 3.0, hemi: 0.9, sunColor: 0xffbb77, dir: [-90, 35, 50], fog: 0xe8b07a },
  dusk: { top: '#1d2552', bottom: '#d9776a', sun: 1.4, hemi: 0.6, sunColor: 0xff8a66, dir: [-100, 20, -40], fog: 0x8c6070 },
  rain: { top: '#5d6670', bottom: '#a9b0b6', sun: 1.1, hemi: 1.0, sunColor: 0xdde4ea, dir: [40, 90, 30], fog: 0x9aa2a9 },
  night: { top: '#050914', bottom: '#1c2a44', sun: 0.6, hemi: 0.35, sunColor: 0x9fb8ff, dir: [40, 80, 60], fog: 0x1a2236 },
};
function skyTexture(sk) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, sk.top); gr.addColorStop(1, sk.bottom); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function buildWorld(scene, sc, ctx) {
  const kind = sc.world || 'site';
  const groundColor = { sand: 0xcdb27a, site: C.soil, pit: 0x9c6b47, sea: C.soil, city: 0x8d8a83, cutaway: C.grass, plain: 0x8f8a80 }[kind] ?? C.soil;
  ctx.strata = strataTexture(sc.strata || (kind === 'pit' ? 'laterite' : 'soil'));
  if (kind === 'pit') {
    const P = sc.pit || {}; const N = P.benches ?? 6, bh = P.bench_h ?? 10, berm = P.berm ?? 8, face = P.face ?? 5, fr = P.floor_r ?? 40;
    const Rtop = fr + N * face + (N - 1) * berm; ctx.pit = { N, bh, berm, face, fr, Rtop };
    const pts = [new THREE.Vector2(0, -N * bh), new THREE.Vector2(fr, -N * bh)];
    for (let k = N - 1; k >= 0; k--) {
      const rIn = fr + (N - 1 - k) * (face + berm); pts.push(new THREE.Vector2(rIn + face, -k * bh));
      if (k > 0) pts.push(new THREE.Vector2(rIn + face + berm, -k * bh));
    }
    const geo = new THREE.LatheGeometry(pts, 72); strataUV(geo, -N * bh, 0);
    const pit = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ctx.strata, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
    pit.receiveShadow = true; pit.castShadow = false; scene.add(pit); // self-shadowing made the whole pit dark
    // water pond at the bottom (optional)
    if (P.water) { const w = new THREE.Mesh(new THREE.CircleGeometry(fr * 0.6, 40), mat(0x3f7f86, { rough: 0.1, metal: 0.3 })); w.rotation.x = -Math.PI / 2; w.position.y = -N * bh + 0.2; scene.add(w); }
    const ring = mesh(new THREE.RingGeometry(Rtop, 900, 72, 1), mat(groundColor, { rough: 1 })); ring.rotation.x = -Math.PI / 2; scene.add(ring);
  } else if (kind === 'cutaway') {
    // a slab of ground cut open at z=0; the half-tunnel notch runs along x at depth tunnel_y
    const D = sc.depth ?? 40, Lx = sc.length ?? 140, Lz = sc.width ?? 80; const ty = sc.tunnel_y ?? null, tr = (sc.tunnel_r ?? 3.3) + 0.02;
    ctx.tunnelLen = Lx / 2;
    const sh = new THREE.Shape(); // in (z, y) plane, extruded along x
    sh.moveTo(0, -D); sh.lineTo(-Lz, -D); sh.lineTo(-Lz, 0); sh.lineTo(0, 0);
    if (ty !== null) { sh.lineTo(0, ty + tr); sh.absarc(0, ty, tr, Math.PI / 2, (3 * Math.PI) / 2, false); }
    sh.lineTo(0, -D);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: Lx, bevelEnabled: false, curveSegments: 40 });
    // shape coords (sx, sy) -> world (z = sx, y = sy), extrude dir -> world x
    geo.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); geo.translate(Lx / 2, 0, 0); // det +1: faces stay outward
    strataUV(geo, -D, 0.01); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ctx.strata, roughness: 1, side: THREE.DoubleSide }));
    m.receiveShadow = true; m.castShadow = true; scene.add(m);
    const top = mesh(new THREE.PlaneGeometry(Lx, Lz), mat(sc.surface ?? C.grass, { rough: 1 })); top.rotation.x = -Math.PI / 2; top.position.set(0, 0.02, -Lz / 2); scene.add(top);
    const fl = mesh(new THREE.PlaneGeometry(1200, 1200), mat(0x6c7d52, { rough: 1 })); fl.rotation.x = -Math.PI / 2; fl.position.y = -D - 0.1; scene.add(fl);
  } else if (kind === 'sea') {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000, 1, 1), mat(C.water, { rough: 0.12, metal: 0.25 })); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = true; scene.add(sea);
    ctx.sea = sea;
  } else {
    const gr = mesh(new THREE.PlaneGeometry(2000, 2000), mat(groundColor, { rough: 1 })); gr.rotation.x = -Math.PI / 2; scene.add(gr);
    if (sc.rain) gr.material = mat(new THREE.Color(groundColor).multiplyScalar(0.75).getHex(), { rough: 0.6 });
    if (kind === 'site') { const r = rng(4); for (let i = 0; i < 40; i++) { const p = mesh(new THREE.CircleGeometry(3 + r() * 8, 10), mat(r() > 0.5 ? C.gravel : 0x8a5d3b, { rough: 1 })); p.rotation.x = -Math.PI / 2; p.position.set((r() - 0.5) * 160, 0.01 + i * 0.001, (r() - 0.5) * 160); p.receiveShadow = true; scene.add(p); } }
  }
}

function resolvePos(pos, ctx) {
  if (typeof pos === 'string' && pos.startsWith('pit:') && ctx.pit) {
    const [, b, a] = pos.split(':'); const P = ctx.pit; const ang = (+a || 0) * DEG; let k = b === 'floor' ? P.N : +b, r, y;
    if (k >= P.N) { r = P.fr * 0.45; y = -P.N * P.bh; } else if (k <= 0) { r = P.Rtop + 15; y = 0; }
    else { r = P.fr + (P.N - 1 - k) * (P.face + P.berm) + P.face + P.berm / 2; y = -k * P.bh; }
    return [Math.cos(ang) * r, y, -Math.sin(ang) * r];
  }
  return pos || [0, 0, 0];
}

// ---------------------------------------------------------------- scene setup + render
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(50, W / H, 0.5, 3000);
let current = null;

function disposeScene(sc) { sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }

window.setupScene = (sc, duration) => {
  if (current) disposeScene(current.scene);
  matCache.clear(); _dur = duration;
  const scene = new THREE.Scene(); const sk = SKY[sc.time || 'day'] || SKY.day;
  const ctx = { world: sc.world || 'site', night: sc.time === 'night', dur: duration };
  scene.background = skyTexture(sk);
  scene.fog = new THREE.Fog(sk.fog, sc.fog_near ?? 250, sc.fog_far ?? 1400);
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6b5a48, sk.hemi));
  const sun = new THREE.DirectionalLight(sk.sunColor, sk.sun); sun.castShadow = true;
  const ss = sc.shadow_size ?? 90; Object.assign(sun.shadow.camera, { left: -ss, right: ss, top: ss, bottom: -ss, near: 1, far: 800 });
  sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; scene.add(sun, sun.target);
  buildWorld(scene, sc, ctx);
  const objs = []; const byId = {};
  for (const spec of sc.objects || []) {
    const f = F[spec.type]; if (!f) { console.warn('unknown object', spec.type); continue; }
    spec.pos = resolvePos(spec.pos, ctx); if (spec.to) spec.to = resolvePos(spec.to, ctx);
    const o = f(spec, ctx); o.spec = spec;
    o.group.position.set(...spec.pos); if (spec.rot !== undefined && !spec.to) o.group.rotation.y = spec.rot * DEG;
    if (spec.scale) o.group.scale.setScalar(spec.scale);
    if (spec.tilt) { o.group.rotation.x = (spec.tilt[0] ?? 0) * DEG; o.group.rotation.z = (spec.tilt[1] ?? 0) * DEG; }
    scene.add(o.group); objs.push(o); if (spec.id) byId[spec.id] = o;
  }
  if (ctx.night) { const l = new THREE.PointLight(0xffe2b0, 3000, 200, 1.6); l.position.set(20, 30, 30); scene.add(l); }
  let rain = null;
  if (sc.rain) { const n = sc.rain_count ?? 2500; const geo = new THREE.BoxGeometry(0.02, 0.9, 0.02); rain = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xdfe8f0, transparent: true, opacity: 0.55 }), n); rain.userData.seeds = Array.from({ length: n }, (_, i) => { const r = rng(i + 3); return [r() - 0.5, r(), r() - 0.5, 0.8 + r() * 0.4]; }); scene.add(rain); }
  current = { scene, sc, objs, byId, sun, ss, sky: sk, rain };
  window.frame(0);
  return true;
};

function cameraAt(cam, p) {
  const c = current.sc.camera || {}; const e = easeIO(p);
  const T = new V3(...(c.target || [0, 5, 0]));
  if (c.follow && current.byId[c.follow]) T.add(current.byId[c.follow].group.position);
  if (c.target_to) T.lerp(new V3(...c.target_to), e);
  let D = c.dist ?? 60, Hh = c.height ?? 20, A = c.angle ?? 35;
  const mv = c.move || 'orbit';
  const sweep = c.sweep ?? (mv === 'orbit' ? 25 : 8);
  A += sweep * (e - 0.5);
  if (mv === 'push') D *= 1.15 - 0.4 * e;
  if (mv === 'pull') D *= 0.75 + 0.4 * e;
  if (mv === 'rise') Hh = lerp(c.height_from ?? Hh * 0.1, Hh, e);
  if (mv === 'drop') Hh = lerp(Hh, c.height_to ?? Hh * 0.15, e);
  if (mv === 'flyby') T.x += (e - 0.5) * D * 0.5;
  if (c.dist_to) D = lerp(c.dist ?? 60, c.dist_to, e);
  const shake = c.shake ? c.shake * Math.max(0, 1 - Math.abs(p - (c.shake_at ?? 0.35)) * 4) : 0;
  cam.position.set(T.x + Math.sin(A * DEG) * D, T.y + Hh, T.z + Math.cos(A * DEG) * D);
  cam.lookAt(T);
  if (shake) { cam.position.x += Math.sin(p * 300) * shake; cam.position.y += Math.cos(p * 270) * shake; }
  cam.fov = c.fov ?? 50; cam.updateProjectionMatrix();
  return T;
}

window.frame = (t) => {
  const d = Math.max(_dur, 0.01); const p = clamp(t / d);
  for (const o of current.objs) {
    const s = o.spec; let [a, b] = Array.isArray(s.progress) ? s.progress : [s.progress ?? 0, s.progress ?? 1];
    if (typeof s.progress === 'number') { a = b = s.progress; }
    const st = s.start ?? 0, en = s.end ?? 1; const local = clamp((p - st) / Math.max(en - st, 1e-3));
    o.update(lerp(a, b, local), t + (s.t_offset ?? 0));
  }
  const T = cameraAt(camera, p);
  if (current.rain) { const R = current.rain, box3 = current.sc.rain_box ?? 40, m4 = new THREE.Matrix4(); R.userData.seeds.forEach(([x, y, z, sp], i) => { const yy = ((y * 30 - t * 22 * sp) % 30 + 30) % 30; m4.makeTranslation(T.x + x * box3, T.y - 8 + yy, T.z + z * box3); R.setMatrixAt(i, m4); }); R.instanceMatrix.needsUpdate = true; }
  // keep the shadow camera centred on what we look at
  const sk = current.sky; const dir = new V3(...sk.dir).normalize();
  current.sun.position.copy(T).addScaledVector(dir, 300); current.sun.target.position.copy(T);
  renderer.render(current.scene, camera);
  return true;
};
window.kitReady = true;
