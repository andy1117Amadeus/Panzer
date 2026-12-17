// ===== tankmodel.js — procedural vehicle models built from real dimensions =====
'use strict';
(function () {
  const G = PZ.geo, D = PZ.DEG;

  // ---------------------------------------------------------------- materials
  const matCache = {};
  function camoMaterial(scheme, { spin = false, burnt = false, rubber = false, yOff = 0 } = {}) {
    const m = new THREE.MeshStandardMaterial({ color: rubber ? PZ.srgb(0x242322) : 0xffffff, roughness: rubber ? 0.92 : 0.74, metalness: rubber ? 0.0 : 0.15, side: THREE.DoubleSide });
    const u = {
      uCamo: { value: PZ.tex.camo(scheme) }, uNoise: { value: PZ.tex.noise() },
      uScale: { value: 0.2 }, uDirt: { value: PZ.srgb(0x5b4b37) }, uDirtAmt: { value: 0.75 },
      uBurn: { value: burnt ? 1 : 0 }, uYOff: { value: yOff }, uSpin: { value: new THREE.Vector2() }, uRubber: { value: rubber ? 1 : 0 },
    };
    m.userData.u = u;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vLP; varying vec3 vLN;
          ${spin ? 'attribute vec4 aHub; uniform vec2 uSpin;' : ''}`)
        .replace('#include <beginnormal_vertex>', spin ? `
          vec3 objectNormal = vec3(normal);
          vec3 spinPos = position;
          if (aHub.w > 0.5) {
            float dist = position.x > 0.0 ? uSpin.x : uSpin.y;
            float a = dist / aHub.z; float c = cos(a), s = sin(a);
            vec2 d = position.yz - aHub.xy;
            spinPos.yz = aHub.xy + vec2(c*d.x - s*d.y, s*d.x + c*d.y);
            objectNormal.yz = vec2(c*normal.y - s*normal.z, s*normal.y + c*normal.z);
          }` : `vec3 objectNormal = vec3(normal); vec3 spinPos = position;`)
        .replace('#include <begin_vertex>', `vec3 transformed = spinPos; vLP = spinPos; vLN = objectNormal;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vLP; varying vec3 vLN;
          uniform sampler2D uCamo; uniform sampler2D uNoise; uniform float uScale; uniform vec3 uDirt; uniform float uDirtAmt; uniform float uBurn; uniform float uRubber; uniform float uYOff;`)
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
          vec3 nn = normalize(vLN); vec3 tw = pow(abs(nn), vec3(4.0)); tw /= (tw.x + tw.y + tw.z + 1e-5);
          vec3 sp = vLP * uScale;
          vec3 camo = texture2D(uCamo, sp.zy).rgb * tw.x + texture2D(uCamo, sp.xz).rgb * tw.y + texture2D(uCamo, sp.xy).rgb * tw.z;
          camo = pow(camo, vec3(2.2));
          float nz = texture2D(uNoise, vLP.xz * 0.35 + vec2(vLP.y * 0.21, 0.0)).r;
          float nz2 = texture2D(uNoise, vLP.zy * 0.9).r;
          float low = clamp((1.15 - vLP.y - uYOff) / 0.9, 0.0, 1.0);
          float dirt = clamp(low * (0.35 + 0.9 * nz) + max(nn.y, 0.0) * 0.22 * nz2, 0.0, 1.0) * uDirtAmt;
          vec3 base = mix(camo, vec3(0.03), uRubber * 0.0);
          if (uRubber > 0.5) base = diffuse * (0.75 + 0.5 * nz2);
          else base *= diffuse;
          base = mix(base, uDirt * (0.7 + 0.6 * nz), clamp(dirt, 0.0, 0.85));
          vec3 burnt = vec3(0.035, 0.032, 0.03) * (0.6 + 0.8 * nz2) + vec3(0.05, 0.035, 0.02) * step(0.72, nz);
          base = mix(base, burnt, uBurn);
          vec4 diffuseColor = vec4(base, opacity);
          float dirtR = dirt;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + dirtR * 0.25 + uBurn * 0.2 - (1.0 - nz2) * 0.08, 0.0, 1.0);`);
    };
    m.customProgramCacheKey = () => 'camo' + (spin ? 'S' : '');
    return m;
  }
  PZ.camoMaterial = camoMaterial;
  function shared(name, make) { return matCache[name] || (matCache[name] = make()); }
  const sharedMats = () => ({
    metal: shared('metal', () => new THREE.MeshStandardMaterial({ color: PZ.srgb(0x3d3a36), roughness: 0.55, metalness: 0.65, side: THREE.DoubleSide })),
    dark: shared('dark', () => new THREE.MeshStandardMaterial({ color: PZ.srgb(0x121110), roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide })),
    rust: shared('rust', () => new THREE.MeshStandardMaterial({ color: PZ.srgb(0x5a3626), roughness: 0.95, metalness: 0.2, side: THREE.DoubleSide })),
    glass: shared('glass', () => new THREE.MeshStandardMaterial({ color: PZ.srgb(0x1a2a30), roughness: 0.08, metalness: 0.9 })),
    burnt: shared('burnt', () => camoMaterial('grau', { burnt: true })),
    burntMetal: shared('burntMetal', () => new THREE.MeshStandardMaterial({ color: PZ.srgb(0x1a1816), roughness: 0.95, metalness: 0.2, side: THREE.DoubleSide })),
  });

  // ---------------------------------------------------------------- kit
  function makeKit() {
    const B = {};
    const kit = {
      B,
      add(bucket, g) { (B[bucket] = B[bucket] || []).push(g); return g; },
      decals: [],
    };
    return kit;
  }
  // NB: clone() shares the userData object in r128 — give each geometry its own
  function hub(g, y, z, r) { g.userData = { extra: { aHub: [y, z, r, 1] } }; return g; }

  // ---------------------------------------------------------------- running gear parts
  // wheel geometry centred at origin, axis X. Returns {disc:[geo], tire:[geo]}
  function wheelParts(R, w, style) {
    const disc = [], tire = [];
    const hw = w / 2;
    if (style === 'christie') {
      // large rubber-tyred road wheel, cast disc with lightening holes and ribs
      tire.push(G.latheX([[R - 0.07, -hw], [R - 0.01, -hw], [R, -hw + 0.03], [R, hw - 0.03], [R - 0.01, hw], [R - 0.07, hw]], 28));
      disc.push(G.latheX([[0.001, hw + 0.05], [0.09, hw + 0.05], [0.11, hw + 0.01], [0.16, hw - 0.04], [R - 0.08, hw - 0.04], [R - 0.07, hw]], 24));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const rib = G.box(0.03, R - 0.2, 0.05, hw - 0.02, 0, 0);
        rib.translate(0, (R - 0.2) / 2 + 0.1, 0);
        rib.rotateX(a);
        disc.push(rib);
      }
    } else if (style === 'steel') {
      // steel-rimmed (internal rubber) wheel — Tiger II / late Tiger
      disc.push(G.latheX([[0.001, hw + 0.04], [0.08, hw + 0.04], [0.1, hw], [R * 0.55, hw - 0.03], [R - 0.05, hw - 0.01], [R, hw - 0.02], [R, -hw + 0.02], [R - 0.05, -hw]], 30));
      tire.push(G.latheX([[R * 0.62, hw - 0.015], [R * 0.66, hw - 0.005], [R * 0.7, hw - 0.015]], 30));
    } else {
      // rubber-tyred dished steel disc
      tire.push(G.latheX([[R - 0.075, -hw], [R - 0.012, -hw], [R, -hw + 0.02], [R, hw - 0.02], [R - 0.012, hw], [R - 0.075, hw]], 26));
      disc.push(G.latheX([[0.001, hw + 0.045], [R * 0.2, hw + 0.045], [R * 0.25, hw + 0.01], [R * 0.4, hw - 0.025], [R - 0.085, hw - 0.04], [R - 0.07, hw]], 24));
    }
    // bolts
    const nb = style === 'christie' ? 0 : 8;
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2;
      disc.push(G.cyl(0.018, 0.018, 0.03, 6, 'x', hw - 0.01, Math.cos(a) * R * 0.33, Math.sin(a) * R * 0.33));
    }
    return { disc, tire };
  }
  function sprocketParts(R, w, type, teeth = 18) {
    const parts = [];
    const hw = w / 2;
    if (type === 'roller') { // T-34 / IS style: two discs joined by rollers
      for (const s of [-1, 1]) parts.push(G.latheX([[0.001, s * hw], [R - 0.04, s * hw], [R - 0.04, s * (hw - 0.04)], [0.001, s * (hw - 0.04)]], 24));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push(G.cyl(0.05, 0.05, w - 0.06, 8, 'x', 0, Math.cos(a) * (R - 0.08), Math.sin(a) * (R - 0.08))); }
      parts.push(G.cyl(0.12, 0.14, w + 0.1, 12, 'x'));
    } else {
      parts.push(G.latheX([[0.001, hw + 0.09], [0.1, hw + 0.09], [0.14, hw + 0.03], [R * 0.6, hw], [R - 0.05, hw - 0.02], [R - 0.05, -hw + 0.02], [R * 0.6, -hw]], 24));
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2;
        for (const s of [-1, 1]) {
          const t = G.box(0.05, 0.07, 0.06, s * (hw - 0.04), 0, 0);
          t.translate(0, R - 0.03, 0); t.rotateX(a); parts.push(t);
        }
      }
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; parts.push(G.cyl(0.015, 0.015, 0.03, 5, 'x', hw + 0.04, Math.cos(a) * 0.17, Math.sin(a) * 0.17)); }
    }
    return parts;
  }
  function idlerParts(R, w, spoked = true) {
    const hw = w / 2;
    const parts = [G.latheX([[R - 0.06, -hw], [R, -hw + 0.02], [R, hw - 0.02], [R - 0.06, hw]], 24),
      G.latheX([[0.001, hw + 0.06], [0.09, hw + 0.06], [0.11, hw], [0.11, -hw]], 16)];
    const n = spoked ? 6 : 0;
    for (let i = 0; i < n; i++) { const sp = G.box(0.035, R - 0.12, 0.05, hw - 0.04, 0, 0); sp.translate(0, (R - 0.12) / 2 + 0.08, 0); sp.rotateX((i / n) * Math.PI * 2); parts.push(sp); }
    if (!spoked) parts.push(G.latheX([[0.11, hw - 0.03], [R - 0.06, hw - 0.03]], 24));
    return parts;
  }

  // Build the track loop path (z,y) from support circles; returns array of {z,y,nz,ny,s}
  function trackPath(gear) {
    const th = gear.thick || 0.06;
    const circles = [];
    circles.push([gear.sprocket.z, gear.sprocket.y, gear.sprocket.r]);
    circles.push([gear.idler.z, gear.idler.y, gear.idler.r]);
    for (const z of gear.wheels) circles.push([z, gear.wheelY, gear.wheelR]);
    const rollers = gear.rollers ? gear.rollers.zs.map(z => [z, gear.rollers.y, gear.rollers.r]) : [];
    for (const r of rollers) circles.push(r);
    const pts = [];
    for (const [cz, cy, r] of circles) for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; pts.push([cz + Math.cos(a) * (r + th / 2), cy + Math.sin(a) * (r + th / 2)]); }
    let hull = PZ.poly.hull(pts);
    let per = 0; for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const N = Math.round(per / 0.045);
    let loop = PZ.poly.resample(hull, N);
    // sag on top run
    const sag = gear.sag || 0;
    const supports = gear.wheels.map(z => [z, gear.wheelY, gear.wheelR]).concat(rollers);
    const topIdx = [];
    for (let i = 0; i < N; i++) {
      const a = loop[(i - 1 + N) % N], b = loop[(i + 1) % N];
      const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
      const ny = -dz / l;
      if (ny > 0.9) topIdx.push(i);
    }
    if (sag > 0 && topIdx.length > 4) {
      let zA = Infinity, zB = -Infinity;
      for (const i of topIdx) { zA = Math.min(zA, loop[i][0]); zB = Math.max(zB, loop[i][0]); }
      for (const i of topIdx) {
        const [z, y] = loop[i];
        let sup = -Infinity;
        for (const [cz, cy, r] of supports) { const R = r + th / 2, dz = z - cz; if (Math.abs(dz) < R) sup = Math.max(sup, cy + Math.sqrt(R * R - dz * dz)); }
        const bump = Math.sin(Math.PI * PZ.clamp((z - zA) / (zB - zA), 0, 1));
        loop[i] = [z, Math.max(sup, y - sag * Math.pow(bump, 0.6))];
      }
      // relax a bit for smoothness
      for (let it = 0; it < 2; it++) {
        const cp = loop.map(p => p.slice());
        for (const i of topIdx) { const a = cp[(i - 1 + N) % N], b = cp[(i + 1) % N]; loop[i][1] = Math.max(loop[i][1], (a[1] + b[1]) / 2 - 0.002); }
      }
    }
    const out = [];
    let s = 0;
    for (let i = 0; i < N; i++) {
      const a = loop[(i - 1 + N) % N], b = loop[(i + 1) % N], p = loop[i];
      const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
      if (i > 0) s += Math.hypot(p[0] - loop[i - 1][0], p[1] - loop[i - 1][1]);
      out.push({ z: p[0], y: p[1], nz: dy / l, ny: -dz / l, s });
    }
    out.total = s + Math.hypot(loop[0][0] - loop[N - 1][0], loop[0][1] - loop[N - 1][1]);
    return out;
  }
  function trackRibbon(path, x, w, th, pitch) {
    const N = path.length;
    const pos = [], nrm = [], uv = [], idx = [];
    const hw = w / 2, ht = th / 2;
    const vScale = 1 / (pitch * 2);
    // 4 strips: outer, inner, left edge, right edge. Duplicate first vertex at the end for UV seam.
    const strips = [
      { o: +1, xs: [x - hw, x + hw], n: (p) => [0, p.ny, p.nz] },
      { o: -1, xs: [x + hw, x - hw], n: (p) => [0, -p.ny, -p.nz] },
    ];
    let base = 0;
    for (const st of strips) {
      for (let i = 0; i <= N; i++) {
        const p = path[i % N], s = i === N ? path.total : p.s;
        for (let k = 0; k < 2; k++) {
          pos.push(st.xs[k], p.y + p.ny * ht * st.o, p.z + p.nz * ht * st.o);
          const n = st.n(p); nrm.push(n[0], n[1], n[2]);
          uv.push(k, s * vScale);
        }
      }
      for (let i = 0; i < N; i++) {
        const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c);
      }
      base += (N + 1) * 2;
    }
    // edges
    for (const side of [-1, 1]) {
      const xe = x + side * hw;
      for (let i = 0; i <= N; i++) {
        const p = path[i % N], s = i === N ? path.total : p.s;
        pos.push(xe, p.y + p.ny * ht, p.z + p.nz * ht); nrm.push(side, 0, 0); uv.push(0.02, s * vScale);
        pos.push(xe, p.y - p.ny * ht, p.z - p.nz * ht); nrm.push(side, 0, 0); uv.push(0.08, s * vScale);
      }
      for (let i = 0; i < N; i++) {
        const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
        if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
      base += (N + 1) * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // ---------------------------------------------------------------- convex hit volume helpers
  function planesFromProfile(profile, hw, sideSlope, ySlopeBase, tagFn) {
    // profile CCW in (z,y)
    let pts = profile.slice(); if (PZ.poly.area(pts) < 0) pts.reverse();
    const planes = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy);
      if (l < 1e-4) continue;
      const n = new THREE.Vector3(0, -dz / l, dy / l); // outward for CCW (right of tangent)
      const d = n.y * a[1] + n.z * a[0];
      planes.push({ n, d, tag: tagFn(n, a, b) });
    }
    const s = sideSlope * D;
    for (const sx of [-1, 1]) {
      const n = new THREE.Vector3(sx * Math.cos(s), Math.sin(s), 0);
      planes.push({ n, d: hw * Math.cos(s) + ySlopeBase * Math.sin(s), tag: 'side' });
    }
    return planes;
  }
  function planesFromRings(bot, top, y0, y1) {
    // bot/top: [[x,z]] same count, convex. Returns planes in local space.
    const planes = [];
    const N = bot.length;
    let ccw = PZ.poly.area(bot) > 0;
    for (let i = 0; i < N; i++) {
      const a = new THREE.Vector3(bot[i][0], y0, bot[i][1]), b = new THREE.Vector3(bot[(i + 1) % N][0], y0, bot[(i + 1) % N][1]);
      const c = new THREE.Vector3(top[i][0], y1, top[i][1]);
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      // ensure outward: centroid test
      const cen = new THREE.Vector3(0, (y0 + y1) / 2, 0);
      for (const p of bot) { cen.x += p[0] / N; cen.z += p[1] / N; }
      if (n.dot(a.clone().sub(cen)) < 0) n.negate();
      if (!isFinite(n.x)) continue;
      planes.push({ n, d: n.dot(a), tag: turretTag(n) });
    }
    planes.push({ n: new THREE.Vector3(0, 1, 0), d: y1, tag: 'top' });
    planes.push({ n: new THREE.Vector3(0, -1, 0), d: -y0, tag: 'bottom' });
    return planes;
  }
  function turretTag(n) {
    if (n.y > 0.8) return 'top';
    if (n.y < -0.8) return 'bottom';
    const a = Math.abs(Math.atan2(n.x, n.z));
    if (a < 50 * D) return 'front';
    if (a > 130 * D) return 'rear';
    return 'side';
  }
  function boxPlanes(cx, cy, cz, hx, hy, hz, tagFront = 'mantlet') {
    return [
      { n: new THREE.Vector3(1, 0, 0), d: cx + hx, tag: tagFront }, { n: new THREE.Vector3(-1, 0, 0), d: -(cx - hx), tag: tagFront },
      { n: new THREE.Vector3(0, 1, 0), d: cy + hy, tag: tagFront }, { n: new THREE.Vector3(0, -1, 0), d: -(cy - hy), tag: tagFront },
      { n: new THREE.Vector3(0, 0, 1), d: cz + hz, tag: tagFront }, { n: new THREE.Vector3(0, 0, -1), d: -(cz - hz), tag: tagFront },
    ];
  }
  // Cyrus–Beck: segment p0->p1 vs convex planes; returns {t, plane} or null
  PZ.segConvex = function (p0, p1, planes) {
    let tE = 0, tL = 1, hitP = null;
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    for (const pl of planes) {
      const n = pl.n;
      const denom = n.x * dx + n.y * dy + n.z * dz;
      const num = pl.d - (n.x * p0.x + n.y * p0.y + n.z * p0.z);
      if (Math.abs(denom) < 1e-12) { if (num < 0) return null; continue; }
      const t = num / denom;
      if (denom < 0) { if (t > tE) { tE = t; hitP = pl; } }
      else if (t < tL) tL = t;
      if (tE > tL) return null;
    }
    if (!hitP) return null;
    return { t: tE, plane: hitP };
  };

  // ---------------------------------------------------------------- common builders
  function buildHull(kit, M, ctx) {
    const H = M.hull;
    let prof = H.profile.slice(); if (PZ.poly.area(prof) < 0) prof.reverse();
    // lower tub (between the tracks)
    const lower = PZ.poly.clipAbove(prof.map(p => [p[0], -p[1]]), -H.spY - 0.02).map(p => [p[0], -p[1]]);
    kit.add('hull.camo', G.prismX(lower, H.tubW, { bevel: 0.01 }));
    // superstructure over the tracks
    const upper = PZ.poly.clipAbove(prof, H.spY);
    const s = (H.sideSlope || 0) * D;
    kit.add('hull.camo', G.prismX(upper, H.W, { bevel: 0.015, inset: y => Math.max(0, y - H.spY) * Math.tan(s) }));
    // sponson underside lip (dark shadow plate)
    // hit volumes
    const zs = prof.map(p => p[0]);
    const zMin = Math.min(...zs), zMax = Math.max(...zs);
    const gear = M.gear;
    const outerX = Math.max(H.W / 2, gear.trackX + gear.trackW / 2);
    let lowerHit = PZ.poly.clipAbove(prof.map(p => [p[0], -p[1]]), -H.spY).map(p => [p[0], -p[1]]);
    // extend lower hit volume to ground & track ends
    const tz0 = Math.min(gear.idler.z - gear.idler.r, gear.sprocket.z - gear.sprocket.r) - 0.05;
    const tz1 = Math.max(gear.idler.z + gear.idler.r, gear.sprocket.z + gear.sprocket.r) + 0.05;
    const lzMin = Math.min(tz0, ...lowerHit.map(p => p[0])), lzMax = Math.max(tz1, ...lowerHit.map(p => p[0]));
    lowerHit = [[lzMin, 0.1], [lzMax, 0.1], [lzMax, H.spY], [lzMin, H.spY]];
    // use real lower-front slope: replace front edge by the profile's lower part if it protrudes further
    const frontLow = prof.filter(p => p[1] <= H.spY + 1e-3 && p[0] > 0);
    const lowerPoly = PZ.poly.hull(lowerHit.concat(prof.filter(p => p[1] <= H.spY + 1e-3)));
    const tagHull = (part) => (n) => {
      if (n.y > 0.8) return 'top';
      if (n.y < -0.6) return 'bottom';
      if (n.z > 0.25) return part === 'lower' ? 'lower' : 'front';
      if (n.z < -0.25) return 'rear';
      return n.y > 0 ? 'top' : 'bottom';
    };
    ctx.hit.push({ name: 'hullLower', group: 'body', planes: planesFromProfile(lowerPoly, outerX, 0, 0, tagHull('lower')), low: true });
    ctx.hit.push({ name: 'hullUpper', group: 'body', planes: planesFromProfile(upper, H.W / 2, H.sideSlope || 0, H.spY, tagHull('upper')) });
    ctx.zMin = Math.min(zMin, lzMin); ctx.zMax = Math.max(zMax, lzMax); ctx.outerX = outerX;
    ctx.deckY = Math.max(...prof.map(p => p[1]));
    ctx.prof = prof;
    ctx.upper = upper;
    ctx.top = function (z) { // top surface height & slope at z
      let best = -1, slope = 0;
      for (let i = 0; i < prof.length; i++) {
        const a = prof[i], b = prof[(i + 1) % prof.length];
        if ((a[0] - z) * (b[0] - z) <= 0 && a[0] !== b[0]) {
          const t = (z - a[0]) / (b[0] - a[0]), y = a[1] + (b[1] - a[1]) * t;
          if (y > best) { best = y; slope = Math.atan2(b[1] - a[1], b[0] - a[0]); }
        }
      }
      // slope as angle of the surface (radians), positive when rising toward +z
      if (slope > Math.PI / 2) slope -= Math.PI; if (slope < -Math.PI / 2) slope += Math.PI;
      return { y: best, a: slope };
    };
    ctx.sideX = y => H.W / 2 - Math.max(0, y - H.spY) * Math.tan(s);
  }

  function buildGear(kit, M, ctx) {
    const g = M.gear;
    const th = g.thick || 0.06;
    const style = g.style || 'disc';
    const wparts = wheelParts(g.wheelR, g.dual ? g.wheelW || 0.11 : g.wheelW || 0.2, style);
    const addWheel = (x, y, z, R, parts, flip) => {
      for (const [bucket, list] of [['gear.camo', parts.disc], ['gear.rubber', parts.tire]]) {
        for (const p of list) {
          const q = p.clone();
          if (flip) { q.scale(-1, 1, 1); flipWinding(q); }
          q.translate(x, y, z);
          kit.add(bucket, hub(q, y, z, R));
        }
      }
    };
    const prep = parts => ({ disc: parts.disc.map(p => p.index ? p.toNonIndexed() : p), tire: parts.tire.map(p => p.index ? p.toNonIndexed() : p) });
    const wp = prep(wparts);
    for (const side of [-1, 1]) {
      const flip = side < 0;
      const xc = side * g.trackX;
      g.wheels.forEach((z, i) => {
        if (g.interleave) {
          const inner = i % 2 === 1;
          const off = g.interleave;
          const xs = inner ? [xc - side * off * 0.15, xc - side * off * 1.15] : [xc + side * off * 0.55, xc - side * off * 0.55];
          for (const x of xs) addWheel(x, g.wheelY, z, g.wheelR, wp, flip);
        } else if (g.dual) {
          const gap = g.dualGap || 0.13;
          addWheel(xc + side * gap, g.wheelY, z, g.wheelR, wp, flip);
          addWheel(xc - side * gap, g.wheelY, z, g.wheelR, wp, flip);
        } else addWheel(xc, g.wheelY, z, g.wheelR, wp, flip);
      });
      // sprocket
      const sp = g.sprocket;
      for (const p of sprocketParts(sp.r, g.trackW * 0.62, sp.type || 'teeth')) {
        const q = (p.index ? p.toNonIndexed() : p).clone(); if (flip) { q.scale(-1, 1, 1); flipWinding(q); }
        q.translate(xc, sp.y, sp.z); kit.add('gear.camo', hub(q, sp.y, sp.z, sp.r));
      }
      // final drive housing
      kit.add('hull.camo', G.cyl(0.2, 0.22, 0.25, 14, 'x', side * (g.trackX - g.trackW * 0.5 - 0.05), sp.y, sp.z));
      // idler
      const id = g.idler;
      for (const p of idlerParts(id.r, g.trackW * 0.55, id.spoked !== false)) {
        const q = (p.index ? p.toNonIndexed() : p).clone(); if (flip) { q.scale(-1, 1, 1); flipWinding(q); }
        q.translate(xc, id.y, id.z); kit.add('gear.camo', hub(q, id.y, id.z, id.r));
      }
      kit.add('hull.metal', G.box(0.12, 0.12, 0.35, side * (g.trackX - g.trackW * 0.5 - 0.06), id.y, id.z + Math.sign(-id.z) * 0.15));
      // return rollers
      if (g.rollers) {
        for (const z of g.rollers.zs) {
          const rp = G.latheX([[0.001, 0.06], [g.rollers.r - 0.01, 0.06], [g.rollers.r, 0.04], [g.rollers.r, -0.08], [g.rollers.r - 0.02, -0.1]], 14);
          const q = rp.toNonIndexed(); if (flip) { q.scale(-1, 1, 1); flipWinding(q); }
          q.translate(xc, g.rollers.y, z); kit.add('gear.rubber', hub(q, g.rollers.y, z, g.rollers.r));
          kit.add('hull.camo', G.box(0.18, 0.06, 0.08, side * (g.trackX - g.trackW / 2 - 0.02), g.rollers.y, z));
        }
      }
      // suspension arms / bogies (static)
      if (g.bogies === 'pz4') {
        for (let b = 0; b < g.wheels.length; b += 2) {
          const zc = (g.wheels[b] + g.wheels[b + 1]) / 2;
          kit.add('hull.camo', G.box(0.2, 0.22, 0.42, side * (g.trackX - 0.02), g.wheelY + 0.1, zc));
          kit.add('hull.metal', G.box(0.14, 0.05, 0.58, side * (g.trackX - 0.02), g.wheelY + 0.25, zc));
          kit.add('hull.camo', G.box(0.1, 0.1, 0.62, side * (g.trackX), g.wheelY, zc));
        }
      } else if (g.bogies === 'hvss') {
        for (let b = 0; b < g.wheels.length; b += 2) {
          const zc = (g.wheels[b] + g.wheels[b + 1]) / 2;
          kit.add('hull.camo', G.box(0.18, 0.3, 0.38, side * (g.trackX), g.wheelY + 0.12, zc));
          kit.add('hull.metal', G.cyl(0.05, 0.05, 0.5, 8, 'y', side * (g.trackX + side * 0.0), g.wheelY + 0.25, zc + 0.15));
          kit.add('hull.camo', G.box(0.14, 0.08, 0.72, side * (g.trackX), g.wheelY, zc));
        }
      } else if (g.bogies === 'vvss') {
        for (let b = 0; b < g.wheels.length; b += 2) {
          const zc = (g.wheels[b] + g.wheels[b + 1]) / 2;
          kit.add('hull.camo', G.box(0.16, 0.42, 0.32, side * (g.trackX - 0.02), g.wheelY + 0.2, zc));
          kit.add('hull.camo', G.box(0.12, 0.1, 0.6, side * g.trackX, g.wheelY, zc));
          kit.add('hull.metal', G.cyl(0.07, 0.09, 0.3, 10, 'y', side * (g.trackX + 0.0), g.wheelY + 0.18, zc - 0.12));
          kit.add('hull.metal', G.cyl(0.07, 0.09, 0.3, 10, 'y', side * (g.trackX + 0.0), g.wheelY + 0.18, zc + 0.12));
        }
      } else if (g.arms) {
        for (const z of g.wheels) kit.add('hull.camo', G.box(0.08, 0.08, g.wheelR * 1.2, side * (g.trackX - g.trackW * 0.5 + 0.02), g.wheelY + 0.06, z + g.wheelR * 0.45, -0.25));
      }
    }
    // track ribbons
    const path = trackPath(g);
    ctx.trackPath = path;
    ctx.tracks = [trackRibbon(path, g.trackX, g.trackW, th, g.pitch || 0.15), trackRibbon(path, -g.trackX, g.trackW, th, g.pitch || 0.15)];
    ctx.trackTop = Math.max(...path.map(p => p.y));
  }
  // swap vertices 1 & 2 of every triangle in all attributes (keeps smooth normals after a mirror)
  function flipWinding(q) {
    for (const name in q.attributes) {
      const a = q.attributes[name], s = a.itemSize, arr = a.array;
      for (let i = 0; i < a.count; i += 3) {
        for (let k = 0; k < s; k++) { const t = arr[(i + 1) * s + k]; arr[(i + 1) * s + k] = arr[(i + 2) * s + k]; arr[(i + 2) * s + k] = t; }
      }
      a.needsUpdate = true;
    }
  }

  // Turret from bottom/top polygons (welded) or rings (cast)
  function buildTurretBody(kit, T, ctx) {
    let rings;
    if (T.rings) rings = T.rings.map(r => ({ y: r.y, pts: PZ.poly.resample(r.pts, T.N || 48) }));
    else {
      const N = T.N || 48;
      const bot = PZ.poly.resample(T.poly, N);
      const top = bot.map(([x, z]) => [x * T.topScaleX, z >= 0 ? z * T.topScaleZf + (T.topDz || 0) : z * T.topScaleZr + (T.topDz || 0)]);
      rings = [{ y: 0, pts: bot }, { y: T.h, pts: top }];
    }
    kit.add('turret.camo', G.loft(rings, { smooth: !!T.cast }));
    // hit volume: use widest ring and top ring
    let widest = rings[0];
    for (const r of rings) { if (PZ.poly.area(r.pts) * Math.sign(PZ.poly.area(rings[0].pts)) > PZ.poly.area(widest.pts) * Math.sign(PZ.poly.area(rings[0].pts))) widest = r; }
    const simp = pts => PZ.poly.resample(pts, 16);
    const topR = rings[rings.length - 1];
    ctx.hit.push({ name: 'turret', group: 'turret', planes: planesFromRings(simp(widest.pts), simp(topR.pts), 0, topR.y) });
    ctx.turretTop = topR.y;
    ctx.turretRings = rings;
  }
  // sample turret surface x at (y,z) side; returns x of right side (positive) approx
  function turretSideX(ctx, y, z) {
    const rings = ctx.turretRings;
    let a = rings[0], b = rings[rings.length - 1];
    for (let i = 0; i < rings.length - 1; i++) if (y >= rings[i].y && y <= rings[i + 1].y) { a = rings[i]; b = rings[i + 1]; }
    const t = PZ.clamp((y - a.y) / ((b.y - a.y) || 1), 0, 1);
    const xAt = (pts) => { let best = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; if ((p[1] - z) * (q[1] - z) <= 0 && p[1] !== q[1]) { const x = p[0] + (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]); best = Math.max(best, x); } } return best; };
    return PZ.lerp(xAt(a.pts), xAt(b.pts), t);
  }

  function buildGun(kit, Gn, ctx) {
    // barrel along +Z from pivot. Profile [[r, z]]
    const prof = [];
    const z0 = Gn.start || 0.1;
    prof.push([0.001, z0]);
    prof.push([Gn.rBreech, z0]);
    if (Gn.sleeve) { prof.push([Gn.sleeve.r, z0 + 0.02]); prof.push([Gn.sleeve.r, z0 + Gn.sleeve.len]); prof.push([Gn.rBreech, z0 + Gn.sleeve.len + 0.05]); }
    const zEnd = z0 + Gn.len;
    if (Gn.swell) { prof.push([Gn.rMuzzle, zEnd - 0.35]); prof.push([Gn.rMuzzle * 1.18, zEnd - 0.12]); prof.push([Gn.rMuzzle * 1.18, zEnd]); }
    else prof.push([Gn.rMuzzle, zEnd]);
    prof.push([Gn.bore, zEnd]); prof.push([Gn.bore, zEnd - 0.4]);
    kit.add(Gn.barrelBucket || 'barrel.camo', G.latheZ(prof, 20));
    if (Gn.evac) kit.add('barrel.camo', G.latheZ([[Gn.rMuzzle, Gn.evac - 0.15], [Gn.rMuzzle * 1.55, Gn.evac - 0.05], [Gn.rMuzzle * 1.55, Gn.evac + 0.2], [Gn.rMuzzle, Gn.evac + 0.3]], 18));
    let muzzleZ = zEnd;
    const br = Gn.brake;
    if (br) {
      const r = br.r, L = br.len;
      if (br.type === 'de') { // double-baffle German / IS-2
        const z = zEnd;
        kit.add('barrel.camo', G.latheZ([[Gn.rMuzzle, z - 0.02], [r * 0.85, z], [r, z + 0.04], [r, z + L * 0.36], [r * 0.8, z + L * 0.38]], 20));
        kit.add('barrel.camo', G.latheZ([[r * 0.8, z + L * 0.58], [r, z + L * 0.6], [r, z + L * 0.96], [r * 0.85, z + L]], 20));
        kit.add('barrel.dark', G.cyl(r * 0.62, r * 0.62, L * 0.24, 14, 'z', 0, 0, z + L * 0.48));
        for (const s of [-1, 1]) kit.add('barrel.camo', G.box(r * 0.25, r * 1.6, L * 0.24, s * r * 0.15, 0, z + L * 0.48).translate(0, 0, 0));
        kit.add('barrel.camo', G.box(r * 2, r * 0.25, L * 0.24, 0, r * 0.78, z + L * 0.48));
        kit.add('barrel.camo', G.box(r * 2, r * 0.25, L * 0.24, 0, -r * 0.78, z + L * 0.48));
        muzzleZ = z + L;
      } else if (br.type === 'us') {
        const z = zEnd;
        kit.add('barrel.camo', G.latheZ([[Gn.rMuzzle, z], [r, z + 0.02], [r, z + L], [r * 0.7, z + L]], 18));
        for (let i = 0; i < 3; i++) kit.add('barrel.dark', G.box(r * 2.05, 0.025, 0.05, 0, 0, z + 0.06 + i * L * 0.3));
        muzzleZ = z + L;
      } else if (br.type === 'uk') {
        const z = zEnd;
        kit.add('barrel.camo', G.latheZ([[Gn.rMuzzle, z], [r, z + 0.03], [r, z + L * 0.4], [r * 0.7, z + L * 0.45], [r * 0.7, z + L * 0.55], [r, z + L * 0.6], [r, z + L], [Gn.rMuzzle, z + L]], 18));
        kit.add('barrel.dark', G.cyl(r * 0.55, r * 0.55, L * 0.12, 12, 'z', 0, 0, z + L * 0.5));
        muzzleZ = z + L;
      }
    }
    ctx.muzzleZ = muzzleZ;
  }

  // ---------------------------------------------------------------- detail helpers
  function H(kit) {
    const b = (bucket, ...a) => kit.add(bucket, G.box(...a));
    const c = (bucket, ...a) => kit.add(bucket, G.cyl(...a));
    return {
      b, c,
      hatchRound(bucket, x, y, z, r, rx = 0) { const g = G.cyl(r, r, 0.04, 18, 'y'); G.xf(g, x, y + 0.02, z, rx); kit.add(bucket, g); const h = G.box(r * 0.5, 0.03, 0.06, 0, 0.05, -r * 0.9); G.xf(h, x, y, z, rx); kit.add(bucket.replace('camo', 'metal'), h); },
      hatchRect(bucket, x, y, z, w, d, rx = 0) { const g = G.box(w, 0.04, d, 0, 0.02, 0); G.xf(g, x, y, z, rx); kit.add(bucket, g); for (const s of [-1, 1]) { const h = G.cyl(0.025, 0.025, 0.12, 6, 'x', s * w * 0.3, 0.04, -d / 2); G.xf(h, x, y, z, rx); kit.add(bucket.replace('camo', 'metal'), h); } },
      periscope(group, x, y, z, ry = 0) { const g = G.box(0.16, 0.1, 0.1, 0, 0.05, 0); G.xf(g, x, y, z, 0, ry); kit.add(group + '.camo', g); const gl = G.box(0.12, 0.04, 0.02, 0, 0.06, 0.055); G.xf(gl, x, y, z, 0, ry); kit.add(group + '.dark', gl); },
      headlight(x, y, z, r = 0.09) { kit.add('hull.camo', G.cyl(r, r * 0.8, 0.16, 12, 'z', x, y, z)); kit.add('hull.glass', G.cyl(r * 0.85, r * 0.85, 0.02, 12, 'z', x, y, z + 0.08)); kit.add('hull.metal', G.cyl(0.02, 0.02, 0.18, 5, 'y', x, y - 0.12, z - 0.03)); },
      ballMG(x, y, z, tilt = 0, r = 0.13) { const s = new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2); s.rotateX(Math.PI / 2); G.xf(s, x, y, z, tilt); kit.add('hull.camo', s); const bar = G.cyl(0.018, 0.022, 0.42, 8, 'z', 0, 0, 0.2); G.xf(bar, x, y, z, tilt); kit.add('hull.metal', bar); },
      grille(x, y, z, w, d, n = 8) { kit.add('hull.dark', G.box(w, 0.02, d, x, y + 0.005, z)); for (let i = 0; i < n; i++) kit.add('hull.camo', G.box(w - 0.04, 0.025, 0.025, x, y + 0.02, z - d / 2 + (i + 0.5) * d / n)); },
      tool(x, y, z, len, ry = 0, r = 0.02) { const g = G.cyl(r, r, len, 6, 'z'); G.xf(g, x, y, z, 0, ry); kit.add('hull.metal', g); },
      shovel(x, y, z, ry = 0) { const g = G.cyl(0.018, 0.018, 0.8, 6, 'z', 0, 0, 0.2); G.xf(g, x, y, z, 0, ry); kit.add('hull.rust', g); const bl = G.box(0.2, 0.02, 0.28, 0, 0, -0.32); G.xf(bl, x, y, z, 0, ry); kit.add('hull.metal', bl); },
      cable(x, y, z, len, ry = 0) { for (const off of [-0.03, 0.03]) { const g = G.cyl(0.018, 0.018, len, 6, 'z', off, 0, 0); G.xf(g, x, y, z, 0, ry); kit.add('hull.metal', g); } },
      exhaust(x, y, z, len, r, axis = 'y') { kit.add('hull.rust', G.cyl(r, r, len, 12, axis, x, y, z)); },
      // row of spare track links across x lying on a plate whose normal is tilted 'tilt' rad from vertical toward +z
      links(bucket, x, y, z, n, w, tilt = 0, pitch = 0.16) { for (let i = 0; i < n; i++) { const ox = (i - (n - 1) / 2) * pitch; const g = G.box(pitch - 0.015, 0.05, w, ox, 0, 0); G.xf(g, x, y, z, tilt); kit.add(bucket, g); const hh = G.box(0.06, 0.08, 0.05, ox, 0.04, 0); G.xf(hh, x, y, z, tilt); kit.add(bucket, hh); } },
      linksV(bucket, x, y, z, n, w, ry, pitch = 0.16, tiltZ = 0) { // vertical stack on a side plate
        for (let i = 0; i < n; i++) { const g = G.box(pitch - 0.015, 0.05, w, (i - (n - 1) / 2) * pitch, 0, 0); G.xf(g, 0, 0, 0, 0, 0, Math.PI / 2); G.xf(g, x, y, z, 0, ry, tiltZ); kit.add(bucket, g); }
      },
      antenna(bucket, x, y, z, len) { kit.add(bucket, G.cyl(0.006, 0.012, len, 5, 'y', x, y + len / 2, z)); kit.add(bucket, G.cyl(0.04, 0.05, 0.08, 8, 'y', x, y, z)); },
      fuelDrum(x, y, z, r, len, axis = 'z') { kit.add('hull.camo', G.cyl(r, r, len, 16, axis, x, y, z)); for (const s of [-0.4, 0.4]) kit.add('hull.metal', G.cyl(r + 0.012, r + 0.012, 0.03, 16, axis, x, y, z + (axis === 'z' ? s * len : 0))); },
      rail(bucket, pts, r = 0.014) { for (let i = 0; i < pts.length - 1; i++) { const a = new THREE.Vector3(...pts[i]), bb = new THREE.Vector3(...pts[i + 1]); const l = a.distanceTo(bb); const g = new THREE.CylinderGeometry(r, r, l, 5); g.translate(0, l / 2, 0); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), bb.clone().sub(a).normalize()); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q)); g.translate(a.x, a.y, a.z); kit.add(bucket, g); } },
      cupolaDE(x, y, z, r = 0.32, h = 0.24, n = 7) {
        kit.add('turret.camo', G.cyl(r, r + 0.02, h, 22, 'y', x, y + h / 2, z));
        kit.add('turret.camo', G.cyl(r + 0.05, r + 0.05, 0.05, 22, 'y', x, y + h, z));
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.3; kit.add('turret.dark', G.box(0.1, 0.06, 0.03, x + Math.sin(a) * (r + 0.005), y + h * 0.6, z + Math.cos(a) * (r + 0.005), 0, a)); }
        const lid = G.cyl(r - 0.04, r - 0.04, 0.05, 20, 'y', 0, 0, 0); G.xf(lid, x, y + h + 0.05, z, 0.0); kit.add('turret.camo', lid);
        kit.add('turret.metal', G.cyl(0.04, 0.04, 0.06, 8, 'y', x, y + h + 0.1, z));
      },
      smokeCups(group, x, y, z, n, ry) { for (let i = 0; i < n; i++) { const g = G.cyl(0.045, 0.045, 0.22, 8, 'z', 0, i * 0.11, 0); G.xf(g, x, y, z, -0.6, ry); kit.add(group + '.metal', g); } },
      box: (bucket, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => kit.add(bucket, G.box(w, h, d, x, y, z, rx, ry, rz)),
    };
  }

  // ---------------------------------------------------------------- MODEL DEFINITIONS
  const MODELS = {};

  // ======== Pz.Kpfw. IV Ausf. H ========
  MODELS.pz4h = () => ({
    camo: 'stripes', mark: 'DE',
    hull: {
      profile: [[-2.52, 0.46], [2.22, 0.44], [2.5, 0.62], [2.56, 1.02], [2.2, 1.17], [2.12, 1.7], [-0.6, 1.72], [-1.1, 1.66], [-2.45, 1.64], [-2.58, 1.05]],
      W: 2.86, tubW: 1.98, spY: 1.06, sideSlope: 0,
    },
    gear: {
      trackW: 0.40, trackX: 1.23, wheelR: 0.235, wheelY: 0.295, style: 'disc', dual: true, wheelW: 0.1, dualGap: 0.07,
      wheels: [1.83, 1.30, 0.80, 0.27, -0.22, -0.75, -1.25, -1.78], bogies: 'pz4',
      sprocket: { z: 2.32, y: 0.62, r: 0.33 }, idler: { z: -2.42, y: 0.56, r: 0.29 },
      rollers: { zs: [1.55, 0.55, -0.48, -1.5], y: 0.93, r: 0.1 }, pitch: 0.12, trackStyle: 'german',
    },
    turret: { ring: [0.2, 1.72], poly: [[0.6, 0.9], [-0.6, 0.9], [-0.92, 0.5], [-0.92, -0.78], [-0.68, -1.05], [0.68, -1.05], [0.92, -0.78], [0.92, 0.5]], h: 0.68, topScaleX: 0.66, topScaleZf: 0.86, topScaleZr: 0.84 },
    gun: { pivot: [0.36, 0.88], len: 3.4, rBreech: 0.085, rMuzzle: 0.06, bore: 0.0375, sleeve: { len: 0.45, r: 0.11 }, brake: { type: 'de', r: 0.1, len: 0.36 } },
    mantlet: { w: 1.06, h: 0.42, d: 0.22, kind: 'box' },
    details(kit, h, ctx) {
      const t = ctx.top;
      // glacis/driver plate details
      h.b('hull.camo', 0.5, 0.18, 0.12, 0.5, 1.48, 2.15); // driver visor
      h.b('hull.dark', 0.26, 0.03, 0.02, 0.5, 1.5, 2.22);
      h.ballMG(-0.5, 1.45, 2.14, 0);
      h.hatchRect('hull.camo', 0.55, 1.1, 2.38, 0.55, 0.36, 0.39); h.hatchRect('hull.camo', -0.55, 1.1, 2.38, 0.55, 0.36, 0.39);
      h.links('hull.metal', 0, 0.82, 2.56, 6, 0.36, 1.42, 0.14);
      h.headlight(0.95, 1.18, 2.4);
      // fenders full length over tracks
      for (const s of [-1, 1]) {
        h.b('hull.camo', 0.48, 0.02, 4.4, s * 1.2, 1.065, -0.15);
        h.b('hull.camo', 0.48, 0.02, 0.6, s * 1.2, 0.95, 2.35, -0.35);
        h.b('hull.camo', 0.48, 0.02, 0.4, s * 1.2, 1.03, -2.55, 0.25);
        // schürzen: hanging side skirts (one plate missing)
        for (let i = 0; i < 5; i++) { if (s > 0 && i === 3) continue; h.b('hull.camo', 0.012, 0.92, 0.93, s * 1.58, 1.08, 1.9 - i * 0.95, 0, 0, s * 0.06); }
        h.b('hull.metal', 0.04, 0.04, 5.6, s * 1.5, 1.52, -0.3);
        for (let i = 0; i < 6; i++) h.b('hull.metal', 0.2, 0.03, 0.04, s * 1.42, 1.5, 2.0 - i * 0.98);
      }
      // tools on fender
      h.shovel(1.12, 1.1, -0.6, 0); h.tool(-1.12, 1.1, 0.4, 1.4); h.tool(-1.02, 1.1, -0.9, 1.0, 0, 0.03);
      h.b('hull.camo', 0.3, 0.18, 0.5, 1.15, 1.16, -1.6);
      // engine deck
      h.hatchRect('hull.camo', 0.45, 1.66, -1.5, 0.6, 0.7); h.hatchRect('hull.camo', -0.45, 1.66, -1.5, 0.6, 0.7);
      h.grille(0, 1.66, -2.2, 1.6, 0.35, 6);
      // rear: muffler and idlers
      h.exhaust(0, 0.88, -2.72, 1.0, 0.15, 'x'); h.exhaust(0.6, 1.1, -2.7, 0.35, 0.06);
      h.b('hull.camo', 1.6, 0.25, 0.2, 0, 1.4, -2.62);
      h.antenna('hull.metal', -1.0, 1.64, -2.2, 2.0);
      // turret schürzen
      ctx.turretExtra.push((k, hh) => {
        for (const s of [-1, 1]) { hh.b('turret.camo', 0.012, 0.66, 1.55, s * 1.24, 0.36, -0.2, 0, s * -0.12); hh.b('turret.metal', 0.25, 0.03, 0.04, s * 1.08, 0.66, 0.3); }
        hh.b('turret.camo', 2.2, 0.66, 0.012, 0, 0.36, -1.3);
        hh.b('turret.camo', 0.9, 0.42, 0.5, 0, 0.34, -1.25); // stowage bin
        hh.cupolaDE(0, 0.68, -0.6, 0.31, 0.24);
        hh.hatchRound('turret.camo', 0.42, 0.62, 0.2, 0.2);
        hh.b('turret.camo', 0.18, 0.08, 0.18, -0.35, 0.69, 0.3); // vent
      });
    },
    decals: [{ g: 'hull', kind: 'insignia', y: 1.38, z: -0.7, s: 0.5 }, { g: 'turret', kind: 'number', y: 0.36, z: -0.4, s: 0.55, x: 1.25 }],
  });

  // ======== Pz.Kpfw. III Ausf. J ========
  MODELS.pz3j = () => ({
    camo: 'grau', mark: 'DE',
    hull: {
      profile: [[-2.45, 0.5], [2.02, 0.48], [2.42, 0.72], [2.46, 1.06], [2.06, 1.32], [2.0, 1.72], [-0.85, 1.72], [-1.2, 1.66], [-2.3, 1.62], [-2.5, 1.02]],
      W: 2.93, tubW: 2.08, spY: 1.1, sideSlope: 0,
    },
    gear: {
      trackW: 0.38, trackX: 1.28, wheelR: 0.26, wheelY: 0.32, style: 'disc', dual: true, wheelW: 0.11, dualGap: 0.07, arms: true,
      wheels: [1.62, 1.0, 0.38, -0.25, -0.88, -1.5],
      sprocket: { z: 2.22, y: 0.7, r: 0.33 }, idler: { z: -2.36, y: 0.66, r: 0.3 },
      rollers: { zs: [1.2, 0.05, -1.1], y: 0.98, r: 0.1 }, pitch: 0.12, trackStyle: 'german',
    },
    turret: { ring: [0.1, 1.72], poly: [[0.52, 0.86], [-0.52, 0.86], [-0.88, 0.38], [-0.88, -0.72], [-0.72, -0.94], [0.72, -0.94], [0.88, -0.72], [0.88, 0.38]], h: 0.64, topScaleX: 0.68, topScaleZf: 0.82, topScaleZr: 0.86 },
    gun: { pivot: [0.33, 0.84], len: 3.0, rBreech: 0.07, rMuzzle: 0.048, bore: 0.025, sleeve: { len: 0.5, r: 0.09 }, swell: true },
    mantlet: { w: 0.95, h: 0.42, d: 0.16, kind: 'box' },
    details(kit, h, ctx) {
      h.b('hull.camo', 0.5, 0.18, 0.12, 0.5, 1.5, 2.03); h.b('hull.dark', 0.26, 0.03, 0.02, 0.5, 1.52, 2.1);
      h.ballMG(-0.5, 1.48, 2.03);
      h.hatchRect('hull.camo', 0.55, 1.18, 2.26, 0.5, 0.38, 0.57); h.hatchRect('hull.camo', -0.55, 1.18, 2.26, 0.5, 0.38, 0.57);
      h.links('hull.metal', 0, 0.9, 2.47, 7, 0.34, 1.45, 0.12);
      h.headlight(0.95, 1.2, 2.3); h.headlight(-0.95, 1.2, 2.3);
      for (const s of [-1, 1]) {
        h.b('hull.camo', 0.44, 0.02, 4.3, s * 1.28, 1.1, -0.1);
        h.b('hull.camo', 0.44, 0.02, 0.55, s * 1.28, 0.98, 2.3, -0.4);
        h.b('hull.camo', 0.44, 0.02, 0.35, s * 1.28, 1.05, -2.42, 0.3);
      }
      h.shovel(1.2, 1.14, 0.3); h.tool(-1.18, 1.14, 0.2, 1.6); h.cable(-1.2, 1.14, -1.2, 1.4);
      h.hatchRect('hull.camo', 0.48, 1.64, -1.6, 0.6, 0.6); h.hatchRect('hull.camo', -0.48, 1.64, -1.6, 0.6, 0.6);
      h.grille(0, 1.66, -0.95, 1.6, 0.3, 5);
      h.exhaust(0, 0.95, -2.62, 1.1, 0.13, 'x');
      for (let i = 0; i < 5; i++) h.b('hull.metal', 0.07, 0.16, 0.07, -0.6 + i * 0.3, 1.5, -2.5);
      h.antenna('hull.metal', -1.1, 1.62, -1.8, 2.0);
      ctx.turretExtra.push((k, hh) => {
        hh.b('turret.camo', 1.2, 0.42, 0.45, 0, 0.3, -1.12); // Rommelkiste
        hh.cupolaDE(0, 0.64, -0.55, 0.3, 0.22);
        for (const s of [-1, 1]) { hh.b('turret.camo', 0.02, 0.38, 0.5, s * 0.8, 0.32, -0.05, 0, s * 0.1, s * -0.42); }
        hh.b('turret.camo', 0.2, 0.08, 0.2, 0.3, 0.66, 0.25);
      });
    },
    decals: [{ g: 'hull', kind: 'insignia', y: 1.42, z: -0.2, s: 0.45 }, { g: 'turret', kind: 'number', y: 0.34, z: -1.12, s: 0.5, x: 0.62, mode: 'side' }],
  });

  // ======== Panther Ausf. G ========
  function pantherHull(deckY = 1.88) {
    return {
      profile: [[-3.32, 0.56], [2.73, 0.56], [3.43, 1.05], [2.24, deckY], [-2.93, deckY - 0.02], [-3.43, 1.0]],
      W: 3.27, tubW: 1.85, spY: 1.33, sideSlope: 30,
    };
  }
  function pantherGear() {
    const wheels = []; for (let i = 0; i < 8; i++) wheels.push(2.3 - i * 0.665);
    return {
      trackW: 0.66, trackX: 1.3, wheelR: 0.43, wheelY: 0.49, style: 'disc', interleave: 0.17, wheelW: 0.1, wheels,
      sprocket: { z: 2.98, y: 0.9, r: 0.39 }, idler: { z: -2.98, y: 0.82, r: 0.33 }, sag: 0.16, pitch: 0.153, trackStyle: 'german',
    };
  }
  function pantherHullDetails(h, ctx, casemate) {
    // front
    if (!casemate) h.ballMG(-0.6, 1.47, 2.85, -55 * D, 0.15);
    for (const s of [-1, 1]) h.b('hull.camo', 0.12, 0.35, 0.28, s * 0.75, 0.9, 3.38, 0.5);
    for (const s of [-1, 1]) { h.b('hull.metal', 0.06, 0.18, 0.2, s * 0.75, 0.72, 3.25); }
    h.headlight(1.15, 1.6, 2.62, 0.09);
    for (const s of [-1, 1]) {
      // fenders and schürzen
      h.b('hull.camo', 0.66, 0.02, 0.6, s * 1.32, 1.28, 3.08, -0.5);
      h.b('hull.metal', 0.04, 0.04, 5.6, s * 1.645, 1.32, -0.2);
      for (let i = 0; i < 6; i++) { if ((s > 0 && i === 2) || (s < 0 && i === 5)) continue; h.b('hull.camo', 0.012, 0.5, 0.92, s * 1.66, 1.06, 2.3 - i * 0.93, 0, 0, s * 0.03); }
      // tools on sponson side
      const sx = ctx.sideX(1.6);
      h.cable(s * (sx + 0.04), 1.55, 0.2, 3.2, 0);
      h.tool(s * (sx + 0.03), 1.75, -1.1, 1.6, 0, 0.025);
    }
    // engine deck
    const dy = ctx.deckY;
    for (const s of [-1, 1]) { h.grille(s * 0.75, dy, -1.95, 0.75, 0.85, 7); h.c('hull.camo', 0.22, 0.22, 0.06, 16, 'y', s * 0.75, dy + 0.03, -2.65); }
    h.hatchRect('hull.camo', 0, dy, -2.0, 0.6, 0.85);
    // rear exhausts and boxes
    for (const s of [-1, 1]) {
      h.exhaust(s * 0.32, 1.45, -3.36, 0.9, 0.08); h.exhaust(s * 0.55, 1.35, -3.34, 0.55, 0.055);
      h.b('hull.camo', 0.65, 0.35, 0.4, s * 1.0, 1.42, -3.3, 0.5);
      h.b('hull.metal', 0.08, 0.2, 0.2, s * 0.5, 0.75, -3.36);
    }
    h.antenna('hull.metal', -1.0, dy, -2.7, 1.9);
  }
  MODELS.panther = () => ({
    camo: 'ambush', mark: 'DE',
    hull: pantherHull(),
    gear: pantherGear(),
    turret: { ring: [0.25, 1.88], poly: [[0.82, 1.05], [-0.82, 1.05], [-1.12, 0.62], [-1.1, -1.08], [-0.86, -1.34], [0.86, -1.34], [1.1, -1.08], [1.12, 0.62]], h: 0.8, topScaleX: 0.66, topScaleZf: 0.85, topScaleZr: 0.75, topDz: 0.0 },
    gun: { pivot: [0.42, 1.08], len: 5.0, rBreech: 0.09, rMuzzle: 0.062, bore: 0.0375, sleeve: { len: 0.4, r: 0.12 }, brake: { type: 'de', r: 0.11, len: 0.42 } },
    mantlet: { w: 1.28, h: 0.74, d: 0.3, kind: 'pantherG' },
    details(kit, h, ctx) {
      pantherHullDetails(h, ctx, false);
      h.periscope('hull', 0.6, ctx.deckY, 2.0); h.periscope('hull', -0.6, ctx.deckY, 2.0);
      h.hatchRound('hull.camo', 0.6, ctx.deckY, 1.55, 0.3); h.hatchRound('hull.camo', -0.6, ctx.deckY, 1.55, 0.3);
      ctx.turretExtra.push((k, hh) => {
        hh.cupolaDE(0.42, 0.8, -0.45, 0.3, 0.22, 7);
        hh.hatchRound('turret.camo', -0.4, 0.79, -0.2, 0.25);
        hh.hatchRound('turret.camo', 0, 0.4, -1.28, 0.24, Math.PI / 2 + 0.35);
        hh.b('turret.camo', 0.18, 0.12, 0.18, -0.45, 0.82, 0.5);
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) hh.b('turret.metal', 0.03, 0.03, 0.12, s * 0.95, 0.75, -0.7 + i * 0.5);
      });
    },
    decals: [{ g: 'hull', kind: 'insignia', y: 1.6, z: -1.3, s: 0.45 }, { g: 'turret', kind: 'number', y: 0.42, z: -0.35, s: 0.6 }],
  });

  // ======== Jagdpanther ========
  MODELS.jagdpanther = () => ({
    camo: 'ambush', mark: 'DE', casemate: true,
    hull: pantherHull(),
    gear: pantherGear(),
    // casemate built as prism in turret-local space (turret origin at deck, z=0)
    casemate: { profile: [[2.24, 0], [1.3, 0.67], [-0.95, 0.67], [-1.42, 0]], W: 2.66, slope: 30 },
    turret: { ring: [0, 1.88] },
    gun: { pivot: [0.3, 1.62], len: 5.4, rBreech: 0.095, rMuzzle: 0.066, bore: 0.044, sleeve: { len: 0.3, r: 0.13 }, brake: { type: 'de', r: 0.13, len: 0.48 } },
    mantlet: { w: 0.75, h: 0.75, d: 0.5, kind: 'saukopf' },
    details(kit, h, ctx) {
      pantherHullDetails(h, ctx, true);
      ctx.turretExtra.push((k, hh) => {
        hh.ballMG(-0.72, 0.3, 1.72, -0.6, 0.12);
        hh.periscope('turret', 0.65, 0.67, 1.1); hh.periscope('turret', -0.4, 0.67, 0.9);
        hh.hatchRound('turret.camo', 0.6, 0.67, 0.4, 0.28); hh.hatchRound('turret.camo', -0.6, 0.67, -0.4, 0.28);
        hh.hatchRect('turret.camo', 0, 0.67, -0.6, 0.6, 0.5);
        hh.b('turret.camo', 0.16, 0.14, 0.16, 0.5, 0.74, 1.05);
      });
    },
    decals: [{ g: 'hull', kind: 'insignia', y: 1.6, z: -1.6, s: 0.45 }, { g: 'turret', kind: 'number', y: 0.32, z: 0.0, s: 0.55 }],
  });

  // ======== Tiger I ========
  MODELS.tiger1 = () => {
    const wheels = []; for (let i = 0; i < 8; i++) wheels.push(2.18 - i * 0.655);
    return {
      camo: 'tiger', mark: 'DE',
      hull: {
        profile: [[-2.98, 0.5], [2.62, 0.47], [3.06, 1.06], [2.6, 1.17], [2.47, 1.95], [-2.6, 1.95], [-3.08, 1.9], [-3.16, 0.85]],
        W: 3.56, tubW: 1.8, spY: 1.32, sideSlope: 0,
      },
      gear: {
        trackW: 0.725, trackX: 1.42, wheelR: 0.40, wheelY: 0.47, style: 'steel', interleave: 0.2, wheelW: 0.09, wheels,
        sprocket: { z: 2.78, y: 0.88, r: 0.42 }, idler: { z: -2.84, y: 0.8, r: 0.31 }, sag: 0.14, pitch: 0.13, trackStyle: 'german',
      },
      turret: {
        ring: [0.1, 1.95], cast: false,
        poly: (() => { const p = [[1.0, 0.95], [-1.0, 0.95], [-1.1, 0.2]]; for (let i = 1; i < 12; i++) { const a = Math.PI + (i / 12) * Math.PI; p.push([Math.cos(a) * 1.1, 0.2 + Math.sin(a) * 1.7]); } p.push([1.1, 0.2]); return p; })(),
        h: 0.82, topScaleX: 0.98, topScaleZf: 0.98, topScaleZr: 0.98, N: 56,
      },
      gun: { pivot: [0.42, 1.0], len: 4.55, rBreech: 0.095, rMuzzle: 0.072, bore: 0.044, sleeve: { len: 0.5, r: 0.14 }, brake: { type: 'de', r: 0.14, len: 0.48 } },
      mantlet: { w: 1.45, h: 0.8, d: 0.22, kind: 'tiger' },
      details(kit, h, ctx) {
        h.b('hull.camo', 0.6, 0.2, 0.12, 0.6, 1.62, 2.5); h.b('hull.dark', 0.3, 0.035, 0.02, 0.6, 1.64, 2.565);
        h.ballMG(-0.62, 1.6, 2.48);
        h.headlight(1.3, 1.25, 2.85); h.headlight(-1.3, 1.25, 2.85);
        h.links('hull.metal', 0, 1.17, 2.84, 4, 0.7, 0.23, 0.15);
        for (const s of [-1, 1]) {
          h.b('hull.camo', 0.75, 0.02, 0.75, s * 1.42, 1.25, 2.95, -0.45);
          h.b('hull.camo', 0.75, 0.02, 4.9, s * 1.42, 1.32, -0.05);
          h.b('hull.metal', 0.08, 0.16, 0.24, s * 0.72, 0.62, 2.9);
          h.cable(s * 1.79, 1.6, -0.2, 3.6);
          h.tool(s * 1.79, 1.82, -0.4, 2.0, 0, 0.025);
          h.b('hull.camo', 0.35, 0.3, 0.35, s * 1.18, 1.55, -3.15);
        }
        // engine deck: two fans + grilles
        for (const s of [-1, 1]) { h.grille(s * 0.95, 1.95, -1.9, 0.75, 1.2, 9); h.c('hull.dark', 0.3, 0.3, 0.02, 18, 'y', s * 0.95, 1.96, -1.9); }
        h.hatchRect('hull.camo', 0, 1.95, -1.9, 0.8, 0.9);
        h.hatchRound('hull.camo', 0.7, 1.95, 1.8, 0.28); h.hatchRound('hull.camo', -0.7, 1.95, 1.8, 0.28);
        // rear: exhausts with guards
        for (const s of [-1, 1]) { h.exhaust(s * 0.55, 1.95, -3.18, 0.7, 0.08); h.b('hull.metal', 0.24, 0.6, 0.02, s * 0.55, 1.9, -3.29); }
        h.antenna('hull.metal', -1.2, 1.95, -2.7, 2.0);
        ctx.turretExtra.push((k, hh) => {
          hh.cupolaDE(0.55, 0.82, -0.55, 0.33, 0.26, 7);
          hh.hatchRound('turret.camo', -0.5, 0.82, -0.2, 0.26);
          hh.b('turret.camo', 1.3, 0.42, 0.55, 0, 0.36, -1.72, 0, 0, 0); // Gepäckkasten
          for (const s of [-1, 1]) {
            hh.smokeCups('turret', s * 1.02, 0.55, 0.85, 3, s * 0.5);
            hh.linksV('turret.metal', s * 1.13, 0.42, -0.25, 5, 0.65, 0, 0.15);
          }
          hh.b('turret.camo', 0.22, 0.08, 0.22, 0, 0.84, 0.3);
        });
      },
      decals: [{ g: 'hull', kind: 'insignia', y: 1.62, z: -0.6, s: 0.5 }, { g: 'turret', kind: 'number', y: 0.45, z: -1.0, s: 0.65 }],
    };
  };

  // ======== Tiger II (Henschel) ========
  MODELS.tiger2 = () => {
    const wheels = []; for (let i = 0; i < 9; i++) wheels.push(2.62 - i * 0.66);
    return {
      camo: 'ambush', mark: 'DE',
      hull: { profile: [[-3.5, 0.48], [2.97, 0.48], [3.69, 1.08], [2.59, 2.0], [-3.2, 2.0], [-3.69, 1.15]], W: 3.58, tubW: 1.9, spY: 1.42, sideSlope: 25 },
      gear: {
        trackW: 0.8, trackX: 1.475, wheelR: 0.40, wheelY: 0.48, style: 'steel', interleave: 0.21, wheelW: 0.09, wheels,
        sprocket: { z: 3.25, y: 0.97, r: 0.42 }, idler: { z: -3.3, y: 0.84, r: 0.32 }, sag: 0.13, pitch: 0.15, trackStyle: 'german',
      },
      turret: { ring: [0.3, 2.0], poly: [[0.62, 1.32], [-0.62, 1.32], [-1.14, 0.35], [-1.08, -1.45], [-0.72, -1.95], [0.72, -1.95], [1.08, -1.45], [1.14, 0.35]], h: 0.82, topScaleX: 0.72, topScaleZf: 0.9, topScaleZr: 0.9, N: 48 },
      gun: { pivot: [0.36, 1.3], len: 5.55, rBreech: 0.1, rMuzzle: 0.066, bore: 0.044, sleeve: { len: 0.35, r: 0.14 }, brake: { type: 'de', r: 0.13, len: 0.46 } },
      mantlet: { w: 0.8, h: 0.8, d: 0.5, kind: 'saukopf' },
      details(kit, h, ctx) {
        h.ballMG(-0.68, 1.6, 3.18, 0.0, 0.14);
        h.periscope('hull', 0.75, 2.0, 2.3); h.periscope('hull', -0.75, 2.0, 2.3);
        h.hatchRound('hull.camo', 0.75, 2.0, 1.8, 0.3); h.hatchRound('hull.camo', -0.75, 2.0, 1.8, 0.3);
        for (const s of [-1, 1]) {
          h.b('hull.metal', 0.1, 0.22, 0.28, s * 0.8, 0.85, 3.6, 0.6);
          h.b('hull.camo', 0.8, 0.02, 0.7, s * 1.48, 1.38, 3.35, -0.55);
          const sx = ctx.sideX(1.7);
          h.cable(s * (sx + 0.04), 1.62, 0.0, 3.8);
          h.tool(s * (sx + 0.04), 1.85, -1.0, 2.0, 0, 0.025);
          h.exhaust(s * 0.42, 1.72, -3.6, 0.95, 0.09);
          h.b('hull.camo', 0.5, 0.3, 0.3, s * 1.2, 1.6, -3.55, 0.5);
        }
        for (const s of [-1, 1]) { h.grille(s * 0.85, 2.0, -2.2, 0.8, 1.1, 8); h.c('hull.camo', 0.24, 0.24, 0.06, 16, 'y', s * 0.85, 2.03, -2.95); }
        h.hatchRect('hull.camo', 0, 2.0, -2.2, 0.6, 1.0);
        h.antenna('hull.metal', -1.15, 2.0, -3.0, 2.0);
        ctx.turretExtra.push((k, hh) => {
          hh.cupolaDE(0.52, 0.82, -0.6, 0.33, 0.24, 7);
          hh.hatchRound('turret.camo', -0.45, 0.82, -0.5, 0.25);
          hh.hatchRound('turret.camo', 0, 0.42, -1.92, 0.27, Math.PI / 2 + 0.2);
          for (const s of [-1, 1]) hh.linksV('turret.metal', s * 1.0, 0.4, -0.6, 5, 0.75, 0, 0.15, s * 0.37);
          hh.b('turret.camo', 0.2, 0.1, 0.2, 0, 0.85, 0.6);
          hh.c('turret.metal', 0.05, 0.05, 0.12, 8, 'y', -0.3, 0.88, 0.2);
        });
      },
      decals: [{ g: 'hull', kind: 'insignia', y: 1.72, z: -1.4, s: 0.5 }, { g: 'turret', kind: 'number', y: 0.42, z: 0.3, s: 0.65 }],
    };
  };

  // ======== T-34-85 ========
  function t34Hull(glacisTopZ = 1.89, deckY = 1.55) {
    return { profile: [[-2.75, 0.4], [2.41, 0.4], [3.05, 0.88], [glacisTopZ, deckY], [-2.2, deckY - 0.05], [-3.02, 0.76]], W: 3.0, tubW: 1.92, spY: 1.0, sideSlope: 40 };
  }
  function t34Gear() {
    return {
      trackW: 0.5, trackX: 1.24, wheelR: 0.415, wheelY: 0.47, style: 'christie', wheelW: 0.32, wheels: [2.12, 1.1, -0.15, -1.15, -2.15],
      sprocket: { z: -2.78, y: 0.68, r: 0.34, type: 'roller' }, idler: { z: 2.76, y: 0.62, r: 0.3, spoked: false }, sag: 0.1, pitch: 0.172, trackStyle: 'soviet', arms: true,
    };
  }
  function t34HullDetails(h, ctx, su) {
    const dy = ctx.deckY;
    if (!su) { h.b('hull.camo', 0.6, 0.12, 0.55, 0.5, 1.24, 2.45, 0.52); for (const s of [-1, 1]) h.periscope('hull', 0.5 + s * 0.18, 1.33, 2.3, 0); h.ballMG(-0.55, 1.17, 2.55, -60 * D, 0.11); }
    h.headlight(0.95, 1.12, 2.75, 0.08);
    for (const s of [-1, 1]) {
      h.b('hull.metal', 0.08, 0.15, 0.22, s * 0.7, 0.8, 3.03);
      // external fuel tanks on rear sponsons
      const sx = ctx.sideX(1.25);
      h.fuelDrum(s * (sx + 0.15), 1.25, -1.2, 0.18, 0.75);
      h.fuelDrum(s * (sx + 0.13), 1.25, -2.15, 0.18, 0.75);
      h.b('hull.camo', 0.5, 0.02, 0.5, s * 1.24, 1.0, 2.85, -0.45); // front fender
      h.cable(s * (sx + 0.02), 1.35, 0.6, 1.8);
      h.exhaust(s * 0.55, 1.0, -3.0, 0.32, 0.07, 'z');
      h.b('hull.camo', 0.06, 0.06, 0.4, s * 1.02, dy - 0.04, -0.9);
    }
    h.grille(0, dy - 0.05, -1.4, 1.4, 0.8, 8);
    h.c('hull.camo', 0.32, 0.32, 0.04, 18, 'z', 0, 0.95, -2.95);
    h.hatchRect('hull.camo', 0, dy - 0.05, -2.2, 1.0, 0.55);
    if (!su) h.links('hull.metal', -0.35, 1.0, 2.85, 3, 0.48, 0.52, 0.17);
  }
  function castRings(a, f, r, levels, n = 2.4) {
    // levels: [{y, s, sf, sr}]  -> superellipse rings with separate front/rear extent
    return levels.map(L => ({ y: L.y, pts: PZ.poly.superEllipse(a * L.s, 1, n, 48).map(([x, z]) => [x, z >= 0 ? z * f * L.sf + (L.dz || 0) : z * r * L.sr + (L.dz || 0)]) }));
  }
  MODELS.t3485 = () => ({
    camo: 'su', mark: 'SU',
    hull: t34Hull(),
    gear: t34Gear(),
    turret: {
      ring: [0.42, 1.55], cast: true,
      rings: castRings(1.0, 1.05, 1.38, [{ y: 0, s: 1, sf: 1, sr: 1 }, { y: 0.4, s: 0.98, sf: 0.98, sr: 0.98 }, { y: 0.66, s: 0.86, sf: 0.86, sr: 0.9 }, { y: 0.78, s: 0.66, sf: 0.66, sr: 0.75 }]),
    },
    gun: { pivot: [0.36, 0.98], len: 4.35, rBreech: 0.085, rMuzzle: 0.058, bore: 0.0425, sleeve: { len: 0.5, r: 0.11 }, swell: true },
    mantlet: { w: 0.95, h: 0.52, d: 0.3, kind: 'round' },
    details(kit, h, ctx) {
      t34HullDetails(h, ctx, false);
      h.antenna('hull.metal', 1.1, 1.5, 1.0, 1.8);
      ctx.turretExtra.push((k, hh) => {
        hh.cupolaDE(0.42, 0.74, -0.55, 0.3, 0.16, 6);
        hh.hatchRound('turret.camo', -0.45, 0.76, -0.4, 0.24);
        for (const z of [-1.05, -0.75]) hh.c('turret.camo', 0.14, 0.17, 0.12, 12, 'y', 0, 0.78, z);
        hh.periscope('turret', -0.45, 0.76, 0.1);
        for (const s of [-1, 1]) hh.rail('turret.metal', [[s * 0.94, 0.5, 0.4], [s * 0.98, 0.52, 0.2], [s * 0.98, 0.52, -0.6], [s * 0.94, 0.5, -0.8]]);
      });
    },
    decals: [{ g: 'turret', kind: 'number', y: 0.42, z: -0.35, s: 0.55 }, { g: 'turret', kind: 'insignia', y: 0.42, z: -0.35, s: 0.45, mode: 'rear' }],
  });

  // ======== SU-100 ========
  MODELS.su100 = () => ({
    camo: 'su', mark: 'SU', casemate: true,
    hull: { profile: [[-2.75, 0.4], [2.41, 0.4], [3.05, 0.88], [2.25, 1.55], [-2.2, 1.5], [-3.02, 0.76]], W: 3.0, tubW: 1.92, spY: 1.0, sideSlope: 20 },
    gear: t34Gear(),
    casemate: { profile: [[2.25, 0], [1.42, 0.7], [-0.8, 0.7], [-1.1, 0]], W: 2.62, slope: 20 },
    turret: { ring: [0, 1.55] },
    gun: { pivot: [0.36, 1.82], len: 4.9, rBreech: 0.09, rMuzzle: 0.07, bore: 0.05, sleeve: { len: 0.4, r: 0.12 }, swell: false },
    mantlet: { w: 0.82, h: 0.72, d: 0.4, kind: 'ball' },
    details(kit, h, ctx) {
      t34HullDetails(h, ctx, true);
      ctx.turretExtra.push((k, hh) => {
        // commander's cupola on right side bulge
        hh.b('turret.camo', 0.6, 0.5, 0.7, -0.98, 0.42, 0.9, 0, 0, 0.35);
        hh.cupolaDE(-0.95, 0.68, 0.9, 0.26, 0.18, 6);
        hh.hatchRect('turret.camo', 0.4, 0.7, -0.2, 0.7, 0.55);
        hh.periscope('turret', 0.6, 0.7, 0.7); hh.c('turret.camo', 0.12, 0.15, 0.1, 10, 'y', 0, 0.75, -0.5);
        hh.antenna('turret.metal', 0.9, 0.6, -0.6, 1.8);
      });
    },
    decals: [{ g: 'turret', kind: 'number', y: 0.3, z: -0.2, s: 0.55 }],
  });

  // ======== IS-2 ========
  MODELS.is2 = () => ({
    camo: 'su', mark: 'SU',
    hull: { profile: [[-3.2, 0.42], [3.1, 0.42], [3.38, 0.88], [2.1, 1.62], [-2.4, 1.62], [-3.37, 0.78]], W: 3.07, tubW: 1.7, spY: 1.06, sideSlope: 15 },
    gear: {
      trackW: 0.65, trackX: 1.21, wheelR: 0.275, wheelY: 0.335, style: 'disc', wheelW: 0.24, wheels: [2.05, 1.27, 0.48, -0.31, -1.1, -1.9], arms: true,
      sprocket: { z: -2.82, y: 0.64, r: 0.34, type: 'teeth' }, idler: { z: 2.86, y: 0.56, r: 0.3 },
      rollers: { zs: [1.62, 0.1, -1.4], y: 0.94, r: 0.11 }, pitch: 0.16, trackStyle: 'soviet',
    },
    turret: {
      ring: [0.0, 1.62], cast: true,
      rings: castRings(1.12, 1.12, 1.48, [{ y: 0, s: 1, sf: 1, sr: 1 }, { y: 0.42, s: 0.98, sf: 0.97, sr: 0.96 }, { y: 0.72, s: 0.85, sf: 0.84, sr: 0.86 }, { y: 0.86, s: 0.64, sf: 0.62, sr: 0.7 }]),
    },
    gun: { pivot: [0.42, 1.05], len: 4.75, rBreech: 0.11, rMuzzle: 0.082, bore: 0.061, sleeve: { len: 0.55, r: 0.15 }, brake: { type: 'de', r: 0.165, len: 0.56 } },
    mantlet: { w: 1.15, h: 0.62, d: 0.35, kind: 'round' },
    details(kit, h, ctx) {
      h.b('hull.camo', 0.5, 0.14, 0.3, 0, 1.56, 2.2, 0.52); h.b('hull.dark', 0.3, 0.03, 0.02, 0, 1.6, 2.33, 0.52);
      h.headlight(1.0, 1.25, 2.75, 0.08);
      for (const s of [-1, 1]) {
        h.b('hull.metal', 0.08, 0.15, 0.24, s * 0.65, 0.78, 3.35);
        const sx = ctx.sideX(1.3);
        h.fuelDrum(s * (sx + 0.18), 1.3, -1.6, 0.2, 0.85); h.fuelDrum(s * (sx + 0.18), 1.3, -2.55, 0.2, 0.75);
        h.b('hull.camo', 0.65, 0.02, 0.55, s * 1.21, 1.06, 2.9, -0.45);
        h.cable(s * (sx + 0.03), 1.42, 0.5, 2.0);
        h.exhaust(s * 0.6, 1.05, -3.32, 0.3, 0.075, 'z');
      }
      h.grille(0, 1.62, -1.6, 1.5, 0.9, 9); h.hatchRect('hull.camo', 0, 1.62, -2.5, 1.0, 0.55);
      h.links('hull.metal', 0, 1.38, 2.55, 3, 0.6, 0.52, 0.17);
      ctx.turretExtra.push((k, hh) => {
        hh.cupolaDE(0.5, 0.82, -0.6, 0.3, 0.2, 6);
        // loader's hatch with DShK
        hh.hatchRound('turret.camo', -0.5, 0.82, -0.55, 0.26);
        hh.c('turret.metal', 0.32, 0.32, 0.03, 18, 'y', -0.5, 0.92, -0.55, true);
        hh.b('turret.metal', 0.08, 0.1, 0.4, -0.5, 1.12, -0.4); hh.c('turret.metal', 0.02, 0.025, 1.0, 6, 'z', -0.5, 1.13, 0.2); hh.c('turret.metal', 0.015, 0.015, 0.3, 4, 'y', -0.5, 0.98, -0.5);
        for (const s of [-1, 1]) hh.rail('turret.metal', [[s * 1.0, 0.5, 0.5], [s * 1.06, 0.52, 0.2], [s * 1.06, 0.52, -0.8], [s * 1.0, 0.5, -1.1]]);
        hh.periscope('turret', -0.3, 0.84, 0.25); hh.c('turret.camo', 0.12, 0.15, 0.1, 10, 'y', 0, 0.86, -1.0);
        hh.antenna('turret.metal', 0.8, 0.7, -0.9, 1.8);
      });
    },
    decals: [{ g: 'turret', kind: 'number', y: 0.45, z: -0.4, s: 0.6 }],
  });

  // ======== M4A3E8 ========
  function shermanHull(glacisTopZ, rearZ, W) {
    return { profile: [[-2.9, 0.5], [2.4, 0.5], [2.82, 0.62], [3.0, 0.86], [3.02, 1.1], [glacisTopZ, 1.9], [-2.3, 1.9], [-2.62, 1.86], [rearZ, 1.7], [rearZ - 0.04, 0.95]], W, tubW: W - 0.9, spY: 1.18, sideSlope: 0 };
  }
  function shermanDetails(h, ctx, isFirefly) {
    if (!isFirefly) h.ballMG(-0.55, 1.4, 2.62, -47 * D + 0.0, 0.11);
    else h.b('hull.camo', 0.25, 0.25, 0.06, -0.55, 1.42, 2.62, -0.82);
    for (const s of [-1, 1]) {
      h.headlight(s * 1.0, 1.28, 2.9, 0.08);
      h.rail('hull.metal', [[s * 1.0, 1.15, 2.98], [s * 1.0, 1.4, 3.05], [s * 0.85, 1.4, 3.02]]);
      h.b('hull.metal', 0.1, 0.18, 0.18, s * 0.55, 0.72, 3.0);
      h.hatchRect('hull.camo', s * 0.6, 1.9, 1.8, 0.62, 0.55);
      h.periscope('hull', s * 0.6, 1.9, 2.15);
      h.b('hull.camo', 0.5, 0.02, 0.45, s * (ctx.outerX - 0.25), 1.18, 2.92, -0.4);
      h.b('hull.camo', 0.5, 0.02, 0.4, s * (ctx.outerX - 0.25), 1.15, -3.0, 0.4);
    }
    h.grille(0, 1.86, -2.3, 1.6, 0.5, 8);
    h.hatchRect('hull.camo', 0.5, 1.9, -1.4, 0.8, 0.9); h.hatchRect('hull.camo', -0.5, 1.9, -1.4, 0.8, 0.9);
    h.shovel(0.9, 1.92, -0.9); h.tool(-0.9, 1.92, -0.8, 1.4, 0, 0.03); h.tool(-1.1, 1.92, -1.6, 1.2);
    h.b('hull.camo', 1.9, 0.12, 0.3, 0, 1.1, ctx.rearZ - 0.1, 0.6); // exhaust deflector
    h.b('hull.metal', 0.15, 0.22, 0.18, 0, 0.7, ctx.rearZ - 0.05);
    h.links('hull.metal', 0.3, 1.5, 2.62, 4, 0.5, 0.75, 0.16);
  }
  MODELS.m4a3e8 = () => ({
    camo: 'us', mark: 'US',
    hull: shermanHull(2.11, -3.08, 2.62),
    gear: {
      trackW: 0.58, trackX: 1.2, wheelR: 0.26, wheelY: 0.33, style: 'disc', dual: true, wheelW: 0.1, dualGap: 0.09, wheels: [1.83, 1.17, 0.33, -0.33, -1.17, -1.83], bogies: 'hvss',
      sprocket: { z: 2.56, y: 0.82, r: 0.33 }, idler: { z: -2.7, y: 0.5, r: 0.29 },
      rollers: { zs: [1.5, 0.0, -1.5], y: 0.95, r: 0.1 }, pitch: 0.15, trackStyle: 'rubber',
    },
    turret: {
      ring: [0.3, 1.9], cast: true,
      rings: castRings(0.98, 0.88, 1.42, [{ y: 0, s: 1, sf: 1, sr: 1 }, { y: 0.42, s: 0.97, sf: 0.96, sr: 0.97 }, { y: 0.7, s: 0.86, sf: 0.82, sr: 0.88 }, { y: 0.8, s: 0.72, sf: 0.62, sr: 0.78 }], 2.3),
    },
    gun: { pivot: [0.4, 0.86], len: 3.8, rBreech: 0.08, rMuzzle: 0.058, bore: 0.038, sleeve: { len: 0.55, r: 0.1 }, brake: { type: 'us', r: 0.075, len: 0.3 } },
    mantlet: { w: 0.98, h: 0.58, d: 0.22, kind: 'm62' },
    details(kit, h, ctx) {
      ctx.rearZ = -3.08;
      shermanDetails(h, ctx, false);
      ctx.turretExtra.push((k, hh) => {
        hh.cupolaDE(-0.45, 0.8, -0.45, 0.31, 0.2, 6);
        hh.hatchRound('turret.camo', 0.45, 0.8, -0.35, 0.25);
        // .50 cal on pintle
        hh.c('turret.metal', 0.02, 0.02, 0.5, 6, 'y', 0.0, 1.0, -0.95); hh.b('turret.metal', 0.12, 0.14, 0.5, 0.0, 1.28, -0.9);
        hh.c('turret.metal', 0.022, 0.025, 1.15, 6, 'z', 0.0, 1.3, -0.1);
        hh.b('turret.camo', 0.7, 0.28, 0.4, 0, 0.42, -1.45); // bustle box
        hh.antenna('turret.metal', -0.65, 0.75, -1.05, 1.9);
        hh.b('turret.camo', 0.2, 0.08, 0.18, 0.3, 0.82, 0.3);
      });
    },
    decals: [{ g: 'hull', kind: 'insignia', y: 1.55, z: -0.5, s: 0.65 }, { g: 'turret', kind: 'number', y: 0.42, z: -0.6, s: 0.5 }],
  });

  // ======== Sherman VC Firefly ========
  MODELS.firefly = () => ({
    camo: 'uk', mark: 'UK',
    hull: shermanHull(1.87, -3.25, 2.62),
    gear: {
      trackW: 0.42, trackX: 1.1, wheelR: 0.255, wheelY: 0.32, style: 'disc', dual: true, wheelW: 0.09, dualGap: 0.07, wheels: [1.65, 1.05, 0.25, -0.35, -1.15, -1.75], bogies: 'vvss',
      sprocket: { z: 2.55, y: 0.8, r: 0.32 }, idler: { z: -2.75, y: 0.5, r: 0.28 },
      rollers: { zs: [1.1, -0.3, -1.7], y: 0.92, r: 0.1 }, pitch: 0.15, trackStyle: 'rubber',
    },
    turret: {
      ring: [0.25, 1.9], cast: true,
      rings: castRings(0.93, 0.82, 1.05, [{ y: 0, s: 1, sf: 1, sr: 1 }, { y: 0.4, s: 0.97, sf: 0.95, sr: 0.97 }, { y: 0.66, s: 0.84, sf: 0.8, sr: 0.86 }, { y: 0.76, s: 0.7, sf: 0.6, sr: 0.74 }], 2.3),
    },
    gun: { pivot: [0.38, 0.8], len: 4.5, rBreech: 0.085, rMuzzle: 0.06, bore: 0.038, sleeve: { len: 0.6, r: 0.105 }, brake: { type: 'uk', r: 0.095, len: 0.3 } },
    mantlet: { w: 0.9, h: 0.55, d: 0.22, kind: 'm62' },
    details(kit, h, ctx) {
      ctx.rearZ = -3.25;
      shermanDetails(h, ctx, true);
      ctx.turretExtra.push((k, hh) => {
        hh.b('turret.camo', 0.95, 0.42, 0.75, 0, 0.36, -1.32); // radio bustle box
        hh.hatchRound('turret.camo', -0.35, 0.76, -0.3, 0.28);
        hh.hatchRound('turret.camo', 0.4, 0.76, -0.1, 0.2);
        hh.periscope('turret', 0.35, 0.76, 0.3);
        hh.antenna('turret.metal', -0.35, 0.78, -1.5, 1.9); hh.antenna('turret.metal', 0.35, 0.78, -1.5, 1.2);
        hh.c('turret.camo', 0.09, 0.09, 0.3, 8, 'z', 0.55, 0.3, 0.82);
      });
    },
    decals: [{ g: 'turret', kind: 'insignia', y: 0.42, z: -0.2, s: 0.4 }],
  });

  // ---------------------------------------------------------------- mantlets
  function buildMantlet(kit, M, ctx) {
    const m = M.mantlet, k = m.kind;
    const hw = m.w / 2;
    if (k === 'box') {
      kit.add('gun.camo', G.box(m.w, m.h, m.d, 0, 0, m.d / 2));
      kit.add('gun.camo', G.cyl(0.13, 0.15, 0.18, 14, 'z', 0, 0, m.d + 0.06));
      kit.add('gun.dark', G.cyl(0.03, 0.03, 0.03, 8, 'z', 0.28, 0.02, m.d + 0.005));
      kit.add('gun.dark', G.cyl(0.035, 0.035, 0.03, 8, 'z', -0.26, 0.04, m.d + 0.005));
      ctx.mantletBox = [0, 0, m.d / 2, hw, m.h / 2, m.d / 2 + 0.1];
    } else if (k === 'tiger') {
      kit.add('gun.camo', G.box(m.w, m.h, m.d, 0, 0, m.d / 2));
      for (const s of [-1, 1]) kit.add('gun.camo', G.box(0.18, m.h * 0.9, 0.08, s * (hw - 0.1), 0, m.d + 0.04));
      kit.add('gun.camo', G.cyl(0.25, 0.27, 0.22, 18, 'z', 0, 0, m.d + 0.1));
      kit.add('gun.dark', G.cyl(0.035, 0.035, 0.03, 8, 'z', 0.36, 0.12, m.d + 0.005));
      kit.add('gun.dark', G.cyl(0.035, 0.035, 0.03, 8, 'z', 0.48, 0.12, m.d + 0.005));
      kit.add('gun.dark', G.cyl(0.04, 0.04, 0.03, 8, 'z', -0.4, 0.05, m.d + 0.005));
      ctx.mantletBox = [0, 0, m.d / 2, hw, m.h / 2, m.d / 2 + 0.1];
    } else if (k === 'pantherG') {
      const c = G.cyl(0.38, 0.38, m.w, 24, 'x', 0, 0.0, 0.05); kit.add('gun.camo', c);
      kit.add('gun.camo', G.box(m.w, 0.3, 0.32, 0, -0.26, 0.12)); // chin
      kit.add('gun.camo', G.cyl(0.2, 0.24, 0.3, 16, 'z', 0, 0, 0.4));
      kit.add('gun.dark', G.cyl(0.04, 0.04, 0.03, 8, 'z', 0.42, 0.06, 0.44));
      kit.add('gun.dark', G.cyl(0.04, 0.04, 0.03, 8, 'z', -0.38, 0.03, 0.44));
      ctx.mantletBox = [0, -0.06, 0.15, hw, 0.42, 0.32];
    } else if (k === 'saukopf') {
      kit.add('gun.camo', G.latheZ([[0.001, -0.05], [m.w / 2, -0.05], [m.w / 2 - 0.02, 0.1], [0.24, m.d], [0.18, m.d + 0.08], [0.001, m.d + 0.08]], 22));
      ctx.mantletBox = [0, 0, m.d / 2, m.w / 2 * 0.85, m.w / 2 * 0.85, m.d / 2 + 0.05];
    } else if (k === 'round') {
      const s = new THREE.SphereGeometry(m.h / 2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2); s.rotateX(Math.PI / 2); s.scale(m.w / m.h, 1, m.d / (m.h / 2));
      kit.add('gun.camo', s);
      kit.add('gun.camo', G.cyl(0.14, 0.17, 0.36, 16, 'z', 0, 0, m.d + 0.1));
      kit.add('gun.dark', G.cyl(0.035, 0.035, 0.03, 8, 'z', 0.3, 0.04, m.d * 0.8));
      ctx.mantletBox = [0, 0, m.d / 2, hw * 0.9, m.h / 2, m.d / 2 + 0.05];
    } else if (k === 'ball') {
      const s = new THREE.SphereGeometry(m.w / 2, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55); s.rotateX(Math.PI / 2);
      kit.add('gun.camo', s);
      kit.add('gun.camo', G.cyl(0.16, 0.2, 0.42, 16, 'z', 0, 0, m.w / 2 + 0.1));
      ctx.mantletBox = [0, 0, m.w / 4, m.w / 2 * 0.8, m.w / 2 * 0.8, m.w / 4];
    } else if (k === 'm62') {
      kit.add('gun.camo', G.loft([{ y: -m.h / 2, pts: PZ.poly.roundRect(m.w, m.d, 0.08, 3, 0, m.d / 2) }, { y: m.h / 2, pts: PZ.poly.roundRect(m.w, m.d, 0.08, 3, 0, m.d / 2) }], { smooth: true }));
      kit.add('gun.camo', G.cyl(0.13, 0.15, 0.25, 14, 'z', 0, 0, m.d + 0.1));
      kit.add('gun.dark', G.cyl(0.03, 0.03, 0.03, 8, 'z', 0.3, 0.0, m.d + 0.005));
      kit.add('gun.dark', G.box(0.06, 0.06, 0.03, -0.32, 0.12, m.d + 0.005));
      ctx.mantletBox = [0, 0, m.d / 2, hw, m.h / 2, m.d / 2 + 0.05];
    }
  }

  function buildCasemate(kit, M, ctx) {
    const C = M.casemate;
    const s = C.slope * D;
    kit.add('turret.camo', G.prismX(C.profile, C.W, { bevel: 0.015, inset: y => Math.max(0, y) * Math.tan(s) }));
    const tag = (n) => { if (n.y > 0.85) return 'top'; if (n.y < -0.85) return 'bottom'; if (n.z > 0.25) return 'front'; if (n.z < -0.25) return 'rear'; return 'side'; };
    ctx.hit.push({ name: 'turret', group: 'turret', planes: planesFromProfile(C.profile, C.W / 2, C.slope, 0, tag) });
    ctx.turretTop = Math.max(...C.profile.map(p => p[1]));
    // rings for side-x sampling
    const ys = [0, ctx.turretTop];
    ctx.turretRings = ys.map(y => ({ y, pts: [[C.W / 2 - y * Math.tan(s), 3], [-(C.W / 2 - y * Math.tan(s)), 3], [-(C.W / 2 - y * Math.tan(s)), -3], [C.W / 2 - y * Math.tan(s), -3]] }));
  }

  // ---------------------------------------------------------------- template (geometry) cache
  const templates = {};
  function buildTemplate(spec) {
    if (templates[spec.id]) return templates[spec.id];
    const M = MODELS[spec.id]();
    const kit = makeKit();
    const h = H(kit);
    const ctx = { hit: [], turretExtra: [] };
    buildHull(kit, M, ctx);
    buildGear(kit, M, ctx);
    if (M.casemate) buildCasemate(kit, M, ctx); else buildTurretBody(kit, M.turret, ctx);
    buildMantlet(kit, M, ctx);
    buildGun(kit, M.gun, ctx);
    M.details(kit, h, ctx);
    for (const fn of ctx.turretExtra) fn(kit, h);
    // merge buckets
    const merged = {};
    for (const key in kit.B) merged[key] = G.merge(kit.B[key], key.startsWith('gear.') ? { aHub: 4 } : {});
    // mantlet hit volume (in gun space)
    const mb = ctx.mantletBox;
    const hit = ctx.hit.slice();
    if (mb) hit.push({ name: 'mantlet', group: 'gun', planes: boxPlanes(mb[0], mb[1], mb[2], mb[3], mb[4], mb[5]) });
    const T = {
      M, merged, tracks: ctx.tracks, hit, trackPath: ctx.trackPath,
      ring: M.turret.ring, pivot: M.gun.pivot, muzzleZ: ctx.muzzleZ,
      deckY: ctx.deckY, turretTop: ctx.turretTop, zMin: ctx.zMin, zMax: ctx.zMax, outerX: ctx.outerX, trackTop: ctx.trackTop,
      ctx,
    };
    // bounding radius
    T.radius = Math.max(Math.abs(ctx.zMin), Math.abs(ctx.zMax), ctx.outerX) + 0.3;
    T.length = ctx.zMax - ctx.zMin;
    T.width = ctx.outerX * 2;
    templates[spec.id] = T;
    return T;
  }
  PZ.tankTemplate = buildTemplate;

  // decal placement: ray from outside onto a hit part to find surface point/normal
  function placeDecal(T, part, y, z, side) {
    const planes = part.planes;
    const p0 = side === 'rear' ? new THREE.Vector3(0, y, -12) : new THREE.Vector3(side * 8, y, z);
    const p1 = side === 'rear' ? new THREE.Vector3(0, y, 0) : new THREE.Vector3(0, y, z);
    const r = PZ.segConvex(p0, p1, planes);
    if (!r) return null;
    const pt = p0.clone().lerp(p1, r.t);
    return { pt, n: r.plane.n.clone() };
  }

  // ---------------------------------------------------------------- instance
  PZ.buildTank = function (spec, opts = {}) {
    const T = buildTemplate(spec);
    const M = T.M;
    const S = sharedMats();
    const scheme = opts.scheme || M.camo;
    const camoAt = y => shared('camo_' + scheme + '_' + y.toFixed(1), () => camoMaterial(scheme, { yOff: +y.toFixed(1) }));
    const camo = camoAt(0), camoT = camoAt(T.ring[1]), camoG = camoAt(T.ring[1] + T.pivot[0]);
    const burnt = S.burnt;
    const camoSpin = camoMaterial(scheme, { spin: true });
    const rubberSpin = camoMaterial(scheme, { spin: true, rubber: true });
    const trackCanvas = PZ.tex.track(M.gear.trackStyle || 'german');
    const mkTrackMat = () => {
      const t = new THREE.CanvasTexture(trackCanvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, metalness: 0.35, color: 0xb0aaa0 });
    };
    const trackMats = [mkTrackMat(), mkTrackMat()];
    const matFor = key => {
      const kind = key.split('.')[1];
      if (key === 'gear.camo') return camoSpin;
      if (key === 'gear.rubber') return rubberSpin;
      if (kind === 'camo') return key.startsWith('turret') ? camoT : (key.startsWith('gun') || key.startsWith('barrel')) ? camoG : camo;
      return S[kind] || S.metal;
    };
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const turret = new THREE.Group(); turret.position.set(0, T.ring[1], T.ring[0]); body.add(turret);
    const gun = new THREE.Group(); gun.rotation.order = 'YXZ'; gun.position.set(0, T.pivot[0], T.pivot[1]); turret.add(gun);
    const barrel = new THREE.Group(); gun.add(barrel);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, T.muzzleZ); barrel.add(muzzle);
    const groups = { hull: body, gear: body, turret, gun, barrel };
    const meshes = [];
    for (const key in T.merged) {
      const grp = key.split('.')[0];
      let geo = T.merged[key];
      const mesh = new THREE.Mesh(geo, matFor(key));
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.key = key;
      groups[grp].add(mesh);
      meshes.push(mesh);
    }
    // tracks
    const trackMeshes = T.tracks.map((g, i) => { const m = new THREE.Mesh(g, trackMats[i]); m.castShadow = true; m.receiveShadow = true; body.add(m); return m; });
    // geometry for hull/turret is authored in turret-local relative to ring origin: shift turret meshes
    // (turret geometries were authored with origin at ring; gun geometries at pivot) -> gun/barrel geos are relative to pivot.
    // decals
    const number = opts.number || String(100 + Math.floor(Math.random() * 800));
    for (const d of (M.decals || [])) {
      const tex = PZ.tex.marking(M.mark, d.kind === 'number' ? number : '');
      const part = T.hit.find(p => p.name === (d.g === 'hull' ? 'hullUpper' : 'turret'));
      if (!part) continue;
      const sides = d.mode === 'rear' ? ['rear'] : [-1, 1];
      for (const side of sides) {
        const r = placeDecal(T, part, d.y, d.z, side);
        if (!r) continue;
        const w = d.s * 2, hgt = d.s;
        const pg = new THREE.PlaneGeometry(w, hgt);
        // atlas: left half insignia, right half number
        const uv = pg.attributes.uv;
        if (d.kind === 'number') { for (let i = 0; i < uv.count; i++) uv.setX(i, 0.5 + uv.getX(i) * 0.5); pg.scale(0.5, 1, 1); }
        else { for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5); pg.scale(0.5, 1, 1); }
        const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
        const m = new THREE.Mesh(pg, mat);
        const n = r.n;
        m.position.copy(r.pt).addScaledVector(n, 0.012);
        m.lookAt(m.position.clone().add(n));
        if (d.g === 'hull') { body.add(m); } else { m.position.y -= 0; turret.add(m); }
        m.userData.decal = true;
        meshes.push(m);
      }
    }
    return {
      T, root, body, turret, gun, barrel, muzzle, meshes, trackMeshes, trackMats, camoSpin, rubberSpin,
      setBurnt() {
        for (const m of meshes) {
          if (m.userData.decal) { m.visible = false; continue; }
          const k = m.userData.key || '';
          if (k.endsWith('.camo')) m.material = burnt;
          else if (k === 'gear.camo' || k === 'gear.rubber') { m.material.userData.u.uBurn.value = 1; }
          else m.material = S.burntMetal;
        }
        for (const m of trackMats) m.color.setHex(0x3a3633);
      },
      dispose() {
        camoSpin.dispose(); rubberSpin.dispose();
        for (const m of trackMats) { m.map.dispose(); m.dispose(); }
        for (const m of meshes) if (m.userData.decal) { m.material.dispose(); m.geometry.dispose(); }
      },
    };
  };
})();
