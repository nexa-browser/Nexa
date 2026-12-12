'use strict';
// Nexa — reconnaissance vocale locale (Whisper), hors ligne.
// Un petit serveur lancé à la demande et arrêté après quelques minutes sans parler (pour rendre la mémoire).
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const netMod = require('net');
const plat = require('./platform');

let info = {};
try { info = global.nexaBoot?.info || JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8')); } catch {}

const first = (list) => list.find((p) => p && fs.existsSync(p)) || null;
const binDir = (name) => first([
  process.resourcesPath && path.join(process.resourcesPath, name),
  info.vendorDir && path.join(info.vendorDir, name),
  path.join(__dirname, plat.VENDOR, name),
]);
let userModels = null;
const modelFile = (file) => first([
  process.resourcesPath && path.join(process.resourcesPath, 'whisper', file),
  info.modelsDir && path.join(info.modelsDir, file),
  path.join(__dirname, 'vendor', 'models', file),
  userModels && path.join(userModels, file),
]);

const WHISPER_MODEL = 'ggml-small-q5_1.bin';

function freePort() {
  return new Promise((res, rej) => {
    const s = netMod.createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

class LocalServer {
  constructor(o) { Object.assign(this, o); this.proc = null; this.port = 0; this.starting = null; this.idle = null; this.keep = false; }
  available() { return !!(this.exe() && this.model()); }
  async ensure() {
    this.touch();
    if (this.proc && this.port && !this.starting) return this.port;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const exe = this.exe(); const model = this.model();
      if (!exe || !model) throw new Error(`${this.name} indisponible`);
      const port = await freePort();
      const proc = spawn(exe, this.args(model, port), { cwd: this.cwd ? this.cwd() : path.dirname(exe), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...plat.libEnv(path.dirname(exe)), ...(this.env ? this.env() : {}) } });
      this.proc = proc;
      let log = '';
      proc.stderr.on('data', (d) => { log = (log + d).slice(-4000); });
      proc.on('exit', () => { if (this.proc === proc) { this.proc = null; this.port = 0; this.starting = null; } });
      const t0 = Date.now();
      while (Date.now() - t0 < (this.readyMs || 90000)) {
        if (!this.proc) throw new Error(`${this.name} s'est arrêté : ${log.slice(-300)}`);
        try { const r = await fetch(`http://127.0.0.1:${port}${this.health}`, { signal: AbortSignal.timeout(1500) }); if (r.ok) break; } catch {}
        await new Promise((r) => setTimeout(r, 300));
      }
      this.port = port;
      this.starting = null;
      this.touch();
      return port;
    })().catch((e) => { this.starting = null; this.stop(); throw e; });
    return this.starting;
  }
  touch() {
    clearTimeout(this.idle);
    if (!this.keep) this.idle = setTimeout(() => this.stop(), this.idleMs);
  }
  setKeep(on) { this.keep = !!on; this.touch(); }   // « Hey Nexa » : reste prêt
  running() { return !!this.proc; }
  ready() { return !!(this.proc && this.port && !this.starting); }
  stop() {
    clearTimeout(this.idle);
    if (this.proc) plat.killTree(this.proc);
    this.proc = null; this.port = 0; this.starting = null;
  }
}

const threads = Math.max(2, Math.min(8, os.cpus().length - 2));

const whisper = new LocalServer({
  name: 'Whisper',
  exe: () => { const d = binDir('whisper'); return d && first([path.join(d, plat.bin('whisper-server'))]); },
  model: () => modelFile(WHISPER_MODEL),
  args: (model, port) => ['-m', model, '--host', '127.0.0.1', '--port', String(port), '-l', 'fr', '-t', String(threads), '-nt'],
  health: '/',
  idleMs: 4 * 60 * 1000,
});

// Phrases que Whisper « invente » parfois sur du silence ou du bruit
const HALLU = /(sous[- ]titr|amara\.org|merci d'avoir regard|abonnez[- ]vous|n'oubliez pas de|radio[- ]canada|^\W*$|^\s*(merci|musique|\.\.\.)\.?\s*$)/i;

// Vocabulaire donné à Whisper : il reconnaît mieux ces mots-là
const PROMPT = "Hey Nexa ! Nexa, ouvre YouTube. Va sur Netflix, Twitch, la SNCF, Doctolib, Pronote. Quel temps fait-il ? Mets un minuteur de 5 minutes. Quels cours demain ?";

let wQueue = Promise.resolve();
async function transcribe(wav, { prompt = PROMPT, signalMs = 20000 } = {}) {
  const port = await whisper.ensure();
  // une requête à la fois : Whisper traite dans l'ordre
  const job = wQueue.then(async () => {
    const fd = new FormData();
    fd.append('file', new Blob([wav], { type: 'audio/wav' }), 'voix.wav');
    fd.append('response_format', 'json');
    fd.append('temperature', '0');
    fd.append('language', 'fr');
    if (prompt) fd.append('prompt', prompt);
    const r = await fetch(`http://127.0.0.1:${port}/inference`, { method: 'POST', body: fd, signal: AbortSignal.timeout(signalMs) });
    const j = await r.json();
    whisper.touch();
    const text = String(j.text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    return HALLU.test(text) ? '' : text;
  });
  wQueue = job.catch(() => {});
  return job;
}

function setModelsDir(d) { userModels = d; }
function stopAll() { whisper.stop(); }
function status() { return { whisper: whisper.available(), whisperOn: whisper.running() }; }

module.exports = { whisper, transcribe, stopAll, status, setModelsDir };
