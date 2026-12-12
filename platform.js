'use strict';
// Nexa — ce qui change d'un système à l'autre (Windows, macOS, Linux).
// Windows garde ses scripts PowerShell (system.ps1, voice.ps1) ; macOS et Linux passent par les outils du système.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const EXE = WIN ? '.exe' : '';
const bin = (name) => name + EXE;
// binaires de développement : vendor/ (Windows), vendor-mac/ ou vendor-linux/
const VENDOR = WIN ? 'vendor' : MAC ? 'vendor-mac' : 'vendor-linux';

// Les bibliothèques livrées à côté d'un binaire (piper, tor) doivent être trouvées au lancement
function libEnv(dir) {
  if (WIN) return process.env;
  const k = MAC ? 'DYLD_LIBRARY_PATH' : 'LD_LIBRARY_PATH';
  return { ...process.env, [k]: [dir, process.env[k]].filter(Boolean).join(':') };
}

// Arrête un programme et ce qu'il a lancé
function killTree(proc) {
  if (!proc) return;
  if (WIN) {
    const k = spawn('taskkill', ['/T', '/F', '/PID', String(proc.pid)], { windowsHide: true });
    k.on('error', () => { try { proc.kill(); } catch {} });
    return;
  }
  try { proc.kill('SIGTERM'); } catch {}
  setTimeout(() => { try { if (proc.exitCode === null) proc.kill('SIGKILL'); } catch {} }, 2000).unref?.();
}

const run = (cmd, args, timeout = 8000) => new Promise((res) => {
  execFile(cmd, args, { timeout, windowsHide: true }, (e, out) => res(e ? null : String(out)));
});
const has = async (cmd) => (await run('sh', ['-c', `command -v ${cmd}`])) !== null;

// ───── Mémoire : comme le moniteur d'activité du système ─────
// Linux : PSS (la mémoire partagée est répartie entre les processus, rien n'est compté deux fois).
// macOS : mémoire résidente de chaque processus de Nexa.
async function memTreeBytes(rootPid) {
  if (LINUX) {
    const kids = new Map();
    for (const d of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
        const ppid = Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[1]);
        if (!kids.has(ppid)) kids.set(ppid, []);
        kids.get(ppid).push(Number(d));
      } catch {}
    }
    let kb = 0;
    const stack = [rootPid];
    while (stack.length) {
      const pid = stack.pop();
      try {
        const r = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
        kb += Number((/^Pss:\s+(\d+)/m.exec(r) || [])[1] || 0);
      } catch {}
      stack.push(...(kids.get(pid) || []));
    }
    return kb * 1024;
  }
  if (MAC) {
    const out = await run('ps', ['-axo', 'pid=,ppid=,rss=']);
    if (!out) return null;
    const rows = out.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const kids = new Map();
    for (const [pid, ppid] of rows) { if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push(pid); }
    const rss = new Map(rows.map(([pid, , r]) => [pid, r]));
    let kb = 0;
    const stack = [rootPid];
    while (stack.length) { const pid = stack.pop(); kb += rss.get(pid) || 0; stack.push(...(kids.get(pid) || [])); }
    return kb * 1024;
  }
  return null;
}

// ───── Contrôle du PC pour l'assistante (équivalent de system.ps1) ─────
const clamp = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const linuxVolume = {
  async get() {
    const v = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
    if (v) {
      const m = await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@']);
      return { value: Number((/(\d+)%/.exec(v) || [])[1] || 0), muted: /yes|oui/i.test(m || '') };
    }
    const a = await run('amixer', ['sget', 'Master']);
    if (!a) return null;
    return { value: Number((/\[(\d+)%\]/.exec(a) || [])[1] || 0), muted: /\[off\]/.test(a) };
  },
  async set(p) {
    if (await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', '0']) !== null) return (await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${p}%`])) !== null;
    return (await run('amixer', ['sset', 'Master', `${p}%`, 'unmute'])) !== null;
  },
  async mute(on) {
    if (await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', on ? '1' : '0']) !== null) return true;
    return (await run('amixer', ['sset', 'Master', on ? 'mute' : 'unmute'])) !== null;
  },
};

async function linuxBrightness(set) {
  if (set != null) return (await run('brightnessctl', ['set', `${clamp(set)}%`])) !== null;
  const o = await run('brightnessctl', ['-m']);   // nom,classe,actuel,pourcentage,max
  if (o) return Number((/,(\d+)%,/.exec(o) || [])[1]);
  // sans brightnessctl : lecture directe de /sys
  try {
    const d = fs.readdirSync('/sys/class/backlight')[0];
    const cur = Number(fs.readFileSync(`/sys/class/backlight/${d}/brightness`, 'utf8'));
    const max = Number(fs.readFileSync(`/sys/class/backlight/${d}/max_brightness`, 'utf8'));
    return Math.round(cur / max * 100);
  } catch { return null; }
}

function linuxApps() {
  const dirs = ['/usr/share/applications', '/usr/local/share/applications', path.join(os.homedir(), '.local/share/applications'), '/var/lib/flatpak/exports/share/applications', '/var/lib/snapd/desktop/applications'];
  const list = [];
  for (const d of dirs) {
    let files = [];
    try { files = fs.readdirSync(d).filter((f) => f.endsWith('.desktop')); } catch { continue; }
    for (const f of files) {
      try {
        const t = fs.readFileSync(path.join(d, f), 'utf8');
        const entry = t.split(/^\[/m).find((s) => s.startsWith('Desktop Entry]')) || '';
        if (/^NoDisplay=true/m.test(entry)) continue;
        const name = (/^Name\[fr\]=(.*)$/m.exec(entry) || /^Name=(.*)$/m.exec(entry) || [])[1];
        const exec = (/^Exec=(.*)$/m.exec(entry) || [])[1];
        if (name && exec) list.push({ id: f.replace(/\.desktop$/, ''), name, exec });
      } catch {}
    }
  }
  return list;
}
function macApps() {
  const list = [];
  for (const d of ['/Applications', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')]) {
    try { for (const f of fs.readdirSync(d)) if (f.endsWith('.app')) list.push({ name: f.slice(0, -4), path: path.join(d, f) }); } catch {}
  }
  return list;
}
const findApp = (list, q) => {
  const n = norm(q);
  return list.find((a) => norm(a.name) === n) || list.find((a) => norm(a.name).startsWith(n)) || list.find((a) => norm(a.name).includes(n)) || null;
};
const detach = (cmd, args) => { try { const p = spawn(cmd, args, { detached: true, stdio: 'ignore' }); p.on('error', () => {}); p.unref(); return true; } catch { return false; } };

const osa = (script) => run('osascript', ['-e', script]);

async function sys(cmd, value) {
  const out = { ok: true };
  try {
    if (MAC) {
      switch (cmd) {
        case 'volume-get': {
          const o = await osa('get volume settings');
          if (!o) return { ok: false };
          out.value = Number((/output volume:(\d+)/.exec(o) || [])[1] || 0); out.muted = /output muted:true/.test(o); break;
        }
        case 'volume-set': await osa(`set volume output volume ${clamp(value)} without output muted`); out.value = clamp(value); break;
        case 'mute': await osa(`set volume ${value ? 'with' : 'without'} output muted`); out.muted = !!value; break;
        case 'brightness-get': case 'brightness-set': return { ok: false, error: 'non pris en charge sur macOS' };
        case 'media': {
          const verb = { pause: 'pause', lecture: 'play', suivant: 'next track', precedent: 'previous track', stop: 'pause' }[value];
          if (!verb) return { ok: false };
          // Spotify ou Musique, celui qui est ouvert
          const r = await osa(`if application "Spotify" is running then\ntell application "Spotify" to ${verb}\nelse if application "Music" is running then\ntell application "Music" to ${verb}\nelse\nerror "aucun lecteur"\nend if`);
          if (r === null) return { ok: false, error: 'aucun lecteur ouvert' };
          break;
        }
        case 'lock': await run('pmset', ['displaysleepnow']); break;
        case 'app': { const a = findApp(macApps(), value); if (!a) return { ok: false, error: 'introuvable' }; detach('open', [a.path]); out.target = a.name; break; }
        case 'apps-list': out.apps = macApps().map((a) => ({ n: a.name, id: a.path })); break;
        case 'app-id': if (!fs.existsSync(String(value))) return { ok: false }; detach('open', [String(value)]); break;
        case 'battery': {
          const o = await run('pmset', ['-g', 'batt']); const m = /(\d+)%;\s*(\w+)/.exec(o || '');
          if (!m) return { ok: false };
          out.value = Number(m[1]); out.charging = /^charg(ing|ed)$/.test(m[2]) || /AC Power/.test(o); break;
        }
        case 'sleep': await run('pmset', ['sleepnow']); break;
        default: return { ok: false };
      }
      return out;
    }
    if (LINUX) {
      switch (cmd) {
        case 'volume-get': { const v = await linuxVolume.get(); if (!v) return { ok: false }; Object.assign(out, v); break; }
        case 'volume-set': if (!(await linuxVolume.set(clamp(value)))) return { ok: false }; out.value = clamp(value); break;
        case 'mute': if (!(await linuxVolume.mute(!!value))) return { ok: false }; out.muted = !!value; break;
        case 'brightness-get': { const v = await linuxBrightness(); if (v == null || Number.isNaN(v)) return { ok: false }; out.value = v; break; }
        case 'brightness-set': out.ok = await linuxBrightness(value); out.value = await linuxBrightness(); break;
        case 'media': {
          const a = { pause: 'pause', lecture: 'play', suivant: 'next', precedent: 'previous', stop: 'stop' }[value];
          if (!a || (await run('playerctl', [a])) === null) return { ok: false, error: 'aucun lecteur ouvert' };
          break;
        }
        case 'lock': if ((await run('loginctl', ['lock-session'])) === null) await run('xdg-screensaver', ['lock']); break;
        case 'app': {
          const a = findApp(linuxApps(), value);
          if (!a) return { ok: false, error: 'introuvable' };
          if (!(await has('gtk-launch')) || !detach('gtk-launch', [a.id])) {
            const parts = a.exec.replace(/%[fFuUdDnNickvm]/g, '').trim().split(/\s+/);
            detach(parts[0], parts.slice(1));
          }
          out.target = a.name; break;
        }
        case 'apps-list': out.apps = linuxApps().map((a) => ({ n: a.name, id: a.id })); break;
        case 'app-id': {
          const a = linuxApps().find((x) => x.id === value);
          if (!a) return { ok: false };
          if (!(await has('gtk-launch')) || !detach('gtk-launch', [a.id])) { const parts = a.exec.replace(/%[fFuUdDnNickvm]/g, '').trim().split(/\s+/); detach(parts[0], parts.slice(1)); }
          break;
        }
        case 'battery': {
          const b = (() => { try { return fs.readdirSync('/sys/class/power_supply').find((d) => /^BAT/.test(d)); } catch { return null; } })();
          if (!b) return { ok: false };
          out.value = Number(fs.readFileSync(`/sys/class/power_supply/${b}/capacity`, 'utf8'));
          out.charging = /Charging|Full/.test(fs.readFileSync(`/sys/class/power_supply/${b}/status`, 'utf8')); break;
        }
        case 'sleep': await run('systemctl', ['suspend']); break;
        default: return { ok: false };
      }
      return out;
    }
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
  return { ok: false };
}

module.exports = { WIN, MAC, LINUX, EXE, bin, VENDOR, libEnv, killTree, memTreeBytes, sys };
