'use strict';
// Nexa — navigateur personnel (processus principal Electron)
const {
  app, BrowserWindow, WebContentsView, session, ipcMain, protocol, Menu,
  dialog, shell, clipboard, ClipboardItem, net, safeStorage, Notification, nativeImage, nativeTheme, screen, systemPreferences, webFrameMain, webContents,
} = require('electron');
const crypto = require('crypto');
const cookieRej = require('./cookie-reject');
const translateMod = require('./translate');
const trPage = require('./translate-page');
const plat = require('./platform');
const defBrowser = require('./default-browser');
const path = require('path');
const ai = require('./ai');
const vpnMod = require('./vpn');
const shield = require('./shield');
let extensions = null;   // extensions Chrome (Web Store) — onglets normaux uniquement
let extQuiet = false;    // nos propres retraits d'onglet ne doivent pas fermer l'onglet
function extForget(wc) { if (!extensions || !wc) return; extQuiet = true; try { extensions.removeTab(wc); } catch {} finally { extQuiet = false; } }
let vpn = null;
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const voiceCmd = require('./voice-commands');
const importer = require('./importer');
const pageAct = require('./page-actions');

// ─────────────────────────── Constantes ───────────────────────────
const SEARCH_URL = 'https://search.brave.com/search?q=';
const HOME_URL = 'nexa://home/';
const STRIP_H = 44;            // barre d'onglets
const TOOLBAR_H = 48;          // barre d'outils
const FIND_H = 46;             // barre de recherche dans la page
const INSET = 8;               // marge autour de la page (effet « carte »)
const RADIUS = 14;             // coins arrondis de la page
// Couleurs du cadre selon le thème (sombre par défaut ; clair ou « comme Windows » au choix)
const THEMES = { dark: { bg: '#0c0c0d', page: '#121213', sym: '#a1a1a6', panel: '#1b1b1d' }, light: { bg: '#e8e8eb', page: '#eeeef0', sym: '#55555b', panel: '#ffffff' } };
const theme = () => THEMES[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
let BG = THEMES.dark.bg;
let PAGE_BG = THEMES.dark.page;
const PAGES_DIR = path.join(__dirname, 'pages');
const ICON = path.join(__dirname, 'assets', 'icon.ico');
const windowIcon = () => { const i = nativeImage.createFromPath(ICON); return i.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')) : i; };
const DISCARD_AFTER = 10 * 60 * 1000;  // onglet inactif 10 min → mis en veille
const GESTURE_WINDOW = 5000;           // durée d'une « activation utilisateur » (comme Chromium)
// Connexion Google : pages où l'identité Chrome doit être parfaite dès la 1re requête
const GOOGLE_AUTH_URLS = ['*://*.google.com/*', '*://*.google.fr/*', '*://*.youtube.com/*', '*://*.gstatic.com/*', '*://*.googleapis.com/*', '*://*.googleusercontent.com/*'];
const ASSISTANT_W = 500;
const NOTES_URL = 'nexa://notes/';

const DEFAULT_SHORTCUTS = [
  { title: 'YouTube', url: 'https://www.youtube.com/' },
  { title: 'Twitch', url: 'https://www.twitch.tv/' },
  { title: 'GitHub', url: 'https://github.com/' },
  { title: 'Claude', url: 'https://claude.ai/' },
  { title: 'Stack Overflow', url: 'https://stackoverflow.com/' },
  { title: 'MDN', url: 'https://developer.mozilla.org/fr/' },
];

// Régies connues pour les pop-unders (en plus des listes de filtrage)
const POPUNDER_HOSTS = /(^|\.)(popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|adsterra\.com|adsterratech\.com|exoclick\.com|juicyads\.com|hilltopads\.net|clickadu\.com|adcash\.com|onclickads\.net|onclkds\.com|onclickperformance\.com|popmyads\.com|admaven\.com|ad-maven\.com|trafficjunky\.(com|net)|clickaine\.com|monetag\.com|galaksion\.com|evadav\.com|a-ads\.com|bidvertiser\.com|popunder\.net|zeropark\.com|richads\.com|trafficstars\.com)$/i;

// ─────────────────────────── Réglages Chromium (mémoire / vitesse) ───────────────────────────
app.commandLine.appendSwitch('process-per-site');                 // un seul processus par site
// tests du VPN par site : faux domaines *.nexa-test servis par le site de test local
if (process.env.NEXA_SMOKE && process.env.NEXA_VPN_FAKE) app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.nexa-test 127.0.0.1:47125');
app.commandLine.appendSwitch('enable-features', 'ParallelDownloading');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter,DialMediaRouteProvider' + (process.env.NEXA_SMOKE_RENDER ? ',CalculateNativeWinOcclusion' : '')); // pas de processus « de réserve », pas de Chromecast
if (process.env.NEXA_SMOKE_RENDER) { app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows'); }   // tests : la fenêtre cachée continue de dessiner
app.commandLine.appendSwitch('disk-cache-size', String(200 * 1024 * 1024));   // cache web plafonné à 200 Mo

protocol.registerSchemesAsPrivileged([
  { scheme: 'nexa', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

app.setName('Nexa');
if (process.env.NEXA_SMOKE) app.setPath('userData', path.join(process.env.NEXA_SMOKE, 'profile'));
if (process.env.NEXA_SMOKE_NOGPU) app.disableHardwareAcceleration();   // tests sans carte graphique (captures)
// Mode Performance : lu avant le démarrage de Chromium, car ces options ne changent qu'au lancement.
//  • pas de cache « précédent / suivant » : une page quittée (YouTube…) ne reste pas en mémoire (≈ 300 Mo chacune)
//  • pas de préchargement de pages (règles de spéculation) : rien ne se charge avant le clic
const PERF_AT_START = (() => { try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')).perf === true; } catch { return false; } })();
if (PERF_AT_START) app.commandLine.appendSwitch('disable-features', 'BackForwardCache,Prerender2,SpeculationRulesPrefetchFuture');
// Identité Windows (barre des tâches, épingles, notifications). Seule la version installée
// porte l'identifiant de Nexa : la version de développement (electron.exe) en a un autre,
// sinon Windows confond les deux et affiche le logo et le nom « Electron ».
// (3.4 : nouvel identifiant, l'ancien était aussi porté par un raccourci « Electron » parasite → icône vide)
const APP_ID = app.isPackaged ? 'fr.nexa.navigateur' : 'fr.nexa.navigateur.dev';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

// User-Agent identique à Chrome (sans Electron/Nexa) : rien ne trahit le navigateur
const CHROME_FULL = process.versions.chrome;
const CHROME_MAJOR = CHROME_FULL.split('.')[0];
// Le vrai Chrome n'annonce que la version majeure (« Chrome/156.0.0.0 ») : un numéro complet trahit un navigateur intégré.
const UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const ACCEPT_LANG = 'fr-FR,fr,en-US,en';   // Chromium ajoute lui-même les « q= »
const UA_BRANDS = [
  { brand: 'Not:A-Brand', version: '8' }, { brand: 'Chromium', version: CHROME_MAJOR }, { brand: 'Google Chrome', version: CHROME_MAJOR },
];
const UA_METADATA = {
  brands: UA_BRANDS,
  fullVersionList: [
    { brand: 'Not:A-Brand', version: '8.0.0.0' }, { brand: 'Chromium', version: CHROME_FULL }, { brand: 'Google Chrome', version: CHROME_FULL },
  ],
  fullVersion: CHROME_FULL, platform: 'Windows', platformVersion: '19.0.0', architecture: 'x86', model: '', mobile: false, bitness: '64', wow64: false,
};
const SEC_CH_UA = UA_BRANDS.map((b) => `"${b.brand}";v="${b.version}"`).join(', ');
const SEC_CH_UA_FULL = UA_METADATA.fullVersionList.map((b) => `"${b.brand}";v="${b.version}"`).join(', ');
// En-têtes « client hints » d'un Chrome Windows (ceux que Google demande via Accept-CH)
const CH_HEADERS = {
  'sec-ch-ua': SEC_CH_UA, 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-ch-ua-full-version-list': SEC_CH_UA_FULL, 'sec-ch-ua-full-version': `"${CHROME_FULL}"`, 'sec-ch-ua-platform-version': '"19.0.0"',
  'sec-ch-ua-arch': '"x86"', 'sec-ch-ua-bitness': '"64"', 'sec-ch-ua-model': '""', 'sec-ch-ua-wow64': '?0',
};
app.userAgentFallback = UA;

// ─────────────────────────── Stockage JSON ───────────────────────────
class JsonStore {
  constructor(name, defaults) {
    this.file = path.join(app.getPath('userData'), name);
    this.timer = null;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = Array.isArray(defaults) ? raw : { ...defaults, ...raw };
    } catch {
      this.data = structuredClone(defaults);
    }
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 1000);
  }
  flush() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) { console.error('Sauvegarde impossible', this.file, e); }
  }
}

let settings, bookmarks, history, wikiCache, notes;

// ─────────────────────────── État ───────────────────────────
let win = null;
let mainSession = null;
let privateSession = null;
let blocker = null;
let blockerReady = null;
let seq = 0;
const tabs = new Map();       // id onglet -> onglet
const wcToTab = new Map();    // id webContents -> onglet
let order = [];
let activeId = null;
const closedTabs = [];
let findOpen = false;
let htmlFullscreen = false;
let split = null;             // écran scindé de la fenêtre courante : { a: onglet gauche, b: onglet droit, ratio }
// Plusieurs fenêtres : chaque fenêtre a son contexte (onglets, onglet actif…). Les variables
// globales ci-dessus sont celles de la fenêtre « courante » ; on bascule au focus / à chaque événement.
const wins = [];
let cur = null;
function saveCtx() { if (cur) Object.assign(cur, { win, order, activeId, findOpen, htmlFullscreen, split }); }
function useCtx(W, { overlays = true } = {}) {
  if (!W || W === cur || W.win.isDestroyed()) return;
  saveCtx();
  const prev = win;
  cur = W; ({ win, order, activeId, findOpen, htmlFullscreen } = W); split = W.split || null;
  if (!overlays) return;
  if (paletteOpen) closePalette();
  if (peek && peek.W !== W) closePeek();
  if (assistantView && prev && !prev.isDestroyed()) {
    try { prev.contentView.removeChildView(assistantView); } catch {}
    win.contentView.addChildView(assistantView); layoutAssistant();
  }
}
function inCtx(W, fn) {   // exécute fn dans le contexte d'une autre fenêtre, sans changer de fenêtre active
  if (!W || W === cur) return fn();
  if (W.win.isDestroyed()) return;   // fenêtre déjà fermée : impossible d'y basculer (sinon fn se rappellerait à l'infini)
  const back = cur;
  useCtx(W, { overlays: false });
  try { return fn(); } finally { if (back && !back.win.isDestroyed()) useCtx(back, { overlays: false }); }
}
const ctxActive = (W) => (W === cur ? activeId : W?.activeId);
const ctxSplit = (W) => (W === cur ? split : W?.split) || null;
const inSplit = (id, S = split) => !!S && (S.a === id || S.b === id);
// onglet affiché dans sa fenêtre (seul, ou l'un des deux panneaux de l'écran scindé)
const isShown = (t) => !!t && (t.id === ctxActive(t.W) || (inSplit(t.id, ctxSplit(t.W)) && inSplit(ctxActive(t.W), ctxSplit(t.W))));
const orphan = (t) => !!t?.W && t.W.win.isDestroyed();     // onglet resté d'une fenêtre déjà détruite
function dropOrphan(tab) {   // range un onglet dont la fenêtre n'existe plus, sans toucher à l'interface
  tabs.delete(tab.id);
  const k = tab.W.order.indexOf(tab.id); if (k >= 0) tab.W.order.splice(k, 1);
  if (tab.wc) {
    extForget(tab.wc); wcToTab.delete(tab.wc.id);
    try { if (!tab.wc.isDestroyed()) tab.wc.close(); } catch {}
  }
}
const downloads = [];

// ─────────────────────────── Utilitaires ───────────────────────────
function toUrl(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^(https?|file|nexa|about|view-source):/i.test(s)) return s;
  if (/^localhost(:\d+)?(\/|$)/i.test(s) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(s)) return 'http://' + s;
  if (!/\s/.test(s) && /^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
  return SEARCH_URL + encodeURIComponent(s);
}
const isInternal = (url) => typeof url === 'string' && url.startsWith('nexa://');
const isHome = (url) => !url || url.startsWith(HOME_URL) || url === 'nexa://home';
const displayUrl = (tab) => (isHome(tab.url) ? '' : tab.url);
function senderIsUI(e) {
  const W = wins.find((x) => !x.win.isDestroyed() && x.win.webContents === e.sender);
  if (!W) return false;
  useCtx(W);
  return true;
}
function senderIsInternal(e) {
  let ok = false;
  try { ok = isInternal(e.senderFrame?.url || e.sender.getURL()); } catch {}
  if (ok) { const t = wcToTab.get(e.sender.id); if (t?.W && t.W !== cur) useCtx(t.W); }
  return ok;
}
function preconnect(url, ses = mainSession) {
  try { if (/^https?:/i.test(url)) ses.preconnect({ url: new URL(url).origin, numSockets: 1 }); } catch {}
}

// ─────────────────────────── Protocole nexa:// ───────────────────────────
async function handleNexa(request) {
  const u = new URL(request.url);
  // Fond d'écran choisi par l'utilisateur (copié dans le dossier de Nexa)
  if (u.hostname === 'wallpaper') {
    const f = settings.data.wallpaper?.file;
    if (!f || !fs.existsSync(f)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  }
  let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if (!rel) rel = `${u.hostname}.html`;
  const file = path.normalize(path.join(PAGES_DIR, rel));
  if (!file.startsWith(PAGES_DIR)) return new Response('Interdit', { status: 403 });
  return net.fetch(pathToFileURL(file).toString());
}

// ─────────────────────────── Sessions ───────────────────────────
const PERMISSION_LABELS = {
  media: 'utiliser ta caméra et/ou ton micro',
  geolocation: 'connaître ta position',
  notifications: "t'envoyer des notifications",
  'display-capture': 'capturer ton écran',
  midi: 'accéder à tes appareils MIDI',
  midiSysex: 'accéder à tes appareils MIDI',
  openExternal: 'ouvrir une application de ton PC',
};
const permissionMemory = new Map();

function setupSession(ses) {
  ses.setUserAgent(UA, ACCEPT_LANG);
  ses.setSpellCheckerEnabled(false); // économise la mémoire du dictionnaire
  ses.protocol.handle('nexa', handleNexa);

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const auto = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock'];
    if (auto.includes(permission)) return callback(true);
    let label = PERMISSION_LABELS[permission];
    if (!label || !win) return callback(false);
    if (permission === 'openExternal' && details.externalURL) {
      const proto = String(details.externalURL).split(':')[0].toLowerCase();
      // jamais de fichiers ou de commandes système depuis une page web
      if (/^(file|ms-msdt|search-ms|ms-officecmd|ms-settings|shell|vbscript|javascript|ms-cxh|ms-appinstaller)$/.test(proto)) return callback(false);
      label = `ouvrir une application de ton PC (${proto}:)`;
    }
    let origin = '';
    try { origin = new URL(details.requestingUrl || wc.getURL()).host; } catch {}
    const key = origin + '|' + permission;
    if (permissionMemory.has(key)) return callback(permissionMemory.get(key));
    dialog.showMessageBox(win, {
      type: 'question', buttons: ['Autoriser', 'Refuser'], defaultId: 1, cancelId: 1,
      title: 'Autorisation', message: `${origin || 'Ce site'} veut ${label}.`,
      detail: "Ton choix sera retenu jusqu'à la fermeture de Nexa.",
    }).then(({ response }) => {
      permissionMemory.set(key, response === 0);
      callback(response === 0);
    }).catch(() => callback(false));
  });

  // Comme un vrai navigateur : notifications, position, micro/caméra… ne sont pas accordés
  // d'office (Electron dit « autorisé » à tous les sites, ce qui le trahit).
  const ASK_FIRST = new Set(['notifications', 'geolocation', 'media', 'midiSysex', 'idle-detection', 'clipboard-read', 'window-management', 'storage-access', 'top-level-storage-access']);
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    if (!ASK_FIRST.has(permission)) return true;
    if (requestingOrigin?.startsWith('nexa:')) return true;
    let origin = '';
    try { origin = new URL(requestingOrigin).host; } catch {}
    return permissionMemory.get(origin + '|' + permission) === true;
  });

  ses.on('will-download', onDownload);

  // Google refuse la connexion aux navigateurs « intégrés ». Sur ses pages de connexion,
  // les en-têtes sont ceux d'un Google Chrome (le JavaScript est aligné par applyIdentity).
  ses.webRequest.onBeforeSendHeaders({ urls: GOOGLE_AUTH_URLS }, (d, cb) => {
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) if (/^(user-agent|sec-ch-ua.*)$/i.test(k)) delete h[k];
    h['User-Agent'] = UA;
    if (d.url.startsWith('https:')) Object.assign(h, CH_HEADERS);
    cb({ requestHeaders: h });
  });
}

// ─────────────────────────── Bloqueur de pubs ───────────────────────────
// Discrétion : les éléments masqués passent par des feuilles de style « utilisateur »
// (invisibles pour le JavaScript des pages), les scripts-appâts anti-adblock sont
// remplacés par des leurres neutres (redirect) au lieu d'être bloqués, et les listes
// uBlock incluent les correctifs anti-détection.
async function initBlocker() {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const cache = path.join(app.getPath('userData'), 'adblock-engine-v2.bin');
    try {
      if (Date.now() - fs.statSync(cache).mtimeMs > 5 * 24 * 3600 * 1000) fs.unlinkSync(cache);
    } catch {}
    blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
      path: cache, read: fs.promises.readFile, write: fs.promises.writeFile,
    });
    const onBlocked = (req) => {
      const tracker = shield.isTracker(req.hostname);
      settings.data.blockedTotal = (settings.data.blockedTotal || 0) + 1;
      if (tracker) settings.data.trackersTotal = (settings.data.trackersTotal || 0) + 1;
      settings.save();
      const tab = wcToTab.get(req.tabId);
      if (tab) { tab.blocked++; if (tracker) tab.trackers = (tab.trackers || 0) + 1; if (tab.id === activeId) pushState(); }
    };
    blocker.updateFromDiff({ added: [
      '@@||accounts.google.com^$document', '@@||accounts.youtube.com^$document', '@@||myaccount.google.com^$document',
      '@@||accounts.google.com^', '@@||ssl.gstatic.com^$domain=accounts.google.com', '@@||www.gstatic.com^$domain=accounts.google.com',
      '@@||play.google.com^$domain=accounts.google.com', '@@||apis.google.com^$domain=accounts.google.com',
      // anti-traceur : pas de « pings » de suivi vers d'autres sites (<a ping>, sendBeacon)
      '*$ping,third-party',
    ] });
    blocker.on('request-blocked', onBlocked);
    blocker.on('request-redirected', onBlocked);
    if (settings.data.adblock) { enableBlocking(mainSession); enableBlocking(privateSession); }
    pushState();
  } catch (e) {
    console.error('Bloqueur indisponible :', e.message);
    blocker = null;
  }
}

// Ghostery n'accepte qu'une session pour ses handlers IPC (globaux, indépendants de la session).
function enableBlocking(ses) {
  if (!blocker || blocker.isBlockingEnabled(ses)) return;
  ipcMain.removeHandler('@ghostery/adblocker/inject-cosmetic-filters');
  ipcMain.removeHandler('@ghostery/adblocker/is-mutation-observer-enabled');
  blocker.enableBlockingInSession(ses);
}

function setAdblock(on) {
  settings.data.adblock = on;
  settings.save();
  if (blocker) {
    for (const ses of allSessions()) {
      if (on) enableBlocking(ses);
      else if (blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses);
    }
  }
  sfx(on ? 'on' : 'off');
  pushState();
  activeTab()?.wc?.reload();
}

function isAdUrl(url, sourceUrl) {
  let host;
  try { host = new URL(url).hostname; } catch { return false; }
  if (POPUNDER_HOSTS.test(host)) return true;
  if (!blocker) return false;
  try {
    const { Request } = require('@ghostery/adblocker-electron');
    for (const type of ['main_frame', 'sub_frame']) {
      if (blocker.match(Request.fromRawDetails({ url, sourceUrl: sourceUrl || '', type })).match) return true;
    }
  } catch {}
  return false;
}

// ─────────────────────────── Bloqueur de pop-ups (discret) ───────────────────────────
// Au lieu de renvoyer `null` à window.open (ce que les scripts anti-bloqueur détectent),
// on crée une fenêtre invisible, on stoppe son chargement et on la ferme peu après :
// pour la page, c'est comme si l'utilisateur avait fermé la pop-up lui-même.
function stealthBlockPopup(tab) {
  tab.popups++;
  tab.pendingStealth++;
  settings.data.popupsTotal = (settings.data.popupsTotal || 0) + 1;
  settings.save();
  if (tab.id === activeId) {
    win?.webContents.send('toast', 'Pop-up bloquée');
    pushState();
  }
  return {
    action: 'allow',
    outlivesOpener: false,
    overrideBrowserWindowOptions: {
      show: false, width: 320, height: 240, skipTaskbar: true, focusable: false,
      paintWhenInitiallyHidden: false, backgroundColor: BG,
      webPreferences: { backgroundThrottling: true, images: false, autoplayPolicy: 'document-user-activation-required' },
    },
  };
}

// ─────────────────────────── Historique / favoris ───────────────────────────
function addHistory(tab) {
  if (tab.private || !tab.url || isInternal(tab.url) || tab.url.startsWith('about:')) return;
  const h = history.data;
  const last = h[h.length - 1];
  if (last && last.url === tab.url) last.time = Date.now();
  else {
    h.push({ url: tab.url, title: tab.title || tab.url, favicon: tab.favicon || null, time: Date.now() });
    if (h.length > 5000) h.splice(0, h.length - 4000);
  }
  history.save();
}

function updateHistoryMeta(tab) {
  if (tab.private) return;
  const h = history.data;
  for (let i = h.length - 1; i >= Math.max(0, h.length - 20); i--) {
    if (h[i].url === tab.url) {
      if (tab.title) h[i].title = tab.title;
      if (tab.favicon) h[i].favicon = tab.favicon;
      history.save();
      break;
    }
  }
}

const isBookmarked = (url) => !!url && bookmarks.data.some((b) => b.url === url);

function toggleBookmark(tab = activeTab()) {
  if (!tab || !tab.url || isInternal(tab.url)) return;
  const i = bookmarks.data.findIndex((b) => b.url === tab.url);
  if (i >= 0) bookmarks.data.splice(i, 1);
  else bookmarks.data.unshift({ url: tab.url, title: tab.title || tab.url, favicon: tab.favicon || null, time: Date.now() });
  bookmarks.save();
  sfx(i >= 0 ? 'unstar' : 'star');
  pushState();
}

// Bruitages joués par l'interface (pages/sfx.js)
const soundCfg = () => ({ enabled: settings.data.sounds !== false && !perfOn(), volume: settings.data.soundVolume ?? 0.55, off: settings.data.soundOff || [] });
const nexaVersion = () => global.nexaBoot?.version || app.getVersion();
function sfx(name) { if (settings.data.sounds !== false && !perfOn() && win && !win.isDestroyed()) win.webContents.send('sfx', name); }

// ─────────────────────────── Onglets ───────────────────────────
function focusAddress() {
  if (!win || win.isDestroyed()) return;
  win.webContents.focus();                       // le clavier quitte la page de l'onglet…
  win.webContents.send('focus-address');         // …et va dans la barre d'adresse, texte sélectionné
}
const activeTab = () => tabs.get(activeId);

// Un onglet peut exister sans page chargée (« en veille ») : il ne consomme alors
// presque rien. La page est (re)créée à l'activation, avec son historique.
function createTab(url = HOME_URL, opts = {}) {
  const tab = {
    id: ++seq, private: !!opts.private, space: spaceGet(opts.space) ? opts.space : spaceOf(cur), pinned: !!opts.pinned,
    title: opts.title || (isHome(url) ? 'Nouvel onglet' : url), url, favicon: opts.favicon || null,
    loading: false, blocked: 0, trackers: 0, popups: 0, pendingStealth: 0,
    view: null, wc: null, discarded: true, navEntries: null, navIndex: 0,
    lastActive: Date.now(), lastGesture: 0, gestureUsed: true, error: false, W: cur,
  };
  tabs.set(tab.id, tab);
  const idx = opts.afterActive && activeId != null ? order.indexOf(activeId) + 1 : order.length;
  order.splice(idx, 0, tab.id);
  sortPinned();

  if (!opts.lazy) mountTab(tab);
  if (!opts.lazy && !opts.silent) sfx(opts.background ? 'pop' : 'open');
  if (!opts.background && !opts.lazy) activateTab(tab.id);
  else pushState();
  if (!opts.background && isHome(url)) {
    // nouvel onglet : on peut taper tout de suite (le clavier va à la barre, pas à la page)
    focusAddress();
    setTimeout(() => { if (activeId === tab.id && isHome(tab.url)) focusAddress(); }, 120);
  }
  return tab;
}

function mountTab(tab) {
  if (tab.wc) return;
  if (tab.W && tab.W !== cur) return inCtx(tab.W, () => mountTab(tab));
  const view = new WebContentsView({
    webPreferences: {
      session: tabSession(tab),
      preload: path.join(__dirname, 'preload-tab.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: true,
      v8CacheOptions: 'bypassHeatCheck',  // compile le JS en cache dès la 1re visite → pages plus rapides
    },
  });
  view.setBackgroundColor(PAGE_BG);
  view.setBorderRadius(RADIUS);
  view.setVisible(false);
  tab.view = view;
  tab.wc = view.webContents;
  tab.discarded = false;
  wcToTab.set(tab.wc.id, tab);
  win.contentView.addChildView(view);
  wireTab(tab);
  try { if (extOk(tab)) extensions?.addTab(tab.wc, win); } catch {}
  applyIdentity(tab.wc);
  applyColorScheme(tab, tab.url);
  if (assistantView) win.contentView.addChildView(assistantView); // l'assistant reste au premier plan

  if (tab.navEntries?.length) {
    tab.wc.navigationHistory.restore({ entries: tab.navEntries, index: tab.navIndex }).catch(() => {});
    tab.navEntries = null;
  } else if (tab.lensImg) {
    lensPost(tab.wc, tab.lensImg);
  } else {
    tab.wc.loadURL(guardUrl(tab, tab.url) || tab.url).catch(() => {});
  }
}

function discardTab(tab) {
  if (!tab.wc || isShown(tab)) return false;
  extForget(tab.wc);
  try { if (tab.wc.isCurrentlyAudible() || tab.wc.isDevToolsOpened()) return false; } catch {}
  try {
    tab.navEntries = tab.wc.navigationHistory.getAllEntries();
    tab.navIndex = tab.wc.navigationHistory.getActiveIndex();
  } catch { tab.navEntries = null; }
  wcToTab.delete(tab.wc.id);
  try { (tab.W?.win || win).contentView.removeChildView(tab.view); } catch {}
  tab.wc.close();
  tab.view = null; tab.wc = null; tab.discarded = true; tab.loading = false;
  pushState();
  return true;
}

// Économiseur de mémoire adaptatif (comme les « onglets en veille » d'Edge) :
//  • délai normal 10 min ; 5 min si Windows a < 25 % de RAM libre ; 2 min sous 12 %
//  • un onglet d'arrière-plan très gourmand (> 450 Mo) s'endort après 3 min
//  • jamais un onglet affiché ou qui joue du son (ni un onglet avec les DevTools ouverts)
function discardIdleTabs(force = false, slept = null) {
  const now = Date.now();
  const free = os.freemem() / os.totalmem();
  const perf = perfOn();
  const after = free < 0.12 ? 2 * 60 * 1000 : free < 0.25 || perf ? (perf ? 3 : 5) * 60 * 1000 : DISCARD_AFTER;
  let heavy = null;
  try {
    heavy = new Map(app.getAppMetrics().filter((m) => m.type === 'Tab').map((m) => [m.pid, (m.memory?.privateBytes || m.memory?.workingSetSize || 0) / 1024]));
  } catch {}
  let n = 0;
  for (const tab of tabs.values()) {
    if (!tab.wc || isShown(tab) || tab.audible) continue;
    const idle = now - tab.lastActive;
    let big = false;
    if (heavy && idle > (perf ? 60 : 180) * 1000) { try { big = (heavy.get(tab.wc.getOSProcessId()) || 0) > (perf ? 250 : 450); } catch {} }
    if ((force || idle > after || big) && discardTab(tab)) { n++; slept?.push(tab); }
  }
  return n;
}

function wireTab(tab) {
  const { wc } = tab;
  wc.setMaxListeners(100);
  // VPN actif : WebRTC ne doit pas révéler la vraie adresse IP
  try { wc.setWebRTCIPHandlingPolicy(vpn && vpn.state().mode !== 'off' ? 'disable_non_proxied_udp' : 'default_public_interface_only'); } catch {}
  tab.cookies = tab.cookies || 0;
  wc.debugger.on('detach', () => { tab.forcedScheme = null; tab.autoDark = false; });
  wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument && !wc.debugger.isAttached()) { applyIdentity(wc); applyColorScheme(tab, d.url); }
  });
  wc.on('dom-ready', () => { if (siteScheme(tab.url)) setTimeout(() => checkInvert(tab), 700); runCookieReject(tab); });
  wc.on('did-frame-finish-load', (_e, isMain, pid, rid) => { if (!isMain) cookieFrame(tab, pid, rid); });
  wc.on('did-finish-load', () => { if (siteScheme(tab.url)) setTimeout(() => checkInvert(tab), 900); detectPageLang(tab); });

  wc.on('page-title-updated', (_e, title) => { tab.title = title; updateHistoryMeta(tab); pushState(); });
  wc.on('page-favicon-updated', (_e, favicons) => { tab.favicon = favicons?.[0] || null; updateHistoryMeta(tab); pushState(); });
  wc.on('did-start-loading', () => { tab.loading = true; pushState(); });
  // Onglet qui joue du son : icône haut-parleur, et jamais mis en veille
  wc.on('audio-state-changed', (e) => { tab.audible = !!e.audible; if (tab.audible) tab.lastActive = Date.now(); pushState(); });
  wc.on('did-stop-loading', () => { tab.loading = false; pushState(); });
  wc.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument) {
      tab.blocked = 0; tab.trackers = 0; tab.popups = 0; tab.invertKey = null; tab.navUrl = d.url; applyColorScheme(tab, d.url);
      tab.cookieDoc = false;
      tab.lang = ''; if (tab.tr) { if (process.env.NEXA_TR_DEBUG) console.log('TR nav', d.url, d.isRendererInitiated); stopTranslate(tab, { restore: false }); }
      siteRoute(tab, d.url);   // VPN par site : démarre le tunnel voulu, protège WebRTC
    }
  });

  wc.on('did-navigate', (_e, url) => {
    tab.error = url.startsWith('nexa://error');
    if (tab.error) {
      try { tab.url = new URL(url).searchParams.get('u') || url; } catch { tab.url = url; }
      tab.title = 'Erreur de chargement';
    } else {
      tab.url = url;
      addHistory(tab);
    }
    lensAfterNavigate(tab, url);
    pushState();
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return;
    tab.url = url; addHistory(tab); pushState();
  });

  // ───── Protection : liens nettoyés, HTTPS d'abord, sites dangereux ─────
  wc.on('will-navigate', (e, legacyUrl) => {
    const url = e.url || legacyUrl;
    const to = guardUrl(tab, url);
    if (to) { e.preventDefault(); wc.loadURL(to).catch(() => {}); }
  });
  wc.on('will-redirect', (e, legacyUrl, _inPlace, isMainFrame) => {
    const url = e.url || legacyUrl;
    if ((e.isMainFrame ?? isMainFrame) === false) return;
    // le site renvoie lui-même vers http:// : il ne sait pas faire en HTTPS, on n'insiste pas
    try {
      const to = new URL(url), from = new URL(tab.navUrl || '');
      if (to.protocol === 'http:' && from.protocol === 'https:' && to.hostname === from.hostname) { shield.httpOk.add(to.hostname); tab.upgraded = null; return; }
    } catch {}
    const to = guardUrl(tab, url);
    if (to) { e.preventDefault(); wc.loadURL(to).catch(() => {}); }
  });
  wc.on('did-redirect-navigation', (d) => { if (d.isMainFrame) tab.navUrl = d.url; });

  wc.on('did-fail-load', (_e, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3 || isInternal(validatedURL)) return;
    // HTTPS impossible sur ce site : retour à l'adresse http:// d'origine, avec un avertissement
    if (tab.upgraded && validatedURL.startsWith('https:')) {
      const up = tab.upgraded; tab.upgraded = null;
      try {
        const h = new URL(up.http).hostname;
        if (new URL(validatedURL).hostname === h) {
          shield.httpOk.add(h);
          toast(`${h.replace(/^www\./, '')} n'a pas de connexion sécurisée (HTTPS) : ne saisis rien de sensible.`);
          wc.loadURL(up.http).catch(() => {});
          return;
        }
      } catch {}
    }
    const q = new URLSearchParams({ u: validatedURL, d: desc, c: String(code) });
    wc.loadURL('nexa://error/?' + q.toString()).catch(() => {});
  });
  wc.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    const q = new URLSearchParams({ u: tab.url, d: 'CRASH_' + details.reason, c: 'crash' });
    wc.loadURL('nexa://error/?' + q.toString()).catch(() => {});
  });

  // Activation utilisateur (clic, touche, toucher) — base du bloqueur de pop-ups
  wc.on('input-event', (_e, ev) => {
    if (ev.type === 'mouseDown' || ev.type === 'rawKeyDown' || ev.type === 'touchStart' || ev.type === 'gestureTap') {
      tab.lastGesture = Date.now();
      tab.gestureUsed = false;
    }
    if (ev.type === 'mouseDown' || ev.type === 'touchStart' || ev.type === 'gestureTap') {
      tab.lastClick = { t: Date.now(), middle: ev.button === 'middle' };
      // écran scindé : cliquer dans un panneau lui donne le clavier, la barre d'adresse et Ctrl+F
      if (tab.W && tab.W !== cur) useCtx(tab.W);
      if (tab.id !== activeId && inSplit(tab.id) && inSplit(activeId)) focusPane(tab.id);
    }
  });

  wc.setWindowOpenHandler(({ url, disposition, features }) => {
    if (settings.data.adblock) {
      const fresh = !tab.gestureUsed && Date.now() - tab.lastGesture < GESTURE_WINDOW;
      if (!fresh || isAdUrl(url, tab.url)) return stealthBlockPopup(tab);
    }
    tab.gestureUsed = true;
    // Maj+clic (ou clic molette si activé) sur un lien → aperçu flottant, sans nouvel onglet.
    // Chromium transforme un Maj+clic en « nouvelle fenêtre » sans options (une vraie pop-up a des options : taille…).
    const click = tab.lastClick && Date.now() - tab.lastClick.t < 1500 ? tab.lastClick : null;
    if (click && isWeb(url) && ((disposition === 'new-window' && !click.middle && !features) || (disposition === 'background-tab' && click.middle && settings.data.peekMiddle))) {
      tab.lastClick = null;
      openPeek(url, tab);
      return { action: 'deny' };
    }
    if (disposition === 'new-window') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520, height: 720, backgroundColor: BG, icon: ICON, autoHideMenuBar: true,
          webPreferences: { preload: path.join(__dirname, 'preload-tab.js'), sandbox: true, contextIsolation: true, spellcheck: false },
        },
      };
    }
    createTab(url, { private: tab.private, background: disposition === 'background-tab', afterActive: true });
    return { action: 'deny' };
  });

  wc.on('did-create-window', (child) => {
    if (tab.pendingStealth <= 0) applyIdentity(child.webContents);   // ex. fenêtre « Se connecter avec Google »
    if (tab.pendingStealth > 0) {
      tab.pendingStealth--;
      try { child.webContents.stop(); child.webContents.setAudioMuted(true); } catch {}
      setTimeout(() => { if (!child.isDestroyed()) child.destroy(); }, 1200 + Math.random() * 1300);
    }
  });

  wc.on('found-in-page', (_e, r) => {
    if (tab.id === activeId && tab.W === cur) win.webContents.send('find-result', { active: r.activeMatchOrdinal, total: r.matches });
  });
  wc.on('enter-html-full-screen', () => inCtx(tab.W, () => { htmlFullscreen = true; win.setFullScreen(true); layout(); }));
  wc.on('leave-html-full-screen', () => inCtx(tab.W, () => { htmlFullscreen = false; win.setFullScreen(false); layout(); }));
  wc.on('zoom-changed', (_e, dir) => zoom(dir === 'in' ? 1 : -1, tab));
  wc.on('before-input-event', (e, input) => { if (tab.W && tab.W !== cur) useCtx(tab.W); if (handleShortcut(input, tab)) e.preventDefault(); });
  wc.on('context-menu', (_e, params) => showContextMenu(tab, params));
  if (process.env.NEXA_SMOKE) wc.on('console-message', (e) => { if (/chromewebstore/.test(wc.getURL()) && !/Self-XSS|AVERTISSEMENT|ATTENTION|keyframe/.test(e.message)) console.log('CONSOLE', e.level, String(e.message).slice(0, 200)); });
}

// ─────────────────────────── Identité du navigateur ───────────────────────────
function applyIdentity(wc) {
  if (!wc || wc.isDestroyed()) return;
  const dbg = wc.debugger;
  try { if (!dbg.isAttached()) dbg.attach('1.3'); } catch { return; }
  dbg.sendCommand('Emulation.setUserAgentOverride', {
    userAgent: UA, acceptLanguage: ACCEPT_LANG, platform: 'Win32', userAgentMetadata: UA_METADATA,
  }).catch(() => {});
}

// ─────────────────────────── Thème par site (soleil) ───────────────────────────
// Page claire → mode sombre forcé ; page sombre → mode clair forcé. Seulement dans les onglets de ce site.
//  • clair : le site croit que le système est clair (prefers-color-scheme: light), inversion si besoin
//  • sombre : prefers-color-scheme: dark + mode sombre automatique de Chromium
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const isWeb = (url) => /^https?:/i.test(url || '');
const siteScheme = (url) => (isWeb(url) ? (settings.data.siteScheme || {})[hostOf(url)] || null : null);
const wantsLight = (url) => siteScheme(url) === 'light';

async function applyColorScheme(tab, url = tab.url) {
  if (!tab.wc) return;
  const want = siteScheme(url);
  if (want === (tab.forcedScheme || null)) return;
  const dbg = tab.wc.debugger;
  tab.forcedScheme = want;
  try {
    if (!dbg.isAttached()) applyIdentity(tab.wc);
    await dbg.sendCommand('Emulation.setEmulatedMedia', { features: want ? [{ name: 'prefers-color-scheme', value: want }] : [] });
    try { await dbg.sendCommand('Emulation.setAutoDarkModeOverride', want === 'dark' ? { enabled: true } : {}); tab.autoDark = want === 'dark'; }
    catch { tab.autoDark = false; }
  } catch { tab.forcedScheme = null; }
}
const INVERT_CSS = `html { filter: invert(1) hue-rotate(180deg) !important; }
img, video, picture, canvas, iframe, embed, object, svg image, [style*="background-image"] { filter: invert(1) hue-rotate(180deg) !important; }`;
const DARK_PROBE = `(() => {
  const lum = (el) => { if (!el) return null; const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (!m || (m.length > 3 && +m[3] < 0.5)) return null; return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
  let l = lum(document.body) ?? lum(document.documentElement);
  if (l == null) { let e = document.elementFromPoint(innerWidth / 2, Math.min(innerHeight / 2, 300)); while (e && l == null) { l = lum(e); e = e.parentElement; } }
  // tout est transparent : c'est la couleur du « canevas » (sombre si la page accepte le thème sombre)
  if (l == null) l = /dark/.test(getComputedStyle(document.documentElement).colorScheme) && matchMedia('(prefers-color-scheme: dark)').matches ? 0.05 : 1;
  return l; })()`;

async function checkInvert(tab) {
  const want = siteScheme(tab.url);
  if (!tab.wc || tab.wc.isDestroyed() || tab.invertKey || !want) return;
  if (want === 'dark' && tab.autoDark) return;   // Chromium s'en charge
  try {
    const l = await tab.wc.executeJavaScriptInIsolatedWorld(1002, [{ code: DARK_PROBE }]);
    const needs = want === 'light' ? l < 0.4 : l > 0.6;
    if (typeof l === 'number' && needs && !tab.invertKey && siteScheme(tab.url) === want) {
      tab.invertKey = await tab.wc.insertCSS(INVERT_CSS, { cssOrigin: 'user' });
    }
  } catch {}
}
function removeInvert(tab) {
  if (tab.invertKey && tab.wc && !tab.wc.isDestroyed()) tab.wc.removeInsertedCSS(tab.invertKey).catch(() => {});
  tab.invertKey = null;
}

// mode : 'light' | 'dark' | null (thème normal) | undefined (bascule automatique selon la page)
async function setSchemeForActive(mode) {
  const tab = activeTab();
  if (!tab?.wc || !isWeb(tab.url)) return false;
  const h = hostOf(tab.url);
  const map = settings.data.siteScheme || (settings.data.siteScheme = {});
  if (mode === undefined) {
    if (map[h]) mode = null;
    else {
      const l = await tab.wc.executeJavaScriptInIsolatedWorld(1002, [{ code: DARK_PROBE }]).catch(() => 1);
      mode = typeof l === 'number' && l < 0.45 ? 'light' : 'dark';
    }
  }
  if (mode) map[h] = mode; else delete map[h];
  settings.save();
  for (const t of tabs.values()) {
    if (!t.wc || hostOf(t.url) !== h) continue;
    removeInvert(t);
    applyColorScheme(t);
    if (mode) setTimeout(() => checkInvert(t), 500);
  }
  pushState();
  const site = h.replace(/^www\./, '');
  toast(mode === 'light' ? `Mode clair pour ${site}` : mode === 'dark' ? `Mode sombre pour ${site}` : `${site} retrouve son thème normal`);
  return true;
}
const setLightForActive = (on) => setSchemeForActive(on === undefined ? undefined : on ? 'light' : null);

function activateTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  if (orphan(tab)) return dropOrphan(tab);
  if (tab.W && tab.W !== cur && !tab.W.win.isDestroyed()) { useCtx(tab.W); if (win.isMinimized()) win.restore(); if (!process.env.NEXA_SMOKE) win.focus(); }
  if (findOpen && id !== activeId) closeFind();
  const prev = activeTab();
  if (prev) prev.lastActive = Date.now();
  activeId = id;
  tab.lastActive = Date.now();
  if (!tab.wc) mountTab(tab);
  try { if (extOk(tab)) extensions?.selectTab(tab.wc); } catch {}
  layout();
  pushState();
  if (!isHome(tab.url)) tab.wc.focus();
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  if (orphan(tab)) return dropOrphan(tab);
  if (tab.W && tab.W !== cur) return inCtx(tab.W, () => closeTab(id));
  if (!tab.private && tab.url) closedTabs.push(tab.url);
  if (closedTabs.length > 25) closedTabs.shift();
  // panneau de l'écran scindé fermé : l'autre panneau reprend toute la place
  const splitMate = inSplit(id) ? (split.a === id ? split.b : split.a) : null;
  if (splitMate != null) split = null;

  const i = order.indexOf(id);
  order.splice(i, 1);
  tabs.delete(id);
  sfx('close');
  if (tab.wc) {
    extForget(tab.wc);
    wcToTab.delete(tab.wc.id);
    win.contentView.removeChildView(tab.view);
    tab.wc.close();
  }
  if (tab.private && ![...tabs.values()].some((t) => t.private)) {
    privateSession.clearStorageData().catch(() => {});
    privateSession.clearCache().catch(() => {});
  }
  if (order.length === 0) { win.close(); return; }
  if (activeId === id) activateTab(tabs.has(splitMate) ? splitMate : order[Math.min(i, order.length - 1)]);
  else { if (splitMate != null) layout(); pushState(); }
}

function cycleTab(delta) {
  if (!order.length) return;
  const i = order.indexOf(activeId);
  activateTab(order[(i + delta + order.length) % order.length]);
}

function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  const full = htmlFullscreen;
  const top = full ? 0 : STRIP_H + TOOLBAR_H + (findOpen ? FIND_H : 0);
  const inset = full ? 0 : (w < 900 || h < 640 ? 4 : INSET);   // petits écrans : la page prend toute la place
  if (split && !(order.includes(split.a) && order.includes(split.b) && split.a !== split.b)) split = null;   // onglet fermé, parti…
  const S = split && !full && inSplit(activeId) ? split : null;
  const P = !S && !full && splitPreview?.W === cur && tabs.get(splitPreview.left)?.view ? splitPreview : null;
  const geo = S || P ? splitGeometry(w, h, top, inset, S ? S.ratio : 0.5) : null;
  for (const id of order) {
    const tab = tabs.get(id);
    if (!tab?.view) continue;
    const r = S ? (id === S.a ? geo.L : id === S.b ? geo.R : null)
      : P ? (id === P.left ? geo.L : null)
      : id === activeId ? { x: inset, y: top, width: Math.max(0, w - inset * 2), height: Math.max(0, h - top - inset) } : null;
    if (r) {
      tab.view.setBorderRadius(full ? 0 : RADIUS);
      tab.view.setBounds(r);
      tab.view.setVisible(true);
    } else {
      tab.view.setVisible(false);
    }
  }
  sendSplitLayout(S, P, geo);
  layoutAssistant();
  layoutPeek();
  layoutOverlays();
}

// ─────────────────────────── Écran scindé (deux onglets côte à côte) ───────────────────────────
// Les deux pages sont deux WebContentsView de la même fenêtre, placées à gauche et à droite.
// L'onglet « actif » est le panneau qui a le focus : il reçoit la barre d'adresse, Ctrl+F, les raccourcis.
// Les en-têtes des panneaux et la poignée sont dessinés par la barre (ui.js) dans l'espace laissé libre.
const SPLIT_GAP = 12, SPLIT_HEAD = 30, SPLIT_MIN = 300;
let splitPreview = null;   // { W, left } : un onglet est glissé vers la moitié droite
function splitGeometry(w, h, top, inset, ratio) {
  const x0 = inset, w0 = Math.max(0, w - inset * 2), avail = Math.max(0, w0 - SPLIT_GAP);
  const min = Math.min(SPLIT_MIN, avail / 2);
  const lw = Math.round(Math.max(min, Math.min(avail - min, avail * ratio)));
  const y = top + SPLIT_HEAD, H = Math.max(0, h - y - inset);
  return { top, x0, w0, L: { x: x0, y, width: lw, height: H }, R: { x: x0 + lw + SPLIT_GAP, y, width: avail - lw, height: H } };
}
function sendSplitLayout(S, P, geo) {
  if (!cur || !win || win.isDestroyed()) return;
  const msg = geo ? { mode: S ? 'split' : 'preview', a: S ? S.a : P.left, b: S ? S.b : null, active: activeId, top: geo.top, head: SPLIT_HEAD, gap: SPLIT_GAP, x0: geo.x0, w0: geo.w0, L: geo.L, R: geo.R } : null;
  const key = JSON.stringify(msg);
  if (cur.splitKey === key) return;
  cur.splitKey = key;
  win.webContents.send('split-layout', msg);
}
// l'onglet le plus récemment utilisé, autre que `id` (sinon un nouvel onglet)
function splitPartner(id, create = true) {
  let best = null;
  for (const x of order) {
    if (x === id) continue;
    if (best == null || (tabs.get(x)?.lastActive || 0) > (tabs.get(best)?.lastActive || 0)) best = x;
  }
  if (best == null && create) best = createTab(HOME_URL, { background: true, afterActive: true, silent: true }).id;
  return best;
}
function splitWith(rightId, leftId = activeId, { focus = 'right' } = {}) {
  const R = tabs.get(rightId), L = tabs.get(leftId);
  if (!R || !L || R === L) return;
  if (R.W !== cur || L.W !== cur) { toast('Les deux onglets doivent être dans la même fenêtre'); return; }
  splitPreview = null;
  if (!R.pinned && !L.pinned) {   // dans la barre, les deux onglets se suivent : gauche puis droite
    order.splice(order.indexOf(rightId), 1);
    order.splice(order.indexOf(leftId) + 1, 0, rightId);
  }
  split = { a: leftId, b: rightId, ratio: split && (inSplit(leftId) || inSplit(rightId)) ? split.ratio : 0.5 };
  if (!L.wc) mountTab(L);
  if (!R.wc) mountTab(R);
  if (findOpen) closeFind();
  sfx('pop');
  activateTab(focus === 'left' ? leftId : rightId);
  if (process.env.NEXA_SMOKE) console.log('SPLIT', leftId, rightId);
}
function unsplit(keepId = activeId) {
  if (!split) return;
  split = null; splitPreview = null;
  sfx('pop');
  if (tabs.has(keepId) && keepId !== activeId) activateTab(keepId);
  else { layout(); pushState(); }
}
function swapSplit() {
  if (!split) return;
  const { a, b } = split;
  split.a = b; split.b = a;
  const i = order.indexOf(a), j = order.indexOf(b);
  if (Math.abs(i - j) === 1 && !tabs.get(a)?.pinned && !tabs.get(b)?.pinned) { order[i] = b; order[j] = a; }
  sfx('tick');
  layout(); pushState();
}
// change de panneau sans rien recharger : la barre d'adresse et Ctrl+F suivent
function focusPane(id, giveFocus = false) {
  const tab = tabs.get(id);
  if (!tab || id === activeId) return;
  const prev = activeTab();
  if (prev) prev.lastActive = Date.now();
  activeId = id; tab.lastActive = Date.now();
  if (findOpen) { prev?.wc?.stopFindInPage('clearSelection'); findOpen = false; win.webContents.send('find-close'); }
  try { if (extOk(tab)) extensions?.selectTab(tab.wc); } catch {}
  layout(); pushState();
  if (giveFocus) tab.wc?.focus();
}
function toggleSplit() {
  if (split && inSplit(activeId)) return unsplit(activeId);
  splitWith(splitPartner(activeId), activeId, { focus: 'left' });
}
// Bloc-notes ou Planning dans le panneau de droite, en un clic
function splitInternal(view) {
  const url = NOTES_URL + (view === 'planning' ? '?view=planning' : '');
  const shown = split && inSplit(activeId);
  let left = shown ? split.a : activeId;
  let t = [...tabs.values()].find((x) => x.W === cur && (x.url || '').startsWith(NOTES_URL) && !x.private);
  if (t && t.id === left) left = shown ? split.b : splitPartner(t.id);
  if (t?.wc) t.wc.executeJavaScript(view === 'planning' ? 'window.nexaShowPlanning && window.nexaShowPlanning()' : 'window.nexaShowNotes && window.nexaShowNotes()').catch(() => {});
  else if (t) { t.url = url; t.navEntries = null; }
  else t = createTab(url, { background: true, afterActive: true, silent: true });
  if (left == null || left === t.id) return;
  splitWith(t.id, left, { focus: 'right' });
}
function showSplitMenu() {
  const shown = split && inSplit(activeId);
  const short = (x) => (x.length > 46 ? x.slice(0, 45) + '…' : x);
  const others = order.filter((id) => id !== activeId).map((id) => tabs.get(id)).filter(Boolean);
  const prev = splitPartner(activeId, false);
  Menu.buildFromTemplate([
    ...(shown ? [
      { label: 'Permuter gauche / droite', accelerator: 'Ctrl+Shift+X', registerAccelerator: false, click: () => swapSplit() },
      { label: "Passer à l'autre panneau", accelerator: 'Ctrl+Shift+M', registerAccelerator: false, click: () => focusPane(split.a === activeId ? split.b : split.a, true) },
      { label: 'Remettre 50 / 50', enabled: Math.abs(split.ratio - 0.5) > 0.01, click: () => { split.ratio = 0.5; layout(); } },
      { label: "Quitter l'écran scindé", accelerator: 'Ctrl+Shift+E', registerAccelerator: false, click: () => unsplit(activeId) },
    ] : [
      ...(prev != null ? [{ label: `À côté de « ${short(tabs.get(prev).title || tabs.get(prev).url)} »`, accelerator: 'Ctrl+Shift+E', registerAccelerator: false, click: () => splitWith(prev, activeId, { focus: 'left' }) }] : []),
      { label: 'Avec un nouvel onglet', click: () => { const t = createTab(HOME_URL, { background: true, afterActive: true, silent: true }); splitWith(t.id, activeId); focusAddress(); } },
      ...(others.length > 1 ? [{ label: 'Avec un autre onglet', submenu: others.slice(0, 24).map((t) => ({ label: short(t.title || t.url || 'Onglet'), click: () => splitWith(t.id, activeId, { focus: 'left' }) })) }] : []),
    ]),
    { type: 'separator' },
    { label: 'Bloc-notes à droite', click: () => splitInternal('notes') },
    { label: 'Planning à droite', click: () => splitInternal('planning') },
  ]).popup({ window: win });
}

// ─────────────────────────── Aperçu rapide « Peek » (Maj+clic sur un lien) ───────────────────────────
// La page s'ouvre dans une carte flottante (80 % de la fenêtre) au-dessus de l'onglet, sans créer d'onglet.
// Échap ferme ; « Ouvrir en onglet » garde la même page (même défilement, même vidéo) et en fait un vrai onglet.
let peek = null, peekShade = null, peekShadeIdle = null;
const PEEK_HEAD = 48;
function peekShadeView() {
  clearTimeout(peekShadeIdle);
  if (peekShade) return peekShade;
  peekShade = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
  peekShade.setBackgroundColor('#00000000');
  peekShade.webContents.loadFile(path.join(__dirname, 'ui', 'peek.html'));
  peekShade.webContents.on('before-input-event', (e, input) => { if (peekKey(input)) e.preventDefault(); });
  return peekShade;
}
function peekKey(input) {
  if (input.type !== 'keyDown' || !peek) return false;
  const ctrl = input.control || input.meta;
  if (input.key === 'Escape' || (ctrl && input.key.toLowerCase() === 'w')) { closePeek(); return true; }
  if (ctrl && input.key === 'Enter') { peekToTab(); return true; }
  return false;
}
function openPeek(url, src = activeTab()) {
  if (!win || win.isDestroyed() || !isWeb(url)) return false;
  if (peek) closePeek(false);
  if (paletteOpen) closePalette();
  const view = new WebContentsView({
    webPreferences: { session: tabSession(src), preload: path.join(__dirname, 'preload-tab.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  view.setBackgroundColor(PAGE_BG);
  view.setBorderRadius(16);
  const wc = view.webContents;
  const p = peek = { view, wc, W: cur, private: !!src?.private, space: src?.space, url, title: '', favicon: null, loading: true, gesture: 0, off: [] };
  const on = (ev, fn) => { wc.on(ev, fn); p.off.push([ev, fn]); };
  const upd = () => { if (peek === p) peekState(); };
  on('page-title-updated', (_e, t) => { p.title = t; upd(); });
  on('page-favicon-updated', (_e, f) => { p.favicon = f?.[0] || null; upd(); });
  on('did-navigate', (_e, u) => { p.url = u; upd(); });
  on('did-navigate-in-page', (_e, u, main) => { if (main) { p.url = u; upd(); } });
  on('did-start-loading', () => { p.loading = true; upd(); });
  on('did-stop-loading', () => { p.loading = false; upd(); });
  on('input-event', (_e, ev) => { if (ev.type === 'mouseDown' || ev.type === 'rawKeyDown') p.gesture = Date.now(); });
  on('before-input-event', (e, input) => { if (peekKey(input)) e.preventDefault(); });
  // un lien qui veut une nouvelle fenêtre s'ouvre dans l'aperçu (pop-up sans clic : refusée)
  wc.setWindowOpenHandler(({ url: u }) => { if (isWeb(u) && Date.now() - p.gesture < 1500) wc.loadURL(u).catch(() => {}); return { action: 'deny' }; });
  applyIdentity(wc);
  peekShadeView();
  layoutPeek();
  wc.loadURL(url).catch(() => {});
  wc.focus();
  sfx('pop');
  if (process.env.NEXA_SMOKE) console.log('PEEK open', url);
  return true;
}
function layoutPeek() {
  if (!peek || peek.W !== cur || !win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const cw = Math.round(w * 0.8), ch = Math.round(h * 0.8);
  const x = Math.round((w - cw) / 2), y = Math.round((h - ch) / 2);
  peek.rect = { x, y, width: cw, height: ch };
  peekShade.setBounds({ x: 0, y: 0, width: w, height: h });
  peek.view.setBounds({ x, y: y + PEEK_HEAD, width: cw, height: Math.max(0, ch - PEEK_HEAD) });
  win.contentView.addChildView(peekShade);     // au-dessus des pages…
  win.contentView.addChildView(peek.view);     // …et la page de l'aperçu au-dessus du voile
  peekState();
}
function peekState() {
  if (!peekShade) return;
  const p = peek;
  const data = p ? { peek: { rect: p.rect, head: PEEK_HEAD, title: p.title || p.url, url: p.url, favicon: p.favicon, loading: p.loading, private: p.private } } : { peek: null };
  if (peekShade.ready) peekShade.webContents.send('overlay-state', data);   // sinon : envoyé quand la page dit « prête »
}
function closePeek(refocus = true) {
  const p = peek;
  if (!p) return;
  peek = null;
  try { p.W.win.contentView.removeChildView(p.view); } catch {}
  try { p.W.win.contentView.removeChildView(peekShade); } catch {}
  try { p.wc.close(); } catch {}
  peekState();
  if (refocus && p.W === cur) activeTab()?.wc?.focus();
  idlePeekShade();
  if (process.env.NEXA_SMOKE) console.log('PEEK close');
}
function idlePeekShade() {
  clearTimeout(peekShadeIdle);
  peekShadeIdle = setTimeout(() => { if (!peek && peekShade) { peekShade.webContents.close(); peekShade = null; } }, 3 * 60 * 1000);
}
// l'aperçu devient un vrai onglet : la même page, sans rechargement
function peekToTab({ splitRight = false } = {}) {
  const p = peek;
  if (!p) return null;
  peek = null;
  for (const [ev, fn] of p.off) p.wc.removeListener(ev, fn);
  try { p.W.win.contentView.removeChildView(peekShade); } catch {}
  peekState();
  idlePeekShade();
  if (p.W !== cur) useCtx(p.W);
  const left = activeId;
  const url = p.wc.getURL() || p.url;
  const tab = createTab(url, { lazy: true, afterActive: true, private: p.private, space: p.space, title: p.wc.getTitle() || url, favicon: p.favicon });
  tab.view = p.view; tab.wc = p.wc; tab.discarded = false;
  wcToTab.set(tab.wc.id, tab);
  p.view.setBorderRadius(RADIUS);
  wireTab(tab);
  try { if (extOk(tab)) extensions?.addTab(tab.wc, win); } catch {}
  applyColorScheme(tab, url);
  if (splitRight && left != null && tabs.has(left)) splitWith(tab.id, left, { focus: 'right' });
  else { sfx('open'); activateTab(tab.id); }
  if (process.env.NEXA_SMOKE) console.log('PEEK → onglet', tab.id, url);
  return tab;
}
function onPeekMessage(cmd) {
  if (cmd === 'peek-ready') { peekShade.ready = true; return peekState(); }
  if (cmd === 'peek-close') return closePeek();
  if (cmd === 'peek-tab') return peekToTab();
  if (cmd === 'peek-split') return peekToTab({ splitRight: true });
  if (cmd === 'peek-copy' && peek) { clipboard.writeText(peek.wc.getURL() || peek.url); toast('Adresse copiée'); }
}

// ─────────────────────────── Introduction ───────────────────────────
let introView = null, introReady = null;
function introGreeting() {
  const n = (settings.data.name || '').trim();
  const h = new Date().getHours();
  if (h < 5) return n ? `Encore debout, ${n} ?` : 'Encore debout ?';
  if (h < 12) return n ? `Bonjour ${n}` : 'Bonjour';
  if (h < 18) return n ? `Bon après-midi, ${n}` : 'Bon après-midi';
  return n ? `Bonsoir ${n}` : 'Bonsoir';
}
function showIntro() {
  if (settings.data.intro === false || perfOn() || (process.env.NEXA_SMOKE && !process.env.NEXA_SMOKE_INTRO)) return;
  introView = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  introView.setBackgroundColor('#00000000');
  introView.webContents.loadFile(path.join(__dirname, 'ui', 'intro.html'), {
    query: { greet: introGreeting(), sounds: settings.data.sounds !== false && !(settings.data.soundOff || []).includes('intro') ? '1' : '0', vol: String(settings.data.soundVolume ?? 0.55) },
  });
  win.contentView.addChildView(introView);
  layoutOverlays();
  introReady = new Promise((res) => introView.webContents.once('dom-ready', res));
  setTimeout(endIntro, 7000); // filet de sécurité
  if (process.env.NEXA_SMOKE_INTRO) {
    for (const ms of [700, 1500, 2300]) {
      setTimeout(() => introView?.webContents.capturePage().then((img) => fs.writeFileSync(path.join(process.env.NEXA_SMOKE, `intro-${ms}.png`), img.toPNG())).catch(() => {}), ms);
    }
  }
}
function endIntro() {
  if (!introView) return;
  const v = introView; introView = null;
  try { win.contentView.removeChildView(v); } catch {}
  v.webContents.close();
}
// Les calques restent au-dessus des onglets, quelle que soit la page ajoutée
function layoutOverlays() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  if (introView) { win.contentView.addChildView(introView); introView.setBounds({ x: 0, y: 0, width: w, height: h }); }
  if (typeof layoutPalette === 'function') layoutPalette();
}

// Adresse à charger à la place de `url` (null = rien à changer)
function guardUrl(tab, url) {
  if (!/^https?:/i.test(url || '')) return null;
  const d = settings.data;
  if (d.safeBrowsing !== false) {
    const bad = shield.dangerOf(url);
    if (bad) return 'nexa://danger/?' + new URLSearchParams({ u: url, k: bad.kind }).toString();
  }
  let out = url, changed = false;
  if (d.cleanLinks !== false) { const c = shield.cleanUrl(out); if (c) { out = c; changed = true; } }
  if (d.httpsFirst !== false) { const h = shield.httpsUrl(out); if (h) { tab.upgraded = { https: h, http: out }; out = h; changed = true; } }
  return changed ? out : null;
}

function navigate(input, tab = activeTab()) {
  let url = toUrl(input);
  if (url) url = guardUrl(tab || {}, url) || url;
  if (!url || !tab) return;
  if (!tab.wc) { tab.url = url; mountTab(tab); layout(); return; }
  tab.wc.loadURL(url).catch(() => {});
  tab.wc.focus();
}

function zoom(dir, tab = activeTab()) {
  if (!tab?.wc) return;
  const levels = [0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const cur = tab.wc.getZoomFactor();
  let next = 1;
  if (dir > 0) next = levels.find((l) => l > cur + 0.001) ?? 3;
  else if (dir < 0) next = [...levels].reverse().find((l) => l < cur - 0.001) ?? 0.33;
  tab.wc.setZoomFactor(next);
  pushState();
}

// ─────────────────────────── Recherche dans la page ───────────────────────────
function openFind(text) {
  findOpen = true; layout();
  win.webContents.send('find-open', typeof text === 'string' ? text : null);
  win.webContents.focus();
}
function closeFind() {
  if (!findOpen) return;
  findOpen = false;
  activeTab()?.wc?.stopFindInPage('clearSelection');
  win.webContents.send('find-close');
  layout();
  activeTab()?.wc?.focus();
}

// ─────────────────────────── Recherche par image (façon Google Lens) ───────────────────────────
// L'image est envoyée à Google Lens, qui montre les images similaires, les produits,
// le texte reconnu… Elle est d'abord réencodée sur le PC : plus légère (envoi rapide)
// et débarrassée de ses métadonnées (position GPS, appareil photo…).
const toBuf = (x) => (x instanceof ArrayBuffer ? Buffer.from(x) : ArrayBuffer.isView(x) ? Buffer.from(x.buffer, x.byteOffset, x.byteLength) : null);
const LENS_UPLOAD = 'https://lens.google.com/v3/upload';
const IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff', 'ico', 'jfif'];
const IMG_MAX_BYTES = 30 * 1024 * 1024;
function prepImage(buf, mime = '') {
  try {
    let img = nativeImage.createFromBuffer(buf);
    if (!img.isEmpty()) {
      const { width, height } = img.getSize();
      const k = Math.min(1, 1600 / Math.max(width, height));
      if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'good' });
      return mime === 'image/png'   // garde la transparence des PNG (logos, captures)
        ? { bytes: img.toPNG(), mime: 'image/png', name: 'image.png' }
        : { bytes: img.toJPEG(90), mime: 'image/jpeg', name: 'image.jpg' };
    }
  } catch {}
  // formats que Chromium ne décode pas ici (webp, avif, heic…) : envoyés tels quels
  const ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
  return { bytes: buf, mime: mime || 'application/octet-stream', name: 'image.' + ext };
}
function lensPost(wc, img) {
  const boundary = '----NexaLens' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="encoded_image"; filename="${img.name}"\r\nContent-Type: ${img.mime}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  wc.loadURL(`${LENS_UPLOAD}?hl=fr&re=df&st=${Date.now()}&ep=gsbubb`, {
    postData: [{ type: 'rawData', bytes: Buffer.concat([head, img.bytes, tail]) }],
    extraHeaders: `Content-Type: multipart/form-data; boundary=${boundary}`,
  }).catch(() => {});
}
// Ouvre les résultats : dans l'onglet donné (page d'accueil), sinon dans un nouvel onglet
function searchImage(buf, mime, { tab: into = null, private: priv } = {}) {
  if (!buf || !buf.length) { toast("Image vide ou illisible"); return false; }
  if (buf.length > IMG_MAX_BYTES) { toast('Image trop lourde (30 Mo au plus)'); return false; }
  const img = prepImage(Buffer.from(buf), String(mime || '').toLowerCase());
  let tab = into && tabs.has(into.id) ? into : null;
  if (!tab) {
    const a = activeTab();
    tab = a && isHome(a.url) && !a.loading ? a : createTab('https://lens.google.com/', { afterActive: true, private: priv ?? a?.private, lazy: true, title: 'Recherche par image…' });
  }
  tab.lensImg = img; tab.lensConsent = false; tab.lensAt = Date.now();
  tab.title = 'Recherche par image…';
  if (tab.wc) lensPost(tab.wc, img); else mountTab(tab);   // mountTab envoie l'image (tab.lensImg)
  if (tab.id !== activeId) activateTab(tab.id); else pushState();
  sfx('whoosh');
  if (process.env.NEXA_SMOKE) console.log('LENS envoi', img.mime, img.bytes.length, 'octets', new Error().stack.split('\n').slice(2, 5).map((l) => l.trim()).join(' < '));
  return true;
}
async function searchImageFile(file, opts) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    if (st.size > IMG_MAX_BYTES) { toast('Image trop lourde (30 Mo au plus)'); return false; }
    const ext = path.extname(file).slice(1).toLowerCase();
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', ico: 'image/x-icon' }[ext] || '';
    return searchImage(await fs.promises.readFile(file), mime, opts);
  } catch { toast("Impossible de lire l'image"); return false; }
}
async function pickImageAndSearch(opts) {
  const r = await dialog.showOpenDialog(win, { title: 'Rechercher une image sur le web', properties: ['openFile'], filters: [{ name: 'Images', extensions: IMG_EXT }] });
  if (r.canceled || !r.filePaths[0]) return false;
  return searchImageFile(r.filePaths[0], opts);
}
// Presse-papiers (Electron 45 : API asynchrone façon navigator.clipboard, plus de readImage)
async function clipboardImage() {
  try {
    for (const it of await clipboard.read()) {
      const type = it.types.find((t) => t.startsWith('image/'));
      if (type) { const b = await it.getType(type); return { buf: Buffer.from(await b.arrayBuffer()), type: b.type || type }; }
    }
  } catch {}
  return null;
}
const clipboardHasImage = () => clipboard.has('image/png').catch(() => false);
const writeClipboardImage = (img) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]);
async function searchClipboardImage(opts) {
  const img = await clipboardImage();
  if (!img) { toast("Le presse-papiers ne contient pas d'image"); return false; }
  return searchImage(img.buf, img.type, opts);
}
// Image d'une page (clic droit) : on récupère ses octets nous-mêmes, comme si on l'avait importée
async function searchPageImage(tab, src) {
  try {
    if (src.startsWith('data:image/')) {
      const m = /^data:(image\/[\w.+-]+)?(;base64)?,(.*)$/s.exec(src);
      if (m) return searchImage(m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])), m[1], { private: tab.private });
    }
    if (/^https?:/.test(src)) {
      const ses = tabSession(tab);
      const r = await ses.fetch(src, { headers: { Referer: tab.url } }).catch(() => ses.fetch(src));
      if (r.ok) return searchImage(Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') || '', { private: tab.private });
      // image protégée : Google va la chercher lui-même
      createTab('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(src), { afterActive: true, private: tab.private });
      return true;
    }
  } catch {}
  toast("Impossible de récupérer cette image");
  return false;
}
// Google peut d'abord demander le choix des cookies (Europe) : une fois le choix fait
// par l'utilisateur, l'image est renvoyée automatiquement.
function lensAfterNavigate(tab, url) {
  if (!tab.lensImg) return;
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  if (Date.now() - tab.lensAt > 10 * 60 * 1000) { tab.lensImg = null; return; }
  if (host === 'consent.google.com') { tab.lensConsent = true; return; }
  if (tab.lensConsent && /(^|\.)google\.[a-z.]+$/.test(host)) {
    const img = tab.lensImg; tab.lensImg = null; tab.lensConsent = false;
    lensPost(tab.wc, img);
    return;
  }
  tab.lensImg = null;
}

// Menu clic droit de la barre d'adresse
async function addressMenuTemplate(p = {}) {
  const ui = win.webContents;
  const text = String((await clipboard.readText().catch(() => '')) || '').trim();
  const hasImg = await clipboardHasImage();
  const t = activeTab();
  const pageUrl = t && !isHome(t.url) ? t.url : '';
  const looksUrl = /^(https?:\/\/|nexa:\/\/|file:\/\/)\S+$|^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/i.test(text);
  const short = text.length > 30 ? text.slice(0, 30) + '…' : text;
  return [
    { label: 'Annuler', accelerator: 'Ctrl+Z', enabled: p.canUndo !== false, click: () => ui.undo() },
    { type: 'separator' },
    { label: 'Couper', accelerator: 'Ctrl+X', enabled: !!p.sel, click: () => ui.cut() },
    { label: 'Copier', accelerator: 'Ctrl+C', enabled: !!p.sel, click: () => ui.copy() },
    { label: 'Coller', accelerator: 'Ctrl+V', enabled: !!text, click: () => ui.paste() },
    { label: text && looksUrl ? `Coller et aller sur ${short}` : text ? `Coller et rechercher « ${short} »` : 'Coller et aller', enabled: !!text && !text.includes('\n'), click: () => navigate(text) },
    { label: 'Tout sélectionner', accelerator: 'Ctrl+A', click: () => ui.selectAll() },
    { type: 'separator' },
    { label: "Copier l'adresse de la page", enabled: !!pageUrl, click: () => { clipboard.writeText(pageUrl); toast('Adresse copiée'); sfx('check'); } },
    { type: 'separator' },
    { label: "Rechercher l'image copiée sur le web", enabled: hasImg, click: () => searchClipboardImage() },
    { label: 'Rechercher une image sur le web…', click: () => pickImageAndSearch() },
  ];
}

// ─────────────────────────── Import depuis un autre navigateur ───────────────────────────
// Lecture des profils (importer.js), puis fusion dans les données de Nexa sans doublons.
const IMPORT_URL = 'nexa://import/';
function importBookmarks(list, source) {
  const have = new Set(bookmarks.data.map((b) => b.url));
  let n = 0;
  for (const b of list || []) {
    if (!b?.url || have.has(b.url)) continue;
    have.add(b.url);
    bookmarks.data.push({ url: b.url, title: b.title || b.url, favicon: null, time: b.time || Date.now(), folder: [source, b.folder].filter(Boolean).join(' / ') });
    n++;
  }
  if (n) bookmarks.save();
  return n;
}
function importHistory(list) {
  const byUrl = new Map(history.data.map((h) => [h.url, h]));
  const add = [];
  for (const h of list || []) {
    const e = byUrl.get(h.url);
    if (e) { e.n = (e.n || 1) + (h.visits || 1); continue; }
    const x = { url: h.url, title: h.title || h.url, favicon: null, time: h.time || Date.now(), n: h.visits || 1, imp: 1 };
    byUrl.set(h.url, x); add.push(x);
  }
  if (!add.length) return 0;
  history.data = [...add, ...history.data].sort((a, b) => (a.time || 0) - (b.time || 0)).slice(-4500);
  history.save();
  return add.length;
}
function importShortcuts(list) {
  const top = (list || []).filter((s) => /^https?:\/\//.test(s.url)).slice(0, 8).map((s) => ({ title: String(s.title).slice(0, 30), url: s.url }));
  if (!top.length) return 0;
  settings.data.shortcutsBeforeImport = settings.data.shortcuts;
  settings.data.shortcuts = top;
  settings.save();
  return top.length;
}

// ───── Coffre de mots de passe ─────
// Un seul fichier chiffré par le système (DPAPI sous Windows, Trousseau sous macOS, libsecret sous Linux) :
// lisible seulement par ta session. Nexa ne garde en mémoire que la liste des sites, pas les mots de passe.
const VAULT_FILE = () => path.join(app.getPath('userData'), 'passwords.bin');
let vaultIdx = new Map();   // site → [{ i, username }] (jamais les mots de passe)
const bareHost = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^(www|m|login|accounts|auth|signin|connect)\./, ''); } catch { return ''; } };
async function vaultUsable() {
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
    if (plat.LINUX && safeStorage.getSelectedStorageBackend?.() === 'basic_text') return false;   // pas de trousseau : on refuse de stocker en clair
    return true;
  } catch { return false; }
}
async function vaultRead() {
  try { return JSON.parse((await safeStorage.decryptStringAsync(await fs.promises.readFile(VAULT_FILE()))).result); } catch { return []; }
}
function vaultIndex(list) {
  vaultIdx = new Map();
  list.forEach((e, i) => { const h = bareHost(e.origin); if (h) { if (!vaultIdx.has(h)) vaultIdx.set(h, []); vaultIdx.get(h).push({ i, username: e.username }); } });
}
async function vaultWrite(list) {
  const f = VAULT_FILE();
  await fs.promises.writeFile(f + '.tmp', Buffer.from(await safeStorage.encryptStringAsync(JSON.stringify(list))));
  await fs.promises.rename(f + '.tmp', f);
  vaultIndex(list);
}
async function vaultLoadIndex() { if (fs.existsSync(VAULT_FILE())) { vaultIndex(await vaultRead()); pushState(); } }
const vaultUsers = (url) => vaultIdx.get(bareHost(url)) || [];
const vaultCount = (url) => vaultUsers(url).length;
async function vaultMerge(items) {
  if (!(await vaultUsable())) return { added: 0, updated: 0, error: "Le chiffrement du système n'est pas disponible : les mots de passe n'ont pas été importés." };
  const list = await vaultRead();
  const key = (e) => bareHost(e.origin) + '\n' + e.username;
  const idx = new Map(list.map((e, i) => [key(e), i]));
  let added = 0, updated = 0;
  for (const it of items || []) {
    if (!it?.origin || !it.password) continue;
    const e = { origin: it.origin, username: it.username || '', password: it.password, time: Date.now() };
    const i = idx.get(key(e));
    if (i == null) { idx.set(key(e), list.length); list.push(e); added++; }
    else if (list[i].password !== e.password) { list[i] = e; updated++; }
  }
  if (added || updated) await vaultWrite(list);
  return { added, updated };
}
// Remplit identifiant + mot de passe dans la page, depuis un monde isolé (les scripts du site ne voient pas la fonction)
function fillCredentials(tab, entry) {
  if (!tab?.wc || bareHost(tab.url) !== bareHost(entry.origin)) return;
  const code = `(() => {
    const U = ${JSON.stringify(entry.username)}, P = ${JSON.stringify(entry.password)};
    const vis = (e) => e && !e.disabled && !e.readOnly && e.getClientRects().length > 0;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const put = (e, v) => { e.focus(); setter.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    const act = document.activeElement;
    const pws = [...document.querySelectorAll('input[type=password]')].filter(vis);
    const pass = pws.includes(act) ? act : pws[0];
    const scope = pass?.form || document;
    const users = [...scope.querySelectorAll('input[type=email], input[type=text], input[type=tel], input:not([type])')].filter(vis);
    let user = users.includes(act) ? act : null;
    if (!user && pass) user = users.filter((e) => e.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null;
    if (!user) user = users.find((e) => /user|mail|login|ident|compte/i.test((e.name || '') + (e.id || '') + (e.autocomplete || ''))) || null;
    if (user && U) put(user, U);
    if (pass) put(pass, P);
    return { user: !!user, pass: !!pass };
  })()`;
  tab.wc.executeJavaScriptInIsolatedWorld(1999, [{ code }]).then((r) => {
    if (process.env.NEXA_SMOKE) console.log('PWFILL', JSON.stringify(r?.[0] ?? r));
    if (r?.pass || r?.user || r?.[0]?.pass) sfx('check');
  }).catch(() => {});
}
function credentialItems(tab) {
  if (!tab?.wc || tab.private) return [];
  return vaultUsers(tab.url).map(({ i, username }) => ({
    label: `Remplir : ${username || '(sans identifiant)'}`,
    click: async () => { const e = (await vaultRead())[i]; if (e) fillCredentials(tab, e); },
  }));
}
function showKeysMenu(pos) {
  const tab = activeTab();
  const items = credentialItems(tab);
  if (items.length === 1) return items[0].click();
  Menu.buildFromTemplate([...items, { type: 'separator' }, { label: 'Gérer les mots de passe…', click: () => createTab('nexa://passwords/', { afterActive: true }) }])
    .popup({ window: win, x: Math.round(pos?.x ?? 0), y: Math.round(pos?.y ?? 0) });
}

async function importRun(arg) {
  const what = arg?.what || {};
  const r = await importer.read(arg.source, arg.dir, {
    bookmarks: !!what.bookmarks, history: !!what.history, shortcuts: !!what.shortcuts, passwords: !!what.passwords,
  }, { days: 90 });
  const out = { source: r.source, errors: r.errors };
  if (what.bookmarks && r.bookmarks) out.bookmarks = importBookmarks(r.bookmarks, `Importés de ${r.source}`);
  if (what.history && r.history) out.history = importHistory(r.history);
  if (what.shortcuts && r.shortcuts) out.shortcuts = importShortcuts(r.shortcuts);
  if (what.passwords && r.passwords) { out.passwords = await vaultMerge(r.passwords.items); out.passwords.failed = r.passwords.failed; }
  settings.data.imported = { from: r.source, at: Date.now() };
  settings.save();
  pushState();
  return out;
}
async function importFile(kind) {
  const isPw = kind === 'passwords';
  const r = await dialog.showOpenDialog(win, {
    title: isPw ? 'Importer des mots de passe (fichier CSV)' : 'Importer des favoris (fichier HTML)', properties: ['openFile'],
    filters: [isPw ? { name: 'Mots de passe CSV', extensions: ['csv'] } : { name: 'Favoris HTML', extensions: ['html', 'htm'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const text = fs.readFileSync(r.filePaths[0], 'utf8');
  if (isPw) {
    const p = importer.parsePasswordCsv(text);
    if (p.error) return { error: p.error };
    const res = await vaultMerge(p.items);
    return { passwords: res, file: path.basename(r.filePaths[0]), csv: r.filePaths[0] };
  }
  return { bookmarks: importBookmarks(importer.parseBookmarksHtml(text), `Importés (${path.basename(r.filePaths[0])})`) };
}
// Premier lancement : l'assistant s'ouvre si un autre navigateur est trouvé sur l'ordinateur
function maybeOfferImport() {
  if (settings.data.importOffered || process.env.NEXA_SMOKE) return;
  settings.data.importOffered = true; settings.save();
  setTimeout(() => {
    let found = [];
    try { found = importer.detect({ days: 90 }).filter((b) => b.profiles.some((p) => p.counts.bookmarks || p.counts.history)); } catch {}
    if (found.length) createTab(IMPORT_URL + '?first=1', { silent: true });
  }, 1500);
}

// ─────────────────────────── Espaces de travail isolés ───────────────────────────
// Chaque espace a sa propre partition Chromium (cookies, localStorage, IndexedDB, cache,
// service workers) et son propre jeu d'onglets (épinglés compris) dans chaque fenêtre :
// on peut être connecté à deux comptes Google ou Discord en même temps.
// « Perso » garde la partition historique de Nexa (persist:nexa) : connexions et extensions conservées.
// Sauvegarde (settings.json › spaces) :
//   { list: [{ id, name, icon, color }], last: id, auto: { on, space, back },
//     saved: { [id]: { tabs: [{ url, title, favicon, pinned? }], active: index } }, trash: [id] }
const SPACE_ICONS = ['home', 'book', 'work', 'bag', 'game', 'music', 'chat', 'code', 'heart', 'star'];
const SPACE_COLORS = ['#8e8e93', '#7d93b0', '#86a38a', '#b8a17a', '#b58a93', '#9b8fb8', '#7fa9a6', '#b39b86'];
const SPACE_MAX = 8;
const SPACES_URL = 'nexa://spaces/';
const DEFAULT_SPACES = () => [
  { id: 'perso', name: 'Perso', icon: 'home', color: '#8e8e93' },
  { id: 'cours', name: 'Cours / Travail', icon: 'book', color: '#7d93b0' },
  { id: 'achats', name: 'Shopping / Achats', icon: 'bag', color: '#b8a17a' },
];
const spacePartition = (id) => 'persist:nexa-sp-' + id;
const spaceSessions = new Map();
function spacesData() {
  let s = settings.data.spaces;
  if (!s || typeof s !== 'object' || !Array.isArray(s.list)) s = settings.data.spaces = { list: DEFAULT_SPACES(), last: 'perso', auto: { on: false, space: 'cours', back: 'perso' }, saved: {} };
  if (!s.list.some((x) => x.id === 'perso')) s.list.unshift(DEFAULT_SPACES()[0]);
  if (!s.saved || typeof s.saved !== 'object') s.saved = {};
  if (!s.auto || typeof s.auto !== 'object') s.auto = { on: false, space: 'cours', back: 'perso' };
  return s;
}
const spaceGet = (id) => spacesData().list.find((x) => x.id === id) || null;
const spaceOf = (W) => (W && spaceGet(W.space) ? W.space : 'perso');
function spaceSession(id) {
  if (!id || id === 'perso' || !spaceGet(id)) return mainSession;
  let ses = spaceSessions.get(id);
  if (ses) return ses;
  ses = session.fromPartition(spacePartition(id));
  setupSession(ses);
  if (settings.data.adblock && blocker) enableBlocking(ses);
  const pc = vpn?.proxyConfig?.();
  if (pc) ses.setProxy(pc).catch(() => {});
  spaceSessions.set(id, ses);
  return ses;
}
const tabSession = (tab) => (tab?.private ? privateSession : spaceSession(tab?.space));
const extOk = (tab) => !tab.private && (!tab.space || tab.space === 'perso');   // extensions : espace Perso
const allSessions = () => [mainSession, privateSession, ...spaceSessions.values()].filter(Boolean);
// dossiers des espaces supprimés : effacés au démarrage suivant (verrouillés tant que la session vit)
function purgeSpaceTrash() {
  const s = spacesData();
  for (const id of s.trash || []) {
    if (!/^[a-z0-9-]{1,24}$/.test(id) || spaceGet(id)) continue;
    try { fs.rmSync(path.join(app.getPath('userData'), 'Partitions', 'nexa-sp-' + id), { recursive: true, force: true }); } catch {}
  }
  s.trash = [];
}

// Onglets épinglés : toujours en tête, compacts
function sortPinned(o = order) {
  const pin = o.filter((id) => tabs.get(id)?.pinned);
  if (!pin.length) return;
  o.splice(0, o.length, ...pin, ...o.filter((id) => !tabs.get(id)?.pinned));
}
function togglePin(tab) {
  tab.pinned = !tab.pinned;
  inCtx(tab.W, () => { sortPinned(); pushState(); });
  sfx('tick');
}

const spaceTabsOf = (ids, active) => {
  const list = ids.map((id) => tabs.get(id)).filter((t) => t && !t.private && t.url && !isHome(t.url));
  return {
    tabs: list.map((t) => ({ url: t.url, title: t.title, favicon: t.favicon, ...(t.pinned ? { pinned: true } : {}) })),
    active: Math.max(0, list.indexOf(tabs.get(active))),
  };
};
const spaceOpenElsewhere = (id, W) => wins.some((x) => x !== W && !x.win.isDestroyed() && (x.space === id || x.parked?.has(id)));
// enregistre les onglets de chaque espace de la fenêtre (actif et rangés)
function saveWindowSpaces(W) {
  const s = spacesData();
  const put = (id, ids, active) => { if (spaceGet(id) && !spaceOpenElsewhere(id, W)) s.saved[id] = spaceTabsOf(ids, active); };
  for (const [id, p] of W.parked || []) put(id, p.order, p.activeId);
  put(spaceOf(W), W.order, W.activeId);
  if (s.saved.perso) { settings.data.lastSession = s.saved.perso.tabs; settings.data.lastActiveIndex = s.saved.perso.active; }
}
// rouvre les onglets enregistrés d'un espace dans la fenêtre courante (paresseusement)
function restoreSpaceTabs(id) {
  const sv = spacesData().saved[id];
  const list = (sv?.tabs || (id === 'perso' ? settings.data.lastSession || [] : []))
    .map((x) => (typeof x === 'string' ? { url: x } : x)).filter((x) => x && typeof x.url === 'string');
  const last = Math.min(sv ? sv.active ?? list.length - 1 : settings.data.lastActiveIndex ?? list.length - 1, list.length - 1);
  list.forEach((x, i) => createTab(x.url, { lazy: i !== last, background: i !== last, title: x.title, favicon: x.favicon, pinned: !!x.pinned, silent: true }));
  sortPinned();
  return list.length;
}
function dropTab(tab) {   // onglet rangé (hors de la barre) : fermé sans toucher à l'interface
  tabs.delete(tab.id);
  if (!tab.wc) return;
  extForget(tab.wc); wcToTab.delete(tab.wc.id);
  try { tab.W?.win.contentView.removeChildView(tab.view); } catch {}
  try { if (!tab.wc.isDestroyed()) tab.wc.close(); } catch {}
}

// Bascule une fenêtre sur un autre espace : ses onglets actuels sont rangés (pas fermés)
function switchSpace(id, opts = {}) {
  const sp = spaceGet(id);
  const W = opts.W || cur;
  if (!sp || !W || W.win.isDestroyed()) return false;
  if (spaceOf(W) === id) { if (!opts.quiet) toast(`Tu es déjà dans l'espace ${sp.name}`); return true; }
  inCtx(W, () => {
    if (findOpen) closeFind();
    const prev = activeTab();
    if (prev) prev.lastActive = Date.now();
    const from = spaceOf(W);
    W.parked.set(from, { order: order.slice(), activeId });
    if (spaceGet(from) && !spaceOpenElsewhere(from, W)) spacesData().saved[from] = spaceTabsOf(order, activeId);
    for (const tid of order) { try { tabs.get(tid)?.view?.setVisible(false); } catch {} }
    const back = W.parked.get(id);
    W.parked.delete(id);
    W.space = id;
    order.length = 0;
    activeId = null;
    if (back) order.push(...back.order.filter((x) => tabs.has(x)));
    else if (!spaceOpenElsewhere(id, W)) restoreSpaceTabs(id);
    if (!order.length && !opts.empty) createTab(HOME_URL, { silent: true });
    const target = back && order.includes(back.activeId) ? back.activeId : (activeId ?? order[order.length - 1]);
    if (target != null) activateTab(target);
    if (W.win.isFocused() || wins.length === 1) spacesData().last = id;
  });
  settings.save();
  if (!opts.quiet) { sfx('tick'); toast(opts.reason || `Espace ${sp.name}`); }
  if (process.env.NEXA_SMOKE) console.log('SPACE', id, opts.reason || '');
  pushState();
  return true;
}
function cycleSpace(delta) {
  const list = spacesData().list;
  const i = list.findIndex((x) => x.id === spaceOf(cur));
  switchSpace(list[(i + delta + list.length) % list.length].id);
}
// ouvre une adresse dans un autre espace (avec ses cookies à lui)
function openInSpace(url, id) {
  if (!spaceGet(id)) return;
  switchSpace(id, { quiet: true, empty: true });
  createTab(url || HOME_URL);
  toast(`Ouvert dans l'espace ${spaceGet(id).name}`);
}

function spacesPublic() {
  const s = spacesData();
  const open = new Map();
  for (const t of tabs.values()) if (!t.private) open.set(t.space || 'perso', (open.get(t.space || 'perso') || 0) + 1);
  return {
    list: s.list.map((x) => ({ ...x, tabs: open.get(x.id) || (s.saved[x.id]?.tabs.length ?? 0) })),
    active: spaceOf(cur), auto: s.auto, icons: SPACE_ICONS, colors: SPACE_COLORS, max: SPACE_MAX,
    hasTimetable: !!loadTimetable()?.courses?.length,
  };
}
const cleanSpaceName = (v, old) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30) || old;
function spacesSet(arg) {
  const s = spacesData();
  if (Array.isArray(arg?.list)) {
    const byId = new Map(s.list.map((x) => [x.id, x]));
    const out = [];
    for (const x of arg.list) {
      const old = byId.get(x?.id);
      if (!old || out.includes(old)) continue;
      old.name = cleanSpaceName(x.name, old.name);
      if (SPACE_ICONS.includes(x.icon)) old.icon = x.icon;
      if (/^#[0-9a-f]{6}$/i.test(x.color)) old.color = x.color.toLowerCase();
      out.push(old);
    }
    for (const x of s.list) if (!out.includes(x)) out.push(x);   // un espace oublié par la page n'est jamais perdu
    out.sort((a, b) => (a.id === 'perso' ? -1 : b.id === 'perso' ? 1 : 0));
    s.list = out;
  }
  if (arg?.auto) {
    s.auto = {
      on: !!arg.auto.on,
      space: spaceGet(arg.auto.space) ? arg.auto.space : s.auto.space,
      back: spaceGet(arg.auto.back) ? arg.auto.back : 'perso',
    };
    autoSpaceState = null;
    setTimeout(spaceAutoTick, 300);
  }
  settings.save();
  pushState();
  return spacesPublic();
}
function spaceAdd(arg) {
  const s = spacesData();
  if (s.list.length >= SPACE_MAX) return null;
  const used = new Set(s.list.map((x) => x.color));
  const x = {
    id: 'sp' + Date.now().toString(36),
    name: cleanSpaceName(arg?.name, 'Nouvel espace'),
    icon: SPACE_ICONS.includes(arg?.icon) ? arg.icon : 'star',
    color: /^#[0-9a-f]{6}$/i.test(arg?.color) ? arg.color.toLowerCase() : SPACE_COLORS.find((c) => !used.has(c)) || SPACE_COLORS[0],
  };
  s.list.push(x);
  settings.save();
  pushState();
  return x.id;
}
async function spaceDelete(id, ask = true) {
  const sp = spaceGet(id);
  if (!sp || id === 'perso') return false;
  const { response } = !ask ? { response: 0 } : await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Supprimer', 'Annuler'], defaultId: 1, cancelId: 1,
    title: 'Supprimer un espace', message: `Supprimer l'espace « ${sp.name} » ?`,
    detail: "Ses onglets seront fermés, et ses cookies, connexions et données de sites effacés. Les favoris et l'historique de Nexa sont conservés.",
  });
  if (response !== 0) return false;
  for (const W of wins.filter((x) => !x.win.isDestroyed())) {
    if (spaceOf(W) === id) switchSpace('perso', { W, quiet: true });
    const p = W.parked.get(id);
    if (p) { W.parked.delete(id); for (const tid of p.order) { const t = tabs.get(tid); if (t) dropTab(t); } }
  }
  const s = spacesData();
  s.list = s.list.filter((x) => x.id !== id);
  delete s.saved[id];
  if (s.auto.space === id) s.auto.on = false;
  if (s.auto.back === id) s.auto.back = 'perso';
  if (s.last === id) s.last = 'perso';
  s.trash = [...new Set([...(s.trash || []), id])];
  settings.save();
  const ses = spaceSessions.get(id) || session.fromPartition(spacePartition(id));
  spaceSessions.delete(id);
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  toast(`Espace « ${sp.name} » supprimé`);
  sfx('close');
  pushState();
  return true;
}
async function spaceClear(id) {
  const sp = spaceGet(id);
  if (!sp) return false;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Effacer', 'Annuler'], defaultId: 1, cancelId: 1,
    title: 'Déconnecter un espace', message: `Effacer les cookies et les données de sites de « ${sp.name} » ?`,
    detail: 'Tu seras déconnecté(e) de tous les sites dans cet espace seulement. Les autres espaces ne changent pas.',
  });
  if (response !== 0) return false;
  const ses = spaceSession(id);
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  for (const t of tabs.values()) if (!t.private && (t.space || 'perso') === id && t.wc && !isInternal(t.url)) t.wc.reload();
  toast(`Espace ${sp.name} : données effacées`);
  return true;
}
function showSpaceMenu(arg) {
  const sp = spaceGet(arg?.id) || spaceGet(spaceOf(cur));
  const s = spacesData();
  Menu.buildFromTemplate([
    ...(sp && sp.id !== spaceOf(cur) ? [{ label: `Passer dans l'espace ${sp.name}`, click: () => switchSpace(sp.id) }] : []),
    ...(sp ? [{ label: `Déconnecter « ${sp.name} » de tous les sites…`, click: () => spaceClear(sp.id) }] : []),
    { type: 'separator' },
    { label: 'Nouvel espace…', enabled: s.list.length < SPACE_MAX, click: () => openInternal(SPACES_URL + '?new=1') },
    { label: 'Modifier les espaces…', click: () => openInternal(SPACES_URL) },
  ]).popup({ window: win, ...(arg && Number.isFinite(arg.x) ? { x: Math.round(arg.x), y: Math.round(arg.y) } : {}) });
}
function openInternal(url) {
  const base = url.split('?')[0];
  const t = order.map((id) => tabs.get(id)).find((x) => x && (x.url || '').startsWith(base));
  if (t) { if (t.url !== url) navigate(url, t); activateTab(t.id); return t; }
  const a = activeTab();
  if (a && isHome(a.url) && !a.private) { navigate(url, a); return a; }
  return createTab(url);
}

// Bascule automatique pendant les cours (emploi du temps du Planning, semaines A/B comprises).
// Seulement au début et à la fin des cours : entre-temps, le choix de l'utilisateur est respecté.
let autoSpaceState = null;
const nowForSpaces = () => (process.env.NEXA_SMOKE && process.env.NEXA_FAKE_NOW ? new Date(process.env.NEXA_FAKE_NOW) : new Date());
function courseNow(date = nowForSpaces()) {
  const tt = loadTimetable();
  if (!tt?.courses?.length) return null;
  const TT = require('./pages/timetable-utils');
  const list = TT.coursesFor(tt, date, !!notes.data.prefs?.abSwap);
  const m = date.getHours() * 60 + date.getMinutes();
  const c = list.find((x) => TT.toMin(x.start) - 5 <= m && m < TT.toMin(x.end));
  if (c) return { course: c, name: tt.subjects[c.subject]?.short || c.subject };
  // courte pause entre deux cours (≤ 30 min) : on reste en cours
  const before = list.some((x) => TT.toMin(x.end) <= m), next = list.find((x) => TT.toMin(x.start) > m);
  if (before && next && TT.toMin(next.start) - m <= 30) return { course: next, name: tt.subjects[next.subject]?.short || next.subject, pause: true };
  return null;
}
function spaceAutoTick() {
  const a = spacesData().auto;
  if (!a?.on || !spaceGet(a.space) || !cur || cur.win.isDestroyed()) { autoSpaceState = null; return; }
  const c = courseNow();
  const st = c ? 'in' : 'out';
  if (st === autoSpaceState) return;
  const first = autoSpaceState === null;
  autoSpaceState = st;
  if (st === 'in') {
    if (spaceOf(cur) !== a.space) switchSpace(a.space, { reason: `${c.pause ? 'Bientôt' : 'Cours de'} ${c.name} : espace ${spaceGet(a.space).name}` });
  } else if (!first && spaceGet(a.back) && spaceOf(cur) === a.space) {
    switchSpace(a.back, { reason: `Fin des cours : retour à l'espace ${spaceGet(a.back).name}` });
  }
}

// ─────────────────────────── Raccourcis clavier ───────────────────────────
function handleShortcut(input, tab) {
  if (input.type !== 'keyDown') return false;
  const ctrl = input.control || input.meta;
  const { shift, alt } = input;
  const K = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  const wc = () => activeTab()?.wc;

  const act = () => {
    if (peek && peekKey(input)) return true;   // aperçu ouvert : Échap / Ctrl+W le ferment, Ctrl+Entrée en fait un onglet
    if (ctrl && shift && input.code === 'Space') return startAssistant();
    if (ctrl && !shift && !alt && K === 'k') { openPalette(); return true; }
    if (ctrl && shift && K === 's') { screenshotTab(); return true; }
    if (ctrl && shift && !alt && K === 'e') { toggleSplit(); return true; }
    if (ctrl && shift && !alt && K === 'x' && split && inSplit(activeId)) { swapSplit(); return true; }
    if (ctrl && shift && !alt && K === 'm' && split && inSplit(activeId)) { focusPane(split.a === activeId ? split.b : split.a, true); return true; }
    if (alt && !ctrl && K === 'p') { pictureInPicture(); return true; }
    if (K === 'Escape' && assistantView) { stopAssistant(); return true; }
    if (ctrl && shift && K === 'n') return createTab(HOME_URL, { private: true });
    if (ctrl && shift && K === 't') { const u = closedTabs.pop(); if (u) createTab(u); return true; }
    if (ctrl && shift && (K === 'i' || K === 'j')) return wc()?.toggleDevTools();
    if (ctrl && shift && K === 'r') return wc()?.reloadIgnoringCache();
    if (ctrl && shift && (K === 'o' || K === 'b')) return createTab('nexa://bookmarks/');
    if (ctrl && K === 'Tab') return cycleTab(shift ? -1 : 1);
    if (ctrl && !alt && (K === '+' || K === '=' || input.code === 'NumpadAdd')) return zoom(1);
    if (ctrl && !alt && (K === '-' || input.code === 'NumpadSubtract')) return zoom(-1);
    const digit = /^(Digit|Numpad)(\d)$/.exec(input.code || '');
    if (ctrl && !shift && !alt && digit) {
      const n = Number(digit[2]);
      if (n === 0) return zoom(0);
      if (n === 9) return activateTab(order[order.length - 1]);
      const id = order[n - 1]; if (id != null) activateTab(id); return true;
    }
    if (ctrl && !shift && !alt) {
      switch (K) {
        case 't': return createTab();
        case 'n': return createWindow();
        case 'w': return closeTab(activeId);
        case 'l': return focusAddress();
        case 'r': return wc()?.reload();
        case 'd': return toggleBookmark();
        case 'h': return createTab('nexa://history/');
        case 'j': return showDownloadsMenu();
        case 'f': return openFind();
        case 'PageDown': return cycleTab(1);
        case 'PageUp': return cycleTab(-1);
        case 'F5': return wc()?.reloadIgnoringCache();
      }
    }
    if (alt && !ctrl) {
      if (K === 'ArrowLeft') return wc()?.navigationHistory.goBack();
      if (K === 'ArrowRight') return wc()?.navigationHistory.goForward();
      if (K === 'Home') return navigate(HOME_URL);
      if (K === 'd') return focusAddress();
    }
    if (!ctrl && !alt) {
      if (K === 'F5') return wc()?.reload();
      if (K === 'F6') return focusAddress();
      if (K === 'F11') { win.setFullScreen(!win.isFullScreen()); return true; }
      if (K === 'F12') return wc()?.toggleDevTools();
      if (K === 'Escape' && findOpen) return closeFind();
      if (K === 'BrowserBack') return wc()?.navigationHistory.goBack();
      if (K === 'BrowserForward') return wc()?.navigationHistory.goForward();
    }
    return false;
  };
  return act() !== false;
}

// ─────────────────────────── Menus ───────────────────────────
function showContextMenu(tab, p) {
  const t = [];
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };
  const wc = tab.wc;

  if (p.linkURL) {
    t.push(
      { label: 'Ouvrir le lien dans un nouvel onglet', click: () => createTab(p.linkURL, { background: true, afterActive: true, private: tab.private }) },
      ...(isWeb(p.linkURL) ? [{ label: 'Aperçu rapide du lien (Maj+clic)', click: () => openPeek(p.linkURL, tab) }] : []),
      ...(isWeb(p.linkURL) && !tab.private ? [{ label: 'Ouvrir le lien en écran scindé', click: () => { const t = createTab(p.linkURL, { background: true, afterActive: true, space: tab.space }); splitWith(t.id, tab.id); } }] : []),
      { label: 'Ouvrir le lien dans un onglet privé', click: () => createTab(p.linkURL, { private: true }) },
      { label: "Copier l'adresse du lien", click: () => clipboard.writeText(p.linkURL) },
    );
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    t.push(
      { label: "Ouvrir l'image dans un nouvel onglet", click: () => createTab(p.srcURL, { background: true, afterActive: true, private: tab.private }) },
      { label: "Enregistrer l'image…", click: () => wc.downloadURL(p.srcURL) },
      { label: "Copier l'image", click: () => wc.copyImageAt(p.x, p.y) },
      { label: "Copier l'adresse de l'image", click: () => clipboard.writeText(p.srcURL) },
      { label: "Rechercher l'image sur le web (Google Lens)", click: () => searchPageImage(tab, p.srcURL) },
    );
    sep();
  }
  if (p.isEditable) {
    const creds = credentialItems(tab);
    if (creds.length) { t.push(creds.length === 1 ? { ...creds[0], label: creds[0].label.replace('Remplir', 'Remplir avec Nexa') } : { label: 'Remplir avec Nexa', submenu: creds }); sep(); }
    t.push(
      { label: 'Annuler', role: 'undo', enabled: p.editFlags.canUndo },
      { label: 'Rétablir', role: 'redo', enabled: p.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Couper', role: 'cut', enabled: p.editFlags.canCut },
      { label: 'Copier', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Coller', role: 'paste', enabled: p.editFlags.canPaste },
      { label: 'Tout sélectionner', role: 'selectAll' },
    );
    sep();
  } else if (p.selectionText) {
    const q = p.selectionText.trim();
    const short = q.length > 28 ? q.slice(0, 28) + '…' : q;
    t.push(
      { label: 'Copier', role: 'copy' },
      { label: `Rechercher « ${short} » avec Brave`, click: () => createTab(SEARCH_URL + encodeURIComponent(q), { afterActive: true, private: tab.private }) },
      ...(isWeb(tab.url) ? [{ label: `Traduire « ${short} »`, click: () => tab.wc.send('nexa-tr', { type: 'selection', text: q }) }] : []),
    );
    sep();
  }
  if (!p.linkURL && !p.selectionText && !p.isEditable && p.mediaType !== 'image') {
    const nav = wc.navigationHistory;
    t.push(
      { label: 'Précédent', enabled: nav.canGoBack(), click: () => nav.goBack() },
      { label: 'Suivant', enabled: nav.canGoForward(), click: () => nav.goForward() },
      { label: 'Actualiser', click: () => wc.reload() },
      { type: 'separator' },
      { label: isBookmarked(tab.url) ? 'Retirer des favoris' : 'Ajouter aux favoris', click: () => toggleBookmark(tab) },
      ...(isWeb(tab.url) ? [tab.tr ? { label: 'Afficher la page originale', click: () => stopTranslate(tab) }
        : { label: tab.lang && tab.lang !== 'fr' ? `Traduire en français (page en ${translateMod.langName(tab.lang)})` : 'Traduire la page en français', click: () => translatePage(tab) }] : []),
    );
    sep();
  }
  // éléments ajoutés par les extensions (chrome.contextMenus)
  try { const ext = !tab.private && extensions ? extensions.getContextMenuItems(wc, p) : []; if (ext.length) { sep(); t.push(...ext); } } catch {}
  sep();
  t.push({ label: 'Inspecter', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(t).popup({ window: win });
}

function memoryUsageMB() { try { return memoryUsedMB(); } catch { return 0; } }

function showMainMenu(pos) {
  const tab = activeTab();
  const z = tab?.wc ? Math.round(tab.wc.getZoomFactor() * 100) : 100;
  const live = [...tabs.values()].filter((t) => t.wc).length;
  const t = [
    { label: 'Nouvel onglet', accelerator: 'Ctrl+T', click: () => createTab() },
    { label: 'Nouvel onglet privé', accelerator: 'Ctrl+Shift+N', click: () => createTab(HOME_URL, { private: true }) },
    { label: 'Nouvelle fenêtre', accelerator: 'Ctrl+N', click: () => createWindow() },
    { label: "Rouvrir l'onglet fermé", accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => createTab(closedTabs.pop()) },
    { type: 'separator' },
    { label: 'Favoris', accelerator: 'Ctrl+Shift+O', click: () => createTab('nexa://bookmarks/') },
    { label: 'Historique', accelerator: 'Ctrl+H', click: () => createTab('nexa://history/') },
    { label: 'Téléchargements', accelerator: 'Ctrl+J', click: () => showDownloadsMenu() },
    { label: 'Notes et planning', click: () => openNotes() },
    { label: 'Espaces…', click: () => openInternal(SPACES_URL) },
    { label: 'Mots de passe', click: () => createTab('nexa://passwords/') },
    { label: 'Importer depuis un autre navigateur…', click: () => createTab(IMPORT_URL) },
    { label: 'Extensions', submenu: [
      ...extensionList().map((x) => ({ label: x.name, click: () => showExtensionsMenu(pos) })),
      ...(extensionList().length ? [{ type: 'separator' }] : []),
      { label: 'Trouver des extensions (Chrome Web Store)…', click: () => createTab(WEB_STORE) },
    ] },
    { label: 'VPN…', click: () => showVpnMenu(pos) },
    { label: 'Assistant vocal', accelerator: 'Ctrl+Shift+Space', click: () => startAssistant() },
    { label: 'Palette de commandes', accelerator: 'Ctrl+K', click: () => openPalette() },
    { label: "Capture d'écran de la page", accelerator: 'Ctrl+Shift+S', click: () => screenshotTab() },
    { label: "Vidéo en image dans l'image", accelerator: 'Alt+P', click: () => pictureInPicture() },
    { type: 'separator' },
    { label: 'Mode clair pour ce site', type: 'checkbox', checked: siteScheme(tab?.url) === 'light', enabled: !!tab?.wc && isWeb(tab?.url), click: () => setSchemeForActive(siteScheme(tab?.url) === 'light' ? null : 'light') },
    { label: 'Mode sombre pour ce site', type: 'checkbox', checked: siteScheme(tab?.url) === 'dark', enabled: !!tab?.wc && isWeb(tab?.url), click: () => setSchemeForActive(siteScheme(tab?.url) === 'dark' ? null : 'dark') },
    { label: `Zoom : ${z} %`, enabled: false },
    { label: 'Zoom avant', accelerator: 'Ctrl+=', click: () => zoom(1) },
    { label: 'Zoom arrière', accelerator: 'Ctrl+-', click: () => zoom(-1) },
    { label: 'Réinitialiser le zoom', accelerator: 'Ctrl+0', click: () => zoom(0) },
    { label: 'Rechercher dans la page', accelerator: 'Ctrl+F', click: () => openFind() },
    { label: 'Plein écran', accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
    { type: 'separator' },
    { label: "Sons de l'interface", type: 'checkbox', checked: settings.data.sounds !== false, click: (mi) => { settings.data.sounds = mi.checked; settings.save(); pushState(); if (mi.checked) setTimeout(() => sfx('on'), 60); } },
    { label: 'Introduction au démarrage', type: 'checkbox', checked: settings.data.intro !== false, click: (mi) => { settings.data.intro = mi.checked; settings.save(); } },
    { label: 'Bloqueur de pubs et de pop-ups', type: 'checkbox', checked: !!settings.data.adblock, enabled: !!blocker, click: (mi) => setAdblock(mi.checked) },
    {
      label: `Libérer la mémoire (${memoryUsageMB()} Mo · ${live} onglet${live > 1 ? 's' : ''} actif${live > 1 ? 's' : ''})`,
      click: () => {
        const n = discardIdleTabs(true);
        win.webContents.send('toast', n ? `${n} onglet${n > 1 ? 's' : ''} mis en veille` : 'Rien à libérer');
      },
    },
    { label: 'Effacer les données de navigation…', click: () => clearBrowsingData() },
    { label: 'Outils de développement', accelerator: 'F12', click: () => tab?.wc?.toggleDevTools() },
    { type: 'separator' },
    {
      label: 'À propos de Nexa', click: () => dialog.showMessageBox(win, {
        type: 'info', title: 'Nexa', icon: ICON,
        message: `Nexa ${nexaVersion()}`,
        detail: `${settings.data.name ? 'Le navigateur de ' + settings.data.name + '.' : 'Ton navigateur personnel.'}\nChromium ${process.versions.chrome} · Electron ${process.versions.electron}\nRecherche : Brave Search · Bloqueur : Ghostery + anti-pop-up\n\n${(settings.data.blockedTotal || 0).toLocaleString('fr-FR')} pubs/traqueurs et ${(settings.data.popupsTotal || 0).toLocaleString('fr-FR')} pop-ups bloqués.`,
      }),
    },
  ];
  Menu.buildFromTemplate(t).popup({ window: win, x: Math.round(pos?.x ?? 0), y: Math.round(pos?.y ?? 0) });
}

async function clearBrowsingData() {
  const { response, checkboxChecked } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Effacer', 'Annuler'], defaultId: 1, cancelId: 1,
    title: 'Effacer les données', message: "Effacer l'historique, le cache et les cookies ?",
    detail: 'Tu seras déconnecté(e) des sites. Les favoris sont conservés.',
    checkboxLabel: 'Garder les cookies (rester connecté)', checkboxChecked: false,
  });
  if (response !== 0) return;
  history.data.length = 0; history.flush();
  const storages = ['cachestorage', 'serviceworkers', 'indexdb', 'localstorage', 'websql', 'shadercache'];
  if (!checkboxChecked) storages.push('cookies');
  for (const sp of spacesData().list) {   // tous les espaces, même ceux pas encore ouverts
    const ses = spaceSession(sp.id);
    await ses.clearCache().catch(() => {});
    await ses.clearStorageData({ storages }).catch(() => {});
  }
  closedTabs.length = 0;
  for (const tab of tabs.values()) if (tab.wc && isInternal(tab.url)) tab.wc.reload();
}

// ─────────────────────────── Téléchargements ───────────────────────────
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

function onDownload(_e, item) {
  const srcUrl = item.getURL();
  if (settings.data.safeBrowsing !== false && shield.dangerOf(srcUrl)) {
    item.cancel();
    toast('Téléchargement bloqué : ce fichier vient d\'un site connu pour diffuser des virus.'); sfx('error');
    return;
  }
  const savePath = uniquePath(app.getPath('downloads'), item.getFilename() || 'fichier');
  item.setSavePath(savePath);
  const d = { name: path.basename(savePath), path: savePath, received: 0, total: item.getTotalBytes(), state: 'progressing', item };
  downloads.unshift(d);
  if (downloads.length > 15) downloads.pop();
  let last = 0;
  item.on('updated', (_ev, state) => {
    d.received = item.getReceivedBytes(); d.total = item.getTotalBytes();
    d.state = state === 'interrupted' ? 'interrupted' : 'progressing';
    if (Date.now() - last > 250) { last = Date.now(); pushDownloads(); } // limite les mises à jour
  });
  item.once('done', (_ev, state) => {
    d.state = state; d.received = item.getReceivedBytes(); d.item = null;
    pushDownloads();
    if (state === 'completed') {
      // « Marque du Web » : Windows (SmartScreen, antivirus, Office) sait que le fichier vient d'Internet
      try {
        let ref = ''; try { ref = item.getReferrer?.() || ''; } catch {}
        fs.writeFileSync(savePath + ':Zone.Identifier', `[ZoneTransfer]\r\nZoneId=3\r\n${ref && !ref.startsWith('nexa:') ? 'ReferrerUrl=' + ref + '\r\n' : ''}${/^https?:/.test(srcUrl) ? 'HostUrl=' + srcUrl + '\r\n' : ''}`);
      } catch {}
      win?.webContents.send('toast', `Téléchargé : ${d.name}`); sfx('done');
    }
  });
  pushDownloads();
}

function pushDownloads() {
  if (!win) return;
  const active = downloads.filter((d) => d.state === 'progressing');
  let progress = -1;
  if (active.length) {
    const tot = active.reduce((s, d) => s + (d.total || 0), 0);
    const rec = active.reduce((s, d) => s + d.received, 0);
    progress = tot ? rec / tot : 2;
  }
  if (progress === 2) win.setProgressBar(2, { mode: 'indeterminate' });
  else win.setProgressBar(progress);
  win.webContents.send('downloads', { active: active.length, progress, count: downloads.length });
}

function fmtSize(n) {
  if (!n) return '?';
  const u = ['o', 'Ko', 'Mo', 'Go'];
  let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}

function showDownloadsMenu(pos) {
  const t = downloads.length ? downloads.map((d) => {
    const status = d.state === 'completed' ? fmtSize(d.total || d.received)
      : d.state === 'progressing' ? `${fmtSize(d.received)} / ${fmtSize(d.total)}`
        : d.state === 'cancelled' ? 'annulé' : 'échoué';
    return {
      label: `${d.name}  —  ${status}`,
      submenu: [
        { label: 'Ouvrir', enabled: d.state === 'completed', click: () => shell.openPath(d.path) },
        { label: 'Afficher dans le dossier', enabled: d.state === 'completed', click: () => shell.showItemInFolder(d.path) },
        { label: 'Annuler', visible: d.state === 'progressing', click: () => d.item?.cancel() },
      ],
    };
  }) : [{ label: 'Aucun téléchargement pour le moment', enabled: false }];
  t.push({ type: 'separator' }, { label: 'Ouvrir le dossier Téléchargements', click: () => shell.openPath(app.getPath('downloads')) });
  Menu.buildFromTemplate(t).popup({ window: win, ...(pos ? { x: Math.round(pos.x), y: Math.round(pos.y) } : {}) });
}

// ─────────────────────────── Synchronisation de l'UI ───────────────────────────
let statePending = false;
function pushState() {
  if (statePending) return;
  statePending = true;
  setTimeout(() => {  // regroupe les mises à jour (≤ ~60/s)
    statePending = false;
    saveCtx();
    for (const W of wins) if (!W.win.isDestroyed()) sendState(W);
  }, 16);
}
function sendState(W) {
  {
    const { win, order, activeId } = W;
    const a = tabs.get(activeId);
    const nav = a?.wc?.navigationHistory;
    win.webContents.send('state', {
      windows: wins.length,
      tabs: order.map((id) => {
        const t = tabs.get(id);
        return { id, title: t.title, favicon: t.favicon, loading: t.loading, private: t.private, pinned: !!t.pinned, url: t.url, asleep: t.discarded, audible: !!t.audible, muted: !!t.wc?.isAudioMuted() };
      }),
      activeId,
      split: W.split && order.includes(W.split.a) && order.includes(W.split.b) ? { a: W.split.a, b: W.split.b, shown: inSplit(activeId, W.split) } : null,
      peekMiddle: !!settings.data.peekMiddle,
      space: spaceOf(W),
      spaces: spacesData().list,
      active: a ? {
        url: displayUrl(a),
        rawUrl: a.error ? '' : a.url,
        canBack: !!nav?.canGoBack(),
        canForward: !!nav?.canGoForward(),
        loading: a.loading,
        private: a.private,
        bookmarked: isBookmarked(a.url),
        keys: a.private || !isWeb(a.url) ? 0 : vaultCount(a.url),
        internal: isInternal(a.url),
        blocked: a.blocked,
        trackers: a.trackers || 0,
        popups: a.popups,
        zoom: a.wc ? Math.round(a.wc.getZoomFactor() * 100) : 100,
        light: wantsLight(a.url),
        scheme: siteScheme(a.url),
        canLight: !!a.wc && isWeb(a.url),
        route: isWeb(a.url) && !a.private ? siteRule(a.url) : null,
        cookies: a.cookieDoc ? 1 : 0,
        lang: isWeb(a.url) && a.lang && a.lang !== (settings.data.translate?.target || 'fr') ? a.lang : '',
        langName: a.lang ? translateMod.langName(a.lang) : '',
        tr: a.tr ? (a.tr.busy && !a.tr.count ? 'busy' : 'on') : '',
      } : null,
      adblock: !!settings.data.adblock && !!blocker,
      vpn: vpn ? vpn.state() : { mode: 'off', status: 'off' },
      voiceOff: voiceOff(),
      perf: perfOn(),
      extCount: extensions ? extensionList().length : -1,
      blockedTotal: settings.data.blockedTotal || 0,
      trackersTotal: settings.data.trackersTotal || 0,
      popupsTotal: settings.data.popupsTotal || 0,
      sounds: soundCfg(),
    });
    win.setTitle(a ? `${a.title} — Nexa` : 'Nexa');
  }
}

function suggest(text) {
  const q = String(text || '').toLowerCase();
  if (q.length < 2 || /\s/.test(q)) return null;
  const strip = (u) => u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  // raccourcis et favoris d'abord, puis le site d'historique le plus visité (historique importé compris)
  for (const u of [...settings.data.shortcuts.map((s) => s.url), ...bookmarks.data.map((b) => b.url)]) {
    const host = strip(u).split('/')[0];
    if (host.toLowerCase().startsWith(q)) return host;
  }
  const score = new Map();
  for (let i = history.data.length - 1, n = 0; i >= 0 && n < 5000; i--, n++) {
    const h = history.data[i];
    const host = strip(h.url).split('/')[0];
    if (!host.toLowerCase().startsWith(q)) continue;
    score.set(host, (score.get(host) || 0) + (h.n || 1) + (n < 300 ? 2 : 0));
  }
  let best = null, top = 0;
  for (const [host, v] of score) if (v > top || (v === top && host.length < best.length)) { best = host; top = v; }
  return best;
}

// ─────────────────────────── Wikipédia (illustrations de l'accueil) ───────────────────────────
const WIKI_HEADERS = { 'User-Agent': 'Nexa/1.0 (navigateur personnel)', 'Api-User-Agent': 'Nexa/1.0' };

function sizedThumb(page) {
  const orig = page?.originalimage;
  const th = page?.thumbnail;
  if (!th?.source) return null;
  if (orig?.source && orig.width <= 500) return orig.source;
  return th.source.replace(/\/\d+px-/, '/500px-');
}

async function wikiThumb(title) {
  const key = String(title || '');
  if (!key) return null;
  if (key in wikiCache.data.thumbs) return wikiCache.data.thumbs[key];
  try {
    const r = await net.fetch(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(key)}`, {
      headers: WIKI_HEADERS, signal: AbortSignal.timeout(7000),
    });
    if (!r.ok) throw new Error(r.status);
    const img = sizedThumb(await r.json());
    wikiCache.data.thumbs[key] = img;
    wikiCache.save();
    return img;
  } catch { return null; }
}

async function onThisDay() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const key = `${mm}-${dd}`;
  let list = wikiCache.data.otd?.key === key ? wikiCache.data.otd.items : null;
  if (!list) {
    try {
      const r = await net.fetch(`https://fr.wikipedia.org/api/rest_v1/feed/onthisday/selected/${mm}/${dd}`, {
        headers: WIKI_HEADERS, signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      list = (j.selected || []).map((ev) => {
        const p = (ev.pages || []).find((pg) => pg.thumbnail) || {};
        return { year: ev.year, text: ev.text, img: sizedThumb(p), title: p.titles?.normalized || '' };
      }).filter((e) => e.text);
      wikiCache.data.otd = { key, items: list };
      wikiCache.save();
    } catch { return []; }
  }
  return list;
}

// ─────────────────────────── IPC ───────────────────────────
function setupIpc() {
  ipcMain.on('nexa-fp', (e, host) => {
    let seed = 0;
    try { if (typeof host === 'string' && /^https?:/.test(e.senderFrame?.url || e.sender.getURL())) seed = fpSeed(host); } catch {}
    e.returnValue = seed;
  });
  ipcMain.on('ui', (e, cmd, arg) => {
    if (!senderIsUI(e)) return;
    const tab = activeTab();
    const wc = tab?.wc;
    switch (cmd) {
      case 'new-tab': return createTab(HOME_URL, { private: !!arg?.private });
      case 'close-tab': return closeTab(arg);
      case 'mute-tab': return toggleMute(tabs.get(arg));
      case 'vpn-menu': return showVpnMenu(arg);
      case 'site-menu': return showSiteMenu(arg);
      case 'ext-menu': return showExtensionsMenu(arg);
      case 'wake-audio': if (arg instanceof ArrayBuffer) onWakeAudio(arg); return;
      case 'wake-ready': return pushWake();
      case 'activate': return activateTab(arg);
      case 'navigate': return navigate(arg);
      case 'back': return wc?.navigationHistory.goBack();
      case 'forward': return wc?.navigationHistory.goForward();
      case 'reload': return wc ? wc.reload() : activateTab(activeId);
      case 'stop': return wc?.stop();
      case 'home': return navigate(HOME_URL);
      case 'bookmark': return toggleBookmark();
      case 'adblock': return setAdblock(!settings.data.adblock);
      case 'translate': { const t = activeTab(); if (t) translateAction(t, 'toggle'); return; }
    case 'vpn-warp': return setVpn('warp');
    case 'vpn-tor': return setVpn('tor');
    case 'vpn-off': return setVpn('off');
      case 'menu': return showMainMenu(arg);
      case 'downloads': return showDownloadsMenu(arg);
      case 'focus-content': return wc?.focus();
      case 'preconnect': return preconnect(arg, tab ? tabSession(tab) : mainSession);
      case 'light-toggle': return setLightForActive();
      case 'voice': return startAssistant();
      case 'notes': return openNotes(arg);
      case 'image-search': return pickImageAndSearch();
      case 'keys-menu': return showKeysMenu(arg);
      case 'space': return switchSpace(String(arg));
      case 'space-menu': return showSpaceMenu(arg);
      case 'image-search-clipboard': return searchClipboardImage();
      case 'image-search-data': { const b = toBuf(arg?.buf); if (b) searchImage(b, arg.type); return; }
      case 'address-menu': { const w = win; return addressMenuTemplate(arg || {}).then((t) => { if (!w.isDestroyed()) Menu.buildFromTemplate(t).popup({ window: w }); }); }
      case 'find':
        if (arg?.text) wc?.findInPage(arg.text, { forward: arg.forward !== false, findNext: !!arg.next });
        else wc?.stopFindInPage('clearSelection');
        return;
      case 'find-close': return closeFind();
      case 'zoom-reset': return zoom(0);
      case 'detach-tab': return detachTab(arg?.id, arg);
      case 'new-window': return createWindow();
      case 'move-tab': {
        const { id, to } = arg || {};
        const from = order.indexOf(id);
        if (from < 0 || to < 0 || to >= order.length) return;
        order.splice(from, 1); order.splice(to, 0, id); sortPinned(); pushState();
        return;
      }
      case 'split-ratio': if (split) { split.ratio = Math.max(0.12, Math.min(0.88, Number(arg) || 0.5)); layout(); } return;
      case 'split-swap': return swapSplit();
      case 'split-exit': return unsplit(tabs.has(arg) ? arg : activeId);
      case 'split-focus': return split && inSplit(arg) && arg !== activeId ? focusPane(arg, true) : undefined;
      case 'split-open': return splitInternal(arg === 'planning' ? 'planning' : 'notes');
      case 'split-tab': splitPreview = null; return tabs.has(arg?.id) ? splitWith(arg.id, tabs.has(arg.left) && arg.left !== arg.id ? arg.left : splitPartner(arg.id)) : layout();
      case 'split-preview': {
        const left = arg && tabs.has(arg.id) ? (tabs.has(arg.left) && arg.left !== arg.id ? arg.left : splitPartner(arg.id)) : null;
        splitPreview = left != null ? { W: cur, left } : null;
        if (left != null && !tabs.get(left).wc) mountTab(tabs.get(left));
        return layout();
      }
      case 'split-menu': return showSplitMenu();
      case 'tab-menu': {
        const t = tabs.get(arg?.id);
        if (!t) return;
        Menu.buildFromTemplate([
          { label: t.wc ? 'Actualiser' : 'Réveiller', click: () => (t.wc ? t.wc.reload() : activateTab(t.id)) },
          { label: 'Dupliquer', click: () => createTab(t.url, { private: t.private, afterActive: true }) },
          inSplit(t.id) ? { label: "Quitter l'écran scindé", click: () => unsplit(t.id) }
            : { label: t.id === activeId ? 'Écran scindé avec un autre onglet' : "Ouvrir en écran scindé avec l'onglet actif", enabled: order.length > 1 || t.id === activeId,
              click: () => (t.id === activeId ? splitWith(splitPartner(t.id), t.id, { focus: 'left' }) : splitWith(t.id, activeId)) },
          { label: t.pinned ? "Détacher l'onglet" : "Épingler l'onglet", click: () => togglePin(t) },
          ...(t.private || isInternal(t.url) || spacesData().list.length < 2 ? [] : [{
            label: 'Ouvrir dans un autre espace',
            submenu: spacesData().list.filter((x) => x.id !== spaceOf(cur)).map((x) => ({ label: x.name, click: () => openInSpace(t.url, x.id) })),
          }]),
          { label: 'Déplacer dans une nouvelle fenêtre', enabled: order.length > 1, click: () => { const b = win.getBounds(); detachTab(t.id, { x: b.x + 90, y: b.y + 60, dx: 0 }); } },
          { label: 'Mettre en veille', enabled: !!t.wc && !isShown(t), click: () => discardTab(t) },
          { label: t.wc?.isAudioMuted() ? 'Réactiver le son' : 'Couper le son', enabled: !!t.wc, click: () => toggleMute(t) },
          { type: 'separator' },
          { label: 'Fermer', click: () => closeTab(t.id) },
          { label: 'Fermer les autres onglets', click: () => { for (const id of [...order]) if (id !== t.id && !tabs.get(id)?.pinned) closeTab(id); } },
        ]).popup({ window: win });
      }
    }
  });
  ipcMain.handle('ui:suggest', (e, text) => {
    if (!senderIsUI(e)) return null;
    const host = suggest(text);
    if (host) preconnect('https://' + host);
    return host;
  });

  // Pages internes (nexa://)
  ipcMain.handle('nexa', async (e, cmd, arg) => {
    if (!senderIsInternal(e)) return null;
    const isPrivate = e.sender.session === privateSession;
    switch (cmd) {
      case 'home': return {
        private: isPrivate,
        name: settings.data.name || '',
        shortcuts: settings.data.shortcuts,
        bookmarks: isPrivate ? [] : bookmarks.data.slice(0, 6),
        blockedTotal: settings.data.blockedTotal || 0,
        trackersTotal: settings.data.trackersTotal || 0,
        popupsTotal: settings.data.popupsTotal || 0,
        cookiesTotal: settings.data.cookiesTotal || 0,
        cookieReject: settings.data.cookieReject !== false,
        adblock: !!settings.data.adblock,
        hideFacts: !!settings.data.hideFacts,
        hideOtd: !!settings.data.hideOtd,
      };
      case 'wallpaper-get': return { ...DEFAULT_WALL, ...(settings.data.wallpaper || {}), file: undefined, hasFile: !!settings.data.wallpaper?.file, sandFx: settings.data.sandFx || { on: false } };
      case 'sandfx-set': {
        if (!arg || typeof arg !== 'object') return false;
        settings.data.sandFx = { ...(settings.data.sandFx || {}), ...JSON.parse(JSON.stringify(arg)) };
        settings.save();
        return true;
      }
      case 'wallpaper-set': {
        const w = { ...DEFAULT_WALL, ...(settings.data.wallpaper || {}) };
        for (const k of ['kind', 'dim', 'blur', 'mono', 'motion']) if (arg && k in arg) w[k] = arg[k];
        if (w.kind === 'sand') w.kind = 'none';
        settings.data.wallpaper = w; settings.save();
        return true;
      }
      case 'spaces-get': return spacesPublic();
      case 'spaces-set': return spacesSet(arg);
      case 'space-add': return spaceAdd(arg);
      case 'space-delete': return spaceDelete(String(arg));
      case 'space-clear': return spaceClear(String(arg));
      case 'space-switch': return switchSpace(String(arg));
      case 'import-detect': return isPrivate ? [] : importer.detect({ days: 90 });
      case 'import-preview': {   // sites les plus visités et extensions, pour l'écran de choix
        if (isPrivate || !arg?.source) return null;
        const r = await importer.read(arg.source, arg.dir, { shortcuts: true, extensions: true }, { days: 90 });
        const installed = new Set(extensionList().map((x) => x.id));
        return { shortcuts: r.shortcuts || [], extensions: (r.extensions || []).map((x) => ({ ...x, installed: installed.has(x.id) })), errors: r.errors };
      }
      case 'import-run': return isPrivate ? null : importRun(arg);
      case 'import-file': return isPrivate ? null : importFile(arg);
      case 'import-ext': {   // réinstalle une extension depuis le Chrome Web Store (cochée dans l'assistant)
        if (isPrivate || !/^[a-p]{32}$/.test(String(arg))) return { ok: false };
        try { const x = await require('electron-chrome-web-store').installExtension(String(arg), { session: mainSession }); pushState(); return { ok: true, name: x?.name }; }
        catch (err) { return { ok: false, error: err.message }; }
      }
      case 'shortcuts-undo': if (settings.data.shortcutsBeforeImport) { settings.data.shortcuts = settings.data.shortcutsBeforeImport; delete settings.data.shortcutsBeforeImport; settings.save(); } return true;
      case 'pw-list': {
        if (isPrivate) return { usable: false, items: [] };
        return { usable: await vaultUsable(), items: (await vaultRead()).map((x, i) => ({ i, origin: x.origin, host: bareHost(x.origin), username: x.username, time: x.time })) };
      }
      case 'pw-reveal': { const x = (await vaultRead())[Number(arg)]; return isPrivate || !x ? null : x.password; }
      case 'pw-copy': { const x = (await vaultRead())[Number(arg?.i)]; if (isPrivate || !x) return false; await clipboard.writeText(arg.field === 'user' ? x.username : x.password); return true; }
      case 'pw-delete': { if (isPrivate) return false; const l = await vaultRead(); const i = Number(arg); if (!l[i]) return false; l.splice(i, 1); await vaultWrite(l); pushState(); return true; }
      case 'pw-delete-all': {
        if (isPrivate) return false;
        const { response } = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Tout supprimer', 'Annuler'], defaultId: 1, cancelId: 1, message: 'Supprimer tous les mots de passe enregistrés dans Nexa ?', detail: 'Cette action est définitive.' });
        if (response !== 0) return false;
        try { fs.rmSync(VAULT_FILE(), { force: true }); } catch {}
        vaultIdx = new Map(); pushState(); return true;
      }
      case 'image-search': { const t = wcToTab.get(e.sender.id); return pickImageAndSearch({ tab: t && isHome(t.url) ? t : null, private: isPrivate }); }
      case 'image-search-data': { const t = wcToTab.get(e.sender.id); const b = toBuf(arg?.buf); return b ? searchImage(b, arg.type, { tab: t && isHome(t.url) ? t : null, private: isPrivate }) : false; }
      case 'wallpaper-pick': {
        const r = await dialog.showOpenDialog(win, { title: "Choisir un fond d'écran", properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'] }] });
        if (r.canceled || !r.filePaths[0]) return false;
        const src = r.filePaths[0];
        const dest = path.join(app.getPath('userData'), 'wallpaper' + path.extname(src).toLowerCase());
        try {
          for (const f of fs.readdirSync(app.getPath('userData'))) if (/^wallpaper\./.test(f)) fs.rmSync(path.join(app.getPath('userData'), f), { force: true });
          fs.copyFileSync(src, dest);
        } catch { return false; }
        settings.data.wallpaper = { ...DEFAULT_WALL, ...(settings.data.wallpaper || {}), kind: 'custom', file: dest };
        settings.save();
        return true;
      }
      case 'photo-of-day': return photoOfDay();
      case 'weather-now': return weatherNow();
      case 'set-city': {
        const r = await weatherNow(String(arg || '').trim(), true);
        return r;
      }
      case 'sounds': return soundCfg();
      case 'prefs-get': return isPrivate ? null : prefsGet();
      case 'translate-get': return isPrivate ? null : translateCfg();
      case 'translate-set': return isPrivate ? null : translateSet(arg);
      case 'translate-clear': return isPrivate ? null : { cleared: translator?.clear() || 0, ...translateCfg() };
      case 'default-browser-get': return isPrivate ? null : { isDefault: await defBrowser.isDefault(), os: process.platform, packaged: app.isPackaged };
      case 'default-browser-set': return isPrivate ? null : defBrowser.makeDefault(settings);
      // Proposer (une fois par lancement, au plus) de faire de Nexa le navigateur par défaut
      case 'default-ask': {
        const a = settings.data.defaultAsk || {};
        if (isPrivate || defaultAskShown || a.never || Date.now() < (a.snoozeUntil || 0)) return null;
        if (!app.isPackaged && !process.env.NEXA_SMOKE) return null;
        if (await defBrowser.isDefault()) return null;
        defaultAskShown = true;
        return { os: process.platform };
      }
      case 'default-ask-later': {
        const a = settings.data.defaultAsk || {};
        a.later = (a.later || 0) + 1;
        a.snoozeUntil = Date.now() + 7 * 864e5;   // on redemande dans une semaine…
        if (arg === 'never' || a.later >= 3) a.never = true;   // …trois fois au plus
        settings.data.defaultAsk = a; settings.save();
        return true;
      }
      case 'default-browser-is': return isPrivate ? null : defBrowser.isDefault();
      case 'prefs-set': return isPrivate ? null : prefsSet(arg);
      case 'storage-info': return isPrivate ? null : storageInfo();
      case 'shield-info': return { lists: shield.listCount, trackersTotal: settings.data.trackersTotal || 0, blockedTotal: settings.data.blockedTotal || 0 };
      case 'memory-info': return { usedMB: await refreshMemory(), totalMB: Math.round(os.totalmem() / 1048576), tabs: order.length, asleep: [...tabs.values()].filter((t) => !t.wc).length };
      case 'memory-free': return freeMemory();
      case 'voice-off': return setVoiceOff(!!arg);
      case 'perf-set': return isPrivate ? null : setPerf(!!arg);
      case 'perf-state': return perfInfo();
      case 'relaunch': if (!isPrivate && !process.env.NEXA_SMOKE) setTimeout(relaunchNexa, 200); return true;
      case 'voice-state': return { off: voiceOff(), wake: wakeWanted() };
      case 'danger-allow': {
        // « Continuer quand même » depuis la page d'alerte : seulement pour cet onglet, pendant la session
        try { const u = new URL(String(arg)); if (!/^https?:$/.test(u.protocol)) return false; shield.dangerOk.add(u.hostname.toLowerCase()); e.sender.loadURL(u.toString()); return true; } catch { return false; }
      }
      case 'storage-clean': return isPrivate ? null : storageClean();
      case 'history': return isPrivate ? [] : history.data.slice(-3000).reverse();
      case 'bookmarks': return bookmarks.data;
      case 'wiki-thumb': return wikiThumb(arg);
      case 'onthisday': return onThisDay();
      case 'news': return fetchNews();
      case 'notes-load': return notes.data;
      case 'notes-summary': {
        const k = dayKey(new Date());
        return { pages: Object.keys(notes.data.pages).length, today: !!notes.data.days[k], school: !!notes.data.prefs.school, abSwap: !!notes.data.prefs.abSwap };
      }
      case 'notes-save': {
        const { kind, id, value } = arg || {};
        const bucket = kind === 'page' ? notes.data.pages : notes.data.days;
        if (!id || typeof id !== 'string') return false;
        if (value == null) delete bucket[id]; else bucket[id] = value;
        notes.save();
        return true;
      }
      case 'notes-prefs': Object.assign(notes.data.prefs, arg || {}); notes.save(); return true;
      case 'timetable-get': return isPrivate ? EMPTY_TT() : loadTimetable();
      case 'timetable-set': return isPrivate ? null : saveTimetable(arg);
      case 'preconnect': return preconnect(arg, e.sender.session);
      case 'add-shortcut': {
        const url = toUrl(arg?.url);
        if (!url || url.startsWith(SEARCH_URL)) return false;
        let title = String(arg?.title || '').trim();
        if (!title) { try { title = new URL(url).hostname.replace(/^www\./, ''); } catch { title = url; } }
        settings.data.shortcuts.push({ title: title.slice(0, 30), url });
        settings.save(); return true;
      }
      case 'remove-shortcut': settings.data.shortcuts.splice(Number(arg), 1); settings.save(); return true;
      case 'remove-bookmark': bookmarks.data = bookmarks.data.filter((b) => b.url !== arg); bookmarks.save(); pushState(); return true;
      case 'remove-history': history.data = history.data.filter((h) => !(h.url === arg?.url && h.time === arg?.time)); history.save(); return true;
      case 'clear-history': history.data.length = 0; history.save(); return true;
    }
    return null;
  });
}

// ─────────────────────────── Fenêtre ───────────────────────────
// Tests (NEXA_SMOKE) : les fenêtres s'ouvrent sur un écran secondaire, sans prendre le focus,
// pour ne pas déranger l'utilisateur (NEXA_SMOKE_DISPLAY=<n> choisit l'écran, 1 = principal)
function smokeBounds() {
  const all = screen.getAllDisplays();
  const prim = screen.getPrimaryDisplay();
  const n = Number(process.env.NEXA_SMOKE_DISPLAY || 0);
  const d = n ? (n === 1 ? prim : all.filter((x) => x.id !== prim.id)[n - 2]) : all.find((x) => x.id !== prim.id);
  if (!d) return null;
  const a = d.workArea;
  const width = Math.min(1360, a.width - 40), height = Math.min(860, a.height - 40);
  return { x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2), width, height };
}

function createWindow(opts = {}) {
  const first = !wins.length;
  const b = opts.bounds || (process.env.NEXA_SMOKE && first && smokeBounds()) || settings.data.bounds || {};
  // taille adaptée à l'écran (portables 13–15", petits écrans, mise à l'échelle Windows 125–175 %)
  const area = screen.getDisplayMatching({ x: b.x ?? 0, y: b.y ?? 0, width: b.width || 1, height: b.height || 1 }).workArea;
  const width = Math.min(b.width || Math.round(Math.min(1360, area.width * 0.9)), area.width);
  const height = Math.min(b.height || Math.round(Math.min(860, area.height * 0.9)), area.height);
  const onScreen = b.x != null && b.y != null && b.x < area.x + area.width - 80 && b.x + width > area.x + 80 && b.y >= area.y - 8 && b.y < area.y + area.height - 60;
  const bw = new BrowserWindow({
    width, height, ...(onScreen ? { x: b.x, y: b.y } : {}),
    minWidth: 480, minHeight: 360,
    backgroundColor: BG, icon: windowIcon(), title: 'Nexa', show: false,
    // macOS : feux tricolores natifs dans la barre d'onglets ; Windows/Linux : boutons dessinés par le système
    ...(plat.MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 15 } }
      : { titleBarStyle: 'hidden', titleBarOverlay: { color: BG, symbolColor: theme().sym, height: STRIP_H } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
    },
  });
  if (process.platform === 'win32' && app.isPackaged) {
    // Une épingle créée depuis la fenêtre relance bien Nexa.exe, avec son nom et son logo
    bw.setAppDetails({
      appId: APP_ID, appIconPath: process.execPath, appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Nexa',
    });
  }
  const want = opts.space || opts.adopt?.space || (first ? spacesData().last : spaceOf(cur));
  const W = { win: bw, order: [], activeId: null, findOpen: false, htmlFullscreen: false, split: null, space: spaceGet(want) ? want : 'perso', parked: new Map() };
  // tests : la fenêtre ne peut pas prendre le focus (sinon un chargement de page la ferait passer devant)
  if (process.env.NEXA_SMOKE && !process.env.NEXA_SMOKE_FOCUS) bw.setFocusable(false);
  if (process.env.NEXA_SMOKE) console.log('WIN created', wins.length + 1);
  wins.push(W);
  useCtx(W);
  if (first && settings.data.maximized && !process.env.NEXA_SMOKE) bw.maximize();
  bw.loadFile(path.join(__dirname, 'ui', 'index.html'));
  if (first) {
    showIntro();
    // avec l'introduction, la fenêtre s'affiche quand l'animation est prête (pas de flash)
    bw.once('ready-to-show', () => Promise.race([introReady || Promise.resolve(), new Promise((r) => setTimeout(r, 900))]).then(() => { if (!bw.isDestroyed()) { if (process.env.NEXA_SMOKE) bw.showInactive(); else bw.show(); } announceUpdate(); }));
  } else {
    bw.once('ready-to-show', () => { if (bw.isDestroyed()) return; if (process.env.NEXA_SMOKE) bw.showInactive(); else { bw.show(); bw.focus(); } });
  }

  bw.on('focus', () => useCtx(W));
  bw.webContents.on('before-input-event', (e, input) => {
    useCtx(W);
    const ctrl = input.control || input.meta;
    const k = input.key.length === 1 ? input.key.toLowerCase() : input.key;
    const passthrough = ctrl && ['a', 'c', 'v', 'x', 'z', 'y'].includes(k);
    if (!passthrough && handleShortcut(input, activeTab())) e.preventDefault();
  });
  bw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // clic droit dans les autres champs de la barre (recherche dans la page…)
  bw.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    useCtx(W);
    Menu.buildFromTemplate([
      { label: 'Couper', role: 'cut', enabled: p.editFlags.canCut },
      { label: 'Copier', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Coller', role: 'paste', enabled: p.editFlags.canPaste },
      { label: 'Tout sélectionner', role: 'selectAll' },
    ]).popup({ window: bw });
  });
  bw.webContents.on('will-navigate', (e) => e.preventDefault());

  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen']) bw.on(ev, () => setImmediate(() => { if (!bw.isDestroyed()) inCtx(W, layout); }));
  bw.on('leave-full-screen', () => inCtx(W, () => {
    if (htmlFullscreen) {
      htmlFullscreen = false;
      activeTab()?.wc?.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
    }
    layout();
  }));
  // Fenêtre réduite longtemps → on met en veille les onglets d'arrière-plan
  let minimizeTimer = null;
  bw.on('minimize', () => { minimizeTimer = setTimeout(() => discardIdleTabs(true), 5 * 60 * 1000); });
  bw.on('restore', () => clearTimeout(minimizeTimer));

  // onglet détaché d'une autre fenêtre : il arrive tel quel (page, historique, son…)
  if (opts.adopt) adoptTab(opts.adopt, W);
  else if (!first) createTab(opts.url || HOME_URL, { silent: true });

  bw.webContents.once('did-finish-load', async () => {
    if (!first) { pushState(); pushDownloads(); return; }
    // Laisse le bloqueur se charger (depuis le cache : quelques ms) avant d'ouvrir les pages
    await Promise.race([blockerReady, new Promise((r) => setTimeout(r, 1500))]);
    inCtx(W, () => {
      const startUrls = [...defBrowser.targetsFromArgv(process.argv.slice(app.isPackaged ? 1 : 2)), ...pendingOpen.splice(0)];
      // Restauration paresseuse des onglets de l'espace actif : seul l'onglet actif est réellement chargé
      restoreSpaceTabs(W.space);
      startUrls.forEach((u) => createTab(u, { silent: true }));
      if (!order.length) createTab(HOME_URL, { silent: true });
      if (freshProfile) maybeOfferImport();
      else if (activeId == null) activateTab(order[order.length - 1]);
    });
    pushDownloads();
    // inscrit Nexa dans la liste des navigateurs du système (version installée, une fois par emplacement)
    setTimeout(() => defBrowser.register(settings).catch(() => {}), 8000);
  });

  bw.on('close', () => {
    saveCtx();
    const last = wins.filter((x) => !x.win.isDestroyed()).length <= 1;
    if (last) {
      settings.data.maximized = bw.isMaximized();
      if (!bw.isMaximized() && !bw.isFullScreen()) settings.data.bounds = bw.getBounds();
      saveWindowSpaces(W);
      spacesData().last = spaceOf(W);
      settings.flush(); history.flush(); bookmarks.flush(); wikiCache.flush(); notes.flush();
      voiceStop(true);
      stopPiper();
      ai.stopAll();
      return;
    }
    // une fenêtre parmi d'autres : on ferme seulement ses onglets (ceux des espaces rangés compris)
    saveWindowSpaces(W);
    settings.save();
    if (cur === W) { if (paletteOpen) closePalette(); if (assistantView) hideAssistant(); }
    for (const p of W.parked.values()) for (const id of p.order) { const t = tabs.get(id); if (t) dropTab(t); }
    W.parked.clear();
    for (const id of [...W.order]) {
      const t = tabs.get(id); if (!t) continue;
      if (!t.private && t.url) closedTabs.push(t.url);
      tabs.delete(id);
      if (t.wc) { extForget(t.wc); wcToTab.delete(t.wc.id); try { bw.contentView.removeChildView(t.view); } catch {} t.wc.close(); }
    }
    W.order.length = 0;
    while (closedTabs.length > 25) closedTabs.shift();
  });
  bw.on('closed', () => { if (process.env.NEXA_SMOKE) console.log('WIN closed');
    const i = wins.indexOf(W); if (i >= 0) wins.splice(i, 1);
    if (cur === W) {
      cur = null; win = null;
      const next = wins.find((x) => !x.win.isDestroyed());
      if (next) useCtx(next, { overlays: false });
    }
    pushState();
  });
  return W;
}

// Place un onglet existant dans la fenêtre W (déplacement entre fenêtres)
function adoptTab(tab, W) {
  inCtx(W, () => {
    tab.W = W;
    order.push(tab.id);
    sortPinned();
    if (tab.view) {
      win.contentView.addChildView(tab.view);
      try { if (extOk(tab)) { extForget(tab.wc); extensions?.addTab(tab.wc, win); } } catch {}
    }
    activateTab(tab.id);
  });
}

// Onglet rejoignant une autre fenêtre (contexte = sa fenêtre d'origine). Si cette fenêtre est
// dans un autre espace, elle passe dans celui de l'onglet (ses cookies ne peuvent pas changer).
function joinWindow(tab, target) {
  const src = win, id = tab.id;
  if (findOpen && activeId === id) closeFind();
  const i = order.indexOf(id);
  order.splice(i, 1);
  if (tab.view) try { src.contentView.removeChildView(tab.view); } catch {}
  if (!order.length) setImmediate(() => { if (!src.isDestroyed()) src.close(); });
  else if (activeId === id) activateTab(order[Math.min(i, order.length - 1)]); else pushState();
  if (spaceOf(target) !== (tab.space || 'perso')) switchSpace(tab.space || 'perso', { W: target, quiet: true, empty: true });
  adoptTab(tab, target);
  useCtx(target); if (!process.env.NEXA_SMOKE) target.win.focus(); sfx('tick');
}

// Onglet glissé hors de la barre : il part dans sa propre fenêtre, là où on l'a lâché
function detachTab(id, pos = {}) {
  const tab = tabs.get(id);
  if (!tab || tab.W !== cur) return;
  const src = win;
  const x = Math.round(Number(pos.x) || 0), y = Math.round(Number(pos.y) || 0);
  const area = screen.getDisplayNearestPoint({ x, y }).workArea;
  const nb = src.isMaximized() || src.isFullScreen() ? (settings.data.bounds || src.getNormalBounds()) : src.getBounds();
  const width = Math.min(nb.width || 1200, area.width), height = Math.min(nb.height || 800, area.height);
  // l'onglet reste sous le curseur : coin de la fenêtre = curseur − (position dans l'onglet + marge gauche)
  const nx = Math.max(area.x, Math.min(area.x + area.width - width, x - Math.round(Number(pos.dx) || 60) - 52));
  const ny = Math.max(area.y, Math.min(area.y + area.height - height, y - 20));
  const target = wins.find((W) => W !== cur && !W.win.isDestroyed() && !W.win.isMinimized() && (() => {
    const c = W.win.getContentBounds();
    return x >= c.x && x <= c.x + c.width && y >= c.y - 8 && y <= c.y + STRIP_H + TOOLBAR_H;
  })());
  if (order.length === 1 && !target) {   // seul onglet : on déplace simplement la fenêtre
    if (src.isMaximized()) src.unmaximize();
    src.setBounds({ x: nx, y: ny, width, height });
    return;
  }
  if (inSplit(id)) { split = null; layout(); }
  if (target) return joinWindow(tab, target);   // lâché sur la barre d'une autre fenêtre Nexa : il la rejoint
  if (findOpen && activeId === id) closeFind();
  const i = order.indexOf(id);
  order.splice(i, 1);
  if (tab.view) try { src.contentView.removeChildView(tab.view); } catch {}
  if (activeId === id) activateTab(order[Math.min(i, order.length - 1)]);
  else pushState();
  const otherScreen = screen.getDisplayMatching(src.getBounds()).id !== screen.getDisplayNearestPoint({ x, y }).id;
  const W = createWindow({ adopt: tab, bounds: { x: nx, y: ny, width, height } });
  // déposé sur un autre écran alors que la fenêtre d'origine était agrandie → on l'agrandit aussi
  if (otherScreen && src.isMaximized()) W.win.maximize();
  sfx('open');
}

// ─────────────────────────── Notes ───────────────────────────
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function openNotes(view = 'notes') {
  const url = NOTES_URL + (view === 'planning' ? '?view=planning' : '');
  const existing = [...tabs.values()].find((t) => (t.url || '').startsWith(NOTES_URL) && !t.private);
  if (existing) {
    activateTab(existing.id);
    if (view === 'planning') existing.wc?.executeJavaScript('window.nexaShowPlanning && window.nexaShowPlanning()').catch(() => {});
    return existing;
  }
  const cur = activeTab();
  if (cur && isHome(cur.url) && !cur.private) { navigate(url, cur); return cur; }
  return createTab(url);
}

function addDayNote(text) { appendDayHtml(`<p>• ${escHtml(text)}</p>`); }
function addPageNote({ title, url, points }) {
  const d = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  let short = url;
  try { const u = new URL(url); short = u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''); } catch {}
  if (short.length > 70) short = short.slice(0, 69) + '…';
  appendDayHtml(`<p><b>🔖 ${escHtml(title)}</b> <span style="color:#8e8e93">· ${hm}</span><br><a href="${escHtml(url)}">${escHtml(short)}</a></p>`
    + (points.length ? `<ul>${points.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ul>` : ''));
}
function appendDayHtml(html) {
  const k = dayKey(new Date());
  const day = notes.data.days[k] || { html: '', strokes: [], paper: 'lines' };
  day.html = (day.html || '') + html;
  day.updated = Date.now();
  notes.data.days[k] = day;
  notes.save();
  for (const t of tabs.values()) {
    if (t.wc && (t.url || '').startsWith(NOTES_URL)) t.wc.executeJavaScript('window.nexaNotesChanged && window.nexaNotesChanged()').catch(() => {});
  }
}

// L'emploi du temps est propre à chaque utilisateur (vierge à l'installation, réglé dans Planning)
let timetableCache = null, freshProfile = false;
const EMPTY_TT = () => ({ weeks: {}, subjects: {}, courses: [] });
const ttFile = () => path.join(app.getPath('userData'), 'timetable.json');
function saveTimetable(tt) {
  const clean = { weeks: {}, subjects: {}, courses: [] };
  if (tt?.weeks?.ref && /^\d{4}-\d{2}-\d{2}$/.test(tt.weeks.ref)) clean.weeks = { ref: tt.weeks.ref, refWeek: tt.weeks.refWeek === 'B' ? 'B' : 'A' };
  for (const [k, s] of Object.entries(tt?.subjects || {}).slice(0, 80)) {
    if (!/^[\w-]{1,24}$/.test(k)) continue;
    const str = (v, n) => String(v || '').slice(0, n);
    clean.subjects[k] = { name: str(s.name, 60), short: str(s.short || s.name, 30), abbr: str(s.abbr || s.short || s.name, 12), bg: /^#[0-9a-f]{6}$/i.test(s.bg) ? s.bg : '#3a3a40', fg: /^#[0-9a-f]{6}$/i.test(s.fg) ? s.fg : '#ececee' };
  }
  const tm = (v) => /^\d{2}:\d{2}$/.test(v);
  for (const c of (tt?.courses || []).slice(0, 400)) {
    if (!(c.day >= 0 && c.day <= 6) || !tm(c.start) || !tm(c.end) || !clean.subjects[c.subject]) continue;
    const o = { day: c.day, start: c.start, end: c.end, subject: c.subject };
    if (c.room) o.room = String(c.room).slice(0, 30);
    if (c.teacher) o.teacher = String(c.teacher).slice(0, 40);
    if (c.week === 'A' || c.week === 'B') o.week = c.week;
    if (c.date && /^\d{4}-\d{2}-\d{2}$/.test(c.date)) o.date = c.date;
    clean.courses.push(o);
  }
  fs.writeFileSync(ttFile(), JSON.stringify(clean, null, 1));
  timetableCache = clean;
  return clean;
}
function loadTimetable() {
  if (!timetableCache) {
    try { timetableCache = JSON.parse(fs.readFileSync(ttFile(), 'utf8')); } catch { timetableCache = null; }
    if (!timetableCache) {
      // sur le PC où Nexa a été conçu, on reprend l'emploi du temps existant (gardé hors de l'application)
      let mine = null;
      try { const dir = (global.nexaBoot?.info || JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'))).projectDir; mine = dir && JSON.parse(fs.readFileSync(path.join(dir, 'private', 'timetable.json'), 'utf8')); } catch {}
      if (!mine) try { mine = JSON.parse(fs.readFileSync(path.join(__dirname, 'private', 'timetable.json'), 'utf8')); } catch {}
      // décidé une fois pour toutes au premier lancement : vierge sauf sur ce PC (emploi du temps déjà utilisé)
      timetableCache = saveTimetable(mine && !freshProfile ? mine : EMPTY_TT());
    }
  }
  return timetableCache;
}

// ─────────────────────────── Actualités (accueil) ───────────────────────────
let newsCache = { time: 0, items: [] };
function parseRss(xml) {
  const dec = (v) => (v || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").trim();
  const out = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const it = m[0];
    const get = (tag) => { const x = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(it); return x ? dec(x[1]) : ''; };
    const img = (/<media:content[^>]*url="([^"]+)"/.exec(it) || /<media:thumbnail[^>]*url="([^"]+)"/.exec(it)
      || /<enclosure[^>]*url="([^"]+)"[^>]*type="image/.exec(it) || [])[1] || null;
    const title = get('title');
    if (!title) continue;
    out.push({ title, desc: get('description').slice(0, 280), link: get('link'), img, date: get('pubDate') });
    if (out.length >= 15) break;
  }
  return out;
}
async function fetchNews() {
  if (newsCache.items.length && Date.now() - newsCache.time < 20 * 60 * 1000) return newsCache.items;
  for (const url of ['https://www.lemonde.fr/rss/une.xml', 'https://www.france24.com/fr/rss']) {
    try {
      const r = await net.fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!r.ok) continue;
      const items = parseRss(await r.text()).filter((i) => /^https?:/.test(i.link));
      if (items.length) { newsCache = { time: Date.now(), items }; return items; }
    } catch {}
  }
  return newsCache.items;
}

// ─────────────────────────── Assistant vocal ───────────────────────────
// La reconnaissance tourne dans un petit processus PowerShell (moteurs vocaux de Windows),
// lancé à la demande et arrêté après 3 min d'inactivité. La voix de réponse est celle de Windows.
let assistantView = null;
let assistantH = 96;
let assistantHideTimer = null;
let voiceProc = null;
let voiceBuf = '';
let voiceIdleTimer = null;
let voiceListening = false;
let voiceHint = false;

function layoutAssistant() {
  if (!assistantView || !win) return;
  const [w, h] = win.getContentSize();
  const W = Math.min(ASSISTANT_W, w - 40);
  assistantView.setBounds({ x: Math.round((w - W) / 2), y: Math.max(STRIP_H + TOOLBAR_H, h - assistantH - 28), width: W, height: assistantH });
}

function assistantSend(state) {
  if (!assistantView) return;
  const wc = assistantView.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send('assistant-state', state));
  else wc.send('assistant-state', state);
}

function assistantAudio(msg) {
  if (!assistantView) return;
  const wc = assistantView.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send('assistant-audio', msg));
  else wc.send('assistant-audio', msg);
}

// ─────────────────────────── Voix de Nexa (Piper, neuronale et locale) ───────────────────────────
// Le moteur tourne dans un petit processus lancé à la demande, arrêté après 3 min sans parler.
// Le son est envoyé en continu à la bulle (lecture dès la première phrase prête).
const PIPER_DIR = app.isPackaged ? path.join(process.resourcesPath, 'piper') : path.join(__dirname, plat.VENDOR, 'piper');
const PIPER_VOICE = 'fr_FR-siwis-medium.onnx';
const PIPER_RATE = 22050;
let piper = null;
let piperJobs = [];          // [0] = phrase en cours de synthèse
let piperIdleTimer = null;
let ttsGen = 0;
let lastReplyAsks = false;

const piperAvailable = () => fs.existsSync(path.join(PIPER_DIR, plat.bin('piper'))) && fs.existsSync(path.join(PIPER_DIR, PIPER_VOICE));

function ensurePiper() {
  clearTimeout(piperIdleTimer);
  piperIdleTimer = setTimeout(stopPiper, 3 * 60 * 1000);
  if (piper) return piper;
  const proc = spawn(path.join(PIPER_DIR, plat.bin('piper')), [
    '-m', path.join(PIPER_DIR, PIPER_VOICE), '--json-input', '--output_raw',
    '--sentence_silence', '0.22', '--length_scale', '0.97', '--noise_scale', '0.6', '--noise_w', '0.75',
  ], { cwd: PIPER_DIR, windowsHide: true, env: plat.libEnv(PIPER_DIR) });
  piper = proc;
  let err = '';
  proc.stdout.on('data', (chunk) => { const job = piperJobs[0]; if (job && !job.cancelled) job.onChunk(chunk); });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => {
    err += d;
    let i;
    while ((i = err.indexOf('\n')) >= 0) {
      const line = err.slice(0, i); err = err.slice(i + 1);
      if (line.includes('Real-time factor')) setTimeout(() => { const job = piperJobs.shift(); job?.onEnd(false); piperNext(); }, 40);
    }
  });
  proc.on('error', () => {});
  proc.on('exit', () => {
    if (piper === proc) piper = null;
    const jobs = piperJobs; piperJobs = [];
    jobs.forEach((j) => j.onEnd(true));
  });
  return proc;
}
function stopPiper() { clearTimeout(piperIdleTimer); if (piper) { try { piper.kill(); } catch {} piper = null; } }
function piperNext() {
  const job = piperJobs[0];
  if (!job || job.sent) return;
  job.sent = true;
  try { ensurePiper().stdin.write(JSON.stringify({ text: job.text }) + '\n'); } catch { piperJobs.shift(); job.onEnd(true); }
}

// Texte → phrase agréable à prononcer
function speechText(t) {
  return String(t || '')
    .replace(/[«»"“”]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\b(\d{1,2}) h (\d{2})\b/g, (_, h, m) => `${h} heure${h === '1' ? '' : 's'} ${m}`)
    .replace(/\b(\d{1,2}) h\b/g, (_, h) => `${h} heure${h === '1' ? '' : 's'}`)
    .replace(/(\d+(?:[.,]\d+)?)\s?°C?/g, '$1 degrés')
    .replace(/(\d+)\s?km\/h/g, '$1 kilomètres heure')
    .replace(/(\d+)\s?%/g, '$1 pour cent')
    .replace(/&/g, ' et ')
    .replace(/\bSc\. /g, 'Sciences ')
    .replace(/\bAccomp\. perso\b/g, 'accompagnement personnalisé')
    .replace(/\b([A-Z])(\d{3})\b/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function ttsStop() {
  ttsGen++;
  for (const j of piperJobs) j.cancelled = true;
  piperJobs = piperJobs.filter((j) => j.sent);   // celles déjà lancées doivent se vider
  assistantAudio({ type: 'stop' });
}

function ttsSpeak(text) { piperSpeak(text, ++ttsGen); }
function piperSpeak(text, gen) {
  for (const j of piperJobs) j.cancelled = true;
  piperJobs = piperJobs.filter((j) => j.sent);
  const clean = speechText(text);
  if (!clean) { assistantSend({ speak: '' }); return; }
  if (!piperAvailable()) { assistantSend({ speak: text }); return; }   // voix Windows en secours
  assistantAudio({ type: 'start', gen, rate: PIPER_RATE, text });
  piperJobs.push({
    text: clean,
    bytes: 0,
    t0: Date.now(),
    onChunk(c) { this.bytes += c.length; if (!this.first) this.first = Date.now() - this.t0; if (gen === ttsGen) assistantAudio({ type: 'chunk', gen, data: c }); },
    onEnd(failed) {
      if (process.env.NEXA_SMOKE) console.log('TTS', failed ? 'FAIL' : 'ok', 'bytes=', this.bytes, 'first=', this.first, 'ms', 'sec=', (this.bytes / 2 / PIPER_RATE).toFixed(1));
      if (gen === ttsGen) assistantAudio({ type: 'end', gen, failed });
    },
  });
  piperNext();
}

// ─────────────────────────── Minuteurs ───────────────────────────
const timers = new Map();
let timerSeq = 0;
function durationText(sec) {
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s2 = sec % 60;
  const parts = [];
  if (h) parts.push(`${h} heure${h > 1 ? 's' : ''}`);
  if (m) parts.push(`${m} minute${m > 1 ? 's' : ''}`);
  if (s2) parts.push(`${s2} seconde${s2 > 1 ? 's' : ''}`);
  return parts.join(' et ') || '0 seconde';
}
function startTimer(sec, label) {
  const id = ++timerSeq;
  const t = setTimeout(() => {
    timers.delete(id);
    const msg = label ? `C'est l'heure : ${label} !` : `Ton minuteur de ${durationText(sec)} est terminé !`;
    try { new Notification({ title: 'Nexa', body: msg, icon: ICON }).show(); } catch {}
    if (!win) return;
    if (win.isMinimized()) win.restore();
    clearTimeout(assistantHideTimer);
    ensureAssistant();
    assistantSend({ state: 'reply', heard: '', reply: msg, hint: false, chime: true });
    ttsSpeak(msg);
  }, sec * 1000);
  timers.set(id, { t, end: Date.now() + sec * 1000, label, sec });
  return id;
}
function cancelTimers() { const n = timers.size; for (const { t } of timers.values()) clearTimeout(t); timers.clear(); return n; }
function timersLeft() {
  return [...timers.values()].map((x) => ({ label: x.label, left: Math.max(1, Math.round((x.end - Date.now()) / 1000)) }));
}

// ─────────────────────────── Savoir & météo (pour l'assistant) ───────────────────────────
async function wikiAnswer(query) {
  try {
    const q = encodeURIComponent(query);
    const r = await net.fetch(`https://fr.wikipedia.org/w/rest.php/v1/search/page?q=${q}&limit=1`, { headers: WIKI_HEADERS, signal: AbortSignal.timeout(6000) });
    const page = (await r.json()).pages?.[0];
    if (!page) return null;
    const r2 = await net.fetch(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.key)}`, { headers: WIKI_HEADERS, signal: AbortSignal.timeout(6000) });
    const sum = await r2.json();
    if (!sum.extract || sum.type === 'disambiguation') return null;
    let text = sum.extract.replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').trim();
    const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text];
    let out = '';
    for (const se of sentences) { if ((out + se).length > 330 && out) break; out += se; }
    return { text: out.trim(), url: sum.content_urls?.desktop?.page || `https://fr.wikipedia.org/wiki/${encodeURIComponent(page.key)}`, title: sum.title };
  } catch { return null; }
}

const rainText = (p) => (p >= 85 ? ', et la pluie est quasi certaine' : p >= 55 ? `, avec un bon risque de pluie (${p} %)` : `, et ${p} % de risque de pluie`);
const WEATHER = {
  0: 'ciel dégagé', 1: 'ciel plutôt dégagé', 2: 'quelques nuages', 3: 'ciel couvert', 45: 'du brouillard', 48: 'du brouillard givrant',
  51: 'une bruine légère', 53: 'de la bruine', 55: 'une bruine dense', 56: 'de la bruine verglaçante', 57: 'de la bruine verglaçante',
  61: 'une petite pluie', 63: 'de la pluie', 65: 'une forte pluie', 66: 'de la pluie verglaçante', 67: 'de la pluie verglaçante',
  71: 'un peu de neige', 73: 'de la neige', 75: 'beaucoup de neige', 77: 'des grains de neige',
  80: 'quelques averses', 81: 'des averses', 82: 'de violentes averses', 85: 'des averses de neige', 86: 'de fortes averses de neige',
  95: 'des orages', 96: 'des orages avec grêle', 99: 'de violents orages avec grêle',
};
// ───── Fond d'écran & météo de la page d'accueil ─────
const DEFAULT_WALL = { kind: 'none', dim: 0.45, blur: 0, mono: true, motion: true };
async function photoOfDay() {
  const today = dayKey(new Date());
  const c = wikiCache.data.potd;
  if (c && c.day === today) return c;
  try {
    const j = await (await net.fetch('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=fr-FR', { signal: AbortSignal.timeout(6000) })).json();
    const im = j.images?.[0];
    if (!im) return c || null;
    const r = { day: today, url: 'https://www.bing.com' + im.urlbase + '_1920x1080.jpg', title: im.title || '', credit: (im.copyright || '').replace(/\s*\(©.*\)\s*$/, ''), link: im.copyrightlink || '' };
    wikiCache.data.potd = r; wikiCache.save();
    return r;
  } catch { return c || null; }
}
let weatherCache = null;
async function weatherNow(city, force) {
  city = city || settings.data.weatherCity || '';
  if (!city) return { needCity: true };
  if (!force && weatherCache && weatherCache.city === city && Date.now() - weatherCache.t < 20 * 60 * 1000) return weatherCache.data;
  try {
    const g = await (await net.fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr&format=json`, { signal: AbortSignal.timeout(6000) })).json();
    const place = g.results?.[0];
    if (!place) return { notFound: city };
    if (force) { settings.data.weatherCity = place.name; settings.save(); }
    const w = await (await net.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(6000) })).json();
    const data = {
      city: place.name, temp: Math.round(w.current.temperature_2m), code: w.current.weather_code, day: !!w.current.is_day,
      text: WEATHER[w.current.weather_code] || '', min: Math.round(w.daily.temperature_2m_min[0]), max: Math.round(w.daily.temperature_2m_max[0]),
    };
    weatherCache = { city: settings.data.weatherCity || place.name, t: Date.now(), data };
    return data;
  } catch { return null; }
}

async function weatherAnswer(city, when) {
  city = (city || settings.data.weatherCity || '').trim();
  if (!city) return { ask: true };
  try {
    const g = await (await net.fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr&format=json`, { signal: AbortSignal.timeout(6000) })).json();
    const place = g.results?.[0];
    if (!place) return { notFound: city };
    settings.data.weatherCity = place.name; settings.save();
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}`
      + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3';
    const w = await (await net.fetch(url, { signal: AbortSignal.timeout(6000) })).json();
    const round = (v) => Math.round(v);
    if (when === 0) {
      const c = w.current;
      const d = w.daily;
      return { text: `À ${place.name}, il fait ${round(c.temperature_2m)} °C${Math.abs(c.apparent_temperature - c.temperature_2m) >= 2 ? `, ressenti ${round(c.apparent_temperature)}` : ''}, avec ${WEATHER[c.weather_code] || 'un temps variable'}. Aujourd'hui, entre ${round(d.temperature_2m_min[0])} et ${round(d.temperature_2m_max[0])} °C${d.precipitation_probability_max[0] >= 30 ? rainText(d.precipitation_probability_max[0]) : ''}.` };
    }
    const d = w.daily; const i = Math.min(when, 2);
    return { text: `${i === 1 ? 'Demain' : 'Après-demain'} à ${place.name} : ${WEATHER[d.weather_code[i]] || 'temps variable'}, entre ${round(d.temperature_2m_min[i])} et ${round(d.temperature_2m_max[i])} °C${d.precipitation_probability_max[i] >= 20 ? rainText(d.precipitation_probability_max[i]) : ''}.` };
  } catch { return null; }
}

function ensureAssistant() {
  if (assistantView) { win.contentView.addChildView(assistantView); return; }
  assistantView = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload-assistant.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  assistantView.setBackgroundColor(theme().panel);
  assistantView.setBorderRadius(28);
  assistantView.webContents.loadFile(path.join(__dirname, 'ui', 'assistant.html'));
  assistantView.webContents.on('before-input-event', (e, input) => { if (handleShortcut(input, activeTab())) e.preventDefault(); });
  win.contentView.addChildView(assistantView);
  layoutAssistant();
  pushWake();   // « Hey Nexa » se met en pause pendant que la bulle est ouverte
}

function hideAssistant() {
  clearTimeout(assistantHideTimer);
  if (!assistantView) return;
  win.contentView.removeChildView(assistantView);
  assistantView.webContents.close();
  assistantView = null;
  assistantH = 96;
  voiceListening = false;
  if (listenState) listenState.done = true;
  setTimeout(pushWake, 400);
}
function scheduleHide(ms) { clearTimeout(assistantHideTimer); assistantHideTimer = setTimeout(hideAssistant, ms); }

function stopAssistant() {
  if (voiceListening) voiceStop(true);
  ttsStop();
  lastReplyAsks = false;
  hideAssistant();
}

function startAssistant(opts = {}) {
  if (!win) return;
  if (voiceOff()) { toast('Assistant vocal coupé · rallume-le avec le micro en bas de l’accueil'); return false; }
  // hors Windows, pas de reconnaissance vocale du système en secours : il faut Whisper
  if (!plat.WIN && !useWhisper()) { toast('Reconnaissance vocale indisponible : Whisper n’est pas installé avec cette version'); return false; }
  if (plat.MAC) systemPreferences.askForMediaAccess('microphone').catch(() => {});
  clearTimeout(assistantHideTimer);
  ensureAssistant();
  if (voiceListening) return true;
  ttsStop();
  assistantSend({ state: 'listening', heard: '', reply: '', hint: useWhisper() ? false : voiceHint, chime: !!opts.chime });
  voiceListen(opts);
  if (piperAvailable()) ensurePiper();   // charge la voix pendant qu'on parle
  installedApps().catch(() => {});      // et la liste des applis, pour « ouvre Steam »
  return true;
}

function voiceEnsureProc() {
  if (voiceProc || !plat.WIN) return;
  const g = voiceCmd.grammar(settings.data.shortcuts);
  const script = path.join(__dirname, 'voice.ps1').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  voiceProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true,
    env: { ...process.env, NEXA_VOICE_PHRASES: g.phrases.join('|'), NEXA_VOICE_PREFIXES: g.prefixes.join('|') },
  });
  voiceBuf = '';
  voiceProc.stdout.setEncoding('utf8');
  voiceProc.stdout.on('data', (chunk) => {
    voiceBuf += chunk;
    let i;
    while ((i = voiceBuf.indexOf('\n')) >= 0) {
      const line = voiceBuf.slice(0, i).trim();
      voiceBuf = voiceBuf.slice(i + 1);
      if (line) { try { onVoiceMessage(JSON.parse(line)); } catch {} }
    }
  });
  voiceProc.stderr.on('data', (d) => console.error('[voix]', String(d)));
  const proc = voiceProc;
  proc.on('exit', () => {
    if (voiceProc === proc) voiceProc = null;
    if (voiceListening) {
      voiceListening = false;
      assistantSend({ state: 'error', reply: "La reconnaissance vocale s'est arrêtée. Réessaie.", speak: '' });
    }
  });
}

// Deux oreilles en même temps : le moteur Windows (en ligne) et l'enregistrement fait par Nexa
// (micro par défaut, détection de la voix). Si Windows ne renvoie rien alors que Nexa a bien
// entendu une voix, l'enregistrement est reconnu hors ligne.
let listenSeq = 0, listenState = null;
const useWhisper = () => settings.data.whisper !== false && ai.whisper.available();
function voiceListen(opts = {}) {
  clearTimeout(voiceIdleTimer);
  voiceListening = true;
  if (listenState) clearTimeout(listenState.wait);
  // Whisper (local, précis) : Nexa enregistre la phrase et la transcrit en direct
  if (useWhisper()) {
    listenState = { id: ++listenSeq, whisper: true, done: false, busy: false, followUp: !!opts.followUp };
    assistantSend({ mic: listenState.id, live: true });
    ai.whisper.ensure().catch(() => {});
    return;
  }
  voiceEnsureProc();
  if (!voiceProc) { voiceListening = false; return heardNothing('micerror'); }
  listenState = { id: ++listenSeq, winrt: undefined, audio: undefined, done: false };
  assistantSend({ mic: listenState.id });
  voiceProc.stdin.write('listen\n');
}

async function whisperFinal(L, a) {
  L.done = true;
  voiceListening = false;
  if (a.error) return heardNothing('micerror');
  if (!a.spoke || !a.wav) {
    // fin de conversation : on referme sans rien dire
    if (L.followUp && a.peak >= 0.004) { assistantSend({ state: 'reply', heard: '', reply: '' }); scheduleHide(600); return; }
    return heardNothing(a.peak < 0.004 ? 'quiet' : '');
  }
  assistantSend({ state: 'thinking' });
  let text = '';
  try { text = await ai.transcribe(Buffer.from(a.wav)); } catch (e) {
    console.error('[whisper]', e.message);
    // secours : moteur hors ligne de Windows sur l'enregistrement
    if (!plat.WIN) return heardNothing('unclear');
    voiceEnsureProc();
    try { voiceProc.stdin.write('wav ' + wavFile(a.wav) + '\n'); return; } catch {}
  }
  if (process.env.NEXA_SMOKE) console.log('WHISPER', JSON.stringify(text));
  if (!text) return heardNothing('unclear');
  runVoiceCommand(text);
}

function wavFile(pcm) {
  const raw = Buffer.from(pcm);
  if (raw.subarray(0, 4).toString() === 'RIFF') { const f = path.join(app.getPath('temp'), 'nexa-voix.wav'); fs.writeFileSync(f, raw); return f; }
  const data = raw;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  const f = path.join(app.getPath('temp'), 'nexa-voix.wav');
  fs.writeFileSync(f, Buffer.concat([h, data]));
  return f;
}

function decideAudio(L) {
  L.done = true;
  clearTimeout(L.wait);
  const a = L.audio;
  if (a?.error) return heardNothing('micerror');
  if (a?.spoke && a.pcm && voiceProc) {
    assistantSend({ state: 'thinking' });
    try { voiceProc.stdin.write('wav ' + wavFile(a.pcm) + '\n'); return; } catch {}
  }
  heardNothing(a && a.peak < 0.004 ? 'quiet' : '');
}

function heardNothing(why) {
  const reply = why === 'micerror' ? "Je n'arrive pas à ouvrir ton micro. Vérifie qu'aucune autre application ne le bloque."
    : why === 'quiet' ? "Ton micro ne capte quasiment aucun son. Vérifie le micro choisi dans les réglages du son de Windows."
    : why === 'unclear' ? "J'ai entendu ta voix, mais je n'ai pas compris. Tu peux répéter un peu plus près du micro ?"
    : "Je n'ai rien entendu. Touche la bulle pour réessayer.";
  assistantSend({ state: 'reply', heard: '', reply, speak: '', soundSettings: why === 'quiet' || why === 'micerror' });
  scheduleHide(why ? 9000 : 5000);
}

function voiceStop(kill) {
  voiceListening = false;
  clearTimeout(voiceIdleTimer);
  if (kill && voiceProc) { try { voiceProc.kill(); } catch {} voiceProc = null; }
}

function onVoiceMessage(msg) {
  if (msg.type === 'init' && msg.engine === 'sapi') { voiceHint = true; assistantSend({ hint: true }); }
  if (msg.type === 'fallback') { voiceHint = true; assistantSend({ hint: true }); }
  if (msg.type === 'result') {
    voiceListening = false;
    clearTimeout(voiceIdleTimer);
    voiceIdleTimer = setTimeout(() => voiceStop(true), 3 * 60 * 1000); // libère la mémoire
    const text = String(msg.text || '').trim();
    const L = listenState;
    if (msg.engine === 'sapi-wav') return text ? runVoiceCommand(text) : heardNothing('unclear');
    if (text) { if (L) { L.done = true; clearTimeout(L.wait); assistantSend({ micStop: L.id }); } return runVoiceCommand(text); }
    if (!L || L.done) return heardNothing('');
    L.winrt = '';
    if (L.audio) return decideAudio(L);
    // l'enregistrement de Nexa se termine tout seul (fin de phrase ou 8 s de silence)
    L.wait = setTimeout(() => { if (!L.done) decideAudio(L); }, 9000);
  }
  if (msg.type === 'error') {
    voiceListening = false;
    assistantSend({ state: 'error', reply: 'Micro indisponible. Vérifie que Windows autorise les applications à utiliser le micro.', speak: '' });
  }
}

function voiceContext() {
  const tab = () => activeTab();
  const run = (code) => tab()?.wc?.executeJavaScriptInIsolatedWorld(1001, [{ code }]).catch(() => null);
  return {
    name: settings.data.name || '',
    timetable: loadTimetable(),
    abSwap: !!notes.data.prefs.abSwap,
    shortcuts: settings.data.shortcuts,
    open: (url) => navigate(url),
    search: (q) => navigate(SEARCH_URL + encodeURIComponent(q)),
    newTab: () => createTab(),
    privateTab: () => createTab(HOME_URL, { private: true }),
    closeTab: () => closeTab(activeId),
    cycle: (d) => cycleTab(d),
    back: () => tab()?.wc?.navigationHistory.goBack(),
    forward: () => tab()?.wc?.navigationHistory.goForward(),
    reload: () => tab()?.wc?.reload(),
    scroll: (dir) => run({
      down: 'window.scrollBy({top: innerHeight * .8, behavior: "smooth"})',
      up: 'window.scrollBy({top: -innerHeight * .8, behavior: "smooth"})',
      top: 'window.scrollTo({top: 0, behavior: "smooth"})',
      bottom: 'window.scrollTo({top: document.body.scrollHeight, behavior: "smooth"})',
    }[dir]),
    zoom: (d) => zoom(d),
    fullscreen: () => win.setFullScreen(!win.isFullScreen()),
    setLight: (on) => setLightForActive(on),
    setScheme: (m) => setSchemeForActive(m),
    openNotes: (v) => openNotes(v),
    addNote: (t) => addDayNote(t),
    spaces: spacesData().list.map((x) => ({ id: x.id, name: x.name })),
    space: spaceOf(cur),
    switchSpace: (id) => switchSpace(id, { quiet: true }),
    page: (action, arg) => pageAction(action, arg),
    split: (action) => {
      if (action === 'notes' || action === 'planning') { splitInternal(action); return { ok: true }; }
      const shown = !!(split && inSplit(activeId));
      if (action === 'exit' || action === 'swap') {
        if (!shown) return { ok: false, notShown: true };
        if (action === 'exit') unsplit(activeId); else swapSplit();
        return { ok: true };
      }
      toggleSplit();
      return { ok: true, shown: !!(split && inSplit(activeId)) };
    },
    wiki: (q) => wikiAnswer(q),
    // résumé sans IA : description de la page + premières phrases de l'article
    summarize: async () => {
      const t = activeTab();
      if (!t?.wc || /^nexa:/.test(t.url || '')) return "Il n'y a pas de page web à résumer ici.";
      const txt = await run(`(() => {
        const meta = (document.querySelector('meta[name=description],meta[property="og:description"]') || {}).content || '';
        const root = document.querySelector('article') || document.querySelector('main') || document.body;
        const ps = [...root.querySelectorAll('p')].map((p) => p.innerText.trim()).filter((x) => x.length > 80 && !/cookie|abonn|newsletter|javascript/i.test(x));
        return [meta, ...ps.slice(0, 3)].join(' '); })()`).catch(() => '');
      const clean = String(txt || '').replace(/\[[^\]]{0,40}\]|\([^)]{0,60}\)|Écouter|ⓘ/g, ' ').replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ');
      const sentences = (clean.match(/[^.!?]+[.!?]+/g) || []).map((x) => x.trim());
      const seen = new Set(); const out = [];
      for (const x of sentences) {
        const k = x.slice(0, 40).toLowerCase(); if (seen.has(k) || x.length < 25) continue; seen.add(k);
        if (out.length && out.join(' ').length + x.length > 320) break;
        out.push(x); if (out.length >= 3) break;
      }
      return out.join(' ');
    },
    pc: (cmd, value) => pcCmd(cmd, value),
    media: (action, site) => mediaControl(action, site),
    action: (id) => runAction(id),
    tabInfo: () => {
      const t = activeTab();
      return { count: order.length, asleep: order.filter((id) => !tabs.get(id)?.wc).length, audible: [...tabs.values()].filter((x) => x.audible).length,
        title: t?.title || '', url: t && !isInternal(t.url || '') ? t.url : '', host: (() => { try { return new URL(t.url).hostname.replace(/^www\./, ''); } catch { return ''; } })(),
        bookmarked: !!(t?.url && bookmarks.data.some((b) => b.url === t.url)), pinned: !!t?.pinned, closed: closedTabs.length };
    },
    goTab: (q) => { const t = findOpenTab(q); if (!t) return null; activateTab(t.id); return { title: t.title || '', name: mediaName(t) }; },
    pin: () => { const t = activeTab(); if (!t) return null; togglePin(t); return { pinned: !!t.pinned }; },
    memory: async () => ({ usedMB: await refreshMemory(true), perf: perfOn() }),
    perf: (on) => setPerf(on),
    copy: (txt) => { clipboard.writeText(String(txt || '')); },
    openApp: (name, opts) => openInstalledApp(name, opts),
    vpn: (mode) => { if (!vpn) return null; if (mode === 'status') return vpn.state(); if (mode === 'proton' && !vpn.protonList().length) return { needFile: true }; setVpn(mode === 'on' ? (settings.data.vpn?.lastMode || 'warp') : mode); return vpn.state(); },
    findSite: (q) => findSite(q),
    weather: (city, when) => weatherAnswer(city, when),
    timer: (sec, label) => startTimer(sec, label),
    cancelTimers: () => cancelTimers(),
    timersLeft: () => timersLeft(),
    durationText,
    lastLink: () => lastLink,
    setLastLink: (u) => { lastLink = u; },
    readPage: async () => {
      const txt = await run(`(() => { const s = String(getSelection()).trim(); if (s) return s;
        const el = document.querySelector('article') || document.querySelector('main') || document.body;
        return el.innerText; })()`);
      if (!txt) return '';
      const clean = String(txt).replace(/\s+/g, ' ').trim();
      if (clean.length <= 1200) return clean;
      const cut = clean.slice(0, 1200);
      return cut.slice(0, Math.max(cut.lastIndexOf('. ') + 1, 600));
    },
  };
}

// ───── « Hey Nexa » : musique et vidéos dans n'importe quel onglet (même en arrière-plan) ─────
// Sonde de la page (monde isolé) : médias présents, en lecture, titre de la musique (mediaSession)
const MEDIA_PROBE = `(() => { const ms = [...document.querySelectorAll('video,audio')].filter((m) => m.readyState > 0 || m.currentSrc);
  const md = navigator.mediaSession && navigator.mediaSession.metadata;
  return { count: ms.length, playing: ms.some((m) => !m.paused && !m.ended && m.currentTime > 0), started: ms.some((m) => m.currentTime > 0.5),
    title: (md && md.title) || '', artist: (md && md.artist) || '' }; })()`;
// Boutons « suivant / précédent » des lecteurs connus (sinon : touche multimédia du PC)
const MEDIA_SKIP = (dir) => `(() => { const sel = ${JSON.stringify({
  next: ['.ytp-next-button', 'ytmusic-player-bar .next-button', '[data-testid=control-button-skip-forward]', '[data-testid=next_track_button]', '.skipControl__next', 'button[aria-label*="Suivant" i]', 'button[aria-label*="Next" i]'],
  prev: ['ytmusic-player-bar .previous-button', '[data-testid=control-button-skip-back]', '[data-testid=previous_track_button]', '.skipControl__previous', 'button[aria-label*="Précédent" i]', 'button[aria-label*="Previous" i]'],
})}[${JSON.stringify(dir)}];
  for (const q of sel) { const b = [...document.querySelectorAll(q)].find((x) => x.offsetParent !== null && !x.disabled); if (b) { b.click(); return true; } }
  // YouTube cache son bouton « suivant » hors playlist, mais il mène bien à la vidéo suivante
  const yt = ${JSON.stringify(dir)} === 'next' && document.querySelector('a.ytp-next-button[href]');
  if (yt) { const before = location.href, href = yt.href; yt.click(); setTimeout(() => { if (location.href === before && href) location.href = href; }, 1500); return true; }
  if (${JSON.stringify(dir)} === 'prev') { const v = [...document.querySelectorAll('video,audio')].find((m) => m.currentTime > 0); if (v) { v.currentTime = 0; return true; } }
  return false; })()`;
const MEDIA_PLAY = (on) => `(() => { const ms = [...document.querySelectorAll('video,audio')].filter((m) => m.readyState > 0 || m.currentSrc);
  const v = ms.filter((m) => ${on ? 'm.paused' : '!m.paused'}).sort((a, b) => (b.currentTime > 0) - (a.currentTime > 0) || b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!v) return false; if (${on}) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } else v.pause(); return true; })()`;
let mediaPaused = [];   // onglets mis en pause par l'assistant (pour « reprends »)
const mediaName = (t) => { try { const h = new URL(t.url).hostname.replace(/^(www|m|music|open)\./, ''); return { 'youtube.com': 'YouTube', 'twitch.tv': 'Twitch', 'spotify.com': 'Spotify', 'deezer.com': 'Deezer', 'soundcloud.com': 'SoundCloud', 'netflix.com': 'Netflix' }[h] || h; } catch { return 'la page'; } };
async function mediaTabs() {
  const list = [...tabs.values()].filter((t) => t.wc && !t.wc.isDestroyed() && isWeb(t.url));
  const probe = (t) => Promise.race([t.wc.executeJavaScriptInIsolatedWorld(pageAct.WORLD, [{ code: MEDIA_PROBE }]).catch(() => null), new Promise((r) => setTimeout(() => r(null), 1500))]);
  const res = await Promise.all(list.map(probe));
  return list.map((t, i) => ({ t, ...(res[i] || { count: 0 }), audible: !!t.audible, muted: t.wc.isAudioMuted() })).filter((x) => x.count || x.audible);
}
// action : pause | play | next | prev | what | mute | unmute | show — site : mot entendu (« youtube », « la musique »…)
async function mediaControl(action, site) {
  const key = String(site || '').toLowerCase().replace(/\s+/g, '');
  let all = await mediaTabs();
  const match = (x) => !key || (mediaName(x.t) + ' ' + x.t.url + ' ' + (x.t.title || '')).toLowerCase().replace(/\s+/g, '').includes(key);
  if (key && !all.some(match)) {
    // l'onglet dort peut-être : on le cherche aussi parmi les onglets endormis
    const asleep = [...tabs.values()].find((t) => !t.wc && (String(t.url) + ' ' + (t.title || '')).toLowerCase().replace(/\s+/g, '').includes(key));
    if (asleep && (action === 'play' || action === 'show')) { activateTab(asleep.id); return { ok: true, woke: true, name: mediaName(asleep) }; }
    return { ok: false, noSite: true };
  }
  all = all.filter(match);
  if (process.env.NEXA_SMOKE) console.log('MEDIA', action, key || '-', JSON.stringify(all.map((x) => ({ u: x.t.url.slice(0, 40), p: x.playing, a: x.audible, s: x.started, n: x.count }))));
  const run = (x, code) => x.t.wc.executeJavaScriptInIsolatedWorld(pageAct.WORLD, [{ code }], true).catch(() => false);
  // ce qui joue : de préférence les onglets qu'on entend, sinon aussi une vidéo muette qui tourne
  const anyPlaying = all.filter((x) => x.playing), heard = anyPlaying.filter((x) => x.audible || x.t.id === activeId || key);
  const playing = heard.length ? heard : anyPlaying;
  const recent = (a) => a.sort((p, q) => (q.t.id === activeId) - (p.t.id === activeId) || (q.t.lastActive || 0) - (p.t.lastActive || 0));
  // titre lisible à voix haute : sans « (Official Video) », « [4K] », « - YouTube »
  const clean = (v) => String(v || '').replace(/\s*[([][^)\]]{0,40}[)\]]/g, '').replace(/\s+[-|–]\s+(YouTube|Spotify|Deezer|Twitch|SoundCloud)$/i, '').replace(/^\(\d+\)\s*/, '').trim();
  const info = (x) => { const ti = clean(x.title), ar = clean(x.artist); return { name: mediaName(x.t), title: ti ? (ar && !/ [-–] /.test(ti) && !ti.toLowerCase().includes(ar.toLowerCase()) ? `${ti}, de ${ar}` : ti) : clean(x.t.title) }; };
  switch (action) {
    case 'pause': {
      if (!playing.length) return { ok: false, none: !all.length, nothingPlaying: true };
      const done = [];
      for (const x of playing) if (await run(x, MEDIA_PLAY(false))) done.push(x);
      if (done.length) mediaPaused = done.map((x) => x.t.id);
      return { ok: !!done.length, count: done.length, ...(done[0] ? info(done[0]) : {}) };
    }
    case 'play': {
      let cand = !key ? all.filter((x) => mediaPaused.includes(x.t.id) && !x.playing) : [];
      if (!cand.length) cand = recent(all.filter((x) => !x.playing && (x.started || key || x.t.id === activeId))).slice(0, 1);
      if (!cand.length) return { ok: false, none: !all.length, already: all.some((x) => x.playing) };
      const done = [];
      for (const x of cand) if (await run(x, MEDIA_PLAY(true))) done.push(x);
      mediaPaused = mediaPaused.filter((id) => !done.some((x) => x.t.id === id));
      return { ok: !!done.length, count: done.length, ...(done[0] ? info(done[0]) : {}) };
    }
    case 'next': case 'prev': {
      const x = recent(playing.length ? playing : all.filter((y) => y.started))[0];
      if (!x) return { ok: false, none: true };
      return { ok: !!(await run(x, MEDIA_SKIP(action))), ...info(x) };
    }
    case 'what': {
      const x = recent(playing.length ? playing : [])[0];
      return x ? { ok: true, ...info(x), muted: x.muted } : { ok: false, none: true };
    }
    case 'mute': case 'unmute': {
      const pool = action === 'mute' ? (playing.length ? playing : all.filter((x) => x.audible)) : all.filter((x) => x.muted);
      if (!pool.length) return { ok: false, none: true };
      for (const x of pool) x.t.wc.setAudioMuted(action === 'mute');
      pushState(); sfx(action === 'mute' ? 'off' : 'on');
      return { ok: true, count: pool.length, ...info(pool[0]) };
    }
    case 'show': {
      const x = recent(playing.length ? playing : all.filter((y) => y.started || key))[0];
      if (!x) return { ok: false, none: true };
      activateTab(x.t.id);
      return { ok: true, ...info(x) };
    }
  }
  return { ok: false };
}
// « va sur l'onglet GitHub » : onglet ouvert dont le titre ou l'adresse contient le mot
function findOpenTab(q) {
  const k = String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
  if (k.length < 2) return null;
  const hay = (t) => (String(t.title || '') + ' ' + String(t.url || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
  const list = order.map((id) => tabs.get(id)).filter((t) => t && !isInternal(t.url || ''));
  return list.find((t) => { try { return new URL(t.url).hostname.replace(/\s+/g, '').includes(k); } catch { return false; } }) || list.find((t) => hay(t).includes(k)) || null;
}

let lastLink = null;
async function runVoiceCommand(text) {
  assistantSend({ state: 'thinking', heard: text, reply: '' });
  let r;
  const t0 = Date.now();
  try { r = await voiceCmd.handle(text, voiceContext()); } catch (e) { console.error(e); r = { reply: "Désolé, je n'ai pas réussi." }; }
  if (process.env.NEXA_SMOKE) console.log('REPLY', Date.now() - t0, 'ms', JSON.stringify(r.reply), 'url=', activeTab()?.url);
  if (r.silent) { assistantSend({ state: 'reply', reply: '' }); scheduleHide(1200); return; }
  // en conversation avec l'IA, Nexa réécoute après chaque réponse (on peut enchaîner)
  lastReplyAsks = !!r.followUp || !!r.converse || /\?\s*$/.test(r.reply || '');
  assistantSend({ state: 'reply', reply: r.reply, link: r.link || null });
  ttsSpeak(r.reply);
}

// ─────────────────────────── Palette de commandes (Ctrl+K) ───────────────────────────
let paletteView = null, paletteH = 420, paletteOpen = false, paletteIdle = null, paletteOpenedAt = 0;
const PALETTE_W = 660;
const PALETTE_ACTIONS = [
  { id: 'new-tab', title: 'Nouvel onglet', icon: 'plus', key: 'Ctrl+T' },
  { id: 'private-tab', title: 'Nouvel onglet privé', icon: 'mask', key: 'Ctrl+Maj+N', words: ['incognito', 'prive'] },
  { id: 'reopen', title: "Rouvrir l'onglet fermé", icon: 'undo', key: 'Ctrl+Maj+T' },
  { id: 'vpn-warp', title: 'VPN : Cloudflare WARP', icon: 'shield', words: ['vpn', 'warp', 'ip', 'cacher'] },
  { id: 'vpn-tor', title: 'VPN : Tor', icon: 'shield', words: ['vpn', 'tor', 'anonyme'] },
  { id: 'vpn-off', title: 'VPN : désactiver', icon: 'shield', words: ['vpn', 'couper'] },
  { id: 'site-vpn-warp', title: 'Ce site : toujours via Cloudflare WARP', icon: 'shield', words: ['vpn', 'warp', 'site', 'regle', 'split tunneling'] },
  { id: 'site-vpn-tor', title: 'Ce site : toujours via Tor', icon: 'shield', words: ['vpn', 'tor', 'site', 'regle', 'anonyme'] },
  { id: 'site-vpn-direct', title: 'Ce site : exclure du VPN', icon: 'shield', sub: 'Connexion directe pour ce site (banque, site local…)', words: ['vpn', 'exclure', 'banque', 'direct', 'split tunneling'] },
  { id: 'site-vpn-auto', title: 'Ce site : suivre le VPN général', icon: 'shield', words: ['vpn', 'regle', 'site', 'normal'] },
  { id: 'cookie-reject', title: 'Refus automatique des cookies (activer / couper)', icon: 'shield', words: ['cookies', 'bannieres', 'rgpd', 'consentement', 'refuser'] },
  { id: 'anti-fp', title: 'Protection anti-empreinte (activer / couper)', icon: 'shield', words: ['empreinte', 'fingerprint', 'canvas', 'pistage'] },
  { id: 'notes', title: 'Bloc-notes', icon: 'notes', words: ['notes', 'dessin', 'ecrire'] },
  { id: 'planning', title: 'Planning et emploi du temps', icon: 'cal', words: ['calendrier', 'agenda', 'cours', 'ecole'] },
  { id: 'assistant', title: 'Assistant vocal Nexa', icon: 'mic', key: 'Ctrl+Maj+Espace', words: ['voix', 'parler', 'micro'] },
  { id: 'shot', title: "Capture d'écran de la page", icon: 'cam', key: 'Ctrl+Maj+S', words: ['screenshot', 'capture', 'photo'] },
  { id: 'pip', title: 'Vidéo en image dans l\'image', icon: 'pip', key: 'Alt+P', sub: 'YouTube, Twitch… dans une petite fenêtre', words: ['pip', 'mini', 'video', 'flottante'] },
  { id: 'light', title: 'Mode clair pour ce site', icon: 'sun', words: ['theme', 'sombre', 'clair'] },
  { id: 'bookmark', title: 'Ajouter / retirer des favoris', icon: 'star', key: 'Ctrl+D', words: ['favori'] },
  { id: 'copy-url', title: "Copier l'adresse de la page", icon: 'copy', words: ['lien', 'url'] },
  { id: 'split', title: 'Écran scindé', icon: 'split', key: 'Ctrl+Maj+E', sub: "Deux onglets côte à côte (ou quitter l'écran scindé)", words: ['split', 'scinder', 'cote a cote', 'deux pages', 'partager ecran', 'diviser'] },
  { id: 'split-swap', title: 'Écran scindé : permuter gauche / droite', icon: 'swap', key: 'Ctrl+Maj+X', words: ['split', 'inverser', 'echanger'] },
  { id: 'split-focus', title: "Écran scindé : passer à l'autre panneau", icon: 'split', key: 'Ctrl+Maj+M', words: ['split', 'panneau', 'focus'] },
  { id: 'split-notes', title: 'Bloc-notes à droite', icon: 'notes', sub: 'Écran scindé avec le Bloc-notes', words: ['split', 'notes', 'cote'] },
  { id: 'split-planning', title: 'Planning à droite', icon: 'cal', sub: 'Écran scindé avec le Planning Nexa', words: ['split', 'agenda', 'emploi du temps', 'calendrier'] },
  { id: 'split-reset', title: 'Écran scindé : remettre 50 / 50', icon: 'split', words: ['split', 'moitie', 'egal'] },
  { id: 'peek-middle', title: 'Clic molette : aperçu rapide', icon: 'peek', sub: 'Maj+clic ouvre toujours un aperçu ; ceci ajoute le clic molette', words: ['peek', 'apercu', 'molette', 'previsualiser'] },
  { id: 'translate', title: 'Traduire la page en français', icon: 'tr', sub: 'Ou revenir à la version originale', words: ['traduire', 'traduction', 'translate', 'anglais', 'langue', 'francais', 'original'] },
  { id: 'translate-sel', title: 'Traduire la sélection', icon: 'tr', sub: 'Le texte sélectionné, dans une bulle', words: ['traduire', 'traduction', 'selection', 'mot', 'phrase'] },
  { id: 'reader', title: 'Mode lecture', icon: 'read', sub: 'Juste le texte de l’article, sans distractions', words: ['lecture', 'lecteur', 'nettoyer', 'reader', 'zen', 'article'] },
  { id: 'page-prices', title: 'Prix de la page', icon: 'search', sub: 'Tous les prix détectés, du moins cher au plus cher', words: ['prix', 'tarif', 'comparer', 'boutique', 'achat'] },
  { id: 'page-links', title: 'Liens de la page', icon: 'globe', words: ['liens', 'links', 'url'] },
  { id: 'page-images', title: 'Images de la page', icon: 'cam', words: ['images', 'photos', 'galerie'] },
  { id: 'page-note', title: 'Enregistrer la page dans mes notes', icon: 'notes', sub: 'Titre, adresse sans traceurs et 3 phrases clés', words: ['notes', 'sauvegarder', 'garder', 'marque page'] },
  { id: 'import', title: 'Importer depuis un autre navigateur', icon: 'dl', words: ['import', 'chrome', 'firefox', 'edge', 'brave', 'opera', 'migrer', 'favoris', 'mots de passe'] },
  { id: 'passwords', title: 'Mots de passe', icon: 'shield', words: ['mot de passe', 'identifiant', 'login', 'password'] },
  { id: 'image-search', title: 'Rechercher une image sur le web', icon: 'lens', words: ['lens', 'google lens', 'image similaire', 'photo', 'inversee', 'reverse'] },
  { id: 'mute', title: "Couper / remettre le son de l'onglet", icon: 'sound', words: ['muet', 'silence', 'volume'] },
  { id: 'mute-others', title: 'Couper le son des autres onglets', icon: 'sound', words: ['muet', 'silence'] },
  { id: 'duplicate', title: "Dupliquer l'onglet", icon: 'dup' },
  { id: 'close-others', title: 'Fermer les autres onglets', icon: 'close' },
  { id: 'fullscreen', title: 'Plein écran', icon: 'full', key: 'F11' },
  { id: 'memory', title: 'Libérer la mémoire', icon: 'leaf', sub: 'Met en veille les onglets inactifs', words: ['ram', 'veille'] },
  { id: 'perf', title: 'Mode Performance', icon: 'leaf', sub: "Garde l'essentiel : coupe l'assistant vocal, les bruitages, endort les onglets plus tôt", words: ['ram', 'mémoire', 'économie', 'rapide', 'léger'] },
  { id: 'adblock', title: 'Activer / couper le bloqueur de pubs', icon: 'shield', words: ['pub', 'adblock'] },
  { id: 'sounds', title: "Activer / couper les sons de l'interface", icon: 'sound', words: ['bruitages', 'son', 'muet'] },
  { id: 'history', title: 'Historique', icon: 'hist', key: 'Ctrl+H' },
  { id: 'bookmarks', title: 'Tous les favoris', icon: 'star', key: 'Ctrl+Maj+O' },
  { id: 'downloads', title: 'Téléchargements', icon: 'dl', key: 'Ctrl+J' },
  { id: 'intro', title: "Revoir l'introduction", icon: 'globe', words: ['animation', 'demarrage'] },
  { id: 'clear', title: 'Effacer les données de navigation…', icon: 'trash', words: ['cookies', 'cache'] },
];

function layoutPalette() {
  if (!paletteView || !paletteOpen || !win) return;
  const [w] = win.getContentSize();
  const W = Math.min(PALETTE_W, w - 32);
  win.contentView.addChildView(paletteView);
  paletteView.setBounds({ x: Math.round((w - W) / 2), y: STRIP_H + 6, width: W, height: paletteH });
}
function openPalette(text = '') {
  if (!win) return;
  clearTimeout(paletteIdle);
  if (paletteOpen) { closePalette(); return; }
  if (!paletteView) {
    paletteView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
    paletteView.setBackgroundColor(theme().panel);
    paletteView.setBorderRadius(22);
    paletteView.webContents.loadFile(path.join(__dirname, 'ui', 'palette.html'));
    paletteView.webContents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && (input.control || input.meta) && input.key.toLowerCase() === 'k') { e.preventDefault(); closePalette(); }
    });
    paletteView.webContents.on('blur', () => setTimeout(() => {
      if (paletteOpen && Date.now() - paletteOpenedAt > 400 && !paletteView?.webContents.isFocused()) closePalette();
    }, 80));
  }
  paletteOpen = true;
  paletteOpenedAt = Date.now();
  layoutPalette();
  sfx('palette');
  const wc = paletteView.webContents;
  const send = () => { wc.focus(); wc.send('overlay-state', { open: true, text }); };
  if (wc.isLoading()) wc.once('did-finish-load', send); else send();
}
function closePalette() {
  if (!paletteOpen) return;
  if (process.env.NEXA_SMOKE) console.log('PALETTE close', new Error().stack.split('\n')[2].trim());
  paletteOpen = false;
  try { win.contentView.removeChildView(paletteView); } catch {}
  activeTab()?.wc?.focus();
  // la palette reste prête quelques minutes (ouverture instantanée), puis libère sa mémoire
  clearTimeout(paletteIdle);
  paletteIdle = setTimeout(() => { if (!paletteOpen && paletteView) { paletteView.webContents.close(); paletteView = null; } }, perfOn() ? 15000 : 3 * 60 * 1000);
}
function paletteData() {
  const hist = new Map();
  for (let i = history.data.length - 1; i >= 0 && hist.size < 600; i--) {
    const h = history.data[i];
    const e = hist.get(h.url);
    if (e) e.n += h.n || 1; else hist.set(h.url, { url: h.url, title: h.title, favicon: h.favicon, n: h.n || 1 });
  }
  return {
    tabs: order.map((id) => tabs.get(id)).map((t) => ({ id: t.id, title: t.title, url: t.url, favicon: t.favicon, active: t.id === activeId })),
    bookmarks: bookmarks.data.map((b) => ({ url: b.url, title: b.title, favicon: b.favicon })),
    history: activeTab()?.private ? [] : [...hist.values()],
    actions: [...spaceActions(), ...PALETTE_ACTIONS],
    sounds: soundCfg(),
  };
}
function spaceActions() {
  const now = spaceOf(cur);
  const words = (n) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  return [
    ...spacesData().list.map((x) => ({
      id: 'space:' + x.id, title: `Espace : ${x.name}`, icon: 'spaces', key: x.id === now ? 'actif' : '',
      sub: x.id === now ? 'Espace actuel' : 'Ses propres onglets, cookies et connexions',
      words: ['espace', 'espaces', 'workspace', 'mode', 'profil', 'session', ...words(x.name)],
    })),
    { id: 'spaces', title: 'Gérer les espaces', icon: 'spaces', words: ['espace', 'espaces', 'workspace', 'profil', 'session', 'nouvel espace', 'couleur'] },
  ];
}
function runAction(id) {
  const tab = activeTab();
  if (typeof id === 'string' && id.startsWith('space:')) return switchSpace(id.slice(6));
  switch (id) {
    case 'spaces': return openInternal(SPACES_URL);
    case 'split': return toggleSplit();
    case 'site-vpn-warp': case 'site-vpn-tor': case 'site-vpn-direct': case 'site-vpn-auto': {
      const a = activeTab();
      if (!a || !isWeb(a.url) || a.private) return toast("Ouvre d'abord un site web");
      return setSiteRule(a.url, id.slice(9));
    }
    case 'cookie-reject': settings.data.cookieReject = settings.data.cookieReject === false; settings.save();
      return toast(settings.data.cookieReject ? 'Bannières de cookies refusées automatiquement' : 'Refus automatique des cookies coupé');
    case 'anti-fp': settings.data.antiFp = settings.data.antiFp === false; settings.save();
      return toast(settings.data.antiFp ? 'Protection anti-empreinte activée (pages suivantes)' : 'Protection anti-empreinte coupée (pages suivantes)');
    case 'split-swap': return split && inSplit(activeId) ? swapSplit() : toast("L'écran n'est pas scindé");
    case 'split-focus': return split && inSplit(activeId) ? focusPane(split.a === activeId ? split.b : split.a, true) : toast("L'écran n'est pas scindé");
    case 'split-notes': return splitInternal('notes');
    case 'split-planning': return splitInternal('planning');
    case 'split-reset': if (split) { split.ratio = 0.5; layout(); } else toast("L'écran n'est pas scindé"); return;
    case 'peek-middle': settings.data.peekMiddle = !settings.data.peekMiddle; settings.save(); pushState();
      return toast(settings.data.peekMiddle ? 'Clic molette sur un lien : aperçu rapide' : 'Clic molette : nouvel onglet en arrière-plan');
    case 'reader': return pageAction('reader', {}).then((r) => { if (r?.noArticle) toast("Pas d'article à afficher en mode lecture ici"); else if (r?.noPage) toast("Pas de page web ici"); });
    case 'page-prices': case 'page-links': case 'page-images':
      return pageAction('extract', { kind: id.slice(5) }).then((r) => { if (r?.noPage) toast('Pas de page web ici'); else if (r?.ok && !r.count) toast({ prices: 'Aucun prix sur cette page', links: 'Aucun lien principal sur cette page', images: 'Aucune image sur cette page' }[id.slice(5)]); });
    case 'page-note': return pageAction('note').then((r) => toast(r?.ok ? 'Page enregistrée dans tes notes du jour' : r?.noPage ? 'Pas de page web ici' : "Impossible d'enregistrer cette page"));
    case 'new-tab': return createTab();
    case 'private-tab': return createTab(HOME_URL, { private: true });
    case 'reopen': { const u = closedTabs.pop(); if (u) createTab(u); return; }
    case 'notes': return openNotes('notes');
    case 'planning': return openNotes('planning');
    case 'assistant': return startAssistant();
    case 'shot': return screenshotTab();
    case 'pip': return pictureInPicture();
    case 'translate': return pageAction('translate', { mode: 'toggle' }).then((r) => { if (r?.noPage) toast('Pas de page web ici'); });
    case 'translate-sel': return pageAction('translate', { mode: 'selection' }).then((r) => { if (r?.noPage) toast('Pas de page web ici'); });
    case 'light': return setLightForActive();
    case 'bookmark': return toggleBookmark();
    case 'image-search': return pickImageAndSearch();
    case 'import': return createTab(IMPORT_URL);
    case 'passwords': return createTab('nexa://passwords/');
    case 'copy-url': if (tab?.url) { clipboard.writeText(tab.url); toast('Adresse copiée'); sfx('check'); } return;
    case 'mute': return toggleMute(tab);
    case 'mute-others': { let n = 0; for (const t of tabs.values()) if (t.id !== activeId && t.wc && !t.wc.isAudioMuted() && t.audible) { t.wc.setAudioMuted(true); n++; } pushState(); toast(n ? `Son coupé sur ${n} onglet${n > 1 ? 's' : ''}` : 'Aucun autre onglet ne joue de son'); if (n) sfx('off'); return; }
    case 'duplicate': return tab && createTab(tab.url, { private: tab.private, afterActive: true });
    case 'close-others': { const n = order.filter((x) => x !== activeId); n.forEach((x) => closeTab(x)); toast(n.length ? `${n.length} onglet${n.length > 1 ? 's' : ''} fermé${n.length > 1 ? 's' : ''}` : 'Aucun autre onglet'); return; }
    case 'fullscreen': return win.setFullScreen(!win.isFullScreen());
    case 'perf': { setPerf(!perfOn()).then((r) => toast(r.perf ? `Mode Performance activé${r.freed > 20 ? ` · ${r.freed >= 1024 ? (r.freed / 1024).toFixed(1).replace('.', ',') + ' Go' : r.freed + ' Mo'} libérés` : ''}${r.restart ? ' · le reste au prochain démarrage de Nexa' : ''}` : `Mode Performance désactivé${r.restart ? ' · effet complet au prochain démarrage' : ''}`)); return; }
    case 'memory': { const n = discardIdleTabs(true); toast(n ? `${n} onglet${n > 1 ? 's' : ''} mis en veille` : 'Rien à libérer'); return; }
    case 'adblock': return setAdblock(!settings.data.adblock);
    case 'sounds': settings.data.sounds = settings.data.sounds === false; settings.save(); pushState(); toast(settings.data.sounds ? 'Sons activés' : 'Sons coupés'); if (settings.data.sounds) setTimeout(() => sfx('on'), 60); return;
    case 'history': return createTab('nexa://history/');
    case 'bookmarks': return createTab('nexa://bookmarks/');
    case 'downloads': return showDownloadsMenu();
    case 'intro': { const was = settings.data.intro; settings.data.intro = true; showIntro(); settings.data.intro = was; return; }
    case 'clear': return clearBrowsingData();
  }
}
function toggleMute(t) {
  if (!t?.wc) return;
  const m = !t.wc.isAudioMuted();
  t.wc.setAudioMuted(m);
  sfx(m ? 'off' : 'on');
  pushState();
}
function toast(msg) { if (win && !win.isDestroyed()) win.webContents.send('toast', msg); }

// ─────────────────────────── Traduction (translate.js + translate-page.js) ───────────────────────────
// Requêtes vers un moteur en ligne : session à part, en mémoire, sans cookies ni cache ni Referer, avec un
// User-Agent neutre ; elle suit le VPN général s'il est actif.
let translator = null, trSession = null;
function trFetch(url, opt = {}) {
  if (!trSession) {
    trSession = session.fromPartition('nexa-translate', { cache: false });
    trSession.setUserAgent('Mozilla/5.0');
    trSession.webRequest.onBeforeSendHeaders((d, cb) => {
      const h = {};
      for (const [k, v] of Object.entries(d.requestHeaders)) if (!/^(cookie|referer|origin|accept-language|sec-ch-ua.*|sec-fetch-.*|user-agent|x-client-data)$/i.test(k)) h[k] = v;
      h['User-Agent'] = 'Mozilla/5.0';
      cb({ requestHeaders: h });
    });
    trSession.webRequest.onHeadersReceived((d, cb) => { const h = { ...d.responseHeaders }; for (const k of Object.keys(h)) if (/^set-cookie$/i.test(k)) delete h[k]; cb({ responseHeaders: h }); });
    trSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    try { const p = vpn?.proxyConfig?.(); if (p) trSession.setProxy(p); } catch {}
  }
  return trSession.fetch(url, { ...opt, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(20000) });
}
function setupTranslator() {
  // moteur hors ligne : livré avec l'installateur (resources/translate) ou avec la mise à jour (vendor/translate)
  const localDir = [app.isPackaged && path.join(process.resourcesPath, 'translate'), path.join(__dirname, 'vendor', 'translate')]
    .find((d) => d && fs.existsSync(path.join(d, 'bergamot-translator-worker.wasm'))) || '';
  translator = translateMod.create({ dataDir: app.getPath('userData'), getConfig: () => settings.data.translate, fetchClean: trFetch, localDir });
  translator.setIdle(perfOn() ? 20000 : 120000);
  ipcMain.handle('nexa-tr-sel', (e, arg) => translateSelection(e.sender, arg));
  ipcMain.on('nexa-tr-copy', (e, text) => {
    if (!tabOfSender(e.sender)) return;
    if (process.env.NEXA_SMOKE) { console.log('TR copy', JSON.stringify(String(text).slice(0, 80))); return; }   // tests : le presse-papiers de l'utilisateur n'est pas touché
    clipboard.writeText(String(text || '').slice(0, 20000));
  });
  ipcMain.handle('nexa-tr-speak', async (e, text) => {
    if (!tabOfSender(e.sender)) return null;
    const pcm = await piperRender(String(text || '').slice(0, 1200));
    if (process.env.NEXA_SMOKE) console.log('TR speak', pcm ? pcm.length : 0, 'octets');
    return pcm ? { rate: PIPER_RATE, pcm } : null;
  });
}
const tabOfSender = (wc) => { for (const t of tabs.values()) if (t.wc === wc && isWeb(t.url)) return t; return null; };
function translateCfg() {
  const c = settings.data.translate || {};
  const st = translator?.status() || {};
  return { engine: st.engine || '', choice: st.choice || '', label: st.label || '', ready: !!st.ready, remote: !!st.remote, engines: st.engines || [], localPairs: st.localPairs || [], libreUrl: c.libreUrl || '', libreReady: /^https?:\/\//i.test(c.libreUrl || ''), hasKey: !!c.libreKey, selection: c.selection !== false, cache: translator?.cacheSize() || 0 };
}
function translateSet(patch = {}) {
  const c = { ...(settings.data.translate || {}) };
  if ('engine' in patch) c.engine = ['libre', 'local', 'fake', ''].includes(patch.engine) ? patch.engine : '';
  if ('libreUrl' in patch) { const u = String(patch.libreUrl || '').trim(); c.libreUrl = /^https?:\/\/[^\s]+$/i.test(u) ? u.slice(0, 300) : ''; }
  if ('libreKey' in patch) c.libreKey = String(patch.libreKey || '').trim().slice(0, 200);
  if ('selection' in patch) c.selection = !!patch.selection;
  settings.data.translate = c; settings.save();
  return translateCfg();
}
// Piper → PCM 16 bits mono (pour le bouton « Écouter » de la bulle, joué dans la page)
function piperRender(text) {
  return new Promise((resolve) => {
    const clean = speechText(text);
    if (!clean || !piperAvailable()) return resolve(null);
    const chunks = [];
    piperJobs.push({ text: clean, bytes: 0, onChunk(c) { chunks.push(c); }, onEnd(failed) { resolve(failed ? null : Buffer.concat(chunks)); } });
    piperNext();
  });
}
const trRun = (tab, code) => tab.wc.executeJavaScriptInIsolatedWorld(trPage.WORLD, [{ code }], false);
async function detectPageLang(tab) {
  if (!tab.wc || tab.wc.isDestroyed() || !isWeb(tab.url)) return;
  try {
    const r = await trRun(tab, trPage.detect());
    const lang = r && r.conf >= 0.35 ? r.lang : '';
    if (lang !== tab.lang) { tab.lang = lang; pushState(); }
    if (process.env.NEXA_SMOKE) console.log('LANG', tab.url, JSON.stringify(r));
  } catch {}
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function noEngineMsg(reason, from) {
  if (reason === 'no-pair') return `La traduction sur ce PC ne connaît pas encore ${from ? translateMod.langName(from) : 'cette langue'}. Pour les autres langues, indique un serveur LibreTranslate : accueil › Personnaliser › Système › Traduction.`;
  return "Choisis d'abord un moteur de traduction : accueil › Personnaliser › Système › Traduction.";
}

async function translateAction(tab, mode) {
  if (mode === 'selection') { tab.wc.send('nexa-tr', { type: 'selection' }); return { ok: true, selection: true }; }
  if (mode === 'off' || (mode === 'toggle' && tab.tr)) { const was = !!tab.tr; await stopTranslate(tab); return { ok: true, off: true, was }; }
  if (tab.tr) return { ok: true, already: true, from: tab.tr.from };
  return translatePage(tab);
}
async function translatePage(tab) {
  if (!tab?.wc || !isWeb(tab.url)) return { ok: false, noPage: true };
  if (!tab.lang) await detectPageLang(tab);
  const from = tab.lang || 'auto';
  if (from === (settings.data.translate?.target || 'fr')) { toast('Cette page est déjà en français'); return { ok: false, same: true }; }
  const st = translator.status(from);
  if (!st.ready) { toast(noEngineMsg(st.reason, from)); return { ok: false, noEngine: true, reason: st.reason }; }
  const gen = (tab.trGen || 0) + 1;
  tab.trGen = gen;
  tab.tr = { gen, from, busy: false, count: 0, timer: null };
  pushState();
  const pump = async (force, onFirst) => {
    const T = tab.tr;
    if (!T || T.gen !== gen) return;
    if (!tab.wc || tab.wc.isDestroyed()) { clearInterval(T.timer); return; }
    if (T.busy) return;
    T.busy = true;
    try {
      for (let round = 0; round < 60; round++) {
        // 1er lot petit (le haut de l'écran) : il s'affiche vite, même avec le moteur hors ligne
        const t0 = Date.now();
        const c = await trRun(tab, trPage.collect(force && round === 0 ? { force: true, max: 24, chars: 2500 } : {}));
        if (!c?.items?.length) break;
        const t1 = Date.now();
        const r = await translator.translate(c.items.map((i) => ({ text: i.text, html: i.html })), { from, priv: tab.private });
        if (tab.tr !== T) return;
        const t2 = Date.now();
        await trRun(tab, trPage.apply(c.items.map((it, i) => [it.id, r.texts[i]])));
        if (process.env.NEXA_TR_DEBUG) console.log('TR round', round, 'n=', c.items.length, 'collect', t1 - t0, 'translate', t2 - t1, 'apply', Date.now() - t2, 'cached', r.cached);
        T.count += c.items.length;
        if (round === 0 && force) { pushState(); onFirst?.(); }
        if (!c.more) break;
      }
    } catch (e) {
      if (process.env.NEXA_SMOKE) console.log('TR ERR', e.message);
      if (tab.tr === T && !T.count) { toast(e.code === 'no-engine' || e.code === 'no-pair' ? noEngineMsg(e.code, from) : 'Traduction impossible : ' + e.message); await stopTranslate(tab); return; }
    } finally { if (tab.tr === T) T.busy = false; }
  };
  // on rend la main dès que la partie visible est traduite ; le reste de la page suit en arrière-plan
  await new Promise((resolve) => { pump(true, resolve).finally(resolve); });
  if (tab.tr?.gen !== gen) return { ok: false };
  tab.tr.timer = setInterval(() => pump(false), 1500);
  pushState();
  if (process.env.NEXA_SMOKE) console.log('TR page', tab.url, 'segments=', tab.tr.count, 'from=', from, 'engine=', st.engine);
  toast(`Page traduite ${from === 'auto' ? 'en français' : translateMod.fromName(from)} · clic sur l'icône de traduction pour revenir à l'original`);
  sfx('done');
  return { ok: true, from, fromName: from === 'auto' ? '' : translateMod.fromName(from), count: tab.tr.count };
}
async function stopTranslate(tab, { restore = true } = {}) {
  if (!tab?.tr) return;
  if (process.env.NEXA_TR_DEBUG) console.log('TR stop', restore, tab.url, new Error().stack.split('\n').slice(2, 4).join(' | '));
  clearInterval(tab.tr.timer);
  tab.tr = null;
  pushState();
  if (restore && tab.wc && !tab.wc.isDestroyed()) {
    try { const r = await trRun(tab, trPage.restore()); if (process.env.NEXA_SMOKE) console.log('TR restore', JSON.stringify(r)); } catch {}
    toast('Page originale');
  }
}
// sélection : pastille (moteur en ligne : rien ne part sans clic) ou traduction directe (moteur local)
async function translateSelection(sender, arg = {}) {
  const tab = tabOfSender(sender);
  if (!tab || !translator) return null;
  const text = String(arg.text || '').trim().slice(0, 4000);
  if (!text) return null;
  const target = settings.data.translate?.target || 'fr';
  const d = trPage.detectLang(text, '');
  const words = text.split(/\s+/).length;
  // un ou deux mots : la langue de la page compte plus que la détection
  let from = d.conf >= 0.3 && (words > 2 || d.conf >= 0.6) ? d.lang : (tab.lang || d.lang || '');
  if (words <= 2 && tab.lang && tab.lang !== target && !/[éèêàùçœ]/i.test(text)) from = tab.lang;
  const foreign = !!from && from !== target;
  const st = translator.status(from || 'auto');
  if (!arg.explicit) {
    if (settings.data.translate?.selection === false || !st.ready || !foreign) return { show: false };
    if (st.remote || text.length > 600) return { show: 'pill' };
  }
  if (!foreign && from === target) return { show: 'card', head: 'Déjà en français', out: text };
  if (!st.ready) return { error: noEngineMsg(st.reason, from) };
  try {
    const parts = text.split(/\n{1,}/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
    const r = await translator.translate(parts.map((t) => ({ text: t })), { from: from || 'auto', priv: tab.private });
    if (process.env.NEXA_SMOKE) console.log('TR sel', JSON.stringify(text.slice(0, 60)), from, '→', JSON.stringify(r.texts.join(' / ').slice(0, 80)), r.engine);
    return { show: 'card', head: `${from ? cap(translateMod.langName(from)) : 'Langue détectée'} → ${translateMod.langName(target)}`, out: r.texts.join('\n') };
  } catch (e) {
    return { error: e.code === 'no-engine' || e.code === 'no-pair' ? noEngineMsg(e.code, from) : 'Traduction impossible : ' + e.message };
  }
}
function onPaletteMessage(e, cmd, arg) {
  if (!paletteView || e.sender !== paletteView.webContents) return;
  if (cmd === 'palette-close') return closePalette();
  if (cmd === 'palette-resize') { paletteH = Math.max(120, Math.min(560, Number(arg) || 420)); return layoutPalette(); }
  if (cmd !== 'palette-run' || !arg) return;
  closePalette();
  const r = arg;
  if (r.type === 'tab' && tabs.has(r.id)) return activateTab(r.id);
  if (r.type === 'url' && typeof r.url === 'string') return r.newTab ? createTab(r.url) : navigate(r.url);
  if (r.type === 'search') return r.newTab ? createTab(SEARCH_URL + encodeURIComponent(r.q)) : navigate(SEARCH_URL + encodeURIComponent(r.q));
  if (r.type === 'copy') { clipboard.writeText(String(r.text)); toast(`Copié : ${r.text}`); return; }
  if (r.type === 'timer') { startTimer(Number(r.sec)); toast(`Minuteur lancé : ${durationText(Number(r.sec))}`); sfx('check'); return; }
  if (r.type === 'action') return runAction(r.id);
}

// Capture de la page → Images\Nexa + presse-papiers
async function screenshotTab() {
  const tab = activeTab();
  if (!tab?.wc) return;
  try {
    const img = await tab.wc.capturePage();
    const dir = process.env.NEXA_SMOKE || path.join(app.getPath('pictures'), 'Nexa');
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
    const file = path.join(dir, `Capture ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}h${p2(d.getMinutes())}m${p2(d.getSeconds())}.png`);
    fs.writeFileSync(file, img.toPNG());
    await writeClipboardImage(img).catch(() => {});
    sfx('shot');
    toast('Capture copiée et enregistrée dans Images › Nexa');
  } catch { toast('Capture impossible'); }
}

// Image dans l'image : la plus grande vidéo de la page passe dans une mini-fenêtre
async function pictureInPicture(mode) {
  const tab = activeTab();
  if (!tab?.wc) return 'none';
  const r = await tab.wc.executeJavaScript(`(async (mode) => {
    if (document.pictureInPictureElement) { if (mode === 'on') return 'already'; await document.exitPictureInPicture(); return 'exit'; }
    if (mode === 'off') return 'notpip';
    const v = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (!v) return 'none';
    v.disablePictureInPicture = false;
    await v.requestPictureInPicture();
    return 'ok';
  })(${JSON.stringify(mode || null)})`, true).catch(() => 'fail');
  if (r === 'none') toast('Aucune vidéo sur cette page');
  else if (r === 'fail') toast("Cette vidéo refuse l'image dans l'image");
  else if (r === 'ok' || r === 'exit') sfx('pop');
  return r;
}

// ─────────────────────────── « Hey Nexa » : actions dans la page (page-actions.js) ───────────────────────────
// Analyse du DOM et règles fixes, dans un monde isolé (les scripts du site ne voient rien).
const pageRun = (tab, code, gesture = false) => tab.wc.executeJavaScriptInIsolatedWorld(pageAct.WORLD, [{ code }], gesture);
async function pageAction(action, arg = {}) {
  const tab = activeTab();
  if (!tab?.wc || !isWeb(tab.url)) return { ok: false, noPage: true };
  try {
    switch (action) {
      case 'reader': return await pageRun(tab, pageAct.reader(arg.mode));
      case 'extract': return await pageRun(tab, pageAct.extract(arg.kind), true);
      case 'video': return await pageRun(tab, pageAct.video(arg.action, { value: arg.value, rel: arg.rel, to: arg.to }), true);
      case 'pip': return { ok: true, r: await pictureInPicture(arg.mode) };
      case 'find': return await findForVoice(tab, String(arg.text || '').slice(0, 200));
      case 'note': return await savePageToNotes(tab);
      case 'translate': return await translateAction(tab, arg.mode || 'toggle');
      default: return { ok: false };
    }
  } catch (e) {
    if (process.env.NEXA_SMOKE) console.log('PAGEACT ERR', action, e.message);
    return { ok: false, error: e.message };
  }
}
// Ctrl+F de Nexa, rempli : la barre surligne les occurrences ; on attend le compte final
function findForVoice(tab, text) {
  if (!text) return { ok: false };
  return new Promise((resolve) => {
    let done = false, tm = null;
    const on = (_e, r) => { if (r.finalUpdate) finish(r.matches); };
    const finish = (n) => {
      if (done) return; done = true; clearTimeout(tm);
      try { tab.wc?.removeListener('found-in-page', on); } catch {}
      resolve({ ok: true, count: n });
    };
    tab.wc.on('found-in-page', on);
    tm = setTimeout(() => finish(null), 3000);
    if (tab.W && tab.W !== cur) useCtx(tab.W);
    openFind(text);
  });
}
// Titre, adresse sans traceurs et 3 phrases clés → entrée datée du Bloc-notes
async function savePageToNotes(tab) {
  const info = await pageRun(tab, pageAct.notePage());
  if (!info?.url) return { ok: false };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const url = pageAct.cleanUrl(info.canon && host(info.canon) === host(info.url) ? info.canon : info.url);
  let points = info.sel ? pageAct.keySentences([info.sel], 3) : pageAct.keySentences([info.desc, ...(info.paras || [])], 3);
  if (!points.length && info.sel) points = [info.sel.slice(0, 300)];
  if (!points.length && info.desc) points = [info.desc.slice(0, 300)];
  const title = String(info.title || host(url) || url).slice(0, 200);
  addPageNote({ title, url, points });
  if (process.env.NEXA_SMOKE) console.log('PAGENOTE', JSON.stringify({ title, url, points }));
  sfx('done');
  return { ok: true, title, url, points: points.length };
}

// ───── Protection et vie privée : cookies, anti-empreinte, VPN par site ─────
// Domaine « enregistrable » (example.co.uk, banque.fr…) : les règles valent pour tout le site, sous-domaines compris.
const SLD = /^(co|com|net|org|gov|gouv|ac|edu|ne|or|go|asso|nom|ltd|plc|sch|mil)\.[a-z]{2}$/;
function siteDomain(host) {
  host = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || /^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host;
  const p = host.split('.');
  const two = p.slice(-2).join('.');
  return p.length > 2 && SLD.test(two) ? p.slice(-3).join('.') : two;
}
const siteOf = (url) => siteDomain(hostOf(url));

// 1. Bannières de cookies : refus automatique (cookie-reject.js, monde isolé 1004)
const cookieOn = (url) => settings.data.cookieReject !== false && isWeb(url) && !(settings.data.cookieAllow || []).includes(siteOf(url));
async function runCookieReject(tab) {
  const wc = tab.wc;
  const url = wc && !wc.isDestroyed() ? wc.getURL() : '';
  if (!cookieOn(url)) return;
  try {
    const r = await wc.executeJavaScriptInIsolatedWorld(cookieRej.WORLD, [{ code: cookieRej.pageScript() }]);
    if (r?.handled) countCookie(tab, r.results);
  } catch {}
}
function cookieFrame(tab, pid, rid) {
  let f = null;
  try { f = webFrameMain.fromId(pid, rid); } catch {}
  if (!f || !cookieRej.FRAME_HOSTS.test(hostOf(f.url)) || !cookieOn(tab.wc?.getURL?.() || '')) return;
  f.executeJavaScript(cookieRej.frameScript()).then((r) => { if (r?.handled) countCookie(tab, r.results); }).catch(() => {});
}
// une bannière comptée par page (bandeau + sa fenêtre de réglages ou son iframe = une seule bannière)
function countCookie(tab, results) {
  if (process.env.NEXA_SMOKE) console.log('COOKIE', tab.wc?.getURL?.(), JSON.stringify(results));
  if (tab.cookieDoc) return;
  tab.cookieDoc = true;
  tab.cookies = (tab.cookies || 0) + 1;
  settings.data.cookiesTotal = (settings.data.cookiesTotal || 0) + 1;
  settings.save();
  if (isShown(tab)) pushState();
}

// 2. Anti-empreinte : la graine du bruit (Canvas, WebGL, Audio) est demandée par preload-tab.js au début de chaque page.
// Même site + même session de Nexa = même bruit (les sites ne voient pas de valeurs qui changent à chaque lecture) ;
// autre site ou redémarrage = autre empreinte.
const FP_SECRET = crypto.randomBytes(16);
function fpSeed(host) {
  if (settings.data.antiFp === false) return 0;
  const site = siteDomain(host);
  if ((settings.data.fpAllow || []).includes(site)) return 0;
  return crypto.createHmac('sha256', FP_SECRET).update(site).digest().readUInt32LE(0) || 1;
}

// 3. VPN par site (split tunneling) : règles domaine → warp | tor | direct, appliquées par vpn.js (script PAC)
const siteRule = (url) => (settings.data.vpnRules || {})[siteOf(url)] || null;
function setSiteRule(url, route) {
  const site = siteOf(url);
  if (!site) return;
  const rules = { ...(settings.data.vpnRules || {}) };
  if (route === 'auto') delete rules[site]; else rules[site] = route;
  settings.data.vpnRules = rules;
  settings.save();
  vpn?.setRules(rules);
  const a = activeTab();
  if (a && siteOf(a.url) === site) siteRoute(a, a.url);
  toast(route === 'auto' ? `${site} suit le VPN général` : route === 'direct' ? `${site} : toujours en direct, hors VPN` : `${site} : toujours via ${VPN_NAMES[route]}`);
  sfx('check');
  pushState();
  // les pages déjà ouvertes de ce site repartent par le bon chemin
  for (const t of tabs.values()) if (t.wc && !t.private && isWeb(t.url) && siteOf(t.url) === site) t.wc.reload();
}
function siteRoute(tab, url) {
  if (!vpn || !isWeb(url) || tab.private) return;
  const r = vpn.routeFor(hostOf(url));
  if (r !== 'direct') vpn.want(r);   // tunnel lancé à la demande ; en attendant, la page est bloquée (jamais de fuite en direct)
  try { tab.wc?.setWebRTCIPHandlingPolicy(r !== 'direct' ? 'disable_non_proxied_udp' : 'default_public_interface_only'); } catch {}
}
function showSiteMenu(pos) {
  const a = activeTab();
  if (!a) return;
  const url = a.url || '';
  const web = isWeb(url);
  const site = web ? siteOf(url) : '';
  const t = [];
  if (!web) t.push({ label: isInternal(url) ? 'Page Nexa' : 'Page locale', enabled: false });
  else {
    t.push({ label: `${site}  ·  ${url.startsWith('https:') ? 'connexion sécurisée' : 'connexion NON sécurisée'}`, enabled: false });
    if (a.cookies || a.cookieDoc) t.push({ label: 'Bannière de cookies refusée sur cette page', enabled: false });
    t.push({ type: 'separator' });
    const ca = settings.data.cookieAllow || [];
    t.push({ label: 'Refuser les bannières de cookies sur ce site', type: 'checkbox', enabled: settings.data.cookieReject !== false, checked: !ca.includes(site) && settings.data.cookieReject !== false,
      click: (m) => { settings.data.cookieAllow = m.checked ? ca.filter((x) => x !== site) : [...ca, site]; settings.save(); a.wc?.reload(); } });
    const fa = settings.data.fpAllow || [];
    t.push({ label: "Protection anti-empreinte sur ce site", type: 'checkbox', enabled: settings.data.antiFp !== false, checked: !fa.includes(site) && settings.data.antiFp !== false,
      click: (m) => { settings.data.fpAllow = m.checked ? fa.filter((x) => x !== site) : [...fa, site]; settings.save(); a.wc?.reload(); } });
    if (!a.private && vpn) {
      const rule = siteRule(url) || 'auto';
      const g = vpn.state();
      const av = vpn.available();
      const gName = g.mode === 'off' ? 'aucun VPN' : VPN_NAMES[g.mode];
      const ts = vpn.tunnels();
      const tState = (k) => (ts[k]?.status === 'connecting' ? ' (connexion…)' : ts[k]?.status === 'error' ? ' (erreur)' : '');
      t.push({ type: 'separator' }, { label: `VPN pour ${site}`, enabled: false },
        { label: `Suivre le réglage général  (${gName})`, type: 'radio', checked: rule === 'auto', click: () => setSiteRule(url, 'auto') },
        { label: 'Toujours via Cloudflare WARP' + (rule === 'warp' ? tState('warp') : ''), type: 'radio', checked: rule === 'warp', enabled: av.warp, click: () => setSiteRule(url, 'warp') },
        { label: 'Toujours via Tor' + (rule === 'tor' ? tState('tor') : ''), type: 'radio', checked: rule === 'tor', enabled: av.tor, click: () => setSiteRule(url, 'tor') },
        { label: 'Exclure du VPN  (connexion directe)', type: 'radio', checked: rule === 'direct', click: () => setSiteRule(url, 'direct') });
      const n = Object.keys(settings.data.vpnRules || {}).length;
      if (n) t.push({ label: `Toutes les règles (${n})`, submenu: Object.entries(settings.data.vpnRules).sort().map(([d, r]) => ({ label: `${d}  →  ${r === 'direct' ? 'direct' : VPN_NAMES[r]}`, submenu: [{ label: 'Supprimer cette règle', click: () => setSiteRule('https://' + d + '/', 'auto') }] })) });
    }
  }
  Menu.buildFromTemplate(t).popup({ window: win, x: Math.round(pos?.x ?? 0), y: Math.round(pos?.y ?? 0) });
}

// ───── VPN (Cloudflare WARP, Proton VPN, Tor) ─────
const VPN_NAMES = { off: 'désactivé', warp: 'Cloudflare WARP', proton: 'Proton VPN', tor: 'Tor' };
function setVpn(mode, opt = {}) {
  if (!vpn) return;
  settings.data.vpn = { mode, config: opt.config || settings.data.vpn?.config || null, lastMode: mode !== 'off' ? mode : settings.data.vpn?.lastMode };
  settings.save();
  if (mode === 'off') sfx('off');
  vpn.start(mode, { config: settings.data.vpn.config });
}
async function importProtonConfig() {
  const r = await dialog.showOpenDialog(win, { title: 'Fichier WireGuard de Proton VPN', filters: [{ name: 'WireGuard', extensions: ['conf'] }], properties: ['openFile', 'multiSelections'] });
  if (r.canceled || !r.filePaths.length) return;
  let last = null;
  for (const f of r.filePaths) { try { last = vpn.importProton(f); } catch (e) { toast(e.message); } }
  if (last) setVpn('proton', { config: last });
}
function showVpnMenu(pos) {
  const st = vpn.state(), av = vpn.available(), list = vpn.protonList();
  const cur = settings.data.vpn?.config;
  const statusText = st.status === 'on' ? `Connecté${st.loc ? ' · sortie ' + st.loc : ''}${st.ip ? ' · ' + st.ip : ''}`
    : st.status === 'connecting' ? (st.detail || 'Connexion…') : st.status === 'error' ? `Erreur : ${st.detail}` : 'Le trafic de Nexa passe en direct';
  const t = [
    { label: statusText, enabled: false },
    { type: 'separator' },
    { label: 'Désactivé', type: 'radio', checked: st.mode === 'off', click: () => setVpn('off') },
    { label: 'Cloudflare WARP  —  gratuit, rapide', type: 'radio', checked: st.mode === 'warp', enabled: av.warp, click: () => setVpn('warp') },
    ...list.map((p) => ({ label: `Proton VPN  —  ${p.name}`, type: 'radio', checked: st.mode === 'proton' && cur === p.id, enabled: av.proton, click: () => setVpn('proton', { config: p.id }) })),
    { label: 'Tor  —  très anonyme, lent', type: 'radio', checked: st.mode === 'tor', enabled: av.tor, click: () => setVpn('tor') },
    { type: 'separator' },
    { label: 'Ajouter un pays Proton VPN (fichier WireGuard)…', enabled: av.proton, click: () => importProtonConfig() },
    { label: 'Où trouver ce fichier ?', click: () => createTab('https://account.protonvpn.com/downloads') },
  ];
  Menu.buildFromTemplate(t).popup({ window: win, x: Math.round(pos?.x ?? 0), y: Math.round(pos?.y ?? 0) });
}

// ───── Contrôle du PC (system.ps1, lancé à la demande) ─────
let pcProc = null, pcQueue = [], pcBuf = '', pcIdle = null;
function pcCmd(cmd, value) {
  // tests : rien de réel sur le PC (touches multimédia, son, luminosité, veille…), sauf lectures et NEXA_SMOKE_PC
  if (process.env.NEXA_SMOKE && !process.env.NEXA_SMOKE_PC && !/(-get$|^battery)/.test(cmd)) { console.log('PC simulé', cmd, JSON.stringify(value ?? null)); return Promise.resolve({ ok: true, value: 50, simulated: true }); }
  if (!plat.WIN) return plat.sys(cmd, value).then((r) => { if (process.env.NEXA_SMOKE) console.log('PC', cmd, JSON.stringify(r)); return r; });
  return new Promise((resolve) => {
    if (!pcProc) {
      const script = path.join(__dirname, 'system.ps1').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      pcProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
      pcProc.stdout.setEncoding('utf8');
      pcProc.stdout.on('data', (d) => {
        pcBuf += d;
        let i;
        while ((i = pcBuf.indexOf('\n')) >= 0) {
          const line = pcBuf.slice(0, i).trim(); pcBuf = pcBuf.slice(i + 1);
          if (!line) continue;
          const job = pcQueue.shift();
          let r = null; try { r = JSON.parse(line); } catch {}
          if (process.env.NEXA_SMOKE) console.log('PC', job?.cmd, line);
          job?.resolve(r);
        }
      });
      pcProc.on('exit', () => { pcProc = null; for (const j of pcQueue.splice(0)) j.resolve(null); });
    }
    const job = { cmd, resolve };
    pcQueue.push(job);
    setTimeout(() => { const k = pcQueue.indexOf(job); if (k >= 0) { pcQueue.splice(k, 1); resolve(null); } }, 12000);
    pcProc.stdin.write(JSON.stringify({ cmd, value }) + '\n');
    clearTimeout(pcIdle);
    pcIdle = setTimeout(() => { try { pcProc?.kill(); } catch {} }, 3 * 60 * 1000);
  });
}
// ───── Applications installées (« ouvre Steam ») ─────
// Liste du menu Démarrer (Windows : applis de bureau, Microsoft Store, jeux), du dossier Applications (macOS)
// ou des raccourcis .desktop (Linux), gardée 10 min.
let appIndex = { at: 0, list: [], loading: null };
function installedApps(force = false) {
  if (!force && appIndex.list.length && Date.now() - appIndex.at < 10 * 60 * 1000) return Promise.resolve(appIndex.list);
  if (appIndex.loading) return appIndex.loading;
  appIndex.loading = pcCmd('apps-list').then((r) => {
    const list = (r?.apps || [])
      .filter((a) => a && a.n && a.id && !/^(https?:|mailto:)/i.test(a.id) && !/_crx_|--app-id/i.test(a.id)   // ni liens web, ni « applis » de Chrome/Edge
        && !/(uninstall|desinstall|désinstall|readme|lisez|aide|help|support|documentation|manual|release notes)/i.test(a.n))
      .map((a) => ({ name: a.n, id: a.id, key: voiceCmd.norm(a.n) }));
    appIndex = { at: Date.now(), list, loading: null };
    return list;
  }).catch(() => { appIndex.loading = null; return []; });
  return appIndex.loading;
}
function appScore(key, q) {
  if (!key || !q) return 0;
  if (key === q) return 100;
  const bare = key.replace(/\b(app|application|launcher|client|desktop|for windows|pour windows)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (bare === q) return 95;
  if (key.startsWith(q + ' ')) return 80;
  const qw = q.split(' '), kw = key.split(' ');
  if (qw.every((w) => kw.includes(w))) return 60 + 10 * qw.length / kw.length;
  if (q.length >= 4 && key.includes(q)) return 40;
  return 0;
}
async function findInstalledApp(name, { strict = false } = {}) {
  const q = voiceCmd.norm(name).replace(/^(l |la |le |les |mon |ma |mes )/, '').trim();
  if (q.length < 2) return null;
  let best = null, bestScore = 0;
  for (const a of await installedApps()) {
    const s = appScore(a.key, q);
    if (s > bestScore || (s === bestScore && best && a.name.length < best.name.length)) { best = a; bestScore = s; }
  }
  return bestScore >= (strict ? 60 : 40) ? best : null;
}
async function openInstalledApp(name, opts) {
  const a = await findInstalledApp(name, opts);
  if (!a) return null;
  if (process.env.NEXA_SMOKE) { console.log('APP', JSON.stringify(a.name), a.id); return { ok: true, name: a.name }; }   // tests : on n'ouvre rien
  const r = await pcCmd('app-id', a.id);
  return r?.ok ? { ok: true, name: a.name } : null;
}

// ───── Trouver un site à partir de son nom (« ouvre le site de la SNCF ») ─────
async function findSite(q) {
  const n = voiceCmd.norm(q).replace(/^(le |la |les |l ')?(site|page|appli|application)( web| internet)?( officiel(le)?)?( de| du| des| d ')?( la| le| les| l ')?\s*/, '').trim();
  if (!n) return null;
  const words = n.split(' ');
  const hit = (title, url) => { const t = voiceCmd.norm(title + ' ' + url); return words.every((w) => t.includes(w)); };
  for (const s of settings.data.shortcuts || []) if (hit(s.title, s.url)) return s.url;
  for (const b of bookmarks.data) if (hit(b.title || '', b.url)) return b.url;
  const seen = new Map();
  for (let i = history.data.length - 1; i >= 0 && i > history.data.length - 4000; i--) {
    const h = history.data[i];
    if (!hit(h.title || '', h.url)) continue;
    try { const o = new URL(h.url).origin; seen.set(o, (seen.get(o) || 0) + 1); } catch {}
  }
  const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 2) return best[0] + '/';
  // sinon : premier résultat du web (« j'ai de la chance » de DuckDuckGo)
  return 'https://duckduckgo.com/?q=' + encodeURIComponent('!ducky ' + n + ' site officiel');
}

// ───── « Hey Nexa » : écoute en continu (dans l'interface), transcription locale ─────
let wakeBusy = false, wakeCooldown = 0;
const WAKE_RE = /(?:^|\b(?:hey|he|eh|et|ok|okay|dis|hep|allo|ah|oh|hé|e)\s+)(?:nexa|nexxa|nexah|nexas|nex a|next a|n x a|nexta|nessa|nexo)\b/;
const perfOn = () => settings?.data?.perf === true;          // mode Performance (voir setPerf)
const voiceOff = () => settings.data.voiceOff === true || perfOn();   // assistant vocal entièrement coupé (économie de RAM)
function wakeWanted() { return !voiceOff() && settings.data.wake !== false && useWhisper(); }
function pushWake() {
  const on = wakeWanted();
  ai.whisper.setKeep(on);
  if (on) ai.whisper.ensure().catch(() => {});
  if (on && plat.MAC) systemPreferences.askForMediaAccess('microphone').catch(() => {});
  for (const W of wins) if (!W.win.isDestroyed()) W.win.webContents.send('wake', { on, paused: !!assistantView && W === cur, off: voiceOff() });
}
// Coupe / rallume tout l'assistant vocal : « Hey Nexa », Whisper (≈ 300 Mo), la voix Piper, le micro
async function setVoiceOff(off) {
  if (!off && perfOn()) { toast('Mode Performance actif : l’assistant vocal reste coupé'); return { off: true, perf: true, before: 0, after: 0, freed: 0 }; }
  const before = await refreshMemory(true);
  settings.data.voiceOff = !!off;
  settings.save();
  if (off) {
    if (assistantView) hideAssistant();
    try { voiceStop(true); } catch {}
    stopPiper();
    ai.whisper.setKeep(false);
    ai.whisper.stop();
  }
  pushWake();
  pushState();
  await new Promise((r) => setTimeout(r, off ? 1500 : 300));
  const after = await refreshMemory(true);
  return { off: voiceOff(), before, after, freed: Math.max(0, before - after) };
}
// ───── Mode Performance : l'essentiel du navigateur, rien de ce qui tourne en plus ─────
// Coupé tout de suite : assistant vocal (Whisper ≈ 300 Mo, voix Piper, micro de « Hey Nexa »), bruitages,
// animation d'ouverture. Plus serré : onglets endormis après 3 min (1 min s'ils dépassent 250 Mo), palette
// et traduction hors ligne libérées 15-20 s après usage. Au prochain lancement : ni cache précédent/suivant,
// ni préchargement (PERF_AT_START). Restent : pages, bloqueur de pubs (il allège les pages), sécurité, VPN.
async function setPerf(on) {
  on = !!on;
  if (process.env.NEXA_SMOKE) console.log('PERF set', on, new Error().stack.split('\n').slice(2, 6).map((x) => x.trim()).join(' | '));
  const before = await refreshMemory(true);
  settings.data.perf = on;
  settings.flush();
  translator?.setIdle?.(on ? 20000 : 120000);
  if (on) {
    if (assistantView) hideAssistant();
    try { voiceStop(true); } catch {}
    stopPiper();
    ai.whisper.setKeep(false);
    ai.whisper.stop();
    translator?.stopIdle?.();
    if (paletteView && !paletteOpen) { clearTimeout(paletteIdle); paletteView.webContents.close(); paletteView = null; }
    discardIdleTabs(false);
  }
  pushWake();
  pushState();
  await new Promise((r) => setTimeout(r, on ? 1500 : 300));
  const after = await refreshMemory(true);
  const r = { ...perfInfo(), before, after, freed: Math.max(0, before - after) };
  if (process.env.NEXA_SMOKE) console.log('PERF', JSON.stringify(r));
  return r;
}
const perfInfo = () => ({ perf: perfOn(), restart: perfOn() !== PERF_AT_START });
function relaunchNexa() {
  settings.flush();
  app.relaunch();
  app.quit();
}

async function onWakeAudio(wav) {
  if (!wakeWanted() || assistantView || wakeBusy || Date.now() < wakeCooldown) return;
  wakeBusy = true;
  try {
    const text = await ai.transcribe(Buffer.from(wav), { prompt: 'Hey Nexa ! Nexa, ouvre YouTube.', signalMs: 8000 });
    const t = voiceCmd.norm(text);
    if (process.env.NEXA_SMOKE) console.log('WAKE heard', JSON.stringify(text));
    const m = WAKE_RE.exec(t);
    if (!m || assistantView) return;
    wakeCooldown = Date.now() + 2500;
    let rest = text.replace(/^[\s\S]*?\bne?x+t?\s?a\w*[\s,.!?]*/i, '').trim();
    if (win.isMinimized()) win.restore();
    if (rest.split(/\s+/).filter(Boolean).length >= 2) {
      // une commande dans la foulée : on relit la phrase avec tout le vocabulaire (plus juste)
      const full = await ai.transcribe(Buffer.from(wav)).catch(() => '');
      const r2 = full.replace(/^[\s\S]*?\bne?x+t?\s?a\w*[\s,.!?]*/i, '').trim();
      if (r2.split(/\s+/).filter(Boolean).length >= 2) rest = r2;
      if (process.env.NEXA_SMOKE) console.log('WAKE command', JSON.stringify(rest));
      ensureAssistant();
      assistantSend({ state: 'thinking', chime: true, hint: false });
      runVoiceCommand(rest);
    } else {
      startAssistant({ chime: true });
    }
  } catch {} finally { wakeBusy = false; }
}

// ───── Mises à jour : annoncées au démarrage (copiées par bootstrap.js) ─────
function announceUpdate() {
  const b = global.nexaBoot;
  if (!b) return;
  const later = settings.data.introDelay || (settings.data.intro === false || process.env.NEXA_SMOKE ? 600 : 3200);
  if (b.updated) setTimeout(() => { toast(`Nexa est à jour : version ${b.updated.to}`); sfx('done'); }, later);
  if (b.fullUpdate && settings.data.skipSetup !== b.fullUpdate.version) {
    setTimeout(async () => {
      const r = await dialog.showMessageBox(win, {
        type: 'info', title: 'Mise à jour de Nexa', icon: ICON,
        message: `Nexa ${b.fullUpdate.version} est prête`,
        detail: "Cette version change le moteur du navigateur : elle doit passer par l'installateur une fois. Tes onglets, notes et réglages sont conservés.",
        buttons: ['Installer maintenant', 'Plus tard', 'Ignorer cette version'], defaultId: 0, cancelId: 1,
      });
      if (r.response === 0 && b.fullUpdate.setup && fs.existsSync(b.fullUpdate.setup)) { shell.openPath(b.fullUpdate.setup); setTimeout(() => app.quit(), 800); }
      else if (r.response === 2) { settings.data.skipSetup = b.fullUpdate.version; settings.save(); }
    }, later + 800);
  } else setTimeout(() => checkGithubUpdate().catch(() => {}), later + 4000);
}

// ───── Mises à jour pour tout le monde : nouvelle version publiée sur GitHub ─────
// (le PC de développement reçoit déjà les siennes par release/update ; ici, les autres installations)
const RELEASES_API = 'https://api.github.com/repos/nexa-browser/Nexa/releases/latest';
const verCmp = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
const setupAssetName = () => (process.platform === 'win32' ? 'Nexa-Setup.exe'
  : process.platform === 'darwin' ? `Nexa-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg` : 'Nexa-linux.AppImage');
async function checkGithubUpdate({ force = false } = {}) {
  const b = global.nexaBoot || {};
  const testing = !!process.env.NEXA_SMOKE;
  if (testing ? !force : !app.isPackaged) return null;
  if (!force && b.info?.updateDir && fs.existsSync(b.info.updateDir)) return null;   // PC de développement
  const now = Date.now();
  if (!force && now - (settings.data.ghCheckAt || 0) < 20 * 3600e3) return null;   // une fois par jour au plus
  settings.data.ghCheckAt = now; settings.save();
  let rel;
  try {
    const r = await net.fetch(RELEASES_API, { headers: { 'User-Agent': 'Nexa', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    rel = await r.json();
  } catch { return null; }
  const latest = String(rel?.tag_name || '').replace(/^v/i, '');
  const running = b.version || app.getVersion();
  const asset = (rel.assets || []).find((x) => x.name === setupAssetName());
  const res = { latest, running, newer: !!latest && verCmp(latest, running) > 0, asset: asset?.name || null };
  if (testing) { console.log('GHUPDATE', JSON.stringify(res)); return res; }
  if (!res.newer || settings.data.skipSetup === latest || !win || win.isDestroyed()) return res;
  const r = await dialog.showMessageBox(win, {
    type: 'info', title: 'Mise à jour de Nexa', icon: ICON,
    message: `Nexa ${latest} est disponible`,
    detail: "Nexa télécharge le nouvel installateur : ouvre-le quand il est prêt. Tes onglets, notes et réglages sont conservés.",
    buttons: ['Télécharger', 'Plus tard', 'Ignorer cette version'], defaultId: 0, cancelId: 1,
  });
  if (r.response === 0) {
    if (asset?.browser_download_url) mainSession.downloadURL(asset.browser_download_url);
    else createTab(rel.html_url || 'https://github.com/nexa-browser/Nexa/releases/latest');
  } else if (r.response === 2) { settings.data.skipSetup = latest; settings.save(); }
  return res;
}

// ───── Plafond de mémoire : au-delà, les onglets inactifs les plus anciens s'endorment ─────
// Mémoire « comme le Gestionnaire des tâches » : ensemble de travail PRIVÉ de Nexa et de tous
// ses processus enfants (pages, GPU, Whisper, voix, VPN). La somme des « working sets » d'Electron
// compte plusieurs fois la mémoire partagée (≈ 2× trop).
const chromiumPrivateKB = () => { let kb = 0; for (const m of app.getAppMetrics()) kb += m.memory?.privateBytes || m.memory?.workingSetSize || 0; return kb; };
let memCache = { mb: 0, at: 0, ratio: 0.66 }, memHelper = null, memQueue = [], memIdle = null;
const MEM_PS = (root) => `$r=${root};$a=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId;$s=@{$r=1};do{$n=$s.Count;foreach($p in $a){if($s.ContainsKey([int]$p.ParentProcessId) -and -not $s.ContainsKey([int]$p.ProcessId)){$s[[int]$p.ProcessId]=1}}}while($s.Count -ne $n);$s.Remove([int]$PID);foreach($p in $a){if([int]$p.ParentProcessId -eq $PID){$s.Remove([int]$p.ProcessId)}};$t=0;foreach($q in (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property IDProcess,WorkingSetPrivate)){if($s.ContainsKey([int]$q.IDProcess)){$t+=$q.WorkingSetPrivate}};Write-Output "MEM:$t"`;
function memQuery() {
  return new Promise((resolve) => {
    if (!plat.WIN) return plat.memTreeBytes(process.pid).then(resolve, () => resolve(null));
    if (!memHelper) {
      try {
        memHelper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
        let buf = '';
        memHelper.stdout.setEncoding('utf8');
        memHelper.stdout.on('data', (d) => {
          buf += d;
          let m;
          while ((m = /MEM:(\d+)/.exec(buf))) { buf = buf.slice(m.index + m[0].length); const cb = memQueue.shift(); cb?.(Number(m[1])); }
        });
        memHelper.on('exit', () => { memHelper = null; memQueue.splice(0).forEach((cb) => cb(null)); });
      } catch { memHelper = null; return resolve(null); }
    }
    const timer = setTimeout(() => { const i = memQueue.indexOf(done); if (i >= 0) memQueue.splice(i, 1); resolve(null); }, 8000);
    const done = (v) => { clearTimeout(timer); resolve(v); };
    memQueue.push(done);
    try { memHelper.stdin.write(MEM_PS(process.pid) + '\n'); } catch { done(null); }
    // pas de processus qui traîne : on le ferme après 45 s sans demande
    clearTimeout(memIdle); memIdle = setTimeout(() => { try { memHelper?.kill(); } catch {} memHelper = null; }, perfOn() ? 5000 : 45000);
  });
}
// La vraie mesure coûte ~1 s de travail à Windows : au plus une par minute (ou à la demande).
// Entre deux, on extrapole depuis les compteurs d'Electron, calibrés sur la dernière mesure.
async function refreshMemory(force = false) {
  // mode Performance : vraie mesure toutes les 5 min seulement (le PowerShell de mesure pèse ≈ 30 Mo)
  if (!force && Date.now() - memCache.at < (perfOn() ? 300000 : 60000)) return memoryUsedMB();
  const kb = chromiumPrivateKB();
  const bytes = await memQuery();
  if (bytes > 0) memCache = { mb: Math.round(bytes / 1048576), at: Date.now(), ratio: kb ? bytes / 1024 / kb : memCache.ratio, kb };
  return memoryUsedMB();
}
function memoryUsedMB() {
  if (!memCache.at) return Math.round(chromiumPrivateKB() / 1024 * 0.63);
  return Math.max(0, Math.round(memCache.mb + (chromiumPrivateKB() - memCache.kb) / 1024 * 0.63));   // ≈ part privée réellement en RAM
}
let ramWarned = 0;
async function enforceRamLimit() {
  const lim = Number(settings.data.ramLimit) || 0;
  if (!lim) return 0;
  let used = memoryUsedMB(), n = 0;
  if (used <= lim) return 0;
  used = await refreshMemory();
  if (used <= lim) return 0;
  const candidates = [...tabs.values()]
    .filter((t) => t.wc && !isShown(t) && !t.audible)
    .sort((a, b) => a.lastActive - b.lastActive);
  for (const t of candidates) {
    if (used <= lim * 0.92) break;
    const before = t.wc.getOSProcessId?.();
    const m = app.getAppMetrics().find((x) => x.pid === before);
    if (discardTab(t)) { n++; used -= Math.round((m?.memory?.workingSetSize || 120000) / 1024); }
  }
  // Whisper tourne à part : on le libère aussi si on dépasse encore
  if (used > lim && !assistantView && !voiceListening) ai.whisper.stop();
  // moteur de traduction hors ligne inactif : libéré aussi (il redémarre en 1 à 2 s si besoin)
  if (used > lim) translator?.stopIdle?.();
  if (n) pushState();
  if (used > lim * 1.1 && Date.now() - ramWarned > 10 * 60 * 1000 && !n) {
    ramWarned = Date.now();
    toast(`Nexa utilise ${used} Mo, au-dessus de ta limite de ${lim} Mo (l'onglet affiché ne peut pas être endormi)`);
  }
  return n;
}

// ───── Stockage : caches plafonnés et ménage automatique ─────
// taille d'un dossier, sans bloquer l'interface
async function dirSize(d) {
  let entries;
  try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return 0; }
  const sizes = await Promise.all(entries.map((e) => {
    const p = path.join(d, e.name);
    return e.isDirectory() ? dirSize(p) : fs.promises.stat(p).then((st) => st.size, () => 0);
  }));
  return sizes.reduce((a, b) => a + b, 0);
}
const profileDir = () => path.join(app.getPath('userData'), 'Partitions', 'nexa');
async function storageInfo() {
  const p = profileDir(), u = app.getPath('userData');
  const sum = async (list) => (await Promise.all(list.map(dirSize))).reduce((a, b) => a + b, 0);
  const [cache, sites, total] = await Promise.all([
    sum([...['Cache', 'Code Cache', 'GPUCache'].map((d) => path.join(p, d)), ...['GrShaderCache', 'ShaderCache', 'GPUCache', 'Cache', 'Code Cache', 'DawnGraphiteCache', 'DawnWebGPUCache'].map((d) => path.join(u, d))]),
    sum(['Service Worker', 'IndexedDB', 'Local Storage'].map((d) => path.join(p, d))),
    dirSize(u),
  ]);
  return { cacheMB: Math.round(cache / 1048576), sitesMB: Math.round(sites / 1048576), totalMB: Math.round(total / 1048576) };
}
async function storageClean() {
  // vide les caches (pages, scripts compilés, cache hors ligne des sites) — pas les connexions ni les mots de passe
  for (const s of [mainSession, session.defaultSession]) {
    if (!s) continue;
    await s.clearCache().catch(() => {});
    await s.clearCodeCaches({}).catch(() => {});
  }
  await mainSession?.clearStorageData({ storages: ['cachestorage', 'shadercache'] }).catch(() => {});
  return storageInfo();
}
async function tidyStorage() {
  const u = app.getPath('userData'), p = profileDir();
  // fichiers d'anciennes versions
  for (const f of ['adblock-engine.bin']) { try { fs.rmSync(path.join(u, f), { force: true }); } catch {} }
  try { fs.rmSync(path.join(u, 'Crashpad', 'reports'), { recursive: true, force: true }); } catch {}
  // scripts compilés et caches hors ligne des sites : plafonnés
  if (await dirSize(path.join(p, 'Code Cache')) > 150 * 1048576) await mainSession?.clearCodeCaches({}).catch(() => {});
  if (await dirSize(path.join(p, 'Service Worker', 'CacheStorage')) > 300 * 1048576) await mainSession?.clearStorageData({ storages: ['cachestorage'] }).catch(() => {});
}

// ───── DNS chiffré (DNS over HTTPS) : le fournisseur d'accès et le Wi-Fi ne voient plus les sites visités ─────
// Quad9 bloque en plus les domaines malveillants connus. Mode « automatique » : retour au DNS normal si bloqué.
function applySecureDns() {
  try {
    app.configureHostResolver(settings.data.secureDns === false ? { secureDnsMode: 'off' }
      : { secureDnsMode: 'automatic', secureDnsServers: ['https://dns.quad9.net/dns-query', 'https://cloudflare-dns.com/dns-query'] });
  } catch (e) { console.error('DNS chiffré indisponible :', e.message); }
}

// ───── Libérer la mémoire ─────
async function freeMemory() {
  const before = await refreshMemory(true);
  const slept = [];
  const n = discardIdleTabs(true, slept);
  // petite onde sur les onglets qui viennent de s'endormir, dans la barre de leur fenêtre
  for (const W of wins) {
    const ids = slept.filter((t) => t.W === W).map((t) => t.id);
    if (ids.length && !W.win.isDestroyed()) W.win.webContents.send('tabs-slept', ids);
  }
  if (!voiceListening && !wakeWanted()) ai.whisper.stop();
  if (pcProc) { try { pcProc.kill(); } catch {} }
  await new Promise((r) => setTimeout(r, 1800));   // le temps que Windows récupère la mémoire
  const after = await refreshMemory(true);
  pushState();
  return { before, after, freed: Math.max(0, before - after), tabs: n };
}

// ───── Extensions Chrome (comme Opera GX) ─────
// chrome.tabs / action / contextMenus… via electron-chrome-extensions ; installation depuis le Chrome Web Store.
const WEB_STORE = 'https://chromewebstore.google.com/';
async function setupExtensions() {
  try {
    const { ElectronChromeExtensions } = require('electron-chrome-extensions');
    const { installChromeWebStore } = require('electron-chrome-web-store');
    extensions = new ElectronChromeExtensions({
      session: mainSession,
      createTab: async (d) => {
        const t = createTab(d.url || HOME_URL, { background: d.active === false, afterActive: true });
        if (!t.wc) mountTab(t);
        return [t.wc, win];
      },
      selectTab: (wc) => { const t = wcToTab.get(wc.id); if (t) activateTab(t.id); },
      removeTab: (wc) => { if (extQuiet) return; const t = wcToTab.get(wc.id); if (t) closeTab(t.id); },
      createWindow: async (d) => createWindow({ url: [].concat(d.url || [])[0] || HOME_URL }).win,
    });
    // le bouton d'extensions de la barre (preload généré) et ses icônes (crx://)
    ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);
    session.defaultSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'preload-actions.js') });
    // popups des extensions : même style que Nexa (coins arrondis gérés par l'extension)
    extensions.on('browser-action-popup-created', (popup) => { try { popup.browserWindow?.setBackgroundColor?.(theme().panel); } catch {} });
    watchDisabledExtensions();
    await installChromeWebStore({
      session: mainSession,
      autoUpdate: true,
      beforeInstall: async (d) => {
        if (process.env.NEXA_SMOKE) { console.log('EXT demande', d.id, d.localizedName); return { action: 'deny' }; }
        const perms = [...(d.manifest.permissions || []), ...(d.manifest.host_permissions || [])].filter((x) => typeof x === 'string');
        const broad = perms.some((x) => /<all_urls>|^\*:\/\/\*|^https?:\/\/\*\//.test(x));
        const { response } = await dialog.showMessageBox(win, {
          type: 'question', buttons: ['Ajouter', 'Annuler'], defaultId: 0, cancelId: 1, icon: d.icon,
          title: 'Ajouter une extension', message: `Ajouter « ${d.localizedName} » à Nexa ?`,
          detail: broad ? 'Elle pourra lire et modifier les données de tous les sites que tu visites.' : perms.length ? `Autorisations : ${perms.slice(0, 6).join(', ')}` : 'Aucune autorisation particulière.',
        });
        if (response === 0) setTimeout(() => { toast(`Extension ajoutée : ${d.localizedName}`); sfx('done'); pushState(); }, 800);
        return { action: response === 0 ? 'allow' : 'deny' };
      },
    });
    // après celui de la bibliothèque : il s'appuie sur ce qu'elle expose
    mainSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'preload-store.js') });
  } catch (e) {
    console.error('Extensions indisponibles :', e.message);
    extensions = null;
  }
}
function extensionList() {
  try { return mainSession.extensions.getAllExtensions().filter((x) => x.manifest?.manifest_version); } catch { return []; }
}
// Extensions désactivées : déchargées (fichiers conservés), mémorisées dans settings.extDisabled
const extDisabled = () => (settings.data.extDisabled && typeof settings.data.extDisabled === 'object' ? settings.data.extDisabled : (settings.data.extDisabled = {}));
function watchDisabledExtensions() {
  // une extension désactivée qui se recharge toute seule (démarrage, mise à jour automatique) est aussitôt déchargée
  mainSession.extensions.on('extension-loaded', (_e, x) => {
    if (extDisabled()[x.id]) setImmediate(() => { try { mainSession.extensions.removeExtension(x.id); } catch {} });
  });
  for (const id of Object.keys(extDisabled())) { try { if (mainSession.extensions.getExtension(id)) mainSession.extensions.removeExtension(id); } catch {} }
}
async function setExtensionEnabled(x, on) {
  const off = extDisabled();
  if (!on) {
    off[x.id] = { name: x.name, path: x.path, version: x.version };
    settings.save();
    try { mainSession.extensions.removeExtension(x.id); } catch {}
    toast(`${x.name} désactivée`); sfx('close');
  } else {
    const info = off[x.id];
    delete off[x.id];
    settings.save();
    try {
      const ext = await mainSession.extensions.loadExtension(info.path, { allowFileAccess: false });
      if (ext?.manifest?.manifest_version === 3 && ext.manifest.background?.service_worker) {
        await mainSession.serviceWorkers.startWorkerForScope(`chrome-extension://${ext.id}`).catch(() => {});
      }
      toast(`${x.name} réactivée`); sfx('open');
    } catch (e) {
      off[x.id] = info; settings.save();
      toast(`Impossible de réactiver ${x.name}`);
    }
  }
  pushState();
}
function showExtensionsMenu(pos) {
  const list = extensionList().map((x) => ({ x, on: true }));
  for (const [id, info] of Object.entries(extDisabled())) if (!list.some((e) => e.x.id === id)) list.push({ x: { id, name: info.name, path: info.path, version: info.version, manifest: {} }, on: false });
  list.sort((a, b) => a.x.name.localeCompare(b.x.name, 'fr'));
  const t = [
    ...(list.length ? list.map(({ x, on }) => ({
      label: on ? x.name : `${x.name} (désactivée)`,
      submenu: [
        { label: 'Activée', type: 'checkbox', checked: on, click: () => setExtensionEnabled(x, !on) },
        { type: 'separator' },
        { label: 'Options', enabled: on && !!(x.manifest.options_page || x.manifest.options_ui?.page), click: () => createTab(`${x.url}${x.manifest.options_ui?.page || x.manifest.options_page}`) },
        { label: 'Voir sur le Chrome Web Store', click: () => createTab(`${WEB_STORE}detail/${x.id}`) },
        { type: 'separator' },
        { label: 'Retirer de Nexa', click: () => removeExtension(x) },
      ],
    })) : [{ label: 'Aucune extension pour l\'instant', enabled: false }]),
    { type: 'separator' },
    { label: 'Trouver des extensions (Chrome Web Store)…', click: () => createTab(WEB_STORE) },
  ];
  Menu.buildFromTemplate(t).popup({ window: win, x: Math.round(pos?.x ?? 0), y: Math.round(pos?.y ?? 0) });
}
async function removeExtension(x) {
  const { response } = await dialog.showMessageBox(win, { type: 'question', buttons: ['Retirer', 'Annuler'], defaultId: 0, cancelId: 1, message: `Retirer « ${x.name} » ?` });
  if (response !== 0) return;
  if (extDisabled()[x.id]) { delete extDisabled()[x.id]; settings.save(); }
  try { await require('electron-chrome-web-store').uninstallExtension(x.id, { session: mainSession }); }
  catch { try { mainSession.extensions.removeExtension(x.id); } catch {} }
  toast(`${x.name} retirée`); sfx('close'); pushState();
}

// ───── Thème du navigateur ─────
function applyUiTheme() {
  nativeTheme.themeSource = settings.data.uiTheme || 'dark';
  const t = theme();
  BG = t.bg; PAGE_BG = t.page;
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(BG);
  if (!plat.MAC) try { win.setTitleBarOverlay({ color: BG, symbolColor: t.sym, height: STRIP_H }); } catch {}
  for (const tab of tabs.values()) if (tab.view) try { tab.view.setBackgroundColor(PAGE_BG); } catch {}
  try { assistantView?.setBackgroundColor(t.panel); paletteView?.setBackgroundColor(t.panel); } catch {}
}

// ───── Personnalisation (panneau de la page d'accueil) ─────
const PREF_KEYS = ['name', 'hideFacts', 'hideOtd', 'sounds', 'soundVolume', 'soundOff', 'intro', 'wake', 'whisper', 'ramLimit', 'uiTheme', 'httpsFirst', 'cleanLinks', 'safeBrowsing', 'secureDns'];
function prefsGet() {
  const d = settings.data;
  return {
    name: d.name || '', hideFacts: !!d.hideFacts, hideOtd: !!d.hideOtd,
    sounds: d.sounds !== false, soundVolume: d.soundVolume ?? 0.55, soundOff: d.soundOff || [],
    intro: d.intro !== false, wake: d.wake !== false, whisper: d.whisper !== false, uiTheme: d.uiTheme || 'dark',
    httpsFirst: d.httpsFirst !== false, cleanLinks: d.cleanLinks !== false, safeBrowsing: d.safeBrowsing !== false, secureDns: d.secureDns !== false, dangerLists: shield.listCount,
    ramLimit: Number(d.ramLimit) || 0, totalRam: Math.round(os.totalmem() / 1048576), ramUsed: memoryUsedMB(),
    aiStatus: ai.status(), version: nexaVersion(), ...perfInfo(),
  };
}
function prefsSet(patch) {
  if (!patch || typeof patch !== 'object') return prefsGet();
  const d = settings.data;
  for (const k of PREF_KEYS) {
    if (!(k in patch)) continue;
    let v = patch[k];
    if (k === 'name') v = String(v || '').replace(/[<>{}]/g, '').trim().slice(0, 30);
    else if (k === 'soundVolume') v = Math.max(0, Math.min(1, Number(v) || 0));
    else if (k === 'uiTheme') v = ['dark', 'light', 'system'].includes(v) ? v : 'dark';
    else if (k === 'ramLimit') v = Math.max(0, Math.min(65536, Math.round(Number(v) || 0)));
    else if (k === 'soundOff') v = Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 20) : [];
    else v = !!v;
    d[k] = v;
  }
  settings.save();
  if ('sounds' in patch || 'soundVolume' in patch || 'soundOff' in patch) pushState();
  if ('wake' in patch || 'whisper' in patch) pushWake();
  if ('whisper' in patch && !d.whisper) ai.whisper.stop();
  if ('ramLimit' in patch) setTimeout(enforceRamLimit, 300);
  if ('uiTheme' in patch) applyUiTheme();
  if ('secureDns' in patch) applySecureDns();
  return prefsGet();
}

function setupOverlayIpc() {
  ipcMain.handle('overlay:invoke', (e, cmd) => {
    if (cmd === 'palette-data' && paletteView && e.sender === paletteView.webContents) return paletteData();
    return null;
  });
  ipcMain.on('overlay', (e, cmd, arg) => {
    if (cmd === 'intro-done' && introView && e.sender === introView.webContents) return endIntro();
    if (peekShade && e.sender === peekShade.webContents) return onPeekMessage(cmd, arg);
    if (typeof onPaletteMessage === 'function') onPaletteMessage(e, cmd, arg);
  });
}

function setupAssistantIpc() {
  ipcMain.on('assistant', (e, cmd, arg) => {
    if (!assistantView || e.sender !== assistantView.webContents) return;
    if (cmd === 'listen') startAssistant();
    else if (cmd === 'close') stopAssistant();
    else if (cmd === 'spoken') {
      if (voiceListening) return;
      // Conversation : si Nexa vient de poser une question, il écoute la réponse
      if (lastReplyAsks) { lastReplyAsks = false; startAssistant({ followUp: true }); return; }
      scheduleHide(4000);
    }
    else if (cmd === 'open-link' && typeof arg === 'string' && /^https?:/.test(arg)) navigate(arg);
    else if (cmd === 'resize') { assistantH = Math.max(84, Math.min(360, Number(arg) || 96)); layoutAssistant(); }
    else if (cmd === 'open-speech-settings') shell.openExternal('ms-settings:privacy-speech');
    else if (cmd === 'open-sound-settings') shell.openExternal('ms-settings:sound');
    else if (cmd === 'mic-partial' && arg && typeof arg === 'object') {
      const L = listenState;
      if (!L || !L.whisper || arg.id !== L.id || L.done || L.busy || !(arg.wav instanceof ArrayBuffer)) return;
      L.busy = true;
      ai.transcribe(Buffer.from(arg.wav), { signalMs: 8000 })
        .then((t) => { if (t && !L.done && listenState === L) assistantSend({ partial: t }); })
        .catch(() => {}).finally(() => { L.busy = false; });
    }
    else if (cmd === 'mic' && arg && typeof arg === 'object') {
      const L = listenState;
      if (!L || arg.id !== L.id || L.done) return;
      const wav = arg.wav instanceof ArrayBuffer ? arg.wav : (arg.pcm instanceof ArrayBuffer ? arg.pcm : null);
      if (L.whisper) {
        if (process.env.NEXA_SMOKE) console.log('MIC', JSON.stringify({ spoke: !!arg.spoke, peak: Number(arg.peak || 0).toFixed(4), error: arg.error || '', bytes: wav?.byteLength || 0 }));
        return whisperFinal(L, { spoke: !!arg.spoke, peak: Number(arg.peak) || 0, error: arg.error ? String(arg.error) : '', wav });
      }
      L.audio = { spoke: !!arg.spoke, peak: Number(arg.peak) || 0, error: arg.error ? String(arg.error) : '', pcm: wav };
      if (process.env.NEXA_SMOKE) console.log('MIC', JSON.stringify({ spoke: L.audio.spoke, peak: L.audio.peak.toFixed(4), error: L.audio.error, bytes: L.audio.pcm?.byteLength || 0 }));
      if (L.winrt === '') decideAudio(L);
    }
  });
}

// ─────────────────────────── Démarrage ───────────────────────────
process.on('unhandledRejection', (e) => {
  if (!String(e?.message || e).includes('Script failed to execute')) console.error(e);
});

const pendingOpen = [];
let defaultAskShown = false;   // carte « navigateur par défaut » déjà montrée pendant ce lancement   // liens reçus avant l'ouverture de la fenêtre
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Lien ou fichier ouvert depuis une autre application alors que Nexa tourne déjà
  const openExternalTargets = (urls) => {
    if (!urls.length) return;
    if (!win || win.isDestroyed()) { pendingOpen.push(...urls); return; }
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    urls.forEach((u) => createTab(u));
  };
  app.on('second-instance', (_e, argv) => openExternalTargets(defBrowser.targetsFromArgv(argv.slice(1))));
  // macOS : liens et fichiers arrivent par événements (parfois avant que Nexa soit prêt)
  app.on('open-url', (e, url) => { e.preventDefault(); if (app.isReady() && win) openExternalTargets([url]); else pendingOpen.push(url); });
  app.on('open-file', (e, file) => { e.preventDefault(); const u = defBrowser.targetsFromArgv([file]); if (app.isReady() && win) openExternalTargets(u); else pendingOpen.push(...u); });

  app.whenReady().then(async () => {
    freshProfile = !fs.existsSync(path.join(app.getPath('userData'), 'settings.json'));
    settings = new JsonStore('settings.json', {
      adblock: true, blockedTotal: 0, popupsTotal: 0, name: '', shortcuts: DEFAULT_SHORTCUTS, lastSession: [],
    });
    // Le prénom n'est plus mis d'office : « Mahé » venait de l'ancien réglage par défaut
    // le sable était un fond d'écran (3.3.0) : c'est maintenant un effet à part, sur n'importe quel fond
    if (settings.data.wallpaper?.kind === 'sand') { settings.data.sandFx = { ...(settings.data.wallpaper.sand || {}), on: true }; settings.data.wallpaper.kind = 'none'; delete settings.data.wallpaper.sand; settings.save(); }
    if (!settings.data.nameChosen) { if (settings.data.name === 'Mahé') settings.data.name = ''; settings.data.nameChosen = true; settings.save(); }
    bookmarks = new JsonStore('bookmarks.json', []);
    history = new JsonStore('history.json', []);
    vaultLoadIndex().catch(() => {});
    wikiCache = new JsonStore('wiki-cache.json', { thumbs: {}, otd: null });
    notes = new JsonStore('notes.json', {
      pages: { 'bloc-notes': { title: 'Bloc-notes', html: '', strokes: [], paper: 'grid', updated: Date.now() } },
      days: {}, prefs: { school: false },
    });
    // ancien réglage « mode clair par site » → nouveau réglage clair/sombre
    if (!settings.data.siteScheme) { settings.data.siteScheme = {}; for (const h of settings.data.lightSites || []) settings.data.siteScheme[h] = 'light'; delete settings.data.lightSites; settings.save(); }

    Menu.setApplicationMenu(null);
    applyUiTheme();
    applySecureDns();
    shield.initLists(path.join(app.getPath('userData'), 'protection'), (u, o) => net.fetch(u, o)).then((n) => { if (process.env.NEXA_SMOKE) console.log('LISTES', n); });
    setInterval(() => shield.initLists(path.join(app.getPath('userData'), 'protection'), (u, o) => net.fetch(u, o)), 12 * 3600 * 1000);
    nativeTheme.on('updated', () => { if (settings.data.uiTheme === 'system') applyUiTheme(); });
    mainSession = session.fromPartition('persist:nexa');
    privateSession = session.fromPartition('nexa-private'); // en mémoire uniquement
    purgeSpaceTrash();
    vpn = vpnMod.create({
      dataDir: app.getPath('userData'),
      sessions: () => [...allSessions(), trSession].filter(Boolean),
      rules: settings.data.vpnRules || {},
      config: () => settings.data.vpn?.config,
      onTunnel: (kind, st) => {   // tunnel d'une règle par site prêt : on recharge les pages qui l'attendaient
        if (process.env.NEXA_SMOKE) console.log('TUNNEL', kind, JSON.stringify(st));
        if (st.status === 'on') {
          for (const t of tabs.values()) {
            if (!t.wc || t.private || !isWeb(t.url) || vpn.routeFor(hostOf(t.url)) !== kind) continue;
            if (t.error) t.wc.loadURL(t.url).catch(() => {}); else t.wc.reload();   // page d'erreur « bloquée » : on recharge l'adresse d'origine
          }
        } else if (st.status === 'error') toast(`VPN ${VPN_NAMES[kind]} (règle de site) : ${st.detail}`);
        pushState();
      },
      onState: (st) => {
        for (const t of tabs.values()) try { t.wc?.setWebRTCIPHandlingPolicy(st.mode !== 'off' || (isWeb(t.url) && vpn.routeFor(hostOf(t.url)) !== 'direct') ? 'disable_non_proxied_udp' : 'default_public_interface_only'); } catch {}
        if (process.env.NEXA_SMOKE) console.log('VPN', JSON.stringify(st));
        if (st.status === 'on') { toast(`VPN ${VPN_NAMES[st.mode]} actif${st.loc ? ' · sortie : ' + st.loc : ''}`); sfx('on'); }
        else if (st.status === 'error') { toast(`VPN : ${st.detail}`); sfx('error'); }
        pushState();
      },
    });
    setupSession(mainSession);
    setupSession(privateSession);
    setupIpc();
    setupAssistantIpc();
    setupOverlayIpc();
  setupTranslator();
    blockerReady = initBlocker();
    await setupExtensions();
    createWindow();

    // Mise en veille automatique des onglets inactifs
    setInterval(() => discardIdleTabs(false), 60 * 1000);
    setInterval(enforceRamLimit, 20 * 1000);
    setTimeout(tidyStorage, 90 * 1000); setInterval(tidyStorage, 6 * 3600 * 1000);
    if (settings.data.vpn?.mode && settings.data.vpn.mode !== 'off') setTimeout(() => vpn.start(settings.data.vpn.mode, { config: settings.data.vpn.config }), 300);
    loadTimetable();
    setTimeout(spaceAutoTick, 4000); setInterval(spaceAutoTick, 30 * 1000);

    // Mode test : NEXA_SMOKE=<dossier> capture l'interface puis quitte
    if (process.env.NEXA_SMOKE) runSmoke(process.env.NEXA_SMOKE);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  app.on('will-quit', () => { try { translator?.flush(); } catch {} ai.stopAll(); vpn?.shutdown(); try { pcProc?.kill(); } catch {} });
}

function runSmoke(dir) {
  const steps = (process.env.NEXA_SMOKE_URLS || '').split('|').filter(Boolean);
  const shot = async (name) => {
    try {
      if (assistantView) { try { fs.writeFileSync(path.join(dir, name + '-assistant.png'), (await assistantView.webContents.capturePage()).toPNG()); } catch {} }
      fs.writeFileSync(path.join(dir, name + '-ui.png'), (await win.webContents.capturePage()).toPNG());
      const t = activeTab();
      if (t?.wc) fs.writeFileSync(path.join(dir, name + '-page.png'), (await t.wc.capturePage()).toPNG());
      if (paletteView && paletteOpen) fs.writeFileSync(path.join(dir, name + '-palette.png'), (await paletteView.webContents.capturePage()).toPNG());
      console.log('SHOT', name, 'url=', t?.url, 'blocked=', t?.blocked, 'popups=', t?.popups, 'mem=', memoryUsageMB(), 'Mo');
    } catch (e) { console.log('SHOT FAIL', name, e.message); }
  };
  setTimeout(async () => {
    await shot('0-home');
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s === 'newtab') createTab();
      else if (s === 'discard') console.log('DISCARDED', discardIdleTabs(true));
      else if (s.startsWith('tab:')) activateTab(order[Number(s.slice(4))]);
      else if (s.startsWith('say:')) { ensureAssistant(); await runVoiceCommand(s.slice(4)); }
      else if (s === 'assistant') startAssistant();
      else if (s.startsWith('palette')) { if (paletteOpen) closePalette(); openPalette(s.slice(8)); }
      else if (s.startsWith('size:')) { const [w, h] = s.slice(5).split('x').map(Number); win.unmaximize(); win.setContentSize(w, h); await new Promise((r) => setTimeout(r, 400)); }
      else if (s === 'detach') { const b = win.getBounds(); try { detachTab(activeId, { x: b.x + 400, y: b.y + 300, dx: 30 }); } catch (e) { console.log('DETACH ERR', e.stack); } await new Promise((r) => setTimeout(r, 1500)); }
      else if (s === 'merge') { const b = wins[0].win.getContentBounds(); console.log('MERGE', wins.indexOf(cur), activeId, tabs.get(activeId)?.W === cur, JSON.stringify(b), wins.map((W) => W.win.isMinimized())); detachTab(activeId, { x: b.x + 300, y: b.y + 20, dx: 30 }); await new Promise((r) => setTimeout(r, 800)); }
      else if (s === 'ghupdate') await checkGithubUpdate({ force: true });
      else if (s.startsWith('lens:')) { console.log('LENS fichier', await searchImageFile(s.slice(5))); }
      else if (s.startsWith('hover:')) { const [x, y] = s.slice(6).split(',').map(Number); activeTab()?.wc?.sendInputEvent({ type: 'mouseMove', x, y }); }
      else if (s === 'mousepath') { const wc = activeTab()?.wc; for (let k = 0; k <= 30; k++) { wc?.sendInputEvent({ type: 'mouseMove', x: 200 + k * 25, y: 420 + Math.sin(k / 3) * 60 }); await new Promise((r) => setTimeout(r, 16)); } }
      else if (s.startsWith('lensimg:')) console.log('LENSIMG', await searchPageImage(activeTab(), s.slice(8)));
      else if (s === 'lenstab') { const t = activeTab(); console.log('LENSTAB', JSON.stringify({ n: order.length, url: t?.url?.slice(0, 120), title: t?.title, pending: !!t?.lensImg })); }
      else if (s === 'addrmenu') { console.log('ADDRMENU', JSON.stringify((await addressMenuTemplate({ sel: true })).filter((i) => i.label).map((i) => (i.enabled === false ? '(x) ' : '') + i.label))); }
      else if (s === 'addrpaste') {   // vrai Ctrl+V clavier dans la barre ; le presse-papiers de l'utilisateur est remis ensuite
        const fmts = (await clipboard.read().catch(() => [])).flatMap((i) => i.types);
        if (fmts.some((f) => f !== 'text/plain' && !/Chromium internal/.test(f))) console.log('ADDRPASTE ignoré (presse-papiers non texte)', fmts);
        else {
          const prevT = await clipboard.readText().catch(() => '');
          await clipboard.writeText('exemple-nexa.org/test');
          focusAddress(); await new Promise((r) => setTimeout(r, 300));
          for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? 'v' : 'V', modifiers: ['control'] });
          await new Promise((r) => setTimeout(r, 400));
          console.log('ADDRPASTE', JSON.stringify(await win.webContents.executeJavaScript("document.querySelector('#address').value")));
          await clipboard.writeText(prevT);
        }
      }
      else if (s === 'closewin') { console.log('CLOSEWIN'); win.close(); await new Promise((r) => setTimeout(r, 2500)); console.log('CLOSEWIN still alive', wins.length); }
      else if (s === 'orphan') {   // test : fenêtre détruite sans « close », puis fermeture d'un de ses onglets
        const t = [...tabs.values()].find((x) => x.W && x.W !== cur);
        if (!t) console.log('ORPHAN none');
        else { t.W.win.destroy(); await new Promise((r) => setTimeout(r, 400)); try { closeTab(t.id); activateTab(t.id); mountTab(t); console.log('ORPHAN OK gone=', !tabs.has(t.id)); } catch (e) { console.log('ORPHAN ERR', e.message); } }
      }
      else if (s === 'wins') { saveCtx(); console.log('WINS', wins.indexOf(cur), JSON.stringify(wins.map((W) => ({ active: tabs.get(W.activeId)?.url, tabs: W.order.map((id) => tabs.get(id)?.url), visible: W.win.isVisible(), views: W.win.contentView.children.length })))); }
      else if (s.startsWith('focus:')) useCtx(wins[Number(s.slice(6))]);
      else if (s === 'pin') togglePin(activeTab());
      else if (s.startsWith('siterule:')) { const [d, r] = s.slice(9).split('='); setSiteRule('https://' + d + '/', r); await new Promise((res) => setTimeout(res, 600)); }
      else if (s === 'routes') console.log('ROUTES', JSON.stringify({ rules: settings.data.vpnRules, tunnels: vpn.tunnels(), pac: vpn.proxyConfig() }));
      else if (s === 'cookies') console.log('COOKIES total=', settings.data.cookiesTotal || 0, 'page=', !!activeTab()?.cookieDoc);
      else if (s === 'split') toggleSplit();
      else if (s === 'splitnotes') splitInternal('notes');
      else if (s === 'splitplanning') splitInternal('planning');
      else if (s === 'splitswap') swapSplit();
      else if (s.startsWith('splitratio:')) { if (split) { split.ratio = Number(s.slice(11)); layout(); } }
      else if (s.startsWith('splittab:')) { const [r, l] = s.slice(9).split(',').map(Number); splitWith(order[r], order[l]); }
      else if (s.startsWith('splitclick:')) {   // vrai clic souris dans un panneau (L ou R)
        const t = tabs.get(s.endsWith('L') ? split?.a : split?.b);
        for (const type of ['mouseDown', 'mouseUp']) t?.wc?.sendInputEvent({ type, x: 120, y: 120, button: 'left', clickCount: 1 });
        await new Promise((r) => setTimeout(r, 300));
      }
      else if (s === 'splitstate') {
        const b = (id) => { const t = tabs.get(id); return t?.view ? { ...t.view.getBounds(), vis: t.view.getVisible(), url: t.url } : null; };
        console.log('SPLITSTATE', JSON.stringify({ split: split && { a: split.a, b: split.b, ratio: split.ratio }, active: activeId, activeUrl: activeTab()?.url, L: split && b(split.a), R: split && b(split.b), order, findOpen }));
      }
      else if (s.startsWith('shiftclick:') || s.startsWith('midclick:')) {   // vrai Maj+clic (ou clic molette) sur un lien de la page
        const mid = s.startsWith('mid'), sel = s.slice(mid ? 9 : 11);
        const wc = activeTab()?.wc;
        const r = await wc?.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
        if (r) for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: r.x, y: r.y, button: mid ? 'middle' : 'left', clickCount: 1, modifiers: mid ? [] : ['shift'] });
        await new Promise((res) => setTimeout(res, 1500));
      }
      else if (s === 'peekstate') console.log('PEEKSTATE', JSON.stringify(peek ? { url: peek.wc.getURL(), title: peek.wc.getTitle(), rect: peek.rect, view: peek.view.getBounds() } : null), 'tabs=', order.length, 'wins=', wins.length);
      else if (s === 'peektab') peekToTab();
      else if (s === 'peekdbg') console.log('PEEKDBG', JSON.stringify(await peekShade?.webContents.executeJavaScript('[document.body.className, document.getElementById("title").textContent, document.getElementById("host").textContent]').catch((e) => e.message)));
      else if (s === 'peeksplit') peekToTab({ splitRight: true });
      else if (s === 'peekesc') { for (const type of ['keyDown', 'keyUp']) peek?.wc.sendInputEvent({ type, keyCode: 'Escape' }); await new Promise((r) => setTimeout(r, 300)); }
      else if (s.startsWith('peek:')) openPeek(s.slice(5));
      else if (s.startsWith('shotall:')) {   // toutes les vues visibles de la fenêtre + leur position (assemblées hors de Nexa)
        const dir = path.join(process.env.NEXA_SMOKE, 'all-' + s.slice(8)); fs.mkdirSync(dir, { recursive: true });
        const list = [];
        let k = 0;
        for (const v of win.contentView.children) {
          if (!v.getVisible?.() || !v.webContents) continue;
          try { fs.writeFileSync(path.join(dir, `${k}.png`), (await v.webContents.capturePage()).toPNG()); list.push({ f: `${k}.png`, b: v.getBounds() }); k++; } catch (e) { console.log('SHOTALL fail', e.message); }
        }
        fs.writeFileSync(path.join(dir, 'ui.png'), (await win.webContents.capturePage()).toPNG());
        fs.writeFileSync(path.join(dir, 'views.json'), JSON.stringify(list));
        console.log('SHOTALL', dir, list.length);
      }
      else if (s === 'daynote') console.log('DAYNOTE', JSON.stringify((notes.data.days[dayKey(new Date())]?.html || '').slice(-600)));
      else if (s.startsWith('join:')) joinWindow(activeTab(), wins[Number(s.slice(5))]);
      else if (s === 'restoreall') { for (const W of wins) { W.win.restore(); W.win.showInactive(); } await new Promise((r) => setTimeout(r, 800)); }
      else if (s.startsWith('spacedel:')) console.log('SPACEDEL', await spaceDelete(s.slice(9), false));
      else if (s.startsWith('autotick')) { autoSpaceState = s.endsWith(':in') ? 'in' : null; spaceAutoTick(); console.log('AUTOTICK', spaceOf(cur), JSON.stringify(courseNow())); }
      else if (s === 'spacestate') { saveCtx(); console.log('SPACES', JSON.stringify(wins.map((W) => ({ space: W.space, tabs: W.order.map((id) => { const t = tabs.get(id); return (t.pinned ? '📌' : '') + (t.url || '').replace(/^https?:\/\//, '') + '@' + (t.private ? 'priv' : t.space); }), parked: [...W.parked].map(([k, p]) => k + ':' + p.order.length) }))), 'sessions', spaceSessions.size, 'saved', JSON.stringify(Object.fromEntries(Object.entries(spacesData().saved).map(([k, v]) => [k, v.tabs.length])))); }
      else if (s.startsWith('closewin:')) { wins[Number(s.slice(9))]?.win.close(); await new Promise((r) => setTimeout(r, 800)); }
      else if (s === 'translate' || s === 'untranslate') console.log('TRACT', JSON.stringify(await pageAction('translate', { mode: s === 'translate' ? 'on' : 'off' })));
      else if (s.startsWith('trset:')) { const [k, v] = s.slice(6).split('='); console.log('TRSET', JSON.stringify(translateSet({ [k]: v === 'false' ? false : v === 'true' ? true : v }))); }
      else if (s === 'trclear') console.log('TRCLEAR', translator.clear());
      else if (s === 'trstate') { const t = activeTab(); console.log('TRSTATE', JSON.stringify({ lang: t?.lang, tr: t?.tr ? { from: t.tr.from, count: t.tr.count } : null, cache: translator.cacheSize(), local: translator.localRunning(), rssMB: Math.round(process.memoryUsage().rss / 1048576) })); }
      else if (s === 'trstop') { translator.stop(); await new Promise((r) => setTimeout(r, 1500)); }
      else if (s === 'trprobe' || s.startsWith('trclick:')) {
        const t = activeTab();
        const info = await new Promise((res) => { const on = (e, m) => { if (e.sender === t.wc) { ipcMain.removeListener('nexa-tr-probe', on); res(m); } }; ipcMain.on('nexa-tr-probe', on); t.wc.send('nexa-tr', { type: 'probe' }); setTimeout(() => { ipcMain.removeListener('nexa-tr-probe', on); res(null); }, 1500); });
        console.log('TRPROBE', JSON.stringify(info));
        const r = s.startsWith('trclick:') && info?.rects?.[s.slice(8)];
        if (r) { const x = Math.round(r.x + r.w / 2), y = Math.round(r.y + r.h / 2); t.wc.sendInputEvent({ type: 'mouseMove', x, y }); t.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); t.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await new Promise((res) => setTimeout(res, 300)); }
      }
      else if (s === 'mutetab') activeTab()?.wc?.setAudioMuted(true);
      else if (s === 'winpos') console.log('WINPOS', JSON.stringify(wins.map((W) => ({ b: W.win.getBounds(), focused: W.win.isFocused(), display: screen.getDisplayMatching(W.win.getBounds()).id === screen.getPrimaryDisplay().id ? 'principal' : 'secondaire' }))));
      else if (s.startsWith('ajs:')) await assistantView?.webContents.executeJavaScript(s.slice(4)).then((r) => console.log('AJS', JSON.stringify(r))).catch((e) => console.log('AJS ERR', e.message));
      else if (s.startsWith('pjs:')) await paletteView?.webContents.executeJavaScript(s.slice(4)).then((r) => console.log('PJS', JSON.stringify(r))).catch((e) => console.log('PJS ERR', e.message));
      else if (s === 'shot') await screenshotTab();
      else if (s.startsWith('vpn:')) { setVpn(s.slice(4)); const t0 = Date.now(); while (Date.now() - t0 < 150000 && vpn.state().status === 'connecting') await new Promise((r) => setTimeout(r, 500)); await new Promise((r) => setTimeout(r, 1500)); console.log('VPN etat', JSON.stringify(vpn.state()), Date.now() - t0, 'ms'); }
      else if (s.startsWith('wavcmd:')) { ensureAssistant(); const t0 = Date.now(); const txt = await ai.transcribe(fs.readFileSync(s.slice(7))); console.log('WHISPER', Date.now() - t0, 'ms', JSON.stringify(txt)); await runVoiceCommand(txt); }
      else if (s.startsWith('wake:')) { await onWakeAudio(fs.readFileSync(s.slice(5)).buffer); console.log('WAKE assistant=', !!assistantView); }
      else if (s.startsWith('uijs:')) await win.webContents.executeJavaScript(s.slice(5)).then((r) => console.log('UIJS', JSON.stringify(r))).catch((e) => console.log('UIJS ERR', e.message));
      else if (s.startsWith('extinstall:')) { try { const x = await require('electron-chrome-web-store').installExtension(s.slice(11), { session: mainSession }); console.log('EXT installée', x?.name, x?.version); } catch (e) { console.log('EXT ERR', e.message); } }
      else if (s === 'socs') { await mainSession.cookies.set({ url: 'https://google.com', domain: '.google.com', name: 'SOCS', value: 'CAESEwgDEgk0ODE3Nzk3MjQaAmZyIAEaBgiA_LyaBg', secure: true, expirationDate: Date.now() / 1000 + 86400 * 390 }); console.log('SOCS ok'); }
      else if (s === 'show') { win.show(); win.focus(); await new Promise((r) => setTimeout(r, 1500)); }
      else if (s.startsWith('clickbtn:')) {   // vrai clic souris (geste utilisateur) sur un bouton de la page
        const t = activeTab();
        let r = null;
        for (let i = 0; i < 20 && !(r && !r.dis); i++) { if (i) await new Promise((ok) => setTimeout(ok, 1000)); r = await t.wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && x.textContent.includes(${JSON.stringify(s.slice(9))})); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, dis: b.disabled, txt: b.textContent.trim() }; })()`); }
        console.log('CLICK', JSON.stringify(r));
        if (r) { await new Promise((ok) => setTimeout(ok, 300)); for (const type of ['mouseDown', 'mouseUp']) t.wc.sendInputEvent({ type, x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 }); await new Promise((ok) => setTimeout(ok, 4000)); }
      }
      else if (s.startsWith('idle:')) { const ms = Number(s.slice(5)) * 60000; for (const t of tabs.values()) if (!isShown(t)) t.lastActive -= ms; console.log('IDLE endormis', discardIdleTabs(false)); }
      else if (s.startsWith('perf:')) await setPerf(s.slice(5) === 'on');
      else if (s.startsWith('pref:')) { const [k, v] = s.slice(5).split('='); console.log('PREF', k, JSON.stringify(prefsSet({ [k]: v === 'true' ? true : v === 'false' ? false : isNaN(Number(v)) ? v : Number(v) })[k])); }
      else if (s === 'memest') console.log('MEMEST', memoryUsedMB());
      else if (s === 'memmap') {   // tests : RAM par processus (ensemble de travail privé, comme le Gestionnaire des tâches)
        const owners = new Map();
        for (const w of webContents.getAllWebContents()) { const pid = w.getOSProcessId?.(); if (!pid) continue; const u = w.getURL() || ''; owners.set(pid, [...(owners.get(pid) || []), `${w.getType()}:${u.replace(/^file:.*[\\/]/, 'file:').slice(0, 50)}`]); }
        const ms = app.getAppMetrics(), info = new Map(ms.map((m) => [m.pid, m]));
        const ps = `$k=@{};Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name | % { $k[[int]$_.ProcessId]=$_ };$ids=@(${ms.map((m) => m.pid).join(',')});foreach($p in $k.Values){ if($p.ParentProcessId -eq ${process.pid} -and $ids -notcontains $p.ProcessId){$ids+=[int]$p.ProcessId} };Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ? { $ids -contains $_.IDProcess } | % { '' + $_.IDProcess + ' ' + [math]::Round($_.WorkingSetPrivate/1MB) + ' ' + $k[[int]$_.IDProcess].Name }`;
        const rows = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(/\r?\n/).map((l) => l.trim().split(' ')).map(([pid, mb, name]) => ({ pid: Number(pid), mb: Number(mb), name }));
        let tot = 0;
        for (const r of rows.sort((a, b) => b.mb - a.mb)) {
          if (/^powershell/i.test(r.name) && !info.has(r.pid) && r.mb < 120) { console.log('MEMMAP', String(r.mb).padStart(5), 'Mo (mesure)', r.name); continue; }
          tot += r.mb;
          const m = info.get(r.pid);
          console.log('MEMMAP', String(r.mb).padStart(5), 'Mo', (m ? m.type : 'externe').padEnd(8), m?.serviceName || (m ? '' : r.name), (owners.get(r.pid) || []).join(' + '));
        }
        console.log('MEMMAP total', tot, 'Mo (comme le Gestionnaire des tâches)');
        for (const ses of new Set([mainSession, ...allSessions()].filter(Boolean))) { try { for (const [id, w] of Object.entries(ses.serviceWorkers.getAllRunning())) console.log('MEMMAP  sw', id, w.scope, 'pid?', w.renderProcessId); } catch {} }
      }
      else if (s === 'memest') console.log('MEMEST', memoryUsedMB());
      else if (s === 'memmap') {   // tests : RAM par processus, avec ce qui tourne dedans
        const owners = new Map();
        for (const w of webContents.getAllWebContents()) { const pid = w.getOSProcessId?.(); if (!pid) continue; const u = w.getURL() || ''; owners.set(pid, [...(owners.get(pid) || []), `${w.getType()}:${u.replace(/^file:.*[\\/]/, 'file:').slice(0, 60)}`]); }
        const ms = app.getAppMetrics();
        let tot = 0;
        for (const m of ms.sort((a, b) => (b.memory.privateBytes || 0) - (a.memory.privateBytes || 0))) {
          const mb = Math.round((m.memory.privateBytes || m.memory.workingSetSize) / 1024); tot += mb;
          console.log('MEMMAP', String(mb).padStart(5), 'Mo', m.type.padEnd(8), m.serviceName || '', (owners.get(m.pid) || []).join(' + '));
        }
        const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.Name -notmatch 'electron|Nexa' } | ForEach-Object { $_.Name + ' ' + [math]::Round($_.PrivatePageCount/1MB) }`], { encoding: 'utf8' }).trim();
        if (out) for (const l of out.split(/\r?\n/)) { console.log('MEMMAP  ext', l); tot += Number(l.split(' ').pop()) || 0; }
        const mu = process.memoryUsage();
        console.log('MEMMAP total', tot, 'Mo · main heap', Math.round(mu.heapUsed / 1048576), 'Mo, external', Math.round(mu.external / 1048576), 'Mo, arrayBuffers', Math.round(mu.arrayBuffers / 1048576), 'Mo');
      }
      else if (s === 'memcmp') {
        const ms = app.getAppMetrics();
        const ws = ms.reduce((a, m) => a + (m.memory?.workingSetSize || 0), 0), pb = ms.reduce((a, m) => a + (m.memory?.privateBytes || 0), 0);
        const pids = ms.map((m) => m.pid).join(',');
        const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `$ids=@(${pids}); (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum`], { encoding: 'utf8' });
        console.log('MEMCMP nexa=', await refreshMemory(true), 'estimé=', memoryUsedMB(), 'ws=', Math.round(ws / 1024), 'privateBytes=', Math.round(pb / 1024), 'privateWS(TaskMgr)=', Math.round(Number(out.trim()) / 1048576), 'procs=', ms.length);
      }
      else if (s.startsWith('extfake:')) {   // test : charge une petite extension locale
        const x = await mainSession.extensions.loadExtension(s.slice(8)); console.log('EXT chargée', x.name, x.id);
      }
      else if (s.startsWith('extoff:')) { const x = extensionList().find((e) => e.name === s.slice(7)); await setExtensionEnabled(x, false); }
      else if (s.startsWith('exton:')) { const [id, info] = Object.entries(extDisabled()).find(([, v]) => v.name === s.slice(6)) || []; if (id) await setExtensionEnabled({ id, name: info.name }, true); }
      else if (s === 'extdis') console.log('EXT désactivées', JSON.stringify(Object.values(extDisabled()).map((v) => v.name)));
      else if (s === 'extlist') console.log('EXT liste', JSON.stringify(extensionList().map((x) => x.name)));
      else if (s === 'light') setLightForActive(true);
      else if (s === 'scheme') { await setSchemeForActive(); console.log('SCHEME', siteScheme(activeTab()?.url)); }
      else if (s.startsWith('js:')) await activeTab()?.wc?.executeJavaScript(s.slice(3), false).then((r) => console.log('JS', JSON.stringify(r))).catch((e) => console.log('JS ERR', e.message));
      else navigate(s);
      await new Promise((r) => setTimeout(r, /^(js|pjs|uijs|palette|shot|voicewarm)/.test(s) ? 2500 : /^say:/.test(s) ? 12000 : 6000));
      await shot(`${i + 1}-step`);
    }
    for (const m of app.getAppMetrics()) console.log('PROC', m.type, m.name || '', Math.round(m.memory.workingSetSize / 1024), 'Mo', 'private', Math.round((m.memory.privateBytes || 0) / 1024));
    console.log('HEAP main', Math.round(process.memoryUsage().heapUsed / 1048576), 'Mo rss', Math.round(process.memoryUsage().rss / 1048576));
    console.log('SMOKE OK blocked=', settings.data.blockedTotal, 'popups=', settings.data.popupsTotal, 'tabs=', order.length);
    app.exit(0);
  }, 4000);
}
