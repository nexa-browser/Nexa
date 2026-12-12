'use strict';
// Liste partagée par les pages Historique et Favoris
function NexaList(opts) {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  let items = [];

  function dayLabel(t) {
    const d = new Date(t); const today = new Date(); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 86400000);
    if (diff === 0) return "Aujourd'hui";
    if (diff === 1) return 'Hier';
    return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
  }

  function fav(it) {
    const letter = esc((it.title || host(it.url) || '?').trim()[0]?.toUpperCase() || '?');
    return it.favicon ? `<img src="${esc(it.favicon)}" alt="" data-letter="${letter}">` : letter;
  }

  function render() {
    const q = $('#filter').value.trim().toLowerCase();
    const shown = q ? items.filter((it) => (it.title || '').toLowerCase().includes(q) || it.url.toLowerCase().includes(q)) : items;
    const list = $('#list');
    if (!shown.length) { list.innerHTML = `<div class="empty">${q ? 'Aucun résultat.' : esc(opts.empty)}</div>`; return; }
    let html = ''; let last = '';
    shown.slice(0, 1500).forEach((it, i) => {
      if (opts.group) {
        const label = dayLabel(it.time);
        if (label !== last) { html += `<div class="group-title">${esc(label)}</div>`; last = label; }
      }
      const time = opts.group ? `<span class="time">${new Date(it.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>` : '';
      html += `<a class="row" href="${esc(it.url)}" title="${esc(it.url)}">${time}
        <span class="fav">${fav(it)}</span>
        <span class="main"><div class="t">${esc(it.title || it.url)}</div><div class="u">${esc(host(it.url))}</div></span>
        <button class="x" data-i="${items.indexOf(it)}" title="Supprimer">×</button></a>`;
    });
    list.innerHTML = html;
  }

  document.addEventListener('click', async (e) => {
    const x = e.target.closest('.x');
    if (!x) return;
    e.preventDefault(); e.stopPropagation();
    const it = items[Number(x.dataset.i)];
    await opts.remove(it);
    items.splice(items.indexOf(it), 1);
    render();
  });

  const clear = document.getElementById('clear');
  if (clear && opts.clear) clear.onclick = async () => { if (await opts.clear()) { items = []; render(); } };

  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName === 'IMG' && img.dataset.letter) img.replaceWith(document.createTextNode(img.dataset.letter));
  }, true);
  $('#filter').addEventListener('input', render);
  (async () => { items = (await nexa.call(opts.source)) || []; render(); })();
}
