// Synthetic-only integration test of the real /viewer DICOMweb route.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { data } = require('dcmjs');

const studyUID = '2.25.22000001';
const seriesNames = ['Synthetic axial', 'Synthetic coronal', 'Synthetic sagittal'];
const orientations = [[1, 0, 0, 0, 1, 0], [1, 0, 0, 0, 0, -1], [0, 1, 0, 0, 0, -1]];
const instances = [];
const frames = new Map();
for (let series = 0; series < 3; series++) {
  for (let slice = 0; slice < 16; slice++) {
    const uid = `2.25.220003${series}${String(slice).padStart(3, '0')}`;
    const pixels = new Uint16Array(512 * 512);
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const inside = Math.hypot(x - 256, y - 256) < 160 - series * 20;
        pixels[y * 512 + x] = inside ? 300 + x + slice * 20 : 0;
      }
    }
    frames.set(uid, Buffer.from(pixels.buffer));
    instances.push(data.DicomMetaDictionary.denaturalizeDataset({
      SOPClassUID: '1.2.840.10008.5.1.4.1.1.2', SOPInstanceUID: uid,
      StudyInstanceUID: studyUID, SeriesInstanceUID: `2.25.220002${series}`,
      FrameOfReferenceUID: '2.25.220004',
      PatientName: 'SYNTHETIC^DICOMWEB', PatientID: 'SYNTHETIC-ONLY',
      StudyDate: '20260101', StudyTime: '120000', StudyID: 'SYNTHETIC',
      StudyDescription: 'Generated DICOMweb regression', AccessionNumber: 'SYNTHETIC',
      SeriesDescription: seriesNames[series], Modality: 'CT',
      ModalitiesInStudy: ['CT'], NumberOfStudyRelatedSeries: 3,
      NumberOfStudyRelatedInstances: 48, NumberOfSeriesRelatedInstances: 16,
      SeriesNumber: series + 1, InstanceNumber: slice + 1,
      Rows: 512, Columns: 512, SamplesPerPixel: 1, PhotometricInterpretation: 'MONOCHROME2',
      BitsAllocated: 16, BitsStored: 16, HighBit: 15, PixelRepresentation: 0,
      PixelSpacing: [1, 1], SliceThickness: 1,
      ImagePositionPatient: series === 0 ? [0, 0, slice] : series === 1 ? [0, slice, 0] : [slice, 0, 0],
      ImageOrientationPatient: orientations[series],
      RescaleIntercept: 0, RescaleSlope: 1, WindowCenter: 500, WindowWidth: 1000,
      ...(process.env.VIEWER_TEST_ERMF === '1'
        ? { EstimatedRadiographicMagnificationFactor: 1, ImagerPixelSpacing: [1, 1] }
        : {}),
    }));
  }
}
const value = (instance, tag) => instance[tag]?.Value?.[0];

async function visiblePixels(page, viewport) {
  const dimensions = await viewport.evaluate(element => {
    const canvas = element.querySelector('canvas');
    return { width: element.clientWidth, height: element.clientHeight,
      canvasWidth: canvas?.width, canvasHeight: canvas?.height };
  });
  console.log('Viewport dimensions:', dimensions);
  assert(dimensions.width > 100 && dimensions.height > 100, 'Viewport must have usable dimensions');
  assert(dimensions.canvasWidth > 100 && dimensions.canvasHeight > 100, 'Canvas must have usable dimensions');
  // Read only the rendering canvas, never screenshot overlays/tooltips/tour text.
  const range = await viewport.evaluate(element => {
    const image = element.querySelector('canvas');
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(Math.floor(image.width * .25), Math.floor(image.height * .25),
      Math.floor(image.width * .5), Math.floor(image.height * .5)).data;
    let min = 255, max = 0, bright = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      min = Math.min(min, gray); max = Math.max(max, gray);
      if (gray > 40) bright++;
    }
    return { min, max, bright };
  });
  console.log('Central image pixels:', range);
  console.log('Synthetic viewport presentation:', await viewport.evaluate(element => {
    const csViewport = window.cornerstone.getEnabledElement(element).viewport;
    return {
      camera: csViewport.getCamera(),
      properties: csViewport.getProperties(),
      presentation: csViewport.getViewPresentation({ pan: true, zoom: true }),
      reference: csViewport.getViewReference(),
    };
  }));
  assert(range.max - range.min > 30 && range.bright > 1000, 'Image must be nonblack and nonuniform');
}

async function main() {
  const gpu = process.env.VIEWER_TEST_GPU === '1';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage',
      ...(gpu ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-webgl'])],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    await context.addInitScript(() => {
      // Use the application's persisted onboarding state, not CSS hiding.
      localStorage.setItem('shownTours', JSON.stringify(['basicViewerTour']));
      window.syntheticStackImages = [];
      window.syntheticRejections = [];
      window.addEventListener('unhandledrejection', event => {
        const reason = event.reason;
        const xhr = reason?.xhr || reason?.error || reason;
        window.syntheticRejections.push({
          status: xhr?.status,
          url: xhr?.responseURL || xhr?.url,
          name: reason?.name,
          message: reason?.message || String(reason),
        });
      }, true);
      document.addEventListener('CORNERSTONE_STACK_NEW_IMAGE', event => {
        if (event.target?.matches?.('[data-viewportid="default"]')) {
          window.syntheticStackImages.push(event.detail.imageId);
        }
      }, true);
    });
    const base = process.env.VIEWER_TEST_URL || `https://${process.env.REPLIT_DEV_DOMAIN}:5000`;
    const origin = new URL(base).origin;
    let frameRequests = 0;
    let failFrames = false;
    let failedFrameRequests = 0;
    const unexpected = [];
    // Context-level guard precedes navigation: never send PACS or external requests upstream.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        return route.abort();
      }
      if (!url.pathname.startsWith('/pacs')) return route.continue();
      const path = url.pathname.split('/rs')[1] || '';
      const frame = path.match(/\/instances\/([^/]+)\/frames\/1$/);
      if (frame && frames.has(frame[1])) {
        frameRequests++;
        if (failFrames) {
          failedFrameRequests++;
          return route.fulfill({ status: 503, body: 'Synthetic frame failure for retry regression' });
        }
        return route.fulfill({ status: 200,
          contentType: 'multipart/related; type="application/octet-stream"; boundary=synthetic-frame',
          body: Buffer.concat([
            Buffer.from('--synthetic-frame\r\nContent-Type: application/octet-stream; transfer-syntax=1.2.840.10008.1.2.1\r\n\r\n'),
            frames.get(frame[1]), Buffer.from('\r\n--synthetic-frame--\r\n'),
          ]) });
      }
      let result;
      if (path === '/studies') result = [instances[0]];
      else if (path === `/studies/${studyUID}/series`) result = [instances[0], instances[16], instances[32]];
      else if (path === `/studies/${studyUID}/metadata`) result = instances;
      else {
        const series = path.match(new RegExp(`^/studies/${studyUID}/series/(2\\.25\\.220002[0-2])/(metadata|instances)$`));
        if (series) result = instances.filter(instance => value(instance, '0020000E') === series[1]);
      }
      if (!result) { unexpected.push(path); return route.fulfill({ status: 404, body: 'Synthetic fixture route not defined' }); }
      return route.fulfill({ status: 200, contentType: 'application/dicom+json', body: JSON.stringify(result) });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.log('Browser error:', error.stack); });
    await page.goto(`${base}/viewer?StudyInstanceUIDs=${studyUID}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const viewport = page.locator('[data-viewportid="default"]');
    await viewport.waitFor({ timeout: 60000 });
    await page.waitForTimeout(12000);
    const usesCPU = await page.evaluate(() => window.cornerstone.getShouldUseCPURendering());
    console.log('Actual CPU rendering:', usesCPU, 'ERMF fixture:', process.env.VIEWER_TEST_ERMF === '1');
    assert.equal(usesCPU, !gpu, 'Rendering selection must match the browser capability fixture');
    assert.equal(await page.locator('.shepherd-modal-is-visible').count(), 0, 'Onboarding must not cover the image');
    assert.equal(await page.locator('#webpack-dev-server-client-overlay').count(), 0, 'Build errors must not cover the image');
    await page.screenshot({ path: `/tmp/dicomweb-synthetic-${gpu ? 'gpu' : 'cpu'}.png` });
    console.log('Synthetic frame responses:', frameRequests, 'Unexpected fixture routes:', unexpected);
    console.log('Viewport DOM ancestors:', await viewport.evaluate(el => {
      const result = [];
      for (let n = el; n && result.length < 5; n = n.parentElement) {
        const css = getComputedStyle(n);
        result.push({ class: n.className, width: n.clientWidth, height: n.clientHeight,
          display: css.display, direction: css.flexDirection });
      }
      return result;
    }));
    assert(frameRequests > 0, 'Must exercise WADO-RS multipart frames');
    await visiblePixels(page, viewport);
    assert(await page.locator('[data-cy="MeasurementTools-split-button-primary"]').isVisible(),
      'Measurement controls remain available in the DICOMweb route');
    assert(await page.getByText('Add segmentation', { exact: true }).isVisible(),
      'Segmentation creation remains available in the tracked DICOMweb viewport');
    // Set a real, non-default camera without depending on browser mouse bindings.
    const userCamera = await viewport.evaluate(element => {
      const vp = window.cornerstone.getEnabledElement(element).viewport;
      const camera = vp.getCamera();
      vp.setCamera({
        focalPoint: [camera.focalPoint[0] + 16, camera.focalPoint[1] + 12, camera.focalPoint[2]],
        parallelScale: camera.parallelScale * .8,
      });
      vp.render();
      return vp.getCamera();
    });
    for (const name of [...seriesNames.slice(1), seriesNames[0]]) {
      await page.getByText(name, { exact: true }).first().dragTo(viewport);
      await page.waitForTimeout(2000);
      await visiblePixels(page, viewport);
      if (name === seriesNames[0]) {
        const restored = await viewport.evaluate(element =>
          window.cornerstone.getEnabledElement(element).viewport.getCamera());
        // Fixture spacing is 1 mm. Allow subpixel Float32/world-canvas rounding
        // (observed ~0.03 mm), while still detecting any reset of the 16/12 mm pan.
        const cameraTolerance = .1;
        for (let axis = 0; axis < 3; axis++) {
          assert(Math.abs(restored.focalPoint[axis] - userCamera.focalPoint[axis]) <= cameraTolerance,
            'Returning to axial must restore user pan, not reset it');
        }
        assert(Math.abs(restored.parallelScale - userCamera.parallelScale) <= cameraTolerance,
          'Returning to axial must restore user zoom, not reset it');
      }
      const previousImage = await page.evaluate(() => window.syntheticStackImages.at(-1));
      assert(previousImage, 'A displayed stack-image event must precede navigation');
      await viewport.hover();
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(previous =>
        window.syntheticStackImages.at(-1) !== previous, previousImage, { timeout: 10000 });
      await visiblePixels(page, viewport);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1000);
    await visiblePixels(page, viewport);
    const resized = await viewport.evaluate(element =>
      window.cornerstone.getEnabledElement(element).viewport.getCamera());
    assert(resized.focalPoint.every(Number.isFinite) && Number.isFinite(resized.parallelScale) &&
      resized.parallelScale > 0, 'Resize must retain a usable camera');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await viewport.waitFor();
    await page.waitForTimeout(5000);
    await visiblePixels(page, viewport);
    // Reload creates a fresh image cache. Fail all synthetic frames until the
    // viewport reports its initial load failure (prefetch cannot mask it).
    failFrames = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    const loadError = page.locator('[data-cy="viewport-load-error"]');
    await loadError.waitFor({ timeout: 20000 });
    assert(failedFrameRequests > 0, 'Fault case must actually reject a WADO frame');
    failFrames = false;
    await page.waitForTimeout(500);
    const devOverlay = page.locator('#webpack-dev-server-client-overlay');
    if (await devOverlay.count()) {
      const overlay = page.frameLocator('#webpack-dev-server-client-overlay');
      const overlayText = await overlay.locator('body').innerText();
      const rejections = await page.evaluate(() => window.syntheticRejections);
      console.log('Synthetic fault dev-overlay text:', overlayText);
      console.log('Synthetic fault rejection details:', rejections);
      const onlyExpectedRejections = rejections.length > 0 && rejections.every(reason =>
        reason.status === 503 && reason.url?.includes(studyUID) && reason.url.includes('/frames/'));
      const explicitlyExpectedText = /503|Synthetic frame failure/.test(overlayText);
      assert.deepEqual(errors, [], 'Do not dismiss a dev overlay after an uncaught JavaScript error');
      assert(!/TypeError|ReferenceError|SyntaxError|Compiled with problems/.test(overlayText) &&
        (onlyExpectedRejections || explicitlyExpectedText),
      'Do not dismiss an unidentified or genuine runtime/build error');
      // Use webpack's genuine UI, never delete or CSS-hide the error iframe.
      await overlay.getByRole('button', { name: 'Dismiss' }).click();
      await devOverlay.waitFor({ state: 'detached', timeout: 5000 });
    }
    await loadError.getByRole('button', { name: 'Reintentar' }).click();
    await loadError.waitFor({ state: 'hidden', timeout: 20000 });
    await page.waitForFunction(() => window.syntheticStackImages.length > 0, null, { timeout: 20000 });
    await page.waitForTimeout(500);
    await visiblePixels(page, viewport);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log(`DICOMweb viewer regression passed (${gpu ? 'software WebGL requested' : 'CPU forced'})`);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });