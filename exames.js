'use strict';

const maxExamPages = 50;

function ocrExamLines(result) {
  const words = (result.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)))
    .filter(word => word.text?.trim() && word.bbox)
    .map(word => ({...word, center: (word.bbox.y0 + word.bbox.y1) / 2, height: word.bbox.y1 - word.bbox.y0}))
    .sort((a, b) => a.center - b.center);
  const rows = [];
  for (const word of words) {
    let row = rows.at(-1);
    if (!row || Math.abs(word.center - row.center) > Math.max(3, Math.min(word.height, row.height) * .35)) {
      row = {center: word.center, height: word.height, words: []};
      rows.push(row);
    }
    row.words.push(word);
  }
  return rows.map(row => row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((word, i, rowWords) => {
    const gap = i ? word.bbox.x0 - rowWords[i - 1].bbox.x1 : 0;
    const spacing = i ? (gap > word.height * 2.5 ? '   |   ' : ' ') : '';
    const minimum = /\d/.test(word.text) ? 80 : 60;
    return spacing + (word.confidence < minimum ? `[conferir: ${word.text.trim()}]` : word.text.trim());
  }).join(''));
}

async function transcribeExamPdf(data, {forceImage = false, signal, onProgress} = {}) {
  signal?.throwIfAborted();
  const task = await openPdfTask(data);
  const cancel = () => { task.destroy().catch(() => {}); };
  signal?.addEventListener('abort', cancel, {once: true});
  try {
    signal?.throwIfAborted();
    const pdf = await task.promise;
    if (pdf.numPages > maxExamPages) throw new Error(`Este PDF tem mais de ${maxExamPages} páginas. Você pode anexá-lo ou dividir o arquivo para ler os resultados.`);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      signal?.throwIfAborted();
      onProgress?.(`Lendo página ${number} de ${pdf.numPages}…`);
      const page = await pdf.getPage(number);
      const lines = forceImage ? [] : pdfTextLines((await page.getTextContent()).items);
      pages.push({number, lines, needsImage: forceImage || lines.length < 3 || !/\d/.test(lines.join(' '))});
    }
    const images = pages.filter(page => page.needsImage);
    let failedPages = 0;
    if (images.length) {
      try {
        await withLocalOcr(async recognize => {
          for (const entry of images) {
            signal?.throwIfAborted();
            onProgress?.(`Lendo a imagem da página ${entry.number} de ${pdf.numPages}…`);
            const {result} = await recognizePdfImage(await pdf.getPage(entry.number), recognize, signal);
            const imageLines = ocrExamLines(result);
            if (imageLines.length) entry.lines = imageLines;
            else entry.imageFailed = true;
            entry.imageRead = true;
          }
        }, signal);
      } catch (error) {
        signal?.throwIfAborted();
        if (forceImage && !images.some(entry => entry.imageRead)) throw error;
      }
      failedPages = images.filter(entry => !entry.imageRead || entry.imageFailed).length;
    }
    if (!pages.some(page => page.lines.length)) return {text: '', failedPages};
    const text = pages.map(entry => `Página ${entry.number}\n${entry.lines.join('\n') || '[Sem texto legível nesta página.]'}`).join('\n\n');
    if (text.length > maxExamTranscript) throw new Error('O texto é extenso demais para leitura automática. Você pode anexar o original ou dividir o PDF.');
    return {text, failedPages};
  } finally {
    signal?.removeEventListener('abort', cancel);
    await task.destroy();
  }
}

function examComparisons(exams, from = '', to = '') {
  const selected = exams.filter(exam => exam.date && (!from || exam.date >= from) && (!to || exam.date <= to));
  const dates = [...new Set(selected.map(exam => exam.date))].sort();
  const values = new Map();
  const extras = new Map();
  const markersByLabel = new Map(visibleLabMarkers.map(([key, label]) => [normalizeReportText(label), key]));
  const add = (key, exam, value) => {
    if (!values.has(key)) values.set(key, new Map());
    const series = values.get(key);
    if (!series.has(exam.date)) series.set(exam.date, []);
    const day = series.get(exam.date);
    if (!day.some(entry => entry.id === exam.id && entry.value === value)) day.push({id: exam.id, title: exam.title, value});
  };
  for (const exam of selected) {
    for (const [key] of visibleLabMarkers) {
      const result = exam.results?.[key];
      if (result?.value) add(key, exam, `${result.value}${result.unit ? ` ${result.unit}` : ''}`);
    }
    for (const line of (exam.otherResults ?? '').split(/\r?\n/)) {
      const match = line.trim().match(/^([^:]{2,96}):\s*(\S.*)$/);
      if (!match) continue;
      const [, label, value] = match;
      const normalized = normalizeReportText(label);
      const key = markersByLabel.get(normalized);
      if (key) {
        if (!exam.results?.[key]?.value) add(key, exam, value);
      } else {
        const extra = `extra:${normalized}`;
        if (!extras.has(extra)) extras.set(extra, label);
        add(extra, exam, value);
      }
    }
  }
  const groups = visibleLabGroups.map(group => ({title: group.title,
    markers: group.markers.filter(([key]) => values.has(key)).map(([key, label]) => [key, label]),
  }));
  groups.push({title: 'Outros resultados', markers: [...extras.entries()]});
  return {dates, values, groups: groups.filter(group => group.markers.length)};
}

function examComparisonTable(exams, from, to) {
  if (from && to && from > to) return '<p class="help" role="status">A data inicial deve ser anterior ou igual à data final.</p>';
  const {dates, values, groups} = examComparisons(exams, from, to);
  if (!dates.length) return '<p class="help" role="status">Nenhum exame datado nesse período.</p>';
  if (!groups.length) return '<p class="help" role="status">Nenhum resultado registrado nesse período.</p>';
  return `<p class="help" role="status">${dates.length} ${dates.length === 1 ? 'data de coleta' : 'datas de coleta'}. As unidades do laudo são preservadas.</p>
    <div class="table-wrap exam-comparison-scroll" tabindex="0" role="region" aria-label="Resultados por data de coleta"><table class="exam-comparison-table"><thead><tr>
    <th scope="col" class="exam-marker">Marcador</th>${dates.map(date => `<th scope="col"><time datetime="${date}">${dateText(date)}</time></th>`).join('')}</tr></thead>
    ${groups.map(group => `<tbody><tr class="exam-comparison-group"><th scope="rowgroup" colspan="${dates.length + 1}">${group.title}</th></tr>
      ${group.markers.map(([key, label]) => `<tr><th scope="row" class="exam-marker">${html(label)}</th>${dates.map(date => {
        const matches = values.get(key)?.get(date) ?? [];
        return `<td>${matches.length ? matches.map(result => `<span class="exam-comparison-value">${html(result.value)}${matches.length > 1 ? `<small class="help">${html(result.title)}</small>` : ''}</span>`).join('') : '<span aria-label="Sem resultado">—</span>'}</td>`;
      }).join('')}</tr>`).join('')}</tbody>`).join('')}</table></div>`;
}

function examComparisonPanel(exams) {
  const dates = [...new Set(exams.map(exam => exam.date).filter(Boolean))].sort();
  const undated = exams.filter(exam => !exam.date).length;
  const options = dates.map(date => `<option value="${date}">${dateText(date)}</option>`).join('');
  return `<section class="card stack exam-comparison" aria-labelledby="exam-comparison-title"><h2 id="exam-comparison-title">Comparar por data de coleta</h2>
    ${undated ? `<p class="help">${undated === 1 ? '1 exame está sem data de coleta e fica fora' : `${undated} exames estão sem data de coleta e ficam fora`} da comparação. Abra o registro para adicionar a data.</p>` : ''}
    ${dates.length ? `<div class="actions exam-comparison-controls"><label class="field">De<select data-exam-from><option value="">Primeira coleta</option>${options}</select></label>
      <label class="field">Até<select data-exam-to><option value="">Última coleta</option>${options}</select></label></div>
      <div data-exam-compare-grid>${examComparisonTable(exams)}</div>` : '<p class="muted">Adicione a data de coleta aos exames para comparar os resultados lado a lado.</p>'}</section>`;
}

function mountExamComparison(view, item) {
  const grid = view.querySelector('[data-exam-compare-grid]');
  if (!grid) return;
  const from = view.querySelector('[data-exam-from]');
  const to = view.querySelector('[data-exam-to]');
  const change = () => { grid.innerHTML = examComparisonTable(item.exams ?? [], from.value, to.value); };
  from.addEventListener('change', change);
  to.addEventListener('change', change);
}

function examCollectionDates(text) {
  const dates = new Set();
  const prefix = /(?:^|[|;])\s*(?:data d[ae] coleta|coletad[oa] em|coleta)\s*[:=–-]?\s*\(?\s*(\d{2}[/. -]\d{2}[/. -]\d{4}|\d{4}-\d{2}-\d{2})(?=$|[\s)|;])/;
  for (const line of text.split(/\r?\n/)) {
    const raw = normalizeReportText(line).match(prefix)?.[1];
    if (!raw) continue;
    const date = /^\d{4}-/.test(raw) ? raw : raw.split(/[/. -]/).reverse().join('-');
    if (validCalendarDate(date)) dates.add(date);
  }
  return [...dates].sort();
}

function examsPanel(item) {
  const exams = [...(item.exams ?? [])].reverse().sort((a, b) => b.date.localeCompare(a.date));
  return `<section class="card stack" aria-labelledby="exams-title">
    <div class="split"><h2 id="exams-title">Exames</h2><div class="actions">${exams.length ? '<a class="button exam-link" href="#exam-comparison-title">Comparar por data</a>' : ''}${button('Anexar exame', 'exam-new', true)}</div></div>
    ${exams.length ? `<ul class="exam-list">${exams.map(exam => {
      const count = visibleLabCount(exam.results);
      const detail = count ? `${count} ${count === 1 ? 'resultado preenchido' : 'resultados preenchidos'}` : exam.otherResults ? 'Outros resultados salvos' : 'PDF anexado';
      return `<li class="split"><div>
      <h3>${html(exam.title)}</h3><p class="help">${exam.date ? `<time class="exam-date" datetime="${exam.date}">${dateText(exam.date)}</time>` : '<span class="exam-date exam-undated">Sem data de coleta</span>'} · ${detail}</p></div>
      <div class="row-actions"><button type="button" class="link-button" data-action="exam-open" data-id="${exam.id}" aria-label="Abrir exame ${html(exam.title)}">Abrir</button>
      <button type="button" class="link-button" data-action="exam-download" data-id="${exam.id}" aria-label="Baixar PDF de ${html(exam.title)}">Baixar PDF</button></div></li>`;
    }).join('')}</ul>` :
      '<p class="muted">Anexe um PDF para guardar o original e preencher os resultados do exame.</p>'}
  </section>${exams.length ? examComparisonPanel(exams) : ''}`;
}

function editExam(existing) {
  const item = patient();
  const id = existing?.id ?? crypto.randomUUID();
  openEditor(existing ? 'Exame anexado' : 'Anexar exame', `<div class="form-grid"><label class="field">Nome do exame<input name="examTitle" required maxlength="${maxExamTitle}" value="${html(existing?.title)}"></label>
    <label class="field">Data da coleta<input name="examDate" type="date" value="${html(existing?.date)}"><span class="help">Esta data organiza os resultados na comparação.</span></label></div>
    <section class="report-input stack" aria-label="Arquivo original">${existing ? `<div class="split"><p class="help">${html(existing.report.name)}</p>
      <button type="button" class="button" data-action="exam-download" data-id="${existing.id}">Baixar PDF original</button></div>` :
      `<label class="field">Arquivo PDF<input name="examFile" type="file" accept="application/pdf,.pdf" required><span class="help">Até 5 MB e ${maxExamPages} páginas por arquivo.</span></label>`}
    <div class="actions"><button type="button" class="button" data-exam-read>Preencher a partir do PDF</button>
    <label class="exam-check"><input type="checkbox" name="examForceImage"> Ler todas as páginas como imagem</label></div>
    <p class="help" data-exam-status role="status"></p></section>
    ${labResultFields(existing?.results)}
    <label class="field">Outros resultados<textarea class="exam-text" name="examOther" maxlength="${maxOtherExamResults}">${html(existing?.otherResults)}</textarea>
      <span class="help">Aqui entram os resultados do PDF que ficaram fora dos campos preenchidos acima. Confira o nome, o resultado e a unidade no PDF original.</span></label>
    <label class="exam-check"><input type="checkbox" name="examReviewed" ${existing?.otherResults || visibleLabCount(existing?.results) ? 'checked' : ''}> Conferi os resultados no PDF original</label>`, 'Salvar exame', async form => {
    const title = String(form.get('examTitle') ?? '').trim();
    const date = String(form.get('examDate') ?? '');
    const preserved = Object.entries(existing?.results ?? {}).filter(([key]) => !visibleLabKeys.has(key));
    const visible = visibleLabMarkers.map(([key]) => [key, {
      value: String(form.get(`lab-${key}-value`) ?? '').trim(), unit: String(form.get(`lab-${key}-unit`) ?? '').trim(),
    }]).filter(([, result]) => result.value);
    const results = Object.fromEntries([...preserved, ...visible]);
    const otherResults = removeExactLabDuplicates(String(form.get('examOther') ?? ''), Object.fromEntries(visible));
    if (!title || title.length > maxExamTitle) throw new Error('Informe um nome para o exame.');
    if (date && !validCalendarDate(date)) throw new Error('Informe uma data de exame válida.');
    if (otherResults.length > maxOtherExamResults) throw new Error('O campo Outros resultados atingiu o limite de tamanho.');
    if (!validExamResults(results)) throw new Error('Confira os campos de valor e unidade.');
    if ((otherResults || visible.length) && form.get('examReviewed') !== 'on') throw new Error('Confira os resultados com o PDF e marque a confirmação antes de salvar.');
    const file = form.get('examFile');
    if (!existing && !file?.name) throw new Error('Escolha o PDF original do exame.');
    const report = existing?.report ?? await attachPdf(file);
    const exam = {id, title, date, transcript: existing?.transcript ?? '', report, results, otherResults};
    await save(data => {
      const target = data.patients.find(entry => entry.id === item.id);
      target.exams = [...(target.exams ?? []).filter(entry => entry.id !== exam.id), exam];
    });
    completeEditor('Exame salvo.');
    document.getElementById('section-exams')?.focus();
  });
  prepareExamReader(editor.querySelector('form'), existing);
}

function prepareExamReader(form, existing) {
  const fileInput = form.elements.namedItem('examFile');
  const other = form.elements.namedItem('examOther');
  const reviewed = form.elements.namedItem('examReviewed');
  const read = form.querySelector('[data-exam-read]');
  const status = form.querySelector('[data-exam-status]');
  const date = form.elements.namedItem('examDate');
  let reading, generatedTitle = '', suggestedDate = '';
  const generatedOther = new Map();
  const generatedLabs = new Map();
  const hasValue = key => Boolean(form.elements.namedItem(`lab-${key}-value`)?.value.trim());
  const refreshCounts = () => {
    for (const group of form.querySelectorAll('[data-lab-group]')) {
      const count = [...group.querySelectorAll('[data-lab-value]')].filter(input => input.value.trim()).length;
      group.querySelector('[data-lab-count]').textContent = labGroupCount(count);
    }
  };
  const removeHighlight = (key, clear = false) => {
    for (const input of generatedLabs.get(key) ?? []) {
      input.classList.remove('from-report');
      if (clear) input.value = '';
    }
    generatedLabs.delete(key);
  };
  const fillResults = findings => {
    const filled = [];
    for (const [key, label] of visibleLabMarkers) {
      const result = findings[key];
      if (!result) continue;
      const value = form.elements.namedItem(`lab-${key}-value`);
      const unit = form.elements.namedItem(`lab-${key}-unit`);
      if (!value || !unit || value.value.trim() || unit.value.trim()) continue;
      value.value = result.value;
      unit.value = result.unit;
      value.classList.add('from-report');
      unit.classList.add('from-report');
      generatedLabs.set(key, [value, unit]);
      filled.push(label);
    }
    if (filled.length) { reviewed.checked = false; refreshCounts(); }
    return {filled: filled.length, matched: visibleLabCount(findings)};
  };
  const removeGeneratedOther = shouldRemove => {
    const remove = new Set();
    for (const [line, key] of generatedOther) {
      if (shouldRemove(key)) { remove.add(line); generatedOther.delete(line); }
    }
    if (remove.size) other.value = other.value.split(/\r?\n/).filter(line => !remove.has(line)).join('\n');
  };
  const fillOther = (text, findings) => {
    removeGeneratedOther(key => key && hasValue(key));
    let count = 0, matched = 0;
    const lines = other.value.trim().split(/\r?\n/).filter(line => line.trim());
    const labels = new Set(lines.map(line => normalizeReportText(line.split(':')[0])));
    for (const {key, marker, line} of examResultsOutsideFields(text, findings, hasValue)) {
      matched++;
      if (labels.has(key) || [...labels].some(existingLabel => existingLabel.startsWith(`${key} `))) continue;
      if ([...lines, line].join('\n').length > maxOtherExamResults) break;
      lines.push(line);
      labels.add(key);
      generatedOther.set(line, marker);
      count++;
    }
    if (count) { other.value = lines.join('\n'); reviewed.checked = false; }
    return {count, matched};
  };
  const onClose = () => {
    if (!editor.open || !form.isConnected) { reading?.abort(); editor.removeEventListener('close', onClose); }
  };
  editor.addEventListener('close', onClose);
  date?.addEventListener('input', () => { suggestedDate = ''; });
  other.addEventListener('input', () => {
    reviewed.checked = false;
    const currentLines = new Set(other.value.split(/\r?\n/));
    for (const line of generatedOther.keys()) if (!currentLines.has(line)) generatedOther.delete(line);
  });
  form.addEventListener('input', event => {
    const key = event.target.name?.match(/^lab-([a-z0-9]+)-(?:value|unit)$/)?.[1];
    if (!key) return;
    removeHighlight(key);
    if (hasValue(key)) removeGeneratedOther(marker => marker === key);
    reviewed.checked = false;
    refreshCounts();
  });
  const readExam = async () => {
    const file = fileInput?.files[0];
    if (!file && !existing) { status.textContent = 'Selecione o arquivo PDF primeiro.'; return; }
    const controller = new AbortController();
    reading = controller;
    const isCurrent = () => !controller.signal.aborted && form.isConnected && editor.open;
    read.disabled = true;
    status.textContent = 'Abrindo o PDF neste computador…';
    try {
      const result = await transcribeExamPdf(file ? await readPdf(file) : await reportBytes(existing.report), {
        forceImage: form.elements.namedItem('examForceImage').checked, signal: controller.signal,
        onProgress: text => { if (isCurrent()) status.textContent = text; },
      });
      if (!isCurrent() || busy) return;
      if (!result.text) { status.textContent = 'Não foi possível ler este exame. Você pode salvar o PDF e digitar os resultados.'; return; }
      const findings = extractLabResults(result.text, labMarkers);
      const fixed = fillResults(findings);
      const extra = fillOther(result.text, findings);
      const parts = [];
      const dates = examCollectionDates(result.text);
      if (date && !date.value && dates.length === 1) {
        suggestedDate = date.value = dates[0];
        reviewed.checked = false;
        parts.push(`Data da coleta sugerida: ${dateText(suggestedDate)}.`);
      } else if (dates.length > 1) parts.push('O PDF contém mais de uma data de coleta. Confira a data antes de salvar.');
      if (result.failedPages) parts.push(`Leitura parcial. ${result.failedPages} página(s) precisam de revisão.`);
      if (fixed.filled) parts.push(fixed.filled === 1 ? '1 campo próprio preenchido.' : `${fixed.filled} campos próprios preenchidos.`);
      if (extra.count) parts.push(extra.count === 1 ? '1 item adicionado em Outros resultados.' : `${extra.count} itens adicionados em Outros resultados.`);
      if (!fixed.filled && !extra.count) parts.push(fixed.matched || extra.matched
        ? 'Os resultados existentes foram preservados.' : 'Nenhum resultado pôde ser preenchido. Confira o PDF ou informe os valores manualmente.');
      status.textContent = parts.join(' ');
    } catch (error) {
      if (isCurrent()) status.textContent = error.name === 'PasswordException' ? 'Este PDF está protegido por senha. Você pode anexá-lo e digitar os resultados.' :
        (error.message?.startsWith('Selecione') || error.message?.startsWith('Este PDF') || error.message?.startsWith('O texto')) ? error.message :
          'Não foi possível concluir a leitura. Você pode salvar o PDF e preencher os resultados manualmente.';
    } finally {
      if (reading === controller) { reading = null; read.disabled = false; }
    }
  };
  read.addEventListener('click', readExam);
  fileInput?.addEventListener('change', () => {
    reading?.abort();
    for (const key of generatedLabs.keys()) removeHighlight(key, true);
    refreshCounts();
    removeGeneratedOther(() => true);
    if (suggestedDate && date?.value === suggestedDate) date.value = '';
    suggestedDate = '';
    reviewed.checked = false;
    const file = fileInput.files[0];
    if (!file) { status.textContent = ''; return; }
    const title = form.elements.namedItem('examTitle');
    if (!title.value || title.value === generatedTitle) {
      generatedTitle = file.name.replace(/\.pdf$/i, '').slice(0, maxExamTitle);
      title.value = generatedTitle;
    }
    return readExam();
  });
}
