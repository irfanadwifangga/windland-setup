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
  - Terminal (skip with -SkipTerminal): installs the tools terminal/profile.ps1 uses (Starship,
    zoxide, fzf, fd, bat, lsd, bottom, carapace, PSFzf, CompletionPredictor, JetBrainsMono Nerd Font)
    and points WezTerm (~/.wezterm.lua) and PowerShell 7 ($PROFILE) at terminal/ with a small stub file each.
    What was there is kept as *.windland-backup (a link is only replaced, its target stays).
  Usage:  pwsh -File .\scripts\install.ps1  [-SkipApps] [-Download] [-SkipTerminal]
#>
param(
    [switch]$SkipApps,
    [switch]$Download,
    [switch]$SkipTerminal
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
    if (-not $SkipTerminal) {
        # Used by terminal/profile.ps1 (each one is optional there).
        $apps += 'Starship.Starship', 'ajeetdsouza.zoxide', 'junegunn.fzf', 'sharkdp.fd', 'sharkdp.bat',
            'lsd-rs.lsd', 'Clement.bottom', 'rsteube.Carapace', 'DEVCOM.JetBrainsMonoNerdFont'
    }

    foreach ($id in $apps) {
        $installed = winget list --id $id --exact --accept-source-agreements 2>$null | Select-String -SimpleMatch $id
        if ($installed) {
            Write-Host "[skip] $id already installed" -ForegroundColor DarkGray
            continue
        }
        Write-Host "[install] $id" -ForegroundColor Cyan
        winget install --id $id --exact --accept-package-agreements --accept-source-agreements
    }

    if (-not $SkipTerminal) {
        foreach ($module in 'PSFzf', 'CompletionPredictor') {
            if (Get-Module -ListAvailable $module) {
                Write-Host "[skip] $module already installed" -ForegroundColor DarkGray
                continue
            }
            Write-Host "[install] $module (PowerShell module)" -ForegroundColor Cyan
            Install-Module $module -Scope CurrentUser -Force
        }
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
}
Write-Host "[ok] windland helper installed ($(windland --version))" -ForegroundColor Green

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

# --- Terminal: WezTerm config and PowerShell profile from terminal/ --------------
# A stub file in the place each program looks loads the repo's file, so edits in the repo apply
# at once and no symlink (admin / Developer Mode) is needed.
function Set-Stub([string]$Path, [string]$Content) {
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if ($item -and $item.LinkType) {
        # A link: drop the link itself; the file it points to stays where it is.
        Write-Host "[ok] $Path was a link to $($item.Target); replaced (that file is untouched)" -ForegroundColor DarkGray
        $item.Delete()
    } elseif ($item) {
        if ((Get-Content -LiteralPath $Path -Raw) -eq $Content) { return }
        if (-not (Test-Path "$Path.windland-backup")) {
            Copy-Item -LiteralPath $Path "$Path.windland-backup"
            Write-Host "[ok] Backed up $Path to $(Split-Path $Path -Leaf).windland-backup" -ForegroundColor DarkGray
        }
    } else {
        New-Item -ItemType Directory -Force -Path (Split-Path $Path) | Out-Null
    }
    Set-Content -LiteralPath $Path -Value $Content -NoNewline -Encoding utf8
}

if (-not $SkipTerminal) {
    $terminalDir = Join-Path $repoRoot 'terminal'

    Set-Stub (Join-Path $HOME '.wezterm.lua') @"
-- Managed by windland-setup (scripts\install.ps1): the real config is terminal\wezterm.lua in the repo.
local wezterm = require("wezterm")
local config_file = [[$(Join-Path $terminalDir 'wezterm.lua')]]
wezterm.add_to_config_reload_watch_list(config_file)
return dofile(config_file)

"@
    Write-Host "[ok] WezTerm config -> $terminalDir\wezterm.lua" -ForegroundColor Green

    # Blocks other tools keep in the profile (# >>> name >>> ... # <<< name <<<) stay in the stub.
    $profilePath = $PROFILE.CurrentUserCurrentHost
    $old = if (Test-Path -LiteralPath $profilePath) { Get-Content -LiteralPath $profilePath -Raw } else { '' }
    $kept = [regex]::Matches("$old", '(?ms)^# >>> (\S+) >>>.*?^# <<< \1 <<<') |
        Where-Object { $_.Groups[1].Value -ne 'windland' } | ForEach-Object { $_.Value }
    $profileFile = (Join-Path $terminalDir 'profile.ps1').Replace("'", "''")
    $stub = @(
        '# >>> windland >>>'
        '# Managed by windland-setup (scripts\install.ps1): the real profile is terminal\profile.ps1 in the repo.'
        ". '$profileFile'"
        '# <<< windland <<<'
    ) + $kept
    Set-Stub $profilePath (($stub -join "`n") + "`n")
    Write-Host "[ok] PowerShell profile -> $terminalDir\profile.ps1 ($profilePath)" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Next steps:' -ForegroundColor Yellow
Write-Host '  1. Sign out / sign in (or restart Explorer) so the env var is picked up.'
Write-Host '  2. Start GlazeWM from the Start menu (it starts Zebar).'
Write-Host '  3. Optional: Google Calendar in the dashboard, see zebar\README.md (secret iCal address).'
Write-Host '  4. Optional: turn off Windows notification banners per app (Settings > System >'
Write-Host '     Notifications) so the bottom-right toasts are not doubled.'
Write-Host '  Reload config and restart the bar any time with alt+shift+r.'
if (-not $SkipTerminal) {
    Write-Host '  New terminals use terminal/ from the repo; `windland doctor` lists any missing terminal tool.'
}
