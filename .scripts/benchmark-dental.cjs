// CPU geometry benchmark only: synthetic volumes, no browser, GPU or DICOM I/O.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const ts = require('typescript');
const filename = path.resolve('extensions/default/src/ViewerLayout/dental/geometry.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const mod = new Module(filename, module);
mod._compile(compiled.outputText, filename);
const g = mod.exports;
const runs = 3;
// This tolerance covers Float32 intensity storage at magnitudes < 300.
// It is NOT a clinical distance or resolution claim.
const intensityTolerance = 5e-5;
const analytic = ([x, y, z]) => x + 2 * y + 3 * z;
const round = value => Number(value.toFixed(3));
const mib = bytes => round(bytes / 1048576);

function phantom(dimensions) {
  const [nx, ny, nz] = dimensions;
  const spacing = [.5, .5, .75];
  const origin = [-8, -12, -4];
  const metadata = Array.from({ length: nz }, (_, i) => ({
    imageId: `synthetic:${i}`,
    position: [origin[0], origin[1], origin[2] + i * spacing[2]],
    orientation: [1, 0, 0, 0, 1, 0],
    pixelSpacing: [spacing[1], spacing[0]],
    rows: ny, columns: nx,
    studyUID: 'synthetic-benchmark', seriesUID: `synthetic-${dimensions.join('-')}`,
    frameOfReferenceUID: 'synthetic-frame',
  }));
  const { slices, ...geometry } = g.buildGeometry(metadata);
  const scalarData = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    scalarData[x + nx * (y + ny * z)] =
      analytic([origin[0] + x * spacing[0], origin[1] + y * spacing[1], origin[2] + z * spacing[2]]);
  }
  const volume = { ...geometry, scalarData };
  const world = (x, y, z) => [origin[0] + x * spacing[0], origin[1] + y * spacing[1], origin[2] + z * spacing[2]];
  const points = [
    world(nx * .2, ny * .3, (nz - 1) * .5),
    world(nx * .5, ny * .7, (nz - 1) * .5),
    world(nx * .8, ny * .3, (nz - 1) * .5),
  ];
  return { volume, points };
}

async function benchmark(dimensions) {
  const memoryBefore = process.memoryUsage();
  const buildStart = performance.now();
  const { volume, points } = phantom(dimensions);
  const buildMs = performance.now() - buildStart;
  const samples = g.resampleArc(points, .5);
  const cprOptions = { width: samples.length, height: dimensions[2], pixelSpacing: .75, thicknessMm: 2 };
  // Odd raster sizes put an exact sample at the transverse centre.
  const side = dimensions[0] / 2 + 1;
  const transverseOptions = { width: side, height: side, pixelSpacing: .5, thicknessMm: 2 };
  const chosen = samples[Math.floor(samples.length * .35)];
  const timings = [];
  let maxIntensityError = 0;
  const check = (actual, expected) => {
    assert(Number.isFinite(actual), 'Benchmark sampling must remain inside the synthetic volume');
    const error = Math.abs(actual - expected);
    maxIntensityError = Math.max(maxIntensityError, error);
    assert(error <= intensityTolerance, `Analytic intensity error ${error} exceeds ${intensityTolerance}`);
  };
  let cpr, transverse;
  for (let iteration = 0; iteration < runs; iteration++) {
    const start = performance.now();
    cpr = await g.renderCPR(volume, samples, cprOptions);
    const cprEnd = performance.now();
    transverse = await g.renderTransverse(volume, chosen, transverseOptions);
    const end = performance.now();
    timings.push({ run: iteration + 1, cprMs: round(cprEnd - start), transverseMs: round(end - cprEnd), totalMs: round(end - start) });
    for (let y = 0; y < cpr.height; y++) for (let x = 0; x < cpr.width; x++) {
      // Analytic scalar field; symmetric slab averaging preserves a linear field.
      check(cpr.pixels[y * cpr.width + x],
        analytic([samples[x].point[0], samples[x].point[1], volume.origin[2] + (dimensions[2] - 1 - y) * .75]));
    }
    const [tx, ty] = chosen.tangent;
    // For an acquisition z axis [0,0,1], tangent cross up = [ty,-tx,0].
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const h = (x - (side - 1) / 2) * .5;
      const z = ((side - 1) / 2 - y) * .5;
      check(transverse.pixels[y * side + x],
        analytic([chosen.point[0] + ty * h, chosen.point[1] - tx * h, chosen.point[2] + z]));
    }
  }
  const memoryAfter = process.memoryUsage();
  return {
    dimensions, spacingMm: volume.spacing, generationMs: round(buildMs), scalarMiB: mib(volume.scalarData.byteLength),
    outputMiB: mib(cpr.pixels.byteLength + transverse.pixels.byteLength),
    outputSizes: { cpr: [cpr.width, cpr.height], transverse: [side, side] },
    projection: 'mean slab 2 mm', arc: 'three-point polyline, 0.5 mm sample spacing',
    timings, maxIntensityError, intensityTolerance,
    processMemory: {
      rssBeforeMiB: mib(memoryBefore.rss), rssAfterMiB: mib(memoryAfter.rss),
      heapUsedBeforeMiB: mib(memoryBefore.heapUsed), heapUsedAfterMiB: mib(memoryAfter.heapUsed),
      arrayBuffersAfterMiB: mib(memoryAfter.arrayBuffers),
      note: 'Process snapshots, not peak usage; include TypeScript compiler, previous arrays and GC effects.',
    },
  };
}
async function main() {
  console.log(JSON.stringify({
    benchmark: 'Dental geometry CPU sampler',
    node: process.version, platform: process.platform, architecture: process.arch,
    caveats: 'Includes event-loop yields every eight rows; first run includes warm-up. Excludes GPU, browser, network and DICOM decoding. No physical GPU performance claim.',
    cases: [await benchmark([64, 64, 48]), await benchmark([128, 128, 96])],
  }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });