// ===== fx.js — particles, tracers, decals, lights =====
'use strict';
(function () {
  class Particles {
    constructor(scene, max, tex, additive, fog) {
      this.max = max; this.n = 0;
      this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
      this.col = new Float32Array(max * 4); this.size = new Float32Array(max); this.rot = new Float32Array(max);
      this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
      this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
      this.a0 = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
      this.c0 = new Float32Array(max * 3); this.c1 = new Float32Array(max * 3); this.frame = new Float32Array(max); this.spin = new Float32Array(max);
      const g = new THREE.BufferGeometry();
      this.aPos = new THREE.BufferAttribute(this.pos, 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
      this.aCol = new THREE.BufferAttribute(this.col, 4); this.aCol.setUsage(THREE.DynamicDrawUsage);
      this.aSize = new THREE.BufferAttribute(this.size, 1); this.aSize.setUsage(THREE.DynamicDrawUsage);
      this.aRot = new THREE.BufferAttribute(this.rot, 1); this.aRot.setUsage(THREE.DynamicDrawUsage);
      this.aFrame = new THREE.BufferAttribute(this.frame, 1);
      g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize); g.setAttribute('aRot', this.aRot); g.setAttribute('aFrame', this.aFrame);
      g.setDrawRange(0, 0);
      this.mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { uTex: { value: tex }, uScale: { value: 600 }, uFogC: { value: new THREE.Color() }, uFogD: { value: 0 }, uLight: { value: new THREE.Color(1, 1, 1) } },
        vertexShader: `attribute vec4 aCol; attribute float aSize; attribute float aRot; attribute float aFrame;
          varying vec4 vCol; varying float vRot; varying float vFrame; varying float vFogDepth; uniform float uScale;
          void main(){ vCol = aCol; vRot = aRot; vFrame = aFrame; vec4 mv = modelViewMatrix * vec4(position,1.0); vFogDepth = -mv.z;
            gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 900.0); }`,
        fragmentShader: `uniform sampler2D uTex; uniform vec3 uFogC; uniform float uFogD; uniform vec3 uLight;
          varying vec4 vCol; varying float vRot; varying float vFrame; varying float vFogDepth;
          void main(){ vec2 p = gl_PointCoord - 0.5; float c = cos(vRot), s = sin(vRot); p = vec2(c*p.x - s*p.y, s*p.x + c*p.y) + 0.5;
            if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
            vec2 off = vec2(mod(vFrame, 2.0), floor(vFrame / 2.0)) * 0.5;
            vec4 t = texture2D(uTex, off + p * 0.5);
            vec4 col = vec4(vCol.rgb * ${additive ? '1.0' : 'uLight'}, vCol.a * t.a * ${additive ? '1.0' : '1.0'});
            col.rgb *= ${additive ? 't.rgb' : 'mix(vec3(1.0), t.rgb, 0.0)'};
            float f = 1.0 - exp(-uFogD * uFogD * vFogDepth * vFogDepth);
            ${additive ? 'col.rgb *= (1.0 - f);' : 'col.rgb = mix(col.rgb, uFogC, f);'}
            if (col.a < 0.003) discard;
            gl_FragColor = col; }`,
      });
      this.points = new THREE.Points(g, this.mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = additive ? 3 : 2;
      scene.add(this.points);
      this.geo = g;
    }
    spawn(p, v, life, s0, s1, c0, c1, a0, drag = 0, grav = 0, spin = 0) {
      let i;
      if (this.n < this.max) i = this.n++;
      else { // replace the oldest-ish (lowest life)
        i = Math.floor(Math.random() * this.max);
      }
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
      this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1;
      this.c0[i * 3] = c0[0]; this.c0[i * 3 + 1] = c0[1]; this.c0[i * 3 + 2] = c0[2];
      this.c1[i * 3] = c1[0]; this.c1[i * 3 + 1] = c1[1]; this.c1[i * 3 + 2] = c1[2];
      this.a0[i] = a0; this.drag[i] = drag; this.grav[i] = grav; this.rot[i] = Math.random() * 6.28; this.spin[i] = spin * (Math.random() - 0.5);
      this.frame[i] = Math.floor(Math.random() * 4);
      this.aFrame.needsUpdate = true;
    }
    update(dt) {
      let n = this.n;
      for (let i = 0; i < n; i++) {
        this.life[i] -= dt;
        if (this.life[i] <= 0) {
          n--;
          if (i !== n) this.copy(n, i);
          i--; continue;
        }
        const k = i * 3, dr = Math.exp(-this.drag[i] * dt);
        this.vel[k] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr - this.grav[i] * dt; this.vel[k + 2] *= dr;
        this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
        const t = 1 - this.life[i] / this.maxLife[i];
        this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
        this.rot[i] += this.spin[i] * dt;
        const fade = t < 0.08 ? t / 0.08 : 1 - Math.pow((t - 0.08) / 0.92, 1.5);
        this.col[i * 4] = this.c0[k] + (this.c1[k] - this.c0[k]) * t;
        this.col[i * 4 + 1] = this.c0[k + 1] + (this.c1[k + 1] - this.c0[k + 1]) * t;
        this.col[i * 4 + 2] = this.c0[k + 2] + (this.c1[k + 2] - this.c0[k + 2]) * t;
        this.col[i * 4 + 3] = this.a0[i] * fade;
      }
      this.n = n;
      this.geo.setDrawRange(0, n);
      this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aRot.needsUpdate = true;
      this.aFrame.needsUpdate = true;
    }
    copy(a, b) {
      for (const arr of [this.pos, this.vel, this.c0, this.c1]) { arr[b * 3] = arr[a * 3]; arr[b * 3 + 1] = arr[a * 3 + 1]; arr[b * 3 + 2] = arr[a * 3 + 2]; }
      for (const arr of [this.size, this.rot, this.life, this.maxLife, this.s0, this.s1, this.a0, this.drag, this.grav, this.frame, this.spin]) arr[b] = arr[a];
      for (let j = 0; j < 4; j++) this.col[b * 4 + j] = this.col[a * 4 + j];
    }
  }

  const v3 = () => new THREE.Vector3();
  PZ.FX = class FX {
    constructor(scene, world, quality) {
      this.scene = scene; this.world = world;
      this.q = quality === 'low' ? 0.5 : quality === 'med' ? 0.75 : 1;
      this.smoke = new Particles(scene, 5000, PZ.tex.sprite('smoke'), false);
      this.dust = new Particles(scene, 3000, PZ.tex.sprite('dust'), false);
      this.fire = new Particles(scene, 2500, PZ.tex.sprite('fire'), true);
      this.sparks = new Particles(scene, 1500, PZ.tex.sprite('spark'), true);
      this.flashes = new Particles(scene, 200, PZ.tex.sprite('flash'), true);
      this.emitters = []; // persistent (burning wrecks)
      // tracers
      this.tracerGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 5, 1, true); this.tracerGeo.rotateX(Math.PI / 2); this.tracerGeo.translate(0, 0, -0.5);
      this.tracerMats = {
        def: new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
        red: new THREE.MeshBasicMaterial({ color: 0xff7050, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
        blue: new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      };
      // lights pool (constant count => no shader recompiles)
      this.lights = [];
      for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffaa55, 0, 40, 2); scene.add(l); this.lights.push({ l, t: 0, max: 0, dur: 0.1 }); }
      // decals
      this.scorchMat = new THREE.MeshBasicMaterial({ map: PZ.tex.scorch(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, opacity: 0.9 });
      this.scorchGeo = new THREE.PlaneGeometry(1, 1); this.scorchGeo.rotateX(-Math.PI / 2);
      this.scorches = [];
      this.holeMats = { pen: new THREE.MeshBasicMaterial({ map: PZ.tex.hole('pen'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }), bounce: new THREE.MeshBasicMaterial({ map: PZ.tex.hole('bounce'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }) };
      this.holeGeo = new THREE.PlaneGeometry(1, 1);
      this.camPos = v3();
    }
    setFog(fog, light) {
      for (const p of [this.smoke, this.dust, this.fire, this.sparks, this.flashes]) { p.mat.uniforms.uFogC.value.copy(fog.color); p.mat.uniforms.uFogD.value = fog.density; }
      for (const p of [this.smoke, this.dust]) p.mat.uniforms.uLight.value.copy(light);
    }
    setScale(h, fov) { const s = h / (2 * Math.tan(fov * Math.PI / 360)); for (const p of [this.smoke, this.dust, this.fire, this.sparks, this.flashes]) p.mat.uniforms.uScale.value = s; }
    flashLight(pos, intensity, dur, color = 0xffaa55, dist = 40) {
      let best = this.lights[0];
      for (const L of this.lights) if (L.t <= 0) { best = L; break; } else if (L.t < best.t) best = L;
      best.l.position.copy(pos); best.l.color.setHex(color); best.l.distance = dist; best.max = intensity; best.t = dur; best.dur = dur;
    }
    tracer(pos, vel, team) {
      const m = new THREE.Mesh(this.tracerGeo, team === 0 ? this.tracerMats.def : this.tracerMats.red);
      m.position.copy(pos); m.frustumCulled = false;
      this.scene.add(m);
      return m;
    }
    updateTracer(m, pos, vel, dt) {
      m.position.copy(pos);
      const sp = vel.length();
      m.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
      const d = Math.max(1, this.camPos.distanceTo(pos));
      m.scale.set(Math.max(1, d / 120), Math.max(1, d / 120), Math.min(sp * dt * 1.4, 30));
    }
    removeTracer(m) { this.scene.remove(m); }

    // ------------------ composite effects
    muzzle(pos, dir, cal, big = 1) {
      const s = cal / 75;
      for (let i = 0; i < 3; i++) this.flashes.spawn(pos.clone().addScaledVector(dir, 0.4 + i * 0.5 * s), dir.clone().multiplyScalar(4), 0.07, 1.2 * s * (1.4 - i * 0.3), 2.2 * s, [1, 0.9, 0.7], [1, 0.5, 0.2], 1);
      // side blast from muzzle brake
      const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
      for (const sg of [-1, 1]) this.flashes.spawn(pos, side.clone().multiplyScalar(sg * 10).addScaledVector(dir, 2), 0.06, 0.7 * s, 1.5 * s, [1, 0.8, 0.5], [1, 0.4, 0.1], 0.8);
      const n = Math.round(16 * this.q * big);
      for (let i = 0; i < n; i++) {
        const v = dir.clone().multiplyScalar(4 + Math.random() * 18 * s).add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4));
        if (i % 3 === 0) v.addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * 8);
        this.smoke.spawn(pos, v, 1.6 + Math.random() * 2.2, 0.8 * s, 5 * s + Math.random() * 3, [0.85, 0.83, 0.8], [0.7, 0.68, 0.66], 0.35, 2.4, -0.25, 0.6);
      }
      // ground dust kicked by blast
      const g = pos.clone(); g.y = this.world.heightAt(pos.x, pos.z) + 0.3;
      if (pos.y - g.y < 3.5) for (let i = 0; i < 10 * this.q; i++) { const a = Math.random() * 6.28; this.dust.spawn(g, new THREE.Vector3(Math.cos(a) * 9, 0.6, Math.sin(a) * 9).addScaledVector(dir, 6), 1.5 + Math.random(), 1.2, 5, [0.62, 0.55, 0.43], [0.6, 0.55, 0.45], 0.4, 2.5, -0.1, 0.4); }
      this.flashLight(pos, 6 * s, 0.09, 0xffb060, 30);
    }
    groundHit(pos, cal, he) {
      const s = cal / 75;
      const n = Math.round((he ? 26 : 14) * this.q);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 6, 6 + Math.random() * 14 * (he ? 1.4 : 1), (Math.random() - 0.5) * 6);
        this.dust.spawn(pos, v, 1.2 + Math.random() * 1.8, 0.6 * s, (he ? 5 : 3.5) * s, [0.45, 0.38, 0.28], [0.58, 0.53, 0.44], 0.85, 1.6, 7, 0.6);
      }
      for (let i = 0; i < 10 * this.q; i++) this.dust.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 12, Math.random() * 3, (Math.random() - 0.5) * 12), 2.5 + Math.random() * 2, 2 * s, 7 * s, [0.6, 0.55, 0.46], [0.66, 0.62, 0.55], 0.35, 1.5, -0.1, 0.3);
      if (he) { this.explosionCore(pos, s * 0.8); this.scorch(pos, 3.5 * s); }
      else this.scorch(pos, 1.4 * s);
    }
    explosionCore(pos, s) {
      for (let i = 0; i < 12 * this.q; i++) this.fire.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 10, Math.random() * 8, (Math.random() - 0.5) * 10).multiplyScalar(s), 0.35 + Math.random() * 0.3, 1.5 * s, 4.5 * s, [1, 0.8, 0.5], [1, 0.3, 0.05], 0.9, 3, -1, 2);
      this.flashes.spawn(pos, new THREE.Vector3(), 0.12, 3 * s, 7 * s, [1, 0.85, 0.6], [1, 0.4, 0.1], 1);
      for (let i = 0; i < 14 * this.q; i++) this.smoke.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6).multiplyScalar(s), 2.5 + Math.random() * 2.5, 2 * s, 7 * s, [0.25, 0.23, 0.21], [0.45, 0.43, 0.42], 0.7, 1.2, -0.4, 0.4);
      this.flashLight(pos, 10 * s, 0.18, 0xff9a40, 45);
    }
    armorHit(pos, normal, kind, cal) {
      // kind: 'pen' | 'ricochet' | 'nopen' | 'he'
      const s = cal / 75;
      const n = Math.round((kind === 'ricochet' ? 26 : 18) * this.q);
      for (let i = 0; i < n; i++) {
        const v = normal.clone().multiplyScalar(4 + Math.random() * 10).add(new THREE.Vector3((Math.random() - 0.5) * 14, Math.random() * 8, (Math.random() - 0.5) * 14));
        this.sparks.spawn(pos, v, 0.25 + Math.random() * 0.5, 0.18, 0.05, [1, 0.9, 0.6], [1, 0.4, 0.1], 1, 0.5, 14);
      }
      this.flashes.spawn(pos, new THREE.Vector3(), 0.08, 1.5 * s, 3 * s, [1, 0.95, 0.8], [1, 0.6, 0.3], 1);
      for (let i = 0; i < 6 * this.q; i++) this.smoke.spawn(pos, normal.clone().multiplyScalar(2 + Math.random() * 3), 1 + Math.random() * 1.5, 0.6 * s, 2.5 * s, [0.55, 0.52, 0.48], [0.6, 0.58, 0.56], 0.5, 2, -0.3, 0.5);
      if (kind === 'pen' || kind === 'he') { this.flashLight(pos, 5 * s, 0.12, 0xffaa60, 25); }
    }
    attachHole(group, localPos, localNormal, kind, cal) {
      const m = new THREE.Mesh(this.holeGeo, this.holeMats[kind === 'pen' ? 'pen' : 'bounce']);
      const s = kind === 'pen' ? cal / 1000 * 3.2 + 0.08 : cal / 1000 * 4 + 0.1;
      m.scale.set(s, s, s);
      m.position.copy(localPos).addScaledVector(localNormal, 0.015);
      m.lookAt(m.position.clone().add(localNormal));
      m.rotation.z = Math.random() * 6.28;
      group.add(m);
      group.userData.holes = group.userData.holes || [];
      group.userData.holes.push(m);
      if (group.userData.holes.length > 30) group.remove(group.userData.holes.shift());
    }
    scorch(pos, size) {
      const m = new THREE.Mesh(this.scorchGeo, this.scorchMat);
      const n = this.world.normalAt(pos.x, pos.z);
      m.position.set(pos.x, this.world.heightAt(pos.x, pos.z) + 0.06, pos.z);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      m.rotateY(Math.random() * 6.28);
      m.scale.set(size, 1, size);
      this.scene.add(m);
      this.scorches.push(m);
      if (this.scorches.length > 80) this.scene.remove(this.scorches.shift());
    }
    tankExplosion(pos, big) {
      const s = big ? 1.8 : 1.2;
      for (let i = 0; i < 40 * this.q; i++) this.fire.spawn(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2)), new THREE.Vector3((Math.random() - 0.5) * 14, 4 + Math.random() * (big ? 22 : 12), (Math.random() - 0.5) * 14), 0.5 + Math.random() * 0.8, 2 * s, 6 * s, [1, 0.85, 0.5], [0.9, 0.25, 0.05], 0.95, 1.8, -2, 2);
      for (let i = 0; i < 40 * this.q; i++) this.smoke.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 8, 3 + Math.random() * 10, (Math.random() - 0.5) * 8), 3 + Math.random() * 4, 3 * s, 10 * s, [0.12, 0.11, 0.1], [0.32, 0.3, 0.29], 0.85, 1.0, -0.5, 0.3);
      for (let i = 0; i < 50 * this.q; i++) this.sparks.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 30, 5 + Math.random() * 25, (Math.random() - 0.5) * 30), 0.8 + Math.random() * 1.2, 0.3, 0.1, [1, 0.8, 0.4], [1, 0.3, 0.05], 1, 0.4, 14);
      this.flashes.spawn(pos, new THREE.Vector3(), 0.2, 6 * s, 14 * s, [1, 0.85, 0.6], [1, 0.4, 0.1], 1);
      this.flashLight(pos, 30 * s, 0.6, 0xff8a30, 80);
      this.scorch(pos, 9);
    }
    buildingCollapse(pos, size) {
      for (let i = 0; i < 50 * this.q; i++) this.dust.spawn(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * size * 2, Math.random() * 3, (Math.random() - 0.5) * size * 2)), new THREE.Vector3((Math.random() - 0.5) * 8, 1 + Math.random() * 6, (Math.random() - 0.5) * 8), 3 + Math.random() * 4, 3, 11, [0.62, 0.58, 0.5], [0.7, 0.67, 0.62], 0.7, 1.2, 0.3, 0.3);
    }
    trackDust(pos, speed, ground) {
      const c = ground || [0.58, 0.52, 0.42];
      this.dust.spawn(pos, new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.5 + Math.random(), (Math.random() - 0.5) * 1.5), 1.2 + Math.random() * 1.5, 0.8, 3 + speed * 0.15, c, [c[0] + 0.05, c[1] + 0.05, c[2] + 0.06], 0.22 + Math.min(speed, 12) * 0.015, 1.5, -0.05, 0.3);
    }
    exhaust(pos, dir, amount) {
      this.smoke.spawn(pos, dir.clone().multiplyScalar(1.5).add(new THREE.Vector3(0, 0.8, 0)), 1 + Math.random(), 0.3, 1.8, [0.25, 0.24, 0.23], [0.5, 0.5, 0.5], 0.15 + amount * 0.25, 1.5, -0.3, 0.5);
    }
    smokeScreen(pos, dir) {
      for (let i = 0; i < 60; i++) {
        const p = pos.clone().addScaledVector(dir, 6 + Math.random() * 10).add(new THREE.Vector3((Math.random() - 0.5) * 18, Math.random() * 2, (Math.random() - 0.5) * 18));
        this.smoke.spawn(p, new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 0.5, (Math.random() - 0.5) * 1.2), 16 + Math.random() * 6, 3, 9, [0.88, 0.88, 0.86], [0.8, 0.8, 0.8], 0.85, 0.3, -0.02, 0.2);
      }
    }
    addEmitter(obj, offset, life, kind) { this.emitters.push({ obj, offset, life, kind, acc: 0 }); }
    update(dt, camPos) {
      this.camPos.copy(camPos);
      for (let i = this.emitters.length - 1; i >= 0; i--) {
        const e = this.emitters[i];
        e.life -= dt; e.acc += dt;
        if (e.life <= 0) { this.emitters.splice(i, 1); continue; }
        const p = e.obj.localToWorld(e.offset.clone());
        const k = Math.min(1, e.life / 10);
        const rate = e.kind === 'fire' ? 0.05 : 0.12;
        while (e.acc > rate) {
          e.acc -= rate;
          if (e.kind === 'fire') {
            this.fire.spawn(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5)), new THREE.Vector3((Math.random() - 0.5), 2 + Math.random() * 2, (Math.random() - 0.5)), 0.5 + Math.random() * 0.5, 1.2, 2.5, [1, 0.75, 0.4], [0.9, 0.25, 0.05], 0.7 * k, 0.5, -1.5, 1);
          }
          this.smoke.spawn(p, new THREE.Vector3((Math.random() - 0.5) * 0.8 + 0.6, 2.5 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8), 6 + Math.random() * 4, 1.5, 9, [0.1, 0.1, 0.1], [0.35, 0.34, 0.33], 0.6 * Math.max(0.3, k), 0.3, -0.15, 0.2);
        }
      }
      for (const L of this.lights) {
        if (L.t > 0) { L.t -= dt; L.l.intensity = L.max * Math.max(0, L.t / L.dur); } else L.l.intensity = 0;
      }
      this.smoke.update(dt); this.dust.update(dt); this.fire.update(dt); this.sparks.update(dt); this.flashes.update(dt);
    }
  };
})();
