'use strict';
// Nexa — actions directes dans la page active pour « Hey Nexa » (sans IA : analyse du DOM et règles fixes).
//
// Sécurité :
//  • les scripts tournent dans un monde isolé (WORLD) : les scripts du site ne voient ni nos fonctions
//    ni nos données, et ne peuvent pas les modifier ;
//  • les arguments passent par JSON.stringify, jamais collés tels quels dans le code ;
//  • rien n'est copié avec innerHTML : le mode lecture recrée chaque élément autorisé (createElement +
//    textContent), en ne gardant que les liens http(s) et les images http(s) ;
//  • les fenêtres (mode lecture, liste des prix…) sont dans un shadow DOM fermé, stylé par une feuille
//    construite (adoptedStyleSheets), ce qui marche aussi sur les sites à CSP stricte et à Trusted Types.

const WORLD = 1003;
const call = (fn, arg) => `(${fn.toString()})(${JSON.stringify(arg ?? null)})`;

// ───── Adresse propre (sans traceurs) ─────
const TRACK_KEYS = new Set(['fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', 'igshid', 'igsh', 'twclid', 'ttclid', 'li_fat_id',
  'mc_cid', 'mc_eid', '_ga', '_gl', 'ref_src', 'ref_url', 'spm', 'scm', 'si', 'trk', 'trkcampaign', 'sc_cid', 'cmpid', 'ncid', 'ocid', 's_cid',
  'xtor', 'at_medium', 'at_campaign', 'at_platform', 'ito', 'wt_mc', 'mkt_tok', 'srsltid', 'share_id', 'rcm', 'feature', 'pp', 'vero_id', 'oly_enc_id', 'oly_anon_id']);
function cleanUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return String(raw || ''); }
  if (!/^https?:$/.test(u.protocol)) return u.href;
  for (const k of [...u.searchParams.keys()]) {
    const l = k.toLowerCase();
    if (TRACK_KEYS.has(l) || /^(utm_|hsa_|_hs|pk_|mtm_|matomo_|piwik_|ga_|aff_)/.test(l)) u.searchParams.delete(k);
    else if (l === 'feature' || (l === 'si' && /youtu/.test(u.hostname))) u.searchParams.delete(k);
  }
  if (/(^|\.)amazon\./.test(u.hostname)) u.pathname = u.pathname.replace(/\/ref=[^/]*$/, '');
  if (u.hash.startsWith('#:~:text=')) u.hash = '';
  let s = u.href;
  if (!u.search && s.endsWith('?')) s = s.slice(0, -1);
  return s;
}

// ───── Phrases clés (pour les notes), sans IA : les premières phrases substantielles ─────
function keySentences(texts, max = 3) {
  const clean = texts.join(' ').replace(/\[[^\]]{0,40}\]|\([^)]{0,60}\)|Écouter|ⓘ/g, ' ').replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ');
  const sentences = (clean.match(/[^.!?…]+[.!?…]+(?=\s|$)/g) || []).map((x) => x.trim());
  const out = [], seen = new Set();
  for (const x of sentences) {
    const k = x.slice(0, 48).toLowerCase();
    if (seen.has(k) || x.length < 35 || x.length > 320 || /cookie|abonne|newsletter|javascript|inscri|connectez/i.test(x)) continue;
    seen.add(k); out.push(x);
    if (out.length >= max) break;
  }
  return out;
}

// ═════════════════ Scripts exécutés dans la page (monde isolé) ═════════════════
// Chaque fonction est autonome (aucune variable extérieure) : elle est envoyée telle quelle.

// Mode lecture : contenu principal façon Readability, recopié proprement dans une vue plein écran
function readerScript(opt) {
  const HOST_ID = '__nexa_reader';
  const old = document.getElementById(HOST_ID);
  if (old) {
    if (opt.mode === 'on') return { ok: true, already: true };
    if (window.__nexaReaderClose) window.__nexaReaderClose();
    else { old.remove(); document.documentElement.style.overflow = old.dataset.overflow || ''; }
    return { ok: true, closed: true };
  }
  if (opt.mode === 'off') return { ok: false, notOpen: true };

  const POS = /article|body|content|entry|hentry|main|page|post|text|blog|story|prose|markdown|chapter|lead/i;
  const NEG = /comment|meta|footer|footnote|sidebar|side-|sponsor|\bad\b|ads|advert|banner|nav|menu|promo|related|share|social|widget|cookie|consent|newsletter|subscribe|popup|modal|breadcrumb|recommend|outbrain|taboola|disqus|masthead|toolbar|signup|paywall|teaser/i;
  const cls = (el) => ((typeof el.className === 'string' ? el.className : '') + ' ' + (el.id || ''));
  const weight = (el) => { const s = cls(el); let w = 0; if (NEG.test(s) && !/article|content|body/i.test(s)) w -= 25; if (POS.test(s)) w += 25; return w; };
  const BAD = 'nav,aside,footer,form,[role=navigation],[role=complementary],[role=contentinfo],[aria-modal=true],dialog';
  const scores = new Map();
  const add = (el, v) => {
    if (!el || el === document.documentElement || el.nodeType !== 1) return;
    if (!scores.has(el)) scores.set(el, weight(el) + ({ ARTICLE: 12, MAIN: 8, SECTION: 3, DIV: 5, TD: 3, BLOCKQUOTE: 3 }[el.tagName] || 0));
    scores.set(el, scores.get(el) + v);
  };
  for (const p of document.querySelectorAll('p, pre, blockquote, td, li')) {
    if (p.closest(BAD)) continue;
    const txt = (p.textContent || '').trim();
    if (txt.length < ((p.tagName === 'LI' || p.tagName === 'TD') ? 90 : 25)) continue;
    const v = 1 + (txt.split(/[,，;]/).length - 1) + Math.min(3, Math.floor(txt.length / 100));
    add(p.parentElement, v);
    add(p.parentElement?.parentElement, v / 2);
    add(p.parentElement?.parentElement?.parentElement, v / 3);
  }
  let best = null, top = 0;
  for (const [el, s] of scores) {
    const len = el.textContent.length || 1;
    let links = 0;
    for (const a of el.querySelectorAll('a')) links += a.textContent.length;
    const f = s * (1 - Math.min(1, links / len));
    if (f > top) { top = f; best = el; }
  }
  const arts = document.querySelectorAll('article');
  if (arts.length === 1 && best && arts[0].contains(best) && arts[0].textContent.length < best.textContent.length * 1.6) best = arts[0];
  if (!best || best.textContent.replace(/\s+/g, ' ').trim().length < 400) return { ok: false, noArticle: true };

  // frères qui font partie de l'article (paragraphes coupés par des pubs, etc.)
  const parts = [];
  for (const sib of best.parentElement ? best.parentElement.children : [best]) {
    if (sib === best) { parts.push(sib); continue; }
    const s = scores.get(sib) || 0;
    const t = (sib.textContent || '').trim();
    if (s >= top * 0.25 || (sib.tagName === 'P' && t.length > 80 && t.split(' ').length > 12)) parts.push(sib);
  }

  // recopie sûre : seulement des balises de texte, sans attributs (sauf liens et images http/https)
  const KEEP = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'EM', 'STRONG', 'B', 'I', 'A', 'BR',
    'FIGURE', 'FIGCAPTION', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'HR', 'SUP', 'SUB', 'DL', 'DT', 'DD', 'MARK', 'SMALL', 'Q', 'CITE', 'TIME', 'ABBR']);
  const BLOCKY = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'FORM', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SVG', 'CANVAS', 'NAV', 'ASIDE', 'FOOTER', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'TEMPLATE', 'DIALOG', 'LINK', 'META']);
  let budget = 8000;
  const imgSrc = (n) => {
    const cands = [n.currentSrc, n.getAttribute('src'), n.dataset?.src, n.dataset?.lazySrc, n.dataset?.original, (n.getAttribute('srcset') || n.dataset?.srcset || '').split(',').pop()?.trim().split(' ')[0]];
    for (const c of cands) { if (!c) continue; try { const u = new URL(c, location.href); if (/^https?:$/.test(u.protocol)) return u.href; } catch {} }
    return '';
  };
  const copy = (src, dst, depth) => {
    for (const n of src.childNodes) {
      if (budget-- <= 0 || depth > 40) return;
      if (n.nodeType === 3) { if (n.textContent) dst.append(document.createTextNode(n.textContent)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (DROP.has(tag) || n.getAttribute('aria-hidden') === 'true' || n.hidden) continue;
      if (n.closest(BAD) && !best.closest(BAD)) continue;
      if (weight(n) < 0 && (n.textContent || '').length < 1500) continue;
      if (n.checkVisibility && tag !== 'IMG' && !n.checkVisibility({ visibilityProperty: true })) continue;
      if (tag === 'IMG') {
        const s = imgSrc(n);
        const w = n.naturalWidth || n.width || Number(n.getAttribute('width')) || 0;
        if (!s || (w && w < 90)) continue;
        const img = document.createElement('img');
        img.src = s; img.alt = (n.alt || '').slice(0, 200); img.loading = 'lazy'; img.referrerPolicy = 'no-referrer-when-downgrade';
        dst.append(img); continue;
      }
      if (tag === 'PICTURE') { const i = n.querySelector('img'); if (i) copy({ childNodes: [i] }, dst, depth + 1); continue; }
      if (!KEEP.has(tag)) {
        // bloc avec du texte direct → paragraphe ; sinon on garde seulement son contenu
        const direct = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim().length > 30);
        if (BLOCKY.has(tag) && direct) { const p = document.createElement('p'); copy(n, p, depth + 1); if (p.textContent.trim()) dst.append(p); }
        else copy(n, dst, depth + 1);
        continue;
      }
      const el = document.createElement(tag.toLowerCase());
      if (tag === 'A') {
        try { const u = new URL(n.getAttribute('href') || '', location.href); if (/^https?:$/.test(u.protocol)) { el.href = u.href; el.rel = 'noopener'; } } catch {}
      }
      copy(n, el, depth + 1);
      if (/^(P|LI|H[1-6]|FIGCAPTION|BLOCKQUOTE)$/.test(tag) && !el.textContent.trim() && !el.querySelector('img')) continue;
      dst.append(el);
    }
  };
  const body = document.createElement('div');
  body.className = 'txt';
  for (const p of parts) {
    if (KEEP.has(p.tagName) && p.tagName !== 'A') { const holder = document.createElement('div'); copy({ childNodes: [p] }, holder, 0); body.append(...holder.childNodes); }
    else copy(p, body, 0);
  }
  const meta = (s) => (document.querySelector(s)?.getAttribute('content') || '').trim();
  const title = (meta('meta[property="og:title"]') || best.querySelector('h1')?.textContent || document.querySelector('h1')?.textContent || document.title || '').replace(/\s+/g, ' ').trim();
  const firstH = body.querySelector('h1, h2');
  if (firstH && firstH.textContent.replace(/\s+/g, ' ').trim().toLowerCase() === title.toLowerCase()) firstH.remove();
  const words = (body.textContent.match(/\S+/g) || []).length;
  const minutes = Math.max(1, Math.round(words / 230));
  const site = meta('meta[property="og:site_name"]') || location.hostname.replace(/^www\./, '');

  // vue plein écran
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.dataset.overflow = document.documentElement.style.overflow || '';
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:block';
  const root = host.attachShadow({ mode: 'closed' });
  const css = `
    :host { all: initial; }
    .wrap { position: fixed; inset: 0; overflow: auto; background: #111112; color: #e2e2e5; animation: in .35s cubic-bezier(.22,1,.36,1);
      font: 400 var(--fs, 19px)/1.75 Charter, "Iowan Old Style", "Palatino Linotype", Georgia, serif; -webkit-font-smoothing: antialiased; scrollbar-color: #3a3a3e transparent; }
    @keyframes in { from { opacity: 0; transform: translateY(10px); } }
    .bar { position: sticky; top: 0; display: flex; align-items: center; gap: 6px; padding: 12px 18px; background: linear-gradient(#111112 70%, transparent);
      font: 500 12.5px system-ui, "Segoe UI", sans-serif; color: #8e8e93; z-index: 2; }
    .bar .site { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bar button { all: unset; cursor: pointer; height: 30px; min-width: 30px; padding: 0 10px; border-radius: 10px; display: grid; place-items: center;
      background: #1c1c1e; color: #c7c7cc; box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); font: 600 12.5px system-ui, sans-serif; }
    .bar button:hover { background: #2a2a2d; color: #fff; }
    article { max-width: 680px; margin: 0 auto; padding: 10px 26px 120px; }
    h1.t { font: 700 calc(var(--fs, 19px) * 1.85)/1.15 system-ui, "Segoe UI", sans-serif; letter-spacing: -.02em; margin: 18px 0 10px; color: #f4f4f6; }
    .sub { font: 500 13px system-ui, sans-serif; color: #8e8e93; margin-bottom: 34px; }
    .txt h1, .txt h2, .txt h3, .txt h4 { font-family: system-ui, "Segoe UI", sans-serif; line-height: 1.25; color: #f1f1f3; margin: 1.8em 0 .6em; letter-spacing: -.01em; }
    .txt h2 { font-size: 1.35em; } .txt h3 { font-size: 1.15em; } .txt h4 { font-size: 1em; }
    .txt p { margin: 0 0 1.1em; }
    .txt a { color: inherit; text-decoration: underline; text-decoration-color: #5a5a60; text-underline-offset: 3px; }
    .txt a:hover { text-decoration-color: #e2e2e5; }
    .txt img { display: block; max-width: 100%; height: auto; margin: 1.6em auto; border-radius: 14px; }
    .txt figure { margin: 1.6em 0; } .txt figcaption { font: 13px/1.5 system-ui, sans-serif; color: #8e8e93; text-align: center; margin-top: -.8em; }
    .txt blockquote { margin: 1.4em 0; padding: .2em 0 .2em 1.1em; border-left: 2px solid #3a3a3e; color: #c7c7cc; }
    .txt pre, .txt code { font: 14px/1.6 ui-monospace, Consolas, monospace; background: #1a1a1c; border-radius: 8px; }
    .txt pre { padding: 14px 16px; overflow: auto; } .txt code { padding: 1px 5px; } .txt pre code { padding: 0; background: none; }
    .txt ul, .txt ol { padding-left: 1.3em; margin: 0 0 1.1em; } .txt li { margin: .3em 0; }
    .txt table { border-collapse: collapse; width: 100%; font-size: .85em; margin: 1.2em 0; } .txt td, .txt th { border: 1px solid #2a2a2d; padding: 6px 9px; }
    .txt hr { border: 0; height: 1px; background: #2a2a2d; margin: 2em 0; }
    @media (prefers-color-scheme: light) {
      .wrap { background: #f7f6f2; color: #232326; } .bar { background: linear-gradient(#f7f6f2 70%, transparent); }
      h1.t, .txt h1, .txt h2, .txt h3, .txt h4 { color: #111; } .bar button { background: #ebeae5; color: #333; box-shadow: none; }
      .txt pre, .txt code { background: #ebeae5; } .txt blockquote { border-color: #cfcfca; color: #444; }
    }
    @media (prefers-reduced-motion: reduce) { .wrap { animation: none; } }`;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(css); root.adoptedStyleSheets = [sh]; }
  catch { const st = document.createElement('style'); st.textContent = css; root.append(st); }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const wrap = mk('div', 'wrap');
  const bar = mk('div', 'bar');
  const siteEl = mk('span', 'site', `${site} · ${minutes} min de lecture`);
  let fs = 19;
  const smaller = mk('button', '', 'A−'); smaller.title = 'Texte plus petit';
  const bigger = mk('button', '', 'A+'); bigger.title = 'Texte plus grand';
  const close = mk('button', '', '✕'); close.title = 'Quitter le mode lecture (Échap)';
  smaller.onclick = () => { fs = Math.max(15, fs - 1); wrap.style.setProperty('--fs', fs + 'px'); };
  bigger.onclick = () => { fs = Math.min(28, fs + 1); wrap.style.setProperty('--fs', fs + 'px'); };
  // la page d'origine est masquée (pas supprimée) : Ctrl+F ne compte que le texte affiché
  const hidden = [];
  for (const el of (document.body || document.documentElement).children) {
    if (el === host || /^(SCRIPT|STYLE|LINK|META)$/.test(el.tagName)) continue;
    hidden.push([el, el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')]);
    el.style.setProperty('visibility', 'hidden', 'important');
  }
  const shut = () => {
    host.remove();
    document.documentElement.style.overflow = host.dataset.overflow;
    for (const [el, v, pr] of hidden) { if (v) el.style.setProperty('visibility', v, pr); else el.style.removeProperty('visibility'); }
    removeEventListener('keydown', onKey, true);
    window.__nexaReaderClose = null;
  };
  window.__nexaReaderClose = shut;
  const onKey = (e) => { if (e.key === 'Escape' && document.getElementById(HOST_ID)) { e.stopPropagation(); shut(); } };
  close.onclick = shut;
  addEventListener('keydown', onKey, true);
  bar.append(siteEl, smaller, bigger, close);
  const art = mk('article');
  art.append(mk('h1', 't', title), mk('div', 'sub', `${site} · ${words.toLocaleString('fr-FR')} mots`), body);
  wrap.append(bar, art);
  root.append(wrap);
  document.documentElement.style.overflow = 'hidden';
  (document.body || document.documentElement).append(host);
  wrap.tabIndex = -1; wrap.focus({ preventScroll: true });
  return { ok: true, title, minutes, words };
}

// Prix, liens ou images de la page → petite fenêtre de résultats
function extractScript(opt) {
  const kind = opt.kind;
  const HOST_ID = '__nexa_pick';
  document.getElementById(HOST_ID)?.remove();
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'OPTION', 'SELECT', 'TEXTAREA', 'HEAD']);
  const visible = (el) => !el.closest('[aria-hidden=true]') && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true }));
  const txt = (s, n = 90) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  let items = [], summary = {};

  if (kind === 'prices') {
    const CUR = '(?:€|EUR|euros?|\\$|US\\$|USD|£|GBP|CHF|CA\\$)';
    const NUM = '\\d{1,3}(?:[\\s\\u00a0\\u202f.]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';
    const RE = new RegExp(`(?:${CUR})\\s?(?:${NUM})|(?:${NUM})\\s?(?:${CUR})|\\d+\\s?€\\s?\\d{2}\\b`, 'i');
    const toNum = (s) => {
      const m = /\d[\d\s  .,]*/.exec(s.replace(/€\s?(\d{2})\b/, ',$1')); if (!m) return NaN;
      let n = m[0].replace(/[\s  ]/g, '').replace(/[.,]$/, '');
      const lc = n.lastIndexOf(','), ld = n.lastIndexOf('.');
      if (lc >= 0 && ld >= 0) n = lc > ld ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
      else if (lc >= 0) n = /,\d{1,2}$/.test(n) ? n.replace(/,/g, (x, i) => (i === lc ? '.' : '')) : n.replace(/,/g, '');
      else if (ld >= 0 && /\.\d{3}$/.test(n)) n = n.replace(/\./g, '');
      return parseFloat(n);
    };
    const sym = (s) => (/€|eur/i.test(s) ? '€' : /£|gbp/i.test(s) ? '£' : /chf/i.test(s) ? 'CHF' : '$');
    const found = [];
    for (const el of document.body.getElementsByTagName('*')) {
      if (SKIP.has(el.tagName) || el.id === HOST_ID) continue;
      const raw = el.textContent;
      if (!raw || raw.length > 48 || !/\d/.test(raw)) continue;
      const s = raw.replace(/\s+/g, ' ').trim();
      const m = RE.exec(s);
      if (!m || s.length - m[0].length > 18) continue;
      found.push({ el, text: m[0] });
    }
    // on garde l'élément le plus précis (pas ses parents qui contiennent le même prix)
    const set = new Set(found.map((f) => f.el));
    const leaves = found.filter((f) => { for (let p = f.el.parentElement; p; p = p.parentElement) if (set.has(p)) set.delete(p); return true; }).filter((f) => set.has(f.el));
    const seen = new Set();
    for (const { el, text } of leaves) {
      if (!visible(el)) continue;
      const value = toNum(text);
      if (!(value > 0) || value > 1e7) continue;
      // nom du produit : titre ou lien de la « carte » qui contient le prix
      let label = '';
      for (let p = el.parentElement, i = 0; p && i < 7 && !label; p = p.parentElement, i++) {
        if ((p.textContent || '').length > 900) break;
        const h = p.querySelector('h1,h2,h3,h4,[itemprop=name],[class*=title i],[class*=name i]');
        const a = [...p.querySelectorAll('a')].map((x) => txt(x.textContent)).filter((x) => x.length >= 8 && !RE.test(x)).sort((x, y) => y.length - x.length)[0];
        const im = p.querySelector('img[alt]')?.alt;
        label = txt(h && !RE.test(h.textContent) ? h.textContent : '') || a || txt(im || '');
      }
      const old = !!el.closest('del,s,strike') || getComputedStyle(el).textDecorationLine.includes('line-through');
      const key = label + '|' + value + '|' + old;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ el, label: label || 'Prix sur la page', value, display: txt(text, 24), cur: sym(text), old });
      if (items.length >= 80) break;
    }
    // données structurées (schema.org) si rien de visible
    if (!items.length) {
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const walk = (o) => {
            if (!o || typeof o !== 'object') return;
            if (Array.isArray(o)) return o.forEach(walk);
            const offers = o.offers && (Array.isArray(o.offers) ? o.offers : [o.offers]);
            if (o.name && offers) for (const f of offers) { const v = parseFloat(f.price ?? f.lowPrice); if (v > 0) items.push({ el: null, label: txt(o.name), value: v, display: `${v.toLocaleString('fr-FR')} ${f.priceCurrency || ''}`.trim(), cur: f.priceCurrency === 'EUR' ? '€' : f.priceCurrency || '', old: false }); }
            for (const k of Object.keys(o)) if (k !== 'offers') walk(o[k]);
          };
          walk(JSON.parse(s.textContent));
        } catch {}
      }
    }
    const cur = items.filter((x) => !x.old);
    const vals = cur.map((x) => x.value);
    summary = { count: cur.length, min: vals.length ? Math.min(...vals) : 0, max: vals.length ? Math.max(...vals) : 0, cur: cur[0]?.cur || '€' };
  } else if (kind === 'links') {
    const root = document.querySelector('main, [role=main], article') || document.body;
    const outside = root === document.body ? 'nav,header,footer,aside,[role=navigation],[role=banner],[role=contentinfo]' : 'nav,aside,[role=navigation]';
    const seen = new Set([location.href.split('#')[0]]);
    for (const a of root.querySelectorAll('a[href]')) {
      let u; try { u = new URL(a.getAttribute('href'), location.href); } catch { continue; }
      if (!/^https?:$/.test(u.protocol)) continue;
      const href = u.href.split('#')[0];
      const label = txt(a.textContent || a.querySelector('img')?.alt || a.title || a.getAttribute('aria-label'), 110);
      if (label.length < 3 || seen.has(href) || a.closest(outside) || !visible(a)) continue;
      seen.add(href);
      items.push({ label, href, host: u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? txt(u.pathname, 50) : ''), ext: u.hostname !== location.hostname });
      if (items.length >= 60) break;
    }
    summary = { count: items.length };
  } else {
    const seen = new Set();
    const og = document.querySelector('meta[property="og:image"]')?.content;
    const push = (src, alt, w, h) => {
      let u; try { u = new URL(src, location.href); } catch { return; }
      if (!/^https?:$/.test(u.protocol) || seen.has(u.href)) return;
      seen.add(u.href); items.push({ src: u.href, alt: txt(alt, 80), w, h });
    };
    for (const img of document.images) {
      const r = img.getBoundingClientRect();
      const w = img.naturalWidth || r.width, h = img.naturalHeight || r.height;
      if (w < 120 || h < 80 || !visible(img)) continue;
      push(img.currentSrc || img.src, img.alt, w, h);
      if (items.length >= 60) break;
    }
    if (og && !items.length) push(og, 'Image de la page', 0, 0);
    summary = { count: items.length };
  }
  if (!items.length) return { ok: true, ...summary, count: 0 };

  // ─── fenêtre de résultats ───
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:block';
  const root = host.attachShadow({ mode: 'closed' });
  const css = `
    .bg { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: grid; place-items: center; animation: fade .2s; font: 13.5px/1.45 system-ui, "Segoe UI", sans-serif; }
    @keyframes fade { from { opacity: 0; } }
    .card { width: min(620px, calc(100vw - 40px)); max-height: min(74vh, 720px); display: flex; flex-direction: column; border-radius: 22px; overflow: hidden;
      background: #161617; color: #e5e5e8; box-shadow: inset 0 0 0 1px rgba(255,255,255,.08), 0 30px 80px rgba(0,0,0,.55); animation: pop .32s cubic-bezier(.22,1,.36,1); }
    @keyframes pop { from { opacity: 0; transform: translateY(10px) scale(.98); } }
    .head { display: flex; align-items: center; gap: 10px; padding: 16px 18px 12px; }
    .head b { flex: 1; font-size: 15px; font-weight: 650; } .head small { color: #8e8e93; font-size: 12.5px; }
    .x { all: unset; cursor: pointer; width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; color: #a1a1a6; }
    .x:hover { background: #2a2a2d; color: #fff; }
    .list { overflow: auto; padding: 0 8px 10px; scrollbar-color: #3a3a3e transparent; }
    .row { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 12px; border-radius: 13px; }
    .row:hover, .row:focus-visible { background: #222224; }
    .row .l { flex: 1; min-width: 0; } .row .l div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row .s { color: #8e8e93; font-size: 12px; }
    .price { font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; color: #f2f2f4; }
    .old { color: #7c7c80; text-decoration: line-through; font-weight: 500; }
    .best { font-size: 11px; padding: 2px 7px; border-radius: 7px; background: #2c2c2f; color: #d6d6da; margin-left: 6px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; padding: 0 12px 14px; overflow: auto; }
    .grid a { display: block; aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: #222224; }
    .grid img { width: 100%; height: 100%; object-fit: cover; transition: transform .25s; } .grid a:hover img { transform: scale(1.04); }
    @media (prefers-color-scheme: light) { .card { background: #fbfbfa; color: #1d1d1f; } .row:hover { background: #efefec; } .price { color: #111; } .x:hover { background: #e6e6e2; color: #000; } .best { background: #e6e6e2; color: #333; } }`;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(css); root.adoptedStyleSheets = [sh]; }
  catch { const st = document.createElement('style'); st.textContent = css; root.append(st); }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const bg = mk('div', 'bg'), card = mk('div', 'card'), head = mk('div', 'head');
  const fr = (v) => v.toLocaleString('fr-FR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const titles = {
    prices: `${summary.count} prix`, links: `${items.length} lien${items.length > 1 ? 's' : ''}`, images: `${items.length} image${items.length > 1 ? 's' : ''}`,
  };
  const sub = kind === 'prices' && summary.count > 1 ? `de ${fr(summary.min)} ${summary.cur} à ${fr(summary.max)} ${summary.cur}` : location.hostname.replace(/^www\./, '');
  const x = mk('button', 'x', '✕'); x.title = 'Fermer (Échap)';
  head.append(mk('b', '', titles[kind]), mk('small', '', sub), x);
  card.append(head);
  const shut = () => { host.remove(); removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  addEventListener('keydown', onKey, true);
  x.onclick = shut;
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) shut(); });
  if (kind === 'images') {
    const grid = mk('div', 'grid');
    for (const it of items) {
      const a = mk('a'); a.href = it.src; a.target = '_blank'; a.rel = 'noopener'; a.title = it.alt || it.src;
      const im = mk('img'); im.src = it.src; im.alt = it.alt; im.loading = 'lazy';
      a.append(im); grid.append(a);
    }
    card.append(grid);
  } else {
    const list = mk('div', 'list');
    const min = summary.min;
    for (const it of items) {
      const row = kind === 'links' ? mk('a', 'row') : mk('button', 'row');
      const l = mk('div', 'l');
      l.append(mk('div', '', it.label), mk('div', 's', kind === 'links' ? it.host : it.old ? 'ancien prix' : ''));
      row.append(l);
      if (kind === 'prices') {
        const p = mk('span', 'price' + (it.old ? ' old' : ''), it.display);
        if (!it.old && it.value === min && summary.count > 2) p.append(mk('span', 'best', 'le moins cher'));
        row.append(p);
        row.onclick = () => {
          shut();
          if (!it.el) return;
          it.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          const o = it.el.style.outline, oo = it.el.style.outlineOffset, br = it.el.style.borderRadius;
          it.el.style.outline = '2px solid #d6d6da'; it.el.style.outlineOffset = '4px'; it.el.style.borderRadius = '6px';
          setTimeout(() => { it.el.style.outline = o; it.el.style.outlineOffset = oo; it.el.style.borderRadius = br; }, 1800);
        };
      } else { row.href = it.href; row.target = '_top'; }
      list.append(row);
    }
    card.append(list);
  }
  bg.append(card);
  root.append(bg);
  (document.body || document.documentElement).append(host);
  return { ok: true, ...summary, count: kind === 'prices' ? summary.count : items.length };
}

// Vidéo de la page : celle qui joue, sinon la plus grande
function videoScript(opt) {
  const all = [...document.querySelectorAll('video')];
  const area = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
  const v = all.filter((x) => x.readyState > 0 || x.currentSrc).sort((a, b) => (Number(!b.paused) - Number(!a.paused)) || area(b) - area(a))[0];
  if (!v) return { ok: false, none: true };
  const live = !Number.isFinite(v.duration) || v.duration === 0;
  switch (opt.action) {
    case 'seek': {
      if (live && !(v.seekable && v.seekable.length && v.seekable.end(v.seekable.length - 1) - v.seekable.start(0) > 30)) return { ok: false, live: true };
      const end = Number.isFinite(v.duration) ? v.duration : v.seekable.end(v.seekable.length - 1);
      const start = v.seekable && v.seekable.length ? v.seekable.start(0) : 0;
      v.currentTime = Math.max(start, Math.min(end - 0.5, opt.to != null ? opt.to : v.currentTime + opt.value));
      return { ok: true, t: v.currentTime, duration: v.duration };
    }
    case 'rate': {
      const r = opt.rel ? v.playbackRate + opt.rel : opt.value;
      v.playbackRate = Math.max(0.25, Math.min(4, Math.round(r * 100) / 100));
      return { ok: true, rate: v.playbackRate };
    }
    case 'pause': v.pause(); return { ok: true, paused: true };
    case 'play': { const p = v.play(); if (p && p.catch) p.catch(() => {}); return { ok: true, paused: false }; }
    case 'mute': v.muted = !v.muted; return { ok: true, muted: v.muted };
    default: return { ok: false };
  }
}

// Infos pour « sauvegarde cette page dans mes notes »
function notePageScript() {
  const meta = (s) => (document.querySelector(s)?.getAttribute('content') || '').trim();
  let title = (meta('meta[property="og:title"]') || document.title || location.hostname).replace(/\s+/g, ' ').trim();
  // « Titre | Nom du site » → « Titre »
  const cut = /^(.{15,})\s+[|–—·-]\s+(.{1,32})$/.exec(title);
  if (cut) title = cut[1].trim();
  const canon = document.querySelector('link[rel=canonical]')?.href || '';
  const desc = meta('meta[name=description]') || meta('meta[property="og:description"]');
  const root = document.querySelector('article') || document.querySelector('main, [role=main]') || document.body;
  const paras = [...root.querySelectorAll('p')].filter((p) => !p.closest('nav,aside,footer,form,header'))
    .map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim()).filter((x) => x.length > 60).slice(0, 10);
  return { title, url: location.href, canon, desc, paras, sel: String(getSelection() || '').replace(/\s+/g, ' ').trim().slice(0, 800) };
}

module.exports = {
  WORLD, cleanUrl, keySentences,
  reader: (mode) => call(readerScript, { mode }),
  extract: (kind) => call(extractScript, { kind }),
  video: (action, value) => call(videoScript, { action, ...(value || {}) }),
  notePage: () => call(notePageScript),
  _scripts: { readerScript, extractScript, videoScript, notePageScript },
};
