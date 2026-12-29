#Requires -Version 7
<#
  Windland installer.
  - Installs GlazeWM, Zebar, Bun, WezTerm and Rustup via winget (skips ones already installed).
    Bun is only needed to rebuild the bar UI (zebar/dist is committed); WezTerm is the
    terminal on alt+enter.
  - Builds and installs the `windland` Rust helper (helper/) into ~/.cargo/bin; the bar and
    the alt+f / alt+shift+v shortcuts run everything through it. Building needs the MSVC linker
    (Visual Studio Build Tools), which this script does not install.
  - Links the windland Zebar pack (zebar/ in this repo) into ~/.glzr/zebar with a
    directory junction (no admin needed) and makes its bar Zebar's only startup widget
    (the bar starts the bottom-right toast widget itself).
  - Points GlazeWM at this repo's config through the GLAZEWM_CONFIG_PATH user env var,
    so no symlink (and no admin / Developer Mode) is needed.
  Usage:  pwsh -File .\scripts\install.ps1  [-SkipApps]
#>
param(
    [switch]$SkipApps
)

$ErrorActionPreference = 'Stop'
$repoRoot   = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $repoRoot 'glazewm\config.yaml'

if (-not (Test-Path $configPath)) {
    throw "Config not found: $configPath"
}

if (-not $SkipApps) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw 'winget is not available. Install "App Installer" from the Microsoft Store first.'
    }

    $apps = @(
        'glzr-io.glazewm',
        'glzr-io.zebar',
        'Oven-sh.Bun',
        'wez.wezterm',
        'Rustlang.Rustup'
    )

    foreach ($id in $apps) {
        $installed = winget list --id $id --exact --accept-source-agreements 2>$null | Select-String -SimpleMatch $id
        if ($installed) {
            Write-Host "[skip] $id already installed" -ForegroundColor DarkGray
            continue
        }
        Write-Host "[install] $id" -ForegroundColor Cyan
        winget install --id $id --exact --accept-package-agreements --accept-source-agreements
    }
}

# --- windland helper -----------------------------------------------------------
# Outside the -SkipApps block on purpose: the helper must be rebuilt after code changes.
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    # A Rust install from this same session is not on PATH yet.
    $env:Path = "$(Join-Path $HOME '.cargo\bin');$env:Path"
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw 'cargo not found. Install Rust (https://rustup.rs), open a new terminal and run again.'
}
# The bar keeps `windland notifications watch` and `windland media watch` running, and Windows
# cannot overwrite a running .exe. It can rename one, though: move the old copy aside so cargo
# can put the new one in place (running copies keep working until the bar restarts).
$cargoBin = Join-Path $HOME '.cargo\bin'
Get-ChildItem $cargoBin -Filter 'windland.old-*.exe' -ErrorAction SilentlyContinue |
    Remove-Item -ErrorAction SilentlyContinue   # leftovers from earlier installs, if no longer running
$installed = Join-Path $cargoBin 'windland.exe'
if (Test-Path $installed) {
    Move-Item $installed (Join-Path $cargoBin "windland.old-$(Get-Date -Format yyyyMMddHHmmss).exe")
}
cargo install --path (Join-Path $repoRoot 'helper') --locked
# Native commands do not trigger $ErrorActionPreference, so check the exit code.
if ($LASTEXITCODE -ne 0) {
    throw 'Building the windland helper failed (see the cargo output above).'
}
Write-Host '[ok] windland helper installed' -ForegroundColor Green

# User-scoped env var; new processes (incl. GlazeWM after restart) will read it.
[Environment]::SetEnvironmentVariable('GLAZEWM_CONFIG_PATH', $configPath, 'User')
$env:GLAZEWM_CONFIG_PATH = $configPath
Write-Host "[ok] GLAZEWM_CONFIG_PATH -> $configPath" -ForegroundColor Green

# --- Zebar pack ---------------------------------------------------------------
$zebarDir  = Join-Path $HOME '.glzr\zebar'
$packLink  = Join-Path $zebarDir 'windland'
$packSrc   = Join-Path $repoRoot 'zebar'
New-Item -ItemType Directory -Force -Path $zebarDir | Out-Null

$existing = Get-Item -LiteralPath $packLink -Force -ErrorAction SilentlyContinue
if ($existing -and $existing.LinkType -ne 'Junction') {
    throw "$packLink exists and is not a junction. Move it away and run again."
}
if (-not $existing) {
    New-Item -ItemType Junction -Path $packLink -Target $packSrc | Out-Null
}
Write-Host "[ok] Zebar pack linked: $packLink -> $packSrc" -ForegroundColor Green

# Only the windland bar opens when Zebar starts. Back up any previous settings once.
$settingsPath = Join-Path $zebarDir 'settings.json'
if ((Test-Path $settingsPath) -and -not (Test-Path "$settingsPath.bak")) {
    Copy-Item $settingsPath "$settingsPath.bak"
    Write-Host "[ok] Backed up Zebar settings to settings.json.bak" -ForegroundColor DarkGray
}
@{
    '$schema'      = 'https://github.com/glzr-io/zebar/raw/v3.0.0/resources/settings-schema.json'
    startupConfigs = @(@{ pack = 'windland'; widget = 'bar'; preset = 'default' })
} | ConvertTo-Json -Depth 5 | Set-Content -Path $settingsPath -Encoding utf8
Write-Host '[ok] Zebar startup widget: windland/bar' -ForegroundColor Green

Write-Host ''
Write-Host 'Next steps:' -ForegroundColor Yellow
Write-Host '  1. Sign out / sign in (or restart Explorer) so the env var is picked up.'
Write-Host '  2. Start GlazeWM from the Start menu (it starts Zebar).'
Write-Host '  3. Optional: Google Calendar in the dashboard, see zebar\README.md (secret iCal address).'
Write-Host '  4. Optional: turn off Windows notification banners per app (Settings > System >'
Write-Host '     Notifications) so the bottom-right toasts are not doubled.'
Write-Host '  Reload config and restart the bar any time with alt+shift+r.'
