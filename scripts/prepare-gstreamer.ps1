# Copia il runtime GStreamer (DLL + plugin) che l'installer Windows deve includere.
# Uso: powershell -ExecutionPolicy Bypass -File scripts/prepare-gstreamer.ps1
param(
  [string]$Root = $env:GSTREAMER_1_0_ROOT_MSVC_X86_64
)

$ErrorActionPreference = "Stop"

if (-not $Root) {
  foreach ($candidate in @("C:\gstreamer\1.0\msvc_x86_64", "C:\gstreamer\1.0\msvc_x86")) {
    if (Test-Path (Join-Path $candidate "bin\gstreamer-1.0-0.dll")) {
      $Root = $candidate
      break
    }
  }
}
if (-not $Root -or -not (Test-Path (Join-Path $Root "bin\gstreamer-1.0-0.dll"))) {
  throw "GStreamer MSVC x86_64 non trovato. Installa il pacchetto runtime e devel da https://gstreamer.freedesktop.org/download/#windows"
}

$binDir = Join-Path $Root "bin"
$pluginDir = Join-Path $Root "lib\gstreamer-1.0"
$destBin = Join-Path $PSScriptRoot "..\src-tauri\gstreamer\bin"
$destPlugins = Join-Path $PSScriptRoot "..\src-tauri\gstreamer\lib\gstreamer-1.0"

Remove-Item (Join-Path $PSScriptRoot "..\src-tauri\gstreamer") -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $destBin, $destPlugins | Out-Null

$scanner = @(
  (Join-Path $Root "libexec\gstreamer-1.0\gst-plugin-scanner.exe"),
  (Join-Path $Root "bin\gst-plugin-scanner.exe"),
  (Join-Path $Root "lib\gstreamer-1.0\gst-plugin-scanner.exe")
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $scanner) {
  throw "gst-plugin-scanner.exe non trovato in $Root"
}

Copy-Item (Join-Path $binDir "*.dll") $destBin
Copy-Item $scanner $destBin
Copy-Item (Join-Path $pluginDir "*.dll") $destPlugins

$dlls = (Get-ChildItem $destBin -Filter "*.dll" | Measure-Object Length -Sum).Sum
$plugins = (Get-ChildItem $destPlugins -Filter "*.dll" | Measure-Object Length -Sum).Sum
Write-Output ("GStreamer pronto: {0:N1} MB bin, {1:N1} MB plugin" -f ($dlls / 1MB), ($plugins / 1MB))
