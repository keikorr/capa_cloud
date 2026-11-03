/* ============================================================
   Capaxero Cloud — Página do técnico (link por OM, sem login)
   Abre a OM pelo token do link e envia o relatório de atendimento.
   ============================================================ */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = new URLSearchParams(location.search).get('t') || '';
  const api = `/api/v1/tecnico/om/${encodeURIComponent(token)}`;
  const NAME_KEY = 'cpx_tecnico_nome';
  let om = null;

  const show = (id) => ['tech-loading', 'tech-error', 'tech-content'].forEach(x => { $(x).hidden = x !== id; });
  const fail = (msg) => { $('tech-error-msg').textContent = msg; show('tech-error'); };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fmtDT = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

  function addPart(part = {}) {
    const row = document.createElement('div');
    row.className = 'om-part-row';
    row.innerHTML = `
      <input class="form-control" data-part="name" maxlength="120" placeholder="Peça ou material" value="${esc(part.name || '')}" aria-label="Peça ou material">
      <input class="form-control" data-part="qty" type="number" min="1" max="999" value="${Number(part.qty) || 1}" aria-label="Quantidade">
      <button type="button" class="om-part-remove" data-remove-part aria-label="Remover peça">✕</button>`;
    $('t-parts').appendChild(row);
  }

  function refresh() {
    const boxes = $('t-checklist').querySelectorAll('input');
    $('t-check-count').textContent = `${[...boxes].filter(b => b.checked).length} de ${boxes.length}`;

    const a = $('t-arrival').value, d = $('t-departure').value, el = $('t-duration');
    el.classList.remove('is-error');
    if (!a || !d) el.textContent = '';
    else {
      const mins = (+d.slice(0, 2) * 60 + +d.slice(3)) - (+a.slice(0, 2) * 60 + +a.slice(3));
      if (mins < 0) { el.textContent = 'A saída está antes da chegada.'; el.classList.add('is-error'); }
      else el.textContent = `Tempo no local: ${Math.floor(mins / 60) ? `${Math.floor(mins / 60)} h ` : ''}${mins % 60} min`;
    }

    const resolved = document.querySelector('input[name="t-outcome"]:checked')?.value === 'RESOLVIDO';
    $('t-close-wrap').style.display = resolved && !om?.resolved ? '' : 'none';
    if (!resolved) $('t-close').checked = false;
  }

  function fill(data) {
    om = data;
    const r = data.report || {};
    document.title = `OM ${data.code} · ${data.machine}`;
    $('tech-om-code').textContent = `OM ${data.code} · aberta em ${data.openedAt ? new Date(data.openedAt).toLocaleDateString('pt-BR') : '—'}`;
    $('tech-machine').textContent = data.machine;
    $('tech-local').textContent = data.local || '';
    $('tech-issue').innerHTML = `
      <span class="om-chip" data-tone="orange">${esc(data.priority)}</span>
      <span class="om-chip" data-tone="neutral">${esc(data.issueType)}</span>
      <p>${esc(data.message || 'Sem descrição informada na abertura.')}</p>`;

    $('t-technician').value = r.technician || localStorageGet(NAME_KEY) || '';
    $('t-date').value = r.visitDate || today();
    $('t-date').max = today();
    $('t-arrival').value = r.arrivalTime || '';
    $('t-departure').value = r.departureTime || '';
    $('t-cause').value = r.cause || '';
    $('t-diagnosis').value = r.diagnosis || '';
    $('t-service').value = r.serviceDone || '';
    $('t-liters').value = r.sanitizerLiters ?? '';
    $('t-next').value = r.nextSteps || '';
    $('t-checklist').querySelectorAll('input').forEach(b => { b.checked = r.checklist?.[b.value] === true; });
    document.querySelectorAll('input[name="t-outcome"]').forEach(x => { x.checked = x.value === r.outcome; });
    $('t-parts').innerHTML = '';
    (r.parts || []).forEach(addPart);

    // OM encerrada: só consulta
    const closed = data.resolved;
    $('tech-closed').hidden = !closed;
    if (closed) $('tech-closed').textContent = `Esta OM foi encerrada em ${fmtDT(data.resolvedAt)}. O relatório fica apenas para consulta.`;
    $('tech-form').querySelectorAll('input, select, textarea, button').forEach(el => { el.disabled = closed; });
    $('tech-form').querySelector('.tech-actions').hidden = closed;
    $('tech-done').hidden = true;
    $('tech-form').hidden = false;
    refresh();
  }

  function localStorageGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* opcional */ } }

  async function load() {
    if (!token) return fail('Este link está incompleto. Peça o link da OM novamente.');
    try {
      const res = await fetch(api).then(r => r.json());
      if (!res.success) return fail(res.message || 'Link inválido.');
      fill(res.data);
      show('tech-content');
    } catch (_) {
      fail('Sem conexão com o servidor. Verifique a internet e tente de novo.');
    }
  }

  $('t-checklist').addEventListener('change', refresh);
  ['t-arrival', 't-departure'].forEach(id => $(id).addEventListener('input', refresh));
  document.querySelectorAll('input[name="t-outcome"]').forEach(r => r.addEventListener('change', refresh));
  $('t-add-part').addEventListener('click', () => { addPart(); $('t-parts').lastElementChild.querySelector('input').focus(); });
  $('t-parts').addEventListener('click', (e) => { const b = e.target.closest('[data-remove-part]'); if (b) b.closest('.om-part-row').remove(); });
  $('tech-edit-again').addEventListener('click', () => { $('tech-done').hidden = true; $('tech-form').hidden = false; window.scrollTo(0, 0); });

  $('tech-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('t-error');
    const v = (id) => $(id).value.trim();
    const checklist = {};
    $('t-checklist').querySelectorAll('input').forEach(b => { checklist[b.value] = b.checked; });
    const body = {
      technician: v('t-technician'), visitDate: v('t-date'), arrivalTime: v('t-arrival'), departureTime: v('t-departure'),
      cause: v('t-cause'), diagnosis: v('t-diagnosis'), serviceDone: v('t-service'), checklist,
      parts: [...$('t-parts').querySelectorAll('.om-part-row')].map(r => ({ name: r.querySelector('[data-part="name"]').value.trim(), qty: Number(r.querySelector('[data-part="qty"]').value) || 1 })).filter(p => p.name),
      sanitizerLiters: v('t-liters'), outcome: document.querySelector('input[name="t-outcome"]:checked')?.value || '',
      nextSteps: v('t-next'), closeOrder: $('t-close').checked
    };
    const missing = [];
    if (!body.technician) missing.push('seu nome');
    if (!body.visitDate) missing.push('a data da visita');
    if (!body.cause) missing.push('a causa encontrada');
    if (!body.serviceDone) missing.push('o serviço executado');
    if (!body.outcome) missing.push('o resultado');
    if (missing.length) {
      err.textContent = `Preencha ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} e ${missing[missing.length - 1]}` : missing[0]}.`;
      err.style.display = 'block';
      return;
    }
    err.style.display = 'none';

    const btn = $('t-submit');
    btn.disabled = true; btn.classList.add('is-loading');
    try {
      const res = await fetch(`${api}/report`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
      if (!res.success) { err.textContent = res.message || 'Não foi possível enviar.'; err.style.display = 'block'; return; }
      localStorageSet(NAME_KEY, body.technician);
      fill(res.data);
      $('tech-done-msg').textContent = res.message;
      $('tech-edit-again').hidden = res.data.resolved;
      $('tech-form').hidden = true;
      $('tech-done').hidden = false;
      window.scrollTo(0, 0);
    } catch (_) {
      err.textContent = 'Sem conexão com o servidor. Seus dados continuam aqui; tente enviar de novo.';
      err.style.display = 'block';
    } finally {
      btn.disabled = false; btn.classList.remove('is-loading');
    }
  });

  load();
})();
