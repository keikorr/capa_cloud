/**
 * Capaxero Cloud — Rotas de Autenticação e Gestão de Contas (Donos & CRPADMIN)
 */

const express = require('express');
const router = express.Router();
const store = require('../services/store');
const crypto = require('crypto');

// Sessões em memória (Token -> snapshot do usuário)
const activeSessions = new Map();

/**
 * Cópia dos campos públicos do usuário guardada na sessão.
 * Mesma forma que store.getUserById() devolve (nunca inclui password_hash).
 */
function snapshotUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    cnpj: user.cnpj,
    responsible_name: user.responsible_name,
    phone: user.phone,
    company_name: user.company_name,
    franchiseType: user.franchiseType,
    // Funcionário: dono, máquinas liberadas e permissões — lidos pelo RBAC a cada requisição
    employerId: user.employerId,
    allMachines: user.allMachines,
    allowedDevnos: user.allowedDevnos,
    permissions: user.permissions,
    created_at: user.created_at,
    updated_at: user.updated_at
  };
}

// Identificador público da sessão (nunca expõe o token em si)
function sessionPublicId(token) {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function clientIp(req) {
  if (!req) return null;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || null;
}

function generateSessionToken(user, req) {
  const token = 'CPX_SESS_' + crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  activeSessions.set(token, {
    user: snapshotUser(user),
    createdAt: now,
    lastSeenAt: now,
    sid: sessionPublicId(token),
    userAgent: req ? String(req.headers['user-agent'] || '').slice(0, 300) : '',
    ip: clientIp(req)
  });
  return token;
}

function cleanTokenOf(raw) {
  return raw ? String(raw).replace(/^Bearer\s+/i, '').trim() : '';
}

/**
 * Resolve o usuário autenticado a partir do token.
 *
 * Lê exclusivamente da sessão em memória, sem tocar no banco. Todos os consumidores usam
 * apenas role/id/responsible_name/username, que já estavam guardados aqui — o getUserById()
 * que existia antes só servia para "atualizar" os dados.
 *
 * Manter esta função síncrona é deliberado: ela é exportada, o admin.js a embrulha em
 * extractUser(), e praticamente toda rota administrativa começa por aí. Torná-la assíncrona
 * obrigaria a converter em cascata todo o admin.js sem ganho nenhum.
 *
 * A contrapartida é a sessão poder ficar defasada, coberta por refreshSessionsForUser() e
 * invalidateSessionsForUser() nos dois caminhos que alteram usuário.
 */
function getUserFromToken(token) {
  if (!token) return null;
  const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
  const session = activeSessions.get(cleanToken);
  if (!session) return null;

  // Funcionário desativado, excluído ou cujo dono deixou de ser "Máquina Própria" perde o
  // acesso na hora, mesmo com uma sessão ainda aberta.
  if (session.user.role === 'EMPLOYEE' && !store.isEmployeeActive(store.getEmployeeRaw(session.user.id))) {
    activeSessions.delete(cleanToken);
    return null;
  }

  session.lastSeenAt = Date.now();
  // Cópia: evita que um consumidor mute o estado da sessão sem querer
  return { ...session.user };
}

/**
 * Atualiza o snapshot de todas as sessões do usuário após edição de perfil.
 */
function refreshSessionsForUser(userId, updatedUser) {
  if (!userId || !updatedUser) return 0;
  let count = 0;
  for (const session of activeSessions.values()) {
    if (session.user && session.user.id === userId) {
      session.user = snapshotUser(updatedUser);
      count++;
    }
  }
  return count;
}

/**
 * Encerra todas as sessões do usuário (exclusão de conta).
 * Reproduz o comportamento anterior, em que getUserById() passava a devolver undefined
 * e o token deixava de resolver.
 */
function invalidateSessionsForUser(userId) {
  if (!userId) return 0;
  let count = 0;
  for (const [token, session] of activeSessions.entries()) {
    if (session.user && session.user.id === userId) {
      activeSessions.delete(token);
      count++;
    }
  }
  return count;
}

/**
 * POST /api/v1/auth/register
 * Cadastro de novos Donos de Totens (Exclusivo para Super Admin CRPADMIN)
 */
router.post('/register', (req, res) => {
  try {
    const authHeader = req.headers.authorization || req.query.token;
    const requester = getUserFromToken(authHeader);

    // Apenas o usuário CRPADMIN pode criar novos donos
    if (!requester || requester.role !== 'CRPADMIN') {
      return res.status(403).json({
        success: false,
        message: 'Acesso negado. Apenas o perfil Administrador (CRPADMIN) pode cadastrar novos donos de totens.'
      });
    }

    const { cnpj, email, password, responsible_name, phone, company_name, username, franchiseType } = req.body;

    if (!email || !password || !responsible_name) {
      return res.status(400).json({
        success: false,
        message: 'E-mail, senha e nome do responsável são obrigatórios.'
      });
    }

    if (!cnpj) {
      return res.status(400).json({
        success: false,
        message: 'CNPJ é obrigatório para cadastro de donos.'
      });
    }

    const newUser = store.createUser({
      cnpj,
      email,
      password,
      responsible_name,
      phone,
      company_name,
      username,
      franchiseType,
      role: 'OWNER'
    });

    const token = generateSessionToken(newUser);

    return res.json({
      success: true,
      message: 'Novo dono cadastrado com sucesso!',
      data: {
        user: newUser,
        token
      }
    });
  } catch (err) {
    return res.status(400).json({
      success: false,
      message: err.message || 'Erro ao realizar cadastro.'
    });
  }
});

/**
 * PUT /api/v1/auth/profile
 * Permite ao usuário autenticado editar seus próprios dados (telefone, e-mail, nome, senha)
 */
router.put('/profile', (req, res) => {
  try {
    const authHeader = req.headers.authorization || req.query.token;
    const user = getUserFromToken(authHeader);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Sessão inválida ou expirada. Faça login novamente.'
      });
    }

    const { email, phone, responsible_name, company_name, password, current_password } = req.body || {};

    // Troca de senha por esta rota continua aceita (compatibilidade), mas agora exige a senha atual
    if (password && String(password).length > 0) {
      if (!store.verifyUserPassword(user.id, current_password)) {
        return res.status(400).json({ success: false, message: 'Senha atual incorreta.' });
      }
      if (String(password).length < 8) {
        return res.status(400).json({ success: false, message: 'A nova senha precisa ter pelo menos 8 caracteres.' });
      }
    }
    if (email && String(email).trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ success: false, message: 'Informe um e-mail válido.' });
    }

    let updatedUser = store.updateUserProfile(user.id, {
      email,
      phone,
      responsible_name,
      company_name
    });
    if (password && String(password).length > 0) {
      store.changeUserPassword(user.id, String(password));
      updatedUser = store.getUserById(user.id);
    }

    // Mantém o snapshot das sessões em dia — getUserFromToken lê daqui, não do banco
    refreshSessionsForUser(user.id, updatedUser);

    return res.json({
      success: true,
      message: 'Perfil atualizado com sucesso!',
      data: updatedUser
    });
  } catch (err) {
    return res.status(400).json({
      success: false,
      message: err.message || 'Erro ao atualizar dados do perfil.'
    });
  }
});

/**
 * POST /api/v1/auth/login
 * Login para Donos e CRPADMIN
 */
router.post('/login', (req, res) => {
  const { login, password } = req.body;

  if (!login || !password) {
    return res.status(400).json({
      success: false,
      message: 'Login (E-mail/CNPJ/Usuário) e senha são obrigatórios.'
    });
  }

  const user = store.authenticateUser(login, password);

  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'Credenciais inválidas. Verifique seu login e senha.'
    });
  }

  const token = generateSessionToken(user, req);

  return res.json({
    success: true,
    message: `Bem-vindo, ${user.responsible_name || user.username}!`,
    data: {
      user,
      token
    }
  });
});

/**
 * GET /api/v1/auth/me
 * Retorna os dados do usuário conectado
 */
router.get('/me', (req, res) => {
  const authHeader = req.headers.authorization || req.query.token;
  const session = getUserFromToken(authHeader);

  if (!session) {
    return res.status(401).json({
      success: false,
      message: 'Sessão inválida ou expirada.'
    });
  }

  // Única rota que realmente quer o registro fresco do banco, e não o snapshot da sessão:
  // é o que o painel usa para reidratar o perfil ao recarregar a página.
  const user = store.getUserById(session.id);

  if (!user) {
    // Conta removida enquanto a sessão ainda existia
    invalidateSessionsForUser(session.id);
    return res.status(401).json({
      success: false,
      message: 'Sessão inválida ou expirada.'
    });
  }

  return res.json({
    success: true,
    data: user
  });
});

/**
 * PUT /api/v1/auth/password
 * Troca de senha pelo próprio usuário, com confirmação da senha atual.
 * Encerra as outras sessões da conta (mantém a atual).
 */
router.put('/password', (req, res) => {
  const token = cleanTokenOf(req.headers.authorization);
  const user = getUserFromToken(token);
  if (!user) return res.status(401).json({ success: false, message: 'Sessão inválida ou expirada.' });

  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) {
    return res.status(400).json({ success: false, message: 'Informe a senha atual e a nova senha.' });
  }
  if (!store.verifyUserPassword(user.id, current_password)) {
    return res.status(400).json({ success: false, message: 'Senha atual incorreta.' });
  }
  const pwd = String(new_password);
  if (pwd.length < 8) {
    return res.status(400).json({ success: false, message: 'A nova senha precisa ter pelo menos 8 caracteres.' });
  }
  if (pwd === String(current_password)) {
    return res.status(400).json({ success: false, message: 'A nova senha precisa ser diferente da atual.' });
  }

  try {
    store.changeUserPassword(user.id, pwd);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message || 'Não foi possível trocar a senha.' });
  }

  let closed = 0;
  for (const [tk, session] of activeSessions.entries()) {
    if (tk !== token && session.user && session.user.id === user.id) { activeSessions.delete(tk); closed++; }
  }
  return res.json({ success: true, message: 'Senha atualizada.', data: { closedSessions: closed, user: store.getUserById(user.id) } });
});

/**
 * GET /api/v1/auth/sessions
 * Sessões abertas da própria conta (dispositivo, IP, último acesso).
 */
router.get('/sessions', (req, res) => {
  const token = cleanTokenOf(req.headers.authorization);
  const user = getUserFromToken(token);
  if (!user) return res.status(401).json({ success: false, message: 'Sessão inválida ou expirada.' });

  const list = [];
  for (const [tk, session] of activeSessions.entries()) {
    if (!session.user || session.user.id !== user.id) continue;
    list.push({
      id: session.sid || sessionPublicId(tk),
      current: tk === token,
      userAgent: session.userAgent || '',
      ip: session.ip || null,
      createdAt: session.createdAt ? new Date(session.createdAt).toISOString() : null,
      lastSeenAt: session.lastSeenAt ? new Date(session.lastSeenAt).toISOString() : null
    });
  }
  list.sort((a, b) => (Number(b.current) - Number(a.current)) || String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)));
  return res.json({ success: true, data: list });
});

/**
 * DELETE /api/v1/auth/sessions/:id — encerra uma sessão da própria conta.
 * Use o id "others" para encerrar todas, menos a atual.
 */
router.delete('/sessions/:id', (req, res) => {
  const token = cleanTokenOf(req.headers.authorization);
  const user = getUserFromToken(token);
  if (!user) return res.status(401).json({ success: false, message: 'Sessão inválida ou expirada.' });

  const target = String(req.params.id || '');
  let closed = 0;
  for (const [tk, session] of activeSessions.entries()) {
    if (!session.user || session.user.id !== user.id || tk === token) continue;
    const sid = session.sid || sessionPublicId(tk);
    if (target === 'others' || sid === target) { activeSessions.delete(tk); closed++; }
  }
  if (target !== 'others' && closed === 0) {
    return res.status(404).json({ success: false, message: 'Sessão não encontrada.' });
  }
  return res.json({ success: true, data: { closedSessions: closed } });
});

/**
 * POST /api/v1/auth/logout
 */
router.post('/logout', (req, res) => {
  const authHeader = req.headers.authorization || req.query.token;
  if (authHeader) {
    const cleanToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    activeSessions.delete(cleanToken);
  }
  return res.json({ success: true, message: 'Logout realizado com sucesso.' });
});

module.exports = { router, getUserFromToken, refreshSessionsForUser, invalidateSessionsForUser };
