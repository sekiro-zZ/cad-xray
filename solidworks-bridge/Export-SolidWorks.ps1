<#
.SYNOPSIS
  Export native SolidWorks files (.SLDPRT/.SLDASM/.SLDDRW) to open formats
  (STEP/STL/IGES/DXF/PDF) so cad-xray (or any tool) can read them.

.DESCRIPTION
  Companion bridge for cad-xray. Drives SolidWorks through its official COM
  interop (early-bound C#), which is reliable where PowerShell late-binding
  fails with TYPE_E_ELEMENTNOTFOUND. Discovers your local SolidWorks install
  from the registry and compiles a tiny C# bridge against its interop DLLs.
  Nothing proprietary is bundled; you must have SolidWorks installed.

  Workflow:  Export-SolidWorks.ps1  ->  open files  ->  cad-xray ./out --bom

.PARAMETER Path
  A SolidWorks file or a folder containing them.

.PARAMETER OutDir
  Output directory for exported files (default: .\sw-export).

.PARAMETER Format
  step | stl | igs | dxf | pdf  (default: step)

.PARAMETER Recurse
  Recurse into subfolders when Path is a folder.

.EXAMPLE
  .\Export-SolidWorks.ps1 -Path "C:\parts" -OutDir .\out -Format step -Recurse
  node ..\src\cli.js .\out --bom
#>
param(
  [Parameter(Mandatory=$true)][string]$Path,
  [string]$OutDir = ".\sw-export",
  [ValidateSet('step','stl','igs','dxf','pdf')][string]$Format = 'step',
  [switch]$Recurse
)
$ErrorActionPreference = 'Stop'

# --- discover SolidWorks install from registry (no hardcoded paths) ---
$clsid = (Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\SldWorks.Application\CLSID' -ErrorAction SilentlyContinue).'(default)'
if (-not $clsid) { throw "SolidWorks COM class not registered. Is SolidWorks installed?" }
$exe = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\CLSID\$clsid\LocalServer32" -ErrorAction SilentlyContinue).'(default)'
if (-not $exe) { throw "Cannot locate SolidWorks executable from registry." }
$exe = $exe.Trim('"')
$swDir = Split-Path $exe
$dllSld = Join-Path $swDir 'SolidWorks.Interop.sldworks.dll'
$dllConst = Join-Path $swDir 'SolidWorks.Interop.swconst.dll'
if (-not (Test-Path $dllSld)) { throw "Interop DLL not found: $dllSld" }
Write-Host "SolidWorks: $swDir"

# --- collect input files ---
$exts = '.sldprt','.sldasm','.slddrw'
$files = @()
if (Test-Path $Path -PathType Container) {
  $opt = @{}; if ($Recurse) { $opt.Recurse = $true }
  $files = Get-ChildItem -Path $Path -File @opt | Where-Object { $exts -contains $_.Extension.ToLower() } | ForEach-Object { $_.FullName }
} else {
  $files = @((Resolve-Path $Path).Path)
}
if (-not $files -or $files.Count -eq 0) { throw "No SolidWorks files found at: $Path" }
$OutDir = (New-Item -ItemType Directory -Force -Path $OutDir).FullName
Write-Host ("Exporting {0} file(s) to {1} as {2}" -f $files.Count, $OutDir, $Format)

# --- C# bridge (early-bound interop; reliable COM) ---
$cs = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using SolidWorks.Interop.sldworks;
using SolidWorks.Interop.swconst;
public static class SwBridge {
  public static int Run(string[] files, string outDir, string format) {
    ISldWorks sw = null; int ok = 0;
    try {
      try { sw = (ISldWorks)Marshal.GetActiveObject("SldWorks.Application"); }
      catch { sw = (ISldWorks)Activator.CreateInstance(Type.GetTypeFromProgID("SldWorks.Application")); }
      sw.Visible = true;
      foreach (var file in files) {
        ModelDoc2 model = null;
        try {
          string e = Path.GetExtension(file).ToLower();
          int type = e == ".sldasm" ? (int)swDocumentTypes_e.swDocASSEMBLY
                   : e == ".slddrw" ? (int)swDocumentTypes_e.swDocDRAWING
                   : (int)swDocumentTypes_e.swDocPART;
          int errors = 0, warnings = 0;
          model = sw.OpenDoc6(file, type, (int)swOpenDocOptions_e.swOpenDocOptions_Silent, "", ref errors, ref warnings);
          if (model == null) { Console.WriteLine("FAIL\t" + file + "\topen errors=" + errors); continue; }
          string outp = Path.Combine(outDir, Path.GetFileNameWithoutExtension(file) + "." + format);
          model.SaveAs3(outp, 0, (int)swSaveAsOptions_e.swSaveAsOptions_Silent);
          bool exists = File.Exists(outp);
          string mass = "", vol = "";
          try { var mp = model.GetMassProperties() as double[]; if (mp != null && mp.Length >= 2) { mass = mp[0].ToString("R"); vol = mp[1].ToString("R"); } } catch {}
          Console.WriteLine((exists ? "OK" : "FAIL") + "\t" + file + "\t" + outp + "\t" + (exists ? new FileInfo(outp).Length : 0) + "\t" + mass + "\t" + vol);
          if (exists) ok++;
        } catch (Exception ex) { Console.WriteLine("FAIL\t" + file + "\t" + ex.Message); }
        finally { if (model != null) { try { sw.CloseDoc(model.GetTitle()); } catch {} } }
      }
      return ok;
    } finally {
      if (sw != null) { try { sw.CloseAllDocuments(true); } catch {} try { sw.ExitApp(); } catch {} }
    }
  }
}
"@
# Pre-load interop assemblies + resolve handler so the in-memory bridge can bind them.
[void][Reflection.Assembly]::LoadFrom($dllConst)
[void][Reflection.Assembly]::LoadFrom($dllSld)
$resolve = [ResolveEventHandler]{
  param($sender, $e)
  $name = (New-Object Reflection.AssemblyName($e.Name)).Name
  $candidate = Join-Path $swDir ($name + '.dll')
  if (Test-Path $candidate) { return [Reflection.Assembly]::LoadFrom($candidate) }
  return $null
}
[AppDomain]::CurrentDomain.add_AssemblyResolve($resolve)
Add-Type -TypeDefinition $cs -ReferencedAssemblies $dllSld,$dllConst -Language CSharp
$ok = [SwBridge]::Run([string[]]$files, $OutDir, $Format)
Write-Host ("Done: {0}/{1} exported. Now run: node src/cli.js `"{2}`" --bom" -f $ok, $files.Count, $OutDir)
# ensure SolidWorks process is cleaned up
Start-Sleep -Seconds 2
Get-Process SLDWORKS -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
