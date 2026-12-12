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
