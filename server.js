/**
 * Capaxero Cloud — Servidor Principal
 * Telemetria, Pagamentos Cielo, Dashboard em Tempo Real, Autenticação e Camada UPUS IoT
 */

// PRIMEIRO require do processo: popula process.env antes que qualquer módulo leia
// configuração no escopo do módulo. Não mover para baixo.
require('./config/env');

const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');

const store = require('./services/store');
const wsManager = require('./services/websocket');
const liveSalesSync = require('./services/liveSalesSync');
const { requireAdminToken } = require('./middleware/auth');

const authRoutes = require('./routes/auth').router;
const apiRoutes = require('./routes/api');
const cieloRoutes = require('./routes/cielo');
const adminRoutes = require('./routes/admin');
const upusCompatRoutes = require('./routes/upus_compat');

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 3000;

process.on('uncaughtException', (err) => {
  console.error('[SERVER CRASH PREVENTED] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('[SERVER CRASH PREVENTED] Unhandled Rejection:', reason);
});

// CORS: Permite conexões do dashboard web, totens e integrações
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Tratamento de erro para JSON malformatado
app.use((err, req, res, next) => {
  if (err && (err.status === 400 || err instanceof SyntaxError)) {
    return res.status(400).json({ success: false, message: 'JSON malformatado na requisição.' });
  }
  next(err);
});

// Servir arquivos estáticos do Frontend Dashboard (nunca dotfiles como .env)
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'deny' }));

// Log de requisições recebidas (para depuração em tempo real)
app.use((req, res, next) => {
  if (req.path.includes('telemetry') || req.path.includes('totem') || req.path.includes('health')) {
    console.log(`[HTTP ${req.method}] ${req.path} - Origem: ${req.ip}`);
  }
  next();
});

// Rotas de Autenticação e Gestão de Contas (Donos & CRPADMIN)
app.use('/api/v1/auth', authRoutes);
app.use('/auth', authRoutes);

// Rotas da API Capaxero Cloud (V1 e Raiz para máxima resiliência de URL)
app.use('/api/v1', apiRoutes);
app.use('/', apiRoutes);
app.use('/api/v1/payment', cieloRoutes);
app.use('/api/v1/payment/cielo', cieloRoutes);
app.use('/api/v1/cielo', cieloRoutes);
app.use('/api/v1/admin', requireAdminToken);
app.use('/api/v1', adminRoutes);

// Camada de Compatibilidade UPUS IoT (Para o APK original e ferramentas do upusiot_site)
app.use('/upus_APP/app', upusCompatRoutes);

// Middleware de erro (4 argumentos — é isso que faz o Express tratar como error handler,
// não um app.use comum). Sem isto, uma rota síncrona que lança recebia o HTML padrão do
// Express com stack trace, quebrando o contrato {success, message} que todo
// `.then(r => r.json())` do front depende. Não resolve sozinho o perigo de uma rota
// assíncrona que rejeita — Express 4 nunca chama next(err) nesse caso, o handler async
// precisa do próprio try/catch (ver routes/admin.js, rota de histórico por máquina) —
// mas cobre toda rota síncrona existente que ainda não tinha essa rede.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('[HTTP ERRO]', req.method, req.path, err);
  return res.status(500).json({ success: false, message: 'Erro interno no servidor.' });
});

// Rota de Health Check
// Site institucional (landing page). O painel continua em /
app.get(['/conheca', '/conheca/'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'Capaxero Cloud Platform',
    version: '1.3.0',
    database: 'SQLite/Relational Engine',
    compatMode: 'UPUS IoT 3.2.7 + Capaxero Native V1',
    timestamp: new Date().toISOString(),
    totemsConnected: store.getTotemsList().length,
    branchesCount: store.getBranchesList().length
  });
});

// Inicialização do WebSocket Server
wsManager.init(server);

// Watchdog: marca como OFFLINE totens sem heartbeat há mais de 3 minutos (o APK manda
// heartbeat a cada 60s). Cobre o caso de a máquina ser desligada da tomada sem fechar o
// WebSocket de forma limpa — sem isso o painel mostraria "Disponível" para sempre.
const HEARTBEAT_TIMEOUT_MS = 3 * 60 * 1000;
const OFFLINE_CHECK_INTERVAL_MS = 30 * 1000;

// Guarda de reentrância: o corpo é síncrono hoje, mas passa a fazer I/O quando a camada de
// dados virar assíncrona. Sem isso, um tick lento deixaria dois sweeps se sobrepondo sobre
// o mesmo conjunto de totens.
let offlineSweepRunning = false;
const offlineSweepTimer = setInterval(async () => {
  if (offlineSweepRunning) {
    console.warn('[WATCHDOG] Sweep anterior ainda em execução; pulando este ciclo.');
    return;
  }
  offlineSweepRunning = true;
  try {
    const changedDevnos = await store.markStaleTotemsOffline(HEARTBEAT_TIMEOUT_MS);
    if (changedDevnos.length) {
      console.log(`[WATCHDOG] Totens marcados como OFFLINE por timeout de heartbeat: ${changedDevnos.join(', ')}`);
      wsManager.broadcastDashboardUpdate();
    }
  } catch (err) {
    console.error('[WATCHDOG] Falha no sweep de totens offline:', err);
  } finally {
    offlineSweepRunning = false;
  }
}, OFFLINE_CHECK_INTERVAL_MS);

// Garante que os tokens de admin/webhook já apareçam no boot
require('./middleware/auth').getAdminToken();
require('./middleware/auth').getWebhookToken();

// ─────────────────────────────────────────────────────────────────────────────
// DESLIGAMENTO GRACIOSO
//
// Antes não havia handler nenhum: um systemctl restart ou deploy matava o processo no meio
// de uma escrita, e como save() trunca o arquivo no lugar, isso podia deixar o banco JSON
// inválido. Quando a camada de dados virar Postgres, este é também o único lugar onde dá
// para devolver as conexões do pool e drenar a fila de escrita pendente.
// ─────────────────────────────────────────────────────────────────────────────
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[SHUTDOWN] Sinal ${signal} recebido. Encerrando com segurança...`);

  clearInterval(offlineSweepTimer);

  // Grava no Postgres as vendas que ainda estavam na fila
  try {
    await Promise.race([liveSalesSync.stop(), new Promise(resolve => setTimeout(resolve, 5000))]);
  } catch (err) {
    console.error('[SHUTDOWN] Erro ao gravar vendas pendentes:', err);
  }

  // Para de aceitar novas conexões e espera as em andamento terminarem
  const closeHttp = new Promise(resolve => server.close(() => resolve()));

  try {
    await Promise.race([
      Promise.all([closeHttp, wsManager.close()]),
      new Promise(resolve => setTimeout(resolve, 10000))
    ]);
  } catch (err) {
    console.error('[SHUTDOWN] Erro ao encerrar servidores:', err);
  }

  console.log('[SHUTDOWN] Encerrado.');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Inicializa o servidor HTTP
server.listen(PORT, '0.0.0.0', () => {
  // Com DATABASE_URL: grava as vendas novas no Postgres e resgata as que ainda estão no JSON
  liveSalesSync.start(store).catch(err => console.error('[VENDAS] Falha ao iniciar a gravação de vendas:', err.message));
  console.log(`====================================================`);
  console.log(`🏍️  CAPAXERO CLOUD — PLATAFORMA DE TELEMETRIA & IOT`);
  console.log(`====================================================`);
  console.log(`🌐 Servidor Web & Dashboard : http://localhost:${PORT}`);
  console.log(`⚡ Conexão WebSocket        : ws://localhost:${PORT}/ws`);
  console.log(`🔄 Compatibilidade UPUS IoT : http://localhost:${PORT}/upus_APP/app/...`);
  console.log(`📱 Simulador de Totens/Cielo: http://localhost:${PORT}#simulator`);
  console.log(`====================================================`);
});
