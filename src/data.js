// ===== data.js — vehicle & ammunition reference data =====
// Figures are standard published values (Jentz / Zaloga / Wikipedia infoboxes) rounded; penetration
// is quoted against a vertical (0°) RHA plate at 100 m and 1000 m. Reload, traverse and accuracy are
// game-balanced but keep the real ordering between vehicles.
'use strict';

PZ.NATIONS = {
  DE: { name: 'Germany', side: 0, flag: 'Balkenkreuz' },
  SU: { name: 'Soviet Union', side: 1, flag: 'Red Star' },
  US: { name: 'United States', side: 1, flag: 'White Star' },
  UK: { name: 'United Kingdom', side: 1, flag: 'Roundel' },
};
PZ.SIDES = ['Axis', 'Allies'];

// ammo helper: type, muzzle v (m/s), pen100, pen1000, damage, count
const A = (id, name, type, v, p100, p1000, dmg, count, extra = {}) => Object.assign({ id, name, type, v, p100, p1000, dmg, count }, extra);

PZ.TANKS = [
  {
    id: 'pz3j', name: 'Pz.Kpfw. III Ausf. J', short: 'Panzer III J', nation: 'DE', cls: 'Medium', year: 1942, br: 1, crew: 5,
    mass: 21.5, hp: 300, engine: 'Maybach HL 120 TRM V12', vmax: 40, vrev: 10, hullTurn: 40,
    traverse: 16, elev: [-10, 20], dims: [5.52, 2.95, 2.50],
    armor: {
      hull: { front: 50, frontSlope: 9, lower: 50, lowerSlope: 21, side: 30, sideSlope: 0, sideLow: 30, rear: 50, rearSlope: 10, top: 18, bottom: 16 },
      turret: { front: 57, frontSlope: 15, mantlet: 50, side: 30, sideSlope: 25, rear: 30, rearSlope: 12, top: 10 },
    },
    gun: { name: '5 cm KwK 39 L/60', cal: 50, reload: 3.0, disp: 0.40, aim: 1.7, rack: 0.08,
      ammo: [A('pzgr39_50', 'Pzgr. 39', 'APCBC', 835, 92, 58, 75, 60), A('pzgr40_50', 'Pzgr. 40', 'APCR', 1180, 149, 55, 70, 10), A('sprgr_50', 'Sprgr. 38', 'HE', 550, 12, 12, 90, 14)] },
    view: 430, camo: 'grau',
  },
  {
    id: 'pz4h', name: 'Pz.Kpfw. IV Ausf. H', short: 'Panzer IV H', nation: 'DE', cls: 'Medium', year: 1943, br: 2, crew: 5,
    mass: 25.0, hp: 300, engine: 'Maybach HL 120 TRM V12', vmax: 38, vrev: 9, hullTurn: 36,
    traverse: 15, elev: [-8, 20], dims: [5.89, 2.88, 2.68],
    armor: {
      hull: { front: 80, frontSlope: 14, lower: 80, lowerSlope: 12, side: 30, sideSlope: 0, sideLow: 30, rear: 20, rearSlope: 10, top: 12, bottom: 10, skirts: 5 },
      turret: { front: 50, frontSlope: 10, mantlet: 50, side: 30, sideSlope: 25, rear: 30, rearSlope: 15, top: 10, skirts: 8 },
    },
    gun: { name: '7.5 cm KwK 40 L/48', cal: 75, reload: 4.6, disp: 0.36, aim: 2.0, rack: 0.10,
      ammo: [A('pzgr39_75', 'Pzgr. 39', 'APCBC', 790, 122, 100, 120, 50), A('pzgr40_75', 'Pzgr. 40', 'APCR', 930, 158, 108, 110, 8), A('sprgr34', 'Sprgr. 34', 'HE', 550, 22, 22, 160, 29)] },
    view: 440, camo: 'stripes',
  },
  {
    id: 'panther', name: 'Pz.Kpfw. V Panther Ausf. G', short: 'Panther G', nation: 'DE', cls: 'Medium', year: 1944, br: 4, crew: 5,
    mass: 44.8, hp: 700, engine: 'Maybach HL 230 P30 V12', vmax: 46, vrev: 10, hullTurn: 34,
    traverse: 19, elev: [-8, 18], dims: [6.87, 3.42, 2.99],
    armor: {
      hull: { front: 80, frontSlope: 55, lower: 60, lowerSlope: 55, side: 50, sideSlope: 30, sideLow: 40, rear: 40, rearSlope: 30, top: 16, bottom: 16, skirts: 5 },
      turret: { front: 110, frontSlope: 11, mantlet: 100, side: 45, sideSlope: 25, rear: 45, rearSlope: 25, top: 16 },
    },
    gun: { name: '7.5 cm KwK 42 L/70', cal: 75, reload: 5.8, disp: 0.32, aim: 2.3, rack: 0.09,
      ammo: [A('pzgr39_42', 'Pzgr. 39/42', 'APCBC', 925, 185, 149, 135, 55), A('pzgr40_42', 'Pzgr. 40/42', 'APCR', 1120, 228, 170, 125, 6), A('sprgr42', 'Sprgr. 42', 'HE', 700, 22, 22, 165, 20)] },
    view: 460, camo: 'ambush',
  },
  {
    id: 'tiger1', name: 'Pz.Kpfw. VI Tiger Ausf. E', short: 'Tiger I', nation: 'DE', cls: 'Heavy', year: 1943, br: 4, crew: 5,
    mass: 57.0, hp: 700, engine: 'Maybach HL 230 P45 V12', vmax: 40, vrev: 8, hullTurn: 26,
    traverse: 10, elev: [-8, 15], dims: [6.32, 3.56, 3.00],
    armor: {
      hull: { front: 100, frontSlope: 9, lower: 100, lowerSlope: 24, side: 80, sideSlope: 0, sideLow: 60, rear: 80, rearSlope: 8, top: 26, bottom: 26 },
      turret: { front: 100, frontSlope: 8, mantlet: 120, side: 80, sideSlope: 0, rear: 80, rearSlope: 0, top: 25 },
    },
    gun: { name: '8.8 cm KwK 36 L/56', cal: 88, reload: 6.8, disp: 0.33, aim: 2.3, rack: 0.08,
      ammo: [A('pzgr39_88', 'Pzgr. 39', 'APCBC', 773, 160, 135, 180, 60), A('pzgr40_88', 'Pzgr. 40', 'APCR', 930, 205, 158, 165, 6), A('sprgr_88', 'Sprgr. L/4.5', 'HE', 820, 29, 29, 220, 26)] },
    view: 470, camo: 'tiger',
  },
  {
    id: 'jagdpanther', name: 'Jagdpanther (Sd.Kfz. 173)', short: 'Jagdpanther', nation: 'DE', cls: 'Tank Destroyer', year: 1944, br: 5, crew: 5,
    mass: 45.5, hp: 700, engine: 'Maybach HL 230 P30 V12', vmax: 46, vrev: 10, hullTurn: 32,
    traverse: 0, gunYaw: 11, elev: [-8, 14], dims: [6.87, 3.42, 2.72], casemate: true,
    armor: {
      hull: { front: 80, frontSlope: 55, lower: 60, lowerSlope: 55, side: 50, sideSlope: 30, sideLow: 40, rear: 40, rearSlope: 35, top: 25, bottom: 16, skirts: 5 },
      turret: { front: 80, frontSlope: 55, mantlet: 120, side: 50, sideSlope: 30, rear: 40, rearSlope: 35, top: 25 },
    },
    gun: { name: '8.8 cm PaK 43/3 L/71', cal: 88, reload: 7.0, disp: 0.28, aim: 2.2, rack: 0.07,
      ammo: [A('pzgr39_43', 'Pzgr. 39/43', 'APCBC', 1000, 240, 205, 200, 40), A('pzgr40_43', 'Pzgr. 40/43', 'APCR', 1130, 280, 220, 185, 4), A('sprgr_43', 'Sprgr. L/4.7', 'HE', 750, 29, 29, 230, 13)] },
    view: 480, camo: 'ambush',
  },
  {
    id: 'tiger2', name: 'Pz.Kpfw. Tiger Ausf. B', short: 'Tiger II', nation: 'DE', cls: 'Heavy', year: 1944, br: 6, crew: 5,
    mass: 68.5, hp: 700, engine: 'Maybach HL 230 P30 V12', vmax: 38, vrev: 8, hullTurn: 24,
    traverse: 15, elev: [-8, 15], dims: [7.38, 3.75, 3.09],
    armor: {
      hull: { front: 150, frontSlope: 50, lower: 100, lowerSlope: 50, side: 80, sideSlope: 25, sideLow: 80, rear: 80, rearSlope: 30, top: 40, bottom: 25 },
      turret: { front: 180, frontSlope: 9, mantlet: 150, side: 80, sideSlope: 21, rear: 80, rearSlope: 21, top: 44 },
    },
    gun: { name: '8.8 cm KwK 43 L/71', cal: 88, reload: 8.0, disp: 0.29, aim: 2.4, rack: 0.10,
      ammo: [A('pzgr39_43t', 'Pzgr. 39/43', 'APCBC', 1000, 240, 205, 200, 60), A('pzgr40_43t', 'Pzgr. 40/43', 'APCR', 1130, 280, 220, 185, 6), A('sprgr_43t', 'Sprgr. L/4.7', 'HE', 750, 29, 29, 230, 20)] },
    view: 470, camo: 'ambush',
  },
  {
    id: 't3485', name: 'T-34-85 (Model 1944)', short: 'T-34-85', nation: 'SU', cls: 'Medium', year: 1944, br: 3, crew: 5,
    mass: 32.0, hp: 500, engine: 'V-2-34 V12 diesel', vmax: 54, vrev: 10, hullTurn: 40,
    traverse: 24, elev: [-5, 22], dims: [6.10, 3.00, 2.72],
    armor: {
      hull: { front: 45, frontSlope: 60, lower: 45, lowerSlope: 53, side: 45, sideSlope: 40, sideLow: 45, rear: 45, rearSlope: 47, top: 20, bottom: 20 },
      turret: { front: 90, frontSlope: 15, mantlet: 90, side: 75, sideSlope: 20, rear: 52, rearSlope: 10, top: 20 },
    },
    gun: { name: '85 mm ZiS-S-53', cal: 85, reload: 6.4, disp: 0.42, aim: 2.3, rack: 0.14,
      ammo: [A('br365', 'BR-365', 'APBC', 792, 138, 110, 165, 36), A('br365p', 'BR-365P', 'APCR', 1050, 190, 120, 150, 5), A('o365', 'O-365K', 'HE', 793, 26, 26, 210, 14)] },
    view: 420, camo: 'su',
  },
  {
    id: 'su100', name: 'SU-100', short: 'SU-100', nation: 'SU', cls: 'Tank Destroyer', year: 1944, br: 5, crew: 4,
    mass: 31.6, hp: 500, engine: 'V-2-34M V12 diesel', vmax: 48, vrev: 10, hullTurn: 36,
    traverse: 0, gunYaw: 8, elev: [-3, 20], dims: [6.10, 3.00, 2.25], casemate: true,
    armor: {
      hull: { front: 75, frontSlope: 50, lower: 45, lowerSlope: 53, side: 45, sideSlope: 20, sideLow: 45, rear: 45, rearSlope: 47, top: 20, bottom: 20 },
      turret: { front: 75, frontSlope: 50, mantlet: 110, side: 45, sideSlope: 20, rear: 45, rearSlope: 10, top: 20 },
    },
    gun: { name: '100 mm D-10S', cal: 100, reload: 8.6, disp: 0.38, aim: 2.4, rack: 0.12,
      ammo: [A('br412', 'BR-412', 'APHE', 895, 190, 155, 230, 24), A('of412', 'OF-412', 'HE', 900, 33, 33, 300, 9)] },
    view: 450, camo: 'su',
  },
  {
    id: 'is2', name: 'IS-2 (Model 1944)', short: 'IS-2', nation: 'SU', cls: 'Heavy', year: 1944, br: 5, crew: 4,
    mass: 46.0, hp: 520, engine: 'V-2-IS V12 diesel', vmax: 37, vrev: 8, hullTurn: 28,
    traverse: 16, elev: [-3, 20], dims: [6.77, 3.07, 2.73],
    armor: {
      hull: { front: 120, frontSlope: 60, lower: 100, lowerSlope: 30, side: 90, sideSlope: 15, sideLow: 90, rear: 60, rearSlope: 49, top: 30, bottom: 20 },
      turret: { front: 100, frontSlope: 20, mantlet: 110, side: 90, sideSlope: 20, rear: 90, rearSlope: 30, top: 30 },
    },
    gun: { name: '122 mm D-25T', cal: 122, reload: 13.5, disp: 0.46, aim: 2.9, rack: 0.10,
      ammo: [A('br471', 'BR-471B', 'APBC', 795, 175, 150, 330, 18), A('of471', 'OF-471', 'HE', 800, 60, 60, 420, 10)] },
    view: 430, camo: 'su',
  },
  {
    id: 'm4a3e8', name: 'M4A3E8 Sherman (76) HVSS', short: 'Sherman Easy 8', nation: 'US', cls: 'Medium', year: 1944, br: 3, crew: 5,
    mass: 33.7, hp: 500, engine: 'Ford GAA V8', vmax: 48, vrev: 12, hullTurn: 40,
    traverse: 24, elev: [-10, 25], dims: [6.27, 2.99, 2.97], stab: true,
    armor: {
      hull: { front: 63, frontSlope: 47, lower: 108, lowerSlope: 35, side: 38, sideSlope: 0, sideLow: 38, rear: 38, rearSlope: 10, top: 19, bottom: 13 },
      turret: { front: 63, frontSlope: 30, mantlet: 89, side: 63, sideSlope: 5, rear: 63, rearSlope: 0, top: 25 },
    },
    gun: { name: '76 mm M1A2', cal: 76, reload: 4.8, disp: 0.37, aim: 2.0, rack: 0.05,
      ammo: [A('m62', 'M62 APC', 'APCBC', 792, 125, 100, 120, 50), A('m93', 'M93 HVAP', 'APCR', 1036, 200, 150, 110, 6), A('m42', 'M42A1 HE', 'HE', 820, 20, 20, 160, 15)] },
    view: 450, camo: 'us',
  },
  {
    id: 'firefly', name: 'Sherman VC Firefly', short: 'Firefly', nation: 'UK', cls: 'Medium', year: 1944, br: 4, crew: 4,
    mass: 34.8, hp: 425, engine: 'Chrysler A57 Multibank', vmax: 40, vrev: 10, hullTurn: 38,
    traverse: 24, elev: [-5, 20], dims: [6.35, 2.67, 2.74],
    armor: {
      hull: { front: 51, frontSlope: 56, lower: 108, lowerSlope: 35, side: 38, sideSlope: 0, sideLow: 38, rear: 38, rearSlope: 10, top: 19, bottom: 13 },
      turret: { front: 76, frontSlope: 30, mantlet: 89, side: 51, sideSlope: 5, rear: 51, rearSlope: 0, top: 25 },
    },
    gun: { name: 'Ordnance QF 17-pdr', cal: 76.2, reload: 6.6, disp: 0.36, aim: 2.2, rack: 0.12,
      ammo: [A('apcbc17', 'APCBC Mk.8', 'APCBC', 884, 171, 140, 140, 55), A('apds17', 'APDS Mk.1', 'APDS', 1204, 230, 190, 125, 6, { dispMul: 1.8 }), A('he17', 'HE Mk.1', 'HE', 880, 16, 16, 130, 16)] },
    view: 440, camo: 'uk',
  },
];
// Combat value used by Frontline matchmaking: both teams are filled to the same total value,
// so a side fielding big cats gets fewer of them and the other side gets more tanks.
// Calibrated with tools/sim.mjs (AI-vs-AI matches).
PZ.COST = { pz3j: 3, pz4h: 4, t3485: 4.5, m4a3e8: 4.5, firefly: 5.5, su100: 6, is2: 6.5, panther: 7, tiger1: 8.5, jagdpanther: 9.5, tiger2: 12 };
PZ.TANK = {};
for (const t of PZ.TANKS) {
  PZ.TANK[t.id] = t;
  t.cost = PZ.COST[t.id] || 5;
  t.hpMax = Math.round(200 + t.mass * 10);
  t.p2w = t.hp / t.mass;
  t.side = PZ.NATIONS[t.nation].side;
}

// Difficulty: player gunnery help + enemy crew skill.
//  disp/aim/reload: multipliers on the player's dispersion, aim time, reload
//  magnet: aim-assist snap radius (px, scaled for gunner sight); lead: auto-lead moving targets
//  incoming: damage the player takes; ai*: enemy crew skill
PZ.DIFF = {
  recruit: {
    label: 'Recruit', desc: 'Strong aim assist and auto-lead. Tighter gun, faster aim. Enemy crews are slow and inaccurate.',
    disp: 0.45, aim: 0.45, reload: 0.85, magnet: 110, lead: true, incoming: 0.55,
    aiErr: 3.2, aiReact: 2.8, aiWeak: 0, aiAngle: 0, aiFireTol: 2.6, aiReload: 1.35, aiPlayerBias: -0.5, aiAllyErr: 1.4,
  },
  regular: {
    label: 'Regular', desc: 'Light aim assist and auto-lead. Enemy crews are competent but miss at range.',
    disp: 0.7, aim: 0.7, reload: 1, magnet: 55, lead: true, incoming: 0.8,
    aiErr: 1.9, aiReact: 1.7, aiWeak: 0.35, aiAngle: 0.5, aiFireTol: 1.9, aiReload: 1.12, aiPlayerBias: 0, aiAllyErr: 1.25,
  },
  veteran: {
    label: 'Veteran', desc: 'No snap or auto-lead (target lock still works). Enemy crews angle armour and aim for weak spots.',
    disp: 1, aim: 1, reload: 1, magnet: 0, lead: false, incoming: 1,
    aiErr: 0.75, aiReact: 0.8, aiWeak: 0.85, aiAngle: 1, aiFireTol: 1.3, aiReload: 1, aiPlayerBias: 0.4, aiAllyErr: 0.75,
  },
};

PZ.penAt = function (ammo, dist) {
  const t = (dist - 100) / 900;
  let p = ammo.p100 + (ammo.p1000 - ammo.p100) * t;
  if (ammo.type === 'HE') return ammo.p100;
  return Math.max(p, ammo.p1000 * 0.55, 5);
};

PZ.AMMO_COLORS = { APCBC: '#e9e2c8', APBC: '#e9e2c8', APHE: '#e9e2c8', APCR: '#8fd0ff', APDS: '#8fd0ff', HE: '#ffb347' };
PZ.AMMO_DESC = {
  APCBC: 'Armour-piercing, capped, ballistic cap', APBC: 'Armour-piercing, ballistic cap', APHE: 'Armour-piercing high-explosive',
  APCR: 'Tungsten core — high pen, loses pen fast with range', APDS: 'Discarding sabot — high pen, poorer accuracy', HE: 'High explosive — splash damage, shatters on thick armour',
};
