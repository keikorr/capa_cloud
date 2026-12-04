/* ============================================================
   Capaxero Cloud — Relatório de pagamento de indicações
   Quanto o parceiro (ex.: FAN ENERGY) repassa a cada indicador num período.
   Parceiros FAN saem com a identidade visual da campanha FAN postos × Capaxero
   (azul-marinho, azul vivo, títulos em itálico pesado e o logo FAN com arcos vermelhos).
   Funciona no navegador (window.CpxReferralReport) e no Node (module.exports).
   ============================================================ */
(function (root) {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (cents) => 'R$ ' + ((Number(cents) || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const TZ = 'America/Sao_Paulo';
  const dBR = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: TZ });
  const dtBR = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  // `to` é exclusivo (meia-noite do dia seguinte): o último dia mostrado é o anterior
  const lastDay = (to) => new Date(new Date(to).getTime() - 1);

  const isFan = (partner) => /\bFAN\b/i.test(String(partner || ''));

  const FAN_LOGO = `
    <svg class="fan-logo" viewBox="0 0 230 96" role="img" aria-label="FAN postos">
      <path d="M22 50 C 22 26, 40 10, 66 8" fill="none" stroke="#d7262e" stroke-width="8" stroke-linecap="round"/>
      <text x="22" y="66" font-family="'Arial Black','Segoe UI Black',Impact,sans-serif" font-size="56" font-weight="900" font-style="italic" fill="#111" letter-spacing="-2">FAN</text>
      <path d="M176 70 C 194 62, 204 48, 204 28" fill="none" stroke="#d7262e" stroke-width="8" stroke-linecap="round"/>
      <text x="52" y="90" font-family="'Segoe UI',Arial,sans-serif" font-size="17" font-weight="600" fill="#5b5f66">postos</text>
    </svg>`;

  const CAPAXERO_MARK = `
    <div class="cpx-mark" aria-label="CAPAXERO"><span>CAPA</span><b>X</b><span>ERO</span></div>`;

  function sortItems(items, mode) {
    const list = [...items];
    if (mode === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    else if (mode === 'code') list.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
    else list.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, 'pt-BR'));
    return list;
  }

  /**
   * @param {object} data { from, to, partner, items:[{code,name,uses,amountCents,rewardCents}], totalUses, totalCents }
   * @param {object} opts { payout, generatedBy, includeZero, sort, autoPrint }
   */
  function renderHTML(data, opts = {}) {
    const fan = isFan(data.partner);
    const items = sortItems((data.items || []).filter(i => opts.includeZero || i.uses > 0), opts.sort || 'uses');
    const zeroCount = (data.items || []).filter(i => !i.uses).length;
    const rewards = [...new Set((data.items || []).map(i => i.rewardCents).filter(v => v > 0))];
    const rewardLabel = rewards.length === 1 ? brl(rewards[0]) : rewards.length ? 'variável' : '—';
    const payout = opts.payout || null;
    const partnerName = data.partner || 'Todos os parceiros';
    const period = `${dBR(data.from)} a ${dBR(lastDay(data.to))}`;
    const status = payout ? (payout.status === 'PAID' ? `PAGO em ${dBR(payout.paidAt)}` : 'A PAGAR') : 'PRÉVIA — período não registrado';

    const rows = items.length ? items.map((i, n) => `
      <tr>
        <td class="n">${n + 1}</td>
        <td class="code">${esc(i.code)}</td>
        <td>${esc(i.name)}</td>
        <td class="num">${i.uses}</td>
        <td class="num money">${brl(i.amountCents)}</td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty">Nenhuma indicação registrada neste período.</td></tr>';

    const theme = fan ? `
      --navy:#0b1733; --navy-2:#13254f; --blue:#1597e5; --blue-2:#3fb4ff; --red:#d7262e; --ink:#0f1626; --paper:#ffffff; --band:#1597e5;`
      : `
      --navy:#111827; --navy-2:#1f2937; --blue:#0071e3; --blue-2:#3a9bff; --red:#f5b301; --ink:#111827; --paper:#ffffff; --band:#0071e3;`;

    return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>Indicações ${esc(partnerName)} — ${esc(period)}</title>
<style>
  :root { ${theme} }
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9edf3; font-family: 'Segoe UI', Inter, Arial, sans-serif; color: var(--ink); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 210mm; min-height: 297mm; margin: 12px auto; background: var(--paper); position: relative; overflow: hidden; display: flex; flex-direction: column; }
  .heavy { font-family: 'Arial Black', 'Segoe UI Black', Impact, sans-serif; font-style: italic; font-weight: 900; text-transform: uppercase; letter-spacing: .01em; }
  header.hero { position: relative; background: linear-gradient(180deg, var(--navy) 0%, var(--navy-2) 100%); color: #fff; padding: 26px 34px 30px; overflow: hidden; }
  header.hero::before { content: ''; position: absolute; right: -60px; top: -40px; width: 340px; height: 340px; background: linear-gradient(135deg, transparent 46%, var(--blue) 46%, var(--blue-2) 54%, transparent 54%); opacity: .55; }
  header.hero::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: linear-gradient(90deg, var(--blue), var(--blue-2), var(--blue)); }
  .hero-top { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 20px; }
  .cpx-mark { font-family: 'Arial Black', 'Segoe UI Black', Impact, sans-serif; font-style: italic; font-weight: 900; font-size: 30px; letter-spacing: -.5px; color: #fff; display: flex; align-items: center; }
  .cpx-mark b { color: var(--blue-2); font-size: 40px; margin: 0 -2px; transform: skewX(-8deg); display: inline-block; text-shadow: 0 0 18px rgba(63,180,255,.55); }
  .fan-badge { background: #fff; border-radius: 14px; padding: 6px 14px 2px; box-shadow: 0 6px 20px rgba(0,0,0,.25); }
  .fan-logo { width: 132px; height: auto; display: block; }
  .hero h1 { position: relative; margin: 22px 0 6px; font-size: 30px; line-height: 1.05; }
  .hero h1 em { color: var(--blue-2); font-style: italic; }
  .hero .sub { position: relative; font-size: 13.5px; opacity: .9; font-weight: 600; letter-spacing: .02em; }
  .meta-row { position: relative; display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
  .chip { font-size: 11px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; padding: 5px 11px; border-radius: 999px; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); }
  .chip.status { background: ${payout && payout.status === 'PAID' ? '#1f9d55' : 'var(--red)'}; border-color: transparent; }
  .band { background: var(--band); color: #fff; padding: 18px 34px; display: grid; grid-template-columns: 1fr 1fr 1.4fr; gap: 16px; align-items: end; }
  .band .k { font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: rgba(255,255,255,.85); }
  .band .v { font-family: 'Arial Black', 'Segoe UI Black', Impact, sans-serif; font-style: italic; font-weight: 900; font-size: 24px; margin-top: 2px; }
  .band .total .v { font-size: 38px; line-height: 1; }
  .band .total .v::after { content: ''; display: block; height: 4px; margin-top: 6px; border-radius: 4px; background: var(--navy); width: 92%; transform: skewX(-20deg); }
  main { padding: 22px 34px 10px; flex: 1; }
  h2.sec { font-size: 15px; margin: 0 0 10px; color: var(--navy); }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  thead th { background: var(--navy); color: #fff; text-align: left; padding: 8px 10px; font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; }
  thead th.num { text-align: right; }
  tbody td { padding: 7px 10px; border-bottom: 1px solid #e3e8f0; }
  tbody tr:nth-child(even) td { background: #f3f7fc; }
  td.n { color: #8a93a3; width: 34px; }
  td.code { font-family: Consolas, 'JetBrains Mono', monospace; font-weight: 700; color: var(--navy); width: 80px; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.money { font-weight: 700; }
  td.empty { text-align: center; color: #8a93a3; padding: 24px; }
  tfoot td { padding: 10px; font-weight: 900; background: #e7f2fd; border-top: 2px solid var(--blue); font-size: 12.5px; }
  tfoot td.num { text-align: right; }
  .note { margin: 12px 0 0; font-size: 10.5px; color: #6b7383; line-height: 1.5; }
  .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin: 34px 0 8px; }
  .signs div { border-top: 1.5px solid #9aa3b2; padding-top: 6px; font-size: 11px; color: #4b5363; text-align: center; }
  footer { padding: 14px 34px 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; border-top: 4px solid var(--blue); }
  footer .fine { font-size: 10px; color: #7a8394; line-height: 1.45; }
  footer .fan-logo { width: 110px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .toolbar { position: fixed; bottom: 16px; right: 16px; display: flex; gap: 8px; z-index: 10; }
  .toolbar button { font: 700 13px 'Segoe UI', Arial, sans-serif; padding: 9px 16px; border-radius: 10px; border: 0; background: var(--navy); color: #fff; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
  @media print { body { background: #fff; } .page { margin: 0; } .toolbar { display: none; } }
</style></head>
<body>
  <div class="toolbar"><button onclick="window.print()">Salvar PDF / Imprimir</button></div>
  <div class="page">
    <header class="hero">
      <div class="hero-top">
        ${CAPAXERO_MARK}
        ${fan ? `<div class="fan-badge">${FAN_LOGO}</div>` : `<div class="chip">${esc(partnerName)}</div>`}
      </div>
      <h1 class="heavy">Relatório de <em>indicações</em></h1>
      <div class="sub">Repasse por indicação · ${esc(partnerName)}${payout?.label ? ` · ${esc(payout.label)}` : ''}</div>
      <div class="meta-row">
        <span class="chip">Período: ${esc(period)}</span>
        ${payout ? `<span class="chip">Janela ${esc(payout.id)}</span>` : ''}
        <span class="chip status">${esc(status)}</span>
      </div>
    </header>

    <section class="band">
      <div><div class="k">Indicações</div><div class="v">${data.totalUses || 0}</div></div>
      <div><div class="k">Valor por indicação</div><div class="v">${esc(rewardLabel)}</div></div>
      <div class="total"><div class="k">Total a pagar</div><div class="v">${brl(data.totalCents)}</div></div>
    </section>

    <main>
      <h2 class="sec heavy">Valor a pagar por indicador</h2>
      <table>
        <thead><tr><th>#</th><th>Código</th><th>Indicador</th><th class="num">Indicações</th><th class="num">Valor a pagar</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="3">TOTAL · ${items.filter(i => i.uses > 0).length} indicador(es)</td><td class="num">${data.totalUses || 0}</td><td class="num">${brl(data.totalCents)}</td></tr></tfoot>
      </table>
      <p class="note">
        Indicações contadas de ${esc(dBR(data.from))} 00:00 até ${esc(dBR(lastDay(data.to)))} 23:59 (horário de Brasília), somente usos com pagamento aprovado na máquina.
        Cada indicação vale o valor de repasse do código no momento do uso.${!opts.includeZero && zeroCount ? ` ${zeroCount} código(s) sem indicação no período não aparecem na lista.` : ''}
        ${payout ? `Janela registrada em ${esc(dtBR(payout.createdAt))}${payout.createdBy ? ` por ${esc(payout.createdBy)}` : ''}: os valores estão congelados.` : 'Prévia: registre a janela no painel para congelar estes valores.'}
      </p>
      <div class="signs">
        <div>Responsável ${esc(partnerName)}</div>
        <div>Responsável Capaxero</div>
      </div>
    </main>

    <footer>
      <div class="fine">
        Gerado em ${esc(dtBR(opts.generatedAt || new Date()))}${opts.generatedBy ? ` por ${esc(opts.generatedBy)}` : ''} · Capaxero Cloud<br>
        Higienização de capacetes · Capacete limpo, proteção garantida.
      </div>
      ${fan ? FAN_LOGO : CAPAXERO_MARK}
    </footer>
  </div>
  ${opts.autoPrint ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),350));<\/script>' : ''}
</body></html>`;
  }

  const api = { renderHTML, isFan, sortItems };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CpxReferralReport = api;
})(typeof window !== 'undefined' ? window : globalThis);
