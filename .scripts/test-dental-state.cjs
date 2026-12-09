const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const vm = require('node:vm');
const filename = 'extensions/default/src/ViewerLayout/dental/state.ts';
const moduleObject = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: moduleObject.exports, module: moduleObject, require, Map, Set, JSON, Math });
const { freshState, serializeState, parseState, measure } = moduleObject.exports;
const identity = { studyUID: '2.25.1', seriesUID: '2.25.2', frameOfReferenceUID: '2.25.3' };
const geometry = { dimensions: [10, 10, 10], spacing: [1, 1, 1] };
const state = freshState();
state.arcs = [{ id: 'a', name: 'Synthetic', points: [[1, 1, 1], [2, 2, 1]] }];
state.selectedArc = 'a';
state.measurements = [{ id: 'm', name: 'Synthetic', kind: 'length',
  points: [[0, 0, 1], [3, 4, 1]], plane: 'axial', planePosition: 1 }];
const text = serializeState(state, identity, geometry);
assert.equal(serializeState(parseState(text, identity, geometry), identity, geometry), text);
assert.equal(measure(state.measurements[0]), '5.00 mm');
assert.equal(measure({ kind: 'angle', points: [[1, 0, 0], [0, 0, 0], [0, 1, 0]] }), '90.0°');
assert.throws(() => parseState(text, { ...identity, seriesUID: 'other' }, geometry));
assert.throws(() => parseState(text, identity, { ...geometry, spacing: [2, 2, 2] }));
for (const change of [
  d => d.version = 2, d => d.units = 'pixels', d => d.coordinates = 'RAS',
  d => d.state.arcs.push(d.state.arcs[0]), d => d.state.thickness = -1,
  d => d.state.measurements[0].points[0] = [null, 0, 0],
  d => d.state.measurements[0].kind = 'bad',
  d => d.state.measurements[0].plane = 'cpr',
]) {
  const corrupt = JSON.parse(text); change(corrupt);
  assert.throws(() => parseState(JSON.stringify(corrupt), identity, geometry));
}
assert.throws(() => parseState('{invalid', identity, geometry));
console.log('Dental annotation schema, units, identity, bounds, round-trip and physical measures passed');