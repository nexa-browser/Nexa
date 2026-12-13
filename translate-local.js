'use strict';
// Moteur de traduction « Sur ce PC » : Bergamot (Firefox Translations) en WebAssembly, dans un fil à part.
// Aucune requête réseau. Le fil démarre à la première traduction et s'arrête après 2 min sans travail
// (le modèle anglais → français occupe environ 150 Mo de mémoire tant qu'il est chargé).
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const IDLE_MS = 120000;   // 20 s en mode Performance (setIdle)

// Bergamot traite une balise inconnue (<g0>) comme un bloc et coupe la phrase autour :
// les repères de translate-page.js passent donc en <span data-g="0"> (en ligne), puis reviennent.
const encodeMarks = (h) => h.replace(/<g(\d+)>/g, '<span data-g="$1">').replace(/<\/g\d+>/g, '</span>').replace(/<x><\/x>/g, '<span data-x=""></span>');
function decodeMarks(h) {
  const stack = [];
  return h.replace(/<span data-g="(\d+)">|<span data-x="">|<\/span>/g, (m, n) => {
    if (m === '</span>') { const t = stack.pop(); return t === undefined ? '' : t === 'x' ? '</x>' : `</g${t}>`; }
    if (n !== undefined) { stack.push(n); return `<g${n}>`; }
    stack.push('x'); return '<x>';
  });
}

function createLocalEngine(dir) {
  const has = (p) => { try { return fs.statSync(path.join(dir, 'models', p)).isDirectory(); } catch { return false; } };
  const ok = (() => { try { return fs.statSync(path.join(dir, 'bergamot-translator-worker.wasm')).size > 0; } catch { return false; } })();
  const pairs = () => { try { return fs.readdirSync(path.join(dir, 'models')).filter((p) => /^[a-z]{4}$/.test(p) && has(p)); } catch { return []; } };
  const supports = (from, to) => ok && !!from && from !== 'auto' && from !== to
    && (has(from + to) || (from !== 'en' && to !== 'en' && has(from + 'en') && has('en' + to)));

  let worker = null, seq = 0, idleT = null, idleMs = IDLE_MS;
  // chaque fil garde ses propres demandes en attente : un fil arrêté ne fait échouer que les siennes
  function stop() {
    clearTimeout(idleT);
    const w = worker; worker = null;
    if (!w) return;
    for (const p of w.waiting.values()) p.reject(new Error('Moteur hors ligne arrêté'));
    w.waiting.clear();
    w.terminate().catch(() => {});
  }
  function start() {
    if (worker) return worker;
    // dans l'application installée, le fichier est sorti de app.asar (asarUnpack)
    const w = new Worker(path.join(__dirname, 'translate-local-worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'), { workerData: { dir }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    w.waiting = new Map();
    w.on('message', ({ id, result, error }) => {
      const p = w.waiting.get(id); if (!p) return;
      w.waiting.delete(id);
      if (error) p.reject(new Error(error)); else p.resolve(result);
      if (!w.waiting.size && worker === w) { clearTimeout(idleT); idleT = setTimeout(stop, idleMs); }
    });
    const down = (msg) => { for (const p of w.waiting.values()) p.reject(new Error(msg)); w.waiting.clear(); if (worker === w) worker = null; };
    w.on('error', (e) => { down('Moteur hors ligne : ' + (e?.message || e)); w.terminate().catch(() => {}); });
    w.on('exit', (code) => down(`Moteur hors ligne arrêté (code ${code})`));
    worker = w;
    return w;
  }

  return {
    id: 'local', label: 'Sur ce PC', remote: false, html: true,
    ready: () => ok && pairs().length > 0,
    supports, pairs, stop,
    stopIdle: () => { if (worker && !worker.waiting.size) stop(); },
    setIdle: (ms) => { idleMs = Math.max(5000, Number(ms) || IDLE_MS); },
    running: () => !!worker,
    // un passage que le moteur refuse l'arrête net (« Aborted ») : on relance le fil et on reprend le lot
    // passage par passage ; un passage qui échoue encore reste dans sa langue d'origine
    async translate(items, from, to) {
      try { return await this.run(items, from, to); } catch (e) {
        if (e.code === 'no-pair') throw e;
        stop();
        if (items.length === 1) return [null];   // null : laissé dans la langue d'origine, pas mis en cache
        const out = [];
        for (const it of items) { try { out.push((await this.run([it], from, to))[0]); } catch { stop(); out.push(null); } }
        return out;
      }
    },
    run(items, from, to) {
      if (!supports(from, to)) { const e = new Error('Pas de modèle hors ligne pour cette langue'); e.code = 'no-pair'; return Promise.reject(e); }
      clearTimeout(idleT);
      const w = start();
      const id = ++seq;
      return new Promise((resolve, reject) => {
        w.waiting.set(id, { resolve, reject });
        w.postMessage({ id, from, to, texts: items.map((i) => ({ text: i.html ? encodeMarks(i.text) : i.text, html: !!i.html })) });
      }).then((out) => out.map((t, i) => (items[i].html ? decodeMarks(t) : t)));
    },
  };
}

module.exports = { createLocalEngine, encodeMarks, decodeMarks };
