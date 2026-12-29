import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';

const central = process.argv.includes('--supabase');
const outputFlag = process.argv.indexOf('--output');
const output = outputFlag < 0 ? new URL(central ? 'Bioimpedancia-Central.html' : '../Bioimpedancia-Mayara.html', import.meta.url) : process.argv[outputFlag + 1];
if (!output) throw new Error('Informe o caminho de saída depois de --output.');

let config;
if (central) {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url ?? '') || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key ?? '')) {
    throw new Error('Defina SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY com a URL do projeto e a chave publicável.');
  }
  config = {url, key};
}

const read = (name, encoding = 'utf8') => readFile(new URL(name, import.meta.url), encoding);
const [html, css, data, ocr, reports, visits, registration, labResults, exams, centralClient, ui, logo, pdfEngine, pdfWorker, pdfLicense, ocrCore, ocrWorker, ocrLang, ocrLicense, ocrCoreLicense, ocrWorkerNotices] = await Promise.all([
  read('index.html'), read('painel.css'), read('dados.js'), read('ocr-laudos.js'), read('laudos.js'), read('consultas.js'), read('cadastro.js'), read('exames-resultados.js'), read('exames.js'), read('central.js'), read('painel.js'),
  read('marca.jpg', null), read('vendor/pdf.min.mjs', null), read('vendor/pdf.worker.min.mjs', null), read('vendor/LICENSE'),
  read('vendor/ocr/tesseract-core-lstm.wasm.js'), read('vendor/ocr/worker.min.js'), read('vendor/ocr/por.traineddata.gz', null),
  read('vendor/ocr/LICENSE.md'), read('vendor/ocr/LICENSE'), read('vendor/ocr/worker.min.js.LICENSE.txt'),
]);
const inline = text => `\n${text.replace(/\r\n/g, '\n')}\n`;
const style = inline(css);
const script = inline([data, ocr, reports, visits, registration, labResults, exams, centralClient, ui].join('\n')).replace('src="marca.jpg"', `src="data:image/jpeg;base64,${logo.toString('base64')}"`);
new Script(script);

const hash = text => createHash('sha256').update(text).digest('base64');
const policy = `default-src 'none'; script-src 'sha256-${hash(script)}' blob: 'wasm-unsafe-eval'; worker-src blob:; style-src 'sha256-${hash(style)}'; img-src data:; base-uri 'none'; form-action 'none'; connect-src data:${config ? ` ${config.url}` : ''}; object-src 'none'`;
const resources = [
  `<script type="application/octet-stream" id="pdf-engine">${pdfEngine.toString('base64')}</script>`,
  `<script type="application/octet-stream" id="pdf-worker">${pdfWorker.toString('base64')}</script>`,
  `<script type="text/plain" id="pdf-license">${pdfLicense}</script>`,
  `<script type="application/octet-stream" id="ocr-worker">${Buffer.from(`${ocrCore}\n${ocrWorker}`).toString('base64')}</script>`,
  `<script type="application/octet-stream" id="ocr-por">${ocrLang.toString('base64')}</script>`,
  `<script type="text/plain" id="ocr-license">${[ocrLicense, ocrCoreLicense, ocrWorkerNotices].join('\n')}</script>`,
].join('\n');
const standalone = html.replace(/content="default-src [^"]+"/, `content="${policy}"`)
  .replace(/  <link rel="stylesheet"[^\n]+\n(?:  <script[^\n]+\n)+/, () => `  <style>${style}</style>\n`)
  .replace('</body>', () => `${resources}\n  <script>${script}</script>\n</body>`);
if (/<script src=|<link rel="stylesheet"/.test(standalone)) throw new Error('O painel ainda depende de arquivos externos.');
const settings = config ? `<script type="application/json" id="bio-central-config">${JSON.stringify(config)}</script>\n` : '';
await writeFile(output, standalone.replace('</head>', `${settings}</head>`), 'utf8');
