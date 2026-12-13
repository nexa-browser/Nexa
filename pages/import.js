'use strict';
// Assistant d'importation (nexa://import) — la lecture et l'écriture se font dans le processus principal
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fr = (n) => Number(n || 0).toLocaleString('fr-FR');
const plural = (n, one, many) => `${fr(n)} ${n > 1 ? many : one}`;
const sfx = (n) => window.NexaSfx?.play(n);
const first = new URLSearchParams(location.search).has('first');
nexa.call('sounds').then((s) => s && window.NexaSfx?.config(s)).catch(() => {});

if (first) $('#title').innerHTML = 'Bienvenue dans <em>Nexa</em>';
$('#skip').onclick = () => { location.href = 'nexa://home/'; };

let sources = [], cur = null, preview = null;

function countsLine(c) {
  const bits = [];
  if (c.bookmarks) bits.push(plural(c.bookmarks, 'favori', 'favoris'));
  if (c.history) bits.push(plural(c.history, 'site', 'sites') + ' (90 j)');
  if (c.extensions) bits.push(plural(c.extensions, 'extension', 'extensions'));
  if (c.passwords) bits.push(plural(c.passwords, 'mot de passe', 'mots de passe'));
  if (c.history == null) bits.push('historique verrouillé');
  return bits.join(' · ') || 'Profil vide';
}

async function detect() {
  sources = (await nexa.call('import-detect').catch(() => [])) || [];
  const box = $('#sources');
  if (!sources.length) {
    box.innerHTML = `<div class="none">Aucun autre navigateur trouvé sur cet ordinateur. Tu peux importer un fichier exporté depuis ton ancien navigateur, juste en dessous.</div>`;
    return;
  }
  box.innerHTML = sources.map((s, i) => {
    const p = s.profiles[0];
    const sel = s.profiles.length > 1 ? `<select data-i="${i}">${s.profiles.map((x, k) => `<option value="${k}">${esc(x.name)}${x.email ? ' · ' + esc(x.email) : ''}</option>`).join('')}</select>` : '';
    return `<button class="src" data-i="${i}" style="--i:${i}"><span class="logo">${esc(s.name.replace(/^(Google|Mozilla|Microsoft) /, '')[0])}</span>
      <span><b>${esc(s.name)}</b><small data-counts>${esc(countsLine(p.counts))}</small>${sel}</span><span class="tick">✓</span></button>`;
  }).join('');
  box.querySelectorAll('.src').forEach((b) => b.addEventListener('click', (e) => { if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'OPTION') choose(Number(b.dataset.i)); }));
  box.querySelectorAll('select').forEach((sl) => sl.addEventListener('change', () => {
    const s = sources[Number(sl.dataset.i)];
    sl.closest('.src').querySelector('[data-counts]').textContent = countsLine(s.profiles[Number(sl.value)].counts);
    choose(Number(sl.dataset.i));
  }));
  // le navigateur le plus fourni est choisi d'office
  const score = (s) => Math.max(...s.profiles.map((p) => (p.counts.bookmarks || 0) + (p.counts.history || 0)));
  choose(sources.indexOf([...sources].sort((a, b) => score(b) - score(a))[0]), true);
}

async function choose(i, quiet) {
  const s = sources[i];
  if (!s) return;
  const sl = document.querySelector(`select[data-i="${i}"]`);
  const p = s.profiles[sl ? Number(sl.value) : 0];
  cur = { source: s.id, dir: p.dir, name: s.name, engine: s.engine, counts: p.counts };
  document.querySelectorAll('.src').forEach((b) => b.classList.toggle('sel', Number(b.dataset.i) === i));
  if (!quiet) sfx('tick');
  $('#step-opts').hidden = false;
  const c = p.counts;
  const set = (k, txt, ok) => {
    const opt = document.querySelector(`[data-k="${k}"]`);
    opt.closest('.opt').classList.toggle('off', !ok);
    if (!ok) opt.checked = false;
    document.querySelector(`[data-c="${k}"]`).textContent = txt;
  };
  set('bookmarks', fr(c.bookmarks), c.bookmarks > 0);
  set('history', c.history == null ? 'verrouillé' : fr(c.history), c.history > 0);
  set('shortcuts', '', c.history > 0);
  set('extensions', s.engine === 'firefox' ? 'Firefox : non' : fr(c.extensions), c.extensions > 0);
  set('passwords', c.passwords == null ? '—' : fr(c.passwords), c.passwords > 0 && s.engine !== 'firefox');
  $('#pw-hint').textContent = s.engine === 'firefox'
    ? 'Firefox chiffre ses mots de passe à sa façon : exporte-les en CSV (Paramètres › Mots de passe › ⋯ › Exporter), puis « Mots de passe (fichier CSV) » plus bas.'
    : 'Déchiffrés sur ton PC puis rangés dans un coffre chiffré par le système (lisible seulement par ta session). Coche pour les importer.';
  $('#top').innerHTML = ''; $('#exts').innerHTML = '';
  if (c.history > 0 || c.extensions > 0) {
    const key = cur.dir;
    preview = await nexa.call('import-preview', { source: s.id, dir: p.dir }).catch(() => null);
    if (cur.dir !== key || !preview) return;
    $('#top').innerHTML = preview.shortcuts.map((t) => `<span><img src="https://icons.duckduckgo.com/ip3/${esc(new URL(t.url).hostname)}.ico" alt="">${esc(t.title)}</span>`).join('');
    $('#exts').innerHTML = preview.extensions.map((x) => `<label><input type="checkbox" data-ext="${esc(x.id)}" ${x.installed ? 'disabled' : 'checked'}>${esc(x.name)}${x.installed ? ' <i>(déjà dans Nexa)</i>' : ''}</label>`).join('');
    document.querySelector('[data-c="shortcuts"]').textContent = preview.shortcuts.length ? `${preview.shortcuts.length} sites` : '—';
    if (!preview.shortcuts.length) set('shortcuts', '—', false);
  }
}
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

function step(label) {
  const li = document.createElement('li');
  li.className = 'run';
  li.innerHTML = `<span class="st"></span><span><b>${esc(label)}</b><small></small></span>`;
  $('#steps').append(li);
  return {
    ok(detail) { li.className = 'ok'; li.querySelector('.st').textContent = '✓'; li.querySelector('small').textContent = detail || ''; sfx('tick'); },
    warn(detail) { li.className = 'warn'; li.querySelector('.st').textContent = '!'; li.querySelector('small').textContent = detail || ''; },
  };
}

$('#go').onclick = async () => {
  if (!cur) return;
  const what = {};
  document.querySelectorAll('.opt input[data-k]').forEach((x) => { what[x.dataset.k] = x.checked; });
  const exts = what.extensions ? [...document.querySelectorAll('[data-ext]:checked')].map((x) => x.dataset.ext) : [];
  if (!Object.values(what).some(Boolean)) return;
  sfx('tap');
  $('#step-src').hidden = true; $('#step-opts').hidden = true; $('#step-run').hidden = false;
  $('#run-title').textContent = `Import depuis ${cur.name}…`;
  const rows = {};
  for (const k of ['bookmarks', 'history', 'shortcuts', 'passwords']) if (what[k]) rows[k] = step({ bookmarks: 'Favoris', history: 'Historique (90 jours)', shortcuts: "Raccourcis de l'accueil", passwords: 'Mots de passe' }[k]);
  const r = await nexa.call('import-run', { source: cur.source, dir: cur.dir, what }).catch((e) => ({ errors: [{ message: e.message }] }));
  const errOf = (k) => (r.errors || []).find((e) => e.what === k || (k === 'shortcuts' && e.what === 'history'));
  if (rows.bookmarks) { const e = errOf('bookmarks'); e ? rows.bookmarks.warn(e.message) : rows.bookmarks.ok(r.bookmarks ? `${plural(r.bookmarks, 'favori ajouté', 'favoris ajoutés')}, dossiers conservés` : 'Déjà tous dans Nexa'); }
  if (rows.history) { const e = errOf('history'); e ? rows.history.warn(e.message) : rows.history.ok(r.history ? `${plural(r.history, 'site', 'sites')} pour l'autocomplétion` : 'Rien de nouveau'); }
  if (rows.shortcuts) { const e = errOf('shortcuts'); e ? rows.shortcuts.warn(e.message) : r.shortcuts ? rows.shortcuts.ok(`${r.shortcuts} sites sur l'accueil`) : rows.shortcuts.warn('Pas assez d\'historique'); if (r.shortcuts) $('#undo-sc').hidden = false; }
  if (rows.passwords) {
    const e = errOf('passwords'), pw = r.passwords;
    if (e) rows.passwords.warn(e.message);
    else if (pw?.error) rows.passwords.warn(pw.error);
    else if (pw) {
      const done = (pw.added || 0) + (pw.updated || 0);
      const msg = `${plural(done, 'mot de passe importé', 'mots de passe importés')}${pw.failed ? ` · ${fr(pw.failed)} protégé${pw.failed > 1 ? 's' : ''} par ${cur.name} : exporte-les en CSV pour les récupérer` : ''}`;
      done || !pw.failed ? rows.passwords.ok(msg) : rows.passwords.warn(msg);
    }
  }
  for (const id of exts) {
    const name = preview?.extensions.find((x) => x.id === id)?.name || id;
    const s = step(`Extension : ${name}`);
    const x = await nexa.call('import-ext', id).catch(() => ({ ok: false }));
    x.ok ? s.ok('Installée depuis le Chrome Web Store') : s.warn(x.error ? `Échec : ${x.error}` : 'Échec de l\'installation');
  }
  $('#run-title').textContent = 'Bienvenue chez toi ✓';
  $('#done-actions').hidden = false;
  sfx('done');
};
$('#undo-sc').onclick = async () => { await nexa.call('shortcuts-undo'); $('#undo-sc').hidden = true; sfx('tap'); };

async function fromFile(kind) {
  const r = await nexa.call('import-file', kind).catch(() => null);
  if (!r) return;
  const m = $('#f-msg');
  if (r.error) { m.textContent = r.error; return; }
  if (kind === 'passwords') {
    if (r.passwords?.error) { m.textContent = r.passwords.error; return; }
    const n = (r.passwords?.added || 0) + (r.passwords?.updated || 0);
    m.textContent = `${plural(n, 'mot de passe importé', 'mots de passe importés')} depuis ${r.file}. Pense à supprimer ce fichier CSV : il contient tes mots de passe en clair.`;
  } else m.textContent = r.bookmarks ? `${plural(r.bookmarks, 'favori ajouté', 'favoris ajoutés')}.` : 'Aucun nouveau favori dans ce fichier.';
  sfx('done');
}
$('#f-bm').onclick = () => fromFile('bookmarks');
$('#f-pw').onclick = () => fromFile('passwords');

detect();
