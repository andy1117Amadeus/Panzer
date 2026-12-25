// ===== game.js — hangar, match flow, camera, input =====
'use strict';
(function () {
  const $ = PZ.$, D = PZ.DEG;
  const CREW_NAMES = { DE: ['Wittmann', 'Carius', 'Knispel', 'Kerscher', 'Bölter', 'Rondorf', 'Barkmann', 'Fey', 'Kühn', 'Lötzsch', 'Bobel', 'Ernst'], SU: ['Kolobanov', 'Lavrinenko', 'Oskin', 'Zhukov', 'Bessarab', 'Lozin', 'Sergeev', 'Ivanov', 'Popov', 'Orlov', 'Volkov', 'Morozov'], US: ['Pulver', 'Irzyk', 'Abrams', 'Dwyer', 'Ellison', 'Hayes', 'Miller', 'Brooks', 'Reed', 'Parker', 'Walsh', 'Kowalski'], UK: ['Ekins', 'Hollis', 'Gordon', 'Tennant', 'Fraser', 'Lyle', 'Hughes', 'Price', 'Wells', 'Ward', 'Turner', 'Shaw'] };

  class Game {
    constructor() {
      this.canvas = $('c');
      this.mobileHint = PZ.preferTouchUI();
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !this.mobileHint, powerPreference: 'high-performance', preserveDrawingBuffer: /shot/.test(location.search) });
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, 6000);
      this.audio = new PZ.Audio();
      this.settings = this.loadSettings();
      this.mods = { infiniteAmmo: false, fastReload: false };
      this.state = 'boot';
      this.time = 0;
      this.keys = {}; this.holdT = {}; this.throttleLvl = 0;
      this.camYaw = 0; this.camPitch = 0.12; this.camDist = 14; this.sniper = false; this.zoomIdx = 0; this.zoom = 1;
      this.shake = 0;
      this.tanks = []; this.smokes = [];
      this.playerTeam = 0;
      this.enemyFire = true;
      this.resize();
      addEventListener('resize', () => this.resize());
      addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
      if (window.visualViewport) visualViewport.addEventListener('resize', () => this.resize());
      this.bindInput();
      this.bindTouch();
      this.bindMenu();
      this.buildHangar();
      this.clock = new THREE.Clock();
      this.frame = this.frame.bind(this);
      requestAnimationFrame(this.frame);
    }
    // ------------------------------------------------------------ settings
    loadSettings() {
      const mobile = PZ.preferTouchUI();
      const def = { map: 'valley', team: 'blue', mode: 'frontline', size: '7', difficulty: 'regular', sides: 'historical', time: 'auto', quality: mobile ? 'med' : 'high', sens: 1, vol: 0.7, tank: 'pz4h', drive: 'cruise', touch: 'auto' };
      try {
        const raw = localStorage.getItem('pzf.settings');
        const saved = JSON.parse(raw || '{}');
        if (mobile && !raw) saved.quality = 'med';
        return Object.assign(def, saved);
      } catch (e) { return def; }
    }
    saveSettings() { try { localStorage.setItem('pzf.settings', JSON.stringify(this.settings)); } catch (e) { } }
    resize() {
      const { w, h } = PZ.viewSize();
      const q = this.settings.quality;
      const mobile = this.mobileRender;
      const cap = mobile ? 1.5 : (q === 'high' ? 1.5 : q === 'med' ? 1 : 0.75);
      const pr = q === 'high' ? Math.min(devicePixelRatio, cap) : q === 'med' ? Math.min(devicePixelRatio, mobile ? 1.25 : 1) : Math.min(devicePixelRatio, 0.75);
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      if (this.hcam) { this.hcam.aspect = w / h; this.hcam.updateProjectionMatrix(); }
      if (this.hud) { this.hud.lastSight = null; if (this.player) this.hud.buildSight(this.player.spec.nation); }
      this.updateRotateHint();
      if (this.touch) this.touch.sync();
    }
    get mobileRender() { return !!(this.touchUI || this.mobileHint); }
    get touchUI() {
      const t = (this.settings && this.settings.touch) || 'auto';
      if (t === 'on') return true;
      if (t === 'off') return false;
      return PZ.preferTouchUI();
    }
    applyLook(dx, dy, mul = 1) {
      const k = 0.0022 * this.settings.sens * (this.sniper ? this.camera.fov / 55 : 1) * mul;
      this.camYaw -= dx * k;
      this.camPitch = PZ.clamp(this.camPitch + dy * k, this.sniper ? -0.45 : -0.6, this.sniper ? 0.4 : 1.25);
    }
    updateRotateHint() {
      const el = $('rotateHint'); if (!el) return;
      const { w, h } = PZ.viewSize();
      const show = this.touchUI && this.state === 'playing' && h > w && !this.rotateDismissed;
      el.hidden = !show;
    }
    syncChrome() {
      const menu = this.state === 'menu' || this.state === 'boot';
      document.documentElement.classList.toggle('menu-open', menu);
      document.documentElement.classList.toggle('in-battle', this.state === 'playing' || this.state === 'paused' || this.state === 'respawn' || this.state === 'results');
      if (this.touch) this.touch.setEnabled(this.touchUI);
      this.updateRotateHint();
    }

    // ------------------------------------------------------------ hangar
    buildHangar() {
      const s = this.hscene = new THREE.Scene();
      s.background = new THREE.Color(0x1a1b17);
      s.fog = new THREE.Fog(0x1a1b17, 30, 70);
      this.hcam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 200);
      s.add(new THREE.HemisphereLight(0xc8d0d8, 0x2a2620, 0.55));
      const key = new THREE.DirectionalLight(0xfff0dc, 2.4); key.position.set(-8, 14, 9); key.castShadow = true; key.shadow.mapSize.set(this.mobileHint ? 1024 : 2048, this.mobileHint ? 1024 : 2048);
      Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 }); key.shadow.bias = -0.0005; s.add(key);
      const rim = new THREE.DirectionalLight(0x9fb8d8, 1.3); rim.position.set(10, 6, -12); s.add(rim);
      const fill = new THREE.PointLight(0xffc888, 1.2, 30); fill.position.set(6, 3, 8); s.add(fill);
      // floor: concrete slab with seams
      const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
      x.fillStyle = '#5a5850'; x.fillRect(0, 0, 512, 512);
      const r = PZ.rng(7); for (let i = 0; i < 6000; i++) { const v = 70 + r() * 40; x.fillStyle = `rgba(${v},${v - 2},${v - 8},.25)`; x.fillRect(r() * 512, r() * 512, 2, 2); }
      x.strokeStyle = 'rgba(20,20,18,.6)'; x.lineWidth = 3; x.strokeRect(0, 0, 512, 512);
      for (let i = 0; i < 18; i++) { x.fillStyle = 'rgba(30,25,20,.12)'; x.beginPath(); x.ellipse(r() * 512, r() * 512, 20 + r() * 60, 10 + r() * 30, r() * 3, 0, 7); x.fill(); }
      const tex = PZ.tex.toTex(c, { srgb: true }); tex.repeat.set(10, 10);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.05 }));
      floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
      // backdrop wall with a soft light band
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 30, 48, 1, true, Math.PI * 0.7, Math.PI * 1.6), new THREE.MeshStandardMaterial({ color: 0x2b2c27, roughness: 1, side: THREE.BackSide }));
      wall.position.y = 14; s.add(wall);
      this.hTank = null; this.hRot = -0.6; this.hDrag = null;
      this.canvas.addEventListener('pointerdown', e => { if (this.state === 'menu') this.hDrag = e.clientX; });
      addEventListener('pointerup', () => this.hDrag = null);
      addEventListener('pointermove', e => { if (this.state === 'menu' && this.hDrag !== null) { this.hRot += (e.clientX - this.hDrag) * 0.008; this.hDrag = e.clientX; } });
    }
    showMenu() {
      this.state = 'menu';
      document.exitPointerLock && document.exitPointerLock();
      $('menu').hidden = false; $('hud').hidden = true; $('loading').hidden = true;
      for (const id of ['pause', 'respawn', 'results']) $(id).hidden = true;
      $('rangePanel').hidden = true;
      this.renderRoster();
      this.selectTank(this.settings.tank);
      this.renderMapCard();
      this.audio.stopEngine();
      this.syncChrome();
    }
    renderRoster() {
      const box = $('roster'); box.innerHTML = '';
      for (const nat of ['DE', 'SU', 'US', 'UK']) {
        const list = PZ.TANKS.filter(t => t.nation === nat);
        if (!list.length) continue;
        const h = document.createElement('div'); h.className = 'nat'; h.textContent = PZ.NATIONS[nat].name; box.appendChild(h);
        for (const t of list.sort((a, b) => a.br - b.br)) {
          const d = document.createElement('div'); d.className = 'card' + (t.id === this.settings.tank ? ' on' : '') + (this.settings.sides === 'historical' && t.side !== (this.settings.team === 'red' ? 1 : 0) ? ' other' : ''); d.dataset.id = t.id;
          d.innerHTML = `<div class="tier">${['', 'I', 'II', 'III', 'IV', 'V', 'VI'][t.br]}</div><div><div class="nm">${t.short}</div><div class="cl">${t.cls} · ${t.year}</div></div><div class="gun">${t.gun.name}<br>${t.mass} t · ${t.hp} hp</div>`;
          d.onclick = () => { this.audio.init(); this.audio.ui('click'); this.selectTank(t.id); };
          box.appendChild(d);
        }
      }
    }
    selectTank(id) {
      const spec = PZ.TANK[id] || PZ.TANKS[0];
      this.settings.tank = spec.id;
      // historic sides: picking a tank enlists you with its side (Axis = Blue, Allies = Red)
      if (this.settings.sides === 'historical') { this.settings.team = spec.side === 0 ? 'blue' : 'red'; this.settings['tank_' + this.settings.team] = spec.id; }
      this.saveSettings(); this.syncMenu();
      document.querySelectorAll('.card').forEach(c => c.classList.toggle('other', this.settings.sides === 'historical' && PZ.TANK[c.dataset.id].side !== spec.side));
      document.querySelectorAll('.card').forEach(c => c.classList.toggle('on', c.dataset.id === spec.id));
      if (this.hTank) { this.hscene.remove(this.hTank.root); this.hTank.dispose(); }
      this.hTank = PZ.buildTank(spec, { number: '1' + String(PZ.TANKS.indexOf(spec) + 11) });
      this.hscene.add(this.hTank.root);
      this.hTank.root.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      $('pvName').textContent = spec.name;
      $('pvSub').textContent = `${PZ.NATIONS[spec.nation].name} · ${spec.cls} · ${spec.year}`;
      this.renderSpecs(spec);
      const L = this.hTank.T.length;
      this.hcamDist = 12 + L * 1.55;
    }
    renderSpecs(t) {
      const all = PZ.TANKS;
      const effF = s => Math.max(s.armor.hull.front / Math.cos(s.armor.hull.frontSlope * D), s.armor.turret.front);
      const dpm = s => s.gun.ammo[0].dmg * 60 / s.gun.reload;
      const rows = [
        ['Penetration', t.gun.ammo[0].p100, Math.max(...all.map(s => s.gun.ammo[0].p100)), t.gun.ammo[0].p100 + ' mm'],
        ['Damage/min', dpm(t), Math.max(...all.map(dpm)), Math.round(dpm(t))],
        ['Front armour', effF(t), Math.max(...all.map(effF)), Math.round(effF(t)) + ' mm'],
        ['Power/weight', t.p2w, Math.max(...all.map(s => s.p2w)), t.p2w.toFixed(1) + ' hp/t'],
        ['Top speed', t.vmax, 55, t.vmax + ' km/h'],
        ['Traverse', t.casemate ? t.gunYaw * 2 : t.traverse, 26, t.casemate ? '±' + t.gunYaw + '°' : t.traverse + '°/s'],
        ['View range', t.view, 480, t.view + ' m'],
      ];
      const H = t.armor.hull, T = t.armor.turret;
      $('specs').innerHTML = `<h2>${t.short}</h2><div class="sub">${t.gun.name} · ${t.crew} crew · ${t.hpMax} hp</div>` +
        rows.map(r => `<div class="stat"><span>${r[0]}</span><div class="b"><i style="width:${Math.min(100, r[1] / r[2] * 100)}%"></i></div><span class="v">${r[3]}</span></div>`).join('') +
        `<svg id="armorfig" viewBox="0 0 120 150">${this.armorFig(t)}</svg>` +
        `<div class="facts"><b>${t.mass} t</b>, ${t.engine} <b>${t.hp} hp</b> · reload <b>${t.gun.reload}s</b> · aim <b>${t.gun.aim}s</b><br>Hull <b>${H.front}/${H.side}/${H.rear}</b> mm · ${t.casemate ? 'Casemate' : 'Turret'} <b>${T.front}/${T.side}/${T.rear}</b> mm · glacis ${H.frontSlope}°<br>${t.gun.ammo.map(a => `<span style="color:${PZ.AMMO_COLORS[a.type]}">${a.type}</span> ${a.name}`).join(' · ')}</div>`;
    }
    armorFig(t) {
      const H = t.armor.hull, T = t.armor.turret;
      const col = mm => { const k = PZ.clamp(mm / 160, 0, 1); return `hsl(${10 + k * 110}, 60%, ${42 + k * 8}%)`; };
      const eff = (mm, sl) => Math.round(mm / Math.cos(sl * D));
      return `<g font-family="Consolas" font-size="8" text-anchor="middle" fill="#e6e0cf">
        <rect x="30" y="18" width="60" height="112" fill="none" stroke="rgba(255,255,255,.15)"/>
        <rect x="30" y="14" width="60" height="7" fill="${col(eff(H.front, H.frontSlope))}"/><text x="60" y="10">${H.front}∠${H.frontSlope}° = ${eff(H.front, H.frontSlope)}</text>
        <rect x="26" y="20" width="5" height="108" fill="${col(H.side)}"/><rect x="89" y="20" width="5" height="108" fill="${col(H.side)}"/><text x="14" y="78" transform="rotate(-90 14 78)">${H.side}</text>
        <rect x="30" y="127" width="60" height="5" fill="${col(H.rear)}"/><text x="60" y="143">${H.rear}</text>
        ${t.casemate ? `<rect x="40" y="34" width="40" height="44" fill="none" stroke="${col(T.side)}" stroke-width="3"/><rect x="40" y="31" width="40" height="5" fill="${col(eff(T.front, T.frontSlope))}"/>` : `<circle cx="60" cy="62" r="20" fill="none" stroke="${col(T.side)}" stroke-width="3"/><rect x="44" y="38" width="32" height="6" fill="${col(Math.max(T.front, T.mantlet))}"/>`}
        <text x="60" y="${t.casemate ? 60 : 66}" font-size="9">${T.front}</text><text x="104" y="66">${T.side}</text>
        <line x1="60" y1="${t.casemate ? 30 : 38}" x2="60" y2="0" stroke="rgba(255,255,255,.3)"/></g>`;
    }
    bindMenu() {
      document.querySelectorAll('.mode').forEach(b => b.onclick = () => { this.audio.init(); this.audio.ui('click'); this.settings.mode = b.dataset.mode; this.saveSettings(); this.syncMenu(); });
      document.querySelectorAll('.seg').forEach(seg => {
        seg.querySelectorAll('button').forEach(b => b.onclick = () => { this.audio.init(); this.audio.ui('click'); this.settings[seg.dataset.opt] = b.dataset.v; this.saveSettings(); if (seg.dataset.opt === 'team' || seg.dataset.opt === 'sides') this.onTeamPicked(); this.syncMenu(); if (seg.dataset.opt === 'quality') this.resize(); if (seg.dataset.opt === 'touch') this.syncChrome(); });
      });
      $('sens').oninput = e => { this.settings.sens = +e.target.value; this.saveSettings(); };
      $('vol').oninput = e => { this.settings.vol = +e.target.value; this.audio.setVolume(this.settings.vol); this.saveSettings(); };
      $('mapCard').onclick = () => { this.audio.init(); this.audio.ui('click'); this.openAtlas(); };
      $('atlasClose').onclick = () => { $('atlas').hidden = true; this.audio.ui('click'); };
      $('deploy').onclick = () => { this.audio.init(); this.audio.setVolume(this.settings.vol); this.startMatch(); };
      $('btnResume').onclick = () => this.resume();
      $('btnHangar').onclick = $('btnHangar2').onclick = $('btnHangar3').onclick = () => this.leaveMatch();
      $('btnAgain').onclick = () => { $('results').hidden = true; this.startMatch(); };
      $('btnDeploy2').onclick = () => this.playerRespawn();
      // range panel
      const sel = $('rgTank'); sel.innerHTML = PZ.TANKS.map(t => `<option value="${t.id}">${t.short}</option>`).join('');
      sel.value = 'tiger1';
      $('rgSpawn').onclick = () => this.rangeSpawn();
      $('rgClear').onclick = () => this.rangeClear();
      $('rgInf').onchange = e => this.mods.infiniteAmmo = e.target.checked;
      $('rgFast').onchange = e => this.mods.fastReload = e.target.checked;
      for (const id of ['rgTank', 'rgDist', 'rgAng', 'rgTur', 'rgSpawn', 'rgClear', 'rgInf', 'rgFast', 'rgMove']) { $(id).addEventListener('mousedown', e => e.stopPropagation()); $(id).addEventListener('pointerdown', e => e.stopPropagation()); }
      this.syncMenu();
    }
    onTeamPicked() {
      const S = this.settings;
      if (S.sides !== 'historical') { this.renderRoster(); return; }
      const side = S.team === 'red' ? 1 : 0;
      if (PZ.TANK[S.tank].side !== side) {
        const keep = S['tank_' + S.team];
        const id = keep && PZ.TANK[keep] && PZ.TANK[keep].side === side ? keep : side === 0 ? 'pz4h' : 't3485';
        this.renderRoster(); this.selectTank(id);
      } else this.renderRoster();
    }
    // ---- atlas: map previews are drawn from each map's own terrain + palette functions (cached)
    mapPreview(id) { this.previews = this.previews || {}; return this.previews[id] || (this.previews[id] = PZ.World.preview(id, 220)); }
    renderMapCard() {
      const m = PZ.MAP[this.settings.map] || PZ.MAPS[0];
      $('mapName').textContent = m.name; $('mapSub').textContent = `${m.place} · ${m.year}`;
      const cv = $('mapThumb'); cv.getContext('2d').drawImage(this.mapPreview(m.id), 0, 0, cv.width, cv.height);
    }
    openAtlas() {
      $('atlas').hidden = false;
      const grid = $('atlasGrid'); grid.innerHTML = '';
      for (const m of PZ.MAPS) {
        const d = document.createElement('button'); d.className = 'atl' + (m.id === this.settings.map ? ' on' : '');
        const cv = document.createElement('canvas'); cv.width = cv.height = 220; cv.getContext('2d').drawImage(this.mapPreview(m.id), 0, 0);
        d.appendChild(cv);
        const size = (m.play * 2 / 1000).toFixed(1);
        d.insertAdjacentHTML('beforeend', `<b>${m.name}</b><span class="pl">${m.place} · ${m.year}</span><span class="ds">${m.desc}</span><span class="tg"><span>${m.biome}</span><span>${size} km</span><span>${m.time === 'overcast' ? 'Overcast' : m.time === 'dusk' ? 'Dusk' : 'Clear'}</span>${m.snow ? '<span>Snow</span>' : ''}${m.city ? '<span>Close quarters</span>' : ''}</span>`);
        d.onclick = () => { this.settings.map = m.id; this.saveSettings(); this.audio.ui('click'); this.openAtlas(); this.renderMapCard(); };
        grid.appendChild(d);
      }
    }
    syncMenu() {
      const S = this.settings;
      document.querySelectorAll('.mode').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
      document.querySelectorAll('.seg').forEach(seg => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(S[seg.dataset.opt]) === b.dataset.v)));
      $('sens').value = S.sens; $('vol').value = S.vol;
      $('diffDesc').textContent = (PZ.DIFF[S.difficulty] || PZ.DIFF.regular).desc;
      const hist = S.sides === 'historical';
      const tb = document.querySelectorAll('.seg[data-opt=team] button');
      if (tb.length) { tb[0].textContent = hist ? 'Blue · Axis' : 'Blue · south'; tb[1].textContent = hist ? 'Red · Allies' : 'Red · north'; }
      $('deploy').textContent = S.mode === 'range' ? 'To the range' : S.mode === 'survival' ? 'Hold the line' : 'Deploy';
    }

    // ------------------------------------------------------------ match setup
    // your team keeps internal index 0; this maps it to Blue (south base) or Red (north base)
    applyTeamColours(blue) {
      this.playerBlue = blue;
      const B = '#5aaeff', R = '#ff5a48';
      this.allyCol = blue ? B : R; this.foeCol = blue ? R : B;
      const st = document.documentElement.style;
      st.setProperty('--ally', this.allyCol); st.setProperty('--foe', this.foeCol);
      st.setProperty('--allyText', blue ? '#9fd0ff' : '#ffa093'); st.setProperty('--foeText', blue ? '#ffa093' : '#9fd0ff');
      st.setProperty('--allyRGB', blue ? '90,174,255' : '255,90,72'); st.setProperty('--foeRGB', blue ? '255,90,72' : '90,174,255');
      const W = this.world;
      W.spawns = blue ? W.baseSpawns.slice() : [W.baseSpawns[1], W.baseSpawns[0]];
      W.teamHex = blue ? [0x4aa3ff, 0xff4a3a] : [0xff4a3a, 0x4aa3ff];
      this.teamName = [blue ? 'Blue' : 'Red', blue ? 'Red' : 'Blue'];
    }
    startMatch() {
      $('menu').hidden = true;
      $('loading').hidden = false; $('loadingText').textContent = 'Preparing the battlefield';
      this.state = 'loading';
      setTimeout(() => {
        try { this.setupMatch(); }
        catch (e) { console.error(e); $('loadingText').textContent = 'Error: ' + e.message; window.__errors.push(String(e.stack || e)); }
      }, 30);
    }
    ensureWorld() {
      const S = this.settings;
      if (!PZ.MAP[S.map]) S.map = 'valley';
      const key = S.map + '|' + S.time + '|' + S.quality;
      if (this.world && this.worldKey === key) { this.resetWorld(); return; }
      // full rebuild
      this.scene = new THREE.Scene();
      $('loadingText').textContent = 'Preparing ' + PZ.MAP[S.map].name;
      this.world = new PZ.World(this.scene, { map: S.map, time: S.time, quality: S.quality });
      this.worldKey = key;
      this.fx = new PZ.FX(this.scene, this.world, S.quality);
      const sunC = new THREE.Color(this.world.preset.sun).multiplyScalar(0.35).add(new THREE.Color(this.world.preset.hemiSky).multiplyScalar(0.55));
      this.fx.setFog(this.scene.fog, sunC);
      this.hud = this.hud || new PZ.HUD(this);
      this.hud.mapBg = null;
    }
    resetWorld() {
      const W = this.world;
      for (const b of W.buildings) if (b.destructible && !b.alive) {
        b.alive = true; b.hp = b.kind === 'barn' ? 260 : 360; b.walls.scale.y = 1; b.roof.visible = true;
        for (const c of [...b.grp.children]) { if (c.geometry === W.rubbleGeo) b.grp.remove(c); else c.visible = true; }
      }
      const m = new THREE.Matrix4();
      for (const t of W.trees) if (t.down) { t.down = false; t.fall = 0; W.treeMatrix(t, m); t.mesh.setMatrixAt(t.idx, m); t.mesh.instanceMatrix.needsUpdate = true; }
      W.fallingTrees.length = 0;
      for (const p of W.points) { p.owner = -1; p.prog = 0; p.contested = false; W.setPointVisual(p); }
      const fx = this.fx;
      for (const p of [fx.smoke, fx.dust, fx.fire, fx.sparks, fx.flashes]) p.n = 0;
      fx.emitters.length = 0;
      for (const s of fx.scorches) this.scene.remove(s); fx.scorches.length = 0;
    }
    clearTanks() {
      for (const t of this.tanks) t.dispose();
      this.tanks = [];
      if (this.combat) for (const s of this.combat.shells) this.fx.removeTracer(s.tracer);
      this.combat = new PZ.Combat(this);
      this.smokes = [];
      this.player = null;
    }
    setupMatch() {
      const S = this.settings;
      this.ensureWorld();
      this.clearTanks();
      this.mode = S.mode; this.opts = { difficulty: S.difficulty };
      this.diff = PZ.DIFF[S.difficulty] || PZ.DIFF.regular;
      this.lockTarget = null; this.assistTarget = null; this.respawnSite = 'base';
      this.time = 0; this.tickets = [400, 400]; this.ticketsMax = 400; this.over = false;
      this.mods = { infiniteAmmo: false, fastReload: false };
      this.enemyFire = true;
      this.nextId = 1;
      const pspec = PZ.TANK[S.tank];
      // Blue = Axis, Red = Allies when sides are historic; in mixed mode the colour is just your team
      const blue = S.sides === 'historical' ? pspec.side === 0 : S.team !== 'red';
      const pSide = S.sides === 'historical' ? pspec.side : 0;
      this.sideOf = [pSide, 1 - pSide];
      this.applyTeamColours(blue);
      this.waves = null;
      $('rangePanel').hidden = true; $('wavebox').hidden = true; $('top').hidden = false; $('timer').hidden = false;
      $('help').hidden = true;
      if (S.mode === 'frontline') this.setupFrontline(pspec);
      else if (S.mode === 'survival') this.setupSurvival(pspec);
      else this.setupRange(pspec);
      this.hud.buildPoints(this.world.points);
      this.hud.mapBg = null;
      for (const p of this.world.points) { this.world.setPointVisual(p); p.ring.visible = S.mode === 'frontline'; }
      this.placeWrecks();
      $('loading').hidden = true; $('hud').hidden = false;
      $('pts').style.display = S.mode === 'frontline' ? '' : 'none';
      $('tkA').style.display = $('tkB').style.display = S.mode === 'frontline' ? '' : 'none';
      $('mapbox').hidden = false;
      this.state = 'playing';
      this.sniper = false; this.setSniper(false);
      this.camYaw = this.player.yaw; this.camPitch = 0.12;
      this.audio.stopEngine(); this.audio.startEngine(pspec.hp);
      $('clickToPlay').hidden = this.touchUI;
      const MP = this.world.map;
      this.hud.big(MP.name, (S.mode === 'frontline' ? 'Capture and hold ' + this.world.villages.map(v => v.name).join(' · ') : S.mode === 'survival' ? 'Last Stand — hold ' + this.world.villages[1].name : 'Proving Ground') + ' — ' + MP.year, 4);
      this.syncChrome();
      if (!this.touchUI) this.requestLock();
      else this.audio.init();
    }
    poolFor(side, br, spread = 1) {
      let list = PZ.TANKS.filter(t => (this.settings.sides !== 'historical' || t.side === side) && Math.abs(t.br - br) <= spread);
      if (!list.length) list = PZ.TANKS.filter(t => this.settings.sides !== 'historical' || t.side === side);
      return list;
    }
    spawnPos(team, i) {
      const sp = this.world.spawns[team];
      for (let k = 0; k < 40; k++) {
        const off = ((i + k) % 2 ? 1 : -1) * (Math.floor((i + k) / 2) * 24 + 12) + (k > 12 ? (Math.random() - 0.5) * 60 : 0);
        const x = sp.x + off, z = sp.z + (k > 12 ? (Math.random() - 0.5) * 60 : 0) + (team === 0 ? 1 : -1) * (Math.abs(off) * 0.15);
        const free = this.tanks.every(t => !t.alive || Math.hypot(t.pos.x - x, t.pos.z - z) > 14) && !this.world.collideBuildings(x, z, 5);
        if (free) return { x, z, yaw: sp.yaw + (Math.random() - 0.5) * 0.2 };
      }
      return { x: sp.x + (Math.random() - 0.5) * 200, z: sp.z, yaw: sp.yaw };
    }
    spawnTank(spec, team, pos, opts = {}) {
      const nat = spec.nation;
      const names = CREW_NAMES[nat] || CREW_NAMES.DE;
      const t = new PZ.Tank(this, spec, team, { x: pos.x, z: pos.z, yaw: pos.yaw, isPlayer: opts.player, number: String(100 + Math.floor(Math.random() * 800)), name: opts.player ? 'You' : 'Lt. ' + names[Math.floor(Math.random() * names.length)] });
      t.id = this.nextId++;
      t.fitGround(0, 0, true);
      t.updateTransform(0, true);
      if (!opts.player) t.ai = new PZ.AI(t, this);
      else { this.player = t; this.hud.setupTank(t); this.throttleLvl = 0; }
      this.tanks.push(t);
      return t;
    }
    // burnt-out tanks from earlier fighting: real (dead) vehicles, so they block movement and stop shells
    placeWrecks() {
      const W = this.world;
      for (const w of W.wreckSpots) {
        const side = this.settings.sides === 'historical' ? w.side : Math.round(Math.random());
        const pool = PZ.TANKS.filter(t => t.side === side && t.cost < 8.5);
        const spec = pool[Math.floor(Math.abs(Math.sin(w.x * 12.9 + w.z)) * pool.length)] || PZ.TANKS[0];
        const t = new PZ.Tank(this, spec, 1, { x: w.x, z: w.z, yaw: w.yaw });
        t.id = this.nextId++; t.prop = true; t.alive = false; t.hp = 0; t.deadT = -1e9;
        t.turretYaw = (Math.random() - 0.5) * 2.5; t.gunPitch = -0.1;
        t.fitGround(0, 0, true); t.updateTransform(0, true);
        t.model.setBurnt();
        this.tanks.push(t);
        if (w.smoke) this.fx.addEmitter(t.model.body, new THREE.Vector3(0, t.model.T.deckY + 0.4, 0), 1e9, 'smoke');
      }
      for (const s of W.smokeSpots) { const o = new THREE.Object3D(); o.position.set(s.x, s.y, s.z); this.scene.add(o); o.updateMatrixWorld(); this.fx.addEmitter(o, new THREE.Vector3(), 1e9, 'smoke'); }
    }
    setupFrontline(pspec) {
      const n = +this.settings.size;
      // value-balanced teams: both sides are filled to the same total combat value
      const wide = s => {
        const side = PZ.TANKS.filter(t => this.settings.sides !== 'historical' || t.side === s);
        const l = side.filter(t => t.br <= pspec.br + 1 && t.br >= pspec.br - 2);
        if (l.length) return l;
        const lo = Math.min(...side.map(t => t.br));
        return side.filter(t => t.br <= lo + 1); // e.g. Panzer III games: Allies field their lightest tanks
      };
      const pools = [wide(this.sideOf[0]), wide(this.sideOf[1])];
      // per-map value: long-range guns and frontal armour matter less in close terrain (city, forest)
      const ax = this.world.map.axisValue || 1, cost = t => t.cost * (t.side === 0 ? ax : 1);
      const mean = a => a.reduce((s, t) => s + cost(t), 0) / a.length;
      const B = n * (mean(pools[0]) + mean(pools[1])) / 2;
      this.budget = B;
      const fill = (team, first) => {
        const list = first ? [first] : [];
        let sum = first ? cost(first) : 0;
        const cheapest = Math.min(...pools[team].map(cost));
        while (list.length < n + 4 && (sum < B - cheapest * 0.5 || list.length < n - 2)) {
          const heavies = list.filter(t => t.cost >= 8.5).length;
          const fit = pools[team].filter(t => cost(t) <= B - sum + 1.5 && (t.cost < 8.5 || heavies < 2));
          const from = fit.length ? fit : pools[team].filter(t => cost(t) === cheapest);
          const pick = from[Math.floor(Math.random() * from.length)];
          list.push(pick); sum += cost(pick);
        }
        return list;
      };
      const teams = [fill(0, pspec), fill(1, null)];
      teams[0].forEach((spec, i) => this.spawnTank(spec, 0, this.spawnPos(0, i), { player: i === 0 }));
      teams[1].forEach((spec, i) => this.spawnTank(spec, 1, this.spawnPos(1, i)));
      this.teamValue = teams.map(l => l.reduce((s, t) => s + t.cost, 0));
    }
    setupSurvival(pspec) {
      const v = this.world.villages[1];
      $('top').hidden = true; $('timer').hidden = true; $('wavebox').hidden = false;
      let sx = v.x, sz = v.z;
      for (let k = 0; k < 200; k++) { const a = k * 2.4, r = 4 + k * 0.6; const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r; if (!this.world.collideBuildings(x, z, 9) && this.world.roadDist(x, z) < 12) { sx = x; sz = z; break; } }
      this.spawnTank(pspec, 0, { x: sx, z: sz, yaw: Math.PI }, { player: true });
      this.waves = { n: 0, breakT: 6, score: 0 };
    }
    startWave() {
      const W = this.waves; W.n++;
      const v = this.world.villages[1];
      const count = Math.min(1 + W.n, 10);
      const brCap = Math.min(6, 1 + Math.ceil(W.n / 2));
      const sideList = PZ.TANKS.filter(t => this.settings.sides !== 'historical' || t.side === this.sideOf[1]);
      const minBr = Math.min(...sideList.map(t => t.br));
      const pool = sideList.filter(t => t.br <= Math.max(brCap, minBr));
      const dirA = Math.random() * 6.28;
      for (let i = 0; i < count; i++) {
        const a = dirA + (i % 3 - 1) * 0.6 + (Math.random() - 0.5) * 0.3;
        const L = this.world.PLAY - 60;
        let x = PZ.clamp(v.x + Math.sin(a) * 780, -L, L), z = PZ.clamp(v.z + Math.cos(a) * 780, -L, L);
        for (let k = 0; k < 30 && this.world.collideBuildings(x, z, 7); k++) { x = PZ.clamp(x + (Math.random() - 0.5) * 40, -L, L); z = PZ.clamp(z + (Math.random() - 0.5) * 40, -L, L); }
        const spec = pool[Math.floor(Math.random() * pool.length)] || PZ.TANKS[0];
        const t = this.spawnTank(spec, 1, { x: x + (Math.random() - 0.5) * 40, z: z + (Math.random() - 0.5) * 40, yaw: Math.atan2(v.x - x, v.z - z) });
        t.waveTank = true;
      }
      this.hud.big('Wave ' + W.n, count + ' enemy vehicles approaching', 3.5);
      this.audio.ui('warn');
    }
    setupRange(pspec) {
      $('top').hidden = true; $('timer').hidden = true;
      $('rangePanel').hidden = false;
      this.mods.infiniteAmmo = $('rgInf').checked; this.mods.fastReload = $('rgFast').checked;
      this.enemyFire = false;
      const RL = this.world.rangeLane;
      this.rangeStart = { x: RL.x0, z: RL.z0, yaw: Math.atan2(RL.x1 - RL.x0, RL.z1 - RL.z0) };
      this.world.clearLane(RL.x0 - 20, RL.z0, RL.x1, RL.z1, 45);
      this.spawnTank(pspec, 0, this.rangeStart, { player: true });
      this.rangeTargets = [];
      $('rangeLog').innerHTML = 'Hits will be logged here.';
      this.rangeLog = [];
      this.rangeSpawn();
    }
    rangeSpawn() {
      if (this.mode !== 'range' || !this.player) return;
      const p = this.player;
      const dist = +$('rgDist').value, ang = +$('rgAng').value * D, tur = +$('rgTur').value * D;
      const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const n = this.rangeTargets.length;
      const x = this.rangeStart.x + fwd.x * dist + side.x * ((n % 3) - 1) * 18, z = this.rangeStart.z + fwd.z * dist + side.z * ((n % 3) - 1) * 18;
      const toP = Math.atan2(p.pos.x - x, p.pos.z - z);
      const t = this.spawnTank(PZ.TANK[$('rgTank').value], 1, { x, z, yaw: toP + ang });
      t.turretYaw = -ang + tur; t.updateTransform(0);
      t.ai.passive = !$('rgMove').checked;
      if (!t.ai.passive) { t.ai.dest = new THREE.Vector3(x + side.x * 200, 0, z + side.z * 200); t.ai.rangeA = new THREE.Vector3(x - side.x * 200, 0, z - side.z * 200); t.ai.rangeB = t.ai.dest.clone(); }
      t.spotted[0] = 1e9;
      this.rangeTargets.push(t);
    }
    rangeClear() {
      for (const t of this.rangeTargets) { t.dispose(); const i = this.tanks.indexOf(t); if (i >= 0) this.tanks.splice(i, 1); }
      this.rangeTargets = [];
    }

    // ------------------------------------------------------------ input
    requestLock() { if (this.touchUI) return; try { const r = this.canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
    get locked() { return document.pointerLockElement === this.canvas; }
    bindTouch() {
      this.touch = new PZ.Touch(this);
      const unlock = () => { this.audio.init(); };
      addEventListener('touchstart', unlock, { passive: true });
      addEventListener('pointerdown', unlock, { passive: true });
      document.addEventListener('touchmove', e => {
        if ((this.state === 'playing' || this.state === 'paused') && this.touchUI) e.preventDefault();
      }, { passive: false });
      document.addEventListener('gesturestart', e => { if (this.touchUI) e.preventDefault(); });
      this.syncChrome();
    }
    bindInput() {
      addEventListener('keydown', e => {
        if (e.code === 'Tab') e.preventDefault();
        if (this.keys[e.code]) return;
        this.keys[e.code] = true;
        if (this.state !== 'playing') return;
        const p = this.player;
        switch (e.code) {
          case 'ShiftLeft': case 'ShiftRight': this.setSniper(!this.sniper); break;
          case 'Digit1': case 'Digit2': case 'Digit3': if (p && p.switchAmmo(+e.code.slice(5) - 1)) this.audio.ui('click'); break;
          case 'KeyR': if (p) { const r = p.useRepair(); if (r === true) { this.hud.msg('Field repair — modules fixed, restoring hull', 'pen', 2.5); this.audio.clank(this.audio.ctx.currentTime, 0.2, 700); } else if (r === 'none') this.hud.msg('Nothing to repair', 'info', 1.2); else if (r === 'cooldown') this.hud.msg('Crew busy — repair in ' + Math.ceil(p.repairCD) + 's', 'warn', 1.2); else if (r === 'empty') this.hud.msg('No repair kits left', 'warn', 1.4); } break;
          case 'KeyF': if (p && p.useExtinguisher()) this.hud.msg('Fire extinguished', 'info'); break;
          case 'KeyG': if (p && p.useSmoke()) this.hud.msg('Smoke discharged', 'info'); break;
          case 'KeyM': $('bigmap').hidden = !$('bigmap').hidden; break;
          case 'KeyH': this.toggleHelp(); break;
          case 'Tab': this.hud.scoreboard(true); break;
          case 'Space': if (p) p.ctrl.fire = true; break;
          case 'KeyE': this.toggleLock(); break;
          case 'KeyW': if (this.settings.drive === 'cruise') this.shiftThrottle(1); break;
          case 'KeyS': if (this.settings.drive === 'cruise') this.shiftThrottle(-1); break;
          case 'KeyX': if (this.settings.drive === 'cruise' && this.throttleLvl) { this.throttleLvl = 0; this.audio.ui('click'); } break;
        }
      });
      addEventListener('keyup', e => {
        this.keys[e.code] = false;
        if (e.code === 'Tab' && this.hud) this.hud.scoreboard(false);
        if (e.code === 'Space' && this.player) this.player.ctrl.fire = false;
      });
      this.canvas.addEventListener('mousedown', e => {
        if (this.state !== 'playing') return;
        this.audio.init();
        if (this.touchUI) return;
        if (!this.locked) { this.requestLock(); return; }
        if (e.button === 0 && this.player) this.player.ctrl.fire = true;
        if (e.button === 2) this.setSniper(!this.sniper);
      });
      addEventListener('mouseup', e => { if (e.button === 0 && this.player && !this.touchUI) this.player.ctrl.fire = false; });
      addEventListener('contextmenu', e => e.preventDefault());
      addEventListener('mousemove', e => {
        if (this.state !== 'playing' || this.touchUI || !this.locked) return;
        this.applyLook(e.movementX, e.movementY);
      });
      addEventListener('wheel', e => {
        if (this.state !== 'playing') return;
        const dir = Math.sign(e.deltaY);
        if (this.sniper) {
          if (dir < 0) this.zoomIdx = Math.min(2, this.zoomIdx + 1);
          else { if (this.zoomIdx === 0) this.setSniper(false); else this.zoomIdx--; }
        } else {
          if (dir < 0 && this.camDist <= 7.01) { this.setSniper(true); return; }
          this.camDist = PZ.clamp(this.camDist + dir * 2, 7, 30);
        }
      }, { passive: true });
      document.addEventListener('pointerlockchange', () => {
        if (this.touchUI) { $('clickToPlay').hidden = true; return; }
        if (this.state === 'playing' && !this.locked) { this.pause(); }
        $('clickToPlay').hidden = this.locked || this.state !== 'playing';
      });
      addEventListener('blur', () => { this.keys = {}; });
    }
    // cruise control: -2 full reverse … 0 stop … 4 full ahead
    shiftThrottle(dir) {
      const v = PZ.clamp((this.throttleLvl || 0) + dir, -2, 4);
      if (v !== this.throttleLvl) { this.throttleLvl = v; this.audio.ui('click'); }
    }
    toggleHelp() {
      const h = $('help'); h.hidden = !h.hidden;
      h.innerHTML = this.helpText();
    }
    helpText() {
      if (this.touchUI) return `<b>Left stick</b> drive and steer · <b>STOP</b> halt · <b>Right drag</b> aim<br><b>FIRE</b> shoot · <b>SCOPE</b> gunner sight · <b>AMMO</b> cycle shells<br><b>LOCK</b> target · <b>SMOKE</b> / <b>REPAIR</b> · <b>MAP</b> · <b>II</b> pause<br><span style="opacity:.7">Angle your hull ~30° to make plates thicker and bounce shells.</span>`;
      return `${this.settings.drive === 'cruise' ? '<b>W S</b> throttle up / down (holds speed) · <b>X</b> stop' : '<b>W S</b> hold to drive'} · <b>A D</b> steer<br><b>Mouse</b> aim · <b>LMB / Space</b> fire<br><b>RMB / Shift / wheel</b> gunner sight<br><b>C</b> hold — free look · <b>E</b> lock target<br><b>1 2 3</b> ammunition<br><b>R</b> repair · <b>F</b> extinguish · <b>G</b> smoke<br><b>M</b> map · <b>Tab</b> scores · <b>Esc</b> pause<br><span style="opacity:.7">Angle your hull ~30° to make<br>plates thicker and bounce shells.</span>`;
    }
    setSniper(on) {
      this.sniper = on;
      $('sight').hidden = !on;
      $('vignette').hidden = on;
      if (on) this.zoomIdx = Math.max(0, this.zoomIdx);
      if (this.player) this.player.root.visible = !on;
    }
    pause() {
      if (this.state !== 'playing') return;
      this.state = 'paused';
      $('pause').hidden = false;
      $('pauseHelp').innerHTML = this.helpText();
      $('pauseSub').textContent = this.mode === 'frontline' ? `Tickets ${Math.ceil(this.tickets[0])} : ${Math.ceil(this.tickets[1])}` : this.mode === 'survival' ? `Wave ${this.waves.n}` : 'Proving ground';
      this.audio.updateEngine(0, 0, 0, false);
      this.syncChrome();
    }
    resume() {
      $('pause').hidden = true;
      this.state = 'playing';
      this.clock.getDelta();
      this.syncChrome();
      this.requestLock();
    }
    leaveMatch() {
      this.clearTanks();
      for (const id of ['pause', 'respawn', 'results']) $(id).hidden = true;
      this.showMenu();
    }

    // ------------------------------------------------------------ events
    onPlayerFire(t) { this.shake = Math.max(this.shake, 0.25 + t.spec.gun.cal / 400); }
    onHit(shooter, target, res, point) {
      if (shooter && shooter.isPlayer && target !== shooter) {
        if (target.team === shooter.team) { this.hud.msg('Friendly vehicle!', 'warn'); return; }
        shooter.stats.hits++;
        const k = res.kind;
        if (k === 'pen') { shooter.stats.pens++; this.hud.msg('Penetration', 'pen'); }
        else if (k === 'hepen') { shooter.stats.pens++; this.hud.msg('HE penetration', 'pen'); }
        else if (k === 'ricochet') this.hud.msg('Ricochet', 'ric');
        else if (k === 'nopen') this.hud.msg('No penetration', 'bad');
        else if (k === 'he') this.hud.msg(res.dmg > 1 ? 'HE splash' : 'HE shattered', res.dmg > 1 ? 'pen' : 'bad');
        if (res.crits && res.crits.length) this.hud.msg(res.crits.join(' · '), 'ric', 2.6);
        if (this.mode === 'range' && res.r) {
          const r = res.r;
          const line = `${shooter.loadedAmmo ? '' : ''}${target.spec.short} · ${r.arm.label}: <b style="color:#e6e0cf">${Math.round(r.pen)}</b> vs ${Math.round(r.eff)} mm (${Math.round(r.ang)}°) → ${k.toUpperCase()}${res.dmg > 0 ? ' ' + Math.round(res.dmg) : ''}`;
          this.rangeLog.unshift(line); this.rangeLog.length = Math.min(this.rangeLog.length, 9);
          $('rangeLog').innerHTML = this.rangeLog.join('<br>');
        }
      }
      if (target.isPlayer && shooter && shooter !== target) {
        const a = Math.atan2(shooter.pos.x - target.pos.x, shooter.pos.z - target.pos.z);
        this.hud.hitFrom(a);
        const k = res.kind;
        this.hud.msg(k === 'pen' || k === 'hepen' ? 'We\'re hit!' : k === 'ricochet' ? 'Bounced!' : k === 'nopen' ? 'Armour held' : 'Explosion nearby', k === 'pen' || k === 'hepen' ? 'bad' : 'info');
        this.shake = Math.max(this.shake, k === 'pen' ? 0.8 : 0.45);
      }
    }
    onDamage(t, attacker, amount, cause, crits) {
      if (attacker && attacker.isPlayer && t !== attacker && amount >= 1) this.hud.floater(t.root.position.clone().add(new THREE.Vector3(0, 3.2, 0)), '-' + Math.round(amount), '#f2c35c');
      if (t.isPlayer && crits && crits.length) this.hud.msg(crits.map(c => c + (c === 'Fire' ? '!' : ' damaged')).join(' · '), 'warn', 2.8);
    }
    onKill(victim, killer, cause) {
      const how = cause === 'ammo' ? 'ammo-racked' : cause === 'fire' ? 'burned out' : cause === 'ram' ? 'rammed' : 'destroyed';
      if (killer && killer !== victim && killer.team !== victim.team) killer.stats.kills++;
      this.hud.kill(killer, victim, how);
      if (killer && killer.isPlayer && victim !== killer) { this.hud.msg('Target destroyed', 'kill', 3); this.audio.ui('cap'); }
      if (this.mode === 'frontline') this.tickets[victim.team] = Math.max(0, this.tickets[victim.team] - victim.spec.cost * 2.6); // a lost Tiger II costs more than a lost T-34
      if (this.mode === 'survival' && victim.team === 1) this.waves.score += 100 + victim.spec.br * 50;
      if (victim.isPlayer) this.playerDied(killer, cause);
    }
    playerDied(killer, cause) {
      this.setSniper(false);
      this.deathT = 0;
      this.hud.big('Vehicle destroyed', killer && killer !== this.player ? 'by ' + killer.spec.short + (cause === 'ammo' ? ' — ammunition detonation' : '') : cause, 4);
      this.audio.updateEngine(0, 0, 0, false);
    }
    playerRespawn() {
      if (this.mode !== 'frontline') return;
      if (this.respawnWait > 0) return;
      $('respawn').hidden = true;
      const spec = PZ.TANK[this.respawnPick || this.settings.tank];
      const old = this.player;
      let pos = null;
      const site = this.world.points.find(p => p.id === this.respawnSite);
      if (site && this.siteUsable(site, 0)) pos = this.pointSpawnPos(site, 0);
      else if (this.respawnSite !== 'base') this.hud.msg('Deploy site lost — deploying at base', 'warn', 2.5);
      this.spawnTank(spec, 0, pos || this.spawnPos(0, Math.floor(Math.random() * 6)), { player: true });
      if (site && pos) this.hud.msg('Deployed at ' + site.id + ' · ' + site.name, 'info', 2.2);
      this.camYaw = this.player.yaw;
      this.audio.stopEngine(); this.audio.startEngine(spec.hp);
      this.state = 'playing';
      this.syncChrome();
      this.requestLock();
      void old;
    }
    // ---- deploy sites: base or any village your side holds (not while it is being contested)
    siteUsable(p, team) { return p.owner === team && !p.contested; }
    sitesSignature() { return this.world.points.map(p => p.id + p.owner + (p.contested ? 'c' : '')).join(); }
    renderSites() {
      this.siteSig = this.sitesSignature();
      const box = $('rspSites'); box.innerHTML = '<span class="lbl">Deploy at</span>';
      const sites = [{ id: 'base', name: 'Main base', ok: true, note: 'always safe' }].concat(this.world.points.map(p => ({ id: p.id, name: p.id + ' · ' + p.name, ok: this.siteUsable(p, 0), note: p.owner !== 0 ? (p.owner === 1 ? 'enemy held' : 'neutral') : p.contested ? 'under attack' : 'held' })));
      if (!sites.find(s => s.id === this.respawnSite && s.ok)) this.respawnSite = 'base';
      for (const s of sites) {
        const b = document.createElement('button'); b.className = 'site' + (s.id === this.respawnSite ? ' on' : ''); b.disabled = !s.ok;
        b.innerHTML = `<b>${s.name}</b><span>${s.note}</span>`;
        b.onclick = () => { this.respawnSite = s.id; this.renderSites(); this.audio.ui('click'); };
        box.appendChild(b);
      }
    }
    pointSpawnPos(p, team) {
      const W = this.world, base = W.spawns[team], foe = W.spawns[1 - team];
      const back = Math.atan2(base.x - p.x, base.z - p.z);
      for (let k = 0; k < 80; k++) {
        const a = back + (Math.random() - 0.5) * (k < 40 ? 1.4 : 3), r = 22 + Math.random() * (k < 40 ? 40 : 70);
        const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        if (W.collideBuildings(x, z, 6) || W.normalAt(x, z).y < 0.9) continue;
        if (this.tanks.some(t => t.alive && Math.hypot(t.pos.x - x, t.pos.z - z) < 13)) continue;
        return { x, z, yaw: Math.atan2(foe.x - x, foe.z - z) };
      }
      return null;
    }
    showRespawn() {
      this.state = 'respawn';
      document.exitPointerLock && document.exitPointerLock();
      $('respawn').hidden = false;
      this.syncChrome();
      $('rspTitle').textContent = 'Vehicle lost';
      this.respawnWait = 6;
      this.respawnPick = this.respawnPick || this.player.spec.id;
      this.renderSites();
      const list = $('rspList'); list.innerHTML = '';
      const pool = PZ.TANKS.filter(t => this.settings.sides !== 'historical' || t.side === this.sideOf[0]);
      for (const t of pool) {
        const d = document.createElement('div'); d.className = 'card' + (t.id === this.respawnPick ? ' on' : '');
        d.innerHTML = `<div class="tier">${['', 'I', 'II', 'III', 'IV', 'V', 'VI'][t.br]}</div><div><div class="nm">${t.short}</div><div class="cl">${t.cls}</div></div><div class="gun">${t.gun.cal} mm</div>`;
        d.onclick = () => { this.respawnPick = t.id; list.querySelectorAll('.card').forEach(c => c.classList.remove('on')); d.classList.add('on'); };
        list.appendChild(d);
      }
    }
    endMatch(win, title, sub) {
      if (this.over) return;
      this.over = true;
      this.state = 'results';
      document.exitPointerLock && document.exitPointerLock();
      this.syncChrome();
      $('respawn').hidden = true;
      $('results').hidden = false;
      $('resTitle').textContent = title; $('resTitle').style.color = win ? 'var(--brass2)' : '#ff8a7a';
      $('resSub').textContent = sub;
      const p = this.tanks.filter(t => t.isPlayer);
      const st = p.reduce((a, t) => { for (const k in t.stats) a[k] = (a[k] || 0) + t.stats[k]; return a; }, {});
      const acc = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
      const pens = st.hits ? Math.round(st.pens / st.hits * 100) : 0;
      let body = `<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:14px">${[['Kills', st.kills || 0], ['Damage', Math.round(st.dmg || 0)], ['Shots', st.shots || 0], ['Hit rate', acc + '%'], ['Pen rate', pens + '%']].map(([a, b]) => `<div style="background:rgba(255,255,255,.04);padding:10px"><div style="font-size:10px;letter-spacing:.2em;color:var(--dim)">${a.toUpperCase()}</div><div style="font-size:24px;font-family:var(--mono)">${b}</div></div>`).join('')}</div>`;
      if (this.mode === 'frontline') { this.hud.scoreboard(true); body += $('scoreboard').innerHTML.replace(/^/, '<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">') + '</div>'; this.hud.scoreboard(false); }
      $('resBody').innerHTML = body;
      this.audio.updateEngine(0, 0, 0, false);
    }

    // ------------------------------------------------------------ spotting / smoke
    spottedFor(team, t) { return t.team === team ? 1 : t.spotted[team]; }
    addSmoke(pos, r, life) { this.smokes.push({ pos, r, t: life }); }
    smokeBlocks(a, b) {
      for (const s of this.smokes) {
        if (s.t <= 0) continue;
        const ab = b.clone().sub(a), l = ab.length(); ab.divideScalar(l);
        const u = PZ.clamp(s.pos.clone().sub(a).dot(ab), 0, l);
        if (a.clone().addScaledVector(ab, u).distanceTo(s.pos) < s.r * Math.min(1, s.t / 4)) return true;
      }
      return false;
    }
    canSee(s, e) {
      const W = this.world;
      const d = Math.hypot(s.pos.x - e.pos.x, s.pos.z - e.pos.z);
      if (d < 45) return true;
      let camo = e.camo + (Math.abs(e.speed) < 0.5 ? 0.1 : 0) + Math.min(0.3, W.foliageAtFast(e.pos.x, e.pos.z) * 0.1);
      if (e.revealT > 0) camo *= 0.3;
      const R = s.spec.view * (1 - camo);
      if (d > R) return false;
      const eye = s.pos.clone(); eye.y += s.model.T.deckY + s.model.T.turretTop + 0.4;
      const tTop = e.pos.clone(); tTop.y += e.model.T.deckY + e.model.T.turretTop * 0.7;
      const tMid = e.pos.clone(); tMid.y += e.model.T.deckY * 0.8;
      if (this.smokeBlocks(eye, tTop)) return false;
      if (d > 90 && W.foliageLine(eye, tTop) > 4.5) return false;
      return W.los(eye, tTop) || W.los(eye, tMid);
    }
    updateSpotting(dt) {
      this.spotAcc = (this.spotAcc || 0) + dt;
      for (const t of this.tanks) for (let k = 0; k < 2; k++) if (t.spotted[k] < 1e8) t.spotted[k] = Math.max(0, t.spotted[k] - dt);
      if (this.spotAcc < 0.25) return;
      this.spotAcc = 0;
      for (const e of this.tanks) {
        if (!e.alive) continue;
        const team = 1 - e.team;
        for (const s of this.tanks) {
          if (!s.alive || s.team !== team) continue;
          if (this.canSee(s, e)) {
            if (e.spotted[team] <= 0 && team === this.playerTeam && !e.waveTank && this.mode === 'frontline' && Math.random() < 0.3) this.audio.ui('warn');
            e.spotted[team] = Math.max(e.spotted[team], 2.5); e.lastSeenPos[team] = e.pos.clone(); break;
          }
        }
      }
    }

    // ------------------------------------------------------------ objectives
    updateObjectives(dt) {
      const W = this.world;
      for (const p of W.points) {
        const c = [0, 0];
        for (const t of this.tanks) if (t.alive && Math.hypot(t.pos.x - p.x, t.pos.z - p.z) < p.r) c[t.team]++;
        p.contested = c[0] > 0 && c[1] > 0;
        const rate = n => 100 / 26 * Math.pow(Math.min(n, 3), 0.75);
        const before = p.prog, ownerBefore = p.owner;
        if (c[0] && !c[1]) p.prog = Math.min(100, p.prog + rate(c[0]) * dt);
        else if (c[1] && !c[0]) p.prog = Math.max(-100, p.prog - rate(c[1]) * dt);
        else if (!c[0] && !c[1]) { const home = p.owner === 0 ? 100 : p.owner === 1 ? -100 : 0; p.prog = PZ.approach(p.prog, home, 4 * dt); }
        if (p.prog >= 100 && p.owner !== 0) p.owner = 0;
        else if (p.prog <= -100 && p.owner !== 1) p.owner = 1;
        else if ((p.owner === 0 && p.prog < 0) || (p.owner === 1 && p.prog > 0)) p.owner = -1;
        if (p.owner !== ownerBefore) {
          W.setPointVisual(p);
          if (p.owner === -1) this.hud.msg(`${p.id} · ${p.name} neutralised`, 'info');
          else { this.hud.msg(`${p.id} · ${p.name} ${p.owner === this.playerTeam ? 'captured' : 'lost'}`, p.owner === this.playerTeam ? 'pen' : 'bad', 3); this.audio.ui('cap'); for (const t of this.tanks) if (t.alive && t.team === p.owner && Math.hypot(t.pos.x - p.x, t.pos.z - p.z) < p.r) t.stats.caps++; }
        }
      }
      const own = [0, 0];
      for (const p of W.points) if (p.owner >= 0) own[p.owner]++;
      const diff = own[0] - own[1];
      if (diff > 0) this.tickets[1] -= diff * 0.42 * dt; else if (diff < 0) this.tickets[0] -= -diff * 0.42 * dt;
      this.tickets = this.tickets.map(v => Math.max(0, v));
      if (this.tickets[1] <= 0) this.endMatch(true, 'Victory', 'Enemy reserves exhausted');
      else if (this.tickets[0] <= 0) this.endMatch(false, 'Defeat', 'Our reserves are exhausted');
    }

    // ------------------------------------------------------------ main loop
    frame() {
      requestAnimationFrame(this.frame);
      let dt = Math.min(this.clock.getDelta(), 0.05);
      if (this.timeScale) dt *= this.timeScale;
      if (this.state === 'menu' || this.state === 'boot' || (this.state === 'loading' && !this.world)) { this.renderHangar(dt); return; }
      if (this.state === 'loading') return;
      const live = this.state === 'playing' || this.state === 'respawn' || this.state === 'results';
      if (live) { const n = Math.max(1, Math.ceil(dt / 0.034)); for (let i = 0; i < n; i++) this.step(dt / n); }
      this.render(live ? dt : 0);
    }
    renderHangar(dt) {
      if (!this.hTank) return;
      if (this.hDrag === null) this.hRot += dt * 0.12;
      this.hTank.root.rotation.y = this.hRot;
      const d = this.hcamDist || 16;
      this.hcam.position.set(d * 0.62, d * 0.3, d * 0.78);
      this.hcam.lookAt(0, 1.1, 0);
      // shift tank toward screen centre (left/right panels)
      this.renderer.render(this.hscene, this.hcam);
    }
    step(dt) {
      this.time += dt;
      const p = this.player;
      // player controls
      if (p && p.alive && this.state === 'playing') {
        const k = this.keys;
        const touchDrive = this.touch && this.touch.applyDrive(p);
        if (!touchDrive) {
          if (this.settings.drive === 'cruise') {
            // holding W/S keeps stepping the throttle
            for (const [key, dir] of [['KeyW', 1], ['KeyS', -1]]) {
              if (k[key]) { this.holdT[key] = (this.holdT[key] || 0) + dt; if (this.holdT[key] > 0.45) { this.holdT[key] -= 0.22; this.shiftThrottle(dir); } }
              else this.holdT[key] = 0;
            }
            p.ctrl.throttle = Game.THROTTLE[this.throttleLvl + 2];
          } else p.ctrl.throttle = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
          p.ctrl.steer = (k.KeyA ? 1 : 0) - (k.KeyD ? 1 : 0);
        } else if (this.settings.drive === 'cruise' && (k.KeyW || k.KeyS || k.KeyX)) {
          for (const [key, dir] of [['KeyW', 1], ['KeyS', -1]]) {
            if (k[key]) { this.holdT[key] = (this.holdT[key] || 0) + dt; if (this.holdT[key] > 0.45) { this.holdT[key] -= 0.22; this.shiftThrottle(dir); } }
            else this.holdT[key] = 0;
          }
          p.ctrl.throttle = Game.THROTTLE[this.throttleLvl + 2];
        }
        if (this.touch && this.touch.fireHeld) p.ctrl.fire = true;
        p.ctrl.holdTurret = !!k.KeyC;
        if (p.spec.casemate && !p.ctrl.steer && !p.ctrl.holdTurret && Math.abs(p.aimYawErr || 0) > p.spec.gunYaw * D * 0.92 && Math.abs(p.speed) < 2) p.ctrl.steer = Math.sign(p.aimYawErr) * 0.7;
      } else if (p) { p.ctrl.throttle = 0; p.ctrl.steer = 0; p.ctrl.fire = false; }
      // AI
      for (const t of this.tanks) if (t.ai && t.alive) {
        if (this.mode === 'range' && t.ai.rangeA && !t.ai.passive && Math.hypot(t.pos.x - t.ai.dest.x, t.pos.z - t.ai.dest.z) < 25) t.ai.dest = t.ai.dest === t.ai.rangeA ? t.ai.rangeB : t.ai.rangeA;
        t.ai.update(dt);
      }
      // physics
      for (const t of this.tanks) t.update(dt);
      this.tankCollisions(dt);
      this.combat.update(dt);
      this.updateSpotting(dt);
      for (const s of this.smokes) s.t -= dt;
      this.smokes = this.smokes.filter(s => s.t > 0);
      if (this.mode === 'frontline' && !this.over) { this.updateObjectives(dt); this.updateRespawns(dt); }
      if (this.mode === 'survival' && !this.over) this.updateSurvival(dt);
      if (this.mode === 'range') for (const t of this.tanks) if (t !== p) t.spotted[0] = 1e9;
      // death flow
      if (p && !p.alive && !this.over) {
        this.deathT += dt;
        if (this.mode === 'frontline' && this.deathT > 3 && this.state === 'playing') this.showRespawn();
        if (this.mode === 'survival' && this.deathT > 3.5) this.endMatch(false, 'The line has fallen', `Survived ${this.waves.n - 1} waves · score ${this.waves.score}`);
        if (this.mode === 'range' && this.deathT > 2) { const sp = p.spec; this.tanks.splice(this.tanks.indexOf(p), 1); p.dispose(); this.spawnTank(sp, 0, this.rangeStart, { player: true }); }
      }
      if (this.state === 'respawn') {
        this.respawnWait = Math.max(0, this.respawnWait - dt);
        $('btnDeploy2').disabled = this.respawnWait > 0;
        $('btnDeploy2').textContent = this.respawnWait > 0 ? `Deploy in ${Math.ceil(this.respawnWait)}` : 'Deploy';
        if ((this.siteSig || '') !== this.sitesSignature()) this.renderSites();
        $('rspSub').textContent = `Tickets ${Math.ceil(this.tickets[0])} : ${Math.ceil(this.tickets[1])} — choose your next vehicle`;
      }
      // wreck cleanup
      const wrecks = this.tanks.filter(t => !t.alive && !t.isPlayer && !t.prop);
      if (wrecks.length > 14) { const w = wrecks.sort((a, b) => b.deadT - a.deadT)[0]; w.dispose(); this.tanks.splice(this.tanks.indexOf(w), 1); }
    }
    updateRespawns(dt) {
      for (const t of [...this.tanks]) {
        if (t.alive || t.isPlayer || t.respawned || !t.ai) continue;
        if (t.deadT > 9) {
          t.respawned = true;
          // reinforce with a tank of similar value so each side keeps its strength
          const pbr = PZ.TANK[this.settings.tank].br;
          const all = PZ.TANKS.filter(s => (this.settings.sides !== 'historical' || s.side === this.sideOf[t.team]) && s.br <= pbr + 1 && s.br >= pbr - 2 && (s.cost < 8.5 || this.tanks.filter(o => o.alive && o.team === t.team && o.spec.cost >= 8.5).length < 2));
          if (!all.length) all.push(t.spec);
          const near = all.filter(s => Math.abs(s.cost - t.spec.cost) <= 1.5);
          const pool = near.length ? near : all;
          // AI crews also reinforce held villages: prefer the held point nearest the enemy base
          let pos = null;
          const enemyBase = this.world.spawns[1 - t.team];
          const held = this.world.points.filter(p => this.siteUsable(p, t.team)).sort((a, b) => Math.hypot(a.x - enemyBase.x, a.z - enemyBase.z) - Math.hypot(b.x - enemyBase.x, b.z - enemyBase.z));
          if (held.length && Math.random() < 0.55) pos = this.pointSpawnPos(held[0], t.team);
          this.spawnTank(pool[Math.floor(Math.random() * pool.length)], t.team, pos || this.spawnPos(t.team, Math.floor(Math.random() * 8)));
        }
      }
    }
    updateSurvival(dt) {
      const W = this.waves, p = this.player, v = this.world.villages[1];
      const alive = this.tanks.filter(t => t.alive && t.team === 1).length;
      if (alive === 0) {
        if (W.breakT === undefined || W.breakT <= 0 && W.inWave) { W.inWave = false; W.breakT = 18; if (W.n > 0) { this.hud.big('Wave ' + W.n + ' repelled', 'Repair and rearm at the church', 4); this.waves.score += 250 * W.n; } }
        W.breakT -= dt;
        if (W.breakT <= 0 && !W.inWave) { W.inWave = true; this.startWave(); }
      }
      $('waveTitle').textContent = W.inWave ? 'Wave ' + W.n : W.n ? 'Next wave in ' + Math.ceil(Math.max(0, W.breakT)) : 'Get ready';
      $('waveSub').textContent = `Score ${W.score} · ${alive} hostile${alive === 1 ? '' : 's'}`;
      // repair zone
      if (p && p.alive && Math.hypot(p.pos.x - v.x, p.pos.z - v.z) < 60 && !this.tanks.some(t => t.alive && t.team === 1 && t.pos.distanceTo(p.pos) < 180)) {
        p.hp = Math.min(p.spec.hpMax, p.hp + p.spec.hpMax * 0.04 * dt);
        for (const a of p.ammo) a.count = Math.min(a.def.count, a.count + a.def.count * 0.08 * dt);
        for (const a of p.ammo) a.count = Math.floor(a.count * 100) / 100;
        for (const k in p.modules) if (p.modules[k] > 0) p.modules[k] = Math.min(1, p.modules[k] + 0.2 * dt);
        p.repairKit = 2; p.ext = 1; p.smokeCharges = 2;
      }
      for (const a of (p ? p.ammo : [])) a.countDisp = Math.floor(a.count);
    }
    tankCollisions(dt) {
      const T = this.tanks;
      for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
        const a = T[i], b = T[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
        const R = (a.halfW + b.halfW) * 0.5 + (a.halfL + b.halfL) * 0.35;
        if (d > R + 2 || d < 1e-3) continue;
        // approximate each hull by 3 circles along its axis
        let pen = 0, nx = 0, nz = 0;
        for (const oa of [-0.6, 0, 0.6]) for (const ob of [-0.6, 0, 0.6]) {
          const ax = a.pos.x + Math.sin(a.yaw) * a.halfL * oa, az = a.pos.z + Math.cos(a.yaw) * a.halfL * oa;
          const bx = b.pos.x + Math.sin(b.yaw) * b.halfL * ob, bz = b.pos.z + Math.cos(b.yaw) * b.halfL * ob;
          const ddx = bx - ax, ddz = bz - az, dd = Math.hypot(ddx, ddz), rr = (a.halfW + b.halfW) * 0.92;
          if (dd < rr && rr - dd > pen) { pen = rr - dd; nx = ddx / (dd || 1); nz = ddz / (dd || 1); }
        }
        if (pen <= 0) continue;
        const ma = a.alive ? a.spec.mass : a.spec.mass * 3, mb = b.alive ? b.spec.mass : b.spec.mass * 3;
        const wa = mb / (ma + mb), wb = ma / (ma + mb);
        a.pos.x -= nx * pen * wa; a.pos.z -= nz * pen * wa; b.pos.x += nx * pen * wb; b.pos.z += nz * pen * wb;
        const rel = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
        if (rel < -3.5 && a.alive && b.alive) {
          const imp = -rel;
          const dmgA = (imp - 3) * 9 * mb / ma, dmgB = (imp - 3) * 9 * ma / mb;
          if (a.team !== b.team) { a.damage(dmgA, b, 'ram'); b.damage(dmgB, a, 'ram'); }
          this.audio.impact(a.pos.clone().add(b.pos).multiplyScalar(0.5), 'nopen', 120, a.isPlayer || b.isPlayer);
        }
        a.speed *= 0.6; b.speed *= 0.6;
      }
    }

    // ------------------------------------------------------------ camera, aim, render
    updateCamera(dt) {
      const p = this.player, cam = this.camera, W = this.world;
      if (!p) return;
      const look = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(this.camPitch), -Math.sin(this.camPitch), Math.cos(this.camYaw) * Math.cos(this.camPitch));
      const zooms = [2.5, 5, 8];
      if (this.sniper && p.alive) {
        this.zoom = zooms[this.zoomIdx];
        cam.fov = 2 * Math.atan(Math.tan(27.5 * D) / this.zoom) / D;
        const sightPos = p.model.gun.localToWorld(new THREE.Vector3(p.spec.nation === 'DE' ? 0.35 : -0.35, 0.18, 0.3));
        cam.position.copy(sightPos);
      } else {
        this.zoom = 1;
        cam.fov = PZ.lerp(cam.fov, 55, 1 - Math.exp(-dt * 12));
        const focus = p.alive ? p.model.turret.getWorldPosition(new THREE.Vector3()) : p.root.position.clone();
        focus.y += p.alive ? 1.6 : 2.5;
        if (!p.alive) this.camYaw += dt * 0.15;
        const dist = p.alive ? this.camDist : Math.max(this.camDist, 16);
        const pos = focus.clone().addScaledVector(look, -dist);
        pos.y += dist * 0.1;
        const gh = W.heightAt(pos.x, pos.z) + 1.4;
        if (pos.y < gh) pos.y = gh;
        cam.position.copy(pos);
      }
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 1.8);
        const s = this.shake * this.shake * (this.sniper ? 0.02 : 0.25);
        cam.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s));
      }
      cam.updateProjectionMatrix();
      cam.lookAt(cam.position.clone().add(look));
      this.audio.setListener(cam.position, this.camYaw);
    }
    // centre-of-hull aim point (what assist and lock aim at)
    tankAimPoint(t) { return t.model.body.localToWorld(new THREE.Vector3(0, t.model.T.deckY * 0.72, 0)); }
    // nearest spotted enemy to the screen centre within radiusPx
    screenTarget(radiusPx, needLos) {
      const p = this.player, cam = this.camera, vs = PZ.viewSize(), W = vs.w, H = vs.h;
      let best = null, bd = radiusPx;
      for (const t of this.tanks) {
        if (!t.alive || t.team === p.team || this.spottedFor(p.team, t) <= 0) continue;
        const c = this.tankAimPoint(t), pr = c.clone().project(cam);
        if (pr.z > 1) continue;
        const dx = pr.x * W / 2, dy = pr.y * H / 2, dd = Math.hypot(dx, dy);
        if (dd < bd && (!needLos || this.world.los(cam.position, c))) { bd = dd; best = t; }
      }
      return best;
    }
    toggleLock() {
      const p = this.player; if (!p || !p.alive) return;
      if (this.lockTarget) { this.lockTarget = null; this.hud.msg('Lock released', 'info', 1.2); return; }
      const t = this.screenTarget(170, false);
      if (t) { this.lockTarget = t; this.hud.msg('Locked: ' + t.spec.short, 'ric', 1.6); this.audio.ui('click'); }
      else this.hud.msg('No target near crosshair', 'info', 1.2);
    }
    computeAim() {
      const p = this.player; if (!p || !p.alive) { this.gunMarker = null; return; }
      const cam = this.camera, W = this.world;
      const o = cam.position.clone(), d = new THREE.Vector3(); cam.getWorldDirection(d);
      let best = 2500;
      const tt = W.rayTerrain(o, d, 2500);
      if (tt >= 0) best = tt;
      const end = o.clone().addScaledVector(d, best);
      const bh = W.segBuildings(o, end);
      if (bh) best *= bh.t;
      let target = null;
      for (const t of this.tanks) {
        if (t === p) continue;
        const c = t.root.position;
        const toC = c.clone().add(new THREE.Vector3(0, 1.5, 0)).sub(o);
        const along = toC.dot(d);
        if (along < 0 || along > best + 5) continue;
        if (toC.clone().addScaledVector(d, -along).length() > t.model.T.radius + 1) continue;
        const h = PZ.hitTank(t, o, o.clone().addScaledVector(d, best));
        if (h) { best *= h.t; target = t; }
      }
      let aim = o.clone().addScaledVector(d, Math.max(best, 12));
      // ---- aim assist: target lock (E), magnet snap, automatic lead
      const df = this.diff || PZ.DIFF.regular;
      if (this.lockTarget && (!this.lockTarget.alive || this.spottedFor(p.team, this.lockTarget) <= 0)) { this.lockTarget = null; this.hud.msg('Lock lost', 'info', 1.4); }
      let assist = this.lockTarget;
      if (!assist && !(target && target.team !== p.team) && df.magnet > 0) assist = this.screenTarget(df.magnet * (this.sniper ? 1.5 : 1), true);
      this.assistTarget = assist;
      if (assist) { aim = this.tankAimPoint(assist); target = assist; }
      if (target && target.alive && target.team !== p.team && df.lead && target.vel.lengthSq() > 0.5) {
        const mp = p.muzzlePos(new THREE.Vector3()), v = p.loadedAmmo.v, base = aim.clone();
        for (let k = 0; k < 2; k++) { const tf = mp.distanceTo(aim) / v; aim = base.clone().addScaledVector(target.vel, tf); }
        this.leading = true;
      } else this.leading = false;
      p.ctrl.aim = aim;
      this.aimDist = p.muzzlePos(new THREE.Vector3()).distanceTo(aim);
      this.aimTarget = target;
      // predicted impact of the gun as currently laid
      const pos = p.muzzlePos(new THREE.Vector3());
      const am = p.loadedAmmo;
      const vel = p.gunDirection(new THREE.Vector3()).multiplyScalar(am.v);
      const step = 1 / 60;
      let hitP = null, hitInfo = null, dist = 0;
      const p1 = new THREE.Vector3();
      for (let i = 0; i < 300 && !hitP; i++) {
        vel.y -= PZ.GRAV * step;
        p1.copy(pos).addScaledVector(vel, step);
        const seg = pos.distanceTo(p1);
        if (p1.y < W.heightAt(p1.x, p1.z)) { hitP = p1.clone(); break; }
        for (const t of this.tanks) {
          if (t === p) continue;
          const c = t.root.position; if (Math.abs(c.x - p1.x) > 12 || Math.abs(c.z - p1.z) > 12) continue;
          const h = PZ.hitTank(t, pos, p1);
          if (h) { hitP = h.point; hitInfo = { t, h, dist: dist + seg * h.t, dir: vel.clone().normalize() }; break; }
        }
        if (!hitP && i % 3 === 0) { const b = W.segBuildings(pos.clone().addScaledVector(vel, -step * 2), p1); if (b) { hitP = p1.clone(); break; } }
        dist += seg; pos.copy(p1);
      }
      this.gunMarker = hitP || pos.clone();
      this.penColor = null; this.penText = '';
      if (hitInfo && hitInfo.t.alive && hitInfo.t.team !== p.team) {
        const r = PZ.evalPen(am, p.spec.gun.cal, hitInfo.dist, hitInfo.t, hitInfo.h, hitInfo.dir);
        if (r.type === 'HE') { this.penColor = r.pens ? '#7bd36b' : '#f2a03c'; this.penText = `HE ${r.pens ? 'pen' : 'splash'} · ${Math.round(r.eff)} mm`; }
        else if (r.ricochet) { this.penColor = '#ff5a48'; this.penText = `RICOCHET ${Math.round(r.ang)}°`; }
        else {
          const k = r.pen / r.eff;
          this.penColor = k > 1.1 ? '#7bd36b' : k > 0.92 ? '#f2d03c' : '#ff5a48';
          this.penText = `${Math.round(r.pen)} / ${Math.round(r.eff)} mm · ${r.arm.label}`;
        }
      } else if (hitInfo && hitInfo.t.team === p.team && hitInfo.t.alive) { this.penColor = this.allyCol; this.penText = 'Friendly'; }
    }
    render(dt) {
      if (!this.world) return;
      this.updateCamera(dt);
      this.computeAim();
      const focus = this.player ? this.player.root.position : new THREE.Vector3();
      this.world.update(dt, focus, this.camera.position);
      this.fx.setScale(innerHeight * this.renderer.getPixelRatio(), this.camera.fov);
      this.fx.update(dt, this.camera.position);
      const p = this.player;
      if (p) {
        this.audio.updateEngine(p.rpm, p.engineLoad, p.speed, p.alive && this.state === 'playing');
        // exhaust & dust
        if (p.alive || true) for (const t of this.tanks) {
          if (!t.alive) continue;
          const sp = Math.abs(t.speed);
          if (sp > 2 && Math.random() < dt * sp * 1.2 && t.pos.distanceTo(this.camera.position) < 600) {
            const rear = t.root.position.clone().add(new THREE.Vector3(-Math.sin(t.yaw) * t.halfL * 0.9 * Math.sign(t.speed), 0.3, -Math.cos(t.yaw) * t.halfL * 0.9 * Math.sign(t.speed)));
            for (const s of [-1, 1]) this.fx.trackDust(rear.clone().add(new THREE.Vector3(Math.cos(t.yaw) * t.halfW * 0.8 * s, 0, -Math.sin(t.yaw) * t.halfW * 0.8 * s)), sp, this.world.roadDist(t.pos.x, t.pos.z) < 5 ? [0.62, 0.56, 0.46] : [0.5, 0.48, 0.38]);
          }
          if (Math.random() < dt * (2 + t.engineLoad * 6) && t.pos.distanceTo(this.camera.position) < 250) {
            const ex = t.model.body.localToWorld(new THREE.Vector3(0.4, t.model.T.deckY + 0.2, t.model.T.zMin + 0.3));
            this.fx.exhaust(ex, new THREE.Vector3(-Math.sin(t.yaw), 0, -Math.cos(t.yaw)), t.engineLoad);
          }
        }
      }
      if (this.hud) this.hud.update(dt);
      if (this.touch) this.touch.updateButtons();
      this.renderer.render(this.scene, this.camera);
    }
  }

  // ------------------------------------------------------------ boot
  window.addEventListener('load', () => {
    try {
      const g = window.game = new Game();
      // pre-build vehicle templates so the hangar is instant
      setTimeout(() => {
        for (const t of PZ.TANKS) PZ.tankTemplate(t);
        g.showMenu();
        const q = new URLSearchParams(location.search);
        if (q.get('auto')) { // test hook: ?auto=frontline&tank=tiger1
          g.settings.mode = q.get('auto'); if (q.get('tank')) g.settings.tank = q.get('tank'); if (q.get('quality')) g.settings.quality = q.get('quality'); if (q.get('time')) g.settings.time = q.get('time'); if (q.get('diff')) g.settings.difficulty = q.get('diff'); if (q.get('map')) g.settings.map = q.get('map'); if (q.get('touch')) g.settings.touch = q.get('touch') === '0' || q.get('touch') === 'off' ? 'off' : 'on'; if (q.get('drive')) g.settings.drive = q.get('drive');
          g.startMatch();
        }
        window.__ready = true;
      }, 20);
    } catch (e) { console.error(e); $('loadingText').textContent = 'Error: ' + e.message; }
  });
  Game.THROTTLE = [-1, -0.5, 0, 0.25, 0.5, 0.75, 1];
  Game.THROTTLE_LABEL = ['REV', '½ REV', 'STOP', '¼', '½', '¾', 'FULL'];
  PZ.Game = Game;
})();
