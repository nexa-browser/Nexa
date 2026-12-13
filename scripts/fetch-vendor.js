// Nexa — récupère les programmes de la voix et du VPN pour macOS ou Linux, dans vendor-mac/ ou vendor-linux/.
// (Windows garde vendor/.) Utilisé par la compilation automatique (.github/workflows/build.yml).
//   node scripts/fetch-vendor.js <mac|linux> <arm64|x64> [chemin/vers/whisper-server]
//   node scripts/fetch-vendor.js win x64   (Windows : binaires déjà dans vendor/, seulement le modèle et la voix)
// Whisper n'a pas de binaire officiel pour ces systèmes : la CI le compile depuis les sources et passe son chemin.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const [osName, arch, whisperBin] = process.argv.slice(2);
if (!['mac', 'linux', 'win'].includes(osName) || !['arm64', 'x64'].includes(arch)) {
  console.error('usage : node scripts/fetch-vendor.js <mac|linux|win> <arm64|x64> [whisper-server]');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const out = path.join(root, `vendor-${osName}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexa-vendor-'));
const goArch = arch === 'arm64' ? 'arm64' : 'amd64';
const goOs = osName === 'mac' ? 'darwin' : 'linux';

const PIPER = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/';
const PIPER_FILE = osName === 'mac' ? (arch === 'arm64' ? 'piper_macos_aarch64.tar.gz' : 'piper_macos_x64.tar.gz') : (arch === 'arm64' ? 'piper_linux_aarch64.tar.gz' : 'piper_linux_x86_64.tar.gz');
const TOR_KEY = osName === 'mac' ? (arch === 'arm64' ? 'macos-aarch64' : 'macos-x86_64') : (arch === 'arm64' ? 'linux-aarch64' : 'linux-x86_64');

// le jeton GitHub ne part que vers GitHub (un autre serveur, comme celui des modèles de Mozilla, refuse la requête : 401)
const headersFor = (url) => ({ 'user-agent': 'nexa-build', ...(process.env.GITHUB_TOKEN && /^https:\/\/(api\.)?github\.com\//.test(url) ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) });
async function get(url, file) {
  const r = await fetch(url, { headers: headersFor(url), redirect: 'follow' });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  if (!file) return r;
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  console.log('  ↓', path.basename(file), Math.round(fs.statSync(file).size / 1024), 'Ko');
  return file;
}
async function latestAsset(repo, re) {
  const rel = await (await get(`https://api.github.com/repos/${repo}/releases/latest`)).json();
  const a = rel.assets.find((x) => re.test(x.name));
  if (!a) throw new Error(`${repo} ${rel.tag_name} : aucun fichier ne correspond à ${re}`);
  return a.browser_download_url;
}
const untar = (file, dir) => { fs.mkdirSync(dir, { recursive: true }); execFileSync('tar', ['-xzf', file, '-C', dir]); };
const exe = (f) => fs.chmodSync(f, 0o755);

(async () => {
  if (osName !== 'win') {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(path.join(out, 'vpn'), { recursive: true });
  }

  // Gros fichiers communs à tous les systèmes (pas forcément dans le dépôt) : pris sur Hugging Face s'ils manquent
  const HF = 'https://huggingface.co/';
  const shared = [
    [path.join(root, 'vendor', 'models', 'ggml-small-q5_1.bin'), HF + 'ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin'],
    [path.join(root, 'vendor', 'piper', 'fr_FR-siwis-medium.onnx'), HF + 'rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx'],
    [path.join(root, 'vendor', 'piper', 'fr_FR-siwis-medium.onnx.json'), HF + 'rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx.json'],
  ];
  for (const [file, url] of shared) if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); await get(url, file); }
  // Traduction hors ligne (Bergamot) : modèle anglais → français de Mozilla, vérifié par empreinte SHA-256
  const BERGAMOT = 'https://storage.googleapis.com/bergamot-models-sandbox/0.3.3/';
  const TR_MODELS = {
    enfr: {
      'model.enfr.intgemm.alphas.bin': '0678019c4d74c8c81d2de17e3e58d3aba5f5eb48f5595d9240c17f69d30461de',
      'lex.50.50.enfr.s2t.bin': '38fb44bad1fd5f1e6bfdcf15cc8baa09d61aad2a4f9c587914e24e7b5c25c32c',
      'vocab.fren.spm': '4c84b95b62c930f0791466d73eb996841eef474c96d0c2f0e6c6d80640f2005a',
    },
  };
  const sha256 = (f) => require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  for (const [pair, files] of Object.entries(TR_MODELS)) {
    for (const [name, hash] of Object.entries(files)) {
      const file = path.join(root, 'vendor', 'translate', 'models', pair, name);
      if (fs.existsSync(file) && sha256(file) === hash) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await get(BERGAMOT + pair + '/' + name, file);
      if (sha256(file) !== hash) { fs.rmSync(file, { force: true }); throw new Error(`${name} : empreinte SHA-256 inattendue`); }
    }
  }
  if (osName === 'win') { console.log('vendor (Windows) prêt'); return; }

  console.log('Piper (voix de Nexa)');
  untar(await get(PIPER + PIPER_FILE, path.join(tmp, PIPER_FILE)), out);       // → piper/
  for (const f of ['fr_FR-siwis-medium.onnx', 'fr_FR-siwis-medium.onnx.json']) fs.copyFileSync(path.join(root, 'vendor', 'piper', f), path.join(out, 'piper', f));
  exe(path.join(out, 'piper', 'piper'));

  console.log('wireproxy et wgcf (VPN)');
  untar(await get(await latestAsset('whyvl/wireproxy', new RegExp(`^wireproxy_${goOs}_${goArch}\\.tar\\.gz$`)), path.join(tmp, 'wireproxy.tgz')), path.join(tmp, 'wp'));
  fs.copyFileSync(path.join(tmp, 'wp', 'wireproxy'), path.join(out, 'vpn', 'wireproxy'));
  exe(path.join(out, 'vpn', 'wireproxy'));
  await get(await latestAsset('ViRb3/wgcf', new RegExp(`^wgcf_[\\d.]+_${goOs}_${goArch}$`)), path.join(out, 'vpn', 'wgcf'));
  exe(path.join(out, 'vpn', 'wgcf'));

  console.log('Tor');
  const list = await (await get('https://dist.torproject.org/torbrowser/')).text();
  const versions = [...list.matchAll(/href="(\d+(?:\.\d+)+)\/"/g)].map((m) => m[1])
    .sort((a, b) => b.split('.').map(Number).reduce((r, n, i) => r || n - (a.split('.').map(Number)[i] || 0), 0));
  let torFile = null;
  for (const v of versions) {
    const name = `tor-expert-bundle-${TOR_KEY}-${v}.tar.gz`;
    try { torFile = await get(`https://dist.torproject.org/torbrowser/${v}/${name}`, path.join(tmp, name)); break; } catch {}
  }
  if (!torFile) throw new Error('paquet Tor introuvable');
  untar(torFile, path.join(tmp, 'tor'));
  fs.cpSync(path.join(tmp, 'tor', 'tor'), path.join(out, 'vpn', 'tor'), { recursive: true });
  for (const f of ['geoip', 'geoip6']) fs.copyFileSync(path.join(tmp, 'tor', 'data', f), path.join(out, 'vpn', 'tor', f));
  exe(path.join(out, 'vpn', 'tor', 'tor'));

  if (whisperBin) {
    console.log('Whisper (reconnaissance vocale)');
    fs.mkdirSync(path.join(out, 'whisper'), { recursive: true });
    fs.copyFileSync(whisperBin, path.join(out, 'whisper', 'whisper-server'));
    exe(path.join(out, 'whisper', 'whisper-server'));
  } else console.log('Whisper non fourni : « Hey Nexa » et la dictée seront indisponibles dans cette version');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`vendor-${osName} prêt`);
})().catch((e) => { console.error(e.message); process.exit(1); });
