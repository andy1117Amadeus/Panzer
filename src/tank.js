// ===== tank.js — vehicle entity: drivetrain, suspension, gunnery, damage =====
'use strict';
(function () {
  const D = PZ.DEG, UP = new THREE.Vector3(0, 1, 0);
  const tq = new THREE.Quaternion(), tv = new THREE.Vector3(), tv2 = new THREE.Vector3();

  PZ.Tank = class Tank {
    constructor(game, spec, team, opts = {}) {
      this.game = game; this.spec = spec; this.team = team;
      this.isPlayer = !!opts.isPlayer;
      this.name = opts.name || spec.short;
      this.model = PZ.buildTank(spec, { number: opts.number });
      this.root = this.model.root;
      game.scene.add(this.root);
      const T = this.model.T;
      this.halfL = T.length / 2; this.halfW = T.width / 2;
      this.pos = new THREE.Vector3(opts.x || 0, 0, opts.z || 0);
      this.yaw = opts.yaw || 0;
      this.speed = 0; this.yawRate = 0; this.pitch = 0; this.roll = 0; this.pitchV = 0; this.rollV = 0; this.lift = 0;
      this.turretYaw = 0; this.gunPitch = 0; this.gunYaw = 0; this.turretRate = 0;
      this.vel = new THREE.Vector3();
      this.hp = spec.hpMax; this.alive = true;
      this.modules = { engine: 1, trans: 1, trackL: 1, trackR: 1, gun: 1, ring: 1, ammo: 1 };
      this.trackRepair = [0, 0];
      this.engineRepair = 0;
      this.fireT = 0; this.ext = 1; this.repairKit = 2; this.repairCD = 0; this.healT = 0; this.healRate = 0; this.smokeCharges = 2; this.smokeCD = 0;
      this.ammo = spec.gun.ammo.map(a => ({ def: a, count: a.count }));
      this.sel = 0; this.loaded = 0;
      this.reload = 1.0; this.reloadMax = spec.gun.reload;
      this.dispBase = spec.gun.disp / 100;
      this.disp = this.dispBase * 3;
      this.ctrl = { throttle: 0, steer: 0, aim: null, fire: false, holdTurret: false };
      this.spotted = [0, 0]; this.revealT = 0; this.lastSeenPos = [null, null];
      this.stats = { kills: 0, dmg: 0, shots: 0, hits: 0, pens: 0, blocked: 0, deaths: 0, caps: 0 };
      this.trackDist = [0, 0];
      this.lastAttacker = null; this.lastHitT = 0;
      this.engineLoad = 0; this.rpm = 0;
      this.deadT = 0;
      this.camo = PZ.clamp(0.32 - (T.length * T.width * (T.turretTop + T.deckY)) / 260, 0.06, 0.28);
      this.updateTransform(0, true);
    }
    get cur() { return this.ammo[this.sel]; }
    get loadedAmmo() { return this.ammo[this.loaded].def; }
    switchAmmo(i) {
      if (i < 0 || i >= this.ammo.length || i === this.sel || !this.alive) return false;
      this.sel = i;
      // the round in the breech must be fired or unloaded: restart reload with new type
      if (this.loaded !== i) { this.loaded = i; this.reload = this.reloadTime(); }
      return true;
    }
    reloadTime() { const df = this.game.diff || PZ.DIFF.regular; return this.reloadMax * (this.isPlayer ? df.reload : this.team !== this.game.playerTeam ? df.aiReload : 1) * (this.modules.ammo < 0.5 ? 1.45 : 1) * (this.modules.gun < 0.5 ? 1.2 : 1) * (this.game.mods.fastReload && this.isPlayer ? 0.35 : 1); }
    canMove() { return this.alive && this.modules.trackL > 0 && this.modules.trackR > 0; }

    // -------------------------------------------------------------- update
    update(dt) {
      const sp = this.spec, W = this.game.world;
      if (!this.alive) { this.deadT += dt; this.speed *= Math.exp(-3 * dt); this.updateTransform(dt); return; }
      // ---- timers & modules
      this.repairCD = Math.max(0, this.repairCD - dt);
      if (this.healT > 0) { const h = Math.min(this.healT, dt); this.hp = Math.min(this.spec.hpMax, this.hp + this.healRate * h); this.healT -= dt; }
      this.smokeCD = Math.max(0, this.smokeCD - dt);
      this.revealT = Math.max(0, this.revealT - dt);
      for (let k = 0; k < 2; k++) {
        const key = k ? 'trackR' : 'trackL';
        if (this.modules[key] <= 0) { this.trackRepair[k] -= dt; if (this.trackRepair[k] <= 0) { this.modules[key] = 0.35; if (this.isPlayer) this.game.hud.msg('Track repaired', 'info'); } }
      }
      if (this.modules.engine <= 0) { this.engineRepair -= dt; if (this.engineRepair <= 0) this.modules.engine = 0.35; }
      if (this.fireT > 0) {
        this.fireT -= dt;
        this.damage(this.spec.hpMax * 0.018 * dt, this.lastAttacker, 'fire');
        if (this.fireT <= 0 && this.isPlayer) this.game.hud.msg('Fire burned out', 'info');
      }
      // ---- drivetrain
      const c = this.ctrl;
      const engineMul = this.modules.engine <= 0 ? 0 : this.modules.engine < 0.5 ? 0.55 : 1;
      const transMul = this.modules.trans < 0.5 ? 0.6 : 1;
      const mobile = this.canMove();
      const n = W.normalAt(this.pos.x, this.pos.z, tv);
      const fwd = tv2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const sinSlope = -(n.x * fwd.x + n.z * fwd.z); // >0 when facing uphill
      const onRoad = W.roadDist(this.pos.x, this.pos.z) < 5;
      this.onRoad = onRoad;
      const crr = onRoad ? 0.02 : 0.05;
      const P = sp.hp * 745.7 * 0.85 * engineMul * transMul; // watts at sprocket
      const m = sp.mass * 1000;
      const dir = Math.sign(this.speed) || Math.sign(c.throttle) || 1;
      const climb = Math.max(0, sinSlope * dir);
      let vCap = (c.throttle >= 0 ? sp.vmax : sp.vrev) / 3.6 * (onRoad ? 1 : W.offroad); // roads: full rated speed; open ground slower (snow slowest)
      const vPow = P / (m * 9.81 * (climb + crr));
      vCap = Math.min(vCap, vPow);
      if (!mobile) vCap = 0;
      let target = c.throttle * vCap;
      const accel = PZ.clamp(P / (m * Math.max(Math.abs(this.speed), 2.0)) - 9.81 * crr * 0.6, 0.25, 2.3);
      const brake = 5.5;
      const prevSpeed = this.speed;
      if (Math.abs(c.throttle) > 0.01 && mobile) {
        if (Math.sign(target) !== Math.sign(this.speed) && Math.abs(this.speed) > 0.3) this.speed = PZ.approach(this.speed, 0, brake * dt);
        else if (Math.abs(target) > Math.abs(this.speed)) this.speed = PZ.approach(this.speed, target, accel * dt);
        else this.speed = PZ.approach(this.speed, target, 2.0 * dt);
      } else this.speed = PZ.approach(this.speed, 0, (mobile ? 3.2 : 8) * dt);
      // gravity on slopes when idle
      this.speed -= sinSlope * 9.81 * 0.12 * dt * (Math.abs(c.throttle) < 0.01 ? 1 : 0);
      const longAcc = (this.speed - prevSpeed) / Math.max(dt, 1e-4);
      // steering
      const vmax = sp.vmax / 3.6;
      let turnMax = sp.hullTurn * D * (1 - 0.3 * Math.min(1, Math.abs(this.speed) / vmax)) * Math.min(1, 0.55 + engineMul * 0.45) * transMul;
      if (!mobile) turnMax = 0;
      const tgtYawRate = c.steer * turnMax * (this.speed < -0.5 ? -1 : 1);
      this.yawRate = PZ.approach(this.yawRate, tgtYawRate, turnMax * 4 * dt + 0.001);
      this.yaw += this.yawRate * dt;
      // move
      const prev = this.pos.clone();
      this.pos.x += Math.sin(this.yaw) * this.speed * dt;
      this.pos.z += Math.cos(this.yaw) * this.speed * dt;
      // collisions with buildings: two circles along the hull
      const rad = this.halfW * 0.95;
      for (const off of [this.halfL * 0.55, -this.halfL * 0.55, 0]) {
        const cx = this.pos.x + Math.sin(this.yaw) * off, cz = this.pos.z + Math.cos(this.yaw) * off;
        const col = W.collideBuildings(cx, cz, rad);
        if (col) {
          const b = col.b;
          const impact = Math.abs(this.speed) * sp.mass;
          if (b.destructible && impact > 120) {
            W.damageBuilding(b, impact * 1.2, this.game.fx);
            if (!b.alive) { this.game.audio.crash(new THREE.Vector3(b.x, b.y + 2, b.z)); this.speed *= 0.55; continue; }
          }
          this.pos.x += col.nx * col.pen; this.pos.z += col.nz * col.pen;
          // project velocity
          this.speed *= 0.5;
        }
      }
      // trees
      if (Math.abs(this.speed) > 0.5) {
        const fx = this.pos.x + Math.sin(this.yaw) * this.halfL * 0.8 * Math.sign(this.speed), fz = this.pos.z + Math.cos(this.yaw) * this.halfL * 0.8 * Math.sign(this.speed);
        const fallen = W.crushTrees(fx, fz, this.halfW * 0.9, this.yaw + (this.speed < 0 ? Math.PI : 0) - Math.PI / 2, sp.mass);
        if (fallen.length) { this.speed *= Math.pow(0.82, fallen.length); if (this.isPlayer || Math.random() < 0.3) this.game.audio.crash(this.pos); }
      }
      // map bounds
      const L = W.PLAY;
      if (Math.abs(this.pos.x) > L) { this.pos.x = Math.sign(this.pos.x) * L; this.speed *= 0.5; }
      if (Math.abs(this.pos.z) > L) { this.pos.z = Math.sign(this.pos.z) * L; this.speed *= 0.5; }
      this.vel.copy(this.pos).sub(prev).divideScalar(Math.max(dt, 1e-4));
      // ---- suspension: rest the hull on its track contact points
      this.fitGround(dt, longAcc, false);
      // track & wheel kinematics
      const tx = this.spec.casemate ? this.model.T.M.gear.trackX : this.model.T.M.gear.trackX;
      const vl = this.speed - this.yawRate * tx, vr = this.speed + this.yawRate * tx;
      this.trackDist[0] += vl * dt; this.trackDist[1] += vr * dt;
      // engine audio params
      this.rpm = PZ.lerp(this.rpm, PZ.clamp(Math.abs(this.speed) / vmax * 0.8 + Math.abs(c.throttle) * 0.25 + Math.abs(c.steer) * 0.15, 0, 1), 3 * dt);
      this.engineLoad = PZ.lerp(this.engineLoad, PZ.clamp(Math.abs(c.throttle) + climb * 3, 0, 1), 4 * dt);
      // ---- gunnery
      this.aimGun(dt);
      // dispersion
      const ringMul = this.modules.ring < 0.5 ? 0.5 : 1;
      const am = this.cur.def;
      const df = this.game.diff || PZ.DIFF.regular;
      const base = this.dispBase * (this.modules.gun < 0.5 ? 1.6 : 1) * (am.dispMul || 1) * (this.isPlayer ? df.disp : 1);
      const mv = Math.abs(this.speed) * (sp.stab ? 0.12 : 0.24), tr = Math.abs(this.yawRate / D) * 0.05, tt = Math.abs(this.turretRate / D) * 0.045;
      const tgt = base * Math.sqrt(1 + mv * mv + tr * tr + tt * tt);
      if (this.disp > tgt) this.disp = tgt + (this.disp - tgt) * Math.exp(-dt * 2.3 / (sp.gun.aim * (this.isPlayer ? df.aim : 1)));
      else this.disp = PZ.lerp(this.disp, tgt, 1 - Math.exp(-dt * 10));
      this.dispBaseNow = base;
      // reload
      if (this.reload > 0 && this.ammo[this.loaded].count >= 1) {
        this.reload -= dt;
        if (this.reload <= 0) { this.reload = 0; if (this.isPlayer) this.game.audio.ui('ready'); }
      }
      if (c.fire) { this.fire(); c.fire = false; }
      this.updateTransform(dt);
    }

    // contact points under the tracks, in body space: [x, yLocal, z] (built once per vehicle)
    buildContacts() {
      const T = this.model.T, g = T.M.gear, th = (g.thick || 0.06) / 2;
      const bottom = Math.min(...T.trackPath.map(p => p.y)) - th;
      const z0 = Math.min(...g.wheels) - g.wheelR * 0.55, z1 = Math.max(...g.wheels) + g.wheelR * 0.55;
      const pts = [];
      for (const s of [-1, 1]) {
        for (let k = 0; k <= 6; k++) pts.push([s * g.trackX, bottom, z0 + (z1 - z0) * k / 6]);
        // the raised track run around sprocket and idler only touches on steep ramps and crater lips
        for (const w of [g.sprocket, g.idler]) pts.push([s * g.trackX, w.y - w.r - th, w.z]);
      }
      this.contacts = pts;
      const zs = pts.map(p => p[2]); this.contactZ0 = zs.reduce((a, b) => a + b, 0) / zs.length;
    }
    // ground height a track rests on: roads and crater floors are drawn slightly above the raw terrain
    groundAt(x, z) {
      const W = this.game.world;
      let h = W.heightAt(x, z);
      if (W.roadDist(x, z) < (W.map.roadWidth || 7.5) / 2) h += 0.15;
      else if (W.craterAt(x, z) > 0.05) h += 0.07;
      return h;
    }
    fitGround(dt, longAcc = 0, instant = false) {
      if (!this.contacts) this.buildContacts();
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      const P = this.contacts, n = P.length, hs = new Float32Array(n);
      // world heights under every contact point (body x = left, z = forward)
      let sz = 0, szz = 0, szh = 0, sxx = 0, sxh = 0, sh = 0;
      for (let i = 0; i < n; i++) {
        const [x, , z] = P[i];
        const wx = this.pos.x + sy * z + cy * x, wz = this.pos.z + cy * z - sy * x;
        const h = hs[i] = this.groundAt(wx, wz);
        const zc = z - this.contactZ0;
        sh += h; szz += zc * zc; szh += zc * h; sxx += x * x; sxh += x * h;
      }
      // least-squares plane through the contacts gives the attitude the hull wants
      const slopeZ = szz > 0 ? szh / szz : 0, slopeX = sxx > 0 ? sxh / sxx : 0;
      const tgtPitch = -Math.atan(slopeZ);  // ground rising ahead -> nose up (rotation.x negative)
      const tgtRoll = Math.atan(slopeX);    // ground rising on the left (+x) -> left side up
      if (instant) { this.pitch = tgtPitch; this.roll = tgtRoll; this.pitchV = this.rollV = 0; }
      else {
        const k = 140, c = 2 * Math.sqrt(k) * 0.9; // stiff, nearly critically damped
        this.pitchV += ((tgtPitch - this.pitch) * k - this.pitchV * c - longAcc * 0.012) * dt; // accelerating squats the rear
        this.rollV += ((tgtRoll - this.roll) * k - this.rollV * c + this.yawRate * this.speed * 0.005) * dt;
        this.pitch += this.pitchV * dt; this.roll += this.rollV * dt;
        const lim = 0.6; this.pitch = PZ.clamp(this.pitch, -lim, lim); this.roll = PZ.clamp(this.roll, -lim, lim);
      }
      // height: no contact point may end up below the ground for the current attitude
      const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch), sr = Math.sin(this.roll), cr = Math.cos(this.roll);
      let need = -1e9;
      for (let i = 0; i < n; i++) {
        const [x, yl, z] = P[i];
        // vertical offset of a body point after rotation (pitch about X, roll about Z)
        const off = yl * cp * cr - z * sp + x * sr * cp;
        need = Math.max(need, hs[i] - off);
      }
      if (instant || this.airY === undefined) { this.pos.y = need; this.vy = 0; }
      else {
        // rising is immediate (the tracks are pushed up); falling follows gravity, so crests give a little air
        this.vy = (this.vy || 0) - 9.81 * dt;
        const y = this.airY + this.vy * dt;
        if (y <= need) { this.pos.y = need; this.vy = 0; }
        else this.pos.y = y;
      }
      this.airY = this.pos.y;
    }
    // ballistic elevation to hit target from origin with speed v (returns angle rad or null)
    static elevationFor(origin, target, v) {
      const dx = target.x - origin.x, dz = target.z - origin.z, dy = target.y - origin.y;
      const d = Math.hypot(dx, dz);
      const g = PZ.GRAV, v2 = v * v;
      const disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
      if (disc < 0) return Math.PI / 4;
      return Math.atan((v2 - Math.sqrt(disc)) / (g * d));
    }
    aimGun(dt) {
      const sp = this.spec, aim = this.ctrl.aim;
      const traverse = (sp.traverse || 0) * D * (this.modules.ring < 0.5 ? 0.5 : 1);
      const elevRate = 7 * D;
      let tYaw = this.turretYaw, tPitch = this.gunPitch, gYaw = this.gunYaw;
      if (aim && !this.ctrl.holdTurret) {
        const origin = this.model.gun.getWorldPosition(tv);
        const elev = Tank.elevationFor(origin, aim, this.loadedAmmo.v);
        const dx = aim.x - origin.x, dz = aim.z - origin.z, hd = Math.hypot(dx, dz) || 1;
        const Dw = new THREE.Vector3(dx / hd * Math.cos(elev), Math.sin(elev), dz / hd * Math.cos(elev));
        // into body frame
        this.model.body.getWorldQuaternion(tq);
        Dw.applyQuaternion(tq.invert());
        const yawB = Math.atan2(Dw.x, Dw.z), pitchB = Math.atan2(Dw.y, Math.hypot(Dw.x, Dw.z));
        if (sp.casemate) { gYaw = yawB; tYaw = 0; }
        else tYaw = yawB;
        tPitch = pitchB;
        this.aimYawErr = sp.casemate ? PZ.wrapAngle(yawB) : 0;
      }
      if (!sp.casemate) {
        const diff = PZ.wrapAngle(tYaw - this.turretYaw);
        const step = PZ.clamp(diff, -traverse * dt, traverse * dt);
        this.turretYaw = PZ.wrapAngle(this.turretYaw + step);
        this.turretRate = step / Math.max(dt, 1e-4);
      } else {
        const lim = sp.gunYaw * D;
        const g = PZ.clamp(gYaw, -lim, lim);
        const step = PZ.clamp(g - this.gunYaw, -8 * D * dt, 8 * D * dt);
        this.gunYaw += step; this.turretRate = step / Math.max(dt, 1e-4) * 0.6;
      }
      const lo = sp.elev[0] * D, hi = sp.elev[1] * D;
      this.gunPitch = PZ.approach(this.gunPitch, PZ.clamp(tPitch, lo, hi), elevRate * dt);
    }
    gunDirection(out = new THREE.Vector3()) { this.model.gun.getWorldQuaternion(tq); return out.set(0, 0, 1).applyQuaternion(tq); }
    muzzlePos(out = new THREE.Vector3()) { return this.model.muzzle.getWorldPosition(out); }

    fire() {
      if (!this.alive || this.reload > 0 || this.modules.gun <= 0) return false;
      const a = this.ammo[this.loaded];
      if (a.count < 1) { if (this.isPlayer) this.game.hud.msg('No ' + a.def.name + ' left', 'warn'); return false; }
      if (!(this.game.mods.infiniteAmmo && this.isPlayer)) a.count--;
      const dir = this.gunDirection(new THREE.Vector3());
      // dispersion: truncated normal in a cone
      const r = this.disp * Math.min(1, Math.abs(PZ.gauss()) / 2);
      const ang = Math.random() * Math.PI * 2;
      const side = new THREE.Vector3().crossVectors(dir, UP).normalize();
      const up = new THREE.Vector3().crossVectors(side, dir).normalize();
      dir.addScaledVector(side, Math.cos(ang) * r).addScaledVector(up, Math.sin(ang) * r).normalize();
      const mp = this.muzzlePos(new THREE.Vector3());
      this.game.combat.fire(this, mp, dir, a.def);
      this.stats.shots++;
      this.game.fx.muzzle(mp, dir, this.spec.gun.cal);
      this.game.audio.cannon(mp, this.spec.gun.cal, this.isPlayer);
      this.recoil = 1;
      this.pitchV -= this.spec.gun.cal / this.spec.mass * 0.05 * Math.cos(this.turretYaw);
      this.rollV += this.spec.gun.cal / this.spec.mass * 0.04 * Math.sin(this.turretYaw);
      this.disp = Math.max(this.disp, this.dispBaseNow * 3.2);
      this.revealT = 4;
      // next round: selected type (or fall back to any type with ammo)
      if (this.ammo[this.sel].count < 1) { const k = this.ammo.findIndex(x => x.count >= 1); if (k >= 0) this.sel = k; }
      this.loaded = this.sel;
      this.reload = this.reloadTime();
      if (this.isPlayer) this.game.onPlayerFire(this);
      return true;
    }
    // field repair: fixes every module at once, then restores 35% of max hull points over 6 s
    useRepair() {
      if (!this.alive) return false;
      if (this.repairKit <= 0) return 'empty';
      if (this.repairCD > 0) return 'cooldown';
      const broken = Object.values(this.modules).some(v => v < 1);
      if (!broken && this.hp >= this.spec.hpMax - 1) return 'none';
      for (const k in this.modules) this.modules[k] = 1;
      this.trackRepair = [0, 0]; this.engineRepair = 0;
      this.repairKit--; this.repairCD = 40;
      this.healT = 6; this.healRate = this.spec.hpMax * 0.35 / 6;
      return true;
    }
    useExtinguisher() {
      if (!this.alive || this.fireT <= 0 || this.ext <= 0) return false;
      this.fireT = 0; this.ext--; return true;
    }
    useSmoke() {
      if (!this.alive || this.smokeCharges <= 0 || this.smokeCD > 0) return false;
      this.smokeCharges--; this.smokeCD = 15;
      const d = new THREE.Vector3(Math.sin(this.yaw + this.turretYaw), 0, Math.cos(this.yaw + this.turretYaw));
      this.game.fx.smokeScreen(this.root.position.clone().add(new THREE.Vector3(0, 1, 0)), d);
      this.game.addSmoke(this.root.position.clone().addScaledVector(d, 12), 20, 18);
      return true;
    }

    // -------------------------------------------------------------- damage
    takeHit(attacker, res, hit, shell) {
      if (!this.alive) return;
      this.lastHitT = this.game.time;
      if (attacker) this.lastAttacker = attacker;
      if (res.kind === 'ricochet' || res.kind === 'nopen') {
        // non-penetrating hits on the tracks can still break them
        if (hit && hit.part === 'hullLower' && hit.tag === 'side' && Math.random() < 0.45) this.breakTrack(hit.pLocal.x > 0 ? 0 : 1, res);
        if (attacker) attacker.stats.blockedOn = (attacker.stats.blockedOn || 0);
        this.stats.blocked += res.r ? res.r.pen * 0 + (shell ? shell.ammo.dmg : 0) : 0;
        return;
      }
      const crits = [];
      if (hit && (res.kind === 'pen' || res.kind === 'hepen')) {
        const L = this.model.T.length, z = hit.pLocal ? hit.pLocal.z : 0;
        const rng = Math.random;
        if (hit.part === 'hullLower' && hit.tag === 'side') { if (rng() < 0.7) { this.breakTrack(hit.pLocal.x > 0 ? 0 : 1, res); crits.push('Track'); } }
        if (hit.part === 'hullLower' && hit.tag === 'lower' && rng() < 0.45) { this.modules.trans = Math.min(this.modules.trans, 0.3); crits.push('Transmission'); }
        const rear = (hit.part.startsWith('hull') && (hit.tag === 'rear' || z < -L * 0.2)) || (hit.part === 'hullUpper' && hit.tag === 'top' && z < 0);
        if (rear && rng() < 0.55) {
          this.modules.engine = rng() < 0.4 ? 0 : 0.3; if (this.modules.engine === 0) this.engineRepair = 14; crits.push('Engine');
          const fuelMul = this.spec.engine.includes('diesel') ? 0.55 : 1.3;
          if (rng() < 0.3 * fuelMul) { this.fireT = 9; crits.push('Fire'); }
        } else if (rng() < 0.05 * (this.spec.engine.includes('diesel') ? 0.6 : 1.2)) { this.fireT = 8; crits.push('Fire'); }
        if ((hit.part === 'turret' && hit.tag === 'front') || hit.part === 'mantlet') { if (rng() < 0.4) { this.modules.gun = 0.3; crits.push('Gun'); } }
        if (hit.part === 'turret' && (hit.tag === 'side' || hit.tag === 'rear') && rng() < 0.3) { this.modules.ring = 0.3; crits.push('Turret ring'); }
        const middle = Math.abs(z) < L * 0.28 && (hit.part === 'hullUpper' || hit.part === 'turret' || (hit.part === 'hullLower' && hit.tag !== 'lower'));
        if (middle && rng() < 0.35) {
          if (rng() < this.spec.gun.rack * 2.2) { crits.push('AMMO RACK'); this.damage(this.hp + 1, attacker, 'ammo', crits); return; }
          this.modules.ammo = 0.3; crits.push('Ammo rack');
        }
      }
      this.damage(res.dmg, attacker, res.kind, crits);
      res.crits = crits;
    }
    breakTrack(side, res) {
      const key = side === 0 ? 'trackL' : 'trackR';
      if (this.modules[key] > 0) { this.modules[key] = 0; this.trackRepair[side] = 11; }
    }
    damage(amount, attacker, cause, crits) {
      if (!this.alive || amount <= 0) return;
      if (this.isPlayer) amount *= (this.game.diff || PZ.DIFF.regular).incoming;
      const real = Math.min(this.hp, amount);
      this.hp -= real;
      if (attacker && attacker !== this && attacker.team !== this.team) attacker.stats.dmg += real;
      this.game.onDamage(this, attacker, real, cause, crits);
      if (this.hp <= 0.5) this.destroy(attacker, cause);
    }
    destroy(attacker, cause) {
      if (!this.alive) return;
      this.alive = false; this.hp = 0; this.fireT = 0;
      this.stats.deaths++;
      const big = cause === 'ammo' || Math.random() < 0.25;
      const center = this.root.position.clone().add(new THREE.Vector3(0, 1.6, 0));
      this.game.fx.tankExplosion(center, big);
      this.game.audio.boom(center, big ? 2 : 1.4, this.isPlayer);
      this.model.setBurnt();
      this.game.fx.addEmitter(this.model.body, new THREE.Vector3(0, this.model.T.deckY + 0.3, -this.halfL * 0.4), big ? 45 : 35, 'fire');
      if (big) { // turret toss
        this.turretFly = { v: new THREE.Vector3((Math.random() - 0.5) * 3, 9 + Math.random() * 5, (Math.random() - 0.5) * 3), w: new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4) };
        const t = this.model.turret, wp = t.getWorldPosition(new THREE.Vector3()), wq = t.getWorldQuaternion(new THREE.Quaternion());
        this.game.scene.attach(t);
        t.position.copy(wp); t.quaternion.copy(wq);
      }
      this.game.onKill(this, attacker, cause);
    }

    // -------------------------------------------------------------- visuals
    updateTransform(dt, init) {
      const M = this.model;
      this.root.position.copy(this.pos);
      this.root.rotation.y = this.yaw;
      M.body.rotation.set(this.pitch, 0, this.roll);
      M.body.position.y = Math.sin(this.game ? this.game.time * 13 + this.pos.x : 0) * 0.006 * Math.min(1, Math.abs(this.speed) / 4);
      if (!this.turretFly) { M.turret.rotation.y = this.turretYaw; }
      M.gun.rotation.x = -this.gunPitch;
      M.gun.rotation.y = this.gunYaw;
      if (this.recoil > 0) { this.recoil = Math.max(0, this.recoil - dt * 2.2); M.barrel.position.z = -Math.pow(this.recoil, 3) * 0.45; }
      // wheels & tracks
      M.camoSpin.userData.u.uSpin.value.set(this.trackDist[0], this.trackDist[1]);
      M.rubberSpin.userData.u.uSpin.value.set(this.trackDist[0], this.trackDist[1]);
      const pitch2 = (M.T.M.gear.pitch || 0.15) * 2;
      M.trackMats[0].map.offset.y = this.trackDist[0] / pitch2;
      M.trackMats[1].map.offset.y = this.trackDist[1] / pitch2;
      if (this.turretFly && dt > 0) {
        const t = M.turret, f = this.turretFly;
        f.v.y -= 9.81 * dt; t.position.addScaledVector(f.v, dt);
        t.rotation.x += f.w.x * dt; t.rotation.z += f.w.z * dt;
        const gy = this.game.world.heightAt(t.position.x, t.position.z) + 0.4;
        if (t.position.y < gy) { t.position.y = gy; f.v.set(0, 0, 0); f.w.multiplyScalar(0); }
      }
      this.root.updateMatrixWorld(true);
    }
    dispose() {
      this.game.scene.remove(this.root);
      if (this.turretFly) this.game.scene.remove(this.model.turret);
      this.model.dispose();
    }
  };
})();
