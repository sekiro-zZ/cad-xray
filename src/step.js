// STEP (ISO 10303-21) reader — zero dependencies.
// Header, decoded part names, assembly tree, units, tolerance, complexity,
// per-part bounding box (from referenced geometry) and a bill of materials.
// No CAD kernel required. Exact B-rep volume/mass needs a kernel; use STL for that.

const SCHEMA_AP = {
  CONFIG_CONTROL_DESIGN: 'AP203',
  AUTOMOTIVE_DESIGN: 'AP214',
  AP242_MANAGED_MODEL_BASED_3D_ENGINEERING: 'AP242',
  FACETED_BREP: 'AP203',
  MANIFOLD_SURFACE_SHAPE_REPRESENTATION: 'AP203',
};

export function decodeStepString(s) {
  if (s == null) return '';
  let out = '', i = 0;
  while (i < s.length) {
    if (s[i] === "'" && s[i + 1] === "'") { out += "'"; i += 2; continue; }
    if (s[i] === '\\') {
      if (s.startsWith('\\X2\\', i)) {
        const end = s.indexOf('\\X0\\', i + 4); const hex = s.slice(i + 4, end === -1 ? s.length : end);
        for (let k = 0; k + 4 <= hex.length; k += 4) out += String.fromCharCode(parseInt(hex.slice(k, k + 4), 16));
        i = end === -1 ? s.length : end + 4; continue;
      }
      if (s.startsWith('\\X4\\', i)) {
        const end = s.indexOf('\\X0\\', i + 4); const hex = s.slice(i + 4, end === -1 ? s.length : end);
        for (let k = 0; k + 8 <= hex.length; k += 8) out += String.fromCodePoint(parseInt(hex.slice(k, k + 8), 16));
        i = end === -1 ? s.length : end + 4; continue;
      }
      if (s.startsWith('\\X\\', i)) { out += String.fromCharCode(parseInt(s.slice(i + 3, i + 5), 16)); i += 5; continue; }
      if (s.startsWith('\\S\\', i)) { out += String.fromCharCode(s.charCodeAt(i + 3) + 128); i += 4; continue; }
      i += 2; continue;
    }
    out += s[i]; i++;
  }
  return out;
}

function scanStatements(data) {
  const stmts = []; let depth = 0, inStr = false, start = -1;
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    if (inStr) { if (c === "'") { if (data[i + 1] === "'") i++; else inStr = false; } continue; }
    if (c === "'") { inStr = true; if (start < 0) start = i; continue; }
    if (c === '(') { depth++; if (start < 0) start = i; continue; }
    if (c === ')') { depth--; continue; }
    if (c === ';' && depth === 0) { if (start >= 0) stmts.push(data.slice(start, i)); start = -1; continue; }
    if (start < 0 && c !== ' ' && c !== '\n' && c !== '\r' && c !== '\t') start = i;
  }
  return stmts;
}

function splitArgs(s) {
  const args = []; let depth = 0, inStr = false, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { cur += c; if (c === "'") { if (s[i + 1] === "'") cur += s[++i]; else inStr = false; } continue; }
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
  if (tok == null) return null; tok = tok.trim();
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
const refId = (v) => v && v.kind === 'ref' ? v.id : null;
const strVal = (v) => v && v.kind === 'str' ? v.value : (v && v.kind === 'num' ? String(v.value) : '');
const listRefs = (v) => v && v.kind === 'list' ? v.items.map(refId).filter(x => x != null) : [];
const listNums = (v) => v && v.kind === 'list' ? v.items.map(x => x && x.kind === 'num' ? x.value : null) : [];

export function parseStep(buffer) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer);
  const header = text.slice(0, text.indexOf('DATA;') >>> 0 || 2000);
  const fnArgs = splitArgs((header.match(/FILE_NAME\s*\(([\s\S]*?)\)\s*;/) || [])[1] || '').map(parseValue);
  const schema = strVal(parseValue(((header.match(/FILE_SCHEMA\s*\(\s*\(([\s\S]*?)\)\s*\)\s*;/) || [])[1] || '').split(',')[0] || ''));
  const descRaw = (header.match(/FILE_DESCRIPTION\s*\(\s*\(([\s\S]*?)\)/) || [])[1] || '';

  const dataStart = text.indexOf('DATA;');
  const stmts = scanStatements(dataStart >= 0 ? text.slice(dataStart + 5) : text);

  const counts = Object.create(null);
  const products = new Map(), formations = new Map(), pds = new Map();
  const nauo = [], refs = new Map(), points = new Map();
  const pdsToPd = new Map(), sdr = [], srr = [], repRefs = new Map();
  let tolerance = null;

  for (const st of stmts) {
    const m = st.match(/^#(\d+)\s*=\s*([\s\S]*)$/); if (!m) continue;
    const id = +m[1], body = m[2].trim();
    let types = [], argStr = '';
    if (body[0] === '(') { types = [...body.matchAll(/([A-Z_0-9]+)\s*\(/g)].map(x => x[1]); argStr = body; }
    else { const em = body.match(/^([A-Z_0-9]+)\s*\(([\s\S]*)\)$/); if (!em) continue; types = [em[1]]; argStr = em[2]; }
    for (const t of types) counts[t] = (counts[t] || 0) + 1;
    refs.set(id, [...argStr.matchAll(/#(\d+)/g)].map(x => +x[1]));
    const head = types[0];

    if (head === 'CARTESIAN_POINT') {
      const a = splitArgs(argStr).map(parseValue);
      const xyz = listNums(a[1]); if (xyz.length >= 3) points.set(id, xyz.slice(0, 3));
      continue;
    }
    if (head === 'SHAPE_REPRESENTATION' || head === 'ADVANCED_BREP_SHAPE_REPRESENTATION' || head === 'GEOMETRICALLY_BOUNDED_SURFACE_SHAPE_REPRESENTATION' || head === 'FACETED_BREP_SHAPE_REPRESENTATION') {
      repRefs.set(id, refs.get(id)); continue;
    }
    if (!['PRODUCT', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE', 'PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION', 'NEXT_ASSEMBLY_USAGE_OCCURRENCE', 'PRODUCT_DEFINITION_SHAPE', 'SHAPE_DEFINITION_REPRESENTATION', 'SHAPE_REPRESENTATION_RELATIONSHIP', 'UNCERTAINTY_MEASURE_WITH_UNIT'].includes(head)) continue;
    const args = splitArgs(argStr).map(parseValue);
    if (head === 'PRODUCT') products.set(id, strVal(args[0]));
    else if (head === 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE' || head === 'PRODUCT_DEFINITION_FORMATION') formations.set(id, refId(args[2]));
    else if (head === 'PRODUCT_DEFINITION') pds.set(id, refId(args[2]));
    else if (head === 'NEXT_ASSEMBLY_USAGE_OCCURRENCE') nauo.push({ parent: refId(args[3]), child: refId(args[4]) });
    else if (head === 'PRODUCT_DEFINITION_SHAPE') pdsToPd.set(id, refId(args[2]));
    else if (head === 'SHAPE_DEFINITION_REPRESENTATION') sdr.push({ pds: refId(args[0]), sr: refId(args[1]) });
    else if (head === 'SHAPE_REPRESENTATION_RELATIONSHIP') srr.push({ a: refId(args[2]), b: refId(args[3]) });
    else if (head === 'UNCERTAINTY_MEASURE_WITH_UNIT' && tolerance == null) {
      const lv = args[0]; const num = lv && lv.kind === 'typed' ? lv.value : lv;
      if (num && num.kind === 'num') tolerance = num.value;
    }
  }

  // units
  let unit = 'unknown', unitLabel = '未知';
  const si = text.match(/SI_UNIT\s*\(\s*\.([A-Z]*)\.\s*,\s*\.METRE\.\s*\)/);
  if (/\.INCH\./.test(text) || /CONVERSION_BASED_UNIT\s*\(\s*'INCH'/.test(text)) { unit = 'in'; unitLabel = '英寸'; }
  else if (si) {
    const map = { MILLI: ['mm', '毫米'], CENTI: ['cm', '厘米'], MICRO: ['um', '微米'], KILO: ['km', '千米'], '': ['m', '米'] };
    const e = map[si[1]] || ['m', '米(' + si[1] + ')']; unit = e[0]; unitLabel = e[1];
  }

  // assembly tree
  const pdProduct = new Map();
  for (const [pd, form] of pds) pdProduct.set(pd, products.get(formations.get(form)) ?? '(未命名)');
  const childrenOf = new Map(), isChild = new Set();
  for (const { parent, child } of nauo) {
    if (parent == null || child == null) continue;
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push(child); isChild.add(child);
  }
  const roots = [...childrenOf.keys()].filter(pd => !isChild.has(pd));
  function build(pd, seen) {
    const name = pdProduct.get(pd) ?? '(未命名)';
    if (seen.has(pd)) return { name, cyclic: true, children: [] };
    seen.add(pd);
    return { name, children: (childrenOf.get(pd) || []).map(c => build(c, new Set(seen))) };
  }
  const tree = roots.map(r => build(r, new Set()));
  const instanceCount = nauo.filter(e => e.parent != null && e.child != null).length;

  // per-product instance quantity
  const qtyByProduct = new Map();
  for (const { child } of nauo) {
    if (child == null) continue;
    const prod = formations.get(pds.get(child));
    if (prod != null) qtyByProduct.set(prod, (qtyByProduct.get(prod) || 0) + 1);
  }

  // per-part bounding box: PD -> shape reps -> BFS over refs -> CARTESIAN_POINTs
  const repsByPd = new Map();
  const sdrByPds = new Map();
  for (const { pds: p, sr } of sdr) { if (p == null || sr == null) continue; if (!sdrByPds.has(p)) sdrByPds.set(p, []); sdrByPds.get(p).push(sr); }
  const srrByA = new Map();
  for (const { a, b } of srr) { if (a == null || b == null) continue; if (!srrByA.has(a)) srrByA.set(a, []); srrByA.get(a).push(b); }
  function expandRep(sr, acc, seen) {
    if (seen.has(sr)) return; seen.add(sr); acc.push(sr);
    for (const b of srrByA.get(sr) || []) expandRep(b, acc, seen);
  }
  for (const [pdsId, pd] of pdsToPd) {
    if (pd == null) continue;
    if (!repsByPd.has(pd)) repsByPd.set(pd, []);
    const acc = repsByPd.get(pd); const seen = new Set(acc);
    for (const sr of sdrByPds.get(pdsId) || []) expandRep(sr, acc, seen);
  }
  function bboxOfPd(pd) {
    const reps = repsByPd.get(pd); if (!reps || !reps.length) return null;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const visited = new Set(); const stack = [];
    for (const sr of reps) for (const r of refs.get(sr) || []) stack.push(r);
    let n = 0;
    while (stack.length) {
      const id = stack.pop(); if (visited.has(id)) continue; visited.add(id);
      const p = points.get(id);
      if (p) { n++; for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; } continue; }
      for (const r of refs.get(id) || []) if (!visited.has(r)) stack.push(r);
    }
    if (!n) return null;
    return { min, max, size: max.map((v, i) => v - min[i]), pointCount: n };
  }

  const partsDetail = [];
  const byName = new Map();
  for (const [prodId, name] of products) {
    const quantity = qtyByProduct.get(prodId) || 0;
    let bbox = null;
    for (const [pd, form] of pds) if (formations.get(form) === prodId) { const b = bboxOfPd(pd); if (b && (!bbox || b.pointCount > bbox.pointCount)) bbox = b; }
    const detail = { name, quantity, bbox };
    partsDetail.push(detail);
    const g = byName.get(name) || { name, quantity: 0, bbox: null };
    g.quantity += quantity; if (bbox && (!g.bbox || bbox.pointCount > g.bbox.pointCount)) g.bbox = bbox;
    byName.set(name, g);
  }
  const bom = [...byName.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));

  const g = (n) => counts[n] || 0;
  return {
    format: 'STEP', schema, ap: SCHEMA_AP[schema] || schema,
    originatingSystem: strVal(fnArgs[5]), preprocessor: strVal(fnArgs[4]), timestamp: strVal(fnArgs[1]),
    fileName: strVal(fnArgs[0]), fileNameMangled: /\?{2,}/.test(strVal(fnArgs[0])),
    description: strVal(parseValue(descRaw.split(',')[0] || '')),
    unit, unitLabel, tolerance,
    partCount: products.size, instanceCount,
    solidCount: g('MANIFOLD_SOLID_BREP') + g('BREP_WITH_VOIDS'),
    faceCount: g('ADVANCED_FACE'), cylindricalFaces: g('CYLINDRICAL_SURFACE'),
    conicalFaces: g('CONICAL_SURFACE'), toroidalFaces: g('TOROIDAL_SURFACE'),
    circleCount: g('CIRCLE'), pointCount: g('CARTESIAN_POINT'),
    splineCurves: g('B_SPLINE_CURVE_WITH_KNOTS'), splineSurfaces: g('B_SPLINE_SURFACE_WITH_KNOTS'),
    tree, parts: [...products.values()], partsDetail, bom, entityCounts: counts,
  };
}
