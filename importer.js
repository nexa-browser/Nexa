'use strict';
// Nexa — import depuis les autres navigateurs (Chrome, Brave, Edge, Opera, Vivaldi, Arc, Firefox)
//
// Tout est lu sur le PC, en lecture seule : les fichiers du navigateur source sont copiés dans un
// dossier temporaire avant d'être ouverts (ils sont verrouillés quand ce navigateur tourne).
//   • Chromium : Local State (profils, clé de chiffrement), <profil>/Bookmarks (JSON),
//     <profil>/History (SQLite : urls), <profil>/Login Data (SQLite : logins),
//     <profil>/Extensions/<id>/<version>/manifest.json + Preferences / Secure Preferences
//   • Firefox  : profiles.ini, <profil>/places.sqlite (moz_bookmarks, moz_places, moz_historyvisits)
//     (mots de passe Firefox : chiffrés par NSS → import CSV)
// Aucune donnée ne sort du PC.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const HOME = os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const MAC_AS = path.join(HOME, 'Library', 'Application Support');
const XDG = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');

const DAY = 86400000;
const CHROME_EPOCH_MS = 11644473600000;                       // 1601-01-01 → 1970-01-01
const chromeTime = (us) => (us ? Math.round(Number(us) / 1000 - CHROME_EPOCH_MS) : 0);
const toChromeTime = (ms) => BigInt(Math.round((ms + CHROME_EPOCH_MS) * 1000));
const CWS_UPDATE = /clients2\.google\.com\/service\/update2\/crx/;
const isExtId = (s) => /^[a-p]{32}$/.test(s);

// ───── Navigateurs connus et emplacement de leurs profils ─────
// root : dossier « User Data » (plusieurs profils) ; single : le dossier EST le profil (Opera)
// keychain : nom du trousseau macOS / libsecret qui protège la clé des mots de passe
function arcWindowsRoot() {
  try {
    const pk = path.join(LOCAL, 'Packages');
    const d = fs.readdirSync(pk).find((n) => /^TheBrowserCompany\.Arc/i.test(n));
    return d ? path.join(pk, d, 'LocalCache', 'Local', 'Arc', 'User Data') : null;
  } catch { return null; }
}
function browserTable() {
  // tests : faux profils fabriqués dans un dossier (jamais les vraies données de l'utilisateur)
  const fake = process.env.NEXA_IMPORT_FAKE;
  if (fake) return [
    { id: 'chrome', name: 'Google Chrome', engine: 'chromium', keychain: ['Chrome Safe Storage', 'Chrome'], secret: 'chrome', roots: [path.join(fake, 'Chrome', 'User Data')] },
    { id: 'firefox', name: 'Mozilla Firefox', engine: 'firefox', roots: [path.join(fake, 'Firefox')] },
  ];
  const W = (...p) => path.join(LOCAL, ...p), R = (...p) => path.join(ROAMING, ...p);
  const M = (...p) => path.join(MAC_AS, ...p), L = (...p) => path.join(XDG, ...p);
  const pick = (w, m, l) => (WIN ? w : MAC ? m : l);
  return [
    { id: 'chrome', name: 'Google Chrome', engine: 'chromium', keychain: ['Chrome Safe Storage', 'Chrome'], secret: 'chrome',
      roots: pick([W('Google', 'Chrome', 'User Data')], [M('Google', 'Chrome')], [L('google-chrome'), path.join(HOME, '.var', 'app', 'com.google.Chrome', 'config', 'google-chrome')]) },
    { id: 'brave', name: 'Brave', engine: 'chromium', keychain: ['Brave Safe Storage', 'Brave'], secret: 'brave',
      roots: pick([W('BraveSoftware', 'Brave-Browser', 'User Data')], [M('BraveSoftware', 'Brave-Browser')], [L('BraveSoftware', 'Brave-Browser'), path.join(HOME, 'snap', 'brave', 'current', '.config', 'BraveSoftware', 'Brave-Browser')]) },
    { id: 'edge', name: 'Microsoft Edge', engine: 'chromium', keychain: ['Microsoft Edge Safe Storage', 'Microsoft Edge'], secret: 'chromium',
      roots: pick([W('Microsoft', 'Edge', 'User Data')], [M('Microsoft Edge')], [L('microsoft-edge')]) },
    { id: 'opera', name: 'Opera', engine: 'chromium', single: true, keychain: ['Opera Safe Storage', 'Opera'], secret: 'chromium',
      roots: pick([R('Opera Software', 'Opera Stable')], [M('com.operasoftware.Opera')], [L('opera')]) },
    { id: 'operagx', name: 'Opera GX', engine: 'chromium', single: true, keychain: ['Opera Safe Storage', 'Opera'], secret: 'chromium',
      roots: pick([R('Opera Software', 'Opera GX Stable')], [M('com.operasoftware.OperaGX')], []) },
    { id: 'vivaldi', name: 'Vivaldi', engine: 'chromium', keychain: ['Vivaldi Safe Storage', 'Vivaldi'], secret: 'chromium',
      roots: pick([W('Vivaldi', 'User Data')], [M('Vivaldi')], [L('vivaldi')]) },
    { id: 'arc', name: 'Arc', engine: 'chromium', keychain: ['Arc Safe Storage', 'Arc'], secret: 'chromium',
      roots: pick([arcWindowsRoot()].filter(Boolean), [M('Arc', 'User Data')], []) },
    { id: 'chromium', name: 'Chromium', engine: 'chromium', keychain: ['Chromium Safe Storage', 'Chromium'], secret: 'chromium',
      roots: pick([W('Chromium', 'User Data')], [M('Chromium')], [L('chromium'), path.join(HOME, 'snap', 'chromium', 'common', 'chromium')]) },
    { id: 'firefox', name: 'Mozilla Firefox', engine: 'firefox',
      roots: pick([R('Mozilla', 'Firefox')], [M('Firefox')], [path.join(HOME, '.mozilla', 'firefox'), path.join(HOME, 'snap', 'firefox', 'common', '.mozilla', 'firefox'), path.join(HOME, '.var', 'app', 'org.mozilla.firefox', '.mozilla', 'firefox')]) },
  ];
}

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

// ───── SQLite : copie temporaire (le navigateur peut tenir le fichier verrouillé) ─────
let tmpDir = null;
function tmp() {
  if (!tmpDir) tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexa-import-'));
  return tmpDir;
}
function cleanup() { if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} tmpDir = null; } }
function openCopy(file) {
  const { DatabaseSync } = require('node:sqlite');
  const dest = path.join(tmp(), crypto.randomBytes(6).toString('hex') + '.sqlite');
  try { fs.copyFileSync(file, dest); }
  catch (e) { const err = new Error('locked'); err.code = 'LOCKED'; err.cause = e; throw err; }
  for (const ext of ['-wal', '-shm']) if (exists(file + ext)) { try { fs.copyFileSync(file + ext, dest + ext); } catch {} }
  const db = new DatabaseSync(dest);
  return { db, close() { try { db.close(); } catch {} for (const e of ['', '-wal', '-shm']) fs.rmSync(dest + e, { force: true }); } };
}
// les dates de Chrome (microsecondes depuis 1601) dépassent les entiers sûrs de JavaScript : lues en BigInt
const num = (row) => { for (const k in row) if (typeof row[k] === 'bigint') row[k] = Number(row[k]); return row; };
function query(file, sql, params = []) {
  const c = openCopy(file);
  try { const st = c.db.prepare(sql); st.setReadBigInts(true); return st.all(...params).map(num); } finally { c.close(); }
}

// ───── Détection ─────
function chromiumProfiles(b, root) {
  if (b.single) return exists(path.join(root, 'Bookmarks')) || exists(path.join(root, 'History')) ? [{ dir: root, name: 'Profil principal' }] : [];
  const ls = readJson(path.join(root, 'Local State'));
  const cache = ls?.profile?.info_cache || {};
  const dirs = Object.keys(cache).length ? Object.keys(cache) : fs.readdirSync(root).filter((d) => d === 'Default' || /^Profile \d+$/.test(d));
  return dirs.map((d) => ({ dir: path.join(root, d), name: cache[d]?.name || (d === 'Default' ? 'Profil principal' : d), email: cache[d]?.user_name || '' }))
    .filter((p) => exists(path.join(p.dir, 'Bookmarks')) || exists(path.join(p.dir, 'History')));
}
function firefoxProfiles(root) {
  const ini = (() => { try { return fs.readFileSync(path.join(root, 'profiles.ini'), 'utf8'); } catch { return ''; } })();
  const out = [];
  let cur = null;
  for (const line of ini.split(/\r?\n/)) {
    if (/^\[Profile\d+\]/.test(line)) { cur = {}; out.push(cur); continue; }
    if (/^\[/.test(line)) { cur = null; continue; }
    const m = /^(\w+)=(.*)$/.exec(line);
    if (cur && m) cur[m[1]] = m[2];
  }
  return out.filter((p) => p.Path).map((p) => ({
    dir: p.IsRelative === '1' ? path.join(root, p.Path) : p.Path,
    name: p.Name === 'default-release' ? 'Profil principal' : p.Name || p.Path,
    isDefault: p.Default === '1' || /default-release/.test(p.Name || ''),
  })).filter((p) => exists(path.join(p.dir, 'places.sqlite')))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

// Comptages rapides (pour l'écran de choix) ; une source verrouillée renvoie null
function countChromium(dir, days) {
  const c = { bookmarks: 0, history: null, passwords: null, extensions: 0 };
  const bm = readJson(path.join(dir, 'Bookmarks'));
  if (bm?.roots) c.bookmarks = flattenChromium(bm.roots).length;
  try { c.history = query(path.join(dir, 'History'), 'SELECT COUNT(*) n FROM urls WHERE hidden = 0 AND last_visit_time > ?', [toChromeTime(Date.now() - days * DAY)])[0].n; } catch {}
  try { c.passwords = query(path.join(dir, 'Login Data'), "SELECT COUNT(*) n FROM logins WHERE blacklisted_by_user = 0 AND username_value <> ''")[0].n; } catch {}
  c.extensions = chromiumExtensions(dir).length;
  return c;
}
function countFirefox(dir, days) {
  const c = { bookmarks: 0, history: null, passwords: null, extensions: 0, passwordsCsvOnly: true };
  try {
    const cp = openCopy(path.join(dir, 'places.sqlite'));
    try {
      c.bookmarks = cp.db.prepare('SELECT COUNT(*) n FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk WHERE b.type = 1 AND p.url LIKE \'http%\'').get().n;
      c.history = cp.db.prepare('SELECT COUNT(*) n FROM moz_places WHERE hidden = 0 AND last_visit_date > ?').get((Date.now() - days * DAY) * 1000).n;
    } finally { cp.close(); }
  } catch {}
  const logins = readJson(path.join(dir, 'logins.json'));
  if (logins?.logins) c.passwords = logins.logins.length;
  return c;
}

function detect({ days = 90 } = {}) {
  const out = [];
  for (const b of browserTable()) {
    const profiles = [];
    for (const root of b.roots) {
      if (!exists(root)) continue;
      try {
        const list = b.engine === 'firefox' ? firefoxProfiles(root) : chromiumProfiles(b, root);
        for (const p of list) profiles.push({ ...p, root, counts: b.engine === 'firefox' ? countFirefox(p.dir, days) : countChromium(p.dir, days) });
      } catch {}
    }
    if (profiles.length) out.push({ id: b.id, name: b.name, engine: b.engine, profiles });
  }
  cleanup();
  return out;
}

// ───── Favoris ─────
const ROOT_NAMES = { bookmark_bar: 'Barre de favoris', other: 'Autres favoris', synced: 'Favoris sur mobile' };
function flattenChromium(roots) {
  const out = [];
  const walk = (node, trail) => {
    if (!node) return;
    if (node.type === 'url') { if (/^https?:|^file:/.test(node.url || '')) out.push({ url: node.url, title: node.name || node.url, folder: trail.join(' / '), time: chromeTime(node.date_added) || Date.now() }); return; }
    for (const ch of node.children || []) walk(ch, ch.type === 'folder' ? [...trail, ch.name] : trail);
  };
  for (const [k, node] of Object.entries(roots)) if (node && typeof node === 'object' && node.children) walk(node, [ROOT_NAMES[k] || node.name || k]);
  return out;
}
function firefoxBookmarks(dir) {
  const cp = openCopy(path.join(dir, 'places.sqlite'));
  try {
    const rows = cp.db.prepare('SELECT b.id, b.type, b.parent, b.title, b.dateAdded, b.guid, p.url FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position').all();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ROOTS = { toolbar_____: 'Barre personnelle', menu________: 'Menu des marque-pages', unfiled_____: 'Autres marque-pages', mobile______: 'Marque-pages sur mobile' };
    const trail = (id) => {
      const names = [];
      for (let r = byId.get(id), guard = 0; r && guard < 40; r = byId.get(r.parent), guard++) {
        if (r.guid === 'root________') break;
        names.unshift(ROOTS[r.guid] || r.title || 'Dossier');
      }
      return names.join(' / ');
    };
    return rows.filter((r) => r.type === 1 && /^https?:|^file:/.test(r.url || ''))
      .map((r) => ({ url: r.url, title: r.title || r.url, folder: trail(r.parent), time: r.dateAdded ? Math.round(r.dateAdded / 1000) : Date.now() }));
  } finally { cp.close(); }
}
// Fichier HTML « Netscape » exporté par n'importe quel navigateur (Safari compris)
function parseBookmarksHtml(html) {
  const out = [], stack = [];
  const dec = (s) => String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const re = /<DT><H3[^>]*>([\s\S]*?)<\/H3>|<\/DL>|<DT><A\s+([^>]*)>([\s\S]*?)<\/A>/gi;
  let m, pending = null;
  while ((m = re.exec(html))) {
    if (m[1] !== undefined) { pending = dec(m[1].trim()); stack.push(pending); }
    else if (m[0].toUpperCase() === '</DL>') stack.pop();
    else {
      const href = /HREF="([^"]*)"/i.exec(m[2])?.[1];
      const added = Number(/ADD_DATE="(\d+)"/i.exec(m[2])?.[1]) * 1000;
      if (href && /^https?:|^file:/.test(href)) out.push({ url: dec(href), title: dec(m[3].replace(/<[^>]+>/g, '').trim()) || dec(href), folder: stack.join(' / '), time: added || Date.now() });
    }
  }
  return out;
}

// ───── Historique (N derniers jours) ─────
function chromiumHistory(dir, days, limit = 4000) {
  return query(path.join(dir, 'History'),
    "SELECT url, title, visit_count, typed_count, last_visit_time FROM urls WHERE hidden = 0 AND last_visit_time > ? AND url LIKE 'http%' ORDER BY visit_count DESC, last_visit_time DESC LIMIT ?",
    [toChromeTime(Date.now() - days * DAY), limit])
    .map((r) => ({ url: r.url, title: r.title || r.url, visits: Number(r.visit_count) || 1, typed: Number(r.typed_count) || 0, time: chromeTime(r.last_visit_time) }));
}
function firefoxHistory(dir, days, limit = 4000) {
  return query(path.join(dir, 'places.sqlite'),
    "SELECT url, title, visit_count, typed, last_visit_date FROM moz_places WHERE hidden = 0 AND last_visit_date > ? AND url LIKE 'http%' ORDER BY visit_count DESC, last_visit_date DESC LIMIT ?",
    [(Date.now() - days * DAY) * 1000, limit])
    .map((r) => ({ url: r.url, title: r.title || r.url, visits: Number(r.visit_count) || 1, typed: Number(r.typed) || 0, time: Math.round(Number(r.last_visit_date) / 1000) }));
}

// ───── Les 8 sites les plus visités → raccourcis de l'accueil ─────
const BRANDS = {
  youtube: 'YouTube', github: 'GitHub', twitch: 'Twitch', chatgpt: 'ChatGPT', openai: 'OpenAI', stackoverflow: 'Stack Overflow', linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp', tiktok: 'TikTok', reddit: 'Reddit', netflix: 'Netflix', amazon: 'Amazon', wikipedia: 'Wikipédia', instagram: 'Instagram',
  lemonde: 'Le Monde', facebook: 'Facebook', x: 'X', twitter: 'X', discord: 'Discord', spotify: 'Spotify', gmail: 'Gmail', outlook: 'Outlook', leboncoin: 'Leboncoin',
  claude: 'Claude', developer: 'MDN', notion: 'Notion', figma: 'Figma', pronote: 'Pronote', primevideo: 'Prime Video', deepl: 'DeepL', canva: 'Canva',
};
const SKIP_HOSTS = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.brave\.com|qwant\.com|ecosia\.org|yahoo\.com|localhost|newtab|accounts\.[^.]+\.[a-z]+|login\.[^.]+\.[a-z]+)$/i;
function siteName(host) {
  if (host === 'mail.google.com') return 'Gmail';
  if (host === 'developer.mozilla.org') return 'MDN';
  const parts = host.replace(/^www\./, '').split('.');
  const label = parts.length > 2 && /^(m|fr|en|app|web)$/.test(parts[0]) ? parts[1] : parts[0];
  return BRANDS[label] || label.charAt(0).toUpperCase() + label.slice(1);
}
function topSites(history, n = 8) {
  const byHost = new Map();
  for (const h of history) {
    let u; try { u = new URL(h.url); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) continue;
    const host = u.hostname.replace(/^www\./, '');
    if (SKIP_HOSTS.test(host) && host !== 'mail.google.com') continue;
    const e = byHost.get(host) || { host, origin: u.origin, visits: 0, last: 0 };
    e.visits += h.visits || 1; e.last = Math.max(e.last, h.time || 0);
    if (u.pathname === '/' || !e.rootSeen) { e.origin = u.origin; if (u.pathname === '/') e.rootSeen = true; }
    byHost.set(host, e);
  }
  return [...byHost.values()].sort((a, b) => b.visits - a.visits || b.last - a.last).slice(0, n)
    .map((e) => ({ title: siteName(e.host), url: e.origin + '/', visits: e.visits }));
}

// ───── Extensions (IDs Chrome Web Store) ─────
function msg(extDir, manifest, s) {
  const m = /^__MSG_(\w+)__$/.exec(s || '');
  if (!m) return s;
  for (const loc of [manifest.default_locale, 'fr', 'en', 'en_US'].filter(Boolean)) {
    const j = readJson(path.join(extDir, '_locales', loc, 'messages.json'));
    const key = Object.keys(j || {}).find((k) => k.toLowerCase() === m[1].toLowerCase());
    if (key) return j[key].message;
  }
  return s;
}
function chromiumExtensions(dir) {
  const root = path.join(dir, 'Extensions');
  if (!exists(root)) return [];
  const prefs = { ...(readJson(path.join(dir, 'Preferences'))?.extensions?.settings || {}), ...(readJson(path.join(dir, 'Secure Preferences'))?.extensions?.settings || {}) };
  const out = [];
  for (const id of fs.readdirSync(root).filter(isExtId)) {
    try {
      const vers = fs.readdirSync(path.join(root, id)).filter((v) => exists(path.join(root, id, v, 'manifest.json')));
      if (!vers.length) continue;
      vers.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      const ed = path.join(root, id, vers[0]);
      const mf = readJson(path.join(ed, 'manifest.json')) || {};
      const p = prefs[id] || {};
      const store = p.from_webstore === true || CWS_UPDATE.test(mf.update_url || '');
      if (!store) continue;                         // extensions internes, du magasin Edge ou installées à la main : pas sur le Chrome Web Store
      if (mf.theme) continue;                       // thèmes Chrome
      out.push({ id, name: msg(ed, mf, mf.name) || id, version: mf.version || vers[0], enabled: !(p.disable_reasons > 0 || p.state === 0) });
    } catch {}
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

// ───── Mots de passe ─────
// Chromium chiffre chaque mot de passe avec une clé AES, elle-même protégée par le système :
//   Windows : clé AES-256-GCM dans Local State, protégée par DPAPI (session Windows) → préfixe « v10 »
//             « v20 » = chiffrement lié à l'application (Chrome 127+) : seul Chrome sait l'ouvrir → CSV
//   macOS   : mot de passe du trousseau « <Navigateur> Safe Storage » → PBKDF2 → AES-128-CBC
//   Linux   : « v11 » = mot de passe libsecret, « v10 » = « peanuts » → PBKDF2 → AES-128-CBC
function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, out) => (err ? reject(err) : resolve(String(out).trim())));
    if (input != null) { p.stdin.end(input); }
  });
}
// DPAPI sans module natif : PowerShell (System.Security) ; données passées en base64 sur l'entrée standard
async function dpapiUnprotect(buf) {
  const ps = "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))";
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], buf.toString('base64'));
  return Buffer.from(out, 'base64');
}
async function chromiumKey(b, root) {
  if (WIN) {
    const enc = readJson(path.join(root, 'Local State'))?.os_crypt?.encrypted_key;
    if (!enc) return null;
    const raw = Buffer.from(enc, 'base64');
    if (raw.subarray(0, 5).toString() !== 'DPAPI') return null;
    return { win: await dpapiUnprotect(raw.subarray(5)) };
  }
  if (MAC) {
    // le système demande l'autorisation à l'utilisateur (fenêtre du trousseau)
    const pass = await run('security', ['find-generic-password', '-w', '-s', b.keychain[0], '-a', b.keychain[1]]).catch(() => null);
    return pass ? { cbc: crypto.pbkdf2Sync(pass, 'saltysalt', 1003, 16, 'sha1') } : null;
  }
  const keys = { v10: crypto.pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1') };
  const sec = await run('secret-tool', ['lookup', 'application', b.secret || 'chromium']).catch(() => null);
  if (sec) keys.v11 = crypto.pbkdf2Sync(sec, 'saltysalt', 1, 16, 'sha1');
  return { linux: keys };
}
function decryptValue(key, buf) {
  if (!buf || !buf.length) return '';
  const tag = buf.subarray(0, 3).toString();
  if (key.win) {
    if (tag !== 'v10') return null;                 // v20 (lié à Chrome) ou ancien format DPAPI : non pris en charge ici
    const nonce = buf.subarray(3, 15), body = buf.subarray(15, buf.length - 16), auth = buf.subarray(buf.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', key.win, nonce); d.setAuthTag(auth);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  }
  const k = key.cbc || key.linux?.[tag];
  if (!k || (tag !== 'v10' && tag !== 'v11')) return null;
  const d = crypto.createDecipheriv('aes-128-cbc', k, Buffer.alloc(16, ' '));
  return Buffer.concat([d.update(buf.subarray(3)), d.final()]).toString('utf8');
}
async function chromiumPasswords(b, profile) {
  const rows = query(path.join(profile.dir, 'Login Data'),
    "SELECT origin_url, signon_realm, username_value, password_value FROM logins WHERE blacklisted_by_user = 0 AND username_value <> ''");
  if (!rows.length) return { items: [], failed: 0 };
  const key = await chromiumKey(b, b.single ? profile.dir : profile.root).catch(() => null);
  const items = []; let failed = 0;
  for (const r of rows) {
    let pass = null;
    try { pass = key ? decryptValue(key, Buffer.from(r.password_value || [])) : null; } catch { pass = null; }
    if (pass == null || pass === '') { failed++; continue; }
    items.push({ origin: originOf(r.origin_url || r.signon_realm), username: r.username_value, password: pass });
  }
  return { items, failed };
}
const originOf = (u) => { try { const x = new URL(u); return x.origin; } catch { return String(u || ''); } };

// CSV exporté par Chrome, Edge, Brave, Opera, Firefox, Safari, Bitwarden, 1Password…
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function parsePasswordCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { items: [], error: 'Fichier vide' };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iu = col('url', 'login_uri', 'website', 'origin', 'web site', 'site', 'adresse web');
  const iname = col('username', 'login_username', 'login', 'user', 'email', 'nom d’utilisateur', "nom d'utilisateur", 'identifiant');
  const ip = col('password', 'login_password', 'mot de passe', 'pass');
  if (iu < 0 || ip < 0) return { items: [], error: 'Colonnes « url » et « password » introuvables' };
  const items = rows.slice(1).map((r) => ({ origin: originOf(r[iu]), username: iname >= 0 ? r[iname] || '' : '', password: r[ip] || '' }))
    .filter((x) => /^https?:\/\//.test(x.origin) && x.password);
  return { items };
}

// ───── Lecture complète d'un profil ─────
async function read(sourceId, profileDir, what = {}, { days = 90 } = {}) {
  const b = browserTable().find((x) => x.id === sourceId);
  if (!b) throw new Error('Navigateur inconnu');
  const root = b.roots.find((r) => profileDir === r || profileDir.startsWith(r + path.sep)) || b.roots[0];
  const profile = { dir: profileDir, root };
  const res = { source: b.name, errors: [] };
  const guard = async (k, fn) => {
    try { res[k] = await fn(); }
    catch (e) { res.errors.push({ what: k, locked: e.code === 'LOCKED', message: e.code === 'LOCKED' ? `Ferme ${b.name} puis réessaie` : e.message }); }
  };
  const ff = b.engine === 'firefox';
  if (what.bookmarks) await guard('bookmarks', () => (ff ? firefoxBookmarks(profileDir) : flattenChromium(readJson(path.join(profileDir, 'Bookmarks'))?.roots || {})));
  if (what.history || what.shortcuts) await guard('history', () => (ff ? firefoxHistory(profileDir, days) : chromiumHistory(profileDir, days)));
  if (what.shortcuts && res.history) res.shortcuts = topSites(res.history);
  if (what.extensions && !ff) res.extensions = chromiumExtensions(profileDir);
  if (what.passwords) {
    if (ff) res.errors.push({ what: 'passwords', csv: true, message: 'Firefox chiffre ses mots de passe à sa façon : exporte-les en CSV (Paramètres › Mots de passe › ⋯ › Exporter)' });
    else await guard('passwords', () => chromiumPasswords(b, profile));
  }
  cleanup();
  return res;
}

module.exports = { detect, read, topSites, parsePasswordCsv, parseBookmarksHtml, browserTable, siteName, _test: { decryptValue, chromiumKey, dpapiUnprotect, parseCsv, chromeTime, toChromeTime, flattenChromium } };
