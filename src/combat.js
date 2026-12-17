// ===== combat.js — shells, armour model, penetration =====
'use strict';
(function () {
  const GRAV = 9.81;
  PZ.GRAV = GRAV;
  const tmpM = new THREE.Matrix4(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();

  // armour lookup: returns {t, extra, label}
  PZ.armorOf = function (spec, part, tag, local) {
    const H = spec.armor.hull, T = spec.armor.turret;
    if (part === 'mantlet') return { t: T.mantlet, extra: 0, label: 'Gun mantlet' };
    if (part === 'turret') {
      if (tag === 'front') return { t: T.front, extra: 0, label: spec.casemate ? 'Casemate front' : 'Turret front' };
      if (tag === 'side') return { t: T.side, extra: T.skirts ? 12 : 0, label: spec.casemate ? 'Casemate side' : 'Turret side', spaced: !!T.skirts };
      if (tag === 'rear') return { t: T.rear, extra: 0, label: spec.casemate ? 'Casemate rear' : 'Turret rear' };
      return { t: T.top, extra: 0, label: 'Roof' };
    }
    if (part === 'hullUpper') {
      if (tag === 'front') return { t: H.front, extra: 0, label: 'Upper glacis' };
      if (tag === 'side') return { t: H.side, extra: H.skirts ? 10 : 0, label: 'Upper side', spaced: !!H.skirts };
      if (tag === 'rear') return { t: H.rear, extra: 0, label: 'Rear' };
      if (tag === 'bottom') return { t: H.bottom + 10, extra: 0, label: 'Sponson floor' };
      return { t: H.top, extra: 0, label: 'Hull roof' };
    }
    // hullLower
    if (tag === 'lower') return { t: H.lower, extra: 0, label: 'Lower front plate' };
    if (tag === 'side') return { t: H.sideLow, extra: 25 + (H.skirts ? 10 : 0), label: 'Lower side / tracks', track: true, spaced: !!H.skirts };
    if (tag === 'rear') return { t: H.rear, extra: 0, label: 'Lower rear' };
    if (tag === 'bottom') return { t: H.bottom, extra: 0, label: 'Belly' };
    return { t: H.top, extra: 0, label: 'Fender' };
  };

  // Intersect a world segment with a tank's armour volumes. Returns nearest hit or null.
  PZ.hitTank = function (tank, p0, p1) {
    const m = tank.model;
    let best = null;
    for (const part of m.T.hit) {
      const grp = part.group === 'body' ? m.body : part.group === 'turret' ? m.turret : m.gun;
      tmpM.copy(grp.matrixWorld).invert();
      tmpA.copy(p0).applyMatrix4(tmpM); tmpB.copy(p1).applyMatrix4(tmpM);
      const r = PZ.segConvex(tmpA, tmpB, part.planes);
      if (r && (!best || r.t < best.t)) {
        best = { t: r.t, part: part.name, tag: r.plane.tag, nLocal: r.plane.n.clone(), grp, low: part.low, pLocal: tmpA.clone().lerp(tmpB, r.t) };
      }
    }
    if (!best) return null;
    // plate normal in world. Lower front plate uses the real lower-plate slope.
    let nL = best.nLocal;
    if (best.part === 'hullLower' && best.tag === 'lower') {
      const s = tank.spec.armor.hull.lowerSlope * PZ.DEG;
      nL = new THREE.Vector3(0, -Math.sin(s), Math.cos(s));
    }
    if (best.part === 'mantlet') {
      // curved mantlets: blend toward the incoming direction (effective obliquity varies)
      nL = new THREE.Vector3(0, 0, 1);
    }
    const nW = nL.clone().transformDirection(best.grp.matrixWorld);
    best.normal = nW;
    best.point = p0.clone().lerp(p1, best.t);
    return best;
  };

  // Evaluate a hit (also used for the aim-assist penetration indicator). dir: unit vector of shell travel.
  PZ.evalPen = function (shooterAmmo, cal, dist, target, hit, dir, penMul = 1) {
    const arm = PZ.armorOf(target.spec, hit.part, hit.tag, hit.pLocal);
    const cosI = PZ.clamp(-dir.dot(hit.normal), 0.0001, 1);
    let ang = Math.acos(cosI) / PZ.DEG;
    const type = shooterAmmo.type;
    let res;
    if (type === 'HE') {
      const eff = arm.t / Math.max(0.2, cosI);
      const pen = shooterAmmo.p100;
      res = { type, ang, eff, pen, arm, ricochet: false, pens: pen >= eff * (arm.spaced ? 1.6 : 1) };
      return res;
    }
    const norm = type === 'APCR' ? 2 : type === 'APDS' ? 3 : type === 'APCBC' ? 5 : 4;
    const rico = type === 'APCR' ? 66 : 70;
    const overmatch = cal > arm.t * 3;
    const angN = Math.max(0, ang - norm);
    const eff = arm.t / Math.cos(angN * PZ.DEG) + arm.extra;
    const pen = PZ.penAt(shooterAmmo, dist) * penMul;
    const ricochet = !overmatch && ang > rico;
    return { type, ang, eff, pen, arm, ricochet, pens: !ricochet && pen >= eff };
  };

  PZ.Combat = class Combat {
    constructor(game) { this.game = game; this.shells = []; }
    fire(tank, origin, dir, ammo) {
      const s = { pos: origin.clone(), vel: dir.clone().multiplyScalar(ammo.v), owner: tank, ammo, cal: tank.spec.gun.cal, team: tank.team, dist: 0, life: 6, penMul: 1, ignore: null, ignoreT: 0, bounces: 0, lastB: null };
      s.tracer = this.game.fx.tracer(s.pos, s.vel, tank.team === this.game.playerTeam ? 0 : 1);
      this.shells.push(s);
      return s;
    }
    update(dt) {
      const G = this.game, W = G.world;
      const p1 = new THREE.Vector3();
      for (let i = this.shells.length - 1; i >= 0; i--) {
        const s = this.shells[i];
        s.life -= dt; s.ignoreT -= dt;
        let remaining = dt, done = false;
        while (remaining > 0 && !done) {
          const h = Math.min(remaining, 1 / 120);
          remaining -= h;
          s.vel.y -= GRAV * h;
          p1.copy(s.pos).addScaledVector(s.vel, h);
          const segLen = s.pos.distanceTo(p1);
          // nearest of: tank, building, terrain
          let best = null;
          for (const t of G.tanks) {
            if (t === s.ignore && s.ignoreT > 0) continue;
            if (t === s.owner && s.dist < 8) continue;
            const R = t.model.T.radius + 1;
            const c = t.root.position;
            // quick reject: distance from tank centre to segment
            const dx = p1.x - s.pos.x, dy = p1.y - s.pos.y, dz = p1.z - s.pos.z;
            const l2 = dx * dx + dy * dy + dz * dz;
            let u = l2 > 0 ? ((c.x - s.pos.x) * dx + (c.y + 1.5 - s.pos.y) * dy + (c.z - s.pos.z) * dz) / l2 : 0;
            u = PZ.clamp(u, 0, 1);
            const qx = s.pos.x + dx * u - c.x, qy = s.pos.y + dy * u - c.y - 1.5, qz = s.pos.z + dz * u - c.z;
            if (qx * qx + qy * qy + qz * qz > R * R) continue;
            const hit = PZ.hitTank(t, s.pos, p1);
            if (hit && (!best || hit.t < best.t)) best = { kind: 'tank', t: hit.t, tank: t, hit };
          }
          const bh = W.segBuildings(s.pos, p1);
          if (bh && bh.b !== s.lastB && (!best || bh.t < best.t)) best = { kind: 'bld', t: bh.t, b: bh.b };
          const yEnd = W.heightAt(p1.x, p1.z);
          if (p1.y < yEnd) {
            // refine
            let lo = 0, hi = 1;
            for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; const x = s.pos.x + (p1.x - s.pos.x) * m, y = s.pos.y + (p1.y - s.pos.y) * m, z = s.pos.z + (p1.z - s.pos.z) * m; if (y < W.heightAt(x, z)) hi = m; else lo = m; }
            if (!best || hi < best.t) best = { kind: 'ground', t: hi };
          }
          if (best) {
            const hp = s.pos.clone().lerp(p1, best.t);
            s.dist += segLen * best.t;
            done = this.impact(s, best, hp);
            if (!done) { s.pos.copy(hp).addScaledVector(s.vel.clone().normalize(), 0.05); }
          } else { s.dist += segLen; s.pos.copy(p1); }
        }
        if (!done && (s.life <= 0 || s.pos.y < -50)) done = true;
        if (done) { G.fx.removeTracer(s.tracer); this.shells.splice(i, 1); }
        else G.fx.updateTracer(s.tracer, s.pos, s.vel, dt);
      }
    }
    // returns true if the shell is consumed
    impact(s, best, p) {
      const G = this.game, fx = G.fx, au = G.audio;
      const dir = s.vel.clone().normalize();
      const he = s.ammo.type === 'HE';
      if (best.kind === 'ground') {
        fx.groundHit(p, s.cal, he);
        if (he) au.boom(p, s.cal / 120); else au.thud(p, s.cal / 75);
        if (he) this.splash(p, s);
        // AP shallow-angle ground ricochet
        if (!he && dir.y > -0.12 && Math.random() < 0.5 && s.bounces < 1) {
          const n = G.world.normalAt(p.x, p.z);
          s.vel.reflect(n).multiplyScalar(0.45); s.vel.y = Math.abs(s.vel.y) * 0.5 + 2; s.penMul *= 0.4; s.bounces++;
          return false;
        }
        return true;
      }
      if (best.kind === 'bld') {
        const b = best.b;
        if (he) {
          fx.groundHit(p, s.cal, true); au.boom(p, s.cal / 100);
          G.world.damageBuilding(b, s.ammo.dmg * 1.4, fx);
          if (!b.alive) au.crash(p);
          this.splash(p, s);
          return true;
        }
        fx.groundHit(p, s.cal * 0.7, false);
        G.world.damageBuilding(b, s.ammo.dmg * 0.4, fx);
        if (!b.alive) au.crash(p);
        if (!b.destructible && !b.pierce) { au.thud(p, 1); return true; }
        // AP punches through houses, losing penetration
        s.penMul *= 0.75; s.lastB = b;
        const v = s.vel.length(); s.vel.multiplyScalar(0.92);
        s.vel.x += (Math.random() - 0.5) * v * 0.01; s.vel.y += (Math.random() - 0.5) * v * 0.01;
        return false;
      }
      // tank
      const t = best.tank, hit = best.hit;
      if (!t.alive) { // burnt-out hull: just steel scenery
        fx.armorHit(p, hit.normal, 'nopen', s.cal); au.impact(p, 'nopen', s.cal, false); fx.attachHole(hit.grp, hit.pLocal, hit.nLocal, 'bounce', s.cal);
        if (s.ammo.type === 'HE') { fx.explosionCore(p, s.cal / 110); this.splash(p, s); }
        return true;
      }
      const r = PZ.evalPen(s.ammo, s.cal, s.dist, t, hit, dir, s.penMul);
      const friendly = t.team === s.team && t !== s.owner;
      const local = hit.pLocal, nLocal = hit.nLocal;
      let result;
      if (r.type === 'HE') {
        fx.armorHit(p, hit.normal, 'he', s.cal); fx.explosionCore(p, s.cal / 110);
        au.impact(p, 'he', s.cal, t.isPlayer);
        let dmg;
        if (r.pens) dmg = s.ammo.dmg * PZ.lerp(0.9, 1.1, Math.random());
        else dmg = Math.max(0, s.ammo.dmg * 0.5 - r.arm.t * 1.0) * (r.arm.spaced ? 0.4 : 1) * PZ.lerp(0.8, 1.2, Math.random());
        result = { kind: r.pens ? 'hepen' : 'he', dmg, r, part: hit.part, tag: hit.tag };
        if (!friendly) t.takeHit(s.owner, result, hit, s);
        fx.attachHole(hit.grp, local, nLocal, r.pens ? 'pen' : 'bounce', s.cal);
        this.splash(p, s, t);
        G.onHit(s.owner, t, result, p);
        return true;
      }
      if (r.ricochet) {
        fx.armorHit(p, hit.normal, 'ricochet', s.cal);
        au.impact(p, 'ricochet', s.cal, t.isPlayer);
        fx.attachHole(hit.grp, local, nLocal, 'bounce', s.cal);
        result = { kind: 'ricochet', dmg: 0, r, part: hit.part, tag: hit.tag };
        G.onHit(s.owner, t, result, p);
        if (!friendly) t.takeHit(s.owner, result, hit, s);
        s.vel.reflect(hit.normal).multiplyScalar(0.6);
        s.penMul *= 0.5; s.ignore = t; s.ignoreT = 0.06; s.bounces++;
        return s.bounces > 2;
      }
      if (r.pens) {
        fx.armorHit(p, hit.normal, 'pen', s.cal);
        au.impact(p, 'pen', s.cal, t.isPlayer);
        fx.attachHole(hit.grp, local, nLocal, 'pen', s.cal);
        let dmg = s.ammo.dmg * PZ.lerp(0.85, 1.15, Math.random());
        if (s.ammo.type === 'APHE') dmg *= 1.15;
        // shells that barely penetrate do less
        dmg *= PZ.clamp(0.7 + (r.pen - r.eff) / r.eff, 0.7, 1.0);
        result = { kind: 'pen', dmg, r, part: hit.part, tag: hit.tag };
      } else {
        fx.armorHit(p, hit.normal, 'nopen', s.cal);
        au.impact(p, 'nopen', s.cal, t.isPlayer);
        fx.attachHole(hit.grp, local, nLocal, 'bounce', s.cal);
        result = { kind: 'nopen', dmg: 0, r, part: hit.part, tag: hit.tag };
      }
      if (!friendly) t.takeHit(s.owner, result, hit, s);
      G.onHit(s.owner, t, result, p);
      return true;
    }
    splash(p, s, direct) {
      const R = s.cal * 0.055;
      for (const t of this.game.tanks) {
        if (!t.alive || t === direct || t.team === s.team) continue;
        const d = t.root.position.distanceTo(p);
        if (d > R + 3) continue;
        const k = 1 - PZ.clamp((d - 2) / (R + 1), 0, 1);
        const dmg = Math.max(0, s.ammo.dmg * 0.35 * k - t.spec.armor.hull.side * 0.6);
        if (dmg > 1) t.takeHit(s.owner, { kind: 'splash', dmg, part: 'hullLower', tag: 'side' }, null, s);
      }
    }
  };
})();
