// STEP (ISO 10303-21) reader — zero dependencies.
// Extracts header, decoded part names, assembly structure tree, units,
// tolerance and geometric-complexity metrics. No CAD kernel required.

const SCHEMA_AP = {
  CONFIG_CONTROL_DESIGN: 'AP203',
  AUTOMOTIVE_DESIGN: 'AP214',
  AP242_MANAGED_MODEL_BASED_3D_ENGINEERING: 'AP242',
  FACETED_BREP: 'AP203',
  MANIFOLD_SURFACE_SHAPE_REPRESENTATION: 'AP203',
};

// Decode ISO 10303-21 string escapes (\X2\ UTF-16, \X4\ UTF-32, \X\ byte, \S\, doubled quote).
export function decodeStepString(s) {
  if (s == null) return '';
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === "'" && s[i + 1] === "'") { out += "'"; i += 2; continue; }
    if (s[i] === '\\') {
      if (s.startsWith('\\X2\\', i)) {
        const end = s.indexOf('\\X0\\', i + 4);
        const hex = s.slice(i + 4, end === -1 ? s.length : end);
        for (let k = 0; k + 4 <= hex.length; k += 4) out += String.fromCharCode(parseInt(hex.slice(k, k + 4), 16));
        i = end === -1 ? s.length : end + 4; continue;
      }
      if (s.startsWith('\\X4\\', i)) {
        const end = s.indexOf('\\X0\\', i + 4);
        const hex = s.slice(i + 4, end === -1 ? s.length : end);
        for (let k = 0; k + 8 <= hex.length; k += 8) out += String.fromCodePoint(parseInt(hex.slice(k, k + 8), 16));
        i = end === -1 ? s.length : end + 4; continue;
      }
      if (s.startsWith('\\X\\', i)) { out += String.fromCharCode(parseInt(s.slice(i + 3, i + 5), 16)); i += 5; continue; }
      if (s.startsWith('\\S\\', i)) { out += String.fromCharCode(s.charCodeAt(i + 3) + 128); i += 4; continue; }
      i += 2; continue; // unknown escape: drop backslash + next char
    }
    out += s[i]; i++;
  }
  return out;
}

// Split the DATA section into top-level statements, respecting quotes and nested parens.
function scanStatements(data) {
  const stmts = [];
  let depth = 0, inStr = false, start = -1;
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    if (inStr) {
      if (c === "'") { if (data[i + 1] === "'") { i++; } else inStr = false; }
      continue;
    }
    if (c === "'") { inStr = true; if (start < 0) start = i; continue; }
    if (c === '(') { depth++; if (start < 0) start = i; continue; }
    if (c === ')') { depth--; continue; }
    if (c === ';' && depth === 0) { if (start >= 0) stmts.push(data.slice(start, i)); start = -1; continue; }
    if (start < 0 && c !== ' ' && c !== '\n' && c !== '\r' && c !== '\t') start = i;
  }
  return stmts;
}

// Split a parenthesised argument string on top-level commas.
function splitArgs(s) {
  const args = []; let depth = 0, inStr = false, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { cur += c; if (c === "'") { if (s[i + 1] === "'") { cur += s[++i]; } else inStr = false; } continue; }
    if (c === "'") { inStr = true; cur += c; continue; }
    if (c === '(') { depth++; cur += c; continue; }
    if (c === ')') { depth--; cur += c; continue; }
    if (c === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function parseValue(tok) {
  if (tok == null) return null;
  tok = tok.trim();
  if (tok === '$' || tok === '*') return { kind: tok === '$' ? 'unset' : 'derived' };
  if (tok[0] === '#') return { kind: 'ref', id: parseInt(tok.slice(1), 10) };
  if (tok[0] === "'") return { kind: 'str', value: decodeStepString(tok.slice(1, -1)) };
  if (tok[0] === '.') return { kind: 'enum', value: tok.slice(1, -1) };
  if (tok[0] === '(') return { kind: 'list', items: splitArgs(tok.slice(1, -1)).map(parseValue) };
  const fn = tok.match(/^([A-Z_0-9]+)\s*\(([\s\S]*)\)$/);
  if (fn) return { kind: 'typed', name: fn[1], value: parseValue(fn[2]) };
  const n = Number(tok);
  if (!Number.isNaN(n)) return { kind: 'num', value: n };
  return { kind: 'raw', value: tok };
}

function refId(v) { return v && v.kind === 'ref' ? v.id : null; }
function strVal(v) { return v && v.kind === 'str' ? v.value : (v && v.kind === 'num' ? String(v.value) : ''); }

export function parseStep(buffer) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer);
  const header = text.slice(0, text.indexOf('DATA;') >>> 0 || 2000);
  const fileName = (header.match(/FILE_NAME\s*\(([\s\S]*?)\)\s*;/) || [])[1] || '';
  const fnArgs = splitArgs(fileName).map(parseValue);
  const schemaRaw = (header.match(/FILE_SCHEMA\s*\(\s*\(([\s\S]*?)\)\s*\)\s*;/) || [])[1] || '';
  const schema = strVal(parseValue(schemaRaw.split(',')[0] || ''));
  const descRaw = (header.match(/FILE_DESCRIPTION\s*\(\s*\(([\s\S]*?)\)/) || [])[1] || '';

  const dataStart = text.indexOf('DATA;');
  const data = dataStart >= 0 ? text.slice(dataStart + 5) : text;
  const stmts = scanStatements(data);

  const counts = Object.create(null);
  const products = new Map();
  const formations = new Map();
  const pds = new Map();
  const nauo = [];
  let tolerance = null;

  for (const st of stmts) {
    const m = st.match(/^#(\d+)\s*=\s*([\s\S]*)$/);
    if (!m) continue;
    const body = m[2].trim();
    let types = [], argStr = '';
    if (body[0] === '(') { // complex entity instance
      types = [...body.matchAll(/([A-Z_0-9]+)\s*\(/g)].map(x => x[1]);
      argStr = body;
    } else {
      const em = body.match(/^([A-Z_0-9]+)\s*\(([\s\S]*)\)$/);
      if (!em) continue;
      types = [em[1]]; argStr = em[2];
    }
    for (const t of types) counts[t] = (counts[t] || 0) + 1;
    const head = types[0];
    const args = splitArgs(argStr).map(parseValue);

    if (head === 'PRODUCT') products.set(+m[1], strVal(args[0]));
    else if (head === 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE' || head === 'PRODUCT_DEFINITION_FORMATION') formations.set(+m[1], refId(args[2]));
    else if (head === 'PRODUCT_DEFINITION') pds.set(+m[1], refId(args[2]));
    else if (head === 'NEXT_ASSEMBLY_USAGE_OCCURRENCE') nauo.push({ parent: refId(args[3]), child: refId(args[4]) });
    else if (head === 'UNCERTAINTY_MEASURE_WITH_UNIT' && tolerance == null) {
      const lv = args[0]; const num = lv && lv.kind === 'typed' ? lv.value : lv;
      if (num && num.kind === 'num') tolerance = num.value;
    }
  }

  // units
  let unit = 'unknown', unitLabel = '未知';
  const si = text.match(/SI_UNIT\s*\(\s*\.([A-Z]+)\.\s*,\s*\.METRE\.\s*\)/);
  if (/\.INCH\./.test(text) || /CONVERSION_BASED_UNIT\s*\(\s*'INCH'/.test(text)) { unit = 'in'; unitLabel = '英寸'; }
  else if (si) {
    const pre = si[1];
    const map = { MILLI: ['mm', '毫米'], CENTI: ['cm', '厘米'], MICRO: ['um', '微米'], KILO: ['km', '千米'] };
    if (map[pre]) { unit = map[pre][0]; unitLabel = map[pre][1]; }
    else if (pre === '') { unit = 'm'; unitLabel = '米'; }
    else { unit = 'm'; unitLabel = '米(' + pre + ')'; }
  }

  // assembly tree
  const pdProduct = new Map();
  for (const [pd, form] of pds) pdProduct.set(pd, products.get(formations.get(form)) ?? '(未命名)');
  const childrenOf = new Map();
  const isChild = new Set();
  for (const { parent, child } of nauo) {
    if (parent == null || child == null) continue;
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push(child);
    isChild.add(child);
  }
  const roots = [...childrenOf.keys()].filter(pd => !isChild.has(pd));
  function build(pd, seen) {
    const name = pdProduct.get(pd) ?? '(未命名)';
    if (seen.has(pd)) return { name, cyclic: true, children: [] };
    seen.add(pd);
    const kids = (childrenOf.get(pd) || []).map(c => build(c, new Set(seen)));
    return { name, children: kids };
  }
  const tree = roots.map(r => build(r, new Set()));
  const instanceCount = nauo.filter(e => e.parent != null && e.child != null).length;

  const g = (n) => counts[n] || 0;
  return {
    format: 'STEP',
    schema, ap: SCHEMA_AP[schema] || schema,
    originatingSystem: strVal(fnArgs[5]),
    preprocessor: strVal(fnArgs[4]),
    timestamp: strVal(fnArgs[1]),
    fileName: strVal(fnArgs[0]),
    fileNameMangled: /\?{2,}/.test(strVal(fnArgs[0])),
    description: strVal(parseValue(descRaw.split(',')[0] || '')),
    unit, unitLabel, tolerance,
    partCount: products.size,
    instanceCount,
    solidCount: g('MANIFOLD_SOLID_BREP') + g('BREP_WITH_VOIDS'),
    faceCount: g('ADVANCED_FACE'),
    cylindricalFaces: g('CYLINDRICAL_SURFACE'),
    conicalFaces: g('CONICAL_SURFACE'),
    toroidalFaces: g('TOROIDAL_SURFACE'),
    circleCount: g('CIRCLE'),
    pointCount: g('CARTESIAN_POINT'),
    splineCurves: g('B_SPLINE_CURVE_WITH_KNOTS'),
    splineSurfaces: g('B_SPLINE_SURFACE_WITH_KNOTS'),
    tree,
    parts: [...products.values()],
    entityCounts: counts,
  };
}
