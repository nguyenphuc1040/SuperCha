// Renders SVG logos to PNG with Electron (offscreen, transparent), and packs a Windows .ico.
//   electron scripts/render-icons.cjs <svg> <outDir> [sizes...]
// Writes <outDir>/<name>-<size>.png for each size, plus <name>.ico (16..256) when 256 is among the sizes.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.disableHardwareAcceleration();
const [svgPath, outDir, ...rest] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const sizes = rest.length ? rest.map(Number) : [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const BASE = 1024; // render once at full size, scale down: tiny offscreen windows load unreliably
async function renderBase(svg) {
  const size = BASE;
  const win = new BrowserWindow({ show: false, width: size, height: size, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(1);
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" style="width:${size}px;height:${size}px;display:block"></body></html>`;
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  win.destroy();
  return img.resize({ width: size, height: size, quality: 'best' });
}

/** ICO with PNG-compressed entries (Windows Vista+). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  try {
    const svg = fs.readFileSync(svgPath, 'utf8');
    const name = path.basename(svgPath, '.svg');
    fs.mkdirSync(outDir, { recursive: true });
    const out = [];
    const base = await renderBase(svg);
    for (const s of sizes) {
      const data = s === BASE ? base.toPNG() : base.resize({ width: s, height: s, quality: 'best' }).toPNG();
      fs.writeFileSync(path.join(outDir, `${name}-${s}.png`), data);
      out.push({ size: s, data });
    }
    const icoSizes = out.filter((p) => [16, 24, 32, 48, 64, 128, 256].includes(p.size));
    if (icoSizes.some((p) => p.size === 256)) fs.writeFileSync(path.join(outDir, `${name}.ico`), ico(icoSizes));
    console.log('rendered', name, sizes.join(','));
  } catch (e) { console.error(e); process.exitCode = 1; }
  app.quit();
});
