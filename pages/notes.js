'use strict';
// Nexa — bloc-notes, planning du mois et emploi du temps professionnel.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

const TEXT_COLORS = ['#ececee', '#a1a1a6', '#f28b82', '#f6ad55', '#f6e05e', '#8bd3a0', '#7fb3f5', '#c3a6f5'];
const HIGHLIGHTS = [null, 'rgba(246,224,94,.38)', 'rgba(139,211,160,.36)', 'rgba(127,179,245,.4)', 'rgba(242,139,130,.4)', 'rgba(195,166,245,.4)'];

let data = { pages: {}, days: {}, prefs: {} };
let tt = null;
let view = 'notes';
let current = null;           // { kind: 'page' | 'day', id }
let selDay = dayKey(new Date());
const cursor = new Date(); cursor.setDate(1);

const editor = $('editor');
const sheet = $('sheet');
const ink = $('ink');
const g = ink.getContext('2d');

// ─────────────────────────── Nettoyage du HTML ───────────────────────────
const ALLOWED = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'A', 'MARK', 'SUB', 'SUP', 'HR', 'PRE', 'CODE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'HEAD', 'TITLE']);
const STYLE_KEEP = ['color', 'background-color', 'font-family', 'font-weight', 'font-style', 'text-decoration-line'];

function sanitize(html, keepStyle = true) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const walk = (node) => {
    for (const el of [...node.children]) {
      const tag = el.tagName.toUpperCase();
      if (DROP.has(tag)) { el.remove(); continue; }
      if (!ALLOWED.has(tag)) { walk(el); el.replaceWith(...el.childNodes); continue; }
      const style = keepStyle ? el.getAttribute('style') : null;
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        const ok = (n === 'class' && /^(check|done)$/.test(a.value))
          || (n === 'href' && tag === 'A' && /^https?:\/\//i.test(a.value))
          || ((n === 'color' || n === 'face') && tag === 'FONT' && !/[<>"(]/.test(a.value));
        if (!ok) el.removeAttribute(a.name);
      }
      if (style) {
        const probe = document.createElement('span');
        probe.setAttribute('style', style);
        for (const p of STYLE_KEEP) {
          const v = probe.style.getPropertyValue(p);
          if (v && !/url\(|expression|javascript/i.test(v)) el.style.setProperty(p, v);
        }
      }
      walk(el);
    }
  };
  walk(tpl.content);
  return tpl.innerHTML;
}

// ─────────────────────────── Sélection ───────────────────────────
let savedRange = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (s.rangeCount && editor.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
});
function restoreSel() {
  editor.focus({ preventScroll: true });
  if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
}
function cmd(name, value = null) {
  restoreSel();
  document.execCommand('styleWithCSS', false, name !== 'formatBlock');
  document.execCommand(name, false, value);
  scheduleSave();
}

// ─────────────────────────── Dessin ───────────────────────────
let strokes = [];
let undoStack = [];
let mode = 'text';
let penColor = TEXT_COLORS[0];
let drawing = null;
let raf = 0;

function sheetHeight() {
  const need = strokes.reduce((m, s) => Math.max(m, ...s.p.map((q) => q[1])), 0) + 260;
  return Math.max(Math.round(innerHeight * 0.7), need);
}
function sizeCanvas() {
  editor.style.minHeight = sheetHeight() + 'px';
  const w = sheet.clientWidth;
  const h = sheet.clientHeight;
  const dpr = devicePixelRatio || 1;
  if (ink.width !== Math.round(w * dpr) || ink.height !== Math.round(h * dpr)) {
    ink.width = Math.round(w * dpr); ink.height = Math.round(h * dpr);
    ink.style.width = w + 'px'; ink.style.height = h + 'px';
  }
  redraw();
}

function drawStroke(s) {
  const p = s.p;
  if (!p.length) return;
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = s.c; g.fillStyle = s.c;
  g.globalAlpha = s.t === 'marker' ? 0.36 : 1;
  g.lineWidth = s.t === 'marker' ? s.w * 3 + 8 : s.w;
  if (p.length === 1) {
    g.beginPath(); g.arc(p[0][0], p[0][1], g.lineWidth / 2, 0, Math.PI * 2); g.fill();
  } else {
    g.beginPath(); g.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2; const my = (p[i][1] + p[i + 1][1]) / 2;
      g.quadraticCurveTo(p[i][0], p[i][1], mx, my);
    }
    g.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
    g.stroke();
  }
  g.restore();
}
function redraw() {
  const dpr = devicePixelRatio || 1;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, ink.width, ink.height);
  for (const s of strokes) drawStroke(s);
  if (drawing) drawStroke(drawing);
}
const queueRedraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
const pushUndo = () => { undoStack.push(JSON.stringify(strokes)); if (undoStack.length > 60) undoStack.shift(); };
const round1 = (v) => Math.round(v * 10) / 10;

function eraseAt(x, y) {
  const r = Number($('size').value) * 2 + 8;
  const before = strokes.length;
  strokes = strokes.filter((s) => {
    const rr = r + (s.t === 'marker' ? s.w * 1.5 + 4 : s.w / 2);
    return !s.p.some((q) => (q[0] - x) ** 2 + (q[1] - y) ** 2 < rr * rr);
  });
  if (strokes.length !== before) { queueRedraw(); scheduleSave(); }
}

ink.addEventListener('pointerdown', (e) => {
  if (mode === 'text' || e.button !== 0) return;
  ink.setPointerCapture(e.pointerId);
  pushUndo();
  if (mode === 'eraser') { drawing = { erase: true }; eraseAt(e.offsetX, e.offsetY); return; }
  drawing = { t: mode, c: penColor, w: Number($('size').value), p: [[round1(e.offsetX), round1(e.offsetY)]] };
  queueRedraw();
});
ink.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of evs) {
    if (drawing.erase) { eraseAt(ev.offsetX, ev.offsetY); continue; }
    const last = drawing.p[drawing.p.length - 1];
    if ((last[0] - ev.offsetX) ** 2 + (last[1] - ev.offsetY) ** 2 > 2.2) drawing.p.push([round1(ev.offsetX), round1(ev.offsetY)]);
  }
  queueRedraw();
});
const endStroke = () => {
  if (!drawing) return;
  if (!drawing.erase) strokes.push(drawing);
  drawing = null;
  if (sheetHeight() > parseInt(editor.style.minHeight, 10)) sizeCanvas(); else queueRedraw();
  scheduleSave();
};
ink.addEventListener('pointerup', endStroke);
ink.addEventListener('pointercancel', endStroke);

function undo() {
  if (!undoStack.length) return;
  strokes = JSON.parse(undoStack.pop());
  queueRedraw(); scheduleSave();
}

function setMode(m) {
  mode = m;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  sheet.classList.toggle('drawing', m !== 'text');
  sheet.classList.toggle('erasing', m === 'eraser');
  $('text-tools').hidden = m !== 'text';
  $('highlights').hidden = m !== 'text';
  $('draw-tools').hidden = m === 'text';
  $('colors').hidden = m === 'eraser';
  renderSwatches();
}

// ─────────────────────────── Barre d'outils ───────────────────────────
function renderSwatches() {
  $('colors').innerHTML = TEXT_COLORS.map((c) => `<button class="sw${mode !== 'text' && c === penColor ? ' on' : ''}" data-color="${c}" style="background:${c}" title="Couleur"></button>`).join('');
  $('highlights').innerHTML = HIGHLIGHTS.map((c) => `<button class="sw${c ? '' : ' none'}" data-hl="${c || ''}" style="${c ? `background:${c.replace(/,\.\d+\)/, ',1)')}` : ''}" title="${c ? 'Surligner' : 'Retirer le surlignage'}"></button>`).join('');
}
const toolbar = $('toolbar');
toolbar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // garde la sélection
toolbar.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mode) return setMode(b.dataset.mode);
  if (b.dataset.cmd) return cmd(b.dataset.cmd);
  if (b.dataset.color) {
    if (mode === 'text') cmd('foreColor', b.dataset.color);
    else { penColor = b.dataset.color; renderSwatches(); }
    return;
  }
  if ('hl' in b.dataset) return cmd('hiliteColor', b.dataset.hl || 'transparent');
});
$('block').addEventListener('change', (e) => { cmd('formatBlock', e.target.value); e.target.value = 'p'; });
$('font').addEventListener('change', (e) => cmd('fontName', e.target.value));
$('checklist').addEventListener('click', () => {
  restoreSel();
  const li = getSelection().anchorNode?.parentElement?.closest('ul.check');
  if (li) return;
  const text = String(getSelection()).trim();
  const items = text ? text.split(/\n+/).map((t) => `<li>${esc(t)}</li>`).join('') : '<li><br></li>';
  document.execCommand('insertHTML', false, `<ul class="check">${items}</ul>`);
  scheduleSave();
});
$('undo').addEventListener('click', undo);
$('paper').addEventListener('change', (e) => { setPaper(e.target.value); scheduleSave(); });

function setPaper(p) {
  sheet.classList.remove('blank', 'lines', 'grid', 'dots');
  sheet.classList.add(p || 'blank');
  $('paper').value = p || 'blank';
}

// Cases à cocher
editor.addEventListener('mousedown', (e) => {
  const li = e.target.closest?.('ul.check > li');
  if (!li) return;
  if (e.clientX - li.getBoundingClientRect().left < 24) {
    e.preventDefault();
    li.classList.toggle('done');
    scheduleSave();
  }
});
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') setTimeout(() => {
    const li = getSelection().anchorNode?.parentElement?.closest?.('ul.check > li') || (getSelection().anchorNode?.closest?.('ul.check > li'));
    if (li && !li.textContent.trim()) li.classList.remove('done');
  });
});
// Collage : nettoyé (pas de scripts, pas de styles de la page d'origine)
editor.addEventListener('paste', (e) => {
  e.preventDefault();
  const html = e.clipboardData.getData('text/html');
  if (html) document.execCommand('insertHTML', false, sanitize(html, false));
  else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
editor.addEventListener('input', () => scheduleSave());
$('title').addEventListener('input', () => scheduleSave());
$('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(); } });

document.addEventListener('keydown', (e) => {
  if (mode !== 'text' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.altKey && !e.ctrlKey) {
    const m = { '1': 'text', '2': 'pen', '3': 'marker', '4': 'eraser' }[e.key];
    if (m) { e.preventDefault(); setMode(m); }
  }
});

// ─────────────────────────── Enregistrement ───────────────────────────
let saveTimer = null;
let savedTimer = null;
function setSaved(t) {
  $('saved').textContent = t;
  clearTimeout(savedTimer);
  if (t === 'Enregistré') savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1800);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 450);
  setSaved('…');
}
function isEmpty() {
  return !editor.textContent.trim() && !strokes.length && !editor.querySelector('li, hr');
}
function save() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!current) return;
  const doc = { html: editor.innerHTML, strokes, paper: $('paper').value, updated: Date.now() };
  if (current.kind === 'day') {
    const value = isEmpty() ? null : doc;
    if (value) data.days[current.id] = value; else delete data.days[current.id];
    nexa.call('notes-save', { kind: 'day', id: current.id, value });
    renderCalendar(); renderUpcoming();
  } else {
    const pg = Object.assign(data.pages[current.id] || {}, doc, { title: $('title').value.trim() || 'Sans titre' });
    data.pages[current.id] = pg;
    nexa.call('notes-save', { kind: 'page', id: current.id, value: pg });
    renderPages();
  }
  setSaved('Enregistré');
}
addEventListener('pagehide', () => { if (saveTimer) save(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) save(); });

// ─────────────────────────── Ouverture d'une note ───────────────────────────
function openDoc(kind, id) {
  if (saveTimer) save();
  current = { kind, id };
  const doc = kind === 'page' ? data.pages[id] : (data.days[id] || { html: '', strokes: [], paper: 'lines' });
  editor.innerHTML = sanitize(doc?.html || '');
  strokes = Array.isArray(doc?.strokes) ? doc.strokes.filter((s) => s && Array.isArray(s.p)) : [];
  undoStack = [];
  savedRange = null;
  setPaper(doc?.paper || (kind === 'page' ? 'grid' : 'lines'));
  $('title').value = kind === 'page' ? (doc?.title || '') : '';
  $('delete').title = kind === 'page' ? 'Supprimer cette page' : 'Effacer la note de ce jour';
  $('day-head').hidden = kind !== 'day';
  if (kind === 'day') renderDayHead();
  if (kind === 'page') { data.prefs.lastPage = id; nexa.call('notes-prefs', { lastPage: id }); }
  setSaved('');
  requestAnimationFrame(sizeCanvas);
}

$('delete').addEventListener('click', () => {
  if (!current) return;
  if (current.kind === 'page') {
    const pg = data.pages[current.id];
    if (!confirm(`Supprimer la page « ${pg?.title || 'Sans titre'} » ?`)) return;
    clearTimeout(saveTimer); saveTimer = null;
    delete data.pages[current.id];
    nexa.call('notes-save', { kind: 'page', id: current.id, value: null });
    const next = sortedPages()[0];
    if (next) openDoc('page', next[0]); else newPage();
    renderPages();
  } else {
    if (isEmpty() || confirm('Effacer la note de ce jour ?')) {
      editor.innerHTML = ''; strokes = []; undoStack = []; redraw(); save();
    }
  }
});

// ─────────────────────────── Pages libres ───────────────────────────
const sortedPages = () => Object.entries(data.pages).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0));
function textOf(html) { const d = document.createElement('div'); d.innerHTML = sanitize(html || ''); return d.textContent.replace(/\s+/g, ' ').trim(); }
function relDate(t) {
  if (!t) return '';
  const d = new Date(t); const now = new Date();
  if (dayKey(d) === dayKey(now)) return `Aujourd’hui, ${d.getHours()} h ${pad(d.getMinutes())}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return 'Hier';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function renderPages() {
  $('pages').innerHTML = sortedPages().map(([id, p]) => `
    <button class="pg${current?.kind === 'page' && current.id === id ? ' on' : ''}" data-id="${esc(id)}">
      <b>${esc(p.title || 'Sans titre')}</b><small>${esc(textOf(p.html).slice(0, 60) || relDate(p.updated))}</small>
    </button>`).join('');
}
$('pages').addEventListener('click', (e) => {
  const b = e.target.closest('.pg');
  if (b) { openDoc('page', b.dataset.id); renderPages(); }
});
function newPage() {
  const id = 'p' + Date.now().toString(36);
  data.pages[id] = { title: '', html: '', strokes: [], paper: 'grid', updated: Date.now() };
  nexa.call('notes-save', { kind: 'page', id, value: data.pages[id] });
  openDoc('page', id);
  renderPages();
  $('title').focus();
}
$('new-page').addEventListener('click', newPage);

// ─────────────────────────── Emploi du temps ───────────────────────────
const school = () => !!data.prefs.school && !!tt;
const hasCourses = () => !!tt?.courses?.length;
const coursesFor = (date) => NexaTT.coursesFor(tt, date, !!data.prefs.abSwap);
const weekOf = (date) => NexaTT.weekLetter(tt, date, !!data.prefs.abSwap);
let weekOffset = 0;
const subj = (c) => tt.subjects[c.subject] || { short: c.subject, bg: '#29292c', fg: '#ececee' };
function mergedCourses(date) {
  const out = [];
  for (const c of coursesFor(date)) {
    const last = out[out.length - 1];
    if (last && last.subject === c.subject && last.end === c.start) last.end = c.end;
    else out.push({ ...c });
  }
  return out;
}

function renderLegend() {
  const el = $('legend');
  if (!school()) { el.innerHTML = ''; return; }
  el.innerHTML = Object.values(tt.subjects).filter((s) => s.short !== 'Devoir')
    .map((s) => `<span style="background:${s.bg};color:${s.fg}">${esc(s.short)}</span>`).join('');
}

function renderWeek() {
  $('week').hidden = !school();
  $('tt-edit').hidden = !school();
  if (!school()) return;
  $('week-empty').hidden = hasCourses();
  $('week-grid').hidden = !hasCourses();
  document.querySelector('.week-head').hidden = !hasCourses();
  if (!hasCourses()) return;
  const all = tt.courses;
  const start = Math.floor(Math.min(...all.map((c) => toMin(c.start))) / 60) * 60;
  const end = Math.ceil(Math.max(...all.map((c) => toMin(c.end))) / 60) * 60;
  const HOUR = 58;
  const px = (min) => ((min - start) / 60) * HOUR;
  const height = px(end);
  const today = new Date();
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  if (today.getDay() === 6 || today.getDay() === 0) monday.setDate(monday.getDate() + 7); // le week-end : semaine suivante
  monday.setDate(monday.getDate() + 7 * weekOffset);
  const letter = weekOf(monday);
  const friday = new Date(monday); friday.setDate(monday.getDate() + 4);
  $('week-title').innerHTML = `Semaine ${letter || ''} <em>du ${monday.getDate()} au ${friday.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</em>`;
  document.querySelectorAll('#week-seg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.off) === weekOffset));
  let html = '<div></div>';
  for (let d = 1; d <= 5; d++) {
    const date = new Date(monday); date.setDate(monday.getDate() + d - 1);
    html += `<div class="wg-head${dayKey(date) === dayKey(today) ? ' today' : ''}">${WEEKDAYS[d]} ${date.getDate()}</div>`;
  }
  html += `<div class="wg-hours" style="height:${height}px">`;
  for (let m = start; m <= end; m += 60) html += `<span style="top:${px(m)}px">${m / 60} h</span>`;
  html += '</div>';
  for (let d = 1; d <= 5; d++) {
    const date = new Date(monday); date.setDate(monday.getDate() + d - 1);
    html += `<div class="wg-col" style="height:${height}px;--hour:${HOUR}px">`;
    for (const c of coursesFor(date)) {
      const s = subj(c);
      const top = px(toMin(c.start)); const h = px(toMin(c.end)) - top - 3;
      html += `<div class="wg-c${c.date ? ' once' : ''}" style="top:${top + 1}px;height:${h}px;background:${s.bg};color:${s.fg}" title="${esc(`${s.name} · ${c.start}–${c.end}${c.teacher ? ' · ' + c.teacher : ''}${c.room ? ' · ' + c.room : ''}`)}">
        <b>${esc(s.short)}</b>${h > 36 ? `<span class="t">${c.start} – ${c.end}</span>` : ''}${h > 52 && c.teacher ? `<span>${esc(c.teacher)}</span>` : ''}${h > 66 && c.room ? `<span>${esc(c.room)}</span>` : ''}
      </div>`;
    }
    if (dayKey(date) === dayKey(today)) {
      const now = today.getHours() * 60 + today.getMinutes();
      if (now > start && now < end) html += `<div class="now-line" style="top:${px(now)}px"></div>`;
    }
    html += '</div>';
  }
  $('week-grid').innerHTML = html;
}

// ─────────────────────────── Calendrier ───────────────────────────
function renderCalendar() {
  const y = cursor.getFullYear(); const m = cursor.getMonth();
  $('month-title').innerHTML = `${MONTHS[m]} <em>${y}</em>`;
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const cells = Math.ceil((offset + days) / 7) * 7;
  const todayK = dayKey(new Date());
  let html = '';
  for (let i = 0; i < cells; i++) {
    const d = new Date(y, m, 1 - offset + i);
    const k = dayKey(d);
    const note = data.days[k];
    const cls = ['day'];
    if (d.getMonth() !== m) cls.push('out');
    if (d.getDay() === 0 || d.getDay() === 6) cls.push('weekend');
    if (k === todayK) cls.push('today');
    if (k === selDay) cls.push('sel');
    let inner = `<span class="num">${d.getDate()}</span>`;
    if (school() && d.getDay() === 1) inner += `<span class="wk" title="Semaine ${weekOf(d)}">${weekOf(d)}</span>`;
    if (note) {
      const txt = textOf(note.html);
      inner += `<span class="dot${txt ? '' : ' ink-only'}" title="Cette journée a des notes"></span>`;
      if (!school() || !coursesFor(d).length) inner += `<span class="preview">${esc(txt.slice(0, 70))}</span>`;
    }
    if (school()) {
      const list = mergedCourses(d);
      const max = 4;
      inner += list.slice(0, max).map((c) => { const s = subj(c); return `<span class="c" style="background:${s.bg};color:${s.fg}" title="${esc(s.name)} · ${c.start}–${c.end}">${esc(s.abbr || s.short)}</span>`; }).join('');
      if (list.length > max) inner += `<span class="c more">+${list.length - max}</span>`;
    }
    html += `<button class="${cls.join(' ')}" data-k="${k}" title="${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}">${inner}</button>`;
  }
  $('cal').innerHTML = html;
}
$('cal').addEventListener('click', (e) => {
  const b = e.target.closest('.day');
  if (!b) return;
  selectDay(b.dataset.k);
});
function selectDay(k) {
  selDay = k;
  const d = keyDate(k);
  if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) { cursor.setFullYear(d.getFullYear(), d.getMonth(), 1); }
  openDoc('day', k);
  renderCalendar();
  renderUpcoming();
}
$('prev').onclick = () => { cursor.setMonth(cursor.getMonth() - 1); renderCalendar(); };
$('next').onclick = () => { cursor.setMonth(cursor.getMonth() + 1); renderCalendar(); };
$('today').onclick = () => selectDay(dayKey(new Date()));

$('week-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { weekOffset = Number(b.dataset.off); renderWeek(); }
});
$('ab-swap').addEventListener('click', () => {
  data.prefs.abSwap = !data.prefs.abSwap;
  nexa.call('notes-prefs', { abSwap: data.prefs.abSwap });
  renderWeek(); renderCalendar();
  if (current?.kind === 'day') renderDayHead();
});

function renderDayHead() {
  const d = keyDate(selDay);
  const w = school() && d.getDay() >= 1 && d.getDay() <= 5 ? weekOf(d) : null;
  $('day-title').textContent = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (w ? ` · semaine ${w}` : '');
  const el = $('day-courses');
  if (!school()) { el.innerHTML = ''; return; }
  const list = coursesFor(d);
  el.innerHTML = list.length
    ? list.map((c) => { const s = subj(c); return `<div class="dc" style="background:${s.bg};color:${s.fg}"><span class="t">${c.start} – ${c.end}</span><b>${esc(s.name)}</b><small>${esc([c.teacher, c.room, c.note].filter(Boolean).join(' · '))}</small></div>`; }).join('')
    : `<div class="no-course">${d.getDay() === 0 || d.getDay() === 6 ? 'Week-end — pas de cours.' : 'Pas de cours ce jour-là.'}</div>`;
}

function renderUpcoming() {
  const todayK = dayKey(new Date());
  const keys = Object.keys(data.days).sort();
  const future = keys.filter((k) => k >= todayK);
  const past = keys.filter((k) => k < todayK).reverse();
  const list = [...future, ...past].slice(0, 14);
  $('upcoming').innerHTML = list.length ? list.map((k) => {
    const d = keyDate(k);
    const label = k === todayK ? 'Aujourd’hui' : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    return `<button class="pg${k === selDay && current?.kind === 'day' ? ' on' : ''}" data-k="${k}"><b>${esc(label)}</b><small>${esc(textOf(data.days[k].html).slice(0, 60) || 'Dessin')}</small></button>`;
  }).join('') : '<div class="empty-mini">Aucune pour l’instant. Choisis un jour dans le calendrier.</div>';
}
$('upcoming').addEventListener('click', (e) => { const b = e.target.closest('.pg'); if (b) selectDay(b.dataset.k); });

$('school').addEventListener('change', (e) => {
  data.prefs.school = e.target.checked;
  nexa.call('notes-prefs', { school: e.target.checked });
  renderLegend(); renderWeek(); renderCalendar();
  if (current?.kind === 'day') renderDayHead();
});

// ─────────────────────────── Vues ───────────────────────────
function setView(v) {
  view = v;
  $('tab-notes').classList.toggle('on', v === 'notes');
  $('tab-planning').classList.toggle('on', v === 'planning');
  $('side-notes').hidden = v !== 'notes';
  $('side-planning').hidden = v !== 'planning';
  $('planning').hidden = v !== 'planning';
  document.querySelector('.main').classList.toggle('planning-mode', v === 'planning');
  document.title = v === 'planning' ? 'Planning' : 'Notes';
  history.replaceState(null, '', v === 'planning' ? '?view=planning' : location.pathname);
  if (v === 'planning') {
    renderCalendar(); renderWeek(); renderLegend(); renderUpcoming();
    openDoc('day', selDay);
  } else {
    const id = data.pages[data.prefs.lastPage] ? data.prefs.lastPage : sortedPages()[0]?.[0];
    if (id) openDoc('page', id); else newPage();
    renderPages();
  }
}
$('tab-notes').onclick = () => setView('notes');
$('tab-planning').onclick = () => setView('planning');

// Appelé par Nexa (bouton Planning, assistant vocal)
window.nexaShowPlanning = () => { selDay = dayKey(new Date()); setView('planning'); };
window.nexaShowNotes = () => { if (view !== 'notes') setView('notes'); };
window.nexaNotesChanged = async () => {
  data = await nexa.call('notes-load');
  if (current?.kind === 'day' && document.activeElement !== editor) openDoc('day', current.id);
  if (view === 'planning') { renderCalendar(); renderUpcoming(); } else renderPages();
};

new ResizeObserver(() => sizeCanvas()).observe(sheet);

(async () => {
  [data, tt] = await Promise.all([
    nexa.call('notes-load'),
    nexa.call('timetable-get').catch(() => null),
  ]);
  data.prefs = data.prefs || {};
  $('school').checked = !!data.prefs.school;
  renderSwatches();
  setView(new URLSearchParams(location.search).get('view') === 'planning' ? 'planning' : 'notes');
})();


// ─────────────────────────── Éditeur d'emploi du temps ───────────────────────────
let draft = null, ttDay = 1;
const DAY_NAMES = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const TT_COLORS = ['#e7ae79', '#93b1bd', '#5c2c38', '#223a58', '#3b3413', '#3d5a40', '#6b4a7a', '#7a5a2e', '#2f4f4f', '#4a4a52'];
function fgFor(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1a1a1c' : '#f1f1f3';
}
function openTtEditor() {
  draft = JSON.parse(JSON.stringify(tt || { weeks: {}, subjects: {}, courses: [] }));
  draft.courses.forEach((c, i) => { c._i = i; });
  ttDay = 1;
  $('tt-ab').checked = !!draft.weeks?.ref;
  $('tt-ab-ref').hidden = !draft.weeks?.ref;
  $('tt-ref').value = draft.weeks?.ref ? (NexaTT.weekLetter(draft, new Date(), !!data.prefs.abSwap) || 'A') : 'A';
  $('tt-msg').textContent = '';
  renderTtSubjects(); renderTtDays(); renderTtCourses();
  $('tt-dialog').showModal();
}
function subjectOptions(sel) {
  return Object.entries(draft.subjects).map(([k, s]) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(s.short || s.name)}</option>`).join('');
}
function renderTtSubjects() {
  const box = $('tt-subjects');
  const list = Object.entries(draft.subjects);
  box.innerHTML = list.length ? list.map(([k, s]) => `<div class="tt-row" data-k="${esc(k)}">
      <input type="color" value="${esc(s.bg)}" data-f="bg" title="Couleur">
      <input type="text" value="${esc(s.name)}" data-f="name" placeholder="Nom (ex. Mathématiques)" maxlength="60">
      <input type="text" value="${esc(s.short)}" data-f="short" placeholder="Nom court (ex. Maths)" maxlength="30">
      <button class="x" title="Supprimer la matière">×</button></div>`).join('')
    : '<div class="tt-empty">Aucune matière. Commence par en ajouter une.</div>';
  box.querySelectorAll('.tt-row').forEach((row) => {
    const s = draft.subjects[row.dataset.k];
    row.querySelectorAll('input').forEach((el) => el.oninput = () => {
      s[el.dataset.f] = el.value;
      if (el.dataset.f === 'bg') s.fg = fgFor(el.value);
      if (el.dataset.f === 'name' && !row.querySelector('[data-f=short]').value) s.short = el.value;
      if (el.dataset.f !== 'bg') renderTtCourses();
    });
    row.querySelector('.x').onclick = () => {
      const used = draft.courses.filter((c) => c.subject === row.dataset.k).length;
      if (used && !confirm(`Supprimer cette matière et ses ${used} cours ?`)) return;
      delete draft.subjects[row.dataset.k];
      draft.courses = draft.courses.filter((c) => c.subject !== row.dataset.k);
      renderTtSubjects(); renderTtDays(); renderTtCourses();
    };
  });
}
function renderTtDays() {
  $('tt-days').innerHTML = [1, 2, 3, 4, 5, 6].map((d) => `<button data-d="${d}" class="${d === ttDay ? 'on' : ''} ${draft.courses.some((c) => c.day === d) ? 'has' : ''}">${DAY_NAMES[d].slice(0, 3)}</button>`).join('');
  $('tt-days').querySelectorAll('button').forEach((b) => b.onclick = () => { ttDay = Number(b.dataset.d); renderTtDays(); renderTtCourses(); });
}
function renderTtCourses() {
  const box = $('tt-courses');
  const ab = $('tt-ab').checked;
  const list = draft.courses.filter((c) => c.day === ttDay && !c.date).sort((a, b) => a.start.localeCompare(b.start));
  if (!Object.keys(draft.subjects).length) { box.innerHTML = '<div class="tt-empty">Ajoute d\'abord une matière.</div>'; return; }
  box.innerHTML = list.length ? list.map((c) => `<div class="tt-row" data-i="${draft.courses.indexOf(c)}">
      <input type="time" value="${esc(c.start)}" data-f="start" title="Début">
      <input type="time" value="${esc(c.end)}" data-f="end" title="Fin">
      <select data-f="subject">${subjectOptions(c.subject)}</select>
      <input type="text" value="${esc(c.room || '')}" data-f="room" placeholder="Salle" maxlength="30">
      <input type="text" value="${esc(c.teacher || '')}" data-f="teacher" placeholder="Prof" maxlength="40">
      <select data-f="week" ${ab ? '' : 'disabled'} title="Semaine"><option value="">Toutes</option><option ${c.week === 'A' ? 'selected' : ''}>A</option><option ${c.week === 'B' ? 'selected' : ''}>B</option></select>
      <button class="x" title="Supprimer le cours">×</button></div>`).join('')
    : `<div class="tt-empty">Pas de cours le ${DAY_NAMES[ttDay].toLowerCase()}.</div>`;
  box.querySelectorAll('.tt-row').forEach((row) => {
    const c = draft.courses[Number(row.dataset.i)];
    row.querySelectorAll('input,select').forEach((el) => el.onchange = () => {
      if (el.dataset.f === 'week') { if (el.value) c.week = el.value; else delete c.week; } else c[el.dataset.f] = el.value;
      if (el.dataset.f === 'start' || el.dataset.f === 'end') renderTtCourses();
    });
    row.querySelector('.x').onclick = () => { draft.courses.splice(Number(row.dataset.i), 1); renderTtDays(); renderTtCourses(); };
  });
}
$('tt-add-subject').onclick = () => {
  let k; do { k = 'M' + Math.random().toString(36).slice(2, 8).toUpperCase(); } while (draft.subjects[k]);
  const bg = TT_COLORS[Object.keys(draft.subjects).length % TT_COLORS.length];
  draft.subjects[k] = { name: '', short: '', bg, fg: fgFor(bg) };
  renderTtSubjects(); renderTtCourses();
  $('tt-subjects').querySelector(`[data-k="${k}"] [data-f=name]`)?.focus();
};
$('tt-add-course').onclick = () => {
  const keys = Object.keys(draft.subjects);
  if (!keys.length) { $('tt-msg').textContent = 'Ajoute d\'abord une matière.'; return; }
  const same = draft.courses.filter((c) => c.day === ttDay && !c.date).sort((a, b) => b.end.localeCompare(a.end))[0];
  const start = same ? same.end : '08:00';
  const [h, m] = start.split(':').map(Number);
  const endMin = h * 60 + m + 55;
  const end = `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
  draft.courses.push({ day: ttDay, start, end, subject: keys[0] });
  renderTtDays(); renderTtCourses();
};
$('tt-copy-day').onchange = (e) => {
  const d = Number(e.target.value); e.target.value = '';
  const src = draft.courses.filter((c) => c.day === ttDay && !c.date);
  if (!src.length) { $('tt-msg').textContent = 'Rien à copier ce jour-là.'; return; }
  if (!(d >= 1) || d === ttDay) return;
  if (draft.courses.some((c) => c.day === d) && !confirm(`Remplacer les cours du ${DAY_NAMES[d].toLowerCase()} ?`)) return;
  draft.courses = draft.courses.filter((c) => c.day !== d).concat(src.map((c) => ({ ...c, day: d })));
  ttDay = d; renderTtDays(); renderTtCourses();
};
$('tt-ab').onchange = (e) => { $('tt-ab-ref').hidden = !e.target.checked; renderTtCourses(); };
$('tt-clear').onclick = () => {
  if (!confirm('Effacer toutes les matières et tous les cours ?')) return;
  draft = { weeks: {}, subjects: {}, courses: [] };
  $('tt-ab').checked = false; $('tt-ab-ref').hidden = true;
  renderTtSubjects(); renderTtDays(); renderTtCourses();
};
$('tt-close').onclick = () => $('tt-dialog').close();
$('tt-save').onclick = async () => {
  for (const [k, s] of Object.entries(draft.subjects)) {
    if (!String(s.name).trim()) { $('tt-msg').textContent = 'Donne un nom à chaque matière.'; return; }
    s.short = String(s.short || s.name).trim(); s.abbr = s.short.slice(0, 12);
  }
  const bad = draft.courses.find((c) => !c.start || !c.end || c.end <= c.start);
  if (bad) { $('tt-msg').textContent = `Un cours du ${DAY_NAMES[bad.day].toLowerCase()} finit avant de commencer.`; ttDay = bad.day; renderTtDays(); renderTtCourses(); return; }
  if ($('tt-ab').checked) {
    const mon = NexaTT.mondayOf(new Date());
    draft.weeks = { ref: dayKey(mon), refWeek: $('tt-ref').value };
    if (data.prefs.abSwap) { data.prefs.abSwap = false; nexa.call('notes-prefs', { abSwap: false }); }
  } else { draft.weeks = {}; draft.courses.forEach((c) => delete c.week); }
  draft.courses.forEach((c) => delete c._i);
  tt = await nexa.call('timetable-set', draft);
  $('tt-dialog').close();
  if (!data.prefs.school) { data.prefs.school = true; $('school').checked = true; nexa.call('notes-prefs', { school: true }); }
  renderLegend(); renderWeek(); renderCalendar();
};
$('tt-edit').onclick = openTtEditor;
$('tt-start').onclick = openTtEditor;
