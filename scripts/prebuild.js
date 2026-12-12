// Écrit build-info.json (emballé dans l'application) : où trouver les mises à jour et les modèles
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
fs.writeFileSync(path.join(root, 'build-info.json'), JSON.stringify({
  updateDir: path.join(root, 'release', 'update'),
  vendorDir: path.join(root, process.platform === 'win32' ? 'vendor' : process.platform === 'darwin' ? 'vendor-mac' : 'vendor-linux'),
  modelsDir: path.join(root, 'vendor', 'models'),
  projectDir: root,
  builtAt: new Date().toISOString(),
}, null, 2));
console.log('build-info.json écrit');
