// Injected by play.mjs: measures how far the rendered track bottoms sink below (or float above) the ground.
(() => {
  const g = window.game, V = THREE.Vector3;
  const stats = { n: 0, sinkMax: 0, sinkOver5: 0, sinkOver15: 0, floatSum: 0, floatMax: 0, worst: null };
  const pts = new Map();
  const probe = t => {
    if (!pts.has(t)) {
      const T = t.model.T, th = (T.M.gear.thick || 0.06) / 2;
      const bottom = T.trackPath.filter(p => p.ny < -0.5).map(p => [p.z, p.y - th]);
      const list = [];
      for (const s of [-1, 1]) for (let k = 0; k < bottom.length; k += Math.max(1, Math.floor(bottom.length / 14))) list.push(new V(s * T.M.gear.trackX, bottom[k][1], bottom[k][0]));
      pts.set(t, list);
    }
    let minGap = 1e9;
    for (const p of pts.get(t)) {
      const w = t.model.body.localToWorld(p.clone());
      const gap = w.y - t.groundAt(w.x, w.z);
      minGap = Math.min(minGap, gap);
      if (-gap > stats.sinkMax) { stats.sinkMax = -gap; stats.worst = { tank: t.spec.id, speed: +t.speed.toFixed(1), pitch: +(t.pitch / PZ.DEG).toFixed(1), roll: +(t.roll / PZ.DEG).toFixed(1) }; }
    }
    return minGap;
  };
  const tick = () => {
    for (const t of g.tanks) {
      if (!t.alive || t.prop) continue;
      const gap = probe(t);
      stats.n++;
      if (gap < -0.05) stats.sinkOver5++;
      if (gap < -0.15) stats.sinkOver15++;
      if (gap > 0) { stats.floatSum += gap; stats.floatMax = Math.max(stats.floatMax, gap); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__trackStats = () => ({ samples: stats.n, sinkMax_m: +stats.sinkMax.toFixed(3), sink_over_5cm_pct: +(stats.sinkOver5 / stats.n * 100).toFixed(2), sink_over_15cm_pct: +(stats.sinkOver15 / stats.n * 100).toFixed(2), floatMean_m: +(stats.floatSum / stats.n).toFixed(3), floatMax_m: +stats.floatMax.toFixed(2), worst: stats.worst });
})();
