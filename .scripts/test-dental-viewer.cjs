// Synthetic-only end-to-end dental regression; never contacts a patient PACS.
// Run with VIEWER_TEST_GPU=1 for volume rendering; default forces CPU.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const {
  installFixture, makeUploadFile, STUDY_UID, SERIES_NAMES, SERIES_UIDS, SLICES,
  WIDTH, HEIGHT, SPACING, ORIGIN,
} = require('./dental-synthetic-fixture.cjs');

const GPU = process.env.VIEWER_TEST_GPU === '1';
const LOCAL = process.env.VIEWER_TEST_LOCAL === '1';
const BAD_GEOMETRY = process.env.VIEWER_TEST_GEOMETRY === '1';
const MONOCHROME1 = process.env.VIEWER_TEST_MONOCHROME1 === '1';
const BASE = process.env.VIEWER_TEST_URL ||
  `https://${process.env.REPLIT_DEV_DOMAIN}:5000`;

const labels = {
  toggle: '[data-cy="dental-toggle"]',
  dental: '[data-cy="dental-workspace"]',
  axial: '[data-cy="dental-axial"]',
  panorama: '[data-cy="dental-cpr"]',
  transverse: '[data-cy="dental-transverse"]',
  volume: '[data-cy="dental-3d"]',
};

async function canvasPixels(page, container, note) {
  const canvas = container.locator('canvas').first();
  await canvas.waitFor({ timeout: 30000 });
  const analyze = async screenshot => page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const result = document.createElement('canvas');
    result.width = image.width;
    result.height = image.height;
    const ctx = result.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, result.width, result.height).data;
    let minimum = 255;
    let maximum = 0;
    let bright = 0;
    let dark = 0;
    let opaque = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 50) continue;
      const gray = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
      minimum = Math.min(minimum, gray);
      maximum = Math.max(maximum, gray);
      if (gray >= 55) bright++;
      if (gray <= 25) dark++;
      opaque++;
    }
    return { width: result.width, height: result.height, minimum, maximum,
      bright, dark, opaque };
  }, screenshot.toString('base64'));
  const deadline = Date.now() + 30000;
  let screenshot;
  let stats;
  do {
    screenshot = await canvas.screenshot();
    stats = await analyze(screenshot);
    if (stats.width >= 64 && stats.height >= 64 && stats.maximum - stats.minimum > 25 &&
      stats.bright > 100 && stats.dark > 100) {
      return { stats, screenshot };
    }
    await page.waitForTimeout(400);
  } while (Date.now() < deadline);
  assert.fail(`${note}: expected actual nonuniform rendered pixels; got ${JSON.stringify(stats)}`);
}

async function changedPixels(page, container, previous, note) {
  const deadline = Date.now() + 30000;
  let current;
  do {
    current = await canvasPixels(page, container, note);
    if (!current.screenshot.equals(previous.screenshot)) return current;
    await page.waitForTimeout(300);
  } while (Date.now() < deadline);
  assert.fail(`${note}: displayed pixel data remained unchanged after editing`);
}

// Cornerstone has no public enumeration of cached image IDs. Read IDs from
// dental-owned cached volumes, then track them across unmounts via its public API.
async function dentalCache(page, previousImageIds = []) {
  return page.evaluate(ids => {
    const cache = window.cornerstone.cache;
    if (!cache?.getVolumes || !cache?.getImageLoadObject) {
      throw new Error('Cornerstone cache inspection API is unavailable');
    }
    const volumes = cache.getVolumes().filter(volume => volume.volumeId?.startsWith('dental-'));
    const imageIds = [...new Set([...ids, ...volumes.flatMap(volume => volume.imageIds || [])])];
    return {
      volumeIds: volumes.map(volume => volume.volumeId),
      imageIds,
      imageCount: imageIds.filter(id => cache.getImageLoadObject(id)).length,
    };
  }, previousImageIds);
}

async function launch() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
    args: [
      '--no-sandbox', '--disable-dev-shm-usage',
      ...(GPU
        ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : ['--disable-webgl']),
    ],
  });
}

async function setup(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, serviceWorkers: 'block',
    acceptDownloads: true,
  });
  await context.addInitScript(() => {
    localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']));
    window.syntheticUnhandled = [];
    addEventListener('unhandledrejection', event => window.syntheticUnhandled.push(String(event.reason)));
  });
  const fixture = await installFixture(context, BASE);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack || error.message));
  return { page, context, fixture, errors };
}

async function initialStudy(page, fixture) {
  if (LOCAL) {
    await page.goto(`${BASE}/localbasic`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.locator('input[type=file]').first().setInputFiles(
      Array.from({ length: SLICES }, (_, slice) => makeUploadFile(slice))
    );
    await page.waitForURL(/\/viewer\//, { timeout: 60000 });
  } else {
    await page.goto(`${BASE}/viewer?StudyInstanceUIDs=${STUDY_UID}`,
      { waitUntil: 'domcontentloaded', timeout: 120000 });
  }
  const general = page.locator('[data-viewportid="default"]');
  await general.waitFor({ timeout: 60000 });
  await page.waitForFunction(() => window.cornerstone &&
    typeof window.cornerstone.getShouldUseCPURendering === 'function',
  null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.cornerstone.getShouldUseCPURendering()), !GPU,
    'Actual rendering backend must match fixture, not launch flags alone');
  await canvasPixels(page, general, 'general viewer before dental entry');
  if (!LOCAL) assert(fixture.frameRequests > 0, 'Synthetic PACS frames must actually load');
  assert.equal(await page.locator('#webpack-dev-server-client-overlay').count(), 0,
    'No unexpected build overlay may obscure tests');
  const toggle = page.locator(labels.toggle);
  await toggle.waitFor();
  assert.match(await toggle.innerText(), /Visor odontológico/);
  await page.waitForFunction(
    ({ selector, disabled }) => document.querySelector(selector)?.disabled === disabled,
    { selector: labels.toggle, disabled: !GPU },
    { timeout: 30000 }
  );
  const undo = page.getByRole('button', { name: 'Undo' });
  const redo = page.getByRole('button', { name: 'Redo' });
  assert((await toggle.boundingBox()).x < (await undo.boundingBox()).x,
    'Dental toggle belongs to left of Undo');
  assert((await undo.boundingBox()).x < (await redo.boundingBox()).x,
    'Undo and Redo must remain adjacent and in that order');
  return general;
}

async function setCamera(page, viewport) {
  return viewport.evaluate(element => {
    const vp = window.cornerstone.getEnabledElement(element).viewport;
    const previous = vp.getCamera();
    vp.setCamera({
      focalPoint: [previous.focalPoint[0] + 3, previous.focalPoint[1] + 2, previous.focalPoint[2]],
      parallelScale: previous.parallelScale * 0.8,
    });
    vp.render();
    return vp.getCamera();
  });
}

async function assertCamera(viewport, expected) {
  const actual = await viewport.evaluate(element =>
    window.cornerstone.getEnabledElement(element).viewport.getCamera());
  for (let i = 0; i < 3; i++) {
    assert(Math.abs(actual.focalPoint[i] - expected.focalPoint[i]) < 0.15,
      `Returning from dental mode should retain general pan on axis ${i}`);
  }
  assert(Math.abs(actual.parallelScale - expected.parallelScale) < 0.15,
    'Returning from dental mode should retain general zoom');
}

async function testCpuDenial(page, general) {
  const toggle = page.locator(labels.toggle);
  assert(await toggle.isDisabled(), 'CPU mode must disable the dental button, not open the workspace');
  assert.match(await toggle.getAttribute('title'), /WebGL|aceleraci[oó]n gr[aá]fica/i,
    'Disabled button must explain the WebGL requirement in its title');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false',
    'CPU mode must leave the dental workspace closed');
  assert.equal(await page.locator(labels.dental).count(), 0,
    'CPU denial must not mount a dental reconstruction or fabricated preview');
  await canvasPixels(page, general, 'general viewer remains usable when dental entry is disabled');
}

async function main() {
  const browser = await launch();
  try {
    const { page, context, fixture, errors } = await setup(browser);
    fixture.geometryFault = BAD_GEOMETRY;
    const general = await initialStudy(page, fixture);
    const camera = await setCamera(page, general);
    if (MONOCHROME1 && GPU) {
      await testMonochrome1Denial(page, general);
    } else if (BAD_GEOMETRY && GPU && !LOCAL) {
      await testInvalidGeometry(page, fixture);
    } else if (!GPU) {
      await testCpuDenial(page, general);
    } else {
      if (LOCAL) {
        await testLocalDentalGpu(page, general, camera);
      } else {
        await testDentalGpu(page, general, fixture, camera);
      }
    }
    assert.deepEqual(errors, [], 'No uncaught browser errors');
    assert.deepEqual(fixture.unexpected, [], 'Every PACS request must have a synthetic route');
    await context.close();
    console.log(`Dental synthetic viewer passed (${LOCAL ? 'local DICOM' : 'DICOMweb'}, ${GPU ? 'SwiftShader WebGL' : 'CPU rejection'}, ${MONOCHROME1 ? 'MONOCHROME1 rejection' : BAD_GEOMETRY ? 'invalid geometry and retry' : 'nominal'})`);
  } finally {
    await browser.close();
  }
}

async function testMonochrome1Denial(page, general) {
  const toggle = page.locator(labels.toggle);
  await toggle.click();
  const dental = page.locator(labels.dental);
  const alert = dental.getByRole('alert');
  await alert.waitFor({ timeout: 30000 });
  assert.match(await alert.innerText(), /MONOCHROME1|fotom[eé]tr|invers/i,
    'MONOCHROME1 must be explicitly rejected rather than reconstructed with inverted anatomy');
  assert.equal(await dental.locator(labels.axial + ' canvas').count(), 0,
    'Unsupported photometric interpretation cannot be shown as a trusted dental volume');
  assert.equal(await dental.locator(labels.panorama + ' canvas').count(), 0,
    'Unsupported photometric interpretation cannot produce a dental CPR');
  await toggle.click();
  await canvasPixels(page, general, 'general viewer remains usable after MONOCHROME1 dental rejection');
}

async function testInvalidGeometry(page, fixture) {
  const toggle = page.locator(labels.toggle);
  await toggle.click();
  const dental = page.locator(labels.dental);
  await dental.waitFor();
  await dental.getByRole('alert').waitFor({ timeout: 30000 });
  assert.match(await dental.innerText(), /irregular|incompatib|cortes ausentes/i,
    'An irregular acquisition must not be silently resampled');
  assert.equal(await dental.locator(labels.panorama + ' canvas').count(), 0,
    'A malformed volume cannot produce a trusted panoramic reconstruction');
  await toggle.click();
  fixture.geometryFault = false;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator(labels.toggle).click();
  await canvasPixels(page, dental.locator(labels.axial), 'valid volume after geometry correction and retry');
  await page.locator(labels.toggle).click();
}

async function testLocalDentalGpu(page, general, camera) {
  const toggle = page.locator(labels.toggle);
  const cacheBaseline = await dentalCache(page);
  assert.equal(cacheBaseline.volumeIds.length, 0, 'No dental-owned local volume exists before entry');
  await toggle.click();
  const dental = page.locator(labels.dental);
  await dental.waitFor({ timeout: 45000 });
  await canvasPixels(page, dental.locator(labels.axial), 'local axial volume');
  await exerciseArcTools(page, dental);
  await canvasPixels(page, dental.locator(labels.panorama), 'local CPR panorama');
  await canvasPixels(page, dental.locator(labels.transverse), 'local transverse view');
  await exerciseCacheReentry(page, dental, general, toggle, cacheBaseline);
  await toggle.click();
  await canvasPixels(page, general, 'local general viewport on return');
  await assertCamera(general, camera);
}

async function testDentalGpu(page, general, fixture, camera) {
  const toggle = page.locator(labels.toggle);
  const cacheBaseline = await dentalCache(page);
  assert.equal(cacheBaseline.volumeIds.length, 0, 'No dental-owned local volume exists before entry');
  await toggle.click();
  const dental = page.locator(labels.dental);
  await dental.waitFor({ timeout: 45000 });
  assert.match(await toggle.innerText(), /Volver al visor general/);
  assert(await general.count(), 'General viewport must remain mounted while dental view is active');
  await canvasPixels(page, dental.locator(labels.axial), 'dental axial volume');
  await canvasPixels(page, dental.locator(labels.volume), 'dental 3D reference');

  await exerciseArcTools(page, dental);
  const panorama = dental.locator(labels.panorama);
  const transverse = dental.locator(labels.transverse);
  await canvasPixels(page, panorama, 'real synthetic CPR panorama');
  await canvasPixels(page, transverse, 'physical cross-sectional reconstruction');
  // This is synthetic fixture imagery only; never capture a real PACS study.
  await page.screenshot({ path: '/tmp/dental-synthetic.png' });
  await exerciseMeasurements(page, dental);
  // Verify the original camera before persistence reloads the entire viewer.
  await toggle.click();
  await canvasPixels(page, general, 'general viewport on first dental return');
  await assertCamera(general, camera);
  await toggle.click();
  await canvasPixels(page, panorama, 'dental arc restored after returning to the viewer');
  await exerciseCacheReentry(page, dental, general, toggle, cacheBaseline);
  await exercisePersistence(page, dental);
  await exerciseSeriesIsolation(page, dental, general);
  await exerciseArcDelete(page, dental);
  await exerciseResponsive(page, dental);

  await toggle.click();
  await canvasPixels(page, general, 'general viewport after dental view closes');
  assert(fixture.frameRequests >= SLICES, 'Dental workflow must read an entire volumetric synthetic series');
}

async function exerciseCacheReentry(page, dental, general, toggle, baseline) {
  let imageIds = baseline.imageIds;
  for (let cycle = 1; cycle <= 3; cycle++) {
    await page.waitForFunction(() => window.cornerstone.cache.getVolumes()
      .some(volume => volume.volumeId?.startsWith('dental-')), null, { timeout: 30000 });
    const active = await dentalCache(page, imageIds);
    imageIds = active.imageIds;
    assert.equal(active.volumeIds.length, baseline.volumeIds.length + 1,
      `Cycle ${cycle}: exactly one dental local volume must exist while open`);
    assert(active.imageCount >= baseline.imageCount + SLICES,
      `Cycle ${cycle}: ${SLICES} dental-owned local slices must be cached while rendering`);
    await toggle.click();
    await page.waitForFunction(({ tracked, expectedVolumes, expectedImages }) => {
      const cache = window.cornerstone.cache;
      const volumes = cache.getVolumes().filter(volume => volume.volumeId?.startsWith('dental-'));
      return volumes.length === expectedVolumes &&
        tracked.filter(id => cache.getImageLoadObject(id)).length === expectedImages;
    }, { tracked: imageIds, expectedVolumes: baseline.volumeIds.length,
      expectedImages: baseline.imageCount }, { timeout: 30000 });
    const closed = await dentalCache(page, imageIds);
    assert.equal(closed.imageCount, baseline.imageCount,
      `Cycle ${cycle}: dental-owned cached slice images must return to baseline on exit`);
    assert.equal(closed.volumeIds.length, baseline.volumeIds.length,
      `Cycle ${cycle}: dental-owned volume cache must return to baseline on exit`);
    await canvasPixels(page, general, `general viewer still renders after dental cache cycle ${cycle}`);
    await toggle.click();
    await canvasPixels(page, dental.locator(labels.panorama),
      `dental panorama reconstructs after cache cycle ${cycle}`);
  }
}

async function exerciseArcDelete(page, dental) {
  const selection = dental.getByRole('combobox', { name: 'Arco' });
  const options = selection.locator('option');
  const before = await options.count();
  assert(before > 1, 'At least one arc must exist before deletion');
  const selected = await selection.inputValue();
  assert(selected, 'The synthetic arc must be selected before testing deletion');
  page.once('dialog', dialog => dialog.accept());
  await dental.getByRole('button', { name: 'Eliminar arco' }).click();
  assert.equal(await options.count(), before - 1, 'Confirmed deletion removes arc');
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await options.count(), before, 'Undo restores a deleted arc');
  await page.getByRole('button', { name: 'Redo' }).click();
  assert.equal(await options.count(), before - 1, 'Redo re-applies arc deletion');
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await options.count(), before, 'Final Undo restores the arc for responsive checks');
  assert.equal(await selection.inputValue(), selected, 'Undo restores the selected arch');
  await canvasPixels(page, dental.locator(labels.panorama),
    'restored synthetic arc produces a panorama before responsive checks');
}

async function exerciseArcTools(page, dental) {
  const axial = dental.locator(labels.axial);
  page.once('dialog', dialog => dialog.accept('Mandíbula sintética'));
  await dental.getByRole('button', { name: 'Nuevo arco' }).click();
  await axial.locator('canvas').first().waitFor();
  const box = await axial.locator('canvas').first().boundingBox();
  assert(box, 'Axial viewport must expose drawing surface');
  // Distinct valid anatomical points across the synthetic dental arch.
  const arcPoints = [[0.26, 0.60], [0.38, 0.44], [0.51, 0.39], [0.64, 0.44], [0.75, 0.60]];
  for (const [index, [fx, fy]] of arcPoints.entries()) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await axial.locator('svg circle').nth(index).waitFor({ timeout: 15000 });
    await page.waitForTimeout(100);
    await dental.getByRole('button', { name: 'Actualizar reconstrucciones' })
      .waitFor({ timeout: 15000 });
  }
  const arc = dental.getByRole('combobox', { name: 'Arco' });
  assert.equal(await arc.locator('option').count(), 2, 'New arc appears in selection');
  const pointsBefore = await axial.locator('svg circle').count();
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await axial.locator('svg circle').count(), pointsBefore - 1,
    'Undo removes last drawn point');
  await page.getByRole('button', { name: 'Redo' }).click();
  assert.equal(await axial.locator('svg circle').count(), pointsBefore,
    'Redo restores last drawn point');

  const original = await canvasPixels(page, dental.locator(labels.panorama), 'panorama before arc edit');
  await dental.getByRole('button', { name: 'Mover puntos' }).click();
  await page.mouse.move(box.x + box.width * 0.51, box.y + box.height * 0.39);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.30, { steps: 8 });
  await page.mouse.up();
  await dental.getByRole('button', { name: 'Actualizar reconstrucciones' })
    .waitFor({ timeout: 15000 });
  await changedPixels(page, dental.locator(labels.panorama), original, 'panorama after arc edit');

  const slider = dental.getByRole('slider', { name: /posici[oó]n.*arco/i });
  const sectionBefore = await canvasPixels(page, dental.locator(labels.transverse),
    'cross section at starting arc position');
  await slider.fill('12');
  await dental.getByRole('button', { name: 'Actualizar reconstrucciones' })
    .waitFor({ timeout: 15000 });
  await changedPixels(page, dental.locator(labels.transverse), sectionBefore,
    'cross section after position changes');
}

async function exerciseMeasurements(page, dental) {
  await dental.getByRole('button', { name: 'Distancia' }).click();
  const section = dental.locator(labels.transverse).locator('canvas').first();
  const box = await section.boundingBox();
  await page.mouse.click(box.x + box.width * 0.37, box.y + box.height * 0.48);
  await page.mouse.click(box.x + box.width * 0.63, box.y + box.height * 0.48);
  const measurement = dental.locator('.dental-measurement').last();
  await measurement.waitFor();
  assert.match(await measurement.innerText(), /\d+(\.\d+)?\s*mm/,
    'Transverse length must display a finite physical distance');
  const lengthMm = Number((await measurement.innerText()).match(/(\d+(?:\.\d+)?)\s*mm/)[1]);
  assert(lengthMm > 0.5 && lengthMm < 100,
    `Measured length must be physically plausible for a 32 × 32 × 36 mm phantom, got ${lengthMm} mm`);
  await dental.getByRole('button', { name: 'Ángulo' }).click();
  await page.mouse.click(box.x + box.width * 0.30, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await dental.locator('.dental-measurement').nth(1).waitFor();
  assert.match(await dental.locator('.dental-measurement').last().innerText(), /°/);
  assert.equal(await dental.locator(labels.panorama).getByRole('button', { name: /medir/i }).count(), 0,
    'No ordinary flat length measurement on curved panorama');
  await measurement.getByRole('button', { name: /eliminar/i }).click();
  assert.equal(await dental.locator('.dental-measurement').count(), 1,
    'Deleting a measurement updates result list');
}

async function exercisePersistence(page, dental) {
  const downloadPromise = page.waitForEvent('download');
  await dental.getByRole('button', { name: 'Exportar anotaciones' }).click();
  const download = await downloadPromise;
  const contents = await require('node:fs/promises').readFile(await download.path(), 'utf8');
  const parsed = JSON.parse(contents);
  assert.equal(parsed.format, 'viewmed-dental');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.identity.studyUID, STUDY_UID);
  assert.equal(parsed.identity.seriesUID, SERIES_UIDS[0]);
  assert.deepEqual(parsed.geometry.dimensions, [WIDTH, HEIGHT, SLICES]);
  assert.deepEqual(parsed.geometry.spacing, [SPACING[1], SPACING[0], SPACING[2]],
    'Export reports source voxel spacing in millimetres');
  assert.deepEqual(parsed.geometry.origin, ORIGIN);
  assert(!contents.includes('SYNTHETIC^DENTAL') && !contents.includes('PixelData'),
    'Export must not contain demographic tags or pixel arrays');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator(labels.toggle).click();
  const load = page.locator('input[type=file][accept*="json"]').first();
  await load.setInputFiles({ name: 'synthetic-dental.json', mimeType: 'application/json',
    buffer: Buffer.from(contents) });
  await dental.getByRole('combobox', { name: 'Arco' }).locator('option').nth(1).waitFor({ state: 'attached' });
  await load.setInputFiles({ name: 'corrupt.json', mimeType: 'application/json',
    buffer: Buffer.from('{invalid') });
  assert.match(await dental.innerText(), /inv[aá]lid|error|archivo/i,
    'Invalid file must surface explicit feedback');
  const otherSeries = JSON.parse(contents);
  otherSeries.identity.seriesUID = SERIES_UIDS[1];
  await load.setInputFiles({ name: 'wrong-series.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(otherSeries)) });
  assert.match(await dental.innerText(), /incompatib|serie|error/i,
    'Cross-series annotations cannot silently attach to wrong volume');
  assert.equal(await dental.getByRole('combobox', { name: 'Arco' }).locator('option').count(),
    parsed.state.arcs.length + 1,
    'Rejected imports do not mutate active annotations');
}

async function exerciseSeriesIsolation(page, dental, general) {
  await page.locator(labels.toggle).click();
  await page.getByText(SERIES_NAMES[1], { exact: true }).first().dragTo(general);
  await canvasPixels(page, general, 'second DICOMweb series');
  await page.locator(labels.toggle).click();
  // If loading is still in flight, leaving the mode must invalidate that work.
  await page.locator(labels.toggle).click();
  await page.waitForTimeout(350);
  assert.equal(await page.locator(labels.toggle).getAttribute('aria-pressed'), 'false',
    'Cancelling a dental load by leaving the mode must not reactivate it asynchronously');
  await page.locator(labels.toggle).click();
  await dental.getByRole('combobox', { name: 'Arco' }).waitFor();
  assert.equal(await dental.getByRole('combobox', { name: 'Arco' }).locator('option').count(), 1,
    'Arcs from first series cannot leak into second series');
  await page.locator(labels.toggle).click();
  await page.getByText(SERIES_NAMES[0], { exact: true }).first().dragTo(general);
  await canvasPixels(page, general, 'first DICOMweb series on return');
  await page.locator(labels.toggle).click();
  await dental.getByRole('combobox', { name: 'Arco' }).waitFor();
  assert(await dental.getByRole('combobox', { name: 'Arco' }).locator('option').count() > 1,
    'Returning to the first series restores its dental state');
}

async function exerciseResponsive(page, dental) {
  await page.setViewportSize({ width: 1030, height: 760 });
  for (const key of ['axial', 'panorama', 'transverse']) {
    const canvas = dental.locator(labels[key]).locator('canvas').first();
    assert(await canvas.isVisible(), `${key} stays available on narrow desktop`);
    const rect = await canvas.boundingBox();
    assert(rect.width >= 64 && rect.height >= 64 &&
      rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 1030 &&
      rect.y + rect.height <= 760,
    `${key} remains within resized viewport bounds`);
  }
  const toggle = page.locator(labels.toggle);
  assert(await toggle.isVisible(), 'Dental toggle cannot disappear on narrow viewport');
  await page.setViewportSize({ width: 1440, height: 900 });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});