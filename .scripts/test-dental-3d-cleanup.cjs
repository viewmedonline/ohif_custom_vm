const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = ts.transpileModule(fs.readFileSync(
  'extensions/default/src/ViewerLayout/dental/Dental3D.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
    target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

async function run({ partialFailure = false, reject = false, earlyDispose = false } = {}) {
  const images = new Map([['general-image', { sharedCacheKey: 'general-volume' }]]);
  const volumes = new Map([['general-volume', {}]]);
  const effects = [];
  let resolve, rejectPromise, destroyed = 0;
  const pending = new Promise((yes, no) => { resolve = yes; rejectPromise = no; });
  const element = { addEventListener() {}, removeEventListener() {} };
  const react = {
    createElement() {}, useRef: () => ({ current: element }),
    useState: () => ['', () => {}], useEffect: fn => effects.push(fn),
  };
  const core = {
    Enums: { ViewportType: { VOLUME_3D: 1 }, OrientationAxis: { CORONAL: 1 } },
    RenderingEngine: class {
      enableElement() {}
      getViewport() {
        return { setVolumes: () => pending, setProperties() {}, resetCamera() {}, render() {} };
      }
      destroy() { destroyed++; }
    },
    volumeLoader: {
      createLocalVolume(id, options) {
        for (let i = 0; i < options.dimensions[2]; i++) {
          images.set(`${id}_slice_${i}`, { pixels: options.scalarData.subarray(i, i + 1) });
          if (partialFailure && i === 1) throw new Error('Partial creation');
        }
        volumes.set(id, {});
        for (let i = 0; i < options.dimensions[2]; i++) images.get(`${id}_slice_${i}`).sharedCacheKey = id;
      },
    },
    cache: {
      getVolume: id => volumes.get(id),
      getImageLoadObject: id => images.get(id),
      removeVolumeLoadObject(id) {
        volumes.delete(id);
        for (const image of images.values()) if (image.sharedCacheKey === id) delete image.sharedCacheKey;
      },
      removeImageLoadObject(id) {
        assert.ok(!images.get(id).sharedCacheKey, 'Remove volume before owned images');
        images.delete(id);
      },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module, exports: module.exports,
    require: name => name === 'react' ? react : core,
    crypto: { randomUUID: () => 'unique-instance' },
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  module.exports.default({ volume: {
    dimensions: [1, 1, 3], spacing: [1, 1, 1], origin: [0, 0, 0],
    direction: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], scalarData: new Float32Array(3),
  } });
  const dispose = effects[0]();
  if (earlyDispose) dispose();
  if (reject) rejectPromise(new Error('Async setVolumes failure'));
  else resolve();
  await new Promise(resolve => setImmediate(resolve));
  if (!partialFailure && !reject && !earlyDispose) assert.equal(images.size, 4);
  dispose();
  assert.deepEqual([...images.keys()], ['general-image']);
  assert.deepEqual([...volumes.keys()], ['general-volume']);
  assert.equal(destroyed, partialFailure ? 0 : 1);
}

(async () => {
  for (let i = 0; i < 5; i++) await run();
  await run({ partialFailure: true });
  await run({ reject: true });
  await run({ earlyDispose: true });
  await run({ earlyDispose: true, reject: true });
  console.log('Dental 3D cleanup: repeated entry, partial creation failure, async error and pending disposal passed; general cache preserved.');
})().catch(error => { console.error(error); process.exitCode = 1; });