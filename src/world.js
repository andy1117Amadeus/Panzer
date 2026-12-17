// ===== world.js — terrain, sky, villages, forests, roads, railway, objectives =====
'use strict';
(function () {
  const G = PZ.geo;
  const SIZE = 3200, SEG = 400, HALF = SIZE / 2, CELL = SIZE / SEG;

  PZ.World = class World {
    constructor(scene, opts = {}) {
      this.scene = scene;
      this.opts = opts;
      this.map = PZ.MAP[opts.map] || PZ.MAPS[0];
      this.quality = opts.quality || 'high';
      this.seed = this.map.seed || 1944;
      this.noise = PZ.makeNoise(this.seed);
      this.rng = PZ.rng(this.seed * 3 + 1);
      this.PLAY = this.map.play || 1100;
      this.snow = !!this.map.snow;
      this.offroad = this.map.offroad || 0.78;
      this.buildings = [];
      this.trees = [];
      this.clearZones = [];   // [x, z, r]: no trees here (props, ruins, trenches)
      this.wreckSpots = [];   // burnt-out tanks placed by the game at match start
      this.smokeSpots = [];   // smouldering ruins
      this.defineLayout();
      this.planWarfare();
      if (opts.preview) return; // atlas thumbnails: layout + analytic heights only
      this.buildHeights();
      this.buildTerrainMesh();
      this.buildSky();
      this.buildRoadsAndRail();
      this.placer = new PZ.PropPlacer(this);
      this.mats = this.makeMaterials();
      if (this.map.city) this.buildCity(); else this.buildVillages();
      this.buildWarfare();
      this.indexBuildings();
      this.buildForests();
      this.buildLandmarks();
      this.placer.finalize(this.scene, this.snow);
      this.buildObjectives();
      this.buildGrass();
      this.buildConcealGrid();
      this.buildWeather();
      if (this.map.nav) this.buildNav();
    }

    // atlas thumbnail drawn straight from the map's analytic height + palette functions
    static preview(id, S = 220) {
      const W = new World(null, { map: id, preview: true, quality: 'low' });
      const c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d'), img = x.createImageData(S, S), L = W.PLAY, step = 2 * L / S;
      const H = new Float32Array((S + 1) * (S + 1));
      for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) H[j * (S + 1) + i] = W.rawHeight(-L + i * step, -L + j * step);
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const wx = -L + (i + 0.5) * step, wz = -L + (j + 0.5) * step, h = H[j * (S + 1) + i];
        const dx = H[j * (S + 1) + i + 1] - h, dz = H[(j + 1) * (S + 1) + i] - h;
        const col = W.groundColor(wx, wz, h, Math.hypot(dx, dz) / step);
        const shade = PZ.clamp(1 - (dx + dz) / step * 1.6, 0.55, 1.35);
        const o = (j * S + i) * 4;
        img.data[o] = col[0] * shade * 255; img.data[o + 1] = col[1] * shade * 255; img.data[o + 2] = col[2] * shade * 255; img.data[o + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      const toP = (a, b) => [(a + L) / (2 * L) * S, (b + L) / (2 * L) * S];
      x.lineCap = 'round';
      x.strokeStyle = 'rgba(40,30,20,.55)'; x.lineWidth = 2.4; for (const r of W.roads) { x.beginPath(); r.forEach((p, k) => { const [a, b] = toP(p[0], p[1]); k ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); }
      x.strokeStyle = 'rgba(220,205,160,.85)'; x.lineWidth = 1.1; for (const r of W.roads) { x.beginPath(); r.forEach((p, k) => { const [a, b] = toP(p[0], p[1]); k ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); }
      if (W.rail.length) { x.strokeStyle = 'rgba(30,26,22,.9)'; x.setLineDash([3, 2]); x.lineWidth = 1.4; x.beginPath(); W.rail.forEach((p, k) => { const [a, b] = toP(p[0], p[1]); k ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); x.setLineDash([]); }
      x.font = 'bold 13px Bahnschrift, sans-serif'; x.textAlign = 'center';
      for (const v of W.villages) { const [a, b] = toP(v.x, v.z); x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.arc(a, b, 9, 0, 7); x.fill(); x.strokeStyle = '#f0c869'; x.lineWidth = 1.5; x.stroke(); x.fillStyle = '#f0c869'; x.fillText(v.id, a, b + 4.5); }
      W.spawns.forEach((s, k) => { const [a, b] = toP(s.x, s.z); x.fillStyle = k ? '#ff5a48' : '#5aaeff'; x.beginPath(); x.moveTo(a, b - 6); x.lineTo(a + 6, b + 5); x.lineTo(a - 6, b + 5); x.closePath(); x.fill(); });
      return c;
    }
    // ------------------------------------------------------------ layout
    defineLayout() {
      const r = this.rng;
      this.fields = []; this.farms = []; this.rail = []; this.roads = []; this.creek = null; this.balkas = [];
      this.map.layout(this, r);
      for (const v of this.villages) v.h = null;
      this.baseSpawns = this.spawns.slice();
      for (const f of this.fields) { f.c = Math.cos(f.rot); f.s = Math.sin(f.rot); }
      // precompute road segments + a spatial index (the city has hundreds of street segments)
      this.roadSegs = [];
      for (const road of this.roads) for (let i = 0; i < road.length - 1; i++) this.roadSegs.push([road[i][0], road[i][1], road[i + 1][0], road[i + 1][1]]);
      this.railSegs = [];
      for (let i = 0; i < this.rail.length - 1; i++) this.railSegs.push([this.rail[i][0], this.rail[i][1], this.rail[i + 1][0], this.rail[i + 1][1]]);
      this.roadIdx = this.segIndex(this.roadSegs, 20);
      this.railIdx = this.segIndex(this.railSegs, 30);
    }
    segIndex(segs, reach) {
      const C = 50, idx = new Map();
      for (const s of segs) {
        const x0 = Math.min(s[0], s[2]) - reach, x1 = Math.max(s[0], s[2]) + reach, z0 = Math.min(s[1], s[3]) - reach, z1 = Math.max(s[1], s[3]) + reach;
        for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
          const k = gx * 4096 + gz; if (!idx.has(k)) idx.set(k, []); idx.get(k).push(s);
        }
      }
      return idx;
    }

    // ------------------------------------------------------------ battle damage (planned before heights are built)
    planWarfare() {
      const M = this.map.war || {}, r = PZ.rng(this.seed * 7 + 3), P = this.PLAY;
      this.warRng = r;
      this.craters = []; this.trenches = [];
      const nearSpawn = (x, z, d = 170) => this.spawns.some(s => Math.hypot(x - s.x, z - s.z) < d);
      for (let i = 0; i < (M.craters || 0); i++) {
        let x, z;
        if (r() < 0.45) { const v = r.pick(this.villages), a = r() * 6.283, d = Math.sqrt(r()) * v.r * 1.9; x = v.x + Math.cos(a) * d; z = v.z + Math.sin(a) * d; }
        else { x = r.range(-P * 0.92, P * 0.92); z = r.range(-P * 0.62, P * 0.62) * (0.55 + 0.45 * r()); }
        if (nearSpawn(x, z)) continue;
        if (this.map.city && this.roadDist(x, z) > 6 && Math.hypot(x, z) > 60) continue; // city: shell holes in streets and the square
        const big = r() < 0.16;
        this.craters.push({ x, z, r: big ? r.range(7, 11) : r.range(3.5, 6.5), depth: big ? r.range(1.6, 2.4) : r.range(0.7, 1.3) });
      }
      this.craterIdx = new Map();
      for (const c of this.craters) for (let gx = Math.floor((c.x - c.r * 1.3) / 32); gx <= Math.floor((c.x + c.r * 1.3) / 32); gx++) for (let gz = Math.floor((c.z - c.r * 1.3) / 32); gz <= Math.floor((c.z + c.r * 1.3) / 32); gz++) { const k = gx * 4096 + gz; if (!this.craterIdx.has(k)) this.craterIdx.set(k, []); this.craterIdx.get(k).push(c); }
      // zig-zag trench lines in front of contested villages, facing an enemy base
      for (const id of (M.trenches || [])) {
        const v = this.villages.find(q => q.id === id); if (!v) continue;
        const sp = r.pick(this.spawns);
        const th = Math.atan2(sp.x - v.x, sp.z - v.z), R = v.r + r.range(20, 55), span = r.range(0.55, 0.9);
        const pts = [];
        const n = Math.floor(R * span * 2 / 9);
        for (let k = 0; k <= n; k++) { const a = th - span + (k / n) * span * 2, rr = R + (k % 2 ? 3.5 : -3.5); pts.push([v.x + Math.sin(a) * rr, v.z + Math.cos(a) * rr]); }
        pts.facing = th;
        this.trenches.push(pts);
      }
      const tsegs = []; for (const t of this.trenches) for (let k = 0; k < t.length - 1; k++) tsegs.push([t[k][0], t[k][1], t[k + 1][0], t[k + 1][1]]);
      this.trenchSegs = tsegs; this.trenchIdx = this.segIndex(tsegs, 12);
    }
    craterAt(x, z) {
      const l = this.craterIdx && this.craterIdx.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32)); if (!l) return 0;
      let best = 0; for (const c of l) { const d = Math.hypot(x - c.x, z - c.z) / (c.r * 1.3); if (d < 1) best = Math.max(best, (1 - d) * 1.3); }
      return best;
    }
    trenchDist(x, z) { const l = this.trenchIdx && this.trenchIdx.get(Math.floor(x / 50) * 4096 + Math.floor(z / 50)); if (!l) return 99; let d = 99; for (const s of l) d = Math.min(d, World.segDist(x, z, s)); return d; }
    static segDist(px, pz, s) {
      const [ax, az, bx, bz] = s;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t - px, qz = az + dz * t - pz;
      return Math.sqrt(qx * qx + qz * qz);
    }
    // distance to the nearest road/rail; beyond the index reach it just reports "far" (99)
    roadDist(x, z) { const l = this.roadIdx.get(Math.floor(x / 50) * 4096 + Math.floor(z / 50)); if (!l) return 99; let d = 99; for (const s of l) { const e = World.segDist(x, z, s); if (e < d) d = e; } return d; }
    railDist(x, z) { const l = this.railIdx.get(Math.floor(x / 50) * 4096 + Math.floor(z / 50)); if (!l) return 99; let d = 99; for (const s of l) { const e = World.segDist(x, z, s); if (e < d) d = e; } return d; }
    fieldAt(x, z) {
      for (const f of this.fields) {
        const dx = x - f.x, dz = z - f.z;
        const u = dx * f.c + dz * f.s, v = -dx * f.s + dz * f.c;
        if (Math.abs(u) < f.w / 2 && Math.abs(v) < f.d / 2) return f;
      }
      return null;
    }

    // ------------------------------------------------------------ heights
    rawHeight(x, z) {
      const n = this.noise, T = this.map.terrain, P = this.PLAY;
      let h = this.baseNoiseH(x, z) + n.fbm(x / 55, z / 55, 2) * 0.8;
      const edge = Math.max(Math.abs(x), Math.abs(z));
      h += (90 + 70 * n.ridge(x / 400, z / 400, 3)) * PZ.smooth(P + 20, P + 450, edge);
      // creek valley
      if (this.creek) { const cz = this.creek(x); h -= 7 * Math.exp(-Math.pow((z - cz) / 45, 2)); }
      if (this.map.heightMod) h = this.map.heightMod(x, z, h, this);
      // proving-ground lane: a gently graded strip so targets at any range stay in view
      const RL = this.rangeLane;
      if (RL) {
        const d = World.segDist(x, z, [RL.x0, RL.z0, RL.x1, RL.z1]);
        if (d < 75) {
          if (RL.h0 === undefined) { RL.h0 = this.baseNoiseH(RL.x0, RL.z0); RL.h1 = this.baseNoiseH(RL.x1, RL.z1); }
          const dx = RL.x1 - RL.x0, dz = RL.z1 - RL.z0, t = PZ.clamp(((x - RL.x0) * dx + (z - RL.z0) * dz) / (dx * dx + dz * dz), 0, 1);
          h = PZ.lerp(h, PZ.lerp(RL.h0, RL.h1, t), PZ.smooth(75, 38, d));
        }
      }
      // villages: flatten to a plateau (B sits on a hill)
      if (this.map.city) {
        // the city sits on a near-flat plain
        const g = this.cityGrid, cx = PZ.smooth(g.X0 - 60, g.X0 + 40, x) * PZ.smooth(-g.X0 + 60, -g.X0 - 40, x), cz = PZ.smooth(g.Z0 - 80, g.Z0 + 20, z) * PZ.smooth(-g.Z0 + 80, -g.Z0 - 20, z);
        if (this.cityH === undefined) this.cityH = this.baseNoiseH(0, 0);
        h = PZ.lerp(h, this.cityH + n.fbm(x / 200, z / 200, 2) * 0.8, cx * cz);
      }
      for (const v of this.villages) {
        const d = Math.hypot(x - v.x, z - v.z);
        if (v.h === null) v.h = this.villageBase(v);
        const t = PZ.smooth(v.r * 1.6, v.r * 0.7, d);
        if (!v.city) h = PZ.lerp(h, v.h + n.fbm(x / 80, z / 80, 2) * 1.2, t);
      }
      for (const f of this.farms) { const d = Math.hypot(x - f.x, z - f.z); const t = PZ.smooth(70, 30, d); if (t > 0) { if (f.h === undefined) f.h = this.baseNoiseH(f.x, f.z); h = PZ.lerp(h, f.h, t); } }
      return h;
    }
    baseNoiseH(x, z) {
      const n = this.noise, T = this.map.terrain, P = this.PLAY;
      return n.fbm(x / T.s1, z / T.s1, 4) * T.a1 + n.fbm(x / T.s2 + 7, z / T.s2 - 3, 3) * T.a2 + T.ridge * PZ.smooth(P * 0.55, P * 0.95, Math.abs(z));
    }
    villageBase(v) { return this.baseNoiseH(v.x, v.z) + (v.hOff || 0); }
    buildHeights() {
      const N = SEG + 1;
      const H = this.H = new Float32Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = -HALF + i * CELL, z = -HALF + j * CELL;
        H[j * N + i] = this.rawHeight(x, z);
      }
      // roads: carve slightly and smooth; railway: embankment
      const tmp = H.slice();
      for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
        const x = -HALF + i * CELL, z = -HALF + j * CELL;
        if (Math.abs(x) > 1300 || Math.abs(z) > 1300) continue;
        const rd = this.roadDist(x, z);
        if (rd < 14) {
          const avg = (tmp[j * N + i - 1] + tmp[j * N + i + 1] + tmp[(j - 1) * N + i] + tmp[(j + 1) * N + i] + tmp[j * N + i] * 4) / 8;
          H[j * N + i] = PZ.lerp(tmp[j * N + i], avg - 0.35, PZ.smooth(14, 4, rd));
        }
        const rl = this.railDist(x, z);
        if (rl < 26 && !this.map.city) {
          // level crossings where roads cross
          const cross = PZ.smooth(10, 45, rd);
          H[j * N + i] += 3.6 * PZ.smooth(26, 7, rl) * cross;
        }
      }
      // shell craters (bowls with a raised lip) and trench lines
      for (const c of this.craters) {
        const R = c.r * 1.5;
        for (let j = Math.max(0, Math.floor((c.z - R + HALF) / CELL)); j <= Math.min(N - 1, Math.ceil((c.z + R + HALF) / CELL)); j++)
          for (let i = Math.max(0, Math.floor((c.x - R + HALF) / CELL)); i <= Math.min(N - 1, Math.ceil((c.x + R + HALF) / CELL)); i++) {
            const d = Math.hypot(-HALF + i * CELL - c.x, -HALF + j * CELL - c.z) / c.r;
            if (d < 1.5) H[j * N + i] += d < 1 ? -c.depth * (1 - d * d) : c.depth * 0.25 * Math.sin((d - 1) / 0.5 * Math.PI);
          }
      }
      for (const tr of this.trenches) for (let k = 0; k < tr.length - 1; k++) {
        const s = [tr[k][0], tr[k][1], tr[k + 1][0], tr[k + 1][1]];
        for (let j = Math.floor((Math.min(s[1], s[3]) - 10 + HALF) / CELL); j <= Math.ceil((Math.max(s[1], s[3]) + 10 + HALF) / CELL); j++)
          for (let i = Math.floor((Math.min(s[0], s[2]) - 10 + HALF) / CELL); i <= Math.ceil((Math.max(s[0], s[2]) + 10 + HALF) / CELL); i++) {
            if (i < 0 || j < 0 || i >= N || j >= N) continue;
            const d = World.segDist(-HALF + i * CELL, -HALF + j * CELL, s);
            if (d < 9) H[j * N + i] = Math.min(H[j * N + i], tmp[j * N + i] - 1.1 * PZ.smooth(9, 2, d));
          }
      }
      this.N = N;
    }
    heightAt(x, z) {
      const N = this.N;
      let fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
      fx = PZ.clamp(fx, 0, N - 1.001); fz = PZ.clamp(fz, 0, N - 1.001);
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
      const H = this.H;
      const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
      // match PlaneGeometry triangulation (a,c,b) / (c,d,b)
      if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
      return d + (c - d) * (1 - u) + (b - d) * (1 - v);
    }
    normalAt(x, z, out = new THREE.Vector3()) {
      const e = 1.5;
      const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
      const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
      return out.set(-hx, 2 * e, -hz).normalize();
    }
    // ray march: returns distance t or -1
    rayTerrain(o, d, maxT = 2500) {
      let t = 0.5, prevT = 0, prevDiff = o.y - this.heightAt(o.x, o.z);
      if (prevDiff < 0) return 0;
      while (t < maxT) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        const diff = y - this.heightAt(x, z);
        if (diff < 0) {
          let lo = prevT, hi = t;
          for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; const yy = o.y + d.y * m; if (yy - this.heightAt(o.x + d.x * m, o.z + d.z * m) < 0) hi = m; else lo = m; }
          return hi;
        }
        prevT = t; prevDiff = diff;
        t += Math.max(1.0, Math.min(diff * 0.5, 25));
      }
      return -1;
    }

    // ------------------------------------------------------------ terrain mesh
    groundColor(x, z, h, slope) {
      const n = this.noise;
      const nv = n.fbm(x / 90, z / 90, 3), nv2 = n.fbm(x / 23 + 50, z / 23, 2);
      const Pal = this.map.palette, snow = this.snow;
      const mix = (a, b, t) => a.map((q, i) => PZ.lerp(q, b[i], t));
      const m1 = PZ.smooth(-0.35, 0.35, n.fbm(x / 260 + 9, z / 260, 3)), m2 = PZ.smooth(-0.2, 0.5, n.fbm(x / 70 - 4, z / 70 + 2, 2));
      let c = Pal.lush.map((v, i) => PZ.lerp(PZ.lerp(v, Pal.olive[i], m1 * 0.75), Pal.dark[i], m2 * 0.35) * (0.92 + nv2 * (snow ? 0.06 : 0.16)));
      const f = this.fieldAt(x, z);
      if (f) {
        const stripe = Math.sin(((x - f.x) * f.c + (z - f.z) * f.s) * 1.6) * 0.5 + 0.5;
        const col = { wheat: [0.68, 0.58, 0.3], barley: [0.6, 0.6, 0.34], plowed: [0.33, 0.26, 0.19], meadow: [0.42, 0.5, 0.22], sunflower: [0.42, 0.45, 0.13], steppe: [0.56, 0.52, 0.32], snowfield: [0.9, 0.92, 0.94], stubble: [0.78, 0.77, 0.72] }[f.crop] || c;
        const s = f.crop === 'plowed' || f.crop === 'stubble' ? 0.12 : 0.05;
        c = col.map(v => v * (1 - s + stripe * s * 2) + nv2 * 0.03);
        if (f.crop === 'sunflower' && nv2 > 0.15) c = mix(c, [0.78, 0.66, 0.14], 0.5); // flower heads
      }
      if (this.map.city) {
        const g = this.cityGrid;
        if (x > g.X0 - 30 && x < -g.X0 + 30 && z > g.Z0 - 30 && z < -g.Z0 + 30) c = mix(Pal.village, [0.3, 0.29, 0.26], PZ.smooth(0.1, 0.5, nv2));
      }
      for (const v of this.villages) {
        if (v.city) continue;
        const d = Math.hypot(x - v.x, z - v.z);
        const t = PZ.smooth(v.r, v.r * 0.4, d) * (v.hill ? 0.15 : 0.5);
        c = mix(c, Pal.village, t);
      }
      const rd = this.roadDist(x, z), RW = (this.map.roadWidth || 7.5) / 2;
      if (rd < RW + 3) { const t = PZ.smooth(RW + 3, RW - 0.5, rd); const rut = Math.abs(rd - 1.6) < 0.5 ? 0.85 : 1; c = mix(c, Pal.road.map(q => q * rut), t); }
      const rl = this.railDist(x, z);
      if (rl < 4) c = mix(c, [0.32, 0.3, 0.28], PZ.smooth(4, 2, rl));
      if (this.creek) { const cz = this.creek(x); if (Math.abs(z - cz) < 14) c = mix(c, snow ? [0.6, 0.66, 0.72] : [0.24, 0.3, 0.16], PZ.smooth(14, 4, Math.abs(z - cz))); }
      if (this.pond) { const p = this.pond, d = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz); if (d < 1.05) c = mix(c, [0.72, 0.8, 0.86], PZ.smooth(1.05, 0.95, d)); }
      if (slope > 0.35) c = mix(c, snow ? [0.62, 0.62, 0.62] : [0.4, 0.36, 0.3], PZ.smooth(0.35, 0.7, slope) * (snow ? 0.6 : 1));
      if (h > 90) c = mix(c, snow ? [0.92, 0.93, 0.95] : [0.45, 0.44, 0.42], PZ.smooth(90, 160, h));
      // battle damage: churned earth and scorch around craters, spoil along trenches
      const cr = this.craterAt(x, z);
      if (cr > 0) c = mix(c, snow ? [0.3, 0.27, 0.24] : [0.2, 0.17, 0.14], Math.min(0.85, cr));
      const tr = this.trenchDist(x, z);
      if (tr < 8) c = mix(c, snow ? [0.42, 0.38, 0.33] : [0.3, 0.25, 0.19], PZ.smooth(8, 2.5, tr) * 0.8);
      return c;
    }
    buildTerrainMesh() {
      const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position, N = this.N;
      const col = new Float32Array(pos.count * 3);
      this.forestFloor = null;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k), z = pos.getZ(k);
        const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL);
        const h = this.H[j * N + i];
        pos.setY(k, h);
        const hx = this.H[j * N + Math.min(i + 1, N - 1)] - this.H[j * N + Math.max(i - 1, 0)];
        const hz = this.H[Math.min(j + 1, N - 1) * N + i] - this.H[Math.max(j - 1, 0) * N + i];
        const slope = Math.hypot(hx, hz) / (2 * CELL);
        const c = this.groundColor(x, z, h, slope);
        // to linear
        col[k * 3] = Math.pow(c[0], 2.2); col[k * 3 + 1] = Math.pow(c[1], 2.2); col[k * 3 + 2] = Math.pow(c[2], 2.2);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      this.terrainColors = col;
      const detail = PZ.tex.groundDetail();
      detail.repeat.set(SEG / 1.2, SEG / 1.2);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.96, metalness: 0 });
      mat.onBeforeCompile = sh => {
        // second, larger-scale detail lookup to break tiling
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
          vec4 texelColor = texture2D( map, vUv );
          vec4 texel2 = texture2D( map, vUv * 0.137 + 0.31 );
          texelColor.rgb = mix(texelColor.rgb, texel2.rgb, 0.45) * 1.12;
          diffuseColor *= texelColor;`);
      };
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.terrain = mesh;
    }

    // ------------------------------------------------------------ sky & light
    buildSky() {
      const preset = !this.opts.time || this.opts.time === 'auto' ? this.map.time : this.opts.time;
      let P = {
        day: { sunEl: 42, sunAz: 140, zenith: 0x4f7fb8, horizon: 0xbfd2e2, fog: 0xb4c6d4, sun: 0xfff2e0, sunI: 2.3, hemiSky: 0xbcd4ff, hemiGround: 0x6a5c44, hemiI: 0.75, density: 0.00045, cloud: 0.55 },
        dusk: { sunEl: 7, sunAz: 250, zenith: 0x34456b, horizon: 0xf0a865, fog: 0xc59a78, sun: 0xffb070, sunI: 2.2, hemiSky: 0x8a90b8, hemiGround: 0x5a4030, hemiI: 0.6, density: 0.0006, cloud: 0.6 },
        overcast: { sunEl: 55, sunAz: 120, zenith: 0x8a939c, horizon: 0xb8bec2, fog: 0xa9b0b4, sun: 0xe8ecf0, sunI: 1.1, hemiSky: 0xd0d8e0, hemiGround: 0x5c5850, hemiI: 1.1, density: 0.00075, cloud: 0.95 },
      }[preset];
      if (this.snow) P = Object.assign({}, P, { hemiGround: 0xc4ccd4, hemiI: P.hemiI * 1.2, fog: preset === 'dusk' ? 0xc0a898 : 0xc4ccd2, horizon: preset === 'dusk' ? P.horizon : 0xccd4da, density: P.density * 1.35, sunI: P.sunI * 0.85 });
      if (this.map.city) P = Object.assign({}, P, { density: P.density * 1.25 });
      this.preset = P; this.presetName = preset;
      const el = P.sunEl * PZ.DEG, az = P.sunAz * PZ.DEG;
      this.sunDir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
      this.scene.fog = new THREE.FogExp2(P.fog, P.density);
      const skyGeo = new THREE.SphereGeometry(5000, 32, 16);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uZen: { value: new THREE.Color(P.zenith) }, uHor: { value: new THREE.Color(P.horizon) }, uFog: { value: new THREE.Color(P.fog) }, uSun: { value: this.sunDir }, uSunC: { value: new THREE.Color(P.sun) }, uCloud: { value: P.cloud }, uTime: { value: 0 } },
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
        fragmentShader: `
          varying vec3 vDir; uniform vec3 uZen, uHor, uFog, uSun, uSunC; uniform float uCloud, uTime;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
          float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
          float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
          void main(){
            vec3 d = normalize(vDir);
            float h = max(d.y, 0.0);
            vec3 col = mix(uHor, uZen, pow(h, 0.55));
            float sd = max(dot(d, uSun), 0.0);
            col += uSunC * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.25);
            if (d.y > 0.0) {
              vec2 cp = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.004, 0.0);
              float c = fbm(cp);
              c = smoothstep(1.0 - uCloud * 0.75, 1.15 - uCloud * 0.5, c + 0.25);
              vec3 cc = mix(vec3(0.95), uHor * 0.85, 0.4) + uSunC * pow(sd, 6.0) * 0.4;
              col = mix(col, cc, c * smoothstep(0.0, 0.25, d.y) * 0.9);
            }
            col = mix(uFog, col, smoothstep(-0.02, 0.12, d.y));
            gl_FragColor = vec4(col, 1.0);
          }`,
      });
      this.sky = new THREE.Mesh(skyGeo, skyMat);
      this.sky.frustumCulled = false;
      this.scene.add(this.sky);
      const hemi = new THREE.HemisphereLight(P.hemiSky, P.hemiGround, P.hemiI);
      this.scene.add(hemi);
      const sun = new THREE.DirectionalLight(P.sun, P.sunI);
      sun.castShadow = this.quality !== 'low';
      const sm = this.quality === 'high' ? 2048 : 1024;
      sun.shadow.mapSize.set(sm, sm);
      const S = 70;
      Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 600 });
      sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
      this.scene.add(sun); this.scene.add(sun.target);
      this.sun = sun; this.hemi = hemi;
    }
    updateSun(focus, dt) {
      // follow focus, snap to shadow texel grid to avoid shimmer
      const S = 140 / this.sun.shadow.mapSize.x;
      const fx = Math.round(focus.x / S) * S, fz = Math.round(focus.z / S) * S;
      this.sun.target.position.set(fx, focus.y, fz);
      this.sun.position.set(fx + this.sunDir.x * 300, focus.y + this.sunDir.y * 300, fz + this.sunDir.z * 300);
      this.sky.position.copy(focus);
      this.sky.material.uniforms.uTime.value += dt;
    }

    // ------------------------------------------------------------ roads & rail
    // gravel road ribbons laid over the (already carved) terrain
    buildRoadSurfaces() {
      const S = 256, cv = document.createElement('canvas'); cv.width = 128; cv.height = S;
      const x = cv.getContext('2d'), r = PZ.rng(77);
      const img = x.createImageData(128, S);
      const cobble = this.map.roadTex === 'cobble', snowy = this.snow;
      for (let j = 0; j < S; j++) for (let i = 0; i < 128; i++) {
        const u = i / 127, edge = Math.min(u, 1 - u);
        const rut = Math.exp(-Math.pow((u - 0.3) / 0.06, 2)) + Math.exp(-Math.pow((u - 0.7) / 0.06, 2));
        const n = r();
        let v = 150 + n * 55 - rut * 38 + (Math.abs(u - 0.5) < 0.06 ? 10 : 0);
        const o = (j * 128 + i) * 4;
        if (cobble) { // setts in rows, darker joints
          const cu = (i % 10), cv2 = ((j + (Math.floor(i / 10) % 2) * 5) % 12);
          v = (cu < 1 || cv2 < 1 ? 70 : 125 + n * 40) - rut * 15;
          img.data[o] = v * 0.92; img.data[o + 1] = v * 0.9; img.data[o + 2] = v * 0.86;
        } else if (snowy) { // packed snow with dark wheel ruts
          v = 215 + n * 30 - rut * 90;
          img.data[o] = v * 0.96; img.data[o + 1] = v * 0.97; img.data[o + 2] = v;
        } else { img.data[o] = v * 0.95; img.data[o + 1] = v * 0.88; img.data[o + 2] = v * 0.74; }
        img.data[o + 3] = cobble ? 255 : 255 * PZ.smooth(0.0, 0.16, edge) * (0.85 + n * 0.15);
      }
      x.putImageData(img, 0, 0);
      const tex = PZ.tex.toTex(cv, { srgb: true }); tex.wrapS = cobble ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      if (cobble) tex.repeat.set((this.map.roadWidth || 7.5) / 3.2, 2.6); // ~0.25 m setts
      const mat = new THREE.MeshStandardMaterial({ map: tex, color: PZ.srgb(0xf2e6cc), roughness: 0.97, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const pos = [], uv = [], idx = [];
      const W = this.map.roadWidth || 7.5, COLS = [-1, -0.5, 0, 0.5, 1];
      for (const road of this.roads) {
        const pts = [];
        for (let i = 0; i < road.length - 1; i++) {
          const [ax, az] = road[i], [bx, bz] = road[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4));
          for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
        }
        pts.push(road[road.length - 1]);
        let v = 0;
        const base = pos.length / 3;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          if (i > 0) v += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / 8;
          for (const c of COLS) {
            const px = pts[i][0] - dz * c * W / 2, pz = pts[i][1] + dx * c * W / 2;
            pos.push(px, this.heightAt(px, pz) + 0.14, pz); uv.push((c + 1) / 2, v);
          }
        }
        const C = COLS.length;
        for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < C - 1; k++) {
          const a = base + i * C + k, b = a + 1, c2 = a + C, d = c2 + 1;
          idx.push(a, c2, b, b, c2, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      // normals may face down depending on winding; force them up-ish
      const nm = g.attributes.normal; for (let i = 0; i < nm.count; i++) if (nm.getY(i) < 0) nm.setXYZ(i, -nm.getX(i), -nm.getY(i), -nm.getZ(i));
      mat.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.renderOrder = 1;
      this.scene.add(mesh);
      this.roadMesh = mesh;
    }
    buildRoadsAndRail() {
      this.buildRoadSurfaces();
      if (!this.railSegs.length) return;
      // railway sleepers + rails
      const pts = [];
      for (const s of this.railSegs) {
        const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
        const n = Math.ceil(len / 0.7);
        for (let i = 0; i < n; i++) { const t = i / n; pts.push([s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t, Math.atan2(s[2] - s[0], s[3] - s[1])]); }
      }
      const sleeperGeo = new THREE.BoxGeometry(2.4, 0.16, 0.24);
      const sleepers = new THREE.InstancedMesh(sleeperGeo, new THREE.MeshStandardMaterial({ color: PZ.srgb(0x4a3a2c), roughness: 0.95 }), pts.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
      pts.forEach((p, i) => { e.set(0, p[2], 0); q.setFromEuler(e); m.compose(new THREE.Vector3(p[0], this.heightAt(p[0], p[1]) + 0.12, p[1]), q, one); sleepers.setMatrixAt(i, m); });
      sleepers.receiveShadow = true;
      this.scene.add(sleepers);
      // ballast bed
      const railGeos = [], ballast = [];
      for (const s of this.railSegs) {
        const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
        const n = Math.ceil(len / 12);
        for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n;
          const x0 = s[0] + (s[2] - s[0]) * t0, z0 = s[1] + (s[3] - s[1]) * t0, x1 = s[0] + (s[2] - s[0]) * t1, z1 = s[1] + (s[3] - s[1]) * t1;
          const y0 = this.heightAt(x0, z0), y1 = this.heightAt(x1, z1);
          const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
          const dir = b.clone().sub(a); const L = dir.length(); dir.normalize();
          const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
          for (const off of [-0.72, 0.72]) {
            const g = new THREE.BoxGeometry(0.08, 0.14, L + 0.05);
            const mm = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
            g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI));
            g.applyMatrix4(mm);
            const c = a.clone().add(b).multiplyScalar(0.5).addScaledVector(side, off); c.y += 0.25;
            g.translate(c.x, c.y, c.z);
            railGeos.push(g);
          }
          const bg = new THREE.BoxGeometry(3.6, 0.3, L + 0.1);
          bg.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI)); bg.applyMatrix4(new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0)));
          const c = a.clone().add(b).multiplyScalar(0.5); c.y -= 0.02; bg.translate(c.x, c.y, c.z);
          ballast.push(bg);
        }
      }
      const rails = new THREE.Mesh(G.merge(railGeos), new THREE.MeshStandardMaterial({ color: PZ.srgb(0x5a5550), roughness: 0.4, metalness: 0.8 }));
      this.scene.add(rails);
      const bal = new THREE.Mesh(G.merge(ballast), new THREE.MeshStandardMaterial({ color: PZ.srgb(0x6a645c), roughness: 1, map: PZ.tex.groundDetail() }));
      bal.receiveShadow = true; this.scene.add(bal);
      // telegraph poles along the railway
      const poleGeos = [];
      for (const s of this.railSegs) {
        const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
        for (let d = 0; d < len; d += 55) {
          const t = d / len, x = s[0] + (s[2] - s[0]) * t + 6, z = s[1] + (s[3] - s[1]) * t - 4, y = this.heightAt(x, z);
          poleGeos.push(G.cyl(0.11, 0.14, 7, 6, 'y', x, y + 3.5, z));
          poleGeos.push(G.box(1.4, 0.1, 0.1, x, y + 6.6, z));
        }
      }
      const poles = new THREE.Mesh(G.merge(poleGeos), new THREE.MeshStandardMaterial({ color: PZ.srgb(0x4e3c2c), roughness: 0.9 }));
      poles.castShadow = true; this.scene.add(poles);
    }

    // ------------------------------------------------------------ buildings
    houseGeo(w, d, h, roofH, overhang = 0.4) {
      // walls with UVs in metres (wall tex tile = 8m x 4m); roof UVs: 2m tiles
      const hw = w / 2, hd = d / 2;
      const walls = [], roof = [];
      const quad = (arr, a, b, c, dd, ua, ub, va, vb) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...dd], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb], 2));
        g.computeVertexNormals(); arr.push(g);
      };
      const tri = (arr, a, b, c, uvs) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.computeVertexNormals(); arr.push(g); };
      const U = 1 / 8, V = 1 / 4;
      quad(walls, [-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], 0, w * U, 0, h * V);
      quad(walls, [hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd], 0, w * U, 0, h * V);
      quad(walls, [hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd], 0, d * U, 0, h * V);
      quad(walls, [-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd], 0, d * U, 0, h * V);
      // gables on +-x ends (ridge along z)... ridge along x: gables at +-z? choose ridge along x (long side w)
      tri(walls, [-hw, h, hd], [hw, h, hd], [0, h + roofH, hd], [0, h * V, w * U, h * V, w * U * 0.5, (h + roofH) * V]);
      // fix: gable over the short sides — put on x ends instead
      walls.pop();
      tri(walls, [hw, h, hd], [hw, h, -hd], [hw, h + roofH, 0], [0, h * V, d * U, h * V, d * U * 0.5, (h + roofH) * V]);
      tri(walls, [-hw, h, -hd], [-hw, h, hd], [-hw, h + roofH, 0], [0, h * V, d * U, h * V, d * U * 0.5, (h + roofH) * V]);
      const o = overhang, slope = Math.hypot(hd + o, roofH + o * roofH / hd);
      const R = 1 / 2;
      quad(roof, [-hw - o, h - o * roofH / hd, hd + o], [hw + o, h - o * roofH / hd, hd + o], [hw + o, h + roofH, 0], [-hw - o, h + roofH, 0], 0, (w + 2 * o) * R, 0, slope * R);
      quad(roof, [hw + o, h - o * roofH / hd, -hd - o], [-hw - o, h - o * roofH / hd, -hd - o], [-hw - o, h + roofH, 0], [hw + o, h + roofH, 0], 0, (w + 2 * o) * R, 0, slope * R);
      return { walls: G.merge(walls), roof: G.merge(roof) };
    }
    addBuilding(x, z, rot, w, d, h, roofH, kind, variant) {
      const grp = new THREE.Group();
      const y = Math.min(this.heightAt(x - w / 2, z - d / 2), this.heightAt(x + w / 2, z + d / 2), this.heightAt(x - w / 2, z + d / 2), this.heightAt(x + w / 2, z - d / 2), this.heightAt(x, z)) - 0.3;
      grp.position.set(x, y, z); grp.rotation.y = rot;
      const g = this.houseGeo(w, d, h + 0.3, roofH, kind === 'barn' ? 0.6 : 0.45);
      const wallMat = kind === 'barn' ? this.mats.planks : kind === 'church' || kind === 'station' ? this.mats.stone : this.mats.walls[variant % this.mats.walls.length];
      const walls = new THREE.Mesh(g.walls, wallMat); walls.castShadow = true; walls.receiveShadow = true;
      const roof = new THREE.Mesh(g.roof, kind === 'church' ? this.mats.slate : this.mats.roof); roof.castShadow = true; roof.receiveShadow = true;
      grp.add(walls, roof);
      if (kind === 'house') {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), this.mats.brick); ch.position.set(w * 0.25, h + roofH * 0.7, d * 0.12); ch.castShadow = true; grp.add(ch);
        const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.1), this.mats.door); door.position.set(w * 0.15, 1.35, d / 2 + 0.02); grp.add(door);
      }
      if (kind === 'barn') { const door = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.6), this.mats.door); door.position.set(0, 2.1, d / 2 + 0.02); grp.add(door); }
      this.scene.add(grp);
      const b = { x, z, rot, hw: w / 2, hd: d / 2, h: h + roofH, y, kind, grp, walls, roof, alive: true, hp: kind === 'barn' ? 260 : 360, destructible: kind === 'house' || kind === 'barn', c: Math.cos(rot), s: Math.sin(rot) };
      this.buildings.push(b);
      return b;
    }
    makeMaterials() {
      const roofKind = this.map.houses.roof;
      const m = {
        walls: [0, 1, 2, 3, 4, 5, 6].map(v => new THREE.MeshStandardMaterial({ map: PZ.tex.wall(v), roughness: 0.92 })),
        roof: new THREE.MeshStandardMaterial({ map: PZ.tex.roof(roofKind), roughness: 0.85, side: THREE.DoubleSide }),
        slate: new THREE.MeshStandardMaterial({ map: PZ.tex.roof(this.snow ? 'snow' : 'tile'), color: this.snow ? 0xffffff : PZ.srgb(0x707a80), roughness: 0.7, side: THREE.DoubleSide }),
        planks: new THREE.MeshStandardMaterial({ map: PZ.tex.planks(), roughness: 0.95 }),
        stone: new THREE.MeshStandardMaterial({ map: PZ.tex.stone(), roughness: 0.95 }),
        brick: new THREE.MeshStandardMaterial({ color: PZ.srgb(0x7a4434), roughness: 0.9 }),
        door: new THREE.MeshStandardMaterial({ color: PZ.srgb(0x3e2a1c), roughness: 0.8 }),
        rubble: new THREE.MeshStandardMaterial({ color: PZ.srgb(this.snow ? 0xb8b6b0 : 0x857a6a), roughness: 1, flatShading: true }),
      };
      for (const w of m.walls) w.map.wrapS = w.map.wrapT = THREE.RepeatWrapping;
      return m;
    }
    // a Blender ruin in place of a house: smoulders sometimes
    ruinHouse(x, z, rot, r) {
      const b = this.placer.add(r.pick(['ruin_house_a', 'ruin_house_b', 'ruin_house_c']), x, z, rot, { pierce: true, kind: 'ruin' });
      if (b && r() < 0.25) this.smokeSpots.push({ x, z, y: this.heightAt(x, z) + 2 });
      return b;
    }
    buildVillages() {
      const r = this.rng, H = this.map.houses;
      const wallVar = () => r.pick(H.walls);
      for (const v of this.villages) {
        if (v.hill) continue; // fortified height: trenches and guns only (see buildWarfare)
        if (v.sovkhoz) { this.buildSovkhoz(v, r); continue; }
        const placed = [];
        const fits = (x, z, rad) => placed.every(p => Math.hypot(p[0] - x, p[1] - z) > p[2] + rad + 3) && this.roadDist(x, z) > rad * 0.7 + 4;
        // houses along the roads through the village
        const segs = this.roadSegs.filter(s => World.segDist(v.x, v.z, s) < v.r);
        let tries = 0, count = 0;
        const target = v.church ? 22 : 18;
        while (count < target && tries < 600) {
          tries++;
          const s = r.pick(segs);
          const t = r(), x0 = s[0] + (s[2] - s[0]) * t, z0 = s[1] + (s[3] - s[1]) * t;
          if (Math.hypot(x0 - v.x, z0 - v.z) > v.r * 0.95) continue;
          const dir = Math.atan2(s[2] - s[0], s[3] - s[1]);
          const side = r() < 0.5 ? -1 : 1;
          const isBarn = r() < 0.18;
          const w = isBarn ? r.range(12, 16) : r.range(8, 12), d = isBarn ? r.range(8, 10) : r.range(7, 9);
          const off = d / 2 + r.range(6.5, 9);
          const x = x0 + Math.cos(dir) * off * side, z = z0 - Math.sin(dir) * off * side;
          const rad = Math.hypot(w, d) / 2;
          if (!fits(x, z, rad)) continue;
          placed.push([x, z, rad]);
          // building faces road: its +z (door) side toward road => rot so that local +z points to road
          const rot = Math.atan2(x0 - x, z0 - z);
          if (!isBarn && r() < H.ruin) this.ruinHouse(x, z, rot, r);
          else this.addBuilding(x, z, rot, w, d, isBarn ? r.range(4.5, 6) : r.range(4.2, 6.8), isBarn ? r.range(3.5, 4.5) : r.range(2.8, 3.8), isBarn ? 'barn' : 'house', wallVar());
          count++;
        }
        // scattered back houses
        for (let i = 0; i < 6; i++) {
          const a = r() * Math.PI * 2, d0 = r.range(v.r * 0.35, v.r * 0.85);
          const x = v.x + Math.cos(a) * d0, z = v.z + Math.sin(a) * d0, w = r.range(8, 12), d = r.range(7, 9);
          const rad = Math.hypot(w, d) / 2;
          if (!fits(x, z, rad)) continue;
          placed.push([x, z, rad]);
          if (r() < H.ruin) this.ruinHouse(x, z, r() * Math.PI, r);
          else this.addBuilding(x, z, r() * Math.PI, w, d, r.range(4, 6), r.range(2.8, 3.6), 'house', wallVar());
        }
        if (v.church) {
          // church: nave + tower with spire
          const cx = v.x + 32, cz = v.z + 26;
          const nave = this.addBuilding(cx, cz, 0.2, 24, 12, 9, 6, 'church', 0);
          const ty = nave.y;
          const tower = new THREE.Group(); tower.position.set(cx + Math.sin(0.2) * 0 + Math.cos(0.2) * 14.5, ty, cz - Math.sin(0.2) * 14.5); tower.rotation.y = 0.2;
          const tw = new THREE.Mesh(new THREE.BoxGeometry(6, 22, 6), this.mats.stone); tw.position.y = 11; tw.castShadow = true;
          const sp = new THREE.Mesh(new THREE.ConeGeometry(4.6, 11, 4), this.mats.slate); sp.position.y = 27.5; sp.rotation.y = Math.PI / 4; sp.castShadow = true;
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshStandardMaterial({ color: 0xb08a40, metalness: 0.8, roughness: 0.3 })); ball.position.y = 33.3;
          tower.add(tw, sp, ball); this.scene.add(tower);
          this.buildings.push({ x: tower.position.x, z: tower.position.z, rot: 0.2, hw: 3, hd: 3, h: 33, y: ty, kind: 'tower', grp: tower, alive: true, hp: 1e9, destructible: false, c: Math.cos(0.2), s: Math.sin(0.2) });
          placed.push([cx, cz, 18]);
        }
      }
      // farms (some shelled)
      for (const f of this.farms) {
        if (r() < H.ruin) this.ruinHouse(f.x, f.z, f.rot, r);
        else this.addBuilding(f.x, f.z, f.rot, r.range(9, 12), r.range(7, 9), r.range(4, 5.5), r.range(3, 3.6), 'house', wallVar());
        this.addBuilding(f.x + Math.cos(f.rot) * 18, f.z - Math.sin(f.rot) * 18, f.rot + Math.PI / 2, r.range(12, 16), r.range(8, 10), r.range(4.5, 5.5), r.range(3.5, 4.2), 'barn', 0);
      }
      // railway station
      if (this.rail.length > 31) { const st = this.rail[30]; this.addBuilding(st[0] + 14, st[1] + 16, -0.08, 16, 8, 5.5, 3.2, 'station', 0); }
    }
    // collective farm: rows of long barns around a yard
    buildSovkhoz(v, r) {
      for (let row = -1; row <= 1; row += 2) for (let k = 0; k < 3; k++) {
        const x = v.x - 60 + k * 55, z = v.z + row * 38;
        if (r() < 0.35) this.placer.add('factory_hall', x, z, 0, { pierce: true, kind: 'ruin', scale: 0.8 });
        else this.addBuilding(x, z, 0, r.range(34, 44), r.range(10, 12), 4.2, 3.4, 'barn', 0);
      }
      for (let k = 0; k < 5; k++) { const a = r() * 6.28, d = r.range(70, 100); const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d; if (this.roadDist(x, z) > 9) { if (r() < this.map.houses.ruin) this.ruinHouse(x, z, r() * 3, r); else this.addBuilding(x, z, r() * 3, r.range(8, 11), 7, 3.6, 2.8, 'house', r.pick(this.map.houses.walls)); } }
      this.placer.add('chimney', v.x + 70, v.z - 5, 0, { scale: 0.55 });
    }
    // ------------------------------------------------------------ the city: street grid, perimeter blocks, works, square, station
    buildCity() {
      const r = this.rng, g = this.cityGrid, S = g.STEP, half = 7.5;
      const intact = ['block_a', 'block_b', 'block_c'], ruined = ['ruin_block_a', 'ruin_block_b', 'ruin_block_c'];
      const width = { block_a: 18.5, block_b: 24.5, block_c: 14.5, ruin_block_a: 18.5, ruin_block_b: 24.5, ruin_block_c: 14.5, ruin_house_a: 10, ruin_house_b: 12, ruin_house_c: 9 };
      const depth = { block_a: 12.5, block_b: 12.5, block_c: 12.5, ruin_block_a: 12.5, ruin_block_b: 12.5, ruin_block_c: 14.5, ruin_house_a: 8.5, ruin_house_b: 8.3, ruin_house_c: 7.4 };
      const ruinP = this.map.houses.ruin;
      const pt = id => this.villages.find(v => v.id === id);
      const A = pt('A'), B = pt('B'), C = pt('C');
      this.parkTrees = [];
      // fill one side of a block: buildings along a street edge (rot: their +z faces the street)
      const side = (x0, z0, x1, z1, rot) => {
        const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
        let s = 0;
        while (s < L - 8) {
          const ruin = r() < ruinP;
          let id = ruin ? (r() < 0.25 ? r.pick(['ruin_house_a', 'ruin_house_b', 'ruin_house_c']) : r.pick(ruined)) : r.pick(intact);
          let w = width[id];
          if (s + w > L) { id = ruin ? 'ruin_block_c' : 'block_c'; w = width[id]; if (s + w > L + 2) break; }
          if (r() < 0.08) { // bombed-out gap: just rubble
            this.placer.add(r.pick(['rubble_a', 'rubble_b']), x0 + ux * (s + 6), z0 + uz * (s + 6), rot + r.range(-0.3, 0.3), { kind: 'rubble' });
            s += 13; continue;
          }
          const c = s + w / 2, dd = depth[id] / 2;
          // inward normal from the street edge
          const nx = Math.sin(rot + Math.PI), nz = Math.cos(rot + Math.PI);
          const bx = x0 + ux * c + nx * dd, bz = z0 + uz * c + nz * dd;
          this.placer.add(id, bx, bz, rot, { pierce: ruin, kind: ruin ? 'ruin' : 'block', sink: 0.3 });
          if (ruin && r() < 0.12) this.smokeSpots.push({ x: bx, z: bz, y: this.heightAt(bx, bz) + 6 });
          s += w + r.range(0, 1.5);
        }
      };
      for (let i = 0; i < g.NX - 1; i++) for (let j = 0; j < g.NZ - 1; j++) {
        const x0 = g.X0 + i * S + half, x1 = g.X0 + (i + 1) * S - half, z0 = g.Z0 + j * S + half, z1 = g.Z0 + (j + 1) * S - half;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const dB = Math.max(Math.abs(cx - B.x), Math.abs(cz - B.z));
        if (dB < S) { // the Ring: open square; town hall in one quadrant
          if (cx > B.x && cz < B.z) { this.placer.add('block_b', cx, cz + 6, Math.PI, { kind: 'block' }); this.placer.add('block_c', cx + 8, cz - 16, 0, { kind: 'block' }); }
          else for (let k = 0; k < 3; k++) this.parkTrees.push([cx + r.range(-25, 25), cz + r.range(-25, 25)]);
          continue;
        }
        if (Math.hypot(cx - A.x, cz - A.z) < S * 1.6) { // locomotive works
          if (Math.hypot(cx - A.x, cz - A.z) > S * 0.6) { this.placer.add('factory_hall', cx, cz, r() < 0.5 ? 0 : Math.PI / 2, { pierce: true, kind: 'ruin' }); if (r() < 0.6) this.placer.add('chimney', cx + 26, cz + 26, 0, {}); if (r() < 0.3) this.smokeSpots.push({ x: cx, z: cz, y: this.heightAt(cx, cz) + 8 }); }
          continue;
        }
        if (Math.abs(cx - C.x) < S * 1.2 && Math.abs(cz - C.z) < S * 1.6) { // station halls and yard
          if (cz > C.z + S * 0.5 || cz < C.z - S * 0.5) this.placer.add('factory_hall', cx, cz, Math.PI / 2, { pierce: true, kind: 'ruin', scale: 0.9 });
          continue;
        }
        if (Math.abs(cx - 560) < S * 0.6) continue; // railway cutting through the east of town
        const roll = r();
        if (roll < 0.08) { for (let k = 0; k < 6; k++) this.parkTrees.push([cx + r.range(-28, 28), cz + r.range(-28, 28)]); continue; } // park
        if (roll < 0.16) { for (let k = 0; k < 3; k++) this.placer.add(r.pick(['rubble_a', 'rubble_b']), cx + r.range(-20, 20), cz + r.range(-20, 20), r() * 6, { kind: 'rubble' }); continue; }
        // perimeter block: north & south sides span the block, east & west fit between them
        side(x0, z1, x1, z1, 0);               // north edge faces +z street
        side(x1, z0, x0, z0, Math.PI);         // south edge
        side(x1, z1 - 13, x1, z0 + 13, Math.PI / 2);   // east edge faces +x
        side(x0, z0 + 13, x0, z1 - 13, -Math.PI / 2);  // west edge
        if (r() < 0.4) this.placer.add('truck_wreck', cx + r.range(-10, 10), cz + r.range(-10, 10), r() * 6, {});
      }
      // suburbs: shelled houses along the approach roads
      for (let k = 0; k < 40; k++) {
        const x = r.range(-this.PLAY * 0.95, this.PLAY * 0.95), z = r.range(-this.PLAY * 0.85, this.PLAY * 0.85);
        if (x > g.X0 - 40 && x < -g.X0 + 40 && z > g.Z0 - 40 && z < -g.Z0 + 40) continue;
        if (this.roadDist(x, z) < 9 || this.spawns.some(s => Math.hypot(x - s.x, z - s.z) < 120)) continue;
        if (r() < 0.6) this.ruinHouse(x, z, r() * 6, r); else this.addBuilding(x, z, r() * 6, r.range(8, 11), r.range(7, 9), r.range(4, 6), 3.2, 'house', r.pick(this.map.houses.walls));
      }
    }
    indexBuildings() {
      // spatial grid
      this.bGrid = new Map();
      this.buildings.forEach((b, i) => {
        const R = Math.hypot(b.hw, b.hd) + 2;
        for (let gx = Math.floor((b.x - R) / 50); gx <= Math.floor((b.x + R) / 50); gx++)
          for (let gz = Math.floor((b.z - R) / 50); gz <= Math.floor((b.z + R) / 50); gz++) {
            const k = gx + ',' + gz; if (!this.bGrid.has(k)) this.bGrid.set(k, []); this.bGrid.get(k).push(b);
          }
      });
    }
    // ------------------------------------------------------------ battle damage: props, decals, wreck sites
    buildWarfare() {
      const M = this.map.war || {}, r = this.warRng, P = this.PLAY, pl = this.placer;
      const blocked = (x, z, rad) => this.buildings.some(b => Math.hypot(b.x - x, b.z - z) < Math.hypot(b.hw, b.hd) + rad) || this.spawns.some(s => Math.hypot(x - s.x, z - s.z) < 130);
      const ringSpot = (v, r0, r1) => { for (let k = 0; k < 30; k++) { const a = r() * 6.283, d = r.range(r0, r1); const x = v.x + Math.sin(a) * d, z = v.z + Math.cos(a) * d; if (!blocked(x, z, 5) && this.roadDist(x, z) > 7 && Math.abs(x) < P - 40 && Math.abs(z) < P - 40) return { x, z, a }; } return null; };
      const toward = (x, z) => { const s = r.pick(this.spawns); return Math.atan2(s.x - x, s.z - z); };
      // trenches: floor strip + earth parapet + sandbags + wire + MG nests at the ends
      const soil = new THREE.MeshStandardMaterial({ color: PZ.srgb(this.snow ? 0x9a948a : 0x4a3a2a), roughness: 1, map: PZ.tex.groundDetail() });
      const tg = [];
      for (const t of this.trenches) {
        const fx = Math.sin(t.facing), fz = Math.cos(t.facing);
        for (let k = 0; k < t.length - 1; k++) {
          const [ax, az] = t[k], [bx, bz] = t[k + 1], mx = (ax + bx) / 2, mz = (az + bz) / 2, rot = Math.atan2(bx - ax, bz - az);
          // floor strip and parapet as small conforming quads
          const nx = (bz - az), nz = -(bx - ax), nl = Math.hypot(nx, nz) || 1, sg = (nx * fx + nz * fz) > 0 ? 1 : -1;
          const ox = nx / nl * sg, oz = nz / nl * sg;
          const quad = (o0, o1, h0, h1) => { const pts = [[ax + ox * o0, az + oz * o0, h0], [bx + ox * o0, bz + oz * o0, h0], [bx + ox * o1, bz + oz * o1, h1], [ax + ox * o1, az + oz * o1, h1]].map(([x, z, h]) => [x, this.heightAt(x, z) + h, z]); tg.push(pts); };
          quad(-1.3, 1.3, 0.06, 0.06); quad(1.3, 2.6, 0.06, 0.75); quad(2.6, 4.2, 0.75, 0.05);
          if (k % 2 === 0) pl.add('sandbag_wall', mx + ox * 2.4, mz + oz * 2.4, rot + Math.PI / 2, { sink: -0.55, kind: 'cover' });
          if (k % 2 === 1) pl.add('wire_fence', mx + ox * 13, mz + oz * 13, rot + Math.PI / 2, { collide: false });
          this.clearZones.push([mx, mz, 9]);
        }
        for (const e of [t[0], t[t.length - 1]]) pl.add('sandbag_nest', e[0], e[1], t.facing, { kind: 'cover' });
      }
      if (tg.length) {
        const pos = [], idx = [];
        for (const q of tg) { const b = pos.length / 3; for (const p of q) pos.push(...p); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const uv = new Float32Array(pos.length / 3 * 2); for (let i = 0; i < pos.length / 3; i++) { uv[i * 2] = pos[i * 3] / 4; uv[i * 2 + 1] = pos[i * 3 + 2] / 4; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        soil.side = THREE.DoubleSide; soil.polygonOffset = true; soil.polygonOffsetFactor = -2;
        const m = new THREE.Mesh(g, soil); m.receiveShadow = true; this.scene.add(m);
      }
      // MG nests and abandoned AT guns on the approaches to each objective
      for (let i = 0; i < (M.nests || 0); i++) { const v = this.villages[i % this.villages.length], s = ringSpot(v, v.r + 10, v.r + 60); if (s) pl.add('sandbag_nest', s.x, s.z, toward(s.x, s.z), { kind: 'cover' }); }
      for (let i = 0; i < (M.guns || 0); i++) { const v = this.villages[(i + 1) % this.villages.length], s = ringSpot(v, v.r - 10, v.r + 70); if (s) pl.add('at_gun', s.x, s.z, toward(s.x, s.z) + r.range(-0.4, 0.4), { kind: 'cover' }); }
      // hedgehog road blocks at village entrances (a gap is left so tanks can squeeze through)
      for (let i = 0; i < (M.hedgehogs || 0); i++) {
        const v = this.villages[i % this.villages.length];
        const segs = this.roadSegs.filter(s => { const d0 = Math.hypot(s[0] - v.x, s[1] - v.z), d1 = Math.hypot(s[2] - v.x, s[3] - v.z); return (d0 - v.r - 20) * (d1 - v.r - 20) < 0; });
        if (!segs.length) continue;
        const s = r.pick(segs), d0 = Math.hypot(s[0] - v.x, s[1] - v.z), d1 = Math.hypot(s[2] - v.x, s[3] - v.z);
        const t = (v.r + 20 - d0) / (d1 - d0), x = s[0] + (s[2] - s[0]) * t, z = s[1] + (s[3] - s[1]) * t;
        const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz), px = -dz / L, pz = dx / L;
        for (const o of [-9, -6.5, -4, 4, 6.5, 9]) pl.add('hedgehog', x + px * o, z + pz * o, r() * 6, { kind: 'obstacle', colScale: 0.6, mapHide: true });
      }
      // city barricades across the streets leading into each objective
      for (let i = 0; i < (M.barricades || 0); i++) {
        const v = this.villages[i % this.villages.length], g = this.cityGrid; if (!g) break;
        const dir = r.int(0, 3), d = g.STEP * r.pick([1, 1.5]);
        const x = v.x + [d, -d, 0, 0][dir], z = v.z + [0, 0, d, -d][dir], rot = dir < 2 ? 0 : Math.PI / 2;
        for (const o of [-5.5, 5.5]) pl.add('sandbag_wall', x + (dir < 2 ? 0 : o), z + (dir < 2 ? o : 0), rot, { kind: 'cover' });
        pl.add('hedgehog', x + (dir < 2 ? 0 : 2.5), z + (dir < 2 ? 2.5 : 0), r() * 6, { kind: 'obstacle', colScale: 0.6, mapHide: true });
      }
      // West Wall dragon's teeth band (Ardennes)
      if (M.teeth !== undefined) {
        // runs north-south between objectives so both sides' flanking is shaped equally; gaps every ~110 m and at roads
        const xt = M.teeth;
        for (let z = -P * 0.8; z < P * 0.8; z += 7.2) {
          const x = xt + Math.sin(z / 140) * 30;
          if (this.roadDist(x, z + 3.6) < 10 || ((z + P) % 110) < 22) continue;
          for (let row = 0; row < 3; row++) for (let c = 0; c < 3; c++) pl.add('dragon_tooth', x + row * 2.3, z + c * 2.4 + (row % 2) * 1.2, 0, { collide: false, clear: false, sink: 0.25 });
          this.buildings.push({ x: x + 2.3, z: z + 3, rot: 0, hw: 3.2, hd: 3.8, h: 1.2, y: this.heightAt(x, z), kind: 'obstacle', grp: null, alive: true, hp: 1e9, destructible: false, c: 1, s: 0, mapHide: true });
          this.clearZones.push([x + 2.3, z + 3, 6]);
        }
      }
      // burnt trucks along the roads, field walls, shattered trees
      for (let i = 0; i < (M.trucks || 0); i++) {
        const s = r.pick(this.roadSegs), t = r(), L = Math.hypot(s[2] - s[0], s[3] - s[1]);
        const x = s[0] + (s[2] - s[0]) * t + (s[3] - s[1]) / L * r.pick([-6, 6]), z = s[1] + (s[3] - s[1]) * t - (s[2] - s[0]) / L * r.pick([-6, 6]);
        if (Math.abs(x) > P - 50 || Math.abs(z) > P - 50 || blocked(x, z, 4)) continue;
        pl.add('truck_wreck', x, z, Math.atan2(s[2] - s[0], s[3] - s[1]) + r.range(-0.5, 0.5), {});
        if (r() < 0.3) this.smokeSpots.push({ x, z, y: this.heightAt(x, z) + 1.5 });
      }
      for (let i = 0; i < (M.walls || 0); i++) { const v = this.villages[i % this.villages.length], s = ringSpot(v, v.r + 20, v.r + 160); if (s) pl.add('stone_wall', s.x, s.z, r() * 3, { kind: 'cover' }); }
      for (let i = 0; i < (M.shattered || 0); i++) {
        const c = this.craters.length ? r.pick(this.craters) : { x: r.range(-P, P), z: r.range(-P, P), r: 5 };
        const a = r() * 6.28, x = c.x + Math.cos(a) * (c.r + r.range(2, 18)), z = c.z + Math.sin(a) * (c.r + r.range(2, 18));
        if (this.roadDist(x, z) < 6 || blocked(x, z, 2)) continue;
        pl.add(r() < 0.5 ? 'tree_shattered_a' : 'tree_shattered_b', x, z, r() * 6, { collide: false, sink: 0.3 });
      }
      // wreck sites (the game parks burnt-out tanks here at match start)
      for (let i = 0; i < (M.wrecks || 0); i++) {
        let s = null;
        if (r() < 0.6) { const v = this.villages[i % this.villages.length]; s = ringSpot(v, v.r * 0.4, v.r + 160); }
        else { const sg = r.pick(this.roadSegs), t = r(); const x = sg[0] + (sg[2] - sg[0]) * t + r.range(-14, 14), z = sg[1] + (sg[3] - sg[1]) * t + r.range(-14, 14); if (!blocked(x, z, 6) && Math.abs(x) < P - 60 && Math.abs(z) < P * 0.75) s = { x, z }; }
        if (!s) continue;
        this.wreckSpots.push({ x: s.x, z: s.z, yaw: r() * 6.283, side: i % 2, smoke: r() < 0.35 });
        this.clearZones.push([s.x, s.z, 7]);
      }
      // crater decals: scorched centres, churned rims (one merged mesh)
      if (this.craters.length) {
        const pos = [], uv = [], idx = [], N = 6;
        for (const c of this.craters) {
          const R = c.r * 1.45, base = pos.length / 3;
          for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = c.x - R + 2 * R * i / N, z = c.z - R + 2 * R * j / N; pos.push(x, this.heightAt(x, z) + 0.07, z); uv.push(i / N, j / N); }
          for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = base + j * (N + 1) + i; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
          this.clearZones.push([c.x, c.z, c.r]);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const nm = g.attributes.normal; for (let i = 0; i < nm.count; i++) if (nm.getY(i) < 0) nm.setXYZ(i, -nm.getX(i), -nm.getY(i), -nm.getZ(i));
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: PZ.tex.crater(this.snow), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide }));
        m.receiveShadow = true; m.renderOrder = 1; this.scene.add(m);
      }
    }
    buildingsNear(x, z) { return this.bGrid.get(Math.floor(x / 50) + ',' + Math.floor(z / 50)) || []; }
    // circle vs building OBB; returns {b, nx, nz, pen} or null
    collideBuildings(x, z, rad) {
      let best = null;
      for (const b of this.buildingsNear(x, z)) {
        if (!b.alive) continue;
        const dx = x - b.x, dz = z - b.z;
        const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
        const cx = PZ.clamp(lx, -b.hw, b.hw), cz = PZ.clamp(lz, -b.hd, b.hd);
        let ex = lx - cx, ez = lz - cz, dist = Math.hypot(ex, ez);
        let pen, nlx, nlz;
        if (dist > 1e-6) { if (dist >= rad) continue; pen = rad - dist; nlx = ex / dist; nlz = ez / dist; }
        else { // centre inside
          const px = b.hw - Math.abs(lx), pz = b.hd - Math.abs(lz);
          if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; pen = px + rad; } else { nlx = 0; nlz = Math.sign(lz) || 1; pen = pz + rad; }
        }
        const nx = nlx * b.c + nlz * b.s, nz = -nlx * b.s + nlz * b.c;
        if (!best || pen > best.pen) best = { b, nx, nz, pen };
      }
      return best;
    }
    // segment vs buildings: returns {t, b} nearest
    segBuildings(p0, p1) {
      let best = null;
      const seen = new Set();
      // collect candidate cells: bounding rect for short segments, sampled walk for long ones
      const cells = new Set();
      const L = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (L < 120) {
        const minx = Math.min(p0.x, p1.x), maxx = Math.max(p0.x, p1.x), minz = Math.min(p0.z, p1.z), maxz = Math.max(p0.z, p1.z);
        for (let gx = Math.floor(minx / 50); gx <= Math.floor(maxx / 50); gx++) for (let gz = Math.floor(minz / 50); gz <= Math.floor(maxz / 50); gz++) cells.add(gx + ',' + gz);
      } else {
        const n = Math.ceil(L / 16);
        for (let k = 0; k <= n; k++) { const t = k / n; cells.add(Math.floor((p0.x + (p1.x - p0.x) * t) / 50) + ',' + Math.floor((p0.z + (p1.z - p0.z) * t) / 50)); }
      }
      for (const key of cells) {
        const list = this.bGrid.get(key); if (!list) continue;
        for (const b of list) {
          if (!b.alive || seen.has(b)) continue; seen.add(b);
          const tf = (p) => { const dx = p.x - b.x, dz = p.z - b.z; return new THREE.Vector3(dx * b.c - dz * b.s, p.y - b.y, dx * b.s + dz * b.c); };
          const a = tf(p0), c = tf(p1);
          const r = PZ.segBox(a, c, new THREE.Vector3(0, b.h * 0.42, 0), new THREE.Vector3(b.hw, b.h * 0.42, b.hd));
          if (r && (!best || r.t < best.t)) best = { t: r.t, b };
        }
      }
      return best;
    }
    damageBuilding(b, amount, fx) {
      if (!b.destructible || !b.alive) return false;
      b.hp -= amount;
      if (b.hp <= 0) { this.destroyBuilding(b, fx); return true; }
      return false;
    }
    destroyBuilding(b, fx) {
      b.alive = false;
      b.roof.visible = false;
      b.walls.scale.y = 0.28;
      for (const c of b.grp.children) if (c !== b.walls && c !== b.roof) c.visible = false;
      if (!this.rubbleGeo) {
        const g = new THREE.IcosahedronGeometry(1, 2);
        const p = g.attributes.position, rr = PZ.rng(5);
        for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setXYZ(i, p.getX(i) * (1 + rr() * 0.25), Math.max(0, y) * (0.5 + rr() * 0.4), p.getZ(i) * (1 + rr() * 0.25)); }
        g.computeVertexNormals(); this.rubbleGeo = g;
      }
      const rub = new THREE.Mesh(this.rubbleGeo, this.mats.rubble);
      rub.scale.set(b.hw * 1.05, 2.2, b.hd * 1.05); rub.castShadow = true; rub.receiveShadow = true;
      b.grp.add(rub);
      if (fx) fx.buildingCollapse(new THREE.Vector3(b.x, b.y + 2, b.z), Math.max(b.hw, b.hd));
    }

    // ------------------------------------------------------------ forests (chunked instancing)
    treeGeometries() {
      const nz = PZ.makeNoise(321);
      // blob whose displacement depends only on direction -> duplicated vertices stay welded
      const blob = (s, detail, sy, seed) => {
        const g = new THREE.IcosahedronGeometry(1, detail);
        const p = g.attributes.position, n = new Float32Array(p.count * 3);
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
          const f = 1 + 0.22 * nz(x * 1.7 + seed, z * 1.7 + y * 1.3) + 0.1 * nz(x * 4.1 - seed, y * 4.1 + z);
          p.setXYZ(k, x * s * f, y * s * f * sy, z * s * f);
          n[k * 3] = x; n[k * 3 + 1] = y * 0.8 + 0.25; n[k * 3 + 2] = z;
        }
        g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
        g.normalizeNormals();
        return g;
      };
      const cone = (r, h, seg, y, seed) => {
        const c = new THREE.ConeGeometry(r, h, seg, 3, true).toNonIndexed();
        const p = c.attributes.position;
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k), yy = p.getY(k), z = p.getZ(k);
          const a = Math.atan2(z, x), f = 1 + 0.18 * Math.sin(a * 5 + seed) * (0.5 - yy / h);
          p.setXYZ(k, x * f, yy - (yy < -h * 0.3 ? 0.25 * (1 + Math.sin(a * 7 + seed)) : 0), z * f);
        }
        c.translate(0, y, 0); c.computeVertexNormals();
        return c;
      };
      const conifer = (hi) => {
        const parts = [];
        const trunk = new THREE.CylinderGeometry(0.12, 0.22, 3.4, hi ? 6 : 4); trunk.translate(0, 1.7, 0); colorize(trunk, [0.27, 0.2, 0.14]); parts.push(trunk);
        if (hi) for (let i = 0; i < 5; i++) { const c = cone(2.5 - i * 0.42, 3.8 - i * 0.3, 10, 3.6 + i * 2.15, i * 1.7); colorize(c, [0.11 + i * 0.012, 0.19 + i * 0.016, 0.1], 0.1, true); parts.push(c); }
        else { const c = cone(2.4, 11.5, 6, 8.2, 0); colorize(c, [0.12, 0.2, 0.11], 0.05, true); parts.push(c); }
        return G.merge(parts, { color: 3 });
      };
      const broad = (hi) => {
        const parts = [];
        const trunk = new THREE.CylinderGeometry(0.16, 0.32, 5, hi ? 7 : 4); trunk.translate(0, 2.5, 0); colorize(trunk, [0.3, 0.25, 0.19]); parts.push(trunk);
        if (hi) {
          for (const [a, b, c, l] of [[0.6, 0, 0.3, 2.2], [-0.5, 0, -0.4, 2.0], [0.1, 0, -0.7, 1.8]]) { const br = new THREE.CylinderGeometry(0.06, 0.11, l, 5); br.translate(0, l / 2, 0); br.rotateZ(-a); br.rotateX(c); br.translate(0, 4.2, 0); colorize(br, [0.3, 0.25, 0.19]); parts.push(br); }
          const blobs = [[0, 6.6, 0, 2.7], [1.6, 5.6, 0.6, 2.0], [-1.5, 5.8, -0.4, 2.1], [0.3, 8.0, -0.6, 1.9], [-0.5, 5.4, 1.5, 1.8], [0.9, 7.0, -1.4, 1.7]];
          blobs.forEach(([x, y, z, s], i) => { const g = blob(s, 1, 0.82, i * 3.1); g.translate(x, y, z); colorize(g, [0.19, 0.29, 0.11], 0.1, true); parts.push(g); });
        } else { const g = blob(3.3, 0, 0.85, 0); g.translate(0, 6.6, 0); colorize(g, [0.19, 0.28, 0.11], 0.05, true); parts.push(g); }
        return G.merge(parts, { color: 3 });
      };
      const bush = (hi) => {
        const parts = [];
        const list = hi ? [[0, 0.8, 0, 1.2], [0.9, 0.6, 0.3, 0.9], [-0.8, 0.6, -0.2, 0.9]] : [[0, 0.75, 0, 1.4]];
        list.forEach(([x, y, z, s], i) => { const g = blob(s, hi ? 1 : 0, 0.75, i * 5.3); g.translate(x, y, z); colorize(g, [0.21, 0.29, 0.12], 0.1, true); parts.push(g); });
        return G.merge(parts, { color: 3 });
      };
      const SNOW = this.snow;
      function colorize(g, c, vari = 0.05, ao = false) {
        const p = g.attributes.position, nrm = g.attributes.normal, n = p.count, col = new Float32Array(n * 3);
        let ymin = Infinity, ymax = -Infinity; for (let i = 0; i < n; i++) { ymin = Math.min(ymin, p.getY(i)); ymax = Math.max(ymax, p.getY(i)); }
        for (let i = 0; i < n; i++) {
          const t = ao ? 0.6 + 0.5 * (p.getY(i) - ymin) / (ymax - ymin + 1e-3) : 1;
          const h = Math.sin(p.getX(i) * 12.9898 + p.getY(i) * 78.233 + p.getZ(i) * 37.719) * 43758.5453;
          const v = 1 + (h - Math.floor(h) - 0.5) * vari * 2;
          let rgb = [c[0] * t * v, c[1] * t * v, c[2] * t * v];
          if (SNOW && ao && nrm) { const s = PZ.clamp((nrm.getY(i) - 0.05) * 1.6, 0, 0.92) * (0.75 + 0.25 * (h - Math.floor(h))); rgb = rgb.map((q, k) => PZ.lerp(q, [0.88, 0.9, 0.93][k], s)); }
          col[i * 3] = Math.pow(rgb[0], 2.2); col[i * 3 + 1] = Math.pow(rgb[1], 2.2); col[i * 3 + 2] = Math.pow(rgb[2], 2.2);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      return { hi: { conifer: conifer(true), broad: broad(true), bush: bush(true) }, lo: { conifer: conifer(false), broad: broad(false), bush: bush(false) } };
    }
    buildForests() {
      const geos = this.treeGeometries();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
      mat.onBeforeCompile = sh => {
        sh.uniforms.uTime = this.windTime = { value: 0 };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            #ifdef USE_INSTANCING
              vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
              float sw = sin(uTime * 1.3 + ip.x * 0.05 + ip.z * 0.07) * 0.04 * max(position.y - 2.0, 0.0) / 10.0;
              transformed.x += sw; transformed.z += sw * 0.6;
            #endif`);
      };
      const n = this.noise, r = PZ.rng(this.seed + 77);
      const density = this.quality === 'low' ? 0.5 : this.quality === 'med' ? 0.75 : 1;
      const list = [];
      // keep trees off props, ruins, craters and trenches (indexed exclusion circles)
      const clr = new Map();
      for (const z0 of this.clearZones) for (let gx = Math.floor((z0[0] - z0[2]) / 40); gx <= Math.floor((z0[0] + z0[2]) / 40); gx++) for (let gz = Math.floor((z0[1] - z0[2]) / 40); gz <= Math.floor((z0[1] + z0[2]) / 40); gz++) { const k = gx * 4096 + gz; if (!clr.has(k)) clr.set(k, []); clr.get(k).push(z0); }
      const cg = this.cityGrid;
      const inCity = (x, z) => cg && x > cg.X0 - 20 && x < -cg.X0 + 20 && z > cg.Z0 - 20 && z < -cg.Z0 + 20;
      const ok = (x, z, clear) => {
        if (this.roadDist(x, z) < (this.map.roadWidth || 7.5) / 2 + 5 + clear) return false;
        if (this.railDist(x, z) < 14) return false;
        for (const v of this.villages) if (Math.hypot(x - v.x, z - v.z) < v.r * (v.hill ? 0.5 : 0.75)) return false;
        for (const f of this.farms) if (Math.hypot(x - f.x, z - f.z) < 32) return false;
        if (this.fieldAt(x, z)) return false;
        for (const s of this.spawns) if (Math.hypot(x - s.x, z - s.z) < 90) return false;
        if (inCity(x, z)) return false;
        if (this.trenchDist(x, z) < 12) return false;
        const l = clr.get(Math.floor(x / 40) * 4096 + Math.floor(z / 40));
        if (l) for (const c of l) if (Math.hypot(x - c[0], z - c[1]) < c[2]) return false;
        if (this.pond && Math.hypot((x - this.pond.x) / this.pond.rx, (z - this.pond.z) / this.pond.rz) < 1.1) return false;
        return true;
      };
      const F = this.map.forest, TH = F.thresh, P = this.PLAY;
      // forests
      const step = this.quality === 'high' ? 9.5 : 11;
      for (let x = -1500; x < 1500; x += step) for (let z = -1500; z < 1500; z += step) {
        const fx = x + (r() - 0.5) * step * 1.6, fz = z + (r() - 0.5) * step * 1.6;
        const m = n.fbm(fx / 380 + 31, fz / 380 - 17, 3) + (Math.max(Math.abs(fx), Math.abs(fz)) > P ? 0.25 + TH : 0);
        if (m < TH) continue;
        if (r() > density * PZ.smooth(TH, TH + 0.15, m)) continue;
        if (!ok(fx, fz, 0)) continue;
        const kind = (n.fbm(fx / 150, fz / 150, 2) * 0.5 + 0.5) < F.conifer ? 'conifer' : (r() < 0.85 ? 'broad' : 'conifer');
        list.push({ x: fx, z: fz, kind, s: kind === 'conifer' ? r.range(0.9, 1.5) : r.range(0.85, 1.3), rot: r() * 6.28 });
        if (r() < 0.25 * density) list.push({ x: fx + r.range(-3, 3), z: fz + r.range(-3, 3), kind: 'bush', s: r.range(0.7, 1.3), rot: r() * 6.28 });
      }
      // city parks; steppe balkas are lined with scrub
      for (const [x, z] of (this.parkTrees || [])) list.push({ x, z, kind: 'broad', s: r.range(0.8, 1.15), rot: r() * 6.28 });
      for (const b of this.balkas) for (let k = 0; k < b.length - 1; k++) {
        const L = Math.hypot(b[k + 1][0] - b[k][0], b[k + 1][1] - b[k][1]);
        for (let d = 0; d < L; d += 7) { if (r() < 0.45) continue; const t = d / L, x = b[k][0] + (b[k + 1][0] - b[k][0]) * t + r.range(-14, 14), z = b[k][1] + (b[k + 1][1] - b[k][1]) * t + r.range(-14, 14); if (ok(x, z, 0)) list.push({ x, z, kind: r() < 0.7 ? 'bush' : 'broad', s: r.range(0.8, 1.3), rot: r() * 6.28 }); }
      }
      // hedgerows / windbreak belts along field edges
      for (const f of this.fields) {
        if (r() > F.hedges) continue;
        for (let k = 0; k < 2; k++) {
          const side = k === 0 ? 1 : -1;
          for (let u = -f.w / 2; u < f.w / 2; u += 4.5) {
            const v = side * (f.d / 2 + 2.5);
            const x = f.x + u * f.c - v * f.s, z = f.z + u * f.s + v * f.c;
            if (!ok(x, z, 2) && this.roadDist(x, z) < 9) continue;
            if (this.roadDist(x, z) < 8 || inCity(x, z)) continue;
            const big = r() < (F.belts ? 0.7 : 0.15);
            list.push({ x, z, kind: big ? 'broad' : 'bush', s: big ? r.range(0.8, 1.1) : r.range(0.8, 1.4), rot: r() * 6.28 });
          }
        }
      }
      // roadside trees
      for (const s of this.roadSegs) {
        const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
        for (let d = 0; d < len; d += 26) {
          if (r() < 0.45) continue;
          const t = d / len, x = s[0] + (s[2] - s[0]) * t, z = s[1] + (s[3] - s[1]) * t;
          const nx = (s[3] - s[1]) / len, nz = -(s[2] - s[0]) / len, side = r() < 0.5 ? -1 : 1;
          const tx = x + nx * 9 * side, tz = z + nz * 9 * side;
          if (this.villages.some(v => Math.hypot(tx - v.x, tz - v.z) < v.r * 0.8) || !ok(tx, tz, -4)) continue;
          list.push({ x: tx, z: tz, kind: 'broad', s: r.range(0.9, 1.25), rot: r() * 6.28 });
        }
      }
      // chunked instanced meshes
      const CH = 400;
      const chunks = new Map();
      list.forEach((t, i) => {
        t.y = this.heightAt(t.x, t.z) - 0.2;
        t.fall = 0; t.fallDir = 0; t.down = false;
        t.r = t.kind === 'bush' ? 1.2 * t.s : t.kind === 'broad' ? 0.45 * t.s : 0.35 * t.s;
        const key = Math.floor(t.x / CH) + ',' + Math.floor(t.z / CH) + ',' + t.kind;
        if (!chunks.has(key)) chunks.set(key, []);
        chunks.get(key).push(t);
      });
      this.treeMeshes = [];
      this.treeChunks = [];
      const mtx = new THREE.Matrix4();
      for (const [key, arr] of chunks) {
        const kind = key.split(',')[2];
        let cx = 0, cz = 0; for (const t of arr) { cx += t.x; cz += t.z; } cx /= arr.length; cz /= arr.length;
        let R = 0, cy = 0; for (const t of arr) { R = Math.max(R, Math.hypot(t.x - cx, t.z - cz)); cy += t.y; } cy /= arr.length;
        const sphere = new THREE.Sphere(new THREE.Vector3(cx, cy + 6, cz), R + 25);
        const mk = (geo) => {
          const g = geo.clone(); g.boundingSphere = sphere.clone();
          const im = new THREE.InstancedMesh(g, mat, arr.length);
          arr.forEach((t, k) => { this.treeMatrix(t, mtx); im.setMatrixAt(k, mtx); });
          im.receiveShadow = true;
          this.scene.add(im); this.treeMeshes.push(im);
          return im;
        };
        const hi = mk(geos.hi[kind]), lo = mk(geos.lo[kind]);
        hi.castShadow = kind !== 'bush' || this.quality === 'high'; lo.castShadow = false;
        arr.forEach((t, k) => { t.mesh = hi; t.lo = lo; t.idx = k; });
        this.treeChunks.push({ hi, lo, x: cx, z: cz, R });
      }
      this.trees = list;
      // tree grid for collisions
      this.tGrid = new Map();
      list.forEach(t => { if (t.kind === 'bush') return; const k = Math.floor(t.x / 16) + ',' + Math.floor(t.z / 16); if (!this.tGrid.has(k)) this.tGrid.set(k, []); this.tGrid.get(k).push(t); });
      this.fallingTrees = [];
    }
    // hide trees along a firing lane (restored by resetting t.down)
    clearLane(x0, z0, x1, z1, width) {
      const m = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const t of this.trees) {
        if (t.down) continue;
        if (World.segDist(t.x, t.z, [x0, z0, x1, z1]) < width) { t.down = true; t.fall = 0; t.mesh.setMatrixAt(t.idx, m); t.lo.setMatrixAt(t.idx, m); t.mesh.instanceMatrix.needsUpdate = t.lo.instanceMatrix.needsUpdate = true; }
      }
    }
    treeMatrix(t, m) {
      const q = new THREE.Quaternion();
      if (t.fall > 0) {
        const axis = new THREE.Vector3(Math.cos(t.fallDir), 0, -Math.sin(t.fallDir));
        q.setFromAxisAngle(axis, t.fall * Math.PI * 0.47);
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot));
      } else q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
      return m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
    }
    // tanks push trees over
    crushTrees(x, z, rad, dirYaw, mass) {
      const out = [];
      for (let gx = Math.floor((x - rad) / 16); gx <= Math.floor((x + rad) / 16); gx++) for (let gz = Math.floor((z - rad) / 16); gz <= Math.floor((z + rad) / 16); gz++) {
        const list = this.tGrid.get(gx + ',' + gz); if (!list) continue;
        for (const t of list) {
          if (t.down) continue;
          if (Math.hypot(t.x - x, t.z - z) < rad + t.r) {
            t.down = true; t.fallDir = dirYaw + (Math.random() - 0.5) * 0.6; t.fall = 0.001;
            this.fallingTrees.push(t); out.push(t);
          }
        }
      }
      return out;
    }
    updateTrees(dt) {
      if (this.windTime) this.windTime.value += dt;
      const m = new THREE.Matrix4();
      for (let i = this.fallingTrees.length - 1; i >= 0; i--) {
        const t = this.fallingTrees[i];
        t.fall = Math.min(1, t.fall + dt * (0.4 + t.fall * 2.5));
        this.treeMatrix(t, m); t.mesh.setMatrixAt(t.idx, m); t.mesh.instanceMatrix.needsUpdate = true;
        t.lo.setMatrixAt(t.idx, m); t.lo.instanceMatrix.needsUpdate = true;
        if (t.fall >= 1) this.fallingTrees.splice(i, 1);
      }
    }

    // concealment grid: foliage density per 8 m cell (used for spotting)
    buildConcealGrid() {
      const C = 8, N = Math.ceil(SIZE / C);
      this.cGrid = new Float32Array(N * N); this.cN = N; this.cC = C;
      for (const t of this.trees) {
        const i = Math.floor((t.x + HALF) / C), j = Math.floor((t.z + HALF) / C);
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        this.cGrid[j * N + i] += t.kind === 'bush' ? 0.5 : 0.8;
      }
    }
    foliageAt(x, z) {
      const C = this.cC, N = this.cN;
      const i = Math.floor((x + HALF) / C), j = Math.floor((z + HALF) / C);
      if (i < 0 || j < 0 || i >= N || j >= N) return 0;
      return this.cGrid[j * N + i];
    }
    // foliage on a sight line (sum of cell densities along the line, standing trees only approximate)
    foliageLine(a, b) {
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(2, Math.floor(d / 8));
      let s = 0;
      for (let k = 1; k < n; k++) { const t = k / n; s += this.foliageAtFast(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); }
      return s;
    }
    foliageAtFast(x, z) { const C = this.cC, N = this.cN; const i = Math.floor((x + HALF) / C), j = Math.floor((z + HALF) / C); return (i < 0 || j < 0 || i >= N || j >= N) ? 0 : this.cGrid[j * N + i]; }
    // line-of-sight vs terrain & buildings
    los(a, b) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const n = Math.max(2, Math.floor(d / 6));
      for (let k = 1; k < n; k++) {
        const t = k / n, x = a.x + dx * t, z = a.z + dz * t, y = a.y + dy * t;
        if (y < this.heightAt(x, z)) return false;
      }
      return !this.segBuildings(a, b);
    }

    // ------------------------------------------------------------ landmarks
    buildLandmarks() {
      if (this.pond) { // frozen pond
        const p = this.pond, y = this.heightAt(p.x, p.z) + 0.25;
        const ice = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: PZ.srgb(0xc8dae4), roughness: 0.15, metalness: 0.1 }));
        ice.rotation.x = -Math.PI / 2; ice.scale.set(p.rx * 0.97, p.rz * 0.97, 1); ice.position.set(p.x, y, p.z); ice.receiveShadow = true; this.scene.add(ice);
      }
      if ((this.map.landmarks || []).includes('windmill')) this.buildWindmill();
      this.buildHay();
    }
    buildWindmill() {
      // windmill on a rise west of A
      const x = -840, z = -120, y = this.heightAt(x, z);
      const g = new THREE.Group(); g.position.set(x, y - 0.5, z);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.4, 14, 16), this.mats.walls[0]); tower.position.y = 7; tower.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 4, 16), this.mats.slate); cap.position.y = 16; cap.castShadow = true;
      const hubG = new THREE.Group(); hubG.position.set(0, 14.5, 3.6);
      const wood = new THREE.MeshStandardMaterial({ color: PZ.srgb(0x5a4632), roughness: 0.9 });
      for (let i = 0; i < 4; i++) { const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2; const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 11, 0.3), wood); beam.position.y = 5.5; const sail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8, 0.08), wood); sail.position.set(1.3, 6.5, 0); arm.add(beam, sail); beam.castShadow = sail.castShadow = true; hubG.add(arm); }
      g.add(tower, cap, hubG);
      this.scene.add(g);
      this.windmill = hubG;
      this.buildings.push({ x, z, rot: 0, hw: 4, hd: 4, h: 18, y, kind: 'tower', grp: g, alive: true, hp: 1e9, destructible: false, c: 1, s: 0 });
      const k = Math.floor(x / 50) + ',' + Math.floor(z / 50); if (this.bGrid.has(k)) this.bGrid.get(k).push(this.buildings[this.buildings.length - 1]); else this.bGrid.set(k, [this.buildings[this.buildings.length - 1]]);
    }
    buildHay() {
      // hay bales in the wheat as cover in open ground
      const r = PZ.rng(99);
      const hay = new THREE.MeshStandardMaterial({ color: PZ.srgb(0xb59a58), roughness: 1 });
      const hg = new THREE.CylinderGeometry(0.75, 0.75, 1.3, 14); hg.rotateZ(Math.PI / 2);
      for (const f of this.fields) {
        if (f.crop !== 'wheat' || r() < 0.5) continue;
        for (let i = 0; i < 4; i++) { const u = r.range(-f.w / 3, f.w / 3), v = r.range(-f.d / 3, f.d / 3); const hx = f.x + u * f.c - v * f.s, hz = f.z + u * f.s + v * f.c; const m = new THREE.Mesh(hg, hay); m.position.set(hx, this.heightAt(hx, hz) + 0.7, hz); m.rotation.y = r() * 3; m.castShadow = true; this.scene.add(m); }
      }
    }

    // ------------------------------------------------------------ objectives
    buildObjectives() {
      this.points = this.villages.map(v => {
        const x = v.x + (v.church ? -10 : 0), z = v.z + (v.church ? -8 : 0);
        const y = this.heightAt(x, z);
        const g = new THREE.Group(); g.position.set(x, y, z);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 12, 8), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.6, roughness: 0.4 })); pole.position.y = 6; pole.castShadow = true;
        const flagGeo = new THREE.PlaneGeometry(3, 1.9, 12, 4); flagGeo.translate(1.5, 0, 0);
        const flagMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, side: THREE.DoubleSide, roughness: 0.9 });
        const flagU = { uTime: { value: 0 } };
        flagMat.onBeforeCompile = sh => { sh.uniforms.uTime = flagU.uTime; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.z += sin(position.x * 2.2 - uTime * 5.0) * 0.18 * position.x / 3.0; transformed.y -= position.x * position.x * 0.02;'); };
        const flag = new THREE.Mesh(flagGeo, flagMat); flag.position.set(0.05, 10.9, 0);
        g.add(pole, flag);
        // ring on the ground
        const R = 48, ringPts = [];
        for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; const px = Math.cos(a) * R, pz = Math.sin(a) * R; ringPts.push(new THREE.Vector3(px, this.heightAt(x + px, z + pz) - y + 0.4, pz)); }
        const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
        g.add(ring);
        this.scene.add(g);
        return { id: v.id, name: v.name, x, z, y, r: R, owner: -1, prog: 0, flag, flagMat, flagU, ring, contested: false };
      });
    }
    setPointVisual(p) {
      const tc = this.teamHex || [0x4aa3ff, 0xff4a3a];
      const col = p.owner === 0 ? tc[0] : p.owner === 1 ? tc[1] : 0xdddddd;
      p.flagMat.color.setHex(col); p.ring.material.color.setHex(col);
    }

    // ------------------------------------------------------------ grass around camera
    buildGrass() {
      if (!this.map.grass) return;
      const counts = { high: 14000, med: 7000, low: 0 };
      const N = counts[this.quality] || 0;
      if (!N) return;
      const blade = [];
      const r = PZ.rng(5);
      for (let b = 0; b < 9; b++) {
        const a = r() * Math.PI * 2, h = 0.16 + r() * 0.3, ox = (r() - 0.5) * 0.45, oz = (r() - 0.5) * 0.45, w = 0.035;
        const lean = (r() - 0.5) * 0.25;
        const cx = Math.cos(a) * w, cz = Math.sin(a) * w;
        blade.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + lean, h, oz + lean * 0.5);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(blade, 3));
      const ys = []; for (let i = 0; i < blade.length / 3; i++) ys.push(blade[i * 3 + 1]);
      g.computeVertexNormals();
      // fake upward normals for soft lighting
      const nrm = g.attributes.normal; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: false, roughness: 0.95, side: THREE.DoubleSide });
      const U = { uTime: { value: 0 } };
      mat.onBeforeCompile = sh => {
        sh.uniforms.uTime = U.uTime;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vH;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vH = position.y;
            #ifdef USE_INSTANCING
            vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
            float w = sin(uTime * 2.0 + ip.x * 0.3 + ip.y * 0.2) * 0.12 + sin(uTime * 3.7 + ip.x) * 0.04;
            transformed.x += w * position.y; transformed.z += w * 0.5 * position.y;
            #endif`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
          .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * mix(0.82, 1.18, clamp(vH / 0.45, 0.0, 1.0)), opacity );');
      };
      const im = new THREE.InstancedMesh(g, mat, N);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
      im.frustumCulled = false;
      this.scene.add(im);
      this.grass = { im, U, N, center: new THREE.Vector3(1e9, 0, 1e9), R: this.quality === 'high' ? 70 : 55 };
    }
    updateGrass(cam, dt) {
      const G2 = this.grass; if (!G2) return;
      G2.U.uTime.value += dt;
      if (Math.hypot(cam.x - G2.center.x, cam.z - G2.center.z) < 10) return;
      G2.center.set(cam.x, 0, cam.z);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
      const col = G2.im.instanceColor;
      let k = 0;
      const R = G2.R;
      // deterministic positions on a world grid so tufts don't swim
      const cell = Math.sqrt((Math.PI * R * R) / G2.N);
      const i0 = Math.floor((cam.x - R) / cell), i1 = Math.floor((cam.x + R) / cell), j0 = Math.floor((cam.z - R) / cell), j1 = Math.floor((cam.z + R) / cell);
      for (let i = i0; i <= i1 && k < G2.N; i++) for (let j = j0; j <= j1 && k < G2.N; j++) {
        const h1 = Math.sin(i * 127.1 + j * 311.7) * 43758.5453, h2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453;
        const rx = h1 - Math.floor(h1), rz = h2 - Math.floor(h2);
        const x = (i + rx) * cell, z = (j + rz) * cell;
        if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > R * R) continue;
        if (this.roadDist(x, z) < (this.map.roadWidth || 7.5) / 2 + 1.2) continue;
        const cg = this.cityGrid; if (cg && x > cg.X0 - 10 && x < -cg.X0 + 10 && z > cg.Z0 - 10 && z < -cg.Z0 + 10 && !(this.parkTrees || []).some(t => Math.abs(t[0] - x) < 30 && Math.abs(t[1] - z) < 30)) continue;
        if (this.craterAt(x, z) > 0.3) continue;
        const f = this.fieldAt(x, z);
        if (f && f.crop === 'plowed') continue;
        const dd = Math.sqrt((x - cam.x) ** 2 + (z - cam.z) ** 2) / R;
        let sc = (0.8 + rx * 0.6) * (1 - dd * dd * 0.85), tall = 1;
        let c = this.map.grass.slice();
        if (f && (f.crop === 'wheat' || f.crop === 'barley')) { c = f.crop === 'wheat' ? [0.75, 0.62, 0.3] : [0.62, 0.62, 0.34]; tall = 1.6; }
        if (this.villages.some(v => (x - v.x) ** 2 + (z - v.z) ** 2 < (v.r * 0.6) ** 2)) sc *= 0.6;
        e.set(0, rz * 6.28, 0); q.setFromEuler(e);
        p.set(x, this.heightAt(x, z) - 0.05, z); s.set(sc, sc * tall, sc);
        m.compose(p, q, s); G2.im.setMatrixAt(k, m);
        const v = 0.85 + rz * 0.3;
        col.setXYZ(k, Math.pow(c[0] * v, 2.2), Math.pow(c[1] * v, 2.2), Math.pow(c[2] * v, 2.2));
        k++;
      }
      G2.im.count = k;
      G2.im.instanceMatrix.needsUpdate = true; col.needsUpdate = true;
    }

    updateLOD(camPos) {
      const near = this.quality === 'high' ? 420 : this.quality === 'med' ? 320 : 220;
      for (const c of this.treeChunks) {
        const d = Math.max(0, Math.hypot(c.x - camPos.x, c.z - camPos.z) - c.R * 0.6);
        const hi = d < near;
        c.hi.visible = hi; c.lo.visible = !hi;
      }
    }
    // falling snow on winter maps: a box of flakes that follows the camera
    buildWeather() {
      if (!this.snow) return;
      const N = this.quality === 'low' ? 1500 : 4000, R = 60;
      const pos = new Float32Array(N * 3), r = PZ.rng(5);
      for (let i = 0; i < N; i++) { pos[i * 3] = r.range(-R, R); pos[i * 3 + 1] = r.range(0, 40); pos[i * 3 + 2] = r.range(-R, R); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.PointsMaterial({ color: 0xffffff, size: 0.14, transparent: true, opacity: 0.85, depthWrite: false, fog: true });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.scene.add(pts);
      this.snowfall = { pts, pos, N, R, t: 0 };
    }
    updateWeather(dt, cam) {
      const S = this.snowfall; if (!S) return;
      S.t += dt;
      const p = S.pos, R = S.R;
      for (let i = 0; i < S.N; i++) {
        let y = p[i * 3 + 1] - dt * (1.1 + (i % 7) * 0.12); if (y < 0) y += 40;
        p[i * 3 + 1] = y; p[i * 3] += Math.sin(S.t * 0.7 + i) * dt * 0.4;
      }
      S.pts.position.set(Math.round(cam.x / (2 * R)) * 0 + cam.x - (cam.x % 1), cam.y - 15, cam.z - (cam.z % 1));
      S.pts.geometry.attributes.position.needsUpdate = true;
    }
    // ------------------------------------------------------------ street navigation (city): grid graph + A*
    buildNav() {
      const g = this.cityGrid, nodes = [], key = (i, j) => i * 100 + j, map = new Map();
      for (let i = 0; i < g.NX; i++) for (let j = 0; j < g.NZ; j++) { const n = { i, j, x: g.X0 + i * g.STEP, z: g.Z0 + j * g.STEP, nb: [] }; map.set(key(i, j), n); nodes.push(n); }
      for (const n of nodes) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = map.get(key(n.i + di, n.j + dj)); if (m) n.nb.push(m); }
      this.nav = { nodes, g };
    }
    navNearest(x, z) { let best = null, bd = 1e9; for (const n of this.nav.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } } return best; }
    navPath(ax, az, bx, bz) {
      if (!this.nav) return null;
      const s = this.navNearest(ax, az), t = this.navNearest(bx, bz);
      if (!s || !t) return null;
      const open = [s], came = new Map(), gS = new Map([[s, 0]]);
      const hf = n => Math.abs(n.x - t.x) + Math.abs(n.z - t.z);
      while (open.length) {
        let bi = 0; for (let k = 1; k < open.length; k++) if (gS.get(open[k]) + hf(open[k]) < gS.get(open[bi]) + hf(open[bi])) bi = k;
        const cur = open.splice(bi, 1)[0];
        if (cur === t) { const path = [cur]; let c = cur; while (came.has(c)) { c = came.get(c); path.unshift(c); } return path.map(n => new THREE.Vector3(n.x, 0, n.z)); }
        for (const nb of cur.nb) { const gn = gS.get(cur) + this.nav.g.STEP; if (gn < (gS.has(nb) ? gS.get(nb) : 1e9)) { came.set(nb, cur); gS.set(nb, gn); if (!open.includes(nb)) open.push(nb); } }
      }
      return null;
    }
    update(dt, focus, camPos) {
      this.updateWeather(dt, camPos);
      this.updateLOD(camPos);
      this.updateSun(focus, dt);
      this.updateTrees(dt);
      this.updateGrass(camPos, dt);
      if (this.windmill) this.windmill.rotation.z += dt * 0.35;
      for (const p of this.points) p.flagU.uTime.value += dt;
    }
  };
})();
