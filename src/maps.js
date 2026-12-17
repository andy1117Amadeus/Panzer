// ===== maps.js — the atlas: map definitions (layout, terrain, palette, vegetation, battle damage) =====
'use strict';
(function () {
  const lineX = (x, z0, z1, n = 8) => { const p = []; for (let i = 0; i <= n; i++) p.push([x, z0 + (z1 - z0) * i / n]); return p; };
  const lineZ = (z, x0, x1, n = 8) => { const p = []; for (let i = 0; i <= n; i++) p.push([x0 + (x1 - x0) * i / n, z]); return p; };
  const fieldsAround = (W, r, villages, n, crops, near = 220, wmin = 60, wmax = 150) => {
    for (const v of villages) for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = v.r + 40 + r() * near;
      W.fields.push({ x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, w: wmin + r() * (wmax - wmin), d: wmin * 0.7 + r() * (wmax - wmin) * 0.7, rot: r() * Math.PI, crop: r.pick(crops) });
    }
  };
  const farmsScatter = (W, r, n, lim) => {
    for (let i = 0; i < n; i++) {
      let x, z, ok, tries = 0;
      do { x = r.range(-lim, lim); z = r.range(-lim * 0.7, lim * 0.7); ok = W.villages.every(v => Math.hypot(x - v.x, z - v.z) > v.r + 160); tries++; } while (!ok && tries < 50);
      W.farms.push({ x, z, rot: r() * Math.PI });
    }
  };

  PZ.MAPS = [
    // ------------------------------------------------------------------ rural (the original map, now battle-scarred)
    {
      id: 'valley', name: 'Kilian Valley', place: 'Rhineland, Germany', year: 'Autumn 1944', biome: 'Farmland',
      desc: 'Rolling farmland, three villages, a railway embankment and a church hill. Shelled orchards, trenches around St. Kilian.',
      play: 1100, time: 'day', seed: 1944, snow: false, offroad: 0.78,
      terrain: { a1: 30, s1: 760, a2: 7, s2: 210, ridge: 16 },
      palette: { lush: [0.27, 0.34, 0.15], olive: [0.4, 0.41, 0.22], dark: [0.2, 0.26, 0.12], village: [0.36, 0.34, 0.24], road: [0.42, 0.36, 0.27] },
      crops: ['wheat', 'plowed', 'meadow', 'wheat', 'barley', 'plowed'],
      forest: { thresh: 0.17, conifer: 0.6, hedges: 0.55 },
      grass: [0.37, 0.44, 0.2],
      houses: { walls: [0, 1, 2, 3, 4], roof: 'tile', ruin: 0.32 },
      war: { craters: 200, trenches: ['B', 'A'], wrecks: 8, nests: 6, guns: 4, hedgehogs: 4, shattered: 50, trucks: 4, walls: 12 },
      landmarks: ['windmill'],
      layout(W, r) {
        W.villages = [
          { id: 'A', name: 'Ostheim', x: -660, z: 170, r: 95, church: false },
          { id: 'B', name: 'St. Kilian', x: 0, z: -30, r: 110, church: true, hOff: 9 },
          { id: 'C', name: 'Waldbrück', x: 650, z: 120, r: 95, church: false },
        ];
        W.spawns = [{ x: 0, z: 880, yaw: Math.PI }, { x: 0, z: -880, yaw: 0 }];
        W.roads = [
          [[0, 1150], [-30, 860], [-60, 560], [10, 300], [0, 60], [0, -30], [20, -260], [-20, -560], [0, -870], [10, -1150]],
          [[-1150, 120], [-900, 140], [-660, 170], [-480, 120], [-300, 40], [-120, -10], [0, -30], [140, 20], [330, 70], [500, 110], [650, 120], [880, 60], [1150, 40]],
          [[-660, 170], [-640, 450], [-420, 700], [-180, 860], [-30, 860]],
          [[-660, 170], [-700, -150], [-560, -480], [-260, -760], [-20, -870]],
          [[650, 120], [700, 430], [480, 720], [180, 870], [-30, 860]],
          [[650, 120], [690, -220], [520, -540], [240, -800], [-20, -870]],
          [[-660, 170], [-470, 300], [-230, 360], [0, 350], [230, 350], [460, 290], [650, 120]],
          [[-700, -150], [-420, -230], [-140, -250], [140, -240], [420, -200], [690, -220]],
        ];
        W.rail = []; for (let i = 0; i <= 44; i++) { const x = -1250 + i * (2500 / 44); W.rail.push([x, -330 + Math.sin(x / 520) * 70 + x * 0.08]); }
        W.creek = x => 430 + Math.sin(x / 300) * 70 + Math.sin(x / 113) * 18;
        fieldsAround(W, r, W.villages, 16, this.crops);
        for (let i = 0; i < 26; i++) W.fields.push({ x: r.range(-1000, 1000), z: r.range(-700, 700), w: 70 + r() * 110, d: 50 + r() * 80, rot: r() * Math.PI, crop: r.pick(this.crops) });
        farmsScatter(W, r, 9, 1000);
        W.rangeLane = { x0: -980, z0: 905, x1: 700, z1: 905 };
      },
    },
    // ------------------------------------------------------------------ steppe
    {
      id: 'steppe', name: 'Prokhorovka', place: 'Kursk salient, USSR', year: 'July 1943', biome: 'Steppe',
      desc: 'Open steppe and wheat as far as the eye can see. Deep balkas give the only cover; Hill 252.2 and the railway embankment dominate.',
      play: 1250, time: 'day', seed: 4307, axisValue: 0.94, snow: false, offroad: 0.82,
      terrain: { a1: 14, s1: 900, a2: 4, s2: 260, ridge: 8 },
      palette: { lush: [0.42, 0.41, 0.2], olive: [0.55, 0.5, 0.28], dark: [0.34, 0.35, 0.18], village: [0.45, 0.4, 0.28], road: [0.46, 0.38, 0.27] },
      crops: ['wheat', 'wheat', 'sunflower', 'steppe', 'plowed', 'barley'],
      forest: { thresh: 0.46, conifer: 0.05, hedges: 0.75, belts: true },
      grass: [0.58, 0.52, 0.27],
      houses: { walls: [5], roof: 'thatch', ruin: 0.38 },
      war: { craters: 380, trenches: ['B', 'B', 'C'], wrecks: 14, nests: 6, guns: 7, hedgehogs: 0, shattered: 20, trucks: 6, walls: 0 },
      landmarks: [],
      layout(W, r) {
        W.villages = [
          { id: 'A', name: 'Oktyabrsky', x: -700, z: 150, r: 110, sovkhoz: true },
          { id: 'B', name: 'Hill 252.2', x: 30, z: -60, r: 90, hill: true, hOff: 16 },
          { id: 'C', name: 'Storozhevoe', x: 720, z: 120, r: 100 },
        ];
        W.spawns = [{ x: 0, z: 1060, yaw: Math.PI }, { x: 0, z: -1060, yaw: 0 }];
        W.roads = [
          [[0, 1350], [-20, 1050], [40, 700], [60, 350], [30, -60], [80, -450], [0, -800], [0, -1060], [0, -1350]],
          [[-1350, 200], [-700, 150], [-350, 40], [30, -60], [380, 60], [720, 120], [1350, 60]],
          [[-700, 150], [-600, 600], [-200, 1000], [-20, 1050]],
          [[720, 120], [640, -500], [250, -950], [0, -1060]],
        ];
        W.rail = []; for (let i = 0; i <= 50; i++) { const x = -1400 + i * 56; W.rail.push([x, -260 + x * 0.32 + Math.sin(x / 600) * 40]); }
        W.balkas = [
          [[-420, 1300], [-380, 900], [-450, 600], [-330, 300], [-380, 0], [-300, -350], [-360, -700], [-300, -1300]],
          [[420, 1300], [460, 950], [360, 650], [430, 330], [380, 0], [460, -320], [400, -800], [470, -1300]],
          [[-1300, 520], [-900, 560], [-700, 470]],
        ];
        for (let i = 0; i < 46; i++) W.fields.push({ x: r.range(-1150, 1150), z: r.range(-950, 950), w: 160 + r() * 260, d: 120 + r() * 220, rot: r.pick([0, 0.05, Math.PI / 2, -0.04]), crop: r.pick(this.crops) });
        farmsScatter(W, r, 4, 1100);
        W.rangeLane = { x0: -1150, z0: 1120, x1: 600, z1: 1120 };
      },
      heightMod(x, z, h, W) {
        for (const b of W.balkas) {
          let d = 1e9;
          for (let i = 0; i < b.length - 1; i++) d = Math.min(d, PZ.World.segDist(x, z, [b[i][0], b[i][1], b[i + 1][0], b[i + 1][1]]));
          if (d < 60) h -= 10 * PZ.smooth(60, 12, d);
        }
        return h;
      },
    },
    // ------------------------------------------------------------------ city
    {
      id: 'city', name: 'Breslau', place: 'Silesia, Germany', year: 'Spring 1945', biome: 'City',
      desc: 'Siege of Festung Breslau. A grid of shattered apartment blocks, the Ring market square, the locomotive works and the main station. Short sightlines, deadly corners.',
      play: 850, time: 'overcast', seed: 1945, axisValue: 0.74, snow: false, offroad: 0.8, city: true, nav: true, roadWidth: 13, roadTex: 'cobble',
      terrain: { a1: 6, s1: 900, a2: 1.5, s2: 260, ridge: 4 },
      palette: { lush: [0.33, 0.36, 0.2], olive: [0.42, 0.41, 0.3], dark: [0.25, 0.27, 0.16], village: [0.42, 0.39, 0.34], road: [0.35, 0.34, 0.32] },
      crops: ['plowed', 'meadow', 'meadow'],
      forest: { thresh: 0.3, conifer: 0.3, hedges: 0.2 },
      grass: [0.36, 0.42, 0.2],
      houses: { walls: [0, 1, 3], roof: 'tile', ruin: 0.6 },
      war: { craters: 110, trenches: [], wrecks: 12, nests: 8, guns: 4, hedgehogs: 9, shattered: 30, trucks: 8, walls: 0, barricades: 10 },
      landmarks: [],
      layout(W, r) {
        const X0 = -640, Z0 = -560, STEP = 80, NX = 17, NZ = 15; // street lines
        W.cityGrid = { X0, Z0, STEP, NX, NZ };
        W.villages = [
          { id: 'A', name: 'Lokomotivwerk', x: -400, z: 80, r: 50, city: true },
          { id: 'B', name: 'Ring', x: 0, z: 0, r: 52, city: true },
          { id: 'C', name: 'Hauptbahnhof', x: 400, z: 80, r: 50, city: true },
        ];
        W.spawns = [{ x: 0, z: 770, yaw: Math.PI }, { x: 0, z: -770, yaw: 0 }];
        W.roads = [];
        for (let i = 0; i < NX; i++) { const x = X0 + i * STEP; W.roads.push(lineX(x, Z0 - (x === 0 ? 560 : 0), Z0 + (NZ - 1) * STEP + (x === 0 ? 560 : 0), 12)); }
        for (let j = 0; j < NZ; j++) { const z = Z0 + j * STEP; W.roads.push(lineZ(z, X0 - (z === 0 ? 500 : 0), X0 + (NX - 1) * STEP + (z === 0 ? 500 : 0), 12)); }
        W.rail = lineX(560, -1300, 1300, 40).map(([x, z]) => [x + Math.sin(z / 400) * 4, z]);
        for (let i = 0; i < 18; i++) {
          const a = r() * Math.PI * 2, d = 760 + r() * 280;
          W.fields.push({ x: Math.cos(a) * d, z: Math.sin(a) * d * 0.9, w: 80 + r() * 120, d: 60 + r() * 90, rot: r() * Math.PI, crop: r.pick(this.crops) });
        }
        W.rangeLane = { x0: -800, z0: 800, x1: 700, z1: 800 };
      },
    },
    // ------------------------------------------------------------------ winter forest
    {
      id: 'ardennes', name: 'Ardennes', place: 'Belgian Ardennes', year: 'December 1944', biome: 'Winter forest',
      desc: 'Snow, fog and dense spruce. Narrow roads wind between stone villages and the dragon\'s teeth of the West Wall. Off-road going is slow.',
      play: 1100, time: 'overcast', seed: 1216, axisValue: 0.85, snow: true, offroad: 0.68,
      terrain: { a1: 40, s1: 650, a2: 10, s2: 180, ridge: 14 },
      palette: { lush: [0.86, 0.88, 0.9], olive: [0.8, 0.82, 0.84], dark: [0.72, 0.74, 0.77], village: [0.7, 0.7, 0.7], road: [0.5, 0.47, 0.43] },
      crops: ['snowfield', 'snowfield', 'stubble'],
      forest: { thresh: 0.0, conifer: 0.92, hedges: 0.3 },
      grass: null,
      houses: { walls: [6, 6, 0], roof: 'snow', ruin: 0.3 },
      war: { craters: 170, trenches: ['B'], wrecks: 8, nests: 8, guns: 3, hedgehogs: 6, shattered: 70, trucks: 5, walls: 10, teeth: -330 },
      landmarks: ['pond'],
      layout(W, r) {
        W.villages = [
          { id: 'A', name: 'Rocherath', x: -640, z: 140, r: 95, church: true },
          { id: 'B', name: 'Baugnez', x: 0, z: -40, r: 80 },
          { id: 'C', name: 'Bütgenbach', x: 640, z: 120, r: 100 },
        ];
        W.spawns = [{ x: 0, z: 880, yaw: Math.PI }, { x: 0, z: -880, yaw: 0 }];
        W.roads = [
          [[20, 1150], [-60, 880], [60, 640], [-80, 400], [40, 180], [0, -40], [-60, -300], [60, -560], [-20, -880], [0, -1150]],
          [[-1150, 60], [-880, 160], [-640, 140], [-430, -20], [-220, 40], [0, -40], [200, 50], [420, -20], [640, 120], [880, 40], [1150, 100]],
          [[-640, 140], [-520, 520], [-300, 760], [-60, 880]],
          [[640, 120], [560, -320], [320, -700], [-20, -880]],
          [[640, 120], [760, 500], [420, 800], [60, 880]],
          [[-640, 140], [-700, -280], [-380, -680], [-20, -880]],
        ];
        W.rail = [];
        W.creek = x => 380 + Math.sin(x / 260) * 90 + Math.sin(x / 97) * 20;
        fieldsAround(W, r, W.villages, 8, this.crops, 160, 50, 110);
        farmsScatter(W, r, 6, 950);
        W.pond = { x: 760, z: 420, rx: 90, rz: 55 };
        W.rangeLane = { x0: -980, z0: 905, x1: 700, z1: 905 };
      },
      heightMod(x, z, h, W) {
        const p = W.pond; if (!p) return h;
        const d = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
        if (d < 1.6) { if (p.h === undefined) p.h = W.baseNoiseH(p.x, p.z) - 3; h = PZ.lerp(h, p.h, PZ.smooth(1.6, 0.95, d)); }
        return h;
      },
    },
  ];
  PZ.MAP = {}; for (const m of PZ.MAPS) PZ.MAP[m.id] = m;
})();
