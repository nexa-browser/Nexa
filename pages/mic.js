// Nexa — micro partagé (assistant + « Hey Nexa ») : choisit un micro qui capte vraiment,
// détecte la voix et fournit l'audio en WAV 16 kHz pour Whisper.
(function (root) {
  'use strict';
  const SKIP_MIC = /mixage|stereo mix|what u hear|loopback|voicemod/i;
  const RAW = { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  const openMic = (deviceId) => navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...RAW, deviceId: { exact: deviceId } } : RAW });
  const shortName = (l) => {
    l = String(l || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').replace(/^(Default|Communications|Par défaut) - /, '');
    const m = l.match(/^Micro(?:phone)?\s*\((.+)\)$/i);
    return m ? m[1] : l.replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, '');
  };

  async function probe(d) {
    try {
      const st = await openMic(d.deviceId);
      const c = new AudioContext(); const an = c.createAnalyser(); an.fftSize = 2048; c.createMediaStreamSource(st).connect(an);
      const buf = new Float32Array(2048); let pk = 0; const t0 = performance.now();
      while (performance.now() - t0 < 450) { await new Promise((r) => setTimeout(r, 30)); an.getFloatTimeDomainData(buf); for (const v of buf) { const a = v < 0 ? -v : v; if (a > pk) pk = a; } }
      st.getTracks().forEach((t) => t.stop()); c.close();
      return { d, pk };
    } catch { return { d, pk: 0 }; }
  }

  // Float32 (fréquence du contexte) → WAV 16 kHz 16 bits, volume normalisé
  function toWav(chunks, rate, peak) {
    const ratio = rate / 16000;
    let total = 0; for (const c of chunks) total += c.length;
    const all = new Float32Array(total); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const n = Math.floor(total / ratio);
    const gain = Math.min(8, 0.5 / Math.max(peak, 0.01));
    const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
    const str = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio));
      let s = 0; for (let k = a; k < b && k < total; k++) s += all[k];
      v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, (s / (b - a)) * gain)) * 32767, true);
    }
    return buf;
  }

  // mode 'utterance' : une phrase puis stop (assistant). mode 'continuous' : segments en boucle (« Hey Nexa »).
  async function start(o = {}) {
    const m = {
      mode: o.mode || 'utterance', chunks: [], seg: [], spoke: false, speechMs: 0, silenceMs: 0, elapsed: 0, segMs: 0,
      noise: 0.003, peak: 0, segPeak: 0, level: 0, done: false, checked: false, triedSaved: false, lastPartial: 0,
    };
    const h = {
      get level() { return m.level; },
      get spoke() { return m.spoke; },
      stop() { finish(false); },
      finish() { finish(true); },
    };
    function release() {
      m.done = true;
      try { m.proc && (m.proc.onaudioprocess = null); } catch {}
      try { m.stream && m.stream.getTracks().forEach((t) => t.stop()); } catch {}
      try { m.ctx && m.ctx.close(); } catch {}
    }
    function finish(deliver) {
      if (m.done) return;
      const res = { spoke: m.spoke, peak: m.peak, wav: m.spoke && m.ctx ? toWav(m.chunks, m.ctx.sampleRate, m.peak) : null, error: '' };
      release();
      if (deliver) o.onDone?.(res);
    }
    function attach(stream) {
      try { m.src && m.src.disconnect(); } catch {}
      m.stream = stream;
      m.src = m.ctx.createMediaStreamSource(stream);
      m.src.connect(m.proc);
    }
    async function findLive() {
      const track = m.stream.getAudioTracks()[0];
      const cur = track?.getSettings().deviceId;
      const oldLabel = shortName(track?.label || 'par défaut');
      const saved = localStorage.getItem('nexa-mic');
      const switchTo = (st, label, id) => {
        m.stream.getTracks().forEach((t) => t.stop());
        attach(st);
        m.elapsed = 0; m.peak = 0; m.chunks = []; m.noise = 0.003; m.checked = !!id; if (id) localStorage.setItem('nexa-mic', id);
        o.onSwitch?.(oldLabel, shortName(label));
      };
      if (saved && saved !== cur && !m.triedSaved) {
        m.triedSaved = true;
        const st = await openMic(saved).catch(() => null);
        if (st && !m.done) { switchTo(st, st.getAudioTracks()[0]?.label, null); return; }
        st && st.getTracks().forEach((t) => t.stop());
      }
      const devs = (await navigator.mediaDevices.enumerateDevices())
        .filter((d) => d.kind === 'audioinput' && d.deviceId !== cur && d.deviceId !== 'default' && d.deviceId !== 'communications' && !SKIP_MIC.test(d.label));
      const res = (await Promise.all(devs.map(probe))).filter((r) => r.pk > 0.002).sort((a, b) => b.pk - a.pk);
      if (!res.length || m.done) { o.onDead?.(); return; }
      const st = await openMic(res[0].d.deviceId).catch(() => null);
      if (!st || m.done) { st && st.getTracks().forEach((t) => t.stop()); return; }
      switchTo(st, res[0].d.label, res[0].d.deviceId);
    }

    let stream;
    try { stream = await openMic(null); } catch (e) {
      o.onDone?.({ spoke: false, peak: 0, wav: null, error: String(e && e.name || e) });
      return h;
    }
    if (o.cancelled?.()) { stream.getTracks().forEach((t) => t.stop()); return h; }
    m.ctx = new AudioContext({ latencyHint: 'interactive' });
    m.proc = m.ctx.createScriptProcessor(2048, 1, 1);
    const mute = m.ctx.createGain(); mute.gain.value = 0;
    m.proc.connect(mute); mute.connect(m.ctx.destination);
    attach(stream);
    const rate = m.ctx.sampleRate;
    const preRoll = Math.ceil((0.5 * rate) / 2048);
    const silenceEnd = o.silenceMs || (m.mode === 'continuous' ? 650 : 1000);
    m.proc.onaudioprocess = (e) => {
      if (m.done) return;
      const f = e.inputBuffer.getChannelData(0);
      let sum = 0, pk = 0;
      for (let i = 0; i < f.length; i++) { const v = f[i]; sum += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      const rms = Math.sqrt(sum / f.length);
      m.level = rms; if (pk > m.peak) m.peak = pk;
      const dt = (f.length / rate) * 1000;
      m.elapsed += dt;
      if (!m.checked && m.elapsed > 500) { m.checked = true; if (m.peak < 0.0008) { m.switching = true; findLive().finally(() => { m.switching = false; }); } }
      const thr = Math.max(o.minThreshold || 0.012, m.noise * 3.2);
      const voiced = rms > thr;
      const copy = new Float32Array(f);

      if (m.mode === 'continuous') {
        // segments de parole courts, pour reconnaître « Hey Nexa »
        m.seg.push(copy);
        if (voiced) { m.speechMs += dt; m.silenceMs = 0; if (pk > m.segPeak) m.segPeak = pk; }
        else { m.silenceMs += dt; if (m.speechMs < 150) { m.speechMs = Math.max(0, m.speechMs - dt); m.noise = m.noise * 0.95 + rms * 0.05; } }
        const inSpeech = m.speechMs >= 150;
        if (!inSpeech && m.seg.length > preRoll) m.seg.shift();
        if (inSpeech) m.segMs += dt;
        if (inSpeech && (m.silenceMs > silenceEnd || m.segMs > (o.maxSegMs || 4500))) {
          const wav = toWav(m.seg, rate, m.segPeak);
          const ms = m.segMs;
          m.seg = []; m.speechMs = 0; m.silenceMs = 0; m.segMs = 0; m.segPeak = 0;
          if (ms > 300) o.onSegment?.(wav, { ms });
        }
        return;
      }

      m.chunks.push(copy);
      if (voiced) { m.speechMs += dt; m.silenceMs = 0; if (m.speechMs > 180) m.spoke = true; }
      else { m.silenceMs += dt; if (!m.spoke) { m.speechMs = Math.max(0, m.speechMs - dt); m.noise = m.noise * 0.9 + rms * 0.1; } }
      if (!m.spoke && m.chunks.length > preRoll) m.chunks.shift();
      // transcription en direct pendant qu'on parle
      if (m.spoke && o.onPartial && m.elapsed - m.lastPartial > (o.partialMs || 1300)) { m.lastPartial = m.elapsed; o.onPartial(toWav(m.chunks, rate, m.peak)); }
      if (m.switching) return;
      if ((m.spoke && m.silenceMs > silenceEnd) || (!m.spoke && m.elapsed > (o.waitMs || 8000)) || m.elapsed > (o.maxMs || 20000)) finish(true);
    };
    return h;
  }

  root.NexaMic = { start, shortName };
})(window);
