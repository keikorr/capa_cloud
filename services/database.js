/**
 * Capaxero Cloud — Camada de Banco de Dados Relacional
 * Suporte a Usuários (Donos & CRPADMIN), Totens, Transações, Alertas, Depots e Filiais.
 * Persistência atômica em disco (data/capaxero_database.json / data/capaxero_db.json)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sanitizeCpf, isValidCpf, formatCpf, COUPON_CPF_ENABLED } = require('./cpf');
const ids = require('./ids');
const { normalizeMode, normalizeModeOrDefault, modeLabel } = require('./modes');

// CAPAXERO_DB_FILE permite apontar o banco para outro arquivo sem tocar no de produção.
// Usado pelos golden snapshots e pelos testes, que precisam rodar sobre uma fixture.
// Sem a variável, o comportamento é exatamente o de antes.
const DATA_DIR = process.env.CAPAXERO_DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = process.env.CAPAXERO_DB_FILE || path.join(DATA_DIR, 'capaxero_database.json');
const LEGACY_DB_FILE = process.env.CAPAXERO_DB_FILE
  ? `${process.env.CAPAXERO_DB_FILE}.legacy`
  : path.join(DATA_DIR, 'capaxero_db.json');

// Funcionalidades que o dono libera (ou não) para cada funcionário. Ver o status das
// máquinas liberadas é sempre permitido e por isso não aparece aqui.
const EMPLOYEE_PERMISSIONS = ['viewRevenue', 'remoteCommands', 'configureMachine', 'couponsMaintenance'];

// Função segura para hash de senhas usando scrypt
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const keyBuffer = Buffer.from(key, 'hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(keyBuffer, derivedKey);
}

class RelationalDatabase {
  constructor() {
    this.tables = {
      users: [],
      totems: [],
      depots: [],
      branches: [],
      transactions: [],
      alerts: [],
      coupons: [],
      systemSettings: {
        defaultCieloMerchantId: "5e4fc2b8-11e3-4f9c-ab97-fb7baaea405b",
        defaultCieloMerchantKey: "FMnlYedXdu5Xoa5n3hczfHh8yAMbYF7logQQ4qPL"
      }
    };

    this.pendingOrders = new Map();
    this.ensureDataDir();
    this.initDatabase();
  }

  ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  initDatabase() {
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        this.tables = JSON.parse(raw);
        console.log(`[DATABASE] Banco de dados carregado de ${DB_FILE}`);
      } catch (err) {
        console.error('[DATABASE] Erro ao ler banco:', err);
      }
    } else if (fs.existsSync(LEGACY_DB_FILE)) {
      // Migra do formato legado
      try {
        const raw = fs.readFileSync(LEGACY_DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        this.tables.totems = parsed.totems || [];
        this.tables.depots = parsed.depots || [];
        this.tables.branches = parsed.branches || [];
        this.tables.transactions = parsed.transactions || [];
        this.tables.alerts = parsed.alerts || [];
        this.tables.coupons = parsed.coupons || [];
        this.tables.systemSettings = parsed.systemSettings || {
          defaultCieloMerchantId: "5e4fc2b8-11e3-4f9c-ab97-fb7baaea405b",
          defaultCieloMerchantKey: "FMnlYedXdu5Xoa5n3hczfHh8yAMbYF7logQQ4qPL"
        };
        console.log(`[DATABASE] Dados migrados do legado (${this.tables.totems.length} totens encontrados)`);
      } catch (err) {
        console.error('[DATABASE] Erro na migração legada:', err);
      }
    }

    this.ensureTables();
    this.seedDefaultUsers();
    this.seedDefaultCoupons();
    this.seedDefaultSupplies();
    this.seedDefaultCosts();
    this.seedReferralBatches();
    this.linkPartnerReferralOwners();
    this.save();
  }

  // Lotes de códigos de indicação enviados por parceiros (config/seeds/*.json com "codes").
  // Cada lote entra uma única vez: depois de aplicado, códigos excluídos no painel não voltam.
  seedReferralBatches() {
    const dir = path.join(__dirname, '..', 'config', 'seeds');
    if (!fs.existsSync(dir)) return;
    const settings = this.tables.systemSettings;
    if (!Array.isArray(settings.appliedSeeds)) settings.appliedSeeds = [];
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
      let batch;
      try { batch = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')); } catch (_) { continue; }
      if (!batch?.id || !Array.isArray(batch.codes) || settings.appliedSeeds.includes(batch.id)) continue;
      const now = new Date().toISOString();
      let created = 0;
      for (const item of batch.codes) {
        const code = String(item.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!code || this.getReferral(code, { exact: true })) continue;
        this.tables.referrals.push({
          code,
          name: String(item.name || '').trim() || code,
          description: '',
          partner: batch.partner || null,
          rewardCents: Number(batch.rewardCents) || 0,
          discountPercent: Number(batch.discountPercent) || 0,
          maxUsages: Number(batch.maxUsages) || 0,
          allowedTotems: null,
          active: true,
          currentUsages: 0,
          redemptions: [],
          ownerId: null,
          seedId: batch.id,
          createdAt: now,
          updatedAt: now
        });
        created++;
      }
      settings.appliedSeeds.push(batch.id);
      console.log(`[DATABASE] Lote de indicações ${batch.id}: ${created} códigos cadastrados (${batch.partner || 'sem parceiro'}).`);
    }
  }

  // Códigos de parceiro sem dono passam para a conta do parceiro assim que ela existir
  // (ex.: códigos "FAN ENERGY" vão para o dono cujo nome/empresa é FAN ENERGY).
  linkPartnerReferralOwners() {
    const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const owners = this.tables.users.filter(u => u.role === 'OWNER');
    const cache = new Map();
    let changed = 0;
    for (const r of this.tables.referrals || []) {
      if (r.ownerId || !r.partner) continue;
      const key = norm(r.partner);
      if (!cache.has(key)) {
        const found = owners.find(u => [u.company_name, u.responsible_name, u.username].some(v => norm(v) === key))
          || owners.find(u => [u.company_name, u.responsible_name, u.username].some(v => norm(v).includes(key)));
        cache.set(key, found ? found.id : null);
      }
      const ownerId = cache.get(key);
      if (ownerId) { r.ownerId = ownerId; changed++; }
    }
    return changed;
  }

  ensureTables() {
    if (!Array.isArray(this.tables.users)) this.tables.users = [];
    if (!Array.isArray(this.tables.totems)) this.tables.totems = [];
    if (!Array.isArray(this.tables.depots)) this.tables.depots = [];
    if (!Array.isArray(this.tables.branches)) this.tables.branches = [];
    if (!Array.isArray(this.tables.transactions)) this.tables.transactions = [];
    if (!Array.isArray(this.tables.alerts)) this.tables.alerts = [];
    if (!Array.isArray(this.tables.coupons)) this.tables.coupons = [];
    if (!Array.isArray(this.tables.referrals)) this.tables.referrals = [];
    if (!Array.isArray(this.tables.referralPayouts)) this.tables.referralPayouts = [];
    if (!Array.isArray(this.tables.weeklyRoute)) this.tables.weeklyRoute = [];
    if (!Array.isArray(this.tables.supplies)) this.tables.supplies = [];
    if (!Array.isArray(this.tables.supplyInstalls)) this.tables.supplyInstalls = [];
    if (!Array.isArray(this.tables.costItems)) this.tables.costItems = [];
    if (!Array.isArray(this.tables.omLinks)) this.tables.omLinks = [];
    if (!this.tables.costSettings || typeof this.tables.costSettings !== 'object') this.tables.costSettings = { annualAdjustmentPct: 0 };

    // Migração: cupons criados antes do controle por CPF
    for (const cp of this.tables.coupons) {
      if (!Array.isArray(cp.redemptions)) cp.redemptions = [];
      if (cp.maxUsagesPerCpf === undefined) cp.maxUsagesPerCpf = 1;
      if (cp.requireCpf === undefined) cp.requireCpf = true;
    }

    if (!this.tables.systemSettings || typeof this.tables.systemSettings !== 'object') {
      this.tables.systemSettings = {
        defaultCieloMerchantId: "5e4fc2b8-11e3-4f9c-ab97-fb7baaea405b",
        defaultCieloMerchantKey: "FMnlYedXdu5Xoa5n3hczfHh8yAMbYF7logQQ4qPL"
      };
    }

    // Garantia de integridade: desfaz IDs depotno duplicados caso existam
    const seenDepotnos = new Set();
    let nextDepotIdx = 1;
    for (const d of this.tables.depots) {
      if (!d.depotno || seenDepotnos.has(d.depotno)) {
        while (seenDepotnos.has(`DEP-${nextDepotIdx}`)) {
          nextDepotIdx++;
        }
        d.depotno = `DEP-${nextDepotIdx}`;
      }
      seenDepotnos.add(d.depotno);
    }
  }

  seedDefaultCoupons() {
    const defaultCoupons = [
      {
        code: "GRATIS-CAPAXERO-100",
        description: "Gratuidade Total (100% OFF)",
        discountPercent: 100,
        applicableMode: null,
        isUsed: false,
        maxUsages: 1,
        maxUsagesPerCpf: 1,
        requireCpf: true,
        currentUsages: 0,
        redemptions: []
      },
      {
        code: "DESC20-GERAL",
        description: "Desconto 20% em Qualquer Modalidade",
        discountPercent: 20,
        applicableMode: null,
        isUsed: false,
        maxUsages: 1,
        maxUsagesPerCpf: 1,
        requireCpf: true,
        currentUsages: 0,
        redemptions: []
      },
      {
        code: "INTER50-CAPAXERO",
        description: "Desconto 50% na Higienização Intermediária",
        discountPercent: 50,
        applicableMode: "INTERMEDIARIA",
        isUsed: false,
        maxUsages: 1,
        maxUsagesPerCpf: 1,
        requireCpf: true,
        currentUsages: 0,
        redemptions: []
      }
    ];

    for (const cp of defaultCoupons) {
      if (!this.tables.coupons.find(c => c.code === cp.code)) {
        this.tables.coupons.push({ ...cp, createdAt: new Date().toISOString() });
      }
    }
  }

  // Insumos usados pelas máquinas Capaxero. Criados uma única vez (ids fixos): se o admin
  // editar o preço ou remover um deles do catálogo, a escolha dele é respeitada.
  seedDefaultSupplies() {
    const defaults = [
      { id: 'SUP-SANITIZANTE', name: 'Sanitizante', unit: 'L', packageSize: 5 },
      { id: 'SUP-FINALIZADOR', name: 'Finalizador', unit: 'L', packageSize: 1 }
    ];
    const now = new Date().toISOString();
    for (const sup of defaults) {
      if (!this.tables.supplies.find(s => s.id === sup.id)) {
        this.tables.supplies.push({ ...sup, price: null, ownerId: null, active: true, createdAt: now, updatedAt: now });
      }
    }
  }

  // Custos operacionais usados nos relatórios mensais (valores do método atual da rede).
  // Criados uma única vez com ids fixos; depois disso o admin manda no cadastro.
  seedDefaultCosts() {
    const defaults = [
      { id: 'CST-ENERGIA', name: 'Energia', kind: 'FIXED', value: 200, exempt: true },
      { id: 'CST-INTERNET', name: 'Internet', kind: 'FIXED', value: 100, exempt: true },
      { id: 'CST-SOFTWARE', name: 'Gestão de software', kind: 'FIXED', value: 120, exempt: false },
      { id: 'CST-ALUGUEL', name: 'Aluguel', kind: 'FIXED', value: 400, exempt: false },
      { id: 'CST-MARKETING', name: 'Marketing', kind: 'PERCENT', value: 5.5, exempt: true },
      { id: 'CST-MANUTENCAO', name: 'Manutenção preventiva', kind: 'PERCENT', value: 10, exempt: true }
    ];
    const now = new Date().toISOString();
    for (const item of defaults) {
      if (!this.tables.costItems.find(c => c.id === item.id)) {
        this.tables.costItems.push({ ...item, scope: 'ALL', replaces: null, createdAt: now, updatedAt: now });
      }
    }
  }

  seedDefaultUsers() {
    // Garante que o Super Admin CRPADMIN (Jonathan, senha 210602) exista
    let admin = this.tables.users.find(u => u.username.toUpperCase() === 'CRPADMIN' || u.role === 'CRPADMIN');
    if (!admin) {
      admin = {
        id: 'USR-CRPADMIN',
        username: 'CRPADMIN',
        email: 'jonathan@capaxero.com.br',
        password_hash: hashPassword('210602'),
        role: 'CRPADMIN',
        cnpj: '00.000.000/0001-00',
        responsible_name: 'Jonathan',
        phone: '(11) 99999-9999',
        company_name: 'Capaxero Tecnologia',
        created_at: new Date().toISOString()
      };
      this.tables.users.unshift(admin);
      console.log('[DATABASE] Super Admin CRPADMIN (Jonathan) provisionado com sucesso.');
    } else {
      // Atualiza senha se necessário para garantir acesso com 210602
      if (!verifyPassword('210602', admin.password_hash)) {
        admin.password_hash = hashPassword('210602');
      }
      admin.role = 'CRPADMIN';
      admin.responsible_name = admin.responsible_name || 'Jonathan';
      admin.username = 'CRPADMIN';
    }
  }

  save() {
    try {
      const payload = JSON.stringify(this.tables, null, 2);
      fs.writeFileSync(DB_FILE, payload, 'utf-8');
      // Mantém compatibilidade com o legado também
      fs.writeFileSync(LEGACY_DB_FILE, payload, 'utf-8');
    } catch (err) {
      console.error('[DATABASE] Erro ao salvar dados:', err);
    }
  }

  // ==========================================
  // USUÁRIOS & AUTENTICAÇÃO
  // ==========================================

  createUser(userData) {
    const { username, email, password, cnpj, responsible_name, phone, company_name, role, franchiseType } = userData;

    // Normalização
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanCnpj = (cnpj || '').trim().replace(/\D/g, '');

    // Validações
    if (!cleanEmail) throw new Error('E-mail é obrigatório.');
    if (!password || password.length < 4) throw new Error('Senha deve ter pelo menos 4 caracteres.');
    if (!responsible_name) throw new Error('Nome do responsável é obrigatório.');

    const existingEmail = this.tables.users.find(u => u.email.toLowerCase() === cleanEmail);
    if (existingEmail) throw new Error('Este e-mail já está cadastrado.');

    if (cleanCnpj) {
      const existingCnpj = this.tables.users.find(u => (u.cnpj || '').replace(/\D/g, '') === cleanCnpj);
      if (existingCnpj) throw new Error('Este CNPJ já está cadastrado.');
    }

    const newUser = {
      id: ids.newUserId(),
      username: username ? username.trim() : (cleanEmail.split('@')[0] || 'dono'),
      email: cleanEmail,
      password_hash: hashPassword(password),
      role: role === 'CRPADMIN' ? 'CRPADMIN' : 'OWNER',
      cnpj: cnpj || '',
      responsible_name: responsible_name.trim(),
      phone: phone || '',
      company_name: company_name || responsible_name.trim(),
      franchiseType: franchiseType === 'PROPRIA' ? 'PROPRIA' : 'FRANQUEADO',
      created_at: new Date().toISOString()
    };

    this.tables.users.push(newUser);
    this.linkPartnerReferralOwners(); // conta do parceiro (ex.: FAN ENERGY) assume os códigos dele
    this.save();

    const { password_hash, ...safeUser } = newUser;
    return safeUser;
  }

  authenticateUser(loginIdentifier, password) {
    if (!loginIdentifier || !password) return null;
    const identifierLower = loginIdentifier.trim().toLowerCase();
    const cleanIdDigits = loginIdentifier.replace(/\D/g, '');

    const user = this.tables.users.find(u =>
      (u.username || '').toLowerCase() === identifierLower ||
      (u.email || '').toLowerCase() === identifierLower ||
      (cleanIdDigits && (u.cnpj || '').replace(/\D/g, '') === cleanIdDigits)
    );

    if (!user) return null;
    if (!verifyPassword(password, user.password_hash)) return null;
    // Funcionário desativado, ou cujo dono deixou de ser "Máquina Própria", não entra mais
    if (user.role === 'EMPLOYEE' && !this.isEmployeeActive(user)) return null;

    const { password_hash, ...safeUser } = user;
    return safeUser;
  }

  // Confere a senha atual do próprio usuário (troca de senha nas Configurações)
  verifyUserPassword(userId, password) {
    const u = this.tables.users.find(user => user.id === userId);
    if (!u || typeof password !== 'string' || !password) return false;
    try { return verifyPassword(password, u.password_hash); } catch (_) { return false; }
  }

  // Troca de senha feita pelo próprio usuário: grava exatamente o que foi digitado,
  // igual ao login (que não apara espaços), para a nova senha funcionar na hora.
  changeUserPassword(userId, newPassword) {
    const u = this.tables.users.find(user => user.id === userId);
    if (!u) throw new Error('Usuário não encontrado.');
    u.password_hash = hashPassword(newPassword);
    u.password_changed_at = new Date().toISOString();
    u.updated_at = u.password_changed_at;
    this.save();
    return true;
  }

  getUserById(id) {
    const u = this.tables.users.find(user => user.id === id);
    if (!u) return null;
    const { password_hash, ...safeUser } = u;
    return safeUser;
  }

  updateUserProfile(userId, updates = {}) {
    const user = this.tables.users.find(u => u.id === userId);
    if (!user) {
      throw new Error('Usuário não encontrado.');
    }

    if (updates.email && updates.email !== user.email) {
      const emailExists = this.tables.users.some(u => u.id !== userId && (u.email || '').toLowerCase() === updates.email.trim().toLowerCase());
      if (emailExists) {
        throw new Error('Já existe outro usuário cadastrado com este e-mail.');
      }
      user.email = updates.email.trim();
    }

    if (updates.phone !== undefined) {
      user.phone = updates.phone.trim();
    }

    if (updates.responsible_name) {
      const oldName = user.responsible_name;
      user.responsible_name = updates.responsible_name.trim();

      // Atualiza o nome de dono nas máquinas associadas se aplicável
      this.tables.totems.forEach(t => {
        if (t.owner_id === user.id || t.owner === oldName) {
          t.owner = user.responsible_name;
        }
      });
    }

    if (updates.company_name !== undefined) {
      user.company_name = updates.company_name.trim();
    }

    if (updates.cnpj !== undefined) {
      const cleanCnpj = updates.cnpj.replace(/\D/g, '');
      if (cleanCnpj) {
        const cnpjExists = this.tables.users.some(u => u.id !== userId && (u.cnpj || '').replace(/\D/g, '') === cleanCnpj);
        if (cnpjExists) {
          throw new Error('Já existe outro usuário cadastrado com este CNPJ.');
        }
      }
      user.cnpj = updates.cnpj.trim();
    }

    if (updates.franchiseType !== undefined && user.role !== 'EMPLOYEE') {
      user.franchiseType = updates.franchiseType === 'PROPRIA' ? 'PROPRIA' : 'FRANQUEADO';
      // Só donos de máquina própria têm funcionários: ao virar franqueado, os acessos caem
      if (user.franchiseType !== 'PROPRIA') {
        this.tables.users.forEach(u => {
          if (u.role === 'EMPLOYEE' && u.employerId === user.id) u.active = false;
        });
      }
    }

    if (updates.password && updates.password.trim().length > 0) {
      user.password_hash = hashPassword(updates.password.trim());
    }

    user.updated_at = new Date().toISOString();
    this.linkPartnerReferralOwners();
    this.save();

    const { password_hash, ...safeUser } = user;
    return safeUser;
  }

  // Donos e Super Admin. Funcionários ficam de fora: são listados na aba Funcionários
  // (getEmployees) e não podem aparecer como opção de "dono" nos seletores de máquina.
  getUsersList() {
    return this.tables.users.filter(u => u.role !== 'EMPLOYEE').map(u => {
      const assignedTotems = this.tables.totems.filter(t => t.owner_id === u.id || t.owner === u.responsible_name || t.owner === u.username);
      const { password_hash, ...safeUser } = u;
      return {
        ...safeUser,
        totemsCount: assignedTotems.length,
        totems: assignedTotems.map(t => ({ devno: t.devno, name: t.name, status: t.status })),
        employeesCount: this.tables.users.filter(e => e.role === 'EMPLOYEE' && e.employerId === u.id).length
      };
    });
  }

  deleteUser(userId) {
    const user = this.tables.users.find(u => u.id === userId);
    if (!user) return false;
    if (user.role === 'CRPADMIN' || user.username.toUpperCase() === 'CRPADMIN') {
      throw new Error('O usuário Super Admin CRPADMIN não pode ser excluído.');
    }
    // Os funcionários do dono saem junto com ele
    this.tables.users = this.tables.users.filter(u => u.id !== userId && !(u.role === 'EMPLOYEE' && u.employerId === userId));
    // Remove vínculo dos totens que pertenciam a esse dono
    this.tables.totems.forEach(t => {
      if (t.owner_id === userId) {
        t.owner_id = 'USR-CRPADMIN';
        t.owner = 'Jonathan';
      }
    });
    this.save();
    return true;
  }

  // ==========================================
  // TOTENS & GESTÃO DE MÁQUINAS
  // ==========================================

  setTotemOwner(devno, ownerOrId) {
    return this.transferTotemOwner(devno, ownerOrId);
  }

  transferTotemOwner(devno, targetUserOrId) {
    const totem = this.tables.totems.find(t => t.devno === devno);
    if (!totem) throw new Error(`Totem ${devno} não encontrado.`);

    // Tenta encontrar usuário correspondente por id, username, responsible_name ou company_name
    // Funcionário nunca é dono de máquina
    const targetUser = this.tables.users.filter(u => u.role !== 'EMPLOYEE').find(u =>
      u.id === targetUserOrId ||
      u.username.toLowerCase() === String(targetUserOrId).toLowerCase() ||
      (u.responsible_name && u.responsible_name.toLowerCase() === String(targetUserOrId).toLowerCase()) ||
      (u.company_name && u.company_name.toLowerCase() === String(targetUserOrId).toLowerCase())
    );

    if (targetUser) {
      totem.owner_id = targetUser.id;
      totem.owner = targetUser.responsible_name || targetUser.company_name || targetUser.username;
    } else {
      totem.owner = String(targetUserOrId);
      totem.owner_id = 'USR-CUSTOM';
    }

    this.save();
    console.log(`[DATABASE] 🔄 Máquina ${devno} reatribuída com sucesso para: ${totem.owner} (${totem.owner_id})`);
    return totem;
  }

  deleteTotem(devno) {
    if (!devno) return false;
    const initialLen = this.tables.totems.length;
    this.tables.totems = this.tables.totems.filter(t => t.devno !== devno);
    this.save();
    return this.tables.totems.length < initialLen;
  }

  /**
   * Predicado de propriedade do RBAC: donos normais só enxergam as próprias máquinas.
   * userFilter ausente ou CRPADMIN vê tudo. Extraído de getTotemsList para que uma rota
   * nova (ex.: histórico por máquina) nunca precise reimplementar este três-vias e
   * divergir dele — as duas checagens usam exatamente a mesma fonte de verdade.
   */
  userOwnsTotem(userFilter, totem) {
    if (!userFilter || userFilter.role === 'CRPADMIN') return true;

    // Funcionário: a máquina tem que ser do dono que o cadastrou E estar liberada para ele.
    // Todas as consultas (totens, locais, vendas, alertas, stats) passam por aqui, então o
    // funcionário fica restrito às máquinas liberadas sem precisar de filtro em cada rota.
    if (userFilter.role === 'EMPLOYEE') {
      const employer = this.tables.users.find(u => u.id === userFilter.employerId);
      if (!employer || !this.userOwnsTotem(employer, totem)) return false;
      return userFilter.allMachines === true ||
        (Array.isArray(userFilter.allowedDevnos) && userFilter.allowedDevnos.includes(totem.devno));
    }

    return totem.owner_id === userFilter.id ||
      (totem.owner && (totem.owner === userFilter.responsible_name || totem.owner === userFilter.username));
  }

  // ==========================================
  // FUNCIONÁRIOS (cadastrados por donos de máquina própria)
  // ==========================================

  // Dono e Super Admin podem tudo nas máquinas que enxergam; o funcionário só o que foi liberado.
  hasPermission(user, perm) {
    if (!user) return false;
    if (user.role !== 'EMPLOYEE') return true;
    return Boolean(user.permissions && user.permissions[perm] === true);
  }

  isEmployeeActive(employee) {
    if (!employee || employee.active === false) return false;
    const employer = this.tables.users.find(u => u.id === employee.employerId);
    return Boolean(employer && employer.role === 'OWNER' && employer.franchiseType === 'PROPRIA');
  }

  _publicEmployee(e) {
    const { password_hash, ...safe } = e;
    const employer = this.tables.users.find(u => u.id === e.employerId);
    return {
      ...safe,
      employerName: employer ? (employer.responsible_name || employer.username) : '—',
      active: this.isEmployeeActive(e)
    };
  }

  _normalizeEmployeeAccess(employer, data, current = {}) {
    const permissions = {};
    EMPLOYEE_PERMISSIONS.forEach(p => {
      const incoming = data.permissions ? data.permissions[p] : undefined;
      permissions[p] = incoming !== undefined ? Boolean(incoming) : Boolean(current.permissions && current.permissions[p]);
    });

    const allMachines = data.allMachines !== undefined ? Boolean(data.allMachines) : current.allMachines !== false;
    let allowedDevnos = Array.isArray(data.allowedDevnos) ? data.allowedDevnos : (current.allowedDevnos || []);
    if (!allMachines) {
      // Só pode liberar máquina que é do próprio dono
      const ownDevnos = new Set(this.tables.totems.filter(t => this.userOwnsTotem(employer, t)).map(t => t.devno));
      const invalid = allowedDevnos.filter(d => !ownDevnos.has(d));
      if (invalid.length) throw new Error(`Máquina(s) que não pertencem a este dono: ${invalid.join(', ')}.`);
      if (allowedDevnos.length === 0) throw new Error('Escolha ao menos uma máquina para o funcionário.');
    } else {
      allowedDevnos = [];
    }
    return { permissions, allMachines, allowedDevnos };
  }

  getEmployees(employerId = null) {
    return this.tables.users
      .filter(u => u.role === 'EMPLOYEE' && (!employerId || u.employerId === employerId))
      .map(u => this._publicEmployee(u));
  }

  getEmployeeRaw(id) {
    return this.tables.users.find(u => u.id === id && u.role === 'EMPLOYEE') || null;
  }

  createEmployee(employerId, data = {}) {
    const employer = this.tables.users.find(u => u.id === employerId);
    if (!employer || employer.role !== 'OWNER') throw new Error('Dono não encontrado.');
    if (employer.franchiseType !== 'PROPRIA') {
      throw new Error('Apenas donos com vínculo de Máquina Própria podem cadastrar funcionários.');
    }

    const cleanEmail = (data.email || '').trim().toLowerCase();
    if (!cleanEmail) throw new Error('E-mail é obrigatório.');
    if (!data.responsible_name || !data.responsible_name.trim()) throw new Error('Nome do funcionário é obrigatório.');
    if (!data.password || data.password.length < 4) throw new Error('Senha deve ter pelo menos 4 caracteres.');
    if (this.tables.users.some(u => u.email.toLowerCase() === cleanEmail)) throw new Error('Este e-mail já está cadastrado.');

    const username = (data.username || cleanEmail).trim();
    if (this.tables.users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
      throw new Error('Este usuário já está cadastrado.');
    }

    const access = this._normalizeEmployeeAccess(employer, data);
    const employee = {
      id: ids.newUserId(),
      role: 'EMPLOYEE',
      username,
      email: cleanEmail,
      password_hash: hashPassword(data.password),
      responsible_name: data.responsible_name.trim(),
      phone: (data.phone || '').trim(),
      company_name: employer.company_name || '',
      employerId: employer.id,
      ...access,
      active: true,
      created_at: new Date().toISOString()
    };

    this.tables.users.push(employee);
    this.save();
    return this._publicEmployee(employee);
  }

  updateEmployee(employeeId, data = {}) {
    const employee = this.getEmployeeRaw(employeeId);
    if (!employee) throw new Error('Funcionário não encontrado.');
    const employer = this.tables.users.find(u => u.id === employee.employerId);
    if (!employer) throw new Error('Dono do funcionário não encontrado.');

    if (data.email !== undefined) {
      const cleanEmail = data.email.trim().toLowerCase();
      if (!cleanEmail) throw new Error('E-mail é obrigatório.');
      if (this.tables.users.some(u => u.id !== employeeId && u.email.toLowerCase() === cleanEmail)) {
        throw new Error('Já existe outro usuário cadastrado com este e-mail.');
      }
      employee.email = cleanEmail;
    }
    if (data.responsible_name !== undefined) {
      if (!data.responsible_name.trim()) throw new Error('Nome do funcionário é obrigatório.');
      employee.responsible_name = data.responsible_name.trim();
    }
    if (data.phone !== undefined) employee.phone = data.phone.trim();
    if (data.password && data.password.trim()) {
      if (data.password.trim().length < 4) throw new Error('Senha deve ter pelo menos 4 caracteres.');
      employee.password_hash = hashPassword(data.password.trim());
    }
    if (data.active !== undefined) employee.active = Boolean(data.active);

    Object.assign(employee, this._normalizeEmployeeAccess(employer, data, employee));
    employee.updated_at = new Date().toISOString();
    this.save();
    return this._publicEmployee(employee);
  }

  deleteEmployee(employeeId) {
    const before = this.tables.users.length;
    this.tables.users = this.tables.users.filter(u => !(u.id === employeeId && u.role === 'EMPLOYEE'));
    if (this.tables.users.length === before) return false;
    this.save();
    return true;
  }

  /**
   * Este usuário pode ver os dados desta máquina específica? Usada por rotas que recebem
   * um devno único (não uma lista já filtrada) e precisam de uma checagem 403/404.
   */
  canUserSeeTotem(user, devno) {
    const totem = this.getTotem(devno);
    if (!totem) return false;
    return this.userOwnsTotem(user, totem);
  }

  /**
   * Devolve uma CÓPIA do totem com as credenciais Cielo mascaradas, a menos que
   * isAdmin seja true. Nunca muta o totem original — quem chama isto às vezes tem em
   * mãos a referência viva da tabela (ex.: services/websocket.js antes de transmitir um
   * totem bruto por heartbeat/progresso de ciclo), e apagar `config.cielo` do objeto
   * real apagaria a credencial de verdade do banco.
   *
   * Extraído de getTotemsList() — antes só essa rota mascarava; o WebSocket transmitia
   * o totem cru (merchant key/secret da Cielo inclusos) para todo dashboard conectado,
   * em todo heartbeat e progresso de ciclo, independente do perfil de quem estava logado.
   */
  maskTotemCredentials(totem, isAdmin = false) {
    if (!totem) return null;
    const config = { ...(totem.config || {}) };
    if (!isAdmin) {
      delete config.cieloMerchantKey;
      delete config.cielo;
      if (config.cieloMerchantId) {
        config.cieloMerchantId = config.cieloMerchantId.slice(0, 4) + '****-****-' + config.cieloMerchantId.slice(-4);
      }
    }
    const { revenueToday, cyclesToday } = this.getTodayMetrics(totem.devno);
    return { ...totem, config, revenueToday, totalCyclesToday: cyclesToday };
  }

  getTotemsList(userFilter = null) {
    let totems = this.tables.totems.filter(t => this.userOwnsTotem(userFilter, t));

    return totems.map(t => {
      const isOwner = userFilter && userFilter.role === 'CRPADMIN';
      return this.maskTotemCredentials(t, isOwner);
    });
  }

  getTotem(devno) {
    const t = this.tables.totems.find(st => st.devno === devno);
    if (!t) return null;
    return this.maskTotemCredentials(t, true);
  }

  /**
   * Referência CRUA (não a cópia mascarada de getTotem/maskTotemCredentials) do totem dentro
   * de this.tables.totems, para quem precisa MUTAR e persistir — save() serializa this.tables
   * diretamente, então mutar a cópia de getTotem() e chamar save() é sempre um no-op
   * silencioso (achado testando updateTotemConfig: o vídeo customizado "salvava" na resposta
   * da rota mas sumia ao reabrir o modal, porque nunca tinha ido para o array de verdade).
   * Todo método que MUDA um totem e chama save() tem que passar por aqui, não por getTotem().
   */
  _findTotemRaw(devno) {
    return this.tables.totems.find(t => t.devno === devno) || null;
  }

  // Faturamento e ciclos realmente de HOJE, calculados a partir do histórico de transações
  getTodayMetrics(devno) {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    const todayTxs = (this.tables.transactions || []).filter(t => {
      if (t.devno !== devno || (t.status && t.status !== 'APPROVED') || !t.timestamp) return false;
      const d = new Date(t.timestamp);
      return d >= startOfDay && d < endOfDay;
    });

    return {
      revenueToday: todayTxs.reduce((acc, t) => acc + Number(t.paymentMethod === 'Cupom / Gratuidade' ? 0 : (t.amount || 0)), 0),
      cyclesToday: todayTxs.length
    };
  }

  upsertTotem(data) {
    const devno = data.devno || data.totemId;
    if (!devno) return null;

    let index = this.tables.totems.findIndex(t => t.devno === devno);
    const existing = index !== -1 ? this.tables.totems[index] : null;

    const doorLocked = data.doorLocked !== undefined ? data.doorLocked : (data.isDoorClosed !== undefined ? data.isDoorClosed : true);
    const liquidLevel = data.liquidLevelPercent;
    const liquidLevelOk = data.isLiquidLevelOk;

    const base = existing || {
      devno: devno,
      name: data.name || data.machineName || `Totem #${devno}`,
      location: data.location || "Ponto a Cadastrar",
      depotno: data.depotno || "DEP-01",
      branno: data.branno || "BR-01",
      owner_id: data.owner_id || "USR-CRPADMIN",
      owner: data.owner || "Jonathan",
      boxCount: 1,
      status: "IDLE",
      totalCyclesToday: 0,
      revenueToday: 0,
      liquidLevelPercent: null,
      isLiquidLevelOk: null,
      doorLocked: true,
      config: {
        basicPrice: 14.0,
        intermediatePrice: 17.0,
        advancedPrice: 20.0,
        basicDurationSec: 360,
        intermediateDurationSec: 420,
        advancedDurationSec: 480,
        isPixEnabled: true,
        isCreditEnabled: true,
        isDebitEnabled: true,
        isCouponsEnabled: true,
        modes: {
          basica: { isEnabled: true, priceInCents: 1400, uvSeconds: 60, mistSpraySeconds: 15, mistSaturationSeconds: 45, thermalDryingSeconds: 120, ozoneExhaustSeconds: 115, fragranceSeconds: 5, fragranceDuringDrying: false },
          intermediaria: { isEnabled: true, priceInCents: 1700, uvSeconds: 75, mistSpraySeconds: 20, mistSaturationSeconds: 45, thermalDryingSeconds: 150, ozoneExhaustSeconds: 125, fragranceSeconds: 5, fragranceDuringDrying: false },
          avancada: { isEnabled: true, priceInCents: 2000, uvSeconds: 90, mistSpraySeconds: 25, mistSaturationSeconds: 45, thermalDryingSeconds: 180, ozoneExhaustSeconds: 135, fragranceSeconds: 5, fragranceDuringDrying: false }
        },
        cieloMerchantId: "",
        cieloMerchantKey: ""
      }
    };

    const updated = {
      ...base,
      ...data,
      devno: devno,
      name: data.name || data.machineName || base.name,
      owner_id: data.owner_id || base.owner_id || "USR-CRPADMIN",
      owner: data.owner || base.owner || "Jonathan",
      doorLocked: doorLocked,
      liquidLevelPercent: liquidLevel !== undefined ? liquidLevel : base.liquidLevelPercent,
      isLiquidLevelOk: liquidLevelOk !== undefined
        ? Boolean(liquidLevelOk)
        : (liquidLevel !== undefined ? Number(liquidLevel) > 10 : base.isLiquidLevelOk),
      status: data.status || (data.machineState ? (data.machineState.includes('CLEAN') ? 'CLEANING' : (data.machineState === 'MAINTENANCE' ? 'MAINTENANCE' : 'IDLE')) : base.status),
      config: base.config, // Preserva integralmente as configurações salvas em banco
      lastHeartbeat: new Date().toISOString()
    };

    if (index !== -1) {
      this.tables.totems[index] = updated;
    } else {
      this.tables.totems.push(updated);
      console.log(`[DATABASE] ✨ Novo Totem registrado com sucesso: ${devno} (${updated.name})`);
    }

    this.save();
    return updated;
  }

  updateTotemConfig(devno, newConfig, userRole = 'CRPADMIN') {
    let totem = this._findTotemRaw(devno);
    if (!totem) {
      totem = this.upsertTotem({ devno });
    }

    // Se NÃO for CRPADMIN, impede alteração de credenciais Cielo (Ecommerce, Conecta, Pinpad)
    const safeConfig = { ...newConfig };
    if (userRole !== 'CRPADMIN') {
      delete safeConfig.cieloMerchantId;
      delete safeConfig.cieloMerchantKey;
      delete safeConfig.cielo;
    }

    // Merge profundo de config
    const oldConfig = totem.config || {};
    const oldModes = oldConfig.modes || {};
    const oldPayment = oldConfig.paymentMethods || {};

    const incomingModes = safeConfig.modes || {};
    const incomingPayment = safeConfig.paymentMethods || {};

    const mergedModes = {
      basica: {
        isEnabled: incomingModes.basica?.isEnabled !== undefined ? Boolean(incomingModes.basica.isEnabled) : (safeConfig.basicEnabled !== undefined ? Boolean(safeConfig.basicEnabled) : (oldModes.basica?.isEnabled !== false)),
        priceInCents: incomingModes.basica?.priceInCents !== undefined ? Number(incomingModes.basica.priceInCents) : (safeConfig.basicPrice !== undefined ? Math.round(Number(safeConfig.basicPrice) * 100) : (oldModes.basica?.priceInCents || 1400)),
        uvSeconds: incomingModes.basica?.uvSeconds !== undefined ? Number(incomingModes.basica.uvSeconds) : (safeConfig.basicUvTime !== undefined ? Number(safeConfig.basicUvTime) : (oldModes.basica?.uvSeconds || 60)),
        mistSpraySeconds: incomingModes.basica?.mistSpraySeconds !== undefined ? Number(incomingModes.basica.mistSpraySeconds) : (safeConfig.basicSmokeControlTime !== undefined ? Number(safeConfig.basicSmokeControlTime) : (oldModes.basica?.mistSpraySeconds || 15)),
        mistSaturationSeconds: incomingModes.basica?.mistSaturationSeconds !== undefined ? Number(incomingModes.basica.mistSaturationSeconds) : (oldModes.basica?.mistSaturationSeconds || 45),
        thermalDryingSeconds: incomingModes.basica?.thermalDryingSeconds !== undefined ? Number(incomingModes.basica.thermalDryingSeconds) : (safeConfig.basicDryingTime !== undefined ? Number(safeConfig.basicDryingTime) : (oldModes.basica?.thermalDryingSeconds || 120)),
        ozoneExhaustSeconds: incomingModes.basica?.ozoneExhaustSeconds !== undefined ? Number(incomingModes.basica.ozoneExhaustSeconds) : (safeConfig.basicExhaustTime !== undefined ? Number(safeConfig.basicExhaustTime) : (oldModes.basica?.ozoneExhaustSeconds || 115)),
        fragranceSeconds: incomingModes.basica?.fragranceSeconds !== undefined ? Number(incomingModes.basica.fragranceSeconds) : (oldModes.basica?.fragranceSeconds || 5),
        fragranceDuringDrying: incomingModes.basica?.fragranceDuringDrying !== undefined ? Boolean(incomingModes.basica.fragranceDuringDrying) : Boolean(oldModes.basica?.fragranceDuringDrying)
      },
      intermediaria: {
        isEnabled: incomingModes.intermediaria?.isEnabled !== undefined ? Boolean(incomingModes.intermediaria.isEnabled) : (safeConfig.interEnabled !== undefined ? Boolean(safeConfig.interEnabled) : (oldModes.intermediaria?.isEnabled !== false)),
        priceInCents: incomingModes.intermediaria?.priceInCents !== undefined ? Number(incomingModes.intermediaria.priceInCents) : (safeConfig.intermediatePrice !== undefined ? Math.round(Number(safeConfig.intermediatePrice) * 100) : (oldModes.intermediaria?.priceInCents || 1700)),
        uvSeconds: incomingModes.intermediaria?.uvSeconds !== undefined ? Number(incomingModes.intermediaria.uvSeconds) : (safeConfig.interUvTime !== undefined ? Number(safeConfig.interUvTime) : (oldModes.intermediaria?.uvSeconds || 75)),
        mistSpraySeconds: incomingModes.intermediaria?.mistSpraySeconds !== undefined ? Number(incomingModes.intermediaria.mistSpraySeconds) : (safeConfig.interSmokeControlTime !== undefined ? Number(safeConfig.interSmokeControlTime) : (oldModes.intermediaria?.mistSpraySeconds || 20)),
        mistSaturationSeconds: incomingModes.intermediaria?.mistSaturationSeconds !== undefined ? Number(incomingModes.intermediaria.mistSaturationSeconds) : (oldModes.intermediaria?.mistSaturationSeconds || 45),
        thermalDryingSeconds: incomingModes.intermediaria?.thermalDryingSeconds !== undefined ? Number(incomingModes.intermediaria.thermalDryingSeconds) : (safeConfig.interDryingTime !== undefined ? Number(safeConfig.interDryingTime) : (oldModes.intermediaria?.thermalDryingSeconds || 150)),
        ozoneExhaustSeconds: incomingModes.intermediaria?.ozoneExhaustSeconds !== undefined ? Number(incomingModes.intermediaria.ozoneExhaustSeconds) : (safeConfig.interExhaustTime !== undefined ? Number(safeConfig.interExhaustTime) : (oldModes.intermediaria?.ozoneExhaustSeconds || 125)),
        fragranceSeconds: incomingModes.intermediaria?.fragranceSeconds !== undefined ? Number(incomingModes.intermediaria.fragranceSeconds) : (oldModes.intermediaria?.fragranceSeconds || 5),
        fragranceDuringDrying: incomingModes.intermediaria?.fragranceDuringDrying !== undefined ? Boolean(incomingModes.intermediaria.fragranceDuringDrying) : Boolean(oldModes.intermediaria?.fragranceDuringDrying)
      },
      avancada: {
        isEnabled: incomingModes.avancada?.isEnabled !== undefined ? Boolean(incomingModes.avancada.isEnabled) : (safeConfig.advEnabled !== undefined ? Boolean(safeConfig.advEnabled) : (oldModes.avancada?.isEnabled !== false)),
        priceInCents: incomingModes.avancada?.priceInCents !== undefined ? Number(incomingModes.avancada.priceInCents) : (safeConfig.advancedPrice !== undefined ? Math.round(Number(safeConfig.advancedPrice) * 100) : (oldModes.avancada?.priceInCents || 2000)),
        uvSeconds: incomingModes.avancada?.uvSeconds !== undefined ? Number(incomingModes.avancada.uvSeconds) : (safeConfig.advUvTime !== undefined ? Number(safeConfig.advUvTime) : (oldModes.avancada?.uvSeconds || 90)),
        mistSpraySeconds: incomingModes.avancada?.mistSpraySeconds !== undefined ? Number(incomingModes.avancada.mistSpraySeconds) : (safeConfig.advSmokeControlTime !== undefined ? Number(safeConfig.advSmokeControlTime) : (oldModes.avancada?.mistSpraySeconds || 25)),
        mistSaturationSeconds: incomingModes.avancada?.mistSaturationSeconds !== undefined ? Number(incomingModes.avancada.mistSaturationSeconds) : (oldModes.avancada?.mistSaturationSeconds || 45),
        thermalDryingSeconds: incomingModes.avancada?.thermalDryingSeconds !== undefined ? Number(incomingModes.avancada.thermalDryingSeconds) : (safeConfig.advDryingTime !== undefined ? Number(safeConfig.advDryingTime) : (oldModes.avancada?.thermalDryingSeconds || 180)),
        ozoneExhaustSeconds: incomingModes.avancada?.ozoneExhaustSeconds !== undefined ? Number(incomingModes.avancada.ozoneExhaustSeconds) : (safeConfig.advExhaustTime !== undefined ? Number(safeConfig.advExhaustTime) : (oldModes.avancada?.ozoneExhaustSeconds || 135)),
        fragranceSeconds: incomingModes.avancada?.fragranceSeconds !== undefined ? Number(incomingModes.avancada.fragranceSeconds) : (oldModes.avancada?.fragranceSeconds || 5),
        fragranceDuringDrying: incomingModes.avancada?.fragranceDuringDrying !== undefined ? Boolean(incomingModes.avancada.fragranceDuringDrying) : Boolean(oldModes.avancada?.fragranceDuringDrying)
      }
    };

    const mergedPayment = {
      isPixEnabled: incomingPayment.isPixEnabled !== undefined ? Boolean(incomingPayment.isPixEnabled) : (safeConfig.isPixEnabled !== undefined ? Boolean(safeConfig.isPixEnabled) : (oldPayment.isPixEnabled !== false)),
      isCreditEnabled: incomingPayment.isCreditEnabled !== undefined ? Boolean(incomingPayment.isCreditEnabled) : (safeConfig.isCreditEnabled !== undefined ? Boolean(safeConfig.isCreditEnabled) : Boolean(oldPayment.isCreditEnabled)),
      isDebitEnabled: incomingPayment.isDebitEnabled !== undefined ? Boolean(incomingPayment.isDebitEnabled) : (safeConfig.isDebitEnabled !== undefined ? Boolean(safeConfig.isDebitEnabled) : Boolean(oldPayment.isDebitEnabled)),
      isCouponsEnabled: incomingPayment.isCouponsEnabled !== undefined ? Boolean(incomingPayment.isCouponsEnabled) : (safeConfig.isCouponsEnabled !== undefined ? Boolean(safeConfig.isCouponsEnabled) : (oldPayment.isCouponsEnabled !== false))
    };

    // Merge profundo das credenciais Cielo (Pinpad/Conecta/Ecommerce) — parametrização remota por máquina
    const mergedCielo = safeConfig.cielo
      ? { ...(oldConfig.cielo || {}), ...safeConfig.cielo, devno, updatedAt: new Date().toISOString() }
      : oldConfig.cielo;

    totem.config = {
      ...oldConfig,
      ...safeConfig,
      basicPrice: mergedModes.basica.priceInCents / 100,
      intermediatePrice: mergedModes.intermediaria.priceInCents / 100,
      advancedPrice: mergedModes.avancada.priceInCents / 100,
      basicEnabled: mergedModes.basica.isEnabled,
      interEnabled: mergedModes.intermediaria.isEnabled,
      advEnabled: mergedModes.avancada.isEnabled,
      isPixEnabled: mergedPayment.isPixEnabled,
      isCreditEnabled: mergedPayment.isCreditEnabled,
      isDebitEnabled: mergedPayment.isDebitEnabled,
      isCouponsEnabled: mergedPayment.isCouponsEnabled,
      modes: mergedModes,
      paymentMethods: mergedPayment,
      cielo: mergedCielo
    };

    this.save();
    return totem;
  }

  // Realoca um totem para outro local. Não mexe em nenhum campo do depot de destino: várias
  // máquinas podem compartilhar o mesmo depotno (2 ou mais totens no mesmo local) — quem
  // sabe "onde a máquina está" é sempre totem.depotno, nunca um devno único gravado no depot.
  relocateTotem(devno, newDepotno) {
    const newDepot = this.tables.depots.find(d => d.depotno === newDepotno);
    if (!newDepot) return null;

    const totem = this._findTotemRaw(devno) || this.upsertTotem({ devno });
    totem.depotno = newDepot.depotno;
    totem.branno = newDepot.branno;
    totem.location = newDepot.name || newDepot.depotna || newDepot.address;

    this.save();
    return { totem, depot: newDepot };
  }

  // ==========================================
  // DEPOTS & FILIAIS
  // ==========================================

  // Um local (depot) pode ter 2 ou mais máquinas alocadas ao mesmo tempo — a fonte única de
  // verdade de "quais totens estão neste local" é totem.depotno, nunca um campo devno único
  // dentro do depot (esse campo era sobrescrito silenciosamente a cada nova alocação e só
  // suportava 1 máquina por ponto de instalação).
  getTotemsAtDepot(depotno) {
    return this.tables.totems.filter(t => t.depotno === depotno);
  }

  getDepotsList(userFilter = null) {
    let depots = this.tables.depots;

    // Antes o userFilter era aceito e ignorado: qualquer dono enxergava todos os pontos de
    // instalação da rede, incluindo revenueToday e commissionPercent de máquinas de outros
    // franqueados. Reusa o mesmo filtro de propriedade do getTotemsList para não haver dois
    // critérios de RBAC divergentes.
    if (userFilter && userFilter.role !== 'CRPADMIN') {
      depots = depots.filter(d => this.getTotemsAtDepot(d.depotno).some(t => this.userOwnsTotem(userFilter, t)));
    }

    return depots.map(d => {
      const totemsHere = this.getTotemsAtDepot(d.depotno);
      const visibleTotems = (userFilter && userFilter.role !== 'CRPADMIN')
        ? totemsHere.filter(t => this.userOwnsTotem(userFilter, t))
        : totemsHere;

      let revenueToday = 0;
      let cyclesToday = 0;
      let onlineCount = 0;
      visibleTotems.forEach(t => {
        const metrics = this.getTodayMetrics(t.devno);
        revenueToday += metrics.revenueToday;
        cyclesToday += metrics.cyclesToday;
        if (t.status !== 'OFFLINE') onlineCount++;
      });

      return {
        ...d,
        // devno é mantido só por compatibilidade com telas antigas que assumiam 1 máquina
        // por local (aponta para a primeira máquina alocada); devnos traz a lista completa.
        devno: visibleTotems[0]?.devno || '',
        devnos: visibleTotems.map(t => t.devno),
        totemCount: visibleTotems.length,
        totemStatus: visibleTotems.length === 0 ? '' : (onlineCount > 0 ? 'IDLE' : 'OFFLINE'),
        totemOwner: visibleTotems[0] ? (visibleTotems[0].owner || visibleTotems[0].owner_id) : '',
        revenueToday,
        cyclesToday
      };
    });
  }

  addDepot(depotData) {
    const depot = {
      depotno: depotData.depotno || ids.nextSequentialId('DEP', this.tables.depots.map(d => d.depotno)),
      depotna: depotData.depotna || "Ponto de Instalação",
      branno: depotData.branno || "BR-01",
      address: depotData.address || "",
      contactPerson: depotData.contactPerson || "",
      phone: depotData.phone || "",
      devno: depotData.devno || "",
      dailyTrafficMotos: Number(depotData.dailyTrafficMotos || 0),
      commissionPercent: Number(depotData.commissionPercent || 0),
      createdAt: new Date().toISOString(),
      ...depotData
    };
    this.tables.depots.push(depot);
    this.save();
    return depot;
  }

  deleteDepot(depotno) {
    if (!depotno) return false;
    const initialLen = this.tables.depots.length;
    this.tables.depots = this.tables.depots.filter(d => d.depotno !== depotno);
    this.save();
    return this.tables.depots.length < initialLen;
  }

  getBranchesList() {
    return this.tables.branches;
  }

  addBranch(branchData) {
    const branch = {
      branno: branchData.branno || ids.nextSequentialId('BR', this.tables.branches.map(b => b.branno)),
      branna: branchData.branna || "Filial Regional",
      cocode: branchData.cocode || "CAPAXERO",
      compno: branchData.compno || "87550094",
      manager: branchData.manager || "",
      phone: branchData.phone || "",
      active: true,
      createdAt: new Date().toISOString(),
      ...branchData
    };
    this.tables.branches.push(branch);
    this.save();
    return branch;
  }

  getOwnersList() {
    return this.tables.users.filter(u => u.role !== 'EMPLOYEE').map(u => ({
      id: u.id,
      name: u.responsible_name || u.username,
      company: u.company_name,
      cnpj: u.cnpj,
      email: u.email,
      role: u.role
    }));
  }

  // ==========================================
  // TRANSAÇÕES & TELEMETRIA
  // ==========================================

  addTransaction(tx) {
    // Evita contar a mesma venda duas vezes quando o mesmo pedido é confirmado
    // por mais de um caminho (ex.: sync do totem via /telemetry/transactions
    // e, em paralelo, o webhook/polling de confirmação da Cielo) — ambos chamam
    // addTransaction() para o mesmo orderId, o que antes duplicava ciclos/faturamento.
    if (tx.orderId && tx.devno) {
      const existing = this.tables.transactions.find(t =>
        t.orderId === tx.orderId && t.devno === tx.devno && t.status === 'APPROVED'
      );
      if (existing) {
        return existing;
      }
    }

    const newTx = {
      id: ids.newTransactionId(),
      timestamp: new Date().toISOString(),
      status: "APPROVED",
      ...tx
    };

    // Modalidade canônica. O mesmo ciclo chegava como 'INTERMEDIARIA' (rotas),
    // 'Intermediária' (APK) ou 'inter' (simulador), e getStats() só contava a primeira
    // grafia — o gráfico de modalidades exibia menos ciclos que o total de vendas.
    // modeLabel guarda a grafia de exibição; mode passa a ser sempre canônico.
    newTx.modeLabel = modeLabel(tx.mode) || tx.mode || null;
    newTx.mode = normalizeModeOrDefault(tx.mode);

    this.tables.transactions.unshift(newTx);
    if (this.tables.transactions.length > 1000) {
      this.tables.transactions.pop();
    }

    let totem = this._findTotemRaw(tx.devno);
    if (!totem && tx.devno) {
      totem = this.upsertTotem({ devno: tx.devno, name: tx.totemName });
    }

    if (totem && newTx.status === "APPROVED") {
      totem.totalCyclesToday = (totem.totalCyclesToday || 0) + 1;
      totem.revenueToday = (totem.revenueToday || 0) + Number(newTx.paymentMethod === 'Cupom / Gratuidade' ? 0 : (newTx.amount || 0));

      // Contador vitalício de ciclos da máquina — dispara um alerta de manutenção
      // preventiva a cada 100 ciclos completados (100, 200, 300...), mesmo que o
      // alerta do marco anterior ainda não tenha sido resolvido.
      totem.lifetimeCycles = (totem.lifetimeCycles || 0) + 1;
      this._countSupplyWash(totem.devno, newTx.mode);
      const lastAlertedThreshold = totem.lastCycleMaintenanceThreshold || 0;
      const currentThreshold = Math.floor(totem.lifetimeCycles / 100) * 100;
      if (currentThreshold > lastAlertedThreshold) {
        totem.lastCycleMaintenanceThreshold = currentThreshold;
        this.addAlert({
          devno: totem.devno,
          totemName: totem.name,
          type: 'MAINTENANCE',
          severity: 'Média',
          priority: 'Média',
          issueType: 'Limpeza',
          assignee: '',
          message: `Manutenção preventiva recomendada: a máquina ${totem.name || totem.devno} ultrapassou ${currentThreshold} ciclos de uso (total acumulado: ${totem.lifetimeCycles}).`
        });
      }
    }

    this.save();

    // O JSON guarda só as últimas 1.000 vendas; com Postgres, cada venda também vai para o
    // banco (services/liveSalesSync.js). Falha aqui nunca impede o registro da venda.
    if (typeof this.onTransactionAdded === 'function') {
      try { this.onTransactionAdded(newTx); } catch (err) { console.error('[VENDAS] Erro ao enfileirar venda:', err.message); }
    }
    return newTx;
  }

  getTransactions(limit = 50, userFilter = null) {
    let txs = this.tables.transactions;
    if (userFilter && userFilter.role !== 'CRPADMIN') {
      const ownedDevnos = new Set(this.getTotemsList(userFilter).map(t => t.devno));
      txs = txs.filter(t => ownedDevnos.has(t.devno));
    }
    return txs.slice(0, limit);
  }

  updateHeartbeat(devno, telemetry) {
    // Referência crua de this.tables.totems, não this.getTotem() — getTotem() passa por
    // maskTotemCredentials(), que devolve um CLONE ({...totem, ...}). Mutar o clone e chamar
    // save() (que serializa this.tables direto) gravava sempre o totem antigo: toda telemetria
    // de heartbeat — status, trava da porta, nível de líquido, ciclo em andamento — era
    // perdida silenciosamente a cada chamada, e só sobrevivia por acidente quando
    // upsertTotem/broadcastToDashboard(TOTEM_HEARTBEAT) eram chamados com os mesmos dados por
    // outro caminho. Corrigido para casar com o padrão já usado em transferTotemOwner (L395).
    let totem = this.tables.totems.find(t => t.devno === devno);
    if (!totem) {
      totem = this.upsertTotem({ devno, ...telemetry });
    }

    // Sem sensor real de temperatura ou nível de fragrância na máquina (ver Upus3Packet do APK,
    // que só define canais para porta e nível de líquido) — esses dois campos não são aceitos
    // aqui de propósito, para não persistir números fabricados como se fossem telemetria real.
    totem.status = telemetry.status || totem.status;
    if (telemetry.doorLocked !== undefined) totem.doorLocked = telemetry.doorLocked;
    if (telemetry.liquidLevelPercent !== undefined) totem.liquidLevelPercent = telemetry.liquidLevelPercent;
    if (telemetry.isLiquidLevelOk !== undefined) totem.isLiquidLevelOk = telemetry.isLiquidLevelOk;
    if (telemetry.currentCycle !== undefined) totem.currentCycle = telemetry.currentCycle;
    // appVersion/versionCode: o heartbeat os enviava desde sempre e este método os descartava
    // (só ficavam gravados no primeiro contato, via login/register — routes/api.js). Sem isso
    // o painel continua mostrando a versão antiga depois de uma atualização remota do APK.
    if (telemetry.appVersion !== undefined) totem.appVersion = telemetry.appVersion;
    if (telemetry.versionCode !== undefined) totem.versionCode = telemetry.versionCode;
    delete totem.temperature;
    delete totem.fragranceLevelPercent;
    totem.lastHeartbeat = new Date().toISOString();

    this.save();
    return this.maskTotemCredentials(totem, true);
  }

  // Marca como OFFLINE qualquer totem sem heartbeat há mais de `timeoutMs`
  // (o APK manda heartbeat a cada 60s — ver 03_web_backend_totem_integration_guide.md).
  // Sem isso, uma máquina desligada da tomada fica "Disponível" no painel para sempre,
  // pois o último status recebido (ex: IDLE) nunca é substituído.
  markStaleTotemsOffline(timeoutMs = 3 * 60 * 1000) {
    const now = Date.now();
    const changed = [];
    for (const totem of this.tables.totems) {
      if (totem.status === 'OFFLINE') continue;
      const last = totem.lastHeartbeat ? new Date(totem.lastHeartbeat).getTime() : 0;
      if (!last || now - last > timeoutMs) {
        totem.status = 'OFFLINE';
        changed.push(totem.devno);
      }
    }
    if (changed.length) this.save();
    return changed;
  }

  markTotemOffline(devno) {
    const totem = this._findTotemRaw(devno);
    if (!totem || totem.status === 'OFFLINE') return null;
    totem.status = 'OFFLINE';
    this.save();
    return totem;
  }

  recordCycleComplete(devno, cycleData) {
    let totem = this._findTotemRaw(devno);
    if (!totem) {
      totem = this.upsertTotem({ devno });
    }

    totem.status = "IDLE";
    totem.currentCycle = null;
    // O ciclo concluído não estima consumo. O estoque só muda quando o sensor envia uma
    // nova leitura ou quando um técnico registra um reabastecimento explícito.

    this.save();
    return totem;
  }

  // ==========================================
  // ALERTAS
  // ==========================================

  addAlert(alertData) {
    const alert = {
      id: ids.newAlertId(),
      timestamp: new Date().toISOString(),
      resolved: false,
      ...alertData
    };

    this.tables.alerts.unshift(alert);
    this.save();
    return alert;
  }

  // Abre uma Ordem de Manutenção: coloca a máquina em manutenção e registra o alerta
  // correspondente (mesmo save() persiste os dois, pois ambos vivem em this.tables).
  openMaintenanceOrder(devno, data = {}) {
    const totem = this._findTotemRaw(devno);
    if (!totem) return null;

    totem.status = 'MAINTENANCE';

    const priority = data.priority || 'Média';
    const alert = this.addAlert({
      devno,
      totemName: totem.name,
      type: 'MAINTENANCE',
      severity: priority,
      priority,
      issueType: data.issueType || 'Outro',
      assignee: data.assignee || '',
      message: data.description || `Ordem de manutenção aberta para ${totem.name}`
    });

    return { totem, alert };
  }

  addMaintenanceComment(alertId, data = {}) {
    const alert = this.tables.alerts.find(a => a.id === alertId);
    if (!alert) return null;

    const text = (data.text || '').trim();
    if (!text) return null;

    if (!Array.isArray(alert.comments)) alert.comments = [];
    alert.comments.push({
      id: ids.newCommentId(),
      text,
      author: data.author || 'Admin',
      timestamp: new Date().toISOString()
    });

    this.save();
    return alert;
  }

  // Relatório de atendimento preenchido pelo técnico. Fica dentro da própria OM (mesmo save()),
  // e cada nova versão substitui a anterior mantendo quem e quando preencheu pela primeira vez.
  saveMaintenanceReport(alertId, report, author) {
    const alert = this.tables.alerts.find(a => a.id === alertId);
    if (!alert) return null;

    const now = new Date().toISOString();
    const previous = alert.report || null;
    alert.report = {
      ...report,
      createdAt: previous?.createdAt || now,
      createdBy: previous?.createdBy || author,
      updatedAt: now,
      updatedBy: author
    };
    if (report.technician) alert.assignee = report.technician;

    this.save();
    return alert;
  }

  // --- Link do técnico por OM ---
  // O token fica numa tabela própria, nunca dentro da OM: as OMs abertas são enviadas
  // pelo WebSocket para todas as conexões e o link não pode vazar por ali.
  getOmLinkToken(alertId, author = 'Sistema') {
    const existing = this.tables.omLinks.find(l => l.alertId === alertId);
    if (existing) return existing.token;
    const token = crypto.randomBytes(24).toString('base64url');
    this.tables.omLinks.push({ token, alertId, createdAt: new Date().toISOString(), createdBy: author });
    this.save();
    return token;
  }

  // Gera um link novo; o anterior deixa de funcionar
  regenerateOmLinkToken(alertId, author = 'Sistema') {
    this.tables.omLinks = this.tables.omLinks.filter(l => l.alertId !== alertId);
    return this.getOmLinkToken(alertId, author);
  }

  getAlertByOmLinkToken(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const link = this.tables.omLinks.find(l => l.token === token);
    if (!link) return null;
    return this.tables.alerts.find(a => a.id === link.alertId && a.type === 'MAINTENANCE') || null;
  }

  getAlerts(activeOnly = false, userFilter = null) {
    let alerts = this.tables.alerts;
    if (userFilter && userFilter.role !== 'CRPADMIN') {
      const ownedDevnos = new Set(this.getTotemsList(userFilter).map(t => t.devno));
      alerts = alerts.filter(a => ownedDevnos.has(a.devno));
    }
    if (activeOnly) {
      return alerts.filter(a => !a.resolved);
    }
    return alerts;
  }

  resolveAlert(alertId) {
    const alert = this.tables.alerts.find(a => a.id === alertId);
    if (alert) {
      alert.resolved = true;
      alert.resolvedAt = new Date().toISOString();

      // Resolver uma Ordem de Manutenção devolve a máquina para operação
      // (só se ela ainda estiver em manutenção — não sobrescreve ERROR/OFFLINE supervenientes).
      if (alert.type === 'MAINTENANCE' && alert.devno) {
        const totem = this._findTotemRaw(alert.devno);
        if (totem && totem.status === 'MAINTENANCE') {
          totem.status = 'IDLE';
        }
      }

      this.save();
    }
    return alert;
  }

  clearAllMaintenanceOrders(userFilter = null) {
    const devnosToReset = new Set();
    if (userFilter && userFilter.role !== 'CRPADMIN') {
      const ownedDevnos = new Set(this.getTotemsList(userFilter).map(t => t.devno));
      this.tables.alerts = (this.tables.alerts || []).filter(a => {
        if (ownedDevnos.has(a.devno)) {
          devnosToReset.add(a.devno);
          return false;
        }
        return true;
      });
    } else {
      (this.tables.alerts || []).forEach(a => { if (a.devno) devnosToReset.add(a.devno); });
      this.tables.alerts = [];
    }

    (this.tables.totems || []).forEach(t => {
      if ((devnosToReset.has(t.devno) || userFilter?.role === 'CRPADMIN') && (t.status === 'MAINTENANCE' || t.status === 'ERROR')) {
        t.status = 'IDLE';
      }
    });

    // Links de técnico das OMs apagadas deixam de existir
    const remaining = new Set(this.tables.alerts.map(a => a.id));
    this.tables.omLinks = this.tables.omLinks.filter(l => remaining.has(l.alertId));

    this.save();
    return true;
  }

  getWeeklyRoute(userFilter = null) {
    let route = this.tables.weeklyRoute || [];
    if (userFilter && userFilter.role !== 'CRPADMIN') {
      const ownedDevnos = new Set(this.getTotemsList(userFilter).map(t => t.devno));
      route = route.filter(r => !r.devno || ownedDevnos.has(r.devno));
    }
    return route;
  }

  addWeeklyRouteStop(data = {}) {
    if (!Array.isArray(this.tables.weeklyRoute)) this.tables.weeklyRoute = [];
    const totem = data.devno ? this.getTotem(data.devno) : null;
    const newStop = {
      id: 'ROUTE-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      devno: data.devno || '',
      title: data.title || (totem ? totem.name : 'Nova Parada'),
      location: data.location || (totem ? totem.location : 'Local não informado'),
      priority: data.priority || 'Média',
      dayOfWeek: data.dayOfWeek || 'Segunda-feira',
      technician: data.technician || 'Técnico Responsável',
      notes: data.notes || '',
      createdAt: new Date().toISOString()
    };
    this.tables.weeklyRoute.push(newStop);
    this.save();
    return newStop;
  }

  updateWeeklyRouteOrder(orderedIds = []) {
    if (!Array.isArray(this.tables.weeklyRoute)) this.tables.weeklyRoute = [];
    const map = new Map(this.tables.weeklyRoute.map(r => [r.id, r]));
    const reordered = [];
    orderedIds.forEach(id => {
      if (map.has(id)) {
        reordered.push(map.get(id));
        map.delete(id);
      }
    });
    map.forEach(item => reordered.push(item));
    this.tables.weeklyRoute = reordered;
    this.save();
    return this.tables.weeklyRoute;
  }

  deleteWeeklyRouteStop(id) {
    if (!Array.isArray(this.tables.weeklyRoute)) this.tables.weeklyRoute = [];
    this.tables.weeklyRoute = this.tables.weeklyRoute.filter(r => r.id !== id);
    this.save();
    return true;
  }

  clearWeeklyRoute() {
    this.tables.weeklyRoute = [];
    this.save();
    return true;
  }

  // ==========================================
  // ESTATÍSTICAS & RELATÓRIOS (COM RBAC)
  // ==========================================

  getStats(userFilter = null) {
    const totemsList = this.getTotemsList(userFilter);
    const totalTotems = totemsList.length;
    const onlineTotems = totemsList.filter(t => t.status !== "OFFLINE").length;
    const cleaningTotems = totemsList.filter(t => t.status === "CLEANING").length;
    const alertTotems = totemsList.filter(t => {
      const hasPercent = t.liquidLevelPercent !== null && t.liquidLevelPercent !== undefined && Number.isFinite(Number(t.liquidLevelPercent));
      return t.status === "ERROR" || t.isLiquidLevelOk === false || (hasPercent && Number(t.liquidLevelPercent) <= 20);
    }).length;

    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const ownedDevnos = new Set(totemsList.map(t => t.devno));

    const todayTxs = this.tables.transactions.filter(t => {
      if (!t.timestamp || (t.status && t.status !== 'APPROVED')) return false;
      if (userFilter && userFilter.role !== 'CRPADMIN' && !ownedDevnos.has(t.devno)) return false;
      const d = new Date(t.timestamp);
      return d >= startOfDay && d < endOfDay;
    });

    const totalRevenueToday = todayTxs.reduce((acc, t) => acc + Number(t.paymentMethod === 'Cupom / Gratuidade' ? 0 : (t.amount || 0)), 0);
    const totalCyclesToday = todayTxs.length;

    const activeAlertsCount = this.getAlerts(true, userFilter).length;

    // Normaliza na leitura também: as linhas gravadas antes da correção ainda têm a
    // modalidade acentuada ('Intermediária'), que a comparação direta por chave ignorava.
    const modeCounts = { BASICA: 0, INTERMEDIARIA: 0, AVANCADA: 0 };
    todayTxs.forEach(t => {
      const mode = normalizeMode(t.mode);
      if (mode && modeCounts[mode] !== undefined) {
        modeCounts[mode]++;
      }
    });

    return {
      totalRevenueToday,
      totalCyclesToday,
      totalTotems,
      onlineTotems,
      cleaningTotems,
      alertTotems,
      activeAlertsCount,
      modeCounts
    };
  }

  getIncomeReport(userFilter = null) {
    // getDepotsList já soma revenueToday/cyclesToday de todas as máquinas alocadas no local
    // (um local pode ter 2 ou mais totens) e já aplica o RBAC de propriedade — não há mais
    // necessidade de refiltrar por um único devno por depot aqui.
    const depotsList = this.getDepotsList(userFilter);

    // Admin vê todos os locais (inclusive vazios), como antes; dono só os que têm máquina dele
    const depotStats = depotsList
      .filter(dep => (userFilter && userFilter.role !== 'CRPADMIN') ? dep.totemCount > 0 : true)
      .map(dep => {
        const revenue = dep.revenueToday;
        const cycles = dep.cyclesToday;
        const commission = (revenue * dep.commissionPercent) / 100;
        const netRevenue = revenue - commission;

        return {
          depotno: dep.depotno,
          depotna: dep.depotna,
          devno: dep.devno,
          totemCount: dep.totemCount,
          cycles,
          revenue,
          commissionPercent: dep.commissionPercent,
          commissionAmount: commission,
          netRevenue
        };
      });

    const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const now = new Date();
    const historicalRevenue = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dayName = i === 0 ? 'Hoje' : days[d.getDay()];
      const dayIso = d.toISOString().slice(0, 10);

      const dayTxs = this.tables.transactions.filter(t => {
        return t.timestamp && t.timestamp.slice(0, 10) === dayIso && t.status === 'APPROVED' &&
          (userFilter && userFilter.role !== 'CRPADMIN' ? ownedDevnos.has(t.devno) : true);
      });

      const dayRevenue = dayTxs.reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const dayCycles = dayTxs.length;

      historicalRevenue.push({
        day: dayName,
        date: dayIso,
        cycles: dayCycles,
        revenue: dayRevenue
      });
    }

    return {
      depotStats,
      historicalRevenue,
      weekTotalRevenue: historicalRevenue.reduce((acc, d) => acc + d.revenue, 0),
      weekTotalCycles: historicalRevenue.reduce((acc, d) => acc + d.cycles, 0)
    };
  }

  // Gerenciamento de Pedidos Pendentes (Em Memória)
  createPendingOrder(order) {
    this.pendingOrders.set(order.orderId, {
      ...order,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    return this.pendingOrders.get(order.orderId);
  }

  getPendingOrder(orderId) {
    if (this.pendingOrders.has(orderId)) {
      return this.pendingOrders.get(orderId);
    }
    const tx = this.tables.transactions.find(t => t.orderId === orderId);
    if (tx) {
      return {
        orderId: tx.orderId,
        devno: tx.devno,
        mode: tx.mode,
        amount: tx.amount,
        paymentMethod: tx.paymentMethod,
        status: tx.status,
        nsu: tx.nsu,
        authCode: tx.authCode,
        updatedAt: tx.timestamp
      };
    }
    return null;
  }

  updatePendingOrder(orderId, updates) {
    const order = this.pendingOrders.get(orderId) || { orderId };
    const updated = { ...order, ...updates, updatedAt: new Date().toISOString() };
    this.pendingOrders.set(orderId, updated);
    return updated;
  }

  // ==========================================
  // CONTROLE DE INSUMOS POR MÁQUINA
  // ==========================================
  // Catálogo (supplies): o que é usado e quanto custa cada embalagem. Do admin vale para a
  // rede toda (ownerId null); do dono, só para ele e seus funcionários.
  // Instalações (supplyInstalls): uma por insumo em uso em cada máquina. Cada lavagem
  // aprovada soma no contador da instalação ativa; "trocar" fecha a atual (vira histórico)
  // e abre outra zerada, guardando o preço pago naquela embalagem.

  _supplyOwnerId(user) {
    if (!user || user.role === 'CRPADMIN') return null;
    return user.role === 'EMPLOYEE' ? user.employerId : user.id;
  }

  _canSeeSupply(user, supply) {
    if (!user || user.role === 'CRPADMIN') return true;
    return !supply.ownerId || supply.ownerId === this._supplyOwnerId(user);
  }

  canEditSupply(user, supply) {
    if (!user || !supply) return false;
    if (user.role === 'CRPADMIN') return true;
    return user.role === 'OWNER' && supply.ownerId === user.id;
  }

  _countSupplyWash(devno, mode) {
    for (const inst of this.tables.supplyInstalls) {
      if (inst.devno !== devno || inst.replacedAt) continue;
      inst.washes = (inst.washes || 0) + 1;
      if (!inst.byMode) inst.byMode = {};
      inst.byMode[mode] = (inst.byMode[mode] || 0) + 1;
    }
  }

  getSupply(id) {
    return this.tables.supplies.find(s => s.id === id) || null;
  }

  createSupply(data, user) {
    const now = new Date().toISOString();
    const supply = {
      id: ids.prefixedId('SUP'),
      name: data.name,
      unit: data.unit,
      packageSize: data.packageSize,
      price: data.price,
      ownerId: this._supplyOwnerId(user),
      active: true,
      createdAt: now,
      updatedAt: now
    };
    this.tables.supplies.push(supply);
    this.save();
    return supply;
  }

  updateSupply(id, data) {
    const supply = this.getSupply(id);
    if (!supply) return null;
    Object.assign(supply, data, { updatedAt: new Date().toISOString() });
    this.save();
    return supply;
  }

  // Exclusão lógica: o histórico de trocas continua apontando para o insumo
  archiveSupply(id) {
    const supply = this.getSupply(id);
    if (!supply) return null;
    supply.active = false;
    supply.updatedAt = new Date().toISOString();
    this.tables.supplyInstalls.forEach(inst => {
      if (inst.supplyId === id && !inst.replacedAt) inst.replacedAt = supply.updatedAt;
    });
    this.save();
    return supply;
  }

  getSupplyInstall(id) {
    return this.tables.supplyInstalls.find(i => i.id === id) || null;
  }

  // Instala um insumo na máquina. Se já houver um ativo do mesmo tipo, ele é encerrado
  // (é a "troca"): o contador dele vira histórico e o novo começa do zero.
  installSupply(devno, supply, data, user) {
    const now = new Date().toISOString();
    const author = user?.responsible_name || user?.username || 'Admin';
    const current = this.tables.supplyInstalls.find(i => i.devno === devno && i.supplyId === supply.id && !i.replacedAt);
    if (current) {
      current.replacedAt = now;
      current.replacedBy = author;
    }

    const install = {
      id: ids.prefixedId('INS'),
      devno,
      supplyId: supply.id,
      supplyName: supply.name,
      unit: supply.unit,
      quantity: data.quantity,
      price: data.price,
      notes: data.notes || '',
      washes: 0,
      byMode: {},
      installedAt: now,
      installedBy: author,
      replacedAt: null,
      replacedBy: null
    };
    this.tables.supplyInstalls.push(install);
    this.save();
    return { install, previous: current || null };
  }

  // Para de acompanhar o insumo na máquina sem abrir um novo
  removeSupplyInstall(id, user) {
    const inst = this.getSupplyInstall(id);
    if (!inst || inst.replacedAt) return null;
    inst.replacedAt = new Date().toISOString();
    inst.replacedBy = user?.responsible_name || user?.username || 'Admin';
    this.save();
    return inst;
  }

  // Visão consolidada para a aba de insumos, já filtrada pelas máquinas do usuário
  getSuppliesOverview(user) {
    const totems = this.tables.totems.filter(t => this.userOwnsTotem(user, t));
    const devnos = new Set(totems.map(t => t.devno));
    const catalog = this.tables.supplies.filter(s => this._canSeeSupply(user, s));
    const installs = this.tables.supplyInstalls.filter(i => devnos.has(i.devno));
    const closed = installs.filter(i => i.replacedAt && i.washes > 0);

    // Rendimento médio de uma embalagem: primeiro na própria máquina, depois na rede visível
    const avgWashes = (devno, supplyId) => {
      const own = closed.filter(i => i.devno === devno && i.supplyId === supplyId);
      const pool = own.length ? own : closed.filter(i => i.supplyId === supplyId);
      if (!pool.length) return null;
      return pool.reduce((sum, i) => sum + i.washes, 0) / pool.length;
    };

    const withMetrics = (inst) => {
      const avg = avgWashes(inst.devno, inst.supplyId);
      const washes = inst.washes || 0;
      return {
        ...inst,
        costPerWash: inst.replacedAt
          ? (washes > 0 && inst.price != null ? inst.price / washes : null)
          : (avg && inst.price != null ? inst.price / avg : null),
        consumptionPerWash: inst.replacedAt && washes > 0 && inst.quantity ? inst.quantity / washes : null,
        expectedWashes: inst.replacedAt ? null : (avg ? Math.round(avg) : null),
        remainingPct: inst.replacedAt || !avg ? null : Math.max(0, Math.round((1 - washes / avg) * 100))
      };
    };

    const machines = totems.map(t => ({
      devno: t.devno,
      name: t.name || t.devno,
      depotno: t.depotno || null,
      status: t.status || 'OFFLINE',
      installs: installs.filter(i => i.devno === t.devno && !i.replacedAt).map(withMetrics)
    }));

    const history = installs
      .filter(i => i.replacedAt)
      .sort((a, b) => new Date(b.replacedAt) - new Date(a.replacedAt))
      .slice(0, 200)
      .map(withMetrics);

    return {
      catalog: catalog.map(s => ({ ...s, editable: this.canEditSupply(user, s) })),
      machines,
      history
    };
  }

  // ==========================================
  // CUSTOS OPERACIONAIS (RELATÓRIOS)
  // ==========================================
  // Item com scope 'ALL' vale para todas as máquinas. Item com scope = devno vale só para
  // aquela máquina: com `replaces` ele substitui um item geral (ex.: aluguel diferente ou
  // isento ali); sem `replaces` é um custo a mais só dela.

  getCostConfig() {
    return { items: this.tables.costItems, settings: this.tables.costSettings };
  }

  getCostItem(id) {
    return this.tables.costItems.find(c => c.id === id) || null;
  }

  createCostItem(data) {
    const now = new Date().toISOString();
    const item = { id: ids.prefixedId('CST'), ...data, createdAt: now, updatedAt: now };
    this.tables.costItems.push(item);
    this.save();
    return item;
  }

  updateCostItem(id, data) {
    const item = this.getCostItem(id);
    if (!item) return null;
    Object.assign(item, data, { updatedAt: new Date().toISOString() });
    this.save();
    return item;
  }

  // Apagar um item geral também apaga os ajustes que as máquinas tinham sobre ele
  deleteCostItem(id) {
    const before = this.tables.costItems.length;
    this.tables.costItems = this.tables.costItems.filter(c => c.id !== id && c.replaces !== id);
    if (this.tables.costItems.length === before) return false;
    this.save();
    return true;
  }

  updateCostSettings(data) {
    this.tables.costSettings = { ...this.tables.costSettings, ...data, updatedAt: new Date().toISOString() };
    this.save();
    return this.tables.costSettings;
  }

  // ==========================================
  // CONFIGURAÇÕES DO SISTEMA (CIELO PADRÃO)
  // ==========================================
  getSystemSettings() {
    return this.tables.systemSettings || {
      defaultCieloMerchantId: "5e4fc2b8-11e3-4f9c-ab97-fb7baaea405b",
      defaultCieloMerchantKey: "FMnlYedXdu5Xoa5n3hczfHh8yAMbYF7logQQ4qPL"
    };
  }

  updateSystemSettings(updates) {
    this.tables.systemSettings = {
      ...this.getSystemSettings(),
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.save();
    return this.tables.systemSettings;
  }

  // ==========================================
  // CUPONS & VOUCHERS QR CODE
  // ==========================================
  // --- Dono do cupom ---
  // ownerId null = cupom da rede (admin). Dono e funcionário só enxergam e gerenciam os
  // cupons da conta do dono; o admin enxerga e gerencia todos.
  couponOwnerIdFor(user) {
    if (!user || user.role === 'CRPADMIN') return null;
    return user.role === 'EMPLOYEE' ? user.employerId : user.id;
  }

  canManageCoupon(user, coupon) {
    if (!user || !coupon) return false;
    if (user.role === 'CRPADMIN') return true;
    return Boolean(coupon.ownerId) && coupon.ownerId === this.couponOwnerIdFor(user);
  }

  // Cupom de dono só vale nas máquinas dele. Sem máquina informada, mantém o comportamento antigo.
  couponValidOnTotem(coupon, totemId) {
    if (!coupon?.ownerId) return true;
    const clean = String(totemId || '').trim().toUpperCase();
    if (!clean) return true;
    const owner = this.tables.users.find(u => u.id === coupon.ownerId);
    const totem = this.tables.totems.find(t => String(t.devno).toUpperCase() === clean);
    return Boolean(owner && totem && this.userOwnsTotem(owner, totem));
  }

  getCouponsList() {
    return (this.tables.coupons || []).map(c => ({
      ...c,
      redemptions: Array.isArray(c.redemptions) ? c.redemptions : [],
      maxUsagesPerCpf: Number(c.maxUsagesPerCpf) > 0 ? Number(c.maxUsagesPerCpf) : 1,
      requireCpf: c.requireCpf !== false
    }));
  }

  getCoupon(code) {
    if (!code) return null;
    const clean = code.trim().toUpperCase();
    const coupon = (this.tables.coupons || []).find(c => c.code.toUpperCase() === clean);
    if (!coupon) return null;

    // Compatibilidade com cupons criados antes do controle por CPF
    if (!Array.isArray(coupon.redemptions)) coupon.redemptions = [];
    if (coupon.maxUsagesPerCpf === undefined) coupon.maxUsagesPerCpf = 1;
    if (coupon.requireCpf === undefined) coupon.requireCpf = true;

    return coupon;
  }

  /** Quantas vezes um CPF específico já resgatou este cupom. */
  countCpfUsages(coupon, cpf) {
    const clean = sanitizeCpf(cpf);
    if (!coupon || !clean || !Array.isArray(coupon.redemptions)) return 0;
    return coupon.redemptions.filter(r => sanitizeCpf(r.cpf) === clean).length;
  }

  /** Histórico de CPFs que utilizaram o cupom (mais recentes primeiro). */
  getCouponRedemptions(code) {
    const coupon = this.getCoupon(code);
    if (!coupon) return null;
    return [...(coupon.redemptions || [])].sort((a, b) =>
      String(b.redeemedAt || '').localeCompare(String(a.redeemedAt || ''))
    );
  }

  /**
   * Remove um registro de resgate (libera novamente aquele CPF).
   * Devolve o cupom atualizado, ou null se o cupom/registro não existir.
   */
  removeCouponRedemption(code, redemptionId) {
    const coupon = this.getCoupon(code);
    if (!coupon) return null;

    const index = (coupon.redemptions || []).findIndex(r => String(r.id) === String(redemptionId));
    if (index === -1) return null;

    coupon.redemptions.splice(index, 1);
    coupon.currentUsages = Math.max(0, (coupon.currentUsages || 0) - 1);
    if (coupon.currentUsages < (coupon.maxUsages || 1)) {
      coupon.isUsed = false;
    }

    this.save();
    return coupon;
  }

  /** Todos os CPFs registrados na rede, agregados por CPF. */
  getAllCouponRedemptions() {
    const rows = [];
    for (const coupon of (this.tables.coupons || [])) {
      for (const r of (coupon.redemptions || [])) {
        rows.push({ ...r, couponCode: coupon.code, couponDescription: coupon.description });
      }
    }
    return rows.sort((a, b) => String(b.redeemedAt || '').localeCompare(String(a.redeemedAt || '')));
  }

  addCoupon(data) {
    const code = (data.code || '').trim().toUpperCase();
    if (!code) throw new Error('Código do cupom é obrigatório.');

    const maxUsages = Number(data.maxUsages) > 0 ? Number(data.maxUsages) : 1;
    const discountPercent = Math.min(100, Math.max(1, Number(data.discountPercent) || 10));
    const applicableMode = data.applicableMode && data.applicableMode !== 'TODOS' ? data.applicableMode.toUpperCase() : null;

    // Máquinas permitidas (null = válido para todas as máquinas)
    let allowedTotems = null;
    if (Array.isArray(data.allowedTotems)) {
      allowedTotems = data.allowedTotems.filter(t => t && t !== 'TODAS' && t !== 'ALL').map(t => t.trim().toUpperCase());
      if (allowedTotems.length === 0) allowedTotems = null;
    } else if (typeof data.allowedTotems === 'string' && data.allowedTotems.trim() && data.allowedTotems !== 'TODAS') {
      allowedTotems = [data.allowedTotems.trim().toUpperCase()];
    }

    // Limite de utilizações por CPF (0 ou vazio = sem limite individual)
    const rawPerCpf = Number(data.maxUsagesPerCpf);
    const maxUsagesPerCpf = Number.isFinite(rawPerCpf) && rawPerCpf > 0 ? Math.floor(rawPerCpf) : 1;

    // Exigir CPF do cliente para validar/resgatar (padrão: sim)
    const requireCpf = data.requireCpf === undefined ? true : Boolean(data.requireCpf);

    let index = (this.tables.coupons || []).findIndex(c => c.code.toUpperCase() === code);
    const existing = index !== -1 ? this.tables.coupons[index] : null;

    const currentUsages = existing ? (existing.currentUsages || 0) : 0;
    const coupon = {
      code,
      description: data.description || `Desconto de ${discountPercent}%`,
      discountPercent,
      applicableMode,
      allowedTotems,
      maxUsages,
      maxUsagesPerCpf,
      requireCpf,
      currentUsages,
      isUsed: currentUsages >= maxUsages,
      redemptions: existing && Array.isArray(existing.redemptions) ? existing.redemptions : [],
      // Conta dona do cupom (null = rede/admin). Editar sem informar mantém o dono atual.
      ownerId: data.ownerId !== undefined ? (data.ownerId || null) : (existing?.ownerId || null),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (index !== -1) {
      this.tables.coupons[index] = coupon;
    } else {
      this.tables.coupons.unshift(coupon);
    }

    this.save();
    return coupon;
  }

  deleteCoupon(code) {
    if (!code) return false;
    const clean = code.trim().toUpperCase();
    const initialLen = this.tables.coupons.length;
    this.tables.coupons = this.tables.coupons.filter(c => c.code.toUpperCase() !== clean);
    this.save();
    return this.tables.coupons.length < initialLen;
  }

  resetCoupon(code) {
    if (!code) return null;
    const clean = code.trim().toUpperCase();
    const cp = this.tables.coupons.find(c => c.code.toUpperCase() === clean);
    if (cp) {
      cp.currentUsages = 0;
      cp.isUsed = false;
      cp.usedAt = null;
      cp.usedByTotem = null;
      cp.redemptions = [];
      this.save();
      return cp;
    }
    return null;
  }

  /**
   * Verifica se o cupom pode ser utilizado pelo CPF informado.
   * Retorna { error, message } quando bloqueado, ou null quando liberado.
   */
  checkCouponCpf(coupon, rawCpf) {
    const cpf = sanitizeCpf(rawCpf);

    if (!cpf) {
      // Etapa de CPF desligada em services/cpf.js: resgate sem CPF é aceito.
      if (!COUPON_CPF_ENABLED || coupon.requireCpf === false) return null;
      return { error: 'COUPON_CPF_REQUIRED', message: 'Informe o CPF do cliente para utilizar este cupom.' };
    }

    if (!isValidCpf(cpf)) {
      return { error: 'COUPON_CPF_INVALID', message: 'CPF inválido. Confira os números digitados.' };
    }

    const perCpf = Number(coupon.maxUsagesPerCpf) > 0 ? Number(coupon.maxUsagesPerCpf) : 1;
    const used = this.countCpfUsages(coupon, cpf);
    if (used >= perCpf) {
      return {
        error: 'COUPON_CPF_LIMIT_REACHED',
        message: perCpf === 1
          ? `O CPF ${formatCpf(cpf)} já utilizou este cupom.`
          : `O CPF ${formatCpf(cpf)} já utilizou este cupom ${used} de ${perCpf} vezes permitidas.`
      };
    }

    return null;
  }

  redeemCoupon(code, totemId, details = {}) {
    const coupon = this.getCoupon(code);
    if (!coupon) return null;

    const cleanTotem = (totemId || details.totemId || '').trim().toUpperCase();
    if (!this.couponValidOnTotem(coupon, cleanTotem)) {
      return { error: 'COUPON_NOT_ALLOWED_ON_THIS_TOTEM', message: `Este cupom não é válido para a máquina ${totemId}.` };
    }
    if (coupon.allowedTotems && coupon.allowedTotems.length > 0 && cleanTotem) {
      const isAllowed = coupon.allowedTotems.some(t => t === cleanTotem || t === 'TODAS');
      if (!isAllowed) {
        return { error: 'COUPON_NOT_ALLOWED_ON_THIS_TOTEM', message: `Este cupom não é válido para a máquina ${totemId}.` };
      }
    }

    // Controle de utilização por CPF (limite individual do portador)
    const cpfCheck = this.checkCouponCpf(coupon, details.cpf);
    if (cpfCheck) return cpfCheck;

    const maxUsages = coupon.maxUsages || 1;
    if (coupon.currentUsages >= maxUsages || coupon.isUsed) {
      return { error: 'COUPON_EXHAUSTED', message: 'Este cupom já atingiu o limite máximo de utilizações.' };
    }

    coupon.currentUsages = (coupon.currentUsages || 0) + 1;
    if (coupon.currentUsages >= maxUsages) {
      coupon.isUsed = true;
    }

    coupon.usedAt = new Date().toISOString();
    coupon.usedByTotem = totemId || details.totemId || "TOTEM-CPX-001";
    if (details.selectedMode) coupon.lastUsedMode = details.selectedMode;
    if (details.orderId) coupon.lastOrderId = details.orderId;

    // Registra o CPF que resgatou (exibido na aba Cupons do painel web)
    const cpf = sanitizeCpf(details.cpf);
    if (!Array.isArray(coupon.redemptions)) coupon.redemptions = [];
    coupon.redemptions.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      cpf,
      cpfFormatted: cpf ? formatCpf(cpf) : '',
      redeemedAt: coupon.usedAt,
      totemId: coupon.usedByTotem,
      selectedMode: details.selectedMode || null,
      orderId: details.orderId || null,
      discountPercent: coupon.discountPercent,
      discountAppliedInCents: Number(details.discountAppliedInCents) || 0
    });

    this.save();
    return coupon;
  }

  // ==========================================
  // CÓDIGOS DE INDICAÇÃO
  // ==========================================
  // Cada dono cadastra os próprios códigos (ownerId; null = rede/admin). O cliente digita
  // o código no totem; o resgate fica registrado para o dono saber quem indicou.
  canManageReferral(user, referral) {
    return this.canManageCoupon(user, referral);
  }

  getReferralsList() {
    return (this.tables.referrals || []).map(r => ({
      ...r,
      redemptions: Array.isArray(r.redemptions) ? r.redemptions : []
    }));
  }

  getReferral(code, { exact = false } = {}) {
    if (!code) return null;
    const clean = String(code).trim().toUpperCase();
    const list = this.tables.referrals || [];
    const found = list.find(r => r.code.toUpperCase() === clean);
    if (found || exact || !/^\d+$/.test(clean)) return found || null;
    // Códigos numéricos (matrículas): "457" encontra "0457" quando só existe um candidato
    const bare = clean.replace(/^0+/, '');
    const matches = list.filter(r => /^\d+$/.test(r.code) && r.code.replace(/^0+/, '') === bare);
    return matches.length === 1 ? matches[0] : null;
  }

  addReferral(data) {
    const code = (data.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) throw new Error('Código de indicação é obrigatório (use letras, números, - ou _).');

    const rawDiscount = Number(data.discountPercent);
    const discountPercent = Number.isFinite(rawDiscount) ? Math.min(99, Math.max(0, Math.floor(rawDiscount))) : 0;
    const rawMax = Number(data.maxUsages);
    const maxUsages = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : 0; // 0 = sem limite

    let allowedTotems = null;
    if (Array.isArray(data.allowedTotems)) {
      allowedTotems = data.allowedTotems.filter(t => t && t !== 'TODAS' && t !== 'ALL').map(t => String(t).trim().toUpperCase());
      if (allowedTotems.length === 0) allowedTotems = null;
    }

    const list = this.tables.referrals;
    const index = list.findIndex(r => r.code.toUpperCase() === code);
    const existing = index !== -1 ? list[index] : null;

    // Valor que o parceiro paga ao indicador por uso (em centavos); 0 = indicação sem repasse
    const rawReward = data.rewardCents !== undefined ? Number(data.rewardCents)
      : data.rewardValue !== undefined ? Math.round(Number(String(data.rewardValue).replace(',', '.')) * 100)
      : (existing?.rewardCents || 0);
    const rewardCents = Number.isFinite(rawReward) ? Math.min(100000, Math.max(0, Math.round(rawReward))) : 0;
    const partner = data.partner !== undefined ? (String(data.partner || '').trim().toUpperCase() || null) : (existing?.partner || null);

    const referral = {
      code,
      name: String(data.name || '').trim() || code,
      description: String(data.description || '').trim(),
      partner,
      rewardCents,
      discountPercent,
      maxUsages,
      allowedTotems,
      active: data.active === undefined ? (existing ? existing.active !== false : true) : Boolean(data.active),
      currentUsages: existing ? (existing.currentUsages || 0) : 0,
      redemptions: existing && Array.isArray(existing.redemptions) ? existing.redemptions : [],
      ownerId: data.ownerId !== undefined ? (data.ownerId || null) : (existing?.ownerId || null),
      ...(existing?.seedId ? { seedId: existing.seedId } : {}),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (index !== -1) list[index] = referral;
    else list.unshift(referral);

    this.save();
    return referral;
  }

  deleteReferral(code) {
    if (!code) return false;
    const clean = String(code).trim().toUpperCase();
    const before = this.tables.referrals.length;
    this.tables.referrals = this.tables.referrals.filter(r => r.code.toUpperCase() !== clean);
    this.save();
    return this.tables.referrals.length < before;
  }

  /** Motivo pelo qual o código não vale nesta máquina/momento, ou null se estiver liberado. */
  referralBlockReason(referral, totemId) {
    if (referral.active === false) return 'Este código de indicação está desativado.';
    if (referral.maxUsages > 0 && (referral.currentUsages || 0) >= referral.maxUsages) {
      return 'Este código de indicação atingiu o limite de usos.';
    }
    if (!this.couponValidOnTotem(referral, totemId)) {
      return `Este código não é válido para a máquina ${totemId}.`;
    }
    const clean = String(totemId || '').trim().toUpperCase();
    if (clean && Array.isArray(referral.allowedTotems) && referral.allowedTotems.length > 0 && !referral.allowedTotems.includes(clean)) {
      return `Este código não é válido para a máquina ${totemId}.`;
    }
    return null;
  }

  redeemReferral(code, totemId, details = {}) {
    const referral = this.getReferral(code);
    if (!referral) return null;
    const reason = this.referralBlockReason(referral, totemId);
    if (reason) return { error: 'REFERRAL_NOT_ALLOWED', message: reason };

    referral.currentUsages = (referral.currentUsages || 0) + 1;
    if (!Array.isArray(referral.redemptions)) referral.redemptions = [];
    referral.redemptions.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      redeemedAt: new Date().toISOString(),
      totemId: totemId || details.totemId || null,
      selectedMode: details.selectedMode || null,
      orderId: details.orderId || null,
      discountPercent: referral.discountPercent,
      discountAppliedInCents: Number(details.discountAppliedInCents) || 0,
      // valor do repasse congelado no momento do uso: mudar o valor depois não altera o passado
      rewardCents: Number(referral.rewardCents) || 0
    });
    this.save();
    return referral;
  }

  // ==========================================
  // REPASSE DE INDICAÇÕES (janelas de pagamento)
  // ==========================================
  // Quanto cada indicador tem a receber entre `from` (inclusive) e `to` (exclusive), ISO.
  // `codes` (opcional) restringe aos códigos que o usuário pode ver; `devnos` às máquinas filtradas.
  referralPayoutSummary({ from, to, partner = null, codes = null, devnos = null } = {}) {
    const start = from ? new Date(from) : new Date(0);
    const end = to ? new Date(to) : new Date(8640000000000000);
    const wantPartner = partner ? String(partner).trim().toUpperCase() : null;
    const allowed = codes ? new Set(codes) : null;
    const machines = devnos ? new Set(devnos.map(d => String(d).toUpperCase())) : null;
    const items = [];
    for (const r of this.tables.referrals || []) {
      if (allowed && !allowed.has(r.code)) continue;
      if (wantPartner && (r.partner || '') !== wantPartner) continue;
      let uses = 0;
      let amountCents = 0;
      for (const red of r.redemptions || []) {
        const when = new Date(red.redeemedAt);
        if (!(when >= start && when < end)) continue;
        if (machines && red.totemId && !machines.has(String(red.totemId).toUpperCase())) continue;
        uses++;
        amountCents += red.rewardCents !== undefined ? (Number(red.rewardCents) || 0) : (Number(r.rewardCents) || 0);
      }
      items.push({ code: r.code, name: r.name, partner: r.partner || null, ownerId: r.ownerId || null, rewardCents: Number(r.rewardCents) || 0, active: r.active !== false, uses, amountCents });
    }
    items.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, 'pt-BR'));
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      partner: wantPartner,
      items,
      totalUses: items.reduce((s, i) => s + i.uses, 0),
      totalCents: items.reduce((s, i) => s + i.amountCents, 0),
      referrersWithUses: items.filter(i => i.uses > 0).length
    };
  }

  getReferralPayouts() {
    return this.tables.referralPayouts || [];
  }

  getReferralPayout(id) {
    return (this.tables.referralPayouts || []).find(p => p.id === id) || null;
  }

  // Janela já registrada (mesmo parceiro e mesma conta) que se sobrepõe ao período pedido
  overlappingReferralPayout({ from, to, partner, ownerId }) {
    const a = new Date(from), b = new Date(to);
    return (this.tables.referralPayouts || []).find(p =>
      (p.partner || null) === (partner || null) && (p.ownerId || null) === (ownerId || null) &&
      new Date(p.from) < b && a < new Date(p.to)) || null;
  }

  // Congela o resumo do período: o relatório da janela não muda se novos usos chegarem depois
  createReferralPayout({ from, to, partner, ownerId, codes, label, createdBy }) {
    const summary = this.referralPayoutSummary({ from, to, partner, codes });
    const payout = {
      id: `PAY-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      label: String(label || '').trim() || null,
      partner: summary.partner,
      ownerId: ownerId || null,
      from: summary.from,
      to: summary.to,
      status: 'PENDING',
      items: summary.items.filter(i => i.uses > 0).map(({ code, name, uses, amountCents, rewardCents }) => ({ code, name, uses, amountCents, rewardCents })),
      totalUses: summary.totalUses,
      totalCents: summary.totalCents,
      referrersWithUses: summary.referrersWithUses,
      createdAt: new Date().toISOString(),
      createdBy: createdBy || null,
      paidAt: null,
      paidBy: null
    };
    this.tables.referralPayouts.unshift(payout);
    this.save();
    return payout;
  }

  setReferralPayoutStatus(id, paid, by) {
    const p = this.getReferralPayout(id);
    if (!p) return null;
    p.status = paid ? 'PAID' : 'PENDING';
    p.paidAt = paid ? new Date().toISOString() : null;
    p.paidBy = paid ? (by || null) : null;
    this.save();
    return p;
  }

  deleteReferralPayout(id) {
    const before = this.tables.referralPayouts.length;
    this.tables.referralPayouts = this.tables.referralPayouts.filter(p => p.id !== id);
    this.save();
    return this.tables.referralPayouts.length < before;
  }

  // `onlyFor` (opcional) restringe aos cupons que aquele usuário gerencia
  resetCoupons(scope = 'ALL', onlyFor = null) {
    let count = 0;
    for (const cp of (this.tables.coupons || [])) {
      if (onlyFor && !this.canManageCoupon(onlyFor, cp)) continue;
      cp.isUsed = false;
      cp.usedAt = null;
      cp.usedByTotem = null;
      cp.currentUsages = 0;
      cp.redemptions = [];
      count++;
    }
    this.save();
    return count;
  }
}

module.exports = new RelationalDatabase();
