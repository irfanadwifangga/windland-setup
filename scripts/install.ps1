#Requires -Version 7
<#
  Windland installer.
  - Installs GlazeWM, Zebar, Bun and WezTerm via winget (skips ones already installed).
    Bun is only needed to rebuild the bar UI (zebar/dist is committed); WezTerm is the
    terminal on alt+enter.
  - Installs the `windland` helper; the bar and the alt+f / alt+shift+v shortcuts run
    everything through it. With Rust installed (cargo on PATH) it is built from helper/ into
    ~/.cargo/bin, so code changes take effect. Without Rust, or with -Download, the released
    windland.exe is downloaded from GitHub into %LOCALAPPDATA%\Programs\windland (checksum
    checked) and that folder is added to the user PATH.
  - Links the windland Zebar pack (zebar/ in this repo) into ~/.glzr/zebar with a
    directory junction (no admin needed) and makes its bar Zebar's only startup widget
    (the bar starts the bottom-right toast widget itself).
  - Points GlazeWM at this repo's config through the GLAZEWM_CONFIG_PATH user env var,
    so no symlink (and no admin / Developer Mode) is needed.
  Usage:  pwsh -File .\scripts\install.ps1  [-SkipApps] [-Download]
#>
param(
    [switch]$SkipApps,
    [switch]$Download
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
        'wez.wezterm'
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
# Outside the -SkipApps block on purpose: the helper must be reinstalled after code changes.

# The bar keeps `windland notifications watch` and `windland media watch` running, and Windows
# cannot overwrite a running .exe. It can rename one, though: move the old copy aside so the
# new one can take its place (running copies keep working until the bar restarts).
function Move-Aside([string]$exe) {
    $dir = Split-Path $exe
    Get-ChildItem $dir -Filter 'windland.old-*.exe' -ErrorAction SilentlyContinue |
        Remove-Item -ErrorAction SilentlyContinue   # leftovers from earlier installs, if no longer running
    if (Test-Path $exe) {
        Move-Item $exe (Join-Path $dir "windland.old-$(Get-Date -Format yyyyMMddHHmmss).exe")
    }
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    # A Rust install from this same session is not on PATH yet.
    $env:Path = "$(Join-Path $HOME '.cargo\bin');$env:Path"
}
$build = -not $Download -and (Get-Command cargo -ErrorAction SilentlyContinue)

if ($build) {
    Move-Aside (Join-Path $HOME '.cargo\bin\windland.exe')
    cargo install --path (Join-Path $repoRoot 'helper') --locked
    # Native commands do not trigger $ErrorActionPreference, so check the exit code.
    if ($LASTEXITCODE -ne 0) {
        throw 'Building the windland helper failed (see the cargo output above). Run again with -Download to use the released windland.exe instead.'
    }
} else {
    # Change this if you install from a fork.
    $release = 'https://github.com/irfanadwifangga/windland-setup/releases/latest/download'
    $dir = Join-Path $env:LOCALAPPDATA 'Programs\windland'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $download = Join-Path $dir 'windland.exe.download'
    $checksum = Join-Path $dir 'windland.exe.sha256'
    Write-Host "[download] windland.exe from $release" -ForegroundColor Cyan
    Invoke-WebRequest "$release/windland.exe" -OutFile $download
    Invoke-WebRequest "$release/windland.exe.sha256" -OutFile $checksum
    $expected = ((Get-Content $checksum -Raw).Trim() -split '\s+')[0].ToLower()
    $actual = (Get-FileHash $download -Algorithm SHA256).Hash.ToLower()
    if ($expected -ne $actual) {
        Remove-Item $download, $checksum -ErrorAction SilentlyContinue
        throw "windland.exe checksum mismatch (expected $expected, got $actual). Nothing was replaced."
    }
    Move-Aside (Join-Path $dir 'windland.exe')
    Move-Item $download (Join-Path $dir 'windland.exe')
    Remove-Item $checksum

    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    if (($userPath -split ';') -notcontains $dir) {
        [Environment]::SetEnvironmentVariable('Path', ($userPath.TrimEnd(';') + ";$dir"), 'User')
        Write-Host "[ok] Added $dir to your PATH (new terminals and apps see it)" -ForegroundColor Green
    }
    $env:Path = "$dir;$env:Path"
}Write-Host "[ok] windland helper installed ({"ok":false,"error":"unknown action"})" -ForegroundColor Green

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
