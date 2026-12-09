// Synthetic-only regression for DICOM Encapsulated PDF in the real /viewer
// (DICOMweb, BulkDataURI and /rendered paths) and local upload routes.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { data } = require('dcmjs');

function makePdf(text) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 36 Tf 72 700 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // DICOM pads OB values to even length; keep the fixture even so sizes compare exactly.
  if (pdf.length % 2) pdf += '\n';
  return Buffer.from(pdf, 'latin1');
}

const pdf = makePdf('SYNTHETIC PDF ONLY');
const studyUID = '2.25.33000001';
const seriesUID = '2.25.33000002';
const sopUID = '2.25.33000003';
const common = {
  SOPClassUID: '1.2.840.10008.5.1.4.1.1.104.1', SOPInstanceUID: sopUID,
  StudyInstanceUID: studyUID, SeriesInstanceUID: seriesUID,
  PatientName: 'SYNTHETIC^PDF', PatientID: 'SYNTHETIC-ONLY',
  StudyDate: '20260101', StudyTime: '120000', StudyID: 'SYNTHETIC',
  StudyDescription: 'Synthetic PDF regression', AccessionNumber: 'SYNTHETIC',
  SeriesDescription: 'Synthetic PDF report', Modality: 'DOC', ModalitiesInStudy: ['DOC'],
  NumberOfStudyRelatedSeries: 1, NumberOfStudyRelatedInstances: 1,
  NumberOfSeriesRelatedInstances: 1, SeriesNumber: 1, InstanceNumber: 1,
  MIMETypeOfEncapsulatedDocument: 'application/pdf', DocumentTitle: 'Synthetic',
};

async function inspectPdfViewport(page, label, target = page) {
  // pdf.js draws the PDF into canvases inside the viewport, so it does not
  // depend on the browser's PDF plugin (blocked in sandboxed iframes).
  await target.locator('[data-viewport-id] canvas[data-cy="pdf-page"]').first()
    .waitFor({ state: 'attached', timeout: 60000 });
  await target.waitForFunction(() => {
    const canvas = document.querySelector('[data-viewport-id] canvas[data-cy="pdf-page"]');
    if (!canvas || !canvas.width) return false;
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) return true;
    return false;
  }, null, { timeout: 30000 });
  const result = await target.evaluate(async () => {
    const link = document.querySelector('[data-viewport-id] a[download]');
    const response = await fetch(link.href);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const canvas = document.querySelector('[data-viewport-id] canvas[data-cy="pdf-page"]');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) dark++;
    const rect = canvas.getBoundingClientRect();
    return {
      url: link.href.startsWith('blob:') ? 'blob:' : link.href.replace(location.origin, ''),
      type: response.headers.get('content-type'), size: bytes.length,
      header: String.fromCharCode(...bytes.slice(0, 8)),
      hasText: new TextDecoder('latin1').decode(bytes).includes('SYNTHETIC PDF ONLY'),
      pages: document.querySelectorAll('[data-viewport-id] canvas[data-cy="pdf-page"]').length,
      indicator: document.querySelector('[data-cy="pdf-page-indicator"]')?.textContent,
      darkPixels: dark, width: Math.round(rect.width), height: Math.round(rect.height),
      fallback: !!document.querySelector('[data-cy="pdf-fallback"]'),
    };
  });
  console.log(`${label}:`, result);
  assert.equal(result.size, pdf.length, `${label}: PDF size must match the fixture`);
  assert(result.header.startsWith('%PDF-1.4') && result.hasText, `${label}: link must hold the PDF`);
  assert.equal(result.pages, 1, `${label}: one page must be drawn`);
  assert.equal(result.indicator, 'Página 1 de 1');
  assert(result.darkPixels > 500, `${label}: the page text must be drawn`);
  assert(result.width > 300 && result.height > 300, `${label}: PDF page must fill the viewport`);
  assert(!result.fallback, `${label}: browser-plugin fallback must not be used`);
  await page.screenshot({ path: `/tmp/pdf-${label.replace(/\W+/g, '-')}.png` });
  return result;
}

async function dicomweb(browser, base, mode) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.addInitScript(() =>
    window.localStorage?.setItem('shownTours', JSON.stringify(['basicViewerTour'])));
  const origin = new URL(base).origin;
  const instance = data.DicomMetaDictionary.denaturalizeDataset(common);
  const instancePath = `/studies/${studyUID}/series/${seriesUID}/instances/${sopUID}`;
  // Absolute URI on the PACS host (shape observed from the proxied PACS) must be rewritten to /pacs;
  // a standard relative URI must resolve against the configured wadoRoot.
  if (mode === 'bulkdata' || mode === 'sandboxed') {
    instance['00420011'] = { vr: 'OB',
      BulkDataURI: `https://pacs.viewmed-services.com/pacs/aets/VIEWMED/rs${instancePath}/bulk/00420011` };
  } else if (mode === 'relative') {
    instance['00420011'] = { vr: 'OB', BulkDataURI: `instances/${sopUID}/bulk/00420011` };
  }
  const served = [];
  const unexpected = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    // Chromium's built-in PDF viewer loads its own chrome:// resources.
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.origin !== origin) { unexpected.push(url.href); return route.abort(); }
    if (!url.pathname.startsWith('/pacs')) return route.continue();
    const path = url.pathname.split('/rs')[1] || '';
    if ((mode === 'bulkdata' || mode === 'relative' || mode === 'sandboxed') && path === `${instancePath}/bulk/00420011`) {
      served.push(path);
      return route.fulfill({ status: 200,
        contentType: 'multipart/related; type="application/pdf"; boundary=synthetic-pdf',
        body: Buffer.concat([Buffer.from('--synthetic-pdf\r\nContent-Type: application/pdf\r\n\r\n'),
          pdf, Buffer.from('\r\n--synthetic-pdf--\r\n')]) });
    }
    if (mode === 'rendered' && path === `${instancePath}/rendered`) {
      served.push(path);
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: pdf });
    }
    let result;
    if (path === '/studies') result = [instance];
    else if (path === `/studies/${studyUID}/series`) result = [instance];
    else if (path === `/studies/${studyUID}/metadata` ||
      path === `/studies/${studyUID}/series/${seriesUID}/metadata`) result = [instance];
    if (!result) { unexpected.push(path); return route.fulfill({ status: 404, body: 'Not in fixture' }); }
    return route.fulfill({ status: 200, contentType: 'application/dicom+json', body: JSON.stringify(result) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.PDF_DEBUG) {
    page.on('console', m => console.log('console:', m.type(), m.text().slice(0, 300)));
    page.on('request', r => r.url().includes('/pacs') && console.log('request:', r.url().split('/rs')[1], r.headers().accept));
  }
  const viewerUrl = `${base}/viewer?StudyInstanceUIDs=${studyUID}`;
  let result;
  if (mode === 'sandboxed') {
    // Same restrictions as an embedding preview pane: no browser PDF plugin.
    await page.goto(`${base}/404-sandbox-host`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.setContent(`<iframe sandbox="allow-scripts allow-same-origin allow-popups allow-downloads"
      style="width:1400px;height:880px;border:0" src="${viewerUrl}"></iframe>`);
    await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument?.readyState === 'complete');
    result = await inspectPdfViewport(page, 'DICOMweb sandboxed', page.frames()[1]);
  } else {
    await page.goto(viewerUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    result = await inspectPdfViewport(page, `DICOMweb ${mode}`);
  }
  assert(served.length > 0, `DICOMweb ${mode}: PDF must come from the synthetic PACS route`);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  await context.close();
  return result;
}

async function local(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.addInitScript(() =>
    window.localStorage?.setItem('shownTours', JSON.stringify(['basicViewerTour'])));
  const origin = new URL(base).origin;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/pacs')) {
      return route.fulfill({ status: 200, contentType: 'application/dicom+json', body: '[]' });
    }
    return route.continue();
  });
  const dicom = new data.DicomDict({
    '00020010': { vr: 'UI', Value: ['1.2.840.10008.1.2.1'] },
    '00020002': { vr: 'UI', Value: [common.SOPClassUID] },
    '00020003': { vr: 'UI', Value: [sopUID] },
  });
  dicom.dict = data.DicomMetaDictionary.denaturalizeDataset({
    ...common,
    EncapsulatedDocument: [pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.length)],
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.PDF_DEBUG) {
    page.on('console', m => console.log('console:', m.type(), m.text().slice(0, 300)));
    page.on('request', r => r.url().includes('/pacs') && console.log('request:', r.url().split('/rs')[1], r.headers().accept));
  }
  await page.goto(`${base}/localbasic`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.locator('input[type=file]').first().setInputFiles([{
    name: 'synthetic-pdf.dcm', mimeType: 'application/dicom', buffer: Buffer.from(dicom.write()),
  }]);
  await page.waitForURL(/\/viewer/, { timeout: 60000 });
  const result = await inspectPdfViewport(page, 'Local upload');
  assert.deepEqual(errors, []);
  await context.close();
  return result;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const base = process.env.VIEWER_TEST_URL || `https://${process.env.REPLIT_DEV_DOMAIN}:5000`;
  try {
    for (const mode of (process.env.PDF_MODES || 'bulkdata,relative,rendered,sandboxed,local').split(',')) {
      if (mode === 'local') await local(browser, base);
      else await dicomweb(browser, base, mode);
    }
    console.log('DICOM PDF viewer regression passed');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
