// STL reader (binary + ASCII) — zero dependencies.
// Triangle count, bounding box, surface area, signed volume, watertightness,
// and an optional mass estimate from material density.

function triMetrics(tris) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let vol6 = 0, area2 = 0;
  const edges = new Map();
  const key = (p) => p.map(v => Math.round(v * 1e5) / 1e5).join(',');
  for (const [a, b, c] of tris) {
    for (const p of [a, b, c]) for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; }
    // signed volume of tetrahedron (origin, a, b, c) * 6
    vol6 += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    area2 += Math.sqrt(cx * cx + cy * cy + cz * cz);
    const ka = key(a), kb = key(b), kc = key(c);
    for (const [p, q] of [[ka, kb], [kb, kc], [kc, ka]]) {
      const e = p < q ? p + '|' + q : q + '|' + p;
      edges.set(e, (edges.get(e) || 0) + 1);
    }
  }
  let boundary = 0, nonManifold = 0;
  for (const n of edges.values()) { if (n === 1) boundary++; else if (n > 2) nonManifold++; }
  const volume = Math.abs(vol6) / 6;
  return {
    triangleCount: tris.length,
    bbox: { min, max, size: max.map((v, i) => v - min[i]) },
    surfaceArea: area2 / 2,
    volume,
    watertight: boundary === 0 && nonManifold === 0,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
  };
}

function parseBinary(buf) {
  const n = buf.readUInt32LE(80);
  const tris = [];
  let off = 84;
  for (let i = 0; i < n; i++) {
    const v = [];
    for (let k = 0; k < 3; k++) { const b = off + 12 + k * 12; v.push([buf.readFloatLE(b), buf.readFloatLE(b + 4), buf.readFloatLE(b + 8)]); }
    tris.push(v); off += 50;
  }
  return tris;
}

function parseAscii(text) {
  const tris = []; let cur = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/i);
    if (m) { cur.push([+m[1], +m[2], +m[3]]); if (cur.length === 3) { tris.push(cur); cur = []; } }
  }
  return tris;
}

export function parseStl(buffer, { density = 7.85 } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let tris, encoding;
  const n = buf.length >= 84 ? buf.readUInt32LE(80) : 0;
  if (buf.length === 84 + 50 * n && n > 0) { tris = parseBinary(buf); encoding = 'binary'; }
  else { tris = parseAscii(buf.toString('latin1')); encoding = 'ascii'; }
  const m = triMetrics(tris);
  const volumeCm3 = m.volume / 1000; // assume mm
  return {
    format: 'STL', encoding, ...m,
    assumedUnit: 'mm',
    density_g_cm3: density,
    mass_g: volumeCm3 * density,
  };
}
