'use strict';
// Nexa — VPN du navigateur (seul le trafic de Nexa passe dedans, pas tout le PC).
//  • Cloudflare WARP : gratuit, illimité ; compte anonyme créé par wgcf, tunnel WireGuard par wireproxy.
//  • Proton VPN gratuit : fichier WireGuard (.conf) importé par l'utilisateur, même tunnel.
//  • Tor : anonymat fort, plus lent.
// Chaque tunnel expose un proxy SOCKS5 local ; les sessions de Nexa passent par lui.
// Règles par site (split tunneling) : un domaine peut toujours passer par WARP ou Tor, ou toujours en direct.
// Le routage est alors un script PAC : domaine → tunnel ; un tunnel pas encore prêt = page bloquée (jamais de fuite).
// Un seul processus par type de tunnel, partagé entre le VPN général et les règles.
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
const FAKE = !!process.env.NEXA_VPN_FAKE;
const run = (exe, args, cwd) => new Promise((res, rej) => execFile(exe, args, { cwd, windowsHide: true, timeout: 60000 }, (e, out, err) => (e ? rej(new Error(String(err || out || e.message).trim().slice(-300))) : res(String(out)))));

function create({ dataDir, sessions, onState, onTunnel, rules: initialRules = {}, config: getConfig = () => null }) {
  const dir = path.join(dataDir, 'vpn');
  fs.mkdirSync(dir, { recursive: true });
  let mode = 'off', status = 'off', detail = '', loc = '', ip = '', gen = 0;
  let rules = { ...initialRules };
  // tunnels[kind] = { proc, port, status: 'connecting'|'on'|'error', detail, ready: Promise, config }
  const tunnels = {};
  const emit = () => onState?.({ mode, status, detail, loc, ip });
  const set = (s, d = '') => { status = s; detail = d; emit(); };

  const available = () => {
    const b = binDir();
    if (FAKE) return { warp: true, proton: false, tor: true };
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

  async function warpProfile(note) {
    const b = binDir();
    const prof = path.join(dir, 'wgcf-profile.conf');
    if (fs.existsSync(prof)) return prof;
    note('Création du compte WARP anonyme…');
    const wgcf = path.join(b, plat.bin('wgcf'));
    if (!fs.existsSync(path.join(dir, 'wgcf-account.toml'))) await run(wgcf, ['register', '--accept-tos'], dir);
    await run(wgcf, ['generate'], dir);
    if (!fs.existsSync(prof)) throw new Error('profil WARP introuvable');
    return prof;
  }

  // ── Tunnels : un processus par type, démarré à la demande
  const isOn = (kind) => tunnels[kind]?.status === 'on';
  const needed = (kind) => mode === kind || Object.values(rules).includes(kind);
  function tunnelUp(kind, opt = {}) {
    const cfg = kind === 'proton' ? (opt.config || getConfig() || protonList()[0]?.id || '') : null;
    const t0 = tunnels[kind];
    if (t0 && t0.status !== 'error' && (kind !== 'proton' || t0.config === cfg)) return t0.ready;
    if (t0) tunnelDown(kind);
    const T = tunnels[kind] = { proc: null, port: 0, status: 'connecting', detail: '', config: cfg };
    const note = (d) => { if (tunnels[kind] !== T) return; T.detail = d; if (mode === kind) set('connecting', d); onTunnel?.(kind, pub(kind)); };
    T.ready = (async () => {
      const b = binDir();
      if (!b && !FAKE) throw new Error('Composants VPN introuvables');
      T.port = await freePort();
      note(kind === 'tor' ? 'Connexion au réseau Tor…' : 'Connexion…');
      if (FAKE) { T.proc = await fakeSocks(kind, T.port); }
      else if (kind === 'tor') {
        const tdir = path.join(dir, 'tor'); fs.mkdirSync(tdir, { recursive: true });
        const tb = path.join(b, 'tor');
        const torrc = path.join(tdir, 'torrc');
        const q = (p) => `"${p.replace(/\\/g, '/')}"`;   // torrc : barres obliques, entre guillemets (espaces possibles)
        fs.writeFileSync(torrc, [`SocksPort 127.0.0.1:${T.port}`, `DataDirectory ${q(path.join(tdir, 'data'))}`, `GeoIPFile ${q(path.join(tb, 'geoip'))}`, `GeoIPv6File ${q(path.join(tb, 'geoip6'))}`, 'ClientOnly 1', 'AvoidDiskWrites 1', 'Log notice stdout'].join('\n'));
        const p = spawn(path.join(tb, plat.bin('tor')), ['-f', torrc], { cwd: tb, windowsHide: true, env: plat.libEnv(tb) });
        T.proc = p;
        await new Promise((res, rej) => {
          const to = setTimeout(() => rej(new Error('Tor ne répond pas (réseau bloqué ?)')), 120000);
          p.stdout.setEncoding('utf8');
          p.stdout.on('data', (d) => {
            const m = /Bootstrapped (\d+)%/.exec(d);
            if (m) note(`Connexion au réseau Tor… ${m[1]} %`);
            if (/Bootstrapped 100%/.test(d)) { clearTimeout(to); res(); }
          });
          p.on('exit', () => { clearTimeout(to); rej(new Error("Tor s'est arrêté")); });
        });
      } else {
        const conf = kind === 'warp' ? await warpProfile(note) : path.join(protonDir, cfg);
        if (!cfg && kind === 'proton') throw new Error("Importe d'abord un fichier WireGuard de Proton VPN");
        if (!fs.existsSync(conf)) throw new Error("Importe d'abord un fichier WireGuard de Proton VPN");
        const wp = path.join(dir, `wireproxy-${kind}.conf`);
        fs.writeFileSync(wp, `WGConfig = ${conf}\n\n[Socks5]\nBindAddress = 127.0.0.1:${T.port}\n`);
        const p = spawn(path.join(b, plat.bin('wireproxy')), ['-c', wp], { cwd: dir, windowsHide: true });
        T.proc = p;
        let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
        const t0 = Date.now();
        while (!(await portOpen(T.port))) {
          if (T.proc !== p || p.exitCode !== null) throw new Error('Le tunnel ne démarre pas : ' + err.split('\n').filter(Boolean).pop());
          if (Date.now() - t0 > 20000) throw new Error('Le tunnel ne répond pas');
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      if (tunnels[kind] !== T) throw new Error('arrêté');
      const p = T.proc;
      p?.on?.('exit', () => {
        if (tunnels[kind] !== T) return;
        T.status = 'error'; T.detail = "Le VPN s'est coupé"; T.proc = null;
        applyRouting();
        if (mode === kind) set('error', T.detail);
        onTunnel?.(kind, pub(kind));
      });
      T.status = 'on'; T.detail = '';
      await applyRouting();   // le nouveau routage d'abord, puis on prévient (les pages en attente se rechargent)
      onTunnel?.(kind, pub(kind));
      return T.port;
    })().catch((e) => {
      if (tunnels[kind] === T) {
        T.status = 'error'; T.detail = e.message;
        if (T.proc) { plat.killTree(T.proc); T.proc = null; }
        applyRouting();
        onTunnel?.(kind, pub(kind));
      }
      throw e;
    });
    T.ready.catch(() => {});
    return T.ready;
  }
  function tunnelDown(kind) {
    const T = tunnels[kind];
    if (!T) return;
    delete tunnels[kind];
    if (T.proc) { if (T.proc.fake) T.proc.close(); else plat.killTree(T.proc); }
  }
  function prune() { for (const k of Object.keys(tunnels)) if (!needed(k)) tunnelDown(k); }
  const pub = (k) => { const T = tunnels[k]; return T ? { status: T.status, detail: T.detail, port: T.status === 'on' ? T.port : 0 } : { status: 'off' }; };

  // ── Routage : direct, proxy unique (comme avant) ou script PAC dès qu'il y a des règles de site
  const BLACKHOLE = 'SOCKS5 127.0.0.1:9';   // tunnel pas prêt : la connexion échoue (rien ne part en direct)
  const route = (kind) => (kind === 'direct' ? 'DIRECT' : isOn(kind) ? `SOCKS5 127.0.0.1:${tunnels[kind].port}` : BLACKHOLE);
  function proxyConfig() {
    const globalOn = mode !== 'off' && status === 'on' && isOn(mode);
    const active = Object.entries(rules).filter(([, r]) => r === 'direct' ? globalOn : true);
    if (!active.length) return globalOn ? { proxyRules: `socks5://127.0.0.1:${tunnels[mode].port}`, proxyBypassRules: '<local>' } : { mode: 'direct' };
    const map = {};
    for (const [d, r] of active) map[d] = route(r);
    const pac = `function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  if (isPlainHostName(host) || host === 'localhost' || /\\.(local|localhost|lan|home\\.arpa)$/.test(host) || /^(127\\.|10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.)/.test(host) || host === '::1' || host === '[::1]') return 'DIRECT';
  var R = ${JSON.stringify(map)};
  var h = host;
  for (;;) {
    if (Object.prototype.hasOwnProperty.call(R, h)) return R[h];
    var i = h.indexOf('.');
    if (i < 0) break;
    h = h.substring(i + 1);
  }
  return ${JSON.stringify(globalOn ? route(mode) : 'DIRECT')};
}`;
    return { mode: 'pac_script', pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64') };
  }
  let lastKey = '';
  async function applyRouting({ closeAll = false } = {}) {
    const cfg = proxyConfig();
    const key = JSON.stringify(cfg);
    if (key === lastKey && !closeAll) return;
    lastKey = key;
    for (const s of sessions()) {
      if (!s) continue;
      try { await s.setProxy(cfg); if (closeAll) await s.closeAllConnections?.(); } catch {}
    }
  }
  // quel chemin prend ce domaine (pour WebRTC et le démarrage des tunnels)
  function routeFor(host) {
    host = String(host || '').toLowerCase();
    let h = host;
    for (;;) {
      if (rules[h]) return rules[h];
      const i = h.indexOf('.');
      if (i < 0) break;
      h = h.slice(i + 1);
    }
    return mode !== 'off' ? mode : 'direct';
  }
  function want(kind) { if (kind === 'warp' || kind === 'tor' || kind === 'proton') { if (!tunnels[kind] || tunnels[kind].status === 'error') tunnelUp(kind).catch(() => {}); } }
  function setRules(r) { rules = { ...(r || {}) }; prune(); applyRouting(); }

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
    const prev = mode;
    mode = newMode; ip = ''; loc = '';
    status = newMode === 'off' ? 'off' : 'connecting';
    if (prev !== newMode || newMode === 'proton') prune();
    await applyRouting({ closeAll: true });
    if (newMode === 'off') { set('off'); return; }
    if (!binDir() && !FAKE) { set('error', 'Composants VPN introuvables'); return; }
    set('connecting', newMode === 'tor' ? 'Connexion au réseau Tor…' : 'Connexion…');
    try {
      await tunnelUp(newMode, opt);
      if (g !== gen) return;
      status = 'on';
      await applyRouting({ closeAll: true });
      set('connecting', 'Vérification…');
      await check(g);
    } catch (e) {
      if (g !== gen) return;
      if (!Object.values(rules).includes(newMode)) tunnelDown(newMode);
      status = 'error';
      await applyRouting({ closeAll: true }).catch(() => {});
      set('error', e.message);
    }
  }

  // Tests (NEXA_VPN_FAKE=1) : faux tunnel SOCKS5 local qui note les destinations puis relaie
  async function fakeSocks(kind, port) {
    const srv = net.createServer((c) => {
      c.once('data', () => {
        c.write(Buffer.from([5, 0]));
        c.once('data', (req) => {
          let host = '', i = 4;
          if (req[3] === 3) { const n = req[4]; host = req.slice(5, 5 + n).toString(); i = 5 + n; } else if (req[3] === 1) { host = [...req.slice(4, 8)].join('.'); i = 8; }
          const p = req.readUInt16BE(i);
          console.log('FAKE-SOCKS', kind, `${host}:${p}`);
          const up = net.connect(Number(process.env.NEXA_VPN_FAKE_PORT || p), '127.0.0.1', () => { c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); c.pipe(up); up.pipe(c); });
          up.on('error', () => c.destroy()); c.on('error', () => up.destroy());
        });
      });
    });
    await new Promise((r) => srv.listen(port, '127.0.0.1', r));
    await new Promise((r) => setTimeout(r, kind === 'tor' ? 1500 : 300));
    srv.fake = true;
    return srv;
  }

  return {
    start, stop: () => start('off'), state: () => ({ mode, status, detail, loc, ip }), available, protonList, importProton,
    port: () => (status === 'on' && isOn(mode) ? tunnels[mode].port : 0),
    proxyConfig, routeFor, want, setRules, tunnels: () => Object.fromEntries(Object.keys(tunnels).map((k) => [k, pub(k)])),
    shutdown: () => { gen++; for (const k of Object.keys(tunnels)) tunnelDown(k); },
  };
}

module.exports = { create };
