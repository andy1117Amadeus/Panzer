// ===== util.js — namespace, math, noise, geometry helpers =====
'use strict';
const PZ = window.PZ = window.PZ || {};
const V3 = THREE.Vector3;

PZ.DEG = Math.PI / 180;
PZ.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
PZ.lerp = (a, b, t) => a + (b - a) * t;
PZ.smooth = (a, b, v) => { const t = PZ.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
PZ.wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
PZ.approach = (cur, target, maxStep) => cur + PZ.clamp(target - cur, -maxStep, maxStep);
PZ.srgb = hex => new THREE.Color(hex).convertSRGBToLinear();

// ---- seeded RNG ----
PZ.rng = function (seed) {
  let s = seed >>> 0;
  const f = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  f.gauss = () => { let u = 0, v = 0; while (!u) u = f(); while (!v) v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return f;
};
PZ.gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// ---- 2D gradient (Perlin) noise ----
PZ.makeNoise = function (seed) {
  const r = PZ.rng(seed);
  const p = new Uint8Array(512);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const g = (ix, iy, dx, dy) => { const h = p[p[ix] + iy]; return gx[h] * dx + gy[h] * dy; };
    const u = fade(xf), v = fade(yf);
    const a = g(X, Y, xf, yf), b = g(X + 1, Y, xf - 1, yf);
    const c = g(X, Y + 1, xf, yf - 1), d = g(X + 1, Y + 1, xf - 1, yf - 1);
    return (a + u * (b - a) + v * (c - a + u * (d - c - b + a))) * 1.414;
  }
  n2.fbm = (x, y, oct = 4, lac = 2, gain = 0.5) => {
    let s = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { s += amp * n2(x * f, y * f); norm += amp; amp *= gain; f *= lac; }
    return s / norm;
  };
  n2.ridge = (x, y, oct = 4) => {
    let s = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { s += amp * (1 - Math.abs(n2(x * f, y * f))); norm += amp; amp *= 0.5; f *= 2; }
    return s / norm;
  };
  return n2;
};

// ---- geometry helpers ----
PZ.geo = {};
// Ensure non-indexed geometry with position/normal/uv and optional extra attributes.
PZ.geo.prep = function (g) {
  if (g.index) g = g.toNonIndexed();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
};
// Merge list of geometries (already transformed). extra: {name: itemSize} with defaults per geometry via g.userData.extra[name]
PZ.geo.merge = function (list, extra = {}) {
  const prepped = list.map(PZ.geo.prep);
  let total = 0;
  for (const g of prepped) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const ex = {};
  for (const k in extra) ex[k] = new Float32Array(total * extra[k]);
  let o = 0;
  for (const g of prepped) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array.subarray(0, n * 3), o * 3);
    nrm.set(g.attributes.normal.array.subarray(0, n * 3), o * 3);
    uv.set(g.attributes.uv.array.subarray(0, n * 2), o * 2);
    for (const k in extra) {
      const size = extra[k];
      if (g.attributes[k]) ex[k].set(g.attributes[k].array.subarray(0, n * size), o * size);
      else if (g.userData.extra && g.userData.extra[k]) {
        const d = g.userData.extra[k];
        for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) ex[k][(o + i) * size + j] = d[j];
      }
    }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const k in extra) out.setAttribute(k, new THREE.BufferAttribute(ex[k], extra[k]));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
};
PZ.geo.flat = function (g) { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); return g; };

// Transform helper: apply position / euler rotation / scale to a geometry (mutates & returns)
PZ.geo.xf = function (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));
  g.applyMatrix4(m);
  return g;
};

// Polygon utilities (2D arrays [[a,b],...])
PZ.poly = {};
PZ.poly.resample = function (pts, N) {
  const L = [];
  let tot = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    L.push(l); tot += l;
  }
  const out = [];
  let seg = 0, acc = 0;
  for (let k = 0; k < N; k++) {
    const d = (k / N) * tot;
    while (seg < pts.length - 1 && acc + L[seg] < d) { acc += L[seg]; seg++; }
    const t = L[seg] > 0 ? (d - acc) / L[seg] : 0;
    const a = pts[seg], b = pts[(seg + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
};
PZ.poly.roundRect = function (w, d, r, segs = 3, cx = 0, cz = 0) {
  const pts = [];
  const hw = w / 2, hd = d / 2;
  r = Math.min(r, hw, hd);
  const corners = [[hw - r, hd - r, 0], [-(hw - r), hd - r, Math.PI / 2], [-(hw - r), -(hd - r), Math.PI], [hw - r, -(hd - r), Math.PI * 1.5]];
  for (const [x, z, a0] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (i / segs) * Math.PI / 2;
      pts.push([cx + x + Math.cos(a) * r, cz + z + Math.sin(a) * r]);
    }
  }
  return pts;
};
PZ.poly.superEllipse = function (a, b, n, N, cx = 0, cz = 0) {
  const pts = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([cx + a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), cz + b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]);
  }
  return pts;
};
// Ensure counter-clockwise when viewed with first coord = x, second = z?  We compute signed area.
PZ.poly.area = pts => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
// Convex hull (monotone chain) of 2D points
PZ.poly.hull = function (points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper); // CCW
};
// Clip polygon to half plane y >= y0 (pts [z,y])
PZ.poly.clipAbove = function (pts, y0) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ain = a[1] >= y0, bin = b[1] >= y0;
    if (ain) out.push(a);
    if (ain !== bin) { const t = (y0 - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, y0]); }
  }
  return out;
};

// Loft: rings [{y, pts:[[x,z]...] (same count)}], caps. Returns indexed geometry (smooth) or flat.
PZ.geo.loft = function (rings, { capTop = true, capBottom = true, smooth = false } = {}) {
  const N = rings[0].pts.length;
  const pos = [], idx = [], uvs = [];
  for (let r = 0; r < rings.length; r++) {
    const R = rings[r];
    let acc = 0;
    for (let i = 0; i < N; i++) {
      const p = R.pts[i];
      pos.push(p[0], R.y, p[1]);
      if (i > 0) acc += Math.hypot(p[0] - R.pts[i - 1][0], p[1] - R.pts[i - 1][1]);
      uvs.push(acc, R.y);
    }
  }
  // ensure orientation: compute area of first ring in (x,z). We want outward-facing quads.
  const ccw = PZ.poly.area(rings[0].pts) > 0; // positive area in x-z (z "up" in 2d) means CCW looking from -y... handle by flip
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < N; i++) {
      const a = r * N + i, b = r * N + (i + 1) % N, c = (r + 1) * N + i, d = (r + 1) * N + (i + 1) % N;
      if (ccw) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const addCap = (ring, rIndex, up) => {
    const cx = ring.pts.reduce((s, p) => s + p[0], 0) / N, cz = ring.pts.reduce((s, p) => s + p[1], 0) / N;
    const ci = pos.length / 3;
    pos.push(cx, ring.y, cz); uvs.push(0, 0);
    // separate ring vertices for crisp cap normals
    const base = pos.length / 3;
    for (let i = 0; i < N; i++) { pos.push(ring.pts[i][0], ring.y, ring.pts[i][1]); uvs.push(ring.pts[i][0], ring.pts[i][1]); }
    for (let i = 0; i < N; i++) {
      const a = base + i, b = base + (i + 1) % N;
      if (up === ccw) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  if (capTop) addCap(rings[rings.length - 1], rings.length - 1, true);
  if (capBottom) addCap(rings[0], 0, false);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  if (smooth) {
    // smooth sides, but caps were separate verts so they stay crisp
    g.computeVertexNormals();
    g = g.toNonIndexed();
  } else {
    g = g.toNonIndexed();
    g.computeVertexNormals();
  }
  return g;
};

// Extrude a side profile [[z,y],...] across X (width), centered at x=0. Optional side taper fn(y)->inset.
PZ.geo.prismX = function (profile, width, { bevel = 0.015, inset = null } = {}) {
  const shape = new THREE.Shape();
  // ensure CCW in (z,y)
  let pts = profile.slice();
  if (PZ.poly.area(pts) < 0) pts.reverse();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const depth = Math.max(0.01, width - bevel * 2);
  let g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 1, curveSegments: 1 });
  // map: newX = -(oldZ - depth/2), newY = oldY, newZ = oldX  (det +1)
  const m = new THREE.Matrix4().set(0, 0, -1, depth / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1);
  g.applyMatrix4(m);
  if (inset) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const d = inset(y);
      const nx = Math.sign(x) * Math.max(0.02, Math.abs(x) - d);
      p.setX(i, nx);
    }
  }
  g = g.index ? g.toNonIndexed() : g;
  g.computeVertexNormals();
  return g;
};

PZ.geo.box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => PZ.geo.xf(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
// Cylinder along axis 'x' | 'y' | 'z'
PZ.geo.cyl = (rt, rb, h, seg, axis, x = 0, y = 0, z = 0, open = false) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  if (axis === 'x') g.rotateZ(-Math.PI / 2);
  else if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
};
// Lathe along +Z axis: profile [[r, z], ...]
PZ.geo.latheZ = (profile, seg, x = 0, y = 0, z = 0) => {
  const g = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1])), seg);
  // Lathe revolves around Y with points (r, y). Rotate so Y -> Z.
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
};
// Lathe along X axis (wheels): profile [[r, x], ...]
PZ.geo.latheX = (profile, seg) => {
  const g = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p[0], p[1])), seg);
  g.rotateZ(-Math.PI / 2);
  return g;
};

// OBB segment intersection in local space. Box center c (V3) half extents h (V3).
// Returns {t, axis, sign} for entry or null. p0,p1 local.
PZ.segBox = function (p0, p1, c, h) {
  let tmin = 0, tmax = 1, axis = -1, sign = 0;
  const d = [p1.x - p0.x, p1.y - p0.y, p1.z - p0.z];
  const o = [p0.x - c.x, p0.y - c.y, p0.z - c.z];
  const hh = [h.x, h.y, h.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < -hh[i] || o[i] > hh[i]) return null; continue; }
    let t1 = (-hh[i] - o[i]) / d[i], t2 = (hh[i] - o[i]) / d[i];
    let s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (axis < 0) return null; // started inside
  return { t: tmin, axis, sign };
};

PZ.fmt = n => Math.round(n).toLocaleString('en-US');
PZ.$ = id => document.getElementById(id);
PZ.isTouchDevice = () => (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
PZ.coarsePointer = () => {
  try { return matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches; } catch (e) { return false; }
};
PZ.preferTouchUI = () => {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('touch') === '1' || q.get('touch') === 'on') return true;
    if (q.get('touch') === '0' || q.get('touch') === 'off') return false;
  } catch (e) { }
  if (!PZ.isTouchDevice()) return false;
  if (PZ.coarsePointer()) return true;
  try { return Math.min(screen.width || 9999, screen.height || 9999) <= 920; } catch (e) { return false; }
};
PZ.viewSize = () => {
  const vv = window.visualViewport;
  return { w: Math.round((vv && vv.width) || innerWidth), h: Math.round((vv && vv.height) || innerHeight) };
};
