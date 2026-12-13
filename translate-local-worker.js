'use strict';
// Fil d'exécution du moteur de traduction hors ligne (Bergamot, le moteur de Firefox Translations, en WebAssembly).
// Lancé par translate-local.js avec worker_threads : rien ne sort du PC, aucune requête réseau.
//   workerData = { dir }  — dossier contenant bergamot-translator-worker.{js,wasm} et models/<deen>/…
//   message    = { id, from, to, texts: [{ text, html }] }  →  { id, result: [texte traduit…] } ou { id, error }
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = workerData.dir;
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

// ── Chargement du module WebAssembly (le code d'Emscripten attend une variable globale « Module »)
const ready = new Promise((resolve, reject) => {
  const wasm = fs.readFileSync(path.join(DIR, 'bergamot-translator-worker.wasm'));
  const Module = {
    print: () => {}, printErr: () => {},
    instantiateWasm(info, accept) {
      const gemm = Object.fromEntries(Object.entries(GEMM).map(([k, n]) => [k, (...a) => Module.asm[n](...a)]));
      WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(({ instance }) => accept(instance)).catch(reject);
      return {};
    },
    onRuntimeInitialized: () => resolve(Module),
    onAbort: (e) => reject(new Error('Moteur de traduction arrêté : ' + e)),
  };
  globalThis.Module = Module;
  try { vm.runInThisContext(fs.readFileSync(path.join(DIR, 'bergamot-translator-worker.js'), 'utf8'), { filename: 'bergamot-translator-worker.js' }); }
  catch (e) { reject(e); }
});

let service = null;
const models = new Map();   // 'enfr' → TranslationModel

function aligned(M, buf, align) {
  const mem = new M.AlignedMemory(buf.byteLength, align);
  mem.getByteArrayView().set(new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength));
  return mem;
}

// Fichiers d'un modèle : model.*.bin, lex.*.bin (liste courte), vocab*.spm (ou srcvocab / trgvocab)
function loadModel(M, pair) {
  if (models.has(pair)) return models.get(pair);
  const d = path.join(DIR, 'models', pair);
  const files = fs.readdirSync(d);
  const pick = (re) => files.find((f) => re.test(f));
  const modelF = pick(/^model\..*\.bin$/), lexF = pick(/^lex\..*\.bin$/);
  const vocabs = files.filter((f) => /\.spm$/.test(f)).sort((a, b) => (/^srcvocab/.test(a) ? -1 : /^srcvocab/.test(b) ? 1 : 0));
  if (!modelF || !lexF || !vocabs.length) throw new Error(`Modèle ${pair} incomplet`);
  const vocabList = new M.AlignedMemoryList();
  vocabs.forEach((v) => vocabList.push_back(aligned(M, fs.readFileSync(path.join(d, v)), 64)));
  const cfg = [
    'beam-size: 1', 'normalize: 1.0', 'word-penalty: 0', 'cpu-threads: 0',
    `gemm-precision: ${/intgemm8\.bin$/.test(modelF) ? 'int8shiftAll' : 'int8shiftAlphaAll'}`, 'skip-cost: true',
    'alignment: soft', 'quiet: true', 'quiet-translation: true', 'max-length-break: 128',
    'mini-batch-words: 1024', 'workspace: 128', 'max-length-factor: 2.0',
  ].join('\n') + '\n';
  const m = new M.TranslationModel(cfg, aligned(M, fs.readFileSync(path.join(d, modelF)), 256), aligned(M, fs.readFileSync(path.join(d, lexF)), 64), vocabList, null);
  models.set(pair, m);
  return m;
}

async function translate({ from, to, texts }) {
  const M = await ready;
  if (!service) service = new M.BlockingService({ cacheSize: 0 });
  // paire directe, ou en passant par l'anglais (de → en → fr) si les deux modèles sont là
  const have = (p) => fs.existsSync(path.join(DIR, 'models', p));
  let chain;
  if (have(from + to)) chain = [loadModel(M, from + to)];
  else if (from !== 'en' && to !== 'en' && have(from + 'en') && have('en' + to)) chain = [loadModel(M, from + 'en'), loadModel(M, 'en' + to)];
  else throw new Error(`Pas de modèle ${from} → ${to} sur ce PC`);
  const input = new M.VectorString(), opts = new M.VectorResponseOptions();
  texts.forEach(({ text, html }) => { input.push_back(String(text)); opts.push_back({ alignment: false, html: !!html, qualityScores: false }); });
  const res = chain.length > 1 ? service.translateViaPivoting(chain[0], chain[1], input, opts) : service.translate(chain[0], input, opts);
  input.delete(); opts.delete();
  const out = texts.map((_, i) => res.get(i).getTranslatedText());
  res.delete();
  return out;
}

// une traduction à la fois : le moteur est synchrone et mono-fil
let queue = Promise.resolve();
parentPort.on('message', (msg) => {
  queue = queue.then(async () => {
    try { parentPort.postMessage({ id: msg.id, result: await translate(msg) }); }
    catch (e) { parentPort.postMessage({ id: msg.id, error: String(e?.message || e) }); }
  });
});
