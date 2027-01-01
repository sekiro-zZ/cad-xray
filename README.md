# cad-xray

> **X-ray your CAD files — without installing any CAD software.**
> 不装 SolidWorks / FreeCAD / AutoCAD，直接看懂你硬盘里的 CAD 文件。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D18-339933)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen)

`cad-xray` is a **zero-dependency** command-line tool **and agent skill** that reads
`STEP`, `STL`, `DXF` and `IGES` files and produces a human-readable report —
assembly structure tree (with decoded Chinese part names), per-part bounding box,
a CSV bill of materials, part / solid / face counts, a holes/shafts proxy, units,
tolerance, geometry, volume, mass and watertightness —
in **Chinese or English**, as Markdown + HTML + JSON.

It runs **fully offline**. No CAD kernel, no COM automation, no cloud, no account.

---

## Why this exists

Almost every "AI + CAD" tool today teaches an agent to **drive SolidWorks to model
new parts** — which requires SolidWorks installed, a working COM bridge, and a
license. But a much more common need is the opposite:

> *"I already have a folder full of CAD files. What's inside them?"*

There was no lightweight, agent-friendly way to answer that without opening a CAD
package. `cad-xray` fills that gap: point it at files, get a report.

## Features

- **STEP** (`.step` / `.stp`, AP203 / AP214 / AP242): assembly **structure tree**,
  part names (decodes `\X2\` Unicode escapes → 中文), part & instance counts,
  solid / face / cylindrical-face counts, units, tolerance, originating software,
  **per-part bounding box** and a **CSV bill of materials** (`--bom`).
- **STL** (binary + ASCII): triangle count, bounding box, surface area, signed
  **volume**, **watertightness** (manifold edge check), **mass estimate** from density.
- **DXF** (ASCII): entity counts by type, layers, blocks, drawing extents, units, version.
- **IGES** (`.igs` / `.iges`): entity counts by type, units, scale, originating system, author/org.
- **Reports**: Markdown, self-contained HTML, and machine-readable JSON.
- **Agent skill**: ships a `SKILL.md` so Claude Code / Codex / Cursor etc. can run it.
- **Privacy-first**: reports use **relative paths only**; nothing leaves your machine.

## Quick start

```bash
# one-off, no install
npx cad-xray ./my-cad-folder --out report

# or clone
git clone https://github.com/sekiro-zZ/cad-xray.git
cd cad-xray
node src/cli.js examples --out report      # try the bundled samples
```

Open `report/report.html` in a browser, or read `report/report.md`.

### As an agent skill

```bash
npx skills add sekiro-zZ/cad-xray
```

Then just ask your agent: *"看看这个 STEP 装配体有哪些零件"* or *"x-ray this folder"*.

## Example output

Running `cad-xray examples` (the bundled synthetic samples) produces:

```text
cad-xray · 解析了 4 个文件
  ✓ bracket.step  [STEP AP242] 3 零件 / 2 实例 / 1 面 / mm
  ✓ cube.stl      [STL] 12 三角面 / 水密 / 7.85 g
  ✓ plate.dxf     [DXF] 7 实体 / 3 图层
  ✓ sample.igs    [IGES] 3 实体 / mm
```

`report.md` (excerpt):

```markdown
## bracket.step  ·  STEP
- 协议: AP242 · 来源软件: cad-xray sample · 单位: 毫米 · 公差: 0.00001
- 零件数: 3 · 装配实例: 2 · 实体: 1 · 面: 1
- 圆柱面(孔/轴≈): 2 · 圆锥面: 0 · 圆: 2 · 样条: 0

### 装配结构树
- Bracket Assembly
  - Base Plate
  - Arm

## cube.stl  ·  STL
- 三角面: 12
- 包围盒: 10 × 10 × 10 mm
- 表面积: 600 mm²
- 体积: 1,000 mm³
- 水密: 是
- 质量估算: 7.85 g  (密度 7.85 g/cm³, 钢)
```

## Options

| Flag | Meaning | Default |
| --- | --- | --- |
| `--out <dir>` | report output directory | `./cad-xray-report` |
| `--lang <zh\|en>` | report language | `zh` |
| `--density <n>` | STL material density (g/cm³) | `7.85` (steel) |
| `--json` | print JSON to stdout | off |
| `--no-html` / `--no-md` | skip a report format | both on |
| `--bom` | write a CSV bill of materials per STEP file | off |
| `--quiet` | print only the output dir | off |

Common densities: steel `7.85`, aluminium `2.7`, PLA `1.24`, ABS `1.04`, resin `1.1`.

## Supported formats

| Format | Read | Notes |
| --- | --- | --- |
| STEP `.step/.stp` | ✅ | AP203/AP214/AP242; assembly tree + metrics |
| STL `.stl` | ✅ | binary & ASCII; geometry + mass |
| DXF `.dxf` | ✅ | ASCII; entities/layers/extents |
| DXF (binary) | ⚠️ | detected, reported as unsupported |
| IGES `.igs/.iges` | ✅ | entities, units, metadata |
| SLDPRT / SLDDRW / DWG / EXB | ❌ | proprietary — export to STEP/STL/DXF first |

## Limitations (read me)

- **Not a CAD kernel.** It reads file structure and tessellated geometry; it does
  not reconstruct B-rep or evaluate features exactly.
- **Cylindrical-face count ≈ holes/shafts**, a heuristic, not an exact feature count.
- **STL mass assumes millimetres.** `mass(g) = volume(mm³) × density / 1000`.
- **Exact solid volume/mass from STEP B-rep needs a CAD kernel** and is not computed;
  export STL for accurate mass. Per-part **bounding box** is computed (best-effort;
  a sub-assembly's box may be partial).
- **Native SolidWorks / AutoCAD / CAXA files are not parsed.** Export an open
  format (STEP for structure, STL for geometry, DXF for 2D) first.
- A STEP **filename** may appear garbled if the exporter dropped its encoding;
  **part names still decode correctly** from `\X2\` escapes.

## Native SolidWorks files

The core reader stays zero-dependency and cross-platform, so it does not parse
proprietary `.SLDPRT/.SLDASM/.SLDDRW`. On Windows with SolidWorks installed, the
optional [`solidworks-bridge/`](solidworks-bridge/) drives SolidWorks to export them:

```powershell
.\solidworks-bridge\Export-SolidWorks.ps1 -Path "C:\parts" -OutDir .\out -Format stl -Recurse
node src/cli.js .\out --density 7.85 --bom
```

See [`solidworks-bridge/README.md`](solidworks-bridge/README.md) for details.

## Privacy

`cad-xray` runs entirely on your machine, offline. Reports contain **relative
paths only** — never absolute local paths or usernames. The repo's `.gitignore`
blocks real CAD files; only synthetic samples under `examples/` are tracked.

## Roadmap

- [x] IGES read support
- [x] Per-part bounding box from STEP geometry
- [x] BOM export (CSV) with instance quantities
- [x] Native SolidWorks export bridge ([`solidworks-bridge/`](solidworks-bridge/), Windows + SolidWorks)
- [ ] Exact per-part solid volume/mass from STEP (needs a CAD kernel — use STL meanwhile)
- [ ] Thumbnail contact sheet (via OS shell, optional)
- [ ] GitHub Action: report on CAD files in a PR

## Development

```bash
node --test test/      # run the test suite (5 tests, no deps)
node src/cli.js examples --out report
```

Contributions welcome. Please keep it **zero-dependency** and **offline**.

## License

[MIT](LICENSE) © cad-xray contributors

---

## 中文说明

**cad-xray** 是一个零依赖的命令行工具 + AI 助手技能，能在**不安装任何 CAD 软件**的
情况下读取 `STEP / STL / DXF / IGES` 文件，生成中文体检报告：

- **STEP 装配体**：还原带中文名的零件结构树、零件数 / 装配实例数 / 实体 / 面 /
  圆柱面（孔轴近似）数量、单位、公差、导出软件。
- **STL**：三角面数、包围盒、表面积、体积、是否水密、按密度估算质量。
- **DXF**：实体分类计数、图层、块、图幅范围、单位、版本。
- **IGES**：实体分类计数、单位、比例、来源软件、作者/组织。
- **STEP 每零件包围盒** + `--bom` 导出带数量的 **CSV 物料清单**。

报告输出 Markdown + HTML + JSON，**完全离线**，只用相对路径，不泄露本机隐私。

```bash
npx cad-xray ./我的CAD文件夹 --out report --lang zh
```

**局限**：不是 CAD 内核，不重建 B-rep；圆柱面数量只是孔轴特征的近似；STL 质量按毫米
体积估算；原生 `.sldprt/.dwg/.exb` 需先导出为 STEP/STL/DXF。

详见上方英文各节。许可证 MIT。
