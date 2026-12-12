'use strict';
// Nexa — protection de la vie privée et sécurité (sans dépendance)
//  • liens nettoyés : paramètres de pistage (utm_*, fbclid, gclid…) retirés avant de quitter la page
//  • HTTPS d'abord : les adresses http:// passent en https:// (retour en http seulement si le site ne sait pas faire)
//  • sites dangereux : listes publiques de domaines de malware (URLhaus) et d'hameçonnage (OpenPhish, PhishTank…),
//    téléchargées par Nexa et vérifiées en local (aucune adresse visitée n'est envoyée)
//  • traqueurs : reconnaît les grands services de pistage parmi les requêtes bloquées (pour les compter à part)
const fs = require('fs');
const path = require('path');

// ───── Paramètres de pistage ─────
const TRACK_PARAM = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|li_fat_id|mc_eid|mc_cid|igshid|igsh|_hsenc|_hsmi|__hssc|__hstc|__hsfp|hsctatracking|mkt_tok|oly_anon_id|oly_enc_id|vero_id|vero_conv|_openstat|wickedid|epik|rb_clickid|s_cid|sc_cid|srsltid|ref_src|ref_url|__s|_ga|_gl|xtor|at_medium|at_campaign|at_custom\d|ns_mchannel|ns_campaign|ncid|cmpid|spm|scm)$/i;
// paramètres propres à certains sites (identifiant de partage)
const SITE_PARAMS = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, /^(si|pp|feature)$/],
  [/(^|\.)spotify\.com$/, /^(si|context)$/],
  [/(^|\.)instagram\.com$/, /^(igsh|igshid|img_index)$/],
  [/(^|\.)(x\.com|twitter\.com)$/, /^(s|t)$/],
  [/(^|\.)tiktok\.com$/, /^(_r|_t|is_from_webapp|sender_device|share_\w+)$/],
  [/(^|\.)amazon\.[a-z.]+$/, /^(ref_?|pf_rd_\w+|pd_rd_\w+|content-id|_encoding|psc)$/],
  [/(^|\.)linkedin\.com$/, /^(trk|trkinfo|lipi|midtoken|midsig)$/],
];
function cleanUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.search) return null;
  const site = SITE_PARAMS.filter(([h]) => h.test(u.hostname)).map(([, p]) => p);
  let changed = false;
  for (const k of [...u.searchParams.keys()]) {
    if (TRACK_PARAM.test(k) || site.some((re) => re.test(k))) { u.searchParams.delete(k); changed = true; }
  }
  if (!changed) return null;
  let out = u.toString();
  if (!u.search) out = out.replace('?', '');
  return out;
}

// ───── HTTPS d'abord ─────
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+)$|\.(local|lan|home|internal|localhost|test|box)$/i;
const httpOk = new Set();   // sites sans HTTPS acceptés pendant la session
function httpsUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' || LOCAL.test(u.hostname) || httpOk.has(u.hostname) || u.port) return null;
  u.protocol = 'https:';
  return u.toString();
}

// ───── Sites dangereux ─────
const LISTS = [
  { id: 'malware', url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt' },
  { id: 'phishing', url: 'https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt' },
];
const danger = new Map();   // domaine → 'malware' | 'phishing'
const dangerOk = new Set();
let listDir = null;
function loadList(id, txt) {
  let n = 0;
  for (const line of String(txt).split('\n')) {
    const d = line.trim().toLowerCase();
    if (!d || d[0] === '#' || d.includes(' ')) continue;
    danger.set(d, id); n++;
  }
  return n;
}
async function initLists(dir, fetchFn) {
  listDir = dir;
  fs.mkdirSync(dir, { recursive: true });
  for (const l of LISTS) {
    const f = path.join(dir, l.id + '.txt');
    let fresh = false;
    try { loadList(l.id, fs.readFileSync(f, 'utf8')); fresh = Date.now() - fs.statSync(f).mtimeMs < 12 * 3600 * 1000; } catch {}
    if (fresh) continue;
    try {
      const r = await fetchFn(l.url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      const txt = await r.text();
      if (txt.length < 1000) continue;
      fs.writeFileSync(f, txt);
      loadList(l.id, txt);
    } catch {}
  }
  return danger.size;
}
function dangerOf(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  if (!host || dangerOk.has(host)) return null;
  // le domaine et ses parents (a.b.exemple.com → b.exemple.com → exemple.com)
  for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
    const k = danger.get(h);
    if (k) return { kind: k, host };
  }
  return null;
}

// ───── Traqueurs connus (pour le compteur) ─────
const TRACKERS = /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|googletagservices\.com|doubleclick\.net|googleadservices\.com|connect\.facebook\.net|facebook\.com|graph\.facebook\.com|hotjar\.(com|io)|segment\.(com|io)|mixpanel\.com|amplitude\.com|heapanalytics\.com|fullstory\.com|mouseflow\.com|smartlook\.(com|cloud)|clarity\.ms|bat\.bing\.com|scorecardresearch\.com|quantserve\.com|quantcount\.com|chartbeat\.(com|net)|parsely\.com|optimizely\.com|crazyegg\.com|newrelic\.com|nr-data\.net|omtrdc\.net|demdex\.net|2o7\.net|everesttech\.net|xiti\.com|ati-host\.net|at-internet\.com|aticdn\.net|estat\.com|eulerian\.net|cxense\.com|krxd\.net|bluekai\.com|rlcdn\.com|adsrvr\.org|criteo\.(com|net)|taboola\.com|outbrain\.com|ads\.linkedin\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|analytics\.tiktok\.com|ct\.pinterest\.com|sc-static\.net|mc\.yandex\.(ru|com)|matomo\.cloud|kissmetrics\.(com|io)|branch\.io|app-measurement\.com|appsflyer\.com|adjust\.com|onesignal\.com|piano\.io|tinypass\.com|permutive\.(com|app)|id5-sync\.com|liveramp\.com|tapad\.com|33across\.com|lotame\.com|crwdcntrl\.net|exelator\.com|addthis\.com|sharethis\.com|zemanta\.com|mediarithmics\.com|mookie1\.com|adnxs\.com|pubmatic\.com|rubiconproject\.com|casalemedia\.com|openx\.net|teads\.tv|smartadserver\.com|sentry\.io|bugsnag\.com|logrocket\.(com|io)|inspectlet\.com|luckyorange\.(com|net)|statcounter\.com|histats\.com|yieldify\.com)$/i;
function isTracker(host) { return !!host && TRACKERS.test(String(host).toLowerCase()); }

module.exports = { cleanUrl, httpsUrl, httpOk, initLists, dangerOf, dangerOk, isTracker, LOCAL, get listCount() { return danger.size; } };
