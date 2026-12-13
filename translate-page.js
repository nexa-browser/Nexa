'use strict';
// Traduction de page : script injecté dans un monde isolé (WORLD 1005), invisible pour les scripts du site.
//
// Principe : on ne crée ni ne supprime aucun élément de la page. Les éléments, leurs écouteurs et leurs styles
// restent les mêmes, et la mise en page ne bouge pas.
//  1. collect() découpe la page en « segments » : le texte en ligne d'un bloc (paragraphe, titre, cellule…),
//     avec ses balises en ligne (<a>, <b>, <span>…) remplacées par des repères <g0>…</g0>. Un moteur qui sait
//     traduire du HTML garde ces repères : « Click <g0>here</g0> to continue » → « Cliquez <g0>ici</g0> pour
//     continuer ». Un élément sans lettres (référence « [3] », image, code) devient <x></x> et reste tel quel.
//     Seuls les blocs visibles (CSS) sont pris, ceux à l'écran d'abord.
//  2. apply() :
//     - repères dans le même ordre : la traduction est redistribuée dans les nœuds texte d'origine, morceau par
//       morceau (repéré par l'élément qui le précède), en gardant les espaces de bord ;
//     - ordre changé (paragraphe plein de liens) : les mêmes éléments sont remis dans l'ordre de la phrase
//       traduite, à l'intérieur de leur bloc (rebuild), comme le fait Firefox Translations.
//  3. Un MutationObserver signale le contenu ajouté (défilement infini, menus) : le prochain collect() le prend.
//     Si le site réécrit un texte déjà traduit, sa nouvelle version devient l'original.
//  4. restore() remet l'ordre et le texte d'origine (sauf les textes que le site a changés depuis).
const WORLD = 1005;

// Détection de langue sans réseau : écriture (cyrillique, CJK…) puis mots-outils fréquents.
// Utilisée dans la page (injectée par toString) et par main.js pour le texte sélectionné.
function detectLang(text, htmlLang) {
  const s = String(text || '').slice(0, 8000);
  const count = (re) => (s.match(re) || []).length;
  const letters = count(/\p{L}/gu);
  const hl = String(htmlLang || '').toLowerCase().split(/[-_]/)[0];
  if (letters < 2) return { lang: hl || '', conf: hl ? 0.4 : 0 };
  const scripts = [
    ['ja', count(/[぀-ヿ]/g) * 3], ['ko', count(/[가-힯]/g)], ['zh', count(/[一-鿿]/g)],
    ['ru', count(/[Ѐ-ӿ]/g)], ['ar', count(/[؀-ۿ]/g)], ['he', count(/[֐-׿]/g)],
    ['el', count(/[Ͱ-Ͽ]/g)], ['hi', count(/[ऀ-ॿ]/g)],
  ].sort((a, b) => b[1] - a[1]);
  if (scripts[0][1] > letters * 0.3) {
    let l = scripts[0][0];
    if (l === 'ru' && /[іїєґ]/i.test(s)) l = 'uk';
    if (l === 'zh' && count(/[぀-ヿ]/g)) l = 'ja';
    return { lang: l, conf: 0.95 };
  }
  const W = {
    fr: 'le les des est et une du qui dans pour pas sur au aux avec ce cette il elle sont nous vous mais ou leur ont ete fait peut tout etre je tu sa son ses',
    en: 'the and is are of to that it for with as was on be this you not have from by at or but they which will can has your our we',
    de: 'der die das und ist nicht ein eine zu den mit sich auf fur ich auch es dem von werden sind wird bei oder wir sie',
    es: 'el los las y que es por con para no se del al una lo como mas pero sus esta este son hay muy',
    it: 'il di che e per non sono con del della le gli un una alla si ma anche questo come nel sul',
    pt: 'o os as e que do da em um uma para com nao se por mais dos das como mas ao foi voce',
    nl: 'de het een en van is dat niet op te zijn met voor ik je die er maar ook aan wordt',
  };
  const sets = Object.fromEntries(Object.entries(W).map(([l, w]) => [l, new Set(w.split(' '))]));
  const words = s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]+/g) || [];
  const score = Object.fromEntries(Object.keys(W).map((l) => [l, 0]));
  let total = 0;
  for (const w of words.slice(0, 1500)) for (const l in sets) if (sets[l].has(w)) { score[l]++; total++; }
  // indices propres au français : accents et apostrophes élidées (l', d', qu')
  if (/[éèêàùçœ]/i.test(s)) score.fr += 1 + Math.min(4, count(/[éèêàùçœ]/gi) / 6);
  if (/\b(l|d|qu|n|j|c|s)['’]\p{L}/iu.test(s)) score.fr += 2;
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const [lang, top] = best[0];
  if (top < 1) return { lang: hl || '', conf: hl ? 0.4 : 0 };
  let conf = top / Math.max(1, total + 1) * Math.min(1, top / 6);
  if (hl === lang) conf = Math.min(1, conf + 0.3);
  return { lang, conf: Math.round(conf * 100) / 100 };
}

// ── Script de la page
function pageEngine(op, arg) {
  const S = window.__nexaTr || (window.__nexaTr = {
    on: false, seq: 0, dirty: true, obs: null,
    orig: new WeakMap(),      // nœud texte (ou [élément, attribut]) → texte d'origine
    wrote: new WeakMap(),     // nœud texte → texte écrit par Nexa (pour reconnaître nos propres écritures)
    touched: new Set(),       // nœuds modifiés (pour restore)
    queued: new WeakSet(),    // nœuds déjà envoyés au moteur
    pending: new Map(),       // id → segment en attente de traduction
    attrs: [],                // [élément, attribut, original, écrit]
    rebuilt: [],              // [conteneur, enfants d'origine] : paragraphes remis dans l'ordre de la traduction
  });
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION|CODE|PRE|KBD|SAMP|VAR|SVG|MATH|CANVAS|IFRAME|OBJECT|TEMPLATE|HEAD|TITLE)$/;
  const BLOCK = /^(block|flex|grid|list-item|table|table-cell|table-row|table-caption|table-row-group|table-header-group|table-footer-group|flow-root|inline-flex|inline-grid|contents)$/;
  const LETTER = /\p{L}/u;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const disp = new Map();
  const display = (el) => { let d = disp.get(el); if (d === undefined) { d = getComputedStyle(el).display; disp.set(el, d); } return d; };
  const skipEl = (el) => SKIP.test(el.tagName) || el.isContentEditable || el.getAttribute('translate') === 'no' || el.classList?.contains('notranslate') || el.closest?.('[translate="no"],.notranslate,[contenteditable=""],[contenteditable="true"]');
  const isBlock = (el) => el.tagName === 'BR' || el.tagName === 'HR' || BLOCK.test(display(el)) || el.tagName === 'LI' || el.tagName === 'TD';

  function observe() {
    if (S.obs) return;
    S.obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') {
          const n = m.target;
          if (S.wrote.has(n) && n.data !== S.wrote.get(n)) {
            // le site a réécrit ce texte : sa version devient l'original, à retraduire
            S.wrote.delete(n); S.orig.delete(n); S.touched.delete(n); S.queued.delete(n); S.dirty = true;
          } else if (!S.wrote.has(n)) S.dirty = true;
        } else S.dirty = true;
      }
    });
    S.obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden', 'aria-expanded'] });
  }

  // segments : texte en ligne d'un bloc, découpé aux sous-blocs
  function collect(opt) {
    S.on = true; observe();
    if (!S.dirty && !opt.force) return { items: [] };
    S.dirty = false; disp.clear();
    const vh = innerHeight;
    const segs = [];
    const roots = new Set();
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (S.queued.has(n) || !LETTER.test(n.data)) continue;
      const p = n.parentElement;
      if (!p || skipEl(p)) continue;
      let r = p;
      while (r && r !== document.body && !isBlock(r)) r = r.parentElement;
      roots.add(r || document.body);
    }
    for (const root of roots) {
      if (root !== document.body && root.checkVisibility && !root.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) continue;
      const rect = root.getBoundingClientRect();
      if (!rect.width && !rect.height && root !== document.body) continue;
      // parcours du bloc : texte + repères des éléments en ligne ; un sous-bloc coupe le segment
      // « simple » : le segment couvre tout le bloc (ni sous-bloc, ni élément vide, ni nœud déjà traité) ;
      // seul un segment simple peut être remis dans l'ordre de la traduction (voir rebuild)
      let cur = null, plain = true;
      const segs0 = segs.length;
      const flush = () => {
        if (cur) for (let i = cur.stack.length - 1; i > 0; i--) cur.html += `</${cur.stack[i].id}>`;   // repères encore ouverts (un sous-bloc coupe un élément en ligne)
        if (cur && cur.slots.length && LETTER.test(cur.plain)) segs.push(cur);
        cur = null;
      };
      const start = () => { if (!cur) cur = { html: '', plain: '', slots: [], tags: 0, stack: [{ id: 'r', last: '^', xn: 0 }], els: { r: root }, par: {}, xs: {}, top: rect.top, bot: rect.bottom }; return cur; };
      const walk = (el) => {
        for (const c of el.childNodes) {
          if (c.nodeType === 3) {
            if (!c.data) continue;
            if (S.queued.has(c)) { if (c.data.trim()) plain = false; continue; }
            const s = start(), t = s.stack[s.stack.length - 1];
            const txt = c.data.replace(/\s+/g, ' ');
            s.html += esc(txt); s.plain += txt;
            s.slots.push({ node: c, key: t.id + '|' + t.last });
          } else if (c.nodeType === 1) {
            // élément sans lettres (référence « [3] », image, ancre vide…) : laissé tel quel, comme le code
            if (skipEl(c) || !LETTER.test(c.textContent)) {
              const s = start(), t = s.stack[s.stack.length - 1];
              s.html += '<x></x>'; t.last = 'x' + t.xn++; (s.xs[t.id] || (s.xs[t.id] = [])).push(c);
              continue;
            }
            if (isBlock(c)) { plain = false; flush(); continue; }   // traité comme bloc à part
            // élément en ligne : repère <gN>, retiré s'il ne contient aucun texte
            const s = start(), parent = s.stack[s.stack.length - 1];
            const id = 'g' + s.tags++;
            const mark = s.html.length, slotsBefore = s.slots.length;
            s.html += `<${id}>`; s.stack.push({ id, last: '^', xn: 0 }); s.els[id] = c; s.par[id] = parent.id;
            walk(c);
            if (cur !== s) { continue; }   // un sous-bloc a coupé le segment
            s.stack.pop();
            if (s.slots.length === slotsBefore) { s.html = s.html.slice(0, mark); s.tags--; delete s.els[id]; plain = false; continue; }
            s.html += `</${id}>`; parent.last = id;
          }
        }
      };
      walk(root);
      flush();
      for (let i = segs0; i < segs.length; i++) segs[i].plainBlock = plain && segs.length - segs0 === 1;
    }
    // à l'écran d'abord, puis dans l'ordre de la page
    const near = (s) => (s.top < vh && s.bot > 0 ? 0 : s.top > -vh && s.top < vh * 2 ? 1 : 2);
    segs.sort((a, b) => near(a) - near(b) || a.top - b.top);
    const max = opt.max || 120;
    let chars = 0;
    const items = [];
    for (const s of segs) {
      if (items.length >= max || chars > (opt.chars || 16000)) { S.dirty = true; break; }
      const id = ++S.seq;
      for (const sl of s.slots) S.queued.add(sl.node);
      S.pending.set(id, s);
      chars += s.html.length;
      items.push({ id, text: s.tags ? s.html : s.plain.trim(), html: s.tags > 0, plain: s.plain.trim() });
    }
    // attributs lisibles : title, placeholder, alt — relevés une fois, puis traduits par petits lots
    // après le texte (une page peut avoir des centaines de liens avec une info-bulle)
    if (!S.attrQ) {
      S.attrQ = [];
      for (const el of document.querySelectorAll('[title],[placeholder],img[alt]')) {
        if (el.closest('[translate="no"],.notranslate') || /^(SCRIPT|STYLE|SVG|CODE|PRE)$/.test(el.tagName)) continue;
        for (const a of ['title', 'placeholder', 'alt']) {
          const v = el.getAttribute(a);
          if (v && LETTER.test(v) && v.length <= 300) S.attrQ.push([el, a, v]);
        }
      }
    }
    while (S.attrQ.length && items.length < max && chars <= (opt.chars || 16000)) {
      const [el, a, v] = S.attrQ.shift();
      if (!el.isConnected || el.getAttribute(a) !== v) continue;
      const id = ++S.seq;
      S.pending.set(id, { attr: [el, a, v] });
      chars += v.length;
      items.push({ id, text: v, html: false, plain: v });
    }
    if (S.attrQ.length) S.dirty = true;
    return { items, more: S.dirty };
  }

  // texte traduit → nœuds d'origine
  function apply(pairs) {
    let n = 0;
    for (const [id, out] of pairs) {
      const s = S.pending.get(id);
      S.pending.delete(id);
      if (!s || !S.on || out == null) continue;
      if (s.attr) {
        const [el, a, v] = s.attr;
        if (el.getAttribute(a) !== v) continue;
        el.setAttribute(a, out); S.attrs.push([el, a, v, out]); n++;
        continue;
      }
      // regroupe le texte traduit par repère (balise + position entre ses enfants)
      const runs = new Map();
      const add = (k, t) => runs.set(k, (runs.get(k) || '') + t);
      if (/<g\d+>|<x>/.test(s.html) && /</.test(out)) {
        const tpl = document.createElement('template');
        tpl.innerHTML = out;
        // le moteur a changé l'ordre des éléments (« the <g0>red</g0> car » est simple, mais un paragraphe
        // plein de liens ne l'est pas) : les mêmes éléments sont remis dans l'ordre de la phrase traduite
        const order = (h) => [...h.matchAll(/<(g\d+)>/g)].map((m) => m[1]).join();
        if (s.plainBlock && order(s.html) !== order(out) && rebuild(s, tpl)) { n++; continue; }
        // morceau de texte → repère parent | repère qui le précède (« r|g3 » : dans le bloc, après </g3>).
        // Ce repérage résiste au réordonnancement et aux repères répétés par le moteur.
        const keys = new Set(s.slots.map((x) => x.key));
        const seen = new Set(), pre = new Map();
        const read = (node, tag, st) => {
          for (const c of node.childNodes) {
            if (c.nodeType === 3) {
              const k = tag + '|' + st.last;
              if (keys.has(k)) { add(k, (pre.has(tag) ? pre.get(tag) + ' ' : '') + c.data); pre.delete(tag); st.valid = k; }
              else if (st.valid) add(st.valid, ' ' + c.data);   // là où l'original n'avait pas de texte : rattaché au morceau précédent
              else pre.set(tag, (pre.get(tag) || '') + c.data);
            } else if (c.nodeType === 1) {
              const nm = c.tagName.toLowerCase();
              if (/^g\d+$/.test(nm)) {
                // repère répété (« <g1>achats</g1>, <g1>la</g1> ») : morceaux séparés d'une espace
                if (seen.has(nm)) add(nm + '|^', ' ');
                seen.add(nm);
                read(c, nm, { last: '^', xn: 0, valid: null });
                st.last = nm;
              } else if (nm === 'x') st.last = 'x' + st.xn++;
              else read(c, tag, st);   // balise ajoutée par le moteur : transparente
            }
          }
        };
        read(tpl.content, 'r', { last: '^', xn: 0, valid: null });
        for (const [tag, t] of pre) {   // texte avant tout morceau connu de ce repère : en tête du premier
          const k = [...keys].find((x) => x.startsWith(tag + '|'));
          if (k && t.trim()) runs.set(k, t + ' ' + (runs.get(k) || ''));
        }
      } else {
        // moteur en texte brut (ou repères perdus) : tout dans le premier nœud
        const tmp = document.createElement('template'); tmp.innerHTML = out;
        add(s.slots[0].key, tmp.content.textContent);
        for (const k of new Set(s.slots.map((x) => x.key))) if (!runs.has(k)) runs.set(k, '');
      }
      const anyText = [...runs.values()].some((x) => x.trim());
      // chaque repère : le 1er nœud reçoit la traduction (avec ses espaces de bord), les suivants se vident
      const groups = new Map();
      for (const sl of s.slots) { if (!groups.has(sl.key)) groups.set(sl.key, []); groups.get(sl.key).push(sl.node); }
      for (const [k, nodes] of groups) {
        const run = runs.get(k) || '';
        const t = run.replace(/\s+/g, ' ').trim();
        const orig = nodes.map((x) => x.data);
        if (!t && orig.join('').trim()) {
          // rien reçu pour ce morceau : quelques mots entre deux liens (« of », « or ») ont été fondus dans la
          // traduction voisine → on les efface ; sinon (texte d'un lien, phrase entière) on garde l'original
          const words = orig.join(' ').trim().split(/\s+/).length;
          if (!(k.startsWith('r|') && words <= 4 && anyText)) continue;
        }
        const last = nodes.length - 1;
        nodes.forEach((node, i) => {
          const o = orig[i];
          // espaces de bord : ceux de l'original, sinon ceux de la traduction
          // (« <a>loisirs</a>, and » → « <a>loisirs</a> et » : l'original commençait par une virgule)
          const lead = /^\s*/.exec(o)[0] || (t && /^\s/.test(run) ? ' ' : ''), trail = /\s*$/.exec(orig[last])[0] || (t && /\s$/.test(run) ? ' ' : '');
          const val = i === 0 ? lead + t + (last === 0 ? trail : '') : i === last ? trail : '';
          if (!S.orig.has(node)) S.orig.set(node, o);
          S.touched.add(node);
          S.wrote.set(node, val);
          if (node.data !== val) node.data = val;
        });
      }
      n++;
    }
    return { applied: n, pending: S.pending.size };
  }

  // reconstruit le contenu du bloc à partir de la traduction, avec ses propres éléments (mêmes nœuds,
  // mêmes écouteurs, mêmes styles). Un repère répété ne réutilise l'élément qu'une fois (le reste en texte) ;
  // un élément oublié par le moteur est remis à la fin, tel quel. Les enfants d'origine sont gardés pour restore().
  function rebuild(s, tpl) {
    for (const el of Object.values(s.els)) if (!el.isConnected) return false;
    const used = new Set(), saves = [];
    const build = (container, cid, onode) => {
      const kids = [], xs = s.xs[cid] || [];
      let xi = 0;
      const text = (t) => { if (!t) return; const tn = document.createTextNode(t); S.queued.add(tn); kids.push(tn); };
      const visit = (node) => {
        for (const c of node.childNodes) {
          if (c.nodeType === 3) text(c.data);
          else if (c.nodeType === 1) {
            const nm = c.tagName.toLowerCase();
            if (/^g\d+$/.test(nm)) {
              const el = s.els[nm];
              if (el && !used.has(nm) && s.par[nm] === cid) { used.add(nm); build(el, nm, c); kids.push(el); }
              else text(c.textContent);
            } else if (nm === 'x') { if (xs[xi]) kids.push(xs[xi]); xi++; }
            else visit(c);   // balise ajoutée par le moteur : transparente
          }
        }
      };
      visit(onode);
      for (const [id, el] of Object.entries(s.els)) if (id !== 'r' && s.par[id] === cid && !used.has(id)) { used.add(id); kids.push(el); }
      for (; xi < xs.length; xi++) kids.push(xs[xi]);
      // « monde. <x>Il » → « monde.<x> Il » : une référence reste collée au mot qui la précède
      for (let i = 1; i < kids.length - 1; i++) {
        if (!xs.includes(kids[i])) continue;
        let j = i; while (j + 1 < kids.length && xs.includes(kids[j + 1])) j++;   // « [3][4][5] »
        const a = kids[i - 1], b = kids[j + 1];
        if (b && a.nodeType === 3 && b.nodeType === 3 && S.queued.has(a) && S.queued.has(b) && /\s$/.test(a.data) && /^\S/.test(b.data)) {
          a.data = a.data.replace(/\s+$/, ''); b.data = ' ' + b.data;
        }
        i = j;
      }
      saves.push([container, [...container.childNodes]]);
      container.replaceChildren(...kids);
    };
    build(s.els.r, 'r', tpl.content);
    S.rebuilt.push(...saves);   // les plus profonds d'abord : restore() les reprend à l'envers
    return true;
  }

  function restore() {
    let n = 0;
    for (let i = S.rebuilt.length - 1; i >= 0; i--) {
      const [container, kids] = S.rebuilt[i];
      container.replaceChildren(...kids); n++;
    }
    for (const node of S.touched) {
      if (S.wrote.get(node) === node.data && S.orig.has(node)) { node.data = S.orig.get(node); n++; }
    }
    for (const [el, a, v, out] of S.attrs) if (el.getAttribute(a) === out) el.setAttribute(a, v);
    S.obs?.disconnect();
    delete window.__nexaTr;
    return { restored: n };
  }

  switch (op) {
    case 'detect': {
      const b = document.body;
      const sample = (document.title || '') + '\n' + (b ? b.innerText.slice(0, 8000) : '');
      return { ...DETECT(sample, document.documentElement.lang), htmlLang: document.documentElement.lang || '', on: !!window.__nexaTr?.on };
    }
    case 'collect': return collect(arg || {});
    case 'apply': return apply(arg || []);
    case 'restore': return window.__nexaTr ? restore() : { restored: 0 };
    case 'status': return { on: !!window.__nexaTr?.on, pending: window.__nexaTr?.pending.size || 0 };
    default: return null;
  }
}

const build = (op, arg) => `(() => { const DETECT = ${detectLang.toString()}; return (${pageEngine.toString()})(${JSON.stringify(op)}, ${JSON.stringify(arg ?? null)}); })()`;

module.exports = {
  WORLD, detectLang,
  detect: () => build('detect'),
  collect: (opt) => build('collect', opt || {}),
  apply: (pairs) => build('apply', pairs),
  restore: () => build('restore'),
  status: () => build('status'),
};
