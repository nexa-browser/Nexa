'use strict';
// Nexa — démarrage. Avant de charger l'application, on regarde si une version plus récente
// a été compilée (dossier release/update du projet) : si oui, elle est copiée dans le profil
// de Nexa et lancée à la place. Pas besoin de réinstaller avec le .exe.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const Module = require('module');

const BUILT = require('./package.json').version;
const cmp = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
const readVersion = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version; } catch { return null; } };

let entry = path.join(__dirname, 'main.js');
global.nexaBoot = { built: BUILT, version: BUILT, updated: null, fullUpdate: null, dir: __dirname };

if (app.isPackaged) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'));
    global.nexaBoot.info = info;
    // (NEXA_UPDATE_ROOT / NEXA_UPDATE_SRC : uniquement pour les tests)
    const root = process.env.NEXA_UPDATE_ROOT || path.join(app.getPath('appData'), 'Nexa', 'updates');
    const curDir = path.join(root, 'current');
    let cur = readVersion(curDir);
    if (cur && cmp(cur, BUILT) <= 0) { fs.rmSync(curDir, { recursive: true, force: true }); cur = null; } // l'installateur est plus récent
    const src = process.env.NEXA_UPDATE_SRC || info.updateDir;
    const manFile = src && path.join(src, 'update-manifest.json');
    if (manFile && fs.existsSync(manFile)) {
      const man = JSON.parse(fs.readFileSync(manFile, 'utf8'));
      const have = cur || BUILT;
      if (cmp(man.version, have) > 0) {
        if (String(man.electron) === process.versions.electron.split('.')[0]) {
          const tmp = path.join(root, 'next');
          fs.rmSync(tmp, { recursive: true, force: true });
          fs.mkdirSync(root, { recursive: true });
          fs.cpSync(src, tmp, { recursive: true });
          if (readVersion(tmp) === man.version) {
            fs.rmSync(curDir, { recursive: true, force: true });
            fs.renameSync(tmp, curDir);
            global.nexaBoot.updated = { from: have, to: man.version };
            cur = man.version;
          }
        } else {
          // nouvelle version d'Electron : il faut l'installateur complet
          global.nexaBoot.fullUpdate = { version: man.version, setup: man.setup };
        }
      }
    }
    if (cur && fs.existsSync(path.join(curDir, 'main.js'))) {
      entry = path.join(curDir, 'main.js');
      global.nexaBoot.version = cur;
      global.nexaBoot.dir = curDir;
      // les modules (bloqueur de pubs…) restent ceux de la version installée
      process.env.NODE_PATH = [path.join(__dirname, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
      Module._initPaths();
    }
  } catch (e) { console.error('[mise à jour]', e); }
}

require(entry);
