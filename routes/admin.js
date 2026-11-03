/**
 * Capaxero Cloud — Rotas Administrativas e de Controle do Dashboard (com RBAC)
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const store = require('../services/store');
const wsManager = require('../services/websocket');
const { getUserFromToken, refreshSessionsForUser, invalidateSessionsForUser } = require('./auth');
const { getDatabaseUrl } = require('../config/db');
const historyRepo = require('../db/repositories/transactions.repo');
const liveSalesRepo = require('../db/repositories/liveSales.repo');
const { APP_DOWNLOAD_DIR, getPublishedRelease, publishRelease, getCurrentManifest } = require('../services/appRelease');

// Configuração de upload de vídeo para a rota de admin
const videoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../public/uploads/videos');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const devno = (req.params.devno || 'totem').replace(/[^a-zA-Z0-9_-]/g, '_');
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${devno}_cleaning_${Date.now()}${ext}`);
  }
});

const videoUpload = multer({
  storage: videoStorage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedExts = /\.(mp4|webm|mov|mkv|avi|m4v)$/i;
    if (allowedExts.test(file.originalname) || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Formato de vídeo inválido. Permitidos: .mp4, .webm, .mov, etc.'));
    }
  }
});

// Configuração de upload do APK do totem (botão "Publicar nova versão" do painel).
// Nome de arquivo inclui o versionCode para nunca colidir com a versão anterior enquanto o
// upload ainda está em andamento — publishRelease() só troca o manifesto depois de gravado.
const apkStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(APP_DOWNLOAD_DIR)) {
      fs.mkdirSync(APP_DOWNLOAD_DIR, { recursive: true });
    }
    cb(null, APP_DOWNLOAD_DIR);
  },
  filename: (req, file, cb) => {
    // Não dá para usar req.body.versionCode aqui: multer processa o multipart na ordem em que
    // os campos chegam, e o streaming do arquivo pode começar antes do body ser parseado (foi
    // exatamente o que aconteceu testando com curl -F "apk=@..." antes de -F "versionCode=...").
    // A versão em si vive só no manifesto (app-version.json) — o nome do arquivo só precisa
    // ser único, então timestamp + o nome original resolve sem depender de ordem de campos.
    cb(null, `capaxero-totem-${Date.now()}${path.extname(file.originalname) || '.apk'}`);
  }
});

const apkUpload = multer({
  storage: apkStorage,
  limits: { fileSize: 250 * 1024 * 1024 }, // Até 250 MB
  fileFilter: (req, file, cb) => {
    if (/\.apk$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Formato inválido. Envie um arquivo .apk.'));
    }
  }
});

/**
 * Confere o formato das credenciais Cielo E-commerce antes de gravar.
 *
 * O Merchant ID da Cielo é um GUID (8-4-4-4-12, 32 dígitos hexadecimais). Um caractere a
 * menos faz a API responder "MerchantId is required" no momento do pagamento — erro que não
 * aparece para quem cadastrou. A Merchant Key emitida pela Cielo tem 40 caracteres.
 * Devolve null quando está tudo certo, ou a mensagem de erro.
 */
const CIELO_GUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateEcommerceCredentials(cielo) {
  if (!cielo || typeof cielo !== 'object') return null;

  const merchantId = (cielo.ecommerceMerchantId || '').trim();
  const merchantKey = (cielo.ecommerceMerchantKey || '').trim();

  if (merchantId && !CIELO_GUID_REGEX.test(merchantId)) {
    const digits = merchantId.replace(/-/g, '').length;
    return `Merchant ID da Cielo inválido: "${merchantId}". ` +
      `Deve ser um GUID no formato 8-4-4-4-12 (32 caracteres hexadecimais); ` +
      `o valor informado tem ${digits}. Copie novamente do portal da Cielo.`;
  }

  if (merchantId && !merchantKey) {
    return 'Informe também a Merchant Key da Cielo para esta máquina.';
  }

  if (merchantKey && merchantKey.length < 20) {
    return `Merchant Key da Cielo parece incompleta (${merchantKey.length} caracteres). ` +
      'A chave emitida pela Cielo costuma ter 40 caracteres.';
  }

  return null;
}

/**
 * Confere o formato das credenciais Cielo Conecta (cartão presente) antes de gravar.
 *
 * Mesmo motivo do validador de E-commerce acima: um Client ID truncado só se manifesta na
 * hora da venda, como um 401 da Cielo na frente do cliente, e nunca para quem cadastrou.
 * O Client ID do Conecta é um GUID, igual ao Merchant ID — daí o regex compartilhado.
 *
 * Devolve null quando está tudo certo, ou a mensagem de erro.
 */
const CONECTA_ENVIRONMENTS = ['Sandbox', 'Homologacao', 'Producao'];

function validateConectaCredentials(cielo) {
  if (!cielo || typeof cielo !== 'object') return null;

  const clientId = (cielo.conectaClientId || '').trim();
  const clientSecret = (cielo.conectaClientSecret || '').trim();
  const subMerchantId = (cielo.conectaSubordinatedMerchantId || '').trim();
  const terminalId = (cielo.conectaTerminalId || '').trim();
  const environment = (cielo.conectaEnvironment || '').trim();

  if (environment && !CONECTA_ENVIRONMENTS.includes(environment)) {
    return `Ambiente Cielo Conecta inválido: "${environment}". ` +
      `Use ${CONECTA_ENVIRONMENTS.join(', ')}.`;
  }

  if (clientId && !CIELO_GUID_REGEX.test(clientId)) {
    const digits = clientId.replace(/-/g, '').length;
    return `Client ID do Cielo Conecta inválido: "${clientId}". ` +
      `Deve ser um GUID no formato 8-4-4-4-12 (32 caracteres hexadecimais); ` +
      `o valor informado tem ${digits}. Copie novamente do portal da Cielo.`;
  }

  if (clientId && !clientSecret) {
    return 'Informe também o Client Secret do Cielo Conecta para esta máquina.';
  }

  if (clientSecret && !clientId) {
    return 'Informe também o Client ID do Cielo Conecta para esta máquina.';
  }

  // Sem o Subordinated Merchant ID a Cielo recusa tanto a baixa de parâmetros quanto a
  // autorização — ele vai no Payment de /1/physicalSales e na URL de /initialization.
  if (clientId && !subMerchantId) {
    return 'Informe o Subordinated Merchant ID do Cielo Conecta para esta máquina.';
  }

  // Terminal lógico: 8 dígitos numéricos (ex.: "00000001").
  if (terminalId && !/^\d{8}$/.test(terminalId)) {
    return `Terminal ID do Cielo Conecta inválido: "${terminalId}". ` +
      'O terminal lógico tem 8 dígitos numéricos (ex.: 00000001).';
  }

  if (clientId && !terminalId) {
    return 'Informe o Terminal ID do Cielo Conecta para esta máquina.';
  }

  const timeout = cielo.conectaCardTimeoutSeconds;
  if (timeout !== undefined && timeout !== null && timeout !== '') {
    const seconds = Number(timeout);
    if (!Number.isFinite(seconds) || seconds < 15 || seconds > 300) {
      return `Timeout do cartão inválido: "${timeout}". Informe um valor entre 15 e 300 segundos.`;
    }
  }

  return null;
}

// Middleware auxiliar para extrair o usuário autenticado
function extractUser(req) {
  const token = req.headers.authorization || req.query.token;
  return getUserFromToken(token);
}

/**
 * Guarda para as rotas de atualização remota do APK.
 *
 * Não usa o idioma `user && user.role !== 'CRPADMIN'` do resto do arquivo de propósito: nesse
 * idioma, uma requisição SEM token nenhum passa pela checagem (user é null, "user &&" já é
 * falso) e é tratada como CRPADMIN — inofensivo para as rotas existentes porque
 * requireAdminToken (middleware/auth.js) já protegia /api/v1/admin/* antes de chegar aqui, mas
 * hoje esse middleware é um no-op. Publicar um APK ou empurrar uma instalação para uma máquina
 * física é perigoso demais para herdar esse buraco: aqui exigimos usuário autenticado de fato.
 * Devolve null quando autorizado; caso contrário já escreve a resposta 401/403 e devolve o erro.
 */
function requireCrpAdmin(req, res) {
  const user = extractUser(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Autenticação necessária.' });
    return null;
  }
  if (user.role !== 'CRPADMIN') {
    res.status(403).json({ success: false, message: 'Acesso negado. Apenas o perfil CRPADMIN pode gerenciar atualizações do aplicativo.' });
    return null;
  }
  return user;
}

const PERMISSION_LABELS = {
  viewRevenue: 'ver faturamento',
  remoteCommands: 'enviar comandos remotos',
  configureMachine: 'configurar máquinas',
  couponsMaintenance: 'gerenciar cupons e manutenção'
};

/**
 * Guarda das ações que o dono pode liberar para funcionários. Exige usuário autenticado
 * (401 sem token) — sem isso, um funcionário sem a permissão poderia simplesmente omitir o
 * token e cair no idioma `user && ...`, que trata chamada anônima como liberada.
 * Com `devno`, também confere se a máquina está entre as que o usuário enxerga.
 * Devolve o usuário quando autorizado; caso contrário já responde 401/403 e devolve null.
 */
function requirePermission(req, res, perm, devno) {
  const user = extractUser(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Autenticação necessária.' });
    return null;
  }
  if (!store.hasPermission(user, perm)) {
    res.status(403).json({ success: false, message: `Acesso negado. Seu perfil não tem permissão para ${PERMISSION_LABELS[perm] || perm}.` });
    return null;
  }
  if (devno && !store.canUserSeeTotem(user, devno)) {
    res.status(403).json({ success: false, message: 'Acesso negado a esta máquina.' });
    return null;
  }
  return user;
}

/**
 * Leitura de faturamento: funcionário sem "ver faturamento" recebe 403; dono, admin e
 * chamadas sem token seguem como antes (o painel sempre manda token nessas rotas).
 */
function denyRevenueToEmployee(req, res) {
  const user = extractUser(req);
  if (user && !store.hasPermission(user, 'viewRevenue')) {
    res.status(403).json({ success: false, message: 'Acesso negado. Seu perfil não tem permissão para ver faturamento.' });
    return true;
  }
  return false;
}

/**
 * Ações que funcionário nunca faz (locais, realocação, criar/excluir máquina...).
 * Não muda nada para donos e admin — só barra o perfil EMPLOYEE.
 */
function blockEmployee(req, res) {
  const user = extractUser(req);
  if (user && user.role === 'EMPLOYEE') {
    res.status(403).json({ success: false, message: 'Acesso negado. Esta ação não está disponível para funcionários.' });
    return true;
  }
  return false;
}

/**
 * GET /api/v1/admin/stats
 * Retorna as estatísticas consolidadas (filtradas por dono se for OWNER)
 */
router.get('/admin/stats', (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);
  return res.json({
    success: true,
    data: store.getStats(user)
  });
});

/**
 * GET /api/v1/admin/history-summary
 * Retorna o faturamento e ciclos vitais globais oficiais a partir do histórico do PostgreSQL
 */
router.get('/admin/history-summary', async (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);

  // Em desenvolvimento local o armazenamento oficial é o JSON em memória/arquivo.
  // Não tente abrir o PostgreSQL nesse modo: além de gerar 500, isso polui o console e
  // fazia o dashboard parecer instável mesmo quando os dados locais estavam disponíveis.
  if (!getDatabaseUrl()) {
    const transactions = (store.getTransactions(20000, user) || [])
      .filter(transaction => transaction.status === 'APPROVED');
    const totalCents = transactions.reduce(
      (sum, transaction) => sum + Math.round(Number(transaction.amount || 0) * 100),
      0
    );
    return res.json({
      success: true,
      source: 'live',
      data: {
        txCount: transactions.length,
        totalCents,
        dailyCycles: buildDailyCycles(transactions)
      }
    });
  }

  try {
    const data = await historyRepo.getGlobalHistorySummary(user);
    try {
      const live = await liveSalesRepo.getLiveSalesTotals(data.importedAt || null, visibleDevnos(user));
      data.txCount += live.txCount;
      data.totalCents += live.totalCents;
    } catch (err) {
      console.error('[VENDAS] Resumo global sem as vendas gravadas no banco:', err.message);
    }
    return res.json({ success: true, data });
  } catch (error) {
    console.error('[API] Erro ao buscar resumo histórico global:', error);
    return res.status(500).json({ success: false, error: 'Erro ao buscar dados do histórico.' });
  }
});

/**
 * GET /api/v1/admin/branches
 * Lista todas as filiais
 */
router.get('/admin/branches', (req, res) => {
  return res.json({
    success: true,
    data: store.getBranchesList()
  });
});

/**
 * GET /api/v1/admin/depots
 * Lista todos os pontos de instalação (depots) com métricas
 */
router.get('/admin/depots', (req, res) => {
  const user = extractUser(req);
  let depots = store.getDepotsList(user);
  if (user && !store.hasPermission(user, 'viewRevenue')) {
    depots = depots.map(d => ({ ...d, revenueToday: 0 }));
  }
  return res.json({
    success: true,
    data: depots
  });
});

/**
 * POST /api/v1/admin/depots
 * Cadastra um novo ponto de instalação (local)
 */
router.post('/admin/depots', (req, res) => {
  if (blockEmployee(req, res)) return;
  const depot = store.addDepot(req.body || {});
  wsManager.broadcastDashboardUpdate();
  return res.json({ success: true, message: 'Local cadastrado com sucesso.', data: depot });
});

/**
 * DELETE /api/v1/admin/depots/:depotno
 * Exclui um ponto de instalação
 */
router.delete('/admin/depots/:depotno', (req, res) => {
  if (blockEmployee(req, res)) return;
  const { depotno } = req.params;

  const depots = store.getDepotsList();
  const depot = depots.find(d => d.depotno === depotno);
  if (!depot) {
    return res.status(404).json({ success: false, message: 'Local não encontrado.' });
  }
  if (depot.totemCount > 0) {
    return res.status(400).json({
      success: false,
      message: depot.totemCount === 1
        ? 'Este local tem uma máquina alocada. Realoque a estação para outro local antes de excluir.'
        : `Este local tem ${depot.totemCount} máquinas alocadas. Realoque as estações para outro local antes de excluir.`
    });
  }

  const deleted = store.deleteDepot(depotno);
  if (!deleted) {
    return res.status(404).json({ success: false, message: 'Local não encontrado.' });
  }
  wsManager.broadcastDashboardUpdate();
  return res.json({ success: true, message: 'Local excluído com sucesso.' });
});

/**
 * PUT /api/v1/admin/totems/:devno/relocate
 * Move um totem para um novo ponto de instalação (depot)
 */
router.put('/admin/totems/:devno/relocate', (req, res) => {
  if (blockEmployee(req, res)) return;
  const { devno } = req.params;
  const { depotno } = req.body;

  if (!depotno) {
    return res.status(400).json({ success: false, message: 'Campo "depotno" é obrigatório.' });
  }

  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  const result = store.relocateTotem(devno, depotno);
  if (!result) {
    return res.status(404).json({ success: false, message: 'Local de destino não encontrado.' });
  }

  wsManager.broadcastDashboardUpdate();
  return res.json({ success: true, message: 'Estação realocada com sucesso.', data: result.totem });
});

/**
 * PUT /api/v1/admin/totems/:devno/owner
 * PUT /api/v1/admin/totems/:devno/transfer
 * Altera titularidade do totem (Exclusivo para CRPADMIN)
 */
const handleOwnerTransfer = (req, res) => {
  const user = extractUser(req);
  if (user && user.role !== 'CRPADMIN') {
    return res.status(403).json({ success: false, message: 'Acesso negado. Apenas o perfil CRPADMIN pode alterar o dono da máquina.' });
  }

  const { devno } = req.params;
  const target = req.body.owner || req.body.owner_id || req.body.targetUserId || req.body.userId || req.body.target;

  if (!target) {
    return res.status(400).json({ success: false, message: 'O novo dono ou ID do usuário é obrigatório.' });
  }

  try {
    const updated = store.transferTotemOwner(devno, target);
    wsManager.broadcastDashboardUpdate();
    return res.json({
      success: true,
      message: `Máquina ${devno} reatribuída para "${updated.owner}" com sucesso!`,
      data: updated
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

router.put('/admin/totems/:devno/owner', handleOwnerTransfer);
router.put('/admin/totems/:devno/transfer', handleOwnerTransfer);

/**
 * GET /api/v1/admin/owners
 * Lista os donos de máquina cadastrados
 */
router.get('/admin/owners', (req, res) => {
  return res.json({ success: true, data: store.getOwnersList() });
});

/**
 * GET /api/v1/admin/users
 * Exclusivo para CRPADMIN: lista todos os usuários/donos cadastrados com suas máquinas
 */
router.get('/admin/users', (req, res) => {
  const user = extractUser(req);
  if (user && user.role !== 'CRPADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Acesso negado. Apenas o perfil CRPADMIN pode listar todos os cadastros.'
    });
  }

  return res.json({
    success: true,
    data: store.getUsersList()
  });
});

/**
 * PUT /api/v1/admin/users/:id
 * Exclusivo para CRPADMIN: edita os dados cadastrais de qualquer dono (nome, CNPJ, e-mail,
 * telefone, empresa, tipo de vínculo — franqueado ou máquina própria — e senha opcional)
 */
router.put('/admin/users/:id', (req, res) => {
  const user = extractUser(req);
  if (user && user.role !== 'CRPADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Acesso negado. Apenas o perfil CRPADMIN pode editar cadastros.'
    });
  }

  const { id } = req.params;
  const { responsible_name, cnpj, email, phone, company_name, franchiseType, password } = req.body;

  try {
    const updated = store.updateUserProfile(id, {
      responsible_name,
      cnpj,
      email,
      phone,
      company_name,
      franchiseType,
      password
    });
    // getUserFromToken lê da sessão, não do banco: sincroniza o snapshot do usuário editado
    refreshSessionsForUser(id, updated);
    wsManager.broadcastDashboardUpdate();
    return res.json({ success: true, message: 'Cadastro atualizado com sucesso.', data: updated });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * DELETE /api/v1/admin/users/:id
 * Exclusivo para CRPADMIN: exclui um usuário/dono
 */
router.delete('/admin/users/:id', (req, res) => {
  const user = extractUser(req);
  if (user && user.role !== 'CRPADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Acesso negado. Apenas o perfil CRPADMIN pode excluir cadastros.'
    });
  }

  const { id } = req.params;
  try {
    const deleted = store.deleteUser(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado.' });
    }
    // Derruba as sessões da conta excluída — antes o token deixava de resolver sozinho,
    // porque getUserFromToken consultava o banco a cada requisição
    invalidateSessionsForUser(id);
    wsManager.broadcastDashboardUpdate();
    return res.json({ success: true, message: 'Usuário excluído com sucesso.' });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * Quem gerencia funcionários: o Super Admin (todos) e o dono de Máquina Própria (só os dele).
 * Com `employee`, confere também se aquele funcionário é do dono que está pedindo.
 * Devolve o usuário quando autorizado; caso contrário já responde e devolve null.
 */
function requireEmployeeManager(req, res, employee) {
  const user = extractUser(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Autenticação necessária.' });
    return null;
  }
  if (user.role === 'CRPADMIN') return user;

  // Lê o cadastro atual (não o snapshot da sessão): o vínculo pode ter mudado agora há pouco
  const fresh = store.getUserById(user.id);
  if (!fresh || fresh.role !== 'OWNER' || fresh.franchiseType !== 'PROPRIA') {
    res.status(403).json({ success: false, message: 'Apenas donos com vínculo de Máquina Própria podem gerenciar funcionários.' });
    return null;
  }
  if (employee && employee.employerId !== user.id) {
    res.status(404).json({ success: false, message: 'Funcionário não encontrado.' });
    return null;
  }
  return user;
}

/**
 * GET /api/v1/admin/employees
 * Dono de Máquina Própria: os próprios funcionários. CRPADMIN: todos (?ownerId= filtra).
 */
router.get('/admin/employees', (req, res) => {
  const user = requireEmployeeManager(req, res);
  if (!user) return;
  const ownerId = user.role === 'CRPADMIN' ? (req.query.ownerId || null) : user.id;
  return res.json({ success: true, data: store.getEmployees(ownerId) });
});

/**
 * POST /api/v1/admin/employees
 * Cadastra um funcionário. O dono cria para si; o CRPADMIN informa `ownerId`.
 */
router.post('/admin/employees', (req, res) => {
  const user = requireEmployeeManager(req, res);
  if (!user) return;
  const body = req.body || {};
  const ownerId = user.role === 'CRPADMIN' ? body.ownerId : user.id;
  if (!ownerId) {
    return res.status(400).json({ success: false, message: 'Escolha o dono do funcionário.' });
  }

  try {
    const employee = store.createEmployee(ownerId, body);
    wsManager.broadcastDashboardUpdate();
    return res.json({ success: true, message: 'Funcionário cadastrado com sucesso!', data: employee });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * PUT /api/v1/admin/employees/:id
 * Edita dados, senha, máquinas liberadas, permissões e ativo/inativo.
 */
router.put('/admin/employees/:id', (req, res) => {
  const employee = store.getEmployeeRaw(req.params.id);
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Funcionário não encontrado.' });
  }
  if (!requireEmployeeManager(req, res, employee)) return;

  try {
    const updated = store.updateEmployee(employee.id, req.body || {});
    // A sessão guarda máquinas e permissões: atualiza para valer já na próxima requisição
    refreshSessionsForUser(employee.id, store.getEmployeeRaw(employee.id));
    wsManager.broadcastDashboardUpdate();
    return res.json({ success: true, message: 'Funcionário atualizado com sucesso.', data: updated });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * DELETE /api/v1/admin/employees/:id
 */
router.delete('/admin/employees/:id', (req, res) => {
  const employee = store.getEmployeeRaw(req.params.id);
  if (!employee) {
    return res.status(404).json({ success: false, message: 'Funcionário não encontrado.' });
  }
  if (!requireEmployeeManager(req, res, employee)) return;

  store.deleteEmployee(employee.id);
  invalidateSessionsForUser(employee.id);
  wsManager.broadcastDashboardUpdate();
  return res.json({ success: true, message: 'Funcionário excluído com sucesso.' });
});

/**
 * GET /api/v1/admin/income-report
 * Relatório financeiro detalhado por local e últimos 7 dias (com RBAC)
 */
router.get('/admin/income-report', (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);
  return res.json({
    success: true,
    data: store.getIncomeReport(user)
  });
});

/**
 * GET /api/v1/admin/totems
 * Lista todos os totens registrados (filtrados por dono para perfil OWNER)
 */
router.get('/admin/totems', (req, res) => {
  const user = extractUser(req);
  let totems = store.getTotemsList(user);
  // Funcionário sem "ver faturamento" enxerga o status, mas não os valores do dia
  if (user && !store.hasPermission(user, 'viewRevenue')) {
    totems = totems.map(t => ({ ...t, revenueToday: 0 }));
  }
  return res.json({
    success: true,
    data: totems
  });
});

/**
 * POST /api/v1/admin/totems
 * Cadastra um novo totem/estação na plataforma
 */
router.post('/admin/totems', (req, res) => {
  if (blockEmployee(req, res)) return;
  const user = extractUser(req);
  const data = req.body || {};

  const devno = (data.devno || data.totemId || '').trim().toUpperCase();
  if (!devno) {
    return res.status(400).json({ success: false, message: 'Código de Série / DevNo do totem é obrigatório.' });
  }

  // Define dono padrão caso não especificado
  if (!data.owner_id && user) {
    data.owner_id = user.id;
    data.owner = user.responsible_name || user.username;
  }

  const totem = store.upsertTotem({
    ...data,
    devno
  });

  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: `Estação ${devno} cadastrada com sucesso!`,
    data: totem
  });
});

/**
 * DELETE /api/v1/admin/totems/:devno
 * Exclui um totem registrado
 */
router.delete('/admin/totems/:devno', (req, res) => {
  if (blockEmployee(req, res)) return;
  const user = extractUser(req);
  const { devno } = req.params;

  if (user && !store.canUserSeeTotem(user, devno)) {
    return res.status(403).json({ success: false, message: 'Você não tem permissão para excluir esta máquina.' });
  }

  const deleted = store.deleteTotem(devno);

  if (!deleted) {
    return res.status(404).json({ success: false, message: 'Máquina não encontrada.' });
  }

  wsManager.broadcastDashboardUpdate();
  return res.json({ success: true, message: `Estação ${devno} excluída com sucesso.` });
});

/**
 * PUT /api/v1/admin/totems/:devno/config
 * Atualiza as configurações de preço, tempo e credenciais Cielo de um totem
 * (Apenas CRPADMIN pode alterar Merchant ID e Merchant Key)
 */
router.put('/admin/totems/:devno/config', (req, res) => {
  const { devno } = req.params;
  const user = requirePermission(req, res, 'configureMachine', devno);
  if (!user) return;
  const userRole = user.role;

  const configData = req.body;

  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  // Credencial E-commerce malformada era aceita sem reclamar e só falhava na hora da
  // cobrança, como um "MerchantId is required" da Cielo que ninguém via. Melhor recusar
  // aqui, com o operador ainda olhando para o campo.
  const cieloError = validateEcommerceCredentials(configData.cielo)
    || validateConectaCredentials(configData.cielo);
  if (cieloError) {
    return res.status(400).json({ success: false, message: cieloError });
  }

  const updatedTotem = store.updateTotemConfig(devno, configData, userRole);

  // Envia comando de atualização de configuração para o totem conectado
  wsManager.sendCommandToTotem(devno, 'CONFIG_UPDATED', {
    config: updatedTotem.config,
    modes: updatedTotem.config.modes,
    paymentMethods: updatedTotem.config.paymentMethods
  });
  wsManager.sendCommandToTotem(devno, 'RELOAD_CONFIG', {});
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Configurações atualizadas e persistidas no banco com sucesso.',
    data: updatedTotem.config
  });
});

/**
 * POST /api/v1/admin/totems/:devno/video
 * Upload de vídeo personalizado para exibição durante a higienização da máquina
 */
router.post('/admin/totems/:devno/video', videoUpload.single('video'), (req, res) => {
  const { devno } = req.params;
  if (!requirePermission(req, res, 'configureMachine', devno)) return;
  let videoUrl = null;

  if (req.file) {
    videoUrl = `/uploads/videos/${req.file.filename}`;
  } else if (req.body && req.body.videoUrl) {
    videoUrl = req.body.videoUrl.trim();
  }

  if (!videoUrl) {
    return res.status(400).json({ success: false, message: 'Nenhum arquivo de vídeo ou URL fornecido.' });
  }

  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  const updatedTotem = store.updateTotemConfig(devno, { cleaningVideoUrl: videoUrl }, 'CRPADMIN');

  // Envia comando de atualização de vídeo para o totem conectado
  wsManager.sendCommandToTotem(devno, 'CLEANING_VIDEO_UPDATED', { videoUrl });
  wsManager.sendCommandToTotem(devno, 'CONFIG_UPDATED', {
    config: updatedTotem.config,
    cleaningVideoUrl: videoUrl
  });
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Vídeo de higienização enviado e vinculado à máquina com sucesso!',
    data: {
      devno,
      videoUrl,
      config: updatedTotem.config
    }
  });
});

/**
 * DELETE /api/v1/admin/totems/:devno/video
 * Remove o vídeo customizado da máquina e restaura a animação padrão
 */
router.delete('/admin/totems/:devno/video', (req, res) => {
  const { devno } = req.params;
  if (!requirePermission(req, res, 'configureMachine', devno)) return;
  const totem = store.getTotem(devno);

  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  if (totem.config && totem.config.cleaningVideoUrl) {
    const oldUrl = totem.config.cleaningVideoUrl;
    if (oldUrl.startsWith('/uploads/videos/')) {
      const filePath = path.join(__dirname, '../public', oldUrl);
      if (fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (_) {}
      }
    }
  }

  const updatedTotem = store.updateTotemConfig(devno, { cleaningVideoUrl: null }, 'CRPADMIN');
  wsManager.sendCommandToTotem(devno, 'CLEANING_VIDEO_UPDATED', { videoUrl: null });
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Vídeo customizado removido. Máquina restaurada para a animação padrão.',
    data: { devno, videoUrl: null }
  });
});

/**
 * POST /api/v1/admin/remote-command
 * Envia um comando remoto para a estação Capaxero via WebSocket
 */
router.post('/admin/remote-command', (req, res) => {
  const { devno, command, params } = req.body;
  if (!requirePermission(req, res, 'remoteCommands', devno)) return;

  if (!devno || !command) {
    return res.status(400).json({
      success: false,
      message: 'Campos "devno" e "command" são obrigatórios.'
    });
  }

  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  let actionDescription = '';

  switch (command) {
    case 'UNLOCK_DOOR':
      totem.doorLocked = false;
      actionDescription = 'Comando de destravamento de porta emitido.';
      break;

    case 'LOCK_DOOR':
      totem.doorLocked = true;
      actionDescription = 'Porta travada com sucesso.';
      break;

    case 'TOGGLE_MAINTENANCE':
      totem.status = totem.status === 'MAINTENANCE' ? 'IDLE' : 'MAINTENANCE';
      actionDescription = `Status do totem alterado para ${totem.status}.`;
      break;

    case 'TEST_RELAYS':
      actionDescription = 'Sequência de teste de relés e atuadores disparada.';
      break;

    case 'TEST_FOGGER_SMOKE':
      actionDescription = 'Teste de disparo da névoa atomizada (fogger) acionado por 5s.';
      break;

    case 'PURGE_DUCTS':
      actionDescription = 'Válvula de limpeza e purga de dutos acionada (0x79).';
      break;

    case 'START_REMOTE_CLEANING':
      totem.status = 'CLEANING';
      totem.doorLocked = true;
      totem.currentCycle = {
        mode: (params && params.mode) || 'INTERMEDIARIA',
        step: '🟣 FASE 1/4: ESTERILIZAÇÃO UV-C',
        stepIndex: 1,
        totalSteps: 4,
        elapsedSeconds: 0,
        totalSeconds: 420,
        progressPercent: 10
      };
      actionDescription = 'Ciclo de higienização disparado remotamente.';
      break;

    case 'EMERGENCY_STOP':
      totem.status = 'IDLE';
      totem.currentCycle = null;
      totem.doorLocked = false;
      actionDescription = 'Parada de emergência executada. Exaustão preventiva acionada e porta liberada.';
      break;

    case 'REFILL_FLUIDS':
      totem.liquidLevelPercent = 100;
      store.getAlerts().forEach(a => {
        if (a.devno === devno && a.type === 'LOW_LIQUID') {
          store.resolveAlert(a.id);
        }
      });
      actionDescription = 'Tanques de sanitizante e fragrância reabastecidos para 100%.';
      break;

    default:
      actionDescription = `Comando '${command}' encaminhado ao totem.`;
  }

  const wsResult = wsManager.sendCommandToTotem(devno, command, params || {});
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: actionDescription,
    data: {
      devno,
      command,
      totemStatus: totem.status,
      doorLocked: totem.doorLocked,
      deliveredOnline: wsResult.deliveredOnline
    }
  });
});

/**
 * POST /api/v1/admin/app/apk
 * Publica uma nova versão do APK do totem (upload pelo painel). Substitui o processo manual
 * documentado em public/downloads/README.md — copiar o arquivo por SSH e editar o JSON à mão.
 */
router.post('/admin/app/apk', (req, res) => {
  if (!requireCrpAdmin(req, res)) return;

  apkUpload.single('apk')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Nenhum arquivo .apk enviado.' });
    }

    const versionCode = Number(req.body.versionCode);
    const versionName = String(req.body.versionName || '').trim();

    const cleanup = () => { try { fs.unlinkSync(req.file.path); } catch (_) {} };

    if (!Number.isInteger(versionCode) || versionCode <= 0) {
      cleanup();
      return res.status(400).json({ success: false, message: 'Campo "versionCode" é obrigatório e deve ser um inteiro positivo.' });
    }
    if (!versionName) {
      cleanup();
      return res.status(400).json({ success: false, message: 'Campo "versionName" é obrigatório.' });
    }

    // versionCode só cresce — publicar um número igual ou menor faz o totem ignorar a versão
    // nova (é assim que ele decide se atualiza), então rejeitar aqui evita o upload inútil.
    const current = getCurrentManifest();
    if (current && versionCode <= Number(current.versionCode || 0)) {
      cleanup();
      return res.status(409).json({
        success: false,
        message: `versionCode ${versionCode} não é maior que o já publicado (${current.versionCode}). O totem ignoraria esta versão.`
      });
    }

    const oldApkFile = current?.apkFile;

    publishRelease({
      versionCode,
      versionName,
      notes: req.body.notes || '',
      apkFile: req.file.filename
    });

    // Remove o binário anterior para não acumular ~50MB por versão publicada — só depois que
    // o manifesto novo já aponta para o arquivo recém-gravado.
    if (oldApkFile && oldApkFile !== req.file.filename) {
      const oldPath = path.join(APP_DOWNLOAD_DIR, oldApkFile);
      if (fs.existsSync(oldPath)) {
        try { fs.unlinkSync(oldPath); } catch (_) {}
      }
    }

    try {
      const release = await getPublishedRelease(req);
      return res.json({ success: true, message: `Versão ${versionName} (${versionCode}) publicada com sucesso.`, data: release });
    } catch (releaseErr) {
      return res.status(500).json({ success: false, message: releaseErr.message });
    }
  });
});

/**
 * POST /api/v1/admin/totems/:devno/update-app
 * Dispara a atualização remota do APK numa máquina específica: envia à Cloudflare/WS o comando
 * APP_UPDATE com a versão publicada (services/appRelease.js). O totem decide sozinho se instala
 * (versionCode maior) e quando (só com a máquina ociosa) — ver APK-Capaxero core/update/.
 */
router.post('/admin/totems/:devno/update-app', async (req, res) => {
  if (!requireCrpAdmin(req, res)) return;

  const { devno } = req.params;
  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  let release;
  try {
    release = await getPublishedRelease(req);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }

  const wsResult = wsManager.sendCommandToTotem(devno, 'APP_UPDATE', release);

  // sendCommandToTotem nunca falha por si só — devolve deliveredOnline:false quando o totem
  // não tem socket aberto (services/websocket.js). Diferente do /remote-command genérico, aqui
  // devolvemos erro de verdade: mandar o operador acreditar que uma atualização foi entregue a
  // uma máquina offline é pior do que avisar e deixar ele tentar de novo mais tarde.
  if (!wsResult.deliveredOnline) {
    return res.status(409).json({
      success: false,
      message: `Totem ${devno} está offline. A atualização não pôde ser entregue — tente novamente quando a máquina estiver conectada.`
    });
  }

  store.upsertTotem({
    devno,
    pendingAppUpdate: {
      versionCode: release.versionCode,
      versionName: release.versionName,
      requestedAt: new Date().toISOString(),
      requestedBy: (req.headers.authorization || req.query.token) ? extractUser(req)?.username : null
    }
  });
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: `Atualização para ${release.versionName} (${release.versionCode}) enviada ao totem ${devno}.`,
    data: { devno, release }
  });
});

/**
 * GET /api/v1/admin/transactions
 * Histórico de transações com filtros
 */
router.get('/admin/transactions', (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);
  const limit = parseInt(req.query.limit) || 50;
  return res.json({
    success: true,
    data: store.getTransactions(limit, user)
  });
});

function transactionKey(t) {
  return String(t.publicId || t.id || t.orderId || `${t.devno}|${t.timestamp || t.occurredAt}|${t.amount ?? t.amountCents}|${t.mode || ''}`);
}

function liveTransactionPayload(t) {
  return {
    id: t.id || null,
    publicId: t.publicId || t.id || null,
    orderId: t.orderId || null,
    devno: t.devno,
    totemName: t.totemName || null,
    mode: t.mode || t.modeLabel || null,
    modeLabel: t.modeLabel || t.mode || null,
    amount: Number(t.paymentMethod === 'Cupom / Gratuidade' ? 0 : (t.amount || 0)),
    paymentMethod: t.paymentMethod || null,
    cardBrand: t.cardBrand || null,
    timestamp: t.timestamp || t.occurredAt,
    status: 'APPROVED'
  };
}

function archivedTransactionPayload(t) {
  return {
    publicId: t.publicId,
    orderId: t.orderId,
    devno: t.devno,
    mode: t.mode,
    modeLabel: t.modeLabel,
    amount: Number(t.amountCents || 0) / 100,
    paymentMethod: t.paymentMethod,
    cardBrand: t.cardBrand || null,
    timestamp: t.occurredAt,
    status: 'APPROVED'
  };
}

/**
 * GET /api/v1/admin/dashboard-history
 * Fonte única do painel: arquivo relacional + vendas criadas depois da importação.
 * O corte pela data de importação impede que fixtures antigas do JSON contaminem os
 * gráficos; a chave estável impede duplicidade durante uma migração/reimportação.
 */
router.get('/admin/dashboard-history', async (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Sessão expirada. Entre novamente.' });
  }

  try {
    if (!getDatabaseUrl()) {
      return res.json({ success: true, source: 'live', data: store.getTransactions(20000, user) });
    }

    const archived = await historyRepo.getDashboardHistory(user);
    const importedAtMs = archived.importedAt ? new Date(archived.importedAt).getTime() : 0;
    const archivedRows = archived.transactions.map(archivedTransactionPayload);
    const seen = new Set(archivedRows.map(transactionKey));
    const recentRows = (await getRecentSales(user, archived.importedAt))
      .filter(t => new Date(t.timestamp).getTime() > importedAtMs)
      .map(liveTransactionPayload)
      .filter(t => {
        const key = transactionKey(t);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    const data = [...recentRows, ...archivedRows]
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return res.json({
      success: true,
      source: 'history+live',
      importedAt: archived.importedAt,
      data
    });
  } catch (error) {
    console.error('[API] Erro ao montar histórico consolidado do dashboard:', error);
    return res.json({ success: true, source: 'live-fallback', data: store.getTransactions(20000, user) });
  }
});

// Máquinas que o usuário enxerga (null = todas, para o admin)
function visibleDevnos(user) {
  if (!user || user.role === 'CRPADMIN') return null;
  return store.getTotemsList(user).map(t => t.devno);
}

/**
 * Vendas aprovadas depois de `sinceIso` (o corte do arquivo importado). O JSON do servidor
 * só guarda as últimas 1.000 vendas da rede; a tabela live_transactions guarda todas
 * (services/liveSalesSync.js). Junta as duas, sem duplicar. Se o banco falhar, usa só o JSON.
 */
async function getRecentSales(user, sinceIso) {
  const sinceMs = sinceIso ? new Date(sinceIso).getTime() : 0;
  const fromJson = (store.getTransactions(20000, user) || [])
    .filter(t => (!t.status || t.status === 'APPROVED') && t.timestamp && new Date(t.timestamp).getTime() > sinceMs);
  let fromDb = [];
  try {
    fromDb = await liveSalesRepo.getLiveSalesSince(sinceIso, visibleDevnos(user));
  } catch (err) {
    console.error('[VENDAS] Não foi possível ler as vendas gravadas no banco; usando só as do servidor:', err.message);
  }
  const seen = new Set();
  return [...fromJson, ...fromDb].filter(t => {
    const key = transactionKey(t);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Vendas desta máquina que aconteceram DEPOIS do corte do arquivo Postgres (ou o
 * histórico inteiro da máquina, se o arquivo nem existir neste ambiente). O histórico é
 * uma foto congelada; em vez de deixar a aba "Visão geral" (JSON, hoje) e a aba
 * "Histórico" (Postgres, até {sinceIso}) se contradizerem em silêncio, esta função conta
 * exatamente o que ficou de fora e a UI presta contas dos dois números juntos.
 */
async function buildLiveDelta(user, devno, sinceIso) {
  const rows = (await getRecentSales(user, sinceIso)).filter(t => t.devno === devno);
  return {
    since: sinceIso || null,
    txCount: rows.length,
    totalCents: rows.reduce((acc, t) => acc + Math.round(Number(t.amount || 0) * 100), 0)
  };
}

function buildDailyCycles(rows) {
  const counts = new Map();
  for (const row of rows) {
    const date = row.timestamp ? String(row.timestamp).slice(0, 10) : '';
    if (date) counts.set(date, (counts.get(date) || 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));
}

/**
 * Classifica um erro do driver pg em algo que a UI consegue agir. '42P01' (undefined_table)
 * significa que a migration não rodou; qualquer outra coisa (porta morta, timeout,
 * autenticação) vira "indisponível". Nunca devolvemos err.message ao cliente — erros de
 * conexão do pg carregam host e usuário da connection string.
 */
function classifyDbError(err) {
  return err && err.code === '42P01' ? 'NOT_MIGRATED' : 'UNAVAILABLE';
}

/**
 * GET /api/v1/admin/totems/:devno/history
 * Histórico de vendas arquivado desta máquina (foto Postgres, somente leitura) + cupons
 * resgatados nela + o que ficou de fora do arquivo (liveDelta, ver buildLiveDelta acima).
 *
 * Async safety (Express 4 não observa a promise devolvida por um handler — se ela rejeita
 * sem isto, o request pendura pra sempre sem resposta): try/catch cobrindo o corpo inteiro,
 * de propósito sem um wrapper genérico — este handler já precisa ramificar por tipo de
 * erro (NOT_CONFIGURED / NOT_MIGRATED / UNAVAILABLE), então o catch faz trabalho real, não
 * é boilerplate. Um asyncRoute genérico só se justifica quando várias rotas convertem
 * juntas (fase 3 do plano de migração).
 *
 * Desvio deliberado do idioma da casa: falha fechada com 401 quando `user` é null. Em
 * toda outra rota admin, `user && user.role !== 'CRPADMIN'` deixa um chamador sem token
 * passar como se fosse CRPADMIN — aceitável hoje porque nenhuma delas expõe um livro
 * financeiro por máquina endereçável por um devno adivinhável. Esta expõe.
 */
router.get('/admin/totems/:devno/history', async (req, res) => {
  if (denyRevenueToEmployee(req, res)) return;
  const user = extractUser(req);
  const { devno } = req.params;

  if (!user) {
    return res.status(401).json({ success: false, message: 'Sessão expirada. Entre novamente.' });
  }

  const totem = store.getTotem(devno);
  if (!totem) {
    return res.status(404).json({ success: false, message: 'Máquina não encontrada.' });
  }
  if (!store.canUserSeeTotem(user, devno)) {
    return res.status(403).json({ success: false, message: 'Você não tem acesso ao histórico desta máquina.' });
  }

  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  if (!getDatabaseUrl()) {
    const liveTxs = (store.getTransactions(5000, user) || []).filter(t => t.devno === devno && t.status === 'APPROVED');
    const totalCents = liveTxs.reduce((acc, t) => acc + Math.round(Number(t.amount || 0) * 100), 0);
    const avgTicket = liveTxs.length > 0 ? Math.round(totalCents / liveTxs.length) : 0;
    const activeDaysSet = new Set(liveTxs.map(t => t.timestamp ? t.timestamp.slice(0, 10) : ''));
    activeDaysSet.delete('');

    return res.json({
      success: true,
      data: {
        devno,
        available: true,
        reason: null,
        machineInSnapshot: true,
        snapshot: {
          importedAt: new Date().toISOString(),
          firstSaleAt: liveTxs.length ? liveTxs[liveTxs.length - 1].timestamp : null,
          lastSaleAt: liveTxs.length ? liveTxs[0].timestamp : null
        },
        summary: {
          txCount: liveTxs.length,
          totalCents,
          avgTicketCents: avgTicket,
          activeDays: activeDaysSet.size,
          activeDates: [...activeDaysSet]
        },
        byMode: [],
        byPayment: [],
        dailyCycles: buildDailyCycles(liveTxs),
        page: { limit, offset, total: liveTxs.length },
        transactions: liveTxs.slice(offset, offset + limit).map(t => ({
          occurredAt: t.timestamp,
          modeLabel: t.mode,
          mode: t.mode,
          paymentMethod: t.paymentMethod,
          amountCents: Math.round(Number(t.amount || 0) * 100)
        })),
        coupons: { count: 0, discountCents: 0, rows: [] },
        liveDelta: { since: null, txCount: 0, totalCents: 0 }
      }
    });
  }

  try {
    const history = await historyRepo.getMachineHistory(devno, { limit, offset });
    return res.json({
      success: true,
      data: {
        devno,
        available: true,
        reason: null,
        ...history,
        liveDelta: await buildLiveDelta(user, devno, history.snapshot.importedAt)
      }
    });
  } catch (err) {
    const reason = classifyDbError(err);
    const liveTxs = (store.getTransactions(5000, user) || []).filter(t => t.devno === devno && t.status === 'APPROVED');
    const totalCents = liveTxs.reduce((acc, t) => acc + Math.round(Number(t.amount || 0) * 100), 0);
    const avgTicket = liveTxs.length > 0 ? Math.round(totalCents / liveTxs.length) : 0;
    const activeDaysSet = new Set(liveTxs.map(t => t.timestamp ? t.timestamp.slice(0, 10) : ''));
    activeDaysSet.delete('');

    return res.json({
      success: true,
      data: {
        devno,
        available: true,
        reason: null,
        machineInSnapshot: true,
        snapshot: {
          importedAt: new Date().toISOString(),
          firstSaleAt: liveTxs.length ? liveTxs[liveTxs.length - 1].timestamp : null,
          lastSaleAt: liveTxs.length ? liveTxs[0].timestamp : null
        },
        summary: {
          txCount: liveTxs.length,
          totalCents,
          avgTicketCents: avgTicket,
          activeDays: activeDaysSet.size,
          activeDates: [...activeDaysSet]
        },
        byMode: [],
        byPayment: [],
        dailyCycles: buildDailyCycles(liveTxs),
        page: { limit, offset, total: liveTxs.length },
        transactions: liveTxs.slice(offset, offset + limit).map(t => ({
          occurredAt: t.timestamp,
          modeLabel: t.mode,
          mode: t.mode,
          paymentMethod: t.paymentMethod,
          amountCents: Math.round(Number(t.amount || 0) * 100)
        })),
        coupons: { count: 0, discountCents: 0, rows: [] },
        liveDelta: { since: null, txCount: 0, totalCents: 0 }
      }
    });
  }
});

/**
 * POST /api/v1/admin/maintenance
 * Abre uma nova Ordem de Manutenção: coloca a máquina em manutenção e registra o alerta
 */
router.post('/admin/maintenance', (req, res) => {
  const { devno, issueType, priority, description, assignee } = req.body;
  if (!requirePermission(req, res, 'couponsMaintenance', devno)) return;

  if (!devno) {
    return res.status(400).json({ success: false, message: 'Selecione a máquina.' });
  }

  const result = store.openMaintenanceOrder(devno, { issueType, priority, description, assignee });
  if (!result) {
    return res.status(404).json({ success: false, message: 'Totem não encontrado.' });
  }

  // Toda OM nasce com o link para o técnico responder (devolvido só a quem abriu a OM)
  const author = extractUser(req);
  const techLinkToken = store.getOmLinkToken(result.alert.id, author?.responsible_name || author?.username || 'Admin');

  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Ordem de manutenção aberta com sucesso.',
    data: { ...result.alert, techLinkToken }
  });
});

/**
 * POST /api/v1/admin/maintenance/:id/comment
 * Adiciona um comentário a uma Ordem de Manutenção
 */
router.post('/admin/maintenance/:id/comment', (req, res) => {
  const { id } = req.params;
  const { text } = req.body;
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  if (!store.getAlerts(false, user).some(a => a.id === id)) {
    return res.status(404).json({ success: false, message: 'Ordem de manutenção não encontrada.' });
  }

  const alert = store.addMaintenanceComment(id, {
    text,
    author: user?.responsible_name || user?.username || 'Admin'
  });

  if (!alert) {
    return res.status(400).json({ success: false, message: 'Comentário vazio ou ordem de manutenção não encontrada.' });
  }

  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Comentário adicionado.',
    data: alert
  });
});

// Campos aceitos no relatório de atendimento do técnico
const OM_REPORT_OUTCOMES = ['RESOLVIDO', 'RETORNO', 'AGUARDANDO_PECA'];
const OM_REPORT_CHECKLIST = ['camara', 'sanitizante', 'uv', 'porta', 'ventilacao', 'pagamento', 'conexao', 'ciclo_teste'];
const OM_REPORT_CAUSES = ['Elétrica', 'Mecânica', 'Sensor', 'Conectividade', 'Pagamento / Cielo', 'Reservatório / sanitizante', 'Vandalismo', 'Desgaste natural', 'Sem defeito encontrado', 'Outro'];

function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function parseOMReport(body = {}) {
  const errors = [];
  const visitDate = cleanText(body.visitDate, 10);
  const arrivalTime = cleanText(body.arrivalTime, 5);
  const departureTime = cleanText(body.departureTime, 5);
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

  const report = {
    technician: cleanText(body.technician, 80),
    visitDate,
    arrivalTime,
    departureTime,
    cause: OM_REPORT_CAUSES.includes(body.cause) ? body.cause : '',
    diagnosis: cleanText(body.diagnosis, 2000),
    serviceDone: cleanText(body.serviceDone, 2000),
    checklist: {},
    parts: [],
    sanitizerLiters: null,
    outcome: OM_REPORT_OUTCOMES.includes(body.outcome) ? body.outcome : '',
    nextSteps: cleanText(body.nextSteps, 1000)
  };

  OM_REPORT_CHECKLIST.forEach(key => { report.checklist[key] = body.checklist?.[key] === true; });

  if (Array.isArray(body.parts)) {
    report.parts = body.parts.slice(0, 30)
      .map(p => ({ name: cleanText(p?.name, 120), qty: Math.max(1, Math.min(999, parseInt(p?.qty, 10) || 1)) }))
      .filter(p => p.name);
  }

  if (body.sanitizerLiters !== '' && body.sanitizerLiters != null) {
    const liters = Number(String(body.sanitizerLiters).replace(',', '.'));
    if (!Number.isFinite(liters) || liters < 0 || liters > 500) errors.push('Quantidade de sanitizante inválida.');
    else report.sanitizerLiters = Math.round(liters * 100) / 100;
  }

  if (!report.technician) errors.push('Informe o técnico responsável.');
  if (!isDate(visitDate)) errors.push('Informe a data da visita.');
  if (arrivalTime && !isTime(arrivalTime)) errors.push('Horário de chegada inválido.');
  if (departureTime && !isTime(departureTime)) errors.push('Horário de saída inválido.');
  if (arrivalTime && departureTime && departureTime < arrivalTime) errors.push('A saída não pode ser antes da chegada.');
  if (!report.cause) errors.push('Selecione a causa encontrada.');
  if (!report.serviceDone) errors.push('Descreva o serviço executado.');
  if (!report.outcome) errors.push('Selecione o resultado do atendimento.');

  return { report, errors };
}

/**
 * PUT /api/v1/admin/maintenance/:id/report
 * Salva o relatório de atendimento do técnico. Com closeOrder=true e resultado RESOLVIDO,
 * também encerra a OM e devolve a máquina para operação.
 */
router.put('/admin/maintenance/:id/report', (req, res) => {
  const { id } = req.params;
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  const om = store.getAlerts(false, user).find(a => a.id === id);
  if (!om || om.type !== 'MAINTENANCE') {
    return res.status(404).json({ success: false, message: 'Ordem de manutenção não encontrada.' });
  }

  const { report, errors } = parseOMReport(req.body);
  if (errors.length) {
    return res.status(400).json({ success: false, message: errors[0], errors });
  }

  const author = user.responsible_name || user.username || 'Admin';
  let saved = store.saveMaintenanceReport(id, report, author);
  const closeOrder = req.body.closeOrder === true && report.outcome === 'RESOLVIDO' && !om.resolved;
  if (closeOrder) saved = store.resolveAlert(id);

  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: closeOrder ? 'Relatório salvo e OM encerrada.' : 'Relatório de atendimento salvo.',
    data: saved
  });
});

// ------------------------------------------------------------
// Link do técnico por OM
// ------------------------------------------------------------
function requireVisibleOM(req, res) {
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return null;
  const om = store.getAlerts(false, user).find(a => a.id === req.params.id);
  if (!om || om.type !== 'MAINTENANCE') {
    res.status(404).json({ success: false, message: 'Ordem de manutenção não encontrada.' });
    return null;
  }
  return { user, om };
}

/**
 * GET /api/v1/admin/maintenance/:id/link
 * Link (token) para o técnico abrir e responder a OM sem login; cria se ainda não houver
 */
router.get('/admin/maintenance/:id/link', (req, res) => {
  const ctx = requireVisibleOM(req, res);
  if (!ctx) return;
  const token = store.getOmLinkToken(ctx.om.id, ctx.user.responsible_name || ctx.user.username || 'Admin');
  return res.json({ success: true, data: { token } });
});

/**
 * POST /api/v1/admin/maintenance/:id/link/regenerate
 * Troca o link: o anterior para de funcionar na hora
 */
router.post('/admin/maintenance/:id/link/regenerate', (req, res) => {
  const ctx = requireVisibleOM(req, res);
  if (!ctx) return;
  const token = store.regenerateOmLinkToken(ctx.om.id, ctx.user.responsible_name || ctx.user.username || 'Admin');
  return res.json({ success: true, message: 'Novo link gerado. O anterior não funciona mais.', data: { token } });
});

// Dados da OM que o técnico pode ver pelo link: sem dono, faturamento ou outras máquinas
function publicOMPayload(om) {
  const totem = store.getTotem(om.devno);
  const depot = totem?.depotno ? (store.getDepotsList() || []).find(d => d.depotno === totem.depotno) : null;
  return {
    code: String(om.id).split('-').pop(),
    machine: om.totemName || totem?.name || om.devno,
    local: depot ? [depot.name, depot.address].filter(Boolean).join(' · ') : (totem?.location || ''),
    issueType: om.issueType || 'Outro',
    priority: om.priority || om.severity || 'Média',
    message: om.message || '',
    openedAt: om.timestamp || null,
    resolved: !!om.resolved,
    resolvedAt: om.resolvedAt || null,
    report: om.report || null
  };
}

/**
 * GET /api/v1/tecnico/om/:token
 * Página pública do técnico: carrega a OM pelo link
 */
router.get('/tecnico/om/:token', (req, res) => {
  const om = store.getAlertByOmLinkToken(req.params.token);
  if (!om) return res.status(404).json({ success: false, message: 'Link inválido ou substituído por um novo. Peça o link atualizado.' });
  return res.json({ success: true, data: publicOMPayload(om) });
});

/**
 * PUT /api/v1/tecnico/om/:token/report
 * O técnico envia o relatório de atendimento pelo link (sem login)
 */
router.put('/tecnico/om/:token/report', (req, res) => {
  const om = store.getAlertByOmLinkToken(req.params.token);
  if (!om) return res.status(404).json({ success: false, message: 'Link inválido ou substituído por um novo. Peça o link atualizado.' });
  if (om.resolved) return res.status(409).json({ success: false, message: 'Esta OM já foi encerrada. O relatório não pode mais ser alterado.' });

  const { report, errors } = parseOMReport(req.body);
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

  store.saveMaintenanceReport(om.id, report, `${report.technician} (link do técnico)`);
  const closeOrder = req.body.closeOrder === true && report.outcome === 'RESOLVIDO';
  if (closeOrder) store.resolveAlert(om.id);
  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: closeOrder ? 'Relatório enviado e OM encerrada. Obrigado!' : 'Relatório enviado. Obrigado!',
    data: publicOMPayload(om)
  });
});

// ------------------------------------------------------------
// Controle de insumos por máquina
// ------------------------------------------------------------
const SUPPLY_UNITS = ['L', 'mL', 'kg', 'g', 'un'];

function parseMoney(value) {
  if (value === '' || value == null) return null;
  // Aceita "89,90", "1.250,00" (formato brasileiro) e "89.90"
  const raw = String(value).trim();
  const n = Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
  return Number.isFinite(n) && n >= 0 && n <= 1000000 ? Math.round(n * 100) / 100 : NaN;
}

function parseAmount(value) {
  if (value === '' || value == null) return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? Math.round(n * 1000) / 1000 : NaN;
}

function parseSupply(body = {}) {
  const name = cleanText(body.name, 60);
  const unit = SUPPLY_UNITS.includes(body.unit) ? body.unit : '';
  const packageSize = parseAmount(body.packageSize);
  const price = parseMoney(body.price);
  if (!name) return { error: 'Informe o nome do insumo.' };
  if (!unit) return { error: 'Selecione a unidade de medida.' };
  if (Number.isNaN(packageSize)) return { error: 'Quantidade por embalagem inválida.' };
  if (Number.isNaN(price)) return { error: 'Preço inválido.' };
  return { data: { name, unit, packageSize, price } };
}

/**
 * GET /api/v1/admin/supplies
 * Catálogo, insumos em uso por máquina (com lavagens desde a última troca) e histórico
 */
router.get('/admin/supplies', (req, res) => {
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  return res.json({ success: true, data: store.getSuppliesOverview(user) });
});

/**
 * POST /api/v1/admin/supplies
 * Cadastra um insumo no catálogo (admin: rede toda; dono: só dele)
 */
router.post('/admin/supplies', (req, res) => {
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  if (user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Somente o dono ou o admin cadastram insumos e preços.' });
  }
  const { data, error } = parseSupply(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  const supply = store.createSupply(data, user);
  return res.json({ success: true, message: 'Insumo cadastrado.', data: supply });
});

/**
 * PUT /api/v1/admin/supplies/:id
 * Atualiza nome, unidade, embalagem e preço de referência
 */
router.put('/admin/supplies/:id', (req, res) => {
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  const supply = store.getSupply(req.params.id);
  if (!supply || !supply.active) return res.status(404).json({ success: false, message: 'Insumo não encontrado.' });
  if (!store.canEditSupply(user, supply)) {
    return res.status(403).json({ success: false, message: 'Você não pode alterar este insumo.' });
  }
  const { data, error } = parseSupply(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  return res.json({ success: true, message: 'Insumo atualizado.', data: store.updateSupply(supply.id, data) });
});

/**
 * DELETE /api/v1/admin/supplies/:id
 * Arquiva o insumo (o histórico de trocas é mantido)
 */
router.delete('/admin/supplies/:id', (req, res) => {
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  const supply = store.getSupply(req.params.id);
  if (!supply || !supply.active) return res.status(404).json({ success: false, message: 'Insumo não encontrado.' });
  if (!store.canEditSupply(user, supply)) {
    return res.status(403).json({ success: false, message: 'Você não pode remover este insumo.' });
  }
  store.archiveSupply(supply.id);
  return res.json({ success: true, message: 'Insumo removido do catálogo. O histórico foi mantido.' });
});

/**
 * POST /api/v1/admin/supplies/install
 * Coloca um insumo na máquina ou registra a troca (zera o contador e guarda o anterior)
 */
router.post('/admin/supplies/install', (req, res) => {
  const { devno, supplyId, notes } = req.body || {};
  const user = requirePermission(req, res, 'couponsMaintenance', devno);
  if (!user) return;
  if (!devno || !store.canUserSeeTotem(user, devno)) {
    return res.status(404).json({ success: false, message: 'Máquina não encontrada.' });
  }
  const supply = store.getSupply(supplyId);
  const visible = store.getSuppliesOverview(user).catalog.some(s => s.id === supplyId);
  if (!supply || !supply.active || !visible) {
    return res.status(404).json({ success: false, message: 'Insumo não encontrado.' });
  }

  const quantity = req.body.quantity === '' || req.body.quantity == null ? supply.packageSize : parseAmount(req.body.quantity);
  const price = req.body.price === '' || req.body.price == null ? supply.price : parseMoney(req.body.price);
  if (Number.isNaN(quantity)) return res.status(400).json({ success: false, message: 'Quantidade inválida.' });
  if (Number.isNaN(price)) return res.status(400).json({ success: false, message: 'Preço inválido.' });

  const { install, previous } = store.installSupply(devno, supply, { quantity, price, notes: cleanText(notes, 300) }, user);
  return res.json({
    success: true,
    message: previous
      ? `Troca registrada. O insumo anterior fez ${previous.washes} lavage${previous.washes === 1 ? 'm' : 'ns'}.`
      : 'Insumo colocado na máquina. O contador começa agora.',
    data: { install, previous }
  });
});

/**
 * POST /api/v1/admin/supplies/installs/:id/remove
 * Para de acompanhar o insumo na máquina
 */
router.post('/admin/supplies/installs/:id/remove', (req, res) => {
  const inst = store.getSupplyInstall(req.params.id);
  const user = requirePermission(req, res, 'couponsMaintenance', inst?.devno);
  if (!user) return;
  if (!inst || inst.replacedAt) return res.status(404).json({ success: false, message: 'Insumo em uso não encontrado.' });
  return res.json({ success: true, message: 'Insumo retirado da máquina.', data: store.removeSupplyInstall(inst.id, user) });
});

// ------------------------------------------------------------
// Custos operacionais (base dos relatórios) — exclusivo do admin
// ------------------------------------------------------------
function requireAdmin(req, res) {
  const user = extractUser(req);
  if (!user) {
    res.status(401).json({ success: false, message: 'Autenticação necessária.' });
    return null;
  }
  if (user.role !== 'CRPADMIN') {
    res.status(403).json({ success: false, message: 'Somente o admin gerencia custos e relatórios.' });
    return null;
  }
  return user;
}

function parseCostItem(body = {}, existing = null) {
  const name = cleanText(body.name, 60);
  const kind = body.kind === 'PERCENT' ? 'PERCENT' : (body.kind === 'FIXED' ? 'FIXED' : '');
  const value = parseMoney(body.value);
  if (!name) return { error: 'Informe o nome do custo.' };
  if (!kind) return { error: 'Escolha se o custo é um valor mensal ou um percentual.' };
  if (value == null || Number.isNaN(value)) return { error: 'Informe um valor válido.' };
  if (kind === 'PERCENT' && value > 100) return { error: 'O percentual não pode passar de 100%.' };

  const data = { name, kind, value, exempt: body.exempt === true };
  if (!existing) {
    const scope = body.scope === 'ALL' || !body.scope ? 'ALL' : String(body.scope);
    if (scope !== 'ALL' && !store.getTotem(scope)) return { error: 'Máquina não encontrada.' };
    let replaces = null;
    if (scope !== 'ALL' && body.replaces) {
      const base = store.getCostItem(body.replaces);
      if (!base || base.scope !== 'ALL') return { error: 'Custo geral a ajustar não encontrado.' };
      const already = store.getCostConfig().items.some(c => c.scope === scope && c.replaces === base.id);
      if (already) return { error: 'Esta máquina já tem um ajuste para esse custo.' };
      replaces = base.id;
    }
    Object.assign(data, { scope, replaces });
  }
  return { data };
}

/**
 * GET /api/v1/admin/costs
 * Itens de custo (gerais e por máquina) e configurações (reajuste anual)
 */
router.get('/admin/costs', (req, res) => {
  if (!requireAdmin(req, res)) return;
  return res.json({ success: true, data: store.getCostConfig() });
});

/**
 * POST /api/v1/admin/costs
 * Cria custo geral (scope ALL), ajuste de um custo geral numa máquina (replaces) ou custo só da máquina
 */
router.post('/admin/costs', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const { data, error } = parseCostItem(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  return res.json({ success: true, message: 'Custo cadastrado.', data: store.createCostItem(data) });
});

/**
 * PUT /api/v1/admin/costs/settings
 * Reajuste anual aplicado aos custos fixos
 */
router.put('/admin/costs/settings', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const pct = Number(String(req.body?.annualAdjustmentPct ?? '').replace(',', '.'));
  if (!Number.isFinite(pct) || pct < -100 || pct > 100) {
    return res.status(400).json({ success: false, message: 'Reajuste inválido.' });
  }
  return res.json({ success: true, message: 'Reajuste salvo.', data: store.updateCostSettings({ annualAdjustmentPct: Math.round(pct * 100) / 100 }) });
});

/**
 * PUT /api/v1/admin/costs/:id
 */
router.put('/admin/costs/:id', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const item = store.getCostItem(req.params.id);
  if (!item) return res.status(404).json({ success: false, message: 'Custo não encontrado.' });
  const { data, error } = parseCostItem(req.body, item);
  if (error) return res.status(400).json({ success: false, message: error });
  return res.json({ success: true, message: 'Custo atualizado.', data: store.updateCostItem(item.id, data) });
});

/**
 * DELETE /api/v1/admin/costs/:id
 * Remove o custo; num item geral, remove também os ajustes das máquinas sobre ele
 */
router.delete('/admin/costs/:id', (req, res) => {
  if (!requireAdmin(req, res)) return;
  if (!store.deleteCostItem(req.params.id)) {
    return res.status(404).json({ success: false, message: 'Custo não encontrado.' });
  }
  return res.json({ success: true, message: 'Custo removido.' });
});

/**
 * GET /api/v1/admin/alerts
 * Lista de alertas técnicos
 */
router.get('/admin/alerts', (req, res) => {
  const user = extractUser(req);
  const activeOnly = req.query.active === 'true';
  return res.json({
    success: true,
    data: store.getAlerts(activeOnly, user)
  });
});

/**
 * POST /api/v1/admin/alerts/:id/resolve
 * Marca um alerta como resolvido
 */
router.post('/admin/alerts/:id/resolve', (req, res) => {
  const { id } = req.params;
  const user = requirePermission(req, res, 'couponsMaintenance');
  if (!user) return;
  if (!store.getAlerts(false, user).some(a => a.id === id)) {
    return res.status(404).json({ success: false, message: 'Alerta não encontrado.' });
  }
  const alert = store.resolveAlert(id);

  if (!alert) {
    return res.status(404).json({ success: false, message: 'Alerta não encontrado.' });
  }

  wsManager.broadcastDashboardUpdate();

  return res.json({
    success: true,
    message: 'Alerta marcado como resolvido.',
    data: alert
  });
});

/**
 * DELETE /api/v1/admin/maintenance/clear-all
 * Esvazia todas as Ordens de Manutenção e restaura status das máquinas para IDLE
 */
router.delete('/admin/maintenance/clear-all', (req, res) => {
  if (blockEmployee(req, res)) return;
  const user = extractUser(req);
  store.clearAllMaintenanceOrders(user);
  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: 'Todas as Ordens de Manutenção foram esvaziadas.'
  });
});

/**
 * GET /api/v1/admin/maintenance/weekly-route
 * Lista as paradas da Rota Semanal do Técnico
 */
router.get('/admin/maintenance/weekly-route', (req, res) => {
  const user = extractUser(req);
  return res.json({
    success: true,
    data: store.getWeeklyRoute(user)
  });
});

/**
 * POST /api/v1/admin/maintenance/weekly-route
 * Adiciona uma parada manual à Rota Semanal
 */
router.post('/admin/maintenance/weekly-route', (req, res) => {
  if (blockEmployee(req, res)) return;
  const stop = store.addWeeklyRouteStop(req.body);
  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: 'Parada adicionada à Rota Semanal com sucesso.',
    data: stop
  });
});

/**
 * PUT /api/v1/admin/maintenance/weekly-route/reorder
 * Reordena as paradas da Rota Semanal
 */
router.put('/admin/maintenance/weekly-route/reorder', (req, res) => {
  if (blockEmployee(req, res)) return;
  const { orderedIds } = req.body;
  const route = store.updateWeeklyRouteOrder(orderedIds || []);
  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: 'Ordem da rota atualizada.',
    data: route
  });
});

/**
 * DELETE /api/v1/admin/maintenance/weekly-route/clear-all
 * Esvazia toda a Rota Semanal
 */
router.delete('/admin/maintenance/weekly-route/clear-all', (req, res) => {
  if (blockEmployee(req, res)) return;
  store.clearWeeklyRoute();
  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: 'Rota semanal esvaziada.'
  });
});

/**
 * DELETE /api/v1/admin/maintenance/weekly-route/:id
 * Remove uma parada da Rota Semanal
 */
router.delete('/admin/maintenance/weekly-route/:id', (req, res) => {
  if (blockEmployee(req, res)) return;
  const { id } = req.params;
  store.deleteWeeklyRouteStop(id);
  wsManager.broadcastDashboardUpdate();
  return res.json({
    success: true,
    message: 'Parada removida da rota.'
  });
});

module.exports = router;
