'use strict';

const labCountUnits = [
  ['(?:x\\s*)?10\\s*(?:\\^\\s*3|³)\\s*/\\s*(?:[µμu]l|mm[³3])', match => match.replace(/\s+/g, '').replace('μ', 'µ').replace('ul', 'µL').replace('µl', 'µL')],
  ['mil\\s*/\\s*(?:[µμu]l|mm[³3])', match => match.replace(/\s+/g, '').replace('μ', 'µ').replace('ul', 'µL').replace('µl', 'µL')],
  ['(?:c[eé]lulas?\\s*)?/\\s*mm[³3]', '/mm³'],
  ['(?:c[eé]lulas?\\s*)?/\\s*[µμu]l', '/µL'],
];
const labLipidUnits = [['mg\\s*/\\s*d\\s*l', 'mg/dL'], ['mmol\\s*/\\s*l', 'mmol/L']];
const labPercentUnits = [['%', '%']];
const labProteinUnits = [['g\\s*/\\s*d\\s*l', 'g/dL'], ['g\\s*/\\s*l', 'g/L']];
const labMassUnits = [['mg\\s*/\\s*d\\s*l', 'mg/dL']];
const labEnzymeUnits = [['u\\s*/\\s*l', 'U/L'], ['ui\\s*/\\s*l', 'UI/L']];
const labNgMl = [['ng\\s*/\\s*m\\s*l', 'ng/mL']];
const labNgDl = [['ng\\s*/\\s*d\\s*l', 'ng/dL']];
const labPgMl = [['pg\\s*/\\s*m\\s*l', 'pg/mL']];
const labNmolL = [['nmol\\s*/\\s*l', 'nmol/L']];
const labMicroIu = [['[µμu]ui\\s*/\\s*m\\s*l', 'µUI/mL'], ['mui\\s*/\\s*l', 'mUI/L']];
const labMilliIu = [['mui\\s*/\\s*m\\s*l', 'mUI/mL']];
const labPairs = (entries, units, unitLabel, absoluteFirst) => entries.flatMap(([key, label, alias]) => {
  const relative = [`${key}pct`, `${label} (%)`, alias, labPercentUnits, '%'];
  const absolute = [key, `${label} (${unitLabel})`, alias, units, unitLabel];
  const order = absoluteFirst ? [absolute, relative] : [relative, absolute];
  return order.map((marker, index) => [...marker, {index, order: order.map(entry => entry[3])}]);
});
const labGroups = [
  {title: 'Hemograma · Série vermelha', markers: [
    ['erythrocytes', 'Eritrócitos (hemácias)', 'eritrocitos|hemacias|globulos vermelhos', [['milhoes\\s*/\\s*mm[³3]', 'milhões/mm³'], ['milhoes\\s*/\\s*[µμu]l', 'milhões/µL']], 'milhões/mm³'],
    ['hb', 'Hemoglobina (Hb)', 'hemoglobina(?:\\s*\\(hb\\))?|hb', labProteinUnits, 'g/dL'],
    ['hematocrit', 'Hematócrito (Ht)', 'hematocrito(?:\\s*\\(ht\\))?|ht', labPercentUnits, '%'],
    ['vcm', 'VCM', 'vcm', [['fl', 'fL'], ['[µμu]m[³3]', 'µm³']], 'fL'],
    ['hcm', 'HCM', 'hcm', [['pg', 'pg']], 'pg'],
    ['chcm', 'CHCM', 'chcm', labProteinUnits, 'g/dL'],
    ['rdw', 'RDW', 'rdw(?:-cv)?', labPercentUnits, '%'],
  ]},
  {title: 'Hemograma · Série branca e plaquetas', markers: [
    ['leukocytes', 'Leucócitos', 'leucocitos(?:\\s+totais)?|contagem de leucocitos', labCountUnits, '/mm³'],
    ...labPairs([
      ['bands', 'Bastonetes', 'bastonetes'], ['segmented', 'Segmentados', 'segmentados|neutrofilos segmentados'],
      ['eosinophils', 'Eosinófilos', 'eosinofilos'], ['basophils', 'Basófilos', 'basofilos'],
      ['lymphocytes', 'Linfócitos', 'linfocitos'], ['monocytes', 'Monócitos', 'monocitos'],
    ], labCountUnits, '/mm³', false),
    ['platelets', 'Plaquetas', 'plaquetas|contagem de plaquetas', labCountUnits, '/mm³'],
    ['mpv', 'VPM', 'vpm|volume plaquetario medio', [['fl', 'fL']], 'fL'],
  ]},
  {title: 'Perfil lipídico', markers: [
    ['cholesterol', 'Colesterol total', 'colesterol\\s+total|colesterol\\s*[-–]\\s*total', labLipidUnits, 'mg/dL'],
    ['hdl', 'Colesterol HDL', 'colesterol\\s*[-–]?\\s*hdl|hdl\\s*[-–]?\\s*colesterol|hdl(?:-c)?', labLipidUnits, 'mg/dL'],
    ['ldl', 'Colesterol LDL', 'colesterol\\s*[-–]?\\s*ldl|ldl\\s*[-–]?\\s*colesterol|ldl(?:-c)?', labLipidUnits, 'mg/dL'],
    ['nonhdl', 'Colesterol não HDL', 'colesterol\\s+nao\\s*[-–—]?\\s*hdl|nao\\s*[-–—]?\\s*hdl(?:\\s*[-–—]?\\s*colesterol)?', labLipidUnits, 'mg/dL'],
    ['vldl', 'Colesterol VLDL', 'colesterol\\s*[-–—]?\\s*vldl|vldl\\s*[-–—]?\\s*colesterol|vldl', labLipidUnits, 'mg/dL'],
    ['triglycerides', 'Triglicerídeos', 'triglicerideos|triglicerides|trigliceridos', labLipidUnits, 'mg/dL'],
  ]},
  {title: 'Glicemia', markers: [
    ['glucose', 'Glicose', 'glicose(?:\\s+de jejum|\\s*\\(glicemia\\))?|glicemia(?:\\s+(?:de|em) jejum)?', labLipidUnits, 'mg/dL'],
    ['a1c', 'Hemoglobina glicada (HbA1c)', 'hemoglobina glicada(?:\\s*\\(hba1c\\)|\\s*[-–—]\\s*a1c)?|hemoglobina a1c|hb\\s*a1c', [['%', '%'], ['mmol\\s*/\\s*mol', 'mmol/mol']], '%'],
    ['estimatedglucose', 'Glicemia média estimada', 'glicemia(?:\\s+estimada\\s+media|\\s+media\\s+estimada)', labLipidUnits, 'mg/dL'],
    ['insulin', 'Insulina', 'insulina(?:\\s+(?:de|em) jejum)?', labMicroIu, 'µUI/mL'],
  ]},
  {title: 'Função renal e minerais', markers: [
    ['urea', 'Ureia', 'ureia', labMassUnits, 'mg/dL'],
    ['creatinine', 'Creatinina', 'creatinina', labMassUnits, 'mg/dL'],
    ['uricacid', 'Ácido úrico', 'acido urico', labMassUnits, 'mg/dL'],
    ['magnesium', 'Magnésio', 'magnesio', labMassUnits, 'mg/dL'],
  ]},
  {title: 'Vitaminas e ferro', markers: [
    ['iron', 'Ferro sérico', 'ferro serico', [['[µμu]g\\s*/\\s*d\\s*l', 'µg/dL']], 'µg/dL'],
    ['ferritin', 'Ferritina', 'ferritina', labNgMl, 'ng/mL'],
    ['b12', 'Vitamina B12', 'vitamina\\s+b\\s*12|cobalamina', labPgMl, 'pg/mL'],
    ['folate', 'Ácido fólico', 'acido folico|folato', labNgMl, 'ng/mL'],
    ['vitamind', 'Vitamina D (25-OH)', 'vitamina\\s+d\\s*(?:[-–—|]\\s*)?\\(?\\s*25\\s*[-–—]?\\s*(?:hidroxivitamina\\s*d|hidroxi|oh(?:\\s*vitamina\\s*d)?)\\)?|25\\s*[-–—]?\\s*(?:hidroxivitamina|oh\\s*vitamina)\\s*d|25\\s*\\(oh\\)\\s*d',
      [['ng\\s*/\\s*m\\s*l', 'ng/mL'], ['nmol\\s*/\\s*l', 'nmol/L']], 'ng/mL'],
  ]},
  {title: 'Função hepática', markers: [
    ['ast', 'TGO (AST)', 'aspartato aminotransferase(?:\\s*[-–—]\\s*tgo)?|tgo|ast', labEnzymeUnits, 'U/L'],
    ['alt', 'TGP (ALT)', 'alanina aminotransferase(?:\\s*[-–—]\\s*tgp)?|tgp|alt', labEnzymeUnits, 'U/L'],
    ['ggt', 'Gama GT (GGT)', 'gama glutamil transferase(?:\\s*[-–—]\\s*ggt)?|gama gt|ggt', labEnzymeUnits, 'U/L'],
    ['alp', 'Fosfatase alcalina', 'fosfatase alcalina', labEnzymeUnits, 'U/L'],
    ['bilirubintotal', 'Bilirrubina total', 'bilirrubina total', labMassUnits, 'mg/dL'],
    ['bilirubindirect', 'Bilirrubina direta', 'bilirrubina direta', labMassUnits, 'mg/dL'],
    ['bilirubinindirect', 'Bilirrubina indireta', 'bilirrubina indireta', labMassUnits, 'mg/dL'],
  ]},
  {title: 'Eletroforese de proteínas', hidden: true, markers: [
    ['totalprotein', 'Proteínas totais', 'proteinas totais', labProteinUnits, 'g/dL'],
    ...labPairs([
      ['albumin', 'Albumina', 'albumina'], ['alphaone', 'Alfa 1 globulina', 'alfa\\s*1\\s+globulina'],
      ['alphatwo', 'Alfa 2 globulina', 'alfa\\s*2\\s+globulina'], ['betaone', 'Beta 1 globulina', 'beta\\s*1\\s+globulina'],
      ['betatwo', 'Beta 2 globulina', 'beta\\s*2\\s+globulina'], ['gamma', 'Gama globulina', 'gama globulina'],
    ], labProteinUnits, 'g/dL', true),
    ['agratio', 'Relação albumina/globulina (A/G)', 'relacao\\s+a\\s*/\\s*g', [], '', {unitless: true}],
  ]},
  {title: 'Tireoide', markers: [
    ['tsh', 'TSH', 'tsh(?:\\s*[-–—]\\s*hormonio tireoestimulante)?', labMicroIu, 'µUI/mL'],
    ['ft4', 'T4 livre', 't4(?:\\s*[-–—]\\s*tiroxina livre|\\s+livre)|tiroxina livre', labNgDl, 'ng/dL'],
    ['antitpo', 'Anticorpos anti-TPO', 'anticorpos\\s+anti[-\\s]*tir(?:eo|o)peroxidase|anti[-\\s]*tpo', [['ui\\s*/\\s*m\\s*l', 'UI/mL']], 'UI/mL'],
  ]},
  {title: 'Outros hormônios', markers: [
    ['prolactin', 'Prolactina', 'prolactina', labNgMl, 'ng/mL'],
    ['lh', 'LH', 'hormonio luteinizante(?:\\s*[-–—]\\s*lh)?|lh', labMilliIu, 'mUI/mL'],
    ['fsh', 'FSH', 'hormonio foliculo estimulante(?:\\s*[-–—]\\s*fsh)?|fsh', labMilliIu, 'mUI/mL'],
    ['shbg', 'SHBG', 'shbge?|globulina ligadora de hormonios sexuais', labNmolL, 'nmol/L'],
    ['ftest', 'Testosterona livre', 'testosterona livre|testl', labNgDl, 'ng/dL'],
    ['ttest', 'Testosterona total', 'testosterona total|testt', labNgDl, 'ng/dL'],
    ['estradiol', 'Estradiol', 'estradiol', labPgMl, 'pg/mL'],
    ['dht', 'Di-hidrotestosterona (DHT)', 'di[-\\s]*hidrotestosterona(?:\\s*[-–—]\\s*dht)?|dht', labPgMl, 'pg/mL'],
  ]},
];
const labMarkers = labGroups.flatMap(group => group.markers);
const labKeys = new Set(labMarkers.map(([key]) => key));
const hiddenDifferentialKeys = new Set(['bands', 'segmented', 'eosinophils', 'basophils', 'lymphocytes', 'monocytes']
  .flatMap(key => [key, `${key}pct`]));
const visibleLabGroups = labGroups.filter(group => !group.hidden).map(group => ({
  ...group, markers: group.markers.filter(([key]) => !hiddenDifferentialKeys.has(key)),
}));
const visibleLabMarkers = visibleLabGroups.flatMap(group => group.markers);
const visibleLabKeys = new Set(visibleLabMarkers.map(([key]) => key));
const visibleLabCount = results => Object.keys(results ?? {}).filter(key => visibleLabKeys.has(key)).length;
const maxLabValue = 50;
const maxLabUnit = 28;

function validExamResults(results) {
  return results && typeof results === 'object' && !Array.isArray(results)
    && Object.entries(results).every(([key, entry]) => labKeys.has(key) && entry
      && typeof entry.value === 'string' && entry.value.trim() && entry.value.length <= maxLabValue
      && typeof entry.unit === 'string' && entry.unit.length <= maxLabUnit);
}

const labDelimiter = value => value.replace(/^(?:[ ·|:=]+|\.{2,}|\.(?=\s|:)|[-–—]\s+)*/, '').trim();
const labResultHeading = /^(?:resultado(?:\s+obtido)?|valor\s+(?:encontrado|obtido))(?=$|[\s.:=|(<≥>≤])/;
const labReferenceHeading = /^(?:valor(?:es)? de (?:referencia|meta terapeutica)|intervalos? de referencia|referencias?)\b/;
const labReferenceLabels = /^(?:(?:valor(?:es)? (?:de referencia|normais|ideais|desejaveis)|deficiencia|insuficiencia|suficiencia|risco de intoxicacao|referencias?|avaliacao de risco cardiovascular|categoria de risco|adultos?|criancas?|adolescentes?|homem|homens|mulher(?:es)?|menin[ao]s?|masculino|feminino|prematuros?|recem[-\s]nascidos?|nao ha valores de referencia|para pacientes)\b|ate\s+\d+\s+(?:dias?|mes(?:es)?|anos?)\b)/;
const labReadingMetadata = /^(?:material(?: biologico)?|metodo(?:logia)?|amostra|tecnica|data (?:da|de) coleta)\b(?=$|[\s.:|])/;
const labReferenceText = /\b(?:valor(?:es)? de referencia|intervalos? de referencia|referencias?|normal\s*:|desejavel\s*:)/;
const labPageContinues = '[continuação de laudo]';

function labContentLines(text, keepCase = false) {
  const pages = text.split(/^página \d+\s*$/im).map(page => page.split(/\r?\n/).map(line => line.trim()).filter(Boolean)).filter(page => page.length);
  let previousHeader = false;
  const rows = [];
  for (const [index, raw] of pages.entries()) {
    const lines = raw.map(normalizeReportText);
    const printedPage = lines.findIndex(line => /^pagina:\s*\d+\s*\/\s*\d+$/.test(line));
    const technical = lines.findIndex((line, pos) => pos > printedPage && /^responsavel tecnico\s*:/.test(line));
    const knownHeader = printedPage >= 0 && technical > printedPage && technical < 35;
    let content = keepCase ? raw : lines;
    if (knownHeader) {
      const footer = lines.findIndex((line, pos) => pos > technical && /^unidade produtiva\s*:/.test(line));
      const end = footer > technical && /^dr(?:a)?\.|\bcrm\b/.test(lines[footer - 1]) ? footer - 1 : footer;
      content = content.slice(technical + 1, end < 0 ? lines.length : end);
    }
    if (index) rows.push(knownHeader && previousHeader ? labPageContinues : '[nova página]');
    for (const line of content) rows.push(line);
    previousHeader = knownHeader;
  }
  return rows;
}

function labResultBody(lines, index, body) {
  let cursor = index;
  if (!body || labReferenceHeading.test(body)) {
    let inReferences = labReferenceHeading.test(body);
    let passedContext = inReferences;
    body = '';
    let crossedPage = false;
    for (cursor = index + 1; cursor <= index + 10; cursor++) {
      const candidate = lines[cursor] ?? '';
      if (labResultHeading.test(candidate)) { body = candidate; break; }
      if (labReferenceHeading.test(candidate)) { inReferences = passedContext = true; continue; }
      if (inReferences && candidate === labPageContinues && !crossedPage) { crossedPage = true; continue; }
      if (labReadingMetadata.test(candidate) || (inReferences && labReferenceLabels.test(candidate))) {
        passedContext = true;
        continue;
      }
      if (!passedContext && /^[<>≤≥\d]/.test(candidate)) body = candidate;
      break;
    }
  }
  if (/^resultado\s+(?:anterior|previo|historico)\b/.test(body)) return {body: '', cursor};
  if (labResultHeading.test(body)) body = labDelimiter(body.replace(labResultHeading, '')) || (lines[++cursor] ?? '');
  return {body, cursor};
}

const labNumber = units => {
  const grouping = units === labCountUnits ? '[ .]' : '\\.';
  return `(?:\\d{1,3}(?:${grouping}\\d{3})+(?:,\\d+)?|\\d{1,3}(?:,\\d{3})+\\.\\d+|\\d+(?:[.,]\\d+)?)`;
};
const labQuantity = units => new RegExp(`^((?:<=|>=|[<>≤≥]|(?:inferior|superior|menor|maior)\\s+(?:a|que)\\s+)?\\s*${labNumber(units)})(?![\\d.,])`);
const labUnitExpr = units => units.map(([pattern]) => pattern).join('|');

function labUnitText(units, raw) {
  const rule = units.find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(raw));
  return typeof rule?.[1] === 'function' ? rule[1](raw) : rule?.[1];
}

function labRefRange(units) {
  const number = labNumber(units), unit = labUnitExpr(units);
  return `(?:${number}\\s*(?:a|ate|[-–—])\\s*${number}|(?:inferior|superior|menor|maior)\\s+(?:a|que)\\s*${number})${unit ? `(?:\\s*(?:${unit}))?` : ''}`;
}

function labPairValue(body, layout) {
  const pairs = [];
  let rest = body;
  for (const units of layout.order) {
    const amount = rest.match(labQuantity(units));
    const after = amount ? rest.slice(amount[0].length).trim() : '';
    const unit = after.match(new RegExp(`^(?:\\|\\s*)?(${labUnitExpr(units)})(?=$|[\\s,;.)|\\]])`));
    if (!amount || !unit) break;
    pairs.push({value: amount[1].trim(), unit: labUnitText(units, unit[1])});
    rest = labDelimiter(after.slice(unit[0].length));
  }
  const references = rest.split(labReferenceText)[0].trim();
  const ranges = layout.order.map(labRefRange);
  if (/\d/.test(references) && !new RegExp(`^(?:${ranges.join('\\s+(?:\\|\\s*)?')}|${ranges.join('|')})[.;|]*$`).test(references)) return null;
  return pairs[layout.index] ?? null;
}

function readLabMarker(def, line, lines, index) {
    let body = labDelimiter(line.slice(def.match.length).replace(/^,\s*/, ''));
    body = labDelimiter(body.replace(/^(?:\(\s*(?:soro|sangue|plasma|sangue total)\s*\)|(?:soro|sangue total|sangue|plasma)\b)/, ''));
    if (def.key === 'ldl') body = labDelimiter(body.replace(/^(?:\((?:calculado|direto|estimado)\)|(?:calculado|direto|estimado)\b)/, ''));
    const unitExpr = labUnitExpr(def.units);
    const unitPrefix = new RegExp(`^\\(\\s*(${unitExpr})\\s*\\)`);
    const headingUnit = body.match(unitPrefix);
    if (headingUnit) body = labDelimiter(body.slice(headingUnit[0].length));
    const located = labResultBody(lines, index, body);
    body = located.body;
    if (def.layout?.order) return labPairValue(body, def.layout);
    const resultUnit = body.match(unitPrefix);
    if (resultUnit) body = labDelimiter(body.slice(resultUnit[0].length));
    const amount = body.match(labQuantity(def.units));
    if (!amount || amount[1].length > maxLabValue) return null;
    const rest = body.slice(amount[0].length).trim();
    const unitMatch = unitExpr ? rest.match(new RegExp(`^(?:\\|\\s*)?(${unitExpr})(?=$|[\\s,;.)|\\]])`)) : null;
    const trailing = (unitMatch ? rest.slice(unitMatch[0].length) : rest).split(labReferenceText)[0].trim();
    const range = new RegExp(`^[|:;]?\\s*\\(?\\s*${labRefRange(def.units)}\\s*\\)?\\s*[.;|]*$`);
    // Another isolated value can be from a previous test. Only accept a labeled or complete reference range.
    if (/\d/.test(trailing) && !range.test(trailing)) return null;
    if (!unitMatch && trailing && !/^[|.;]*$/.test(trailing) && !range.test(trailing)) return null;
    if (def.layout?.unitless) return {value: amount[1].trim(), unit: ''};
    const unitRow = new RegExp(`^(?:unidade(?:\\s+de\\s+medida)?[\\s.:=|]*)?\\(?\\s*(${unitExpr})\\s*\\)?\\s*[.|;]*$`);
    const separateUnit = !unitMatch && !rest ? (lines[located.cursor + 1] ?? '').match(unitRow) : null;
    const units = [unitMatch, resultUnit, headingUnit, separateUnit].filter(Boolean).map(source => labUnitText(def.units, source[1]));
    const unit = units[0];
    if (!unit || units.some(candidate => candidate !== unit)) return null;
    return {value: amount[1].trim(), unit};
}

function extractLabResults(text, markers = visibleLabMarkers) {
  const lines = labContentLines(text);
  const found = new Map();
  const definitions = markers.map(([key, , alias, units, , layout]) => ({
    key, pattern: new RegExp(`^(?:dosagem\\s+de\\s+)?(?:${alias})(?=$|[\\s,.:=|()–—-])`), units, layout,
  }));
  for (const [index, line] of lines.entries()) {
    if (!line || line.startsWith('[')) continue;
    const labels = definitions.map(definition => ({...definition, match: line.match(definition.pattern)?.[0]})).filter(def => def.match)
      .sort((a, b) => b.match.length - a.match.length);
    for (const def of labels) {
      if (def.match.length !== labels[0].match.length) break;
      const result = readLabMarker(def, line, lines, index);
      if (!result) continue;
      if (!found.has(def.key)) found.set(def.key, result);
      else {
        const first = found.get(def.key);
        if (first && (first.value !== result.value || first.unit !== result.unit)) found.set(def.key, null);
      }
    }
  }
  return Object.fromEntries([...found].filter(([, result]) => result));
}

function labResultLine(label, result) {
  return `${label}: ${result.value}${result.unit ? ` ${result.unit}` : ''}`;
}

function examResultsOutsideFields(text, findings, hasValue) {
  const remaining = labMarkers.flatMap(([marker, label]) => {
    const result = findings[marker];
    return result && !hasValue(marker) ? [{label, key: normalizeReportText(label), marker, line: labResultLine(label, result)}] : [];
  });
  for (const {label, key, value} of extractOtherLabResults(text)) remaining.push({label, key, line: `${label}: ${value}`});
  return remaining;
}

function removeExactLabDuplicates(text, visible) {
  const duplicateLines = new Set(labMarkers.flatMap(([key, label]) => visible[key] ? [normalizeReportText(labResultLine(label, visible[key]))] : []));
  return text.split(/\r?\n/).filter(line => !duplicateLines.has(normalizeReportText(line))).join('\n').trim();
}

const existingLabLabels = labMarkers.map(([, , alias]) => new RegExp(`^(?:dosagem\\s+de\\s+)?(?:${alias})(?=$|[\\s,.:=|()–—-])`));
const extraLabUnits = [
  ['[µμu]ui\\s*/\\s*ml', 'µUI/mL'], ['[µμu]mol\\s*/\\s*l', 'µmol/L'],
  ['(?:mmol|nmol|pmol|meq)\\s*/\\s*l', raw => raw.toLowerCase().replace(/\s+/g, '').replace('meq', 'mEq').replace(/l$/, 'L')],
  ['[µμu]g\\s*/\\s*(?:ml|dl|l)', raw => `µg/${raw.split('/')[1].trim().replace(/l$/i, 'L')}`],
  ['(?:mg|ng|pg|g)\\s*/\\s*(?:ml|dl|l)', raw => raw.toLowerCase().replace(/\s+/g, '').replace(/l$/, 'L')],
  ['(?:mui|ui|u)\\s*/\\s*(?:ml|l)', raw => raw.toLowerCase().replace(/\s+/g, '').replace(/^mui/, 'mUI').replace(/^ui/, 'UI').replace(/^u(?=\/)/, 'U').replace(/l$/, 'L')],
  ...labCountUnits, ...labPercentUnits,
];
const extraLabUnitMatch = new RegExp(`^(?:\\|\\s*)?(${labUnitExpr(extraLabUnits)})(?=$|[\\s,;.)|\\]])`);
const extraLabReferenceRange = new RegExp(`^[|:;]?\\s*\\(?\\s*${labRefRange(extraLabUnits)}\\s*\\)?\\s*[.;|]*$`);
const extraLabWords = /^(?:nao reagente|reagente|negativ[oa]|positiv[oa]|nao detectad[oa]|detectad[oa]|indeterminad[oa]|ausente|presente)(?=$|[\s.;|])/;
const nonResultLabel = /^(?:paciente|nome|idade|nascimento|sexo|genero|cpf|rg|crm|crf|cnes|cnpj|responsavel|medic[oa]|dra?|data|horario|hora|periodo|pagina|numero|pedido|protocolo|atendimento|agendamento|coleta|liberacao|laudo|laboratorio|resultado|unidade|endereco|telefone|contato|clinica|convenio|validacao|hash|assinatura|realizado|liberado|adultos?|criancas?|mulher(?:es)?|homem|homens|masculino|feminino|(?:com |sem )?jejum|normal|anterior|historico|limite|interpretacao|observacao|nota|nao ha|diabetes|pre[-\s]?diabetes|gestantes?|trimestre|categoria|classificacao|risco|criterios?)(?=$|[\s,.:=|()–—-])/;

function extraLabValue(body) {
  const qualitative = body.match(extraLabWords);
  if (qualitative) {
    const tail = body.slice(qualitative[0].length).split(labReferenceText)[0].trim();
    return /^[.;|]*$/.test(tail) ? qualitative[0].replace(/^nao\b/, 'não') : null;
  }
  const amount = body.match(labQuantity(labCountUnits));
  if (!amount || amount[1].length > maxLabValue) return null;
  const rest = body.slice(amount[0].length).trim();
  const unit = rest.match(extraLabUnitMatch);
  if (!unit) return null;
  const tail = rest.slice(unit[0].length).split(labReferenceText)[0].trim();
  if (!/^[.;|]*$/.test(tail) && !extraLabReferenceRange.test(tail)) return null;
  return `${amount[1].trim()} ${labUnitText(extraLabUnits, unit[1])}`;
}

function extractOtherLabResults(text) {
  const original = labContentLines(text, true);
  const lines = original.map(normalizeReportText);
  const results = new Map();
  for (const [index, raw] of original.entries()) {
    const heading = raw.match(/^(.+?)\s+(?:valor(?:es)? de refer[eê]ncia|intervalos? de refer[eê]ncia)\b/i);
    const inline = heading ? null : raw.match(/^(.+?)\s*(?:[:=]|\.{2,}|\|+)\s*(\S.*)$/);
    const nextIsResult = !heading && !inline && labResultHeading.test(lines[index + 1] ?? '');
    if (!heading && !inline && !nextIsResult) continue;
    const label = (heading?.[1] ?? inline?.[1] ?? raw).trim();
    const key = normalizeReportText(label);
    if (!/^\p{L}[\p{L}\d ()./%+\-–]{1,95}$/u.test(label) || nonResultLabel.test(key) || labReadingMetadata.test(key)
      || labReferenceLabels.test(key) || existingLabLabels.some(pattern => pattern.test(key))) continue;
    const {body} = labResultBody(lines, index, heading ? 'valor de referencia' : inline ? normalizeReportText(inline[2]) : '');
    const value = extraLabValue(body);
    if (!value) continue;
    const past = results.get(key);
    if (!results.has(key)) results.set(key, {label, value, key});
    else if (past && past.value !== value) results.set(key, null);
  }
  return [...results.values()].filter(Boolean);
}

function labResultFields(results = {}) {
  return `<section class="stack" aria-labelledby="lab-title"><div><h3 id="lab-title">Resultados por exame</h3>
    <p class="help">Registre os valores e as unidades como aparecem no laudo. Os campos destacados vieram da leitura do PDF.</p></div>
    ${visibleLabGroups.map((group, index) => {
      const count = group.markers.filter(([key]) => results[key]?.value).length;
      return `<details class="lab-group" data-lab-group ${index === 0 ? 'open' : ''}><summary>${group.title}<span class="help" data-lab-count>${labGroupCount(count)}</span></summary>
      <table><thead><tr><th scope="col">Marcador</th><th scope="col">Resultado</th><th scope="col">Unidade</th></tr></thead>
      <tbody>${group.markers.map(([key, label, , , example]) => `<tr><th scope="row">${label}</th>
      <td><input name="lab-${key}-value" data-lab-value maxlength="${maxLabValue}" aria-label="Resultado de ${label}" value="${html(results[key]?.value)}"></td>
      <td><input name="lab-${key}-unit" maxlength="${maxLabUnit}" aria-label="Unidade de ${label}" placeholder="${example}" value="${html(results[key]?.unit)}"></td></tr>`).join('')}</tbody></table></details>`;
    }).join('')}</section>`;
}

const labGroupCount = count => count ? ` · ${count} ${count === 1 ? 'preenchido' : 'preenchidos'}` : '';
