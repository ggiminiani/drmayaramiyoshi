'use strict';

const patientSexes = {female: 'Feminino', male: 'Masculino', intersex: 'Intersexo', undisclosed: 'Prefere não informar'};
const patientStates = {
  AC:'Acre', AL:'Alagoas', AP:'Amapá', AM:'Amazonas', BA:'Bahia', CE:'Ceará', DF:'Distrito Federal', ES:'Espírito Santo', GO:'Goiás',
  MA:'Maranhão', MT:'Mato Grosso', MS:'Mato Grosso do Sul', MG:'Minas Gerais', PA:'Pará', PB:'Paraíba', PR:'Paraná', PE:'Pernambuco',
  PI:'Piauí', RJ:'Rio de Janeiro', RN:'Rio Grande do Norte', RS:'Rio Grande do Sul', RO:'Rondônia', RR:'Roraima', SC:'Santa Catarina',
  SP:'São Paulo', SE:'Sergipe', TO:'Tocantins',
};
const registrationAddressFields = {street: 150, number: 20, complement: 100, city: 100};

function validPatientRegistration(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && (value.sex === '' || Object.hasOwn(patientSexes, value.sex))
    && (value.cpf === '' || (typeof value.cpf === 'string' && /^\d{11}$/.test(value.cpf)))
    && (value.postalCode === '' || (typeof value.postalCode === 'string' && /^\d{8}$/.test(value.postalCode)))
    && (value.state === '' || Object.hasOwn(patientStates, value.state))
    && Object.entries(registrationAddressFields).every(([key, limit]) => typeof value[key] === 'string' && value[key].length <= limit);
}

const displayPatientCpf = value => value?.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') ?? '';
const displayPatientCep = value => value?.replace(/^(\d{5})(\d{3})$/, '$1-$2') ?? '';

function registrationPanel(item) {
  const info = item.registration ?? {};
  const age = ageOn(item.birthDate, localDate());
  const row = (label, value, wide = false) => `<div${wide ? ' class="span-all"' : ''}><dt>${label}</dt><dd>${html(value || '—')}</dd></div>`;
  return `<section class="card stack registration-area" aria-labelledby="registration-title"><div class="split"><h2 id="registration-title">Cadastro</h2>${button('Editar cadastro', 'registration-edit', true)}</div>
    <section class="registration-section"><h3>Identificação</h3><dl class="registration-fields">
      ${row('Nome completo', item.name, true)}${row('Sexo', patientSexes[info.sex])}${row('CPF', displayPatientCpf(info.cpf))}
      ${row('Data de nascimento', item.birthDate ? dateText(item.birthDate) : '')}${row('Idade', age == null ? '' : `${age} ${age === 1 ? 'ano' : 'anos'}`)}</dl></section>
    <section class="registration-section"><h3>Endereço</h3><dl class="registration-fields">
      ${row('CEP', displayPatientCep(info.postalCode))}${row('Endereço', info.street, true)}${row('Número', info.number)}
      ${row('Complemento', info.complement)}${row('Cidade', info.city)}${row('Estado', info.state ? `${patientStates[info.state]} (${info.state})` : '')}</dl></section>
    <section class="registration-section"><h3>Dados do tratamento</h3><dl class="registration-fields">
      ${row('Início do tratamento', item.treatmentStart ? dateText(item.treatmentStart) : '')}
      ${row('Peso-alvo', item.weightTarget == null ? '' : valueText('weight', item.weightTarget))}
      ${row('Objetivo principal do tratamento', item.treatmentGoal, true)}</dl></section></section>`;
}

function editRegistration(item) {
  const id = item?.id ?? crypto.randomUUID();
  const info = item?.registration ?? {};
  const options = (entries, current, empty) => `<option value="">${empty}</option>${Object.entries(entries).map(([value, label]) =>
    `<option value="${value}"${current === value ? ' selected' : ''}>${label}</option>`).join('')}`;
  const field = (key, label, wide = false, placeholder = '') => `<label class="field${wide ? ' span-all' : ''}">${label}<input name="${key}" maxlength="${registrationAddressFields[key]}" value="${html(info[key])}" placeholder="${placeholder}"></label>`;
  const cleanDigits = (value, length, label, format) => {
    const compact = value.replace(/[.\s-]/g, '');
    if (value && (!/^\d+$/.test(compact) || compact.length !== length)) throw new Error(`Informe o ${label} com ${length} dígitos (${format}).`);
    return compact;
  };
  openEditor(item ? 'Editar cadastro' : 'Novo paciente', `<section class="registration-section"><h3>Identificação</h3><div class="registration-fields">
    <label class="field span-all">Nome completo<input name="name" required maxlength="100" value="${html(item?.name)}" autofocus></label>
    <label class="field">Sexo<select name="sex">${options(patientSexes, info.sex, 'Não informado')}</select></label>
    <label class="field">CPF<input name="cpf" inputmode="numeric" maxlength="14" value="${html(displayPatientCpf(info.cpf))}" placeholder="000.000.000-00"></label>
    <label class="field">Data de nascimento<input name="birthDate" type="date" max="${localDate()}" value="${html(item?.birthDate)}"><span class="help">A idade é calculada a partir desta data.</span></label></div></section>
    <section class="registration-section"><h3>Endereço</h3><div class="registration-fields">
    <label class="field">CEP<input name="postalCode" inputmode="numeric" maxlength="9" value="${html(displayPatientCep(info.postalCode))}" placeholder="00000-000"></label>
    ${field('street', 'Endereço', true, 'Rua ou avenida')}${field('number', 'Número', false, 'Ex.: 120 ou S/N')}${field('complement', 'Complemento')}
    ${field('city', 'Cidade')}<label class="field">Estado<select name="state">${options(patientStates, info.state, 'Selecione a UF')}</select></label></div></section>
    <section class="registration-section"><h3>Dados do tratamento</h3><div class="registration-fields">
    <label class="field">Data de início do tratamento<input name="treatmentStart" type="date" max="${localDate()}" value="${html(item?.treatmentStart)}"></label>
    <label class="field">Peso-alvo (kg)<input name="weightTarget" inputmode="decimal" maxlength="10" value="${item?.weightTarget == null ? '' : numberText('weight', item.weightTarget).replace(/\./g, '')}"></label>
    <label class="field span-all">Objetivo principal do tratamento<textarea name="treatmentGoal" maxlength="${maxGoalLength}">${html(item?.treatmentGoal)}</textarea></label></div></section>`, 'Salvar cadastro', async form => {
    const read = key => String(form.get(key) ?? '').trim();
    const name = read('name');
    if (!name || name.length > 100) throw new Error('Informe o nome completo do paciente.');
    const birthDate = read('birthDate'), treatmentStart = read('treatmentStart'), treatmentGoal = read('treatmentGoal');
    const weightTarget = readNumber('target', read('weightTarget'), 'Peso-alvo');
    const today = localDate();
    if (birthDate && (!validCalendarDate(birthDate) || birthDate > today)) throw new Error('Informe uma data de nascimento válida, igual ou anterior à data de hoje.');
    if (treatmentStart && (!validCalendarDate(treatmentStart) || treatmentStart > today)) throw new Error('Informe uma data de início válida, igual ou anterior à data de hoje.');
    if (item?.weightPlan && !validWeightPlan(item.weightPlan, weightTarget)) throw new Error('A meta ativa precisa de um peso-alvo válido, abaixo do peso de partida. Você pode mudar o peso de partida em Editar meta.');
    const registration = {
      sex: read('sex'), cpf: cleanDigits(read('cpf'), 11, 'CPF', '000.000.000-00'),
      postalCode: cleanDigits(read('postalCode'), 8, 'CEP', '00000-000'), state: read('state'),
      ...Object.fromEntries(Object.keys(registrationAddressFields).map(key => [key, read(key)])),
    };
    if (!validPatientRegistration(registration)) throw new Error('Confira os dados do cadastro.');
    const profile = {name, registration, birthDate, treatmentStart, weightTarget, treatmentGoal};
    await save(data => {
      if (item) Object.assign(data.patients.find(entry => entry.id === id), profile);
      else data.patients.push({id, ...profile, records: []});
    });
    if (!item) { showArchived = false; query = ''; selectPatient(id); patientSection = 'registration'; }
    completeEditor('Cadastro salvo.');
    document.getElementById('section-registration')?.focus();
  });
}
