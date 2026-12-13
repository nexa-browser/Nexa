'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// API Nexa : uniquement pour les pages internes (nexa://), jamais pour les sites web.
if (location.protocol === 'nexa:') {
  contextBridge.exposeInMainWorld('nexa', {
    call: (cmd, arg) => ipcRenderer.invoke('nexa', cmd, arg),
  });
}

// Sites web : window.chrome comme dans Chrome, Brave, Edge ou Opera (chrome.app, csi, loadTimes).
// Electron le laisse vide, ce qui signale un « navigateur intégré » (Google refuse alors la connexion).
if (/^https?:$/.test(location.protocol)) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const c = window.chrome;
        if (!c || c.loadTimes) return;
        const native = new WeakMap();
        const realToString = Function.prototype.toString;
        const toString = new Proxy(realToString, {
          apply(target, self, args) { return native.has(self) ? native.get(self) : Reflect.apply(target, self, args); },
        });
        native.set(toString, 'function toString() { [native code] }');
        Object.defineProperty(Function.prototype, 'toString', { value: toString, writable: true, configurable: true, enumerable: false });
        const fn = (name, f) => {
          native.set(f, `function ${name}() { [native code] }`);
          Object.defineProperty(f, 'name', { value: name, configurable: true });
          return f;
        };
        const nav = () => performance.getEntriesByType('navigation')[0] || {};
        const origin = () => performance.timeOrigin / 1000;
        const proto = () => nav().nextHopProtocol || 'http/1.1';
        c.loadTimes = fn('loadTimes', function () {
          const n = nav(); const o = origin(); const p = proto();
          const paint = performance.getEntriesByType('paint')[0];
          const h2 = p === 'h2' || p === 'h3';
          return {
            requestTime: o + (n.requestStart || 0) / 1000, startLoadTime: o, commitLoadTime: o + (n.responseStart || 0) / 1000,
            finishDocumentLoadTime: o + (n.domContentLoadedEventEnd || 0) / 1000, finishLoadTime: o + (n.loadEventEnd || 0) / 1000,
            firstPaintTime: paint ? o + paint.startTime / 1000 : 0, firstPaintAfterLoadTime: 0, navigationType: 'Other',
            wasFetchedViaSpdy: h2, wasNpnNegotiated: h2, npnNegotiatedProtocol: h2 ? p : 'unknown',
            wasAlternateProtocolAvailable: false, connectionInfo: p,
          };
        });
        c.csi = fn('csi', function () {
          const n = nav();
          return { startE: Math.round(performance.timeOrigin), onloadT: Math.round(performance.timeOrigin + (n.domContentLoadedEventEnd || 0)), pageT: performance.now(), tran: 15 };
        });
        c.app = {
          isInstalled: false,
          InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
          RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
          getDetails: fn('getDetails', function () { return null; }),
          getIsInstalled: fn('getIsInstalled', function () { return false; }),
          installState: fn('installState', function (cb) { if (typeof cb === 'function') setTimeout(() => cb('not_installed'), 0); }),
          runningState: fn('runningState', function () { return 'cannot_run'; }),
        };
        // Cadres créés par la page (iframes de même origine) : mêmes propriétés
        const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
        if (desc?.get) {
          const get = fn('get contentWindow', function () {
            const w = desc.get.call(this);
            try {
              if (w && !(w.chrome && w.chrome.loadTimes)) {
                const ch = w.chrome || new w.Object();
                ch.loadTimes = c.loadTimes; ch.csi = c.csi; ch.app = c.app;
                if (!w.chrome) Object.defineProperty(w, 'chrome', { value: ch, writable: true, enumerable: true, configurable: false });
              }
            } catch {}
            return w;
          });
          native.set(get, 'function get contentWindow() { [native code] }');
          Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { ...desc, get });
        }
      },
    });
  } catch {}
}

// Clés d'accès (passkeys) : Electron ouvre la fenêtre « Clé d'accès Windows » à chaque demande
// « discrète » d'un site (Chrome, lui, ne montre rien tant qu'on ne choisit pas la clé).
// → demandes discrètes ignorées, et la fenêtre ne s'ouvre que si tu as cliqué juste avant.
if (/^https?:$/.test(location.protocol)) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const CC = window.CredentialsContainer;
        if (!CC || CC.prototype.__nexaPk) return;
        const realGet = CC.prototype.get;
        const realCreate = CC.prototype.create;
        const pretend = (f, name) => {
          const s = `function ${name}() { [native code] }`;
          try { Object.defineProperty(f, 'toString', { value: () => s, configurable: true, writable: true }); } catch {}
          return f;
        };
        const waitAbort = (signal) => new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason || new DOMException('The operation was aborted.', 'AbortError')));
        });
        const denied = () => Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError'));
        const active = () => !!navigator.userActivation?.isActive;
        Object.defineProperty(CC.prototype, '__nexaPk', { value: true });
        CC.prototype.get = pretend(function get(options) {
          if (options && options.publicKey) {
            if (options.mediation === 'conditional') return waitAbort(options.signal);
            if (!active()) return denied();
          }
          return realGet.call(this, options);
        }, 'get');
        CC.prototype.create = pretend(function create(options) {
          if (options && options.publicKey && !active()) return denied();
          return realCreate.call(this, options);
        }, 'create');
        const PKC = window.PublicKeyCredential;
        if (PKC?.isConditionalMediationAvailable) {
          PKC.isConditionalMediationAvailable = pretend(function isConditionalMediationAvailable() { return Promise.resolve(false); }, 'isConditionalMediationAvailable');
        }
      },
    });
  } catch {}
}

// Anti-empreinte : léger bruit, toujours le même pour un site pendant une session de Nexa (graine donnée par
// Nexa, différente à chaque démarrage et pour chaque site). Seules les LECTURES sont touchées (toDataURL,
// getImageData, readPixels, getChannelData…) : l'affichage, le son et les jeux ne changent pas.
//  • Canvas 2D / OffscreenCanvas : quelques pixels (non transparents) changent de ±1 sur un canal ;
//  • WebGL : idem sur les pixels relus ;
//  • Web Audio : bruit de l'ordre de 1e-7 (inaudible) sur les échantillons et spectres relus.
// Les lectures minuscules (< 64 pixels : pipettes, détection de clic) ne sont pas modifiées.
if (/^https?:$/.test(location.protocol)) {
  let seed = 0;
  try { seed = ipcRenderer.sendSync('nexa-fp', location.hostname) || 0; } catch {}
  if (seed) {
    try {
      contextBridge.executeInMainWorld({
        args: [seed],
        func: (seed) => {
          const realToString = Function.prototype.toString;
          const native = new WeakMap();
          const toString = new Proxy(realToString, {
            apply(target, self, args) { return native.has(self) ? native.get(self) : Reflect.apply(target, self, args); },
          });
          native.set(toString, 'function toString() { [native code] }');
          Object.defineProperty(Function.prototype, 'toString', { value: toString, writable: true, configurable: true, enumerable: false });
          // générateur pseudo-aléatoire déterministe (mulberry32)
          const prng = (s) => () => {
            s = (s + 0x6D2B79F5) | 0;
            let t = Math.imul(s ^ (s >>> 15), 1 | s);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
          const mix = (a, b) => (Math.imul(a ^ b, 0x9E3779B1) ^ (b >>> 7)) >>> 0;
          const noisePixels = (data, w, h) => {
            const n = w * h;
            if (!data || n < 64) return;
            const r = prng(mix(seed, w * 65537 + h));
            const count = Math.min(48, Math.max(6, n >> 12));
            // seulement des pixels visibles (non transparents) : sinon le bruit pourrait ne rien changer
            for (let k = 0, tries = 0; k < count && tries < 4000; tries++) {
              const i = Math.floor(r() * n) * 4;
              if (data[i + 3] === 0) continue;
              const c = Math.floor(r() * 3);
              data[i + c] = data[i + c] > 0 ? data[i + c] - 1 : 1;
              k++;
            }
          };
          const noiseFloat = (arr, salt, amp) => {
            if (!arr || arr.length < 64) return;
            const r = prng(mix(seed, salt));
            const step = Math.max(1, Math.floor(arr.length / 400));
            for (let i = Math.floor(r() * step); i < arr.length; i += step) arr[i] += (r() - 0.5) * amp;
          };
          const realms = new WeakSet();
          function patchRealm(w) {
            if (!w || realms.has(w)) return;
            realms.add(w);
            const wrap = (proto, name, make) => {
              const d = proto && Object.getOwnPropertyDescriptor(proto, name);
              if (!d || typeof d.value !== 'function') return;
              const orig = d.value;
              const p = new w.Proxy(orig, { apply: make(orig) });
              native.set(p, `function ${name}() { [native code] }`);
              Object.defineProperty(proto, name, { ...d, value: p });
            };
            const C2D = w.CanvasRenderingContext2D?.prototype;
            const O2D = w.OffscreenCanvasRenderingContext2D?.prototype;
            const getImageData = C2D && C2D.getImageData;
            const getImageDataO = O2D && O2D.getImageData;
            const getContext = w.HTMLCanvasElement?.prototype.getContext;
            const createEl = w.Document?.prototype.createElement;
            // copie bruitée d'un canevas (2D ou WebGL) ; null si impossible (canevas « teinté »…)
            const noisyCopy = (src, make) => {
              const W = src.width, H = src.height;
              if (!W || !H || W * H < 64 || W * H > 16e6) return null;
              try {
                const cp = make(W, H);
                const cx = cp.getContext('2d');
                cx.drawImage(src, 0, 0);
                const img = (cx instanceof w.CanvasRenderingContext2D ? getImageData : getImageDataO).call(cx, 0, 0, W, H);
                noisePixels(img.data, W, H);
                cx.putImageData(img, 0, 0);
                return cp;
              } catch { return null; }
            };
            const makeCanvas = (W, H) => { const c = createEl.call(w.document, 'canvas'); c.width = W; c.height = H; return c; };
            if (w.HTMLCanvasElement && getContext && createEl) {
              wrap(w.HTMLCanvasElement.prototype, 'toDataURL', (orig) => (t, self, args) => {
                const cp = noisyCopy(self, makeCanvas);
                return Reflect.apply(orig, cp || self, args);
              });
              wrap(w.HTMLCanvasElement.prototype, 'toBlob', (orig) => (t, self, args) => {
                const cp = noisyCopy(self, makeCanvas);
                return Reflect.apply(orig, cp || self, args);
              });
            }
            if (w.OffscreenCanvas && O2D) {
              wrap(w.OffscreenCanvas.prototype, 'convertToBlob', (orig) => (t, self, args) => {
                const cp = noisyCopy(self, (W, H) => new w.OffscreenCanvas(W, H));
                return Reflect.apply(orig, cp || self, args);
              });
            }
            for (const P of [C2D, O2D]) {
              wrap(P, 'getImageData', (orig) => (t, self, args) => {
                const img = Reflect.apply(orig, self, args);
                try { noisePixels(img.data, img.width, img.height); } catch {}
                return img;
              });
            }
            for (const G of [w.WebGLRenderingContext, w.WebGL2RenderingContext]) {
              wrap(G?.prototype, 'readPixels', (orig) => (t, self, args) => {
                const res = Reflect.apply(orig, self, args);
                const px = args[6];
                if (px && px.BYTES_PER_ELEMENT === 1 && args[2] * args[3] >= 64 && args[4] === self.RGBA) noisePixels(px, args[2], args[3]);
                return res;
              });
            }
            // audio : bruit appliqué une seule fois par tampon et par canal
            const done = new WeakMap();
            wrap(w.AudioBuffer?.prototype, 'getChannelData', (orig) => (t, self, args) => {
              const data = Reflect.apply(orig, self, args);
              let set = done.get(self);
              if (!set) { set = new Set(); done.set(self, set); }
              const ch = args[0] | 0;
              if (!set.has(ch)) { set.add(ch); noiseFloat(data, self.length * 31 + ch, 2e-7); }
              return data;
            });
            wrap(w.AudioBuffer?.prototype, 'copyFromChannel', (orig) => (t, self, args) => {
              const res = Reflect.apply(orig, self, args);
              noiseFloat(args[0], self.length * 31 + (args[1] | 0), 2e-7);
              return res;
            });
            wrap(w.AnalyserNode?.prototype, 'getFloatFrequencyData', (orig) => (t, self, args) => {
              const res = Reflect.apply(orig, self, args);
              noiseFloat(args[0], self.fftSize, 1e-4);
              return res;
            });
          }
          patchRealm(window);
          // iframes de même origine créées par la page : même protection (sinon on y trouverait des fonctions « propres »)
          for (const [proto, prop] of [[HTMLIFrameElement.prototype, 'contentWindow'], [HTMLIFrameElement.prototype, 'contentDocument']]) {
            const desc = Object.getOwnPropertyDescriptor(proto, prop);
            if (!desc?.get) continue;
            const prevGet = desc.get;
            const get = new Proxy(prevGet, {
              apply(target, self, args) {
                const v = Reflect.apply(target, self, args);
                try { const w = prop === 'contentWindow' ? v : v?.defaultView; if (w && w.HTMLCanvasElement) patchRealm(w); } catch {}
                return v;
              },
            });
            native.set(get, `function get ${prop}() { [native code] }`);
            Object.defineProperty(proto, prop, { ...desc, get });
          }
        },
      });
    } catch {}
  }
}

// Traduction de la sélection : bulle flottante de Nexa (sombre, arrondie), dans une racine fantôme fermée.
// Elle n'apparaît que pour un texte en langue étrangère (ou sur demande : clic droit › Traduire, « Hey Nexa,
// traduis ma sélection »). Avec un moteur en ligne, rien ne part tant qu'on n'a pas cliqué « Traduire ».
if (/^https?:$/.test(location.protocol) && window === window.top) {
  let host = null, root = null, cur = null, audio = null, upT = 0, scrollY0 = 0, lastErr = '';
  const ICON = {
    tr: '<svg viewBox="0 0 24 24"><path d="M4 5h9M8.5 3v2c0 4-2.4 7.4-5 9M6 9c1 2.6 3.2 4.6 6 5.6M13 21l4-10 4 10M14.4 18h5.2"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M5 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  };
  const CSS = `:host{all:initial}
.b{position:fixed;z-index:2147483647;font:13.5px/1.5 "Inter","Segoe UI",system-ui,sans-serif;color:#ececec;background:#1b1b1d;border:1px solid rgba(255,255,255,.09);border-radius:16px;box-shadow:0 18px 48px -12px rgba(0,0,0,.6),0 2px 8px rgba(0,0,0,.3);opacity:0;transform:translateY(4px) scale(.98);transition:opacity .14s ease,transform .18s cubic-bezier(.2,.9,.3,1.2);-webkit-font-smoothing:antialiased;box-sizing:border-box}
.b.in{opacity:1;transform:none}
.pill{display:flex;align-items:center;gap:6px;padding:6px 11px 6px 9px;border-radius:999px;cursor:pointer;font-weight:550;font-size:12.5px;color:#f2f2f2;user-select:none}
.pill:hover{background:#26262a}
svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.card{width:340px;max-width:calc(100vw - 24px);padding:12px 12px 10px}
.hd{display:flex;align-items:center;gap:8px;color:#9a9aa0;font-size:11.5px;font-weight:550;letter-spacing:.02em;margin:0 0 6px 2px}
.hd span{flex:1}
.x{border:0;background:none;color:#8a8a90;width:24px;height:24px;border-radius:8px;display:grid;place-items:center;cursor:pointer;padding:0}
.x:hover{background:#2a2a2e;color:#eee}
.out{max-height:220px;overflow:auto;padding:2px 2px 4px;white-space:pre-wrap;word-wrap:break-word;font-size:14px;color:#f4f4f5;user-select:text}
.out.wait{color:#8a8a90}
.dots::after{content:"";animation:d 1.2s steps(4) infinite}
@keyframes d{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}
.ft{display:flex;gap:6px;margin-top:8px}
.btn{display:flex;align-items:center;gap:6px;border:1px solid rgba(255,255,255,.08);background:#242428;color:#e6e6e8;font:inherit;font-size:12.5px;font-weight:550;padding:6px 11px;border-radius:999px;cursor:pointer}
.btn:hover{background:#2e2e33}
.btn.ok{color:#bfe8c6}
.btn[disabled]{opacity:.45;cursor:default}
.err{color:#e8b9b0}
.src{margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,.06);color:#7d7d84;font-size:12px;max-height:3.1em;overflow:hidden}
@media (prefers-reduced-motion:reduce){.b{transition:none}}`;

  function close() {
    try { audio?.stop?.(); } catch {}
    audio = null;
    if (host) { host.remove(); host = null; root = null; cur = null; }
  }
  function mount() {
    if (host) return;
    host = document.createElement('nexa-translate');
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${CSS}</style>`;
    document.documentElement.appendChild(host);
  }
  function place(el, rect) {
    const w = el.offsetWidth, h = el.offsetHeight, m = 10;
    let x = Math.min(Math.max(m, rect.left + rect.width / 2 - w / 2), innerWidth - w - m);
    let y = rect.bottom + 8;
    if (y + h > innerHeight - m) y = Math.max(m, rect.top - h - 8);
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
  function selRect() {
    const s = getSelection();
    if (!s || !s.rangeCount) return null;
    const r = s.getRangeAt(0).getBoundingClientRect();
    return r.width || r.height ? r : null;
  }
  function pill(text, rect) {
    close(); mount();
    const el = document.createElement('div');
    el.className = 'b pill'; el.innerHTML = ICON.tr + '<span>Traduire</span>';
    el.title = 'Traduire en français';
    el.onmousedown = (e) => e.preventDefault();   // garde la sélection
    el.onclick = () => request(text, rect, true);
    root.appendChild(el); place(el, rect);
    requestAnimationFrame(() => el.classList.add('in'));
    cur = { el, text, rect, pill: true };
  }
  function card(text, rect, st) {
    if (!cur || cur.pill || cur.text !== text) {
      close(); mount();
      const el = document.createElement('div');
      el.className = 'b card';
      el.innerHTML = `<div class="hd"><span></span><button class="x" title="Fermer (Échap)">${ICON.x}</button></div><div class="out"></div><div class="ft"><button class="btn copy">${ICON.copy}<span>Copier</span></button><button class="btn say">${ICON.play}<span>Écouter</span></button></div><div class="src"></div>`;
      el.querySelector('.x').onclick = close;
      el.onmousedown = (e) => e.stopPropagation();
      root.appendChild(el);
      cur = { el, text, rect };
      el.querySelector('.copy').onclick = (e) => {
        if (!cur?.out) return;
        ipcRenderer.send('nexa-tr-copy', cur.out);
        const b = e.currentTarget; b.classList.add('ok'); b.querySelector('span').textContent = 'Copié';
        setTimeout(() => { b.classList.remove('ok'); b.querySelector('span').textContent = 'Copier'; }, 1400);
      };
      el.querySelector('.say').onclick = (e) => speak(e.currentTarget);
      requestAnimationFrame(() => el.classList.add('in'));
    }
    const el = cur.el;
    el.querySelector('.hd span').textContent = st.head || 'Traduction';
    const out = el.querySelector('.out');
    out.className = 'out' + (st.wait ? ' wait' : '') + (st.error ? ' err' : '');
    if (st.wait) out.innerHTML = 'Traduction<span class="dots"></span>';
    else out.textContent = st.error || st.out || '';
    cur.out = st.error ? '' : st.out;
    el.querySelector('.copy').disabled = el.querySelector('.say').disabled = !cur.out;
    el.querySelector('.src').textContent = st.error ? '' : text.length > 160 ? text.slice(0, 160) + '…' : text;
    el.querySelector('.src').hidden = !!st.error || st.wait;
    place(el, rect);
  }
  async function request(text, rect, explicit) {
    card(text, rect, { wait: true });
    let r = null;
    try { r = await ipcRenderer.invoke('nexa-tr-sel', { text, explicit: true }); } catch {}
    if (!cur || cur.text !== text) return;
    if (!r || r.error) card(text, rect, { head: 'Traduction', error: r?.error || 'La traduction a échoué.' });
    else card(text, rect, { head: r.head, out: r.out });
  }
  async function speak(btn) {
    if (audio) { try { audio.stop(); } catch {} audio = null; return; }
    const lab = btn.querySelector('span');
    btn.disabled = true; lab.textContent = 'Voix…';
    let r = null;
    try { r = await ipcRenderer.invoke('nexa-tr-speak', cur?.out || ''); } catch {}
    btn.disabled = false;
    if (!r?.pcm || !cur) { lastErr = 'voix indisponible'; lab.textContent = 'Écouter'; return; }
    try {
      const ctx = new AudioContext();
      const u8 = new Uint8Array(r.pcm);   // copie alignée (le tampon reçu peut commencer à une adresse impaire)
      const i16 = new Int16Array(u8.buffer, 0, u8.byteLength >> 1);
      const buf = ctx.createBuffer(1, i16.length, r.rate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < i16.length; i++) ch[i] = i16[i] / 32768;
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
      const end = () => { btn.innerHTML = ICON.play + '<span>Écouter</span>'; audio = null; ctx.close().catch(() => {}); };
      src.onended = end;
      src.start();
      audio = { stop: () => { try { src.stop(); } catch {} end(); } };
      btn.innerHTML = ICON.stop + '<span>Arrêter</span>';
    } catch (e) { lastErr = String(e?.message || e); lab.textContent = 'Écouter'; }
  }

  // sélection à la souris (ou au clavier) : petite pastille « Traduire » si le texte semble étranger
  const editable = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)); };
  async function onSelect() {
    const s = getSelection();
    const text = (s?.toString() || '').trim();
    if (!text || text.length < 2 || text.length > 4000 || editable(s.anchorNode) || editable(document.activeElement)) return;
    if (cur && cur.text === text) return;
    const rect = selRect(); if (!rect) return;
    let r = null;
    try { r = await ipcRenderer.invoke('nexa-tr-sel', { text, explicit: false }); } catch {}
    if (!r || !r.show || (getSelection()?.toString() || '').trim() !== text) return;
    scrollY0 = scrollY;
    if (r.show === 'pill') pill(text, rect);
    else card(text, rect, { head: r.head, out: r.out });
  }
  document.addEventListener('mouseup', (e) => {
    if (host && e.composedPath().includes(host)) return;
    clearTimeout(upT); upT = setTimeout(onSelect, 260);
  }, true);
  document.addEventListener('keyup', (e) => { if (e.shiftKey && /^Arrow|^(Home|End)$/.test(e.key)) { clearTimeout(upT); upT = setTimeout(onSelect, 500); } }, true);
  document.addEventListener('mousedown', (e) => { if (host && !e.composedPath().includes(host)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && host) close(); }, true);
  addEventListener('scroll', () => { if (cur?.pill && Math.abs(scrollY - scrollY0) > 40) close(); }, { passive: true, capture: true });
  // demandé par Nexa : clic droit › Traduire, ou « traduis ma sélection »
  ipcRenderer.on('nexa-tr', (_e, m) => {
    if (m?.type === 'probe') {
      // état de la bulle (tests et accessibilité) : rien d'autre que ce qu'elle affiche
      const rects = {};
      const box = (k, el) => { if (el) { const r = el.getBoundingClientRect(); rects[k] = { x: r.left, y: r.top, w: r.width, h: r.height }; } };
      if (cur) { box(cur.pill ? 'pill' : 'card', cur.el); if (!cur.pill) { box('copy', cur.el.querySelector('.copy')); box('say', cur.el.querySelector('.say')); box('close', cur.el.querySelector('.x')); } }
      ipcRenderer.send('nexa-tr-probe', { shown: !!cur, pill: !!cur?.pill, head: cur?.el?.querySelector?.('.hd span')?.textContent || '', out: cur?.el?.querySelector?.('.out')?.textContent || '', rects, playing: !!audio, err: lastErr });
      return;
    }
    if (m?.type !== 'selection') return;
    const text = (m.text || getSelection()?.toString() || '').trim();
    if (!text) return;
    const rect = selRect() || { left: innerWidth / 2 - 1, width: 2, top: 80, bottom: 80 };
    request(text, rect, true);
  });
}
