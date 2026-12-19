// tools/make-icons.mjs — draws the site's icons (favicon.ico + apple-touch-icon.png) from the HUD's own marker.
//
// The marker is the town's street blade: a blue field, a white keyline inset, "GB" in Archivo condensed. Rendering it in
// a real browser keeps the icons exactly in step with the HUD (same colours, same face, same proportions) instead of
// hand-drawing the letterforms. Dev tool: it needs Playwright, like the QA screenshot passes.
//
//   node tools/make-icons.mjs
//
// Writes favicon.ico (16/32/48/64, PNG entries) and apple-touch-icon.png (180, full bleed) at the repo root.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SIZE_ENTRIES = [16, 32, 48, 64];
const TOUCH = 180;

// The blade, drawn at `size` px in a canvas: `bleed` fills the square (for the iOS home screen), otherwise the blade
// sits inset with transparent corners (for a browser tab).
function drawIcon(size, bleed) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const r = bleed ? 0 : Math.round(size * 0.18);
  const inset = bleed ? size * 0.09 : size * 0.06;
  // blade (the colour is spelled out here: this function is serialised into the page, so it cannot close over SIGN)
  ctx.fillStyle = '#0b4ea2';
  ctx.beginPath();
  ctx.roundRect(inset, inset, size - inset * 2, size - inset * 2, r);
  ctx.fill();
  // keyline
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = Math.max(1, size * 0.055);
  const k = inset + ctx.lineWidth * 0.85;
  ctx.beginPath();
  ctx.roundRect(k, k, size - k * 2, size - k * 2, Math.max(1, r * 0.7));
  ctx.stroke();
  // GB in the HUD's own face, condensed
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(size * (bleed ? 0.42 : 0.44))}px Archivo, Helvetica, Arial, sans-serif`;
  if ('fontStretch' in ctx) ctx.fontStretch = '78%'; // Archivo is condensed on the blades
  ctx.letterSpacing = `${Math.round(size * 0.01)}px`;
  ctx.fillText('GB', size / 2, size * 0.54);
  return c;
}

const chromium = (await import(process.env.PLAYWRIGHT || 'playwright')).chromium;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
await page.setContent(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62.5..125,400..800&display=swap">`);
await page.evaluate(() => document.fonts.load('800 100px Archivo'));
await page.waitForFunction(() => document.fonts.check('800 100px Archivo'), null, { timeout: 20000 });

const DRAW_SOURCE = drawIcon.toString();
const png = async (size, bleed) => {
  const dataUrl = await page.evaluate(([src, s, b]) => {
    const draw = new Function('size', 'bleed', `return (${src})(size, bleed)`);
    return draw(s, b).toDataURL('image/png');
  }, [DRAW_SOURCE, size, bleed]);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
};

// ICO with PNG entries (Vista and every current browser read those)
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  const body = [];
  entries.forEach(([size, data], i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); // palette
    dir.writeUInt8(0, o + 3); // reserved
    dir.writeUInt16LE(1, o + 4); // colour planes
    dir.writeUInt16LE(32, o + 6); // bits per pixel
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
    body.push(data);
  });
  return Buffer.concat([header, dir, ...body]);
}

const entries = [];
for (const size of SIZE_ENTRIES) entries.push([size, await png(size, false)]);
const touch = await png(TOUCH, true);
await browser.close();

fs.writeFileSync(path.join(ROOT, 'favicon.ico'), ico(entries));
fs.writeFileSync(path.join(ROOT, 'apple-touch-icon.png'), touch);
console.log(`[icons] favicon.ico (${SIZE_ENTRIES.join('/')}, ${(fs.statSync(path.join(ROOT, 'favicon.ico')).size / 1024).toFixed(1)} KB)`);
console.log(`[icons] apple-touch-icon.png (${TOUCH}×${TOUCH}, ${(fs.statSync(path.join(ROOT, 'apple-touch-icon.png')).size / 1024).toFixed(1)} KB)`);
