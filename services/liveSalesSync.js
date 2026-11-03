/**
 * Capaxero Cloud — Gravação das vendas novas no Postgres
 *
 * O JSON do servidor guarda só as últimas 1.000 vendas da rede; sem isto, as mais antigas
 * feitas depois da importação do histórico eram descartadas para sempre. Com DATABASE_URL
 * configurada, cada venda aprovada vai para a tabela live_transactions:
 *
 *  - na hora em que é registrada (fila curta, com nova tentativa se o banco falhar);
 *  - ao iniciar o servidor, todas as que ainda estão no JSON (resgate);
 *  - a cada 10 minutos, de novo, como rede de segurança.
 *
 * Sem DATABASE_URL (desenvolvimento com JSON), não faz nada.
 */
const { getDatabaseUrl } = require('../config/db');
const liveSalesRepo = require('../db/repositories/liveSales.repo');

const FLUSH_DELAY_MS = 500;
const RETRY_DELAY_MS = 30 * 1000;
const RESYNC_INTERVAL_MS = 10 * 60 * 1000;

let store = null;
let ready = false;
const pending = new Map(); // public_id -> venda
let flushTimer = null;
let resyncTimer = null;
let flushing = null;

function isApproved(tx) {
  return tx && (!tx.status || tx.status === 'APPROVED');
}

function scheduleFlush(delay = FLUSH_DELAY_MS) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, delay);
}

async function flush() {
  if (!ready || pending.size === 0) return;
  if (flushing) return flushing;
  const batch = [...pending.values()];
  flushing = liveSalesRepo.saveLiveSales(batch)
    .then(() => {
      batch.forEach(tx => {
        const key = String(tx.publicId || tx.id);
        if (pending.get(key) === tx) pending.delete(key);
      });
    })
    .catch(err => {
      console.error(`[VENDAS] Falha ao gravar ${batch.length} venda(s) no banco; nova tentativa em 30 s:`, err.message);
      scheduleFlush(RETRY_DELAY_MS);
    })
    .finally(() => {
      flushing = null;
      if (pending.size) scheduleFlush();
    });
  return flushing;
}

function enqueue(tx) {
  if (!isApproved(tx) || !(tx.publicId || tx.id) || !tx.devno) return;
  pending.set(String(tx.publicId || tx.id), tx);
  scheduleFlush();
}

// Grava no banco todas as vendas aprovadas que estão no JSON do servidor
async function resyncAll(reason) {
  const txs = (store.transactions || []).filter(isApproved);
  try {
    const inserted = await liveSalesRepo.saveLiveSales(txs);
    if (inserted > 0 || reason === 'inicio') {
      console.log(`[VENDAS] ${reason === 'inicio' ? 'Resgate ao iniciar' : 'Conferência periódica'}: ${inserted} venda(s) nova(s) gravada(s) no banco (${txs.length} no servidor).`);
    }
  } catch (err) {
    console.error('[VENDAS] Falha ao conferir as vendas com o banco:', err.message);
  }
}

async function start(storeInstance) {
  store = storeInstance;
  if (!getDatabaseUrl()) return false;

  // A partir daqui, toda venda registrada entra na fila (mesmo antes da tabela ficar pronta)
  store.db.onTransactionAdded = enqueue;

  try {
    await liveSalesRepo.ensureLiveSalesTable();
    ready = true;
  } catch (err) {
    console.error('[VENDAS] Não foi possível preparar a tabela de vendas no banco; nova tentativa em 30 s:', err.message);
    setTimeout(() => start(storeInstance), RETRY_DELAY_MS);
    return false;
  }

  await resyncAll('inicio');
  scheduleFlush(0);
  if (!resyncTimer) {
    resyncTimer = setInterval(() => resyncAll('periodica'), RESYNC_INTERVAL_MS);
    resyncTimer.unref?.();
  }
  return true;
}

// Ao desligar: tenta gravar o que ainda está na fila
async function stop() {
  if (resyncTimer) clearInterval(resyncTimer);
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (ready && pending.size) await flush();
}

module.exports = { start, stop, _pending: pending };
