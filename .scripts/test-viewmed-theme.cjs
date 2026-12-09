// Browser smoke test using only a generated, non-patient DICOM image.
// Run with the viewer workflow active, setting THEME_TEST_URL to the viewer URL.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { data } = require('dcmjs');

async function main() {
  const pixels = new Uint16Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      pixels[y * 128 + x] = Math.hypot(x - 64, y - 64) < 45 ? 700 + x * 4 : 0;
    }
  }
  const dicom = new data.DicomDict({
    '00020010': { vr: 'UI', Value: ['1.2.840.10008.1.2.1'] },
  });
  dicom.dict = data.DicomMetaDictionary.denaturalizeDataset({
    SOPClassUID: '1.2.840.10008.5.1.4.1.1.2',
    SOPInstanceUID: '2.25.900000000000000000001',
    StudyInstanceUID: '2.25.900000000000000000002',
    SeriesInstanceUID: '2.25.900000000000000000003',
    FrameOfReferenceUID: '2.25.900000000000000000004',
    PatientName: 'SYNTHETIC^THEME TEST',
    PatientID: 'SYNTHETIC-NOT-A-PATIENT',
    StudyDate: '20260101',
    StudyTime: '120000',
    StudyDescription: 'Synthetic theme verification',
    SeriesDescription: 'Generated grayscale phantom',
    Modality: 'CT',
    SeriesNumber: 1,
    InstanceNumber: 1,
    Rows: 128,
    Columns: 128,
    SamplesPerPixel: 1,
    PhotometricInterpretation: 'MONOCHROME2',
    BitsAllocated: 16,
    BitsStored: 16,
    HighBit: 15,
    PixelRepresentation: 0,
    PixelSpacing: [1, 1],
    ImagePositionPatient: [0, 0, 0],
    ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
    SliceThickness: 1,
    RescaleIntercept: 0,
    RescaleSlope: 1,
    WindowCenter: 600,
    WindowWidth: 1200,
    PixelData: pixels.buffer,
    _vrMap: { PixelData: 'OW' },
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // Never request real patient records during this test.
    await page.route('**/pacs/**', route =>
      route.fulfill({ status: 200, contentType: 'application/dicom+json', body: '[]' })
    );
    const base = process.env.THEME_TEST_URL || `https://${process.env.REPLIT_DEV_DOMAIN}`;
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(6000);
    assert(await page.locator('body').innerText(), 'Worklist must render');
    await page.goto(`${base}/localbasic`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'synthetic-theme.dcm',
      mimeType: 'application/dicom',
      buffer: Buffer.from(dicom.write()),
    });
    await page.waitForURL(/viewer/, { timeout: 60000 });
    await page.locator('canvas').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(8000);
    console.log('Viewer loaded synthetic image; canvases:', await page.locator('canvas').count());
    console.log('Toolbar buttons:', await page.locator('button').evaluateAll(
      buttons => buttons.map(b => b.getAttribute('aria-label') || b.getAttribute('data-cy') || b.textContent.trim()).filter(Boolean)
    ));
    const rotate = page.locator('button[name="rotate-right"]');
    const magnify = page.locator('button[name="Magnify"]');
    await rotate.waitFor();
    await magnify.waitFor();
    const toolbarLabel = button => button.locator('span[aria-hidden="true"]').innerText();
    assert.match(await toolbarLabel(rotate), /Rotate|Rotar/i, '90-degree rotation has a visible label');
    assert.match(await toolbarLabel(magnify), /Zoom-in|Magnificar|Ampliar/i,
      'Magnify has a visible label');
    assert.match(await toolbarLabel(page.getByRole('button', { name: 'Options', exact: true })),
      /Options|Opciones/i, 'The header menu has a visible label');
    const measurement = page.locator('[data-cy="MeasurementTools-split-button-primary"] button');
    assert.match(await toolbarLabel(measurement), /Length|Longitud|Distancia/i,
      'The measurement group names its selected tool');
    await page.locator('[data-cy="MeasurementTools-split-button-secondary"] button').click();
    await page.locator('[role="menuitem"][data-tool="Bidirectional"]').click();
    assert.match(await toolbarLabel(measurement), /Bidirectional|Bidireccional/i,
      'The group label follows the selected tool');
    assert.equal(await measurement.getAttribute('aria-label'), await toolbarLabel(measurement),
      'The group accessible name follows the visible label');
    assert.equal(await rotate.isDisabled(), false, '90-degree rotation is enabled for CT');
    assert.equal(await magnify.isDisabled(), false, 'Magnify is enabled for CT');
    assert.equal(await page.locator('button[name="TrackballRotate"]').count(), 0,
      '3D rotation is not a primary toolbar button');
    const beforeRotation = await page.locator('canvas').first().screenshot();
    await rotate.click();
    await page.waitForTimeout(500);
    const afterRotation = await page.locator('canvas').first().screenshot();
    assert.notDeepEqual(afterRotation, beforeRotation, '90-degree rotation changes the synthetic image');
    await magnify.click();
    assert.equal(await page.locator('[data-tool="Magnify"][data-active="true"]').count(), 1,
      'Magnify activates on the synthetic CT image');
    await page.locator('[data-cy="MoreTools-split-button-secondary"] button').click();
    const rotate3d = page.locator('[role="menuitem"][data-tool="TrackballRotate"]');
    await rotate3d.waitFor();
    assert.equal(await rotate3d.getAttribute('data-disabled'), '', '3D rotation is disabled in 2D');
    assert.equal(await page.locator('[role="menuitem"][data-tool="Magnify"]').count(), 0,
      'Magnify is not duplicated in More tools');
    assert.equal(await page.locator('[role="menuitem"][data-tool="rotate-right"]').count(), 0,
      '90-degree rotation is not duplicated in More tools');
    await page.keyboard.press('Escape');
    const checkAlignment = async context => {
      await page.locator('[data-cy="viewer-toolbar-scroll"]').evaluate(element => {
        element.scrollLeft = 0;
      });
      const positions = await page.evaluate(() => ({
        first: document.querySelector('[data-cy="MeasurementTools-split-button-primary"] button')
          ?.getBoundingClientRect().left,
        grid: document.querySelector('[data-viewmed-viewport-grid]')?.getBoundingClientRect().left,
        toolbar: document.querySelector('[data-cy="viewer-toolbar-scroll"]')
          ?.getBoundingClientRect().left,
      }));
      console.log(`${context} positions:`, positions);
      await page.waitForFunction(() => {
        const first = document.querySelector('[data-cy="MeasurementTools-split-button-primary"] button');
        const grid = document.querySelector('[data-viewmed-viewport-grid]');
        return first && grid && Math.abs(first.getBoundingClientRect().left -
          grid.getBoundingClientRect().left) <= 3;
      }, null, { timeout: 5000 });
      const gridX = await page.locator('[data-viewmed-viewport-grid]').evaluate(
        element => element.getBoundingClientRect().left
      );
      const gridBottom = await page.locator('[data-viewmed-viewport-grid]').evaluate(
        element => element.getBoundingClientRect().bottom
      );
      assert(gridBottom <= page.viewportSize().height + 2,
        `${context}: the bottom of the medical-image area must remain in the viewport`);
      console.log(`${context}: first toolbar button aligned to image at ${gridX}px`);
      return gridX;
    };
    for (const width of [1440, 1024, 480]) {
      await page.setViewportSize({ width, height: 900 });
      const openGridX = await checkAlignment(`${width}px, panel open`);
      if (width === 1440) {
        const toggle = page.locator('[data-cy="side-panel-header-left"]').first();
        await toggle.click();
        const closedGridX = await checkAlignment('panel closed');
        assert(closedGridX < openGridX - 50, 'Closing the studies panel moves the image edge');
        await toggle.click();
        await checkAlignment('panel reopened');
        const handle = page.locator('[data-panel-resize-handle-id]').first();
        const box = await handle.boundingBox();
        assert(box, 'The left studies panel has a resize handle');
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
        const resizedGridX = await checkAlignment('panel resized');
        assert(Math.abs(resizedGridX - openGridX) >= 20, 'Resizing changes the image edge');
      }
      for (const tool of [rotate, magnify]) {
        await tool.scrollIntoViewIfNeeded();
        const box = await tool.boundingBox();
        assert(box && box.x >= 0 && box.x + box.width <= width,
          `${await tool.getAttribute('name')} must remain reachable in the ${width}px toolbar`);
      }
      const layout = page.getByRole('button', { name: 'Change layout', exact: true });
      assert.match(await toolbarLabel(layout), /Change layout|Cambiar.*disposici/i,
        'Layout selector has a visible name');
      const header = page.locator('[data-cy="MeasurementTools-split-button-primary"]').first();
      assert(await header.isVisible(), 'Toolbar remains available at narrow widths');
      await layout.click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.locator('[data-cy="viewer-toolbar-scroll"]').evaluate(element => {
        element.scrollLeft = 0;
      });
      await page.screenshot({ path: `/tmp/viewmed-theme-${width}.png` });
      const colors = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return { primary: css.getPropertyValue('--primary').trim(), popover: css.getPropertyValue('--popover').trim() };
      });
      assert(colors.primary && colors.popover, 'Theme variables must load');
      assert.equal(colors.primary, '355 84% 68%');
      const canvas = await page.locator('canvas').first().evaluate(element => ({
        width: element.width, height: element.height,
      }));
      assert(canvas.width > 0 && canvas.height > 0, 'Image canvas has positive dimensions');
      console.log(`Viewport ${width}:`, colors);
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });