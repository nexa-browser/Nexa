'use strict';
// Chrome Web Store : installe l'API « webstorePrivate » AVANT les scripts de la page.
// (electron-chrome-web-store la branche de façon asynchrone : si la boutique vérifie avant,
// elle croit ne pas être dans Chrome et grise le bouton « Ajouter ».)
const { contextBridge } = require('electron');
if (location.href.startsWith('https://chromewebstore.google.com')) {
  contextBridge.executeInMainWorld({
    func: () => {
      // identité stable dès le départ (la bibliothèque la change trop tard, en « Mac ») :
      // la boutique voit le même Chrome Windows que dans les en-têtes HTTP
      try {
        const ua = navigator.userAgent.replace(/ Electron\/[\d.]+/, '').replace(/ Nexa\/[\d.]+/, '');
        Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: false, writable: false });
      } catch {}
      const c = window.chrome || (window.chrome = {});
      if (!c.runtime) c.runtime = {};
      if (!c.management) c.management = {};
      if (globalThis.electronWebstore) c.webstorePrivate = globalThis.electronWebstore;
      if (globalThis.electronRuntime) Object.assign(c.runtime, globalThis.electronRuntime);
      if (globalThis.electronManagement) Object.assign(c.management, globalThis.electronManagement);
      // Libellés : « Ajouter à Nexa », et plus de bandeau « Passez à Chrome / Installer Chrome »
      const fix = () => {
        for (const b of document.querySelectorAll('button')) {
          const t = b.textContent || '';
          if (/^\s*(Installer|Install|Télécharger|Download)\s+(Google\s+)?(Chrome|Nexa)\s*$/i.test(t)) {
            let box = b;
            for (let i = 0; i < 4 && box.parentElement && box.parentElement.textContent.length < 220; i++) box = box.parentElement;
            box.style.display = 'none';
            continue;
          }
          if (/Chrome|Google\s+Nexa/.test(t)) {
            const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
            for (let n; (n = w.nextNode());) if (/Chrome|Google\s+Nexa/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/Google\s+(Chrome|Nexa)/g, 'Nexa').replace(/Chrome/g, 'Nexa');
          }
        }
      };
      let queued = false;
      new MutationObserver(() => { if (!queued) { queued = true; setTimeout(() => { queued = false; fix(); }, 30); } })
        .observe(document, { childList: true, subtree: true, characterData: true });
    },
  });
}
