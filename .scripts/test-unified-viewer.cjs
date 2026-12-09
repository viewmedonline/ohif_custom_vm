// End-to-end smoke test with a generated CT volume only. Never fetch patient data.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { data } = require('dcmjs');

async function assertRenderedPixels(page, viewport) {
  const screenshot = await viewport.screenshot();
  const coloredPixels = await page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const area = context.getImageData(
      Math.floor(image.width * 0.45),
      Math.floor(image.height * 0.45),
      Math.floor(image.width * 0.1),
      Math.floor(image.height * 0.1)
    ).data;
    let visible = 0;
    for (let i = 0; i < area.length; i += 4) {
      if (area[i] + area[i + 1] + area[i + 2] > 75) {
        visible++;
      }
    }
    return visible;
  }, screenshot.toString('base64'));
  assert(coloredPixels > 100, 'The center of the displayed CT must not be black');
}

function makeSlice(slice, series = 0) {
  const side = series ? 512 : 128;
  const pixels = new Uint16Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      pixels[y * side + x] = Math.hypot(x - side / 2, y - side / 2) < side / 3
        ? 600 + Math.floor(x / 4) : 0;
    }
  }
  const dicom = new data.DicomDict({
    '00020010': { vr: 'UI', Value: ['1.2.840.10008.1.2.1'] },
  });
  dicom.dict = data.DicomMetaDictionary.denaturalizeDataset({
    SOPClassUID: '1.2.840.10008.5.1.4.1.1.2',
    SOPInstanceUID: `2.25.900000000000000001${series}${String(slice).padStart(3, '0')}`,
    StudyInstanceUID: '2.25.90000000000000000200',
    SeriesInstanceUID: `2.25.9000000000000000030${series}`,
    FrameOfReferenceUID: '2.25.90000000000000000400',
    PatientName: 'SYNTHETIC^VIEWER TEST',
    PatientID: 'SYNTHETIC-NOT-A-PATIENT',
    StudyDate: '20260101',
    StudyTime: '120000',
    StudyDescription: 'Generated CT volume',
    SeriesDescription: series ? 'Synthetic slices B' : 'Synthetic slices A',
    Modality: 'CT',
    SeriesNumber: series + 1,
    InstanceNumber: slice + 1,
    Rows: side,
    Columns: side,
    SamplesPerPixel: 1,
    PhotometricInterpretation: 'MONOCHROME2',
    BitsAllocated: 16,
    BitsStored: 16,
    HighBit: 15,
    PixelRepresentation: 0,
    PixelSpacing: [1, 1],
    ImagePositionPatient: [0, 0, slice],
    ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
    SliceThickness: 1,
    RescaleIntercept: 0,
    RescaleSlope: 1,
    WindowCenter: 600,
    WindowWidth: 1200,
    PixelData: pixels.buffer,
    _vrMap: { PixelData: 'OW' },
  });
  return {
    name: `synthetic-${series}-${slice}.dcm`,
    mimeType: 'application/dicom',
    buffer: Buffer.from(dicom.write()),
  };
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/pacs/**', route =>
      route.fulfill({ status: 200, contentType: 'application/dicom+json', body: '[]' })
    );
    const base = process.env.VIEWER_TEST_URL || `https://${process.env.REPLIT_DEV_DOMAIN}:5000`;
    await page.goto(`${base}/localbasic`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.locator('input[type=file]').first().setInputFiles([
      ...Array.from({ length: 8 }, (_, i) => makeSlice(i)),
      ...Array.from({ length: 88 }, (_, i) => makeSlice(i, 1)),
    ]);
    await page.waitForURL(/\/viewer\//, { timeout: 60000 });
    await page.locator('canvas').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(8000);
    const viewport = page.locator('[data-viewportid="default"]');
    await assertRenderedPixels(page, viewport);
    const initialImage = await viewport.screenshot();
    await page.getByText('Synthetic slices B', { exact: true }).first()
      .dragTo(viewport);
    await page.waitForTimeout(6000);
    const draggedImage = await viewport.screenshot();
    assert.notDeepEqual(draggedImage, initialImage, 'Dragging a second CT series updates the image');
    await assertRenderedPixels(page, viewport);
    await viewport.click();
    await page.keyboard.press('PageDown');
    await assertRenderedPixels(page, viewport);
    await page.getByText('Add segmentation', { exact: true }).click();
    await page.locator('[data-cy="Brush-btn"]').waitFor({ timeout: 20000 });
    await page.locator('[data-cy="Brush-btn"]').click();
    assert.equal(await page.locator('[data-tool="Brush"][data-active="true"]').count(), 1,
      'Brush activates inside the segmentation toolbox');
    const image = page.locator('canvas').first();
    const box = await image.boundingBox();
    assert(box, 'The generated CT image remains on screen');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.screenshot({ path: '/tmp/unified-viewer-synthetic.png' });
    assert(await page.locator('canvas').first().isVisible(), 'CT remains visible while editing');
    assert(await page.locator('[data-cy="MeasurementTools-split-button-primary"]').isVisible(),
      'Measurements remain available while editing');
    assert(page.url().includes('/viewer/'), 'Editing stays in the unified viewer');
    assert.deepEqual(errors, [], 'No uncaught browser errors');
    // Keep a legacy /segmentation link usable for studies already loaded in the same session.
    const legacyPath = page.url().replace('/viewer/', '/segmentation/');
    await page.evaluate(url => {
      history.pushState(null, '', url);
      dispatchEvent(new PopStateEvent('popstate'));
    }, legacyPath);
    await page.locator('canvas').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(3000);
    assert(page.url().includes('/segmentation/'), 'Legacy study URL still resolves');
    assert.deepEqual(errors, [], 'Legacy mode also opens without uncaught errors');
    console.log('Unified viewer: synthetic CT, segmentation, brush, measurements and legacy link passed');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });