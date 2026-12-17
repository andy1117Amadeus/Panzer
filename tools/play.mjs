// Headless game test: node play.mjs <mode> <tank> <seconds> <outPrefix> [extra js run after start]
import { chromium } from 'playwright-core';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [, , mode = 'frontline', tank = 'pz4h', secs = '20', out = 'shot', extra = '', w = '1600', h = '900', quality = 'high', timeOfDay = 'auto', diff = 'regular', map = 'valley'] = process.argv;
const url = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + `?auto=${mode}&tank=${tank}&shot=1&quality=${quality}&time=${timeOfDay}&diff=${diff}&map=${map}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`));
const t0 = Date.now();
await page.goto(url);
await page.waitForFunction(() => window.game && window.game.state === 'playing', null, { timeout: 90000, polling: 200 }).catch(() => logs.push('[timeout] never reached playing'));
const loadMs = Date.now() - t0;
if (extra) await page.evaluate(extra).catch(e => logs.push('[extra] ' + e.message));
// measure fps over the run
const res = await page.evaluate(async (secs) => {
  const g = window.game;
  let frames = 0, worst = 0, last = performance.now();
  const start = last;
  await new Promise(r => { function f() { const n = performance.now(); worst = Math.max(worst, n - last); last = n; frames++; if (n - start < secs * 1000) requestAnimationFrame(f); else r(); } requestAnimationFrame(f); });
  const el = (performance.now() - start) / 1000;
  const info = g.renderer.info;
  return {
    fps: +(frames / el).toFixed(1), worstMs: +worst.toFixed(1), state: g.state, time: +g.time.toFixed(1),
    tanks: g.tanks.length, alive: g.tanks.filter(t => t.alive).length, tickets: g.tickets && g.tickets.map(Math.round),
    points: g.world.points.map(p => p.id + ':' + p.owner + ':' + Math.round(p.prog)),
    shells: g.combat.shells.length, calls: info.render.calls, tris: info.render.triangles,
    kills: g.tanks.reduce((a, t) => a + t.stats.kills, 0), shots: g.tanks.reduce((a, t) => a + t.stats.shots, 0),
    player: g.player && { hp: Math.round(g.player.hp), alive: g.player.alive, pos: [Math.round(g.player.pos.x), Math.round(g.player.pos.z)] },
    errors: window.__errors,
    roster: g.tanks.map(t => `${t.team}|${t.spec.id}|${t.alive ? 'A' : 'X'}|${Math.round(t.pos.x)},${Math.round(t.pos.z)}|${t.ai ? t.ai.mode + ':' + (t.ai.destPoint ? t.ai.destPoint.id : '-') + ':' + (t.ai.target ? t.ai.target.spec.id : '-') : 'P'}|v${t.speed.toFixed(1)}|k${t.stats.kills}|s${t.stats.shots}|d${Math.round(t.stats.dmg)}`),
  };
}, +secs);
await page.screenshot({ path: out + '.png' });
console.log('load ms', loadMs);
console.log(JSON.stringify(res, null, 1));
console.log(logs.slice(0, 30).join('\n'));
await browser.close();
