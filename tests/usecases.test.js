/**
 * Testes de caso de uso — landing page, login, perfil, senha e sessões.
 *
 * Sobe o servidor real numa porta própria, sobre um banco JSON temporário e vazio
 * (só o CRPADMIN do seed), e exercita tudo por HTTP. Não toca em data/ e não usa Postgres.
 *
 * Uso:  npm run test:usecases      (ou)      node --test tests/usecases.test.js
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.USECASE_PORT || 3991);
const BASE = `http://127.0.0.1:${PORT}`;
const AUTH = `${BASE}/api/v1/auth`;
const ADMIN = { login: 'CRPADMIN', password: '210602' }; // senha que o seed reaplica a cada boot

let server;
let tmpDir;
let serverLog = '';
let seq = 0;

/* ---------------------------------------------------------------- helpers */

async function http(method, url, { token, body, ua } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ua) headers['User-Agent'] = ua;
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* não é JSON (HTML, imagem…) */ }
  return { status: res.status, json, text, headers: res.headers };
}

const get = (p, o) => http('GET', p.startsWith('http') ? p : BASE + p, o);
const auth = (method, p, o) => http(method, AUTH + p, o);

async function login(creds, ua) {
  const r = await auth('POST', '/login', { body: creds, ua });
  assert.equal(r.status, 200, `login falhou: ${r.text}`);
  return { token: r.json.data.token, user: r.json.data.user };
}

const adminToken = async () => (await login(ADMIN)).token;

/** Cria um dono novo (via CRPADMIN) e devolve credenciais + id. */
async function newOwner(extra = {}) {
  seq += 1;
  const n = `${Date.now()}${seq}`;
  const owner = {
    email: `dono${n}@teste.com`,
    password: 'Senha#2026',
    responsible_name: `Dono Teste ${seq}`,
    phone: '(85) 99999-0000',
    company_name: `Empresa ${seq}`,
    cnpj: `${String(10000000 + seq).padStart(8, '0')}/0001-${String(10 + (seq % 80))}`,
    username: `dono${n}`,
    ...extra
  };
  const r = await auth('POST', '/register', { token: await adminToken(), body: owner });
  assert.equal(r.status, 200, `register falhou: ${r.text}`);
  return { ...owner, id: r.json.data.user.id };
}

/** Dono já logado. */
async function ownerSession(extra) {
  const o = await newOwner(extra);
  const s = await login({ login: o.email, password: o.password });
  // O /register já abre uma sessão para o dono novo; descarta para o teste começar com uma só
  await auth('DELETE', '/sessions/others', { token: s.token });
  return { ...o, token: s.token };
}

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return;
    } catch (_) { /* ainda subindo */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error(`Servidor não subiu em ${BASE}.\n${serverLog}`);
}

/* ------------------------------------------------------------ ciclo de vida */

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capaxero-usecases-'));
  server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: '',
      PORT: String(PORT),
      CAPAXERO_DB_FILE: path.join(tmpDir, 'db.json')
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stdout.on('data', d => { serverLog += d; });
  server.stderr.on('data', d => { serverLog += d; });
  await waitForServer();
});

after(async () => {
  if (server && !server.killed) {
    server.kill();
    await new Promise(r => setTimeout(r, 300));
  }
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

/* ================================================================== testes */

describe('Landing page e arquivos estáticos', () => {
  let landing;
  before(async () => { landing = await get('/conheca'); });

  it('01 · /conheca responde 200 com HTML', () => {
    assert.equal(landing.status, 200);
    assert.match(landing.headers.get('content-type') || '', /text\/html/);
  });

  it('02 · /conheca/ (com barra final) também abre a landing', async () => {
    const r = await get('/conheca/');
    assert.equal(r.status, 200);
    assert.match(r.text, /Capacete limpo/);
  });

  it('03 · a landing tem título, descrição e um único h1', () => {
    assert.match(landing.text, /<title>[^<]*Capaxero[^<]*<\/title>/);
    assert.match(landing.text, /<meta name="description" content="[^"]{30,}"/);
    assert.equal((landing.text.match(/<h1[\s>]/g) || []).length, 1);
  });

  it('04 · todas as imagens da landing existem no servidor', async () => {
    const srcs = [...new Set([...landing.text.matchAll(/src="(\/assets\/[^"]+)"/g)].map(m => m[1]))];
    assert.ok(srcs.length >= 8, `esperava várias imagens, achei ${srcs.length}`);
    for (const src of srcs) {
      const r = await fetch(BASE + src);
      assert.equal(r.status, 200, `imagem quebrada: ${src}`);
      assert.match(r.headers.get('content-type') || '', /^image\//, src);
    }
  });

  it('05 · todo link âncora (#secao) aponta para um id que existe', () => {
    const ids = new Set([...landing.text.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
    const anchors = [...new Set([...landing.text.matchAll(/href="#([^"]+)"/g)].map(m => m[1]))];
    for (const a of anchors) assert.ok(ids.has(a), `âncora sem destino: #${a}`);
  });

  it('06 · a landing leva ao painel de login (link para /)', () => {
    assert.match(landing.text, /href="\/"[^>]*>\s*Entrar/);
  });

  it('07 · a landing não promete dados que não existem (sem números inventados)', () => {
    assert.doesNotMatch(landing.text, /R\$\s?\d/);
    assert.doesNotMatch(landing.text, /\d+\s?(máquinas|clientes|parceiros) (ativos|atendidos)/i);
  });

  it('08 · / continua servindo o painel, agora com o CSS da marca', async () => {
    const r = await get('/');
    assert.equal(r.status, 200);
    assert.match(r.text, /css\/brand\.css/);
    assert.match(r.text, /id="auth-screen"/);
  });

  it('09 · brand.css e as duas versões da logo são servidos', async () => {
    for (const p of ['/css/brand.css', '/assets/logo-capaxero.png', '/assets/logo-capaxero-escuro.png']) {
      const r = await fetch(BASE + p);
      assert.equal(r.status, 200, p);
    }
  });

  it('10 · o painel tem a página Configurações e não tem mais o modal antigo de perfil', async () => {
    const r = await get('/');
    assert.match(r.text, /id="page-configuracoes"/);
    assert.match(r.text, /data-page="configuracoes"/);
    assert.doesNotMatch(r.text, /id="edit-profile-modal"/);
    assert.doesNotMatch(r.text, /logo-capaxero\.jpg/);
  });
});

describe('Login', () => {
  it('11 · admin entra e recebe token e usuário', async () => {
    const r = await auth('POST', '/login', { body: ADMIN });
    assert.equal(r.status, 200);
    assert.equal(r.json.success, true);
    assert.match(r.json.data.token, /^CPX_SESS_[0-9a-f]{64}$/);
    assert.equal(r.json.data.user.role, 'CRPADMIN');
  });

  it('12 · a resposta do login nunca traz o hash da senha', async () => {
    const r = await auth('POST', '/login', { body: ADMIN });
    assert.equal('password_hash' in r.json.data.user, false);
    assert.doesNotMatch(r.text, /password_hash/);
  });

  it('13 · senha errada devolve 401 sem token', async () => {
    const r = await auth('POST', '/login', { body: { login: ADMIN.login, password: 'errada' } });
    assert.equal(r.status, 401);
    assert.equal(r.json.success, false);
    assert.equal(r.json.data, undefined);
  });

  it('14 · usuário inexistente devolve 401', async () => {
    const r = await auth('POST', '/login', { body: { login: 'ninguem@nada.com', password: 'x1234' } });
    assert.equal(r.status, 401);
  });

  it('15 · login sem senha ou sem usuário devolve 400', async () => {
    assert.equal((await auth('POST', '/login', { body: { login: 'CRPADMIN' } })).status, 400);
    assert.equal((await auth('POST', '/login', { body: { password: '210602' } })).status, 400);
    assert.equal((await auth('POST', '/login', { body: {} })).status, 400);
  });

  it('16 · o usuário não diferencia maiúsculas de minúsculas', async () => {
    const r = await auth('POST', '/login', { body: { login: 'crpadmin', password: ADMIN.password } });
    assert.equal(r.status, 200);
  });

  it('17 · dono entra pelo e-mail', async () => {
    const o = await newOwner();
    const r = await auth('POST', '/login', { body: { login: o.email, password: o.password } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.user.role, 'OWNER');
  });

  it('18 · dono entra pelo CNPJ digitado só com números', async () => {
    const o = await newOwner();
    const digits = o.cnpj.replace(/\D/g, '');
    const r = await auth('POST', '/login', { body: { login: digits, password: o.password } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.user.id, o.id);
  });

  it('19 · cada login gera um token diferente', async () => {
    const a = await login(ADMIN);
    const b = await login(ADMIN);
    assert.notEqual(a.token, b.token);
  });
});

describe('Reabrir o painel (GET /auth/me)', () => {
  it('20 · com token válido devolve o usuário direto em data', async () => {
    const o = await ownerSession();
    const r = await auth('GET', '/me', { token: o.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.id, o.id);
    assert.equal(r.json.data.email, o.email.toLowerCase());
  });

  it('21 · sem token devolve 401', async () => {
    assert.equal((await auth('GET', '/me')).status, 401);
  });

  it('22 · token inventado devolve 401', async () => {
    assert.equal((await auth('GET', '/me', { token: 'CPX_SESS_' + 'a'.repeat(64) })).status, 401);
  });

  it('23 · a rota sem /v1 (/auth/me) funciona igual', async () => {
    const { token } = await login(ADMIN);
    const r = await http('GET', `${BASE}/auth/me`, { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.role, 'CRPADMIN');
  });

  it('24 · /me nunca expõe o hash da senha', async () => {
    const { token } = await login(ADMIN);
    const r = await auth('GET', '/me', { token });
    assert.doesNotMatch(r.text, /password_hash/);
  });
});

describe('Cadastro de dono (só admin)', () => {
  it('25 · admin cadastra um dono e o dono já consegue entrar', async () => {
    const o = await newOwner();
    const r = await auth('POST', '/login', { body: { login: o.email, password: o.password } });
    assert.equal(r.status, 200);
  });

  it('26 · dono não pode cadastrar outro dono (403)', async () => {
    const o = await ownerSession();
    const r = await auth('POST', '/register', {
      token: o.token,
      body: { email: 'x@y.com', password: 'abcd1234', responsible_name: 'X', cnpj: '99.999.999/0001-99' }
    });
    assert.equal(r.status, 403);
  });

  it('27 · sem login o cadastro é recusado', async () => {
    const r = await auth('POST', '/register', {
      body: { email: 'x@y.com', password: 'abcd1234', responsible_name: 'X', cnpj: '99.999.999/0001-98' }
    });
    assert.ok([401, 403].includes(r.status), `status ${r.status}`);
  });

  it('28 · cadastro sem CNPJ devolve 400', async () => {
    const r = await auth('POST', '/register', {
      token: await adminToken(),
      body: { email: `sem-cnpj-${Date.now()}@t.com`, password: 'abcd1234', responsible_name: 'Sem CNPJ' }
    });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /CNPJ/i);
  });

  it('29 · e-mail repetido devolve 400', async () => {
    const o = await newOwner();
    const r = await auth('POST', '/register', {
      token: await adminToken(),
      body: { email: o.email.toUpperCase(), password: 'abcd1234', responsible_name: 'Clone', cnpj: '77.777.777/0001-77' }
    });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /e-mail/i);
  });

  it('30 · CNPJ repetido devolve 400', async () => {
    const o = await newOwner();
    const r = await auth('POST', '/register', {
      token: await adminToken(),
      body: { email: `outro-${Date.now()}@t.com`, password: 'abcd1234', responsible_name: 'Clone', cnpj: o.cnpj }
    });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /CNPJ/i);
  });
});

describe('Configurações · Perfil (PUT /auth/profile)', () => {
  it('31 · atualiza nome, telefone e empresa', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/profile', {
      token: o.token,
      body: { responsible_name: 'Nome Novo', phone: '(85) 98888-7777', company_name: 'Empresa Nova' }
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.responsible_name, 'Nome Novo');
    assert.equal(r.json.data.phone, '(85) 98888-7777');
    assert.equal(r.json.data.company_name, 'Empresa Nova');
  });

  it('32 · a alteração aparece em /me depois (inclusive para a sessão aberta)', async () => {
    const o = await ownerSession();
    await auth('PUT', '/profile', { token: o.token, body: { responsible_name: 'Persistido' } });
    const me = await auth('GET', '/me', { token: o.token });
    assert.equal(me.json.data.responsible_name, 'Persistido');
  });

  it('33 · e-mail inválido devolve 400 e não altera nada', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/profile', { token: o.token, body: { email: 'isso-nao-e-email' } });
    assert.equal(r.status, 400);
    const me = await auth('GET', '/me', { token: o.token });
    assert.equal(me.json.data.email, o.email.toLowerCase());
  });

  it('34 · e-mail de outra conta devolve 400', async () => {
    const a = await ownerSession();
    const b = await ownerSession();
    const r = await auth('PUT', '/profile', { token: b.token, body: { email: a.email } });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /e-mail/i);
  });

  it('35 · conflito de e-mail ignora maiúsculas', async () => {
    const a = await ownerSession();
    const b = await ownerSession();
    const r = await auth('PUT', '/profile', { token: b.token, body: { email: a.email.toUpperCase() } });
    assert.equal(r.status, 400);
  });

  it('36 · trocar o e-mail para um livre funciona e o login passa a usar o novo', async () => {
    const o = await ownerSession();
    const novo = `novo${Date.now()}@teste.com`;
    const r = await auth('PUT', '/profile', { token: o.token, body: { email: novo } });
    assert.equal(r.status, 200);
    const l = await auth('POST', '/login', { body: { login: novo, password: o.password } });
    assert.equal(l.status, 200);
  });

  it('37 · sem login devolve 401', async () => {
    assert.equal((await auth('PUT', '/profile', { body: { responsible_name: 'X' } })).status, 401);
  });

  it('38 · trocar a senha pelo perfil sem a senha atual é recusado', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/profile', { token: o.token, body: { password: 'OutraSenha#1' } });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /senha atual/i);
    const l = await auth('POST', '/login', { body: { login: o.email, password: o.password } });
    assert.equal(l.status, 200, 'a senha antiga deve continuar valendo');
  });

  it('39 · trocar a senha pelo perfil com a senha atual funciona', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/profile', {
      token: o.token,
      body: { password: 'OutraSenha#1', current_password: o.password }
    });
    assert.equal(r.status, 200);
    const l = await auth('POST', '/login', { body: { login: o.email, password: 'OutraSenha#1' } });
    assert.equal(l.status, 200);
  });

  it('40 · o perfil não deixa mudar usuário de acesso nem virar admin', async () => {
    const o = await ownerSession();
    await auth('PUT', '/profile', { token: o.token, body: { role: 'CRPADMIN', username: 'invasor', cnpj: '00.000.000/0001-00' } });
    const me = (await auth('GET', '/me', { token: o.token })).json.data;
    assert.equal(me.role, 'OWNER');
    assert.equal(me.username, o.username);
  });

  it('41 · a edição de perfil não altera a conta de outro usuário', async () => {
    const a = await ownerSession();
    const b = await ownerSession();
    await auth('PUT', '/profile', { token: a.token, body: { responsible_name: 'Só da A' } });
    const meB = (await auth('GET', '/me', { token: b.token })).json.data;
    assert.equal(meB.responsible_name, b.responsible_name);
  });
});

describe('Configurações · Troca de senha (PUT /auth/password)', () => {
  it('42 · senha atual errada devolve 400', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: 'errada', new_password: 'NovaSenha#2026' } });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /atual/i);
  });

  it('43 · nova senha com menos de 8 caracteres devolve 400', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: 'abc1234' } });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /8 caracteres/);
  });

  it('44 · nova senha igual à atual devolve 400', async () => {
    const o = await ownerSession({ password: 'SenhaLonga#1' });
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: o.password } });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /diferente/i);
  });

  it('45 · campos ausentes devolvem 400', async () => {
    const o = await ownerSession();
    assert.equal((await auth('PUT', '/password', { token: o.token, body: {} })).status, 400);
    assert.equal((await auth('PUT', '/password', { token: o.token, body: { current_password: o.password } })).status, 400);
    assert.equal((await auth('PUT', '/password', { token: o.token, body: { new_password: 'NovaSenha#2026' } })).status, 400);
  });

  it('46 · sem login devolve 401', async () => {
    const r = await auth('PUT', '/password', { body: { current_password: 'a', new_password: 'NovaSenha#2026' } });
    assert.equal(r.status, 401);
  });

  it('47 · troca com sucesso: a nova senha entra e a antiga não', async () => {
    const o = await ownerSession();
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: 'NovaSenha#2026' } });
    assert.equal(r.status, 200);
    assert.equal((await auth('POST', '/login', { body: { login: o.email, password: 'NovaSenha#2026' } })).status, 200);
    assert.equal((await auth('POST', '/login', { body: { login: o.email, password: o.password } })).status, 401);
  });

  it('48 · a sessão que trocou a senha continua ativa', async () => {
    const o = await ownerSession();
    await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: 'NovaSenha#2026' } });
    assert.equal((await auth('GET', '/me', { token: o.token })).status, 200);
  });

  it('49 · as outras sessões da conta são encerradas e a resposta diz quantas', async () => {
    const o = await ownerSession();
    const outra = await login({ login: o.email, password: o.password });
    const terceira = await login({ login: o.email, password: o.password });
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: 'NovaSenha#2026' } });
    assert.equal(r.json.data.closedSessions, 2);
    assert.equal((await auth('GET', '/me', { token: outra.token })).status, 401);
    assert.equal((await auth('GET', '/me', { token: terceira.token })).status, 401);
  });

  it('50 · a nova senha vale exatamente como digitada, inclusive com espaços nas pontas', async () => {
    const o = await ownerSession();
    const nova = '  espaço Senha 123  ';
    const r = await auth('PUT', '/password', { token: o.token, body: { current_password: o.password, new_password: nova } });
    assert.equal(r.status, 200);
    assert.equal((await auth('POST', '/login', { body: { login: o.email, password: nova } })).status, 200);
  });
});

describe('Configurações · Sessões e dispositivos', () => {
  it('51 · lista a sessão atual marcada como current, com navegador e IP', async () => {
    const o = await ownerSession();
    const r = await auth('GET', '/sessions', { token: o.token });
    assert.equal(r.status, 200);
    const atual = r.json.data.find(s => s.current);
    assert.ok(atual, 'sessão atual não marcada');
    assert.ok(atual.ip, 'sem IP');
    assert.ok(atual.createdAt && atual.lastSeenAt);
  });

  it('52 · a lista guarda o user-agent de cada login', async () => {
    const o = await ownerSession();
    await login({ login: o.email, password: o.password }, 'MeuNavegadorDeTeste/1.0');
    const r = await auth('GET', '/sessions', { token: o.token });
    assert.ok(r.json.data.some(s => s.userAgent === 'MeuNavegadorDeTeste/1.0'));
  });

  it('53 · a lista nunca expõe o token de ninguém', async () => {
    const o = await ownerSession();
    await login({ login: o.email, password: o.password });
    const r = await auth('GET', '/sessions', { token: o.token });
    assert.doesNotMatch(r.text, /CPX_SESS_/);
    assert.ok(r.json.data.every(s => !('token' in s)));
  });

  it('54 · só aparecem as sessões da própria conta', async () => {
    const a = await ownerSession();
    const b = await ownerSession();
    const r = await auth('GET', '/sessions', { token: a.token });
    assert.equal(r.json.data.length, 1);
    const rb = await auth('GET', '/sessions', { token: b.token });
    assert.notEqual(r.json.data[0].id, rb.json.data[0].id);
  });

  it('55 · sem login devolve 401', async () => {
    assert.equal((await auth('GET', '/sessions')).status, 401);
    assert.equal((await auth('DELETE', '/sessions/others')).status, 401);
  });

  it('56 · encerrar uma sessão específica derruba só ela', async () => {
    const o = await ownerSession();
    const outra = await login({ login: o.email, password: o.password });
    const lista = (await auth('GET', '/sessions', { token: o.token })).json.data;
    const alvo = lista.find(s => !s.current);
    const r = await auth('DELETE', `/sessions/${alvo.id}`, { token: o.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.closedSessions, 1);
    assert.equal((await auth('GET', '/me', { token: outra.token })).status, 401);
    assert.equal((await auth('GET', '/me', { token: o.token })).status, 200);
  });

  it('57 · id de sessão inexistente devolve 404', async () => {
    const o = await ownerSession();
    const r = await auth('DELETE', '/sessions/naoexiste', { token: o.token });
    assert.equal(r.status, 404);
  });

  it('58 · a sessão atual não se encerra pelo próprio id', async () => {
    const o = await ownerSession();
    const atual = (await auth('GET', '/sessions', { token: o.token })).json.data.find(s => s.current);
    const r = await auth('DELETE', `/sessions/${atual.id}`, { token: o.token });
    assert.equal(r.status, 404);
    assert.equal((await auth('GET', '/me', { token: o.token })).status, 200);
  });

  it('59 · "encerrar as outras" derruba todas menos a atual, e não toca em outras contas', async () => {
    const a = await ownerSession();
    const b = await ownerSession();
    const a2 = await login({ login: a.email, password: a.password });
    const a3 = await login({ login: a.email, password: a.password });
    const r = await auth('DELETE', '/sessions/others', { token: a.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.closedSessions, 2);
    assert.equal((await auth('GET', '/me', { token: a2.token })).status, 401);
    assert.equal((await auth('GET', '/me', { token: a3.token })).status, 401);
    assert.equal((await auth('GET', '/me', { token: a.token })).status, 200);
    assert.equal((await auth('GET', '/me', { token: b.token })).status, 200);
  });

  it('60 · sair (logout) invalida o token no servidor', async () => {
    const o = await ownerSession();
    const r = await auth('POST', '/logout', { token: o.token });
    assert.equal(r.status, 200);
    assert.equal((await auth('GET', '/me', { token: o.token })).status, 401);
    assert.equal((await auth('GET', '/sessions', { token: o.token })).status, 401);
  });
});
