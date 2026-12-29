'use strict';

const fields = {
  weight: ['Peso', 'kg', 1, 1000], muscle: ['Músculo esquelético', 'kg', 0, 1000],
  fat: ['Massa gorda', 'kg', 0, 1000], fatPct: ['Gordura corporal', '%', 0, 100],
  totalMuscle: ['Massa muscular', 'kg', 0, 1000], fatFree: ['Massa livre de gordura', 'kg', 0, 1000],
  water: ['Água corporal', 'kg', 0, 1000], waterPct: ['Água corporal', '%', 0, 100],
  bone: ['Massa óssea', 'kg', 0, 1000], protein: ['Massa proteica', 'kg', 0, 1000],
  height: ['Altura', 'cm', 1, 300], bmi: ['IMC', 'kg/m²', 0, 200],
  visceral: ['Grau de gordura visceral', 'nível', 0, 1000], basal: ['Taxa metabólica basal', 'kcal', 0, 20000],
  subcutaneous: ['Gordura subcutânea', '%', 0, 100], smi: ['Índice de músculo esquelético (SMI)', 'kg/m²', 0, 100],
  bodyAge: ['Idade corporal', 'anos', 0, 150], whr: ['Relação cintura-quadril (RCQ)', '', 0, 10],
  score: ['Pontuação corporal', 'pontos', 0, 1000], target: ['Peso-alvo informado pelo laudo', 'kg', 1, 1000],
};
const core = ['weight', 'muscle', 'fat', 'fatPct'];
const displayedFields = Object.keys(fields);
const treatmentTypes = {
  injectableEv: 'Injetável EV',
  injectableIm: 'Injetável IM',
  compounded: 'Manipulado',
  tirzepatideSc: 'Tirzepatida SC',
  hormones: 'Hormônios',
  implant: 'Implante',
};
const legacyTreatmentTypes = { injectable: 'Injetável', both: 'Injetável manipulado' };
const treatmentTypeLabels = {...treatmentTypes, ...legacyTreatmentTypes};
const treatmentStatuses = { active: 'Em uso', paused: 'Pausado', ended: 'Encerrado' };
// Retain previously entered segmental measurements in saved records and backups.
const legacySegmentKeys = ['segFat', 'segMuscle'].flatMap(group => Array.from({length: 5}, (_, index) => group + index));
for (const key of legacySegmentKeys) fields[key] = ['', 'kg', 0, 1000];

const formatNumber = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const intFields = new Set(['height', 'visceral', 'basal', 'bodyAge', 'score']);
const dateText = date => date.split('-').reverse().join('/');
const dayMillis = 86400000;
const dateStamp = date => Date.parse(`${date}T00:00:00Z`);
const daysBetween = (start, end) => (dateStamp(end) - dateStamp(start)) / dayMillis;
const roundWeight = value => Math.round(value * 100) / 100;
const optionalDate = date => typeof date === 'string' && (date === '' || /^\d{4}-\d\d-\d\d$/.test(date));
const maxGoalLength = 600;
const maxPdfBytes = 5 * 1024 * 1024;
const maxBackupBytes = 100 * 1024 * 1024;
const maxExamTitle = 160;
const maxExamTranscript = 150000;
const maxOtherExamResults = 12000;
const sorted = records => [...records].sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time) || x.id.localeCompare(y.id));
const numberText = (key, val) => (intFields.has(key) ? integer : formatNumber).format(val);
const valueText = (key, value) => value == null ? '—' : `${numberText(key, value)}${fields[key][1] ? ` ${fields[key][1]}` : ''}`;

function changeText(key, oldVal, newVal) {
  if (oldVal == null || newVal == null) return 'Sem comparação';
  const difference = Math.round((newVal - oldVal) * 100) / 100;
  if (!difference) return 'Sem variação';
  const unit = fields[key][1] === '%' ? 'p.p.' : fields[key][1];
  return `${difference > 0 ? '+' : '−'}${numberText(key, Math.abs(difference))}${unit ? ` ${unit}` : ''}`;
}

function readNumber(key, raw, fieldLabel) {
  const value = raw.trim();
  if (!value) return null;
  const [defaultLabel, unit, min, max] = fields[key];
  const label = fieldLabel ?? defaultLabel;
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) throw new Error(`Confira o campo ${label}. Use um número com até duas casas decimais.`);
  const result = Number(value.replace(',', '.'));
  if (result < min || result > max) throw new Error(`Confira o campo ${label}. Digite um valor entre ${min} e ${max} ${unit}.`);
  return result;
}

function weightProgress(rows) {
  const initial = rows[0];
  const current = rows.at(-1);
  const difference = rows.length > 1 ? (Math.round(initial.values.weight * 100) - Math.round(current.values.weight * 100)) / 100 : null;
  return {initial, current, difference};
}

function validCalendarDate(date) {
  if (!optionalDate(date) || !date || date.startsWith('0000-')) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validPlanDate(date) {
  return validCalendarDate(date) && date >= '1900-01-01' && date <= '2100-12-31';
}

function validWeightPlan(plan, target) {
  return plan && validPlanDate(plan.start) && validPlanDate(plan.end) && plan.start < plan.end
    && Number.isFinite(plan.startWeight) && plan.startWeight <= fields.weight[3]
    && Number.isFinite(target) && target >= fields.target[2] && target < plan.startWeight
    && ['weekly', 'monthly', 'custom'].includes(plan.cadence) && Array.isArray(plan.dates)
    && plan.dates.every((date, i) => validPlanDate(date) && date > (plan.dates[i - 1] ?? plan.start) && date < plan.end)
    && (plan.cadence === 'custom' ? plan.dates.length > 0 : plan.dates.length === 0);
}

function planCheckpoints(plan, target, rows) {
  const dates = [...plan.dates];
  if (plan.cadence === 'weekly') {
    for (let days = 7; days < daysBetween(plan.start, plan.end); days += 7) {
      dates.push(new Date(dateStamp(plan.start) + days * dayMillis).toISOString().slice(0, 10));
    }
  } else if (plan.cadence === 'monthly') {
    const startMonth = new Date(dateStamp(plan.start.slice(0, 7) + '-01'));
    const day = Number(plan.start.slice(8));
    for (let i = 1; ; i++) {
      const month = new Date(startMonth);
      month.setUTCMonth(month.getUTCMonth() + i + 1, 0);
      month.setUTCDate(Math.min(day, month.getUTCDate()));
      const date = month.toISOString().slice(0, 10);
      if (date >= plan.end) break;
      dates.push(date);
    }
  }
  dates.push(plan.end);
  const length = daysBetween(plan.start, plan.end);
  let cursor = 0;
  return dates.map(date => {
    let actual;
    while (cursor < rows.length && rows[cursor].date <= date) actual = rows[cursor++];
    const planned = roundWeight(plan.startWeight + (target - plan.startWeight) * daysBetween(plan.start, date) / length);
    return {date, planned, actual};
  });
}

function treatmentDuration(start, end) {
  if (!start) return '';
  if (end < start) return 'Antes do início';
  const days = daysBetween(start, end);
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  return `${weeks} ${weeks === 1 ? 'semana' : 'semanas'}${rest ? ` e ${rest} ${rest === 1 ? 'dia' : 'dias'}` : ''}`;
}

function ageOn(birthDate, currentDate) {
  if (!birthDate || birthDate > currentDate) return null;
  const years = Number(currentDate.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return currentDate.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

function validData(data, {central = false} = {}) {
  const validId = x => typeof x === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(x);
  const unique = items => new Set(items.map(x => x.id)).size === items.length;
  return data && Array.isArray(data.patients) && data.patients.every(patient => patient && validId(patient.id)
    && typeof patient.name === 'string' && patient.name.trim() && patient.name.length <= 100
    && (!Object.hasOwn(patient, 'registration') || validPatientRegistration(patient.registration))
    && (!Object.hasOwn(patient, 'archived') || typeof patient.archived === 'boolean')
    && (!Object.hasOwn(patient, 'birthDate') || patient.birthDate === '' || validCalendarDate(patient.birthDate))
    && (!Object.hasOwn(patient, 'treatmentStart') || patient.treatmentStart === '' || validCalendarDate(patient.treatmentStart))
    && (!Object.hasOwn(patient, 'weightTarget') || patient.weightTarget === null
      || (Number.isFinite(patient.weightTarget) && patient.weightTarget >= fields.target[2] && patient.weightTarget <= fields.target[3]))
    && (!Object.hasOwn(patient, 'weightPlan') || validWeightPlan(patient.weightPlan, patient.weightTarget))
    && (!Object.hasOwn(patient, 'treatmentGoal') || (typeof patient.treatmentGoal === 'string' && patient.treatmentGoal.length <= maxGoalLength))
    && Array.isArray(patient.records) && patient.records.every(row => row && validId(row.id)
      && typeof row.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(row.date)
      && typeof row.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.time)
      && (!Object.hasOwn(row, 'report') || validReport(row.report, central))
      && typeof row.note === 'string' && row.note.length <= 1200 && row.values && Object.entries(row.values).every(([key, val]) =>
        Object.hasOwn(fields, key) && Number.isFinite(val) && val >= fields[key][2] && val <= fields[key][3])
      && Object.hasOwn(row.values, 'weight')) && unique(patient.records)
    && (!Object.hasOwn(patient, 'exams') || (Array.isArray(patient.exams)
      && patient.exams.every(exam => exam && validId(exam.id)
        && typeof exam.title === 'string' && exam.title.trim() && exam.title.length <= maxExamTitle
        && (exam.date === '' || validCalendarDate(exam.date)) && validReport(exam.report, central)
        && (!Object.hasOwn(exam, 'results') || validExamResults(exam.results))
        && (!Object.hasOwn(exam, 'otherResults') || (typeof exam.otherResults === 'string' && exam.otherResults.length <= maxOtherExamResults))
        && typeof exam.transcript === 'string' && exam.transcript.length <= maxExamTranscript)
      && unique(patient.exams)))
    && (!Object.hasOwn(patient, 'treatments') || (Array.isArray(patient.treatments)
      && patient.treatments.every(row => row && validId(row.id)
        && Object.hasOwn(treatmentTypeLabels, row.type) && Object.hasOwn(treatmentStatuses, row.status)
        && typeof row.name === 'string' && row.name.trim() && row.name.length <= 160
        && typeof row.schedule === 'string' && row.schedule.length <= 240
        && typeof row.note === 'string' && row.note.length <= 1200
        && optionalDate(row.start) && optionalDate(row.end) && (!row.start || !row.end || row.start <= row.end))
      && unique(patient.treatments)))) && unique(data.patients);
}

function validReport(report, central) {
  if (!report || typeof report.name !== 'string' || !report.name.length || report.name.length > 180) return false;
  if (central && !Object.hasOwn(report, 'data')) return typeof report.path === 'string' && centralReportPath.test(report.path);
  return typeof report.data === 'string' && report.data.length <= Math.ceil(maxPdfBytes / 3) * 4
    && report.data.length % 4 === 0 && report.data.startsWith('JVBERi0') && /^[A-Za-z0-9+/]+={0,2}$/.test(report.data);
}

const vaultTag = 'miyoshi-bioimpedancia-v1';
const span = bytes => {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
};
const bytes = encoded => Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
const encode = value => new TextEncoder().encode(value);
const random = size => crypto.getRandomValues(new Uint8Array(size));

async function derive(password, salt) {
  const material = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt: bytes(salt), iterations: 600000, hash: 'SHA-256'},
    material, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}

async function seal(data, key, salt) {
  const iv = random(12);
  const result = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: encode(vaultTag)}, key, encode(JSON.stringify(data)));
  if (Math.ceil(result.byteLength / 3) * 4 + 512 > maxBackupBytes) throw new Error('O painel atingiu o tamanho máximo da cópia de segurança. A alteração não foi salva.');
  return {format: vaultTag, salt, iv: span(iv), body: span(new Uint8Array(result))};
}

async function openVault(envelope, password) {
  if (envelope?.format !== vaultTag || typeof envelope.body !== 'string'
    || bytes(envelope.salt).length !== 16 || bytes(envelope.iv).length !== 12) throw new Error('Formato inválido.');
  const key = await derive(password, envelope.salt);
  const result = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes(envelope.iv), additionalData: encode(vaultTag)}, key, bytes(envelope.body));
  const data = JSON.parse(new TextDecoder().decode(result));
  if (!validData(data)) throw new Error('Dados inválidos.');
  return {data, key};
}

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(vaultTag, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('vault');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Armazenamento local indisponível.'));
  });
}

function readStore(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('vault').objectStore('vault').get('record');
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(new Error('Não foi possível ler o armazenamento local.'));
  });
}

function writeStore(db, next, expected) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vault', 'readwrite', {durability: 'strict'});
    const store = tx.objectStore('vault');
    const request = store.get('record');
    let conflict = false;
    request.onsuccess = () => {
      if ((request.result?.iv ?? null) !== (expected?.iv ?? null)) { conflict = true; tx.abort(); return; }
      store.put(next, 'record');
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(new Error(conflict ? 'Os dados mudaram em outra aba. Bloqueie e abra o painel novamente.' : 'Não foi possível salvar. Confira o espaço e as permissões do navegador.'));
  });
}
