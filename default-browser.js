'use strict';
// Nexa — navigateur par défaut : s'inscrire auprès du système, et ouvrir les liens et fichiers venus d'autres applis.
//  • Windows : inscription « par utilisateur » (HKCU, sans droits administrateur), comme Chrome ou Firefox,
//    pour apparaître dans Paramètres › Applications › Applications par défaut.
//  • macOS : les types http/https et .html sont déclarés dans l'application (package.json › build.mac).
//  • Linux (AppImage) : Nexa crée son raccourci ~/.local/share/applications/nexa.desktop.
const { app, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const plat = require('./platform');

const FILE_EXT = ['.htm', '.html', '.xhtml', '.shtml', '.pdf', '.svg', '.webp'];
const LINUX_DESKTOP = 'nexa.desktop';
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout: 10000 }, (e, out) => res(e ? null : String(out))));

// Liens et fichiers passés en ligne de commande (Windows, Linux) : « nexa.exe https://… » ou « nexa.exe C:\page.html »
function targetsFromArgv(argv) {
  const out = [];
  for (const a of argv) {
    if (!a || a.startsWith('-')) continue;
    if (/^https?:\/\//i.test(a)) { out.push(a); continue; }
    if (/^file:\/\//i.test(a)) { out.push(a); continue; }
    if (FILE_EXT.includes(path.extname(a).toLowerCase()) && fs.existsSync(a)) out.push(require('url').pathToFileURL(path.resolve(a)).href);
  }
  return out;
}

// ───── Windows : inscription dans le registre de l'utilisateur ─────
function windowsRegFile(exe) {
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  // « -- » : rien après ne peut être pris pour une option de Chromium (lien piégé)
  const cmd = q(`"${exe}" -- "%1"`), icon = q(`${exe},0`);
  const C = 'HKEY_CURRENT_USER\\Software\\Classes';
  const S = 'HKEY_CURRENT_USER\\Software\\Clients\\StartMenuInternet\\Nexa';
  const progid = (id, name) => [
    `[${C}\\${id}]`, `@="${name}"`, id === 'NexaURL' ? '"URL Protocol"=""' : '', '',
    `[${C}\\${id}\\Application]`, '"ApplicationName"="Nexa"', `"ApplicationIcon"="${icon}"`, '"ApplicationCompany"="Nexa"', '',
    `[${C}\\${id}\\DefaultIcon]`, `@="${icon}"`, '',
    `[${C}\\${id}\\shell\\open\\command]`, `@="${cmd}"`, '',
  ];
  return [
    'Windows Registry Editor Version 5.00', '',
    ...progid('NexaURL', 'Lien Nexa'),
    ...progid('NexaHTML', 'Document Nexa'),
    `[${S}]`, '@="Nexa"', '',
    `[${S}\\DefaultIcon]`, `@="${icon}"`, '',
    `[${S}\\shell\\open\\command]`, `@="${q(`"${exe}"`)}"`, '',
    `[${S}\\Capabilities]`, '"ApplicationName"="Nexa"', '"ApplicationDescription"="Navigateur léger et discret"', `"ApplicationIcon"="${icon}"`, '',
    `[${S}\\Capabilities\\StartMenu]`, '"StartMenuInternet"="Nexa"', '',
    `[${S}\\Capabilities\\URLAssociations]`, '"http"="NexaURL"', '"https"="NexaURL"', '',
    `[${S}\\Capabilities\\FileAssociations]`, ...FILE_EXT.map((e) => `"${e}"="NexaHTML"`), '',
    '[HKEY_CURRENT_USER\\Software\\RegisteredApplications]', '"Nexa"="Software\\\\Clients\\\\StartMenuInternet\\\\Nexa\\\\Capabilities"', '',
  ].join('\r\n');
}
async function registerWindows() {
  const file = path.join(os.tmpdir(), `nexa-inscription-${process.pid}.reg`);
  fs.writeFileSync(file, '\ufeff' + windowsRegFile(process.execPath), 'utf16le');
  const ok = (await run('reg', ['import', file])) !== null;
  try { fs.unlinkSync(file); } catch {}
  return ok;
}

// ───── Linux : raccourci du menu des applications (l'AppImage n'en crée pas) ─────
function registerLinux() {
  const exe = process.env.APPIMAGE || process.execPath;
  const dir = path.join(os.homedir(), '.local', 'share', 'applications');
  const iconDir = path.join(os.homedir(), '.local', 'share', 'icons', 'hicolor', '512x512', 'apps');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(iconDir, { recursive: true });
  try { fs.copyFileSync(path.join(__dirname, 'assets', 'icon-1024.png'), path.join(iconDir, 'nexa.png')); } catch {}
  fs.writeFileSync(path.join(dir, LINUX_DESKTOP), [
    '[Desktop Entry]', 'Type=Application', 'Name=Nexa', 'GenericName=Navigateur web', 'Comment=Navigateur léger et discret',
    `Exec="${exe}" -- %U`, 'Icon=nexa', 'Terminal=false', 'Categories=Network;WebBrowser;', 'StartupWMClass=Nexa',
    'MimeType=text/html;application/xhtml+xml;application/pdf;image/svg+xml;x-scheme-handler/http;x-scheme-handler/https;', '',
  ].join('\n'));
  run('update-desktop-database', [dir]);
  return true;
}

// Inscription silencieuse au démarrage (version installée seulement) : Nexa apparaît dans la liste des navigateurs
async function register(settings) {
  if (!app.isPackaged || process.env.NEXA_SMOKE) return false;   // jamais pendant les tests automatiques
  const key = `${process.platform}:${process.env.APPIMAGE || process.execPath}`;
  if (settings.data.browserRegistered === key) return true;
  let ok = false;
  try { ok = plat.WIN ? await registerWindows() : plat.LINUX ? registerLinux() : true; } catch {}
  if (ok) { settings.data.browserRegistered = key; settings.save(); }
  return ok;
}

async function isDefault() {
  try {
    if (plat.WIN) {
      const o = await run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId']);
      return /NexaURL/.test(o || '');
    }
    if (plat.MAC) return app.isDefaultProtocolClient('https');
    if (plat.LINUX) return ((await run('xdg-settings', ['get', 'default-web-browser'])) || '').trim() === LINUX_DESKTOP;
  } catch {}
  return false;
}

// Bouton « Définir par défaut ». Windows ne laisse aucune appli se choisir elle-même :
// on ouvre la page de Nexa dans les Paramètres, où il suffit d'un clic.
async function makeDefault(settings) {
  if (!app.isPackaged) return { ok: false, msg: 'Disponible dans la version installée de Nexa.' };
  settings.data.browserRegistered = null;
  await register(settings);
  if (plat.WIN) {
    await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Nexa');
    return { ok: true, msg: 'Dans les Paramètres qui s’ouvrent, clique sur « Définir par défaut » en haut de la page de Nexa.' };
  }
  if (plat.MAC) {
    // macOS demande lui-même confirmation (« Utiliser Nexa comme navigateur par défaut ? »)
    const a = app.setAsDefaultProtocolClient('http'), b = app.setAsDefaultProtocolClient('https');
    return { ok: a && b, msg: a && b ? 'Confirme dans la fenêtre de macOS.' : 'macOS a refusé : choisis Nexa dans Réglages Système › Bureau et Dock › Navigateur web par défaut.' };
  }
  if (plat.LINUX) {
    const ok = (await run('xdg-settings', ['set', 'default-web-browser', LINUX_DESKTOP])) !== null;
    return { ok, msg: ok ? 'Nexa est maintenant ton navigateur par défaut.' : 'Choisis Nexa dans les paramètres de ton bureau (Applications par défaut › Web).' };
  }
  return { ok: false, msg: '' };
}

module.exports = { targetsFromArgv, register, isDefault, makeDefault, windowsRegFile };
