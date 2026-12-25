// ===== touch.js — virtual stick, drag-aim, action buttons =====
'use strict';
(function () {
  const $ = PZ.$;

  PZ.Touch = class Touch {
    constructor(game) {
      this.g = game;
      this.joyX = 0; this.joyY = 0; this.joyActive = false;
      this.joyId = null; this.aimId = null; this.aimLast = null;
      this.fireHeld = false;
      this.cruiseHold = 0;
      this.enabled = false;
      this.root = $('touch');
      this.joy = $('joy'); this.knob = $('joyKnob');
      this.bind();
    }
    get playing() { return this.enabled && this.g.state === 'playing'; }
    setEnabled(on) {
      this.enabled = !!on;
      document.documentElement.classList.toggle('touch-ui', this.enabled);
      this.sync();
    }
    sync() {
      const play = this.playing && this.g.player && this.g.player.alive;
      if (this.root) this.root.hidden = !play;
      document.documentElement.classList.toggle('touch-play', !!play);
      if (!play) this.resetDrive();
      this.updateButtons();
      this.g.updateRotateHint && this.g.updateRotateHint();
    }
    resetDrive() {
      this.joyX = 0; this.joyY = 0; this.joyActive = false; this.joyId = null;
      this.aimId = null; this.aimLast = null; this.cruiseHold = 0;
      this.fireHeld = false;
      if (this.knob) this.knob.style.transform = 'translate(-50%, -50%)';
      if (this.g.player) this.g.player.ctrl.fire = false;
    }
    bind() {
      if (!this.root) return;
      const joy = this.joy;
      const onJoy = e => {
        if (!this.playing) return;
        e.preventDefault(); e.stopPropagation();
        this.g.audio.init();
        this.joyId = e.pointerId;
        try { joy.setPointerCapture(e.pointerId); } catch (err) { }
        this.joyActive = true;
        this.moveJoy(e);
      };
      joy.addEventListener('pointerdown', onJoy);
      joy.addEventListener('pointermove', e => { if (this.joyId === e.pointerId) { e.preventDefault(); this.moveJoy(e); } });
      const endJoy = e => { if (this.joyId === e.pointerId) this.releaseJoy(); };
      joy.addEventListener('pointerup', endJoy);
      joy.addEventListener('pointercancel', endJoy);

      const pad = $('aimPad');
      pad.addEventListener('pointerdown', e => {
        if (!this.playing) return;
        if (e.target.closest && e.target.closest('.tb, #joy, #rotateHint')) return;
        e.preventDefault();
        this.g.audio.init();
        this.aimId = e.pointerId;
        this.aimLast = { x: e.clientX, y: e.clientY };
        try { pad.setPointerCapture(e.pointerId); } catch (err) { }
      });
      pad.addEventListener('pointermove', e => {
        if (this.aimId !== e.pointerId || !this.aimLast) return;
        e.preventDefault();
        const dx = e.clientX - this.aimLast.x, dy = e.clientY - this.aimLast.y;
        this.aimLast = { x: e.clientX, y: e.clientY };
        this.g.applyLook(dx, dy, 1.2);
      });
      const endAim = e => { if (this.aimId === e.pointerId) { this.aimId = null; this.aimLast = null; } };
      pad.addEventListener('pointerup', endAim);
      pad.addEventListener('pointercancel', endAim);

      const holdFire = (el, down) => {
        el.addEventListener('pointerdown', e => {
          if (!this.playing) return;
          e.preventDefault(); e.stopPropagation();
          this.g.audio.init();
          try { el.setPointerCapture(e.pointerId); } catch (err) { }
          down(true);
        });
        const up = e => { e.preventDefault(); down(false); };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('lostpointercapture', () => down(false));
      };
      holdFire($('tbFire'), on => { this.fireHeld = !!on && this.playing; if (this.g.player) this.g.player.ctrl.fire = this.fireHeld; $('tbFire').classList.toggle('held', this.fireHeld); });

      const tap = (id, fn) => {
        const el = $(id); if (!el) return;
        el.addEventListener('pointerdown', e => {
          if (!this.enabled) return;
          e.preventDefault(); e.stopPropagation();
          this.g.audio.init();
          fn();
        });
      };
      tap('tbScope', () => { if (this.g.state === 'playing') this.g.setSniper(!this.g.sniper); this.updateButtons(); });
      tap('tbAmmo', () => this.cycleAmmo());
      tap('tbLock', () => { if (this.g.state === 'playing') this.g.toggleLock(); this.updateButtons(); });
      tap('tbSmoke', () => this.useSmoke());
      tap('tbRepair', () => this.useRepair());
      tap('tbPause', () => { if (this.g.state === 'playing') this.g.pause(); else if (this.g.state === 'paused') this.g.resume(); });
      tap('tbMap', () => { const m = $('bigmap'); if (m) m.hidden = !m.hidden; });
      tap('tbStop', () => { if (this.g.settings.drive === 'cruise') { this.g.throttleLvl = 0; this.g.audio.ui('click'); } if (this.g.player) this.g.player.ctrl.throttle = 0; });
      tap('tbZoomIn', () => this.nudgeZoom(1));
      tap('tbZoomOut', () => this.nudgeZoom(-1));

      const hint = $('rotateHint');
      if (hint) hint.addEventListener('pointerdown', e => { e.preventDefault(); this.g.rotateDismissed = true; this.g.updateRotateHint(); });
    }
    moveJoy(e) {
      const r = this.joy.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const max = r.width * 0.38;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const len = Math.hypot(dx, dy) || 1;
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const nx = dx / max, ny = -dy / max;
      const mag = Math.hypot(nx, ny), dz = 0.16;
      if (mag < dz) { this.joyX = 0; this.joyY = 0; }
      else {
        const s = (mag - dz) / (1 - dz) / mag;
        this.joyX = nx * s; this.joyY = ny * s;
      }
    }
    releaseJoy() {
      const g = this.g;
      if (g.settings.drive === 'cruise') {
        if (this.joyY > 0.18) g.throttleLvl = this.levelFromY(this.joyY);
        else if (this.joyY < -0.18) g.throttleLvl = this.levelFromY(this.joyY);
        // centre / release keeps cruise speed; a near-zero flick while barely moving is treated as stop
      } else if (g.player) g.player.ctrl.throttle = 0;
      this.joyX = 0; this.joyY = 0; this.joyActive = false; this.joyId = null;
      this.knob.style.transform = 'translate(-50%, -50%)';
    }
    levelFromY(y) {
      if (y >= 0.82) return 4;
      if (y >= 0.55) return 3;
      if (y >= 0.32) return 2;
      if (y >= 0.12) return 1;
      if (y <= -0.7) return -2;
      if (y <= -0.18) return -1;
      return 0;
    }
    applyDrive(p) {
      const g = this.g;
      if (!this.enabled || g.state !== 'playing' || !p) return false;
      const k = g.keys;
      const keySteer = (k.KeyA ? 1 : 0) - (k.KeyD ? 1 : 0);
      const keyThr = g.settings.drive === 'hold' ? ((k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0)) : 0;
      if (this.joyActive) {
        p.ctrl.steer = keySteer || -this.joyX;
        if (g.settings.drive === 'cruise') {
          if (Math.abs(this.joyY) > 0.18) g.throttleLvl = this.levelFromY(this.joyY);
          p.ctrl.throttle = PZ.Game.THROTTLE[g.throttleLvl + 2];
        } else p.ctrl.throttle = keyThr || this.joyY;
        return true;
      }
      if (this.joyX || this.joyY) { this.joyX = 0; this.joyY = 0; }
      p.ctrl.steer = keySteer;
      return false;
    }
    cycleAmmo() {
      const p = this.g.player; if (!p || this.g.state !== 'playing') return;
      const n = p.ammo.length;
      for (let i = 1; i <= n; i++) {
        const idx = (p.sel + i) % n;
        if (p.switchAmmo(idx)) { this.g.audio.ui('click'); break; }
      }
      this.updateButtons();
    }
    useSmoke() {
      const p = this.g.player; if (!p || this.g.state !== 'playing') return;
      if (p.useSmoke()) this.g.hud.msg('Smoke discharged', 'info');
      this.updateButtons();
    }
    useRepair() {
      const p = this.g.player, g = this.g; if (!p || g.state !== 'playing') return;
      if (p.fireT > 0) {
        if (p.useExtinguisher()) g.hud.msg('Fire extinguished', 'info');
        this.updateButtons();
        return;
      }
      const r = p.useRepair();
      if (r === true) { g.hud.msg('Field repair — modules fixed, restoring hull', 'pen', 2.5); if (g.audio.ctx) g.audio.clank(g.audio.ctx.currentTime, 0.2, 700); }
      else if (r === 'none') g.hud.msg('Nothing to repair', 'info', 1.2);
      else if (r === 'cooldown') g.hud.msg('Crew busy — repair in ' + Math.ceil(p.repairCD) + 's', 'warn', 1.2);
      else if (r === 'empty') g.hud.msg('No repair kits left', 'warn', 1.4);
      this.updateButtons();
    }
    nudgeZoom(dir) {
      const g = this.g; if (g.state !== 'playing') return;
      if (g.sniper) {
        if (dir > 0) g.zoomIdx = Math.min(2, g.zoomIdx + 1);
        else { if (g.zoomIdx === 0) g.setSniper(false); else g.zoomIdx--; }
      } else {
        if (dir > 0 && g.camDist <= 7.01) { g.setSniper(true); return; }
        g.camDist = PZ.clamp(g.camDist - dir * 2, 7, 30);
      }
    }
    updateButtons() {
      if (!this.root || this.root.hidden) return;
      const g = this.g, p = g.player;
      const scope = $('tbScope'); if (scope) scope.classList.toggle('on', !!g.sniper);
      const lock = $('tbLock'); if (lock) lock.classList.toggle('on', !!g.lockTarget);
      if (p) {
        const ammo = $('tbAmmo');
        if (ammo) ammo.textContent = (p.loadedAmmo && p.loadedAmmo.type) || 'AMMO';
        const rep = $('tbRepair');
        if (rep) {
          const fire = p.fireT > 0;
          rep.textContent = fire ? 'EXTING' : 'REPAIR';
          rep.classList.toggle('warn', fire);
          rep.classList.toggle('off', fire ? p.ext <= 0 : p.repairKit <= 0);
        }
        const smk = $('tbSmoke');
        if (smk) smk.classList.toggle('off', p.smokeCharges <= 0);
      }
    }
  };
})();
