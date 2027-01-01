// ASCII DXF reader — zero dependencies.
// Entity counts by type, layers, drawing extents, units, version, block count.
// (Binary DXF is detected and reported as unsupported rather than guessed.)

const INSUNITS = { 0: 'unitless', 1: 'in', 2: 'ft', 3: 'mi', 4: 'mm', 5: 'cm', 6: 'm', 7: 'km', 8: 'us', 9: 'mil', 10: 'yd', 11: 'Angstrom', 12: 'nm', 13: 'um', 14: 'dm', 15: 'dam', 16: 'hm', 17: 'Gm', 18: 'au', 19: 'ly', 20: 'pc' };

function decodeDxfText(s) { return s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); }

export function parseDxf(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const head = buf.slice(0, 32).toString('latin1');
  if (/^AutoCAD Binary DXF/i.test(head)) return { format: 'DXF', unsupported: 'binary DXF' };
  const lines = buf.toString('latin1').split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i].trim(), lines[i + 1]]);

  let section = null, inLayerTable = false, expectLayerName = false;
  const entities = Object.create(null);
  const layers = new Set();
  const header = {};
  let blockCount = 0, entityTotal = 0, lastHeaderVar = null;
  const ext = { min: [null, null, null], max: [null, null, null] };

  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === '0' && val === 'SECTION') { section = pairs[i + 1] && pairs[i + 1][1]; inLayerTable = false; continue; }
    if (code === '0' && val === 'ENDSEC') { section = null; inLayerTable = false; continue; }
    if (code === '0' && val === 'EOF') break;

    if (section === 'HEADER') {
      if (code === '9') lastHeaderVar = val;
      else if (lastHeaderVar === '$INSUNITS' && code === '70') header.insunits = +val;
      else if (lastHeaderVar === '$ACADVER' && code === '1') header.version = val;
      else if (lastHeaderVar === '$EXTMIN' || lastHeaderVar === '$EXTMAX') {
        const t = lastHeaderVar === '$EXTMIN' ? ext.min : ext.max;
        if (code === '10') t[0] = +val; else if (code === '20') t[1] = +val; else if (code === '30') t[2] = +val;
      }
    } else if (section === 'TABLES') {
      if (code === '0' && val === 'TABLE') { inLayerTable = pairs[i + 1] && pairs[i + 1][1] === 'LAYER'; expectLayerName = false; }
      else if (code === '0' && val === 'ENDTAB') { inLayerTable = false; expectLayerName = false; }
      else if (inLayerTable && code === '0' && val === 'LAYER') expectLayerName = true;
      else if (inLayerTable && expectLayerName && code === '2') { layers.add(decodeDxfText(val)); expectLayerName = false; }
    } else if (section === 'BLOCKS') {
      if (code === '0' && val === 'BLOCK') blockCount++;
    } else if (section === 'ENTITIES') {
      if (code === '0') { entities[val] = (entities[val] || 0) + 1; entityTotal++; }
    }
  }

  const hasExt = ext.min[0] != null && ext.max[0] != null;
  const size = hasExt ? ext.max.map((v, i) => v - ext.min[i]) : null;
  return {
    format: 'DXF',
    version: header.version || 'unknown',
    unit: INSUNITS[header.insunits] || 'unknown',
    entityTotal,
    entities,
    layerCount: layers.size,
    layers: [...layers],
    blockCount,
    extents: hasExt ? { min: ext.min, max: ext.max, size } : null,
  };
}
