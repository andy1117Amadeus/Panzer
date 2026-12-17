// Inline three.js + all sources into one portable HTML file: ../Panzerfront.html
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const esc = s => s.replace(/<\/script/gi, '<\\/script');
const three = fs.readFileSync(path.join(root, 'vendor/three.min.js'), 'utf8');
html = html.replace('<script src="vendor/three.min.js"></script>', () => `<script>/* three.js r128 — MIT License — https://threejs.org */\n${esc(three)}</script>`);
html = html.replace(/<script>if \(!window\.THREE\)[^\n]*\n/, '');
html = html.replace(/<!--SRC-->([\s\S]*?)<!--\/SRC-->/, (m, block) => {
  const files = [...block.matchAll(/src="([^"]+)"/g)].map(x => x[1]);
  return files.map(f => `<script>/* ${f} */\n${esc(fs.readFileSync(path.join(root, f), 'utf8'))}</script>`).join('\n');
});
const out = path.join(root, 'Panzerfront.html');
fs.writeFileSync(out, html);
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
