// ===== hud.js — in-battle interface =====
'use strict';
(function () {
  const $ = PZ.$;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

  PZ.HUD = class HUD {
    constructor(game) {
      this.g = game;
      this.ribbons = []; this.floats = []; this.hitDirs = []; this.marks = new Map();
      this.aim = $('aim');
      this.aim.innerHTML = '';
      this.cross = el('g', {}, this.aim);
      el('circle', { cx: 0, cy: 0, r: 2, fill: 'rgba(255,255,255,.85)' }, this.cross);
      for (const [x1, y1, x2, y2] of [[-14, 0, -6, 0], [6, 0, 14, 0], [0, -14, 0, -6], [0, 6, 0, 14]]) el('line', { x1, y1, x2, y2, stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1.2 }, this.cross);
      this.marker = el('g', {}, this.aim);
      this.dispC = el('circle', { cx: 0, cy: 0, r: 20, fill: 'none', stroke: '#e8e2cf', 'stroke-width': 1.4, 'stroke-opacity': 0.9 }, this.marker);
      this.dispC2 = el('circle', { cx: 0, cy: 0, r: 20, fill: 'none', stroke: '#000', 'stroke-width': 3, 'stroke-opacity': 0.25 }, this.marker);
      this.marker.insertBefore(this.dispC2, this.dispC);
      this.relArc = el('path', { d: '', fill: 'none', stroke: '#f0c869', 'stroke-width': 3, 'stroke-linecap': 'butt' }, this.marker);
      this.dot = el('circle', { cx: 0, cy: 0, r: 2.2, fill: '#e8e2cf' }, this.marker);
      for (const a of [0, 90, 180, 270]) { const r = a * Math.PI / 180; el('line', { 'data-tick': a, stroke: '#e8e2cf', 'stroke-width': 1.4 }, this.marker); }
      this.ticks = [...this.marker.querySelectorAll('line')];
      // lock / assist brackets
      this.lockG = el('g', {}, this.aim);
      this.lockP = [0, 1, 2, 3].map(() => el('path', { fill: 'none', 'stroke-width': 2 }, this.lockG));
      this.lockTxt = el('text', { fill: '#f2d03c', 'font-size': 11, 'font-family': 'Bahnschrift, sans-serif', 'letter-spacing': 2, 'text-anchor': 'middle' }, this.lockG);
      this.mapC = $('minimap'); this.mapX = this.mapC.getContext('2d');
      this.bigC = $('bigmapc'); this.bigX = this.bigC.getContext('2d');
      this.mapBg = null;
      this.lastSight = null;
    }
    // ------------------------------------------------------------ setup per tank
    setupTank(t) {
      $('pName').textContent = t.spec.short;
      $('pCls').textContent = t.spec.cls + ' · BR ' + t.spec.br;
      const box = $('ammo'); box.innerHTML = '';
      this.amEls = t.ammo.map((a, i) => {
        const d = document.createElement('div'); d.className = 'am';
        d.innerHTML = `<div class="top"><span class="k">${i + 1}</span><span>${a.def.type}</span></div><div class="nm2">${a.def.name}</div><div class="cnt">0</div><div class="pn">${a.def.type === 'HE' ? 'HE · ' + a.def.dmg + ' dmg' : a.def.p100 + '/' + a.def.p1000 + ' mm'}</div><div class="sw"></div>`;
        d.querySelector('.sw').style.background = PZ.AMMO_COLORS[a.def.type];
        d.querySelector('.sw').style.width = '100%';
        box.appendChild(d);
        return d;
      });
      const mk = (key, label, sub) => { const d = document.createElement('div'); d.className = 'cons'; d.innerHTML = `<b>${label}</b><span>${sub}</span><span class="k" style="margin-top:2px">${key}</span>`; const cd = document.createElement('div'); cd.className = 'cd'; cd.hidden = true; d.appendChild(cd); box.appendChild(d); return d; };
      this.cRep = mk('R', '⚒', 'REPAIR'); this.cExt = mk('F', '✱', 'EXTING.'); this.cSmk = mk('G', '☁', 'SMOKE');
      this.buildSchema(t);
      this.buildSight(t.spec.nation);
    }
    buildSchema(t) {
      const s = $('schema'); s.innerHTML = '';
      const W = 280, Hh = 108;
      const L = 200, B = 70, x0 = (W - L) / 2, y0 = (Hh - B) / 2;
      const g = el('g', {}, s);
      this.sch = {};
      this.sch.trackL = el('rect', { x: x0, y: y0, width: L, height: 14, rx: 6 }, g);
      this.sch.trackR = el('rect', { x: x0, y: y0 + B - 14, width: L, height: 14, rx: 6 }, g);
      el('rect', { x: x0 + 8, y: y0 + 16, width: L - 16, height: B - 32, fill: 'rgba(255,255,255,.04)', stroke: 'rgba(230,224,207,.25)' }, g);
      this.sch.trans = el('rect', { x: x0 + L - 44, y: y0 + 20, width: 30, height: B - 40, rx: 2 }, g);
      this.sch.engine = el('rect', { x: x0 + 14, y: y0 + 20, width: 44, height: B - 40, rx: 2 }, g);
      this.sch.ammo = el('rect', { x: x0 + 70, y: y0 + 22, width: 26, height: B - 44, rx: 2 }, g);
      this.sch.ring = el('circle', { cx: x0 + 118, cy: Hh / 2, r: 24, fill: 'none', 'stroke-width': 3 }, g);
      this.sch.gun = el('rect', { x: x0 + 128, y: Hh / 2 - 3, width: t.spec.casemate ? 100 : 104, height: 6, rx: 2 }, g);
      const lab = (x, y, txt) => { const e = el('text', { x, y, fill: 'rgba(230,224,207,.45)', 'font-size': 8, 'font-family': 'Bahnschrift, sans-serif', 'letter-spacing': 1 }, g); e.textContent = txt; };
      lab(x0 + 18, y0 + B / 2 + 3, 'ENGINE'); lab(x0 + L - 43, y0 + B / 2 + 3, 'TRANS');
      this.sch.fire = el('text', { x: x0 + 36, y: y0 + B / 2 - 8, fill: '#ff7a2a', 'font-size': 12, 'text-anchor': 'middle' }, g);
    }
    buildSight(nation) {
      if (this.lastSight === nation) return;
      this.lastSight = nation;
      const s = $('sightSvg');
      s.innerHTML = '';
      const vs = PZ.viewSize();
      const S = Math.min(vs.w, vs.h) * 0.66;
      s.setAttribute('width', S); s.setAttribute('height', S); s.setAttribute('viewBox', '-100 -100 200 200');
      const ink = nation === 'DE' ? '#101010' : nation === 'SU' ? '#181818' : '#141414';
      const st = { stroke: ink, 'stroke-width': 0.55, fill: 'none' };
      if (nation === 'DE') {
        // TZF-style: central pointed triangle with flanking triangles
        const tri = (x, h, w) => el('path', { d: `M ${x - w} ${h} L ${x} 0 L ${x + w} ${h} Z`, fill: ink }, s);
        tri(0, 7, 2.2);
        for (const sx of [-1, 1]) for (let i = 1; i <= 3; i++) tri(sx * i * 9, 4.5, 1.5);
        el('line', { x1: -60, y1: 0, x2: -32, y2: 0, ...st }, s); el('line', { x1: 32, y1: 0, x2: 60, y2: 0, ...st }, s);
        el('line', { x1: 0, y1: 10, x2: 0, y2: 55, ...st }, s);
        // range scale arc
        for (let i = 0; i <= 12; i++) { const a = (-150 + i * 10) * Math.PI / 180; el('line', { x1: Math.cos(a) * 82, y1: Math.sin(a) * 82, x2: Math.cos(a) * (i % 2 ? 86 : 90), y2: Math.sin(a) * (i % 2 ? 86 : 90), ...st }, s); }
      } else if (nation === 'SU') {
        el('path', { d: 'M -5 6 L 0 0 L 5 6', ...st, 'stroke-width': 0.8 }, s);
        for (let i = 1; i <= 6; i++) { const y = i * 6; el('line', { x1: -2, y1: y, x2: 2, y2: y, ...st }, s); }
        for (const sx of [-1, 1]) { el('line', { x1: sx * 8, y1: 0, x2: sx * 60, y2: 0, ...st }, s); for (let i = 1; i <= 4; i++) el('path', { d: `M ${sx * i * 12 - 2} 3 L ${sx * i * 12} 0 L ${sx * i * 12 + 2} 3`, ...st }, s); }
        for (let i = 0; i < 9; i++) { const y = -40 + i * 10; el('line', { x1: -78, y1: y, x2: -72, y2: y, ...st }); }
      } else {
        el('line', { x1: -70, y1: 0, x2: -3, y2: 0, ...st }, s); el('line', { x1: 3, y1: 0, x2: 70, y2: 0, ...st }, s);
        el('line', { x1: 0, y1: -40, x2: 0, y2: -3, ...st }, s);
        el('line', { x1: 0, y1: 3, x2: 0, y2: 60, ...st }, s);
        for (let i = 1; i <= 6; i++) { el('line', { x1: -3, y1: i * 8, x2: 3, y2: i * 8, ...st }, s); const t = el('text', { x: 5, y: i * 8 + 1.5, fill: ink, 'font-size': 3.4, 'font-family': 'Consolas' }, s); t.textContent = String(i * 2); }
        for (const sx of [-1, 1]) for (let i = 1; i <= 6; i++) el('line', { x1: sx * i * 10, y1: -2, x2: sx * i * 10, y2: 2, ...st }, s);
      }
      // lens tint & edge
      $('sightMask').style.background = `radial-gradient(circle at 50% 50%, rgba(255,250,235,0.04) 0, rgba(255,250,235,0.04) ${S / 2 - 4}px, rgba(0,0,0,.9) ${S / 2 + 2}px, rgba(0,0,0,.97) 100%)`;
    }
    buildPoints(points) {
      const box = $('pts'); box.innerHTML = '';
      this.ptEls = points.map(p => {
        const d = document.createElement('div'); d.className = 'pt';
        d.innerHTML = `<svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="rgba(0,0,0,.45)" stroke="rgba(255,255,255,.15)" stroke-width="2"/><circle class="arc" cx="17" cy="17" r="14" fill="none" stroke-width="3" transform="rotate(-90 17 17)" stroke-dasharray="0 100"/></svg><span style="position:relative">${p.id}</span>`;
        box.appendChild(d);
        return { d, arc: d.querySelector('.arc'), txt: d.querySelector('span') };
      });
    }
    // ------------------------------------------------------------ messages
    msg(text, kind = 'info', dur = 2.2) {
      const d = document.createElement('div'); d.className = 'rb ' + kind; d.textContent = text;
      const box = $('ribbons'); box.prepend(d);
      this.ribbons.push({ d, t: dur });
      while (box.children.length > 4) { box.lastChild.remove(); }
    }
    big(text, small = '', dur = 3) {
      $('msgs').innerHTML = `<div class="big">${text}</div><div class="small">${small}</div>`;
      this.bigT = dur;
    }
    kill(killer, victim, how) {
      const kf = $('killfeed');
      const c = t => t ? (t.team === this.g.playerTeam ? 'cb' : 'cr') : 'cy';
      const nm = t => t ? (t.isPlayer ? '<b>You</b>' : t.spec.short) : '';
      const d = document.createElement('div');
      d.innerHTML = killer && killer !== victim ? `<span class="${c(killer)}">${nm(killer)}</span> <span style="opacity:.6">${how}</span> <span class="${c(victim)}">${nm(victim)}</span>` : `<span class="${c(victim)}">${nm(victim)}</span> <span style="opacity:.6">${how}</span>`;
      kf.prepend(d);
      setTimeout(() => d.remove(), 9000);
      while (kf.children.length > 6) kf.lastChild.remove();
    }
    floater(pos, text, color) { const d = document.createElement('div'); d.className = 'flt'; d.textContent = text; d.style.color = color; $('floaters').appendChild(d); this.floats.push({ d, pos: pos.clone(), t: 1.6 }); }
    hitFrom(worldAngle) {
      const d = document.createElement('div');
      d.style.cssText = 'position:absolute;left:50%;top:50%;width:150px;height:150px;margin:-75px 0 0 -75px;';
      d.innerHTML = '<svg viewBox="-75 -75 150 150" width="150" height="150"><path d="M -26 -62 A 68 68 0 0 1 26 -62" stroke="#ff4a30" stroke-width="7" fill="none" stroke-linecap="round" opacity=".9"/></svg>';
      $('hitdirs').appendChild(d);
      this.hitDirs.push({ d, a: worldAngle, t: 2.2 });
      const f = $('dmgflash'); f.style.opacity = 1; setTimeout(() => f.style.opacity = 0, 140);
    }
    // ------------------------------------------------------------ minimap
    renderMapBg() {
      const W = this.g.world, S = 520;
      const c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d');
      const img = x.createImageData(S, S);
      const L = W.PLAY;
      const N = W.N, HALF = 1600, CELL = 3200 / 400;
      const col = W.terrainColors;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const wx = -L + (i + 0.5) / S * 2 * L, wz = -L + (j + 0.5) / S * 2 * L;
        const gi = Math.round((wx + HALF) / CELL), gj = Math.round((wz + HALF) / CELL);
        const k = gj * N + gi;
        const n = W.normalAt(wx, wz);
        const shade = PZ.clamp(0.75 + (n.x * -0.5 + n.z * -0.5) * 2.2, 0.45, 1.25);
        const f = W.foliageAtFast(wx, wz);
        let r = Math.pow(col[k * 3], 1 / 2.2), g = Math.pow(col[k * 3 + 1], 1 / 2.2), b = Math.pow(col[k * 3 + 2], 1 / 2.2);
        if (f > 0.4) { const t = Math.min(1, f / 2.5) * 0.7; r = PZ.lerp(r, 0.12, t); g = PZ.lerp(g, 0.2, t); b = PZ.lerp(b, 0.1, t); }
        const o = (j * S + i) * 4;
        img.data[o] = PZ.clamp(r * shade * 255 * 0.85, 0, 255); img.data[o + 1] = PZ.clamp(g * shade * 255 * 0.85, 0, 255); img.data[o + 2] = PZ.clamp(b * shade * 255 * 0.85, 0, 255); img.data[o + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      const toP = (wx, wz) => [(wx + L) / (2 * L) * S, (wz + L) / (2 * L) * S];
      // rail
      x.strokeStyle = 'rgba(40,36,30,.9)'; x.lineWidth = 2.5; x.setLineDash([6, 4]); x.beginPath();
      W.rail.forEach((p, i) => { const [a, b] = toP(p[0], p[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); x.setLineDash([]);
      // roads
      x.lineCap = 'round'; x.lineJoin = 'round';
      for (const [w, col] of [[5, 'rgba(40,32,22,.55)'], [2.6, 'rgba(214,196,150,.9)']]) { x.strokeStyle = col; x.lineWidth = w; for (const road of W.roads) { x.beginPath(); road.forEach((p, i) => { const [a, b] = toP(p[0], p[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke(); } }
      // buildings
      x.fillStyle = 'rgba(30,26,22,.85)';
      for (const b of W.buildings) { if (b.mapHide) continue; const [a, c] = toP(b.x, b.z); x.save(); x.translate(a, c); x.rotate(-b.rot); x.fillRect(-b.hw / L * S / 2, -b.hd / L * S / 2, b.hw / L * S, b.hd / L * S); x.restore(); }
      // grid
      x.strokeStyle = 'rgba(255,255,255,.08)'; x.lineWidth = 1;
      for (let i = 1; i < 10; i++) { x.beginPath(); x.moveTo(i * S / 10, 0); x.lineTo(i * S / 10, S); x.stroke(); x.beginPath(); x.moveTo(0, i * S / 10); x.lineTo(S, i * S / 10); x.stroke(); }
      x.fillStyle = 'rgba(255,255,255,.35)'; x.font = '11px Bahnschrift, sans-serif';
      for (let i = 0; i < 10; i++) { x.fillText('ABCDEFGHJK'[i], 3, i * S / 10 + 12); x.fillText(String(i + 1), i * S / 10 + 3, S - 4); }
      this.mapBg = c;
    }
    drawMap(ctx, S, big) {
      const g = this.g, W = g.world, L = W.PLAY;
      if (!this.mapBg) this.renderMapBg();
      ctx.drawImage(this.mapBg, 0, 0, S, S);
      const k = S / (2 * L);
      const toP = (wx, wz) => [(wx + L) * k, (wz + L) * k];
      // points
      if (g.mode === 'frontline') for (const p of W.points) {
        const [a, b] = toP(p.x, p.z);
        ctx.strokeStyle = p.owner === 0 ? g.allyCol : p.owner === 1 ? g.foeCol : '#ddd'; ctx.lineWidth = big ? 3 : 2;
        ctx.beginPath(); ctx.arc(a, b, p.r * k + 2, 0, 7); ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle; ctx.font = `bold ${big ? 22 : 14}px Bahnschrift, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(p.id, a, b + (big ? 8 : 5));
        if (big) { ctx.font = '13px Bahnschrift, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillText(p.name, a, b + p.r * k + 18); }
      }
      if (g.mode === 'survival') { const v = W.villages[1]; const [a, b] = toP(v.x, v.z); ctx.strokeStyle = 'rgba(123,211,107,.8)'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(a, b, 40 * k, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      ctx.textAlign = 'left';
      // tanks
      for (const t of g.tanks) {
        if (t.prop) continue;
        const ally = t.team === g.playerTeam;
        let px = t.pos.x, pz = t.pos.z, alpha = 1;
        if (!ally) {
          const sp = g.spottedFor(g.playerTeam, t);
          if (sp <= 0) { if (!t.lastSeenPos[g.playerTeam] || !t.alive) continue; px = t.lastSeenPos[g.playerTeam].x; pz = t.lastSeenPos[g.playerTeam].z; alpha = 0.35; }
        }
        const [a, b] = toP(px, pz);
        ctx.globalAlpha = t.alive ? alpha : 0.4;
        const r = big ? 6 : 4.5;
        ctx.save(); ctx.translate(a, b);
        if (t.isPlayer) {
          // view cone
          const yaw = g.camYaw;
          ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, big ? 120 : 60, Math.PI / 2 - yaw - 0.45, Math.PI / 2 - yaw + 0.45); ctx.closePath(); ctx.fill();
          ctx.rotate(Math.PI - t.yaw);
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -r * 1.6); ctx.lineTo(r, r); ctx.lineTo(-r, r); ctx.closePath(); ctx.fill();
        } else {
          ctx.fillStyle = !t.alive ? '#777' : ally ? g.allyCol : g.foeCol;
          ctx.strokeStyle = 'rgba(0,0,0,.6)';
          if (t.spec.cls === 'Heavy') { ctx.fillRect(-r, -r, r * 2, r * 2); ctx.strokeRect(-r, -r, r * 2, r * 2); }
          else if (t.spec.cls === 'Tank Destroyer') { ctx.beginPath(); ctx.moveTo(0, r * 1.2); ctx.lineTo(r * 1.2, -r); ctx.lineTo(-r * 1.2, -r); ctx.closePath(); ctx.fill(); ctx.stroke(); }
          else { ctx.beginPath(); ctx.moveTo(0, -r * 1.3); ctx.lineTo(r * 1.2, 0); ctx.lineTo(0, r * 1.3); ctx.lineTo(-r * 1.2, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      // range targets
      if (big) { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = '12px Bahnschrift'; ctx.fillText('M — close map', 10, S - 10); }
    }
    // ------------------------------------------------------------ per-frame
    update(dt) {
      const g = this.g, t = g.player;
      const vs = PZ.viewSize(), W = vs.w, H = vs.h;
      // ribbons / big
      for (let i = this.ribbons.length - 1; i >= 0; i--) { const r = this.ribbons[i]; r.t -= dt; if (r.t < 0.4) r.d.style.opacity = Math.max(0, r.t / 0.4); if (r.t <= 0) { r.d.remove(); this.ribbons.splice(i, 1); } }
      if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) $('msgs').innerHTML = ''; }
      // floaters
      for (let i = this.floats.length - 1; i >= 0; i--) {
        const f = this.floats[i]; f.t -= dt; f.pos.y += dt * 1.5;
        const p = f.pos.clone().project(g.camera);
        if (p.z > 1 || f.t <= 0) { f.d.style.opacity = 0; } else { f.d.style.left = (p.x * 0.5 + 0.5) * W + 'px'; f.d.style.top = (-p.y * 0.5 + 0.5) * H + 'px'; f.d.style.opacity = Math.min(1, f.t); }
        if (f.t <= 0) { f.d.remove(); this.floats.splice(i, 1); }
      }
      // hit direction indicators
      for (let i = this.hitDirs.length - 1; i >= 0; i--) {
        const h = this.hitDirs[i]; h.t -= dt;
        const rel = h.a - g.camYaw;
        h.d.style.transform = `rotate(${-rel}rad)`; h.d.style.opacity = Math.min(1, h.t);
        if (h.t <= 0) { h.d.remove(); this.hitDirs.splice(i, 1); }
      }
      this.updateMarkers();
      if (!t) return;
      // panel
      const hpf = t.hp / t.spec.hpMax;
      $('hpbar').firstElementChild.style.width = (hpf * 100) + '%';
      $('hpbar').firstElementChild.style.background = hpf > 0.5 ? 'linear-gradient(90deg,#6fb15f,#8fd17a)' : hpf > 0.25 ? 'linear-gradient(90deg,#c58a2a,#f2b03c)' : 'linear-gradient(90deg,#a3281c,#ff5a48)';
      $('hpNum').textContent = Math.ceil(t.hp) + ' / ' + t.spec.hpMax;
      $('fireTxt').textContent = t.fireT > 0 ? (g.touchUI ? 'FIRE — tap EXTING' : '🔥 FIRE — press F') : t.healT > 0 ? '⚒ REPAIRING ' + Math.round((1 - t.healT / 6) * 100) + '%' : '';
      $('fireTxt').style.color = t.fireT > 0 ? '#ff7a2a' : '#8fd17a';
      const kmh = Math.abs(t.speed) * 3.6;
      $('spd').textContent = kmh.toFixed(0);
      $('gear').textContent = (t.speed < -0.3 ? 'R' : Math.abs(t.speed) < 0.3 ? 'N' : 'D' + Math.min(6, 1 + Math.floor(kmh / 8))) + (t.onRoad ? ' · ROAD' : '');
      // cruise-control telegraph
      const thr = $('thr');
      if (g.settings.drive === 'cruise') {
        thr.hidden = false;
        if (!thr.children.length) thr.innerHTML = [-2, -1, 0, 1, 2, 3, 4].map(v => `<i class="${v < 0 ? 'rev' : v === 0 ? 'stop' : ''}"></i>`).join('') + '<span></span>';
        const L = g.throttleLvl || 0, cells = thr.querySelectorAll('i');
        cells.forEach((c, i) => { const v = i - 2; c.classList.toggle('on', L < 0 ? (v < 0 && v >= L) : L === 0 ? v === 0 : (v > 0 && v <= L)); });
        thr.lastElementChild.textContent = PZ.Game.THROTTLE_LABEL[L + 2];
      } else thr.hidden = true;      $('dirTxt').textContent = (((Math.round(-g.camYaw / PZ.DEG) % 360) + 540) % 360 + '°').padStart(4, '0');
      const mc = v => v <= 0 ? '#e0402e' : v < 0.5 ? '#e8a23a' : 'rgba(150,170,140,.55)';
      const M = t.modules;
      if (this.sch) {
        this.sch.trackL.setAttribute('fill', mc(M.trackL)); this.sch.trackR.setAttribute('fill', mc(M.trackR));
        this.sch.engine.setAttribute('fill', mc(M.engine)); this.sch.trans.setAttribute('fill', mc(M.trans));
        this.sch.ammo.setAttribute('fill', mc(M.ammo)); this.sch.gun.setAttribute('fill', mc(M.gun)); this.sch.ring.setAttribute('stroke', mc(M.ring));
        this.sch.fire.textContent = t.fireT > 0 ? '▲ FIRE' : '';
        this.sch.ring.parentNode.setAttribute('transform', '');
      }
      // ammo
      t.ammo.forEach((a, i) => {
        const d = this.amEls[i]; if (!d) return;
        d.classList.toggle('on', i === t.sel); d.classList.toggle('loaded', i === t.loaded && t.reload <= 0);
        d.querySelector('.cnt').textContent = g.mods.infiniteAmmo ? '∞' : Math.floor(a.count);
        d.style.opacity = a.count > 0 ? 1 : 0.45;
      });
      const cd = (e, v, max, avail) => { const c = e.querySelector('.cd'); c.hidden = !(v > 0); c.textContent = Math.ceil(v); e.classList.toggle('off', !avail); };
      cd(this.cRep, t.repairCD, 40, t.repairKit > 0);
      this.cRep.querySelector('b').textContent = '⚒' + t.repairKit;
      cd(this.cExt, 0, 0, t.ext > 0 && t.fireT > 0);
      cd(this.cSmk, t.smokeCD, 15, t.smokeCharges > 0);
      this.cSmk.querySelector('b').textContent = '☁' + t.smokeCharges;
      // tickets / points
      if (g.mode === 'frontline') {
        const T = g.tickets, TM = g.ticketsMax;
        $('tkA').firstElementChild.style.width = (T[0] / TM * 100) + '%'; $('tkA').lastElementChild.textContent = Math.ceil(T[0]);
        $('tkB').firstElementChild.style.width = (T[1] / TM * 100) + '%'; $('tkB').lastElementChild.textContent = Math.ceil(T[1]);
        g.world.points.forEach((p, i) => {
          const e = this.ptEls[i];
          const col = p.owner === 0 ? g.allyCol : p.owner === 1 ? g.foeCol : '#ddd';
          const progCol = p.prog > 0 ? g.allyCol : g.foeCol;
          e.arc.setAttribute('stroke', progCol);
          e.arc.setAttribute('stroke-dasharray', `${Math.abs(p.prog) / 100 * 88} 100`);
          e.txt.style.color = col;
          e.d.style.filter = p.contested ? 'drop-shadow(0 0 6px #f2b03c)' : '';
        });
        const m = Math.floor(g.time / 60), s = Math.floor(g.time % 60);
        $('timer').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      }
      // minimap
      const S = this.mapC.width;
      this.drawMap(this.mapX, S, false);
      if (!$('bigmap').hidden) this.drawMap(this.bigX, this.bigC.width, true);
      this.updateAim(dt);
    }
    updateMarkers() {
      const g = this.g, vs = PZ.viewSize(), W = vs.w, H = vs.h;
      const seen = new Set();
      for (const t of g.tanks) {
        if (t.isPlayer || !t.alive) continue;
        const ally = t.team === g.playerTeam;
        if (!ally && g.spottedFor(g.playerTeam, t) <= 0) continue;
        const p = t.root.position.clone(); p.y += t.model.T.deckY + t.model.T.turretTop + 1.4;
        const d = p.distanceTo(g.camera.position);
        const pr = p.project(g.camera);
        if (pr.z > 1 || Math.abs(pr.x) > 1.1 || Math.abs(pr.y) > 1.1) continue;
        seen.add(t);
        let m = this.marks.get(t);
        if (!m) {
          m = document.createElement('div'); m.className = 'mk ' + (ally ? 'a' : 'e');
          m.innerHTML = `<div class="ic"></div><div class="hp"><i></i></div>`;
          $('markers').appendChild(m); this.marks.set(t, m);
        }
        m.style.left = ((pr.x * 0.5 + 0.5) * W) + 'px'; m.style.top = ((-pr.y * 0.5 + 0.5) * H) + 'px';
        m.querySelector('.ic').textContent = (d < 400 || g.sniper ? t.spec.short + ' ' : '') + (d > 60 ? Math.round(d) + 'm' : '');
        m.querySelector('.hp i').style.width = (t.hp / t.spec.hpMax * 100) + '%';
        m.style.opacity = d > 900 ? 0.7 : 1;
      }
      for (const [t, m] of this.marks) if (!seen.has(t)) { m.remove(); this.marks.delete(t); }
    }
    updateAim(dt) {
      const g = this.g, t = g.player, vs = PZ.viewSize(), W = vs.w, H = vs.h;
      this.drawLock();
      const cx = W / 2, cy = H / 2;
      this.cross.setAttribute('transform', `translate(${cx},${cy})`);
      this.cross.style.display = g.sniper || !t || !t.alive ? 'none' : '';
      if (!t || !t.alive || !g.gunMarker) { this.marker.style.display = 'none'; $('rangeTxt').textContent = ''; $('penTxt').textContent = ''; return; }
      this.marker.style.display = '';
      const p = g.gunMarker.clone().project(g.camera);
      const mx = (p.x * 0.5 + 0.5) * W, my = (-p.y * 0.5 + 0.5) * H;
      const fovR = g.camera.fov * Math.PI / 360;
      const rad = PZ.clamp(Math.tan(t.disp) / Math.tan(fovR) * (H / 2), 6, 400);
      this.marker.setAttribute('transform', `translate(${mx},${my})`);
      this.dispC.setAttribute('r', rad); this.dispC2.setAttribute('r', rad);
      const pc = g.penColor || '#e8e2cf';
      this.dispC.setAttribute('stroke', pc); this.dot.setAttribute('fill', pc);
      this.ticks.forEach((l, i) => { const a = i * Math.PI / 2; l.setAttribute('x1', Math.cos(a) * (rad + 2)); l.setAttribute('y1', Math.sin(a) * (rad + 2)); l.setAttribute('x2', Math.cos(a) * (rad + 8)); l.setAttribute('y2', Math.sin(a) * (rad + 8)); l.setAttribute('stroke', pc); });
      // reload arc
      const R = rad + 12;
      const f = t.reload > 0 ? 1 - t.reload / t.reloadTime() : 1;
      if (t.reload > 0) {
        const a0 = -Math.PI / 2, a1 = a0 + f * Math.PI * 2 * 0.999;
        const large = f > 0.5 ? 1 : 0;
        this.relArc.setAttribute('d', `M ${Math.cos(a0) * R} ${Math.sin(a0) * R} A ${R} ${R} 0 ${large} 1 ${Math.cos(a1) * R} ${Math.sin(a1) * R}`);
        this.relArc.setAttribute('stroke', '#f0c869');
      } else this.relArc.setAttribute('d', '');
      const rt = $('rangeTxt');
      rt.style.left = (mx + rad + 14) + 'px'; rt.style.top = (my - 8) + 'px';
      rt.textContent = (t.reload > 0 ? t.reload.toFixed(1) + 's  ' : '') + (g.aimDist ? Math.round(g.aimDist) + ' m' : '');
      const pt = $('penTxt');
      pt.style.left = (mx + rad + 14) + 'px'; pt.style.top = (my + 8) + 'px';
      pt.textContent = g.penText || ''; pt.style.color = pc;
      if (g.sniper) $('sightZoom').textContent = g.zoom.toFixed(1) + '×  ' + (g.aimDist ? Math.round(g.aimDist) + ' m' : '');
    }
    drawLock() {
      const g = this.g, T = g.lockTarget || g.assistTarget, p = g.player;
      if (!T || !p || !p.alive || !T.alive) { this.lockG.style.display = 'none'; return; }
      const c = g.tankAimPoint(T), pr = c.clone().project(g.camera);
      if (pr.z > 1) { this.lockG.style.display = 'none'; return; }
      this.lockG.style.display = '';
      const vs = PZ.viewSize(), W = vs.w, H = vs.h, x = (pr.x * 0.5 + 0.5) * W, y = (-pr.y * 0.5 + 0.5) * H;
      const d = c.distanceTo(g.camera.position);
      const r = PZ.clamp((T.model.T.length * 0.55) / d / Math.tan(g.camera.fov * Math.PI / 360) * H / 2, 14, 220);
      const locked = !!g.lockTarget, col = locked ? '#f2d03c' : 'rgba(232,226,207,.7)', L = Math.min(12, r * 0.5);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy], i) => {
        const px = x + sx * r, py = y + sy * r * 0.7;
        this.lockP[i].setAttribute('d', `M ${px - sx * L} ${py} L ${px} ${py} L ${px} ${py - sy * L}`);
        this.lockP[i].setAttribute('stroke', col);
      });
      this.lockTxt.setAttribute('x', x); this.lockTxt.setAttribute('y', y + r * 0.7 + 15);
      this.lockTxt.setAttribute('fill', col);
      this.lockTxt.textContent = (locked ? 'LOCK' : 'ASSIST') + (g.leading ? ' · LEAD' : '');
    }
    scoreboard(show) {
      const box = $('scoreboard'); box.hidden = !show; if (!show) return;
      const g = this.g;
      const tbl = team => {
        const rows = g.tanks.filter(t => t.team === team && !t.prop).sort((a, b) => b.stats.dmg - a.stats.dmg).map(t => `<tr class="${t.isPlayer ? 'me' : ''} ${t.alive ? '' : 'dead'}"><td>${t.isPlayer ? 'You' : t.name}</td><td>${t.spec.short}</td><td class="n">${t.stats.kills}</td><td class="n">${Math.round(t.stats.dmg)}</td></tr>`).join('');
        return `<div><div style="color:${team === 0 ? 'var(--ally)' : 'var(--foe)'};letter-spacing:.2em;font-size:12px;margin-bottom:6px">${(g.teamName || ['Blue', 'Red'])[team].toUpperCase()} · ${team === g.playerTeam ? 'YOUR TEAM' : 'ENEMY'} — ${PZ.SIDES[g.sideOf[team]]}</div><table class="sb"><tr><th>Crew</th><th>Vehicle</th><th>Kills</th><th>Damage</th></tr>${rows}</table></div>`;
      };
      box.innerHTML = tbl(0) + tbl(1);
    }
  };
})();
