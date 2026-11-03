/* ============================================================
   Capaxero Cloud — Relatórios de resultado (geral, por dono e por máquina)
   Cálculos e montagem do HTML no padrão visual do relatório mensal.
   Funciona no navegador (window.CpxReports) e no Node (module.exports), para testes.
   ============================================================ */
(function (root) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = (v) => (v < 0 ? '-R$ ' : 'R$ ') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + '%';
  const ddmm = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const ddmmyyyy = (d) => `${ddmm(d)}/${d.getFullYear()}`;

  // Custos que valem para uma máquina: os gerais, trocando os que ela ajustou, mais os só dela
  function effectiveCosts(items, devno) {
    const own = items.filter(c => c.scope === devno);
    const overrides = new Map(own.filter(c => c.replaces).map(c => [c.replaces, c]));
    return [
      // o ajuste ocupa o lugar do item geral, para a ordem da tabela não mudar
      ...items.filter(c => c.scope === 'ALL').map(c => overrides.has(c.id)
        ? { ...overrides.get(c.id), origin: 'ajustado' }
        : { ...c, origin: 'geral' }),
      ...own.filter(c => !c.replaces).map(c => ({ ...c, origin: 'maquina' }))
    ];
  }

  // Fórmulas do relatório mensal:
  //   fixos   = soma dos custos fixos cobrados (com reajuste anual, x meses)
  //   antes   = faturamento − fixos
  //   percentuais (marketing, manutenção…) incidem sobre "antes" quando positivo
  //   líquido = antes − percentuais
  function computeResult({ revenue, cycles, costs, annualAdjustmentPct = 0, months = 1 }) {
    const factor = 1 + (Number(annualAdjustmentPct) || 0) / 100;
    const fixedLines = costs.filter(c => c.kind === 'FIXED').map(c => {
      const monthly = r2(c.value * factor);
      return { name: c.name, kind: 'FIXED', value: c.value, monthly, exempt: !!c.exempt, charged: c.exempt ? 0 : r2(monthly * months), origin: c.origin };
    });
    const fixed = r2(fixedLines.reduce((s, l) => s + l.charged, 0));
    const before = r2(revenue - fixed);
    const percentLines = costs.filter(c => c.kind === 'PERCENT').map(c => ({
      name: c.name, kind: 'PERCENT', value: c.value, exempt: !!c.exempt, origin: c.origin,
      charged: c.exempt || before <= 0 ? 0 : r2(before * c.value / 100)
    }));
    const percentTotal = r2(percentLines.reduce((s, l) => s + l.charged, 0));
    const net = r2(before - percentTotal);
    return { revenue: r2(revenue), cycles, fixedLines, percentLines, fixed, before, percentTotal, totalCost: r2(fixed + percentTotal), net, months, annualAdjustmentPct: Number(annualAdjustmentPct) || 0 };
  }

  // Lista de dias [start, end) e séries diárias de faturamento e ciclos por máquina
  function dailySeries(transactions, devnos, start, end) {
    const days = [];
    for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d);
    const index = new Map(days.map((d, i) => [d.toDateString(), i]));
    const set = new Set(devnos);
    const series = {};
    devnos.forEach(dv => { series[dv] = { revenue: days.map(() => 0), cycles: days.map(() => 0) }; });
    for (const t of transactions) {
      if (t.status && t.status !== 'APPROVED') continue;
      if (!set.has(t.devno)) continue;
      const when = new Date(t.timestamp);
      if (!(when >= start && when < end)) continue;
      const i = index.get(new Date(when.getFullYear(), when.getMonth(), when.getDate()).toDateString());
      if (i == null) continue;
      series[t.devno].revenue[i] = r2(series[t.devno].revenue[i] + (Number(t.amount) || 0));
      series[t.devno].cycles[i] += 1;
    }
    return { days, series };
  }

  /**
   * Monta os dados de um relatório.
   * opts: { type: 'geral'|'dono'|'maquina', title, machines: [{devno, name, local}], transactions,
   *         start, end (Date, end exclusivo), costItems, annualAdjustmentPct, costMode: 'month'|'prorated', note }
   */
  function buildReport(opts) {
    const { days, series } = dailySeries(opts.transactions, opts.machines.map(m => m.devno), opts.start, opts.end);
    const months = opts.costMode === 'prorated' ? days.length / 30 : 1;
    const machines = opts.machines.map(m => {
      const s = series[m.devno];
      const result = computeResult({
        revenue: s.revenue.reduce((a, b) => a + b, 0),
        cycles: s.cycles.reduce((a, b) => a + b, 0),
        costs: effectiveCosts(opts.costItems, m.devno),
        annualAdjustmentPct: opts.annualAdjustmentPct,
        months
      });
      return { ...m, revenueDaily: s.revenue, cyclesDaily: s.cycles, result };
    });
    const sum = (f) => r2(machines.reduce((a, m) => a + f(m), 0));
    const total = {
      cycles: machines.reduce((a, m) => a + m.result.cycles, 0),
      revenue: sum(m => m.result.revenue),
      totalCost: sum(m => m.result.totalCost),
      fixed: sum(m => m.result.fixed),
      percentTotal: sum(m => m.result.percentTotal),
      net: sum(m => m.result.net),
      revenueDaily: days.map((_, i) => r2(machines.reduce((a, m) => a + m.revenueDaily[i], 0))),
      cyclesDaily: days.map((_, i) => machines.reduce((a, m) => a + m.cyclesDaily[i], 0))
    };
    const last = new Date(opts.end.getTime() - DAY_MS);
    return { ...opts, days, machines, total, months, startLabel: ddmmyyyy(opts.start), endLabel: ddmmyyyy(last) };
  }

  // ---------- HTML ----------
  const STYLE = `
  :root{--red:#b3282a;--graphite:#2a292c;--black:#0c0c0d;--bg:#ebecf1;--green:#1f7a3d;--muted:#cfcfd3;--ink:#111}
  *{box-sizing:border-box} html{background:#d9dae0} body{margin:0;font-family:'Montserrat',system-ui,sans-serif;color:var(--ink)}
  .toolbar{position:sticky;top:0;z-index:5;display:flex;gap:10px;align-items:center;justify-content:center;padding:12px;background:#1b1b1d;color:#fff;font-size:13px}
  .toolbar button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:9px 16px;cursor:pointer;background:#fff;color:#111}
  .page{width:924px;margin:24px auto;background:var(--bg);display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.18)}
  h1,h2{margin:0;text-align:center}
  .head{min-height:190px;padding:28px 0;position:relative;display:flex;align-items:center;justify-content:center;background:repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 2px,transparent 2px 46px),linear-gradient(180deg,#4a4a4d,#1b1b1d)}
  .logo{position:absolute;left:48px;top:50px;color:#fff;line-height:.95;font-weight:800;font-size:29px;letter-spacing:-.5px}
  .logo .row{display:flex;align-items:flex-start;gap:4px} .logo small{display:block;font-size:10px;font-weight:500;margin-top:3px;color:#d6d6d9}
  .title{text-align:center;color:#fff;max-width:560px}
  .title h1{font-size:40px;font-weight:800;letter-spacing:.5px} .title .period{margin-top:6px;font-size:21px;font-weight:500}
  .title .machine{margin-top:22px;font-size:22px;font-weight:700} .title .sub{margin-top:2px;font-size:14px;color:#d6d6d9}
  .title .loc{margin-top:6px;font-size:13px;font-weight:600}
  .desc{padding:38px 48px 30px;display:flex;flex-direction:column;gap:26px;align-items:center}
  .desc h2,.costs h2,.block h2{font-size:33px;font-weight:800}
  .kpis{width:100%;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
  .kpi{background:var(--black);border-radius:20px;padding:18px 14px 16px;display:flex;flex-direction:column;align-items:center;gap:12px;color:#fff}
  .kpi .l{font-size:15px;font-weight:500;text-align:center} .kpi .s{font-size:12px;color:var(--muted);text-align:center}
  .kpi .v{background:#fff;border-radius:14px;padding:9px 10px;width:100%;text-align:center;font-size:21px;font-weight:800;color:var(--red);white-space:nowrap}
  .note{font-size:13px;font-weight:600;text-align:center}
  .costs{background:var(--graphite);color:#fff;padding:38px 48px 30px;display:flex;flex-direction:column;gap:18px}
  .table{background:#fff;border-radius:20px;padding:14px 26px;color:var(--ink)}
  .tr{display:grid;grid-template-columns:minmax(0,1fr) 200px;gap:14px;align-items:center;min-height:30px;font-size:14px;border-bottom:1px solid #ece3e3}
  .tr.thead{border-bottom:2px solid var(--red);font-size:12px;font-weight:700;color:#3a393d;text-transform:uppercase;letter-spacing:.4px}
  .tr .val{text-align:right;font-weight:600} .tr.total{font-weight:700;background:#f6f1f1} .tr.total .val{font-weight:800}
  .tr.net{min-height:36px;font-size:16px;font-weight:800;border-bottom:0}
  .tr.m5{grid-template-columns:minmax(0,1.6fr) 70px 120px 120px 130px}
  .tr.m5 > div:not(:first-child){text-align:right}
  .costs .foot{font-size:12px;color:var(--muted);text-align:center;line-height:1.45}
  .block{padding:38px 48px 30px;display:flex;flex-direction:column;gap:18px}
  .hist{padding:42px 48px 30px;display:flex;flex-direction:column;gap:24px}
  .charts{display:flex;gap:32px} .chart{flex:1;min-width:0;display:flex;flex-direction:column;gap:14px} .chart h2{font-size:26px;font-weight:800}
  .plot{background:#fff;border-radius:10px;padding:14px 12px 10px;display:flex;flex-direction:column;gap:6px}
  .bars{height:250px;display:flex;align-items:flex-end;gap:2px}
  .col{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center}
  .col .n{font-size:8px;font-weight:700;height:11px;line-height:11px;white-space:nowrap} .col .b{width:100%;border-radius:2px 2px 0 0}
  .axis{display:flex;gap:2px;border-top:1px solid #d9d9dd;padding-top:5px}
  .axis span{flex:1;min-width:0;text-align:center;font-size:8px;font-weight:600;color:#3a393d;height:10px;line-height:10px;white-space:nowrap;overflow:visible}
  .vsep{width:1px;background:var(--ink);flex-shrink:0}
  .footer{min-height:56px;background:#1b1b1d;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:12px;font-weight:500;letter-spacing:.3px;padding:16px;text-align:center}
  @media print{ html{background:#fff} .toolbar{display:none} .page{margin:0 auto;box-shadow:none;break-after:page;-webkit-print-color-adjust:exact;print-color-adjust:exact} }`;

  const LOGO = `<div class="logo"><div>club</div><div>renda</div><div class="row"><span>passiva</span><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#c0302f" stroke-width="3.2" stroke-linecap="square" aria-hidden="true"><path d="M3 3H15V15"/><path d="M3 3L15 3"/></svg></div><small>by jonmag</small></div>`;

  function header(rep, mainLine, sub, loc) {
    // Custos mensais = relatório mensal (mesmo que o período passe de 30 dias, como no método atual)
    const title = rep.costMode === 'prorated' ? 'RELATÓRIO DO PERÍODO' : 'RELATÓRIO MENSAL';
    return `<div class="head">${LOGO}<div class="title"><h1>${title}</h1>
      <div class="period">${esc(rep.startLabel.slice(0, 5))} A ${esc(rep.endLabel)}</div>
      <div class="machine">${esc(mainLine)}</div><div class="sub">${esc(sub)}</div>${loc ? `<div class="loc">${esc(loc)}</div>` : ''}</div></div>`;
  }

  function kpiBlock(cycles, revenue, cost, net, costSub) {
    const k = [
      ['Ciclos Realizados', String(cycles), 'ciclos no período', 'var(--red)'],
      ['Quantidade Faturada', brl(revenue), 'faturado no período', 'var(--red)'],
      ['Custos Operacionais', brl(cost), costSub, 'var(--red)'],
      ['Resultado Líquido', brl(net), 'faturado menos custos', net >= 0 ? 'var(--green)' : 'var(--red)']
    ];
    return `<div class="kpis">${k.map(x => `<div class="kpi"><div class="l">${x[0]}</div><div class="v" style="color:${x[3]}">${x[1]}</div><div class="s">${x[2]}</div></div>`).join('')}</div>`;
  }

  function bars(values, days, color) {
    const max = Math.max(...values, 1);
    const H = 215;
    const step = Math.max(2, Math.ceil(days.length / 19));
    const cols = values.map(v => {
      const h = Math.max(2, Math.round(v / max * H));
      const lbl = v > 0 && v >= max * 0.4 ? Math.round(v) : '';
      return `<div class="col"><div class="n">${lbl}</div><div class="b" style="height:${h}px;background:${color}"></div></div>`;
    }).join('');
    const axis = days.map((d, i) => `<span>${i % step === 0 ? String(d.getDate()).padStart(2, '0') : ''}</span>`).join('');
    return `<div class="plot"><div class="bars">${cols}</div><div class="axis">${axis}</div></div>`;
  }

  function histBlock(rep, cyclesDaily, revenueDaily) {
    return `<section class="hist"><div class="charts">
      <div class="chart"><h2>Histórico de Ciclos</h2>${bars(cyclesDaily, rep.days, '#b3282a')}</div>
      <div class="vsep"></div>
      <div class="chart"><h2>Histórico Financeiro</h2>${bars(revenueDaily, rep.days, '#2a292c')}</div>
    </div><div class="note">Eixo: dia do mês, de ${esc(rep.startLabel.slice(0, 5))} a ${esc(rep.endLabel)}. Valores em reais no gráfico financeiro.</div></section>`;
  }

  function costNote(rep, res) {
    const exempt = [...res.fixedLines, ...res.percentLines].filter(l => l.exempt).map(l => l.name.toLowerCase());
    const base = rep.costMode === 'prorated'
      ? `Custos fixos proporcionais ao período (${rep.days.length} dias ÷ 30).`
      : 'Custos operacionais considerados como mensais.';
    const hasPct = res.percentLines.some(l => !l.exempt);
    return base + (exempt.length ? ` Isentos: ${exempt.join(', ')}.` : '') + (hasPct ? ' Percentuais incidem sobre o resultado positivo antes deles.' : '');
  }

  function machinePage(rep, m) {
    const res = m.result;
    const line = (label, val, cls = '', color = '') => `<div class="tr ${cls}"><div>${label}</div><div class="val"${color ? ` style="color:${color}"` : ''}>${val}</div></div>`;
    const monthLabel = rep.costMode === 'prorated' ? 'Valor no período' : 'Valor mensal';
    const rows = [
      `<div class="tr thead"><div>Item</div><div class="val" style="font-weight:700">${monthLabel}</div></div>`,
      ...res.fixedLines.map(l => line(esc(l.exempt ? `${l.name} (${brl(l.monthly)})` : l.name) + (l.origin === 'ajustado' || l.origin === 'maquina' ? ' <small style="color:#8a8a8f">· desta máquina</small>' : ''), l.exempt ? 'Isento' : brl(l.charged))),
      line('Reajuste anual dos custos fixos', pct(res.annualAdjustmentPct)),
      line('Total de custos fixos', brl(res.fixed), 'total'),
      line('Faturamento no período', brl(res.revenue)),
      line('Resultado antes dos percentuais', brl(res.before)),
      ...res.percentLines.map(l => line(esc(`${l.name} (${pct(l.value)} do resultado)`), l.exempt ? 'Isento' : brl(l.charged))),
      line('Resultado líquido do período', brl(res.net), 'net', res.net >= 0 ? 'var(--green)' : 'var(--red)')
    ];
    return `<div class="page">
      ${header(rep, `Totem #${m.name}`, 'Higienização de Capacetes', m.local ? `Local: ${m.local}` : '')}
      <section class="desc"><h2>Descritivo Operacional</h2>${kpiBlock(res.cycles, res.revenue, res.totalCost, res.net, 'fixos + percentuais')}
        <div class="note">Dados do painel Capaxero · período de ${esc(rep.startLabel)} a ${esc(rep.endLabel)}${rep.note ? ' · ' + esc(rep.note) : ''}</div></section>
      <section class="costs"><h2>Custos Operacionais</h2><div class="table">${rows.join('')}</div><div class="foot">${esc(costNote(rep, res))}</div></section>
      ${histBlock(rep, m.cyclesDaily, m.revenueDaily)}
      <div class="footer">club renda passiva by jonmag · Totem #${esc(m.name)} · ${esc(rep.startLabel)} a ${esc(rep.endLabel)}</div>
    </div>`;
  }

  function consolidatedPage(rep) {
    const t = rep.total;
    const sorted = [...rep.machines].sort((a, b) => b.result.revenue - a.result.revenue);
    const row = (cells, cls = '') => `<div class="tr m5 ${cls}">${cells.map(c => `<div>${c}</div>`).join('')}</div>`;
    const table = [
      row(['Máquina', 'Ciclos', 'Faturado', 'Custos', 'Resultado'], 'thead'),
      ...sorted.map(m => row([esc(m.name), m.result.cycles, brl(m.result.revenue), brl(m.result.totalCost),
        `<span style="color:${m.result.net >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">${brl(m.result.net)}</span>`])),
      row(['Total', t.cycles, brl(t.revenue), brl(t.totalCost), `<span style="color:${t.net >= 0 ? 'var(--green)' : 'var(--red)'}">${brl(t.net)}</span>`], 'total')
    ].join('');
    const sub = rep.type === 'dono' ? 'Higienização de Capacetes · consolidado do dono' : 'Higienização de Capacetes · consolidado da rede';
    return `<div class="page">
      ${header(rep, rep.title, sub, `Máquinas em operação: ${rep.machines.length}`)}
      <section class="desc"><h2>Descritivo Operacional</h2>${kpiBlock(t.cycles, t.revenue, t.totalCost, t.net, `soma das ${rep.machines.length} máquinas`)}
        <div class="note">Dados do painel Capaxero · período de ${esc(rep.startLabel)} a ${esc(rep.endLabel)}${rep.note ? ' · ' + esc(rep.note) : ''}</div></section>
      <section class="costs"><h2>Resultado por Máquina</h2><div class="table">${table}</div>
        <div class="foot">Ordem de faturamento. Custos calculados máquina a máquina, conforme o cadastro de custos.</div></section>
      ${histBlock(rep, t.cyclesDaily, t.revenueDaily)}
      <div class="footer">club renda passiva by jonmag · ${esc(rep.title)} · ${esc(rep.startLabel)} a ${esc(rep.endLabel)}</div>
    </div>`;
  }

  function renderReportHTML(rep, { includeMachinePages = true } = {}) {
    const pages = rep.type === 'maquina'
      ? rep.machines.map(m => machinePage(rep, m))
      : [consolidatedPage(rep), ...(includeMachinePages ? [...rep.machines].sort((a, b) => b.result.revenue - a.result.revenue).map(m => machinePage(rep, m)) : [])];
    const docTitle = `Relatório ${rep.title} — ${rep.startLabel} a ${rep.endLabel}`;
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${esc(docTitle)}</title>
      <link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet">
      <style>${STYLE}</style></head><body>
      <div class="toolbar"><span>${esc(docTitle)} · ${pages.length} página${pages.length === 1 ? '' : 's'}</span><button onclick="window.print()">Imprimir / salvar PDF</button></div>
      ${pages.join('')}
      </body></html>`;
  }

  const api = { effectiveCosts, computeResult, dailySeries, buildReport, renderReportHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CpxReports = api;
})(typeof window !== 'undefined' ? window : globalThis);
