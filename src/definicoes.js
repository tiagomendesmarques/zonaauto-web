// Definições do site alteradas na área de gestão (Firestore: config/definicoes).
// emailSimulacoes: se o stand recebe um email por cada simulação do apoio elétrico (desligado por omissão).
const db = require('./blog/db');

const DEFAULTS = { emailSimulacoes: false };
const CACHE_MS = 30 * 1000;
let cache = null;
let cacheAt = 0;
const ref = () => db.firestore().collection('config').doc('definicoes');

async function get() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  try {
    const snap = await db.guarded(() => ref().get());
    cache = { ...DEFAULTS, ...(snap.exists ? snap.data() : {}) };
  } catch (err) {
    console.error('[definicoes] não foi possível ler:', err.message);
    cache = { ...DEFAULTS };
  }
  cacheAt = Date.now();
  return cache;
}

async function set(values, by) {
  const clean = {};
  if ('emailSimulacoes' in values) clean.emailSimulacoes = Boolean(values.emailSimulacoes);
  await db.guarded(() => ref().set({ ...clean, atualizadoEm: new Date(), atualizadoPor: by }, { merge: true }));
  cache = null;
}

module.exports = { get, set, DEFAULTS };
