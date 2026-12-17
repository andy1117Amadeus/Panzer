// ===== props.js — Blender-made battlefield props (embedded GLB), materials and instanced placement =====
'use strict';
(function () {
  // ---- minimal GLB reader for our own exports: meshes with POSITION/NORMAL/indices, one material per primitive
  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a GLB');
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004E4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len;
    }
    const acc = i => {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
      const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] * a.count;
      const o = (bv.byteOffset || 0) + (a.byteOffset || 0);
      const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
      return new T(bin.slice(o, o + n * T.BYTES_PER_ELEMENT));
    };
    const out = {};
    for (const node of json.nodes) {
      if (node.mesh === undefined) continue;
      const m = new THREE.Matrix4();
      if (node.matrix) m.fromArray(node.matrix);
      else m.compose(new THREE.Vector3(...(node.translation || [0, 0, 0])), new THREE.Quaternion(...(node.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(node.scale || [1, 1, 1])));
      const parts = [];
      const box = new THREE.Box3();
      for (const p of json.meshes[node.mesh].primitives) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(acc(p.attributes.POSITION), 3));
        if (p.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(acc(p.attributes.NORMAL), 3));
        if (p.indices !== undefined) g.setIndex(new THREE.BufferAttribute(acc(p.indices), 1));
        g.applyMatrix4(m);
        if (!g.attributes.normal) g.computeVertexNormals();
        g.computeBoundingBox(); box.union(g.boundingBox);
        parts.push({ geo: g, mat: p.material !== undefined ? json.materials[p.material].name : 'concrete' });
      }
      out[node.name] = { parts, box };
    }
    return out;
  }
  let LIB = null;
  PZ.propLib = function () {
    if (LIB) return LIB;
    if (!PZ.PROPS_GLB_B64) { console.warn('props: no embedded GLB'); return LIB = {}; }
    const s = atob(PZ.PROPS_GLB_B64), u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return LIB = parseGLB(u8.buffer);
  };

  // ---- triplanar surface materials (object space, so instances keep their pattern while moving/rotating)
  const SCALE = { plaster: 0.25, brick: 0.5, concrete: 0.22, wood: 0.5, roof: 0.5, rubble: 0.35, metal: 0.4, rust: 0.4, burnt: 0.3, paint: 0.4, sandbag: 0.9, glass: 0.2, bark: 0.6, splinter: 0.8 };
  const matCache = {};
  PZ.propMaterial = function (name, snow) {
    const key = name + (snow ? '_snow' : '');
    if (matCache[key]) return matCache[key];
    const tex = name === 'roof' ? PZ.tex.roof(snow ? 'snow' : 'tile') : PZ.tex.surface(name);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: name === 'glass' ? 0.2 : name === 'metal' ? 0.6 : 0.92, metalness: name === 'metal' || name === 'rust' ? 0.35 : name === 'glass' ? 0.6 : 0.02, side: THREE.DoubleSide });
    const u = { uTex: { value: tex }, uNoise: { value: PZ.tex.noise() }, uScale: { value: SCALE[name] || 0.4 }, uSnow: { value: snow ? 1 : 0 } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; uniform sampler2D uTex; uniform sampler2D uNoise; uniform float uScale; uniform float uSnow;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
          vec3 nn = normalize(vON); vec3 tw = pow(abs(nn), vec3(4.0)); tw /= (tw.x + tw.y + tw.z + 1e-5);
          vec3 sp = vOP * uScale;
          vec3 c = texture2D(uTex, sp.zy).rgb * tw.x + texture2D(uTex, sp.xz).rgb * tw.y + texture2D(uTex, sp.xy).rgb * tw.z;
          c = pow(c, vec3(2.2));
          float nz = texture2D(uNoise, vOP.xz * 0.11 + vOP.y * 0.05).r;
          c *= 0.82 + 0.36 * nz;
          c = mix(c, c * 0.55, clamp((0.8 - vOP.y) * 0.6, 0.0, 0.6)); // grime at the base
          float snowAmt = uSnow * smoothstep(0.35, 0.75, nn.y) * smoothstep(0.25, 0.6, nz + 0.3);
          c = mix(c, vec3(0.86, 0.89, 0.92), snowAmt);
          vec4 diffuseColor = vec4(diffuse * c, opacity);`);
    };
    m.customProgramCacheKey = () => 'prop';
    return matCache[key] = m;
  };

  // ---- placement: World.placeProp collects instances; finalizeProps builds chunked InstancedMeshes
  PZ.PropPlacer = class PropPlacer {
    constructor(world) { this.w = world; this.items = new Map(); this.meshes = []; }
    add(id, x, z, rot = 0, o = {}) {
      const lib = PZ.propLib(), P = lib[id];
      if (!P) return null;
      const W = this.w;
      const s = o.scale || 1;
      const hw = (P.box.max.x - P.box.min.x) / 2 * s, hd = (P.box.max.z - P.box.min.z) / 2 * s, h = (P.box.max.y - P.box.min.y) * s;
      // sit on the lowest ground under the footprint so nothing floats
      const c = Math.cos(rot), sn = Math.sin(rot);
      let y = W.heightAt(x, z);
      if (!o.y) for (const [ax, az] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) y = Math.min(y, W.heightAt(x + ax * c + az * sn, z - ax * sn + az * c));
      y = o.y !== undefined ? o.y : y - (o.sink !== undefined ? o.sink : 0.15);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot + (o.tilt ? 0 : 0)), new THREE.Vector3(s, s, s));
      if (o.tilt) m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.tilt[0], 0, o.tilt[1])));
      const chunk = Math.floor(x / 400) + ',' + Math.floor(z / 400);
      const k = id + '|' + chunk;
      if (!this.items.has(k)) this.items.set(k, { id, list: [] });
      this.items.get(k).list.push(m);
      let b = null;
      if (o.collide !== false && hw > 0.3) {
        b = { x, z, rot, hw: hw * (o.colScale || 0.92), hd: hd * (o.colScale || 0.92), h, y, kind: o.kind || 'prop', grp: null, alive: true, hp: 1e9, destructible: false, pierce: !!o.pierce, mapHide: !!o.mapHide, c: Math.cos(rot), s: Math.sin(rot), prop: id };
        W.buildings.push(b);
      }
      if (o.clear !== false) W.clearZones.push([x, z, Math.hypot(hw, hd) + 2]);
      return b;
    }
    finalize(scene, snow) {
      const lib = PZ.propLib();
      for (const { id, list } of this.items.values()) {
        const P = lib[id];
        let cx = 0, cz = 0; for (const m of list) { cx += m.elements[12]; cz += m.elements[14]; } cx /= list.length; cz /= list.length;
        let R = 0; for (const m of list) R = Math.max(R, Math.hypot(m.elements[12] - cx, m.elements[14] - cz));
        const big = Math.max(P.box.max.x - P.box.min.x, P.box.max.z - P.box.min.z, P.box.max.y - P.box.min.y);
        const sphere = new THREE.Sphere(new THREE.Vector3(cx, 0, cz), R + big + 40);
        for (const part of P.parts) {
          const g = part.geo.clone(); g.boundingSphere = sphere.clone();
          const im = new THREE.InstancedMesh(g, PZ.propMaterial(part.mat, snow), list.length);
          list.forEach((m, i) => im.setMatrixAt(i, m));
          im.castShadow = part.mat !== 'glass'; im.receiveShadow = true;
          scene.add(im); this.meshes.push(im);
        }
      }
    }
  };
})();
