# SolidWorks Bridge (optional companion)

Export **native SolidWorks files** (`.SLDPRT` / `.SLDASM` / `.SLDDRW`) to open
formats so `cad-xray` (or any tool) can read them.

> The core `cad-xray` reader is zero-dependency and cross-platform, but it cannot
> parse proprietary SolidWorks files. This bridge closes that gap: it drives your
> installed SolidWorks to export STEP / STL / IGES / DXF / PDF, which `cad-xray`
> then inspects.

## Requirements

- **Windows** with **SolidWorks installed** (the bridge uses its COM API).
- Windows PowerShell 5.1+ (the built-in .NET Framework compiler is used; no SDK needed).
- Nothing proprietary is bundled. The script discovers your SolidWorks install
  from the registry and compiles a tiny C# bridge against **your local** interop DLLs.

## Why a C# bridge?

SolidWorks' COM interface is a *dual* interface. PowerShell's default late-binding
(IDispatch) fails to resolve its members and throws
`TYPE_E_ELEMENTNOTFOUND (0x8002802B)` — this looks like "COM is broken" but is not.
Compiling C# against the official `SolidWorks.Interop.sldworks.dll` uses early-bound
vtable calls, which work reliably. The script does this compilation for you at runtime.

## Usage

```powershell
# Export a folder of parts/assemblies to STEP
.\Export-SolidWorks.ps1 -Path "C:\my-parts" -OutDir .\out -Format step -Recurse

# Export one part to STL (for accurate volume/mass)
.\Export-SolidWorks.ps1 -Path ".\bracket.SLDPRT" -OutDir .\out -Format stl

# Then inspect with cad-xray
node ..\src\cli.js .\out --bom
```

| Parameter | Meaning | Default |
| --- | --- | --- |
| `-Path` | a SolidWorks file or folder | (required) |
| `-OutDir` | output directory | `.\sw-export` |
| `-Format` | `step` / `stl` / `igs` / `dxf` / `pdf` | `step` |
| `-Recurse` | recurse subfolders | off |

Output is one line per file: `OK/FAIL  <input>  <output>  <bytes>  <mass>  <volume>`.
SolidWorks is always closed afterwards (even on error).

## Recommended workflow for accurate mass

STEP B-rep volume/mass needs a CAD kernel, so `cad-xray` does not guess it. Instead:

```powershell
.\Export-SolidWorks.ps1 -Path ".\part.SLDPRT" -OutDir .\out -Format stl
node ..\src\cli.js .\out --density 7.85      # steel; 2.7 aluminium, 1.24 PLA
```

`cad-xray` computes volume from the STL mesh and mass = volume × density — accurate
and independent of whether a material is assigned in SolidWorks.

## Notes & limitations

- SolidWorks' own `GetMassProperties` returns ~0 when no material is assigned;
  the STL + density route above is the reliable way to get mass.
- `.SLDDRW` drawings export best to `pdf` or `dxf`; parts/assemblies to `step`/`stl`/`igs`.
- First launch of SolidWorks may take longer; the bridge waits for the interface.
- Keep real CAD files out of git — export to a scratch folder, inspect, share only
  the report (relative paths) if needed.

## 中文简介

把原生 SolidWorks 文件（`.SLDPRT/.SLDASM/.SLDDRW`）批量导出为 STEP/STL/IGES/DXF/PDF，
再交给 cad-xray 解读。需 Windows + 已安装 SolidWorks。脚本从注册表自动定位你的
SolidWorks，现场用官方 interop DLL 编译 C# 桥接（早绑定，避开 PowerShell
late-binding 的 `TYPE_E_ELEMENTNOTFOUND` 问题）。不捆绑任何商业 DLL。

精确质量推荐：先导出 STL，再 `cad-xray --density 7.85` 按密度算质量。
