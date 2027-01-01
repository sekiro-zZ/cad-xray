---
name: cad-xray
description: Inspect and report on CAD files (STEP/STL/DXF/IGES) WITHOUT installing SolidWorks, FreeCAD or AutoCAD. Use when the user wants to understand, inventory, summarise or "x-ray" CAD files or a folder of them - assembly structure tree with (decoded Chinese) part names, part/solid/face counts, a holes/shafts proxy, units, tolerance and originating software for STEP; triangle count, bounding box, volume, surface area, watertightness and mass estimate for STL; entity/layer/block counts and drawing extents for DXF; entity counts, units and metadata for IGES. STEP also yields a per-part bounding box and a CSV bill of materials (--bom). Produces offline Markdown + HTML + JSON reports in Chinese or English. Trigger on requests like "看看这个 STEP 装配体有哪些零件", "这个 STL 多重/水密吗", "统计这个文件夹里的 CAD 文件", "give me a BOM/structure of this assembly", "x-ray this CAD".
---

# cad-xray

X-ray CAD files with zero dependencies and no CAD kernel. Everything runs locally
and offline; reports contain **relative paths only**, never absolute local paths.

## When to use
The user points at `.step`/`.stp`, `.stl` or `.dxf` files (or a folder containing
them) and wants to know what is inside without opening a CAD package.

## How to run
From this skill's own directory, run the CLI with Node.js (>=18):

```bash
node src/cli.js <files-or-folders...> --out <report-dir> --lang zh
```

Useful flags:
- `--lang zh|en` report language (default `zh`)
- `--density <g/cm3>` material density for STL mass (default `7.85` = steel; `2.7` aluminium, `1.24` PLA)
- `--json` print machine-readable JSON to stdout instead of the summary
- `--no-html` / `--no-md` skip a report format
- `--bom` write a CSV bill of materials (part name, quantity, bounding box) per STEP file
- `--quiet` print only the output directory

Then **read `<report-dir>/report.md`** (or `report.json`) and summarise the
findings for the user. For an assembly, the structure tree and part count are
usually what they care about; for a printed part, volume / mass / watertightness.

## Interpretation notes
- STEP cylindrical-face count is a rough proxy for hole/shaft features, not an exact count.
- STEP per-part bounding box is best-effort (a sub-assembly's box may be partial). Exact solid volume/mass from STEP B-rep needs a CAD kernel; export STL for accurate mass.
- STL mass assumes the model is in millimetres; volume(mm³) × density / 1000 = grams.
- Native `.sldprt/.sldasm/.dwg/.exb` are not parsed by the core reader. Ask the user to export STEP/STL/DXF/IGES first; on Windows with SolidWorks installed, run `solidworks-bridge/Export-SolidWorks.ps1 -Path <file-or-folder> -OutDir <dir> -Format step` to export automatically, then run cad-xray on the output.
- A STEP filename may show mojibake if the exporter dropped its encoding; part names still decode correctly.

## Privacy
Never write absolute local paths, usernames, or real project names into anything
that will be committed or shared. The CLI already uses relative paths in reports.
