'use strict';
const SEARCH = 'https://search.brave.com/search?q=';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

let data = null;

// ───────── Phrases d'accueil ─────────
const PHRASES = {
  matin: [
    'Bonjour, {n}. Bien dormi ?',
    'Bonjour {n}, on commence par quoi ?',
    'Un café, et c’est parti, {n} ?',
    'Belle matinée, {n}. Où va-t-on ?',
    'Debout, {n} ! La journée t’attend.',
  ],
  midi: [
    'Bon appétit, {n}.',
    'Petite pause de midi, {n} ?',
    'Salut {n}, on fait une pause ?',
  ],
  aprem: [
    'Bon après-midi, {n}.',
    'Alors {n}, on explore quoi ?',
    'Toujours en forme, {n} ?',
    'Un petit tour sur le web, {n} ?',
  ],
  soir: [
    'Bonsoir, {n}. Tout roule ?',
    'Bonsoir {n}, une petite série ce soir ?',
    'Belle soirée, {n}. On se détend ?',
    'Bonsoir, {n}. La journée s’est bien passée ?',
  ],
  nuit: [
    'Encore debout, {n} ?',
    'Il se fait tard, {n}…',
    'La nuit est calme, {n}. Que cherches-tu ?',
    'Une dernière recherche, {n} ?',
  ],
  toujours: [
    'Où souhaitez-vous aller, {n} ?',
    'Content de te revoir, {n}.',
    'Qu’est-ce qu’on cherche aujourd’hui, {n} ?',
    'Le web t’attend, {n}.',
    'Quoi de neuf, {n} ?',
    'À toi de jouer, {n}.',
    'Cap sur quoi aujourd’hui, {n} ?',
  ],
};
function moment() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'matin';
  if (h >= 11 && h < 14) return 'midi';
  if (h >= 14 && h < 18) return 'aprem';
  if (h >= 18 && h < 23) return 'soir';
  return 'nuit';
}
function renderGreeting() {
  const nm = String(data.name || '').trim();
  let phrase;
  if (data.private) phrase = pick(['Mode privé.', 'Discrétion assurée.', 'Rien ne sera retenu.', 'Navigation incognito.', 'Ni vu, ni connu.']);
  else phrase = Math.random() < 0.6 ? pick(PHRASES[moment()]) : pick(PHRASES.toujours);
  // sans prénom : « Bonsoir, {n}. » → « Bonsoir. »
  let html = esc(phrase);
  html = nm ? html.replace('{n}', `<em>${esc(nm)}</em>`) : html.replace(/,?\s*\{n\}/, '').replace(/\s+([?.!…])/, '\u00a0$1').replace('\u00a0.', '.');
  $('#greeting').innerHTML = html;
}

// ───────── Horloge ─────────
function tick() {
  const d = new Date();
  $('#time').textContent = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}
tick();
setInterval(tick, 10000);

// ───────── Recherche ─────────
$('#search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  const looksUrl = !/\s/.test(q) && /^([a-z]+:\/\/)?[^\s/]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(q);
  location.href = looksUrl ? (/^[a-z]+:\/\//i.test(q) ? q : 'https://' + q) : SEARCH + encodeURIComponent(q);
});
$('#q').addEventListener('focus', () => nexa.call('preconnect', SEARCH), { once: true });

// ───────── Recherche par image (bouton, glisser-déposer, coller) ─────────
const imgOf = (dt) => [...(dt?.files || [])].find((f) => f.type.startsWith('image/'))
  || [...(dt?.items || [])].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).find(Boolean);
const sendImg = async (f) => f && nexa.call('image-search-data', { buf: await f.arrayBuffer(), type: f.type });
$('#lens').onclick = () => nexa.call('image-search');
$('#q').addEventListener('paste', (e) => {
  const f = imgOf(e.clipboardData);
  if (f && !e.clipboardData.getData('text/plain').trim()) { e.preventDefault(); sendImg(f); }
});
{
  const box = $('#search'), q = $('#q'), ph = q.placeholder;
  const off = () => { box.classList.remove('drop'); q.placeholder = ph; };
  // une image lâchée n'importe où sur l'accueil est recherchée (au lieu d'ouvrir le fichier)
  document.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    box.classList.add('drop'); q.placeholder = "Lâche l'image pour la rechercher sur le web";
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) off(); });
  document.addEventListener('drop', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault(); off();
    sendImg(imgOf(e.dataTransfer));
  });
}

// ───────── Icônes de sites ─────────
function iconFor(url, title, fav) {
  const letter = esc((title || host(url) || '?').trim()[0]?.toUpperCase() || '?');
  const src = fav || `https://${host(url)}/favicon.ico`;
  return `<img src="${esc(src)}" alt="" data-letter="${letter}">`;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.dataset.letter) return;
  if (!img.dataset.tried) {
    img.dataset.tried = '1';
    img.src = `https://icons.duckduckgo.com/ip3/${img.closest('[data-host]')?.dataset.host}.ico`;
    return;
  }
  const span = document.createElement('span');
  span.className = 'letter';
  span.textContent = img.dataset.letter;
  img.replaceWith(span);
}, true);

// ───────── Raccourcis ─────────
function renderShortcuts() {
  const box = $('#shortcuts');
  if (data.private) { box.innerHTML = ''; return; }
  box.innerHTML = data.shortcuts.map((s, i) => `
    <a class="tile spec" href="${esc(s.url)}" data-host="${esc(host(s.url))}" title="${esc(s.url)}">
      <span class="ic">${iconFor(s.url, s.title)}</span>
      <span class="lbl">${esc(s.title)}</span>
      <button class="rm" data-i="${i}" title="Retirer">×</button>
    </a>`).join('') + `
    <div class="tile add spec" id="add-tile" title="Ajouter un raccourci"><span class="ic">+</span><span class="lbl">Ajouter</span></div>`;
  box.querySelectorAll('.rm').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    await nexa.call('remove-shortcut', Number(b.dataset.i));
    load();
  }));
  // Pré-connexion au survol : le site s'ouvre plus vite au clic
  box.querySelectorAll('a.tile').forEach((a) => a.addEventListener('mouseenter', () => nexa.call('preconnect', a.href), { once: true }));
  $('#add-tile').onclick = () => { $('#add-title').value = ''; $('#add-url').value = ''; $('#add-dialog').showModal(); $('#add-url').focus(); };
}
$('#add-cancel').onclick = () => $('#add-dialog').close();
$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = $('#add-url');
  const ok = await nexa.call('add-shortcut', { title: $('#add-title').value, url: url.value });
  if (ok) { $('#add-dialog').close(); load(); return; }
  url.setCustomValidity('Adresse invalide'); url.reportValidity(); url.setCustomValidity('');
});

// ───────── Images Wikipédia ─────────
function setPicture(pic, src) {
  if (!src) return;
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.onload = () => { img.classList.add('ok'); setTimeout(() => pic.querySelector('.emo')?.remove(), 500); };
  img.src = src;
  pic.appendChild(img);
}

// ───────── Le saviez-vous ? ─────────
function chooseFacts(n = 3) {
  const all = window.NEXA_FACTS;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('nexa-seen') || '[]'); } catch {}
  let pool = all.map((_, i) => i).filter((i) => !seen.includes(i));
  if (pool.length < n) { seen = []; pool = all.map((_, i) => i); }
  const chosen = [];
  while (chosen.length < n && pool.length) chosen.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  seen = [...seen, ...chosen].slice(-Math.floor(all.length * 0.7));
  try { localStorage.setItem('nexa-seen', JSON.stringify(seen)); } catch {}
  return chosen.map((i) => all[i]);
}

function factCard(f) {
  const el = document.createElement('article');
  el.className = 'fact';
  el.innerHTML = `<div class="pic"><span class="emo">${f.e}</span></div><p>${esc(f.t)}</p>`;
  nexa.call('wiki-thumb', f.w).then((src) => setPicture(el.querySelector('.pic'), src));
  return el;
}

// ───────── Actualité (toujours au moins une sur les trois) ─────────
let newsList = null;
function ago(dateStr) {
  const t = Date.parse(dateStr);
  if (!t) return '';
  const min = Math.max(1, Math.round((Date.now() - t) / 60000));
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} jour${d > 1 ? 's' : ''}`;
}
function chooseNews() {
  let seen = [];
  try { seen = JSON.parse(sessionStorage.getItem('nexa-news-seen') || '[]'); } catch {}
  const pool = newsList.slice(0, 12);
  let fresh = pool.filter((n) => !seen.includes(n.link));
  if (!fresh.length) { seen = []; fresh = pool; }
  const withImg = fresh.filter((n) => n.img);
  const n = (withImg.length ? withImg : fresh)[Math.floor(Math.random() * Math.min(4, (withImg.length ? withImg : fresh).length))];
  seen.push(n.link);
  try { sessionStorage.setItem('nexa-news-seen', JSON.stringify(seen.slice(-20))); } catch {}
  return n;
}
function newsCard(n) {
  const el = document.createElement('a');
  el.className = 'fact news spec';
  el.href = n.link;
  el.innerHTML = `<div class="pic"><span class="emo">📰</span><span class="tag">Actualité${n.date ? ' · ' + ago(n.date) : ''}</span></div>
    <h3>${esc(n.title)}</h3>${n.desc ? `<p>${esc(n.desc)}</p>` : ''}`;
  if (n.img) setPicture(el.querySelector('.pic'), n.img);
  return el;
}
function skeletonCard() {
  const el = document.createElement('article');
  el.className = 'fact news spec loading';
  el.innerHTML = '<div class="pic"><span class="tag">Actualité</span></div><h3><span class="sk"></span><span class="sk short"></span></h3>';
  return el;
}

async function renderFacts() {
  const box = $('#facts');
  const facts = chooseFacts(3);
  const slot = Math.floor(Math.random() * 3);   // position de l'actualité
  box.replaceChildren(...facts.map((f, i) => (i === slot ? skeletonCard() : factCard(f))));
  if (!newsList) newsList = await nexa.call('news').catch(() => []);
  const target = box.children[slot];
  if (!target) return;
  target.replaceWith(newsList?.length ? newsCard(chooseNews()) : factCard(facts[slot]));
}
$('#shuffle').onclick = renderFacts;

// ───────── Notes & planning ─────────
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const hText = (s) => { const [h, m] = s.split(':').map(Number); return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; };
const dKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function renderWorkspace() {
  $('#workspace').hidden = false;
  const sum = await nexa.call('notes-summary').catch(() => null);
  if (sum) {
    const parts = [];
    if (sum.today) parts.push('Tu as une note aujourd’hui');
    parts.push(`${sum.pages} page${sum.pages > 1 ? 's' : ''}`);
    $('#ws-notes').textContent = parts.join(' · ');
  }
  if (!sum?.school) return;
  const tt = await nexa.call('timetable-get').catch(() => null);
  if (!tt?.courses?.length) return;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  for (let i = 0; i < 8; i++) {
    const d = new Date(now); d.setDate(now.getDate() + i);
    const list = NexaTT.coursesFor(tt, d, !!sum.abSwap).filter((c) => i > 0 || toMin(c.end) > cur);
    if (!list.length) continue;
    const c = list[0];
    const s = tt.subjects[c.subject] || { short: c.subject, bg: '#29292c' };
    const when = i === 0 ? (toMin(c.start) <= cur ? 'En cours' : `Aujourd’hui, ${hText(c.start)}`)
      : i === 1 ? `Demain, ${hText(c.start)}` : `${d.toLocaleDateString('fr-FR', { weekday: 'long' })}, ${hText(c.start)}`;
    $('#ws-plan').innerHTML = `<i style="background:${s.bg}"></i>${esc(when)} · ${esc(s.short)}${c.room ? ' · ' + esc(c.room) : ''}`;
    return;
  }
}

// ───────── Ce jour-là ─────────
async function renderOnThisDay() {
  const list = await nexa.call('onthisday');
  if (!list?.length) return;
  const withImg = list.filter((e) => e.img);
  const ev = pick(withImg.length ? withImg : list);
  const ago = new Date().getFullYear() - Number(ev.year);
  $('#otd').innerHTML = `
    <div class="pic"><span class="emo">📜</span></div>
    <div>
      <div class="year">${esc(ev.year)}<small>il y a ${ago} an${ago > 1 ? 's' : ''}</small></div>
      <p>${esc(ev.text)}</p>
    </div>`;
  setPicture($('#otd .pic'), ev.img);
  $('#otd-sec').hidden = false;
}

// ───────── Favoris ─────────
function renderBookmarks() {
  $('#bookmarks-sec').hidden = data.private || !data.bookmarks.length;
  $('#bookmarks').innerHTML = data.bookmarks.map((b) => `
    <a class="row" href="${esc(b.url)}" data-host="${esc(host(b.url))}" title="${esc(b.url)}">
      <span class="fav">${iconFor(b.url, b.title, b.favicon)}</span>
      <span class="main"><div class="t">${esc(b.title)}</div><div class="u">${esc(host(b.url))}</div></span>
    </a>`).join('');
}

function renderStats() {
  const f = $('#stats');
  if (!data.adblock) { f.textContent = 'Bloqueur de pubs et de pop-ups désactivé'; return; }
  const fr = (n) => n.toLocaleString('fr-FR');
  f.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 3.8l6.5 2.4v5c0 4.2-2.8 7.1-6.5 8.4-3.7-1.3-6.5-4.2-6.5-8.4v-5z"/><path d="M9.3 12l1.9 1.9 3.6-3.6"/></svg>
    <span><b>${fr(data.trackersTotal || 0)}</b> traqueurs, <b>${fr(Math.max(0, data.blockedTotal - (data.trackersTotal || 0)))}</b> pubs et <b>${fr(data.popupsTotal)}</b> pop-ups bloqués${data.cookieReject ? ` · <b>${fr(data.cookiesTotal || 0)}</b> bannières cookies refusées` : ''}</span>`;
}

let first = true;
async function load() {
  data = await nexa.call('home');
  if (!data) return;
  if (first) {
    first = false;
    document.body.classList.toggle('private', data.private);
    $('#private-info').hidden = !data.private;
    $('#facts-sec').hidden = data.private || data.hideFacts;
    if (data.private) document.title = 'Onglet privé';
    renderGreeting();
    if (!data.private) { if (!data.hideFacts) renderFacts(); if (!data.hideOtd) renderOnThisDay(); renderWorkspace(); }
  }
  renderShortcuts();
  renderBookmarks();
  renderStats();
  enter();
}
load();

// ───────── Motion design ─────────
// Ouverture : pastille, titre, recherche puis tuiles apparaissent en cascade (une seule fois)
let entered = false;
function enter() {
  if (entered) return;
  entered = true;
  const els = document.querySelectorAll('.meta, #greeting, #search, #shortcuts .tile, #workspace .ws-card');
  els.forEach((el, i) => { el.style.setProperty('--i', i); el.classList.add('enter'); });
  document.body.classList.remove('pre');
}
setTimeout(enter, 700);   // filet de sécurité si l'accueil met du temps à répondre
// Reflet qui suit le curseur sur les cartes en verre (une mise à jour par image au plus)
{
  let target = null, px = 0, py = 0, queued = false;
  const paint = () => {
    queued = false;
    if (!target?.isConnected) return;
    const r = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${px - r.left}px`);
    target.style.setProperty('--my', `${py - r.top}px`);
  };
  document.addEventListener('pointermove', (e) => {
    target = e.target.closest?.('.spec') || null;
    if (!target) return;
    px = e.clientX; py = e.clientY;
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
}
// Fond animé : en pause quand la fenêtre n'a pas le focus ou que l'onglet est caché (0 % de GPU)
{
  let t = 0;
  const idle = (on) => { clearTimeout(t); if (on) t = setTimeout(() => document.body.classList.add('idle'), 1200); else document.body.classList.remove('idle'); };
  window.addEventListener('blur', () => idle(true));
  window.addEventListener('focus', () => idle(false));
  document.addEventListener('visibilitychange', () => idle(document.hidden));
  // la souris qui bouge vraiment au-dessus de la fenêtre la réveille (Chromium envoie aussi des « faux » mouvements sur place : ignorés)
  let lx = -1, ly = -1;
  document.addEventListener('pointermove', (e) => {
    if (e.clientX === lx && e.clientY === ly) return;
    lx = e.clientX; ly = e.clientY;
    if (document.body.classList.contains('idle')) idle(false);
  }, { passive: true });
}

// ───────── Sons ─────────
const sfx = (n) => window.NexaSfx?.play(n);
nexa.call('sounds').then((s) => s && NexaSfx.config(s)).catch(() => {});
$('#shuffle').addEventListener('click', () => sfx('tap'));

// ───────── Fond d'écran ─────────
let wallCfg = null, potd = null;
async function applyWall() {
  if (!wallCfg) wallCfg = await nexa.call('wallpaper-get').catch(() => null);
  if (!wallCfg) return;
  applySand();
  if (wallCfg.kind === 'photo' && !potd) potd = await nexa.call('photo-of-day').catch(() => null);
  const ok = NexaWall.render($('#wall'), wallCfg, { photoUrl: potd?.url, customUrl: wallCfg.hasFile ? 'nexa://wallpaper/img?v=' + (wallCfg.v || 0) : null });
  document.body.classList.toggle('has-wall', ok);
  const credit = $('#credit');
  credit.hidden = !(ok && wallCfg.kind === 'photo' && potd?.credit);
  if (!credit.hidden) { credit.textContent = (potd.title ? potd.title + ' — ' : '') + potd.credit; credit.href = potd.link || 'https://www.bing.com'; }
}
function renderWallChoices() {
  const box = $('#walls');
  box.innerHTML = '';
  for (const k of NexaWall.KINDS) {
    const b = document.createElement('button');
    b.className = k.id === wallCfg.kind ? 'sel' : '';
    b.innerHTML = `<span>${esc(k.name)}</span>`;
    // aperçu : le même rendu, en miniature
    const mini = document.createElement('div');
    Object.assign(mini.style, { position: 'absolute', inset: 0 });
    if (k.id === 'none') mini.style.background = 'var(--bg)';
    else if (k.id === 'custom') mini.style.background = wallCfg.hasFile ? `center/cover url("nexa://wallpaper/img?v=${wallCfg.v || 0}")` : 'repeating-linear-gradient(45deg,#1b1b1d 0 8px,#222225 8px 16px)';
    else if (k.id === 'photo') mini.style.background = potd?.url ? `center/cover url("${potd.url}")` : '#222';
    else {
      NexaWall.render(mini, { kind: k.id, dim: 0.1, blur: 0, mono: true, motion: false });
      mini.classList.add('on');
      Object.assign(mini.style, { position: 'absolute', zIndex: 0, opacity: 1 });
    }
    b.prepend(mini);
    b.onclick = async () => {
      sfx('tick');
      if (k.id === 'custom') {
        const ok = await nexa.call('wallpaper-pick');
        if (!ok) return;
        wallCfg = await nexa.call('wallpaper-get'); wallCfg.v = Date.now();
      } else {
        wallCfg.kind = k.id;
        await nexa.call('wallpaper-set', { kind: k.id });
      }
      if (k.id === 'photo' && !potd) potd = await nexa.call('photo-of-day').catch(() => null);
      await applyWall(); renderWallChoices(); renderSandOpts(); sfx('save');
    };
    box.append(b);
  }
}
function openCustom() {
  const p = $('#custom');
  if (!p.hidden) { p.hidden = true; return; }
  sfx('palette');
  p.hidden = false;
  renderWallChoices();
  renderSandOpts();
  loadPrefs();
  renderDefault();
  $('#w-dim').value = wallCfg.dim; $('#w-blur').value = wallCfg.blur;
  $('#w-mono').checked = !!wallCfg.mono; $('#w-motion').checked = wallCfg.motion !== false;
  $('#city').value = wx?.city || '';
}
let saveT = null;
function liveSet(patch) {
  Object.assign(wallCfg, patch);
  applyWall();
  clearTimeout(saveT); saveT = setTimeout(() => nexa.call('wallpaper-set', patch), 250);
}
$('#custom-btn').onclick = async () => { if (!wallCfg) wallCfg = await nexa.call('wallpaper-get'); openCustom(); };
$('#custom-close').onclick = () => { $('#custom').hidden = true; };
document.addEventListener('mousedown', (e) => { const p = $('#custom'); if (!p.hidden && !p.contains(e.target) && !e.target.closest('#custom-btn')) p.hidden = true; });
$('#w-dim').oninput = (e) => liveSet({ dim: Number(e.target.value) });
$('#w-blur').oninput = (e) => liveSet({ blur: Number(e.target.value) });
$('#w-mono').onchange = (e) => { sfx('tick'); liveSet({ mono: e.target.checked }); };
$('#w-motion').onchange = (e) => { sfx('tick'); liveSet({ motion: e.target.checked }); };

// ───────── Météo ─────────
const WX_ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1"/>',
  moon: '<path d="M18.5 14.5A7 7 0 0 1 9.5 5.5a7 7 0 1 0 9 9z"/>',
  partly: '<path d="M8.5 5.2V4M4.2 9.5H3M5.4 6.4l-.8-.8M12.6 6.4l.8-.8"/><path d="M6 11.4a3.2 3.2 0 0 1 6-1.6"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 8 19.5z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18.5z"/>',
  fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
  rain: '<path d="M7 14.5h10.5a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14.5z"/><path d="M9 17.5l-1 2.5M13 17.5l-1 2.5M17 17.5l-1 2.5"/>',
  snow: '<path d="M7 14.5h10.5a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14.5z"/><path d="M9 18.5h.01M13 19.5h.01M17 18.5h.01"/>',
  storm: '<path d="M7 14.5h10.5a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14.5z"/><path d="M12.5 15.5l-2 3.2h3l-2 3"/>',
};
function wxIcon(code, day) {
  if (code === 0) return day ? 'sun' : 'moon';
  if (code <= 2) return day ? 'partly' : 'cloud';
  if (code === 3) return 'cloud';
  if (code <= 48) return 'fog';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'rain';
  if (code <= 77 || code === 85 || code === 86) return 'snow';
  return 'storm';
}
let wx = null;
async function renderWeather() {
  if (!data) { setTimeout(renderWeather, 200); return; }
  if (data.private) return;
  wx = await nexa.call('weather-now').catch(() => null);
  const b = $('#wx');
  if (!wx || wx.notFound) { b.hidden = true; $('#wx-sep').hidden = true; return; }
  b.hidden = false; $('#wx-sep').hidden = false;
  if (wx.needCity) { b.innerHTML = `${'<svg viewBox="0 0 24 24">' + WX_ICONS.partly + '</svg>'}Météo`; b.title = 'Choisir ta ville pour la météo'; return; }
  b.innerHTML = `<svg viewBox="0 0 24 24">${WX_ICONS[wxIcon(wx.code, wx.day)]}</svg>${wx.temp}°`;
  b.title = `${wx.city} : ${wx.text}, ${wx.temp} °C (min ${wx.min}°, max ${wx.max}°)`;
}
$('#wx').onclick = async () => { if (!wallCfg) wallCfg = await nexa.call('wallpaper-get'); if ($('#custom').hidden) openCustom(); $('#city').focus(); };
$('#city-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = $('#city').value.trim();
  if (!c) return;
  $('#city-msg').textContent = 'Recherche…';
  const r = await nexa.call('set-city', c).catch(() => null);
  if (!r || r.notFound) { $('#city-msg').textContent = 'Ville introuvable.'; sfx('error'); return; }
  $('#city-msg').textContent = `${r.city} : ${r.text}, ${r.temp} °C`;
  $('#city').value = r.city;
  sfx('save');
  renderWeather();
});
setInterval(renderWeather, 20 * 60 * 1000);

applyWall();
setTimeout(renderWeather, 50);


// ───────── Personnalisation : onglets ─────────
document.querySelectorAll('#c-tabs button').forEach((b) => b.addEventListener('click', () => {
  sfx('tick');
  document.querySelectorAll('#c-tabs button').forEach((x) => x.classList.toggle('sel', x === b));
  document.querySelectorAll('.c-page').forEach((pg) => { pg.hidden = pg.dataset.p !== b.dataset.p; });
  if (b.dataset.p !== 'wall') loadPrefs();
}));

// ───────── Sable : réglages détaillés ─────────
const fmt = (v, step) => (step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step < 0.01 ? 3 : 2).replace(/\.?0+$/, '') || '0');
let sandSaveT = null;
function sandSet(patch, rebuild) {
  wallCfg.sandFx = { ...NexaWall.SAND_DEFAULTS, ...(wallCfg.sandFx || {}), ...patch };
  NexaWall.sand?.set(patch);
  clearTimeout(sandSaveT); sandSaveT = setTimeout(() => nexa.call('sandfx-set', wallCfg.sandFx), 300);
  if (rebuild) renderSandOpts();
}
function applySand() {
  const on = !!wallCfg?.sandFx?.on && !data?.private;
  if (on && !NexaWall.sand) NexaWall.sandStart(wallCfg.sandFx);
  else if (!on) NexaWall.sandStop();
}
$('#p-sand').onchange = (e) => { sfx('tick'); sandSet({ on: e.target.checked }, true); applySand(); if (e.target.checked) NexaWall.sand?.burst(innerWidth / 2, innerHeight / 3, 220); };
function renderSandOpts() {
  const box = $('#sand-opts');
  $('#p-sand').checked = !!wallCfg?.sandFx?.on;
  box.hidden = !wallCfg?.sandFx?.on;
  if (box.hidden) return;
  const c = { ...NexaWall.SAND_DEFAULTS, ...(wallCfg.sandFx || {}) };
  box.innerHTML = `<div class="presets">${Object.keys(NexaWall.SAND_PRESETS).map((p) => `<button data-preset="${esc(p)}">${esc(p)}</button>`).join('')}<button data-reset>Réinitialiser</button></div>
    <div class="c-label">Grains</div>
    ${NexaWall.SAND_CHOICES.map((o) => `<div class="c-row"><span>${esc(o.label)}</span><select data-k="${o.k}">${o.opts.map(([v, l]) => `<option value="${v}" ${c[o.k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}
    <div class="c-row" ${c.colors === 'custom' ? '' : 'hidden'} id="sand-color-row"><span>Ma couleur</span><input type="color" data-k="color" value="${esc(c.color)}"></div>
    ${NexaWall.SAND_TOGGLES.map((o) => `<label class="c-row toggle"><span>${esc(o.label)}</span><input type="checkbox" data-k="${o.k}" ${c[o.k] ? 'checked' : ''}><i></i></label>`).join('')}
    <div class="c-label">Physique</div>
    ${NexaWall.SAND_SCHEMA.map((o) => `<div class="c-row"><span>${esc(o.label)}</span><input type="range" data-k="${o.k}" min="${o.min}" max="${o.max}" step="${o.step}" value="${c[o.k]}"><span class="v">${fmt(c[o.k], o.step)}${o.unit || ''}</span></div>`).join('')}
    <div class="c-msg">Double-clic sur le fond : vider le tas de sable.</div>`;
  box.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => { sfx('save'); sandSet({ ...NexaWall.SAND_DEFAULTS, ...NexaWall.SAND_PRESETS[b.dataset.preset] }, true); NexaWall.sand?.clear(); NexaWall.sand?.burst(innerWidth / 2, innerHeight / 2, 260); });
  box.querySelector('[data-reset]').onclick = () => { sfx('tick'); sandSet({ ...NexaWall.SAND_DEFAULTS }, true); NexaWall.sand?.clear(); };
  box.querySelectorAll('select').forEach((el) => el.onchange = () => { sfx('tick'); sandSet({ [el.dataset.k]: el.value }); $('#sand-color-row').hidden = (wallCfg.sand.colors !== 'custom'); });
  box.querySelector('input[type=color]').oninput = (e) => sandSet({ color: e.target.value });
  box.querySelectorAll('input[type=checkbox]').forEach((el) => el.onchange = () => { sfx('tick'); sandSet({ [el.dataset.k]: el.checked }); });
  box.querySelectorAll('input[type=range]').forEach((el) => el.oninput = () => {
    const o = NexaWall.SAND_SCHEMA.find((x) => x.k === el.dataset.k);
    el.nextElementSibling.textContent = fmt(Number(el.value), o.step) + (o.unit || '');
    sandSet({ [el.dataset.k]: Number(el.value) });
  });
}

// ───────── Préférences (prénom, sections, sons, assistant, mémoire) ─────────
const SOUND_GROUPS = [
  ['ui', 'Clics et changement d’onglet'], ['tabs', 'Ouverture / fermeture d’onglets'], ['nav', 'Navigation'],
  ['bookmarks', 'Favoris'], ['adblock', 'Bloqueur de pubs'], ['downloads', 'Téléchargement terminé'],
  ['shot', 'Capture d’écran'], ['palette', 'Palette de commandes'], ['notify', 'Notifications et minuteurs'], ['intro', 'Cinématique d’ouverture'],
];
let prefs = null;
async function prefsSet(patch) {
  prefs = await nexa.call('prefs-set', patch).catch(() => prefs);
  if ('sounds' in patch || 'soundVolume' in patch || 'soundOff' in patch) NexaSfx.config({ enabled: prefs.sounds, volume: prefs.soundVolume, off: prefs.soundOff });
  renderPrefs();
}
async function loadPrefs() {
  if (data?.private) return;
  prefs = await nexa.call('prefs-get').catch(() => null);
  if (prefs) renderPrefs();
}
function ramText(mb) { return mb >= 1024 ? (mb / 1024).toFixed(mb % 1024 ? 1 : 0).replace('.', ',') + ' Go' : mb + ' Mo'; }
function renderPrefs() {
  if (!prefs) return;
  if (document.activeElement !== $('#p-name')) $('#p-name').value = prefs.name;
  $('#p-facts').checked = !prefs.hideFacts;
  $('#p-otd').checked = !prefs.hideOtd;
  $('#p-intro').checked = prefs.intro;
  $('#p-sounds').checked = prefs.sounds;
  $('#p-vol').value = prefs.soundVolume;
  const off = new Set(prefs.soundOff);
  $('#p-groups').innerHTML = SOUND_GROUPS.map(([k, l]) => `<label class="c-row toggle"><span>${esc(l)}</span><input type="checkbox" data-g="${k}" ${off.has(k) ? '' : 'checked'} ${prefs.sounds ? '' : 'disabled'}><i></i></label>`).join('');
  $('#p-groups').querySelectorAll('input').forEach((el) => el.onchange = () => {
    const s = new Set(prefs.soundOff); if (el.checked) s.delete(el.dataset.g); else s.add(el.dataset.g);
    prefsSet({ soundOff: [...s] }).then(() => { if (el.checked) sfx({ ui: 'tap', tabs: 'open', nav: 'whoosh', bookmarks: 'star', adblock: 'on', downloads: 'done', shot: 'shot', palette: 'palette', notify: 'toast', intro: 'check' }[el.dataset.g]); });
  });
  $('#p-wake').checked = prefs.wake; $('#p-whisper').checked = prefs.whisper;
  $('#p-theme').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.v === prefs.uiTheme));
  const st = prefs.aiStatus || {};
  $('#p-wake').disabled = !st.whisper || !prefs.whisper;
  $('#ai-msg').textContent = [
    st.whisper ? (prefs.whisper ? (st.whisperOn ? 'Whisper : prêt.' : 'Whisper : se lance à la demande.') : 'Whisper désactivé : moteur de Windows (moins précis).') : 'Whisper introuvable sur ce PC.',
    '« Hey Nexa » écoute en local : rien ne part sur Internet.',
  ].join(' ');
  const max = Math.max(4, Math.floor(prefs.totalRam / 1024));
  const r = $('#p-ram'); r.max = max;
  if (document.activeElement !== r) r.value = Math.round((prefs.ramLimit || 0) / 1024);
  $('#ram-val').textContent = prefs.ramLimit ? 'Limite : ' + ramText(prefs.ramLimit) : 'Sans limite';
  $('#ram-msg').textContent = `Utilisé maintenant : ${ramText(prefs.ramUsed)} sur ${ramText(prefs.totalRam)}. Au-delà de la limite, les onglets inactifs s'endorment (ils se rechargent quand tu y reviens).`;
  renderDisk();
  renderTranslate();
  $('#p-https').checked = prefs.httpsFirst; $('#p-clean').checked = prefs.cleanLinks; $('#p-safe').checked = prefs.safeBrowsing; $('#p-dns').checked = prefs.secureDns;
  $('#sec-msg').textContent = prefs.dangerLists ? `${prefs.dangerLists.toLocaleString('fr-FR')} sites dangereux connus, listes mises à jour toutes les 12 h. Les pubs et traqueurs sont bloqués par le bouclier.` : 'Les listes de sites dangereux se téléchargent au premier lancement.';
  $('#ver-msg').textContent = `Nexa ${prefs.version} · mises à jour automatiques au démarrage`;
}
$('#name-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await prefsSet({ name: $('#p-name').value });
  data.name = prefs.name; renderGreeting(); sfx('save');
  $('#name-msg').textContent = prefs.name ? `Enchantée, ${prefs.name} !` : 'Prénom retiré.';
});
$('#p-facts').onchange = (e) => { sfx('tick'); prefsSet({ hideFacts: !e.target.checked }); $('#facts-sec').hidden = !e.target.checked; if (e.target.checked) renderFacts(); };
$('#p-otd').onchange = (e) => { sfx('tick'); prefsSet({ hideOtd: !e.target.checked }); if (e.target.checked) renderOnThisDay(); else $('#otd-sec').hidden = true; };
$('#p-intro').onchange = (e) => { sfx('tick'); prefsSet({ intro: e.target.checked }); };
$('#p-sounds').onchange = (e) => { prefsSet({ sounds: e.target.checked }).then(() => sfx('on')); };
let volT = null;
$('#p-vol').oninput = (e) => { NexaSfx.config({ volume: Number(e.target.value) }); clearTimeout(volT); volT = setTimeout(() => { prefsSet({ soundVolume: Number(e.target.value) }); sfx('tap'); }, 200); };
$('#p-wake').onchange = (e) => { sfx('tick'); prefsSet({ wake: e.target.checked }); };
$('#p-whisper').onchange = (e) => { sfx('tick'); prefsSet({ whisper: e.target.checked }); };
$('#p-theme').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; sfx('tick'); prefsSet({ uiTheme: b.dataset.v }).then(renderPrefs); };
$('#p-ram').oninput = (e) => { const v = Number(e.target.value); $('#ram-val').textContent = v ? 'Limite : ' + ramText(v * 1024) : 'Sans limite'; };
$('#p-ram').onchange = (e) => { sfx('tick'); prefsSet({ ramLimit: Number(e.target.value) * 1024 }); };

// ───── Traduction ─────
async function renderTranslate(c) {
  c = c || await nexa.call('translate-get').catch(() => null);
  if (!c) return;
  const names = { '': 'Automatique', libre: 'Serveur LibreTranslate', local: 'Sur ce PC', fake: 'Test' };
  const hasLocal = c.engines.some((e) => e.id === 'local' && e.ready);
  const list = [...(hasLocal ? [{ id: '' }] : []), ...c.engines.filter((e) => (e.id !== 'fake' || c.choice === 'fake') && (e.id !== 'local' || e.ready))];
  const sel = hasLocal ? c.choice : (c.choice || c.engine);
  $('#tr-engine').innerHTML = list.map((e) => `<button data-v="${e.id}" class="${e.id === sel ? 'sel' : ''}">${names[e.id] || e.label}</button>`).join('');
  $('#tr-form').hidden = !(sel === 'libre' || (sel === '' && hasLocal));
  const LN = { en: 'anglais', de: 'allemand', es: 'espagnol', it: 'italien', pt: 'portugais', nl: 'néerlandais', ru: 'russe', pl: 'polonais', fr: 'français' };
  const offline = (c.localPairs || []).filter((p) => p.endsWith('fr')).map((p) => LN[p.slice(0, 2)] || p.slice(0, 2)).join(', ');
  const host = (() => { try { return new URL(c.libreUrl).host; } catch { return 'ce serveur'; } })();
  if (document.activeElement !== $('#tr-url')) $('#tr-url').value = c.libreUrl;
  $('#tr-key').placeholder = c.hasKey ? 'Clé API enregistrée (laisser vide pour la garder)' : 'Clé API (facultative)';
  $('#p-trsel').checked = c.selection;
  $('#tr-cache').textContent = `${c.cache.toLocaleString('fr-FR')} traduction${c.cache > 1 ? 's' : ''} gardée${c.cache > 1 ? 's' : ''} sur ce PC`;
  $('#tr-msg').textContent = sel === '' && hasLocal
    ? `Depuis l'${offline || 'anglais'} : traduit sur ton PC, rien ne part sur Internet. ` + (c.libreReady ? `Autres langues : envoyées à ${host}, sans cookies ni empreinte, et seulement après ton clic.` : 'Pour les autres langues, indique un serveur LibreTranslate (facultatif).')
    : sel === 'local' ? `Traduction sur ton PC, rien ne part sur Internet. Langue disponible : ${offline || 'anglais'} → français.`
    : sel === 'libre' && !c.libreReady ? "Indique l'adresse de ton serveur LibreTranslate (le tien, ou une instance publique)."
    : !c.ready ? 'Choisis un moteur de traduction.'
    : c.remote ? `Le texte à traduire est envoyé à ${host}, sans cookies, sans adresse de page ni empreinte du navigateur. Rien ne part avant ton clic.`
    : 'La traduction se fait sur ton PC : rien ne part sur Internet.';
}
$('#tr-engine').onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; sfx('tick'); renderTranslate(await nexa.call('translate-set', { engine: b.dataset.v })); };
$('#tr-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const patch = { libreUrl: $('#tr-url').value };
  if ($('#tr-key').value) patch.libreKey = $('#tr-key').value;
  $('#tr-key').value = '';
  const c = await nexa.call('translate-set', patch);
  sfx(c.ready ? 'save' : 'tap'); renderTranslate(c);
});
$('#p-trsel').onchange = async (e) => { sfx('tick'); renderTranslate(await nexa.call('translate-set', { selection: e.target.checked })); };
$('#tr-clear').onclick = async () => { sfx('done'); renderTranslate(await nexa.call('translate-clear')); };

// ───── Stockage ─────
const mo = (n) => (n >= 1024 ? (n / 1024).toFixed(1).replace('.', ',') + ' Go' : n + ' Mo');
async function renderDisk(info) {
  info = info || await nexa.call('storage-info').catch(() => null);
  if (!info) return;
  $('#disk-val').textContent = `Cache : ${mo(info.cacheMB)} · Nexa en tout : ${mo(info.totalMB)}`;
}
$('#disk-clean').onclick = async (e) => {
  const b = e.currentTarget; b.disabled = true; b.textContent = 'Nettoyage…';
  const before = await nexa.call('storage-info').catch(() => null);
  const after = await nexa.call('storage-clean').catch(() => null);
  b.disabled = false; b.textContent = 'Vider le cache'; sfx('done');
  renderDisk(after);
  if (before && after) $('#disk-msg').textContent = `${mo(Math.max(0, before.totalMB - after.totalMB))} libérés.`;
};

// ───── Navigateur par défaut ─────
// Carte de l'accueil : proposée tant que Nexa n'est pas le navigateur par défaut (une fois par lancement, au plus)
const DEF_STEPS = {
  win32: ['Dans les <b>Paramètres</b> qui viennent de s’ouvrir, clique sur <b>Définir par défaut</b>, tout en haut.', 'C’est tout : tu peux revenir ici.'],
  darwin: ['macOS te demande : « Utiliser Nexa ? »', 'Clique sur <b>Utiliser « Nexa »</b>.'],
  linux: ['C’est fait : les liens s’ouvriront dans Nexa.'],
};
async function defaultAsk() {
  const a = await nexa.call('default-ask').catch(() => null);
  if (!a) return;
  const box = $('#def-ask');
  const close = (later) => { box.classList.add('out'); setTimeout(() => { box.hidden = true; }, 260); if (later) nexa.call('default-ask-later', later); };
  setTimeout(() => { box.hidden = false; sfx('pop'); }, 2500);   // laisse d'abord l'accueil s'afficher
  $('#def-later').onclick = () => { sfx('tap'); close('later'); };
  $('#def-x').onclick = () => { sfx('tap'); close('never'); };
  $('#def-yes').onclick = async () => {
    sfx('tap');
    const r = await nexa.call('default-browser-set').catch(() => null);
    $('#def-title').textContent = a.os === 'linux' && r?.ok ? 'Nexa est ton navigateur par défaut' : 'Plus qu’un clic';
    $('#def-text').hidden = true;
    const steps = (r?.ok || a.os === 'win32') ? DEF_STEPS[a.os] || [] : [r?.msg || ''];
    $('#def-steps').innerHTML = steps.map((s) => `<li>${s}</li>`).join('');
    $('#def-steps').hidden = false;
    $('#def-acts').innerHTML = '<button id="def-ok" class="btn-ghost">J’ai fini</button>';
    $('#def-ok').onclick = () => check(true);
    // retour des Paramètres : si c'est fait, on félicite et on referme
    const check = async (manual) => {
      if (await nexa.call('default-browser-is').catch(() => false)) {
        box.classList.add('done');
        $('#def-title').textContent = 'C’est fait ! Nexa est ton navigateur par défaut';
        $('#def-steps').hidden = true; $('#def-acts').hidden = true;
        sfx('done'); setTimeout(() => close(), 2600);
        window.removeEventListener('focus', onFocus);
      } else if (manual) close('later');
    };
    const onFocus = () => setTimeout(check, 600);
    window.addEventListener('focus', onFocus);
  };
}
async function renderDefault() {
  const d = await nexa.call('default-browser-get').catch(() => null);
  if (!d) return;
  $('#def-val').textContent = d.isDefault ? 'Nexa est ton navigateur par défaut' : 'Nexa n’est pas ton navigateur par défaut';
  $('#def-set').hidden = d.isDefault;
}
$('#def-set').onclick = async () => {
  sfx('tap');
  $('#def-set').disabled = true;
  const r = await nexa.call('default-browser-set').catch(() => null);
  $('#def-set').disabled = false;
  if (r?.msg) $('#def-msg').textContent = r.msg;
  setTimeout(renderDefault, 1500);
};
// revenir des Paramètres du système : on revérifie
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#custom').hidden) renderDefault(); });
window.addEventListener('focus', () => { if (!$('#custom').hidden) renderDefault(); });

for (const [id, key] of [['#p-https', 'httpsFirst'], ['#p-clean', 'cleanLinks'], ['#p-safe', 'safeBrowsing'], ['#p-dns', 'secureDns']]) {
  $(id).onchange = (e) => { sfx('tick'); prefsSet({ [key]: e.target.checked }); };
}

// ───── Mémoire (bas à gauche) ─────
const go = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1).replace('.', ',') + ' Go' : Math.round(mb) + ' Mo');
async function renderMem() {
  if (data?.private) { $('#mem-bar').hidden = true; return; }
  const m = await nexa.call('memory-info').catch(() => null);
  if (!m || $('#mem-btn').classList.contains('busy') || Date.now() < memHold) return;
  $('#mem-txt').textContent = `Nexa utilise ${go(m.usedMB)}`;
  $('#mem-btn').classList.toggle('high', m.usedMB > 2048);
}
// « 916 Mo » qui défile jusqu'à « 612 Mo », puis le gain apparaît
let memHold = 0;   // le résultat reste affiché quelques secondes
function rollMem(from, to, freed) {
  const el = $('#mem-txt'), b = $('#mem-btn');
  memHold = Date.now() + 4800;
  b.classList.remove('freed'); void b.offsetWidth; b.classList.add('freed');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = `Nexa utilise ${go(to)}<span class="gain">−${go(freed)}</span>`; return; }
  const t0 = performance.now(), ms = 1100;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 4);
    el.textContent = `Nexa utilise ${go(from + (to - from) * e)}`;
    if (k < 1) requestAnimationFrame(step);
    else el.innerHTML = `Nexa utilise ${go(to)}<span class="gain">−${go(freed)}</span>`;
  };
  requestAnimationFrame(step);
}
$('#mem-btn').onclick = async () => {
  const b = $('#mem-btn');
  if (b.classList.contains('busy')) return;
  b.classList.add('busy'); $('#mem-act').textContent = '…'; sfx('tap');
  const r = await nexa.call('memory-free').catch(() => null);
  b.classList.remove('busy');
  if (r) {
    if (r.freed > 20) rollMem(r.before, r.after, r.freed);
    else $('#mem-txt').textContent = `Déjà au plus bas · ${go(r.after)}`;
    $('#mem-act').textContent = r.tabs ? `${r.tabs} onglet${r.tabs > 1 ? 's' : ''} endormi${r.tabs > 1 ? 's' : ''}` : 'OK';
    sfx('done');
  }
  setTimeout(() => { $('#mem-act').textContent = 'Libérer'; renderMem(); }, 5000);
};
// ───── Interrupteur de l'assistant vocal : micro ouvert / micro coupé ─────
function paintVoice(off) {
  const b = $('#voice-btn');
  b.classList.toggle('muted', off);
  b.title = off
    ? 'Assistant vocal coupé (« Hey Nexa », reconnaissance vocale et voix ne prennent plus de mémoire) · cliquer pour le rallumer'
    : 'Assistant vocal activé · cliquer pour le couper et libérer sa mémoire (≈ 300 Mo avec « Hey Nexa »)';
  b.setAttribute('aria-pressed', String(!off));
}
nexa.call('voice-state').then((v) => v && paintVoice(v.off)).catch(() => {});
$('#voice-btn').onclick = async () => {
  const b = $('#voice-btn');
  if (b.classList.contains('busy')) return;
  const off = !b.classList.contains('muted');
  b.classList.add('busy'); paintVoice(off); sfx(off ? 'close' : 'open');
  $('#mem-txt').textContent = off ? 'Arrêt de l’assistant…' : 'Assistant rallumé';
  const r = await nexa.call('voice-off', off).catch(() => null);
  b.classList.remove('busy');
  if (r) {
    paintVoice(r.off);
    $('#mem-txt').textContent = r.perf ? 'Coupé par le mode Performance' : r.off ? (r.freed > 20 ? `Assistant coupé · ${go(r.freed)} libérés` : 'Assistant vocal coupé') : `Assistant rallumé · ${go(r.after)}`;
  }
  setTimeout(renderMem, 5000);
};

// ───── Mode Performance : l'essentiel du navigateur ─────
const PERF_MSG = "Coupe l'assistant vocal (Whisper ≈ 300 Mo, voix, micro de « Hey Nexa »), les bruitages et l'animation d'ouverture ; endort les onglets inactifs après 3 min (1 min au-delà de 250 Mo) ; libère vite la palette et la traduction hors ligne. Au démarrage suivant : les pages quittées ne restent plus en mémoire pour le retour arrière, et rien n'est préchargé. Le bloqueur de pubs, la sécurité et le VPN restent actifs.";
function paintPerf(p) {
  if (!p) return;
  const b = $('#perf-btn');
  b.classList.toggle('on', !!p.perf);
  b.setAttribute('aria-pressed', String(!!p.perf));
  b.title = p.perf ? 'Mode Performance activé · cliquer pour le désactiver' : "Mode Performance · garder l'essentiel et libérer la mémoire";
  $('#p-perf').checked = !!p.perf;
  $('#perf-msg').textContent = PERF_MSG;
  $('#perf-restart').hidden = !p.restart;
  if (p.perf) paintVoice(true);
}
async function setPerfMode(on) {
  const b = $('#perf-btn');
  if (b.classList.contains('busy')) return;
  b.classList.add('busy'); sfx(on ? 'open' : 'close');
  $('#mem-txt').textContent = on ? 'Mode Performance…' : 'Mode normal…';
  const r = await nexa.call('perf-set', on).catch(() => null);
  b.classList.remove('busy');
  if (!r) return;
  paintPerf(r);
  const v = await nexa.call('voice-state').catch(() => null); if (v) paintVoice(v.off);
  $('#mem-txt').textContent = r.perf ? (r.freed > 20 ? `Mode Performance · ${go(r.freed)} libérés` : 'Mode Performance activé') : 'Mode Performance désactivé';
  setTimeout(renderMem, 5000);
}
nexa.call('perf-state').then(paintPerf).catch(() => {});
$('#perf-btn').onclick = () => setPerfMode(!$('#perf-btn').classList.contains('on'));
$('#p-perf').onchange = (e) => setPerfMode(e.target.checked);
$('#perf-relaunch').onclick = () => { $('#perf-relaunch').disabled = true; $('#perf-relaunch').textContent = 'Redémarrage…'; nexa.call('relaunch').catch(() => {}); };

defaultAsk();
renderMem();
setInterval(() => { if (!document.hidden) renderMem(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderMem(); });
