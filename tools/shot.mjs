// Headless Edge screenshot helper.
// node shot.mjs <url> <out.png> [width] [height] [waitExpr] [timeoutMs]
import { chromium } from 'playwright-core';
const [, , url, out, w = '1600', h = '900', waitExpr = 'window.__ready === true', tmo = '60000'] = process.argv;
const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-unsafe-swiftshader', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));
await page.goto(url);
try { await page.waitForFunction(waitExpr, null, { timeout: +tmo, polling: 250 }); } catch (e) { logs.push('[wait timeout] ' + waitExpr); }
await page.waitForTimeout(400);
await page.screenshot({ path: out });
const info = await page.evaluate(() => (window.__report ? window.__report() : null)).catch(() => null);
console.log(logs.slice(-40).join('\n'));
if (info) console.log('REPORT', JSON.stringify(info));
await browser.close();
