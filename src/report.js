// Report renderers: Markdown / HTML / JSON. Chinese (default) + English.
// Only relative paths / basenames are ever written — never absolute local paths.

const S = {
  zh: {
    title: 'CAD 体检报告', generated: '生成时间', files: '文件数', tool: '工具',
    summary: '汇总', file: '文件', format: '格式', key: '关键指标', unsupported: '不支持',
    encoding: '编码', triangles: '三角面', bbox: '包围盒', area: '表面积', volume: '体积',
    watertight: '水密', yes: '是', no: '否', mass: '质量估算', density: '密度',
    protocol: '协议', origin: '来源软件', unit: '单位', tolerance: '公差',
    parts: '零件数', instances: '装配实例', solids: '实体', faces: '面',
    cyl: '圆柱面(孔/轴≈)', cones: '圆锥面', circles: '圆', points: '点', splines: '样条',
    tree: '装配结构树', entities: '实体总数', layers: '图层', blocks: '块', extents: '图幅范围',
    version: '版本', error: '解析失败', steel: '钢', note: '注',
    massNote: '质量按毫米体积 × 密度估算，默认钢 7.85 g/cm³，可用 --density 调整。',
    cylNote: '圆柱面数量可粗略反映孔/轴类特征多少，仅供参考。',
    empty: '未发现可解析的 CAD 文件（支持 .step/.stp/.stl/.dxf）。',
  },
  en: {
    title: 'CAD X-ray Report', generated: 'Generated', files: 'Files', tool: 'Tool',
    summary: 'Summary', file: 'File', format: 'Format', key: 'Key metrics', unsupported: 'unsupported',
    encoding: 'Encoding', triangles: 'Triangles', bbox: 'Bounding box', area: 'Surface area', volume: 'Volume',
    watertight: 'Watertight', yes: 'yes', no: 'no', mass: 'Mass est.', density: 'density',
    protocol: 'Protocol', origin: 'Origin', unit: 'Unit', tolerance: 'Tolerance',
    parts: 'Parts', instances: 'Instances', solids: 'Solids', faces: 'Faces',
    cyl: 'Cylindrical faces (holes/shafts≈)', cones: 'Conical faces', circles: 'Circles', points: 'Points', splines: 'Splines',
    tree: 'Assembly tree', entities: 'Entities', layers: 'Layers', blocks: 'Blocks', extents: 'Extents',
    version: 'Version', error: 'Parse error', steel: 'steel', note: 'Note',
    massNote: 'Mass = volume(mm³) × density; default steel 7.85 g/cm³, override with --density.',
    cylNote: 'Cylindrical-face count is a rough proxy for hole/shaft features.',
    empty: 'No parseable CAD files found (.step/.stp/.stl/.dxf).',
  },
};

const f = (n, d = 2) => (n == null || Number.isNaN(n)) ? '—' : Number(n.toFixed(d)).toLocaleString('en-US');
const vec = (v, u) => v ? `${f(v[0])} × ${f(v[1])} × ${f(v[2])} ${u}` : '—';

function keyMetric(r, t, lang) {
  if (r.error) return t.error + ': ' + r.error;
  if (r.unsupported) return t.unsupported + ' (' + r.unsupported + ')';
  if (r.format === 'STL') return `${f(r.triangleCount, 0)} ${t.triangles} · ${vec(r.bbox.size, r.assumedUnit)} · ${t.watertight}:${r.watertight ? t.yes : t.no}`;
  if (r.format === 'STEP') return `${r.partCount} ${lang === 'zh' ? '零件' : 'parts'} · ${r.instanceCount} ${lang === 'zh' ? '实例' : 'inst'} · ${r.faceCount} ${lang === 'zh' ? '面' : 'faces'} · ${r.unit}`;
  if (r.format === 'DXF') return `${r.entityTotal} ${lang === 'zh' ? '实体' : 'entities'} · ${r.layerCount} ${lang === 'zh' ? '图层' : 'layers'} · ${r.unit}`;
  if (r.format === 'IGES') return `${r.entityTotal} ${lang === 'zh' ? '实体' : 'entities'} · ${r.unit}`;
  return r.format;
}

function treeLines(node, depth, out) {
  out.push('  '.repeat(depth) + '- ' + node.name + (node.cyclic ? ' (↻)' : ''));
  for (const c of node.children || []) treeLines(c, depth + 1, out);
}

function fileSection(r, t, lang) {
  const L = [];
  L.push(`## ${r.name}  ·  ${r.format || '?'}`);
  if (r.error) { L.push(`> ${t.error}: ${r.error}`); return L; }
  if (r.unsupported) { L.push(`> ${t.unsupported}: ${r.unsupported}`); return L; }
  if (r.format === 'STL') {
    L.push(`- ${t.encoding}: ${r.encoding}`);
    L.push(`- ${t.triangles}: ${f(r.triangleCount, 0)}`);
    L.push(`- ${t.bbox}: ${vec(r.bbox.size, r.assumedUnit)}`);
    L.push(`- ${t.area}: ${f(r.surfaceArea)} ${r.assumedUnit}²`);
    L.push(`- ${t.volume}: ${f(r.volume)} ${r.assumedUnit}³`);
    L.push(`- ${t.watertight}: ${r.watertight ? t.yes : t.no}${r.watertight ? '' : ` (boundary ${r.boundaryEdges}, non-manifold ${r.nonManifoldEdges})`}`);
    L.push(`- ${t.mass}: ${f(r.mass_g)} g  (${t.density} ${r.density_g_cm3} g/cm³, ${t.steel})`);
  } else if (r.format === 'STEP') {
    L.push(`- ${t.protocol}: ${r.ap} · ${t.origin}: ${r.originatingSystem || '—'} · ${t.unit}: ${r.unitLabel || r.unit} · ${t.tolerance}: ${r.tolerance ?? '—'}`);
    L.push(`- ${t.parts}: ${r.partCount} · ${t.instances}: ${r.instanceCount} · ${t.solids}: ${r.solidCount} · ${t.faces}: ${r.faceCount}`);
    L.push(`- ${t.cyl}: ${r.cylindricalFaces} · ${t.cones}: ${r.conicalFaces} · ${t.circles}: ${r.circleCount} · ${t.splines}: ${r.splineCurves + r.splineSurfaces}`);
    if (r.fileNameMangled) L.push(`- ⚠ ${lang === 'zh' ? '文件名在导出时丢失了中文编码（零件名仍可正常解码）' : 'filename lost its encoding on export (part names still decode fine)'}`);
    if (r.tree && r.tree.length) {
      L.push(`\n### ${t.tree}\n`);
      const tl = []; r.tree.forEach(n => treeLines(n, 0, tl)); L.push('```'); L.push(...tl); L.push('```');
    }
  if (r.bom && r.bom.length) {
      L.push('\n### ' + (lang === 'zh' ? '物料清单 (BOM)' : 'Bill of materials') + '\n');
      L.push('| ' + (lang === 'zh' ? '零件' : 'Part') + ' | ' + (lang === 'zh' ? '数量' : 'Qty') + ' | ' + (lang === 'zh' ? '包围盒' : 'Bounding box') + ' (' + r.unit + ') |');
      L.push('| --- | --- | --- |');
      for (const b of r.bom) L.push('| ' + b.name + ' | ' + b.quantity + ' | ' + (b.bbox ? vec(b.bbox.size, '') : '—') + ' |');
    }
  } else if (r.format === 'DXF') {
    L.push(`- ${t.version}: ${r.version} · ${t.unit}: ${r.unit}`);
    L.push(`- ${t.entities}: ${r.entityTotal} · ${t.layers}: ${r.layerCount} · ${t.blocks}: ${r.blockCount}`);
    if (r.extents) L.push(`- ${t.extents}: ${vec(r.extents.size, r.unit)}`);
    const ent = Object.entries(r.entities).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(', ');
    if (ent) L.push(`- ${lang === 'zh' ? '实体明细' : 'entity breakdown'}: ${ent}`);
    if (r.layers.length) L.push(`- ${t.layers}: ${r.layers.join(', ')}`);
  } else if (r.format === 'IGES') {
    L.push(`- ${t.origin}: ${r.originatingSystem || '—'} · ${t.unit}: ${r.unit} · ${lang === 'zh' ? '比例' : 'scale'}: ${r.scale}`);
    L.push(`- ${t.entities}: ${r.entityTotal} · ${lang === 'zh' ? '目录项' : 'directory entries'}: ${r.directoryCount}`);
    const ent = Object.entries(r.entities).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(', ');
    if (ent) L.push(`- ${lang === 'zh' ? '实体明细' : 'entity breakdown'}: ${ent}`);
  }
  return L;
}

export function renderMarkdown(results, { lang = 'zh', version = '0.1.0' } = {}) {
  const t = S[lang] || S.zh;
  const L = [];
  L.push(`# ${t.title} (cad-xray)`);
  L.push(`\n${t.generated}: ${new Date().toISOString()} · ${t.files}: ${results.length} · ${t.tool}: cad-xray v${version}\n`);
  if (!results.length) { L.push(t.empty); return L.join('\n'); }
  L.push(`## ${t.summary}\n`);
  L.push(`| ${t.file} | ${t.format} | ${t.key} |`);
  L.push('| --- | --- | --- |');
  for (const r of results) L.push(`| ${r.name} | ${r.format || '?'} | ${keyMetric(r, t, lang)} |`);
  L.push('');
  results.forEach((r, i) => { L.push(...fileSection(r, t, lang)); L.push(''); });
  L.push(`---\n> ${t.note}: ${t.massNote} ${t.cylNote}`);
  return L.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function treeHtml(node) {
  const kids = (node.children || []).map(treeHtml).join('');
  return `<li>${esc(node.name)}${node.cyclic ? ' ↻' : ''}${kids ? `<ul>${kids}</ul>` : ''}</li>`;
}

export function renderHtml(results, { lang = 'zh', version = '0.1.0' } = {}) {
  const t = S[lang] || S.zh;
  const cards = results.map(r => {
    const body = fileSection(r, t, lang).slice(1).join('\n');
    const tree = r.tree && r.tree.length ? `<h3>${t.tree}</h3><ul class="tree">${r.tree.map(treeHtml).join('')}</ul>` : '';
    const md = body.replace(/^### .*$/gm, '').replace(/```[\s\S]*?```/g, '');
    const rows = md.split('\n').filter(x => x.startsWith('- ')).map(x => `<li>${esc(x.slice(2))}</li>`).join('');
    return `<section class="card"><h2>${esc(r.name)} <span class="fmt">${esc(r.format || '?')}</span></h2><ul>${rows}</ul>${tree}</section>`;
  }).join('');
  const sumRows = results.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.format || '?')}</td><td>${esc(keyMetric(r, t, lang))}</td></tr>`).join('');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t.title} · cad-xray</title>
<style>
:root{--bg:#0f1417;--card:#fffdf8;--ink:#1a2226;--mut:#5b6b72;--acc:#1757c9;--line:#d8dee1}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:920px;margin:0 auto;padding:32px 20px}
header{color:#e9edef;margin-bottom:24px}header h1{margin:0 0 4px;font-size:26px}header p{margin:0;color:#9fb0b8;font-size:13px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:8px;overflow:hidden;margin-bottom:24px}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);font-size:14px}th{background:#eef1f3;color:var(--mut);font-weight:600}
.card{background:var(--card);border-radius:8px;padding:18px 22px;margin-bottom:16px}
.card h2{margin:0 0 10px;font-size:18px}.fmt{color:var(--acc);font-size:13px;font-weight:600}
.card ul{margin:6px 0;padding-left:20px}.card li{margin:2px 0}
h3{margin:14px 0 6px;font-size:14px;color:var(--mut)}
ul.tree,ul.tree ul{list-style:none;padding-left:18px;border-left:1px dashed var(--line)}ul.tree{padding-left:4px;border:0}
ul.tree li{margin:3px 0;position:relative}
footer{color:#7d8d95;font-size:12px;margin-top:20px}
</style></head><body><div class="wrap">
<header><h1>${t.title}</h1><p>${t.generated}: ${new Date().toISOString()} · ${t.files}: ${results.length} · cad-xray v${version}</p></header>
<table><thead><tr><th>${t.file}</th><th>${t.format}</th><th>${t.key}</th></tr></thead><tbody>${sumRows}</tbody></table>
${cards}
<footer>${t.note}: ${t.massNote} ${t.cylNote}</footer>
</div></body></html>`;
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };

// CSV bill of materials for a STEP result. BOM-prefixed for Excel Chinese compatibility.
export function renderBomCsv(r) {
  const u = r.unit || '';
  const rows = [['零件名称', '数量', '长', '宽', '高', '单位']];
  for (const b of r.bom || []) {
    const sz = b.bbox ? b.bbox.size.map(v => Number(v.toFixed(3))) : ['', '', ''];
    rows.push([b.name, b.quantity, ...sz, u]);
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
