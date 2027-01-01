#!/usr/bin/env node
// cad-xray CLI — X-ray CAD files without any CAD software installed.
import fs from 'node:fs';
import path from 'node:path';
import { parseStep } from './step.js';
import { parseStl } from './stl.js';
import { parseDxf } from './dxf.js';
import { parseIges } from './iges.js';
import { renderMarkdown, renderHtml, renderBomCsv } from './report.js';

const VERSION = '0.1.0';
const EXT = new Set(['.step', '.stp', '.stl', '.dxf', '.igs', '.iges']);

function help() {
  console.log(`cad-xray v${VERSION} — X-ray your CAD files without installing any CAD software.

Usage:
  cad-xray <files/folders...> [options]

Options:
  --out <dir>      Output directory for reports (default: ./cad-xray-report)
  --lang <zh|en>   Report language (default: zh)
  --density <n>    Material density g/cm³ for STL mass estimate (default: 7.85 = steel)
  --json           Also print JSON to stdout
  --no-html        Skip HTML report
  --no-md          Skip Markdown report
  --bom            Also write a CSV bill of materials per STEP file
  --quiet          Only print the output path
  -h, --help       Show this help

Supported: .step / .stp (assembly tree, parts, units, complexity),
           .stl (geometry, volume, watertightness, mass), .dxf (entities, layers, extents),
           .igs/.iges (entities, units, metadata).
No SolidWorks / FreeCAD / AutoCAD required. Reports use relative paths only.`);
}

function parseArgs(argv) {
  const o = { inputs: [], out: 'cad-xray-report', lang: 'zh', density: 7.85, json: false, html: true, md: true, bom: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--lang') o.lang = argv[++i] === 'en' ? 'en' : 'zh';
    else if (a === '--density') o.density = parseFloat(argv[++i]) || 7.85;
    else if (a === '--json') o.json = true;
    else if (a === '--no-html') o.html = false;
    else if (a === '--no-md') o.md = false;
    else if (a === '--bom') o.bom = true;
    else if (a === '--quiet') o.quiet = true;
    else if (a.startsWith('-')) { console.error('Unknown option: ' + a); process.exit(2); }
    else o.inputs.push(a);
  }
  return o;
}

function collect(inputs) {
  const files = [];
  for (const inp of inputs) {
    const st = fs.statSync(inp, { throwIfNoEntry: false });
    if (!st) { console.error('Not found: ' + inp); continue; }
    if (st.isDirectory()) {
      (function walk(d) {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else if (EXT.has(path.extname(e.name).toLowerCase())) files.push(p);
        }
      })(inp);
    } else if (EXT.has(path.extname(inp).toLowerCase())) files.push(inp);
  }
  return [...new Set(files)].sort();
}

function parseFile(file, density) {
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  try {
    if (ext === '.step' || ext === '.stp') return parseStep(buf);
    if (ext === '.stl') return parseStl(buf, { density });
    if (ext === '.dxf') return parseDxf(buf);
    if (ext === '.igs' || ext === '.iges') return parseIges(buf);
    return { format: ext.slice(1).toUpperCase(), unsupported: ext };
  } catch (e) {
    return { format: ext.slice(1).toUpperCase(), error: e.message };
  }
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help || !o.inputs.length) { help(); process.exit(o.inputs.length ? 0 : 2); }
  const files = collect(o.inputs);
  // relative display paths — never absolute local paths in reports
  const roots = o.inputs.map(i => path.resolve(i));
  const base = roots.length === 1 && fs.statSync(roots[0]).isDirectory() ? roots[0] : null;
  const results = files.map(file => {
    const r = parseFile(file, o.density);
    let name = path.basename(file);
    if (base) name = path.relative(base, file).split(path.sep).join('/');
    return { name, ...r };
  });

  fs.mkdirSync(o.out, { recursive: true });
  const written = [];
  if (o.md) { const p = path.join(o.out, 'report.md'); fs.writeFileSync(p, renderMarkdown(results, { lang: o.lang, version: VERSION })); written.push(p); }
  const jp = path.join(o.out, 'report.json'); fs.writeFileSync(jp, JSON.stringify(results, null, 2)); written.push(jp);
  if (o.html) { const p = path.join(o.out, 'report.html'); fs.writeFileSync(p, renderHtml(results, { lang: o.lang, version: VERSION })); written.push(p); }

  if (o.bom) {
    for (const r of results) {
      if (r.format === 'STEP' && r.bom) {
        const fn = r.name.replace(/[\\/]/g, '_') + '.bom.csv';
        const p = path.join(o.out, fn); fs.writeFileSync(p, renderBomCsv(r)); written.push(p);
      }
    }
  }
  if (o.json) { console.log(JSON.stringify(results, null, 2)); return; }
  if (!o.quiet) {
    const zh = o.lang === 'zh';
    console.log(zh ? `cad-xray · 解析了 ${results.length} 个文件` : `cad-xray · parsed ${results.length} file(s)`);
    for (const r of results) {
      let line;
      if (r.error) line = `✗ ${r.name}: ${r.error}`;
      else if (r.format === 'STEP') line = `✓ ${r.name}  [STEP ${r.ap}] ${r.partCount} ${zh ? '零件' : 'parts'} / ${r.instanceCount} ${zh ? '实例' : 'instances'} / ${r.faceCount} ${zh ? '面' : 'faces'} / ${r.unit}`;
      else if (r.format === 'STL') line = `✓ ${r.name}  [STL] ${r.triangleCount} ${zh ? '三角面' : 'tris'} / ${r.watertight ? (zh ? '水密' : 'watertight') : (zh ? '非水密' : 'open')} / ${r.mass_g.toFixed(2)} g`;
      else if (r.format === 'DXF') line = `✓ ${r.name}  [DXF] ${r.entityTotal} ${zh ? '实体' : 'entities'} / ${r.layerCount} ${zh ? '图层' : 'layers'}`;
      else if (r.format === 'IGES') line = `✓ ${r.name}  [IGES] ${r.entityTotal} ${zh ? '实体' : 'entities'} / ${r.unit}`;
      else line = `• ${r.name}  [${r.format}] ${r.unsupported || ''}`;
      console.log('  ' + line);
    }
    console.log((zh ? '报告已写入: ' : 'Reports written: ') + o.out);
  } else {
    console.log(o.out);
  }
}

main();
