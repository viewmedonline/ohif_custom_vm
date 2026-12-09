// Pure analytic phantoms. No DICOM network requests or patient data.
const fs = require('node:fs');
const Module = require('node:module');
const assert = require('node:assert/strict');
const ts = require('typescript');
const filename = require('node:path').resolve('extensions/default/src/ViewerLayout/dental/geometry.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = new Module(filename, module);
mod._compile(compiled.outputText, filename);
const g = mod.exports;
const loaderFilename = require('node:path').resolve('extensions/default/src/ViewerLayout/dental/loader.ts');
const loaderModule = new Module(loaderFilename, module);
loaderModule.require = id => id === './geometry' ? g : require(id);
loaderModule._compile(ts.transpileModule(fs.readFileSync(loaderFilename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, loaderFilename);
const near = (a, b, tolerance = 1e-5) => assert(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const slices = Array.from({ length: 5 }, (_, i) => ({
  imageId: `synthetic:${i}`, position: [10, 20, 30 + 2 * i], orientation: [1, 0, 0, 0, 1, 0],
  pixelSpacing: [1.5, 0.5], rows: 8, columns: 10, studyUID: 'synthetic-study', seriesUID: 'synthetic-series', frameOfReferenceUID: 'synthetic-frame',
}));
const geometry = g.buildGeometry([...slices].reverse());
const v = { ...geometry, scalarData: new Float32Array(400) };
// Independent analytic field in physical coordinates: f(L,P,S) = L + 2P + 3S.
for (let z = 0; z < 5; z++) for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) {
  v.scalarData[x + 10 * (y + 8 * z)] = (10 + .5 * x) + 2 * (20 + 1.5 * y) + 3 * (30 + 2 * z);
}
near(g.sampleTrilinear(v, [11.25, 23.75, 33]), 157.75);
assert(Number.isNaN(g.sampleTrilinear(v, [0, 0, 0])));
assert.deepEqual(g.indexToWorld(v, [2, 2, 2]), [11, 23, 34]);
assert.deepEqual(g.worldToIndex(v, [11, 23, 34]), [2, 2, 2]);
near(g.distanceMm([0, 0, 0], [3, 4, 0]), 5);
near(g.angleDegrees([1, 0, 0], [0, 0, 0], [0, 1, 0]), 90);
assert.throws(() => g.angleDegrees([0, 0, 0], [0, 0, 0], [1, 0, 0]));
assert.throws(() => g.buildGeometry([slices[0], slices[1], slices[3]]), /irregular/);
assert.throws(() => g.buildGeometry([slices[0], slices[0], slices[1]]), /duplicados/);
assert.throws(() => g.buildGeometry(slices.map((s, i) => ({ ...s, position: [10 + i, 20, 30 + 2 * i] }))), /inclinados/);
assert.throws(() => g.resampleArc([[1, 1, 1], [1, 1, 1]]));
const arc = g.resampleArc([[11, 23, 34], [13, 23, 34]], 0.5);
assert.equal(arc.length, 5);
near(arc[4].distance, 2);
// Oblique orientation round trip independently rotates x/y 45 degrees.
const c = Math.SQRT1_2;
const oblique = { ...v, direction: [[c, c, 0], [-c, c, 0], [0, 0, 1]] };
const world = [10 + c - 3 * c, 20 + c + 3 * c, 34];
g.worldToIndex(oblique, world).forEach((value, i) => near(value, [2, 2, 2][i]));
async function main() {
  const cpr = await g.renderCPR(v, arc, { width: 5, height: 5, pixelSpacing: 2 });
  near(cpr.pixels[0], 11 + 2 * 23 + 3 * 38);
  near(cpr.pixels[24], 13 + 2 * 23 + 3 * 30);
  const transverse = await g.renderTransverse(v, arc[2], { width: 3, height: 3, pixelSpacing: 1 });
  near(transverse.pixels[4], 12 + 2 * 23 + 3 * 34);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(g.renderCPR(v, arc, { width: 5, height: 5, pixelSpacing: 2, signal: controller.signal }), /cancelada/);
  const displaySet = {
    images: slices.map(s => ({
      SOPClassUID: '1.2.840.10008.5.1.4.1.1.2', Modality: 'CT', SamplesPerPixel: 1,
      PhotometricInterpretation: 'MONOCHROME2', Rows: s.rows, Columns: s.columns,
      ImagePositionPatient: s.position, ImageOrientationPatient: s.orientation, PixelSpacing: s.pixelSpacing,
      StudyInstanceUID: s.studyUID, SeriesInstanceUID: s.seriesUID, FrameOfReferenceUID: s.frameOfReferenceUID,
    })),
  };
  const loadWith = (pixel, imageProperties = {}) => loaderModule.exports.loadDentalVolume({
    displaySet,
    dataSource: { getImageIdsForDisplaySet: () => slices.map(s => s.imageId) },
    cornerstone: {
      getShouldUseCPURendering: () => false,
      imageLoader: { loadAndCacheImage: async () => ({
        getPixelData: () => new Float64Array(80).fill(pixel), ...imageProperties,
      }) },
    },
  });
  // Guard must reject finite JS numbers that would overflow Float32.
  await assert.rejects(loadWith(3.5e38), /Intensidades/);
  await assert.rejects(loadWith(1e38, { slope: 4 }), /Intensidades/);
  const upperFinite = await loadWith(3.4e38);
  assert(upperFinite.scalarData.every(Number.isFinite), 'All stored Float32 voxels must remain finite');
  const scaled = await loadWith(5, { slope: 2, intercept: -1 });
  near(scaled.scalarData[0], 9);
  const alreadyScaled = await loadWith(5, { slope: 2, intercept: -1, preScale: { scaled: true } });
  near(alreadyScaled.scalarData[0], 5);
  let monochrome1ImageLoads = 0;
  await assert.rejects(loaderModule.exports.loadDentalVolume({
    displaySet: {
      ...displaySet,
      // Include a late MONOCHROME1 instance to ensure the entire series is validated first.
      images: displaySet.images.map((image, i) => ({
        ...image, PhotometricInterpretation: i === displaySet.images.length - 1 ? 'MONOCHROME1' : 'MONOCHROME2',
      })),
    },
    dataSource: { getImageIdsForDisplaySet: () => slices.map(s => s.imageId) },
    cornerstone: {
      getShouldUseCPURendering: () => false,
      imageLoader: { loadAndCacheImage: async () => {
        monochrome1ImageLoads++;
        throw new Error('Pixel loading must not start for MONOCHROME1');
      } },
    },
  }), /MONOCHROME1.*inversión de contraste/);
  assert.equal(monochrome1ImageLoads, 0, 'MONOCHROME1 must be rejected before any image load');
  console.log('Dental geometry: analytic linear phantom, anisotropy, oblique axes, 1e-5 mm/numeric tolerance, CPR/transverse, invalid geometry and cancellation passed.');
  console.log('Dental loader: Float32 overflow rejected, upper finite value stored safely, rescale exactly once passed.');
  console.log('Dental loader: MONOCHROME1 rejected before loading any pixels passed.');
}
main().catch(e => { console.error(e); process.exitCode = 1; });