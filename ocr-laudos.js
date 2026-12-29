'use strict';

function ocrResource(id) {
  const entry = document.getElementById(id);
  if (!entry) throw new Error('Abra a versão atualizada do painel para a leitura de imagens.');
  return bytes(entry.textContent.trim());
}

async function withLocalOcr(work, signal) {
  signal?.throwIfAborted();
  const url = URL.createObjectURL(new Blob([ocrResource('ocr-worker')], {type: 'text/javascript'}));
  let worker;
  try {
    worker = new Worker(url);
    let next = 0;
    const send = (action, payload) => new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const jobId = `pdf-${++next}`;
      const finish = (settle, value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        settle(value);
      };
      const abort = () => finish(reject, signal.reason);
      const timer = setTimeout(() => finish(reject, new Error('A leitura da imagem levou tempo demais.')), 35000);
      signal?.addEventListener('abort', abort, {once: true});
      worker.onerror = worker.onmessageerror = () => finish(reject, new Error('O leitor de imagem não pôde ser iniciado.'));
      worker.onmessage = ({data}) => {
        if (data.jobId !== jobId || data.status === 'progress') return;
        if (data.status === 'resolve') finish(resolve, data.data);
        else finish(reject, new Error('O leitor não conseguiu interpretar a imagem.'));
      };
      try { worker.postMessage({jobId, workerId: 'laudos', action, payload}); }
      catch (error) { finish(reject, error); }
    });
    await send('load', {options: {lstmOnly: true, logging: false}});
    await send('loadLanguage', {langs: [{code: 'por', data: ocrResource('ocr-por')}], options: {gzip: true, cacheMethod: 'none'}});
    await send('initialize', {langs: 'por', oem: 1, config: {}});
    await send('setParameters', {params: {tessedit_pageseg_mode: '11'}});
    return await work(image => send('recognize', {image, options: {}, output: {text: true, blocks: true}}));
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

async function recognizePdfPage(page, recognize) {
  const {result, width, height} = await recognizePdfImage(page, recognize);
  return scannedReportSuggestions(result, width, height);
}

async function recognizePdfImage(page, recognize, signal) {
  signal?.throwIfAborted();
  const original = page.getViewport({scale: 1});
  const viewport = page.getViewport({scale: Math.min(2.5, 1808 / original.width, 2560 / original.height)});
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    const rendering = page.render({canvas, viewport, background: '#ffffff'});
    const cancel = () => rendering.cancel();
    signal?.addEventListener('abort', cancel, {once: true});
    try { await rendering.promise; }
    finally { signal?.removeEventListener('abort', cancel); }
    signal?.throwIfAborted();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Não foi possível preparar a imagem da página.');
    signal?.throwIfAborted();
    return {result: await recognize(new Uint8Array(await blob.arrayBuffer())), width: canvas.width, height: canvas.height};
  } finally { canvas.width = canvas.height = 0; }
}

function scannedReportSuggestions(result, width, height) {
  const lines = (result.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
  const usable = lines.filter(line => line.confidence >= 75);
  const values = reportSuggestions([usable.map(line => line.text.trim())]);
  const normalize = line => normalizeReportText(line.text);
  const title = usable.some(line => /^relatorio de analise de composicao corporal/.test(normalize(line)));
  if (!title || height / width < 1.25) return values;

  const matches = {};
  for (const [key, label] of [['weight', 'peso'], ['fat', 'massa gorda'], ['totalMuscle', 'massa muscular'], ['muscle', 'musculo esqueletico']]) {
    const labels = usable.filter(line => normalize(line) === label && line.bbox.x0 < width * .16 && line.bbox.y0 / height > .11 && line.bbox.y0 / height < .28);
    if (labels.length !== 1) continue;
    const y = labels[0].bbox.y0;
    const numeric = lines.filter(line => line.bbox.x0 / width > .21 && line.bbox.x0 / width < .36 && Math.abs(line.bbox.y0 - y) < height * .0045)
      .map(line => ({line, number: normalize(line).match(/^(\d{1,3}[.,]\d{1,2})\s*\(\s*\d[\d.,]*\s*[-–—]\s*\d[\d.,]*\s*\)$/)})).filter(entry => entry.number);
    if (numeric.length !== 1) continue;
    const {line, number} = numeric[0];
    matches[key] = {value: Number(number[1].replace(',', '.')), confidence: line.words[0]?.confidence ?? line.confidence};
  }
  if (Object.keys(matches).length < 3) return values;

  const percentLabels = usable.filter(line => normalize(line) === 'taxa de gordura corporal' && line.bbox.x0 > width * .6);
  if (percentLabels.length === 1) {
    const {x0, y0} = percentLabels[0].bbox;
    const numbers = usable.filter(line => line.bbox.x0 >= x0 - width * .02 && line.bbox.x0 < x0 + width * .12
      && line.bbox.y0 - y0 > height * .007 && line.bbox.y0 - y0 < height * .025 && /^\d{1,2}[.,]\d{1,2}$/.test(normalize(line)));
    if (numbers.length === 1) values.fatPct ??= Number(normalize(numbers[0]).replace(',', '.'));
  }
  const proportionMatches = matches.weight?.confidence >= 75 && matches.weight.value > 0 && matches.fat && values.fatPct != null
    && Math.abs(matches.fat.value / matches.weight.value * 100 - values.fatPct) <= .35;
  for (const [key, {value, confidence}] of Object.entries(matches)) {
    if (value >= fields[key][2] && value <= fields[key][3] && (confidence >= 75 || (key === 'fat' && proportionMatches))) values[key] ??= value;
  }
  return values;
}
