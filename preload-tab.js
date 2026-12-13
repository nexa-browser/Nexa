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
