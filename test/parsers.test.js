import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStep, decodeStepString } from '../src/step.js';
import { parseStl } from '../src/stl.js';
import { parseDxf } from '../src/dxf.js';
import { parseIges } from '../src/iges.js';

const ex = (n) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', n));

test('STEP string escape decodes Chinese', () => {
  assert.equal(decodeStepString('\\X2\\652f67b6\\X0\\'), '支架');
  assert.equal(decodeStepString("a''b"), "a'b");
});

test('STEP assembly tree + metrics', () => {
  const r = parseStep(ex('bracket.step'));
  assert.equal(r.ap, 'AP242');
  assert.equal(r.unit, 'mm');
  assert.equal(r.partCount, 3);
  assert.equal(r.instanceCount, 2);
  assert.equal(r.cylindricalFaces, 2);
  assert.equal(r.tree.length, 1);
  assert.equal(r.tree[0].name, 'Bracket Assembly');
  assert.deepEqual(r.tree[0].children.map(c => c.name), ['Base Plate', 'Arm']);
});

test('STL geometry of a 10mm cube', () => {
  const r = parseStl(ex('cube.stl'));
  assert.equal(r.encoding, 'binary');
  assert.equal(r.triangleCount, 12);
  assert.deepEqual(r.bbox.size, [10, 10, 10]);
  assert.ok(Math.abs(r.volume - 1000) < 1e-6);
  assert.ok(Math.abs(r.surfaceArea - 600) < 1e-6);
  assert.equal(r.watertight, true);
  assert.ok(Math.abs(r.mass_g - 7.85) < 1e-6);
});

test('STL density override', () => {
  const r = parseStl(ex('cube.stl'), { density: 2.7 }); // aluminium
  assert.ok(Math.abs(r.mass_g - 2.7) < 1e-6);
});

test('DXF entities, layers, extents', () => {
  const r = parseDxf(ex('plate.dxf'));
  assert.equal(r.unit, 'mm');
  assert.equal(r.entityTotal, 7);
  assert.equal(r.entities.LINE, 4);
  assert.equal(r.entities.CIRCLE, 2);
  assert.equal(r.entities.ARC, 1);
  assert.equal(r.layerCount, 3);
  assert.ok(r.layers.includes('OUTLINE') && r.layers.includes('CENTER'));
  assert.deepEqual(r.extents.size, [120, 80, 0]);
});

test('STEP BOM quantities', () => {
  const r = parseStep(ex('bracket.step'));
  const q = Object.fromEntries(r.bom.map(b => [b.name, b.quantity]));
  assert.equal(q['Base Plate'], 1);
  assert.equal(q['Arm'], 1);
  assert.equal(q['Bracket Assembly'], 0);
});

test('STEP per-part bounding box', () => {
  const r = parseStep(ex('bracket.step'));
  const bp = r.partsDetail.find(p => p.name === 'Base Plate');
  assert.ok(bp && bp.bbox, 'Base Plate should have a bbox');
  assert.ok(Math.abs(bp.bbox.size[0] - 10) < 1e-6);
});

test('IGES metadata + entities', () => {
  const r = parseIges(ex('sample.igs'));
  assert.equal(r.unit, 'mm');
  assert.equal(r.entityTotal, 3);
  assert.equal(r.entities.Line, 1);
  assert.equal(r.entities['Circular arc'], 1);
  assert.equal(r.entities.Point, 1);
  assert.equal(r.fileName, 'sample.igs');
});
