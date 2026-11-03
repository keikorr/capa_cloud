-- Vendas feitas depois da importação do histórico.
--
-- Até aqui, cada venda nova só existia no JSON do servidor, que guarda as últimas 1.000
-- vendas da rede: as mais antigas eram descartadas e sumiam do Dashboard, dos relatórios
-- e do histórico. Esta tabela guarda todas, para sempre.
--
-- Separada de `transactions` (o arquivo importado) de propósito: `transactions` exige a
-- máquina e o dono cadastrados no Postgres (chaves estrangeiras), e máquinas criadas depois
-- da importação não estão lá. `payload` guarda a venda inteira como o servidor a registrou.
--
-- IF NOT EXISTS: o servidor também cria esta tabela sozinho ao iniciar
-- (services/liveSalesSync.js), então rodar a migration depois é inofensivo.

CREATE TABLE IF NOT EXISTS live_transactions (
  public_id       TEXT PRIMARY KEY,
  order_id        TEXT,
  devno           TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'APPROVED',
  mode            TEXT,
  mode_label      TEXT,
  amount_cents    INTEGER NOT NULL DEFAULT 0,
  payment_method  TEXT,
  card_brand      TEXT,
  nsu             TEXT,
  auth_code       TEXT,
  occurred_at     TIMESTAMPTZ NOT NULL,
  payload         JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS live_transactions_devno_occurred_idx
  ON live_transactions (devno, occurred_at DESC);

CREATE INDEX IF NOT EXISTS live_transactions_occurred_idx
  ON live_transactions (occurred_at DESC);
