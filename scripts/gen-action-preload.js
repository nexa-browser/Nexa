// Génère preload-actions.js : le bouton d'extensions (<browser-action-list>) pour la barre d'outils.
// Les preloads « sandbox » ne peuvent pas charger node_modules : on recopie le module dans une enveloppe.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(require.resolve('electron-chrome-extensions/browser-action', { paths: [root] }), 'utf8');
fs.writeFileSync(path.join(root, 'preload-actions.js'), `'use strict';
// Fichier généré par scripts/gen-action-preload.js — ne pas modifier.
if (location.protocol === 'file:' && /\\/ui\\/index\\.html$/.test(location.pathname)) {
  const mod = (function () { const module = { exports: {} }; const exports = module.exports;
${src}
  return module.exports; })();
  mod.injectBrowserAction();
}
`);
console.log('preload-actions.js généré');
