// Fast AI-vs-AI Frontline balance simulation (no rendering).
// node sim.mjs <tankIds comma-separated> <matchesPerTank> [maxSimSeconds] [difficulty]
import { chromium } from 'playwright-core';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [, , tanks = 'pz4h,tiger1,t3485,is2', per = '2', maxT = '900', diff = 'regular', map = 'valley'] = process.argv;
const url = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + `?shot=1&quality=low&diff=${diff}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
const results = [];
for (const tank of tanks.split(',')) for (let m = 0; m < +per; m++) {
  const r = await page.evaluate(async ({ tank, maxT, diff, map }) => {
    const g = window.game;
    g.settings.mode = 'frontline'; g.settings.tank = tank; g.settings.quality = 'low'; g.settings.sides = 'historical'; g.settings.difficulty = diff; g.settings.map = map;
    g.timeScale = 1e-7;
    document.getElementById('menu').hidden = true;
    g.setupMatch();
    g.timeScale = 1e-7;
    g.player.ai = new PZ.AI(g.player, g);
    const comp = s => g.tanks.filter(t => t.team === s).map(t => t.spec.id).join('+');
    const start = { blue: comp(0), red: comp(1) };
    const dt = 1 / 30;
    while (!g.over && g.time < maxT) {
      for (let i = 0; i < 300 && !g.over; i++) {
        if (g.state === 'respawn') { g.respawnWait = 0; g.playerRespawn(); g.player.ai = new PZ.AI(g.player, g); }
        g.step(dt);
      }
      await new Promise(r => setTimeout(r, 0));
    }
    const side = t => g.sideOf[t.team]; // 0 Axis, 1 Allies
    const k = [0, 0], d = [0, 0], dmg = [0, 0];
    for (const t of g.tanks) { k[side(t)] += t.stats.kills; d[side(t)] += t.stats.deaths; dmg[side(t)] += t.stats.dmg; }
    // tickets indexed by team -> convert to side
    const tk = [0, 0]; tk[g.sideOf[0]] = Math.round(g.tickets[0]); tk[g.sideOf[1]] = Math.round(g.tickets[1]);
    const caps = g.tanks.reduce((a, t) => a + t.stats.caps, 0);
    const stuck = g.tanks.filter(t => t.alive && t.ai && !t.prop && Math.hypot(t.pos.x - g.world.spawns[t.team].x, t.pos.z - g.world.spawns[t.team].z) < 60).length;
    const out = { caps, stuck, tank, time: Math.round(g.time), over: g.over, axisTickets: tk[0], alliesTickets: tk[1], axisKills: k[0], alliesKills: k[1], axisDmg: Math.round(dmg[0]), alliesDmg: Math.round(dmg[1]), team0: start.blue, team1: start.red, n0: g.tanks.filter(t => t.team === 0 && t.alive).length, n1: g.tanks.filter(t => t.team === 1 && t.alive).length };
    g.leaveMatch && (g.clearTanks(), g.state = 'menu');
    return out;
  }, { tank, maxT: +maxT, diff, map });
  results.push(r);
  console.log(JSON.stringify(r));
}
const ax = results.reduce((a, r) => a + r.axisKills, 0), al = results.reduce((a, r) => a + r.alliesKills, 0);
const axWins = results.filter(r => r.axisTickets > r.alliesTickets).length;
console.log(`SUMMARY matches=${results.length} axisWins=${axWins} alliesWins=${results.length - axWins} axisKills=${ax} alliesKills=${al} ratio=${(ax / Math.max(1, al)).toFixed(2)}`);
if (errs.length) console.log('ERRORS', errs.slice(0, 5));
await browser.close();
