// Prépare release/update : les fichiers de l'application, que Nexa installé récupère au lancement
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const out = path.join(root, 'release', 'update');
const tmp = out + '-tmp';
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
for (const entry of pkg.build.files) {
  const rel = entry.replace(/\/\*\*$/, '');
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, path.join(tmp, rel), { recursive: true });
}
// Les bibliothèques (bloqueur, extensions Chrome…) voyagent avec la mise à jour :
// une installation ancienne n'a pas forcément les mêmes dans son app.asar.
const deps = new Set();
const walk = (name) => {
  if (deps.has(name)) return;
  const dir = path.join(root, 'node_modules', name);
  if (!fs.existsSync(path.join(dir, 'package.json'))) return;
  deps.add(name);
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  for (const d of Object.keys({ ...(p.dependencies || {}), ...(p.optionalDependencies || {}) })) walk(d);
};
Object.keys(pkg.dependencies || {}).forEach(walk);
for (const name of deps) {
  fs.cpSync(path.join(root, 'node_modules', name), path.join(tmp, 'node_modules', name), {
    recursive: true,
    filter: (f) => !/[\\/](test|tests|spec|docs|examples?|\.github)([\\/]|$)|\.(md|map)$|\.d\.ts$/i.test(path.relative(root, f)),
  });
}
// Moteur de traduction hors ligne : une installation ancienne ne l'a pas dans resources/
const trDir = path.join(root, 'vendor', 'translate');
if (fs.existsSync(path.join(trDir, 'bergamot-translator-worker.wasm'))) fs.cpSync(trDir, path.join(tmp, 'vendor', 'translate'), { recursive: true });
const electron = require(path.join(root, 'node_modules', 'electron', 'package.json')).version.split('.')[0];
fs.writeFileSync(path.join(tmp, 'update-manifest.json'), JSON.stringify({
  version: pkg.version, electron, setup: path.join(root, 'release', 'Nexa-Setup.exe'), date: new Date().toISOString(),
}, null, 2));
fs.rmSync(out, { recursive: true, force: true });
fs.renameSync(tmp, out);
console.log(`Mise à jour ${pkg.version} prête dans release/update`);
