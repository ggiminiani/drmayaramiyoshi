'use strict';

const yesNoAnswers = ['Sim', 'Não'];
const cancerAnswers = [...yesNoAnswers, 'Não informado'];
const dayPeriods = ['Manhã', 'Tarde', 'Noite'];
const antecedentFields = [
  ['conditions', 'Doenças de base'], ['continuousMeds', 'Medicações contínuas'],
  ['personalCancer', 'Antecedente pessoal de câncer?', cancerAnswers],
  ['familyCancer', 'Antecedente familiar de câncer?', cancerAnswers],
  ['priorSurgery', 'Cirurgia prévia'], ['addictions', 'Vícios'],
  ['background', 'Outros antecedentes pessoais e familiares'],
  ['specialtyFollowup', 'Acompanhamento com especialidades'],
];
const allergyFields = [
  ['medicationAllergy', 'Alergia a medicamentos?', yesNoAnswers], ['allergyMedications', 'Quais medicamentos?'],
  ['foodAllergyOrIntolerance', 'Alergia ou intolerância alimentar?', yesNoAnswers], ['allergyFoods', 'Quais alimentos?'],
];
const mealFields = [
  ['breakfast', 'Café da manhã', 'do café da manhã'],
  ['morningSnack', 'Lanche da manhã', 'do lanche da manhã'],
  ['lunch', 'Almoço', 'do almoço'],
  ['afternoonSnack', 'Lanche da tarde', 'do lanche da tarde'],
  ['dinner', 'Jantar', 'do jantar'],
  ['supper', 'Ceia', 'da ceia'],
].map(([key, meal, timeLabel]) => [[key, meal], [`${key}Time`, `Horário ${timeLabel}`, 'time']]);
const eatingHabitFields = [
  ['repeatMeals', 'Repete refeições?', yesNoAnswers], ['weighMeals', 'Pesa refeições?', yesNoAnswers],
  ['eatWhenAnxious', 'Come por ansiedade?', yesNoAnswers], ['hungerPeriod', 'Período em que sente mais fome', dayPeriods],
  ['dailyDessert', 'Precisa de sobremesa ou doce diariamente?', yesNoAnswers],
  ['foodPreferences', 'Preferências alimentares'], ['foodsAvoided', 'Alimentos que evita ou não aceita'],
];
const eatingNotesField = ['eatingNotes', 'Observações sobre a rotina alimentar'];
const lifestyleFields = [
  ['exercises', 'Pratica atividade física?', yesNoAnswers], ['activity', 'Qual atividade física?'],
  ['activityFrequency', 'Frequência da atividade física'], ['activityPeriod', 'Período da atividade física', dayPeriods],
  ['usesSupplements', 'Usa suplementos?', yesNoAnswers], ['supplements', 'Quais suplementos?'],
  ['usedWeightLossMeds', 'Já usou medicamentos para perda de peso?', yesNoAnswers], ['weightLossMeds', 'Quais medicamentos para perda de peso?'],
  ['usedSteroids', 'Já usou esteroides?', yesNoAnswers], ['steroids', 'Quais esteroides?'],
];
const regularityAnswers = ['Normal', 'Com alteração'];
const sleepHabitFields = [
  ['sleepRegularity', 'Regularidade do sono', regularityAnswers],
  ['sleepChanges', 'Alterações do sono', 'checkboxes', ['Insônia inicial', 'Insônia de manutenção', 'Privação / Ciclo invertido']],
];
const bowelHabitFields = [
  ['bowelRegularity', 'Regularidade do intestino (hábito intestinal)', regularityAnswers],
  ['bowelChanges', 'Alterações do hábito intestinal', 'checkboxes', ['Constipação', 'Diarreia', 'Alternância']],
];
const otherHabitFields = [
  ['libido', 'Libido'], ['menstrualCycle', 'Ciclo menstrual'],
  ['contraception', 'Método contraceptivo'], ['menopauseAge', 'Idade da menopausa (anos)', 'age'],
  ['hasMenopauseSymptoms', 'Sintomas da menopausa?', yesNoAnswers], ['menopauseSymptoms', 'Quais sintomas da menopausa?'],
];
const consultationExamFields = [
  ['recentLabTests', 'Exames laboratoriais nos últimos 3 meses?', yesNoAnswers],
  ['recentImagingTests', 'Exames de imagem nos últimos 3 meses?', yesNoAnswers],
  ['lastExamRequestDate', 'Data do último exame solicitado', 'date'],
  ['hasAlteredExams', 'Exame alterado?', yesNoAnswers],
];
const alteredExamsField = ['alteredExams', 'Quais exames apresentaram alterações?'];
const clinicalAssessmentFields = [
  ['icd10', 'CID-10', 'text'],
  ['assessment', 'Impressão'],
];
const treatmentPlanFields = [
  ['hasPlannedMedications', 'Medicações?', yesNoAnswers], ['plannedMedications', 'Quais medicações?'],
  ['hasPlannedCompounds', 'Manipulado?', yesNoAnswers], ['plannedCompounds', 'Quais manipulados?'],
  ['hasPlannedInjectables', 'Injetáveis?', yesNoAnswers], ['plannedInjectables', 'Quais injetáveis?'],
];
const treatmentPlanNotesField = ['plan', 'Observações sobre a conduta e o plano'];

const consultationKinds = {
  initial: {title: 'Anamnese', fields: [
    ['complaint', 'Queixa principal e objetivo da consulta'], ['history', 'História da queixa atual'],
    ...antecedentFields, ...allergyFields,
    ...mealFields.flat(), ...eatingHabitFields, eatingNotesField,
    ...lifestyleFields,
    ...sleepHabitFields, ...bowelHabitFields, ...otherHabitFields,
    ...consultationExamFields, alteredExamsField,
    ...clinicalAssessmentFields, ...treatmentPlanFields, treatmentPlanNotesField,
  ]},
  followup: {title: 'Retorno', fields: [
    ['progress', 'Evolução desde a última consulta'], ['difficulties', 'Adesão e dificuldades relatadas'],
    ['tolerance', 'Tolerância, sintomas e efeitos adversos relatados'], ['results', 'Exames revistos ou solicitados'],
    ['exam', 'Exame físico ou medidas de acompanhamento'], ['assessment', 'Avaliação clínica'],
    ['changes', 'Mudanças no tratamento registradas na consulta'], ['plan', 'Plano e pontos a revisar no próximo encontro'],
  ]},
};
const maxVisitFieldLength = 2000;
const consultationTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function consultationField([key, label, type, options]) {
  if (type === 'checkboxes') {
    return `<fieldset class="consult-options"><legend>${label}</legend>${options.map(option =>
      `<label class="consult-check"><input type="checkbox" name="${key}" value="${option}">${option}</label>`).join('')}</fieldset>`;
  }
  let control;
  if (Array.isArray(type)) {
    control = `<select name="${key}"><option value="">Selecione</option>${type.map(answer => `<option value="${answer}">${answer}</option>`).join('')}</select>`;
  } else if (type === 'time' || type === 'date') {
    control = `<input name="${key}" type="${type}">`;
  } else if (type === 'text') {
    control = `<input name="${key}" type="text" maxlength="${maxVisitFieldLength}">`;
  } else if (type === 'age') {
    control = `<input name="${key}" type="number" min="0" step="1">`;
  } else {
    control = `<textarea name="${key}" maxlength="${maxVisitFieldLength}"></textarea>`;
  }
  return `<label class="field">${label}${control}</label>`;
}

function consultationFields(kind, fields) {
  if (kind !== 'initial') return fields.map(consultationField).join('');
  const firstAntecedent = fields.indexOf(antecedentFields[0]);
  return `${fields.slice(0, firstAntecedent).map(consultationField).join('')}
    <fieldset class="consult-group"><legend>Antecedentes pessoais e familiares</legend>
      <div class="form-grid">${antecedentFields.map(consultationField).join('')}</div>
    </fieldset>
    <fieldset class="consult-group"><legend>Alergias e intolerâncias</legend>
      <div class="form-grid">${allergyFields.map(consultationField).join('')}</div>
    </fieldset>
    <fieldset class="consult-group"><legend>Rotina alimentar</legend><div class="stack">
      ${mealFields.map(meal => `<div class="consult-meal">${meal.map(consultationField).join('')}</div>`).join('')}
      <div class="form-grid">${eatingHabitFields.map(consultationField).join('')}</div>
      ${consultationField(eatingNotesField)}
    </div></fieldset>
    <fieldset class="consult-group"><legend>Estilo de vida</legend>
      <div class="form-grid">${lifestyleFields.map(consultationField).join('')}</div>
    </fieldset>
    <fieldset class="consult-group"><legend>Hábitos</legend><div class="stack">
      <div class="form-grid">
        <div class="consult-habit">${sleepHabitFields.map(consultationField).join('')}</div>
        <div class="consult-habit">${bowelHabitFields.map(consultationField).join('')}</div>
      </div>
      <div class="form-grid">${otherHabitFields.map(consultationField).join('')}</div>
    </div></fieldset>
    <fieldset class="consult-group"><legend>Exames</legend><div class="stack">
      <div class="form-grid">${consultationExamFields.map(consultationField).join('')}</div>
      ${consultationField(alteredExamsField)}
    </div></fieldset>
    <fieldset class="consult-group"><legend>Avaliação clínica</legend>
      <div class="stack">${clinicalAssessmentFields.map(consultationField).join('')}</div>
    </fieldset>
    <fieldset class="consult-group"><legend>Conduta e plano terapêutico</legend><div class="stack">
      <div class="form-grid">${treatmentPlanFields.map(consultationField).join('')}</div>
      ${consultationField(treatmentPlanNotesField)}
    </div></fieldset>`;
}

function exampleConsultations() {
  return [
    {id: 'demo-consult-1', kind: 'initial', date: '2026-01-08', time: '09:00', nextDate: '2026-02-05', notes: {
      complaint: 'Acompanhar mudanças de composição corporal e retomar uma rotina regular de atividade física.',
      food: 'Almoço irregular nos dias de trabalho, conforme relato da pessoa fictícia.',
      plan: 'Registrar a avaliação inicial e revisar a rotina no próximo encontro.',
    }},
    {id: 'demo-consult-2', kind: 'followup', date: '2026-02-05', time: '09:15', nextDate: '2026-03-10', notes: {
      progress: 'A pessoa fictícia relata mais regularidade na rotina desde a primeira consulta.',
      results: 'Segunda avaliação de composição corporal revisada.',
      plan: 'Rever a evolução e os pontos combinados no retorno seguinte.',
    }},
  ];
}

function demoConsultations(id) {
  session.consultations ??= new Map([['demo-1', exampleConsultations()]]);
  return session.consultations.get(id) ?? [];
}

function consultationsPanel(item) {
  if (!session.demo && !session.central) return `<section class="card stack" aria-labelledby="consult-title"><h2 id="consult-title">Prontuário</h2>
    <p>Os formulários de anamnese e retorno estão disponíveis no modo de demonstração. Use dados fictícios para testar.</p>
    ${button('Testar na demonstração', 'consult-demo', true)}</section>`;
  const history = session.central ? session.consultations.get(item.id) : {visits: demoConsultations(item.id)};
  if (!history?.visits) return `<section class="card stack" aria-labelledby="consult-title"><h2 id="consult-title">Prontuário</h2>
    <p role="status">${html(history?.error || 'Carregando atendimentos…')}</p></section>`;
  const visits = sorted(history.visits).reverse();
  const list = visits.map(visit => `<details class="consult-entry" ${visit === visits[0] ? 'open' : ''}><summary>
    ${consultationKinds[visit.kind].title} <span class="help">${recordLabel(visit)}${visit.author ? ` · ${html(visit.author)}` : ''}</span></summary>
    <dl class="form-grid">${consultationKinds[visit.kind].fields.filter(([key]) => visit.notes[key]).map(([key, label, type]) =>
      `<div><dt><strong>${label}</strong></dt><dd>${html(type === 'date' ? dateText(visit.notes[key]) : visit.notes[key])}</dd></div>`).join('')}
    ${visit.kind === 'initial' && visit.notes.allergies ? `<div><dt><strong>Alergias e intolerâncias relatadas</strong></dt><dd>${html(visit.notes.allergies)}</dd></div>` : ''}
    ${visit.kind === 'initial' && visit.notes.food ? `<div><dt><strong>Rotina alimentar</strong></dt><dd>${html(visit.notes.food)}</dd></div>` : ''}
    ${visit.kind === 'initial' && visit.notes.hungerTime ? `<div><dt><strong>Horário em que sente mais fome</strong></dt><dd>${html(visit.notes.hungerTime)}</dd></div>` : ''}
    ${visit.kind === 'initial' && visit.notes.sleep ? `<div><dt><strong>Sono e rotina</strong></dt><dd>${html(visit.notes.sleep)}</dd></div>` : ''}
    ${visit.kind === 'initial' && visit.notes.activityTime ? `<div><dt><strong>Horário da atividade física</strong></dt><dd>${html(visit.notes.activityTime)}</dd></div>` : ''}
    ${visit.kind === 'initial' && visit.notes.results ? `<div><dt><strong>Exames revistos ou solicitados</strong></dt><dd>${html(visit.notes.results)}</dd></div>` : ''}
    ${visit.nextDate ? `<div><dt><strong>Próximo retorno previsto</strong></dt><dd>${dateText(visit.nextDate)}</dd></div>` : ''}</dl></details>`).join('');
  return `<section class="card stack" aria-labelledby="consult-title"><div class="split"><h2 id="consult-title">Prontuário</h2>
    <div class="actions">${button('Nova anamnese', 'consult-initial', true)}${button('Registrar retorno', 'consult-followup')}</div></div>
    ${visits[0]?.nextDate ? `<p>Próximo retorno previsto: <strong>${dateText(visits[0].nextDate)}</strong></p>` : ''}
    ${list ? `<div class="consult-list">${list}</div>` : '<p class="muted">Nenhuma consulta registrada nesta ficha.</p>'}</section>`;
}

function openConsultation(kind) {
  if (!session?.demo && !session?.central) return;
  const item = patient();
  const id = crypto.randomUUID();
  const {title, fields} = consultationKinds[kind];
  openEditor(kind === 'initial' ? 'Nova anamnese' : 'Registrar retorno', `${session.demo ? '<p class="help">Demonstração. Preencha com informações fictícias.</p>' : ''}
    <div class="form-grid consult-form"><label class="field">Data da consulta<input name="date" type="date" required value="${localDate()}" max="${localDate()}"></label>
    <label class="field">Hora<input name="time" type="time" required value="${localTime()}"></label>
    ${consultationFields(kind, fields)}
    <label class="field">Data prevista do próximo retorno<input name="nextDate" type="date"></label></div>`, `Salvar ${title.toLowerCase()}`, async form => {
    const text = key => String(form.get(key) ?? '').trim();
    const date = text('date'), time = text('time'), nextDate = text('nextDate');
    const notes = Object.fromEntries(fields.map(([key, , type, options]) => {
      if (type !== 'checkboxes') return [key, text(key)];
      const selected = form.getAll(key);
      if (selected.some(option => !options.includes(option))) throw new Error('Revise as alterações selecionadas em Hábitos.');
      return [key, options.filter(option => selected.includes(option)).join(', ')];
    }).filter(([, value]) => value));
    if (!validCalendarDate(date) || date > localDate() || !consultationTimePattern.test(time)) throw new Error('Informe uma data e um horário válidos.');
    if (nextDate && (!validCalendarDate(nextDate) || nextDate < date)) throw new Error('A data do próximo retorno precisa ser igual ou posterior à da consulta.');
    if (!Object.keys(notes).length) throw new Error('Preencha pelo menos um campo da consulta.');
    if (Object.values(notes).some(value => value.length > maxVisitFieldLength)) throw new Error('Revise o tamanho dos campos da consulta.');
    if (fields.some(([key, , type]) => Array.isArray(type) && notes[key] && !type.includes(notes[key]))) throw new Error('Revise as opções selecionadas na consulta.');
    const invalidDateOrTime = fields.find(([key, , type]) => notes[key] && (
      (type === 'time' && !consultationTimePattern.test(notes[key])) || (type === 'date' && !validCalendarDate(notes[key]))));
    if (invalidDateOrTime) throw new Error(`Revise o campo “${invalidDateOrTime[1]}”.`);
    for (const [[regularity, label], [changes]] of [sleepHabitFields, bowelHabitFields]) {
      if (notes[regularity] === 'Normal' && notes[changes]) throw new Error(`Selecione “Com alteração” em “${label}” ou desmarque as alterações.`);
    }
    if (notes.menopauseAge && (!/^\d+$/.test(notes.menopauseAge) || !Number.isSafeInteger(Number(notes.menopauseAge)))) throw new Error('Informe a idade da menopausa em anos completos.');
    const visit = {id, kind, date, time, nextDate, notes};
    if (session.central) {
      const saved = await saveCentralVisit(session.central, item.id, visit);
      const history = session.consultations.get(item.id);
      history.visits = [...history.visits.filter(entry => entry.id !== saved.id), saved];
    } else session.consultations.set(item.id, [...demoConsultations(item.id), visit]);
    completeEditor(session.demo ? 'Consulta salva na demonstração.' : 'Consulta salva no prontuário.');
    document.getElementById('section-consults')?.focus();
  });
}
