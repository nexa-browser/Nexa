'use strict';
// Traduction de Nexa : moteurs interchangeables + cache local.
//
//  • Un moteur = { id, label, remote, ready(cfg), html, translate(segments, from, to, cfg) → textes traduits }.
//    - « libre » : un serveur LibreTranslate choisi par l'utilisateur (le sien, ou une instance publique).
//      Les requêtes partent d'une session Electron à part, en mémoire : ni cookies, ni cache, ni Referer,
//      ni empreinte du navigateur (en-têtes réduits au strict minimum).
//    - « local » : moteur hors ligne (Bergamot / Firefox Translations en WebAssembly, translate-local.js),
//      présent si vendor/translate contient le moteur et au moins un modèle (ex. models/enfr).
//    Choix automatique (réglage vide) : « local » pour les langues dont le modèle est sur le PC, sinon « libre ».
//    - « fake » : moteur de test (NEXA_TRANSLATE_FAKE), aucune requête.
//  • Cache : texte source → traduction, par moteur et paire de langues, dans userData/translate-cache.json
//    (5 000 entrées au plus, les plus anciennes partent d'abord). Les onglets privés n'y écrivent rien.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LANGS = {
  fr: 'français', en: 'anglais', de: 'allemand', es: 'espagnol', it: 'italien', pt: 'portugais', nl: 'néerlandais',
  pl: 'polonais', ru: 'russe', uk: 'ukrainien', ja: 'japonais', zh: 'chinois', ko: 'coréen', ar: 'arabe', tr: 'turc',
  sv: 'suédois', da: 'danois', no: 'norvégien', fi: 'finnois', cs: 'tchèque', el: 'grec', he: 'hébreu', hi: 'hindi',
};
const langName = (l) => LANGS[l] || l;
// « de l'anglais », « du japonais »
const fromName = (l) => { const n = langName(l); return /^[aeiouéh]/i.test(n) ? `de l'${n}` : `du ${n}`; };

const MAX_CACHE = 5000;
const BATCH_CHARS = 4500, BATCH_ITEMS = 40;

function create({ dataDir, getConfig, fetchClean, localDir }) {
  const file = path.join(dataDir, 'translate-cache.json');
  let cache = new Map(), dirty = false, saveT = null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(raw)) cache = new Map(raw.slice(-MAX_CACHE));
  } catch {}
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      if (!dirty) return; dirty = false;
      try { fs.writeFileSync(file + '.tmp', JSON.stringify([...cache])); fs.renameSync(file + '.tmp', file); } catch {}
    }, 1500);
  };
  const key = (eng, from, to, text) => crypto.createHash('sha1').update(`${eng}\u0000${from}\u0000${to}\u0000${text}`).digest('base64').slice(0, 22);
  const put = (k, v) => {
    cache.delete(k); cache.set(k, v);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    dirty = true;
  };

  // ── Moteurs
  const engines = {};
  function registerEngine(e) { engines[e.id] = e; }

  registerEngine({
    id: 'libre', label: 'LibreTranslate', remote: true, html: true,
    ready: (c) => /^https?:\/\/[^\s/]+/i.test(c.libreUrl || ''),
    async translate(items, from, to, c) {
      const base = String(c.libreUrl).replace(/\/+$/, '').replace(/\/translate$/, '');
      const body = { q: items.map((i) => i.text), source: from || 'auto', target: to, format: items[0]?.html ? 'html' : 'text' };
      if (c.libreKey) body.api_key = c.libreKey;
      const r = await fetchClean(base + '/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
      });
      let j = null; try { j = await r.json(); } catch {}
      if (!r.ok) throw new Error(j?.error || `Le serveur de traduction a répondu ${r.status}`);
      const out = Array.isArray(j?.translatedText) ? j.translatedText : [j?.translatedText];
      if (out.length !== items.length) throw new Error('Réponse du serveur de traduction incomplète');
      return out.map((t) => String(t ?? ''));
    },
  });

  if (localDir) { try { registerEngine(require('./translate-local').createLocalEngine(localDir)); } catch {} }

  if (process.env.NEXA_TRANSLATE_FAKE) {
    // dictionnaire minuscule + marque « ⟨fr⟩ » : assez pour vérifier ce qui est envoyé et où ça revient
    const DICT = { hello: 'bonjour', world: 'monde', the: 'le', red: 'rouge', car: 'voiture', click: 'cliquez', here: 'ici', to: 'pour', continue: 'continuer', news: 'actualités', read: 'lire', more: 'plus', search: 'rechercher', weather: 'météo', today: "aujourd'hui", is: 'est', sunny: 'ensoleillé' };
    const tr = (s) => s.replace(/[A-Za-z]+/g, (w) => { const d = DICT[w.toLowerCase()]; return d ? (w[0] === w[0].toUpperCase() ? d[0].toUpperCase() + d.slice(1) : d) : w; });
    registerEngine({
      id: 'fake', label: 'Moteur de test', remote: false, html: true, ready: () => true,
      async translate(items) {
        await new Promise((r) => setTimeout(r, 60));
        // en HTML, seul le texte hors balises est traduit ; la marque va sur le premier morceau de texte
        return items.map((i) => {
          let marked = false;
          return i.text.replace(/(^|>)([^<]+)/g, (m, a, txt) => {
            if (!txt.trim()) return m;
            const out = tr(txt);
            if (marked) return a + out;
            marked = true;
            return a + out.replace(/^(\s*)/, '$1⟨fr⟩ ');
          });
        });
      },
    });
  }

  const cfg = () => ({ engine: '', libreUrl: '', libreKey: '', selection: true, target: 'fr', ...(getConfig() || {}) });
  // moteur pour une paire de langues (from peut être '' ou 'auto' si inconnue)
  function current(from, to) {
    const c = cfg();
    to = to || c.target || 'fr';
    const L = engines.local;
    const localOk = !!(L && L.ready(c) && L.supports(from, to));
    let id = c.engine;
    if (!id) id = process.env.NEXA_TRANSLATE_FAKE ? 'fake' : localOk ? 'local' : 'libre';
    const e = engines[id] || null;
    let reason = '';
    if (!e || !e.ready(c)) reason = !c.engine && L && L.ready(c) && from && from !== 'auto' ? 'no-pair' : 'no-engine';
    else if (e.supports && from && from !== 'auto' && !e.supports(from, to)) reason = 'no-pair';
    return { e, c, to, reason };
  }
  function status(from) {
    const { e, c, reason } = current(from);
    return { engine: e?.id || '', label: e?.label || '', remote: !!e?.remote, ready: !reason, reason, choice: c.engine || '', target: c.target, selection: c.selection !== false,
      localPairs: engines.local ? engines.local.pairs() : [],
      engines: Object.values(engines).map((x) => ({ id: x.id, label: x.label, remote: x.remote, ready: x.ready(c) })) };
  }

  // items = [{ text, html? }] ; renvoie les traductions dans le même ordre
  async function translate(items, { from = 'auto', to, priv = false } = {}) {
    const cur = current(from, to);
    const { e, c } = cur;
    to = cur.to;
    if (cur.reason) { const err = new Error(cur.reason === 'no-pair' ? 'Pas de modèle hors ligne pour cette langue' : 'Aucun moteur de traduction configuré'); err.code = cur.reason; throw err; }
    const out = new Array(items.length);
    const miss = new Map();   // texte → indices
    items.forEach((it, i) => {
      const k = key(e.id + (it.html ? ':h' : ''), from, to, it.text);
      if (cache.has(k)) { out[i] = cache.get(k); if (!priv) { cache.delete(k); cache.set(k, out[i]); } return; }
      const m = miss.get(it.text + (it.html ? '\u0001' : ''));
      if (m) m.idx.push(i); else miss.set(it.text + (it.html ? '\u0001' : ''), { it, k, idx: [i] });
    });
    const todo = [...miss.values()];
    let hits = items.length - todo.reduce((n, m) => n + m.idx.length, 0);
    // lots : au plus 40 segments ou 4 500 caractères, même format (texte ou HTML)
    for (let i = 0; i < todo.length;) {
      const batch = []; let chars = 0;
      while (i < todo.length && batch.length < BATCH_ITEMS && (chars + todo[i].it.text.length <= BATCH_CHARS || !batch.length) && (!batch.length || !!batch[0].it.html === !!todo[i].it.html)) {
        chars += todo[i].it.text.length; batch.push(todo[i++]);
      }
      const res = await e.translate(batch.map((b) => ({ text: b.it.text, html: !!b.it.html && e.html })), from, to, c);
      batch.forEach((b, j) => {
        const failed = res[j] == null;   // passage que le moteur n'a pas pu traduire : texte d'origine, sans cache
        for (const ix of b.idx) out[ix] = failed ? b.it.text : res[j];
        if (!priv && !failed) put(b.k, res[j]);
      });
    }
    if (!priv && todo.length) save();
    return { texts: out, engine: e.id, cached: hits };
  }

  function clear() { const n = cache.size; cache.clear(); dirty = true; save(); return n; }
  return { translate, status, registerEngine, clear, cacheSize: () => cache.size, stop: () => engines.local?.stop?.(), stopIdle: () => engines.local?.stopIdle?.(), setIdle: (ms) => engines.local?.setIdle?.(ms), localRunning: () => !!engines.local?.running?.(), flush: () => { if (dirty) { dirty = false; try { fs.writeFileSync(file, JSON.stringify([...cache])); } catch {} } } };
}

module.exports = { create, LANGS, langName, fromName };
