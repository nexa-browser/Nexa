'use strict';
// Nexa — VPN du navigateur (seul le trafic de Nexa passe dedans, pas tout le PC).
//  • Cloudflare WARP : gratuit, illimité ; compte anonyme créé par wgcf, tunnel WireGuard par wireproxy.
//  • Proton VPN gratuit : fichier WireGuard (.conf) importé par l'utilisateur, même tunnel.
//  • Tor : anonymat fort, plus lent.
// Chaque tunnel expose un proxy SOCKS5 local ; les sessions de Nexa passent par lui.
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const net = require('net');
const plat = require('./platform');

let info = {};
try { info = global.nexaBoot?.info || JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8')); } catch {}
const first = (list) => list.find((p) => p && fs.existsSync(p)) || null;
const binDir = () => first([process.resourcesPath && path.join(process.resourcesPath, 'vpn'), info.vendorDir && path.join(info.vendorDir, 'vpn'), path.join(__dirname, plat.VENDOR, 'vpn')]);

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const portOpen = (port) => new Promise((res) => { const c = net.connect(port, '127.0.0.1'); c.once('connect', () => { c.destroy(); res(true); }); c.once('error', () => res(false)); });
const run = (exe, args, cwd) => new Promise((res, rej) => execFile(exe, args, { cwd, windowsHide: true, timeout: 60000 }, (e, out, err) => (e ? rej(new Error(String(err || out || e.message).trim().slice(-300))) : res(String(out)))));

function create({ dataDir, sessions, onState }) {
  const dir = path.join(dataDir, 'vpn');
  fs.mkdirSync(dir, { recursive: true });
  let proc = null, mode = 'off', port = 0, status = 'off', detail = '', loc = '', ip = '', gen = 0;
  const emit = () => onState?.({ mode, status, detail, loc, ip });
  const set = (s, d = '') => { status = s; detail = d; emit(); };

  const available = () => {
    const b = binDir();
    return { warp: !!(b && fs.existsSync(path.join(b, plat.bin('wgcf'))) && fs.existsSync(path.join(b, plat.bin('wireproxy')))), proton: !!(b && fs.existsSync(path.join(b, plat.bin('wireproxy')))), tor: !!(b && fs.existsSync(path.join(b, 'tor', plat.bin('tor')))) };
  };
  const protonDir = path.join(dir, 'proton');
  function protonList() {
    try { return fs.readdirSync(protonDir).filter((f) => /\.conf$/i.test(f)).map((f) => ({ id: f, name: prettyProton(f) })); } catch { return []; }
  }
  function prettyProton(f) {
    const m = /([A-Z]{2})[-_#]?(FREE)?[-_#]?(\d+)?/i.exec(f.replace(/^wg[-_]?/i, ''));
    const flagNames = { NL: 'Pays-Bas', JP: 'Japon', US: 'États-Unis', PL: 'Pologne', RO: 'Roumanie', NO: 'Norvège', SG: 'Singapour', MX: 'Mexique', CA: 'Canada', CH: 'Suisse', FR: 'France', DE: 'Allemagne' };
    if (m && flagNames[m[1].toUpperCase()]) return `${flagNames[m[1].toUpperCase()]}${m[3] ? ' #' + m[3] : ''}`;
    return f.replace(/\.conf$/i, '');
  }
  function importProton(file) {
    const txt = fs.readFileSync(file, 'utf8');
    if (!/\[Interface\][\s\S]*PrivateKey[\s\S]*\[Peer\][\s\S]*Endpoint/i.test(txt)) throw new Error("Ce fichier n'est pas une configuration WireGuard.");
    fs.mkdirSync(protonDir, { recursive: true });
    const name = path.basename(file).replace(/[^\w.#-]+/g, '_');
    fs.writeFileSync(path.join(protonDir, name), txt);
    return name;
  }

  async function warpProfile() {
    const b = binDir();
    const prof = path.join(dir, 'wgcf-profile.conf');
    if (fs.existsSync(prof)) return prof;
    set('connecting', 'Création du compte WARP anonyme…');
    const wgcf = path.join(b, plat.bin('wgcf'));
    if (!fs.existsSync(path.join(dir, 'wgcf-account.toml'))) await run(wgcf, ['register', '--accept-tos'], dir);
    await run(wgcf, ['generate'], dir);
    if (!fs.existsSync(prof)) throw new Error('profil WARP introuvable');
    return prof;
  }

  function stopProc() {
    if (proc) plat.killTree(proc);
    proc = null;
  }
  async function applyProxy(on) {
    for (const s of sessions()) {
      if (!s) continue;
      if (on) await s.setProxy({ proxyRules: `socks5://127.0.0.1:${port}`, proxyBypassRules: '<local>' });
      else await s.setProxy({ mode: 'direct' });
      await s.closeAllConnections?.();
    }
  }
  async function check(g) {
    try {
      const s = sessions()[0];
      const r = await s.fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(15000), cache: 'no-store' });
      const t = await r.text();
      if (g !== gen) return;
      ip = (/^ip=(.*)$/m.exec(t) || [])[1] || '';
      loc = (/^loc=(.*)$/m.exec(t) || [])[1] || '';
      if (loc === 'T1') loc = 'réseau Tor';
      set('on', mode === 'warp' && /warp=(on|plus)/.test(t) ? 'WARP actif' : '');
    } catch (e) {
      if (g !== gen) return;
      set('on', "Connecté (vérification impossible)");
    }
  }

  async function start(newMode, opt = {}) {
    const g = ++gen;
    stopProc();
    await applyProxy(false);
    mode = newMode; ip = ''; loc = '';
    if (newMode === 'off') { set('off'); return; }
    const b = binDir();
    if (!b) { set('error', 'Composants VPN introuvables'); return; }
    try {
      port = await freePort();
      set('connecting', newMode === 'tor' ? 'Connexion au réseau Tor…' : 'Connexion…');
      if (newMode === 'tor') {
        const tdir = path.join(dir, 'tor'); fs.mkdirSync(tdir, { recursive: true });
        const tb = path.join(b, 'tor');
        const torrc = path.join(tdir, 'torrc');
        const q = (p) => `"${p.replace(/\\/g, '/')}"`;   // torrc : barres obliques, entre guillemets (espaces possibles)
        fs.writeFileSync(torrc, [`SocksPort 127.0.0.1:${port}`, `DataDirectory ${q(path.join(tdir, 'data'))}`, `GeoIPFile ${q(path.join(tb, 'geoip'))}`, `GeoIPv6File ${q(path.join(tb, 'geoip6'))}`, 'ClientOnly 1', 'AvoidDiskWrites 1', 'Log notice stdout'].join('\n'));
        const p = spawn(path.join(tb, plat.bin('tor')), ['-f', torrc], { cwd: tb, windowsHide: true, env: plat.libEnv(tb) });
        proc = p;
        await new Promise((res, rej) => {
          const to = setTimeout(() => rej(new Error('Tor ne répond pas (réseau bloqué ?)')), 120000);
          p.stdout.setEncoding('utf8');
          p.stdout.on('data', (d) => {
            const m = /Bootstrapped (\d+)%/.exec(d);
            if (m && g === gen) set('connecting', `Connexion au réseau Tor… ${m[1]} %`);
            if (/Bootstrapped 100%/.test(d)) { clearTimeout(to); res(); }
          });
          p.on('exit', () => { clearTimeout(to); rej(new Error("Tor s'est arrêté")); });
        });
      } else {
        const conf = newMode === 'warp' ? await warpProfile() : path.join(protonDir, opt.config || protonList()[0]?.id || '');
        if (!fs.existsSync(conf)) throw new Error('Importe d\'abord un fichier WireGuard de Proton VPN');
        const wp = path.join(dir, 'wireproxy.conf');
        fs.writeFileSync(wp, `WGConfig = ${conf}\n\n[Socks5]\nBindAddress = 127.0.0.1:${port}\n`);
        const p = spawn(path.join(b, plat.bin('wireproxy')), ['-c', wp], { cwd: dir, windowsHide: true });
        proc = p;
        let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
        const t0 = Date.now();
        while (!(await portOpen(port))) {
          if (proc !== p || p.exitCode !== null) throw new Error('Le tunnel ne démarre pas : ' + err.split('\n').filter(Boolean).pop());
          if (Date.now() - t0 > 20000) throw new Error('Le tunnel ne répond pas');
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      if (g !== gen) return;
      const p = proc;
      p.on('exit', () => { if (proc === p && g === gen) { proc = null; applyProxy(false); set('error', 'Le VPN s\'est coupé'); } });
      await applyProxy(true);
      set('connecting', 'Vérification…');
      await check(g);
    } catch (e) {
      if (g !== gen) return;
      stopProc(); await applyProxy(false).catch(() => {});
      set('error', e.message);
    }
  }

  return {
    start, stop: () => start('off'), state: () => ({ mode, status, detail, loc, ip }), available, protonList, importProton, port: () => (status === 'on' ? port : 0),
    shutdown: () => { gen++; stopProc(); },
  };
}

module.exports = { create };
