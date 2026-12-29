'use strict';

let readerPromise;

async function pdfReader() {
  if (!readerPromise) {
    readerPromise = (async () => {
      const moduleUrl = id => {
        const resource = document.getElementById(id);
        return resource ? URL.createObjectURL(new Blob([bytes(resource.textContent.trim())], {type: 'text/javascript'})) : null;
      };
      const readerUrl = moduleUrl('pdf-engine') ?? './vendor/pdf.min.mjs';
      const reader = await import(readerUrl);
      reader.GlobalWorkerOptions.workerSrc = moduleUrl('pdf-worker') ?? new URL('./vendor/pdf.worker.min.mjs', document.baseURI).href;
      return reader;
    })().catch(error => { readerPromise = null; throw error; });
  }
  return readerPromise;
}

async function readPdf(file) {
  if (!file.size || file.size > maxPdfBytes) throw new Error('Selecione um PDF de até 5 MB.');
  const data = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') throw new Error('Selecione um arquivo PDF válido.');
  return data;
}

async function attachPdf(file) {
  return {name: `${file.name.replace(/\.pdf$/i, '').slice(0, 175)}.pdf`, data: span(await readPdf(file))};
}

function reportBytes(report) {
  return Object.hasOwn(report, 'data') ? bytes(report.data) : fetchCentralReport(session.central, report.path);
}

async function downloadPdf(report) {
  const active = session;
  const data = await reportBytes(report);
  if (active !== session) return;
  const url = URL.createObjectURL(new Blob([data], {type: 'application/pdf'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = report.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function openPdfTask(data) {
  const reader = await pdfReader();
  return reader.getDocument({data, useWasm: false, useWorkerFetch: false, isEvalSupported: false, disableFontFace: true, stopAtErrors: true});
}

function pdfTextLines(items) {
  const lines = [];
  const byY = items.filter(item => item.str?.trim() && item.transform).sort((a, b) => b.transform[5] - a.transform[5]);
  for (const item of byY) {
    const y = item.transform[5];
    let line = lines.at(-1);
    if (!line || Math.abs(line.y - y) > 2) { line = {y, items: []}; lines.push(line); }
    line.items.push(item);
  }
  return lines.map(line => line.items.sort((a, b) => a.transform[4] - b.transform[4]).map(item => item.str).join(' '));
}

async function extractPdfSuggestions(data, onImage) {
  const task = await openPdfTask(data);
  const expiry = setTimeout(() => { task.destroy().catch(() => {}); }, 15000);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 20) throw new Error('O laudo tem mais de 20 páginas. O anexo pode ser salvo e as medidas, digitadas manualmente.');
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      pages.push(pdfTextLines((await page.getTextContent()).items));
    }
    const suggestions = reportSuggestions(pages);
    if (core.some(key => suggestions[key] != null) || suggestions.totalMuscle != null) return suggestions;
    onImage();
    clearTimeout(expiry);
    const scanned = await withLocalOcr(async recognize => {
      const byKey = new Map();
      for (let number = 1; number <= Math.min(pdf.numPages, 3); number++) {
        const values = await recognizePdfPage(await pdf.getPage(number), recognize);
        for (const [key, value] of Object.entries(values)) {
          if (!byKey.has(key)) byKey.set(key, new Set());
          byKey.get(key).add(value);
        }
      }
      return Object.fromEntries([...byKey].filter(([, values]) => values.size === 1).map(([key, values]) => [key, [...values][0]]));
    });
    return {...scanned, ...suggestions};
  } finally {
    clearTimeout(expiry);
    await task.destroy();
  }
}

const reportMeasures = [
  ['fatPct', 'percentual de gordura(?: corporal)?|taxa de gordura(?: corporal)?|gordura corporal', '%'],
  ['fat', 'massa (?:de )?gorda|massa de gordura(?: corporal)?|gordura corporal', 'kg'],
  ['muscle', 'massa muscular esqueletica|musculo esqueletico', 'kg'],
  ['totalMuscle', 'massa muscular(?: total)?', 'kg'],
  ['weight', 'peso(?: corporal| total)?', 'kg'],
  ['height', 'altura|estatura', 'cm|m'],
];
const normalizeReportText = line => line.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function reportSuggestions(pages) {
  const candidates = new Map();
  const offer = (key, value) => {
    if (!candidates.has(key)) candidates.set(key, new Set());
    candidates.get(key).add(value);
  };
  for (const raw of pages) {
    const lines = raw.map(normalizeReportText);
    const kgTable = lines.some(line => /(?:medicao|medida)\s*\(\s*kg\s*\)/.test(line));
    for (const line of lines) {
      const examDate = line.match(/(?:data d[ao] (?:exame|avaliacao|teste)|(?:tempo|hora) de teste)\s*[:–-]?\s*(\d{2}[/.-]\d{2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:[0-5]\d)(?::[0-5]\d)?)?/);
      if (examDate) {
        const date = /^\d{4}-/.test(examDate[1]) ? examDate[1] : examDate[1].split(/[/.-]/).reverse().join('-');
        if (validCalendarDate(date) && date >= '1900-01-01' && date <= '2100-12-31') {
          offer('date', date);
          if (examDate[2] && Number(examDate[2].slice(0, 2)) < 24) offer('time', examDate[2]);
        }
      }
      for (const [key, names, units] of reportMeasures) {
        const match = line.match(new RegExp(`^(?:${names})\\s*(?:\\(\\s*(${units})\\s*\\))?\\s*[:=]?\\s*(\\d{1,4}(?:[.,]\\d{1,2})?)(?![\\d.,])\\s*(${units})?(.*)$`));
        if (!match) continue;
        const [, labelUnit, amount, valueUnit, tail] = match;
        const unit = valueUnit || labelUnit;
        if (valueUnit && labelUnit && valueUnit !== labelUnit) continue;
        const range = /^\s*\(\s*\d+(?:[.,]\d+)?\s*[-–—]\s*\d+(?:[.,]\d+)?\s*\)/.test(tail);
        if (tail && !range && !/^\s*(?:padrao|normal|baixo|alto)\s*$/.test(tail)) continue;
        if (!unit && !(units === 'kg' && key !== 'fat' && kgTable && range) && !(key === 'fat' && kgTable && range && /^massa\b/.test(line))) continue;
        const value = Number(amount.replace(',', '.')) * (key === 'height' && unit === 'm' ? 100 : 1);
        if (value >= fields[key][2] && value <= fields[key][3]) offer(key, Math.round(value * 100) / 100);
      }
      const inlineHeight = line.match(/\b(?:altura|estatura)\s*[:=]\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(cm|m)\b/);
      if (inlineHeight) {
        const value = Number(inlineHeight[1].replace(',', '.')) * (inlineHeight[2] === 'm' ? 100 : 1);
        if (value > 0 && value <= 300) offer('height', Math.round(value * 100) / 100);
      }
    }
  }
  const suggestions = {};
  for (const [key, values] of candidates) {
    if (values.size === 1 && (key !== 'time' || candidates.get('date')?.size === 1)) [suggestions[key]] = values;
  }
  return suggestions;
}
