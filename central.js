'use strict';

const centralConfig = JSON.parse(document.getElementById('bio-central-config')?.textContent ?? 'null');
const centralBucket = 'bioimpedancia-laudos';
const centralReportPath = /^[a-zA-Z0-9-]{1,80}\/(?:records|exams)\/[a-zA-Z0-9-]{1,80}\/[0-9a-f]{64}\.pdf$/;

class CentralError extends Error {
  constructor(status, code) {
    super('Não foi possível concluir a operação no Supabase. Confira a conexão e tente novamente.');
    this.status = status;
    this.code = code;
  }
}

async function centralRequest(path, {method = 'GET', data, body, token, keepalive = false} = {}) {
  const headers = {apikey: centralConfig.key};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(data);
  } else if (body) headers['Content-Type'] = 'application/pdf';
  let response;
  try {
    response = await fetch(`${centralConfig.url}${path}`, {
      method, headers, body, keepalive, cache: 'no-store', credentials: 'omit',
      redirect: 'error', signal: AbortSignal.timeout(90000),
    });
  } catch {
    throw new Error('O Supabase não respondeu. Confira a conexão e tente novamente.');
  }
  if (response.ok) return response;
  const detail = await response.json().catch(() => ({}));
  throw new CentralError(response.status, detail.code ?? detail.error_code ?? detail.error);
}

async function centralGrant(type, credentials) {
  const response = await centralRequest(`/auth/v1/token?grant_type=${type}`, {method: 'POST', data: credentials});
  return centralSessionTokens(await response.json());
}

function centralSessionTokens(result) {
  if (typeof result.access_token !== 'string' || typeof result.refresh_token !== 'string' || !Number.isFinite(result.expires_in)) {
    throw new Error('A sessão retornada pelo Supabase é inválida.');
  }
  return {access: result.access_token, refresh: result.refresh_token, expires: Date.now() + result.expires_in * 1000};
}

function readCentralPasswordLink() {
  const url = new URL(location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (fragment.has('access_token') || fragment.has('refresh_token') || fragment.has('error_code')) {
    url.hash = '';
    history.replaceState(null, '', url);
    const access = fragment.get('access_token');
    const refresh = fragment.get('refresh_token');
    const expiresIn = Number(fragment.get('expires_in'));
    if (['invite', 'recovery'].includes(fragment.get('type')) && access && refresh && Number.isFinite(expiresIn) && expiresIn > 0) {
      return {connection: centralSessionTokens({access_token: access, refresh_token: refresh, expires_in: expiresIn})};
    }
    if (fragment.has('error_code')) return {expired: true};
    return null;
  }
  const token = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  if (!token) return null;
  url.searchParams.delete('token_hash');
  url.searchParams.delete('type');
  history.replaceState(null, '', url);
  return /^[a-zA-Z0-9_-]{20,256}$/.test(token) && ['invite', 'recovery'].includes(type) ? {token, type} : null;
}

async function setCentralPassword(link, password) {
  if (!link.connection) {
    let response;
    try {
      response = await centralRequest('/auth/v1/verify', {method: 'POST', data: {type: link.type, token_hash: link.token}});
    } catch (error) {
      if ([400, 401, 403, 422].includes(error.status)) throw new Error('O link venceu ou já foi usado. Solicite outro link ao administrador ou pela tela de login.');
      throw error;
    }
    link.connection = centralSessionTokens(await response.json());
    link.token = '';
  }
  const token = await centralToken(link.connection);
  try { await centralRequest('/auth/v1/user', {method: 'PUT', token, data: {password}}); }
  catch (error) {
    if ([401, 403].includes(error.status)) throw new Error('O link venceu ou já foi usado. Volte ao login e solicite outro link.');
    if ([400, 422].includes(error.status)) throw new Error('A senha não atende aos critérios da clínica. Escolha outra senha.');
    throw error;
  }
  void closeCentralSession(link.connection);
}

async function centralToken(connection) {
  if (connection.closed) throw new Error('Entre novamente no painel.');
  if (connection.expires > Date.now() + 30000) return connection.access;
  if (!connection.pending) {
    connection.pending = centralGrant('refresh_token', {refresh_token: connection.refresh}).then(tokens => {
      if (connection.closed) {
        void closeCentralSession(tokens);
        throw new Error('Entre novamente no painel.');
      }
      Object.assign(connection, tokens);
    }).finally(() => { connection.pending = null; });
  }
  try { await connection.pending; } catch (error) {
    if ([400, 401, 403].includes(error.status)) throw new Error('A sessão expirou. Saia do painel e entre novamente.');
    throw error;
  }
  if (connection.closed) throw new Error('Entre novamente no painel.');
  return connection.access;
}

async function closeCentralSession(connection) {
  const token = connection.access;
  connection.closed = true;
  connection.access = connection.refresh = '';
  if (token) {
    await centralRequest('/auth/v1/logout?scope=local', {method: 'POST', token, keepalive: true}).catch(() => {});
  }
}

async function centralRpc(connection, name, data = {}) {
  const token = await centralToken(connection);
  const response = await centralRequest(`/rest/v1/rpc/${name}`, {method: 'POST', token, data});
  return response.json();
}

async function centralRows(connection, table, filters) {
  const rows = [];
  const pageSize = 200;
  let after;
  for (;;) {
    const query = new URLSearchParams({...filters, order: 'id.asc', limit: String(pageSize)});
    if (after) query.set('id', `gt.${after}`);
    const token = await centralToken(connection);
    const response = await centralRequest(`/rest/v1/${table}?${query}`, {token});
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('A base central devolveu dados inválidos.');
    if (!page.length) return rows;
    rows.push(...page);
    after = page.at(-1).id;
    if (!after) throw new Error('A base central devolveu um registro sem identificador.');
  }
}

async function readCentralPatients(connection) {
  const rows = await centralRows(connection, 'bio_patients', {select: 'id,document,revision'});
  const data = {patients: rows.map(row => row.document)};
  if (!validData(data, {central: true}) || rows.some(row => !Number.isSafeInteger(row.revision) || row.revision <= 0)) {
    throw new Error('A base central contém fichas inválidas.');
  }
  return {data, revisions: new Map(rows.map(row => [row.id, row.revision]))};
}

async function openCentralSession(email, password) {
  let connection;
  try { connection = await centralGrant('password', {email, password}); } catch (error) {
    if ([400, 401, 403].includes(error.status)) throw new Error('Confira o e-mail, a senha e a confirmação da conta.');
    throw error;
  }
  try {
    connection.role = await centralRpc(connection, 'bio_role');
    if (!['admin', 'clinician'].includes(connection.role)) throw new Error('Esta conta ainda não tem acesso à clínica.');
    return {central: connection, consultations: new Map(), ...await readCentralPatients(connection)};
  } catch (error) {
    void closeCentralSession(connection);
    throw error;
  }
}

async function centralFileHash(data) {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function fetchCentralReport(connection, path) {
  if (!centralReportPath.test(path)) throw new Error('O identificador do PDF é inválido.');
  const token = await centralToken(connection);
  const response = await centralRequest(`/storage/v1/object/${centralBucket}/${path}`, {token});
  const data = new Uint8Array(await response.arrayBuffer());
  if ((await centralFileHash(data)) !== path.split('/').at(-1).slice(0, -4)) {
    throw new Error('O PDF armazenado não corresponde ao arquivo original.');
  }
  return data;
}

async function storeCentralReport(connection, report, prefix, verify) {
  if (!Object.hasOwn(report, 'data')) return report;
  const {data, ...metadata} = report;
  const file = bytes(data);
  if (file.byteLength > maxPdfBytes || new TextDecoder().decode(file.subarray(0, 5)) !== '%PDF-') {
    throw new Error('O backup contém um PDF inválido. A ficha de origem foi preservada.');
  }
  const path = `${prefix}/${await centralFileHash(file)}.pdf`;
  if (!centralReportPath.test(path)) throw new Error('O identificador do PDF é inválido.');
  const token = await centralToken(connection);
  try {
    await centralRequest(`/storage/v1/object/${centralBucket}/${path}`, {method: 'POST', token, body: file});
  } catch (error) {
    if (![400, 409].includes(error.status)) throw error;
    await fetchCentralReport(connection, path);
    return {...metadata, path};
  }
  if (verify) await fetchCentralReport(connection, path);
  return {...metadata, path};
}

async function centralPatientDocument(connection, patient, verify = false) {
  const document = {...patient};
  for (const section of ['records', 'exams']) {
    if (!Object.hasOwn(patient, section)) continue;
    document[section] = [];
    for (const item of patient[section]) {
      const report = item.report && await storeCentralReport(connection, item.report, `${patient.id}/${section}/${item.id}`, verify);
      document[section].push(report ? {...item, report} : item);
    }
  }
  return document;
}

function centralWriteError(error) {
  if (error.code === '40001') return new Error('A ficha mudou em outra sessão. Feche o formulário, atualize a lista e confira a alteração.');
  if (error.code === '42501') return new Error('Sua conta está sem permissão para esta operação.');
  return error;
}

async function saveCentralPatient(active, data) {
  const previous = new Map(active.data.patients.map(patient => [patient.id, patient]));
  const changed = data.patients.filter(patient => JSON.stringify(patient) !== JSON.stringify(previous.get(patient.id)));
  if (!changed.length) return data;
  if (changed.length !== 1) throw new Error('Salve uma ficha por vez.');
  const [patient] = changed;
  const document = await centralPatientDocument(active.central, patient);
  try {
    const revision = await centralRpc(active.central, 'bio_save_patient', {patient: document, expected_revision: active.revisions.get(patient.id) ?? null});
    active.revisions.set(patient.id, revision);
  } catch (error) { throw centralWriteError(error); }
  return {patients: data.patients.map(item => item.id === patient.id ? document : item)};
}

function centralVisit(row) {
  return {
    id: row.id, kind: row.kind, date: row.date, time: row.time.slice(0, 5),
    nextDate: row.next_date ?? '', notes: row.notes, author: row.author_name,
  };
}

async function readCentralVisits(connection, patientId) {
  const rows = await centralRows(connection, 'bio_consultations', {
    select: 'id,kind,date,time,next_date,notes,author_name', patient_id: `eq.${patientId}`,
  });
  return rows.map(centralVisit);
}

async function saveCentralVisit(connection, patientId, visit) {
  try {
    const row = await centralRpc(connection, 'bio_add_consultation', {
      visit_id: visit.id, patient_key: patientId, visit_kind: visit.kind, visit_date: visit.date,
      visit_time: visit.time, next_visit: visit.nextDate || null, answers: visit.notes,
    });
    return centralVisit(row);
  } catch (error) { throw centralWriteError(error); }
}

async function importCentralPatients(connection, patients, reportProgress) {
  const result = {inserted: 0, merged: 0, unchanged: 0, rejected: []};
  for (const patient of patients) {
    try {
      const document = await centralPatientDocument(connection, patient, true);
      const outcome = await centralRpc(connection, 'bio_import_patient', {patient: document});
      if (!['inserted', 'merged', 'unchanged'].includes(outcome)) throw new Error('Resultado inesperado da importação.');
      result[outcome]++;
    } catch (error) {
      let reason = error.message;
      if (error.code === '40001') reason = 'Há diferenças entre a ficha central e a cópia de origem.';
      if (error.code === '42501') reason = 'Sua conta está sem permissão para importar.';
      result.rejected.push({id: patient.id, name: patient.name, reason});
    }
    reportProgress(result);
  }
  return result;
}
