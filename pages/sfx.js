// Nexa — bruitages de l'interface, synthétisés à la volée (aucun fichier, quasi 0 Mo).
// Sons courts, doux et feutrés : on doit les sentir plus que les entendre.
(function (root) {
  'use strict';
  let ctx = null, master = null, verb = null;
  let enabled = true, volume = 0.55, off = new Set();
  // Familles de sons qu'on peut couper séparément (personnalisation)
  const GROUP = { tap: 'ui', tick: 'ui', open: 'tabs', close: 'tabs', pop: 'tabs', whoosh: 'nav', star: 'bookmarks', unstar: 'bookmarks',
    on: 'adblock', off: 'adblock', done: 'downloads', shot: 'shot', palette: 'palette', toast: 'notify', error: 'notify', check: 'notify', save: 'notify', intro: 'intro' };
  const last = {};

  function audio() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.15;
      master = ctx.createGain(); master.gain.value = volume;
      master.connect(comp); comp.connect(ctx.destination);
      // petite réverbération (bruit qui décroît) : donne de l'espace aux sons « cloche »
      const len = Math.floor(ctx.sampleRate * 1.4);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      verb = ctx.createConvolver(); verb.buffer = ir;
      const wet = ctx.createGain(); wet.gain.value = 0.22;
      verb.connect(wet); wet.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function out(node, reverb) { node.connect(master); if (reverb) node.connect(verb); }

  // Note simple avec enveloppe (attaque / déclin exponentiel) et glissando optionnel
  function tone(f, at, dur, o = {}) {
    const c = ctx; const t = c.currentTime + at;
    const osc = c.createOscillator(); const g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || dur * 0.8));
    const peak = o.gain ?? 0.15;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); out(g, o.reverb);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  // Cloche douce : quelques partiels inharmoniques
  function bell(f, at, dur = 1.2, gain = 0.09) {
    [[1, 1], [2.01, 0.35], [3.98, 0.12], [5.4, 0.05]].forEach(([r, a]) => tone(f * r, at, dur / (r * 0.7 + 0.3), { gain: gain * a, attack: 0.003, reverb: true }));
  }

  // Souffle filtré (whoosh)
  function whoosh(at, dur, from, to, gain = 0.08, q = 1.2) {
    const c = ctx; const t = c.currentTime + at;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t); bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); out(g, true);
    src.start(t); src.stop(t + dur + 0.05);
  }

  const SOUNDS = {
    tap: () => tone(2200, 0, 0.035, { type: 'triangle', gain: 0.035 }),
    tick: () => tone(3000, 0, 0.025, { gain: 0.025 }),
    open: () => { tone(440, 0, 0.12, { to: 900, glide: 0.07, gain: 0.12 }); tone(1320, 0.05, 0.18, { gain: 0.035, reverb: true }); },
    close: () => tone(760, 0, 0.11, { to: 340, glide: 0.08, gain: 0.1 }),
    whoosh: () => whoosh(0, 0.32, 500, 2600, 0.07),
    star: () => { bell(1046.5, 0, 0.9, 0.08); bell(1568, 0.09, 1.1, 0.08); },
    unstar: () => { tone(1046.5, 0, 0.14, { to: 700, gain: 0.07 }); },
    done: () => { bell(783.99, 0, 1, 0.08); bell(987.77, 0.1, 1, 0.08); bell(1318.5, 0.2, 1.5, 0.09); },
    on: () => { tone(523.25, 0, 0.12, { gain: 0.08 }); tone(784, 0.08, 0.2, { gain: 0.08, reverb: true }); },
    off: () => { tone(784, 0, 0.12, { gain: 0.07 }); tone(523.25, 0.08, 0.2, { gain: 0.07 }); },
    pop: () => tone(600, 0, 0.08, { to: 1200, glide: 0.04, gain: 0.08 }),
    error: () => { tone(220, 0, 0.25, { type: 'triangle', to: 150, gain: 0.1 }); },
    toast: () => tone(1480, 0, 0.12, { gain: 0.04, reverb: true }),
    shot: () => { whoosh(0, 0.09, 4000, 2500, 0.09, 0.8); tone(1900, 0.02, 0.06, { type: 'square', gain: 0.02 }); whoosh(0.09, 0.12, 2500, 5000, 0.06, 0.8); },
    save: () => { tone(880, 0, 0.09, { gain: 0.06 }); tone(1318.5, 0.06, 0.25, { gain: 0.05, reverb: true }); },
    check: () => { tone(988, 0, 0.07, { gain: 0.07 }); tone(1480, 0.05, 0.16, { gain: 0.06, reverb: true }); },
    palette: () => { whoosh(0, 0.18, 1200, 3200, 0.04, 2); tone(1760, 0.03, 0.14, { gain: 0.03, reverb: true }); },
    // Accord d'ouverture : nappe qui monte + scintillement
    intro: () => {
      whoosh(0, 1.3, 180, 3200, 0.05, 0.9);
      [130.81, 196, 261.63, 329.63, 392, 493.88].forEach((f, i) => {
        tone(f, 0.05 + i * 0.09, 2.6, { gain: 0.05 + (i < 2 ? 0.03 : 0), attack: 0.5, reverb: true });
      });
      [1046.5, 1318.5, 1568, 1975.5].forEach((f, i) => bell(f, 0.75 + i * 0.11, 1.4, 0.035));
    },
  };

  root.NexaSfx = {
    play(name) {
      if (!enabled || !SOUNDS[name] || off.has(GROUP[name] || name)) return;
      const now = performance.now();
      if (last[name] && now - last[name] < 45) return; // pas de mitraillage
      last[name] = now;
      try { audio(); SOUNDS[name](); } catch {}
    },
    config(o = {}) {
      if ('enabled' in o) enabled = !!o.enabled;
      if (Array.isArray(o.off)) off = new Set(o.off);
      if ('volume' in o) { volume = Math.max(0, Math.min(1, Number(o.volume) || 0)); if (master) master.gain.value = volume; }
    },
    get enabled() { return enabled; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
