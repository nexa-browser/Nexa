'use strict';
const $ = (s) => document.querySelector(s);
const api = window.nexaUI;

let state = null;
let editing = false;
const tabEls = new Map();

const sfx = (name) => window.NexaSfx?.play(name);
const svg = (id, cls = '') => `<svg class="ico ${cls}"><use href="#${id}"/></svg>`;
const isHome = (url) => !url || url.startsWith('nexa://home');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ───────── Onglets ─────────
function makeTab(id) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.innerHTML = `<span class="fav"></span><span class="title"></span><button class="audio" hidden></button><button class="close" title="Fermer (Ctrl+W)">${svg('i-close')}</button>`;
  el.querySelector('.audio').addEventListener('mousedown', (e) => e.stopPropagation());
  el.querySelector('.audio').addEventListener('click', (e) => { e.stopPropagation(); api.send('mute-tab', id); });
  el.addEventListener('pointerdown', (e) => tabPointerDown(e, id, el));
  el.addEventListener('pointermove', tabPointerMove);
  el.addEventListener('pointerup', tabPointerUp);
  el.addEventListener('pointercancel', tabPointerUp);
  el.addEventListener('lostpointercapture', tabPointerUp);
  el.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); api.send('close-tab', id); } });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); api.send('tab-menu', { id }); });
  el.querySelector('.close').addEventListener('click', (e) => { e.stopPropagation(); api.send('close-tab', id); });

  return el;
}

// ───────── Déplacement des onglets (façon Chrome) ─────────
// L'onglet suit le curseur, les autres glissent pour lui faire de la place.
// Tiré hors de la barre (ou hors de la fenêtre) → il part dans une nouvelle fenêtre Nexa.
let drag = null;
const TEAR_Y = 56;
function tabPointerDown(e, id, el) {
  if (e.button !== 0 || e.target.closest('.close, .audio') || drag) return;
  if (state?.activeId !== id) { sfx('tick'); api.send('activate', id); }
  // prev : l'onglet affiché avant le clic (il restera à gauche si l'onglet est lâché sur la moitié droite)
  drag = { id, el, x0: e.clientX, y0: e.clientY, pid: e.pointerId, started: false, to: -1, tear: false, zone: false, prev: state?.activeId };
  try { el.setPointerCapture(e.pointerId); } catch {}
}
function startTabDrag() {
  const els = [...$('#tabs').children];
  drag.els = els;
  drag.from = els.indexOf(drag.el);
  drag.to = drag.from;
  drag.rects = els.map((x) => x.getBoundingClientRect());
  drag.rect = drag.rects[drag.from];
  drag.step = drag.rect.width + 4;
  // les onglets épinglés restent entre eux, en tête
  const pinned = els.filter((x) => x.classList.contains('pinned')).length;
  const isPin = drag.el.classList.contains('pinned');
  drag.lo = isPin ? 0 : pinned; drag.hi = isPin ? pinned - 1 : els.length - 1;
  drag.stripBottom = $('#tabstrip').getBoundingClientRect().bottom;
  drag.started = true;
  document.body.classList.add('tab-dragging');
  els.forEach((x) => x.classList.add('shifting'));
  drag.el.classList.remove('shifting');
  drag.el.classList.add('lifted');
}
function tabPointerMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.started) { if (Math.hypot(dx, dy) < 6) return; startTabDrag(); }
  const { rects, rect, from } = drag;
  const outside = e.clientY > drag.stripBottom + TEAR_Y || e.clientY < -24 || e.clientX < -24 || e.clientX > innerWidth + 24;
  if (outside !== drag.tear) {
    drag.tear = outside;
    drag.el.classList.toggle('tearing', outside);
    document.body.classList.toggle('tab-tearing', outside);
    if (outside) sfx('tick');
  }
  // lâché sur la moitié droite de la page → écran scindé (aperçu en direct pendant le glisser)
  const pageTop = $('#toolbar').getBoundingClientRect().bottom;
  const zone = drag.tear && (state?.tabs.length || 0) > 1 && e.clientY > pageTop + 16 && e.clientY < innerHeight - 4
    && e.clientX > innerWidth / 2 && e.clientX < innerWidth - 4;
  if (zone !== drag.zone) {
    drag.zone = zone;
    document.body.classList.toggle('tab-splitting', zone);
    api.send('split-preview', zone ? { id: drag.id, left: drag.prev } : null);
    if (zone) sfx('tick');
  }
  const minDx = rects[drag.lo].left - rect.left, maxDx = rects[drag.hi].right - rect.right;
  const cx = Math.max(minDx, Math.min(maxDx, dx));
  const lift = drag.tear ? Math.max(-14, Math.min(dy, 22)) : Math.max(-3, Math.min(dy * 0.15, 6));
  drag.el.style.transform = `translate(${cx}px, ${lift}px)${drag.tear ? ' scale(.94)' : ''}`;
  // place cible : nombre d'onglets dont le centre est passé
  let to = from;
  if (!drag.tear) {
    const center = rect.left + rect.width / 2 + cx;
    to = 0;
    rects.forEach((r, i) => { if (i !== from && center > r.left + r.width / 2) to++; });
    to = Math.max(drag.lo, Math.min(drag.hi, to));
  }
  if (to !== drag.to) {
    drag.to = to;
    drag.els.forEach((x, i) => {
      if (i === from) return;
      let s = 0;
      if (from < to && i > from && i <= to) s = -drag.step;
      else if (to < from && i >= to && i < from) s = drag.step;
      x.style.transform = s ? `translateX(${s}px)` : '';
    });
  }
}
function tabPointerUp(e) {
  if (!drag || (e.pointerId != null && e.pointerId !== drag.pid)) return;
  const d = drag; drag = null;
  try { d.el.releasePointerCapture(d.pid); } catch {}
  if (!d.started) return;
  document.body.classList.remove('tab-dragging', 'tab-tearing');
  const reset = () => d.els.forEach((x) => { x.classList.remove('shifting', 'lifted', 'tearing'); x.style.transform = ''; });
  if (d.zone) {
    document.body.classList.remove('tab-splitting');
    if (e.type === 'pointerup') { reset(); sfx('pop'); api.send('split-tab', { id: d.id, left: d.prev }); return; }
    api.send('split-preview', null);
  }
  if (d.tear && e.type === 'pointerup') {
    reset();
    sfx('pop');
    api.send('detach-tab', { id: d.id, x: e.screenX, y: e.screenY, dx: d.x0 - d.rect.left });
    return;
  }
  if (d.to === d.from) {
    // retour en douceur à sa place
    d.el.classList.remove('lifted', 'tearing'); d.el.classList.add('settling');
    d.el.style.transform = '';
    setTimeout(() => { d.els.forEach((x) => x.classList.remove('shifting', 'settling')); }, 200);
    return;
  }
  // FLIP : on réordonne le DOM, puis l'onglet glisse de sa position actuelle vers sa nouvelle place
  const visual = d.el.getBoundingClientRect().left;
  d.els.forEach((x) => { x.classList.remove('shifting'); x.style.transition = 'none'; x.style.transform = ''; });
  const container = $('#tabs');
  const others = d.els.filter((x) => x !== d.el);
  container.insertBefore(d.el, others[d.to] || null);
  const now = d.el.getBoundingClientRect().left;
  d.el.style.transform = `translateX(${visual - now}px)`;
  void d.el.offsetWidth;
  d.els.forEach((x) => { x.style.transition = ''; });
  d.el.classList.remove('lifted', 'tearing'); d.el.classList.add('settling');
  d.el.style.transform = '';
  setTimeout(() => d.el.classList.remove('settling'), 200);
  sfx('tick');
  api.send('move-tab', { id: d.id, to: d.to });
}

function setFavicon(el, t) {
  const fav = el.querySelector('.fav');
  let key;
  if (isHome(t.url) || (t.url || '').startsWith('nexa://')) key = t.private ? 'private' : 'logo';
  else key = t.favicon ? 'img:' + t.favicon : (t.private ? 'private' : 'globe');
  if (fav.dataset.key === key) return;
  fav.dataset.key = key;
  if (key === 'logo') fav.innerHTML = svg('i-logo', 'logo');
  else if (key === 'private') fav.innerHTML = svg('i-mask');
  else if (key === 'globe') fav.innerHTML = svg('i-globe');
  else {
    const img = new Image();
    img.onerror = () => { fav.innerHTML = svg('i-globe'); };
    img.src = t.favicon;
    fav.replaceChildren(img);
  }
}

function renderTabs() {
  const container = $('#tabs');
  const ids = new Set(state.tabs.map((t) => t.id));
  for (const [id, el] of tabEls) if (!ids.has(id)) { el.remove(); tabEls.delete(id); }

  state.tabs.forEach((t, i) => {
    let el = tabEls.get(t.id);
    if (!el) { el = makeTab(t.id); tabEls.set(t.id, el); }
    if (container.children[i] !== el) container.insertBefore(el, container.children[i] || null);
    el.classList.toggle('active', t.id === state.activeId);
    el.classList.toggle('private', t.private);
    el.classList.toggle('pinned', !!t.pinned);
    el.classList.toggle('loading', t.loading && !isHome(t.url));
    el.classList.toggle('asleep', !!t.asleep);
    // écran scindé : les deux onglets de la paire se reconnaissent dans la barre
    const sp = state.split;
    el.classList.toggle('in-split', !!sp && (sp.a === t.id || sp.b === t.id));
    el.classList.toggle('split-mate', !!sp?.shown && t.id !== state.activeId && (sp.a === t.id || sp.b === t.id));
    const title = t.title || (isHome(t.url) ? 'Nouvel onglet' : t.url);
    const titleEl = el.querySelector('.title');
    if (titleEl.textContent !== title) titleEl.textContent = title;
    el.title = title + (t.pinned ? ' — épinglé' : '') + (t.private ? ' — privé' : '') + (t.asleep ? ' — en veille (0 Mo)' : '');
    setFavicon(el, t);
    const au = el.querySelector('.audio');
    const show = t.audible || t.muted;
    au.hidden = !show;
    el.classList.toggle('playing', !!t.audible && !t.muted);
    if (show) {
      const k = t.muted ? 'i-vol-off' : 'i-vol';
      if (au.dataset.k !== k) { au.dataset.k = k; au.innerHTML = svg(k); }
      au.title = t.muted ? 'Réactiver le son de cet onglet' : 'Couper le son de cet onglet';
    }
  });
  sizeTabs();
}

function sizeTabs() {
  const container = $('#tabs');
  const pins = container.querySelectorAll('.tab.pinned').length;
  // marges, logo, espaces, onglets épinglés, +, zone de drag
  const avail = document.body.clientWidth - 142 - 10 - 34 - 40 - 48 - ($('#spaces').offsetWidth || 0) - pins * 44;
  const n = Math.max(1, tabEls.size - pins);
  const w = Math.max(40, Math.min(210, (avail - 4 * (n - 1)) / n));
  for (const el of container.children) {
    if (el.classList.contains('pinned')) { el.style.width = ''; el.style.flexBasis = ''; el.classList.remove('narrow'); continue; }
    el.style.width = w + 'px';
    el.style.flexBasis = w + 'px';
    el.classList.toggle('narrow', w < 90);
  }
}
window.addEventListener('resize', sizeTabs);

// ───────── Espaces (à gauche des onglets) ─────────
let spacesKey = '';
function renderSpaces() {
  const box = $('#spaces');
  const list = state.spaces || [];
  const key = JSON.stringify([list, state.space]);
  if (key === spacesKey) return;
  const before = box.dataset.space;
  spacesKey = key;
  const curSp = list.find((x) => x.id === state.space) || list[0];
  document.body.style.setProperty('--space', curSp?.color || '#8e8e93');
  document.body.classList.toggle('in-space', !!curSp && curSp.id !== 'perso');
  box.hidden = list.length < 2;
  box.innerHTML = list.map((x) => {
    const on = x.id === state.space;
    return `<button class="sp${on ? ' on' : ''}" data-id="${esc(x.id)}" style="--c:${esc(x.color)}" role="tab" aria-selected="${on}" title="${esc(x.name)}${on ? ' · espace actuel' : ''} · clic droit : options">${window.nexaSpaceIcon ? nexaSpaceIcon(x.icon) : ''}</button>`;
  }).join('');
  if (before && before !== state.space) {   // petite vague sur la barre quand on change d'espace
    box.querySelector('.on')?.classList.add('pop');
    document.body.classList.remove('space-swap'); void document.body.offsetWidth; document.body.classList.add('space-swap');
    setTimeout(() => document.body.classList.remove('space-swap'), 500);
  }
  box.dataset.space = state.space || '';
  sizeTabs();
}
$('#spaces').addEventListener('click', (e) => {
  const b = e.target.closest('.sp');
  if (b && b.dataset.id !== state?.space) { sfx('tick'); api.send('space', b.dataset.id); }
});
$('#spaces').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const b = e.target.closest('.sp');
  api.send('space-menu', { id: b?.dataset.id, x: e.clientX, y: e.clientY });
});

// ───────── Barre d'outils ─────────
let wasLoading = false;
function renderToolbar() {
  const a = state.active;
  document.body.classList.toggle('private', !!a?.private);
  $('#back').disabled = !a?.canBack;
  $('#forward').disabled = !a?.canForward;
  const reload = $('#reload');
  reload.innerHTML = svg(a?.loading ? 'i-stop' : 'i-reload');
  reload.title = a?.loading ? 'Arrêter (Échap)' : 'Actualiser (F5)';
  reload.dataset.mode = a?.loading ? 'stop' : 'reload';

  const addr = $('#address');
  if (!editing) addr.value = a?.url || '';
  addr.placeholder = a?.private ? 'Recherche privée avec Brave ou adresse' : 'Rechercher avec Brave ou saisir une adresse  ·  Ctrl+K : tout le reste';

  const sec = $('#secure');
  const raw = a?.rawUrl || '';
  let cls = 'secure', icon = 'i-search', tip = '';
  if (raw.startsWith('https://')) { cls += ' https'; icon = 'i-lock'; tip = 'Connexion sécurisée'; }
  else if (raw.startsWith('http://')) { cls += ' insecure'; icon = 'i-warn'; tip = 'Connexion non sécurisée'; }
  else if (raw.startsWith('nexa://') && !isHome(raw)) { cls += ' internal'; icon = 'i-logo'; tip = 'Page Nexa'; }
  // règle VPN propre au site : petit repère sur l'icône (WARP / Tor / direct)
  const route = a?.route;
  if (route) { cls += ' routed route-' + route; tip += route === 'direct' ? ' · hors VPN pour ce site' : ` · toujours via ${route === 'tor' ? 'Tor' : 'Cloudflare WARP'} pour ce site`; }
  if (a?.cookies) tip += ' · bannière de cookies refusée';
  if (raw.startsWith('http')) tip += ' — clic : protection et VPN pour ce site';
  sec.className = cls; sec.title = tip;
  if (sec.dataset.icon !== icon) { sec.dataset.icon = icon; sec.innerHTML = svg(icon); }

  $('#private-pill').hidden = !a?.private;
  $('#mic').hidden = !!state.voiceOff;   // assistant vocal coupé depuis l'accueil
  // traduction : icône discrète quand la page n'est pas en français, allumée quand elle est traduite
  const trb = $('#translate');
  trb.hidden = !a || a.internal || !(a.lang || a.tr);
  trb.classList.toggle('on', !!a?.tr);
  trb.classList.toggle('busy', a?.tr === 'busy');
  trb.title = a?.tr ? 'Page traduite en français — clic : revenir à la version originale' : a?.lang ? `Page en ${a.langName} — clic : traduire en français` : 'Traduire la page en français';
  const keys = $('#keys');
  keys.hidden = !a?.keys;
  keys.title = a?.keys > 1 ? `${a.keys} comptes enregistrés pour ce site : choisir lequel remplir` : 'Remplir l\'identifiant et le mot de passe enregistrés pour ce site';
  const star = $('#star');
  star.hidden = !a || a.internal;
  star.classList.toggle('on', !!a?.bookmarked);
  star.title = a?.bookmarked ? 'Retirer des favoris (Ctrl+D)' : 'Ajouter aux favoris (Ctrl+D)';

  const light = $('#light');
  light.hidden = !a?.canLight;
  light.classList.toggle('on', !!a?.scheme);
  light.title = a?.scheme === 'light' ? 'Mode clair forcé pour ce site — clic pour revenir au thème normal'
    : a?.scheme === 'dark' ? 'Mode sombre forcé pour ce site — clic pour revenir au thème normal'
      : 'Inverser le thème de ce site (sombre ↔ clair)';

  const zoom = $('#zoom');
  zoom.hidden = !a || a.zoom === 100;
  zoom.textContent = (a?.zoom || 100) + ' %';

  const vb = $('#vpn'), v = state.vpn || {};
  vb.classList.toggle('on', v.status === 'on');
  vb.classList.toggle('connecting', v.status === 'connecting');
  vb.classList.toggle('error', v.status === 'error');
  vb.title = v.status === 'on' ? `VPN actif (${{ warp: 'Cloudflare WARP', proton: 'Proton VPN', tor: 'Tor' }[v.mode] || v.mode})${v.loc ? ' · sortie ' + v.loc : ''}`
    : v.status === 'connecting' ? (v.detail || 'VPN : connexion…') : v.status === 'error' ? 'VPN : ' + v.detail : 'VPN : désactivé';
  const shield = $('#shield');
  shield.classList.toggle('off', !state.adblock);
  const shieldIcon = state.adblock ? 'i-shield' : 'i-shield-off';
  const use = shield.querySelector('use');
  if (use.getAttribute('href') !== '#' + shieldIcon) use.setAttribute('href', '#' + shieldIcon);
  const badge = $('#blocked');
  const pageCount = (a?.blocked || 0) + (a?.popups || 0);
  badge.hidden = !state.adblock || !pageCount;
  badge.textContent = pageCount > 99 ? '99+' : String(pageCount);
  shield.title = state.adblock
    ? `Protection active\nCette page : ${a?.trackers || 0} traqueur(s), ${Math.max(0, (a?.blocked || 0) - (a?.trackers || 0))} pub(s), ${a?.popups || 0} pop-up(s)\nAu total : ${(state.trackersTotal || 0).toLocaleString('fr-FR')} traqueurs, ${state.blockedTotal.toLocaleString('fr-FR')} pubs et traqueurs, ${state.popupsTotal.toLocaleString('fr-FR')} pop-ups\nLiens nettoyés · HTTPS d'abord · sites dangereux bloqués\nClic : désactiver le bloqueur`
    : 'Bloqueur de pubs et de pop-ups désactivé — clic pour l\'activer';

  // Barre de progression
  const prog = $('#progress');
  const loading = !!a?.loading && !isHome(raw);
  if (loading && !wasLoading) { prog.className = ''; void prog.offsetWidth; prog.className = 'on'; }
  else if (!loading && wasLoading) prog.className = 'done';
  wasLoading = loading;
}

// ───────── Barre d'adresse ─────────
const addr = $('#address');
addr.addEventListener('focus', () => {
  setTimeout(() => addr.select(), 0);
  api.send('preconnect', 'https://search.brave.com/'); // la recherche démarre plus vite
});
addr.addEventListener('blur', () => { editing = false; if (state) addr.value = state.active?.url || ''; });
addr.addEventListener('input', async (e) => {
  editing = true;
  if (!e.inputType || !e.inputType.startsWith('insert')) return;
  const typed = addr.value;
  const sug = await api.suggest(typed);
  if (sug && addr.value === typed && sug.toLowerCase().startsWith(typed.toLowerCase()) && sug.length > typed.length) {
    addr.value = typed + sug.slice(typed.length);
    addr.setSelectionRange(typed.length, addr.value.length);
  }
});
addr.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const v = addr.value.trim();
    if (!v) return;
    editing = false;
    sfx('whoosh');
    api.send('navigate', v);
    addr.blur();
  } else if (e.key === 'Escape') {
    if (addr.selectionStart !== addr.selectionEnd && addr.selectionEnd === addr.value.length && editing) {
      addr.value = addr.value.slice(0, addr.selectionStart); // annule l'autocomplétion
    } else {
      editing = false;
      addr.value = state?.active?.url || '';
      api.send('focus-content');
    }
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    editing = true;
  }
});
api.on('focus-address', () => { addr.focus(); addr.select(); });

// Clic droit : couper / copier / coller, « coller et aller », recherche par image
addr.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (document.activeElement !== addr) addr.focus();
  api.send('address-menu', { sel: addr.selectionStart !== addr.selectionEnd });
});
// Coller une image dans la barre (Ctrl+V) → recherche par image
const imageFile = (dt) => [...(dt?.files || [])].find((f) => f.type.startsWith('image/'))
  || [...(dt?.items || [])].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).find(Boolean);
async function sendImage(f) {
  if (!f) return false;
  api.send('image-search-data', { buf: await f.arrayBuffer(), type: f.type });
  addr.blur();
  return true;
}
addr.addEventListener('paste', (e) => {
  const f = imageFile(e.clipboardData);
  if (f && !e.clipboardData.getData('text/plain').trim()) { e.preventDefault(); sendImage(f); }
});
// Glisser une image sur la barre d'adresse → recherche par image
const omni = $('#omnibox');
let dropPh = null;
omni.addEventListener('dragover', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  if (!omni.classList.contains('drop')) { omni.classList.add('drop'); dropPh = addr.placeholder; addr.placeholder = 'Lâche l\'image pour la rechercher sur le web'; addr.value = ''; }
});
const endDrop = () => { if (omni.classList.contains('drop')) { omni.classList.remove('drop'); addr.placeholder = dropPh || addr.placeholder; if (state) addr.value = state.active?.url || ''; } };
omni.addEventListener('dragleave', (e) => { if (!omni.contains(e.relatedTarget)) endDrop(); });
omni.addEventListener('drop', (e) => {
  e.preventDefault();
  endDrop();
  const f = imageFile(e.dataTransfer);
  if (f) { sfx('pop'); sendImage(f); }
  else { const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (t.trim()) api.send('navigate', t.trim().split('\n')[0]); }
});

// ───────── Boutons ─────────
$('#back').onclick = () => { sfx('tap'); api.send('back'); };
$('#forward').onclick = () => { sfx('tap'); api.send('forward'); };
$('#reload').onclick = (e) => { sfx('tap'); api.send(e.currentTarget.dataset.mode === 'stop' ? 'stop' : 'reload'); };
$('#home').onclick = () => { sfx('tap'); api.send('home'); };
$('#newtab').onclick = () => api.send('new-tab');
$('#newtab').oncontextmenu = (e) => { e.preventDefault(); api.send('new-tab', { private: true }); };
$('#star').onclick = () => api.send('bookmark');
$('#lens').onclick = () => { sfx('tap'); api.send('image-search'); };
$('#light').onclick = () => { sfx('tap'); api.send('light-toggle'); };
$('#mic').onclick = () => api.send('voice');
$('#notes').onclick = () => { sfx('tap'); api.send('notes'); };
$('#shield').onclick = () => api.send('adblock');
$('#translate').onclick = () => { sfx('tap'); api.send('translate'); };
$('#secure').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); sfx('tap'); api.send('site-menu', { x: r.left - 4, y: r.bottom + 8 }); };
$('#keys').onclick = (e) => { sfx('tap'); const r = e.currentTarget.getBoundingClientRect(); api.send('keys-menu', { x: r.left, y: r.bottom + 2 }); };
$('#ext').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); api.send('ext-menu', { x: r.left, y: r.bottom + 2 }); };
$('#vpn').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); api.send('vpn-menu', { x: r.left, y: r.bottom + 2 }); };
$('#zoom').onclick = () => api.send('zoom-reset');
const popupPos = (el) => { const r = el.getBoundingClientRect(); return { x: r.right - 4, y: r.bottom + 2 }; };
$('#menu').onclick = (e) => api.send('menu', popupPos(e.currentTarget));
$('#downloads').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); api.send('downloads', { x: r.left, y: r.bottom + 2 }); };
$('#tabs').addEventListener('dblclick', (e) => { if (e.target.id === 'tabs') api.send('new-tab'); });

// ───────── Téléchargements ─────────
api.on('downloads', (d) => {
  const btn = $('#downloads');
  btn.classList.toggle('show', d.count > 0);
  btn.classList.toggle('active', d.active > 0);
  const ring = $('#dl-ring');
  if (d.active > 0) {
    const p = d.progress > 1 ? 0.25 : Math.max(0.02, d.progress);
    ring.style.background = `conic-gradient(#d6d6da ${p * 360}deg, rgba(255,255,255,.08) 0)`;
  } else ring.style.background = 'none';
});

// ───────── Recherche dans la page ─────────
const findBar = $('#findbar');
const findInput = $('#find-input');
let findTimer = null;
api.on('find-open', (text) => {
  findBar.hidden = false;
  if (typeof text === 'string' && text) findInput.value = text;   // « Hey Nexa, cherche … sur la page »
  findInput.focus(); findInput.select();
  if (findInput.value) doFind();
});
api.on('find-close', () => { findBar.hidden = true; $('#find-count').textContent = ''; });
api.on('find-result', (r) => { $('#find-count').textContent = r.total ? `${r.active} sur ${r.total}` : 'Aucun résultat'; });
function doFind(next = false, forward = true) { api.send('find', { text: findInput.value, next, forward }); if (!findInput.value) $('#find-count').textContent = ''; }
findInput.addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => doFind(), 120); });
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doFind(true, !e.shiftKey);
  if (e.key === 'Escape') api.send('find-close');
});
$('#find-next').onclick = () => doFind(true, true);
$('#find-prev').onclick = () => doFind(true, false);
$('#find-close').onclick = () => api.send('find-close');

// ───────── Toast ─────────
let toastTimer = null;
api.on('sfx', (name) => sfx(name));
// « Libérer » : une onde parcourt les onglets mis en veille, l'un après l'autre
api.on('tabs-slept', (ids) => {
  if (drag || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  (ids || []).map((id) => tabEls.get(id)).filter(Boolean).forEach((el, i) => {
    el.classList.remove('zzz'); void el.offsetWidth;
    el.style.setProperty('--d', `${i * 70}ms`);
    el.classList.add('zzz');
    setTimeout(() => el.classList.remove('zzz'), 1100 + i * 70);
  });
});
api.on('toast', (msg) => {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
});

api.on('state', (s) => {
  state = s;
  if (s.sounds) window.NexaSfx?.config(s.sounds);
  renderSpaces(); renderTabs(); renderToolbar(); renderSplit();
});

// ───────── Écran scindé : en-têtes des panneaux, poignée, zone de dépôt ─────────
// main.js place les deux pages ; il envoie leur géométrie et la barre dessine autour (dans les marges).
let splitGeo = null;
const pos = (el, x, y, w, h) => Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
api.on('split-layout', (g) => { splitGeo = g; renderSplit(); });
$('#split').onclick = () => { sfx('tap'); api.send('split-menu'); };
function paneHead(el, id, side) {
  const t = state?.tabs.find((x) => x.id === id);
  if (!t) { el.hidden = true; return; }
  el.hidden = false;
  el.dataset.id = id;
  el.classList.toggle('focused', id === state.activeId);
  const title = t.title || (isHome(t.url) ? 'Nouvel onglet' : t.url);
  const key = [title, t.favicon, side, splitGeo.mode].join('|');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.textContent = '';
  const fav = document.createElement('span'); fav.className = 'fav';
  if (t.favicon) { const img = document.createElement('img'); img.src = t.favicon; img.onerror = () => img.remove(); fav.append(img); }
  const tt = document.createElement('span'); tt.className = 't'; tt.textContent = title;
  el.append(fav, tt);
  if (splitGeo.mode !== 'split') return;
  const acts = document.createElement('span'); acts.className = 'acts';
  const b = (act, ico, tip) => { const x = document.createElement('button'); x.className = 'btn small'; x.dataset.act = act; x.title = tip; x.innerHTML = svg(ico); acts.append(x); };
  if (side === 'r') { b('notes', 'i-notes', 'Bloc-notes dans ce panneau'); b('planning', 'i-cal', 'Planning dans ce panneau'); }
  b('swap', 'i-swap', 'Permuter gauche / droite (Ctrl+Maj+X)');
  b('solo', 'i-solo', "Détacher : revenir à un onglet normal (Ctrl+Maj+E)");
  el.append(acts);
}
for (const el of [$('#ph-l'), $('#ph-r')]) {
  el.addEventListener('pointerdown', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    const id = Number(el.dataset.id);
    if (!act) { if (id !== state?.activeId) { sfx('tick'); api.send('split-focus', id); } return; }
    e.stopPropagation();
  });
  el.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    sfx('tap');
    if (act === 'swap') api.send('split-swap');
    else if (act === 'solo') api.send('split-exit', Number(el.dataset.id));
    else api.send('split-open', act);
  });
}
function renderSplit() {
  const ui = $('#split-ui'), g = splitGeo;
  $('#split').classList.toggle('on', !!state?.split?.shown);
  if (!g || !state) { ui.hidden = true; document.body.classList.remove('split-on'); return; }
  ui.hidden = false;
  document.body.classList.toggle('split-on', g.mode === 'split');
  ui.dataset.mode = g.mode;
  const { L, R, top, head, gap } = g;
  pos($('#ph-l'), L.x, top, L.width, head);
  pos($('#ph-r'), R.x, top, R.width, head);
  paneHead($('#ph-l'), g.a, 'l');
  if (g.mode === 'split') paneHead($('#ph-r'), g.b, 'r'); else $('#ph-r').hidden = true;
  pos($('#split-handle'), L.x + L.width, top, gap, L.y + L.height - top);
  pos($('#split-drop'), R.x, top, R.width, R.y + R.height - top);
}
// poignée : glisser pour redimensionner, double-clic pour revenir à 50 / 50
{
  const h = $('#split-handle');
  let rs = null, raf = 0, want = 0.5;
  h.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !splitGeo) return;
    rs = { pid: e.pointerId };
    try { h.setPointerCapture(e.pointerId); } catch {}
    document.body.classList.add('split-resizing');
  });
  h.addEventListener('pointermove', (e) => {
    if (!rs || e.pointerId !== rs.pid || !splitGeo) return;
    const { x0, w0, gap } = splitGeo;
    want = (e.clientX - x0 - gap / 2) / Math.max(1, w0 - gap);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; api.send('split-ratio', want); });
  });
  const end = (e) => {
    if (!rs || (e.pointerId != null && e.pointerId !== rs.pid)) return;
    try { h.releasePointerCapture(rs.pid); } catch {}
    rs = null;
    document.body.classList.remove('split-resizing');
  };
  h.addEventListener('pointerup', end);
  h.addEventListener('pointercancel', end);
  h.addEventListener('dblclick', () => { sfx('tick'); api.send('split-ratio', 0.5); });
}

// ───────── « Hey Nexa » : écoute discrète en continu ─────────
// Seuls les bouts de parole sont envoyés à Whisper (en local), jamais sur Internet.
let wake = null, wakeWant = false, wakeStarting = false;
async function wakeStart() {
  if (wake || wakeStarting || !wakeWant) return;
  wakeStarting = true;
  const h = await NexaMic.start({
    mode: 'continuous', minThreshold: 0.014, maxSegMs: 4500,
    onSegment: (wav) => { if (wakeWant) api.send('wake-audio', wav); },
    onDone: (r) => { wake = null; if (r?.error && wakeWant) setTimeout(wakeStart, 15000); },
  }).catch(() => null);
  wakeStarting = false;
  if (!wakeWant) { h?.stop(); return; }
  wake = h;
  $('#mic').classList.toggle('wake', !!wake);
}
function wakeStop() { wake?.stop(); wake = null; $('#mic').classList.remove('wake'); }
api.on('wake', (w) => {
  wakeWant = !!w.on && !w.paused;
  $('#mic').title = w.on ? 'Assistant vocal (Ctrl+Maj+Espace) · dis « Hey Nexa »' : 'Assistant vocal (Ctrl+Maj+Espace)';
  if (wakeWant) wakeStart(); else wakeStop();
});
api.send('wake-ready');
