// ===== textures.js — procedural canvas textures (camouflage, tracks, buildings, sprites) =====
'use strict';
PZ.tex = {};
(function () {
  const T = PZ.tex;
  const cache = {};
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function toTex(c, { repeat = true, srgb = false, aniso = 4, mip = true } = {}) {
    const t = new THREE.CanvasTexture(c);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = aniso;
    if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    return t;
  }
  T.toTex = toTex;
  // draw fn at all 9 wrap offsets for seamless tiling
  function wrapDraw(size, fn) { for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) fn(ox * size, oy * size); }
  function blobPath(ctx, r, cx, cy, rad, irregular = 0.45, pts = 11) {
    ctx.beginPath();
    const ph = r() * 10;
    const radii = [];
    for (let i = 0; i < pts; i++) radii.push(rad * (1 - irregular / 2 + r() * irregular));
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2 + ph;
      const rr = radii[i % pts];
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.8;
      if (i === 0) ctx.moveTo(x, y);
      else {
        const pa = ((i - 0.5) / pts) * Math.PI * 2 + ph, pr = (rr + radii[(i - 1) % pts]) * 0.55;
        ctx.quadraticCurveTo(cx + Math.cos(pa) * pr * 1.15, cy + Math.sin(pa) * pr * 0.92, x, y);
      }
    }
    ctx.closePath();
  }
  function speckle(ctx, r, size, n, color, alpha, smin, smax) {
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = alpha * (0.4 + r() * 0.6);
      const s = smin + r() * (smax - smin);
      ctx.fillRect(r() * size, r() * size, s, s * (0.5 + r()));
    }
    ctx.globalAlpha = 1;
  }

  // ---------- CAMOUFLAGE ----------
  const SCHEMES = {
    grau: { base: '#50565a', cols: [], style: 'plain', mottle: ['#5c6266', '#454a4d'] },
    stripes: { base: '#bba25f', cols: ['#55603a', '#6d4430'], style: 'spray', mottle: ['#c4ad6c', '#a8904f'] },
    tiger: { base: '#bea562', cols: ['#5a6338'], style: 'bands', mottle: ['#c8b170', '#a88f50'] },
    ambush: { base: '#b9a05c', cols: ['#4d5a34', '#6a402b'], style: 'ambush', mottle: ['#c3ab68', '#a48b4d'] },
    su: { base: '#4c5634', cols: [], style: 'plain', mottle: ['#56603b', '#424b2c'] },
    us: { base: '#515335', cols: [], style: 'plain', mottle: ['#5b5d3c', '#46482d'] },
    uk: { base: '#55553a', cols: ['#3e3f2b'], style: 'mickey', mottle: ['#5f5f42', '#494a32'] },
  };
  T.camo = function (name) {
    if (cache['camo_' + name]) return cache['camo_' + name];
    const S = SCHEMES[name] || SCHEMES.grau;
    const size = 512, c = canvas(size, size), ctx = c.getContext('2d');
    const r = PZ.rng(name.length * 7919 + name.charCodeAt(0) * 31);
    ctx.fillStyle = S.base; ctx.fillRect(0, 0, size, size);
    // soft mottling of base
    ctx.filter = 'blur(10px)';
    for (let i = 0; i < 60; i++) {
      const col = S.mottle[i % 2], x = r() * size, y = r() * size, rad = 20 + r() * 60;
      ctx.globalAlpha = 0.35;
      wrapDraw(size, (ox, oy) => { ctx.fillStyle = col; blobPath(ctx, r, x + ox, y + oy, rad); ctx.fill(); });
    }
    ctx.globalAlpha = 1;
    if (S.style === 'spray') {
      ctx.filter = 'blur(7px)';
      for (let i = 0; i < 16; i++) {
        const col = S.cols[i % S.cols.length];
        const x0 = r() * size, y0 = r() * size, ang = (r() - 0.5) * 1.2 + (i % 2 ? 0.8 : -0.3), len = 160 + r() * 200, wid = 18 + r() * 22;
        wrapDraw(size, (ox, oy) => {
          ctx.strokeStyle = col; ctx.lineWidth = wid; ctx.lineCap = 'round'; ctx.beginPath();
          ctx.moveTo(x0 + ox, y0 + oy);
          ctx.bezierCurveTo(x0 + ox + Math.cos(ang) * len * 0.3 + 40, y0 + oy + Math.sin(ang) * len * 0.3 - 30, x0 + ox + Math.cos(ang) * len * 0.7 - 30, y0 + oy + Math.sin(ang) * len * 0.7 + 40, x0 + ox + Math.cos(ang) * len, y0 + oy + Math.sin(ang) * len);
          ctx.stroke();
        });
      }
    } else if (S.style === 'bands') {
      ctx.filter = 'blur(5px)';
      for (let i = 0; i < 9; i++) {
        const y0 = (i / 9) * size + r() * 30, wid = 20 + r() * 18;
        wrapDraw(size, (ox, oy) => {
          ctx.strokeStyle = S.cols[0]; ctx.lineWidth = wid; ctx.beginPath();
          for (let x = -40; x <= size + 40; x += 16) {
            const y = y0 + Math.sin(x * 0.02 + i) * 26 + Math.sin(x * 0.051 + i * 3) * 10;
            if (x === -40) ctx.moveTo(x + ox, y + oy); else ctx.lineTo(x + ox, y + oy);
          }
          ctx.stroke();
        });
      }
    } else if (S.style === 'ambush') {
      ctx.filter = 'blur(1.2px)';
      for (let i = 0; i < 26; i++) {
        const col = S.cols[i % 2], x = r() * size, y = r() * size, rad = 30 + r() * 55;
        wrapDraw(size, (ox, oy) => { ctx.fillStyle = col; blobPath(ctx, r, x + ox, y + oy, rad, 0.7, 9); ctx.fill(); });
      }
      // ambush dots
      ctx.filter = 'blur(0.6px)';
      for (let i = 0; i < 170; i++) {
        const x = r() * size, y = r() * size, rad = 2 + r() * 2.5;
        const col = r() < 0.55 ? S.base : S.cols[0];
        wrapDraw(size, (ox, oy) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + ox, y + oy, rad, 0, 7); ctx.fill(); });
      }
    } else if (S.style === 'mickey') {
      ctx.filter = 'blur(2px)';
      for (let i = 0; i < 10; i++) {
        const x = r() * size, y = r() * size, rad = 26 + r() * 30;
        wrapDraw(size, (ox, oy) => { ctx.fillStyle = S.cols[0]; ctx.globalAlpha = 0.6; blobPath(ctx, r, x + ox, y + oy, rad, 0.5, 8); ctx.fill(); });
      }
      ctx.globalAlpha = 1;
    }
    ctx.filter = 'none';
    // weathering: chips, grime streaks, fine noise
    speckle(ctx, r, size, 1400, '#2a2a22', 0.35, 1, 3);
    speckle(ctx, r, size, 500, '#d8d0b0', 0.12, 1, 2);
    ctx.globalAlpha = 0.07;
    for (let i = 0; i < 140; i++) {
      const x = r() * size, y = r() * size, h = 30 + r() * 120;
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, 'rgba(30,26,18,0)'); g.addColorStop(0.3, 'rgba(30,26,18,1)'); g.addColorStop(1, 'rgba(30,26,18,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y, 1 + r() * 3, h);
    }
    ctx.globalAlpha = 1;
    const id = ctx.getImageData(0, 0, size, size), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 12; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    ctx.putImageData(id, 0, 0);
    return cache['camo_' + name] = toTex(c, { aniso: 8 });
  };

  // ---------- generic grayscale tileable noise ----------
  T.noise = function () {
    if (cache.noise) return cache.noise;
    const size = 256, c = canvas(size, size), ctx = c.getContext('2d');
    const n = PZ.makeNoise(99);
    const id = ctx.createImageData(size, size), d = id.data;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      // tileable fbm via torus mapping
      const a = (x / size) * Math.PI * 2, b = (y / size) * Math.PI * 2;
      const v = n.fbm(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + Math.cos(b) * 1.6 * 0.0 + Math.sin(b) * 0.0, 1) * 0.0;
      const u = 0.5 + 0.5 * (n.fbm((x / size) * 8, (y / size) * 8, 4) * 0.5 + v);
      const i = (y * size + x) * 4;
      const val = PZ.clamp(u * 255, 0, 255);
      d[i] = d[i + 1] = d[i + 2] = val; d[i + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    // smooth the seams by blending wrapped copy
    ctx.globalAlpha = 0.5; ctx.drawImage(c, size / 2, size / 2); ctx.drawImage(c, -size / 2, -size / 2); ctx.drawImage(c, size / 2, -size / 2); ctx.drawImage(c, -size / 2, size / 2); ctx.globalAlpha = 1;
    return cache.noise = toTex(c);
  };

  // ---------- track links ----------
  // canvas: u across track width, v along length (2 links per tile)
  T.track = function (style) {
    const key = 'track_' + style;
    if (cache[key]) return cache[key];
    const W = 128, H = 128, c = canvas(W, H), ctx = c.getContext('2d');
    ctx.fillStyle = '#26231f'; ctx.fillRect(0, 0, W, H);
    for (let k = 0; k < 2; k++) {
      const y0 = k * 64;
      if (style === 'rubber') {
        // US T66/T80 style: steel link with rubber chevron/block
        ctx.fillStyle = '#2b2925'; ctx.fillRect(4, y0 + 4, W - 8, 54);
        ctx.fillStyle = '#121212'; ctx.fillRect(10, y0 + 12, W / 2 - 18, 38); ctx.fillRect(W / 2 + 8, y0 + 12, W / 2 - 18, 38);
        ctx.fillStyle = '#4a4640'; ctx.fillRect(W / 2 - 6, y0 + 2, 12, 60);
      } else {
        // steel cast link with grousers
        const g = ctx.createLinearGradient(0, y0, 0, y0 + 64);
        g.addColorStop(0, '#3d3832'); g.addColorStop(0.5, '#57504a'); g.addColorStop(1, '#2c2824');
        ctx.fillStyle = g; ctx.fillRect(2, y0 + 3, W - 4, 56);
        // grouser bar
        ctx.fillStyle = '#6e665d'; ctx.fillRect(4, y0 + 24, W - 8, 9);
        ctx.fillStyle = '#1c1a17'; ctx.fillRect(4, y0 + 33, W - 8, 3);
        if (style === 'soviet') { ctx.fillStyle = '#5c544c'; for (let i = 0; i < 5; i++) ctx.fillRect(10 + i * 24, y0 + 8, 10, 12); }
        // center guide horn (alternating)
        if (k === 0 || style === 'german') { ctx.fillStyle = '#7a7168'; ctx.fillRect(W / 2 - 7, y0 + 10, 14, 40); }
        // pins
        ctx.fillStyle = '#8c8378'; ctx.fillRect(0, y0 + 59, W, 3);
      }
      ctx.fillStyle = '#0d0c0b'; ctx.fillRect(0, y0 + 62, W, 2);
    }
    // mud & polish
    const r = PZ.rng(style.length * 77);
    speckle(ctx, r, 128, 400, '#5c4c38', 0.5, 1, 4);
    return cache[key] = c; // return canvas; each tank side makes own texture
  };

  // ---------- ground detail ----------
  T.groundDetail = function () {
    if (cache.ground) return cache.ground;
    const size = 512, c = canvas(size, size), ctx = c.getContext('2d');
    const r = PZ.rng(4242);
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(0, 0, size, size);
    ctx.filter = 'blur(6px)';
    for (let i = 0; i < 90; i++) {
      const x = r() * size, y = r() * size, rad = 20 + r() * 50, v = 170 + r() * 70;
      wrapDraw(size, (ox, oy) => { ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.globalAlpha = 0.5; blobPath(ctx, r, x + ox, y + oy, rad); ctx.fill(); });
    }
    ctx.filter = 'none'; ctx.globalAlpha = 1;
    // grass strokes
    for (let i = 0; i < 9000; i++) {
      const x = r() * size, y = r() * size, l = 3 + r() * 7, a = -Math.PI / 2 + (r() - 0.5) * 0.9, v = 120 + r() * 135;
      ctx.strokeStyle = `rgba(${v},${v + 6},${v - 10},0.55)`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    speckle(ctx, r, size, 2500, '#6a6a6a', 0.4, 1, 3);
    speckle(ctx, r, size, 1200, '#f0f0f0', 0.3, 1, 2);
    return cache.ground = toTex(c, { aniso: 8 });
  };

  // ---------- building textures ----------
  T.wall = function (variant) {
    const key = 'wall' + variant;
    if (cache[key]) return cache[key];
    const W = 512, H = 256, c = canvas(W, H), ctx = c.getContext('2d'); // 8m x 4m
    const r = PZ.rng(variant * 1337 + 11);
    // 0-4: German plaster / half-timber · 5: whitewashed Ukrainian khata · 6: Ardennes fieldstone
    const bases = ['#d9cfb6', '#cdbf9c', '#c9c4b8', '#d4c3a3', '#bfae8f', '#e8e6de', '#8e8a80'];
    const base = bases[variant % bases.length];
    const timber = variant === 2 || variant === 4;
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    if (variant === 6) { // coursed fieldstone
      for (let row = 0; row < 14; row++) { let x = (row % 2) * -14; while (x < W) { const w = 22 + r() * 30, v = r(); ctx.fillStyle = `rgb(${120 + v * 50},${116 + v * 46},${104 + v * 40})`; ctx.fillRect(x + 1.5, row * 18 + 1.5, w - 3, 15); x += w; } }
    }
    speckle(ctx, r, W, 4000, '#8a7f6a', 0.25, 1, 3);
    ctx.filter = 'blur(8px)';
    for (let i = 0; i < 20; i++) { ctx.fillStyle = 'rgba(90,80,60,0.18)'; ctx.beginPath(); ctx.ellipse(r() * W, H - r() * 40, 30 + r() * 60, 20 + r() * 30, 0, 0, 7); ctx.fill(); }
    ctx.filter = 'none';
    // plinth
    ctx.fillStyle = '#7d766a'; ctx.fillRect(0, H - 22, W, 22);
    speckle(ctx, r, W, 600, '#4c473f', 0.4, 1, 4);
    if (timber) {
      ctx.fillStyle = '#4a3322';
      ctx.fillRect(0, 0, W, 10); ctx.fillRect(0, H - 30, W, 10); ctx.fillRect(0, 118, W, 9);
      for (let x = 0; x <= W; x += 64) ctx.fillRect(x - 5, 0, 10, H - 22);
      ctx.lineWidth = 8; ctx.strokeStyle = '#4a3322';
      for (let x = 0; x < W; x += 128) { ctx.beginPath(); ctx.moveTo(x, 120); ctx.lineTo(x + 64, 10); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + 128, 226); ctx.lineTo(x + 64, 127); ctx.stroke(); }
    }
    // windows: 2 per tile per floor (tile height = 1 floor of 4m? -> one row of windows)
    for (let k = 0; k < 2; k++) {
      const wx = 80 + k * 256 + (timber ? 8 : 0), wy = 60, ww = 70, wh = 92;
      ctx.fillStyle = '#5b5143'; ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 14);
      const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, '#1d2428'); g.addColorStop(0.5, '#3a4a52'); g.addColorStop(1, '#14191c');
      ctx.fillStyle = g; ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = '#d8d2c2'; ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh); ctx.fillRect(wx, wy + wh * 0.4, ww, 5);
      if (!timber) { // shutters
        const sc = variant === 5 ? '#3d6f9a' : variant === 6 ? '#5a3a2a' : ['#4d5e3b', '#5a3a2a', '#3d4a55'][variant % 3];
        ctx.fillStyle = sc; ctx.fillRect(wx - 34, wy - 4, 26, wh + 8); ctx.fillRect(wx + ww + 8, wy - 4, 26, wh + 8);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; for (let s = 0; s < 8; s++) { ctx.fillRect(wx - 32, wy + s * 12, 22, 3); ctx.fillRect(wx + ww + 10, wy + s * 12, 22, 3); }
      }
      ctx.fillStyle = '#8f877a'; ctx.fillRect(wx - 10, wy + wh + 6, ww + 20, 8);
    }
    return cache[key] = toTex(c, { srgb: true, aniso: 8 });
  };
  // kind: 'tile' (clay), 'thatch' (steppe khata), 'snow' (Ardennes, snow over slate)
  T.roof = function (kind = 'tile') {
    if (cache['roof' + kind]) return cache['roof' + kind];
    const S = 256, c = canvas(S, S), ctx = c.getContext('2d'); // 2m x 2m
    const r = PZ.rng(808);
    if (kind === 'thatch') {
      ctx.fillStyle = '#8a7444'; ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 2600; i++) { const x = r() * S, y = r() * S, v = r(); ctx.strokeStyle = `rgba(${150 + v * 70},${125 + v * 55},${70 + v * 30},.7)`; ctx.lineWidth = 1 + r(); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 6, y + 10 + r() * 16); ctx.stroke(); }
      for (let row = 0; row < 6; row++) { ctx.fillStyle = 'rgba(40,30,15,.35)'; ctx.fillRect(0, row * 43 + 38, S, 5); }
      return cache['roof' + kind] = toTex(c, { srgb: true, aniso: 8 });
    }
    if (kind === 'snow') {
      ctx.fillStyle = '#e9edf0'; ctx.fillRect(0, 0, S, S);
      for (let row = 0; row < 8; row++) { ctx.fillStyle = 'rgba(120,130,140,.18)'; ctx.fillRect(0, row * 32 + 28, S, 3); }
      speckle(ctx, r, S, 700, '#9aa4ac', 0.25, 1, 3);
      for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(60,66,72,.35)'; ctx.fillRect(r() * S, r() * S, 10 + r() * 30, 4); }
      return cache['roof' + kind] = toTex(c, { srgb: true, aniso: 8 });
    }
    ctx.fillStyle = '#7b3b28'; ctx.fillRect(0, 0, S, S);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const x = col * 32 + (row % 2) * 16, y = row * 32;
        const v = r();
        ctx.fillStyle = `rgb(${110 + v * 50},${50 + v * 22},${34 + v * 16})`;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 32, y); ctx.lineTo(x + 32, y + 26); ctx.quadraticCurveTo(x + 16, y + 34, x, y + 26); ctx.closePath(); ctx.fill();
        if (x + 32 > S) { ctx.save(); ctx.translate(-S, 0); ctx.fill(); ctx.restore(); }
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x, y + 26, 32, 4);
      }
    }
    speckle(ctx, r, S, 900, '#3a3a2a', 0.4, 1, 3);
    speckle(ctx, r, S, 300, '#6a7a50', 0.35, 2, 5); // moss
    return cache['roof' + kind] = toTex(c, { srgb: true, aniso: 8 });
  };
  // ---------- tileable surfaces for Blender props (triplanar, 512 px per tile) ----------
  T.surface = function (name) {
    const key = 'surf_' + name;
    if (cache[key]) return cache[key];
    const S = 512, c = canvas(S, S), ctx = c.getContext('2d');
    const r = PZ.rng(name.length * 911 + name.charCodeAt(0));
    const fill = col => { ctx.fillStyle = col; ctx.fillRect(0, 0, S, S); };
    const mottle = (cols, n, rad, alpha, blur = 12) => { ctx.filter = `blur(${blur}px)`; for (let i = 0; i < n; i++) { const x = r() * S, y = r() * S, rr = rad * (0.5 + r()); wrapDraw(S, (ox, oy) => { ctx.globalAlpha = alpha; ctx.fillStyle = cols[i % cols.length]; ctx.beginPath(); ctx.arc(x + ox, y + oy, rr, 0, 7); ctx.fill(); }); } ctx.filter = 'none'; ctx.globalAlpha = 1; };
    const bricks = (bw, bh, mortar, cols) => { for (let row = 0; row * bh < S; row++) { for (let x = (row % 2) * -bw / 2; x < S; x += bw) { ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.fillRect(x + mortar, row * bh + mortar, bw - mortar * 2, bh - mortar * 2); } } };
    switch (name) {
      case 'plaster': fill('#bdb39e'); mottle(['#a89d86', '#cfc6b2', '#8e8470'], 40, 50, 0.35); speckle(ctx, r, S, 5000, '#6f6656', 0.25, 1, 3);
        ctx.globalAlpha = 0.2; for (let i = 0; i < 30; i++) { const x = r() * S; ctx.fillStyle = '#3d362c'; ctx.fillRect(x, r() * S, 2 + r() * 4, 40 + r() * 140); } ctx.globalAlpha = 1; break;
      case 'brick': fill('#4e3a30'); bricks(64, 26, 2, ['#8a4a34', '#7a3e2c', '#9a5a40', '#6e3828', '#865038']); speckle(ctx, r, S, 3000, '#2a1a14', 0.3, 1, 3); mottle(['#2a2420'], 14, 60, 0.25); break;
      case 'concrete': fill('#8c8a84'); mottle(['#7a7872', '#9e9c96', '#6c6a64'], 50, 40, 0.4); speckle(ctx, r, S, 6000, '#5a5852', 0.35, 1, 2);
        ctx.strokeStyle = 'rgba(40,40,38,.5)'; ctx.lineWidth = 2; for (let i = 0; i < 6; i++) { ctx.beginPath(); let x = r() * S, y = r() * S; ctx.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 50; y += r() * 30; ctx.lineTo(x, y); } ctx.stroke(); } break;
      case 'wood': fill('#5a4330'); for (let i = 0; i < 16; i++) { ctx.fillStyle = `rgba(${70 + r() * 40},${50 + r() * 25},${30 + r() * 15},.9)`; ctx.fillRect(0, i * 32, S, 30); } for (let i = 0; i < 400; i++) { ctx.fillStyle = 'rgba(30,20,10,.25)'; ctx.fillRect(r() * S, r() * S, 30 + r() * 80, 1); } break;
      case 'roof': return cache[key] = T.roof();
      case 'rubble': fill('#7a6e60'); for (let i = 0; i < 900; i++) { const v = r(); ctx.fillStyle = v < 0.35 ? `rgb(${130 + r() * 40},${70 + r() * 20},${50 + r() * 20})` : v < 0.7 ? `rgb(${170 + r() * 40},${160 + r() * 40},${140 + r() * 30})` : `rgb(${80 + r() * 30},${76 + r() * 30},${70 + r() * 30})`; const s = 4 + r() * 18; ctx.fillRect(r() * S, r() * S, s, s * (0.4 + r() * 0.6)); } speckle(ctx, r, S, 4000, '#2c2620', 0.4, 1, 3); break;
      case 'metal': fill('#3a3a37'); mottle(['#2c2c2a', '#4a4844'], 30, 40, 0.4); speckle(ctx, r, S, 2000, '#6a5040', 0.25, 1, 3); break;
      case 'rust': fill('#6a3a22'); mottle(['#4a2414', '#8a5030', '#3a2a20'], 50, 30, 0.45, 6); speckle(ctx, r, S, 4000, '#2a1408', 0.4, 1, 3); break;
      case 'burnt': fill('#1c1a18'); mottle(['#2a2622', '#0e0d0c', '#3a2c22', '#4a3a2a'], 60, 30, 0.5, 8); speckle(ctx, r, S, 3000, '#5a4a3a', 0.3, 1, 2); break;
      case 'paint': fill('#5a5e52'); mottle(['#4a4e44', '#686c5e'], 30, 50, 0.35); speckle(ctx, r, S, 2500, '#2a2a26', 0.35, 1, 3); break;
      case 'sandbag': fill('#8f8058'); for (let i = 0; i < 260; i++) { ctx.strokeStyle = 'rgba(60,50,30,.35)'; ctx.beginPath(); const y = r() * S; ctx.moveTo(0, y); ctx.lineTo(S, y + (r() - 0.5) * 8); ctx.stroke(); } mottle(['#6a5c3c', '#a39368'], 30, 40, 0.35); break;
      case 'glass': fill('#121a1e'); mottle(['#1e2a30', '#0a0e10'], 20, 60, 0.5); break;
      case 'bark': fill('#3a2c22'); for (let i = 0; i < 200; i++) { ctx.fillStyle = 'rgba(15,10,6,.5)'; ctx.fillRect(r() * S, 0, 2 + r() * 4, S); } break;
      case 'splinter': fill('#9a8460'); for (let i = 0; i < 200; i++) { ctx.fillStyle = 'rgba(60,45,25,.4)'; ctx.fillRect(r() * S, 0, 1 + r() * 2, S); } break;
      default: fill('#888');
    }
    return cache[key] = toTex(c, { srgb: false, aniso: 8 });
  };  T.planks = function () {
    if (cache.planks) return cache.planks;
    const S = 256, c = canvas(S, S), ctx = c.getContext('2d'); // 2m x 2m
    const r = PZ.rng(515);
    for (let i = 0; i < 8; i++) {
      const v = r();
      ctx.fillStyle = `rgb(${88 + v * 30},${64 + v * 20},${42 + v * 14})`; ctx.fillRect(i * 32, 0, 32, S);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(i * 32, 0, 3, S);
      for (let k = 0; k < 30; k++) { ctx.fillStyle = `rgba(40,25,15,${0.1 + r() * 0.2})`; ctx.fillRect(i * 32 + r() * 30, r() * S, 1, 20 + r() * 60); }
    }
    return cache.planks = toTex(c, { srgb: true });
  };
  T.stone = function () {
    if (cache.stone) return cache.stone;
    const S = 256, c = canvas(S, S), ctx = c.getContext('2d'); // 2m x 2m
    const r = PZ.rng(616);
    ctx.fillStyle = '#6f6a60'; ctx.fillRect(0, 0, S, S);
    for (let row = 0; row < 8; row++) {
      let x = (row % 2) * -20;
      while (x < S) {
        const w = 36 + r() * 30, v = r();
        ctx.fillStyle = `rgb(${140 + v * 40},${134 + v * 36},${120 + v * 30})`;
        ctx.fillRect(x + 2, row * 32 + 2, w - 4, 28);
        x += w;
      }
    }
    speckle(ctx, r, S, 1500, '#4a463e', 0.35, 1, 3);
    return cache.stone = toTex(c, { srgb: true });
  };

  // ---------- markings ----------
  T.marking = function (kind, number) {
    const key = 'mark_' + kind + '_' + number;
    if (cache[key]) return cache[key];
    const c = canvas(256, 128), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 128);
    const cx = 64, cy = 64;
    if (kind === 'DE') {
      ctx.fillStyle = '#f2f2ee'; ctx.fillRect(cx - 40, cy - 12, 80, 24); ctx.fillRect(cx - 12, cy - 40, 24, 80);
      ctx.fillStyle = '#111'; ctx.fillRect(cx - 34, cy - 6, 68, 12); ctx.fillRect(cx - 6, cy - 34, 12, 68);
    } else if (kind === 'SU') {
      star(ctx, cx, cy, 38, 15, '#c8201c');
    } else if (kind === 'US') {
      ctx.strokeStyle = '#efefe6'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, cy, 46, 0, 7); ctx.stroke();
      star(ctx, cx, cy, 40, 16, '#efefe6');
    } else if (kind === 'UK') {
      star(ctx, cx, cy, 34, 13, '#e8e8dd');
    }
    if (number) {
      ctx.font = 'bold 54px Bahnschrift, Arial Narrow, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (kind === 'DE') { ctx.lineWidth = 6; ctx.strokeStyle = '#eee'; ctx.strokeText(number, 192, 66); ctx.fillStyle = '#9a1c16'; ctx.fillText(number, 192, 66); }
      else if (kind === 'SU') { ctx.fillStyle = '#e6e6da'; ctx.fillText(number, 192, 66); }
      else { ctx.fillStyle = '#e6e6da'; ctx.fillText(number, 192, 66); }
    }
    const t = toTex(c, { repeat: false, srgb: true });
    return cache[key] = t;
  };
  function star(ctx, cx, cy, R, r, col) {
    ctx.fillStyle = col; ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }

  // ---------- particle sprites ----------
  T.sprite = function (kind) {
    if (cache['spr_' + kind]) return cache['spr_' + kind];
    const S = 128, c = canvas(S, S), ctx = c.getContext('2d');
    const r = PZ.rng(kind.length * 13);
    if (kind === 'smoke') {
      // atlas 2x2 of puffs
      for (let k = 0; k < 4; k++) {
        const ox = (k % 2) * 64, oy = Math.floor(k / 2) * 64;
        for (let i = 0; i < 26; i++) {
          const a = r() * 7, d = r() * 16, x = ox + 32 + Math.cos(a) * d, y = oy + 32 + Math.sin(a) * d, rad = 7 + r() * 13;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
          g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
        }
      }
    } else if (kind === 'fire') {
      for (let k = 0; k < 4; k++) {
        const ox = (k % 2) * 64, oy = Math.floor(k / 2) * 64;
        for (let i = 0; i < 18; i++) {
          const a = r() * 7, d = r() * 12, x = ox + 32 + Math.cos(a) * d, y = oy + 32 + Math.sin(a) * d, rad = 6 + r() * 14;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
          g.addColorStop(0, 'rgba(255,240,200,0.5)'); g.addColorStop(0.4, 'rgba(255,160,60,0.3)'); g.addColorStop(1, 'rgba(255,80,20,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
        }
      }
    } else if (kind === 'flash') {
      for (let k = 0; k < 4; k++) {
        const ox = (k % 2) * 64 + 32, oy = Math.floor(k / 2) * 64 + 32;
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, 30);
        g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.25, 'rgba(255,220,140,0.8)'); g.addColorStop(1, 'rgba(255,120,30,0)');
        ctx.fillStyle = g; ctx.fillRect(ox - 32, oy - 32, 64, 64);
        ctx.strokeStyle = 'rgba(255,240,200,0.7)'; ctx.lineWidth = 2;
        for (let i = 0; i < 7; i++) { const a = r() * 7, l = 18 + r() * 12; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(a) * l, oy + Math.sin(a) * l); ctx.stroke(); }
      }
    } else if (kind === 'spark') {
      for (let k = 0; k < 4; k++) {
        const ox = (k % 2) * 64 + 32, oy = Math.floor(k / 2) * 64 + 32;
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, 14);
        g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.3, 'rgba(255,200,90,0.8)'); g.addColorStop(1, 'rgba(255,120,20,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ox, oy, 14, 0, 7); ctx.fill();
      }
    } else if (kind === 'dust') {
      for (let k = 0; k < 4; k++) {
        const ox = (k % 2) * 64, oy = Math.floor(k / 2) * 64;
        for (let i = 0; i < 40; i++) {
          const a = r() * 7, d = r() * 18, x = ox + 32 + Math.cos(a) * d, y = oy + 32 + Math.sin(a) * d * 0.7, rad = 5 + r() * 12;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
          g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
        }
      }
    }
    return cache['spr_' + kind] = toTex(c, { repeat: false });
  };
  T.scorch = function () {
    if (cache.scorch) return cache.scorch;
    const S = 128, c = canvas(S, S), ctx = c.getContext('2d');
    const r = PZ.rng(3);
    for (let i = 0; i < 30; i++) {
      const a = r() * 7, d = r() * 30, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, rad = 10 + r() * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(15,12,10,0.45)'); g.addColorStop(1, 'rgba(15,12,10,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
    }
    return cache.scorch = toTex(c, { repeat: false });
  };
  // shell crater decal: scorched centre, thrown-up rim of clods, soft alpha edge
  T.crater = function (snow) {
    const key = 'crater' + (snow ? 's' : '');
    if (cache[key]) return cache[key];
    const S = 256, c = canvas(S, S), ctx = c.getContext('2d'), r = PZ.rng(snow ? 41 : 42);
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    if (snow) { g.addColorStop(0, 'rgba(40,34,28,0.95)'); g.addColorStop(0.45, 'rgba(70,60,50,0.9)'); g.addColorStop(0.62, 'rgba(120,108,96,0.75)'); g.addColorStop(0.8, 'rgba(190,190,188,0.35)'); g.addColorStop(1, 'rgba(230,232,234,0)'); }
    else { g.addColorStop(0, 'rgba(28,22,16,0.95)'); g.addColorStop(0.45, 'rgba(52,40,28,0.92)'); g.addColorStop(0.62, 'rgba(88,70,48,0.8)'); g.addColorStop(0.8, 'rgba(96,82,60,0.4)'); g.addColorStop(1, 'rgba(90,80,60,0)'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 700; i++) { // clods and debris, denser on the rim
      const a = r() * 6.283, d = 128 * (0.35 + Math.pow(r(), 0.6) * 0.5), x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, s = 1 + r() * 4;
      const v = r(); ctx.fillStyle = snow ? `rgba(${60 + v * 60},${55 + v * 50},${45 + v * 40},0.7)` : `rgba(${40 + v * 50},${30 + v * 35},${20 + v * 25},0.75)`; ctx.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 9; i++) { // radial blast streaks
      const a = r() * 6.283; ctx.strokeStyle = 'rgba(20,16,12,0.35)'; ctx.lineWidth = 3 + r() * 5; ctx.beginPath(); ctx.moveTo(128 + Math.cos(a) * 40, 128 + Math.sin(a) * 40); ctx.lineTo(128 + Math.cos(a) * (90 + r() * 30), 128 + Math.sin(a) * (90 + r() * 30)); ctx.stroke();
    }
    return cache[key] = toTex(c, { repeat: false, srgb: true });
  };
  T.hole = function (kind) {
    const key = 'hole' + kind;
    if (cache[key]) return cache[key];
    const S = 64, c = canvas(S, S), ctx = c.getContext('2d');
    if (kind === 'pen') {
      let g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.28, 'rgba(10,8,6,1)'); g.addColorStop(0.36, 'rgba(160,90,40,0.9)'); g.addColorStop(0.5, 'rgba(40,30,25,0.8)'); g.addColorStop(1, 'rgba(30,25,20,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    } else {
      let g = ctx.createRadialGradient(32, 32, 0, 32, 32, 28);
      g.addColorStop(0, 'rgba(200,195,185,0.95)'); g.addColorStop(0.35, 'rgba(120,115,105,0.8)'); g.addColorStop(1, 'rgba(60,55,50,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(32, 32, 28, 14, 0.3, 0, 7); ctx.fill();
    }
    return cache[key] = toTex(c, { repeat: false });
  };
})();
