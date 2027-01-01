// IGES (.igs/.iges) reader — zero dependencies.
// IGES is a fixed 80-column card file: Start(S)/Global(G)/Directory(D)/Parameter(P)/Terminate(T).
// We read the Global metadata (Hollerith strings) and count Directory entities by type.
// No geometry kernel: structure + metadata, like the STEP reader.

const ENTITY_NAMES = {
  100: 'Circular arc', 102: 'Composite curve', 104: 'Conic arc', 106: 'Copious data',
  108: 'Plane', 110: 'Line', 112: 'Parametric spline curve', 114: 'Parametric spline surface',
  116: 'Point', 118: 'Ruled surface', 120: 'Surface of revolution', 122: 'Tabulated cylinder',
  124: 'Transformation matrix', 126: 'Rational B-spline curve', 128: 'Rational B-spline surface',
  130: 'Offset curve', 132: 'Connect point', 134: 'Node', 136: 'Finite element',
  140: 'Offset surface', 142: 'Curve on surface', 144: 'Trimmed surface',
  186: 'Manifold solid B-rep', 202: 'Angular dimension', 212: 'General note',
  218: 'Ordinate dimension', 308: 'Subfigure definition', 314: 'Color definition',
  402: 'Associativity group', 406: 'Property', 410: 'View', 420: 'Associativity instance',
  502: 'Vertex list', 504: 'Edge list', 508: 'Loop', 510: 'Face', 514: 'Shell',
};
const UNIT_NAMES = { INCH: 'in', MM: 'mm', M: 'm', CM: 'cm', FT: 'ft', MI: 'mi', UM: 'um', KM: 'km', MIL: 'mil', YD: 'yd', NM: 'nm', DM: 'dm', DAM: 'dam', HM: 'hm', GM: 'Gm', ANGSTROM: 'Angstrom', AU: 'au', LY: 'ly', PC: 'pc' };
const UNIT_FLAG = { 1: 'in', 2: 'mm' };

function readHollerith(s, i) {
  let j = i; while (j < s.length && /[0-9]/.test(s[j])) j++;
  if (j === i || s[j] !== 'H') return null;
  const n = parseInt(s.slice(i, j), 10); j++;
  return { value: s.slice(j, j + n), next: j + n };
}

// Parse the Global section into a parameter array (1-indexed conceptually; array is 0-indexed).
function parseGlobal(g) {
  const first = readHollerith(g, 0);
  const pd = first ? first.value : ',';
  let i = first ? first.next : 0;
  if (g[i] === pd) i++;
  const second = readHollerith(g, i);
  const rd = second ? second.value : ';';
  i = second ? second.next : i;
  const params = [pd, rd];
  while (i < g.length) {
    if (g[i] === pd) { i++; continue; }
    if (g[i] === rd) break;
    if (/[0-9]/.test(g[i])) {
      const h = readHollerith(g, i);
      if (h) { params.push(h.value); i = h.next; continue; }
    }
    let j = i; while (j < g.length && g[j] !== pd && g[j] !== rd) j++;
    params.push(g.slice(i, j).trim()); i = j;
  }
  return params;
}

export function parseIges(buffer) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer);
  const lines = text.split(/\r?\n/).filter(l => l.length >= 73);
  const sections = { S: [], G: [], D: [], P: [], T: [] };
  for (const line of lines) {
    const sec = line[72];
    if (sections[sec]) sections[sec].push(line.slice(0, 72));
  }
  if (!sections.G.length && !sections.D.length) return { format: 'IGES', unsupported: 'not a valid IGES card file' };

  const g = parseGlobal(sections.G.join('').replace(/\s+$/, ''));
  // global params are 1-indexed in the spec; array index = field - 1
  const P = (n) => g[n - 1] ?? '';
  const unitsName = P(15).toUpperCase();
  const unit = UNIT_NAMES[unitsName] || UNIT_FLAG[+P(14)] || 'unknown';

  // Directory entries: 2 records each; entity type in cols 1-8 of the first record.
  const entities = Object.create(null);
  let entityTotal = 0;
  for (let i = 0; i + 1 < sections.D.length; i += 2) {
    const t = parseInt(sections.D[i].slice(0, 8).trim(), 10);
    if (!Number.isNaN(t)) { const name = ENTITY_NAMES[t] || ('Type ' + t); entities[name] = (entities[name] || 0) + 1; entityTotal++; }
  }

  return {
    format: 'IGES',
    fileName: P(4),
    originatingSystem: P(5),
    preprocessor: P(6),
    author: P(21),
    organization: P(22),
    scale: parseFloat(P(13)) || 1,
    unit,
    unitsName: unitsName || null,
    entityTotal,
    entities,
    directoryCount: Math.floor(sections.D.length / 2),
    startLines: sections.S.length,
  };
}
