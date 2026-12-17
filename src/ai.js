// ===== ai.js — tank crews =====
'use strict';
(function () {
  const D = PZ.DEG;
  const SKILL = {
    recruit: { aimErr: 2.2, react: 2.2, weak: 0.0, angle: 0.0, fireTol: 2.2 },
    regular: { aimErr: 1.25, react: 1.3, weak: 0.45, angle: 0.6, fireTol: 1.6 },
    veteran: { aimErr: 0.7, react: 0.7, weak: 0.85, angle: 1.0, fireTol: 1.25 },
  };
  PZ.AI = class AI {
    constructor(tank, game) {
      this.t = tank; this.g = game;
      const df = PZ.DIFF[game.opts.difficulty] || PZ.DIFF.regular;
      this.df = df;
      // enemy crews follow the difficulty; your team-mates stay steady so they pull their weight
      this.sk = tank.team === game.playerTeam
        ? { aimErr: df.aiAllyErr, react: 1.2, weak: 0.5, angle: 0.7, fireTol: 1.6, playerBias: 0 }
        : { aimErr: df.aiErr, react: df.aiReact, weak: df.aiWeak, angle: df.aiAngle, fireTol: df.aiFireTol, playerBias: df.aiPlayerBias };
      this.think = Math.random() * 0.3;
      this.dest = null; this.destPoint = null;
      this.target = null; this.aimOff = new THREE.Vector3(); this.aimT = 0; this.seenT = 0;
      this.stuckT = 0; this.unstickT = 0; this.unstickSteer = 1;
      this.mode = 'advance';
      const s = tank.spec;
      this.engageRange = s.cls === 'Tank Destroyer' ? 750 : s.cls === 'Heavy' ? 600 : 450;
      this.holdChance = s.cls === 'Tank Destroyer' ? 0.85 : s.cls === 'Heavy' ? 0.6 : 0.35;
      this.angleDeg = s.armor.hull.frontSlope < 30 ? 30 : 12;
      if (s.casemate) this.angleDeg = 0;
      this.weakPart = null;
      this.passive = false;
    }
    update(dt) {
      const t = this.t; if (!t.alive) return;
      if (this.passive) { t.ctrl.throttle = 0; t.ctrl.steer = 0; return; }
      this.think -= dt;
      if (this.think <= 0) { this.think = 0.3 + Math.random() * 0.15; this.decide(); }
      const canFix = t.team === this.g.playerTeam || this.df !== PZ.DIFF.recruit;
      if (canFix && t.hp < t.spec.hpMax * 0.45 && t.repairKit > 0 && t.repairCD <= 0 && this.g.time - t.lastHitT > 6) t.useRepair();
      else if (canFix && (t.modules.trackL <= 0 || t.modules.trackR <= 0) && t.repairKit > 1 && t.repairCD <= 0) t.useRepair();
      this.drive(dt);
      this.gunnery(dt);
    }
    // ---------------------------------------------------------------- decisions
    decide() {
      const t = this.t, g = this.g;
      // pick a target among enemies spotted by our team
      let best = null, bestScore = -1e9;
      for (const e of g.tanks) {
        if (!e.alive || e.team === t.team || g.spottedFor(t.team, e) <= 0) continue;
        const d = e.pos.distanceTo(t.pos);
        if (d > 1100) continue;
        let score = -d * 0.01;
        if (e === this.target) score += 3; // keep target
        if (e.hp < e.spec.hpMax * 0.4) score += 1.5;
        if (e.isPlayer) score += this.sk.playerBias;
        const pen = PZ.penAt(t.ammo[0].def, d);
        const front = Math.min(e.spec.armor.hull.front / Math.cos(Math.min(e.spec.armor.hull.frontSlope, 70) * D), e.spec.armor.turret.front);
        if (pen > front) score += 1.2;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      if (best !== this.target) { this.target = best; this.aimT = 0; this.pickAim(); this.seenT = 0; }
      else if (best && Math.random() < 0.12) this.pickAim(); // re-assess as the target turns
      // objective
      if (g.mode === 'frontline') {
        const pts = g.world.points;
        const mine = this.destPoint;
        const need = pts.filter(p => p.owner !== t.team || p.contested || (p.prog * (t.team === 0 ? 1 : -1)) < 100);
        if (!mine || !need.includes(mine) || Math.random() < 0.01) {
          const list = need.length ? need : pts;
          let bp = null, bs = 1e9;
          const pref = pts[(t.id || 0) % pts.length];
          for (const p of list) { const s = Math.hypot(p.x - t.pos.x, p.z - t.pos.z) * (0.7 + Math.random() * 0.6) - (p.contested ? 150 : 0) - (p === pref ? 350 : 0); if (s < bs) { bs = s; bp = p; } }
          if (bp !== this.destPoint) { this.destPoint = bp; const a = Math.random() * 6.28, r = Math.random() * 30; this.dest = new THREE.Vector3(bp.x + Math.cos(a) * r, 0, bp.z + Math.sin(a) * r); }
        }
      } else if (g.mode === 'survival') {
        const p = g.player;
        if (p && p.alive) this.dest = p.pos.clone().add(new THREE.Vector3(Math.sin(this.t.id * 1.7) * 60, 0, Math.cos(this.t.id * 1.7) * 60));
      }
      // engage behaviour
      if (this.target) {
        const d = this.target.pos.distanceTo(t.pos);
        const visible = g.world.los(t.pos.clone().setY(t.pos.y + 2.4), this.target.pos.clone().setY(this.target.pos.y + 1.6));
        this.visible = visible;
        if (visible && d < this.engageRange) {
          if (this.mode !== 'engage') { this.mode = 'engage'; this.hold = Math.random() < this.holdChance || d < 200; }
        } else this.mode = 'advance';
      } else this.mode = 'advance';
      // ammo choice
      if (this.target) {
        const d = this.target.pos.distanceTo(t.pos);
        const armour = this.target.spec.armor.hull.side * 1.3;
        let pick = 0;
        const apPen = PZ.penAt(t.ammo[0].def, d);
        const alt = t.ammo.findIndex(a => (a.def.type === 'APCR' || a.def.type === 'APDS') && a.count > 0);
        if (alt >= 0 && apPen < this.target.spec.armor.hull.front * 1.1 && PZ.penAt(t.ammo[alt].def, d) > apPen * 1.1) pick = alt;
        if (t.ammo[pick].count <= 0) pick = t.ammo.findIndex(a => a.count > 0);
        if (pick >= 0 && pick !== t.sel && t.reload <= 0.01 === false) t.switchAmmo(pick);
      }
    }
    pickAim() {
      // choose aim point on target (local, in target body space). Veterans look for weak spots.
      const cands = [
        { p: new THREE.Vector3(0, 1.3, 0), w: 1 },
        { p: new THREE.Vector3(0, 0.0, 0), turret: true, w: 1 },
        { p: new THREE.Vector3(0, 0.75, 0), w: 0.8 },
      ];
      if (this.target) {
        const T = this.target.model.T;
        cands.push({ p: new THREE.Vector3(0, T.deckY - 0.12, 0) }); // turret ring / upper hull
        for (const s of [-1, 1]) cands.push({ p: new THREE.Vector3(s * T.width * 0.3, 0.95, -T.length * 0.22) }); // side & engine bay when angled
      }
      this.aimLocal = cands[0];
      if (!this.target) return;
      // any crew that can't punch the front looks for a weak spot; skilled crews always do
      const tg = this.target, TH = tg.spec.armor.hull;
      const front = Math.min(TH.front / Math.cos(Math.min(TH.frontSlope, 70) * D), tg.spec.armor.turret.front);
      const hard = PZ.penAt(this.t.ammo[0].def, tg.pos.distanceTo(this.t.pos)) < front * 1.05;
      if (Math.random() > (hard ? Math.max(this.sk.weak, 0.8) : this.sk.weak)) { this.aimLocal = Math.random() < 0.5 ? cands[0] : cands[1]; return; }
      // evaluate effective armour for each candidate from our position
      let best = null, bestEff = 1e9;
      const t = this.t, e = this.target;
      for (const c of cands) {
        const wp = this.worldAim(c, e);
        const from = t.muzzlePos(new THREE.Vector3());
        const dir = wp.clone().sub(from).normalize();
        const hit = PZ.hitTank(e, from, wp.clone().addScaledVector(dir, 4));
        if (!hit) continue;
        const r = PZ.evalPen(t.loadedAmmo, t.spec.gun.cal, from.distanceTo(wp), e, hit, dir);
        const eff = r.ricochet ? 9999 : r.eff;
        if (eff < bestEff) { bestEff = eff; best = c; }
      }
      if (best) this.aimLocal = best;
    }
    worldAim(c, e) {
      if (c.turret) { const p = e.model.turret.getWorldPosition(new THREE.Vector3()); p.y += e.model.T.turretTop * 0.45; return p; }
      return e.model.body.localToWorld(c.p.clone());
    }
    // ---------------------------------------------------------------- driving
    drive(dt) {
      const t = this.t, g = this.g, W = g.world;
      const c = t.ctrl;
      if (this.unstickT > 0) { this.unstickT -= dt; c.throttle = -0.8; c.steer = this.unstickSteer; return; }
      let goal = this.dest;
      // city: follow the street grid (A*) until close to the goal
      if (goal && W.nav && Math.hypot(goal.x - t.pos.x, goal.z - t.pos.z) > 90) {
        this.pathT = (this.pathT || 0) - dt;
        if (!this.path || this.pathFor !== goal || this.pathT <= 0) { this.path = W.navPath(t.pos.x, t.pos.z, goal.x, goal.z); this.pathFor = goal; this.pathT = 10; }
        while (this.path && this.path.length > 1 && Math.hypot(this.path[0].x - t.pos.x, this.path[0].z - t.pos.z) < 22) this.path.shift();
        if (this.path && this.path.length) goal = this.path[0];
      }
      let wantMove = true;
      if (this.mode === 'engage' && this.hold) wantMove = false;
      if (g.mode === 'frontline' && this.destPoint && Math.hypot(this.destPoint.x - t.pos.x, this.destPoint.z - t.pos.z) < 28 && !this.target) wantMove = false;
      if (!goal) wantMove = false;
      if (!wantMove) {
        c.throttle = 0;
        // angle the hull toward the threat
        if (this.target && this.mode === 'engage') {
          const bearing = Math.atan2(this.target.pos.x - t.pos.x, this.target.pos.z - t.pos.z);
          let want = bearing;
          if (this.sk.angle > 0 && !t.spec.casemate) {
            const a = this.angleDeg * D * this.sk.angle;
            const o1 = PZ.wrapAngle(bearing + a - t.yaw), o2 = PZ.wrapAngle(bearing - a - t.yaw);
            want = Math.abs(o1) < Math.abs(o2) ? bearing + a : bearing - a;
          }
          const diff = PZ.wrapAngle(want - t.yaw);
          // casemates must point the hull; others only correct big errors
          const tol = t.spec.casemate ? (t.spec.gunYaw * 0.6) * D : 8 * D;
          c.steer = Math.abs(diff) > tol ? PZ.clamp(diff * 2, -1, 1) : 0;
        } else c.steer = 0;
        this.stuckT = 0;
        return;
      }
      // steering toward goal with obstacle probing
      const desired = Math.atan2(goal.x - t.pos.x, goal.z - t.pos.z);
      let bestH = desired, bestCost = 1e9;
      for (let k = -6; k <= 6; k++) {
        const h = desired + k * 15 * D;
        let cost = Math.abs(k) * 0.22 + Math.abs(PZ.wrapAngle(h - t.yaw)) * 0.15;
        for (const dist of [7, 14, 24]) {
          const px = t.pos.x + Math.sin(h) * dist, pz = t.pos.z + Math.cos(h) * dist;
          if (W.collideBuildings(px, pz, t.halfW + 1)) cost += 6 / (dist / 7);
          const s = 1 - W.normalAt(px, pz).y;
          if (s > 0.12) cost += (s - 0.12) * 40;
          if (Math.abs(px) > W.PLAY - 20 || Math.abs(pz) > W.PLAY - 20) cost += 5;
          for (const o of g.tanks) if (o !== t && Math.hypot(o.pos.x - px, o.pos.z - pz) < 7) cost += o.alive ? 2 : 4;
          if (t.spec.mass < 40) cost += W.foliageAtFast(px, pz) * 0.25;
          if (dist === 14 && W.roadDist(px, pz) < 4) cost -= 0.35; // crews like roads
        }
        if (cost < bestCost) { bestCost = cost; bestH = h; }
      }
      const diff = PZ.wrapAngle(bestH - t.yaw);
      c.steer = PZ.clamp(diff * 1.6, -1, 1);
      const dist = Math.hypot(goal.x - t.pos.x, goal.z - t.pos.z);
      c.throttle = Math.abs(diff) > 1.2 ? 0.15 : PZ.clamp(dist / 25, 0.3, 1) * (this.mode === 'engage' ? 0.6 : 1);
      // stuck detection
      if (c.throttle > 0.4 && Math.abs(t.speed) < 0.6 && t.canMove()) { this.stuckT += dt; if (this.stuckT > 2.5) { this.unstickT = 1.8; this.unstickSteer = Math.random() < 0.5 ? -1 : 1; this.stuckT = 0; } }
      else this.stuckT = Math.max(0, this.stuckT - dt);
    }
    // ---------------------------------------------------------------- gunnery
    gunnery(dt) {
      const t = this.t, e = this.target, g = this.g;
      t.ctrl.fire = false;
      if (!e || !e.alive || g.spottedFor(t.team, e) <= 0) { t.ctrl.aim = null; return; }
      this.aimT += dt; this.seenT += dt;
      const from = t.muzzlePos(new THREE.Vector3());
      const wp = this.worldAim(this.aimLocal || { p: new THREE.Vector3(0, 1.3, 0) }, e);
      const d = from.distanceTo(wp);
      const flight = d / t.loadedAmmo.v;
      wp.addScaledVector(e.vel, flight * (0.6 + 0.4 * Math.min(1, this.aimT / 2)));
      // aim error decays as the crew settles on the target
      if (this.aimT < 0.05 || Math.random() < dt * 0.4) {
        const err = this.sk.aimErr * (0.6 + d / 400) * (e.speed > 2 ? 1.5 : 1);
        this.aimOff.set(PZ.gauss() * err, PZ.gauss() * err * 0.5, PZ.gauss() * err);
      }
      const settle = Math.exp(-this.aimT / 3.5);
      wp.addScaledVector(this.aimOff, 0.25 + 0.75 * settle);
      t.ctrl.aim = wp;
      if (this.seenT < this.sk.react || t.reload > 0) return;
      if (!g.mode || !g.enemyFire) return;
      // alignment check
      const gd = t.gunDirection(new THREE.Vector3());
      const elev = PZ.Tank.elevationFor(t.model.gun.getWorldPosition(new THREE.Vector3()), wp, t.loadedAmmo.v);
      const dx = wp.x - from.x, dz = wp.z - from.z, hd = Math.hypot(dx, dz) || 1;
      const want = new THREE.Vector3(dx / hd * Math.cos(elev), Math.sin(elev), dz / hd * Math.cos(elev));
      const err = Math.acos(PZ.clamp(gd.dot(want), -1, 1));
      const settled = t.disp < t.dispBaseNow * this.sk.fireTol || this.aimT > t.spec.gun.aim * 3;
      if (err > Math.max(0.6 * D, t.disp * 1.2) || !settled) return;
      // line of fire: terrain/buildings and friendlies
      if (!g.world.los(from, e.pos.clone().setY(e.pos.y + 1.5))) { this.visible = false; return; }
      for (const o of g.tanks) {
        if (o === t || o === e || !o.alive || o.team !== t.team) continue;
        const toO = o.pos.clone().sub(from); const along = toO.dot(want);
        if (along > 0 && along < d && toO.addScaledVector(want, -along).length() < 4) return;
      }
      t.ctrl.fire = true;
    }
  };
})();
