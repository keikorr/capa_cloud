/**
 * Capaxero Cloud — Vendas ao vivo no Postgres (live_transactions)
 *
 * Toda venda aprovada que o servidor registra depois da importação do histórico é gravada
 * aqui (services/liveSalesSync.js). O JSON do servidor só guarda as últimas 1.000 vendas da
 * rede; esta tabela guarda todas. As rotas de histórico juntam: arquivo importado
 * (transactions) + esta tabela + o JSON, sem duplicar (chave: public_id).
 *
 * Mesma regra do transactions.repo.js: nada de acessar o pool no escopo do módulo.
 */
const fs = require('fs');
const path = require('path');
const { query } = require('../pool');

const DDL_FILE = path.join(__dirname, '..', 'migrations', '004_live_transactions.sql');

// Cria a tabela se ainda não existir (o mesmo SQL da migration 004)
async function ensureLiveSalesTable() {
  await query(fs.readFileSync(DDL_FILE, 'utf8'));
}

function toRow(tx) {
  const amount = tx.paymentMethod === 'Cupom / Gratuidade' ? 0 : Number(tx.amount || 0);
  return {
    public_id: String(tx.publicId || tx.id),
    order_id: tx.orderId || null,
    devno: String(tx.devno),
    status: tx.status || 'APPROVED',
    mode: tx.mode || null,
    mode_label: tx.modeLabel || tx.mode || null,
    amount_cents: Math.max(0, Math.round(amount * 100)),
    payment_method: tx.paymentMethod || null,
    card_brand: tx.cardBrand || null,
    nsu: tx.nsu || null,
    auth_code: tx.authCode || null,
    occurred_at: tx.timestamp || tx.occurredAt || new Date().toISOString(),
    payload: tx
  };
}

/**
 * Grava vendas (uma ou muitas). Venda já gravada é ignorada. Devolve quantas eram novas.
 */
async function saveLiveSales(txs) {
  const seen = new Set();
  const rows = (txs || [])
    .filter(t => t && (t.publicId || t.id) && t.devno)
    .map(toRow)
    .filter(r => {
      if (seen.has(r.public_id)) return false;
      seen.add(r.public_id);
      return true;
    });
  if (!rows.length) return 0;

  const result = await query(
    `INSERT INTO live_transactions (public_id, order_id, devno, status, mode, mode_label, amount_cents,
                                    payment_method, card_brand, nsu, auth_code, occurred_at, payload)
     SELECT public_id, order_id, devno, status, mode, mode_label, amount_cents,
            payment_method, card_brand, nsu, auth_code, occurred_at, payload
     FROM jsonb_to_recordset($1::jsonb) AS x(
       public_id text, order_id text, devno text, status text, mode text, mode_label text,
       amount_cents integer, payment_method text, card_brand text, nsu text, auth_code text,
       occurred_at timestamptz, payload jsonb)
     ON CONFLICT (public_id) DO NOTHING`,
    [JSON.stringify(rows)]
  );
  return result.rowCount;
}

/**
 * Vendas aprovadas gravadas depois de `sinceIso` (null = todas), no mesmo formato do JSON do
 * servidor. `devnos` (array) restringe às máquinas do usuário; null = todas.
 */
async function getLiveSalesSince(sinceIso, devnos = null) {
  if (Array.isArray(devnos) && devnos.length === 0) return [];
  const params = [sinceIso || null];
  let filter = '';
  if (Array.isArray(devnos)) {
    params.push(devnos);
    filter = 'AND devno = ANY($2::text[])';
  }
  const result = await query(
    `SELECT payload FROM live_transactions
     WHERE status = 'APPROVED' AND ($1::timestamptz IS NULL OR occurred_at > $1::timestamptz) ${filter}
     ORDER BY occurred_at DESC`,
    params
  );
  return result.rows.map(r => r.payload);
}

/**
 * Totais das vendas ao vivo que ainda não estão no arquivo importado (para o resumo global).
 */
async function getLiveSalesTotals(sinceIso, devnos = null) {
  if (Array.isArray(devnos) && devnos.length === 0) return { txCount: 0, totalCents: 0 };
  const params = [sinceIso || null];
  let filter = '';
  if (Array.isArray(devnos)) {
    params.push(devnos);
    filter = 'AND l.devno = ANY($2::text[])';
  }
  const result = await query(
    // Sem data informada, o corte é o mesmo do resto do sistema: a última gravação do arquivo
    `SELECT count(*)::bigint AS tx_count, coalesce(sum(l.amount_cents), 0)::bigint AS total_cents
     FROM live_transactions l
     WHERE l.status = 'APPROVED'
       AND l.occurred_at > coalesce($1::timestamptz, (SELECT max(created_at) FROM transactions), '-infinity'::timestamptz) ${filter}
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.public_id = l.public_id)`,
    params
  );
  const row = result.rows[0] || {};
  return { txCount: Number(row.tx_count || 0), totalCents: Number(row.total_cents || 0) };
}

module.exports = { ensureLiveSalesTable, saveLiveSales, getLiveSalesSince, getLiveSalesTotals };
