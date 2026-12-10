/**
 * Painel Capaxero — Frontend Controller Oficial
 * Conectado exclusivamente aos dados reais do Banco de Dados Relacional e WebSocket.
 * Sem dados mockados: totens, locais, donos, alertas, transações e cupons sincronizados ao vivo.
 */

function fmtBRL(n) {
  return 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Funcionalidades que o dono libera para cada funcionário (mesmas chaves do backend)
const EMPLOYEE_PERMISSIONS = ['viewRevenue', 'remoteCommands', 'configureMachine', 'couponsMaintenance'];
const EMPLOYEE_PERMISSION_LABELS = {
  viewRevenue: 'Faturamento',
  remoteCommands: 'Comandos remotos',
  configureMachine: 'Configurar',
  couponsMaintenance: 'Cupons e manutenção'
};

const fmtNum = (n, max = 2) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: max });
const fmtShortDate = (iso) => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
// Converte "89,90" / "1.250,00" / "89.90" para número (vazio vira '')
const parseBRNumber = (v) => {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  return raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
};

// Resultado do atendimento técnico de uma OM
const OM_OUTCOMES = {
  RESOLVIDO: { label: 'Resolvido', tone: 'green' },
  RETORNO: { label: 'Precisa de retorno', tone: 'orange' },
  AGUARDANDO_PECA: { label: 'Aguardando peça', tone: 'blue' }
};

const OM_CHECKLIST_LABELS = [
  ['camara', 'Câmara de higienização limpa'],
  ['sanitizante', 'Nível de sanitizante conferido'],
  ['uv', 'Lâmpadas UV funcionando'],
  ['porta', 'Porta e trava operando'],
  ['ventilacao', 'Ventilação e secagem ok'],
  ['pagamento', 'Pagamento testado (Pix/cartão)'],
  ['conexao', 'Máquina online na nuvem'],
  ['ciclo_teste', 'Ciclo de teste completo']
];

// Datas de <input type="date"> no fuso local (toISOString usaria UTC e pularia um dia à noite)
function toISODateLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseISODateLocal(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function maskCNPJ(val) {
  return (val || '')
    .replace(/\D/g, '')
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
    .slice(0, 18);
}

function maskPhone(val) {
  const digits = (val || '').replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 10) {
    return digits.replace(/^(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
  }
  return digits.replace(/^(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3');
}

/** Somente os dígitos de um CPF (remove máscara). */
function onlyDigits(val) {
  return String(val || '').replace(/\D+/g, '');
}

/** Máscara progressiva de CPF: 000.000.000-00 */
function maskCPF(val) {
  return onlyDigits(val)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
}

/** Formata um CPF completo; devolve o valor original quando incompleto. */
function fmtCPF(val) {
  const d = onlyDigits(val);
  if (d.length !== 11) return String(val || '—');
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Validação oficial de CPF pelos dígitos verificadores. */
function isValidCPF(val) {
  const cpf = onlyDigits(val);
  if (cpf.length !== 11) return false;
  if (cpf.split('').every(d => d === cpf[0])) return false;

  for (let round = 9; round <= 10; round++) {
    let sum = 0;
    for (let i = 0; i < round; i++) sum += Number(cpf[i]) * (round + 1 - i);
    let digit = (sum * 10) % 11;
    if (digit === 10) digit = 0;
    if (digit !== Number(cpf[round])) return false;
  }
  return true;
}

function svgIcon(inner) {
  return `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em;">${inner}</svg>`;
}

// Conjunto de ícones em linha (substitui os emojis usados na interface do painel)
const ICONS = {
  ok: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'),
  warn: svgIcon('<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>'),
  err: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  lock: svgIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>'),
  unlock: svgIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 017.5-2"/>'),
  gear: svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 13a7.97 7.97 0 000-2l2.1-1.6-2-3.4-2.5 1a8 8 0 00-1.7-1L14.9 2h-3.8l-.4 2.9a8 8 0 00-1.7 1l-2.5-1-2 3.4L6.6 10a7.97 7.97 0 000 2l-2.1 1.7 2 3.4 2.5-1a8 8 0 001.7 1l.4 3h3.8l.4-3a8 8 0 001.7-1l2.5 1 2-3.4L19.4 13z"/>'),
  plug: svgIcon('<path d="M9 2v6M15 2v6M6 9h12l-1 4a5 5 0 01-10 0L6 9z"/><path d="M12 17v5"/>'),
  wrench: svgIcon('<path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.8 2.8-2-2 2.8-2.8z"/>'),
  film: svgIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4M17 10h4M3 15h4M17 15h4"/>'),
  upload: svgIcon('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/><path d="M12 11v6M9 14l3-3 3 3"/>'),
  trash: svgIcon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13a2 2 0 002 2h6a2 2 0 002-2l1-13"/><path d="M10 11v6M14 11v6"/>'),
  ticket: svgIcon('<path d="M3 8a2 2 0 012-2h14a2 2 0 012 2v2a2 2 0 000 4v2a2 2 0 01-2 2H5a2 2 0 01-2-2v-2a2 2 0 000-4V8z"/><path d="M10 6v12" stroke-dasharray="2 2"/>'),
  pin: svgIcon('<path d="M12 21s7-7.2 7-12a7 7 0 10-14 0c0 4.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>'),
  globe: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>'),
  phone: svgIcon('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'),
  download: svgIcon('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>'),
  printer: svgIcon('<path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="8" rx="1"/><path d="M6 17v4h12v-4"/>'),
  pencil: svgIcon('<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"/><path d="M14 6l3 3"/>'),
  user: svgIcon('<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0116 0"/>'),
  sparkle: svgIcon('<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3z"/>'),
  coin: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 6v12M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.3c0 3 6 1.4 6 4.3 0 1.3-1.3 2.4-3 2.4s-3-1-3-2.4"/>'),
  wind: svgIcon('<path d="M3 8h11a3 3 0 100-6M3 12h15a3 3 0 110 6M3 16h9"/>'),
  droplet: svgIcon('<path d="M12 2s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z"/>'),
  zap: svgIcon('<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/>'),
  clipboard: svgIcon('<rect x="6" y="4" width="12" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 11h6M9 15h6"/>'),
  refresh: svgIcon('<path d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>'),
  shield: svgIcon('<path d="M12 2l8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5l8-3z"/><path d="M9 12l2 2 4-4"/>')
};

class CapaxeroDashboard {
  constructor() {
    this.token = localStorage.getItem('cpx_token') || null;
    this.currentUser = null;
    this.ws = null;

    this.activeTab = 'estacoes';
    this.ownershipFilter = 'all';
    this.selectedOwner = 'all';
    this.selectedMachine = 'all';
    this.selectedLocation = 'all';
    this.periodoKey = '7d';
    const now = new Date();
    this.selectedMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    // Período personalizado do dashboard (datas locais no formato AAAA-MM-DD)
    this.customFrom = toISODateLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
    this.customTo = toISODateLocal(now);
    this.selectedStationId = null;
    this.searchTerm = '';
    this.selectedCouponCode = null;
    this.currentCouponCpfRows = [];
    this.editingCoupon = null;

    // Mapa real do Brasil (página Locais)
    this.locaisMap = null;
    this.locaisMapMarkersLayer = null;
    this.locaisPickMarker = null;
    this.pendingDepotLatLng = null;

    // Metadados de Status dos Totens
    this.meta = {
      IDLE:        { label: 'Disponível',     color: 'var(--green)', chip: 'rgba(var(--green-rgb),.14)',  border: 'rgba(var(--green-rgb),.28)' },
      CLEANING:    { label: 'Higienizando',   color: 'var(--blue)', chip: 'rgba(var(--blue-rgb),.18)', border: 'rgba(var(--blue-rgb),.5)' },
      MAINTENANCE: { label: 'Em Manutenção',  color: 'var(--orange)', chip: 'rgba(var(--orange-rgb),.14)',  border: 'rgba(var(--orange-rgb),.35)' },
      ERROR:       { label: 'Falha',          color: 'var(--red)', chip: 'rgba(var(--red-rgb),.14)',  border: 'rgba(var(--red-rgb),.4)' },
      OFFLINE:     { label: 'Offline',        color: 'var(--text-dim)', chip: 'rgba(var(--ink-rgb),.06)', border: 'rgba(var(--ink-rgb),.08)' }
    };

    // Coleções carregadas dinamicamente do Banco de Dados
    this.stations = [];
    this.locais = [];
    this.oms = [];
    this.donosList = [];
    this.transactions = [];

    this.state = {
      totems: [],
      depots: [],
      branches: [],
      users: [],
      alerts: [],
      transactions: [],
      coupons: [],
      stats: {
        totalRevenueToday: 0,
        totalCyclesToday: 0,
        totalTotems: 0,
        onlineTotems: 0,
        cleaningTotems: 0,
        alertTotems: 0
      }
    };

    this.init();
  }

  init() {
    this.setupAuthForms();
    this.checkSessionAndBoot();
    this.attachNav();
    this.attachGlobalControls();
    this.attachModals();
  }

  /* ============================================================
     Autenticação & Controle de Sessão
     ============================================================ */
  setupAuthForms() {
    const btnTabLogin = document.getElementById('btn-tab-login');
    const btnTabRegister = document.getElementById('btn-tab-register');
    const formLogin = document.getElementById('form-auth-login');
    const formRegister = document.getElementById('form-auth-register');
    const regCnpj = document.getElementById('reg-cnpj');
    const regPhone = document.getElementById('reg-phone');

    if (btnTabLogin && btnTabRegister) {
      btnTabLogin.addEventListener('click', () => {
        btnTabLogin.classList.add('active');
        btnTabRegister.classList.remove('active');
        if (formLogin) formLogin.classList.add('active');
        if (formRegister) formRegister.classList.remove('active');
      });

      btnTabRegister.addEventListener('click', () => {
        btnTabRegister.classList.add('active');
        btnTabLogin.classList.remove('active');
        if (formRegister) formRegister.classList.add('active');
        if (formLogin) formLogin.classList.remove('active');
      });
    }

    if (regCnpj) {
      regCnpj.addEventListener('input', (e) => {
        e.target.value = maskCNPJ(e.target.value);
      });
    }

    if (regPhone) {
      regPhone.addEventListener('input', (e) => {
        e.target.value = maskPhone(e.target.value);
      });
    }

    if (formLogin) {
      formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errBox = document.getElementById('login-error');
        if (errBox) errBox.style.display = 'none';

        const login = document.getElementById('login-identifier').value.trim();
        const password = document.getElementById('login-password').value;
        const submitBtn = document.getElementById('btn-submit-login');
        if (submitBtn) { submitBtn.disabled = true; submitBtn.classList.add('is-loading'); }

        try {
          const res = await fetch('/api/v1/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ login, password })
          }).then(r => r.json());

          if (res.success && res.data?.token) {
            this.token = res.data.token;
            this.currentUser = res.data.user;
            localStorage.setItem('cpx_token', this.token);
            this.hideAuthScreen();
            this.updateUserUI();
            this.openStartPage();
            this.fetchBackendData();
            this.connectWebSocket();
            this.showToast(`Olá, ${this.currentUser.responsible_name || this.currentUser.username}!`);
          } else {
            if (errBox) {
              errBox.textContent = res.message || 'Credenciais inválidas. Verifique seu login e senha.';
              errBox.style.display = 'block';
            }
          }
        } catch (err) {
          if (errBox) {
            errBox.textContent = 'Falha na comunicação com o servidor.';
            errBox.style.display = 'block';
          }
        } finally {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.classList.remove('is-loading'); }
        }
      });
    }

    const togglePwd = document.getElementById('btn-toggle-password');
    const pwdInput = document.getElementById('login-password');
    if (togglePwd && pwdInput) {
      togglePwd.addEventListener('click', () => {
        const show = pwdInput.type === 'password';
        pwdInput.type = show ? 'text' : 'password';
        togglePwd.setAttribute('aria-pressed', String(show));
        togglePwd.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
        pwdInput.focus();
      });
    }

    // Fecha tela de auth se logado
  }

  async checkSessionAndBoot() {
    const authScreen = document.getElementById('auth-screen');
    if (!this.token) {
      document.body.classList.remove('is-admin');
      if (authScreen) authScreen.classList.remove('hidden');
      return;
    }

    try {
      const res = await fetch('/api/v1/auth/me', {
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());

      const me = res.data?.user || res.data;
      if (res.success && me?.id) {
        this.currentUser = me;
        this.hideAuthScreen();
        this.updateUserUI();
        this.openStartPage();
        this.fetchBackendData();
        this.connectWebSocket();
      } else {
        localStorage.removeItem('cpx_token');
        this.currentUser = null;
        document.body.classList.remove('is-admin');
        if (authScreen) authScreen.classList.remove('hidden');
      }
    } catch (_) {
      this.hideAuthScreen();
      this.fetchBackendData();
      this.connectWebSocket();
    }
  }

  /* ============================================================
     Sessão, preferências e página de Configurações
     ============================================================ */
  async logout() {
    const token = this.token;
    this.token = null;
    this.currentUser = null;
    localStorage.removeItem('cpx_token');
    if (this.ws) { try { this.ws.close(); } catch (_) {} this.ws = null; }
    if (token) {
      fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'Authorization': `Bearer ${token}` } }).catch(() => {});
    }
    document.body.classList.remove('is-admin', 'is-employee', 'no-revenue');
    this.clearAdminReportState();
    const pm = document.getElementById('profile-menu');
    if (pm) pm.classList.remove('open');
    const authScreen = document.getElementById('auth-screen');
    if (authScreen) authScreen.classList.remove('hidden');
    this.showToast('Sessão encerrada com segurança.', 'warn');
  }

  getPref(key) {
    const defaults = { toastSales: true, toastAlerts: true, startPage: 'estacoes' };
    try {
      const raw = localStorage.getItem(`cpx_pref_${key}`);
      if (raw === null) return defaults[key];
      return JSON.parse(raw);
    } catch (_) {
      return defaults[key];
    }
  }

  setPref(key, value) {
    try { localStorage.setItem(`cpx_pref_${key}`, JSON.stringify(value)); } catch (_) {}
  }

  openStartPage() {
    const start = this.getPref('startPage');
    const target = start && this.isPageAllowed(start) && document.getElementById(`page-${start}`) ? start : 'estacoes';
    this.switchPage(target);
  }

  // Esconde o rótulo de um grupo do menu quando nenhuma aba dele está visível para o perfil
  syncNavGroups() {
    document.querySelectorAll('.nav-group').forEach(group => {
      const anyVisible = [...group.querySelectorAll('.nav-tab-btn')].some(btn => getComputedStyle(btn).display !== 'none');
      group.hidden = !anyVisible;
    });
  }

  roleLabel(user = this.currentUser) {
    if (!user) return '';
    if (user.role === 'CRPADMIN') return 'Administrador';
    if (user.role === 'EMPLOYEE') return 'Funcionário';
    return user.franchiseType === 'PROPRIA' ? 'Dono · máquinas próprias' : 'Dono · franqueado';
  }

  attachSettings() {
    const page = document.getElementById('page-configuracoes');
    if (!page) return;

    // Subnavegação: rola até a seção e marca a ativa
    page.querySelectorAll('[data-cfg-link]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const target = document.getElementById(link.dataset.cfgLink);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        page.querySelectorAll('[data-cfg-link]').forEach(l => l.classList.toggle('active', l === link));
      });
    });

    // ----- Perfil -----
    const form = document.getElementById('form-cfg-profile');
    const fields = ['cfg-name', 'cfg-email', 'cfg-phone', 'cfg-company'];
    const dirtyFlag = document.getElementById('cfg-profile-dirty');
    const updateDirty = () => {
      const snap = this.settingsSnapshot || {};
      const dirty = fields.some(id => (document.getElementById(id)?.value || '') !== (snap[id] || ''));
      if (dirtyFlag) dirtyFlag.hidden = !dirty;
    };
    fields.forEach(id => document.getElementById(id)?.addEventListener('input', updateDirty));
    const phone = document.getElementById('cfg-phone');
    if (phone) phone.addEventListener('input', () => {
      const d = phone.value.replace(/\D/g, '').slice(0, 11);
      let out = d;
      if (d.length > 2) out = `(${d.slice(0, 2)}) ${d.slice(2)}`;
      if (d.length > 7) out = `(${d.slice(0, 2)}) ${d.slice(2, d.length === 11 ? 7 : 6)}-${d.slice(d.length === 11 ? 7 : 6)}`;
      phone.value = out;
    });
    document.getElementById('cfg-profile-reset')?.addEventListener('click', () => this.fillSettingsProfile());

    if (form) form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('cfg-profile-error');
      const nameEl = document.getElementById('cfg-name');
      const emailEl = document.getElementById('cfg-email');
      const showErr = (msg, el) => {
        if (err) { err.textContent = msg; err.hidden = false; }
        [nameEl, emailEl].forEach(x => x && x.removeAttribute('aria-invalid'));
        if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
      };
      if (err) err.hidden = true;
      const name = nameEl.value.trim();
      const email = emailEl.value.trim();
      if (!name) return showErr('Informe seu nome.', nameEl);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr('Informe um e-mail válido.', emailEl);
      [nameEl, emailEl].forEach(x => x.removeAttribute('aria-invalid'));

      const btn = document.getElementById('cfg-profile-save');
      if (btn) btn.disabled = true;
      try {
        const payload = {
          responsible_name: name,
          email,
          phone: document.getElementById('cfg-phone').value.trim()
        };
        if (!this.isEmployee()) payload.company_name = document.getElementById('cfg-company').value.trim();
        const res = await fetch('/api/v1/auth/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
          body: JSON.stringify(payload)
        }).then(r => r.json());
        if (res.success && res.data) {
          this.currentUser = { ...this.currentUser, ...res.data };
          this.updateUserUI();
          this.fillSettingsProfile();
          this.showToast('Perfil atualizado.', 'ok');
          this.fetchBackendData();
        } else {
          showErr(res.message || 'Não foi possível salvar o perfil.');
        }
      } catch (_) {
        showErr('Falha na comunicação com o servidor.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // ----- Senha -----
    const pwdNew = document.getElementById('cfg-pwd-new');
    const meter = page.querySelector('.cfg-meter');
    if (pwdNew && meter) pwdNew.addEventListener('input', () => {
      const v = pwdNew.value;
      let score = 0;
      if (v.length >= 8) score++;
      if (v.length >= 12) score++;
      if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
      if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) score++;
      if (v.length > 0 && v.length < 8) score = 1;
      meter.dataset.level = v ? String(Math.max(1, Math.min(4, score))) : '';
    });
    const pwdForm = document.getElementById('form-cfg-password');
    if (pwdForm) pwdForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('cfg-password-error');
      const cur = document.getElementById('cfg-pwd-current');
      const conf = document.getElementById('cfg-pwd-confirm');
      const showErr = (msg, el) => {
        if (err) { err.textContent = msg; err.hidden = false; }
        [cur, pwdNew, conf].forEach(x => x && x.removeAttribute('aria-invalid'));
        if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
      };
      if (err) err.hidden = true;
      if (!cur.value) return showErr('Informe a senha atual.', cur);
      if (pwdNew.value.length < 8) return showErr('A nova senha precisa ter pelo menos 8 caracteres.', pwdNew);
      if (pwdNew.value !== conf.value) return showErr('A confirmação não confere com a nova senha.', conf);
      if (pwdNew.value === cur.value) return showErr('A nova senha precisa ser diferente da atual.', pwdNew);
      [cur, pwdNew, conf].forEach(x => x.removeAttribute('aria-invalid'));

      const btn = document.getElementById('cfg-password-save');
      if (btn) btn.disabled = true;
      try {
        const res = await fetch('/api/v1/auth/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
          body: JSON.stringify({ current_password: cur.value, new_password: pwdNew.value })
        }).then(r => r.json());
        if (res.success) {
          pwdForm.reset();
          if (meter) meter.dataset.level = '';
          const closed = res.data?.closedSessions || 0;
          this.showToast(closed ? `Senha atualizada. ${closed} outra(s) sessão(ões) encerrada(s).` : 'Senha atualizada.', 'ok');
          this.loadSessions();
        } else {
          showErr(res.message || 'Não foi possível trocar a senha.', /atual/i.test(res.message || '') ? cur : null);
        }
      } catch (_) {
        showErr('Falha na comunicação com o servidor.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // ----- Notificações -----
    page.querySelectorAll('.cfg-switch[data-pref]').forEach(sw => {
      sw.addEventListener('click', () => {
        const next = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', String(next));
        this.setPref(sw.dataset.pref, next);
      });
    });

    // ----- Página inicial -----
    const startSel = document.getElementById('cfg-start-page');
    if (startSel) startSel.addEventListener('change', () => {
      this.setPref('startPage', startSel.value);
      this.showToast('Página inicial salva.', 'ok');
    });

    // ----- Sessões -----
    document.getElementById('cfg-sessions-refresh')?.addEventListener('click', () => this.loadSessions());
    document.getElementById('cfg-sessions-revoke-others')?.addEventListener('click', () => this.revokeSession('others'));
    document.getElementById('cfg-sessions-list')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-revoke]');
      if (btn) this.revokeSession(btn.dataset.revoke);
    });
  }

  fillSettingsProfile() {
    const u = this.currentUser;
    if (!u) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    set('cfg-name', u.responsible_name || u.username);
    set('cfg-email', u.email);
    set('cfg-phone', u.phone);
    set('cfg-company', u.company_name);
    set('cfg-username', u.username);
    set('cfg-pwd-user', u.username || u.email);
    set('cfg-cnpj', u.cnpj);
    this.settingsSnapshot = {
      'cfg-name': u.responsible_name || u.username || '',
      'cfg-email': u.email || '',
      'cfg-phone': u.phone || '',
      'cfg-company': u.company_name || ''
    };
    const dirty = document.getElementById('cfg-profile-dirty');
    if (dirty) dirty.hidden = true;
    const err = document.getElementById('cfg-profile-error');
    if (err) err.hidden = true;

    const name = u.responsible_name || u.username || '';
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    const avatar = document.getElementById('cfg-avatar');
    if (avatar) avatar.textContent = ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
    const idName = document.getElementById('cfg-identity-name');
    if (idName) idName.textContent = name || '—';
    const badge = document.getElementById('cfg-role-badge');
    if (badge) badge.textContent = this.roleLabel(u);
    const since = document.getElementById('cfg-member-since');
    if (since) {
      const d = u.created_at ? new Date(u.created_at) : null;
      since.textContent = d && !isNaN(d) ? `Conta criada em ${d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}` : '';
    }
  }

  renderSettings() {
    this.fillSettingsProfile();
    const page = document.getElementById('page-configuracoes');
    if (!page) return;
    page.querySelectorAll('.cfg-switch[data-pref]').forEach(sw => {
      sw.setAttribute('aria-checked', String(this.getPref(sw.dataset.pref) !== false));
    });
    const startSel = document.getElementById('cfg-start-page');
    if (startSel) {
      const options = [...document.querySelectorAll('.nav-tab-btn[data-page]')]
        .filter(btn => btn.dataset.page !== 'configuracoes' && this.isPageAllowed(btn.dataset.page))
        .map(btn => ({ value: btn.dataset.page, label: btn.textContent.trim() }));
      startSel.innerHTML = options.map(o => `<option value="${escHtml(o.value)}">${escHtml(o.label)}</option>`).join('');
      const cur = this.getPref('startPage');
      startSel.value = options.some(o => o.value === cur) ? cur : 'estacoes';
    }
    this.loadSessions();
  }

  describeDevice(ua) {
    const s = String(ua || '');
    let browser = 'Navegador';
    if (/Edg\//.test(s)) browser = 'Edge';
    else if (/OPR\//.test(s)) browser = 'Opera';
    else if (/Chrome\//.test(s)) browser = 'Chrome';
    else if (/Firefox\//.test(s)) browser = 'Firefox';
    else if (/Safari\//.test(s)) browser = 'Safari';
    else if (/okhttp|Dalvik/i.test(s)) browser = 'App Android';
    let os = '';
    if (/Windows/.test(s)) os = 'Windows';
    else if (/Android/.test(s)) os = 'Android';
    else if (/iPhone|iPad/.test(s)) os = 'iOS';
    else if (/Mac OS X/.test(s)) os = 'macOS';
    else if (/Linux/.test(s)) os = 'Linux';
    const mobile = /Mobile|Android|iPhone/.test(s);
    return { label: os ? `${browser} · ${os}` : browser, mobile };
  }

  async loadSessions() {
    const list = document.getElementById('cfg-sessions-list');
    if (!list || !this.token) return;
    try {
      const res = await fetch('/api/v1/auth/sessions', { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (!res.success) throw new Error(res.message);
      const rows = res.data || [];
      const fmt = (iso) => {
        if (!iso) return '—';
        const d = new Date(iso);
        const diff = (Date.now() - d.getTime()) / 60000;
        if (diff < 2) return 'agora';
        if (diff < 60) return `há ${Math.round(diff)} min`;
        return d.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      };
      const iconDesk = '<svg class="i" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
      const iconMob = '<svg class="i" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';
      list.innerHTML = rows.length ? rows.map(r => {
        const dev = this.describeDevice(r.userAgent);
        return `<li class="cfg-session">
          <span class="cfg-session-ic">${dev.mobile ? iconMob : iconDesk}</span>
          <div class="cfg-session-main">
            <b>${escHtml(dev.label)}${r.current ? '<span class="cfg-session-now">Esta sessão</span>' : ''}</b>
            <small>${r.ip ? `IP ${escHtml(r.ip)} · ` : ''}Último acesso ${escHtml(fmt(r.lastSeenAt))} · Entrou ${escHtml(fmt(r.createdAt))}</small>
          </div>
          ${r.current ? '' : `<button type="button" class="btn btn-outline btn-sm" data-revoke="${escHtml(r.id)}">Encerrar</button>`}
        </li>`;
      }).join('') : '<li class="cfg-empty">Nenhuma sessão encontrada.</li>';
      const others = document.getElementById('cfg-sessions-revoke-others');
      if (others) others.disabled = !rows.some(r => !r.current);
    } catch (_) {
      list.innerHTML = '<li class="cfg-empty">Não foi possível carregar as sessões.</li>';
    }
  }

  async revokeSession(id) {
    if (id === 'others' && !confirm('Encerrar todas as outras sessões desta conta? Quem estiver usando precisará entrar de novo.')) return;
    try {
      const res = await fetch(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());
      if (res.success) {
        const n = res.data?.closedSessions || 0;
        this.showToast(n === 1 ? 'Sessão encerrada.' : `${n} sessões encerradas.`, 'ok');
      } else {
        this.showToast(res.message || 'Não foi possível encerrar a sessão.', 'err');
      }
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
    this.loadSessions();
  }


  hideAuthScreen() {
    const authScreen = document.getElementById('auth-screen');
    if (authScreen) {
      authScreen.classList.add('hidden');
    }
  }

  updateUserUI() {
    if (!this.currentUser) {
      document.body.classList.remove('is-admin');
      return;
    }
    requestAnimationFrame(() => this.syncNavGroups());
    const isAdmin = this.currentUser.role === 'CRPADMIN';

    // Toggle de classe global no body para controle seguro via CSS
    document.body.classList.toggle('is-admin', isAdmin);
    if (!isAdmin) this.clearAdminReportState();

    const nameEl = document.getElementById('user-display-name');
    const roleEl = document.getElementById('user-display-role');
    const pmName = document.getElementById('pm-user-name');
    const pmEmail = document.getElementById('pm-user-email');
    const pmRole = document.getElementById('pm-user-role');
    const tabCadastros = document.getElementById('tab-cadastros');
    const ownershipBar = document.getElementById('ownership-bar');

    const displayName = this.currentUser.responsible_name || this.currentUser.username;
    const isEmployee = this.isEmployee();
    if (nameEl) nameEl.textContent = displayName;
    if (roleEl) roleEl.textContent = isAdmin ? 'Admin' : (isEmployee ? 'Funcionário' : 'Dono');
    if (pmName) pmName.textContent = displayName;
    const pmAvatar = document.getElementById('pm-avatar');
    if (pmAvatar) {
      const parts = String(displayName || '').trim().split(/\s+/).filter(Boolean);
      pmAvatar.textContent = ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
    }
    if (pmEmail) pmEmail.textContent = this.currentUser.email || '--';
    if (pmRole) {
      pmRole.innerHTML = isAdmin
        ? `${ICONS.lock} Administrador`
        : (isEmployee ? `${ICONS.user} Funcionário` : `${ICONS.user} Dono da máquina`);
    }

    // Funcionário sem "ver faturamento": some com valores em R$ via CSS (body.no-revenue)
    document.body.classList.toggle('no-revenue', !this.can('viewRevenue'));

    // Abas que dependem de permissão
    const toggleTab = (el, show) => {
      if (!el) return;
      if (show) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    };
    toggleTab(document.querySelector('.nav-tab-btn[data-page="dashboard"]'), this.can('viewRevenue'));
    toggleTab(document.getElementById('tab-coupons'), this.can('couponsMaintenance'));
    toggleTab(document.getElementById('tab-insumos'), this.can('couponsMaintenance'));
    toggleTab(document.getElementById('tab-referrals'), this.can('couponsMaintenance'));
    // Catálogo e preços: só dono e admin cadastram (funcionário só registra trocas)
    document.body.classList.toggle('is-employee', this.isEmployee());
    toggleTab(document.getElementById('tab-funcionarios'), this.canManageEmployees());
    this.applyPermissionUI();

    // Filtro por vínculo (ownership bar) - exclusivo para conta de ADMIN
    if (ownershipBar) {
      if (isAdmin) {
        ownershipBar.style.removeProperty('display');
      } else {
        ownershipBar.style.setProperty('display', 'none', 'important');
        this.ownershipFilter = 'all';
        const btns = document.querySelectorAll('#ownership-filter-toggle button');
        btns.forEach(b => b.classList.toggle('active', b.dataset.ownership === 'all'));
      }
    }

    // Cadastros - exclusivo para conta de ADMIN
    if (tabCadastros) {
      if (isAdmin) {
        tabCadastros.style.removeProperty('display');
      } else {
        tabCadastros.style.setProperty('display', 'none', 'important');
      }
      if (!isAdmin && this.activeTab === 'cadastros') this.switchPage('estacoes');
    }

    // Custos e relatórios - exclusivo para conta de ADMIN
    const tabCustos = document.getElementById('tab-custos');
    if (tabCustos) {
      if (isAdmin) tabCustos.style.removeProperty('display');
      else tabCustos.style.setProperty('display', 'none', 'important');
      if (!isAdmin && this.activeTab === 'custos') this.switchPage('estacoes');
    }

    // Manutenção - exclusivo para conta de ADMIN
    const tabManutencao = document.getElementById('tab-manutencao');
    if (tabManutencao) {
      if (isAdmin) {
        tabManutencao.style.removeProperty('display');
      } else {
        tabManutencao.style.setProperty('display', 'none', 'important');
      }
      // Se um dono estava na aba de manutenção quando perdeu acesso (troca de conta), volta pra Estações
      if (!isAdmin && this.activeTab === 'manutencao') this.switchPage('estacoes');
    }

    // Oculta todas as ações e painéis restritos de realocação / gestão de donos para não-admins
    document.querySelectorAll('.admin-only').forEach(el => {
      if (isAdmin) {
        el.style.removeProperty('display');
      } else {
        el.style.setProperty('display', 'none', 'important');
      }
    });

    const adminLocaisControls = document.getElementById('admin-locais-controls');
    if (adminLocaisControls) {
      adminLocaisControls.style.display = isAdmin ? 'grid' : 'none';
    }

    const btnNewDepot = document.getElementById('btn-open-new-depot');
    if (btnNewDepot) {
      btnNewDepot.style.display = isAdmin ? 'inline-block' : 'none';
    }

    const modalAdminOwnerCard = document.getElementById('modal-admin-owner-card');
    if (modalAdminOwnerCard) {
      modalAdminOwnerCard.style.display = isAdmin ? 'block' : 'none';
    }

    // Se a aba aberta deixou de ser permitida (troca de conta), volta para Estações
    if (this.activeTab && !this.isPageAllowed(this.activeTab)) this.switchPage('estacoes');
  }

  /* ============================================================
     WebSocket em Tempo Real
     ============================================================ */
  connectWebSocket() {
    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?clientType=dashboard`;

    try {
      this.ws = new WebSocket(wsUrl);
      const sock = this.ws;

      this.ws.onopen = () => {
        const dot = document.getElementById('ws-dot');
        const st = document.getElementById('pm-ws-status');
        if (dot) dot.style.background = 'var(--status-green)';
        if (st) { st.textContent = 'Online'; st.style.color = 'var(--green)'; }
      };

      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          this.handleWebSocketMessage(msg);
        } catch (_) {}
      };

      this.ws.onclose = () => {
        // Socket antigo, trocado por uma conexão nova: não mexe no status nem reconecta
        if (this.ws !== sock) return;
        const dot = document.getElementById('ws-dot');
        const st = document.getElementById('pm-ws-status');
        if (dot) dot.style.background = 'var(--status-orange)';
        if (st) { st.textContent = 'Reconectando…'; st.style.color = 'var(--orange)'; }
        // Depois do logout não reconecta
        if (this.token) setTimeout(() => { if (this.token) this.connectWebSocket(); }, 3000);
      };
    } catch (_) {}
  }

  handleWebSocketMessage(msg) {
    if (msg.type === 'INIT_STATE' || msg.type === 'DASHBOARD_UPDATE') {
      this.fetchBackendData();
    } else if (
      msg.type === 'TOTEM_HEARTBEAT' ||
      msg.type === 'TOTEM_UPDATE' ||
      msg.type === 'TOTEM_STATUS' ||
      msg.type === 'STATUS_UPDATE' ||
      msg.type === 'UPDATE_STATUS' ||
      msg.type === 'CYCLE_PROGRESS' ||
      msg.type === 'CYCLE_COMPLETED' ||
      msg.type === 'STATE_CHANGE'
    ) {
      const data = msg.data || msg;
      const devno = data.devno || data.totem?.devno;
      if (devno) {
        const idx = this.stations.findIndex(s => s.code === devno || s.devno === devno);
        if (idx !== -1) {
          if (data.totem) {
            this.stations[idx] = this.normalizeTotem(data.totem);
          } else {
            if (data.status) {
              let sKey = String(data.status).toUpperCase();
              if (sKey === 'RUNNING' || sKey === 'WORKING' || sKey === 'BUSY') sKey = 'CLEANING';
              if (sKey === 'ONLINE' || sKey === 'READY') sKey = 'IDLE';
              this.stations[idx].status = sKey;
            }
            if (data.currentCycle !== undefined) this.stations[idx].currentCycle = data.currentCycle;
            if (msg.type === 'CYCLE_COMPLETED') {
              this.stations[idx].status = 'IDLE';
              this.stations[idx].currentCycle = null;
            }
          }
          this.renderAll();
          this.refreshStationDetailsLive(devno);
        } else if (data.totem) {
          this.fetchBackendData();
        }
      } else {
        this.fetchBackendData();
      }
    } else if (msg.type === 'APP_UPDATE_STATUS') {
      // Progresso ao vivo do comando APP_UPDATE (COMMAND_ACK repassado pelo servidor —
      // services/websocket.js). Só atualiza a caixa de versão se o modal daquela máquina
      // estiver aberto; o registro completo (pendingAppUpdate) já foi persistido no totem
      // pelo servidor, então um fetchBackendData() futuro também traria o mesmo estado.
      const data = msg.data || {};
      const devno = data.devno;
      if (devno) {
        const idx = this.stations.findIndex(s => s.code === devno || s.devno === devno);
        if (idx !== -1 && this.stations[idx].raw) {
          this.stations[idx].raw.pendingAppUpdate = {
            versionCode: data.versionCode ?? null,
            versionName: data.versionName ?? null,
            status: data.status || 'UNKNOWN',
            message: data.message || null,
            progressPercent: data.progressPercent ?? null
          };
        }
        this.refreshStationDetailsLive(devno);
      }
    } else if (msg.type === 'NEW_ALERT') {
      this.fetchBackendData();
      if (msg.data?.alert && this.getPref('toastAlerts')) {
        this.showToast(`Alerta em ${msg.data.alert.totemName || 'Totem'}: ${msg.data.alert.message}`, 'warn');
      }
    } else if (msg.type === 'NEW_TRANSACTION') {
      const refreshPromise = this.fetchBackendData();
      if (msg.data?.transaction) {
        const tx = msg.data.transaction;
        if (this.getPref('toastSales')) this.showToast(`Venda aprovada: ${fmtBRL(tx.amount)} em ${tx.totemName}`, 'ok');

        // Recarrega o histórico consolidado da máquina para atualizar linha, totais e paginação.
        if (this.selectedStationId && (tx.devno === this.selectedStationId || tx.totemId === this.selectedStationId)) {
          refreshPromise.then(() => {
            if (!this.selectedStationId || (tx.devno !== this.selectedStationId && tx.totemId !== this.selectedStationId)) return;
            this.stationHistoryLoadedFor = null;
            this.loadStationHistory(this.selectedStationId);
          });
        }
      }
    }
  }

  /* ============================================================
     Navegação e Controles Globais
     ============================================================ */
  attachNav() {
    const navButtons = document.querySelectorAll('.nav-tab-btn');
    navButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const page = btn.dataset.page;
        this.switchPage(page);
      });
    });

    // Profile Dropdown
    const profileBtn = document.getElementById('profile-btn');
    const profileMenu = document.getElementById('profile-menu');
    if (profileBtn && profileMenu) {
      profileBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        profileMenu.classList.toggle('open');
      });
      document.addEventListener('click', () => profileMenu.classList.remove('open'));
    }

    // Logout
    const btnLogout = document.getElementById('pm-logout');
    if (btnLogout) btnLogout.addEventListener('click', () => this.logout());
    const cfgLogout = document.getElementById('cfg-logout');
    if (cfgLogout) cfgLogout.addEventListener('click', () => this.logout());

    // Busca Global
    const searchInput = document.getElementById('global-search');
    const clearBtn = document.getElementById('global-search-clear');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchTerm = e.target.value.trim().toLowerCase();
        if (clearBtn) clearBtn.style.display = this.searchTerm ? 'block' : 'none';
        this.renderEstacoes();
        this.renderLocais();
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        this.searchTerm = '';
        clearBtn.style.display = 'none';
        this.renderEstacoes();
        this.renderLocais();
      });
    }

    // Filtro global de vínculo (Todos / Franqueados / Máquinas Próprias) — vale para todas as abas
    const ownershipButtons = document.querySelectorAll('#ownership-filter-toggle button');
    ownershipButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        ownershipButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.ownershipFilter = btn.dataset.ownership;
        this.renderAll();
      });
    });

    // Filtro de Período no Dashboard
    const periodButtons = document.querySelectorAll('#dash-period-toggle button');
    const monthPicker = document.getElementById('dash-month-picker');
    const rangePicker = document.getElementById('dash-range-picker');
    const rangeFrom = document.getElementById('dash-range-from');
    const rangeTo = document.getElementById('dash-range-to');
    periodButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        periodButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.periodoKey = btn.dataset.period;
        if (monthPicker) {
          monthPicker.style.display = this.periodoKey === 'month' ? 'inline-block' : 'none';
          if (this.periodoKey === 'month' && !monthPicker.value) monthPicker.value = this.selectedMonth;
        }
        if (rangePicker) {
          rangePicker.style.display = this.periodoKey === 'custom' ? 'inline-flex' : 'none';
          if (this.periodoKey === 'custom') this.syncDashboardRangeInputs();
        }
        this.updateDashboardPeriodLabel();
        this.renderDashboard();
      });
    });

    const onRangeChange = () => {
      if (!rangeFrom?.value || !rangeTo?.value) return;
      let from = rangeFrom.value;
      let to = rangeTo.value;
      // Datas invertidas viram um intervalo válido em vez de um período vazio
      if (from > to) [from, to] = [to, from];
      this.customFrom = from;
      this.customTo = to;
      this.syncDashboardRangeInputs();
      this.updateDashboardPeriodLabel();
      this.renderDashboard();
    };
    if (rangeFrom) rangeFrom.addEventListener('change', onRangeChange);
    if (rangeTo) rangeTo.addEventListener('change', onRangeChange);

    if (monthPicker) {
      monthPicker.addEventListener('change', () => {
        if (!monthPicker.value) return;
        this.selectedMonth = monthPicker.value;
        this.updateDashboardPeriodLabel();
        this.renderDashboard();
      });
    }

    // Filtros por Local, Dono e Máquina no Dashboard
    const selDashLocation = document.getElementById('dash-location-filter');
    if (selDashLocation) {
      selDashLocation.addEventListener('change', (e) => {
        this.selectedLocation = e.target.value;
        this.populateSelectors();
        this.renderDashboard();
      });
    }

    const selDashOwner = document.getElementById('dash-owner-filter');
    if (selDashOwner) {
      selDashOwner.addEventListener('change', (e) => {
        this.selectedOwner = e.target.value;
        this.populateSelectors();
        this.renderDashboard();
      });
    }

    const selDashMachine = document.getElementById('dash-machine-filter');
    if (selDashMachine) {
      selDashMachine.addEventListener('change', (e) => {
        this.selectedMachine = e.target.value;
        this.renderDashboard();
      });
    }
  }

  syncDashboardRangeInputs() {
    const rangeFrom = document.getElementById('dash-range-from');
    const rangeTo = document.getElementById('dash-range-to');
    const today = toISODateLocal(new Date());
    if (rangeFrom) { rangeFrom.value = this.customFrom; rangeFrom.max = this.customTo; }
    if (rangeTo) { rangeTo.value = this.customTo; rangeTo.min = this.customFrom; rangeTo.max = today; }
  }

  updateDashboardPeriodLabel() {
    const lbl = document.getElementById('dash-periodo-label');
    if (!lbl) return;
    if (this.periodoKey === 'hoje') lbl.textContent = 'hoje';
    else if (this.periodoKey === '7d') lbl.textContent = 'últimos 7 dias';
    else if (this.periodoKey === '30d') lbl.textContent = 'últimos 30 dias';
    else if (this.periodoKey === 'month') {
      const [y, m] = this.selectedMonth.split('-').map(Number);
      const nomesMes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
      lbl.textContent = `${nomesMes[m - 1]} de ${y}`;
    } else if (this.periodoKey === 'custom') {
      const fmt = (iso) => iso.split('-').reverse().join('/');
      lbl.textContent = this.customFrom === this.customTo
        ? fmt(this.customFrom)
        : `${fmt(this.customFrom)} a ${fmt(this.customTo)}`;
    }
  }

  getDashboardDateRange() {
    const now = new Date();
    if (this.periodoKey === 'hoje') {
      return { start: new Date(now.getFullYear(), now.getMonth(), now.getDate()), end: now };
    }
    if (this.periodoKey === '30d') {
      return { start: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), end: now };
    }
    if (this.periodoKey === 'month') {
      const [y, m] = (this.selectedMonth || '').split('-').map(Number);
      if (y && m) return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
    }
    if (this.periodoKey === 'custom') {
      const from = parseISODateLocal(this.customFrom);
      const to = parseISODateLocal(this.customTo);
      if (from && to) {
        // Fim exclusivo: meia-noite do dia seguinte à data final, para incluir o dia inteiro
        return { start: from, end: new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) };
      }
    }
    // padrão: 7 dias
    return { start: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000), end: now };
  }

  // --- Filtro global de vínculo: Todos / Franqueados / Máquinas Próprias ---
  getFranchiseTypeForOwner(ownerIdOrName) {
    if (!ownerIdOrName) return null;
    const user = (this.state.users || []).find(u =>
      u.id === ownerIdOrName || u.responsible_name === ownerIdOrName || u.username === ownerIdOrName
    );
    // Donos cadastrados antes deste campo existir não têm franchiseType salvo — trata como
    // Franqueado por padrão (mesmo default usado ao criar um dono novo sem escolha explícita).
    if (!user) return null;
    return user.franchiseType === 'PROPRIA' ? 'PROPRIA' : 'FRANQUEADO';
  }

  matchesOwnershipFilter(ownerIdOrName) {
    if (this.ownershipFilter === 'all') return true;
    return this.getFranchiseTypeForOwner(ownerIdOrName) === this.ownershipFilter;
  }

  getFilteredStations() {
    let list = this.stations;
    if (this.ownershipFilter !== 'all') {
      list = list.filter(s => this.matchesOwnershipFilter(s.raw?.owner_id || s.dono));
    }
    if (this.selectedOwner && this.selectedOwner !== 'all') {
      list = list.filter(s => s.raw?.owner_id === this.selectedOwner || s.dono === this.selectedOwner || s.raw?.owner === this.selectedOwner);
    }
    if (this.selectedLocation && this.selectedLocation !== 'all') {
      list = list.filter(s => s.raw?.depotno === this.selectedLocation);
    }
    if (this.selectedMachine && this.selectedMachine !== 'all') {
      list = list.filter(s => s.devno === this.selectedMachine);
    }
    return list;
  }

  // --- Perfis: CRPADMIN (tudo), OWNER (as próprias máquinas) e EMPLOYEE (o que o dono liberou) ---
  isEmployee() {
    return this.currentUser?.role === 'EMPLOYEE';
  }

  // Dono e admin podem tudo nas máquinas que enxergam; o funcionário só o que foi liberado.
  // O backend confere de novo — isto aqui só evita mostrar botão que daria 403.
  can(perm) {
    if (!this.currentUser) return false;
    if (this.currentUser.role !== 'EMPLOYEE') return true;
    return this.currentUser.permissions?.[perm] === true;
  }

  canManageEmployees() {
    const u = this.currentUser;
    return Boolean(u && (u.role === 'CRPADMIN' || (u.role === 'OWNER' && u.franchiseType === 'PROPRIA')));
  }

  isPageAllowed(pageId) {
    const isAdmin = this.currentUser?.role === 'CRPADMIN';
    if (pageId === 'cadastros' || pageId === 'manutencao' || pageId === 'custos') return isAdmin;
    if (pageId === 'funcionarios') return this.canManageEmployees();
    if (pageId === 'dashboard') return this.can('viewRevenue');
    if (pageId === 'coupons' || pageId === 'insumos' || pageId === 'referrals') return this.can('couponsMaintenance');
    return true;
  }

  // Botões da estação que dependem de permissão (o modal da estação é reaproveitado entre
  // máquinas, então isso roda no login e a cada abertura do modal).
  applyPermissionUI() {
    const toggle = (el, show) => {
      if (!el) return;
      if (show) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    };
    toggle(document.getElementById('btn-open-config'), this.can('configureMachine'));
    toggle(document.getElementById('btn-act-open-om'), this.can('couponsMaintenance'));
    toggle(document.getElementById('btn-delete-totem'), !this.isEmployee());
    ['btn-act-unlock', 'btn-act-mist', 'btn-act-purge', 'btn-act-test'].forEach(id => {
      toggle(document.getElementById(id), this.can('remoteCommands'));
    });
  }

  switchPage(pageId) {
    if (!this.currentUser) return;
    if (!this.isPageAllowed(pageId)) {
      return; // Bloqueia navegação para abas que o perfil não pode ver
    }

    this.activeTab = pageId;
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === pageId);
    });
    document.querySelectorAll('.page').forEach(page => {
      page.classList.remove('active');
    });
    const target = document.getElementById(`page-${pageId}`);
    if (target) target.classList.add('active');

    if (pageId === 'estacoes') this.renderEstacoes();
    else if (pageId === 'locais') this.renderLocais();
    else if (pageId === 'dashboard') this.renderDashboard();
    else if (pageId === 'coupons') this.renderCoupons();
    else if (pageId === 'referrals') this.loadReferrals();
    else if (pageId === 'cadastros') this.renderCadastros();
    else if (pageId === 'funcionarios') this.renderFuncionarios();
    else if (pageId === 'insumos') this.loadSupplies();
    else if (pageId === 'custos') this.loadCosts();
    else if (pageId === 'configuracoes') this.renderSettings();
    const pm = document.getElementById('profile-menu');
    if (pm) pm.classList.remove('open');
    window.scrollTo({ top: 0 });
  }

  attachGlobalControls() {
    const btnOpenNewDepot = document.getElementById('btn-open-new-depot');
    const btnOpenNewOwner = document.getElementById('btn-open-new-owner');
    const btnOpenNewCoupon = document.getElementById('btn-open-new-coupon');
    const btnResetCoupons = document.getElementById('btn-reset-all-coupons');

    if (btnOpenNewDepot) btnOpenNewDepot.addEventListener('click', () => {
      this.pendingDepotLatLng = null;
      if (this.locaisPickMarker && this.locaisMap) {
        this.locaisMap.removeLayer(this.locaisPickMarker);
        this.locaisPickMarker = null;
      }
      const text = document.getElementById('nd-latlng-text');
      if (text) text.textContent = 'Nenhum ponto selecionado no mapa — feche e clique no mapa de Locais para marcar a localização exata (opcional).';
      this.openModal('new-depot-modal');
    });
    if (btnOpenNewOwner) btnOpenNewOwner.addEventListener('click', () => this.openModal('new-owner-modal'));
    if (btnOpenNewCoupon) btnOpenNewCoupon.addEventListener('click', () => this.openNewCouponModal());
    if (btnResetCoupons) btnResetCoupons.addEventListener('click', () => this.resetAllCoupons());
  }

  attachModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('open');
      });
    });
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const modal = e.target.closest('.modal-overlay');
        if (modal) modal.classList.remove('open');
      });
    });

    // Form Novo Local
    const formNewDepot = document.getElementById('form-new-depot');
    if (formNewDepot) {
      formNewDepot.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('nd-name').value.trim();
        const address = document.getElementById('nd-address').value.trim();
        const lat = this.pendingDepotLatLng?.lat ?? null;
        const lng = this.pendingDepotLatLng?.lng ?? null;

        try {
          const res = await fetch('/api/v1/admin/depots', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ name, address, lat, lng })
          }).then(r => r.json());

          if (res.success) {
            this.showToast('Local cadastrado com sucesso!');
            document.getElementById('new-depot-modal').classList.remove('open');
            formNewDepot.reset();
            this.pendingDepotLatLng = null;
            if (this.locaisPickMarker && this.locaisMap) {
              this.locaisMap.removeLayer(this.locaisPickMarker);
              this.locaisPickMarker = null;
            }
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao cadastrar local.', 'err');
          }
        } catch (_) {
          this.showToast('Erro ao cadastrar local.', 'err');
        }
      });
    }


    // Menu de perfil → página de Configurações
    const btnOpenEditProfile = document.getElementById('pm-btn-edit-profile');
    if (btnOpenEditProfile) btnOpenEditProfile.addEventListener('click', () => this.switchPage('configuracoes'));
    this.attachSettings();

    // Botão Abrir Modal Novo Dono (Página Cadastros - Admin)
    const btnOpenNewOwner = document.getElementById('btn-open-new-owner');
    if (btnOpenNewOwner) {
      btnOpenNewOwner.addEventListener('click', () => {
        const modal = document.getElementById('new-owner-modal');
        if (modal) modal.classList.add('open');
      });
    }

    // Form Novo Dono (Admin)
    const formNewOwner = document.getElementById('form-new-owner');
    if (formNewOwner) {
      formNewOwner.addEventListener('submit', async (e) => {
        e.preventDefault();
        const franchiseTypeEl = document.querySelector('input[name="no-franchise-type"]:checked');
        const payload = {
          cnpj: document.getElementById('no-cnpj').value.trim(),
          responsible_name: document.getElementById('no-responsible').value.trim(),
          company_name: document.getElementById('no-company').value.trim(),
          franchiseType: franchiseTypeEl ? franchiseTypeEl.value : 'FRANQUEADO',
          email: document.getElementById('no-email').value.trim(),
          phone: document.getElementById('no-phone').value.trim(),
          password: document.getElementById('no-password').value
        };

        try {
          const res = await fetch('/api/v1/auth/register', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.token}`
            },
            body: JSON.stringify(payload)
          }).then(r => r.json());

          if (res.success) {
            this.showToast(`Novo dono ${payload.responsible_name} cadastrado com sucesso!`, 'ok');
            document.getElementById('new-owner-modal').classList.remove('open');
            formNewOwner.reset();
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao cadastrar dono.', 'err');
          }
        } catch (_) {
          this.showToast('Erro ao cadastrar dono.', 'err');
        }
      });
    }

    // Form Editar Dono
    const formEditOwner = document.getElementById('form-edit-owner');
    if (formEditOwner) {
      formEditOwner.addEventListener('submit', async (e) => {
        e.preventDefault();
        const userId = document.getElementById('eo-user-id').value;
        const franchiseTypeEl = document.querySelector('input[name="eo-franchise-type"]:checked');
        const payload = {
          cnpj: document.getElementById('eo-cnpj').value.trim(),
          responsible_name: document.getElementById('eo-responsible').value.trim(),
          company_name: document.getElementById('eo-company').value.trim(),
          franchiseType: franchiseTypeEl ? franchiseTypeEl.value : 'FRANQUEADO',
          email: document.getElementById('eo-email').value.trim(),
          phone: document.getElementById('eo-phone').value.trim(),
          password: document.getElementById('eo-password').value
        };

        try {
          const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.token}`
            },
            body: JSON.stringify(payload)
          }).then(r => r.json());

          if (res.success) {
            this.showToast(`Dados de ${payload.responsible_name} atualizados com sucesso!`, 'ok');
            document.getElementById('edit-owner-modal').classList.remove('open');
            formEditOwner.reset();
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao atualizar dono.', 'err');
          }
        } catch (_) {
          this.showToast('Erro ao atualizar dono.', 'err');
        }
      });
    }

    const editOwnerCancelBtn = document.getElementById('edit-owner-cancel');
    if (editOwnerCancelBtn) {
      editOwnerCancelBtn.addEventListener('click', () => document.getElementById('edit-owner-modal').classList.remove('open'));
    }

    // Funcionários
    const btnNewEmployee = document.getElementById('btn-open-new-employee');
    if (btnNewEmployee) btnNewEmployee.addEventListener('click', () => this.openEmployeeModal());

    const employeeCancelBtn = document.getElementById('employee-cancel');
    if (employeeCancelBtn) {
      employeeCancelBtn.addEventListener('click', () => document.getElementById('employee-modal').classList.remove('open'));
    }

    const funcOwnerFilter = document.getElementById('func-owner-filter');
    if (funcOwnerFilter) {
      funcOwnerFilter.addEventListener('change', () => this.renderFuncionarios());
    }

    document.querySelectorAll('input[name="emp-scope"]').forEach(r => {
      r.addEventListener('change', () => {
        const box = document.getElementById('emp-machines');
        if (box) box.style.display = document.getElementById('emp-scope-some').checked ? 'flex' : 'none';
      });
    });

    const empOwnerSel = document.getElementById('emp-owner');
    if (empOwnerSel) {
      // Trocar o dono (visão do admin) troca a lista de máquinas que podem ser liberadas
      empOwnerSel.addEventListener('change', () => this.renderEmployeeMachines(empOwnerSel.value, []));
    }

    const formEmployee = document.getElementById('form-employee');
    if (formEmployee) {
      formEmployee.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('emp-id').value;
        const allMachines = document.getElementById('emp-scope-all').checked;
        const allowedDevnos = Array.from(document.querySelectorAll('#emp-machines input[type="checkbox"]:checked')).map(c => c.value);

        if (!allMachines && allowedDevnos.length === 0) {
          this.showToast('Escolha ao menos uma máquina para o funcionário.', 'err');
          return;
        }

        const payload = {
          responsible_name: document.getElementById('emp-name').value.trim(),
          email: document.getElementById('emp-email').value.trim(),
          phone: document.getElementById('emp-phone').value.trim(),
          allMachines,
          allowedDevnos,
          permissions: {}
        };
        EMPLOYEE_PERMISSIONS.forEach(p => {
          payload.permissions[p] = document.getElementById(`emp-perm-${p}`).checked;
        });
        const password = document.getElementById('emp-password').value;
        if (password) payload.password = password;
        if (!id && !password) {
          this.showToast('Defina uma senha para o funcionário.', 'err');
          return;
        }
        if (id) payload.active = document.getElementById('emp-active').checked;
        if (!id && this.currentUser?.role === 'CRPADMIN') {
          payload.ownerId = document.getElementById('emp-owner').value;
        }

        try {
          const res = await fetch(id ? `/api/v1/admin/employees/${encodeURIComponent(id)}` : '/api/v1/admin/employees', {
            method: id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify(payload)
          }).then(r => r.json());

          if (res.success) {
            this.showToast(res.message || 'Funcionário salvo.', 'ok');
            document.getElementById('employee-modal').classList.remove('open');
            formEmployee.reset();
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao salvar funcionário.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    // Form Quick Transfer Owner
    const formQuickTransfer = document.getElementById('form-quick-transfer-owner');
    if (formQuickTransfer) {
      formQuickTransfer.addEventListener('submit', async (e) => {
        e.preventDefault();
        const devno = document.getElementById('quick-transfer-totem').value;
        const newOwner = document.getElementById('quick-transfer-owner').value;

        if (!devno || !newOwner) {
          this.showToast('Selecione a máquina e o novo dono.', 'warn');
          return;
        }

        try {
          const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}/owner`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ owner: newOwner })
          }).then(r => r.json());

          if (res.success) {
            this.showToast(`${res.message || `Titularidade de ${devno} reatribuída com sucesso!`}`, 'ok');
            await this.fetchBackendData();
          } else {
            this.showToast(`${res.message || 'Erro ao reatribuir máquina.'}`, 'err');
          }
        } catch (err) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    // Form Move Station
    const formMove = document.getElementById('form-move-station');
    if (formMove) {
      formMove.addEventListener('submit', async (e) => {
        e.preventDefault();
        const devno = document.getElementById('move-select-totem').value;
        const depotno = document.getElementById('move-new-location').value;

        if (!devno || !depotno) {
          this.showToast('Selecione a máquina e o local de destino.', 'err');
          return;
        }

        try {
          const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}/relocate`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ depotno })
          }).then(r => r.json());

          if (res.success) {
            document.getElementById('move-modal').classList.remove('open');
            this.showToast(`Estação ${devno} alocada com sucesso.`);
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao alocar a máquina no local.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    // Ações de Comando Remoto do Totem
    const btnActUnlock = document.getElementById('btn-act-unlock');
    const btnActMist = document.getElementById('btn-act-mist');
    const btnActPurge = document.getElementById('btn-act-purge');
    const btnActTest = document.getElementById('btn-act-test');
    const btnActOpenOM = document.getElementById('btn-act-open-om');
    const btnOpenConfig = document.getElementById('btn-open-config');
    const btnOpenCieloConfig = document.getElementById('btn-open-cielo-config');
    const btnConfirmOwner = document.getElementById('modal-btn-confirm-owner');
    const btnDeleteTotem = document.getElementById('btn-delete-totem');
    const btnRefreshStock = document.getElementById('btn-refresh-stock');

    if (btnDeleteTotem) {
      btnDeleteTotem.addEventListener('click', () => {
        if (this.selectedStationId) {
          const s = this.stations.find(st => st.id === this.selectedStationId || st.devno === this.selectedStationId);
          this.deleteTotem(this.selectedStationId, s ? s.nome : '');
        }
      });
    }

    const sendCmd = async (cmd, params = {}) => {
      if (!this.selectedStationId) return;
      try {
        await fetch('/api/v1/admin/remote-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
          body: JSON.stringify({ devno: this.selectedStationId, command: cmd, params })
        });
      } catch (_) {}
    };

    if (btnActUnlock) btnActUnlock.addEventListener('click', () => { sendCmd('UNLOCK_DOOR'); this.showToast('Comando de destravamento enviado. Porta liberada por 30s.'); });
    if (btnActMist) btnActMist.addEventListener('click', () => { sendCmd('START_MIST'); this.showToast('Ciclo de névoa sanitizante disparado remotamente.'); });
    if (btnActPurge) btnActPurge.addEventListener('click', () => { sendCmd('PURGE_LINES'); this.showToast('Purga de linhas iniciada — 45s.'); });
    if (btnActTest) btnActTest.addEventListener('click', () => { sendCmd('SELF_TEST'); this.showToast('Autoteste em execução no totem.'); });
    if (btnActOpenOM) btnActOpenOM.addEventListener('click', () => this.openOMModal(this.selectedStationId));
    if (btnRefreshStock) btnRefreshStock.addEventListener('click', () => this.refreshStationStock());

    const btnOpenNewOM = document.getElementById('btn-open-new-om');
    if (btnOpenNewOM) btnOpenNewOM.addEventListener('click', () => this.openOMModal());

    const formCreateOM = document.getElementById('form-create-om');
    if (formCreateOM) {
      formCreateOM.addEventListener('submit', async (e) => {
        e.preventDefault();
        const devno = document.getElementById('om-totem-select').value;
        if (!devno) {
          this.showToast('Selecione a máquina.', 'err');
          return;
        }
        const issueType = document.getElementById('om-issue-type').value;
        const priority = document.getElementById('om-priority').value;
        const description = document.getElementById('om-desc').value.trim();
        const assigneeRaw = document.getElementById('om-assignee').value;
        const assignee = assigneeRaw === 'Não designar agora' ? '' : assigneeRaw;

        try {
          const res = await fetch('/api/v1/admin/maintenance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ devno, issueType, priority, description, assignee })
          }).then(r => r.json());

          if (res.success) {
            document.getElementById('om-modal').classList.remove('open');
            formCreateOM.reset();
            this.showToast('Ordem de manutenção aberta com sucesso.', 'warn');
            await this.fetchBackendData();
            if (res.data?.techLinkToken) this.openOMLinkModal(res.data.id, res.data.techLinkToken);
          } else {
            this.showToast(res.message || 'Erro ao abrir a ordem de manutenção.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    const manutFilterToggle = document.getElementById('manut-filter-toggle');
    if (manutFilterToggle) {
      manutFilterToggle.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          manutFilterToggle.querySelectorAll('button').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.manutFilter = btn.dataset.filter;
          this.renderManutencao();
        });
      });
    }

    const btnClearAllOMs = document.getElementById('btn-clear-all-oms');
    if (btnClearAllOMs) {
      btnClearAllOMs.addEventListener('click', async () => {
        if (!confirm('Deseja realmente esvaziar TODAS as Ordens de Manutenção?\n\nTodas as OMs serão removidas e as máquinas em manutenção retornarão ao status operacional.')) {
          return;
        }
        try {
          const res = await fetch('/api/v1/admin/maintenance/clear-all', {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());

          if (res.success) {
            this.showToast('Todas as OMs foram esvaziadas com sucesso.', 'ok');
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao esvaziar OMs.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    const selectMachineForRouteStop = (devno) => {
      const sel = document.getElementById('ars-totem-select');
      if (sel) sel.value = devno;

      const station = (this.stations || []).find(s => s.devno === devno);
      if (station) {
        const titleInput = document.getElementById('ars-title');
        const locInput = document.getElementById('ars-location');
        if (titleInput) titleInput.value = `Visita Técnica - ${station.nome}`;
        if (locInput) locInput.value = station.local || '';
      }

      const cards = document.querySelectorAll('.ars-machine-card');
      cards.forEach(card => {
        const isTarget = card.dataset.devno === devno;
        card.style.borderColor = isTarget ? 'var(--blue)' : 'var(--border)';
        card.style.background = isTarget ? 'rgba(var(--blue-rgb),.2)' : 'rgba(var(--ink-rgb),.04)';
      });
    };

    const btnAddRouteStop = document.getElementById('btn-add-route-stop');
    if (btnAddRouteStop) {
      btnAddRouteStop.addEventListener('click', () => {
        const sel = document.getElementById('ars-totem-select');
        const grid = document.getElementById('ars-machines-quick-grid');
        const stations = this.stations || [];

        if (sel) {
          const options = stations.map(s => `<option value="${s.devno}">${s.nome} (${s.devno}) — ${s.local}</option>`).join('');
          sel.innerHTML = `<option value="">Selecione uma máquina da lista...</option>${options}`;
        }

        if (grid) {
          if (stations.length === 0) {
            grid.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:10px; text-align:center;">Nenhuma máquina cadastrada na plataforma.</div>`;
          } else {
            grid.innerHTML = stations.map(s => {
              const m = this.meta[s.status] || this.meta.IDLE;
              return `
                <div class="ars-machine-card" data-devno="${s.devno}" style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; background:rgba(var(--ink-rgb),.04); border:1px solid var(--border); border-radius:10px; cursor:pointer; transition:all .15s ease;">
                  <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:8px;">
                      <span style="width:8px; height:8px; border-radius:50%; background:${m.color}; display:inline-block;"></span>
                      <strong style="font-size:13px; color:var(--text);">${s.nome}</strong>
                      <span style="font-size:10.5px; color:var(--text-muted); font-family:var(--font-num);">${s.devno}</span>
                    </div>
                    <div style="font-size:11.5px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:2px;">${s.local}</div>
                  </div>
                  <button type="button" class="btn btn-blue" style="padding:5px 11px; font-size:11.5px; flex-shrink:0;">+ Escolher</button>
                </div>
              `;
            }).join('');

            grid.querySelectorAll('.ars-machine-card').forEach(card => {
              card.addEventListener('click', () => {
                selectMachineForRouteStop(card.dataset.devno);
              });
            });
          }
        }

        this.openModal('add-route-stop-modal');
      });
    }

    const arsTotemSelect = document.getElementById('ars-totem-select');
    if (arsTotemSelect) {
      arsTotemSelect.addEventListener('change', () => {
        if (arsTotemSelect.value) {
          selectMachineForRouteStop(arsTotemSelect.value);
        }
      });
    }

    const formAddRouteStop = document.getElementById('form-add-route-stop');
    if (formAddRouteStop) {
      formAddRouteStop.addEventListener('submit', async (e) => {
        e.preventDefault();
        const devno = document.getElementById('ars-totem-select').value;
        const title = document.getElementById('ars-title').value.trim();
        const location = document.getElementById('ars-location').value.trim();
        const dayOfWeek = document.getElementById('ars-day').value;
        const priority = document.getElementById('ars-priority').value;
        const technician = document.getElementById('ars-technician').value.trim();
        const notes = document.getElementById('ars-notes').value.trim();

        try {
          const res = await fetch('/api/v1/admin/maintenance/weekly-route', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ devno, title, location, dayOfWeek, priority, technician, notes })
          }).then(r => r.json());

          if (res.success) {
            document.getElementById('add-route-stop-modal').classList.remove('open');
            formAddRouteStop.reset();
            this.showToast('Parada adicionada à rota semanal com sucesso.');
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao adicionar parada.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }

    const btnClearRoute = document.getElementById('btn-clear-route');
    if (btnClearRoute) {
      btnClearRoute.addEventListener('click', async () => {
        if (!confirm('Deseja realmente esvaziar a rota semanal do técnico?')) return;
        try {
          const res = await fetch('/api/v1/admin/maintenance/weekly-route/clear-all', {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());
          if (res.success) {
            this.showToast('Rota semanal esvaziada.');
            await this.fetchBackendData();
          }
        } catch (_) {
          this.showToast('Falha ao esvaziar rota.', 'err');
        }
      });
    }

    const routeListEl = document.getElementById('manut-route-list');
    if (routeListEl) {
      routeListEl.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-route-action]');
        if (!btn) return;
        const action = btn.dataset.routeAction;
        const id = btn.dataset.routeId;
        const route = this.weeklyRoute || [];

        if (action === 'delete') {
          try {
            const res = await fetch(`/api/v1/admin/maintenance/weekly-route/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers: { 'Authorization': `Bearer ${this.token}` }
            }).then(r => r.json());
            if (res.success) {
              this.weeklyRoute = route.filter(r => r.id !== id);
              this.renderManutRoute();
              this.showToast('Parada removida da rota.');
            }
          } catch (_) {
            this.showToast('Erro ao remover parada.', 'err');
          }
        } else if (action === 'up' || action === 'down') {
          const idx = route.findIndex(r => r.id === id);
          if (idx === -1) return;
          const targetIdx = action === 'up' ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= route.length) return;

          const temp = route[idx];
          route[idx] = route[targetIdx];
          route[targetIdx] = temp;
          this.renderManutRoute();

          try {
            await fetch('/api/v1/admin/maintenance/weekly-route/reorder', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
              body: JSON.stringify({ orderedIds: route.map(r => r.id) })
            });
          } catch (_) {}
        }
      });
    }

    const manutTbody = document.getElementById('manut-tbody');
    if (manutTbody) {
      manutTbody.addEventListener('click', async (e) => {
        const commentsBtn = e.target.closest('[data-comments-id]');
        if (commentsBtn) {
          this.openOMCommentsModal(commentsBtn.dataset.commentsId);
          return;
        }

        const linkBtn = e.target.closest('[data-link-id]');
        if (linkBtn) {
          this.openOMLinkModal(linkBtn.dataset.linkId);
          return;
        }

        const reportBtn = e.target.closest('[data-report-id]');
        if (reportBtn) {
          this.openOMReportModal(reportBtn.dataset.reportId);
          return;
        }

        const btn = e.target.closest('[data-resolve-id]');
        if (!btn) return;
        const id = btn.dataset.resolveId;
        btn.disabled = true;
        try {
          const res = await fetch(`/api/v1/admin/alerts/${encodeURIComponent(id)}/resolve`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());

          if (res.success) {
            this.showToast('Ordem de manutenção resolvida.');
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao resolver a ordem.', 'err');
            btn.disabled = false;
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
          btn.disabled = false;
        }
      });
    }

    this.setupOMReportForm();
    const exportBtn = document.getElementById('station-history-export');
    if (exportBtn) exportBtn.addEventListener('click', () => this.exportStationHistory());
    this.setupOMLink();
    this.setupSupplies();
    this.setupReferrals();
    this.setupCosts();
    this.setupReports();

    const formOMComment = document.getElementById('form-om-comment');
    if (formOMComment) {
      formOMComment.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!this.activeOMCommentId) return;
        const textarea = document.getElementById('om-comment-text');
        const text = textarea.value.trim();
        if (!text) return;

        try {
          const res = await fetch(`/api/v1/admin/maintenance/${encodeURIComponent(this.activeOMCommentId)}/comment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ text })
          }).then(r => r.json());

          if (res.success) {
            await this.fetchBackendData();
            this.openOMCommentsModal(this.activeOMCommentId);
          } else {
            this.showToast(res.message || 'Erro ao adicionar comentário.', 'err');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'err');
        }
      });
    }
    if (btnOpenConfig) btnOpenConfig.addEventListener('click', () => this.openModal('config-modal'));
    if (btnOpenCieloConfig) btnOpenCieloConfig.addEventListener('click', () => this.openCieloConfigModal());

    const cieloCancelBtn = document.getElementById('cielo-cancel');
    if (cieloCancelBtn) cieloCancelBtn.addEventListener('click', () => document.getElementById('cielo-config-modal').classList.remove('open'));

    if (btnConfirmOwner) {
      btnConfirmOwner.addEventListener('click', async () => {
        const newOwner = document.getElementById('modal-select-new-owner').value;
        if (!this.selectedStationId || !newOwner) {
          this.showToast('Selecione o novo dono.', 'warn');
          return;
        }

        try {
          const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(this.selectedStationId)}/owner`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ owner: newOwner })
          }).then(r => r.json());

          if (res.success) {
            this.showToast(`${res.message || 'Titularidade reatribuída com sucesso!'}`, 'ok');
            await this.fetchBackendData();
            this.openStationDetails(this.selectedStationId);
          } else {
            this.showToast(`${res.message || 'Erro ao reatribuir titularidade.'}`, 'err');
          }
        } catch (err) {
          this.showToast('Falha na comunicação ao reatribuir titularidade.', 'err');
        }
      });
    }

    // Configurações de Estação (Salvar)
    const formConfig = document.getElementById('form-totem-config');
    if (formConfig) {
      formConfig.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!this.selectedStationId) return;

        const payload = {
          basicPrice: Number(document.getElementById('conf-basic-price').value),
          intermediatePrice: Number(document.getElementById('conf-inter-price').value),
          advancedPrice: Number(document.getElementById('conf-adv-price').value),
          modes: {
            basica: {
              isEnabled: document.getElementById('conf-basic-enabled').checked,
              priceInCents: Math.round(Number(document.getElementById('conf-basic-price').value) * 100),
              uvSeconds: Number(document.getElementById('conf-basic-uv').value),
              mistSpraySeconds: Number(document.getElementById('conf-basic-mist').value),
              mistSaturationSeconds: Number(document.getElementById('conf-basic-sat').value),
              thermalDryingSeconds: Number(document.getElementById('conf-basic-dry').value),
              ozoneExhaustSeconds: Number(document.getElementById('conf-basic-ozone').value),
              fragranceSeconds: Number(document.getElementById('conf-basic-frag').value),
              fragranceDuringDrying: document.getElementById('conf-basic-frag-dry').checked
            },
            intermediaria: {
              isEnabled: document.getElementById('conf-inter-enabled').checked,
              priceInCents: Math.round(Number(document.getElementById('conf-inter-price').value) * 100),
              uvSeconds: Number(document.getElementById('conf-inter-uv').value),
              mistSpraySeconds: Number(document.getElementById('conf-inter-mist').value),
              mistSaturationSeconds: Number(document.getElementById('conf-inter-sat').value),
              thermalDryingSeconds: Number(document.getElementById('conf-inter-dry').value),
              ozoneExhaustSeconds: Number(document.getElementById('conf-inter-ozone').value),
              fragranceSeconds: Number(document.getElementById('conf-inter-frag').value),
              fragranceDuringDrying: document.getElementById('conf-inter-frag-dry').checked
            },
            avancada: {
              isEnabled: document.getElementById('conf-adv-enabled').checked,
              priceInCents: Math.round(Number(document.getElementById('conf-adv-price').value) * 100),
              uvSeconds: Number(document.getElementById('conf-adv-uv').value),
              mistSpraySeconds: Number(document.getElementById('conf-adv-mist').value),
              mistSaturationSeconds: Number(document.getElementById('conf-adv-sat').value),
              thermalDryingSeconds: Number(document.getElementById('conf-adv-dry').value),
              ozoneExhaustSeconds: Number(document.getElementById('conf-adv-ozone').value),
              fragranceSeconds: Number(document.getElementById('conf-adv-frag').value),
              fragranceDuringDrying: document.getElementById('conf-adv-frag-dry').checked
            }
          },
          paymentMethods: {
            isPixEnabled: document.getElementById('conf-pay-pix').checked,
            isCreditEnabled: document.getElementById('conf-pay-credit').checked,
            isDebitEnabled: document.getElementById('conf-pay-debit').checked,
            isCouponsEnabled: document.getElementById('conf-pay-free').checked
          }
        };

        try {
          const res = await fetch(`/api/v1/totems/${encodeURIComponent(this.selectedStationId)}/config`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.token}`
            },
            body: JSON.stringify(payload)
          }).then(r => r.json());

          if (res.success) {
            document.getElementById('config-modal').classList.remove('open');
            this.showToast('Configurações salvas e persistidas no banco!', 'ok');
            await this.fetchBackendData();
            if (this.selectedStationId) {
              this.openStationDetails(this.selectedStationId);
            }
          } else {
            this.showToast(res.message || 'Erro ao salvar configurações.', 'warn');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'warn');
        }
      });
    }

    // Parametrização Cielo por máquina (Pinpad / Conecta / Ecommerce)
    const formCieloConfig = document.getElementById('form-cielo-config');
    if (formCieloConfig) {
      formCieloConfig.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!this.selectedStationId) return;

        const val = (id) => document.getElementById(id)?.value.trim() || '';

        const cielo = {
          pinpadLicense: val('cielo-pinpad-license'),
          pinpadCompany: val('cielo-pinpad-company'),
          pinpadComm: val('cielo-pinpad-comm') || 'USB',
          conectaEnvironment: val('cielo-conecta-env') || 'Sandbox',
          conectaClientId: val('cielo-conecta-client-id'),
          conectaClientSecret: val('cielo-conecta-client-secret'),
          conectaSubordinatedMerchantId: val('cielo-conecta-sub-merchant'),
          conectaTerminalId: val('cielo-conecta-terminal'),
          conectaCardTimeoutSeconds: Number(val('cielo-conecta-card-timeout')) || 90,
          ecommerceEnvironment: val('cielo-ecom-env') || 'Sandbox',
          ecommerceMerchantId: val('cielo-ecom-merchant-id'),
          ecommerceMerchantKey: val('cielo-ecom-merchant-key'),
          pixExpirationSeconds: Number(val('cielo-pix-expiration')) || 180
        };

        try {
          const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(this.selectedStationId)}/config`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ cielo })
          }).then(r => r.json());

          if (res.success) {
            document.getElementById('cielo-config-modal').classList.remove('open');
            this.showToast('Credenciais Cielo atualizadas para esta máquina!', 'ok');
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao salvar credenciais Cielo.', 'warn');
          }
        } catch (_) {
          this.showToast('Falha na comunicação com o servidor.', 'warn');
        }
      });
    }

    // Modal Cupons
    const totemsScopeSelect = document.getElementById('nc-totems-scope');
    const totemsCheckboxesDiv = document.getElementById('nc-totems-checkboxes');
    if (totemsScopeSelect && totemsCheckboxesDiv) {
      totemsScopeSelect.addEventListener('change', (e) => {
        totemsCheckboxesDiv.style.display = e.target.value === 'ESPECIFICAS' ? 'block' : 'none';
      });
    }
    const formCoupon = document.getElementById('form-new-coupon');
    if (formCoupon) formCoupon.addEventListener('submit', (e) => this.submitNewCoupon(e));

    // QR Code Modal Buttons
    const btnDownloadQr = document.getElementById('btn-qr-download');
    const btnPrintQr = document.getElementById('btn-qr-print');
    const btnCopyCode = document.getElementById('btn-qr-copy-code');
    if (btnDownloadQr) btnDownloadQr.addEventListener('click', () => this.downloadCurrentCouponQr());
    if (btnPrintQr) btnPrintQr.addEventListener('click', () => this.printCurrentCouponQr());
    if (btnCopyCode) btnCopyCode.addEventListener('click', () => this.copyCurrentCouponCode());

    // Modal de edição do cupom (configurações + CPFs registrados)
    const closeEditModal = () => {
      document.getElementById('coupon-edit-modal').classList.remove('open');
    };
    const btnEditClose = document.getElementById('coupon-edit-close');
    const btnEditCancel = document.getElementById('coupon-edit-cancel');
    const btnCpfsExport = document.getElementById('btn-cpfs-export');
    const formEditCoupon = document.getElementById('form-edit-coupon');
    const editScopeSelect = document.getElementById('ec-totems-scope');
    const editCheckboxesDiv = document.getElementById('ec-totems-checkboxes');

    if (btnEditClose) btnEditClose.addEventListener('click', closeEditModal);
    if (btnEditCancel) btnEditCancel.addEventListener('click', closeEditModal);
    if (btnCpfsExport) btnCpfsExport.addEventListener('click', () => this.exportCouponCpfsCsv());
    if (formEditCoupon) formEditCoupon.addEventListener('submit', (e) => this.submitEditCoupon(e));

    if (editScopeSelect && editCheckboxesDiv) {
      editScopeSelect.addEventListener('change', (e) => {
        editCheckboxesDiv.style.display = e.target.value === 'ESPECIFICAS' ? 'block' : 'none';
      });
    }

    document.querySelectorAll('.coupon-edit-tab').forEach(btn => {
      btn.addEventListener('click', () => this.switchCouponEditTab(btn.dataset.editTab));
    });

    document.querySelectorAll('#detail-modal .modal-tab').forEach(btn => {
      btn.addEventListener('click', () => this.switchStationTab(btn.dataset.stationTab));
    });

    // Configuração dos controles de Upload de Vídeo de Higienização
    this.setupVideoUploadControls();

    // Configuração dos controles de publicação/disparo de atualização remota do APK
    this.setupAppUpdateControls();
  }

  /**
   * Repinta a caixa "Versão do app instalada" do modal de detalhes a partir do totem cru
   * (s.raw — normalizeTotem preserva o objeto original do backend). Chamado por
   * renderStationTelemetry, então roda tanto na abertura do modal quanto em todo heartbeat
   * ao vivo enquanto ele está aberto — pendingAppUpdate é como o progresso de uma
   * atualização em andamento chega até aqui sem precisar de outro fetch.
   */
  renderAppUpdateStatus(raw) {
    const versionEl = document.getElementById('modal-app-version');
    const statusEl = document.getElementById('modal-app-update-status');
    if (!versionEl || !statusEl) return;

    versionEl.textContent = raw.appVersion
      ? `${raw.appVersion}${raw.versionCode ? ` (build ${raw.versionCode})` : ''}`
      : 'Desconhecida — máquina ainda não reportou';

    const pending = raw.pendingAppUpdate;
    if (!pending || !pending.status) {
      statusEl.style.display = 'none';
      return;
    }

    const labels = {
      RECEIVED: 'Comando recebido pelo totem...',
      REJECTED_NOT_NEWER: 'Recusado: versão publicada não é mais nova que a instalada.',
      DOWNLOADING: `Baixando${pending.progressPercent != null ? ` (${pending.progressPercent}%)` : '...'}`,
      VERIFY_FAILED: 'Falha na verificação do arquivo baixado — o totem vai tentar de novo.',
      DEFERRED_CYCLE_ACTIVE: 'Baixado — aguardando a máquina ficar ociosa para instalar.',
      NEEDS_INSTALL_PERMISSION: 'Aguardando o técnico liberar "instalar apps desconhecidos" no totem.',
      AWAITING_OPERATOR_TAP: 'Pronto — aguardando toque em "Instalar" na tela do totem.',
      INSTALL_FAILED: 'Falha ao instalar no totem.',
      INSTALLED: 'Instalado com sucesso!'
    };

    statusEl.style.display = 'block';
    statusEl.textContent = `Atualização p/ ${pending.versionName || pending.versionCode}: ${labels[pending.status] || pending.status}${pending.message ? ` — ${pending.message}` : ''}`;
    statusEl.style.color = pending.status === 'INSTALLED' ? 'var(--green)'
      : (pending.status.startsWith('REJECTED') || pending.status.includes('FAILED')) ? 'var(--red)'
      : 'var(--blue)';
  }

  updateVideoUI(videoUrl) {
    const videoPreview = document.getElementById('conf-video-preview');
    const videoPlaceholder = document.getElementById('conf-video-placeholder');
    const statusBadge = document.getElementById('conf-video-status-badge');
    const btnRemove = document.getElementById('btn-remove-custom-video');
    const btnUpload = document.getElementById('btn-upload-video-now');
    const progressWrap = document.getElementById('conf-video-progress-wrap');

    if (progressWrap) progressWrap.style.display = 'none';
    if (btnUpload) btnUpload.style.display = 'none';

    if (videoUrl) {
      if (videoPreview) {
        videoPreview.src = videoUrl;
        videoPreview.style.display = 'block';
      }
      if (videoPlaceholder) videoPlaceholder.style.display = 'none';
      if (statusBadge) {
        statusBadge.textContent = 'Vídeo Customizado Ativo';
        statusBadge.style.background = 'rgba(var(--teal-rgb), 0.15)';
        statusBadge.style.borderColor = 'var(--teal)';
        statusBadge.style.color = 'var(--teal)';
      }
      if (btnRemove) btnRemove.style.display = 'inline-block';
    } else {
      if (videoPreview) {
        videoPreview.src = '';
        videoPreview.style.display = 'none';
      }
      if (videoPlaceholder) videoPlaceholder.style.display = 'block';
      if (statusBadge) {
        statusBadge.textContent = 'Animação Padrão';
        statusBadge.style.background = 'rgba(var(--blue-rgb),0.15)';
        statusBadge.style.borderColor = 'var(--blue)';
        statusBadge.style.color = 'var(--blue)';
      }
      if (btnRemove) btnRemove.style.display = 'none';
    }
  }

  setupVideoUploadControls() {
    const dropzone = document.getElementById('conf-video-dropzone');
    const fileInput = document.getElementById('conf-video-file-input');
    const btnUpload = document.getElementById('btn-upload-video-now');
    const btnRemove = document.getElementById('btn-remove-custom-video');
    const progressWrap = document.getElementById('conf-video-progress-wrap');
    const progressBar = document.getElementById('conf-video-progress-bar');
    const progressPct = document.getElementById('conf-video-progress-pct');
    const videoPreview = document.getElementById('conf-video-preview');
    const videoPlaceholder = document.getElementById('conf-video-placeholder');

    let selectedVideoFile = null;

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());

      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'var(--teal)';
        dropzone.style.background = 'rgba(var(--teal-rgb), 0.08)';
      });

      dropzone.addEventListener('dragleave', () => {
        dropzone.style.borderColor = 'rgba(var(--blue-rgb),0.4)';
        dropzone.style.background = 'rgba(var(--ink-rgb),0.02)';
      });

      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'rgba(var(--blue-rgb),0.4)';
        dropzone.style.background = 'rgba(var(--ink-rgb),0.02)';
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFileSelected(e.dataTransfer.files[0]);
        }
      });

      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files[0]) {
          handleFileSelected(fileInput.files[0]);
        }
      });
    }

    const handleFileSelected = (file) => {
      if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|mkv)$/i.test(file.name)) {
        this.showToast('Por favor selecione um arquivo de vídeo válido (.mp4, .webm).', 'warn');
        return;
      }
      if (file.size > 150 * 1024 * 1024) {
        this.showToast('O vídeo excede o limite de 150 MB.', 'warn');
        return;
      }

      selectedVideoFile = file;
      const objectUrl = URL.createObjectURL(file);
      if (videoPreview) {
        videoPreview.src = objectUrl;
        videoPreview.style.display = 'block';
        videoPreview.play().catch(() => {});
      }
      if (videoPlaceholder) videoPlaceholder.style.display = 'none';
      if (btnUpload) {
        btnUpload.style.display = 'inline-block';
        btnUpload.textContent = `⬆️ Enviar "${file.name.slice(0, 18)}..." (${(file.size / (1024*1024)).toFixed(1)} MB)`;
      }
      this.showToast(`Arquivo "${file.name}" selecionado! Clique em "Iniciar Envio".`, 'ok');
    };

    if (btnUpload) {
      btnUpload.addEventListener('click', async () => {
        if (!selectedVideoFile || !this.selectedStationId) {
          this.showToast('Selecione um arquivo de vídeo para enviar.', 'warn');
          return;
        }

        const formData = new FormData();
        formData.append('video', selectedVideoFile);

        if (progressWrap) progressWrap.style.display = 'block';
        if (progressBar) progressBar.style.width = '0%';
        if (progressPct) progressPct.textContent = '0%';
        btnUpload.disabled = true;

        try {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `/api/v1/totems/${encodeURIComponent(this.selectedStationId)}/video`);
          if (this.token) {
            xhr.setRequestHeader('Authorization', `Bearer ${this.token}`);
          }

          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              const pct = Math.round((e.loaded / e.total) * 100);
              if (progressBar) progressBar.style.width = `${pct}%`;
              if (progressPct) progressPct.textContent = `${pct}%`;
            }
          };

          xhr.onload = async () => {
            btnUpload.disabled = false;
            if (xhr.status >= 200 && xhr.status < 300) {
              const res = JSON.parse(xhr.responseText);
              if (res.success && res.data?.videoUrl) {
                this.updateVideoUI(res.data.videoUrl);
                this.showToast('Vídeo de higienização enviado e sincronizado com o Totem!', 'ok');
                selectedVideoFile = null;
                await this.fetchBackendData();
              } else {
                this.showToast(res.message || 'Erro ao enviar vídeo.', 'err');
              }
            } else {
              this.showToast('Falha no upload do vídeo.', 'err');
            }
          };

          xhr.onerror = () => {
            btnUpload.disabled = false;
            this.showToast('Erro de conexão durante o upload do vídeo.', 'err');
          };

          xhr.send(formData);
        } catch (err) {
          btnUpload.disabled = false;
          this.showToast('Erro ao iniciar envio do vídeo.', 'err');
        }
      });
    }

    if (btnRemove) {
      btnRemove.addEventListener('click', async () => {
        if (!confirm('Deseja realmente remover o vídeo customizado desta máquina e voltar à animação padrão?')) {
          return;
        }
        if (!this.selectedStationId) return;

        try {
          const res = await fetch(`/api/v1/totems/${encodeURIComponent(this.selectedStationId)}/video`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());

          if (res.success) {
            this.updateVideoUI(null);
            this.showToast('Vídeo removido. Máquina restaurada para a animação padrão.', 'ok');
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao remover vídeo.', 'err');
          }
        } catch (err) {
          this.showToast('Erro ao comunicar com o servidor.', 'err');
        }
      });
    }

    // Alternativa ao upload: colar um link direto. Útil quando o proxy da VPS na frente do
    // servidor rejeita arquivos grandes com 413 antes mesmo de chegar no multer — aqui não
    // sobe bytes nenhum pelo navegador, o totem baixa direto de onde a URL apontar.
    const btnUseVideoUrl = document.getElementById('btn-use-video-url');
    const videoUrlInput = document.getElementById('conf-video-url-input');
    if (btnUseVideoUrl && videoUrlInput) {
      btnUseVideoUrl.addEventListener('click', async () => {
        const url = videoUrlInput.value.trim();
        if (!url) {
          this.showToast('Cole um link de vídeo válido.', 'warn');
          return;
        }
        if (!/^https?:\/\//i.test(url)) {
          this.showToast('O link precisa começar com http:// ou https://.', 'warn');
          return;
        }
        if (!this.selectedStationId) return;

        btnUseVideoUrl.disabled = true;
        try {
          const res = await fetch(`/api/v1/totems/${encodeURIComponent(this.selectedStationId)}/video`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ videoUrl: url })
          }).then(r => r.json());

          if (res.success && res.data?.videoUrl) {
            this.updateVideoUI(res.data.videoUrl);
            this.showToast('Link de vídeo vinculado à máquina com sucesso!', 'ok');
            videoUrlInput.value = '';
            await this.fetchBackendData();
          } else {
            this.showToast(res.message || 'Erro ao vincular o link.', 'err');
          }
        } catch (err) {
          this.showToast('Erro ao comunicar com o servidor.', 'err');
        } finally {
          btnUseVideoUrl.disabled = false;
        }
      });
    }
  }

  /**
   * Publicação global de uma nova versão do APK (modal #app-update-modal, aberto pelo menu de
   * perfil) e disparo por máquina (botão #btn-update-app, dentro do modal de detalhes). Clone
   * de setupVideoUploadControls() — mesmo padrão de dropzone/XHR/progresso — mas o upload não
   * é por totem: qualquer APK publicado aqui fica disponível para toda a frota.
   */
  setupAppUpdateControls() {
    const btnOpen = document.getElementById('pm-btn-publish-apk');
    const modal = document.getElementById('app-update-modal');
    const dropzone = document.getElementById('apk-dropzone');
    const fileInput = document.getElementById('apk-file-input');
    const btnPublish = document.getElementById('btn-publish-apk-now');
    const btnCancel = document.getElementById('app-update-cancel');
    const currentBox = document.getElementById('app-update-current');
    const progressWrap = document.getElementById('apk-progress-wrap');
    const progressBar = document.getElementById('apk-progress-bar');
    const progressPct = document.getElementById('apk-progress-pct');

    let selectedApkFile = null;

    const renderCurrentRelease = async () => {
      if (!currentBox) return;
      currentBox.textContent = 'Carregando versão publicada...';
      try {
        const res = await fetch('/api/v1/app/version').then(r => r.json());
        if (res.success) {
          const d = res.data;
          const sizeMb = (d.sizeBytes / (1024 * 1024)).toFixed(1);
          currentBox.innerHTML = `<strong style="color:var(--text);">Publicada atualmente:</strong> ${d.versionName} (build ${d.versionCode}) · ${sizeMb} MB` +
            (d.notes ? `<br>${d.notes}` : '');
        } else {
          currentBox.textContent = 'Nenhuma versão publicada ainda — este será o primeiro APK enviado.';
        }
      } catch (_) {
        currentBox.textContent = 'Não foi possível consultar a versão publicada.';
      }
    };

    if (btnOpen) {
      btnOpen.addEventListener('click', () => {
        const pm = document.getElementById('profile-menu');
        if (pm) pm.classList.remove('open');
        selectedApkFile = null;
        if (btnPublish) btnPublish.style.display = 'none';
        if (progressWrap) progressWrap.style.display = 'none';
        document.getElementById('apk-version-code').value = '';
        document.getElementById('apk-version-name').value = '';
        document.getElementById('apk-notes').value = '';
        renderCurrentRelease();
        this.openModal('app-update-modal');
      });
    }

    if (btnCancel && modal) {
      btnCancel.addEventListener('click', () => modal.classList.remove('open'));
    }

    const handleFileSelected = (file) => {
      if (!/\.apk$/i.test(file.name)) {
        this.showToast('Selecione um arquivo .apk válido.', 'warn');
        return;
      }
      if (file.size > 250 * 1024 * 1024) {
        this.showToast('O APK excede o limite de 250 MB.', 'warn');
        return;
      }
      selectedApkFile = file;
      if (btnPublish) {
        btnPublish.style.display = 'inline-block';
        btnPublish.textContent = `⬆️ Publicar "${file.name.slice(0, 24)}" (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
      }
      this.showToast(`Arquivo "${file.name}" selecionado.`, 'ok');
    };

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'var(--teal)';
        dropzone.style.background = 'rgba(var(--teal-rgb), 0.08)';
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.style.borderColor = 'rgba(var(--blue-rgb),0.4)';
        dropzone.style.background = 'rgba(var(--ink-rgb),0.02)';
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'rgba(var(--blue-rgb),0.4)';
        dropzone.style.background = 'rgba(var(--ink-rgb),0.02)';
        if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFileSelected(e.dataTransfer.files[0]);
      });
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files[0]) handleFileSelected(fileInput.files[0]);
      });
    }

    if (btnPublish) {
      btnPublish.addEventListener('click', () => {
        const versionCode = document.getElementById('apk-version-code').value.trim();
        const versionName = document.getElementById('apk-version-name').value.trim();
        const notes = document.getElementById('apk-notes').value.trim();

        if (!selectedApkFile) {
          this.showToast('Selecione um arquivo .apk para enviar.', 'warn');
          return;
        }
        if (!versionCode || !versionName) {
          this.showToast('Preencha o código e o nome da versão.', 'warn');
          return;
        }

        const formData = new FormData();
        formData.append('versionCode', versionCode);
        formData.append('versionName', versionName);
        formData.append('notes', notes);
        formData.append('apk', selectedApkFile);

        if (progressWrap) progressWrap.style.display = 'block';
        if (progressBar) progressBar.style.width = '0%';
        if (progressPct) progressPct.textContent = '0%';
        btnPublish.disabled = true;

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/v1/admin/app/apk');
        if (this.token) xhr.setRequestHeader('Authorization', `Bearer ${this.token}`);

        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            if (progressBar) progressBar.style.width = `${pct}%`;
            if (progressPct) progressPct.textContent = `${pct}%`;
          }
        };

        xhr.onload = () => {
          btnPublish.disabled = false;
          let res = null;
          try { res = JSON.parse(xhr.responseText); } catch (_) {}
          if (xhr.status >= 200 && xhr.status < 300 && res && res.success) {
            this.showToast(res.message || 'Versão publicada com sucesso!', 'ok');
            selectedApkFile = null;
            btnPublish.style.display = 'none';
            renderCurrentRelease();
          } else {
            this.showToast((res && res.message) || 'Falha ao publicar a versão.', 'err');
          }
        };

        xhr.onerror = () => {
          btnPublish.disabled = false;
          this.showToast('Erro de conexão durante o envio do APK.', 'err');
        };

        xhr.send(formData);
      });
    }

    // Botão "Atualizar app" dentro do modal de detalhes de uma máquina específica
    const btnUpdateApp = document.getElementById('btn-update-app');
    if (btnUpdateApp) {
      btnUpdateApp.addEventListener('click', async () => {
        if (!this.selectedStationId) return;
        if (!confirm(`Enviar a versão publicada para o totem ${this.selectedStationId} agora? A máquina vai baixar em segundo plano e pedir para o operador tocar em "Instalar" quando estiver pronta.`)) {
          return;
        }

        btnUpdateApp.disabled = true;
        try {
          const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(this.selectedStationId)}/update-app`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());

          if (res.success) {
            this.showToast(res.message || 'Atualização enviada ao totem.', 'ok');
          } else {
            // 409 (offline) e 404 (sem versão publicada) chegam aqui com a mensagem já pronta —
            // sem isso o operador acredita que o comando foi entregue quando não foi.
            this.showToast(res.message || 'Não foi possível enviar a atualização.', 'err');
          }
        } catch (_) {
          this.showToast('Erro ao comunicar com o servidor.', 'err');
        } finally {
          btnUpdateApp.disabled = false;
        }
      });
    }
  }

  openModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) m.classList.add('open');
  }

  closeModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) m.classList.remove('open');
  }

  showToast(msg, kind = 'ok') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast-msg';

    const kindIcons = { ok: ICONS.ok, warn: ICONS.wrench, admin: ICONS.lock, err: ICONS.warn };
    const borders = {
      ok: 'rgba(var(--green-rgb),.45)',
      warn: 'rgba(var(--orange-rgb),.5)',
      admin: 'rgba(var(--accent-rgb),.5)',
      err: 'rgba(var(--red-rgb),.5)'
    };
    const iconColors = { ok: 'var(--green)', warn: 'var(--orange)', admin: 'var(--accent)', err: 'var(--red)' };

    toast.style.borderColor = borders[kind] || borders.ok;
    toast.innerHTML = `<span style="font-size:16px; margin-right:8px; color:${iconColors[kind] || iconColors.ok};">${kindIcons[kind] || ICONS.ok}</span><span>${msg}</span>`;

    container.appendChild(toast);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add('toast-visible'));
    });

    setTimeout(() => {
      toast.classList.remove('toast-visible');
      toast.classList.add('toast-leaving');
      setTimeout(() => toast.remove(), 200);
    }, 3200);
  }

  /* ============================================================
     Sincronização com o Backend
     ============================================================ */
  async fetchBackendData() {
    try {
      const headers = this.token ? { 'Authorization': `Bearer ${this.token}` } : {};

      const [resTotems, resDepots, resUsers, resAlerts, resTransactions, resCoupons, resStats, resHistorySummary, resWeeklyRoute] = await Promise.all([
        fetch('/api/v1/admin/totems', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/depots', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/users', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/alerts', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/dashboard-history', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/coupons', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/stats', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/history-summary', { headers }).then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/v1/admin/maintenance/weekly-route', { headers }).then(r => r.json()).catch(() => ({ success: false }))
      ]);

      if (resTotems.success && Array.isArray(resTotems.data)) {
        this.stations = resTotems.data.map(t => this.normalizeTotem(t));
        this.state.totems = this.stations;
      }

      if (resDepots.success && Array.isArray(resDepots.data)) {
        this.locais = resDepots.data;
        this.state.depots = this.locais;
      }

      if (resUsers.success && Array.isArray(resUsers.data)) {
        this.state.users = resUsers.data;
        this.donosList = resUsers.data.map(u => u.responsible_name || u.company_name || u.username);
      }

      if (resAlerts.success && Array.isArray(resAlerts.data)) {
        this.oms = resAlerts.data;
        this.state.alerts = this.oms;
      }

      if (resTransactions.success && Array.isArray(resTransactions.data)) {
        this.transactions = resTransactions.data;
        this.state.transactions = this.transactions;
      }

      if (resCoupons.success && Array.isArray(resCoupons.data)) {
        this.state.coupons = resCoupons.data;
      }

      if (resStats.success && resStats.data) {
        this.state.stats = resStats.data;
      }

      if (resHistorySummary && resHistorySummary.success && resHistorySummary.data) {
        this.state.historySummary = resHistorySummary.data;
      }

      if (resWeeklyRoute && resWeeklyRoute.success && Array.isArray(resWeeklyRoute.data)) {
        this.weeklyRoute = resWeeklyRoute.data;
      }

      // Funcionários: só quem gerencia (admin e dono de máquina própria) busca a lista
      if (this.canManageEmployees()) {
        const resEmployees = await fetch('/api/v1/admin/employees', { headers }).then(r => r.json()).catch(() => ({ success: false }));
        if (resEmployees.success && Array.isArray(resEmployees.data)) {
          this.state.employees = resEmployees.data;
        }
      }

      this.renderAll();
    } catch (_) {}
  }

  normalizeTotem(t) {
    const statusKey = (t.status || 'IDLE').toUpperCase();
    const isOnline = t.status !== 'OFFLINE';

    return {
      id: t.devno,
      nome: t.name || `Totem #${t.devno}`,
      code: t.devno,
      devno: t.devno,
      local: t.location || 'Ponto a Cadastrar',
      endereco: t.location || 'Ponto de Instalação',
      ponto: t.location || 'Ponto de Instalação',
      dono: t.owner || 'Dono não definido',
      status: statusKey,
      plano: 'Intermediária',
      etapa: t.currentCycle?.step || (statusKey === 'CLEANING' ? 'Higienização em andamento' : (statusKey === 'IDLE' ? 'Ocioso — pronto para uso' : statusKey)),
      // O progresso só pode vir da telemetria do totem. Não invente 45%/100% quando
      // a máquina não enviou uma leitura real.
      pct: (() => {
        const rawProgress = t.currentCycle?.progressPercent ?? t.currentCycle?.percent;
        const value = Number(rawProgress);
        return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
      })(),
      restante: '—',
      trava: t.doorLocked ? 'Travada' : 'Destravada',
      uv: t.liquidLevelPercent !== undefined ? Number(t.liquidLevelPercent) : null,
      fat: fmtBRL(t.revenueToday || 0),
      fatVal: t.revenueToday || 0,
      ciclos: t.totalCyclesToday || 0,
      raw: t
    };
  }

  /* ============================================================
     Renderizadores de Páginas
     ============================================================ */
  renderAll() {
    this.renderEstacoes();
    this.renderLocais();
    this.renderManutencao();
    this.renderDashboard();
    this.renderCoupons();
    if (this.currentUser?.role === 'CRPADMIN') {
      this.renderCadastros();
    }
    if (this.canManageEmployees()) {
      this.renderFuncionarios();
    }
    this.populateSelectors();
  }

  populateSelectors() {
    const users = this.state.users || [];

    // Declarado antes do primeiro uso. A versão anterior chamava a função enquanto ela
    // ainda estava na temporal dead zone, interrompendo o preenchimento dos seletores e
    // deixando a troca de dono sem opções.
    const setOptions = (el, html) => {
      if (!el || el.innerHTML === html) return;

      const selecionado = el.value;
      el.innerHTML = html;
      if (selecionado && Array.from(el.options).some(o => o.value === selecionado)) {
        el.value = selecionado;
      }
    };

    let ownerOptions = '';
    if (users.length > 0) {
      ownerOptions = users.map(u => {
        const label = u.role === 'CRPADMIN'
          ? `${u.responsible_name || u.username} (Super Admin)`
          : `${u.responsible_name || u.username}${u.company_name ? ` — ${u.company_name}` : ''}`;
        return `<option value="${u.id}">${label}</option>`;
      }).join('');
    } else {
      ownerOptions = '<option value="" disabled>Nenhum dono disponível</option>';
    }

    const totemOptions = (this.stations.length > 0 ? this.stations : [])
      .map(s => `<option value="${s.devno}">${s.nome} (${s.devno}) — ${s.local}</option>`).join('');

    const depotOptions = (this.locais.length > 0 ? this.locais : [])
      .map(l => `<option value="${l.depotno}">${l.name} (${l.depotno})</option>`).join('');

    const selQuickTotem = document.getElementById('quick-transfer-totem');
    const selQuickOwner = document.getElementById('quick-transfer-owner');
    const selModalOwner = document.getElementById('modal-select-new-owner');
    const selMoveTotem = document.getElementById('move-select-totem');
    const selMoveLoc = document.getElementById('move-new-location');
    const selDashOwner = document.getElementById('dash-owner-filter');

    if (selDashOwner) {
      const opts = ['<option value="all">Todos os donos</option>'];
      if (users.length > 0) {
        users.forEach(u => {
          const name = u.responsible_name || u.company_name || u.username;
          opts.push(`<option value="${u.id}">${name}</option>`);
        });
      } else {
        const distinctOwners = [...new Set(this.stations.map(s => s.dono).filter(Boolean))];
        distinctOwners.forEach(ownerName => {
          opts.push(`<option value="${ownerName}">${ownerName}</option>`);
        });
      }
      setOptions(selDashOwner, opts.join(''));
    }

    const selDashLocation = document.getElementById('dash-location-filter');
    if (selDashLocation) {
      const locList = this.locais || [];
      const opts = ['<option value="all">Todos os locais</option>'];
      locList.forEach(l => opts.push(`<option value="${l.depotno}">${l.name || l.depotno}</option>`));
      setOptions(selDashLocation, opts.join(''));
      if (this.selectedLocation !== 'all' && !locList.some(l => l.depotno === this.selectedLocation)) {
        this.selectedLocation = 'all';
        selDashLocation.value = 'all';
      }
    }

    const selDashMachine = document.getElementById('dash-machine-filter');
    if (selDashMachine) {
      const opts = ['<option value="all">Todas as máquinas</option>'];
      let stList = this.stations || [];
      if (this.selectedOwner && this.selectedOwner !== 'all') {
        stList = stList.filter(s => s.raw?.owner_id === this.selectedOwner || s.dono === this.selectedOwner || s.raw?.owner === this.selectedOwner);
      }
      if (this.selectedLocation && this.selectedLocation !== 'all') {
        stList = stList.filter(s => s.raw?.depotno === this.selectedLocation);
      }
      stList.forEach(s => {
        const label = s.nome ? `${s.nome} (${s.devno})` : s.devno;
        opts.push(`<option value="${s.devno}">${label}</option>`);
      });
      setOptions(selDashMachine, opts.join(''));
      if (this.selectedMachine && this.selectedMachine !== 'all' && !stList.some(s => s.devno === this.selectedMachine)) {
        this.selectedMachine = 'all';
        selDashMachine.value = 'all';
      }
    }

    const semTotens = '<option value="">Nenhuma máquina cadastrada</option>';

    setOptions(selQuickTotem, totemOptions || semTotens);
    setOptions(selQuickOwner, ownerOptions);
    setOptions(selModalOwner, ownerOptions);
    setOptions(selMoveTotem, totemOptions || semTotens);
    if (depotOptions) setOptions(selMoveLoc, depotOptions);

    // Profile counters
    const pmActive = document.getElementById('pm-active-totems');
    const pmTotal = document.getElementById('pm-total-totems');
    const pmLocais = document.getElementById('pm-locais-count');
    const pmAlerts = document.getElementById('pm-alerts-count');

    const onlineCount = this.stations.filter(s => s.status === 'IDLE' || s.status === 'CLEANING').length;
    if (pmActive) pmActive.textContent = onlineCount;
    if (pmTotal) pmTotal.textContent = this.stations.length;
    if (pmLocais) pmLocais.textContent = this.locais.length;
    if (pmAlerts) pmAlerts.textContent = this.oms.length;
  }

  // --- 1. ESTAÇÕES ---
  renderEstacoes() {
    const q = this.searchTerm;
    const list = this.getFilteredStations().filter(s => {
      if (!q) return true;
      return s.nome.toLowerCase().includes(q) ||
             s.code.toLowerCase().includes(q) ||
             s.local.toLowerCase().includes(q) ||
             s.dono.toLowerCase().includes(q);
    });

    // Garante o cálculo estritamente das transações do dia atual (00:00 às 23:59 em horário local)
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    const todayTxs = (this.transactions || []).filter(t => {
      if (t.status && t.status !== 'APPROVED') return false;
      if (!t.timestamp) return false;
      const d = new Date(t.timestamp);
      return d >= startOfDay && d < endOfDay;
    });

    const todayRevByDevno = {};
    const todayCyclesByDevno = {};

    todayTxs.forEach(t => {
      const devno = t.devno;
      if (!devno) return;
      const amt = Number(t.paymentMethod === 'Cupom / Gratuidade' ? 0 : (t.amount || 0));
      todayRevByDevno[devno] = (todayRevByDevno[devno] || 0) + amt;
      todayCyclesByDevno[devno] = (todayCyclesByDevno[devno] || 0) + 1;
    });

    list.forEach(s => {
      // Prioriza transações locais do frontend ou valor retornado pelo backend para HOJE
      const hasTodayTx = todayRevByDevno[s.devno] !== undefined || todayCyclesByDevno[s.devno] !== undefined;
      s.fatValToday = hasTodayTx ? (todayRevByDevno[s.devno] || 0) : (s.fatVal || 0);
      s.ciclosToday = hasTodayTx ? (todayCyclesByDevno[s.devno] || 0) : (s.ciclos || 0);
      s.fatToday = fmtBRL(s.fatValToday);
    });

    const totalRevenueToday = list.reduce((acc, s) => acc + (s.fatValToday || 0), 0);
    const totalCyclesToday = list.reduce((acc, s) => acc + (s.ciclosToday || 0), 0);
    const activeCount = list.filter(s => s.status === 'IDLE' || s.status === 'CLEANING').length;
    const cleaningCount = list.filter(s => s.status === 'CLEANING').length;
    const alertsCount = list.filter(s => s.status === 'ERROR' || s.status === 'MAINTENANCE').length;
    const failuresCount = list.filter(s => s.status === 'ERROR').length;
    const maintCount = list.filter(s => s.status === 'MAINTENANCE').length;

    const elRev = document.getElementById('kpi-revenue');
    const elCycles = document.getElementById('kpi-cycles');
    const elActive = document.getElementById('kpi-totems');
    const elCleaning = document.getElementById('kpi-cleaning-count');
    const elAlerts = document.getElementById('kpi-alerts');
    const elAlertsSub = document.getElementById('kpi-alerts-sub');

    if (elRev) elRev.textContent = fmtBRL(totalRevenueToday);
    if (elCycles) elCycles.textContent = totalCyclesToday;
    if (elActive) elActive.innerHTML = `${activeCount}<span style="color:var(--text-muted)">/${list.length}</span> <span style="font-size:13px; color:var(--text-muted); font-family:var(--font-body); font-weight:500;">online</span>`;
    if (elCleaning) elCleaning.textContent = cleaningCount;
    if (elAlerts) elAlerts.textContent = alertsCount;
    if (elAlertsSub) {
      elAlertsSub.textContent = alertsCount === 0 ? 'Nenhum alerta ativo' : `${failuresCount} em falha · ${maintCount} em manutenção`;
      elAlertsSub.style.color = alertsCount === 0 ? '' : 'var(--red)';
    }

    // Render Grouped Stations by Location
    const container = document.getElementById('estacoes-grouped-container');
    if (!container) return;

    if (list.length === 0) {
      container.innerHTML = `
        <div style="background:rgba(var(--ink-rgb),0.03); border:1px dashed rgba(var(--ink-rgb),0.15); border-radius:16px; padding:40px; text-align:center; color:var(--text-muted);">
          <div style="font-size:32px; margin-bottom:10px;">${ICONS.shield}</div>
          <div style="font-size:16px; font-weight:700; color:var(--text); margin-bottom:6px;">Aguardando conexão de totens na rede</div>
          <div style="font-size:13px; max-width:560px; margin:0 auto; line-height:1.5;">Assim que uma estação de higienização se conectar ao servidor e enviar o primeiro heartbeat, ela aparecerá automaticamente aqui sob o perfil ADMIN e poderá ser repassada para outro dono.</div>
        </div>
      `;
      return;
    }

    const grupos = {};
    list.forEach(s => {
      const locKey = s.local || 'Ponto a Cadastrar';
      if (!grupos[locKey]) {
        grupos[locKey] = { nome: locKey, stations: [], soma: 0 };
      }
      grupos[locKey].stations.push(s);
      grupos[locKey].soma += s.fatValToday;
    });

    container.innerHTML = Object.values(grupos).map(g => `
      <div class="station-group">
        <div class="station-group-head">
          <h2>${g.nome}</h2>
          <div class="rule"></div>
          <span class="rev">${fmtBRL(g.soma)}</span>
        </div>
        <div class="totem-grid">
          ${g.stations.map(s => {
            const m = this.meta[s.status] || this.meta.IDLE;
            const isRun = s.status === 'CLEANING';
            const isIdle = s.status === 'IDLE';
            const pct = isRun && Number.isFinite(s.pct) ? s.pct : 0;
            const hasProgress = isRun && Number.isFinite(s.pct);

            return `
              <div class="totem-card status-${s.status.toLowerCase()}" onclick="window.app.openStationDetails('${s.id}')">
                <div class="totem-card-top">
                  <span class="name">${s.nome}</span>
                  <span class="status-pill ${isRun ? 'is-cleaning' : ''}" style="--pill-bg:${m.chip}; --pill-fg:${m.color};">
                    <i></i>${m.label}
                  </span>
                </div>
                <div class="totem-card-loc">${s.ponto} · dono ${s.dono}</div>
                <div class="cycle-box ${isRun ? 'is-active' : ''}">
                  <div class="cycle-box-top">
                    <span class="gear">${ICONS.gear}</span>
                    <div class="cycle-box-info">
                      <div class="title">${s.etapa}</div>
                      <div class="sub">${isRun ? `Plano ${s.plano} · em andamento` : (isIdle ? `Plano padrão · pronto` : 'Aguardando')}</div>
                    </div>
                    <span class="cycle-box-pct" style="color:${m.color};">${isRun ? (hasProgress ? `${pct}%` : '—') : (isIdle ? 'Pronto' : '—')}</span>
                  </div>
                  <div class="cycle-bar-bg">
                    <div class="cycle-bar-fill ${isRun ? 'animated' : 'solid'}" style="width:${pct}%; --fill-color:${m.color};"></div>
                  </div>
                </div>
                <div class="totem-card-foot">
                  <span class="rev">${s.fatToday}</span>
                  <span>${s.ciclosToday} ciclo${s.ciclosToday === 1 ? '' : 's'}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `).join('');
  }

  // Abre Modal de Detalhes da Estação
  openStationDetails(stationId) {
    const s = this.stations.find(st => st.id === stationId || st.devno === stationId);
    if (!s) return;
    this.selectedStationId = s.devno || s.id;

    // Reseta a guarda de carga única do Histórico: toda abertura de modal é uma "sessão"
    // nova, mesmo reabrindo a mesma máquina — e toda abertura começa na Visão geral.
    this.stationHistoryLoadedFor = null;
    this.switchStationTab('overview');

    this.renderStationTelemetry(s);
    this.fillStationForms(s);
    this.applyPermissionUI();
    this.openModal('detail-modal');
  }

  /**
   * Atualização vinda de push em tempo real (heartbeat do totem, progresso de ciclo).
   *
   * Aqui o painel chamava openStationDetails(), que reescrevia TODOS os campos do
   * formulário e ainda reabria o modal de detalhes. Quem estava trocando o dono via o
   * valor voltar sozinho em segundos, e quem tinha entrado em outro modal era jogado
   * de volta para a tela de detalhes. Uma atualização de fundo só pode repintar
   * telemetria, e só quando o modal já estiver aberto naquela mesma máquina.
   *
   * Nunca tocar na aba Histórico daqui: ela é uma foto (arquivo Postgres), carregada uma
   * única vez por abertura do modal — ver stationHistoryLoadedFor, resetado só em
   * openStationDetails(). Um heartbeat chegando não deve reconsultar nem apagar o que já
   * foi carregado ali, por mais vezes que este método rode enquanto o modal está aberto.
   */
  refreshStationDetailsLive(devno) {
    const modal = document.getElementById('detail-modal');
    if (!modal || !modal.classList.contains('open')) return;
    if (this.selectedStationId !== devno) return;

    const s = this.stations.find(st => st.id === devno || st.devno === devno);
    if (!s) return;

    this.renderStationTelemetry(s);
  }

  /** Somente leitura: status, ciclo, sensores e faturamento. Seguro repintar a qualquer momento. */
  renderStationTelemetry(s) {

    const m = this.meta[s.status] || this.meta.IDLE;
    const isRun = s.status === 'CLEANING';

    document.getElementById('modal-totem-name').textContent = s.nome;
    document.getElementById('modal-totem-location').textContent = s.endereco;
    document.getElementById('modal-owner-val').textContent = s.dono;
    document.getElementById('modal-ponto-val').textContent = s.ponto;
    document.getElementById('modal-cycle-stage').textContent = s.etapa;
    document.getElementById('modal-cycle-sub').textContent = isRun ? `Plano ${s.plano} · em andamento` : 'Ocioso — pronto para higienizar';
    const hasProgress = isRun && Number.isFinite(s.pct);
    document.getElementById('modal-cycle-pct').textContent = isRun ? (hasProgress ? `${s.pct}%` : '—') : (s.status === 'IDLE' ? 'Pronto' : '—');
    document.getElementById('modal-cycle-bar').style.width = hasProgress ? `${s.pct}%` : '0%';
    document.getElementById('modal-stat-door').textContent = s.trava;
    document.getElementById('modal-stat-door').style.color = s.trava === 'Travada' ? 'var(--green)' : 'var(--orange)';
    document.getElementById('modal-stat-rev').textContent = s.fatToday || s.fat || fmtBRL(0);
    document.getElementById('modal-stat-cycles').textContent = s.ciclosToday !== undefined ? s.ciclosToday : (s.ciclos || 0);
    document.getElementById('modal-current-owner-lbl').textContent = `Dono atual: ${s.dono}`;
    this.renderAppUpdateStatus(s.raw || {});

    // Status Pill
    const pill = document.getElementById('modal-status-pill');
    pill.style.background = m.chip;
    pill.style.color = m.color;
    document.getElementById('modal-status-text').textContent = m.label;
    document.getElementById('modal-status-dot').style.background = m.color;

    // Ring - Nível de Sanitizante UV do sensor real da máquina
    const uvRing = document.getElementById('modal-uv-ring');
    const uvText = document.getElementById('modal-uv-text');
    const uvSub = document.getElementById('modal-uv-sensor-sub');

    const rawPct = Number(s.raw?.liquidLevelPercent);
    const hasLiquidPct = s.raw?.liquidLevelPercent !== undefined && Number.isFinite(rawPct);
    const hasLiquidState = s.raw?.isLiquidLevelOk !== undefined;
    const liquidPct = hasLiquidPct ? Math.max(0, Math.min(100, rawPct)) : null;
    const isLiquidOk = hasLiquidState ? Boolean(s.raw.isLiquidLevelOk) : (hasLiquidPct ? liquidPct > 10 : null);
    const liquidColor = isLiquidOk === null ? 'var(--text-dim)' : (isLiquidOk ? 'var(--green)' : 'var(--red)');

    if (uvText) {
      uvText.textContent = hasLiquidPct ? `${Math.round(liquidPct)}%` : (isLiquidOk === null ? '—' : (isLiquidOk ? 'OK' : 'BAIXO'));
      uvText.style.color = liquidColor;
    }
    if (uvSub) {
      uvSub.textContent = isLiquidOk === null
        ? 'Sem leitura do sensor'
        : (isLiquidOk ? '✓ Sensor: nível normal' : 'Sensor: nível baixo — reabastecer');
      uvSub.style.color = isLiquidOk === null ? 'var(--text-muted)' : (isLiquidOk ? 'var(--blue)' : 'var(--red)');
    }
    if (uvRing) {
      const fillDegrees = hasLiquidPct ? liquidPct * 3.6 : (isLiquidOk === null ? 0 : 360);
      uvRing.style.background = `conic-gradient(${liquidColor} ${fillDegrees}deg, rgba(var(--ink-rgb),.09) 0deg)`;
    }

    const stockUpdated = document.getElementById('modal-stock-updated-at');
    if (stockUpdated) {
      const lastHeartbeat = s.raw?.lastHeartbeat ? new Date(s.raw.lastHeartbeat) : null;
      stockUpdated.textContent = lastHeartbeat && !Number.isNaN(lastHeartbeat.getTime())
        ? `Última leitura: ${lastHeartbeat.toLocaleString('pt-BR')} · ${s.status !== 'OFFLINE' ? 'tempo real ativo' : 'máquina offline'}`
        : 'Aguardando telemetria da máquina';
    }

  }

  async refreshStationStock() {
    const btn = document.getElementById('btn-refresh-stock');
    const updated = document.getElementById('modal-stock-updated-at');
    if (!this.selectedStationId || btn?.disabled) return;

    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-loading');
    }
    if (updated) updated.textContent = 'Consultando a última telemetria...';

    await this.fetchBackendData();
    const station = this.stations.find(s => s.id === this.selectedStationId || s.devno === this.selectedStationId);
    if (station) {
      this.renderStationTelemetry(station);
      this.showToast(station.status === 'OFFLINE'
        ? 'Máquina offline. Exibindo a última leitura de estoque recebida.'
        : 'Estoque atualizado com a leitura em tempo real da máquina.', station.status === 'OFFLINE' ? 'warn' : 'ok');
    } else {
      this.showToast('Não foi possível localizar a máquina para atualizar o estoque.', 'err');
    }

    if (btn) {
      btn.disabled = false;
      btn.classList.remove('is-loading');
    }
  }

  /** Alterna entre as abas Visão geral / Histórico do modal de detalhes da máquina. */
  switchStationTab(tab) {
    document.querySelectorAll('#detail-modal .modal-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.stationTab === tab);
    });
    document.querySelectorAll('#detail-modal .modal-pane').forEach(pane => {
      pane.classList.toggle('active', pane.id === `station-pane-${tab}`);
    });
    if (tab === 'history') this.loadStationHistory(this.selectedStationId);
  }

  /** Monta o aviso de topo do histórico consolidado: arquivo validado + vendas ao vivo. */
  renderStationHistoryNotice(data) {
    const fmtData = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
    const ld = data.liveDelta || { txCount: 0, totalCents: 0 };
    const ldLine = ld.txCount > 0
      ? `<br>${ld.txCount} venda${ld.txCount > 1 ? 's' : ''} recente${ld.txCount > 1 ? 's' : ''} (${fmtBRL(ld.totalCents / 100)}) incorporada${ld.txCount > 1 ? 's' : ''} em tempo real abaixo.`
      : `<br>Nenhuma venda posterior à última importação.`;

    if (data.reason === 'NOT_CONFIGURED') {
      return `<div class="history-notice neutral">
        <span class="title">${ICONS.clipboard} Histórico em tempo real</span>
        Exibindo as vendas confirmadas disponíveis neste ambiente.
      </div>`;
    }

    if (!data.machineInSnapshot) {
      return `<div class="history-notice neutral">
        <span class="title">${ICONS.clipboard} Histórico consolidado</span>
        Máquina cadastrada depois da importação de ${fmtData(data.snapshot?.importedAt)}.${ldLine}
      </div>`;
    }

    if (data.summary.txCount === 0) {
      return `<div class="history-notice neutral">
        <span class="title">${ICONS.clipboard} Histórico consolidado</span>
        Nenhuma venda anterior à importação de ${fmtData(data.snapshot.importedAt)}.${ldLine}
      </div>`;
    }

    return `<div class="history-notice ${ld.txCount > 0 ? 'neutral' : 'green'}">
      <span class="title">${ICONS.clipboard} Histórico consolidado e atualizado</span>
      Base validada de ${fmtData(data.snapshot.firstSaleAt)} até ${fmtData(data.snapshot.lastSaleAt)}.${ldLine}
    </div>`;
  }

  /** Aviso de erro (não migrado / indisponível / RBAC / rede) com botão de repetir. */
  renderStationHistoryErrorNotice(cor, mensagem) {
    return `<div class="history-notice ${cor}">
      <span class="title">${ICONS.warn} ${mensagem}</span>
      <button class="btn-retry" onclick="window.app.retryStationHistory()">Tentar novamente</button>
    </div>`;
  }

  /** Linhas da tabela de vendas consolidadas. */
  renderStationHistoryRows(transactions) {
    if (!transactions.length) {
      return `<tr><td colspan="4" style="text-align:center; padding:28px; color:var(--text-muted); font-size:13px;">Nenhuma venda registrada para esta máquina.</td></tr>`;
    }
    return transactions.map(t => `
      <tr>
        <td class="mono muted">${new Date(t.occurredAt).toLocaleString('pt-BR')}</td>
        <td>${t.modeLabel || t.mode}</td>
        <td class="muted">${t.paymentMethod}</td>
        <td class="mono" style="text-align:right; color:var(--green);">${fmtBRL(t.amountCents / 100)}</td>
      </tr>
    `).join('');
  }

  renderStationCycleChart(dailyCycles = [], recentTransactions = []) {
    const canvas = document.getElementById('station-cycle-chart-canvas');
    const totalEl = document.getElementById('station-cycle-chart-total');
    const periodEl = document.getElementById('station-cycle-chart-period');
    if (!canvas) return;

    const counts = new Map();
    dailyCycles.forEach(item => {
      if (item?.date) counts.set(String(item.date).slice(0, 10), Number(item.count || 0));
    });
    recentTransactions.forEach(tx => {
      const date = tx?.occurredAt ? String(tx.occurredAt).slice(0, 10) : '';
      if (date) counts.set(date, (counts.get(date) || 0) + 1);
    });

    const populatedDates = [...counts.keys()].sort();
    if (!populatedDates.length) {
      canvas.innerHTML = '<div class="cycle-chart-empty">Nenhum ciclo concluído registrado para esta máquina.</div>';
      if (totalEl) totalEl.textContent = '0 ciclos';
      if (periodEl) periodEl.textContent = 'Ciclos concluídos por dia';
      return;
    }

    const [year, month, day] = populatedDates[populatedDates.length - 1].split('-').map(Number);
    const endDate = new Date(Date.UTC(year, month - 1, day));
    const points = [];
    for (let offset = 13; offset >= 0; offset--) {
      const date = new Date(endDate.getTime() - offset * 86400000);
      const key = date.toISOString().slice(0, 10);
      points.push({ key, label: `${key.slice(8, 10)}/${key.slice(5, 7)}`, value: counts.get(key) || 0 });
    }

    const width = 720;
    const height = 190;
    const pad = { left: 36, right: 14, top: 12, bottom: 32 };
    const chartWidth = width - pad.left - pad.right;
    const chartHeight = height - pad.top - pad.bottom;
    const maxValue = Math.max(1, ...points.map(p => p.value));
    const ceiling = Math.max(3, Math.ceil(maxValue / 3) * 3);
    const xy = points.map((point, index) => ({
      ...point,
      x: pad.left + (index * chartWidth / (points.length - 1)),
      y: pad.top + chartHeight - (point.value / ceiling * chartHeight)
    }));
    const linePath = xy.map((p, index) => `${index ? 'L' : 'M'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${xy[xy.length - 1].x.toFixed(1)} ${(pad.top + chartHeight).toFixed(1)} L ${xy[0].x.toFixed(1)} ${(pad.top + chartHeight).toFixed(1)} Z`;
    const ticks = [0, 1, 2, 3].map(step => {
      const value = Math.round(ceiling * step / 3);
      const y = pad.top + chartHeight - (step * chartHeight / 3);
      return `<line class="cycle-chart-grid" x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}"/><text class="cycle-chart-axis-label" x="0" y="${y + 3}">${value}</text>`;
    }).join('');
    const labels = xy.map(p => `<text class="cycle-chart-axis-label" x="${p.x}" y="${height - 8}" text-anchor="middle">${p.label}</text>`).join('');
    const dots = xy.map(p => `<circle class="cycle-chart-point" cx="${p.x}" cy="${p.y}" r="3.2"><title>${p.label}: ${p.value} ciclo${p.value === 1 ? '' : 's'}</title></circle>`).join('');
    const total = points.reduce((sum, point) => sum + point.value, 0);

    canvas.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Histórico diário de ciclos">
      <defs><linearGradient id="cycleChartGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-opacity=".34" style="stop-color:var(--green)"/><stop offset="1" stop-opacity=".02" style="stop-color:var(--green)"/></linearGradient></defs>
      ${ticks}<path class="cycle-chart-area" d="${areaPath}"/><path class="cycle-chart-line" d="${linePath}"/>${dots}${labels}
    </svg>`;
    if (totalEl) totalEl.textContent = `${total} ciclo${total === 1 ? '' : 's'} no período`;
    if (periodEl) periodEl.textContent = `${points[0].label} a ${points[points.length - 1].label} · ciclos concluídos por dia`;
  }

  /**
   * Carrega o histórico de vendas (arquivo Postgres) desta máquina. Carregado uma vez por
   * abertura do modal — stationHistoryLoadedFor é resetado em openStationDetails() e em
   * qualquer falha (para o botão "Tentar novamente" funcionar), nunca por
   * refreshStationDetailsLive() (heartbeats não devem reconsultar o arquivo).
   */
  async loadStationHistory(devno) {
    if (!devno || this.stationHistoryLoadedFor === devno) return;
    this.stationHistoryLoadedFor = devno;

    const notice = document.getElementById('station-history-notice');
    const summary = document.getElementById('station-history-summary');
    const tbody = document.getElementById('station-history-tbody');
    const moreBtn = document.getElementById('station-history-more');
    const couponsBlock = document.getElementById('station-history-coupons-block');

    // Pré-renderização INSTANTÂNEA (0ms latência) com dados locais disponíveis na memória
    const localTxs = (this.transactions || [])
      .filter(t => (t.devno === devno || t.totemId === devno) && !(t.status && t.status !== 'APPROVED'))
      .map(t => ({
        publicId: t.publicId || t.id || null,
        orderId: t.orderId || null,
        occurredAt: t.timestamp,
        modeLabel: t.mode,
        mode: t.mode,
        paymentMethod: t.paymentMethod,
        amountCents: Math.round(Number(t.amount || 0) * 100)
      }));

    if (localTxs.length > 0) {
      const localTotalCents = localTxs.reduce((acc, t) => acc + t.amountCents, 0);
      const localAvgCents = Math.round(localTotalCents / localTxs.length);
      const activeDaysSet = new Set(localTxs.map(t => t.occurredAt ? t.occurredAt.slice(0, 10) : ''));
      activeDaysSet.delete('');

      if (summary) {
        summary.innerHTML = `
          <div class="cpf-summary-box">
            <div class="lbl">Vendas registradas</div>
            <div class="val accent">${localTxs.length}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Faturamento total</div>
            <div class="val">${fmtBRL(localTotalCents / 100)}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Ticket médio</div>
            <div class="val">${fmtBRL(localAvgCents / 100)}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Dias com venda</div>
            <div class="val">${activeDaysSet.size}</div>
          </div>
        `;
      }
      if (tbody) tbody.innerHTML = this.renderStationHistoryRows(localTxs);
      if (notice) notice.innerHTML = `<div class="history-notice green"><span class="title">Histórico em tempo real</span>Exibindo vendas gravadas para esta máquina.</div>`;
      this.renderStationCycleChart([], localTxs);
    } else {
      if (notice) notice.innerHTML = `<div class="history-notice neutral">Carregando histórico...</div>`;
      if (summary) summary.innerHTML = '';
      if (tbody) tbody.innerHTML = '';
      this.renderStationCycleChart();
    }

    if (moreBtn) moreBtn.style.display = 'none';
    if (couponsBlock) couponsBlock.style.display = 'none';

    try {
      const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}/history?limit=50&offset=0`, {
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());

      if (!res.success) {
        this.stationHistoryLoadedFor = null;
        if (notice) notice.innerHTML = this.renderStationHistoryErrorNotice('red', res.message || 'Não foi possível carregar o histórico.');
        return;
      }

      const data = res.data;
      const importedAtMs = data.snapshot?.importedAt ? new Date(data.snapshot.importedAt).getTime() : 0;
      const recentTxs = localTxs.filter(t => t.occurredAt && new Date(t.occurredAt).getTime() > importedAtMs);
      const archivedTxs = data.transactions || [];
      const txKey = t => String(t.publicId || t.orderId || `${t.occurredAt}|${t.amountCents}|${t.mode || ''}`);
      const seen = new Set();
      const combinedTxs = [...recentTxs, ...archivedTxs]
        .filter(t => {
          const key = txKey(t);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));

      const recentCents = recentTxs.reduce((acc, t) => acc + Number(t.amountCents || 0), 0);
      const archivedSummary = data.summary || { txCount: 0, totalCents: 0, activeDays: 0 };
      const consolidatedSummary = {
        txCount: Number(archivedSummary.txCount || 0) + recentTxs.length,
        totalCents: Number(archivedSummary.totalCents || 0) + recentCents,
        activeDays: new Set([
          ...(archivedSummary.activeDates || []),
          ...recentTxs.map(t => String(t.occurredAt).slice(0, 10))
        ]).size
      };
      consolidatedSummary.avgTicketCents = consolidatedSummary.txCount
        ? Math.round(consolidatedSummary.totalCents / consolidatedSummary.txCount)
        : 0;

      data.archivedTransactions = archivedTxs;
      data.transactions = combinedTxs;
      data.consolidatedSummary = consolidatedSummary;
      this.stationHistoryData = data;
      this.stationHistoryDevno = devno;
      this.renderStationCycleChart(data.dailyCycles || [], recentTxs);

      if (notice) notice.innerHTML = this.renderStationHistoryNotice(data);

      if (data.available && data.summary) {
        if (summary) {
          summary.innerHTML = `
            <div class="cpf-summary-box">
              <div class="lbl">Vendas confirmadas</div>
              <div class="val accent">${consolidatedSummary.txCount}</div>
            </div>
            <div class="cpf-summary-box">
              <div class="lbl">Faturamento total</div>
              <div class="val">${fmtBRL(consolidatedSummary.totalCents / 100)}</div>
            </div>
            <div class="cpf-summary-box">
              <div class="lbl">Ticket médio</div>
              <div class="val">${fmtBRL(consolidatedSummary.avgTicketCents / 100)}</div>
            </div>
            <div class="cpf-summary-box">
              <div class="lbl">Dias com venda</div>
              <div class="val">${consolidatedSummary.activeDays}</div>
            </div>
          `;
        }
      }

      if (tbody) tbody.innerHTML = this.renderStationHistoryRows(combinedTxs);

      if (moreBtn) {
        if (data.available && data.page && data.page.total > archivedTxs.length) {
          moreBtn.style.display = 'inline-flex';
          moreBtn.onclick = () => this.loadStationHistoryMore();
        } else {
          moreBtn.style.display = 'none';
        }
      }

      const couponsTbody = document.getElementById('station-history-coupons-tbody');
      if (couponsBlock && couponsTbody && data.coupons && data.coupons.count > 0) {
        couponsBlock.style.display = 'block';
        couponsTbody.innerHTML = data.coupons.rows.map(r => `
          <tr>
            <td><span class="cpf-pill">${ICONS.ticket} ${r.couponCode}</span></td>
            <td class="mono muted">${r.cpfFormatted || '—'}</td>
            <td class="mono muted">${new Date(r.redeemedAt).toLocaleString('pt-BR')}</td>
            <td class="mono accent" style="text-align:right;">${r.discountPercent}%</td>
          </tr>
        `).join('');
      }
    } catch (err) {
      this.stationHistoryLoadedFor = null;
      if (notice) notice.innerHTML = this.renderStationHistoryErrorNotice('red', 'Erro de rede ao carregar o histórico desta máquina.');
    }
  }

  /** Busca a próxima página de vendas e acrescenta ao final da tabela (não re-renderiza o resumo). */
  async loadStationHistoryMore() {
    const devno = this.stationHistoryDevno;
    const data = this.stationHistoryData;
    if (!devno || !data || !data.available) return;

    const tbody = document.getElementById('station-history-tbody');
    const moreBtn = document.getElementById('station-history-more');
    const offset = (data.archivedTransactions || data.transactions || []).length;

    try {
      const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}/history?limit=50&offset=${offset}`, {
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());
      if (!res.success || !res.data.available) return;

      const novas = res.data.transactions || [];
      data.archivedTransactions = [...(data.archivedTransactions || []), ...novas];
      data.transactions = [...(data.transactions || []), ...novas];
      if (tbody) tbody.insertAdjacentHTML('beforeend', this.renderStationHistoryRows(novas));

      if (moreBtn) {
        moreBtn.style.display = data.page.total > data.archivedTransactions.length ? 'inline-flex' : 'none';
      }
    } catch (err) {
      this.showToast('Falha ao carregar mais vendas.', 'err');
    }
  }

  /** Botão "Tentar novamente" dos avisos de erro da aba Histórico. */
  retryStationHistory() {
    this.stationHistoryLoadedFor = null;
    this.loadStationHistory(this.selectedStationId);
  }

  /** Campos editáveis do modal. Só no abrir explícito — nunca por atualização de fundo. */
  fillStationForms(s) {
    const selModalOwner = document.getElementById('modal-select-new-owner');
    if (selModalOwner && s.raw?.owner_id) {
      selModalOwner.value = s.raw.owner_id;
    }

    // Admin Ownership Card: visível apenas para CRPADMIN
    const modalAdminOwnerCard = document.getElementById('modal-admin-owner-card');
    if (modalAdminOwnerCard) {
      modalAdminOwnerCard.style.display = (this.currentUser?.role === 'CRPADMIN') ? 'block' : 'none';
    }

    // Botão "Parametrizar Cielo": visível apenas para CRPADMIN
    const btnOpenCieloConfig = document.getElementById('btn-open-cielo-config');
    if (btnOpenCieloConfig) {
      btnOpenCieloConfig.style.display = (this.currentUser?.role === 'CRPADMIN') ? 'inline-flex' : 'none';
    }

    // Carrega campos do form config
    const rawCfg = s.raw?.config || {};
    const modes = rawCfg.modes || {};
    const basica = modes.basica || {};
    const inter = modes.intermediaria || {};
    const avanc = modes.avancada || {};
    const pm = rawCfg.paymentMethods || {};

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };

    // Básica
    setChk('conf-basic-enabled', basica.isEnabled !== false);
    setVal('conf-basic-price', rawCfg.basicPrice ? Number(rawCfg.basicPrice).toFixed(2) : (basica.priceInCents ? (basica.priceInCents / 100).toFixed(2) : '14.00'));
    setVal('conf-basic-uv', basica.uvSeconds ?? 60);
    setVal('conf-basic-mist', basica.mistSpraySeconds ?? 15);
    setVal('conf-basic-sat', basica.mistSaturationSeconds ?? 45);
    setVal('conf-basic-dry', basica.thermalDryingSeconds ?? 120);
    setVal('conf-basic-ozone', basica.ozoneExhaustSeconds ?? 115);
    setVal('conf-basic-frag', basica.fragranceSeconds ?? 5);
    setChk('conf-basic-frag-dry', basica.fragranceDuringDrying === true);

    // Intermediária
    setChk('conf-inter-enabled', inter.isEnabled !== false);
    setVal('conf-inter-price', rawCfg.intermediatePrice ? Number(rawCfg.intermediatePrice).toFixed(2) : (inter.priceInCents ? (inter.priceInCents / 100).toFixed(2) : '17.00'));
    setVal('conf-inter-uv', inter.uvSeconds ?? 75);
    setVal('conf-inter-mist', inter.mistSpraySeconds ?? 20);
    setVal('conf-inter-sat', inter.mistSaturationSeconds ?? 45);
    setVal('conf-inter-dry', inter.thermalDryingSeconds ?? 150);
    setVal('conf-inter-ozone', inter.ozoneExhaustSeconds ?? 125);
    setVal('conf-inter-frag', inter.fragranceSeconds ?? 5);
    setChk('conf-inter-frag-dry', inter.fragranceDuringDrying === true);

    // Avançada
    setChk('conf-adv-enabled', avanc.isEnabled !== false);
    setVal('conf-adv-price', rawCfg.advancedPrice ? Number(rawCfg.advancedPrice).toFixed(2) : (avanc.priceInCents ? (avanc.priceInCents / 100).toFixed(2) : '20.00'));
    setVal('conf-adv-uv', avanc.uvSeconds ?? 90);
    setVal('conf-adv-mist', avanc.mistSpraySeconds ?? 25);
    setVal('conf-adv-sat', avanc.mistSaturationSeconds ?? 45);
    setVal('conf-adv-dry', avanc.thermalDryingSeconds ?? 180);
    setVal('conf-adv-ozone', avanc.ozoneExhaustSeconds ?? 135);
    setVal('conf-adv-frag', avanc.fragranceSeconds ?? 5);
    setChk('conf-adv-frag-dry', avanc.fragranceDuringDrying === true);

    // Métodos de pagamento
    setChk('conf-pay-pix', pm.isPixEnabled !== false && rawCfg.isPixEnabled !== false);
    setChk('conf-pay-credit', Boolean(pm.isCreditEnabled || rawCfg.isCreditEnabled));
    setChk('conf-pay-debit', Boolean(pm.isDebitEnabled || rawCfg.isDebitEnabled));
    setChk('conf-pay-free', pm.isCouponsEnabled !== false && rawCfg.isCouponsEnabled !== false);

    // Atualiza labels de tempo total
    const updateTimeLabels = () => {
      const bSec = (Number(document.getElementById('conf-basic-uv')?.value) || 60) + (Number(document.getElementById('conf-basic-mist')?.value) || 15) + (Number(document.getElementById('conf-basic-sat')?.value) || 45) + (Number(document.getElementById('conf-basic-dry')?.value) || 120) + (Number(document.getElementById('conf-basic-ozone')?.value) || 115) + (Number(document.getElementById('conf-basic-frag')?.value) || 5);
      const iSec = (Number(document.getElementById('conf-inter-uv')?.value) || 75) + (Number(document.getElementById('conf-inter-mist')?.value) || 20) + (Number(document.getElementById('conf-inter-sat')?.value) || 45) + (Number(document.getElementById('conf-inter-dry')?.value) || 150) + (Number(document.getElementById('conf-inter-ozone')?.value) || 125) + (Number(document.getElementById('conf-inter-frag')?.value) || 5);
      const aSec = (Number(document.getElementById('conf-adv-uv')?.value) || 90) + (Number(document.getElementById('conf-adv-mist')?.value) || 25) + (Number(document.getElementById('conf-adv-sat')?.value) || 45) + (Number(document.getElementById('conf-adv-dry')?.value) || 180) + (Number(document.getElementById('conf-adv-ozone')?.value) || 135) + (Number(document.getElementById('conf-adv-frag')?.value) || 5);

      const elBTotal = document.getElementById('lbl-basic-total'); if (elBTotal) elBTotal.textContent = bSec;
      const elBMin = document.getElementById('lbl-basic-min'); if (elBMin) elBMin.textContent = Math.round(bSec / 60);
      const elITotal = document.getElementById('lbl-inter-total'); if (elITotal) elITotal.textContent = iSec;
      const elIMin = document.getElementById('lbl-inter-min'); if (elIMin) elIMin.textContent = Math.round(iSec / 60);
      const elATotal = document.getElementById('lbl-adv-total'); if (elATotal) elATotal.textContent = aSec;
      const elAMin = document.getElementById('lbl-adv-min'); if (elAMin) elAMin.textContent = Math.round(aSec / 60);
    };
    updateTimeLabels();

    // Sincroniza estado do vídeo de higienização
    this.updateVideoUI(rawCfg.cleaningVideoUrl || s.raw?.cleaningVideoUrl || null);

  }

  openCieloConfigModal() {
    if (this.currentUser?.role !== 'CRPADMIN') return;
    const s = this.stations.find(st => st.id === this.selectedStationId || st.devno === this.selectedStationId);
    if (!s) return;

    const cielo = s.raw?.config?.cielo || {};
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };

    document.getElementById('cielo-sub-info').textContent = `${s.nome} — credenciais Pinpad, Conecta e Ecommerce`;

    setVal('cielo-pinpad-license', cielo.pinpadLicense || '');
    setVal('cielo-pinpad-company', cielo.pinpadCompany || '');
    setVal('cielo-pinpad-comm', cielo.pinpadComm || 'USB');

    setVal('cielo-conecta-env', cielo.conectaEnvironment || 'Sandbox');
    setVal('cielo-conecta-client-id', cielo.conectaClientId || '');
    setVal('cielo-conecta-client-secret', cielo.conectaClientSecret || '');
    setVal('cielo-conecta-sub-merchant', cielo.conectaSubordinatedMerchantId || '');
    setVal('cielo-conecta-terminal', cielo.conectaTerminalId || '');
    setVal('cielo-conecta-card-timeout', cielo.conectaCardTimeoutSeconds || 90);

    setVal('cielo-ecom-env', cielo.ecommerceEnvironment || 'Sandbox');
    setVal('cielo-ecom-merchant-id', cielo.ecommerceMerchantId || '');
    setVal('cielo-ecom-merchant-key', cielo.ecommerceMerchantKey || '');
    setVal('cielo-pix-expiration', cielo.pixExpirationSeconds || 180);

    const lastUpdatedEl = document.getElementById('cielo-last-updated');
    if (lastUpdatedEl) {
      lastUpdatedEl.textContent = cielo.updatedAt
        ? `Última atualização: ${new Date(cielo.updatedAt).toLocaleString('pt-BR')}`
        : 'Nenhuma credencial parametrizada ainda para esta máquina.';
    }

    this.openModal('cielo-config-modal');
  }

  // --- 2. LOCAIS ---
  renderLocais() {
    const isAdmin = this.currentUser?.role === 'CRPADMIN';
    const q = this.searchTerm;
    const list = this.locais.filter(l => {
      const devnosAqui = Array.isArray(l.devnos) ? l.devnos : (l.devno ? [l.devno] : []);
      if (devnosAqui.length > 0 && this.ownershipFilter !== 'all') {
        const algumBate = devnosAqui.some(devno => {
          const station = this.stations.find(s => s.devno === devno);
          return station && this.matchesOwnershipFilter(station.raw?.owner_id || station.dono);
        });
        if (!algumBate) return false;
      }
      if (!q) return true;
      return (l.name || '').toLowerCase().includes(q) ||
             (l.depotno || '').toLowerCase().includes(q) ||
             (l.address || '').toLowerCase().includes(q);
    });

    const countEl = document.getElementById('locais-table-count');
    if (countEl) countEl.textContent = `${list.length} registros`;

    const tbody = document.getElementById('locais-tbody');
    if (tbody) {
      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${isAdmin ? 7 : 6}" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhum local cadastrado.</td></tr>`;
      } else {
        tbody.innerHTML = list.map(l => {
          const locName = l.name || l.depotna || 'Ponto de Instalação';
          const locNameEsc = locName.replace(/'/g, "\\'");
          return `
          <tr>
            <td class="mono accent">${l.depotno || 'LC'}</td>
            <td style="font-weight:600; color:var(--text);">${locName}</td>
            <td class="muted">${l.address || '—'}</td>
            <td class="mono">${l.totemCount ? `${l.totemCount} totem(s)` : '—'}</td>
            <td class="mono green">${this.can('viewRevenue') ? fmtBRL(l.revenueToday || 0) : '—'}</td>
            <td><span class="status-chip active">Ativo</span></td>
            ${isAdmin ? `
            <td style="text-align:right; white-space:nowrap;">
              <button class="btn btn-blue" style="padding:6px 12px; font-size:11.5px;" onclick="window.app.openMoveModal('${l.devno || ''}', '${locNameEsc}', '${l.depotno}')">Alocar Máquina</button>
              <button class="btn btn-danger" style="padding:6px 12px; font-size:11.5px; margin-left:6px;" onclick="window.app.deleteDepotLocation('${l.depotno}', '${locNameEsc}')">Excluir</button>
            </td>` : ''}
          </tr>
        `;
        }).join('');
      }
    }

    // Mapa real do Brasil (Leaflet)
    this.initLocaisMap();
    this.updateLocaisMapMarkers();

    // Lista de Realocações Rápidas
    const relocList = document.getElementById('realocacoes-list');
    if (relocList) {
      const relocStations = this.getFilteredStations();
      if (relocStations.length === 0) {
        relocList.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px;">Nenhuma máquina disponível para realocação.</div>`;
      } else {
        relocList.innerHTML = relocStations.map(s => {
          const m = this.meta[s.status] || this.meta.IDLE;
          return `
            <div class="reloc-row">
              <span class="reloc-dot" style="background:${m.color};"></span>
              <div class="reloc-info">
                <div class="name">${s.nome}</div>
                <div class="loc">atualmente em ${s.local}</div>
              </div>
              <button class="btn btn-yellow-outline" style="padding:7px 13px; font-size:11.5px;" onclick="window.app.openMoveModal('${s.devno}', '${s.local}')">Mudar Local</button>
            </div>
          `;
        }).join('');
      }
    }
  }

  initLocaisMap() {
    const container = document.getElementById('locais-real-map');
    if (!container || typeof L === 'undefined') return;

    if (!this.locaisMap) {
      this.locaisMap = L.map(container, {
        center: [-14.235, -51.9253], // centro geográfico do Brasil
        zoom: 4,
        minZoom: 3,
        maxZoom: 19 // permite zoom até nível de rua
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        subdomains: 'abc',
        maxZoom: 19,
        className: 'cpx-dark-tiles'
      }).addTo(this.locaisMap);

      this.locaisMapMarkersLayer = L.layerGroup().addTo(this.locaisMap);

      this.locaisMap.on('click', (e) => {
        if (this.currentUser?.role !== 'CRPADMIN') return;
        this.pickDepotLocation(e.latlng.lat, e.latlng.lng);
      });

      this.initLocaisMapSearch();
    }

    // Garante renderização correta ao trocar de aba (container estava oculto no boot)
    setTimeout(() => { if (this.locaisMap) this.locaisMap.invalidateSize(); }, 80);
  }

  initLocaisMapSearch() {
    const input = document.getElementById('locais-map-search-input');
    const btn = document.getElementById('locais-map-search-btn');
    const resultsBox = document.getElementById('locais-map-search-results');
    if (!input || !btn || !resultsBox || input.dataset.wired) return;
    input.dataset.wired = '1';

    let debounceTimer = null;
    let lastQuery = '';

    const runSearch = async () => {
      const q = input.value.trim();
      if (!q || q === lastQuery) return;
      lastQuery = q;
      resultsBox.style.display = 'block';
      resultsBox.innerHTML = `<div class="map-search-result" style="cursor:default;">Buscando...</div>`;

      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=10&countrycodes=br&q=${encodeURIComponent(q)}`;
        const raw = await fetch(url, { headers: { 'Accept-Language': 'pt-BR' } }).then(r => r.json());

        // O OpenStreetMap às vezes não tem o número da casa mapeado nesse trecho da via —
        // quando isso acontece ele "recua" e devolve a rua inteira, repetida uma vez por CEP/
        // segmento (visualmente quase idêntica). Deduplica por rua+bairro pra não poluir a lista.
        const seen = new Set();
        const results = (Array.isArray(raw) ? raw : []).filter(r => {
          const key = `${r.address?.house_number || ''}|${r.address?.road || r.name || ''}|${r.address?.suburb || r.address?.city || ''}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 6);

        if (results.length === 0) {
          resultsBox.innerHTML = `<div class="map-search-result" style="cursor:default; color:var(--text-dim);">Nenhum resultado encontrado.</div>`;
          return;
        }

        const queryHasNumber = /\d/.test(q);
        resultsBox.innerHTML = results.map((r, i) => {
          const hasHouseNumber = Boolean(r.address?.house_number);
          const caveat = (queryHasNumber && !hasHouseNumber)
            ? `<div style="font-size:10.5px; color:var(--accent-text); margin-top:3px;">Número não localizado no mapa — ponto aproximado da via, ajuste clicando no mapa</div>`
            : '';
          return `<div class="map-search-result" data-idx="${i}"><div>${r.display_name}</div>${caveat}</div>`;
        }).join('');
        resultsBox.querySelectorAll('.map-search-result[data-idx]').forEach(el => {
          el.addEventListener('click', () => {
            const r = results[Number(el.dataset.idx)];
            const lat = Number(r.lat);
            const lng = Number(r.lon);
            this.locaisMap.setView([lat, lng], 17);
            this.pickDepotLocation(lat, lng);

            const addrInput = document.getElementById('nd-address');
            if (addrInput && !addrInput.value.trim()) addrInput.value = r.display_name;

            resultsBox.style.display = 'none';
            input.value = r.display_name;
            lastQuery = r.display_name;
          });
        });
      } catch (_) {
        resultsBox.innerHTML = `<div class="map-search-result" style="cursor:default; color:var(--red);">Erro ao buscar endereço. Tente novamente.</div>`;
      }
    };

    input.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      if (!input.value.trim()) { resultsBox.style.display = 'none'; return; }
      debounceTimer = setTimeout(runSearch, 600);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(debounceTimer); runSearch(); }
    });
    btn.addEventListener('click', (e) => { e.preventDefault(); clearTimeout(debounceTimer); runSearch(); });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#locais-map-search')) resultsBox.style.display = 'none';
    });
  }

  updateLocaisMapMarkers() {
    if (!this.locaisMap || !this.locaisMapMarkersLayer) return;
    this.locaisMapMarkersLayer.clearLayers();

    const withCoords = (this.locais || []).filter(l => {
      if (l.lat === undefined || l.lat === null || l.lng === undefined || l.lng === null) return false;
      const devnosAqui = Array.isArray(l.devnos) ? l.devnos : (l.devno ? [l.devno] : []);
      if (devnosAqui.length > 0 && this.ownershipFilter !== 'all') {
        const algumBate = devnosAqui.some(devno => {
          const station = this.stations.find(s => s.devno === devno);
          return station && this.matchesOwnershipFilter(station.raw?.owner_id || station.dono);
        });
        if (!algumBate) return false;
      }
      return true;
    });

    withCoords.forEach(l => {
      // Um local pode ter 2 ou mais máquinas alocadas — o pino resume o status de todas elas.
      const devnosAqui = Array.isArray(l.devnos) ? l.devnos : (l.devno ? [l.devno] : []);
      const stationsAqui = devnosAqui.map(devno => this.stations.find(s => s.devno === devno)).filter(Boolean);
      const hasTotem = stationsAqui.length > 0;
      const anyOnline = stationsAqui.some(s => s.status !== 'OFFLINE');
      const anyCleaning = stationsAqui.some(s => s.status === 'CLEANING');
      const currentStatus = hasTotem ? (anyCleaning ? 'CLEANING' : (anyOnline ? 'IDLE' : 'OFFLINE')) : (l.totemStatus || 'OFFLINE');
      const statusMeta = hasTotem ? (this.meta[currentStatus] || this.meta.OFFLINE) : null;
      const pinColor = statusMeta ? statusMeta.color : 'var(--accent)';
      const isCleaning = anyCleaning;
      const machinesLabel = stationsAqui.length > 1
        ? `${stationsAqui.length} máquinas (${stationsAqui.map(s => this.meta[s.status]?.label || s.status).join(', ')})`
        : (statusMeta ? statusMeta.label : '');

      const icon = L.divIcon({
        className: '',
        html: `<div class="cpx-depot-pin" style="--pin-color:${pinColor};"><span class="pin-tag">${l.name || l.depotno}</span><span class="pin-dot${isCleaning ? ' is-cleaning' : ''}"></span></div>`,
        iconSize: [0, 0],
        iconAnchor: [7, 28]
      });
      const marker = L.marker([l.lat, l.lng], { icon }).addTo(this.locaisMapMarkersLayer);
      marker.bindPopup(`
        <div class="cpx-popup-title">${l.name || l.depotno}</div>
        <div class="cpx-popup-row">${l.address || 'Endereço não informado'}</div>
        <div class="cpx-popup-row">${hasTotem ? `<span style="color:${pinColor};">${machinesLabel}</span>` : 'sem totem vinculado'}</div>
      `, { className: 'cpx-leaflet-popup' });
    });

    // Se nenhum local tem coordenadas ainda, mantém a visão geral do Brasil.
    // Caso existam pontos, enquadra todos automaticamente.
    if (withCoords.length > 0) {
      const bounds = L.latLngBounds(withCoords.map(l => [l.lat, l.lng]));
      this.locaisMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }
  }

  pickDepotLocation(lat, lng) {
    this.pendingDepotLatLng = { lat, lng };

    if (this.locaisPickMarker) {
      this.locaisMap.removeLayer(this.locaisPickMarker);
    }
    this.locaisPickMarker = L.marker([lat, lng], {
      icon: L.divIcon({ className: '', html: `<div class="cpx-pick-pin"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] })
    }).addTo(this.locaisMap);

    const text = document.getElementById('nd-latlng-text');
    if (text) text.textContent = `Ponto selecionado: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;

    this.openModal('new-depot-modal');
  }

  openMoveModal(totemDevno, currentLoc, targetDepotno) {
    document.getElementById('move-current-location').value = currentLoc || 'Ponto a Cadastrar';
    const sel = document.getElementById('move-select-totem');
    if (sel) {
      sel.innerHTML = this.stations.map(s => `<option value="${s.devno}" ${s.devno === totemDevno ? 'selected' : ''}>${s.nome} (${s.devno})</option>`).join('');
    }
    const selLoc = document.getElementById('move-new-location');
    if (selLoc) {
      if (this.locais.length === 0) {
        selLoc.innerHTML = `<option value="">Nenhum outro local cadastrado</option>`;
      } else {
        selLoc.innerHTML = this.locais.map(l => `<option value="${l.depotno}" ${l.depotno === targetDepotno ? 'selected' : ''}>${l.name} (${l.depotno})</option>`).join('');
      }
    }
    this.openModal('move-modal');
  }

  async deleteTotem(devno, name) {
    const s = this.stations.find(st => st.id === devno || st.devno === devno);
    const machineName = name || (s ? s.nome : `Totem #${devno}`);

    if (!confirm(`Deseja realmente excluir a máquina "${machineName}" (${devno})?\n\nEsta ação removerá a máquina do painel e desvinculará suas referentes configurações.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());

      if (res.success) {
        this.showToast(`Estação ${machineName} excluída com sucesso.`);
        this.closeModal('detail-modal');
        await this.fetchBackendData();
      } else {
        this.showToast(res.message || 'Erro ao excluir a máquina.', 'err');
      }
    } catch (err) {
      this.showToast('Erro de conexão ao excluir a máquina.', 'err');
    }
  }

  async deleteDepotLocation(depotno, name) {
    if (!confirm(`Deseja realmente excluir o local "${name}"? Essa ação não pode ser desfeita.`)) return;

    try {
      const res = await fetch(`/api/v1/admin/depots/${encodeURIComponent(depotno)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());

      if (res.success) {
        this.showToast(`Local "${name}" excluído.`);
        await this.fetchBackendData();
      } else {
        this.showToast(res.message || 'Erro ao excluir o local.', 'err');
      }
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
  }

  openOMModal(devno) {
    const sel = document.getElementById('om-totem-select');
    if (sel) {
      const options = this.stations.map(s => `<option value="${s.devno}" ${s.devno === devno ? 'selected' : ''}>${s.nome} (${s.devno}) — ${s.local}</option>`).join('');
      sel.innerHTML = `<option value="">Selecione uma estação...</option>${options}`;
    }
    this.openModal('om-modal');
  }

  // --- 3.5 CONTROLE DE MANUTENÇÃO ---
  renderManutencao() {
    const filter = this.manutFilter || 'open';
    const oms = this.oms || [];

    const openCount = oms.filter(o => !o.resolved).length;
    const machinesInMaint = this.stations.filter(s => s.status === 'MAINTENANCE').length;
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const resolvedRecently = oms.filter(o => o.resolved && o.resolvedAt && (Date.now() - new Date(o.resolvedAt).getTime()) <= thirtyDaysMs).length;

    const elOpen = document.getElementById('manut-kpi-open');
    const elMachines = document.getElementById('manut-kpi-machines');
    const elResolved = document.getElementById('manut-kpi-resolved');
    if (elOpen) elOpen.textContent = openCount;
    if (elMachines) elMachines.textContent = machinesInMaint;
    if (elResolved) elResolved.textContent = resolvedRecently;

    const tbody = document.getElementById('manut-tbody');
    if (!tbody) return;

    const list = oms.filter(o => {
      if (filter === 'open') return !o.resolved;
      if (filter === 'resolved') return o.resolved;
      return true;
    });

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhuma ordem de manutenção encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(o => {
      const station = this.stations.find(s => s.devno === o.devno);
      return `
        <tr>
          <td style="font-weight:600; color:var(--text);">${o.totemName || station?.nome || o.devno}</td>
          <td class="muted">${station?.local || '—'}</td>
          <td class="muted">${o.issueType || o.type || '—'}</td>
          <td><span style="padding:4px 9px; border-radius:999px; font-size:11px; font-weight:700; background:rgba(var(--orange-rgb),.16); color:var(--orange);">${o.priority || o.severity || 'Média'}</span></td>
          <td class="muted">${o.message || '—'}</td>
          <td class="mono muted">${o.timestamp ? new Date(o.timestamp).toLocaleDateString() : '—'}</td>
          <td>${this.omReportChip(o)}</td>
          <td><span class="status-chip ${o.resolved ? 'inactive' : 'active'}">${o.resolved ? 'Resolvida' : 'Aberta'}</span></td>
          <td style="text-align:right; white-space:nowrap;">
            <button class="btn ${o.report ? 'btn-outline' : 'btn-primary'}" style="padding:6px 12px; font-size:11.5px; margin-right:6px;" data-report-id="${o.id}">${o.report ? 'Relatório' : 'Atendimento'}</button>
            <button class="btn btn-outline" style="padding:6px 12px; font-size:11.5px; margin-right:6px;" data-link-id="${o.id}" title="Link para o técnico responder">Link</button>
            <button class="btn btn-outline" style="padding:6px 12px; font-size:11.5px;" data-comments-id="${o.id}">Comentários${o.comments?.length ? ` (${o.comments.length})` : ''}</button>
            ${o.resolved ? '' : `<button class="btn btn-blue" style="padding:6px 12px; font-size:11.5px; margin-left:6px;" data-resolve-id="${o.id}">Resolver</button>`}
          </td>
        </tr>
      `;
    }).join('');

    this.renderManutRoute();
  }

  renderManutRoute() {
    const el = document.getElementById('manut-route-list');
    const countEl = document.getElementById('manut-route-count');
    if (!el) return;

    const route = this.weeklyRoute || [];
    if (countEl) countEl.textContent = `${route.length} parada${route.length === 1 ? '' : 's'}`;

    if (route.length === 0) {
      el.innerHTML = `
        <div style="text-align:center; padding:24px 12px; color:var(--text-muted); font-size:12.5px;">
          Nenhuma parada cadastrada na rota semanal.<br>
          <span style="font-size:11.5px; opacity:.75;">Clique em "+ Adicionar Parada" para criar o seu roteiro manual de manutenção técnica.</span>
        </div>`;
      return;
    }

    const priorityColor = { 'Alta': 'var(--red)', 'Média': 'var(--orange)', 'Baixa': 'var(--blue)' };

    el.innerHTML = route.map((item, i) => {
      const color = priorityColor[item.priority] || 'var(--blue)';
      return `
        <div style="display:flex; align-items:center; gap:12px; padding:12px 0; border-bottom:1px solid var(--border);" data-route-id="${item.id}">
          <div style="width:28px; height:28px; border-radius:50%; background:rgba(var(--blue-rgb),.15); border:1px solid rgba(var(--blue-rgb),.3); display:flex; align-items:center; justify-content:center; font-family:var(--font-num); font-size:12px; font-weight:700; color:var(--blue); flex-shrink:0;">${i + 1}</div>
          <div style="flex:1; min-width:0;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <div style="font-weight:700; color:var(--text); font-size:13.5px;">${item.title || 'Parada'}</div>
              <span style="padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:700; background:color-mix(in srgb, ${color} 14%, transparent); color:${color}; border:1px solid color-mix(in srgb, ${color} 28%, transparent);">${item.priority || 'Média'}</span>
              ${item.dayOfWeek ? `<span style="padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:600; background:rgba(var(--ink-rgb),.07); color:var(--blue);">${item.dayOfWeek}</span>` : ''}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${item.location || 'Local não informado'}
              ${item.technician ? ` · <span style="color:var(--text);">Técnico: ${item.technician}</span>` : ''}
              ${item.notes ? ` · <span style="color:var(--orange);">Obs: ${item.notes}</span>` : ''}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
            ${i > 0 ? `<button class="btn btn-outline" style="padding:3px 8px; font-size:11px; border-color:rgba(var(--ink-rgb),.15);" data-route-action="up" data-route-id="${item.id}" title="Subir na rota">▲</button>` : ''}
            ${i < route.length - 1 ? `<button class="btn btn-outline" style="padding:3px 8px; font-size:11px; border-color:rgba(var(--ink-rgb),.15);" data-route-action="down" data-route-id="${item.id}" title="Descer na rota">▼</button>` : ''}
            <button class="btn btn-danger" style="padding:3px 8px; font-size:11px; margin-left:4px;" data-route-action="delete" data-route-id="${item.id}" title="Remover parada">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // --- Exportar histórico de vendas da máquina (Excel) ---
  // SheetJS só é baixado quando alguém exporta; sem ele, gera CSV no formato do Excel brasileiro.
  loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!this._sheetJSPromise) {
      this._sheetJSPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
        s.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX indisponível')));
        s.onerror = () => { this._sheetJSPromise = null; reject(new Error('Falha ao baixar o gerador de planilha')); };
        document.head.appendChild(s);
      });
    }
    return this._sheetJSPromise;
  }

  // Vendas da máquina já carregadas no painel (o Dashboard junta o arquivo e as vendas novas)
  panelStationSales(devno) {
    return (this.transactions || [])
      .filter(t => (t.devno === devno || t.totemId === devno) && !(t.status && t.status !== 'APPROVED'))
      .map(t => ({
        publicId: t.publicId || t.id || null, orderId: t.orderId || null, occurredAt: t.timestamp,
        modeLabel: t.modeLabel || t.mode, mode: t.mode, paymentMethod: t.paymentMethod, cardBrand: t.cardBrand,
        amountCents: Math.round(Number(t.amount || 0) * 100)
      }));
  }

  // Todas as vendas da máquina. Com banco, a rota de histórico só pagina o arquivo importado:
  // as vendas feitas depois da importação vêm do que o painel já carregou (mesma junção da
  // tabela da aba de histórico), sem duplicar.
  async fetchAllStationSales(devno) {
    const archived = [];
    let summary = null, coupons = [], importedAt = null, total = Infinity;
    try {
      for (let offset = 0, guard = 0; offset < total && guard < 250; guard++) {
        const res = await fetch(`/api/v1/admin/totems/${encodeURIComponent(devno)}/history?limit=200&offset=${offset}`, {
          headers: { 'Authorization': `Bearer ${this.token}` }
        }).then(r => r.json());
        if (!res.success || !res.data) throw new Error(res.message || 'Histórico indisponível');
        const data = res.data;
        if (offset === 0) { summary = data.summary || null; coupons = data.coupons?.rows || []; importedAt = data.snapshot?.importedAt || null; }
        total = Number(data.page?.total ?? 0);
        const page = data.transactions || [];
        archived.push(...page);
        if (!page.length) break;
        offset += page.length;
      }
    } catch (_) {
      return { rows: this.panelStationSales(devno), summary: null, coupons: [], recentCount: 0, importedAt: null, source: 'local' };
    }

    const importedAtMs = importedAt ? new Date(importedAt).getTime() : 0;
    const recent = this.panelStationSales(devno).filter(t => t.occurredAt && new Date(t.occurredAt).getTime() > importedAtMs);
    const seenIds = new Set(), seenStamps = new Set();
    const rows = [...recent, ...archived].filter(t => {
      const id = t.publicId || t.orderId;
      const stamp = `${new Date(t.occurredAt).getTime()}|${t.amountCents}`;
      if ((id && seenIds.has(id)) || seenStamps.has(stamp)) return false;
      if (id) seenIds.add(id);
      seenStamps.add(stamp);
      return true;
    });
    return { rows, summary, coupons, recentCount: rows.length - archived.length, importedAt, source: 'api' };
  }

  async exportStationHistory() {
    const devno = this.selectedStationId;
    if (!devno) return;
    const btn = document.getElementById('station-history-export');
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Preparando planilha…';
    try {
      const station = this.stations.find(s => s.devno === devno);
      const name = station?.nome || devno;
      const { rows, coupons, recentCount, importedAt } = await this.fetchAllStationSales(devno);
      if (!rows.length) { this.showToast('Esta máquina ainda não tem vendas para exportar.', 'warn'); return; }

      const sorted = [...rows].sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
      const totalCents = sorted.reduce((a, t) => a + (Number(t.amountCents) || 0), 0);
      const stamp = toISODateLocal(new Date());
      const fileBase = `vendas-${String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || devno}-${stamp}`;
      const sales = sorted.map(t => ({
        when: t.occurredAt ? new Date(t.occurredAt) : null,
        mode: t.modeLabel || t.mode || '',
        payment: t.paymentMethod || '',
        brand: t.cardBrand || '',
        value: (Number(t.amountCents) || 0) / 100,
        nsu: t.nsu || '', auth: t.authCode || '', order: t.orderId || ''
      }));

      try {
        const XLSX = await this.loadSheetJS();
        // Data como número de série do Excel, com o horário local (sem deslocamento de fuso)
        const excelDate = (d) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 86400000;
        const wb = XLSX.utils.book_new();

        const head = ['Data e hora', 'Modalidade', 'Forma de pagamento', 'Bandeira', 'Valor (R$)', 'NSU', 'Autorização', 'Pedido'];
        const ws = XLSX.utils.aoa_to_sheet([head, ...sales.map(s => [null, s.mode, s.payment, s.brand, s.value, s.nsu, s.auth, s.order])]);
        sales.forEach((s, i) => {
          const r = i + 1;
          ws[XLSX.utils.encode_cell({ r, c: 0 })] = s.when ? { t: 'n', v: excelDate(s.when), z: 'dd/mm/yyyy hh:mm' } : { t: 's', v: '' };
          ws[XLSX.utils.encode_cell({ r, c: 4 })].z = '"R$" #,##0.00';
        });
        ws['!cols'] = [{ wch: 17 }, { wch: 16 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 22 }];
        ws['!autofilter'] = { ref: `A1:H${sales.length + 1}` };
        XLSX.utils.book_append_sheet(wb, ws, 'Vendas');

        const first = sales[sales.length - 1]?.when, last = sales[0]?.when;
        const resumo = XLSX.utils.aoa_to_sheet([
          ['Máquina', name], ['Código', devno], ['Local', station?.local || ''],
          ['Exportado em', new Date().toLocaleString('pt-BR')],
          ['Vendas', sales.length], ['Faturamento (R$)', totalCents / 100], ['Ticket médio (R$)', sales.length ? totalCents / 100 / sales.length : 0],
          ['Primeira venda', first ? first.toLocaleString('pt-BR') : '—'], ['Última venda', last ? last.toLocaleString('pt-BR') : '—'],
          ...(recentCount > 0 ? [['Origem', `${sales.length - recentCount} do histórico importado + ${recentCount} feitas depois da importação (${new Date(importedAt).toLocaleDateString('pt-BR')})`]] : [])
        ]);
        ['B6', 'B7'].forEach(c => { if (resumo[c]) resumo[c].z = '"R$" #,##0.00'; });
        resumo['!cols'] = [{ wch: 18 }, { wch: 40 }];
        XLSX.utils.book_append_sheet(wb, resumo, 'Resumo');

        if (coupons.length) {
          const cp = XLSX.utils.aoa_to_sheet([['Cupom', 'Descrição', 'CPF', 'Data e hora', 'Desconto (R$)'],
            ...coupons.map(c => [c.couponCode || '', c.couponDescription || '', c.cpfFormatted || '', c.redeemedAt ? new Date(c.redeemedAt).toLocaleString('pt-BR') : '', (Number(c.discountAppliedCents) || 0) / 100])]);
          coupons.forEach((_, i) => { const cell = cp[XLSX.utils.encode_cell({ r: i + 1, c: 4 })]; if (cell) cell.z = '"R$" #,##0.00'; });
          cp['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 18 }, { wch: 14 }];
          XLSX.utils.book_append_sheet(wb, cp, 'Cupons');
        }

        XLSX.writeFile(wb, `${fileBase}.xlsx`);
        this.showToast(`Planilha com ${sales.length} venda${sales.length === 1 ? '' : 's'} baixada.`);
      } catch (_) {
        // Sem o gerador de .xlsx: CSV que o Excel em português abre direto (";" e vírgula decimal)
        const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [['Data e hora', 'Modalidade', 'Forma de pagamento', 'Bandeira', 'Valor (R$)', 'NSU', 'Autorização', 'Pedido'].map(cell).join(';'),
          ...sales.map(s => [s.when ? s.when.toLocaleString('pt-BR') : '', s.mode, s.payment, s.brand, s.value.toFixed(2).replace('.', ','), s.nsu, s.auth, s.order].map(cell).join(';'))];
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${fileBase}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        this.showToast('Planilha baixada em CSV (abre no Excel).', 'warn');
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  }

  // --- Link do técnico (responder a OM sem login) ---
  omLinkUrl(token) {
    return `${window.location.origin}/tecnico.html?t=${encodeURIComponent(token)}`;
  }

  async openOMLinkModal(id, knownToken = null) {
    const om = (this.oms || []).find(o => o.id === id);
    let token = knownToken;
    if (!token) {
      try {
        const res = await fetch(`/api/v1/admin/maintenance/${encodeURIComponent(id)}/link`, { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
        if (!res.success) { this.showToast(res.message || 'Não foi possível gerar o link.', 'err'); return; }
        token = res.data.token;
      } catch (_) {
        this.showToast('Falha na comunicação com o servidor.', 'err');
        return;
      }
    }
    this.activeOMLinkId = id;
    const station = this.stations.find(s => s.devno === om?.devno);
    document.getElementById('om-link-subtitle').textContent = om
      ? `OM ${String(om.id).split('-').pop()} · ${om.totemName || station?.nome || om.devno} — ${station?.local || 'Local não informado'}`
      : 'Ordem de manutenção';
    this.setOMLinkUrl(token, om, station);
    this.openModal('om-link-modal');
  }

  setOMLinkUrl(token, om, station) {
    const url = this.omLinkUrl(token);
    document.getElementById('om-link-url').value = url;
    document.getElementById('om-link-open').href = url;
    const machine = om ? (om.totemName || station?.nome || om.devno) : 'a máquina';
    const text = `Olá! Ordem de manutenção da ${machine}${station?.local ? ` (${station.local})` : ''}: ${om?.message || ''}\nPreencha o atendimento neste link: ${url}`;
    document.getElementById('om-link-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  setupOMLink() {
    const copyBtn = document.getElementById('om-link-copy');
    if (!copyBtn) return;
    copyBtn.addEventListener('click', async () => {
      const input = document.getElementById('om-link-url');
      try {
        await navigator.clipboard.writeText(input.value);
      } catch (_) {
        input.select();
        document.execCommand('copy');
      }
      copyBtn.textContent = 'Copiado';
      setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1600);
    });

    document.getElementById('om-link-regenerate').addEventListener('click', async () => {
      if (!this.activeOMLinkId) return;
      if (!confirm('Gerar um novo link?\n\nO link atual para de funcionar na hora. Use se o link foi enviado para a pessoa errada.')) return;
      try {
        const res = await fetch(`/api/v1/admin/maintenance/${encodeURIComponent(this.activeOMLinkId)}/link/regenerate`, {
          method: 'POST', headers: { 'Authorization': `Bearer ${this.token}` }
        }).then(r => r.json());
        if (!res.success) { this.showToast(res.message || 'Não foi possível gerar o link.', 'err'); return; }
        const om = (this.oms || []).find(o => o.id === this.activeOMLinkId);
        this.setOMLinkUrl(res.data.token, om, this.stations.find(s => s.devno === om?.devno));
        this.showToast(res.message);
      } catch (_) {
        this.showToast('Falha na comunicação com o servidor.', 'err');
      }
    });

    document.getElementById('omr-link').addEventListener('click', () => {
      if (this.activeOMReportId) this.openOMLinkModal(this.activeOMReportId);
    });
  }

  // --- Relatório de atendimento do técnico ---
  omReportChip(om) {
    const r = om.report;
    if (!r) return `<span class="om-chip" data-tone="neutral">Sem relatório</span>`;
    const meta = OM_OUTCOMES[r.outcome] || { label: 'Preenchido', tone: 'neutral' };
    return `<span class="om-chip" data-tone="${meta.tone}" title="${escHtml(r.technician || '')}">${meta.label}</span>`;
  }

  setupOMReportForm() {
    const form = document.getElementById('form-om-report');
    if (!form) return;

    const checklist = document.getElementById('omr-checklist');
    const updateCheckCount = () => {
      const boxes = checklist.querySelectorAll('input[type="checkbox"]');
      const done = [...boxes].filter(b => b.checked).length;
      document.getElementById('omr-check-count').textContent = `${done} de ${boxes.length}`;
    };
    checklist.addEventListener('change', updateCheckCount);

    const updateDuration = () => {
      const a = document.getElementById('omr-arrival').value;
      const d = document.getElementById('omr-departure').value;
      const el = document.getElementById('omr-duration');
      if (!a || !d) { el.textContent = ''; el.classList.remove('is-error'); return; }
      const mins = (Number(d.slice(0, 2)) * 60 + Number(d.slice(3))) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3)));
      if (mins < 0) { el.textContent = 'A saída está antes da chegada.'; el.classList.add('is-error'); return; }
      el.classList.remove('is-error');
      el.textContent = `Tempo no local: ${Math.floor(mins / 60) ? `${Math.floor(mins / 60)} h ` : ''}${mins % 60} min`;
    };
    ['omr-arrival', 'omr-departure'].forEach(id => document.getElementById(id).addEventListener('input', updateDuration));

    const updateCloseToggle = () => {
      const om = (this.oms || []).find(o => o.id === this.activeOMReportId);
      const outcome = form.querySelector('input[name="omr-outcome"]:checked')?.value;
      const wrap = document.getElementById('omr-close-wrap');
      const show = outcome === 'RESOLVIDO' && om && !om.resolved;
      wrap.style.display = show ? '' : 'none';
      if (!show) document.getElementById('omr-close').checked = false;
    };
    form.querySelectorAll('input[name="omr-outcome"]').forEach(r => r.addEventListener('change', updateCloseToggle));

    document.getElementById('omr-add-part').addEventListener('click', () => {
      this.addOMReportPartRow();
      document.querySelector('#omr-parts .om-part-row:last-child input')?.focus();
    });
    document.getElementById('omr-parts').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-part]');
      if (btn) btn.closest('.om-part-row').remove();
    });

    document.getElementById('omr-cancel').addEventListener('click', () => this.closeModal('om-report-modal'));
    document.getElementById('omr-print').addEventListener('click', () => this.printOMReport());

    this._omReportRefresh = () => { updateCheckCount(); updateDuration(); updateCloseToggle(); };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!this.activeOMReportId) return;
      const errBox = document.getElementById('omr-error');
      const payload = this.readOMReportForm();
      const missing = [];
      if (!payload.technician) missing.push('o técnico responsável');
      if (!payload.visitDate) missing.push('a data da visita');
      if (!payload.cause) missing.push('a causa encontrada');
      if (!payload.serviceDone) missing.push('o serviço executado');
      if (!payload.outcome) missing.push('o resultado');
      if (missing.length) {
        const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} e ${missing[missing.length - 1]}` : missing[0];
        errBox.textContent = `Preencha ${list}.`;
        errBox.style.display = 'block';
        return;
      }
      errBox.style.display = 'none';

      const saveBtn = document.getElementById('omr-save');
      saveBtn.disabled = true;
      try {
        const res = await fetch(`/api/v1/admin/maintenance/${encodeURIComponent(this.activeOMReportId)}/report`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
          body: JSON.stringify(payload)
        }).then(r => r.json());

        if (res.success) {
          this.showToast(res.message || 'Relatório salvo.');
          this.closeModal('om-report-modal');
          await this.fetchBackendData();
        } else {
          errBox.textContent = res.message || 'Não foi possível salvar o relatório.';
          errBox.style.display = 'block';
        }
      } catch (_) {
        errBox.textContent = 'Falha na comunicação com o servidor.';
        errBox.style.display = 'block';
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  addOMReportPartRow(part = {}) {
    const wrap = document.getElementById('omr-parts');
    if (!wrap) return;
    const row = document.createElement('div');
    row.className = 'om-part-row';
    row.innerHTML = `
      <input class="form-control" data-part="name" maxlength="120" placeholder="Peça ou material" value="${escHtml(part.name || '')}" aria-label="Peça ou material">
      <input class="form-control" data-part="qty" type="number" min="1" max="999" value="${Number(part.qty) || 1}" aria-label="Quantidade">
      <button type="button" class="om-part-remove" data-remove-part aria-label="Remover peça">✕</button>`;
    wrap.appendChild(row);
  }

  readOMReportForm() {
    const v = (id) => document.getElementById(id).value.trim();
    const checklist = {};
    document.querySelectorAll('#omr-checklist input[type="checkbox"]').forEach(b => { checklist[b.value] = b.checked; });
    const parts = [...document.querySelectorAll('#omr-parts .om-part-row')]
      .map(row => ({ name: row.querySelector('[data-part="name"]').value.trim(), qty: Number(row.querySelector('[data-part="qty"]').value) || 1 }))
      .filter(p => p.name);
    return {
      technician: v('omr-technician'),
      visitDate: v('omr-date'),
      arrivalTime: v('omr-arrival'),
      departureTime: v('omr-departure'),
      cause: v('omr-cause'),
      diagnosis: v('omr-diagnosis'),
      serviceDone: v('omr-service'),
      checklist,
      parts,
      sanitizerLiters: v('omr-liters'),
      outcome: document.querySelector('input[name="omr-outcome"]:checked')?.value || '',
      nextSteps: v('omr-next'),
      closeOrder: document.getElementById('omr-close').checked
    };
  }

  openOMReportModal(id) {
    const om = (this.oms || []).find(o => o.id === id);
    if (!om) return;
    this.activeOMReportId = id;
    const station = this.stations.find(s => s.devno === om.devno);
    const r = om.report || {};
    const assignee = om.assignee && om.assignee !== 'Não designar agora' ? om.assignee : '';

    document.getElementById('om-report-code').textContent = `OM ${String(om.id).split('-').pop()} · aberta em ${om.timestamp ? new Date(om.timestamp).toLocaleDateString('pt-BR') : '—'}`;
    document.getElementById('om-report-subtitle').textContent = `${om.totemName || station?.nome || om.devno} — ${station?.local || 'Local não informado'}`;
    document.getElementById('om-report-issue').innerHTML = `
      <span class="om-chip" data-tone="orange">${escHtml(om.priority || om.severity || 'Média')}</span>
      <span class="om-chip" data-tone="neutral">${escHtml(om.issueType || 'Outro')}</span>
      <p>${escHtml(om.message || 'Sem descrição informada na abertura.')}</p>`;

    // Sugestões de técnicos: quem já preencheu relatórios ou foi designado antes
    const names = new Set((this.oms || []).flatMap(o => [o.report?.technician, o.assignee]).filter(n => n && n !== 'Não designar agora'));
    document.getElementById('omr-technician-list').innerHTML = [...names].map(n => `<option value="${escHtml(n)}"></option>`).join('');

    const now = new Date();
    document.getElementById('omr-technician').value = r.technician || assignee || '';
    document.getElementById('omr-date').value = r.visitDate || toISODateLocal(now);
    document.getElementById('omr-date').max = toISODateLocal(now);
    document.getElementById('omr-arrival').value = r.arrivalTime || '';
    document.getElementById('omr-departure').value = r.departureTime || '';
    document.getElementById('omr-cause').value = r.cause || '';
    document.getElementById('omr-diagnosis').value = r.diagnosis || '';
    document.getElementById('omr-service').value = r.serviceDone || '';
    document.getElementById('omr-liters').value = r.sanitizerLiters ?? '';
    document.getElementById('omr-next').value = r.nextSteps || '';
    document.querySelectorAll('#omr-checklist input[type="checkbox"]').forEach(b => { b.checked = r.checklist?.[b.value] === true; });
    document.querySelectorAll('input[name="omr-outcome"]').forEach(radio => { radio.checked = radio.value === r.outcome; });
    document.getElementById('omr-close').checked = false;

    const parts = document.getElementById('omr-parts');
    parts.innerHTML = '';
    (r.parts || []).forEach(part => this.addOMReportPartRow(part));

    const meta = document.getElementById('omr-meta');
    const fmtDT = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    meta.textContent = om.report
      ? `Preenchido por ${r.createdBy} em ${fmtDT(r.createdAt)}${r.updatedAt !== r.createdAt ? ` · última edição por ${r.updatedBy} em ${fmtDT(r.updatedAt)}` : ''}${om.resolved && om.resolvedAt ? ` · OM encerrada em ${fmtDT(om.resolvedAt)}` : ''}`
      : '';
    document.getElementById('omr-print').style.display = om.report ? '' : 'none';
    document.getElementById('omr-error').style.display = 'none';
    document.getElementById('omr-save').textContent = om.report ? 'Salvar alterações' : 'Salvar relatório';

    this._omReportRefresh?.();
    this.openModal('om-report-modal');
    document.querySelector('#om-report-modal .modal-box').scrollTop = 0;
  }

  printOMReport() {
    const om = (this.oms || []).find(o => o.id === this.activeOMReportId);
    if (!om?.report) return;
    const r = om.report;
    const station = this.stations.find(s => s.devno === om.devno);
    const e = escHtml;
    const fmtDate = (iso) => iso ? iso.split('-').reverse().join('/') : '—';
    const checklistHtml = OM_CHECKLIST_LABELS.map(([key, label]) => `<li>${r.checklist?.[key] ? '☑' : '☐'} ${label}</li>`).join('');
    const partsHtml = (r.parts || []).length
      ? `<table><tr><th>Peça / material</th><th>Qtd.</th></tr>${r.parts.map(p => `<tr><td>${e(p.name)}</td><td>${p.qty}</td></tr>`).join('')}</table>`
      : '<p class="muted">Nenhuma peça utilizada.</p>';

    const w = window.open('', '_blank', 'width=760,height=900');
    if (!w) { this.showToast('Permita pop-ups para imprimir o relatório.', 'warn'); return; }
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de atendimento — ${e(om.totemName || om.devno)}</title>
      <style>
        body { font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #1d1d1f; margin: 32px; font-size: 13px; line-height: 1.5; }
        h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 14px; margin: 22px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
        .muted { color: #6e6e73; } .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; }
        ul { list-style: none; padding: 0; columns: 2; margin: 0; } table { width: 100%; border-collapse: collapse; }
        th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #eee; } th { color: #6e6e73; font-weight: 600; }
        .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 56px; } .sign div { border-top: 1px solid #1d1d1f; padding-top: 6px; text-align: center; }
        p { margin: 0 0 6px; white-space: pre-wrap; }
      </style></head><body>
      <h1>Relatório de atendimento técnico</h1>
      <p class="muted">Capaxero Cloud · OM ${e(String(om.id).split('-').pop())} · aberta em ${om.timestamp ? new Date(om.timestamp).toLocaleDateString('pt-BR') : '—'}</p>
      <h2>Máquina</h2>
      <div class="grid"><div><b>Máquina:</b> ${e(om.totemName || station?.nome || om.devno)}</div><div><b>Local:</b> ${e(station?.local || '—')}</div>
      <div><b>Problema relatado:</b> ${e(om.issueType || '—')} (${e(om.priority || 'Média')})</div><div><b>Descrição:</b> ${e(om.message || '—')}</div></div>
      <h2>Visita</h2>
      <div class="grid"><div><b>Técnico:</b> ${e(r.technician)}</div><div><b>Data:</b> ${fmtDate(r.visitDate)}</div>
      <div><b>Chegada:</b> ${e(r.arrivalTime || '—')}</div><div><b>Saída:</b> ${e(r.departureTime || '—')}</div></div>
      <h2>Diagnóstico</h2><p><b>Causa:</b> ${e(r.cause)}</p><p>${e(r.diagnosis || '—')}</p>
      <h2>Checklist</h2><ul>${checklistHtml}</ul>
      <h2>Serviço executado</h2><p>${e(r.serviceDone)}</p>
      ${partsHtml}
      ${r.sanitizerLiters != null ? `<p><b>Sanitizante reabastecido:</b> ${String(r.sanitizerLiters).replace('.', ',')} L</p>` : ''}
      <h2>Resultado</h2><p><b>${e(OM_OUTCOMES[r.outcome]?.label || '—')}</b></p><p>${e(r.nextSteps || '')}</p>
      <div class="sign"><div>${e(r.technician)}<br><span class="muted">Técnico responsável</span></div><div>&nbsp;<br><span class="muted">Responsável pelo local</span></div></div>
      </body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  }

  // --- CUSTOS OPERACIONAIS (base dos relatórios) ---
  // Custos e relatórios são exclusivos da conta admin (o servidor também recusa as rotas de custo)
  isAdminUser() {
    return this.currentUser?.role === 'CRPADMIN';
  }

  // Ao sair ou entrar com outra conta, nada de custos/relatórios fica na memória da página
  clearAdminReportState() {
    this.costConfig = null;
    this.costMachine = null;
    this.reportType = null;
    ['cost-modal', 'report-modal'].forEach(id => this.closeModal(id));
    ['costs-general-tbody', 'costs-machine-tbody', 'costs-overview-tbody', 'report-machines'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    if (this.activeTab === 'custos') this.switchPage('estacoes');
  }

  async loadCosts() {
    if (!this.isAdminUser()) return false;
    try {
      const res = await fetch('/api/v1/admin/costs', { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (!res.success) { this.showToast(res.message || 'Não foi possível carregar os custos.', 'err'); return false; }
      this.costConfig = res.data;
      this.renderCosts();
      return true;
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
      return false;
    }
  }

  // Máquina como aparece nos relatórios: nome e "Local: ponto · endereço"
  reportMachineInfo(s) {
    const depot = (this.locais || []).find(l => l.depotno === s.raw?.depotno);
    const local = depot ? [depot.name, depot.address].filter(Boolean).join(' · ') : (s.local && s.local !== 'Ponto a Cadastrar' ? s.local : '');
    return { devno: s.devno, name: s.nome, local };
  }

  costValueLabel(c) {
    return c.kind === 'PERCENT' ? `${fmtNum(c.value, 2)}% do resultado` : `${fmtBRL(c.value)}/mês`;
  }

  renderCosts() {
    const cfg = this.costConfig;
    if (!cfg) return;
    const items = cfg.items || [];
    const general = items.filter(c => c.scope === 'ALL');
    const kindLabel = (c) => c.kind === 'PERCENT' ? 'Percentual' : 'Fixo mensal';
    const status = (c) => `<span class="om-chip" data-tone="${c.exempt ? 'neutral' : 'green'}">${c.exempt ? 'Isento' : 'Cobrado'}</span>`;

    document.getElementById('cost-annual-adj').value = String(cfg.settings?.annualAdjustmentPct ?? 0).replace('.', ',');
    document.getElementById('costs-general-count').textContent = general.length;
    document.getElementById('costs-general-tbody').innerHTML = general.length ? general.map(c => `
      <tr>
        <td style="font-weight:600;">${escHtml(c.name)}</td>
        <td class="muted">${kindLabel(c)}</td>
        <td style="font-variant-numeric:tabular-nums;">${this.costValueLabel(c)}</td>
        <td>${status(c)}</td>
        <td style="text-align:right; white-space:nowrap;">
          <button class="btn btn-outline om-btn-sm" data-cost-edit="${c.id}">Editar</button>
          <button class="btn btn-danger om-btn-sm" data-cost-delete="${c.id}" style="margin-left:4px;">Remover</button>
        </td>
      </tr>`).join('') : `<tr><td colspan="5" class="sup-empty-cell">Nenhum custo geral cadastrado.</td></tr>`;

    const generalResult = CpxReports.computeResult({ revenue: 0, cycles: 0, costs: CpxReports.effectiveCosts(items, '__geral__'), annualAdjustmentPct: cfg.settings?.annualAdjustmentPct });
    const pctCharged = general.filter(c => c.kind === 'PERCENT' && !c.exempt).map(c => `${escHtml(c.name)} ${fmtNum(c.value, 2)}%`);
    document.getElementById('costs-general-summary').innerHTML = `Custo fixo mensal cobrado por máquina: <b>${fmtBRL(generalResult.fixed)}</b>${pctCharged.length ? ` · mais ${pctCharged.join(' e ')} sobre o resultado positivo` : ''}`;

    // Seletor de máquina
    const sel = document.getElementById('costs-machine-select');
    const stations = [...(this.stations || [])].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const current = this.costMachine && stations.some(s => s.devno === this.costMachine) ? this.costMachine : stations[0]?.devno || '';
    sel.innerHTML = stations.length ? stations.map(s => `<option value="${escHtml(s.devno)}">${escHtml(s.nome)} — ${escHtml(s.local)}</option>`).join('') : '<option value="">Nenhuma máquina</option>';
    sel.value = current;
    this.costMachine = current;
    this.renderMachineCosts();

    // Resumo
    document.getElementById('costs-overview-count').textContent = stations.length;
    document.getElementById('costs-overview-tbody').innerHTML = stations.length ? stations.map(s => {
      const own = items.filter(c => c.scope === s.devno);
      const res = CpxReports.computeResult({ revenue: 0, cycles: 0, costs: CpxReports.effectiveCosts(items, s.devno), annualAdjustmentPct: cfg.settings?.annualAdjustmentPct });
      const pcts = res.percentLines.filter(l => !l.exempt).map(l => `${escHtml(l.name)} ${fmtNum(l.value, 2)}%`).join(', ');
      return `
        <tr>
          <td style="font-weight:600;">${escHtml(s.nome)}</td>
          <td class="muted">${escHtml(s.local)}</td>
          <td>${own.length ? `<span class="om-chip" data-tone="blue">${own.length} ajuste${own.length === 1 ? '' : 's'}</span>` : '<span class="muted">Padrão</span>'}</td>
          <td style="font-weight:600; font-variant-numeric:tabular-nums;">${fmtBRL(res.fixed)}</td>
          <td class="muted">${pcts || '—'}</td>
          <td style="text-align:right;"><button class="btn btn-outline om-btn-sm" data-cost-machine="${escHtml(s.devno)}">Ver</button></td>
        </tr>`;
    }).join('') : `<tr><td colspan="6" class="sup-empty-cell">Nenhuma máquina cadastrada.</td></tr>`;
  }

  renderMachineCosts() {
    const items = this.costConfig?.items || [];
    const devno = this.costMachine;
    const tbody = document.getElementById('costs-machine-tbody');
    const summary = document.getElementById('costs-machine-summary');
    document.getElementById('btn-cost-new-machine').disabled = !devno;
    if (!devno) { tbody.innerHTML = `<tr><td colspan="6" class="sup-empty-cell">Cadastre uma máquina para ajustar custos.</td></tr>`; summary.textContent = ''; return; }

    const costs = CpxReports.effectiveCosts(items, devno);
    const origin = { geral: ['neutral', 'Geral'], ajustado: ['blue', 'Ajustado nesta máquina'], maquina: ['orange', 'Só desta máquina'] };
    tbody.innerHTML = costs.length ? costs.map(c => {
      const [tone, label] = origin[c.origin];
      const actions = c.origin === 'geral'
        ? `<button class="btn btn-outline om-btn-sm" data-cost-override="${c.id}">Ajustar nesta máquina</button>`
        : `<button class="btn btn-outline om-btn-sm" data-cost-edit="${c.id}">Editar</button>
           <button class="btn btn-danger om-btn-sm" data-cost-delete="${c.id}" style="margin-left:4px;">${c.origin === 'ajustado' ? 'Voltar ao geral' : 'Remover'}</button>`;
      return `
        <tr>
          <td style="font-weight:600;">${escHtml(c.name)}</td>
          <td><span class="om-chip" data-tone="${tone}">${label}</span></td>
          <td class="muted">${c.kind === 'PERCENT' ? 'Percentual' : 'Fixo mensal'}</td>
          <td style="font-variant-numeric:tabular-nums;">${this.costValueLabel(c)}</td>
          <td><span class="om-chip" data-tone="${c.exempt ? 'neutral' : 'green'}">${c.exempt ? 'Isento' : 'Cobrado'}</span></td>
          <td style="text-align:right; white-space:nowrap;">${actions}</td>
        </tr>`;
    }).join('') : `<tr><td colspan="6" class="sup-empty-cell">Nenhum custo para esta máquina.</td></tr>`;

    const res = CpxReports.computeResult({ revenue: 0, cycles: 0, costs, annualAdjustmentPct: this.costConfig?.settings?.annualAdjustmentPct });
    summary.innerHTML = `Custo fixo mensal cobrado desta máquina: <b>${fmtBRL(res.fixed)}</b>`;
  }

  setupCosts() {
    const page = document.getElementById('page-custos');
    if (!page) return;

    document.getElementById('btn-cost-new-general').addEventListener('click', () => this.openCostModal({ scope: 'ALL' }));
    document.getElementById('btn-cost-new-machine').addEventListener('click', () => this.openCostModal({ scope: this.costMachine }));
    document.getElementById('btn-costs-report').addEventListener('click', () => this.openReportModal());
    document.getElementById('costs-machine-select').addEventListener('change', (e) => { this.costMachine = e.target.value; this.renderMachineCosts(); });

    page.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const items = this.costConfig?.items || [];
      if (b.dataset.costEdit) {
        const item = items.find(c => c.id === b.dataset.costEdit);
        if (item) this.openCostModal({ item });
      } else if (b.dataset.costOverride) {
        const base = items.find(c => c.id === b.dataset.costOverride);
        if (base) this.openCostModal({ scope: this.costMachine, replaces: base });
      } else if (b.dataset.costDelete) {
        const item = items.find(c => c.id === b.dataset.costDelete);
        if (!item) return;
        const extra = item.scope === 'ALL' && items.some(c => c.replaces === item.id) ? '\n\nOs ajustes das máquinas sobre este custo também serão removidos.' : '';
        const question = item.replaces ? `Voltar "${item.name}" ao valor geral nesta máquina?` : `Remover o custo "${item.name}"?${extra}`;
        if (confirm(question)) this.costRequest('DELETE', `/${encodeURIComponent(item.id)}`);
      } else if (b.dataset.costMachine) {
        this.costMachine = b.dataset.costMachine;
        document.getElementById('costs-machine-select').value = this.costMachine;
        this.renderMachineCosts();
        document.getElementById('costs-machine-tbody').closest('.table-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    document.getElementById('form-cost-settings').addEventListener('submit', (e) => {
      e.preventDefault();
      this.costRequest('PUT', '/settings', { annualAdjustmentPct: parseBRNumber(document.getElementById('cost-annual-adj').value) || 0 });
    });

    // Modal de custo
    const kindSeg = document.getElementById('cost-kind');
    const setKind = (kind) => {
      kindSeg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.kind === kind));
      this.costKind = kind;
      document.getElementById('cost-value-label').textContent = kind === 'PERCENT' ? 'Percentual (%) *' : 'Valor mensal (R$) *';
      document.getElementById('cost-value').placeholder = kind === 'PERCENT' ? 'Ex.: 5,5' : 'Ex.: 400,00';
      document.getElementById('cost-kind-hint').textContent = kind === 'PERCENT'
        ? 'Calculado sobre o resultado depois dos custos fixos, só quando ele é positivo (ex.: marketing, manutenção).'
        : 'Valor cobrado por mês de cada máquina (ex.: aluguel, energia, internet).';
    };
    kindSeg.addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) setKind(b.dataset.kind); });
    this._setCostKind = setKind;

    document.getElementById('form-cost').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('cost-error');
      const body = {
        name: document.getElementById('cost-name').value.trim(),
        kind: this.costKind,
        value: parseBRNumber(document.getElementById('cost-value').value),
        exempt: document.getElementById('cost-exempt').checked
      };
      if (!body.name || body.value === '') { err.textContent = 'Preencha o nome e o valor.'; err.style.display = 'block'; return; }
      const ctx = this.costModalCtx || {};
      const ok = ctx.item
        ? await this.costRequest('PUT', `/${encodeURIComponent(ctx.item.id)}`, body, err)
        : await this.costRequest('POST', '', { ...body, scope: ctx.scope, replaces: ctx.replaces?.id || null }, err);
      if (ok) this.closeModal('cost-modal');
    });
  }

  openCostModal({ item = null, scope = 'ALL', replaces = null } = {}) {
    if (!this.isAdminUser()) return;
    this.costModalCtx = { item, scope: item ? item.scope : scope, replaces };
    const effScope = item ? item.scope : scope;
    const machine = effScope !== 'ALL' ? (this.stations || []).find(s => s.devno === effScope) : null;
    const base = replaces || (item?.replaces ? (this.costConfig?.items || []).find(c => c.id === item.replaces) : null);
    const src = item || replaces;

    document.getElementById('cost-modal-title').textContent = item ? 'Editar custo' : (replaces ? 'Ajustar custo nesta máquina' : 'Novo custo');
    document.getElementById('cost-modal-scope').textContent = effScope === 'ALL'
      ? 'Custo geral: vale para todas as máquinas que não tiverem ajuste.'
      : (base ? `Vale só para ${machine?.nome || effScope}, no lugar do custo geral "${base.name}" (${this.costValueLabel(base)}${base.exempt ? ', isento' : ''}).`
              : `Custo a mais, só para ${machine?.nome || effScope}.`);
    document.getElementById('cost-name').value = src?.name || '';
    document.getElementById('cost-value').value = src ? String(src.value).replace('.', ',') : '';
    document.getElementById('cost-exempt').checked = !!src?.exempt;
    document.getElementById('cost-error').style.display = 'none';
    this._setCostKind(src?.kind || 'FIXED');
    this.openModal('cost-modal');
    setTimeout(() => document.getElementById(src ? 'cost-value' : 'cost-name').focus(), 50);
  }

  async costRequest(method, url, body, errBox) {
    if (errBox) errBox.style.display = 'none';
    try {
      const res = await fetch(`/api/v1/admin/costs${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: body ? JSON.stringify(body) : undefined
      }).then(r => r.json());
      if (!res.success) {
        if (errBox) { errBox.textContent = res.message || 'Não foi possível salvar.'; errBox.style.display = 'block'; }
        else this.showToast(res.message || 'Não foi possível concluir.', 'err');
        return false;
      }
      this.showToast(res.message || 'Pronto.');
      await this.loadCosts();
      return true;
    } catch (_) {
      if (errBox) { errBox.textContent = 'Falha na comunicação com o servidor.'; errBox.style.display = 'block'; }
      else this.showToast('Falha na comunicação com o servidor.', 'err');
      return false;
    }
  }

  // --- RELATÓRIOS (geral, por dono, por máquina) ---
  reportStationsForOwner(ownerId) {
    const user = (this.state.users || []).find(u => u.id === ownerId);
    const names = [user?.responsible_name, user?.username].filter(Boolean);
    return (this.stations || []).filter(s => s.raw?.owner_id === ownerId || names.includes(s.raw?.owner) || names.includes(s.dono));
  }

  reportRange() {
    const from = parseISODateLocal(document.getElementById('report-from').value);
    const to = parseISODateLocal(document.getElementById('report-to').value);
    if (!from || !to) return null;
    const [a, b] = from <= to ? [from, to] : [to, from];
    return { start: a, end: new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1) };
  }

  // Máquinas candidatas do relatório atual + movimento de cada uma no período
  reportCandidates() {
    const type = this.reportType;
    let list = [];
    if (type === 'geral') list = (this.stations || []).filter(s => this.matchesOwnershipFilter(s.raw?.owner_id || s.dono));
    else if (type === 'dono') list = this.reportStationsForOwner(document.getElementById('report-owner').value);
    const range = this.reportRange();
    const stats = {};
    list.forEach(s => { stats[s.devno] = { cycles: 0, revenue: 0 }; });
    if (range) {
      for (const t of this.transactions || []) {
        if ((t.status && t.status !== 'APPROVED') || !stats[t.devno]) continue;
        const d = new Date(t.timestamp);
        if (d >= range.start && d < range.end) { stats[t.devno].cycles += 1; stats[t.devno].revenue += Number(t.amount) || 0; }
      }
    }
    return [...list].sort((a, b) => stats[b.devno].revenue - stats[a.devno].revenue || String(a.nome).localeCompare(String(b.nome), 'pt-BR'))
      .map(s => ({ station: s, ...stats[s.devno] }));
  }

  renderReportMachines(selectMode) {
    const wrap = document.getElementById('report-machines');
    const prev = new Set([...wrap.querySelectorAll('input:checked')].map(i => i.value));
    const cands = this.reportCandidates();
    wrap.innerHTML = cands.length ? cands.map(c => {
      const checked = selectMode === 'all' ? true : selectMode === 'none' ? false : selectMode === 'active' ? c.cycles > 0 : prev.has(c.station.devno);
      return `<label class="om-check report-machine">
        <input type="checkbox" value="${escHtml(c.station.devno)}" ${checked ? 'checked' : ''}>
        <span class="report-machine-name">${escHtml(c.station.nome)}<small>${escHtml(c.station.local)}</small></span>
        <span class="report-machine-stats">${c.cycles} ciclo${c.cycles === 1 ? '' : 's'} · ${fmtBRL(c.revenue)}</span>
      </label>`;
    }).join('') : `<div class="sup-empty">Nenhuma máquina para este filtro.</div>`;
    this.updateReportPreview();
  }

  updateReportPreview() {
    const type = this.reportType;
    const checked = [...document.querySelectorAll('#report-machines input:checked')];
    const total = document.querySelectorAll('#report-machines input').length;
    document.getElementById('report-machines-count').textContent = type === 'maquina' ? '' : `${checked.length} de ${total}`;
    const range = this.reportRange();
    const preview = document.getElementById('report-preview');
    if (!range) { preview.textContent = ''; return; }
    const days = Math.round((range.end - range.start) / 86400000);
    const n = type === 'maquina' ? 1 : checked.length;
    const pages = type === 'maquina' ? 1 : 1 + (document.getElementById('report-machine-pages').checked ? n : 0);
    preview.textContent = `${days} dia${days === 1 ? '' : 's'} · ${n} máquina${n === 1 ? '' : 's'} · ${pages} página${pages === 1 ? '' : 's'}`;
  }

  setReportPreset(preset) {
    const now = new Date();
    let start, end;
    if (preset === 'this-month') { start = new Date(now.getFullYear(), now.getMonth(), 1); end = now; }
    else if (preset === 'last-month') { start = new Date(now.getFullYear(), now.getMonth() - 1, 1); end = new Date(now.getFullYear(), now.getMonth(), 0); }
    else {
      const r = this.getDashboardDateRange();
      start = r.start;
      end = new Date(Math.min(r.end.getTime() - 1, now.getTime()));
    }
    document.getElementById('report-from').value = toISODateLocal(start);
    document.getElementById('report-to').value = toISODateLocal(end);
    this.renderReportMachines('active');
  }

  setupReports() {
    const modal = document.getElementById('report-modal');
    if (!modal) return;
    document.getElementById('btn-open-report').addEventListener('click', () => this.openReportModal());

    const typeSeg = document.getElementById('report-type');
    typeSeg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]');
      if (!b) return;
      typeSeg.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
      this.reportType = b.dataset.type;
      document.getElementById('report-owner-wrap').hidden = this.reportType !== 'dono';
      document.getElementById('report-machine-wrap').hidden = this.reportType !== 'maquina';
      document.getElementById('report-machines-wrap').hidden = this.reportType === 'maquina';
      this.renderReportMachines('active');
    });
    document.getElementById('report-owner').addEventListener('change', () => this.renderReportMachines('active'));
    ['report-from', 'report-to'].forEach(id => document.getElementById(id).addEventListener('change', () => this.renderReportMachines('active')));
    document.getElementById('report-machines').addEventListener('change', () => this.updateReportPreview());
    document.getElementById('report-machine-pages').addEventListener('change', () => this.updateReportPreview());
    modal.addEventListener('click', (e) => {
      const preset = e.target.closest('[data-report-preset]');
      if (preset) this.setReportPreset(preset.dataset.reportPreset);
      const sel = e.target.closest('[data-report-select]');
      if (sel) this.renderReportMachines(sel.dataset.reportSelect);
    });

    document.getElementById('form-report').addEventListener('submit', (e) => {
      e.preventDefault();
      this.generateReport();
    });
  }

  async openReportModal() {
    if (!this.isAdminUser()) return;
    if (!this.costConfig && !(await this.loadCosts())) return;
    const owners = (this.state.users || []).filter(u => u.role === 'OWNER');
    document.getElementById('report-owner').innerHTML = owners.length
      ? owners.map(u => `<option value="${escHtml(u.id)}">${escHtml(u.responsible_name || u.company_name || u.username)}</option>`).join('')
      : '<option value="">Nenhum dono cadastrado</option>';
    const stations = [...(this.stations || [])].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    document.getElementById('report-machine').innerHTML = stations.map(s => `<option value="${escHtml(s.devno)}">${escHtml(s.nome)} — ${escHtml(s.local)}</option>`).join('');
    if (this.selectedMachine && this.selectedMachine !== 'all') document.getElementById('report-machine').value = this.selectedMachine;
    if (this.selectedOwner && this.selectedOwner !== 'all') document.getElementById('report-owner').value = this.selectedOwner;
    document.getElementById('report-error').style.display = 'none';
    if (!this.reportType) this.reportType = 'geral';
    document.getElementById('report-machines').innerHTML = '';
    this.setReportPreset('dashboard');
    this.openModal('report-modal');
  }

  generateReport() {
    if (!this.isAdminUser()) return;
    const err = document.getElementById('report-error');
    err.style.display = 'none';
    const fail = (msg) => { err.textContent = msg; err.style.display = 'block'; };
    const range = this.reportRange();
    if (!range) return fail('Escolha o período do relatório.');

    const type = this.reportType;
    let stations, title;
    if (type === 'maquina') {
      const s = (this.stations || []).find(x => x.devno === document.getElementById('report-machine').value);
      if (!s) return fail('Escolha a máquina.');
      stations = [s];
      title = s.nome;
    } else {
      const chosen = new Set([...document.querySelectorAll('#report-machines input:checked')].map(i => i.value));
      stations = (this.stations || []).filter(s => chosen.has(s.devno));
      if (!stations.length) return fail('Marque pelo menos uma máquina.');
      if (type === 'dono') {
        const sel = document.getElementById('report-owner');
        title = sel.options[sel.selectedIndex]?.text || 'Dono';
      } else {
        title = 'Consolidado da rede';
      }
    }

    const report = CpxReports.buildReport({
      type,
      title,
      machines: stations.map(s => this.reportMachineInfo(s)),
      transactions: this.transactions || [],
      start: range.start,
      end: range.end,
      costItems: this.costConfig?.items || [],
      annualAdjustmentPct: this.costConfig?.settings?.annualAdjustmentPct || 0,
      costMode: document.getElementById('report-cost-mode').value,
      note: document.getElementById('report-note').value.trim()
    });
    const html = CpxReports.renderReportHTML(report, { includeMachinePages: document.getElementById('report-machine-pages').checked });

    const w = window.open('', '_blank');
    if (!w) return fail('O navegador bloqueou a nova janela. Permita pop-ups para este site e tente de novo.');
    w.document.write(html);
    w.document.close();
    this.closeModal('report-modal');
  }

  // --- CONTROLE DE INSUMOS POR MÁQUINA ---
  async loadSupplies() {
    try {
      const res = await fetch('/api/v1/admin/supplies', { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (res.success) {
        this.supplies = res.data;
        this.renderSupplies();
      } else {
        this.showToast(res.message || 'Não foi possível carregar os insumos.', 'err');
      }
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
  }

  supplyMachineLabel(devno) {
    const st = this.stations.find(s => s.devno === devno);
    const m = this.supplies?.machines.find(x => x.devno === devno);
    return { name: st?.nome || m?.name || devno, local: st?.local || '' };
  }

  renderSupplies() {
    const data = this.supplies || { catalog: [], machines: [], history: [] };
    const machines = data.machines.filter(m => this.matchesOwnershipFilter(this.stations.find(s => s.devno === m.devno)?.raw?.owner_id));
    const active = machines.flatMap(m => m.installs);
    const catalog = data.catalog.filter(c => c.active);

    // KPIs
    const withCost = machines.map(m => m.installs.reduce((sum, i) => sum + (i.costPerWash || 0), 0)).filter(v => v > 0);
    const machinesWithSupply = machines.filter(m => m.installs.length).length;
    document.getElementById('sup-kpi-active').textContent = active.length;
    document.getElementById('sup-kpi-active-sub').textContent = machinesWithSupply
      ? `em ${machinesWithSupply} máquina${machinesWithSupply === 1 ? '' : 's'}`
      : 'em nenhuma máquina';
    document.getElementById('sup-kpi-washes').textContent = fmtNum(active.reduce((sum, i) => sum + (i.washes || 0), 0), 0);
    document.getElementById('sup-kpi-cost').textContent = withCost.length ? fmtBRL(withCost.reduce((a, b) => a + b, 0) / withCost.length) : '—';
    document.getElementById('sup-kpi-cost-sub').textContent = withCost.length ? 'média por máquina, somando os insumos' : 'aparece após a primeira troca';
    document.getElementById('sup-kpi-low').textContent = active.filter(i => i.remainingPct != null && i.remainingPct <= 15).length;

    // Cartões por máquina
    const grid = document.getElementById('sup-machines');
    document.getElementById('sup-machines-sub').textContent = `${machines.length} máquina${machines.length === 1 ? '' : 's'}`;
    if (!machines.length) {
      grid.innerHTML = `<div class="sup-empty">Nenhuma máquina disponível para o seu perfil.</div>`;
    } else {
      grid.innerHTML = machines.map(m => {
        const { name, local } = this.supplyMachineLabel(m.devno);
        const rows = m.installs.map(i => {
          const pct = i.remainingPct;
          const tone = pct == null ? 'neutral' : (pct <= 15 ? 'red' : (pct <= 35 ? 'orange' : 'green'));
          const modes = Object.entries(i.byMode || {}).filter(([, n]) => n > 0)
            .map(([k, n]) => `${({ BASICA: 'Básica', INTERMEDIARIA: 'Interm.', AVANCADA: 'Avançada' })[k] || k} ${n}`).join(' · ');
          return `
            <div class="sup-install" data-tone="${tone}">
              <div class="sup-install-top">
                <div style="min-width:0;">
                  <div class="sup-install-name">${escHtml(i.supplyName)}</div>
                  <div class="sup-install-meta">Desde ${fmtShortDate(i.installedAt)}${i.quantity ? ` · ${fmtNum(i.quantity, 3)} ${escHtml(i.unit)}` : ''}<span class="revenue-only">${i.price != null ? ` · ${fmtBRL(i.price)}` : ''}</span></div>
                </div>
                <div class="sup-install-count"><b>${fmtNum(i.washes, 0)}</b><span>lavage${i.washes === 1 ? 'm' : 'ns'}</span></div>
              </div>
              <div class="sup-bar"><span style="width:${pct == null ? 0 : pct}%"></span></div>
              <div class="sup-install-foot">
                <span>${pct == null ? 'Sem estimativa até a primeira troca' : `~${pct}% restante · rende ~${fmtNum(i.expectedWashes, 0)} lavagens`}</span>
                ${i.costPerWash != null ? `<span class="revenue-only">${fmtBRL(i.costPerWash)}/lavagem</span>` : ''}
              </div>
              ${modes ? `<div class="sup-install-modes">${modes}</div>` : ''}
              <div class="sup-install-actions">
                <button class="btn btn-primary om-btn-sm" data-sup-replace="${i.id}">Trocar insumo</button>
                <button class="btn btn-outline om-btn-sm" data-sup-remove="${i.id}">Retirar</button>
              </div>
            </div>`;
        }).join('');
        return `
          <div class="sup-machine">
            <div class="sup-machine-head">
              <div style="min-width:0;">
                <div class="sup-machine-name">${escHtml(name)}</div>
                <div class="sup-machine-local">${escHtml(local || m.devno)}</div>
              </div>
              <button class="btn btn-outline om-btn-sm" data-sup-add="${escHtml(m.devno)}">+ Insumo</button>
            </div>
            ${rows || '<div class="sup-empty">Nenhum insumo sendo acompanhado nesta máquina.</div>'}
          </div>`;
      }).join('');
    }

    // Catálogo
    const hist = data.history;
    const catBody = document.getElementById('sup-catalog-tbody');
    catBody.innerHTML = catalog.length ? catalog.map(c => {
      const done = hist.filter(h => h.supplyId === c.id && h.washes > 0);
      const avgWashes = done.length ? done.reduce((a, h) => a + h.washes, 0) / done.length : null;
      const avgCost = done.length ? done.reduce((a, h) => a + (h.costPerWash || 0), 0) / done.length : null;
      return `
        <tr>
          <td style="font-weight:600;">${escHtml(c.name)}</td>
          <td class="muted">${c.packageSize ? `${fmtNum(c.packageSize, 3)} ${escHtml(c.unit)}` : escHtml(c.unit)}</td>
          <td class="revenue-only">${c.price != null ? fmtBRL(c.price) : (c.editable ? `<button class="btn btn-yellow-outline om-btn-sm" data-sup-edit="${c.id}">Definir preço</button>` : '—')}</td>
          <td class="muted">${avgWashes ? `~${fmtNum(avgWashes, 0)} lavagens` : '—'}</td>
          <td class="revenue-only">${avgCost ? fmtBRL(avgCost) : '—'}</td>
          <td><span class="om-chip" data-tone="${c.ownerId ? 'blue' : 'neutral'}">${c.ownerId ? 'Suas máquinas' : 'Rede toda'}</span></td>
          <td style="text-align:right; white-space:nowrap;">
            ${c.editable ? `<button class="btn btn-outline om-btn-sm" data-sup-edit="${c.id}">Editar</button>
            <button class="btn btn-danger om-btn-sm" data-sup-delete="${c.id}" style="margin-left:4px;">Remover</button>` : '<span class="muted" style="font-size:12px;">—</span>'}
          </td>
        </tr>`;
    }).join('') : `<tr><td colspan="7" class="sup-empty-cell">Nenhum insumo cadastrado. ${this.isEmployee() ? 'Peça ao dono para cadastrar.' : 'Clique em "+ Novo insumo" para começar.'}</td></tr>`;

    // Histórico
    const visibleDevnos = new Set(machines.map(m => m.devno));
    const history = hist.filter(h => visibleDevnos.has(h.devno));
    document.getElementById('sup-history-count').textContent = history.length;
    const histBody = document.getElementById('sup-history-tbody');
    histBody.innerHTML = history.length ? history.map(h => `
      <tr>
        <td style="font-weight:600;">${escHtml(this.supplyMachineLabel(h.devno).name)}</td>
        <td>${escHtml(h.supplyName)}</td>
        <td class="muted">${fmtShortDate(h.installedAt)} – ${fmtShortDate(h.replacedAt)}</td>
        <td style="font-weight:600; font-variant-numeric:tabular-nums;">${fmtNum(h.washes, 0)}</td>
        <td class="muted">${h.consumptionPerWash != null ? `${fmtNum(h.consumptionPerWash, 3)} ${escHtml(h.unit)}` : '—'}</td>
        <td class="revenue-only">${h.price != null ? fmtBRL(h.price) : '—'}</td>
        <td class="revenue-only">${h.costPerWash != null ? fmtBRL(h.costPerWash) : '—'}</td>
        <td class="muted">${escHtml(h.replacedBy || '—')}</td>
      </tr>`).join('') : `<tr><td colspan="8" class="sup-empty-cell">As trocas registradas aparecem aqui, com quantas lavagens cada insumo rendeu.</td></tr>`;
  }

  // ==========================================
  // INDICAÇÕES
  // ==========================================
  async referralRequest(method, url, body) {
    const res = await fetch(`/api/v1/referrals${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
      body: body ? JSON.stringify(body) : undefined
    }).then(r => r.json());
    return res;
  }

  async loadReferrals() {
    try {
      const res = await this.referralRequest('GET', '');
      if (!res.success) return this.showToast(res.message || 'Não foi possível carregar as indicações.', 'err');
      this.referrals = res.data || [];
      this.fillReferralPartnerSelects();
      this.renderReferrals();
      this.loadReferralPaySummary();
      this.loadReferralPayouts();
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
  }

  referralPartners() {
    return [...new Set((this.referrals || []).map(r => r.partner).filter(Boolean))].sort();
  }

  fillReferralPartnerSelects() {
    const partners = this.referralPartners();
    const opts = (allLabel) => `<option value="">${allLabel}</option>` + partners.map(p => `<option value="${escHtml(p)}">${escHtml(p)}</option>`).join('');
    const pay = document.getElementById('ref-pay-partner');
    if (pay) {
      const keep = this.refPay?.partner ?? (partners.find(p => /\bFAN\b/.test(p)) || '');
      pay.innerHTML = opts('Todos os parceiros');
      pay.value = partners.includes(keep) ? keep : '';
      this.refPay.partner = pay.value;
    }
    const filter = document.getElementById('ref-filter-partner');
    if (filter) {
      const keep = filter.value;
      filter.innerHTML = opts('Todos os parceiros') + '<option value="__none__">Sem parceiro</option>';
      filter.value = keep && (partners.includes(keep) || keep === '__none__') ? keep : '';
    }
    const dl = document.getElementById('ref-partner-list');
    if (dl) dl.innerHTML = partners.map(p => `<option value="${escHtml(p)}"></option>`).join('');
  }

  renderReferrals() {
    const tbody = document.getElementById('referrals-tbody');
    if (!tbody) return;
    const all = this.referrals || [];
    const q = (document.getElementById('ref-search')?.value || '').trim().toLowerCase();
    const partner = document.getElementById('ref-filter-partner')?.value || '';
    const list = all.filter(r => {
      if (partner === '__none__' ? r.partner : partner && r.partner !== partner) return false;
      return !q || r.code.toLowerCase().includes(q) || String(r.name || '').toLowerCase().includes(q);
    });
    const countEl = document.getElementById('referrals-count');
    if (countEl) countEl.textContent = list.length === all.length ? `${all.length} código(s)` : `${list.length} de ${all.length}`;
    if (!all.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="sup-empty-cell">Nenhum código ainda. Clique em “+ Novo código” para criar o primeiro.</td></tr>';
      return;
    }
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="sup-empty-cell">Nenhum código encontrado com esse filtro.</td></tr>';
      return;
    }
    const admin = this.isAdminUser();
    tbody.innerHTML = list.map(r => {
      const code = escHtml(r.code);
      const usage = r.maxUsages > 0 ? `${r.currentUsages || 0} / ${r.maxUsages}` : `${r.currentUsages || 0}`;
      const machines = r.allowedTotems?.length ? `Máquinas: ${escHtml(r.allowedTotems.join(', '))}` : '';
      const owner = admin ? (r.ownerName ? `Dono: ${escHtml(r.ownerName)}` : 'Rede (admin)') : '';
      const sub = [owner, machines].filter(Boolean).join(' · ');
      const reward = r.rewardCents > 0
        ? `<div style="font-weight:700; font-variant-numeric:tabular-nums;">${fmtBRL(r.rewardCents / 100)}</div>${r.partner ? `<span class="ref-partner-chip">${escHtml(r.partner)}</span>` : ''}`
        : (r.partner ? `<span class="ref-partner-chip">${escHtml(r.partner)}</span>` : '—');
      return `<tr>
        <td><span class="coupon-code-pill" data-ref-qr="${code}" title="Ver QR Code">${ICONS.ticket} ${code}</span></td>
        <td><div style="font-weight:600;">${escHtml(r.name)}</div>${sub ? `<div class="coupon-owner">${sub}</div>` : ''}</td>
        <td>${reward}</td>
        <td>${r.discountPercent ? `${r.discountPercent}%` : '—'}</td>
        <td style="font-variant-numeric:tabular-nums;">${usage}</td>
        <td><span class="coupon-status-chip ${r.active === false ? 'exhausted' : 'active'}">${r.active === false ? 'Desativado' : 'Ativo'}</span></td>
        <td style="text-align:right;">
          <div class="coupon-actions-row">
            <button class="btn-coupon-qr" data-ref-qr="${code}">QR Code</button>
            <button class="btn-coupon-edit" data-ref-edit="${code}">Editar</button>
            <button class="btn-coupon-delete" data-ref-del="${code}" title="Excluir">${ICONS.trash}</button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  openReferralModal(referral = null) {
    this.editingReferral = referral ? referral.code : null;
    document.getElementById('referral-modal-title').textContent = referral ? 'Editar código de indicação' : 'Novo código de indicação';
    const codeEl = document.getElementById('ref-code');
    codeEl.value = referral?.code || '';
    codeEl.disabled = Boolean(referral);
    document.getElementById('ref-name').value = referral?.name || '';
    document.getElementById('ref-discount').value = referral?.discountPercent ?? 0;
    document.getElementById('ref-max').value = referral?.maxUsages ?? 0;
    document.getElementById('ref-partner').value = referral?.partner || '';
    document.getElementById('ref-reward').value = ((referral?.rewardCents || 0) / 100).toFixed(2);
    document.getElementById('ref-active').checked = referral ? referral.active !== false : true;
    document.getElementById('ref-error').style.display = 'none';

    const sel = document.getElementById('ref-totems');
    const chosen = new Set(referral?.allowedTotems || []);
    sel.innerHTML = (this.stations || []).map(s =>
      `<option value="${escHtml(s.devno)}" ${chosen.has(String(s.devno).toUpperCase()) ? 'selected' : ''}>${escHtml(s.nome || s.devno)} (${escHtml(s.devno)})</option>`).join('');

    const ownerSel = document.getElementById('ref-owner');
    if (ownerSel && this.isAdminUser()) {
      const owners = (this.state.users || []).filter(u => u.role === 'OWNER');
      ownerSel.innerHTML = '<option value="">Rede (só o admin vê)</option>' + owners
        .map(u => `<option value="${escHtml(u.id)}">${escHtml(u.responsible_name || u.company_name || u.username)}</option>`).join('');
      ownerSel.value = referral?.ownerId || '';
    }
    this.openModal('referral-modal');
  }

  // ---------- Pagamento de indicações (janelas) ----------
  // Período do repasse em datas locais; `to` exclusivo (meia-noite do dia seguinte)
  referralPayRange(kind) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (kind === 'week') {
      const monday = new Date(y, m, d - ((now.getDay() + 6) % 7));
      return { from: monday, to: new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7) };
    }
    if (kind === 'month') return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1) };
    if (kind === 'prevmonth') return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1) };
    // quinzena: 1–15 ou 16–fim do mês
    return d <= 15 ? { from: new Date(y, m, 1), to: new Date(y, m, 16) } : { from: new Date(y, m, 16), to: new Date(y, m + 1, 1) };
  }

  setReferralPayPeriod(kind) {
    this.refPay.kind = kind;
    document.querySelectorAll('#ref-pay-period button').forEach(b => b.classList.toggle('active', b.dataset.rp === kind));
    if (kind !== 'custom') {
      const { from, to } = this.referralPayRange(kind);
      this.refPay.from = from;
      this.refPay.to = to;
      document.getElementById('ref-pay-from').value = toISODateLocal(from);
      document.getElementById('ref-pay-to').value = toISODateLocal(new Date(to.getFullYear(), to.getMonth(), to.getDate() - 1));
    }
  }

  readReferralPayInputs() {
    const from = parseISODateLocal(document.getElementById('ref-pay-from').value);
    const toIncl = parseISODateLocal(document.getElementById('ref-pay-to').value);
    if (!from || !toIncl || toIncl < from) return null;
    this.refPay.from = from;
    this.refPay.to = new Date(toIncl.getFullYear(), toIncl.getMonth(), toIncl.getDate() + 1);
    return this.refPay;
  }

  async fetchReferralSummary({ from, to, partner, devnos }) {
    const qs = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    if (partner) qs.set('partner', partner);
    if (devnos) qs.set('devnos', devnos.join(','));
    const res = await fetch(`/api/v1/referral-payouts/summary?${qs}`, { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
    if (!res.success) throw new Error(res.message || 'Não foi possível calcular as indicações.');
    return res.data;
  }

  async loadReferralPaySummary() {
    const tbody = document.getElementById('ref-pay-tbody');
    if (!tbody || !this.readReferralPayInputs()) return;
    const seq = (this.refPaySeq = (this.refPaySeq || 0) + 1);
    try {
      const data = await this.fetchReferralSummary(this.refPay);
      if (seq !== this.refPaySeq) return; // resposta de um filtro antigo
      this.refPaySummary = data;
      document.getElementById('ref-pay-uses').textContent = data.totalUses;
      document.getElementById('ref-pay-total').textContent = fmtBRL(data.totalCents / 100);
      document.getElementById('ref-pay-people').textContent = data.referrersWithUses;
      const rows = data.items.filter(i => i.uses > 0);
      tbody.innerHTML = rows.length ? rows.map(i => `<tr>
          <td style="font-family:var(--font-num); font-weight:700;">${escHtml(i.code)}</td>
          <td>${escHtml(i.name)}${i.partner && !this.refPay.partner ? ` <span class="ref-partner-chip">${escHtml(i.partner)}</span>` : ''}</td>
          <td style="text-align:right; font-variant-numeric:tabular-nums;">${i.uses}</td>
          <td style="text-align:right; font-variant-numeric:tabular-nums; font-weight:700;">${fmtBRL(i.amountCents / 100)}</td>
        </tr>`).join('')
        : '<tr><td colspan="4" class="sup-empty-cell">Nenhuma indicação usada neste período.</td></tr>';
    } catch (err) {
      if (seq === this.refPaySeq) tbody.innerHTML = `<tr><td colspan="4" class="sup-empty-cell">${escHtml(err.message)}</td></tr>`;
    }
  }

  async loadReferralPayouts() {
    try {
      const res = await fetch('/api/v1/referral-payouts', { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (!res.success) return;
      this.referralPayouts = res.data || [];
      this.renderReferralPayouts();
    } catch (_) { /* a lista de códigos já avisou se o servidor caiu */ }
  }

  renderReferralPayouts() {
    const tbody = document.getElementById('ref-payouts-tbody');
    if (!tbody) return;
    const list = this.referralPayouts || [];
    const pending = list.filter(p => p.status !== 'PAID');
    document.getElementById('ref-payouts-count').textContent = list.length
      ? `${list.length} registrada(s) · ${pending.length} a pagar (${fmtBRL(pending.reduce((s, p) => s + p.totalCents, 0) / 100)})`
      : '0 registradas';
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="sup-empty-cell">Nenhuma janela registrada. Escolha o período acima e clique em “Registrar janela de pagamento”.</td></tr>';
      return;
    }
    const day = (iso) => new Date(iso).toLocaleDateString('pt-BR');
    tbody.innerHTML = list.map(p => {
      const id = escHtml(p.id);
      const paid = p.status === 'PAID';
      return `<tr>
        <td><div style="font-weight:600;">${day(p.from)} a ${day(new Date(p.to) - 1)}</div><div class="coupon-owner">${p.label ? escHtml(p.label) + ' · ' : ''}${id}</div></td>
        <td>${p.partner ? `<span class="ref-partner-chip">${escHtml(p.partner)}</span>` : 'Todos'}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;">${p.totalUses}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums; font-weight:700;">${fmtBRL(p.totalCents / 100)}</td>
        <td>${paid ? `<span class="ref-status-paid">Pago</span><div class="coupon-owner">${day(p.paidAt)}${p.paidBy ? ` · ${escHtml(p.paidBy)}` : ''}</div>` : '<span class="ref-status-pending">A pagar</span>'}</td>
        <td style="text-align:right;">
          <div class="coupon-actions-row">
            <button class="btn-coupon-qr" data-payout-pdf="${id}">PDF</button>
            <button class="btn-coupon-qr" data-payout-xlsx="${id}">Excel</button>
            <button class="btn-coupon-edit" data-payout-paid="${id}" data-paid="${paid ? '0' : '1'}">${paid ? 'Desfazer' : 'Marcar paga'}</button>
            <button class="btn-coupon-delete" data-payout-del="${id}" title="Excluir">${ICONS.trash}</button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  // Dados no formato do relatório: prévia do período atual ou janela congelada
  referralReportData(payout = null) {
    if (payout) return { from: payout.from, to: payout.to, partner: payout.partner, items: payout.items, totalUses: payout.totalUses, totalCents: payout.totalCents };
    return this.refPaySummary;
  }

  openReferralReport(payout = null) {
    const data = this.referralReportData(payout);
    if (!data) return this.showToast('Aguarde o cálculo do período.', 'warn');
    const html = CpxReferralReport.renderHTML(data, {
      payout,
      generatedBy: this.currentUser?.responsible_name || this.currentUser?.username,
      autoPrint: false
    });
    const w = window.open('', '_blank');
    if (!w) return this.showToast('O navegador bloqueou a nova janela. Permita pop-ups para este site.', 'err');
    w.document.write(html);
    w.document.close();
  }

  async downloadReferralSheet(payout = null) {
    const data = this.referralReportData(payout);
    if (!data) return this.showToast('Aguarde o cálculo do período.', 'warn');
    const day = (iso) => new Date(iso).toLocaleDateString('pt-BR');
    const lastDay = new Date(new Date(data.to) - 1);
    const partner = data.partner || 'Todos';
    const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const fileBase = `indicacoes-${slug(partner)}-${toISODateLocal(new Date(data.from))}_a_${toISODateLocal(lastDay)}`;
    // Janela congelada só guarda quem teve uso; a prévia lista todos os códigos (inclusive zerados)
    const rows = CpxReferralReport.sortItems(data.items, 'uses');
    const head = ['Código', 'Indicador', 'Indicações', 'Valor por indicação (R$)', 'Valor a pagar (R$)'];
    const body = rows.map(i => [i.code, i.name, i.uses, (i.rewardCents || 0) / 100, i.amountCents / 100]);
    try {
      const XLSX = await this.loadSheetJS();
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([head, ...body, ['TOTAL', '', data.totalUses, '', data.totalCents / 100]]);
      for (let r = 1; r <= body.length + 1; r++) {
        [3, 4].forEach(c => { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === 'n') cell.z = '"R$" #,##0.00'; });
      }
      ws['!cols'] = [{ wch: 10 }, { wch: 34 }, { wch: 12 }, { wch: 22 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, ws, 'Repasse');
      const resumo = XLSX.utils.aoa_to_sheet([
        ['Relatório de indicações', partner],
        ['Período', `${day(data.from)} a ${day(lastDay)}`],
        ['Situação', payout ? (payout.status === 'PAID' ? `Pago em ${day(payout.paidAt)}` : 'A pagar') : 'Prévia (janela não registrada)'],
        ...(payout ? [['Janela', payout.id]] : []),
        ['Indicações', data.totalUses],
        ['Indicadores com uso', rows.filter(i => i.uses > 0).length],
        ['Total a pagar (R$)', data.totalCents / 100],
        ['Gerado em', new Date().toLocaleString('pt-BR')]
      ]);
      resumo['!cols'] = [{ wch: 22 }, { wch: 36 }];
      XLSX.utils.book_append_sheet(wb, resumo, 'Resumo');
      XLSX.writeFile(wb, `${fileBase}.xlsx`);
      this.showToast('Planilha de indicações baixada.');
    } catch (_) {
      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const money = (v) => Number(v).toFixed(2).replace('.', ',');
      const lines = [head.map(cell).join(';'), ...body.map(b => [b[0], b[1], b[2], money(b[3]), money(b[4])].map(cell).join(';')),
        ['TOTAL', '', data.totalUses, '', money(data.totalCents / 100)].map(cell).join(';')];
      const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${fileBase}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      this.showToast('Planilha baixada em CSV (abre no Excel).', 'warn');
    }
  }

  async registerReferralPayout() {
    if (!this.readReferralPayInputs()) return this.showToast('Confira as datas do período.', 'warn');
    const { from, to, partner } = this.refPay;
    const day = (d) => d.toLocaleDateString('pt-BR');
    const total = this.refPaySummary ? fmtBRL(this.refPaySummary.totalCents / 100) : '';
    let msg = `Registrar a janela de pagamento de ${day(from)} a ${day(new Date(to - 1))}${partner ? ` (${partner})` : ''}?\n\nTotal agora: ${total}. Os valores ficam congelados.`;
    if (to > new Date()) msg += '\n\nAtenção: o período ainda não terminou — indicações feitas depois de agora não entram nesta janela.';
    if (!confirm(msg)) return;
    try {
      const res = await fetch('/api/v1/referral-payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: JSON.stringify({ from: from.toISOString(), to: to.toISOString(), partner })
      }).then(r => r.json());
      this.showToast(res.message || 'Não foi possível registrar.', res.success ? 'ok' : 'err');
      if (res.success) this.loadReferralPayouts();
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
  }

  // Card do dashboard: indicações do período e máquinas filtrados no topo da página
  async renderDashboardReferrals(start, end, devnos) {
    const card = document.getElementById('dash-referrals-card');
    if (!card) return;
    if (!this.can('couponsMaintenance')) { card.style.display = 'none'; return; }
    // O dashboard redesenha a cada evento ao vivo: só consulta de novo se o filtro mudou ou após 30 s
    const key = `${start.getTime()}|${Math.floor(end.getTime() / 60000)}|${devnos.join(',')}`;
    if (key === this.dashRefKey && Date.now() - (this.dashRefAt || 0) < 30000) return;
    this.dashRefKey = key;
    this.dashRefAt = Date.now();
    const seq = (this.dashRefSeq = (this.dashRefSeq || 0) + 1);
    let data;
    try {
      data = await this.fetchReferralSummary({ from: start, to: end, devnos });
    } catch (_) { return; }
    if (seq !== this.dashRefSeq) return;
    if (!data.items.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    document.getElementById('dash-ref-uses').textContent = data.totalUses;
    document.getElementById('dash-ref-total').textContent = fmtBRL(data.totalCents / 100);
    document.getElementById('dash-ref-people').textContent = `${data.referrersWithUses} de ${data.items.length}`;
    const top = data.items.filter(i => i.uses > 0).slice(0, 10);
    const max = Math.max(...top.map(i => i.uses), 1);
    document.getElementById('dash-ref-ranking').innerHTML = top.length ? top.map(i => `
      <div class="ref-rank-row">
        <div class="top"><span>${escHtml(i.name)}</span><span>${i.uses} · ${fmtBRL(i.amountCents / 100)}</span></div>
        <div class="bar"><i style="width:${Math.max(6, Math.round(i.uses / max * 100))}%"></i></div>
        <div class="meta">Código ${escHtml(i.code)}${i.partner ? ` · ${escHtml(i.partner)}` : ''}</div>
      </div>`).join('')
      : '<div class="ref-empty">Nenhuma indicação usada no período selecionado.</div>';
  }

  setupReferrals() {
    const page = document.getElementById('page-referrals');
    if (!page) return;
    document.getElementById('btn-open-new-referral').addEventListener('click', () => this.openReferralModal());

    this.refPay = { kind: 'fortnight', partner: undefined, from: null, to: null };
    this.setReferralPayPeriod('fortnight');
    document.getElementById('ref-pay-period').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rp]');
      if (!b) return;
      this.setReferralPayPeriod(b.dataset.rp);
      if (b.dataset.rp === 'custom') document.getElementById('ref-pay-from').focus();
      else this.loadReferralPaySummary();
    });
    ['ref-pay-from', 'ref-pay-to'].forEach(id => document.getElementById(id).addEventListener('change', () => {
      this.setReferralPayPeriod('custom');
      this.loadReferralPaySummary();
    }));
    document.getElementById('ref-pay-partner').addEventListener('change', (e) => {
      this.refPay.partner = e.target.value;
      this.loadReferralPaySummary();
    });
    document.getElementById('ref-pay-pdf').addEventListener('click', () => this.openReferralReport());
    document.getElementById('ref-pay-xlsx').addEventListener('click', () => this.downloadReferralSheet());
    document.getElementById('ref-pay-register').addEventListener('click', () => this.registerReferralPayout());
    document.getElementById('ref-search').addEventListener('input', () => this.renderReferrals());
    document.getElementById('ref-filter-partner').addEventListener('change', () => this.renderReferrals());
    document.getElementById('dash-referrals-open')?.addEventListener('click', () => this.switchPage('referrals'));

    document.getElementById('ref-payouts-tbody').addEventListener('click', async (e) => {
      const t = e.target.closest('[data-payout-pdf],[data-payout-xlsx],[data-payout-paid],[data-payout-del]');
      if (!t) return;
      const id = t.dataset.payoutPdf || t.dataset.payoutXlsx || t.dataset.payoutPaid || t.dataset.payoutDel;
      const payout = (this.referralPayouts || []).find(p => p.id === id);
      if (!payout) return;
      if (t.dataset.payoutPdf) return this.openReferralReport(payout);
      if (t.dataset.payoutXlsx) return this.downloadReferralSheet(payout);
      let res;
      try {
        if (t.dataset.payoutPaid) {
          res = await fetch(`/api/v1/referral-payouts/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({ paid: t.dataset.paid === '1' })
          }).then(r => r.json());
        } else {
          if (!confirm('Excluir esta janela de pagamento?\n\nAs indicações do período voltam a poder ser registradas em outra janela.')) return;
          res = await fetch(`/api/v1/referral-payouts/${encodeURIComponent(id)}`, {
            method: 'DELETE', headers: { 'Authorization': `Bearer ${this.token}` }
          }).then(r => r.json());
        }
      } catch (_) { res = null; }
      this.showToast(res?.message || 'Falha na comunicação com o servidor.', res?.success ? 'ok' : 'err');
      if (res?.success) this.loadReferralPayouts();
    });

    page.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-ref-qr],[data-ref-edit],[data-ref-del]');
      if (!t) return;
      if (t.dataset.refQr) {
        const code = t.dataset.refQr;
        this.currentReferralQr = code;
        document.getElementById('referral-qr-title').textContent = `QR Code — ${code}`;
        document.getElementById('referral-qr-img').src = `/api/v1/referrals/${encodeURIComponent(code)}/qrcode.png?size=400&t=${Date.now()}`;
        this.openModal('referral-qr-modal');
      } else if (t.dataset.refEdit) {
        this.openReferralModal((this.referrals || []).find(r => r.code === t.dataset.refEdit));
      } else if (t.dataset.refDel) {
        if (!confirm(`Excluir o código ${t.dataset.refDel}?\n\nO histórico de usos dele também será apagado.`)) return;
        const res = await this.referralRequest('DELETE', `/${encodeURIComponent(t.dataset.refDel)}`).catch(() => null);
        this.showToast(res?.message || 'Falha na comunicação com o servidor.', res?.success ? 'ok' : 'err');
        if (res?.success) this.loadReferrals();
      }
    });

    document.getElementById('referral-qr-download').addEventListener('click', () => {
      if (!this.currentReferralQr) return;
      const a = document.createElement('a');
      a.href = `/api/v1/referrals/${encodeURIComponent(this.currentReferralQr)}/qrcode.png?size=600`;
      a.download = `CAPAXERO_INDICACAO_${this.currentReferralQr}.png`;
      document.body.appendChild(a); a.click(); a.remove();
    });

    document.getElementById('form-referral').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('ref-error');
      err.style.display = 'none';
      const body = {
        code: document.getElementById('ref-code').value.trim(),
        name: document.getElementById('ref-name').value.trim(),
        discountPercent: Number(document.getElementById('ref-discount').value) || 0,
        maxUsages: Number(document.getElementById('ref-max').value) || 0,
        partner: document.getElementById('ref-partner').value.trim(),
        rewardCents: Math.round((Number(document.getElementById('ref-reward').value) || 0) * 100),
        active: document.getElementById('ref-active').checked,
        allowedTotems: [...document.getElementById('ref-totems').selectedOptions].map(o => o.value)
      };
      if (this.isAdminUser()) body.ownerId = document.getElementById('ref-owner').value || null;
      if (!body.code || !body.name) { err.textContent = 'Informe o código e quem indica.'; err.style.display = 'block'; return; }
      try {
        const res = await this.referralRequest('POST', '', body);
        if (!res.success) { err.textContent = res.message || 'Não foi possível salvar.'; err.style.display = 'block'; return; }
        this.showToast(res.message);
        this.closeModal('referral-modal');
        this.loadReferrals();
      } catch (_) {
        err.textContent = 'Falha na comunicação com o servidor.'; err.style.display = 'block';
      }
    });
  }

  setupSupplies() {
    const page = document.getElementById('page-insumos');
    if (!page) return;

    document.addEventListener('click', (e) => {
      const closer = e.target.closest('[data-close-modal]');
      if (closer) this.closeModal(closer.dataset.closeModal);
    });

    document.getElementById('btn-supplies-refresh').addEventListener('click', () => this.loadSupplies());
    document.getElementById('btn-supply-install').addEventListener('click', () => this.openSupplyInstallModal());
    document.getElementById('btn-supply-new').addEventListener('click', () => this.openSupplyModal());

    page.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.supAdd) return this.openSupplyInstallModal({ devno: t.dataset.supAdd });
      if (t.dataset.supReplace) {
        const inst = this.supplies?.machines.flatMap(m => m.installs).find(i => i.id === t.dataset.supReplace);
        if (inst) this.openSupplyInstallModal({ devno: inst.devno, supplyId: inst.supplyId });
        return;
      }
      if (t.dataset.supEdit) return this.openSupplyModal(this.supplies?.catalog.find(c => c.id === t.dataset.supEdit));
      if (t.dataset.supRemove) {
        const inst = this.supplies?.machines.flatMap(m => m.installs).find(i => i.id === t.dataset.supRemove);
        if (!inst || !confirm(`Retirar "${inst.supplyName}" desta máquina?\n\nO contador (${inst.washes} lavagens) vai para o histórico e para de contar.`)) return;
        return this.supplyRequest('POST', `/installs/${encodeURIComponent(inst.id)}/remove`);
      }
      if (t.dataset.supDelete) {
        const sup = this.supplies?.catalog.find(c => c.id === t.dataset.supDelete);
        if (!sup || !confirm(`Remover "${sup.name}" do catálogo?\n\nEle deixa de ser contado nas máquinas, mas o histórico de trocas é mantido.`)) return;
        return this.supplyRequest('DELETE', `/${encodeURIComponent(sup.id)}`);
      }
    });

    // Cadastro / edição do catálogo
    document.getElementById('form-supply').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        name: document.getElementById('sup-name').value.trim(),
        unit: document.getElementById('sup-unit').value,
        packageSize: parseBRNumber(document.getElementById('sup-package').value),
        price: parseBRNumber(document.getElementById('sup-price').value)
      };
      const err = document.getElementById('sup-error');
      if (!body.name) { err.textContent = 'Informe o nome do insumo.'; err.style.display = 'block'; return; }
      const ok = await this.supplyRequest(this.editingSupplyId ? 'PUT' : 'POST', this.editingSupplyId ? `/${encodeURIComponent(this.editingSupplyId)}` : '', body, err);
      if (ok) this.closeModal('supply-modal');
    });

    // Colocar / trocar insumo
    const selMachine = document.getElementById('sup-inst-machine');
    const selSupply = document.getElementById('sup-inst-supply');
    const syncInstallForm = (fillDefaults) => {
      const sup = this.supplies?.catalog.find(c => c.id === selSupply.value);
      const current = this.supplies?.machines.find(m => m.devno === selMachine.value)?.installs.find(i => i.supplyId === selSupply.value);
      document.getElementById('sup-inst-unit').textContent = sup ? `(${sup.unit})` : '';
      if (fillDefaults && sup) {
        document.getElementById('sup-inst-qty').value = sup.packageSize != null ? String(sup.packageSize).replace('.', ',') : '';
        document.getElementById('sup-inst-price').value = sup.price != null ? sup.price.toFixed(2).replace('.', ',') : '';
      }
      const note = document.getElementById('sup-inst-replace');
      note.hidden = !current;
      if (current) note.innerHTML = `<b>Isto registra uma troca.</b> O ${escHtml(current.supplyName)} atual fez <b>${fmtNum(current.washes, 0)} lavage${current.washes === 1 ? 'm' : 'ns'}</b> desde ${fmtShortDate(current.installedAt)} e vai para o histórico.`;
      document.getElementById('sup-inst-title').textContent = current ? 'Trocar insumo' : 'Colocar insumo';
      document.getElementById('sup-inst-save').textContent = current ? 'Registrar troca' : 'Confirmar';
    };
    selMachine.addEventListener('change', () => syncInstallForm(false));
    selSupply.addEventListener('change', () => syncInstallForm(true));
    this._syncSupplyInstallForm = syncInstallForm;

    document.getElementById('form-supply-install').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = document.getElementById('sup-inst-error');
      if (!selMachine.value || !selSupply.value) { err.textContent = 'Escolha a máquina e o insumo.'; err.style.display = 'block'; return; }
      const ok = await this.supplyRequest('POST', '/install', {
        devno: selMachine.value,
        supplyId: selSupply.value,
        quantity: parseBRNumber(document.getElementById('sup-inst-qty').value),
        price: parseBRNumber(document.getElementById('sup-inst-price').value),
        notes: document.getElementById('sup-inst-notes').value.trim()
      }, err);
      if (ok) this.closeModal('supply-install-modal');
    });
  }

  // Chamada à API de insumos; recarrega a aba no sucesso. Devolve true/false.
  async supplyRequest(method, url, body, errBox) {
    if (errBox) errBox.style.display = 'none';
    try {
      const res = await fetch(`/api/v1/admin/supplies${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: body ? JSON.stringify(body) : undefined
      }).then(r => r.json());
      if (!res.success) {
        if (errBox) { errBox.textContent = res.message || 'Não foi possível salvar.'; errBox.style.display = 'block'; }
        else this.showToast(res.message || 'Não foi possível concluir.', 'err');
        return false;
      }
      this.showToast(res.message || 'Pronto.');
      await this.loadSupplies();
      return true;
    } catch (_) {
      if (errBox) { errBox.textContent = 'Falha na comunicação com o servidor.'; errBox.style.display = 'block'; }
      else this.showToast('Falha na comunicação com o servidor.', 'err');
      return false;
    }
  }

  openSupplyModal(supply = null) {
    this.editingSupplyId = supply?.id || null;
    document.getElementById('supply-modal-title').textContent = supply ? 'Editar insumo' : 'Novo insumo';
    document.getElementById('sup-name').value = supply?.name || '';
    document.getElementById('sup-unit').value = supply?.unit || 'L';
    document.getElementById('sup-package').value = supply?.packageSize != null ? String(supply.packageSize).replace('.', ',') : '';
    document.getElementById('sup-price').value = supply?.price != null ? supply.price.toFixed(2).replace('.', ',') : '';
    document.getElementById('sup-error').style.display = 'none';
    this.openModal('supply-modal');
    setTimeout(() => document.getElementById('sup-name').focus(), 50);
  }

  openSupplyInstallModal({ devno = '', supplyId = '' } = {}) {
    const data = this.supplies || { catalog: [], machines: [] };
    const catalog = data.catalog.filter(c => c.active);
    if (!catalog.length) {
      this.showToast(this.isEmployee() ? 'Nenhum insumo cadastrado. Peça ao dono para cadastrar.' : 'Cadastre um insumo no catálogo primeiro.', 'warn');
      if (!this.isEmployee()) this.openSupplyModal();
      return;
    }
    const selMachine = document.getElementById('sup-inst-machine');
    const selSupply = document.getElementById('sup-inst-supply');
    selMachine.innerHTML = `<option value="">Selecione a máquina…</option>` + data.machines.map(m => {
      const { name, local } = this.supplyMachineLabel(m.devno);
      return `<option value="${escHtml(m.devno)}">${escHtml(name)}${local ? ` — ${escHtml(local)}` : ''}</option>`;
    }).join('');
    selSupply.innerHTML = `<option value="">Selecione o insumo…</option>` + catalog.map(c => `<option value="${c.id}">${escHtml(c.name)}</option>`).join('');
    selMachine.value = devno;
    selSupply.value = supplyId;
    document.getElementById('sup-inst-notes').value = '';
    document.getElementById('sup-inst-qty').value = '';
    document.getElementById('sup-inst-price').value = '';
    document.getElementById('sup-inst-error').style.display = 'none';
    this._syncSupplyInstallForm?.(true);
    this.openModal('supply-install-modal');
  }

  openOMCommentsModal(id) {
    const om = (this.oms || []).find(o => o.id === id);
    if (!om) return;

    this.activeOMCommentId = id;
    const station = this.stations.find(s => s.devno === om.devno);

    const subtitle = document.getElementById('om-comments-subtitle');
    if (subtitle) subtitle.textContent = `${om.totemName || station?.nome || om.devno} — ${station?.local || 'Local não informado'}`;

    const list = document.getElementById('om-comments-list');
    if (list) {
      const comments = om.comments || [];
      list.innerHTML = comments.length === 0
        ? `<div style="text-align:center; padding:14px; color:var(--text-muted); font-size:12.5px;">Nenhum comentário ainda.</div>`
        : comments.map(c => `
          <div style="background:rgba(var(--ink-rgb),.04); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="display:flex; justify-content:space-between; gap:10px; margin-bottom:4px;">
              <span style="font-size:12px; font-weight:700; color:var(--orange);">${c.author}</span>
              <span style="font-size:10.5px; color:var(--text-dim); font-family:var(--font-num);">${new Date(c.timestamp).toLocaleString()}</span>
            </div>
            <div style="font-size:12.5px; color:var(--text); white-space:pre-wrap;">${c.text}</div>
          </div>
        `).join('');
    }

    const textarea = document.getElementById('om-comment-text');
    if (textarea) textarea.value = '';

    this.openModal('om-comments-modal');
  }

  // --- 3. DASHBOARD GERAL ---
  renderDashboard() {
    // Filtra as transações reais dentro do período selecionado (Hoje / 7 dias / 30 dias / Mês)
    const { start, end } = this.getDashboardDateRange();
    const filteredStations = this.getFilteredStations();
    const filteredDevnos = new Set(filteredStations.map(s => s.devno));
    this.renderDashboardReferrals(start, end, [...filteredDevnos]);
    const txsPeriod = (this.transactions || []).filter(t => {
      if (t.status && t.status !== 'APPROVED') return false;
      if (!filteredDevnos.has(t.devno)) return false;
      const d = new Date(t.timestamp);
      return d >= start && d < end;
    });

    const totalRev = txsPeriod.reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const totalCyc = txsPeriod.length;
    const activeTotems = filteredStations.filter(s => s.status === 'IDLE' || s.status === 'CLEANING').length;
    const openOmsList = (this.oms || []).filter(o => !o.resolved);
    const openOms = openOmsList.length;

    const elTotalRev = document.getElementById('dash-total-revenue');
    const elTotalCycles = document.getElementById('dash-total-cycles');
    const elActiveTotems = document.getElementById('dash-active-totems-count');
    const elOpenOms = document.getElementById('dash-open-oms-count');
    const elPeriodTotal = document.getElementById('dash-chart-period-total');
    const elOmsCountHead = document.getElementById('dash-oms-count');

    if (elTotalRev) elTotalRev.textContent = fmtBRL(totalRev);
    if (elTotalCycles) elTotalCycles.textContent = totalCyc;
    if (elActiveTotems) elActiveTotems.innerHTML = `${activeTotems}<span style="color:var(--text-muted)">/${filteredStations.length}</span>`;
    if (elOpenOms) elOpenOms.textContent = openOms;
    if (elOmsCountHead) elOmsCountHead.textContent = `${openOms} em aberto`;
    if (elPeriodTotal) elPeriodTotal.textContent = `${fmtBRL(totalRev)} no período`;

    // 1. Gráficos SVG & Eixos Y dinâmicos — Faturamento & Ciclos agregados por dia
    const dayMs = 24 * 60 * 60 * 1000;
    const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const totalsByDay = {};
    const cyclesByDay = {};
    txsPeriod.forEach(t => {
      const d = new Date(t.timestamp);
      const k = dayKey(d);
      totalsByDay[k] = (totalsByDay[k] || 0) + (Number(t.amount) || 0);
      cyclesByDay[k] = (cyclesByDay[k] || 0) + 1;
    });

    const renderEnd = new Date(Math.min(end.getTime() - 1, Date.now()));
    const dayList = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const lastDay = new Date(renderEnd.getFullYear(), renderEnd.getMonth(), renderEnd.getDate());
    while (cursor <= lastDay) {
      dayList.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    if (dayList.length === 0) dayList.push(new Date(start));
    if (dayList.length === 1) dayList.unshift(new Date(dayList[0].getTime() - dayMs));

    const dias = dayList.map(d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`);
    const W = 720, H = 210, pad = 8;
    const px = i => pad + i * (W - pad * 2) / (dayList.length - 1);

    // --- 1A. GRÁFICO DE FATURAMENTO (R$) ---
    const serieRaw = dayList.map(d => totalsByDay[dayKey(d)] || 0);
    const maxS = Math.max(...serieRaw, 10);
    const minS = 0;
    const py = v => H - 14 - (v - minS) / (maxS - minS || 1) * (H - 40);
    const pts = serieRaw.map((v, i) => ({ x: px(i), y: py(v), v, label: dias[i] }));
    const dotR = pts.length > 31 ? 1.8 : 3.5;

    let linePath = '';
    pts.forEach((p, i) => {
      if (!i) { linePath += `M${p.x},${p.y}`; return; }
      const q = pts[i - 1], cx = (q.x + p.x) / 2;
      linePath += ` C${cx},${q.y} ${cx},${p.y} ${p.x},${p.y}`;
    });
    const areaPath = linePath + ` L${pts[pts.length - 1].x},${H} L${pts[0].x},${H} Z`;

    const elSvgLine = document.getElementById('dash-svg-line');
    const elSvgArea = document.getElementById('dash-svg-area');
    const elSvgGrid = document.getElementById('dash-svg-grid-lines');
    const elSvgPts = document.getElementById('dash-svg-points');
    const elXAxis = document.getElementById('dash-chart-x-axis');
    const elYAxis = document.getElementById('dash-chart-y-axis');

    if (elYAxis) {
      const steps = [1, 0.75, 0.5, 0.25, 0];
      const hasRev = serieRaw.some(v => v > 0);
      elYAxis.innerHTML = steps.map(pct => {
        if (!hasRev) return `<span>0</span>`;
        const val = minS + pct * (maxS - minS);
        return `<span>${val === 0 ? '0' : (val >= 1000 ? (val / 1000).toFixed(1) + 'k' : Math.round(val))}</span>`;
      }).join('');
    }

    if (elSvgLine) elSvgLine.setAttribute('d', linePath);
    if (elSvgArea) elSvgArea.setAttribute('d', areaPath);
    if (elSvgGrid) {
      elSvgGrid.innerHTML = [0, 0.25, 0.5, 0.75, 1].map(t => {
        const y = 14 + t * (H - 40);
        return `<line x1="0" x2="720" y1="${y}" y2="${y}" stroke-width="1" style="stroke:rgba(var(--ink-rgb),.06)"></line>`;
      }).join('');
    }
    if (elSvgPts) {
      elSvgPts.innerHTML = pts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${dotR}" stroke-width="${dotR > 2 ? 2 : 1.5}" style="fill:var(--surface); stroke:var(--green)"><title>${p.label}: ${fmtBRL(p.v)}</title></circle>`).join('');
    }
    const labelEvery = pts.length > 10 ? Math.ceil(pts.length / 8) : 1;
    // Mostra um rótulo a cada N dias e o último, se não colar no anterior
    const axisLabel = (label, i, total) => (i % labelEvery === 0 || (i === total - 1 && i % labelEvery >= labelEvery / 2)) ? label : '';
    if (elXAxis) {
      elXAxis.innerHTML = pts.map((p, i) => `<span>${axisLabel(p.label, i, pts.length)}</span>`).join('');
    }

    // --- 1B. GRÁFICO DE HISTÓRICO DE CICLOS (Volume) ---
    const serieCyclesRaw = dayList.map(d => cyclesByDay[dayKey(d)] || 0);
    const maxCycles = Math.max(...serieCyclesRaw, 5);
    const minCycles = 0;
    const pyCycles = v => H - 14 - (v - minCycles) / (maxCycles - minCycles || 1) * (H - 40);
    const ptsCycles = serieCyclesRaw.map((v, i) => ({ x: px(i), y: pyCycles(v), v, label: dias[i] }));

    let lineCyclesPath = '';
    ptsCycles.forEach((p, i) => {
      if (!i) { lineCyclesPath += `M${p.x},${p.y}`; return; }
      const q = ptsCycles[i - 1], cx = (q.x + p.x) / 2;
      lineCyclesPath += ` C${cx},${q.y} ${cx},${p.y} ${p.x},${p.y}`;
    });
    const areaCyclesPath = lineCyclesPath + ` L${ptsCycles[ptsCycles.length - 1].x},${H} L${ptsCycles[0].x},${H} Z`;

    const elCyclesSvgLine = document.getElementById('dash-cycles-svg-line');
    const elCyclesSvgArea = document.getElementById('dash-cycles-svg-area');
    const elCyclesSvgGrid = document.getElementById('dash-cycles-svg-grid-lines');
    const elCyclesSvgPts = document.getElementById('dash-cycles-svg-points');
    const elCyclesXAxis = document.getElementById('dash-cycles-chart-x-axis');
    const elCyclesYAxis = document.getElementById('dash-cycles-chart-y-axis');
    const elCyclesPeriodTotal = document.getElementById('dash-cycles-chart-period-total');

    if (elCyclesPeriodTotal) {
      elCyclesPeriodTotal.textContent = `${totalCyc} ${totalCyc === 1 ? 'ciclo' : 'ciclos'} no período`;
    }

    if (elCyclesYAxis) {
      const steps = [1, 0.75, 0.5, 0.25, 0];
      const hasCycles = serieCyclesRaw.some(v => v > 0);
      elCyclesYAxis.innerHTML = steps.map(pct => {
        if (!hasCycles) return `<span>0</span>`;
        const val = minCycles + pct * (maxCycles - minCycles);
        return `<span>${Math.round(val)}</span>`;
      }).join('');
    }

    if (elCyclesSvgLine) elCyclesSvgLine.setAttribute('d', lineCyclesPath);
    if (elCyclesSvgArea) elCyclesSvgArea.setAttribute('d', areaCyclesPath);
    if (elCyclesSvgGrid) {
      elCyclesSvgGrid.innerHTML = [0, 0.25, 0.5, 0.75, 1].map(t => {
        const y = 14 + t * (H - 40);
        return `<line x1="0" x2="720" y1="${y}" y2="${y}" stroke-width="1" style="stroke:rgba(var(--ink-rgb),.06)"></line>`;
      }).join('');
    }
    if (elCyclesSvgPts) {
      elCyclesSvgPts.innerHTML = ptsCycles.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${dotR}" stroke-width="${dotR > 2 ? 2 : 1.5}" style="fill:var(--surface); stroke:var(--blue)"><title>${p.label}: ${p.v} ciclo(s)</title></circle>`).join('');
    }
    if (elCyclesXAxis) {
      elCyclesXAxis.innerHTML = ptsCycles.map((p, i) => `<span>${axisLabel(p.label, i, ptsCycles.length)}</span>`).join('');
    }

    // 2. Ranking por Máquina — faturamento real do período
    const elRankMaq = document.getElementById('dash-ranking-maquinas');
    if (elRankMaq) {
      const maqMap = {};
      txsPeriod.forEach(t => {
        if (!maqMap[t.devno]) {
          const st = this.stations.find(s => s.devno === t.devno);
          maqMap[t.devno] = { devno: t.devno, nome: st?.nome || t.totemName || t.devno, fat: 0 };
        }
        maqMap[t.devno].fat += Number(t.amount) || 0;
      });
      const sorted = Object.values(maqMap).sort((a, b) => b.fat - a.fat);
      if (sorted.length === 0) {
        elRankMaq.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px; padding:12px; text-align:center;">Nenhuma transação no período selecionado.</div>`;
      } else {
        const maxVal = sorted[0]?.fat || 1;
        elRankMaq.innerHTML = sorted.map((m, idx) => `
          <div class="rank-item">
            <div class="rank-row">
              <span class="rank-idx">${idx + 1}</span>
              <span class="rank-name">${m.nome}</span>
              <span class="rank-val">${fmtBRL(m.fat)}</span>
            </div>
            <div class="rank-bar-bg">
              <div class="rank-bar-fill" style="width:${m.fat > 0 ? Math.max(6, Math.round((m.fat / maxVal) * 100)) : 0}%;"></div>
            </div>
          </div>
        `).join('');
      }
    }

    // 3. Ranking por Dono — faturamento real e contagem de máquinas atribuídas
    const elRankDono = document.getElementById('dash-ranking-donos');
    if (elRankDono) {
      const donosMap = {};
      txsPeriod.forEach(t => {
        const st = this.stations.find(s => s.devno === t.devno);
        const nome = st?.dono || 'Desconhecido';
        if (!donosMap[nome]) donosMap[nome] = { name: nome, fat: 0, txCount: 0 };
        donosMap[nome].fat += Number(t.amount) || 0;
        donosMap[nome].txCount += 1;
      });

      Object.keys(donosMap).forEach(ownerName => {
        const ownedTotems = this.stations.filter(s => s.dono === ownerName || s.raw?.owner === ownerName);
        donosMap[ownerName].totemCount = ownedTotems.length;
      });

      const donosArr = Object.values(donosMap).sort((a, b) => b.fat - a.fat);
      if (donosArr.length === 0) {
        elRankDono.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px; padding:12px; text-align:center;">Nenhuma transação no período selecionado.</div>`;
      } else {
        const maxD = Math.max(...donosArr.map(d => d.fat), 1);
        elRankDono.innerHTML = donosArr.map(d => `
          <div class="rank-item">
            <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:5px;">
              <span style="color:var(--text-soft); font-weight:600;">${d.name}</span>
              <span style="font-family:var(--font-num); color:var(--accent-text); font-weight:700;">${fmtBRL(d.fat)}</span>
            </div>
            <div style="height:8px; border-radius:999px; background:rgba(var(--ink-rgb),.07); overflow:hidden;">
              <div style="height:100%; width:${d.fat > 0 ? Math.max(8, Math.round((d.fat / maxD) * 100)) : 0}%; background:linear-gradient(90deg,color-mix(in srgb, var(--accent) 55%, transparent),var(--accent)); border-radius:999px;"></div>
            </div>
            <div style="font-size:11px; color:var(--text-dim); margin-top:4px;">${d.totemCount || 1} máquina(s) · ${d.txCount} lavagem(ns)</div>
          </div>
        `).join('');
      }
    }

    // 4. Ciclos por Plano — dados reais extraídos das transações
    const elPlanoBars = document.getElementById('dash-ciclos-plano-bars');
    if (elPlanoBars) {
      let basicCount = 0, interCount = 0, advCount = 0;
      txsPeriod.forEach(t => {
        const m = String(t.modeLabel || t.mode || '').toUpperCase();
        if (m.includes('ADVANC') || m.includes('AVANÇ') || m.includes('AVANC')) advCount++;
        else if (m.includes('INTERMED') || m.includes('INTER')) interCount++;
        else basicCount++;
      });
      const totalModeCyc = basicCount + interCount + advCount;
      const maxModeCyc = Math.max(basicCount, interCount, advCount, 1);

      const plans = [
        { label: 'Básica', count: basicCount, color: 'var(--blue)' },
        { label: 'Intermediária', count: interCount, color: 'var(--indigo)' },
        { label: 'Avançada', count: advCount, color: 'var(--accent)' }
      ];

      elPlanoBars.innerHTML = plans.map(p => {
        const pct = totalModeCyc > 0 ? Math.round((p.count / totalModeCyc) * 100) : 0;
        const heightPct = (totalModeCyc > 0 && p.count > 0) ? Math.max(8, Math.round((p.count / maxModeCyc) * 100)) : 0;
        return `
          <div style="flex:1; display:flex; flex-direction:column; align-items:center; gap:8px; height:100%; justify-content:flex-end;">
            <div style="font-family:var(--font-num); font-size:12px; font-weight:700; color:var(--text);">${p.count} <span style="font-size:10.5px; color:var(--text-muted);">(${pct}%)</span></div>
            <div style="width:100%; max-width:54px; border-radius:6px 6px 0 0; background:${p.color}; height:${heightPct}%; transition:height .3s ease;"></div>
            <span style="font-size:11.5px; color:var(--text-soft); font-weight:600;">${p.label}</span>
          </div>
        `;
      }).join('');
    }

    // 4B. Formas de Pagamento — rosca proporcional ao faturamento (cupons/gratuidades ficam de fora)
    const elPayPie = document.getElementById('dash-payment-pie');
    const elPayLegend = document.getElementById('dash-payment-legend');
    if (elPayPie && elPayLegend) {
      const classifyPayment = (pm) => {
        const s = String(pm || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
        if (s.includes('PIX')) return 'pix';
        if (s.includes('DEBIT')) return 'debito';
        if (s.includes('CRED')) return 'credito';
        return null;
      };
      const payCats = [
        { key: 'pix', label: 'Pix', color: 'var(--green)', fat: 0, count: 0 },
        { key: 'credito', label: 'Crédito', color: 'var(--accent)', fat: 0, count: 0 },
        { key: 'debito', label: 'Débito', color: 'var(--blue)', fat: 0, count: 0 }
      ];
      txsPeriod.forEach(t => {
        const cat = payCats.find(c => c.key === classifyPayment(t.paymentMethod));
        if (!cat) return;
        cat.fat += Number(t.amount) || 0;
        cat.count += 1;
      });
      const payTotal = payCats.reduce((acc, c) => acc + c.fat, 0);
      const payCount = payCats.reduce((acc, c) => acc + c.count, 0);

      const elPayTotal = document.getElementById('dash-payment-total');
      if (elPayTotal) elPayTotal.textContent = `${fmtBRL(payTotal)} no período`;

      const cx = 100, cy = 100, r = 78, sw = 26;
      const center = `
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" style="fill:var(--text); font-family:var(--font-num); font-size:22px; font-weight:700;">${payCount}</text>
        <text x="${cx}" y="${cy + 16}" text-anchor="middle" style="fill:var(--text-muted); font-size:10.5px;">${payCount === 1 ? 'pagamento' : 'pagamentos'}</text>`;

      if (payTotal <= 0) {
        elPayPie.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${sw}" style="stroke:rgba(var(--ink-rgb),.07)"></circle>${center}`;
        elPayLegend.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px;">Nenhum pagamento no período selecionado.</div>`;
      } else {
        const pt = (a) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
        let angle = -Math.PI / 2;
        const slices = payCats.filter(c => c.fat > 0).map(c => {
          const frac = c.fat / payTotal;
          const tip = `<title>${c.label}: ${fmtBRL(c.fat)} (${Math.round(frac * 100)}%)</title>`;
          if (frac >= 0.9999) {
            return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${sw}" style="stroke:${c.color}">${tip}</circle>`;
          }
          const a0 = angle, a1 = angle + frac * Math.PI * 2;
          angle = a1;
          const large = a1 - a0 > Math.PI ? 1 : 0;
          return `<path d="M${pt(a0)} A${r},${r} 0 ${large} 1 ${pt(a1)}" fill="none" stroke-width="${sw}" style="stroke:${c.color}">${tip}</path>`;
        });
        elPayPie.innerHTML = slices.join('') + center;

        elPayLegend.innerHTML = payCats.map(c => {
          const pct = Math.round((c.fat / payTotal) * 100);
          return `
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px; margin-bottom:5px;">
                <span style="display:flex; align-items:center; gap:8px; color:var(--text-soft); font-weight:600;"><i style="width:10px; height:10px; border-radius:3px; background:${c.color}; display:block;"></i>${c.label}</span>
                <span style="font-family:var(--font-num); color:var(--text); font-weight:700;">${fmtBRL(c.fat)} <span style="font-size:11px; color:var(--text-muted);">(${pct}%)</span></span>
              </div>
              <div style="font-size:11px; color:var(--text-dim);">${c.count} ${c.count === 1 ? 'transação' : 'transações'}</div>
            </div>
          `;
        }).join('');
      }
    }

    // 4C. Vendas por Bandeira do Cartão — só conta vendas em cartão (crédito/débito
    // presencial via Cielo Conecta); Pix não tem bandeira e fica de fora naturalmente,
    // já que cardBrand só é gravado nesse fluxo.
    const elBrandRank = document.getElementById('dash-ranking-bandeiras');
    const elBrandTotal = document.getElementById('dash-brand-total');
    if (elBrandRank) {
      const brandPalette = ['var(--green)', 'var(--accent)', 'var(--blue)', 'var(--red)', 'var(--purple)', 'var(--blue)'];
      const brandMap = {};
      txsPeriod.forEach(t => {
        const brand = String(t.cardBrand || '').trim();
        if (!brand) return;
        if (!brandMap[brand]) brandMap[brand] = { name: brand, count: 0, fat: 0 };
        brandMap[brand].count += 1;
        brandMap[brand].fat += Number(t.amount) || 0;
      });
      const brandArr = Object.values(brandMap).sort((a, b) => b.count - a.count);
      const totalBrandSales = brandArr.reduce((acc, b) => acc + b.count, 0);

      if (elBrandTotal) elBrandTotal.textContent = `${totalBrandSales} ${totalBrandSales === 1 ? 'venda no cartão' : 'vendas no cartão'}`;

      if (brandArr.length === 0) {
        elBrandRank.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px; padding:12px; text-align:center;">Nenhuma venda no cartão com bandeira identificada no período selecionado.</div>`;
      } else {
        const maxCount = brandArr[0].count || 1;
        elBrandRank.innerHTML = brandArr.map((b, idx) => {
          const color = brandPalette[idx % brandPalette.length];
          return `
          <div class="rank-item">
            <div class="rank-row">
              <span class="rank-idx" style="background:color-mix(in srgb, ${color} 14%, transparent); color:${color};">${idx + 1}</span>
              <span class="rank-name">${b.name}</span>
              <span class="rank-val">${b.count} ${b.count === 1 ? 'venda' : 'vendas'} · ${fmtBRL(b.fat)}</span>
            </div>
            <div class="rank-bar-bg">
              <div class="rank-bar-fill" style="width:${Math.max(6, Math.round((b.count / maxCount) * 100))}%; background:${color};"></div>
            </div>
          </div>
        `;
        }).join('');
      }
    }

    // 5. Tabela de OMs
    const elOMs = document.getElementById('dash-oms-tbody');
    if (elOMs) {
      if (openOmsList.length === 0) {
        elOMs.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted); font-size:12.5px;">Nenhuma ordem de manutenção aberta no momento.</td></tr>`;
      } else {
        elOMs.innerHTML = openOmsList.map(o => `
          <tr>
            <td style="font-weight:600; color:var(--text);">${o.totemName || o.devno}</td>
            <td class="muted">${o.message || o.issueType || o.type}</td>
            <td><span style="padding:4px 9px; border-radius:999px; font-size:11px; font-weight:700; background:rgba(var(--orange-rgb),.16); color:var(--orange);">${o.priority || o.severity || 'MÉDIA'}</span></td>
            <td class="mono muted">${o.timestamp ? new Date(o.timestamp).toLocaleDateString() : 'Hoje'}</td>
            <td class="muted">${o.assignee || 'Equipe Técnica'}</td>
            <td><span class="status-chip active">Aberta</span></td>
          </tr>
        `).join('');
      }
    }

    this.renderDashboardTrends();
  }

  // 6. Análise de Tendências — comparativos de lavagens e mapa de calor de horários de pico
  renderDashboardTrends() {
    const filteredStations = this.getFilteredStations();
    const filteredDevnos = new Set(filteredStations.map(s => s.devno));

    const approved = (this.transactions || []).filter(t => {
      if (t.status && t.status !== 'APPROVED') return false;
      if (!filteredDevnos.has(t.devno)) return false;
      return true;
    });

    const dayMs = 24 * 60 * 60 * 1000;
    const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const wk = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const now = new Date();

    // Comparativo semanal (janela móvel de 7 dias)
    const todayStart = startOfDay(now);
    const semAtualStart = new Date(todayStart.getTime() - 6 * dayMs);
    const semAtualEnd = new Date(todayStart.getTime() + dayMs);
    const semAnteriorStart = new Date(todayStart.getTime() - 13 * dayMs);
    const semAnteriorEnd = semAtualStart;

    const semAtualByDay = [0, 0, 0, 0, 0, 0, 0];
    const semAnteriorByDay = [0, 0, 0, 0, 0, 0, 0];
    let semAtualTotal = 0, semAnteriorTotal = 0;
    approved.forEach(t => {
      if (!t.timestamp) return;
      const d = new Date(t.timestamp);
      if (d >= semAtualStart && d < semAtualEnd) { semAtualByDay[d.getDay()]++; semAtualTotal++; }
      else if (d >= semAnteriorStart && d < semAnteriorEnd) { semAnteriorByDay[d.getDay()]++; semAnteriorTotal++; }
    });

    const orderedIdx = Array.from({ length: 7 }, (_, i) => (semAtualStart.getDay() + i) % 7);
    const semMax = Math.max(1, ...orderedIdx.map(i => semAtualByDay[i]), ...orderedIdx.map(i => semAnteriorByDay[i]));

    const elWeekBars = document.getElementById('dash-trend-week-bars');
    if (elWeekBars) {
      elWeekBars.innerHTML = orderedIdx.map(i => `
        <div style="flex:1; display:flex; flex-direction:column; align-items:center; gap:8px; height:100%; justify-content:flex-end;">
          <div style="display:flex; align-items:flex-end; gap:4px; height:100%;">
            <div style="width:11px; border-radius:3px 3px 0 0; background:var(--blue); opacity:.55; height:${semAnteriorByDay[i] > 0 ? Math.max(4, Math.round(semAnteriorByDay[i] / semMax * 100)) : 0}%;" title="Semana anterior: ${semAnteriorByDay[i]}"></div>
            <div style="width:11px; border-radius:3px 3px 0 0; background:var(--green); height:${semAtualByDay[i] > 0 ? Math.max(4, Math.round(semAtualByDay[i] / semMax * 100)) : 0}%;" title="Semana atual: ${semAtualByDay[i]}"></div>
          </div>
          <span style="font-size:9.5px; color:var(--text-dim); font-weight:600;">${wk[i]}</span>
        </div>
      `).join('');
    }

    const semDelta = semAnteriorTotal > 0 ? Math.round((semAtualTotal - semAnteriorTotal) / semAnteriorTotal * 100) : (semAtualTotal > 0 ? 100 : 0);
    const semBadge = document.getElementById('dash-trend-week-badge');
    if (semBadge) {
      semBadge.textContent = `${semDelta >= 0 ? '+' : ''}${semDelta}% vs. semana anterior`;
      semBadge.style.background = semDelta >= 0 ? 'rgba(var(--green-rgb),.14)' : 'rgba(var(--red-rgb),.14)';
      semBadge.style.color = semDelta >= 0 ? 'var(--green)' : 'var(--red)';
    }
    const semLegendAtual = document.getElementById('dash-trend-week-legend-atual');
    if (semLegendAtual) semLegendAtual.textContent = `Semana atual (${semAtualTotal})`;
    const semLegendAnterior = document.getElementById('dash-trend-week-legend-anterior');
    if (semLegendAnterior) semLegendAnterior.textContent = `Semana anterior (${semAnteriorTotal})`;

    // Comparativo mensal (mês-calendário atual x anterior)
    const mesAtualStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const mesAnteriorStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const mesAnteriorEnd = mesAtualStart;

    let mesAtualTotal = 0, mesAnteriorTotal = 0;
    approved.forEach(t => {
      if (!t.timestamp) return;
      const d = new Date(t.timestamp);
      if (d >= mesAtualStart) mesAtualTotal++;
      else if (d >= mesAnteriorStart && d < mesAnteriorEnd) mesAnteriorTotal++;
    });

    const mesMax = Math.max(1, mesAtualTotal, mesAnteriorTotal);
    const elMesAtual = document.getElementById('dash-trend-month-current');
    const elMesAnterior = document.getElementById('dash-trend-month-previous');
    const elMesAtualBar = document.getElementById('dash-trend-month-current-bar');
    const elMesAnteriorBar = document.getElementById('dash-trend-month-previous-bar');
    if (elMesAtual) elMesAtual.textContent = `${mesAtualTotal} lavagens`;
    if (elMesAnterior) elMesAnterior.textContent = `${mesAnteriorTotal} lavagens`;
    if (elMesAtualBar) elMesAtualBar.style.width = `${mesAtualTotal > 0 ? Math.round(mesAtualTotal / mesMax * 100) : 0}%`;
    if (elMesAnteriorBar) elMesAnteriorBar.style.width = `${mesAnteriorTotal > 0 ? Math.round(mesAnteriorTotal / mesMax * 100) : 0}%`;

    const mesDelta = mesAnteriorTotal > 0 ? Math.round((mesAtualTotal - mesAnteriorTotal) / mesAnteriorTotal * 100) : (mesAtualTotal > 0 ? 100 : 0);
    const mesBadge = document.getElementById('dash-trend-month-badge');
    if (mesBadge) {
      mesBadge.textContent = `${mesDelta >= 0 ? '+' : ''}${mesDelta}% vs. mês anterior`;
      mesBadge.style.background = mesDelta >= 0 ? 'rgba(var(--green-rgb),.14)' : 'rgba(var(--red-rgb),.14)';
      mesBadge.style.color = mesDelta >= 0 ? 'var(--green)' : 'var(--red)';
    }

    // Mapa de calor — dia da semana x faixa horária
    const heatHoras = ['00h', '02h', '04h', '06h', '08h', '10h', '12h', '14h', '16h', '18h', '20h', '22h'];
    const heatMatrix = wk.map(() => new Array(heatHoras.length).fill(0));
    approved.forEach(t => {
      if (!t.timestamp) return;
      const d = new Date(t.timestamp);
      heatMatrix[d.getDay()][Math.floor(d.getHours() / 2)]++;
    });

    const heatOrder = [1, 2, 3, 4, 5, 6, 0]; // Seg..Dom
    const heatMax = Math.max(1, ...heatMatrix.flat());
    let peak = { day: heatOrder[0], hourIdx: 0, v: 0 };
    heatOrder.forEach(dow => {
      heatMatrix[dow].forEach((v, hi) => { if (v > peak.v) peak = { day: dow, hourIdx: hi, v }; });
    });

    const theadRow = document.getElementById('dash-heatmap-head');
    if (theadRow) {
      theadRow.innerHTML = '<th></th>' + heatHoras.map(h => `<th style="font-weight:600; font-size:9.5px; color:var(--text-dim); font-family:var(--font-num); padding-bottom:4px;">${h}</th>`).join('');
    }
    const tbody = document.getElementById('dash-heatmap-body');
    if (tbody) {
      tbody.innerHTML = heatOrder.map(dow => `
        <tr>
          <td style="font-size:10.5px; color:var(--text-muted); padding-right:8px; white-space:nowrap; font-weight:600;">${wk[dow]}</td>
          ${heatMatrix[dow].map((v, hi) => {
            const inten = v > 0 ? (v / heatMax) : 0;
            const bg = v > 0 ? `rgba(var(--green-rgb),${(0.12 + inten * 0.78).toFixed(2)})` : 'rgba(var(--ink-rgb),.03)';
            return `<td title="${wk[dow]} ${heatHoras[hi]} — ${v} lavagem(ns)" style="width:26px; height:22px; border-radius:5px; background:${bg}; border:1px solid rgba(var(--ink-rgb),.04);"></td>`;
          }).join('')}
        </tr>
      `).join('');
    }
    const caption = document.getElementById('dash-heatmap-caption');
    if (caption) {
      caption.textContent = peak.v > 0
        ? `Pico de movimento: ${wk[peak.day]}, por volta das ${heatHoras[peak.hourIdx]} (${peak.v} lavagens)`
        : 'Ainda não há dados suficientes para identificar horários de pico.';
    }
  }

  // --- 4. CUPONS & VOUCHERS ---
  renderCoupons() {
    const tbody = document.getElementById('coupons-tbody');
    if (!tbody) return;

    const list = (this.state.coupons || []).filter(c => {
      const isAdmin = this.currentUser?.role === 'CRPADMIN';
      
      if (!isAdmin) {
        if (!c.allowedTotems || c.allowedTotems.length === 0) return true;
        return c.allowedTotems.some(devno => {
          const station = this.stations.find(s => s.devno === devno);
          if (!station) return false;
          const ownerIdOrName = station.raw?.owner_id || station.dono;
          return ownerIdOrName === this.currentUser?.id || 
                 ownerIdOrName === this.currentUser?.username || 
                 ownerIdOrName === this.currentUser?.responsible_name;
        });
      }

      if (this.ownershipFilter === 'all') return true;
      if (!c.allowedTotems || c.allowedTotems.length === 0) return true;
      return c.allowedTotems.some(devno => {
        const station = this.stations.find(s => s.devno === devno);
        return station && this.matchesOwnershipFilter(station.raw?.owner_id || station.dono);
      });
    });
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:36px; color:var(--text-muted); font-size:13.5px;">Nenhum cupom cadastrado no banco. Clique no botão acima para adicionar um novo cupom.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(c => {
      const max = c.maxUsages || 1;
      const current = c.currentUsages || 0;
      const isExhausted = current >= max || c.isUsed;
      const modeLabel = c.applicableMode ? c.applicableMode : 'Todas as Modalidades';
      const totemsLabel = (c.allowedTotems && c.allowedTotems.length > 0)
        ? `<span class="coupon-scope-badge specific" title="Válido para: ${c.allowedTotems.join(', ')}">${ICONS.pin} ${c.allowedTotems.join(', ')}</span>`
        : `<span class="coupon-scope-badge all">${ICONS.globe} Todas as Máquinas</span>`;

      // Controle por CPF
      const perCpf = Number(c.maxUsagesPerCpf) > 0 ? Number(c.maxUsagesPerCpf) : 1;
      const requireCpf = c.requireCpf !== false;
      const redemptions = Array.isArray(c.redemptions) ? c.redemptions : [];
      const uniqueCpfs = new Set(redemptions.map(r => onlyDigits(r.cpf)).filter(Boolean)).size;

      const perCpfLabel = requireCpf
        ? `<span class="coupon-cpf-limit-badge">${ICONS.shield} ${perCpf}x por CPF</span>`
        : `<span class="coupon-cpf-limit-badge off">${ICONS.globe} Sem controle de CPF</span>`;

      const cpfsLabel = uniqueCpfs > 0
        ? `<button class="coupon-cpf-count" onclick="window.app.openCouponEditModal('${c.code}', 'cpfs')" title="Ver os CPFs que utilizaram este cupom">
             ${ICONS.user} <strong>${uniqueCpfs}</strong> CPF${uniqueCpfs > 1 ? 's' : ''}
           </button>`
        : `<button class="coupon-cpf-count empty" onclick="window.app.openCouponEditModal('${c.code}', 'cpfs')" title="Abrir o registro de CPFs">Nenhum CPF ainda</button>`;

      return `
        <tr>
          <td>
            <span class="coupon-code-pill" onclick="window.app.openCouponQrModal('${c.code}')" title="Clique para ver o QR Code">
              <span class="c-icon">${ICONS.ticket}</span> ${c.code}
            </span>
          </td>
          <td><div class="coupon-desc-text">${c.description || '--'}</div>${this.isAdminUser() ? `<div class="coupon-owner">${c.ownerName ? `Dono: ${escHtml(c.ownerName)}` : 'Rede (admin)'}</div>` : ''}</td>
          <td>
            <span class="coupon-discount-badge">
              ${c.discountPercent}% OFF
            </span>
          </td>
          <td><span class="coupon-mode-badge">${modeLabel}</span></td>
          <td>${totemsLabel}</td>
          <td>
            <div class="coupon-usage-wrap">
              <div class="coupon-usage-text">
                <span class="usage-curr ${isExhausted ? 'exhausted' : ''}">${current}</span>
                <span class="usage-slash">/</span>
                <span class="usage-max">${max}</span>
                <span class="usage-unit">usos</span>
              </div>
              <div class="coupon-progress-track">
                <div class="coupon-progress-bar ${isExhausted ? 'exhausted' : ''}" style="width:${Math.min(100, Math.round((current / max) * 100))}%"></div>
              </div>
            </div>
          </td>
          <td>${perCpfLabel}</td>
          <td>${cpfsLabel}</td>
          <td>
            <span class="coupon-status-chip ${isExhausted ? 'exhausted' : 'active'}">
              <span class="status-dot"></span>
              ${isExhausted ? 'Esgotado' : 'Ativo'}
            </span>
          </td>
          <td style="text-align:right;">
            <div class="coupon-actions-row">
              <button class="btn-coupon-edit" onclick="window.app.openCouponEditModal('${c.code}', 'config')" title="Editar regras, estações e ver CPFs">
                <span>${ICONS.pencil}</span> Editar
              </button>
              <button class="btn-coupon-qr" onclick="window.app.openCouponQrModal('${c.code}')">
                <span>${ICONS.phone}</span> QR Code
              </button>
              <button class="btn-coupon-reset" onclick="window.app.resetCoupon('${c.code}')">
                <span>${ICONS.refresh}</span> Resetar
              </button>
              <button class="btn-coupon-delete" title="Excluir cupom" onclick="window.app.deleteCoupon('${c.code}')">
                ${ICONS.trash}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  // --- 5. CADASTROS ---
  renderCadastros() {
    if (!this.currentUser || this.currentUser.role !== 'CRPADMIN') return;
    const tbody = document.getElementById('cadastros-tbody');
    if (!tbody) return;

    const list = (this.state.users || []).filter(u => {
      if (this.ownershipFilter === 'all' || u.role === 'CRPADMIN') return true;
      return (u.franchiseType === 'PROPRIA' ? 'PROPRIA' : 'FRANQUEADO') === this.ownershipFilter;
    });
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:20px; color:var(--text-muted);">Nenhum usuário cadastrado.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(u => {
      const isFranqueado = u.franchiseType !== 'PROPRIA';
      const vinculoBadge = u.role === 'CRPADMIN'
        ? '<span class="muted">—</span>'
        : `<span class="user-badge-role ${isFranqueado ? 'owner' : 'crpadmin'}">${isFranqueado ? 'Franqueado' : 'Máquina Própria'}</span>`;
      return `
      <tr>
        <td style="font-weight:700; color:var(--text);">${u.responsible_name || u.username}</td>
        <td class="mono muted">${u.cnpj || '—'}</td>
        <td class="muted">${u.email || '—'}</td>
        <td class="muted">${u.phone || '—'}</td>
        <td>${u.company_name || '—'}</td>
        <td><span class="user-badge-role ${u.role === 'CRPADMIN' ? 'crpadmin' : 'owner'}">${u.role}</span></td>
        <td>${vinculoBadge}</td>
        <td class="mono accent">${this.stations.filter(s => s.dono === (u.responsible_name || u.username)).length} máquina(s)</td>
        <td class="mono">${u.role === 'CRPADMIN' ? '<span class="muted">—</span>' : (u.employeesCount || 0)}</td>
        <td style="text-align:right; white-space:nowrap;">
          <span style="color:var(--green); font-size:11px; font-weight:700; margin-right:10px;">● Ativo</span>
          ${u.role === 'CRPADMIN' ? '' : `<button class="btn btn-blue" style="padding:6px 12px; font-size:11.5px;" onclick="window.app.openEditOwnerModal('${u.id}')">Editar</button>`}
        </td>
      </tr>
    `;
    }).join('');
  }

  // --- FUNCIONÁRIOS (dono de Máquina Própria vê os dele; CRPADMIN vê todos) ---
  getPropriaOwners() {
    return (this.state.users || []).filter(u => u.role === 'OWNER' && u.franchiseType === 'PROPRIA');
  }

  // Máquinas de um dono, pela mesma regra de propriedade do backend (id ou nome legado)
  getOwnerStations(ownerId) {
    const owner = ownerId === this.currentUser?.id
      ? this.currentUser
      : (this.state.users || []).find(u => u.id === ownerId);
    return (this.stations || []).filter(s =>
      s.raw?.owner_id === ownerId ||
      (owner && (s.raw?.owner === owner.responsible_name || s.raw?.owner === owner.username))
    );
  }

  renderFuncionarios() {
    if (!this.canManageEmployees()) return;
    const tbody = document.getElementById('funcionarios-tbody');
    if (!tbody) return;
    const isAdmin = this.currentUser.role === 'CRPADMIN';

    document.querySelectorAll('.func-owner-col').forEach(el => { el.style.display = isAdmin ? '' : 'none'; });
    const subtitle = document.getElementById('funcionarios-subtitle');
    if (subtitle) {
      subtitle.textContent = isAdmin
        ? 'Funcionários de todos os donos de máquina própria da rede'
        : 'Acessos da sua equipe às suas máquinas, com as funcionalidades que cada um pode usar';
    }

    const filterSel = document.getElementById('func-owner-filter');
    if (filterSel) {
      filterSel.style.display = isAdmin ? 'inline-block' : 'none';
      if (isAdmin) {
        const html = ['<option value="all">Todos os donos</option>']
          .concat(this.getPropriaOwners().map(o => `<option value="${escHtml(o.id)}">${escHtml(o.responsible_name || o.username)}</option>`))
          .join('');
        if (filterSel.innerHTML !== html) {
          const previous = filterSel.value;
          filterSel.innerHTML = html;
          if (Array.from(filterSel.options).some(o => o.value === previous)) filterSel.value = previous;
        }
      }
    }

    const ownerFilter = isAdmin && filterSel ? filterSel.value : 'all';
    const list = (this.state.employees || []).filter(e => ownerFilter === 'all' || e.employerId === ownerFilter);
    const cols = isAdmin ? 8 : 7;

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${cols}" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhum funcionário cadastrado. Clique em "+ Cadastrar Funcionário" para dar acesso à sua equipe.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(e => {
      const allowed = e.allowedDevnos || [];
      const machineNames = allowed.map(d => this.stations.find(s => s.devno === d)?.nome || d);
      const machinesCell = e.allMachines
        ? '<span class="perm-badge">Todas</span>'
        : `<span title="${escHtml(machineNames.join(', '))}">${allowed.length} máquina${allowed.length === 1 ? '' : 's'}</span>`;
      const perms = EMPLOYEE_PERMISSIONS.filter(p => e.permissions?.[p])
        .map(p => `<span class="perm-badge">${EMPLOYEE_PERMISSION_LABELS[p]}</span>`).join('')
        || '<span class="perm-badge none">Só visualizar</span>';
      const status = e.active
        ? '<span style="color:var(--green); font-size:11px; font-weight:700;">● Ativo</span>'
        : '<span style="color:var(--red); font-size:11px; font-weight:700;">● Bloqueado</span>';
      const nameArg = escHtml(e.responsible_name).replace(/\\/g, '\\\\').replace(/&#39;/g, "\\'");
      return `
      <tr>
        <td style="font-weight:700; color:var(--text);">${escHtml(e.responsible_name)}</td>
        ${isAdmin ? `<td class="muted">${escHtml(e.employerName)}</td>` : ''}
        <td class="muted">${escHtml(e.email)}</td>
        <td class="muted">${escHtml(e.phone) || '—'}</td>
        <td class="mono">${machinesCell}</td>
        <td>${perms}</td>
        <td>${status}</td>
        <td style="text-align:right; white-space:nowrap;">
          <button class="btn btn-blue" style="padding:6px 12px; font-size:11.5px;" onclick="window.app.openEmployeeModal('${escHtml(e.id)}')">Editar</button>
          <button class="btn btn-danger" style="padding:6px 12px; font-size:11.5px; margin-left:6px;" onclick="window.app.deleteEmployee('${escHtml(e.id)}', '${nameArg}')">Excluir</button>
        </td>
      </tr>`;
    }).join('');
  }

  renderEmployeeMachines(ownerId, checkedDevnos = []) {
    const box = document.getElementById('emp-machines');
    if (!box) return;
    const stations = ownerId ? this.getOwnerStations(ownerId) : [];
    if (stations.length === 0) {
      box.innerHTML = '<div style="font-size:12px; color:var(--text-muted);">Este dono ainda não tem máquinas.</div>';
      return;
    }
    const checked = new Set(checkedDevnos);
    box.innerHTML = stations.map(s => `
      <label><input type="checkbox" value="${escHtml(s.devno)}" ${checked.has(s.devno) ? 'checked' : ''}> ${escHtml(s.nome)} <span class="muted" style="font-size:11px;">(${escHtml(s.devno)}) — ${escHtml(s.local)}</span></label>
    `).join('');
  }

  openEmployeeModal(employeeId = null) {
    const isAdmin = this.currentUser?.role === 'CRPADMIN';
    const emp = employeeId ? (this.state.employees || []).find(e => e.id === employeeId) : null;
    if (employeeId && !emp) return;

    if (!emp && isAdmin && this.getPropriaOwners().length === 0) {
      this.showToast('Nenhum dono com vínculo de Máquina Própria cadastrado ainda.', 'err');
      return;
    }

    document.getElementById('form-employee').reset();
    document.getElementById('employee-modal-title').textContent = emp ? 'Editar funcionário' : 'Cadastrar funcionário';
    document.getElementById('emp-id').value = emp ? emp.id : '';
    document.getElementById('emp-name').value = emp ? emp.responsible_name || '' : '';
    document.getElementById('emp-email').value = emp ? emp.email || '' : '';
    document.getElementById('emp-phone').value = emp ? emp.phone || '' : '';
    document.getElementById('emp-password-label').textContent = emp ? 'Nova senha (opcional)' : 'Senha *';
    document.getElementById('emp-password').placeholder = emp ? 'Deixe em branco para manter a senha atual' : 'Mínimo de 4 caracteres';

    // Dono: o admin escolhe ao cadastrar; na edição o dono fica fixo
    const ownerGroup = document.getElementById('emp-owner-group');
    const ownerSel = document.getElementById('emp-owner');
    let ownerId = emp ? emp.employerId : this.currentUser.id;
    if (isAdmin && !emp) {
      const owners = this.getPropriaOwners();
      ownerSel.innerHTML = owners.map(o => `<option value="${escHtml(o.id)}">${escHtml(o.responsible_name || o.username)}${o.company_name ? ` — ${escHtml(o.company_name)}` : ''}</option>`).join('');
      const filterSel = document.getElementById('func-owner-filter');
      if (filterSel && filterSel.value !== 'all') ownerSel.value = filterSel.value;
      ownerId = ownerSel.value;
      ownerGroup.style.display = '';
    } else {
      ownerGroup.style.display = 'none';
    }

    const allMachines = emp ? emp.allMachines !== false : true;
    document.getElementById('emp-scope-all').checked = allMachines;
    document.getElementById('emp-scope-some').checked = !allMachines;
    document.getElementById('emp-machines').style.display = allMachines ? 'none' : 'flex';
    this.renderEmployeeMachines(ownerId, emp ? emp.allowedDevnos || [] : []);

    EMPLOYEE_PERMISSIONS.forEach(p => {
      document.getElementById(`emp-perm-${p}`).checked = Boolean(emp?.permissions?.[p]);
    });

    document.getElementById('emp-active-group').style.display = emp ? '' : 'none';
    document.getElementById('emp-active').checked = emp ? emp.active !== false : true;

    this.openModal('employee-modal');
  }

  async deleteEmployee(employeeId, name) {
    if (!confirm(`Excluir o acesso de "${name}"? Ele não conseguirá mais entrar no painel.`)) return;
    try {
      const res = await fetch(`/api/v1/admin/employees/${encodeURIComponent(employeeId)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${this.token}` }
      }).then(r => r.json());
      if (res.success) {
        this.showToast(`Funcionário "${name}" excluído.`);
        await this.fetchBackendData();
      } else {
        this.showToast(res.message || 'Erro ao excluir funcionário.', 'err');
      }
    } catch (_) {
      this.showToast('Falha na comunicação com o servidor.', 'err');
    }
  }

  openEditOwnerModal(userId) {
    const u = (this.state.users || []).find(x => x.id === userId);
    if (!u) return;

    document.getElementById('eo-user-id').value = u.id;
    document.getElementById('eo-cnpj').value = u.cnpj || '';
    document.getElementById('eo-responsible').value = u.responsible_name || '';
    document.getElementById('eo-company').value = u.company_name || '';
    document.getElementById('eo-email').value = u.email || '';
    document.getElementById('eo-phone').value = u.phone || '';
    document.getElementById('eo-password').value = '';

    const isPropria = u.franchiseType === 'PROPRIA';
    document.getElementById('eo-type-franqueado').checked = !isPropria;
    document.getElementById('eo-type-propria').checked = isPropria;

    this.openModal('edit-owner-modal');
  }

  openNewCouponModal() {
    const modal = document.getElementById('new-coupon-modal');
    const scopeSelect = document.getElementById('nc-totems-scope');
    const checkboxesDiv = document.getElementById('nc-totems-checkboxes');
    if (scopeSelect) scopeSelect.value = 'TODAS';
    const perCpfInput = document.getElementById('nc-max-per-cpf');
    const requireCpfSelect = document.getElementById('nc-require-cpf');
    if (perCpfInput) perCpfInput.value = '1';
    if (requireCpfSelect) requireCpfSelect.value = '1';
    if (checkboxesDiv) {
      checkboxesDiv.style.display = 'none';
      checkboxesDiv.innerHTML = this.stations.map(t => `
        <label class="checkbox-row" style="margin-bottom:6px; font-size:12.5px; color:var(--text); display:flex; align-items:center; gap:8px;">
          <input type="checkbox" class="nc-totem-chk" value="${t.code}">
          <span><strong>${t.code}</strong> (${t.nome} — ${t.local})</span>
        </label>
      `).join('');
    }
    this.fillCouponOwnerSelect('nc-owner', '');
    this.openModal('new-coupon-modal');
  }

  // Seletor "Cupom de" (só admin): rede ou um dono
  fillCouponOwnerSelect(id, value) {
    const sel = document.getElementById(id);
    if (!sel || !this.isAdminUser()) return;
    const owners = (this.state.users || []).filter(u => u.role === 'OWNER');
    sel.innerHTML = '<option value="">Rede (só o admin vê)</option>' + owners
      .map(u => `<option value="${escHtml(u.id)}">${escHtml(u.responsible_name || u.company_name || u.username)}</option>`).join('');
    sel.value = value || '';
  }

  openCouponQrModal(code) {
    const list = this.state.coupons || [];
    const coupon = list.find(c => c.code === code) || { code, description: 'Cupom Promocional', discountPercent: 100, maxUsages: 1, currentUsages: 0 };
    this.selectedCouponCode = code;

    const modal = document.getElementById('coupon-qrcode-modal');
    const badge = document.getElementById('qr-modal-code-badge');
    const img = document.getElementById('qr-modal-img');
    const desc = document.getElementById('qr-modal-desc');
    const discount = document.getElementById('qr-modal-discount');
    const mode = document.getElementById('qr-modal-mode');
    const totemsBadge = document.getElementById('qr-modal-totems');
    const usages = document.getElementById('qr-modal-usages');

    if (badge) badge.innerHTML = `${ICONS.ticket} ${coupon.code}`;
    if (desc) desc.textContent = coupon.description || 'Cupom Promocional CapaXero';
    if (discount) discount.textContent = `${coupon.discountPercent}% OFF${coupon.discountPercent === 100 ? ' (GRÁTIS)' : ''}`;
    if (mode) mode.textContent = coupon.applicableMode ? `Modo: ${coupon.applicableMode}` : 'Qualquer Modalidade';
    if (totemsBadge) {
      totemsBadge.innerHTML = (coupon.allowedTotems && coupon.allowedTotems.length > 0)
        ? `${ICONS.pin} ${coupon.allowedTotems.join(', ')}`
        : `${ICONS.globe} Todas as Máquinas`;
    }
    if (usages) usages.textContent = `${coupon.currentUsages || 0} / ${coupon.maxUsages || 1} usos`;

    if (img) img.src = `/api/v1/coupons/${encodeURIComponent(code)}/qrcode.png?size=400&t=${Date.now()}`;
    modal.classList.add('open');
  }

  copyCurrentCouponCode() {
    if (!this.selectedCouponCode) return;
    navigator.clipboard.writeText(this.selectedCouponCode).then(() => {
      this.showToast(`Código "${this.selectedCouponCode}" copiado para a área de transferência!`);
    }).catch(() => {
      this.showToast(`Código: ${this.selectedCouponCode}`);
    });
  }

  downloadCurrentCouponQr() {
    if (!this.selectedCouponCode) return;
    const a = document.createElement('a');
    a.href = `/api/v1/coupons/${encodeURIComponent(this.selectedCouponCode)}/qrcode.png?size=600`;
    a.download = `CAPAXERO_CUPOM_${this.selectedCouponCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    this.showToast(`Download da imagem do QR Code "${this.selectedCouponCode}" iniciado.`);
  }

  printCurrentCouponQr() {
    if (!this.selectedCouponCode) return;
    const list = this.state.coupons || [];
    const coupon = list.find(c => c.code === this.selectedCouponCode) || { code: this.selectedCouponCode, discountPercent: 100 };
    const qrUrl = `/api/v1/coupons/${encodeURIComponent(this.selectedCouponCode)}/qrcode.png?size=400`;
    const totemsText = (coupon.allowedTotems && coupon.allowedTotems.length > 0)
      ? `Válido exclusivamente para as estações: ${coupon.allowedTotems.join(', ')}`
      : 'Válido em qualquer Totem da Rede CapaXero';

    const printWindow = window.open('', '_blank', 'width=600,height=700');
    if (!printWindow) {
      this.showToast('Permita popups para imprimir o voucher.', 'warn');
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Voucher CapaXero - ${coupon.code}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; text-align: center; padding: 40px; color: #111; background: #fff; }
          .voucher-box { border: 2px dashed #000; border-radius: 16px; padding: 30px; max-width: 420px; margin: 0 auto; }
          .logo { font-size: 24px; font-weight: 900; letter-spacing: 2px; margin-bottom: 8px; }
          .discount { font-size: 32px; font-weight: 900; color: #059669; margin: 10px 0; }
          .code-box { font-size: 22px; font-weight: 800; background: #f1f5f9; padding: 10px 16px; border-radius: 8px; font-family: monospace; display: inline-block; margin: 12px 0; letter-spacing: 2px; }
          .qr-img { width: 220px; height: 220px; display: block; margin: 16px auto; border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
          .totems-info { font-size: 12px; color: #2563eb; font-weight: 600; margin: 6px 0; }
          .instructions { font-size: 13px; color: #555; line-height: 1.5; margin-top: 14px; border-top: 1px solid #eee; padding-top: 14px; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="voucher-box">
          <div class="logo">${ICONS.shield} CAPAXERO</div>
          <div style="font-size: 14px; color: #666;">VOUCHER DE HIGIENIZAÇÃO DE CAPACETES</div>
          <div class="discount">${coupon.discountPercent}% DE DESCONTO</div>
          <div class="code-box">${ICONS.ticket} ${coupon.code}</div>
          <img class="qr-img" src="${qrUrl}" alt="QR Code ${coupon.code}">
          <div style="font-size: 13px; font-weight: bold; margin-bottom: 4px;">${coupon.description || 'Campanha Promocional'}</div>
          <div class="totems-info">${ICONS.pin} ${totemsText}</div>
          <div class="instructions">
            <strong>Como Utilizar:</strong><br>
            Aponte este QR Code para o leitor óptico / câmera do Totem CapaXero para liberar seu ciclo com desconto.
          </div>
        </div>
        <script>
          window.onload = function() {
            setTimeout(function() { window.print(); }, 400);
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  }

  /**
   * Abre o modal de edição do cupom.
   * @param {string} code  código do cupom
   * @param {string} tab   'config' (padrão) ou 'cpfs'
   */
  openCouponEditModal(code, tab = 'config') {
    const coupon = (this.state.coupons || []).find(c => c.code === code);
    if (!coupon) {
      this.showToast('Cupom não encontrado.', 'err');
      return;
    }

    this.selectedCouponCode = code;
    this.editingCoupon = coupon;
    this.fillCouponOwnerSelect('ec-owner', coupon.ownerId || '');

    const badge = document.getElementById('edit-modal-code-badge');
    if (badge) badge.innerHTML = `${ICONS.ticket} ${coupon.code}`;

    const subtitle = document.getElementById('edit-modal-subtitle');
    if (subtitle) {
      subtitle.textContent = `${coupon.discountPercent}% OFF — ${coupon.currentUsages || 0} de ${coupon.maxUsages || 1} utilizações`;
    }

    // --- Preenche o formulário com os valores atuais ---
    const setVal = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.value = value;
    };

    setVal('ec-code', coupon.code);
    setVal('ec-desc', coupon.description || '');
    setVal('ec-discount', coupon.discountPercent || 10);
    setVal('ec-max-usages', coupon.maxUsages || 1);
    setVal('ec-max-per-cpf', Number(coupon.maxUsagesPerCpf) > 0 ? coupon.maxUsagesPerCpf : 1);
    setVal('ec-require-cpf', coupon.requireCpf === false ? '0' : '1');
    setVal('ec-mode', coupon.applicableMode || 'TODOS');

    // --- Estações permitidas ---
    const allowed = Array.isArray(coupon.allowedTotems) ? coupon.allowedTotems : [];
    const isSpecific = allowed.length > 0;
    const scopeSelect = document.getElementById('ec-totems-scope');
    const checkboxesDiv = document.getElementById('ec-totems-checkboxes');

    if (scopeSelect) scopeSelect.value = isSpecific ? 'ESPECIFICAS' : 'TODAS';
    if (checkboxesDiv) {
      checkboxesDiv.style.display = isSpecific ? 'block' : 'none';
      checkboxesDiv.innerHTML = this.stations.map(t => {
        const checked = allowed.some(a => String(a).toUpperCase() === String(t.code).toUpperCase()) ? 'checked' : '';
        return `
          <label class="checkbox-row" style="margin-bottom:6px; font-size:12.5px; color:var(--text); display:flex; align-items:center; gap:8px;">
            <input type="checkbox" class="ec-totem-chk" value="${t.code}" ${checked}>
            <span><strong>${t.code}</strong> (${t.nome} — ${t.local})</span>
          </label>
        `;
      }).join('');

      if (this.stations.length === 0) {
        checkboxesDiv.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px;">Nenhuma estação cadastrada na rede.</div>`;
      }
    }

    this.switchCouponEditTab(tab);
    this.openModal('coupon-edit-modal');
    this.loadCouponCpfs(code);
  }

  /** Alterna entre as abas Configurações / CPFs Registrados. */
  switchCouponEditTab(tab) {
    document.querySelectorAll('.coupon-edit-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.editTab === tab);
    });
    document.querySelectorAll('.coupon-edit-pane').forEach(pane => {
      pane.classList.toggle('active', pane.id === `edit-pane-${tab}`);
    });
  }

  /** Carrega o registro de CPFs que utilizaram o cupom. */
  async loadCouponCpfs(code) {
    const tbody = document.getElementById('coupon-cpfs-tbody');
    const summary = document.getElementById('cpfs-modal-summary');
    const tabCount = document.getElementById('edit-tab-cpf-count');

    if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">Carregando CPFs...</td></tr>`;
    if (summary) summary.innerHTML = '';

    try {
      const res = await fetch(`/api/v1/coupons/${encodeURIComponent(code)}/redemptions`, { headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (!res.success) throw new Error(res.message || 'Falha ao carregar');

      const rows = res.data || [];
      this.currentCouponCpfRows = rows;

      // Contagem de usos por CPF
      const usageByCpf = {};
      for (const r of rows) {
        const key = onlyDigits(r.cpf);
        usageByCpf[key] = (usageByCpf[key] || 0) + 1;
      }

      const sm = res.summary || {};
      if (tabCount) tabCount.textContent = sm.uniqueCpfs || 0;

      if (summary) {
        summary.innerHTML = `
          <div class="cpf-summary-box">
            <div class="lbl">CPFs Únicos</div>
            <div class="val accent">${sm.uniqueCpfs || 0}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Total de Resgates</div>
            <div class="val">${sm.totalRedemptions || 0} / ${sm.maxUsages || 1}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Limite por CPF</div>
            <div class="val">${sm.requireCpf ? `${sm.maxUsagesPerCpf || 1}x` : 'Livre'}</div>
          </div>
          <div class="cpf-summary-box">
            <div class="lbl">Desconto</div>
            <div class="val accent">${sm.discountPercent || 0}% OFF</div>
          </div>
        `;
      }

      if (!tbody) return;
      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted); font-size:13px;">Nenhum CPF utilizou este cupom até o momento.</td></tr>`;
        return;
      }

      tbody.innerHTML = rows.map(r => {
        const when = r.redeemedAt ? new Date(r.redeemedAt).toLocaleString('pt-BR') : '—';
        const uses = usageByCpf[onlyDigits(r.cpf)] || 1;
        return `
          <tr>
            <td><span class="cpf-pill">${ICONS.user} ${r.cpfFormatted || fmtCPF(r.cpf)}</span></td>
            <td class="mono muted">${when}</td>
            <td class="mono">${r.totemId || '—'}</td>
            <td class="muted">${r.selectedMode || 'Qualquer'}</td>
            <td class="mono accent">${uses}x</td>
            <td style="text-align:right;">
              <button class="btn-cpf-release" title="Liberar este CPF para usar o cupom novamente"
                onclick="window.app.releaseCouponCpf('${r.id}', '${r.cpfFormatted || fmtCPF(r.cpf)}')">
                ${ICONS.refresh} Liberar
              </button>
            </td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--status-red);">Erro ao carregar os CPFs deste cupom.</td></tr>`;
    }
  }

  /** Remove o registro de um CPF, liberando-o para usar o cupom de novo. */
  async releaseCouponCpf(redemptionId, cpfLabel) {
    if (!this.selectedCouponCode) return;
    if (!confirm(`Liberar o CPF ${cpfLabel} para utilizar o cupom "${this.selectedCouponCode}" novamente?`)) return;

    try {
      const res = await fetch(
        `/api/v1/coupons/${encodeURIComponent(this.selectedCouponCode)}/redemptions/${encodeURIComponent(redemptionId)}`,
        { method: 'DELETE', headers: { 'Authorization': `Bearer ${this.token}` } }
      ).then(r => r.json());

      if (res.success) {
        this.showToast(`CPF ${cpfLabel} liberado com sucesso.`);
        await this.fetchBackendData();
        await this.loadCouponCpfs(this.selectedCouponCode);
      } else {
        this.showToast(res.message || 'Não foi possível liberar o CPF.', 'err');
      }
    } catch (_) {
      this.showToast('Erro ao liberar o CPF.', 'err');
    }
  }

  /** Salva as alterações do cupom. */
  async submitEditCoupon(e) {
    e.preventDefault();
    if (!this.selectedCouponCode) return;

    const description = document.getElementById('ec-desc').value.trim();
    const discountPercent = Number(document.getElementById('ec-discount').value);
    const maxUsages = Number(document.getElementById('ec-max-usages').value);
    const maxUsagesPerCpf = Number(document.getElementById('ec-max-per-cpf').value);
    const requireCpf = document.getElementById('ec-require-cpf').value === '1';
    const applicableMode = document.getElementById('ec-mode').value;

    const scopeVal = document.getElementById('ec-totems-scope')?.value || 'TODAS';
    let allowedTotems = null;
    if (scopeVal === 'ESPECIFICAS') {
      const selected = Array.from(document.querySelectorAll('.ec-totem-chk:checked')).map(cb => cb.value);
      if (selected.length === 0) {
        this.showToast('Selecione pelo menos uma máquina para restringir o cupom.', 'warn');
        return;
      }
      allowedTotems = selected;
    }

    try {
      const res = await fetch(`/api/v1/coupons/${encodeURIComponent(this.selectedCouponCode)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: JSON.stringify({
          description, discountPercent, maxUsages,
          maxUsagesPerCpf, requireCpf, applicableMode, allowedTotems,
          ...(this.isAdminUser() ? { ownerId: document.getElementById('ec-owner').value || null } : {})
        })
      }).then(r => r.json());

      if (res.success) {
        this.showToast(res.message || 'Cupom atualizado com sucesso!');
        document.getElementById('coupon-edit-modal').classList.remove('open');
        await this.fetchBackendData();
      } else {
        this.showToast(res.message || 'Erro ao salvar o cupom.', 'err');
      }
    } catch (err) {
      this.showToast('Erro ao salvar o cupom.', 'err');
    }
  }

  /** Exporta o registro de CPFs do cupom aberto em CSV. */
  exportCouponCpfsCsv() {
    const rows = this.currentCouponCpfRows || [];
    if (rows.length === 0) {
      this.showToast('Nenhum CPF registrado para exportar.', 'warn');
      return;
    }

    const header = 'CPF;Data;Estacao;Modalidade;Cupom';
    const lines = rows.map(r => [
      r.cpfFormatted || fmtCPF(r.cpf),
      r.redeemedAt ? new Date(r.redeemedAt).toLocaleString('pt-BR') : '',
      r.totemId || '',
      r.selectedMode || '',
      this.selectedCouponCode || ''
    ].join(';'));

    const csv = [header, ...lines].join(String.fromCharCode(10));
    const blob = new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cpfs_cupom_${this.selectedCouponCode || 'capaxero'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Registro de CPFs exportado em CSV.');
  }

  async submitNewCoupon(e) {
    e.preventDefault();
    const code = document.getElementById('nc-code').value.trim().toUpperCase();
    const description = document.getElementById('nc-desc').value.trim();
    const discountPercent = Number(document.getElementById('nc-discount').value);
    const maxUsages = Number(document.getElementById('nc-max-usages').value);
    const maxUsagesPerCpf = Number(document.getElementById('nc-max-per-cpf')?.value || 1);
    const requireCpf = (document.getElementById('nc-require-cpf')?.value || '1') === '1';
    const applicableMode = document.getElementById('nc-mode').value;

    const scopeVal = document.getElementById('nc-totems-scope')?.value || 'TODAS';
    let allowedTotems = null;
    if (scopeVal === 'ESPECIFICAS') {
      const selected = Array.from(document.querySelectorAll('.nc-totem-chk:checked')).map(cb => cb.value);
      if (selected.length === 0) {
        this.showToast('Selecione pelo menos uma máquina para restringir o cupom.', 'warn');
        return;
      }
      allowedTotems = selected;
    }

    if (!code) return;

    try {
      const res = await fetch('/api/v1/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: JSON.stringify({
          code, description, discountPercent, maxUsages, maxUsagesPerCpf, requireCpf, applicableMode, allowedTotems,
          ...(this.isAdminUser() ? { ownerId: document.getElementById('nc-owner').value || null } : {})
        })
      }).then(r => r.json());

      if (res.success) {
        this.showToast(`Cupom ${code} criado com sucesso!`);
        document.getElementById('new-coupon-modal').classList.remove('open');
        e.target.reset();
        await this.fetchBackendData();
        this.openCouponQrModal(code);
      } else {
        this.showToast(`${res.message}`);
      }
    } catch (err) {
      this.showToast('Erro ao criar cupom.');
    }
  }

  async resetCoupon(code) {
    try {
      const res = await fetch(`/api/v1/coupons/${encodeURIComponent(code)}/reset`, { method: 'POST', headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (res.success) {
        this.showToast(`Cupom ${code} resetado para disponível.`);
        await this.fetchBackendData();
      }
    } catch (_) {}
  }

  async resetAllCoupons() {
    try {
      const res = await fetch('/api/v1/coupons/reset-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
        body: JSON.stringify({ scope: 'ALL_COUPONS' })
      }).then(r => r.json());
      if (res.success) {
        this.showToast('Todos os cupons foram resetados (usos e CPFs registrados).');
        await this.fetchBackendData();
      }
    } catch (_) {}
  }

  async deleteCoupon(code) {
    if (!confirm(`Deseja realmente excluir o cupom promocional "${code}"?`)) return;
    try {
      const res = await fetch(`/api/v1/coupons/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${this.token}` } }).then(r => r.json());
      if (res.success) {
        this.showToast(`Cupom ${code} excluído.`);
        await this.fetchBackendData();
      }
    } catch (_) {}
  }
}

// Inicializa a aplicação
document.addEventListener('DOMContentLoaded', () => {
  window.app = new CapaxeroDashboard();
});
