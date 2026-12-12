// Nexa — génère assets/icon.png et assets/icon.ico à partir de assets/logo.svg.
// Lancer avec : npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, '..', 'assets');
const svg = fs.readFileSync(path.join(out, 'logo.svg'), 'utf8');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256, 1024];   // 1024 : icône macOS et Linux

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<html><body></body></html>');
  const pngs = [], raws = [];
  for (const size of sizes) {
    const [dataUrl, rgba] = await w.webContents.executeJavaScript(`new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = ${size};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, ${size}, ${size});
        const d = g.getImageData(0, 0, ${size}, ${size}).data;
        let bin = ''; for (let i = 0; i < d.length; i++) bin += String.fromCharCode(d[i]);
        ok([c.toDataURL('image/png'), btoa(bin)]);
      };
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
    })`);
    pngs.push(Buffer.from(dataUrl.split(',')[1], 'base64'));
    raws.push(Buffer.from(rgba, 'base64'));
  }
  fs.writeFileSync(path.join(out, 'icon-1024.png'), pngs.pop()); raws.pop(); sizes.pop();
  fs.writeFileSync(path.join(out, 'icon.png'), pngs[pngs.length - 1]);
  // ICO classique : images BMP 32 bits pour les petites tailles (lues partout, barre des tâches comprise),
  // PNG seulement pour 256 px
  const bmp = (size, rgba) => {
    const h = Buffer.alloc(40);
    h.writeUInt32LE(40, 0); h.writeInt32LE(size, 4); h.writeInt32LE(size * 2, 8); h.writeUInt16LE(1, 12); h.writeUInt16LE(32, 14);
    h.writeUInt32LE(0, 16); h.writeUInt32LE(size * size * 4, 20);
    const px = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4, d = (y * size + x) * 4;   // lignes de bas en haut, BGRA
      px[d] = rgba[s + 2]; px[d + 1] = rgba[s + 1]; px[d + 2] = rgba[s]; px[d + 3] = rgba[s + 3];
    }
    const maskRow = Math.ceil(size / 32) * 4;
    return Buffer.concat([h, px, Buffer.alloc(maskRow * size)]);
  };
  const images = sizes.map((s, i) => (s >= 256 ? pngs[i] : bmp(s, raws[i])));
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  const entries = []; let offset = 6 + 16 * sizes.length;
  sizes.forEach((s, i) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(s >= 256 ? 0 : s, 0); e.writeUInt8(s >= 256 ? 0 : s, 1); e.writeUInt8(0, 2); e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(images[i].length, 8); e.writeUInt32LE(offset, 12);
    offset += images[i].length; entries.push(e);
  });
  fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, ...entries, ...images]));
  console.log('icônes générées :', sizes.join(', '));
  app.quit();
});
