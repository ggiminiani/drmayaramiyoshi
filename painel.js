'use strict';

const app = document.querySelector('#app');
const editor = document.querySelector('#editor');
const notice = document.querySelector('#notice');
const brand = '<img class="brand" src="marca.jpg" alt="Dra. Mayara Miyoshi — Nutrologia Integrativa">';
let db, envelope, session, lockTimer, messageTimer;
let selected, comparisonIds = null, query = '', extraChartKey, showArchived = false;
let patientSection = 'tracking';
let storageError = '';
let passwordLink;
let busy = false;
let lockPending = false;
const lockAfter = 10 * 60 * 1000;

const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const localDate = () => new Date().toLocaleDateString('sv-SE');
const localTime = () => new Date().toTimeString().slice(0, 5);
const recordLabel = row => `${dateText(row.date)} · ${row.time}`;
const summaryKeys = [...core, 'totalMuscle'];
const primaryChartKeys = ['weight', 'fat', 'totalMuscle'];
const chartColors = {weight: '#762b49', fat: '#416e79', totalMuscle: '#85632f'};
const button = (label, action, primary = false) => `<button type="button" class="button${primary ? ' primary' : ''}" data-action="${action}">${label}</button>`;
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function message(text = '') {
  clearTimeout(messageTimer);
  notice.textContent = text;
  if (text) messageTimer = setTimeout(() => { notice.textContent = ''; }, 4500);
}

function renderAccess() {
  if (centralConfig) { renderCentralAccess(); return; }
  const existing = Boolean(envelope);
  app.innerHTML = `<div class="access"><div class="access-brand">${brand}</div><section class="access-panel"><div class="stack">
    <p class="eyebrow">Painel da clínica</p><h1>Bioimpedância</h1>
    <p class="muted">Registre avaliações de bioimpedância e acompanhe a composição corporal ao longo do tempo.</p>
    ${storageError ? `<p class="error" role="alert">${html(storageError)}</p>` : `<form id="access-form" class="stack" autocomplete="off">
      <label class="field">${existing ? 'Senha do painel' : 'Crie uma senha para o painel'}<input type="password" name="password" required maxlength="256" ${existing ? 'autocomplete="current-password"' : 'minlength="12" autocomplete="new-password"'}></label>
      ${existing ? '' : '<label class="field">Confirme a senha<input type="password" name="confirm" required minlength="12" maxlength="256" autocomplete="new-password"></label><p class="help">Use pelo menos 12 caracteres. A senha também abre suas cópias de segurança. Guarde-a em local seguro.</p>'}
      <p class="error" role="alert"></p><button class="button primary" type="submit">${existing ? 'Desbloquear painel' : 'Criar painel local'}</button>
    </form>`}
    <div class="actions">${button('Ver demonstração', 'demo')}${!existing && !storageError ? button('Restaurar backup', 'restore') : ''}</div>
    <p class="help">Os registros ficam neste navegador. Use sempre o mesmo perfil e faça backups periódicos.</p>
  </div></section></div>`;
  app.querySelector('#access-form')?.addEventListener('submit', event => submit(event, async form => {
    const password = String(form.get('password'));
    const current = await readStore(db);
    if (current) {
      try { session = await openVault(current, password); } catch { throw new Error('Confira a senha do painel.'); }
      envelope = current;
    } else {
      if (password.length < 12 || password !== form.get('confirm')) throw new Error('Use pelo menos 12 caracteres e confirme a mesma senha.');
      const salt = span(random(16));
      const key = await derive(password, salt);
      const data = {patients: []};
      const next = await seal(data, key, salt);
      await writeStore(db, next, null);
      envelope = next;
      session = {data, key};
    }
    enter();
  }));
}

function renderCentralAccess() {
  const setPassword = Boolean(passwordLink);
  app.innerHTML = `<div class="access"><div class="access-brand">${brand}</div><section class="access-panel"><div class="stack">
    <p class="eyebrow">Painel da clínica</p><h1>Bioimpedância</h1>
    ${storageError ? `<p class="error" role="alert">${html(storageError)}</p>` : `<form id="access-form" class="stack">
      ${setPassword ? `<label class="field">Nova senha (mínimo de 12 caracteres)<input name="password" type="password" autocomplete="new-password" minlength="12" required></label>
        <label class="field">Confirme a nova senha<input name="confirm" type="password" autocomplete="new-password" minlength="12" required></label>` :
        `<label class="field">E-mail<input name="email" type="email" autocomplete="username" required maxlength="254"></label>
        <label class="field">Senha<input name="password" type="password" autocomplete="current-password" required></label>`}
      <p class="error" role="alert"></p><button type="submit" class="button primary">${setPassword ? 'Definir senha' : 'Entrar'}</button>
      ${setPassword ? button('Voltar ao login', 'central-login') : button('Esqueci a senha', 'central-recover')}
    </form>`}</div></section></div>`;
  app.querySelector('#access-form')?.addEventListener('submit', event => submit(event, async form => {
    const password = String(form.get('password'));
    if (setPassword) {
      if (password.length < 12 || password !== form.get('confirm')) throw new Error('Informe e confirme a mesma senha, com pelo menos 12 caracteres.');
      await setCentralPassword(passwordLink, password);
      passwordLink = null;
      renderCentralAccess();
      message('Senha definida. Entre com seu e-mail e a nova senha.');
      return;
    }
    session = await openCentralSession(String(form.get('email')).trim(), password);
    enter();
  }));
}

async function submit(event, handler) {
  event.preventDefault();
  if (busy) return;
  const form = event.currentTarget;
  const error = form.querySelector('.error');
  const controls = [...form.querySelectorAll('button')];
  const data = new FormData(form);
  busy = true;
  controls.forEach(control => { control.disabled = true; });
  error.textContent = '';
  try { await handler(data); }
  catch (problem) { error.textContent = problem.message || 'Não foi possível concluir. Tente novamente.'; }
  finally {
    controls.forEach(control => { control.disabled = false; });
    busy = false;
    if (lockPending) lock();
  }
}

function enter(section = 'tracking') {
  showArchived = false;
  selectPatient(groupPatients()[0]?.id);
  patientSection = section;
  query = '';
  renderWorkspace();
  touch();
}

function touch() {
  clearTimeout(lockTimer);
  if (session && !session.demo) lockTimer = setTimeout(lock, lockAfter);
}

function lock() {
  if (busy) { lockPending = true; return; }
  lockPending = false;
  clearTimeout(lockTimer);
  if (session?.central) void closeCentralSession(session.central);
  if (passwordLink?.connection) void closeCentralSession(passwordLink.connection);
  passwordLink = null;
  session = null;
  selected = null;
  comparisonIds = null;
  query = '';
  if (editor.open) editor.close();
  editor.replaceChildren();
  message();
  renderAccess();
}

async function save(edit) {
  const data = structuredClone(session.data);
  edit(data);
  if (!validData(data, {central: Boolean(session.central)})) throw new Error('Confira os dados digitados.');
  if (session.central) {
    session.data = await saveCentralPatient(session, data);
    return;
  }
  if (!session.demo) {
    const next = await seal(data, session.key, envelope.salt);
    await writeStore(db, next, envelope);
    envelope = next;
  }
  session.data = data;
}

function demoData() {
  return {patients: [{id: 'demo-1', name: 'Paciente Exemplo', birthDate: '1986-09-15', treatmentStart: '2026-01-08', weightTarget: 76, weightPlan: {start: '2026-01-08', end: '2026-04-08', startWeight: 82.4, cadence: 'monthly', dates: []}, treatmentGoal: 'Acompanhar a evolução da composição corporal ao longo das consultas.', treatments: [
    {id: 'demo-treatment-1', name: 'Fórmula de exemplo', type: 'compounded', status: 'active', start: '2026-02-05', end: '', schedule: '', note: 'Registro fictício.'},
    {id: 'demo-treatment-2', name: 'Injetável de exemplo', type: 'injectableIm', status: 'paused', start: '', end: '', schedule: '', note: 'Registro fictício.'},
  ], records: [
    {id: 'ex-1', date: '2026-01-08', time: '09:00', note: '', values: {weight: 82.4, muscle: 25.8, fat: 31.2, fatPct: 37.9, totalMuscle: 44.6, water: 37.4}},
    {id: 'ex-2', date: '2026-02-05', time: '09:15', note: '', values: {weight: 80.3, muscle: 26.1, fat: 28.9, fatPct: 36.0, totalMuscle: 45.1, water: 38.0}},
    {id: 'ex-3', date: '2026-03-10', time: '09:05', note: '', values: {weight: 78.7, muscle: 26.6, fat: 26.5, fatPct: 33.7, totalMuscle: 45.8, water: 38.5}},
  ]}]};
}

function renderWorkspace() {
  app.innerHTML = `<header class="bar">${brand}<div class="actions">
    ${session.central ? `${button('Atualizar lista', 'central-refresh')}${session.central.role === 'admin' ? button('Importar backup local', 'central-import') : ''}` :
      (session.demo ? '' : button('Baixar backup criptografado', 'backup'))}
    ${button(session.central ? 'Sair' : session.demo ? 'Sair da demonstração' : 'Bloquear painel', 'lock')}
    </div></header>${session.demo ? '<div class="demo">Demonstração com dados fictícios. Alterações deste modo são temporárias.</div>' : ''}
    <div class="layout"><aside class="stack" aria-label="Pacientes"><div class="split"><h2>Pacientes</h2></div>
      ${button('Novo paciente', 'patient-new', true)}
      <div class="patient-filters" role="group" aria-label="Situação do paciente">
        <button type="button" class="button" data-action="patients-active" aria-pressed="${!showArchived}">Ativos</button>
        <button type="button" class="button" data-action="patients-archived" aria-pressed="${showArchived}">Arquivados</button>
      </div>
      <label class="field">Buscar paciente<input type="search" id="patient-search" placeholder="Nome ou código" value="${html(query)}" autocomplete="off"></label>
      <div id="patient-list" class="list"></div></aside><section id="patient-view" class="content" aria-label="Acompanhamento"></section></div>`;
  renderList();
  renderPatient();
}

function groupPatients() {
  return session.data.patients.filter(item => Boolean(item.archived) === showArchived);
}

function selectPatient(id) {
  selected = id;
  comparisonIds = null;
  extraChartKey = null;
  patientSection = 'tracking';
}

function showPatientGroup(archived) {
  showArchived = archived;
  query = '';
  selectPatient(groupPatients()[0]?.id);
  renderWorkspace();
  document.querySelector(`[data-action="patients-${archived ? 'archived' : 'active'}"]`)?.focus();
}

function renderList() {
  const list = document.querySelector('#patient-list');
  const patients = groupPatients().filter(item => fold(item.name).includes(fold(query.trim())))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  list.innerHTML = patients.map(item => `<button type="button" class="patient" data-action="patient-select" data-id="${html(item.id)}" aria-current="${item.id === selected}">
    <span class="avatar" aria-hidden="true">${html(item.name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase())}</span>
    <span><strong>${html(item.name)}</strong><small>${item.records.length} ${item.records.length === 1 ? 'avaliação' : 'avaliações'}</small></span></button>`).join('')
    || '<p class="help">Nenhum paciente encontrado.</p>';
}

function patient() { return session.data.patients.find(item => item.id === selected); }

async function showPatientSection(section) {
  patientSection = section;
  const active = session;
  if (section !== 'consults' || !active.central || !selected) {
    renderPatient(`section-${section}`);
    return;
  }
  const patientId = selected;
  const history = {visits: null, error: ''};
  active.consultations.set(patientId, history);
  renderPatient('section-consults');
  try { history.visits = await readCentralVisits(active.central, patientId); }
  catch (error) { history.error = error.message; }
  if (session === active && selected === patientId && patientSection === section) renderPatient();
}

function renderPatient(focusId) {
  const view = document.querySelector('#patient-view');
  const item = patient();
  if (!item) {
    view.innerHTML = showArchived ? '<div class="card empty stack"><h1>Nenhum paciente arquivado</h1></div>' :
      `<div class="card empty stack"><p class="eyebrow">Composição corporal</p><h1>${session.data.patients.length ? 'Nenhum paciente ativo' : 'Acompanhamento de bioimpedância'}</h1>
      <p class="muted">${session.data.patients.length ? 'Abra a lista de arquivados para consultar ou reativar uma ficha.' : 'Cadastre o primeiro paciente para começar a registrar as avaliações.'}</p>
      ${session.data.patients.length ? button('Ver arquivados', 'patients-archived') : button('Cadastrar paciente', 'patient-new', true)}</div>`;
    return;
  }
  const rows = sorted(item.records);
  const latest = rows.at(-1);
  const compared = comparisonRows(rows);
  const tracking = patientSection === 'tracking';
  const registration = patientSection === 'registration';
  const sectionButton = (section, label) => `<button type="button" id="section-${section}" class="button" data-action="patient-section" data-id="${section}" aria-pressed="${patientSection === section}">${label}</button>`;
  view.innerHTML = `<header class="page-heading split"><div><p class="eyebrow">${tracking ? 'Composição corporal' : 'Ficha do paciente'}</p><h1>${html(item.name)}</h1>
    ${item.archived ? '<p class="help">Paciente arquivado</p>' : ''}${tracking ? `<p class="muted">${latest ? `Última avaliação em ${dateText(latest.date)}` : 'Nenhuma avaliação registrada'}</p>` : ''}</div>
    <div class="actions">${button(item.archived ? 'Reativar paciente' : 'Arquivar paciente', 'patient-archive')}${tracking && latest ? button('Imprimir / PDF', 'print') : ''}${tracking ? button('Nova avaliação', 'record-new', true) : ''}</div></header>
    <nav class="patient-sections" aria-label="Seções da ficha">${sectionButton('tracking', 'Painel')}${sectionButton('consults', 'Prontuário')}${sectionButton('exams', 'Exames')}${sectionButton('registration', 'Cadastro')}</nav>
    ${tracking ? `${weightOverview(item, rows)}${weightPlanPanel(item, rows)}${patientInfo(item)}
    ${latest ? comparisonPanel(rows, compared) + chartPanel(compared, view.querySelector('#other-charts')?.open, item) + comparisonHistory(compared, item.treatmentStart) :
      (item.weightPlan ? chartPanel([], false, item) : '') + '<div class="card empty history stack"><h2>Registre a primeira avaliação</h2><p class="muted">Com duas avaliações, o painel calcula as variações entre as datas.</p></div>'}
    ${treatmentPanel(item)}${latest ? historyPanel(rows, item.treatmentStart) + printPanel(item, compared) : ''}` : (registration ? registrationPanel(item) : patientSection === 'exams' ? examsPanel(item) : consultationsPanel(item))}`;
  view.querySelector('#other-charts')?.addEventListener('toggle', drawCharts);
  if (patientSection === 'exams') mountExamComparison(view, item);
  drawCharts();
  if (focusId) document.getElementById(focusId)?.focus();
}

function weightOverview(item, rows) {
  const {initial, current, difference} = weightProgress(rows);
  const totalLabel = difference < 0 ? 'Kg ganhos' : 'Kg eliminados';
  const totalHelp = difference == null ? 'Disponível após duas avaliações' : difference === 0 ? 'Sem variação desde o peso inicial' : 'Do peso inicial ao atual';
  const tile = (title, value, help, accent = false) => `<article class="weight-tile${accent ? ' weight-accent' : ''}">
    <h3>${title}</h3><p class="measure">${value == null ? '—' : `${numberText('weight', value)} <small>kg</small>`}</p><p class="help">${help}</p></article>`;
  return `<section class="card weight-overview" aria-labelledby="weight-overview-title"><h2 id="weight-overview-title">Resumo de peso</h2><div class="weight-grid">
    ${tile('Peso inicial', initial?.values.weight, initial ? `Primeiro registro · ${dateText(initial.date)}` : 'Aguardando avaliação')}
    ${tile('Peso atual', current?.values.weight, current ? `Último registro · ${dateText(current.date)}` : 'Aguardando avaliação')}
    ${tile(totalLabel, difference == null ? null : Math.abs(difference), totalHelp, true)}
    ${tile('Peso-alvo', item.weightTarget, item.weightPlan ? `Prazo · ${dateText(item.weightPlan.end)}` : item.weightTarget == null ? 'Defina em Meta de peso ou Cadastro' : 'Meta do acompanhamento')}
  </div></section>`;
}

function weightPlanPanel(item, rows) {
  const plan = item.weightPlan;
  const heading = `<div class="split"><h2 id="weight-plan-title">Meta de peso</h2>${button(plan ? 'Editar meta' : 'Definir meta', 'weight-plan')}</div>`;
  if (!plan) return `<section class="card weight-plan" aria-labelledby="weight-plan-title">${heading}<p class="help">Defina um peso de partida, um objetivo e um prazo para acompanhar a evolução.</p></section>`;
  const today = localDate();
  const recorded = rows.filter(row => row.date >= plan.start && row.date <= today);
  const latest = recorded.at(-1);
  const total = roundWeight(plan.startWeight - item.weightTarget);
  let progress = plan.start > today ? 'A meta começa na data programada.' : 'Aguardando a primeira pesagem no período da meta.';
  if (latest) {
    const eliminated = roundWeight(plan.startWeight - latest.values.weight);
    const remaining = roundWeight(Math.max(0, latest.values.weight - item.weightTarget));
    const change = eliminated < 0 ? `${valueText('weight', -eliminated)} acima do peso de partida` : `${numberText('weight', eliminated)} de ${valueText('weight', total)} eliminados`;
    progress = `${change} · ${remaining ? `faltam ${valueText('weight', remaining)}` : 'meta atingida na última pesagem'} (${dateText(latest.date)}).`;
  }
  const checkpoints = planCheckpoints(plan, item.weightTarget, recorded).map(({date, planned, actual}) => `<tr><td>${dateText(date)}</td><td>${valueText('weight', planned)}</td>
    <td>${actual ? `${valueText('weight', actual.values.weight)} <span class="trend-change">${dateText(actual.date)}</span>` : date > today ? 'Aguardando' : 'Sem pesagem'}</td></tr>`).join('');
  return `<section class="card weight-plan" aria-labelledby="weight-plan-title">${heading}
    <p>${valueText('weight', plan.startWeight)} → ${valueText('weight', item.weightTarget)} · ${dateText(plan.start)} a ${dateText(plan.end)}</p>
    <p class="plan-progress">${progress}</p>
    <div class="table-wrap"><table><thead><tr><th scope="col">Data de acompanhamento</th><th scope="col">Peso planejado</th><th scope="col">Última pesagem do período</th></tr></thead><tbody>${checkpoints}</tbody></table></div>
    <p class="help">A referência planejada distribui a diferença de peso proporcionalmente aos dias do prazo.</p></section>`;
}

function patientInfo(item) {
  const today = localDate();
  const age = ageOn(item.birthDate, today);
  return `<section class="card patient-info" aria-labelledby="patient-info-title"><h2 id="patient-info-title">Dados do paciente</h2>
    <dl><div><dt>Data de nascimento</dt><dd>${item.birthDate ? dateText(item.birthDate) : 'Não informada'}</dd></div>
    <div><dt>Idade</dt><dd>${age == null ? '—' : `${age} ${age === 1 ? 'ano' : 'anos'}`}</dd></div>
    <div><dt>Início do tratamento</dt><dd>${item.treatmentStart ? dateText(item.treatmentStart) : 'Não informado'}</dd></div>
    <div><dt>Tempo de tratamento hoje</dt><dd>${treatmentDuration(item.treatmentStart, today) || '—'}</dd></div>
    <div class="patient-goal"><dt>Objetivo principal do tratamento</dt><dd>${html(item.treatmentGoal || 'Não informado')}</dd></div></dl>
  </section>`;
}

function evaluationDate(row, start) {
  return `${recordLabel(row)}${start ? `<span class="trend-change">${treatmentDuration(start, row.date)}</span>` : ''}`;
}

function comparisonRows(rows) {
  if (!comparisonIds) return rows;
  const matching = rows.filter(row => comparisonIds.has(row.id));
  return matching.length ? matching : rows;
}

function comparisonPanel(rows, compared) {
  const prior = compared.length > 1 ? compared[0] : undefined;
  const current = compared.at(-1);
  const cards = summaryKeys.map(key => `<article class="card metric"><h3>${fields[key][0]}</h3>
    <p class="measure">${current.values[key] == null ? '—' : `${numberText(key, current.values[key])} <small>${fields[key][1]}</small>`}</p>
    ${prior ? `<p class="delta">${changeText(key, prior.values[key], current.values[key])}</p><p class="help">Referência: ${valueText(key, prior.values[key])}</p>` : ''}</article>`).join('');
  const subtitle = prior ? `${compared.length} avaliações · ${recordLabel(prior)} a ${recordLabel(current)}. Os cartões mostram a variação da primeira à última selecionada.` : recordLabel(current);
  return `<section class="card compare split"><div><h2>${rows.length > 1 ? 'Comparar avaliações' : 'Primeira avaliação'}</h2>
    <p class="help">${subtitle}</p></div>
    ${rows.length > 1 ? `<div class="actions"><button class="button" type="button" id="select-comparison" data-action="compare-select">Selecionar datas</button>${comparisonIds ? button('Usar todas', 'compare-all') : ''}</div>` : ''}</section>
    <div class="metrics">${cards}</div>`;
}

function comparisonHistory(rows, start, forPrint = false) {
  if (rows.length < 2) return '';
  const table = `<table><thead><tr><th scope="col">Avaliação</th>${summaryKeys.map(key => `<th scope="col">${fields[key][0]}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row, i) => `<tr><td>${evaluationDate(row, start)}</td>${summaryKeys.map(key => `<td><span class="trend-value">${valueText(key, row.values[key])}</span>
      ${i ? `<span class="trend-change">${changeText(key, rows[i - 1].values[key], row.values[key])}</span>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return `<section class="${forPrint ? 'stack' : 'card history'}"><h2>Variações entre avaliações</h2>
    <p class="help">Cada diferença usa como referência a avaliação selecionada imediatamente anterior. p.p. = pontos percentuais.</p>
    <div class="table-wrap">${table}</div></section>`;
}

function chartLabel(key) {
  const [label, unit] = fields[key];
  return `${key === 'fat' ? 'Gordura corporal' : label}${unit ? ` (${unit})` : ''}`;
}

function chartTile(rows, key, item) {
  const points = rows.filter(row => row.values[key] != null);
  const label = chartLabel(key);
  const plan = key === 'weight' ? item?.weightPlan : null;
  const count = `${points.length} ${points.length === 1 ? 'medição registrada' : 'medições registradas'}`;
  const first = points[0], last = points.at(-1);
  const recorded = first ? ` Primeiro valor: ${valueText(key, first.values[key])} em ${recordLabel(first)}.${points.length > 1 ? ` Último valor: ${valueText(key, last.values[key])} em ${recordLabel(last)}.` : ''}` : '';
  const planned = plan ? ` Meta planejada: de ${valueText(key, plan.startWeight)} em ${dateText(plan.start)} a ${valueText(key, item.weightTarget)} em ${dateText(plan.end)}.` : '';
  return `<article class="chart-tile"><h3>${label}</h3>${first || plan ? `<p class="help">${count}</p><canvas data-trend="${key}" role="img" aria-label="${html(`${label}. ${count}.${recorded}${planned}`)}"></canvas>
    ${plan ? '<p class="help chart-legend"><span>Pesagem real</span><span class="plan-line">Meta planejada</span></p>' : ''}` : '<p class="help chart-empty">Sem medida nas avaliações selecionadas.</p>'}</article>`;
}

function chartPanel(rows, open, item) {
  const extraKeys = displayedFields.filter(key => !primaryChartKeys.includes(key) && rows.some(row => row.values[key] != null));
  if (!extraKeys.includes(extraChartKey)) extraChartKey = extraKeys[0];
  const mainKeys = rows.length ? primaryChartKeys : ['weight'];
  return `<section class="card chart"><h2>Gráficos de evolução</h2><div class="chart-grid">${mainKeys.map(key => chartTile(rows, key, item)).join('')}</div>
    ${extraChartKey ? `<details id="other-charts" ${open ? 'open' : ''}><summary>Outras medidas</summary><label class="field">Medida<select id="chart-key">
      ${extraKeys.map(key => `<option value="${key}" ${key === extraChartKey ? 'selected' : ''}>${chartLabel(key)}</option>`).join('')}</select></label>
    <div id="extra-chart" class="chart-grid">${chartTile(rows, extraChartKey)}</div></details>` : ''}</section>`;
}

function drawCharts() {
  const canvases = document.querySelectorAll('canvas[data-trend]');
  if (!canvases.length) return;
  const item = patient();
  const rows = comparisonRows(sorted(item.records));
  for (const canvas of canvases) {
    const key = canvas.dataset.trend;
    const plan = key === 'weight' && item.weightPlan ? {...item.weightPlan, target: item.weightTarget} : null;
    drawChart(canvas, rows.filter(row => row.values[key] != null), key, plan);
  }
}

function drawChart(canvas, points, key, plan) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if ((!points.length && !plan) || width < 100 || !height) return;
  const scale = Math.min(devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = '13px Segoe UI, sans-serif';
  const values = points.map(row => row.values[key]);
  let min = plan?.target ?? values[0], max = plan?.startWeight ?? values[0];
  for (const value of values) { min = Math.min(min, value); max = Math.max(max, value); }
  const pad = Math.max((max - min) * .19, .25);
  const low = Math.max(0, min - pad), high = max + pad;
  const left = Math.max(46, ctx.measureText(numberText(key, high)).width + 17);
  const right = width - 24, bottom = height - 34, top = 19;
  const times = points.map(row => dateStamp(row.date));
  const planStart = plan ? dateStamp(plan.start) : Infinity;
  const planEnd = plan ? dateStamp(plan.end) : -Infinity;
  const first = Math.min(times[0] ?? Infinity, planStart), last = Math.max(times.at(-1) ?? -Infinity, planEnd);
  const x = time => last > first ? left + (time - first) / (last - first) * (right - left) : (left + right) / 2;
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    const pos = y(value);
    ctx.strokeStyle = '#e5dce0';
    ctx.beginPath(); ctx.moveTo(left, pos); ctx.lineTo(right, pos); ctx.stroke();
    ctx.fillStyle = '#6e6066'; ctx.fillText(numberText(key, value), left - 9, pos + 4);
  }
  if (plan) {
    ctx.strokeStyle = '#666c79';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(x(planStart), y(plan.startWeight)); ctx.lineTo(x(planEnd), y(plan.target)); ctx.stroke();
    ctx.setLineDash([]);
  }
  const color = chartColors[key] ?? chartColors.weight;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  values.forEach((value, index) => index ? ctx.lineTo(x(times[index]), y(value)) : ctx.moveTo(x(times[index]), y(value)));
  ctx.stroke();
  values.forEach((value, index) => {
    ctx.beginPath(); ctx.arc(x(times[index]), y(value), points.length > 50 ? 2 : 4, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  });
  ctx.fillStyle = '#6e6066'; ctx.textAlign = 'center';
  const ticks = [...new Set(plan ? [planStart, ...times, planEnd] : times)].sort((a, b) => a - b);
  const labelX = i => Math.min(width - 38, Math.max(38, x(ticks[i])));
  const lastIndex = ticks.length - 1;
  const endLabel = labelX(lastIndex);
  let lastLabel = -Infinity;
  ticks.forEach((time, i) => {
    const pos = labelX(i);
    if (i === lastIndex || (pos - lastLabel >= 78 && endLabel - pos >= 78)) {
      ctx.fillText(dateText(new Date(time).toISOString().slice(0, 10)), pos, height - 10);
      lastLabel = pos;
    }
  });
}

function historyPanel(rows, start) {
  return `<section class="card history"><h2>Histórico de avaliações</h2><div class="table-wrap"><table>
    <thead><tr><th scope="col">Data e hora</th>${summaryKeys.map(key => `<th scope="col">${fields[key][0]}</th>`).join('')}<th scope="col">Registro</th></tr></thead>
    <tbody>${[...rows].reverse().map(row => `<tr><td>${evaluationDate(row, start)}</td>${summaryKeys.map(key => `<td>${valueText(key, row.values[key])}</td>`).join('')}
    <td><div class="row-actions"><button type="button" class="link-button" data-action="record-edit" data-id="${row.id}" aria-label="Abrir avaliação de ${recordLabel(row)}">Abrir</button>
    ${row.report ? `<button type="button" class="link-button" data-action="report-download" data-id="${row.id}" aria-label="Baixar laudo de ${recordLabel(row)}">Baixar laudo</button>` : ''}
    <button type="button" class="link-button danger" data-action="record-delete" data-id="${row.id}" aria-label="Excluir avaliação de ${recordLabel(row)}">Excluir</button></div></td></tr>`).join('')}</tbody></table></div></section>`;
}

function printPanel(item, compared) {
  const prior = compared.length > 1 ? compared[0] : undefined;
  const current = compared.at(-1);
  const keys = displayedFields.filter(key => current.values[key] != null || prior?.values[key] != null);
  return `<section class="print-report" aria-hidden="true">${brand}<div class="stack"><h2>Relatório de evolução da bioimpedância</h2>
    <p>${session.demo ? 'Demonstração · ' : ''}<strong>${html(item.name)}</strong></p><p>${prior ? `Referência: ${recordLabel(prior)} · ` : ''}Avaliação: ${recordLabel(current)}</p>
    ${item.treatmentStart ? `<p>Início do tratamento: ${dateText(item.treatmentStart)} · Tempo na última data selecionada: ${treatmentDuration(item.treatmentStart, current.date)}</p>` : ''}
    <table><thead><tr><th>Medida</th>${prior ? '<th>Referência</th>' : ''}<th>Avaliação</th>${prior ? '<th>Variação</th>' : ''}</tr></thead>
    <tbody>${keys.map(key => `<tr><td>${fields[key][0]}</td>${prior ? `<td>${valueText(key, prior.values[key])}</td>` : ''}<td>${valueText(key, current.values[key])}</td>
      ${prior ? `<td>${changeText(key, prior.values[key], current.values[key])}</td>` : ''}</tr>`).join('')}</tbody></table>
    <p>Medidas transcritas do laudo. p.p. = pontos percentuais.</p></div>${comparisonHistory(compared, item.treatmentStart, true)}</section>`;
}

function treatmentPanel(item) {
  const records = [...(item.treatments ?? [])].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.start.localeCompare(a.start) || a.name.localeCompare(b.name, 'pt-BR'));
  return `<section class="card history" aria-labelledby="treatment-heading"><div class="split"><h2 id="treatment-heading">Injetáveis e manipulados</h2>${button('Adicionar item', 'treatment-new')}</div>
    ${records.length ? `<div class="treatment-list">${records.map(row => {
      const dates = [row.start && `Início: ${dateText(row.start)}`, row.end && `Término: ${dateText(row.end)}`].filter(Boolean);
      return `<article class="treatment-row split"><div><h3>${html(row.name)}</h3><p class="help">${treatmentTypeLabels[row.type]} · ${treatmentStatuses[row.status]}${dates.length ? ` · ${dates.join(' · ')}` : ''}</p>${row.schedule ? `<p>${html(row.schedule)}</p>` : ''}${row.note ? `<p class="help">${html(row.note)}</p>` : ''}</div><button type="button" class="link-button" data-action="treatment-edit" data-id="${row.id}" aria-label="Editar item ${html(row.name)}">Editar</button></article>`;
    }).join('')}</div>` : '<p class="help">Nenhum injetável ou manipulado registrado.</p>'}</section>`;
}

function openEditor(title, body, label, handler, destructive = false) {
  editor.innerHTML = `<form class="stack" autocomplete="off"><h2 id="editor-title">${title}</h2>${body}
    <p class="error" role="alert"></p><div class="actions"><button type="button" class="button" data-action="cancel" ${destructive ? 'autofocus' : ''}>Cancelar</button>
    <button class="button primary${destructive ? ' danger' : ''}" type="submit">${label}</button></div></form>`;
  editor.querySelector('form').addEventListener('submit', event => submit(event, handler));
  editor.showModal();
}

function completeEditor(status) {
  editor.close();
  renderWorkspace();
  message(status);
}

function confirmRecordDeletion(row) {
  const item = patient();
  openEditor('Excluir avaliação?', `<p>A avaliação de <strong>${html(item.name)}</strong>, de <strong>${recordLabel(row)}</strong>, será apagada do histórico.</p>
    <p class="help">${row.report ? 'O laudo anexado também será removido. ' : ''}A exclusão é permanente no painel. Os gráficos e os resumos serão recalculados com as avaliações que permanecerem.</p>`,
  'Excluir avaliação', async () => {
    await save(data => {
      const target = data.patients.find(entry => entry.id === item.id);
      target.records = target.records.filter(entry => entry.id !== row.id);
    });
    comparisonIds?.delete(row.id);
    if (comparisonIds && !comparisonIds.size) comparisonIds = null;
    completeEditor('Avaliação excluída.');
    document.querySelector('[data-action="record-new"]')?.focus();
  }, true);
}

async function togglePatientArchive() {
  const item = patient();
  const archive = !item.archived;
  busy = true;
  try {
    await save(data => { data.patients.find(entry => entry.id === item.id).archived = archive; });
    showArchived = false;
    query = '';
    selectPatient(archive ? groupPatients()[0]?.id : item.id);
    renderWorkspace();
    document.querySelector(archive ? '[data-action="patients-archived"]' : '[data-action="patient-archive"]')?.focus();
    message(archive ? 'Paciente arquivado. Consulte a lista Arquivados para abrir ou reativar a ficha.' : 'Paciente reativado.');
  } catch (problem) {
    message(problem.message || 'Não foi possível atualizar a ficha.');
  } finally {
    busy = false;
    if (lockPending) lock();
  }
}

function chooseComparison() {
  const rows = sorted(patient().records);
  const checked = new Set(comparisonRows(rows).map(row => row.id));
  openEditor('Selecionar datas', `<p class="help">Marque as avaliações que deseja incluir. A comparação segue a ordem cronológica.</p>
    <div class="actions">${button('Marcar todas', 'dates-check')}${button('Limpar seleção', 'dates-clear')}</div>
    <div class="date-picker" role="group" aria-label="Datas disponíveis">${rows.map(row => `<label class="date-option">
      <input type="checkbox" name="dates" value="${row.id}" ${checked.has(row.id) ? 'checked' : ''}>${recordLabel(row)}</label>`).join('')}</div>`,
  'Aplicar seleção', form => {
    const ids = form.getAll('dates');
    if (!ids.length) throw new Error('Selecione pelo menos uma avaliação.');
    comparisonIds = ids.length === rows.length ? null : new Set(ids);
    editor.close();
    renderPatient('select-comparison');
    message(`${ids.length} ${ids.length === 1 ? 'avaliação selecionada' : 'avaliações selecionadas'}.`);
  });
}

function editTreatment(existing) {
  const id = existing?.id ?? crypto.randomUUID();
  const options = (entries, current) => Object.entries(entries).map(([value, label]) =>
    `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`).join('');
  const currentType = existing?.type ?? '';
  const typeChoices = Object.hasOwn(legacyTreatmentTypes, currentType)
    ? {...treatmentTypes, [currentType]: legacyTreatmentTypes[currentType]} : treatmentTypes;
  openEditor(existing ? 'Editar tratamento' : 'Adicionar tratamento', `<label class="field">Nome ou fórmula<input name="name" required maxlength="160" value="${html(existing?.name)}" autofocus></label>
    <div class="form-grid"><label class="field">Tipo<select name="type" required><option value="" disabled ${currentType ? '' : 'selected'}>Selecione o tipo</option>${options(typeChoices, currentType)}</select></label>
    <label class="field">Status<select name="status">${options(treatmentStatuses, existing?.status ?? 'active')}</select></label>
    <label class="field">Data de início<input type="date" name="start" min="1900-01-01" max="2100-12-31" value="${html(existing?.start)}"></label>
    <label class="field">Data de término<input type="date" name="end" min="1900-01-01" max="2100-12-31" value="${html(existing?.end)}"></label></div>
    <label class="field">Dose, via e frequência registradas<input name="schedule" maxlength="240" value="${html(existing?.schedule)}"></label>
    <label class="field">Observações<textarea name="note" maxlength="1200">${html(existing?.note)}</textarea></label>`, 'Salvar item', async form => {
    const text = key => String(form.get(key) ?? '').trim();
    const row = {id, name: text('name'), type: text('type'), status: text('status'),
      start: text('start'), end: text('end'), schedule: text('schedule'), note: text('note')};
    if (!row.name) throw new Error('Digite o nome ou a fórmula.');
    if (!Object.hasOwn(typeChoices, row.type)) throw new Error('Selecione o tipo de tratamento.');
    if (row.start && row.end && row.start > row.end) throw new Error('A data de término precisa ser igual ou posterior à de início.');
    await save(data => {
      const target = data.patients.find(item => item.id === selected);
      const records = target.treatments ?? [];
      target.treatments = [...records.filter(item => item.id !== row.id), row];
    });
    editor.close();
    renderPatient();
    document.querySelector('[data-action="treatment-new"]')?.focus();
    message('Item salvo.');
  });
}

function planDateField(date = '') {
  return `<div class="plan-date-row"><label class="field">Data de acompanhamento<input name="checkpoint" type="date" min="1900-01-01" max="2100-12-31" value="${html(date)}"></label>${button('Remover', 'plan-date-remove')}</div>`;
}

function editWeightPlan() {
  const item = patient();
  const plan = item.weightPlan;
  const rows = sorted(item.records).reverse();
  const latest = rows.find(row => row.date <= localDate());
  const inputWeight = value => value == null ? '' : numberText('weight', value).replace(/\./g, '');
  const custom = plan?.cadence === 'custom';
  openEditor(plan ? 'Editar meta de peso' : 'Definir meta de peso', `<p class="help">Escolha o peso de partida e o prazo da meta. O resumo da ficha usa todo o histórico de avaliações.</p>
    ${rows.length ? `<label class="field">Usar uma avaliação como ponto de partida<select id="plan-reference"><option value="">Preencher manualmente</option>
      ${rows.map(row => `<option value="${row.id}">${recordLabel(row)} · ${valueText('weight', row.values.weight)}</option>`).join('')}</select></label>` : ''}
    <div class="form-grid"><label class="field">Data de partida<input name="start" type="date" required min="1900-01-01" max="2100-12-31" value="${plan?.start ?? latest?.date ?? localDate()}"></label>
    <label class="field">Peso de partida (kg)<input name="startWeight" inputmode="decimal" required maxlength="10" value="${inputWeight(plan?.startWeight ?? latest?.values.weight)}"></label>
    <label class="field">Definir por<select name="goalMode" id="plan-goal-mode"><option value="target">Peso-alvo</option><option value="loss">Quilos a eliminar</option></select></label>
    <label class="field">Valor da meta (kg)<input name="goalAmount" inputmode="decimal" required maxlength="10" value="${inputWeight(item.weightTarget)}"></label>
    <label class="field">Data final<input name="end" type="date" required min="1900-01-01" max="2100-12-31" value="${plan?.end ?? ''}"></label>
    <label class="field">Pontos de acompanhamento<select name="cadence" id="plan-cadence"><option value="weekly" ${plan?.cadence === 'weekly' ? 'selected' : ''}>Toda semana</option>
      <option value="monthly" ${!plan || plan.cadence === 'monthly' ? 'selected' : ''}>Todo mês</option><option value="custom" ${custom ? 'selected' : ''}>Datas personalizadas</option></select></label></div>
    <div id="plan-custom" ${custom ? '' : 'hidden'}><div id="plan-dates">${(custom ? plan.dates : ['']).map(planDateField).join('')}</div>${button('Adicionar data', 'plan-date-add')}</div>`, 'Salvar meta', async form => {
    const start = String(form.get('start') ?? ''), end = String(form.get('end') ?? '');
    const startWeight = readNumber('weight', String(form.get('startWeight') ?? ''), 'Peso de partida');
    const mode = form.get('goalMode');
    const loss = readNumber(mode === 'loss' ? 'fat' : 'target', String(form.get('goalAmount') ?? ''), mode === 'loss' ? 'Quilos a eliminar' : 'Peso-alvo');
    if (!validPlanDate(start) || !validPlanDate(end) || start >= end) throw new Error('A data final precisa ser posterior à data de partida.');
    if (startWeight == null || loss == null) throw new Error('Informe o peso de partida e o valor da meta.');
    const target = mode === 'loss' ? roundWeight(startWeight - loss) : loss;
    if (target < fields.target[2] || target >= startWeight) throw new Error('Para esta meta de perda de peso, o peso-alvo deve ser menor que o peso de partida e válido em kg.');
    const cadence = String(form.get('cadence') ?? '');
    const dates = cadence === 'custom' ? [...new Set(form.getAll('checkpoint').filter(Boolean))].sort() : [];
    const next = {start, end, startWeight, cadence, dates};
    if (!validWeightPlan(next, target)) throw new Error('Nas datas personalizadas, escolha pelo menos uma data entre a partida e a data final.');
    await save(data => Object.assign(data.patients.find(entry => entry.id === item.id), {weightPlan: next, weightTarget: target}));
    completeEditor('Meta de peso salva.');
    document.querySelector('[data-action="weight-plan"]')?.focus();
  });
  editor.querySelector('#plan-goal-mode')?.addEventListener('change', () => {
    const amount = editor.querySelector('[name="goalAmount"]');
    amount.value = '';
    amount.focus();
  });
  editor.querySelector('#plan-cadence')?.addEventListener('change', event => {
    editor.querySelector('#plan-custom').hidden = event.target.value !== 'custom';
  });
  editor.querySelector('#plan-reference')?.addEventListener('change', event => {
    const row = rows.find(entry => entry.id === event.target.value);
    if (!row) return;
    editor.querySelector('[name="start"]').value = row.date;
    editor.querySelector('[name="startWeight"]').value = inputWeight(row.values.weight);
  });
}

function setupReportEditor(existing) {
  const form = editor.querySelector('form');
  const fileInput = form.elements.namedItem('reportFile');
  const parse = form.querySelector('[data-report-read]');
  const status = form.querySelector('[data-report-status]');
  const applied = new Map();
  const label = key => ({date: 'Data da avaliação', time: 'Hora da avaliação'}[key] ?? fields[key][0]);
  const clearHighlight = input => {
    input.classList.remove('from-report');
    applied.delete(input);
  };
  form.addEventListener('input', event => { if (applied.has(event.target)) clearHighlight(event.target); });
  fileInput.addEventListener('change', () => {
    for (const [input, previous] of applied) { input.value = previous; clearHighlight(input); }
    status.textContent = '';
  });
  parse.addEventListener('click', async () => {
    const file = fileInput.files[0];
    if (!file && !existing?.report) { status.textContent = 'Selecione um PDF para ler o laudo.'; return; }
    const current = () => editor.open && form.isConnected && fileInput.files[0] === file;
    parse.disabled = true;
    status.textContent = 'Lendo o PDF neste computador…';
    try {
      const suggestions = await extractPdfSuggestions(file ? await readPdf(file) : await reportBytes(existing.report), () => {
        if (current()) status.textContent = 'Lendo a imagem do laudo neste computador…';
      });
      if (!current() || busy) return;
      const updated = [];
      for (const [key, value] of Object.entries(suggestions)) {
        const input = form.elements.namedItem(key);
        const isDateTime = key === 'date' || key === 'time';
        const writable = isDateTime ? !existing && input.value === input.defaultValue : !input.value.trim();
        if (!writable) continue;
        applied.set(input, input.value);
        input.value = isDateTime ? value : numberText(key, value).replace(/\./g, '');
        input.classList.add('from-report');
        updated.push(label(key));
      }
      status.textContent = updated.length ? `Sugestões preenchidas em destaque: ${updated.join(', ')}. Confira os valores e as unidades antes de salvar.` :
        Object.keys(suggestions).length ? 'Os campos identificados já estavam preenchidos. Confira o laudo antes de salvar.' :
        'Não encontrei medidas com leitura confiável neste PDF. Você pode anexá-lo e preencher os dados manualmente.';
    } catch (error) {
      if (current()) status.textContent = error?.message?.startsWith('Selecione um') || error?.message?.startsWith('O laudo tem mais') ? error.message :
        'Não foi possível concluir a leitura deste PDF. Você pode anexá-lo e preencher os dados manualmente.';
    } finally {
      if (form.isConnected) parse.disabled = false;
    }
  });
}

function editRecord(existing) {
  const id = existing?.id ?? crypto.randomUUID();
  const input = key => {
    const [label, unit] = fields[key];
    const number = existing?.values[key];
    return `<label class="field">${label}${unit ? ` (${unit})` : ''}${key === 'weight' ? ' *' : ''}<input name="${key}" inputmode="decimal" maxlength="10" value="${number == null ? '' : numberText(key, number).replace(/\./g, '')}" ${key === 'weight' ? 'required' : ''}></label>`;
  };
  const rows = patient().records;
  const mainFields = [...core, 'totalMuscle', 'height'];
  openEditor(existing ? 'Editar avaliação' : 'Nova avaliação', `<p class="help">Transcreva as medidas do laudo de bioimpedância. Deixe em branco os campos opcionais sem informação.</p>
    <section class="report-input stack" aria-labelledby="report-input-title"><h3 id="report-input-title">Laudo de bioimpedância (opcional)</h3>
    ${existing?.report ? `<div class="split"><p class="help">Laudo salvo: ${html(existing.report.name)}</p><button type="button" class="button" data-action="report-download" data-id="${existing.id}">Baixar laudo salvo</button></div>` : ''}
    <label class="field">${existing?.report ? 'Substituir laudo' : 'Anexar laudo'}<input name="reportFile" type="file" accept="application/pdf,.pdf"><span class="help">PDF de até 5 MB. O painel lê o texto ou as primeiras três páginas em imagem. Revise os valores sugeridos antes de salvar.</span></label>
    <div class="actions"><button type="button" class="button" data-report-read>Preencher a partir do PDF</button></div><p class="help" data-report-status role="status"></p></section>
    <div class="form-grid"><label class="field">Data da avaliação<input name="date" type="date" required min="1900-01-01" max="2100-12-31" value="${existing?.date ?? localDate()}"></label>
    <label class="field">Hora da avaliação<input name="time" type="time" required value="${existing?.time ?? localTime()}"></label>
    ${mainFields.map(input).join('')}</div>
    <details><summary>Outros indicadores</summary><div class="form-grid">${displayedFields.filter(key => !mainFields.includes(key)).map(input).join('')}</div></details>
    <label class="field">Observações da avaliação<textarea name="note" maxlength="1200">${html(existing?.note)}</textarea></label>`, 'Salvar avaliação', async form => {
    const date = String(form.get('date')), time = String(form.get('time'));
    if (rows.some(item => item.id !== existing?.id && item.date === date && item.time === time)) throw new Error('Já existe uma avaliação nesse dia e horário. Abra o registro no histórico para editá-lo.');
    const values = {};
    for (const key of legacySegmentKeys) {
      if (existing?.values[key] != null) values[key] = existing.values[key];
    }
    for (const key of displayedFields) {
      const value = readNumber(key, String(form.get(key)));
      if (value !== null) values[key] = value;
    }
    if (values.weight == null) throw new Error('Informe o peso para salvar a avaliação.');
    for (const key of ['fat', 'muscle', 'totalMuscle', 'fatFree', 'water', 'bone', 'protein']) {
      if (values[key] > values.weight) throw new Error(`Confira o campo ${fields[key][0]}. A medida está maior que o peso registrado.`);
    }
    const file = form.get('reportFile');
    const report = file?.name ? await attachPdf(file) : existing?.report;
    const row = {id, date, time, values, note: String(form.get('note')).trim(), ...(report ? {report} : {})};
    await save(data => {
      const target = data.patients.find(item => item.id === selected);
      target.records = [...target.records.filter(item => item.id !== row.id), row];
    });
    completeEditor('Avaliação salva.');
  });
  setupReportEditor(existing);
}

async function backup() {
  const current = await readStore(db);
  if (!current || current.iv !== envelope.iv) { message('Bloqueie e abra o painel novamente para baixar a versão atual.'); return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(current)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `bioimpedancia-backup-${localDate()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function restore() {
  openEditor('Restaurar backup', '<label class="field">Arquivo de backup criptografado<input type="file" name="file" accept=".json,application/json" required></label><label class="field">Senha usada na cópia<input type="password" name="password" required autocomplete="current-password" maxlength="256"></label>', 'Restaurar', async form => {
    const file = form.get('file');
    if (!file.size || file.size > maxBackupBytes) throw new Error('Selecione um arquivo de backup válido de até 100 MB.');
    let candidate, unlocked;
    try { candidate = JSON.parse(await file.text()); unlocked = await openVault(candidate, String(form.get('password'))); }
    catch { throw new Error('Não foi possível abrir o backup. Confira o arquivo e a senha.'); }
    await writeStore(db, candidate, null);
    envelope = candidate;
    session = unlocked;
    editor.close();
    enter();
    message('Backup restaurado.');
  });
}

async function refreshCentralWorkspace() {
  const active = session;
  const refreshed = await readCentralPatients(active.central);
  Object.assign(active, refreshed);
  if (!groupPatients().some(item => item.id === selected)) selectPatient(groupPatients()[0]?.id);
  renderWorkspace();
}

function importLocalBackup() {
  let source;
  openEditor('Importar backup local', `<div data-import-input class="stack">
    <label class="field">Backup criptografado do painel anterior<input type="file" name="file" accept=".json,application/json" required></label>
    <label class="field">Senha usada no backup<input type="password" name="password" required autocomplete="off" maxlength="256"></label></div>
    <p data-import-status class="help" role="status"></p><ul data-import-conflicts></ul>`, 'Conferir backup', async (form) => {
    const currentForm = editor.querySelector('form');
    const action = currentForm.querySelector('[type="submit"]');
    const status = currentForm.querySelector('[data-import-status]');
    if (!source) {
      const file = form.get('file');
      if (!file.size || file.size > maxBackupBytes) throw new Error('Selecione um backup de até 100 MB.');
      try { source = (await openVault(JSON.parse(await file.text()), String(form.get('password')))).data.patients; }
      catch { throw new Error('Não foi possível abrir o backup. Confira o arquivo e a senha usada para criá-lo.'); }
      currentForm.querySelector('[data-import-input]').remove();
      const totalPdfs = source.reduce((total, item) => total + item.records.filter(row => row.report).length + (item.exams?.length ?? 0), 0);
      status.textContent = `${source.length} fichas e ${totalPdfs} PDFs no backup. As fichas divergentes serão listadas para conferência.`;
      action.textContent = 'Importar para a clínica';
      return;
    }
    currentForm.querySelector('[data-import-conflicts]').replaceChildren();
    const statusText = result => `${result.inserted} novas, ${result.merged} complementadas, ${result.unchanged} já presentes, ${result.rejected.length} pendentes de ${source.length} fichas.`;
    status.textContent = 'Importando fichas e conferindo PDFs…';
    const result = await importCentralPatients(session.central, source, progress => { status.textContent = statusText(progress); });
    status.textContent = statusText(result);
    for (const pending of result.rejected) {
      const line = document.createElement('li');
      line.textContent = `${pending.name} (${pending.id}) — ${pending.reason}`;
      currentForm.querySelector('[data-import-conflicts]').append(line);
    }
    if (result.rejected.length) action.textContent = 'Tentar o mesmo backup novamente';
    else {
      source = null;
      action.remove();
      currentForm.querySelector('[data-action="cancel"]').textContent = 'Fechar';
    }
    try { await refreshCentralWorkspace(); }
    catch { throw new Error('A importação terminou. Use Atualizar lista para recarregar a base central.'); }
  });
}

function recoverCentralPassword() {
  openEditor('Recuperar senha', '<label class="field">E-mail da conta<input type="email" name="email" autocomplete="email" required maxlength="254"></label>', 'Enviar link', async form => {
    const redirect = encodeURIComponent(`${location.origin}/`);
    await centralRequest(`/auth/v1/recover?redirect_to=${redirect}`, {method: 'POST', data: {email: String(form.get('email')).trim()}});
    editor.close();
    message('Se o e-mail tiver uma conta, você receberá um link para definir a senha.');
  });
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target || busy) return;
  const {action, id} = target.dataset;
  switch (action) {
    case 'demo': session = {demo: true, data: demoData()}; enter(); break;
    case 'lock': lock(); break;
    case 'restore': restore(); break;
    case 'cancel': editor.close(); break;
    case 'backup': backup().catch(() => message('Não foi possível baixar o backup.')); break;
    case 'central-login': lock(); break;
    case 'central-recover': recoverCentralPassword(); break;
    case 'central-refresh':
      busy = true;
      refreshCentralWorkspace().catch(error => message(error.message)).finally(() => {
        busy = false;
        if (lockPending) lock();
      });
      break;
    case 'central-import': if (session.central?.role === 'admin') importLocalBackup(); break;
    case 'patient-new': editRegistration(); break;
    case 'patient-select': selectPatient(id); renderList(); renderPatient(); break;
    case 'patient-section': void showPatientSection(id); break;
    case 'registration-edit': editRegistration(patient()); break;
    case 'consult-demo': message(); session = {demo: true, data: demoData()}; enter('consults'); document.getElementById('section-consults')?.focus(); break;
    case 'consult-initial': openConsultation('initial'); break;
    case 'consult-followup': openConsultation('followup'); break;
    case 'exam-new': editExam(); break;
    case 'exam-open': editExam(patient().exams.find(entry => entry.id === id)); break;
    case 'exam-download': downloadPdf(patient().exams.find(entry => entry.id === id).report).catch(error => message(error.message)); break;
    case 'patients-active': if (showArchived) showPatientGroup(false); break;
    case 'patients-archived': if (!showArchived) showPatientGroup(true); break;
    case 'patient-archive': togglePatientArchive(); break;
    case 'compare-select': chooseComparison(); break;
    case 'compare-all': comparisonIds = null; renderPatient('select-comparison'); break;
    case 'weight-plan': editWeightPlan(); break;
    case 'plan-date-add':
      editor.querySelector('#plan-dates').insertAdjacentHTML('beforeend', planDateField());
      editor.querySelector('#plan-dates').lastElementChild.querySelector('input').focus();
      break;
    case 'plan-date-remove': target.closest('.plan-date-row').remove(); editor.querySelector('[data-action="plan-date-add"]').focus(); break;
    case 'dates-check':
    case 'dates-clear': editor.querySelectorAll('input[name="dates"]').forEach(input => { input.checked = action === 'dates-check'; }); break;
    case 'treatment-new': editTreatment(); break;
    case 'treatment-edit': editTreatment(patient().treatments?.find(row => row.id === id)); break;
    case 'record-new': editRecord(); break;
    case 'record-edit': editRecord(patient().records.find(row => row.id === id)); break;
    case 'record-delete': confirmRecordDeletion(patient().records.find(row => row.id === id)); break;
    case 'report-download': downloadPdf(patient().records.find(row => row.id === id).report).catch(error => message(error.message)); break;
    case 'print': window.print(); break;
  }
});
document.addEventListener('input', event => {
  if (event.target.id === 'patient-search') { query = event.target.value; renderList(); }
});
document.addEventListener('change', event => {
  const {id, value} = event.target;
  if (id === 'chart-key') {
    extraChartKey = value;
    document.querySelector('#extra-chart').innerHTML = chartTile(comparisonRows(sorted(patient().records)), value);
    drawCharts();
  }
});
editor.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
editor.addEventListener('close', () => { if (!editor.open) editor.replaceChildren(); });
window.addEventListener('resize', drawCharts);
for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, touch, {passive: true});
window.addEventListener('pagehide', lock);

(async () => {
  if (centralConfig) {
    if (!crypto.subtle || location.protocol === 'file:') storageError = 'Abra a versão central pelo endereço HTTPS da clínica.';
    else passwordLink = readCentralPasswordLink();
  } else try {
    if (!crypto.subtle) throw new Error('Navegador sem criptografia disponível.');
    db = await openStore();
    envelope = await readStore(db);
  } catch {
    storageError = 'O armazenamento local está indisponível. Abra o arquivo no Edge ou Chrome em uma janela normal.';
  }
  const expiredPasswordLink = passwordLink?.expired;
  if (expiredPasswordLink) passwordLink = null;
  renderAccess();
  if (expiredPasswordLink) message('O link de recuperação venceu ou foi usado. Solicite um novo em Esqueci a senha.');
  app.removeAttribute('aria-busy');
})();
