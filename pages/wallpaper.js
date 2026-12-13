// Nexa — fonds d'écran de la page d'accueil (générés : légers, aucun fichier à télécharger)
(function (root) {
  'use strict';

  // Pseudo-aléatoire stable : le même fond pour une journée donnée
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  const daySeed = () => { const d = new Date(); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); };

  function aurora(r) {
    const el = document.createElement('div');
    el.className = 'layer aurora';
    el.style.background = 'radial-gradient(ellipse at 50% 120%, #1a1a1d, #0b0b0c 70%)';
    const tones = ['#5b5b62', '#8c8c94', '#3e3e44', '#b9b9c0'];
    for (let i = 0; i < 4; i++) {
      const b = document.createElement('div');
      b.className = 'blob';
      const size = 38 + r() * 34;
      Object.assign(b.style, {
        width: size + 'vw', height: size * 0.55 + 'vw', left: (r() * 70 - 10) + 'vw', top: (r() * 60 - 15) + 'vh',
        background: `radial-gradient(closest-side, ${tones[i]}, transparent)`,
      });
      el.append(b);
    }
    return el;
  }

  function stars(r) {
    const el = document.createElement('div');
    el.className = 'layer drift';
    const c = document.createElement('canvas');
    const w = 1600, h = 1000;
    c.width = w; c.height = h;
    Object.assign(c.style, { width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0 });
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(w * 0.7, h * 0.25, 0, w * 0.6, h * 0.4, w * 0.9);
    bg.addColorStop(0, '#1d1d21'); bg.addColorStop(1, '#060607');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // voie lactée : bande diagonale de poussière
    for (let i = 0; i < 2600; i++) {
      const t = r(); const x = t * w; const y = h * 0.85 - t * h * 0.7 + (r() - 0.5) * 220 * (0.4 + r());
      g.fillStyle = `rgba(220,220,230,${r() * 0.06})`;
      g.fillRect(x, y, 2, 2);
    }
    for (let i = 0; i < 900; i++) {
      const x = r() * w, y = r() * h, s = Math.pow(r(), 6) * 2.4 + 0.3;
      g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.65})`;
      g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
    }
    // la planète du logo, au loin
    const px = w * 0.78, py = h * 0.28, pr = 46;
    const pg = g.createRadialGradient(px - 16, py - 18, 4, px, py, pr);
    pg.addColorStop(0, '#f2f2f4'); pg.addColorStop(0.55, '#9a9aa0'); pg.addColorStop(1, '#2a2a2e');
    g.save(); g.translate(px, py); g.rotate(-0.49);
    g.strokeStyle = 'rgba(236,236,238,.22)'; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, pr * 2, pr * 0.62, 0, Math.PI, Math.PI * 2); g.stroke();
    g.restore();
    g.fillStyle = pg; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(px, py); g.rotate(-0.49);
    g.strokeStyle = 'rgba(236,236,238,.55)'; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, pr * 2, pr * 0.62, 0, 0, Math.PI); g.stroke();
    g.restore();
    el.append(c);
    // quelques étoiles qui scintillent
    for (let i = 0; i < 14; i++) {
      const s = document.createElement('i');
      s.className = 'twinkle';
      Object.assign(s.style, { position: 'absolute', left: r() * 100 + '%', top: r() * 100 + '%', width: '3px', height: '3px', borderRadius: '50%', background: '#fff',
        boxShadow: '0 0 8px 2px rgba(255,255,255,.6)', animationDelay: -r() * 4 + 's', animationDuration: 2.5 + r() * 3 + 's' });
      el.append(s);
    }
    return el;
  }

  function dunes(r) {
    const el = document.createElement('div');
    el.className = 'layer drift';
    const w = 1600, h = 1000;
    let paths = '';
    const layers = 6;
    for (let i = 0; i < layers; i++) {
      const base = h * (0.42 + i * 0.1);
      const amp = 40 + r() * 70;
      const f1 = 0.002 + r() * 0.003, f2 = 0.006 + r() * 0.004, ph = r() * 10;
      let d = `M0 ${h} L0 ${base}`;
      for (let x = 0; x <= w; x += 20) d += ` L${x} ${(base + Math.sin(x * f1 + ph) * amp + Math.sin(x * f2 + ph * 2) * amp * 0.3).toFixed(1)}`;
      d += ` L${w} ${h} Z`;
      const v = Math.round(52 - i * 8);
      paths += `<path d="${d}" fill="rgb(${v},${v},${v + 3})"/>`;
    }
    const sun = `<circle cx="${w * (0.25 + r() * 0.5)}" cy="${h * 0.3}" r="90" fill="url(#sun)"/>`;
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%">
      <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0d0f"/><stop offset="1" stop-color="#3a3a3f"/></linearGradient>
      <radialGradient id="sun"><stop offset="0" stop-color="#f4f4f6" stop-opacity=".9"/><stop offset=".35" stop-color="#d8d8dc" stop-opacity=".35"/><stop offset="1" stop-color="#d8d8dc" stop-opacity="0"/></radialGradient></defs>
      <rect width="${w}" height="${h}" fill="url(#sky)"/>${sun}${paths}</svg>`;
    return el;
  }

  function graphite() {
    const el = document.createElement('div');
    el.className = 'layer';
    el.style.background = `linear-gradient(125deg, rgba(255,255,255,.07) 0%, transparent 38%),
      radial-gradient(ellipse at 20% 10%, #2b2b30, transparent 55%), radial-gradient(ellipse at 85% 90%, #222226, transparent 60%), #0d0d0e`;
    const noise = document.createElement('div');
    Object.assign(noise.style, { position: 'absolute', inset: 0, opacity: 0.08,
      backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.75' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")" });
    el.append(noise);
    return el;
  }

  function photo(url) {
    const el = document.createElement('div');
    el.className = 'layer drift';
    el.style.backgroundImage = `url("${String(url).replace(/"/g, '%22')}")`;
    return el;
  }


  // ───── Sable interactif : des grains s'échappent du curseur ─────
  const SAND_DEFAULTS = {
    emit: 'move', rate: 8, speed: 1.6, spread: 360, inherit: 0.25, gravity: 0.12, wind: 0, turbulence: 0.2, friction: 0.015,
    size: 1.6, sizeVar: 0.5, life: 4, trail: 0, burst: 160, repel: 60, max: 4000, bounce: 0.15,
    colors: 'sand', color: '#d9c39a', shape: 'square', pile: true, pileMax: 0.22, glow: false, pour: true,
  };
  const PALETTES = {
    sand: ['#f1e3bf', '#e3cd9c', '#d5b981', '#c7a66c', '#b4925a'],
    mono: ['#f4f4f6', '#d2d2d7', '#adadb4', '#88888f', '#66666c'],
    snow: ['#ffffff', '#f2f6ff', '#e1eaff', '#cbd8f2'],
    ember: ['#fff1c4', '#ffcf7a', '#ff9d45', '#ee6a2f', '#bf4420'],
    gold: ['#fff4cf', '#f3d98b', '#e0bd5f', '#c49a3d', '#9c7628'],
    ink: ['#3a3a40', '#2c2c31', '#4a4a52', '#5c5c64'],
  };
  const SAND_PRESETS = {
    'Sable': {},
    'Sablier': { emit: 'move', rate: 14, speed: 0.6, spread: 60, inherit: 0.05, gravity: 0.22, turbulence: 0.05, size: 1.3, sizeVar: 0.3, life: 9, pile: true, burst: 220, repel: 30 },
    'Poussière d\'étoiles': { colors: 'mono', gravity: -0.01, speed: 1.1, turbulence: 0.5, life: 3.5, glow: true, shape: 'round', size: 1.3, trail: 0.6, pile: false, friction: 0.03, repel: 90 },
    'Neige': { colors: 'snow', gravity: 0.03, wind: 0.02, speed: 0.8, turbulence: 0.6, size: 2.2, sizeVar: 0.7, shape: 'round', life: 10, pile: true, pileMax: 0.12, friction: 0.03 },
    'Braises': { colors: 'ember', gravity: -0.05, speed: 2.2, turbulence: 0.45, life: 2.2, glow: true, shape: 'round', size: 1.8, trail: 0.4, pile: false, rate: 10 },
    'Or': { colors: 'gold', glow: true, speed: 2.4, gravity: 0.16, bounce: 0.45, size: 1.4, burst: 300 },
    'Arc-en-ciel': { colors: 'rainbow', shape: 'round', glow: true, trail: 0.5, gravity: 0.05, speed: 2, life: 3, pile: false },
    'Tempête': { rate: 30, speed: 4, inherit: 0.6, wind: 0.12, turbulence: 0.9, gravity: 0.08, life: 3, max: 9000, burst: 500, repel: 140 },
  };
  const SAND_SCHEMA = [
    { k: 'rate', label: 'Quantité', min: 1, max: 40, step: 1 },
    { k: 'speed', label: 'Vitesse', min: 0, max: 6, step: 0.1 },
    { k: 'spread', label: 'Dispersion', min: 0, max: 360, step: 5, unit: '°' },
    { k: 'inherit', label: 'Élan du curseur', min: 0, max: 1, step: 0.05 },
    { k: 'gravity', label: 'Gravité', min: -0.3, max: 0.6, step: 0.01 },
    { k: 'wind', label: 'Vent', min: -0.3, max: 0.3, step: 0.01 },
    { k: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.05 },
    { k: 'friction', label: 'Frottement de l\'air', min: 0, max: 0.1, step: 0.002 },
    { k: 'bounce', label: 'Rebond', min: 0, max: 0.9, step: 0.05 },
    { k: 'size', label: 'Taille des grains', min: 0.5, max: 6, step: 0.1 },
    { k: 'sizeVar', label: 'Grains variés', min: 0, max: 1, step: 0.05 },
    { k: 'life', label: 'Durée de vie', min: 0.3, max: 15, step: 0.1, unit: 's' },
    { k: 'trail', label: 'Traînées', min: 0, max: 0.95, step: 0.05 },
    { k: 'burst', label: 'Explosion au clic', min: 0, max: 800, step: 10 },
    { k: 'repel', label: 'Souffle du curseur', min: 0, max: 250, step: 5 },
    { k: 'pileMax', label: 'Hauteur du tas', min: 0.02, max: 0.6, step: 0.02 },
    { k: 'max', label: 'Grains maximum', min: 500, max: 15000, step: 500 },
  ];
  const SAND_CHOICES = [
    { k: 'emit', label: 'Émission', opts: [['move', 'En bougeant'], ['always', 'En continu'], ['click', 'Au clic seulement']] },
    { k: 'colors', label: 'Couleurs', opts: [['sand', 'Sable'], ['mono', 'Gris'], ['snow', 'Neige'], ['ember', 'Braises'], ['gold', 'Or'], ['ink', 'Encre'], ['rainbow', 'Arc-en-ciel'], ['custom', 'Ma couleur']] },
    { k: 'shape', label: 'Forme', opts: [['square', 'Grains'], ['round', 'Ronds']] },
  ];
  const SAND_TOGGLES = [
    { k: 'pile', label: 'Le sable s\'entasse en bas' },
    { k: 'pour', label: 'Clic maintenu : verser' },
    { k: 'glow', label: 'Lueur' },
  ];

  function shade(hex, f) {
    const n = parseInt(String(hex).replace('#', ''), 16) || 0xd9c39a;
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
    return `rgb(${c.join(',')})`;
  }
  function paletteOf(c) {
    if (c.colors === 'rainbow') return Array.from({ length: 24 }, (_, i) => `hsl(${i * 15}, 80%, 68%)`);
    if (c.colors === 'custom') return [1.15, 1.05, 0.95, 0.85, 0.75].map((f) => shade(c.color, f));
    return PALETTES[c.colors] || PALETTES.sand;
  }

  let sandActive = null;
  function sandEngine(canvas, conf) {
    const g = canvas.getContext('2d');
    const CAP = 15000;
    const X = new Float32Array(CAP), Y = new Float32Array(CAP), VX = new Float32Array(CAP), VY = new Float32Array(CAP);
    const AGE = new Float32Array(CAP), LIFE = new Float32Array(CAP), SZ = new Float32Array(CAP), COL = new Uint8Array(CAP);
    let n = 0, W = 0, H = 0, BIN = 3, heights = new Float32Array(1), pal = paletteOf(conf);
    let mx = -1, my = -1, pmx = -1, pmy = -1, mvx = 0, mvy = 0, inside = false, pressed = false, last = performance.now(), dirty = true;
    let running = false, lastDraw = 0, fade = 0, push = 0;
    const lightBg = matchMedia('(prefers-color-scheme: light)');
    // la boucle ne tourne que s'il y a quelque chose à animer (0 % de processeur au repos)
    function wake() { if (!running && canvas.isConnected && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
    const ctl = new AbortController();
    const opt = { passive: true, signal: ctl.signal };

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = innerWidth; H = innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const old = heights; heights = new Float32Array(Math.ceil(W / BIN) + 2);
      heights.set(old.subarray(0, Math.min(old.length, heights.length)));
      dirty = true;
    }
    function spawn(x, y, count, bvx, bvy) {
      const c = conf;
      const spread = (c.spread / 360) * Math.PI * 2;
      const moving = Math.hypot(bvx, bvy) > 0.6;
      const center = moving ? Math.atan2(bvy, bvx) : -Math.PI / 2;
      for (let k = 0; k < count; k++) {
        let i = n;
        if (n >= Math.min(c.max, CAP)) i = (Math.random() * n) | 0; else n++;
        const a = center + (Math.random() - 0.5) * spread;
        const sp = c.speed * (0.25 + Math.random() * 0.75);
        X[i] = x + (Math.random() - 0.5) * 4; Y[i] = y + (Math.random() - 0.5) * 4;
        VX[i] = Math.cos(a) * sp + bvx * c.inherit; VY[i] = Math.sin(a) * sp + bvy * c.inherit;
        AGE[i] = 0; LIFE[i] = c.life * (0.6 + Math.random() * 0.8);
        SZ[i] = Math.max(0.4, c.size * (1 + (Math.random() - 0.5) * 2 * c.sizeVar));
        COL[i] = (Math.random() * pal.length) | 0;
      }
    }
    const onUi = (t) => t && t.closest && t.closest('a,button,input,textarea,select,form,label,dialog,section,nav,.tile,.custom,.custom-btn,.meta,#greeting');
    window.addEventListener('pointermove', (e) => {
      if (mx < 0) { pmx = e.clientX; pmy = e.clientY; }
      mx = e.clientX; my = e.clientY; inside = true; wake();
    }, opt);
    // curseur sorti de la page (vers la barre d'onglets, une autre fenêtre…) : on arrête de verser
    window.addEventListener('pointerout', (e) => { if (!e.relatedTarget) { inside = false; pressed = false; } }, opt);
    // onglet caché : la boucle s'arrête net (0 % de GPU), et repart au retour
    document.addEventListener('visibilitychange', () => { if (document.hidden) { inside = false; pressed = false; } else { dirty = true; wake(); } }, opt);
    window.addEventListener('blur', () => { pressed = false; }, opt);
    window.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || onUi(e.target)) return;
      mx = e.clientX; my = e.clientY; inside = true; pressed = true;
      if (conf.burst > 0) { const b = conf.burst; const s0 = conf.speed; conf.speed = s0 * 2.2; spawn(mx, my, b, 0, 0); conf.speed = s0; }
      wake();
    }, opt);
    window.addEventListener('pointerup', () => { pressed = false; }, opt);
    window.addEventListener('dblclick', (e) => { if (!onUi(e.target)) { heights.fill(0); dirty = true; wake(); } }, opt);
    window.addEventListener('resize', () => { resize(); wake(); }, opt);
    resize();

    function frame(now) {
      if (!canvas.isConnected) { ctl.abort(); running = false; if (sandActive?.canvas === canvas) sandActive = null; return; }
      if (document.hidden) { running = false; return; }
      const dt = Math.min(50, now - last); last = now;
      const f = dt / 16.667, c = conf;
      // vitesse du curseur, lissée
      if (mx >= 0) { mvx = mvx * 0.6 + (mx - pmx) * 0.4; mvy = mvy * 0.6 + (my - pmy) * 0.4; pmx = mx; pmy = my; }
      // souffle du curseur : monte et retombe en douceur (pas d'à-coup quand il entre ou sort)
      push += ((inside && mx >= 0 ? 1 : 0) - push) * Math.min(1, 0.12 * f);
      if (inside && mx >= 0) {
        const moved = Math.hypot(mvx, mvy);
        let count = 0;
        if (c.emit === 'move') count = c.rate * Math.min(moved / 6, 3);
        else if (c.emit === 'always') count = c.rate * 0.35 + c.rate * Math.min(moved / 6, 2);
        if (pressed && c.pour) count += c.rate * 1.5;
        count = count * f;
        const whole = Math.floor(count) + (Math.random() < count % 1 ? 1 : 0);
        if (whole) spawn(mx, my, whole, mvx, mvy);
      }
      const emitting = inside && (c.emit === 'always' || (pressed && c.pour) || Math.hypot(mvx, mvy) > 0.05);
      if (!n && !dirty && fade <= 0) { if (emitting) requestAnimationFrame(frame); else running = false; return; }
      requestAnimationFrame(frame);
      // plus de grains en vol : le tas s'érode tout seul, inutile de redessiner 60 fois par seconde
      const gap = now - lastDraw;
      if (!n && fade <= 0 && gap < 90) return;
      lastDraw = now;
      dirty = false;
      const drag = Math.pow(1 - c.friction, f), R = c.repel, R2 = R * R, turb = c.turbulence * 0.35, cap = H * c.pileMax, dts = dt / 1000;
      for (let i = 0; i < n; i++) {
        AGE[i] += dts;
        if (AGE[i] > LIFE[i]) { n--; X[i] = X[n]; Y[i] = Y[n]; VX[i] = VX[n]; VY[i] = VY[n]; AGE[i] = AGE[n]; LIFE[i] = LIFE[n]; SZ[i] = SZ[n]; COL[i] = COL[n]; i--; continue; }
        let vx = VX[i] + (c.wind + (Math.random() - 0.5) * turb) * f;
        let vy = VY[i] + (c.gravity + (Math.random() - 0.5) * turb) * f;
        if (R > 0 && push > 0.01 && mx >= 0) {
          // inertie : poussée à décroissance douce (smoothstep) et grains entraînés dans le sillage du curseur ;
          // le frottement de l'air les ramène ensuite lentement à leur chute naturelle
          const dx = X[i] - mx, dy = Y[i] - my, d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 1) {
            const d = Math.sqrt(d2), q = 1 - d / R, sm = q * q * (3 - 2 * q) * push, k = sm * 0.55 * f / d;
            vx += dx * k + (mvx - vx) * sm * 0.06 * f;
            vy += dy * k + (mvy - vy) * sm * 0.06 * f;
          }
        }
        vx *= drag; vy *= drag;
        let x = X[i] + vx * f, y = Y[i] + vy * f;
        if (x < -40 || x > W + 40 || y < -60) { AGE[i] = LIFE[i] + 1; X[i] = x; Y[i] = y; continue; }
        const b = Math.max(0, Math.min(heights.length - 1, (x / BIN) | 0));
        const floor = H - (c.pile ? heights[b] : 0);
        if (y >= floor) {
          if (vy > 0 && Math.abs(vy) * c.bounce > 0.6) { y = floor - 0.5; vy = -vy * c.bounce; vx *= 0.75; }
          else if (c.pile && heights[b] < cap) {
            heights[b] += (SZ[i] * SZ[i]) / BIN * 0.9;
            n--; X[i] = X[n]; Y[i] = Y[n]; VX[i] = VX[n]; VY[i] = VY[n]; AGE[i] = AGE[n]; LIFE[i] = LIFE[n]; SZ[i] = SZ[n]; COL[i] = COL[n]; i--; continue;
          } else { y = floor - 0.5; vy = 0; vx *= 0.9; }
        }
        X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;
      }
      // le tas s'écoule (angle de talus) et s'érode doucement
      if (c.pile) {
        let any = false;
        for (let pass = 0; pass < 2; pass++) {
          for (let j = 0; j < heights.length - 1; j++) {
            const d = heights[j] - heights[j + 1];
            if (d > BIN * 1.1) { const m = (d - BIN) * 0.25; heights[j] -= m; heights[j + 1] += m; any = true; }
            else if (-d > BIN * 1.1) { const m = (-d - BIN) * 0.25; heights[j] += m; heights[j + 1] -= m; any = true; }
          }
        }
        // érosion : lente quand on joue, plus rapide au repos (le tas disparaît en 2-3 minutes)
        const ero = (n ? 0.004 : 0.03) * Math.min(8, Math.max(f, gap / 16.667));
        for (let j = 0; j < heights.length; j++) if (heights[j] > 0) { heights[j] = Math.max(0, heights[j] - ero); any = true; }
        if (any) dirty = true;
      }
      // dessin
      if (c.trail > 0) {
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = `rgba(0,0,0,${(1 - c.trail).toFixed(3)})`;
        g.fillRect(0, 0, W, H);
        // les traînées s'effacent pendant ~1 s puis la boucle s'arrête
        if (n) fade = 60; else fade -= f;
        if (fade <= 0) g.clearRect(0, 0, W, H);
      } else { fade = 0; g.clearRect(0, 0, W, H); }
      // « lueur » additive : invisible sur fond clair, on dessine normalement
      g.globalCompositeOperation = c.glow && !lightBg.matches ? 'lighter' : 'source-over';
      const round = c.shape === 'round';
      for (let p = 0; p < pal.length; p++) {
        g.fillStyle = pal[p];
        if (round) g.beginPath();
        for (let i = 0; i < n; i++) {
          if (COL[i] !== p) continue;
          const left = LIFE[i] - AGE[i];
          const a = left < 0.8 ? left / 0.8 : 1;
          const s = SZ[i] * (a < 1 ? 0.5 + a * 0.5 : 1);
          if (round) { g.moveTo(X[i] + s, Y[i]); g.arc(X[i], Y[i], s, 0, 6.2832); }
          else g.fillRect(X[i] - s / 2, Y[i] - s / 2, s, s);
        }
        if (round) g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      if (c.pile) {
        let maxH = 0; for (let j = 0; j < heights.length; j++) if (heights[j] > maxH) maxH = heights[j];
        if (maxH > 0.3) {
          const grd = g.createLinearGradient(0, H - maxH, 0, H);
          grd.addColorStop(0, pal[Math.min(1, pal.length - 1)]); grd.addColorStop(1, pal[pal.length - 1]);
          g.fillStyle = grd;
          g.beginPath(); g.moveTo(0, H);
          for (let j = 0; j < heights.length; j++) g.lineTo(j * BIN, H - heights[j]);
          g.lineTo(W, H); g.closePath(); g.fill();
          g.strokeStyle = pal[0]; g.globalAlpha = 0.5; g.lineWidth = 1;
          g.beginPath();
          for (let j = 0; j < heights.length; j++) { const h = heights[j]; if (h > 0.3) { g.moveTo(j * BIN, H - h); g.lineTo(j * BIN + BIN, H - h); } }
          g.stroke(); g.globalAlpha = 1;
        }
      }
    }
    wake();
    return {
      canvas,
      set(patch) { Object.assign(conf, patch); pal = paletteOf(conf); dirty = true; wake(); },
      clear() { n = 0; heights.fill(0); dirty = true; wake(); },
      get count() { return n; },
      get running() { return running; },
      get pile() { let m = 0; for (let j = 0; j < heights.length; j++) m = Math.max(m, heights[j]); return Math.round(m * 10) / 10; },
      _tick(now) { frame(now); },   // tests : avance d'une image
      burst(x, y, k) { spawn(x, y, k || conf.burst, 0, 0); wake(); },
    };
  }

  // Effet indépendant du fond : un calque transparent par-dessus n'importe quel fond d'écran
  function sandStart(conf) {
    sandStop();
    const cv = document.createElement('canvas');
    cv.id = 'sandfx';
    Object.assign(cv.style, { position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: -1, pointerEvents: 'none' });
    document.body.append(cv);
    sandActive = sandEngine(cv, { ...SAND_DEFAULTS, ...(conf || {}) });
    return sandActive;
  }
  function sandStop() { document.getElementById('sandfx')?.remove(); sandActive = null; }
  function sandPreview(conf) {
    const cv = document.createElement('canvas');
    Object.assign(cv.style, { position: 'absolute', inset: 0, width: '100%', height: '100%' });
    conf = { ...SAND_DEFAULTS, ...(conf || {}) };
    {
      // aperçu figé : quelques grains et un petit tas
      requestAnimationFrame(() => {
        const w = cv.width = 180, h = cv.height = 70, g = cv.getContext('2d'), pal = paletteOf(conf), r = rng(7);
        for (let i = 0; i < 160; i++) { g.fillStyle = pal[(r() * pal.length) | 0]; const a = r() * 6.28, d = Math.pow(r(), 0.6) * 40; g.fillRect(w / 2 + Math.cos(a) * d * 1.6, 28 + Math.sin(a) * d * 0.7, 1.6, 1.6); }
        g.fillStyle = pal[2]; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) g.lineTo(x, h - 9 * Math.exp(-Math.pow((x - w / 2) / 40, 2))); g.lineTo(w, h); g.fill();
      });
    }
    return cv;
  }

  const KINDS = [
    { id: 'none', name: 'Aucun' },
    { id: 'aurora', name: 'Aurore' },
    { id: 'stars', name: 'Étoiles' },
    { id: 'dunes', name: 'Dunes' },
    { id: 'graphite', name: 'Graphite' },
    { id: 'photo', name: 'Photo du jour' },
    { id: 'custom', name: 'Ton image…' },
  ];

  // cfg : { kind, dim, blur, mono, motion }, extra : { photoUrl, customUrl }
  function render(wall, cfg, extra = {}) {
    wall.replaceChildren();
    wall.className = 'wall';
    const kind = cfg.kind || 'none';
    if (kind === 'none') return false;
    const r = rng(daySeed() + kind.length * 7919);
    let layer = null;
    if (kind === 'aurora') layer = aurora(r);
    else if (kind === 'stars') layer = stars(r);
    else if (kind === 'dunes') layer = dunes(r);
    else if (kind === 'graphite') layer = graphite();
    else if (kind === 'photo' && extra.photoUrl) layer = photo(extra.photoUrl);
    else if (kind === 'custom' && extra.customUrl) layer = photo(extra.customUrl);
    if (!layer) return false;
    const isImg = kind === 'photo' || kind === 'custom';
    const filters = [];
    if (cfg.blur > 0) filters.push(`blur(${cfg.blur}px)`);
    if (cfg.mono && isImg) filters.push('grayscale(1) contrast(1.05)');
    layer.style.filter = filters.join(' ');
    const dim = document.createElement('div'); dim.className = 'dim'; dim.style.opacity = cfg.dim ?? 0.45;
    const vign = document.createElement('div'); vign.className = 'vign';
    wall.append(layer, dim, vign);
    wall.classList.toggle('motion', cfg.motion !== false);
    if (isImg) {
      // fondu à l'apparition une fois l'image chargée
      const img = new Image();
      img.onload = () => wall.classList.add('on');
      img.onerror = () => wall.classList.add('on');
      img.src = kind === 'photo' ? extra.photoUrl : extra.customUrl;
    } else requestAnimationFrame(() => wall.classList.add('on'));
    return true;
  }

  root.NexaWall = {
    KINDS, render, SAND_DEFAULTS, SAND_PRESETS, SAND_SCHEMA, SAND_CHOICES, SAND_TOGGLES,
    sandStart, sandStop, sandPreview,
    get sand() { return sandActive; },
  };
})(window);
