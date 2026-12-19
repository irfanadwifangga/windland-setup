#Requires -Version 7
<#
  Removes the GLAZEWM_CONFIG_PATH pointer and the Zebar pack link, and restores
  the previous Zebar settings if a backup exists. Apps stay installed (GlazeWM, Zebar,
  Bun, WezTerm); remove them yourself with `winget uninstall --id <id>` if you want.

  -RemoveData also deletes windland's own data: %APPDATA%\windland (your iCal address
  file) and %LOCALAPPDATA%\windland (calendar cache). Without it they stay, so a
  reinstall picks them up again.
  Usage:  pwsh -File .\scripts\uninstall.ps1  [-RemoveData]
#>
param(
    [switch]$RemoveData
)

$ErrorActionPreference = 'Stop'

# Stop the bar first so it doesn't keep files in the pack open.
Get-Process zebar -ErrorAction SilentlyContinue | Stop-Process -Force

[Environment]::SetEnvironmentVariable('GLAZEWM_CONFIG_PATH', $null, 'User')
Remove-Item Env:GLAZEWM_CONFIG_PATH -ErrorAction SilentlyContinue
$packLink = Join-Path $HOME '.glzr\zebar\windland'
$link = Get-Item -LiteralPath $packLink -Force -ErrorAction SilentlyContinue
if ($link -and $link.LinkType -eq 'Junction') {
    # Removes only the link; the pack in this repo stays.
    $link.Delete()
    Write-Host '[ok] Zebar pack link removed' -ForegroundColor Green
}
$settingsPath = Join-Path $HOME '.glzr\zebar\settings.json'
if (Test-Path "$settingsPath.bak") {
    Move-Item -Force "$settingsPath.bak" $settingsPath
    Write-Host '[ok] Previous Zebar settings restored' -ForegroundColor Green
}
if ($RemoveData) {
    foreach ($dir in @((Join-Path $env:APPDATA 'windland'), (Join-Path $env:LOCALAPPDATA 'windland'))) {
        if (Test-Path $dir) {
            Remove-Item -Recurse -Force $dir
            Write-Host "[ok] Removed $dir" -ForegroundColor Green
        }
    }
}
Write-Host '[ok] GLAZEWM_CONFIG_PATH removed. GlazeWM will fall back to %USERPROFILE%\.glzr\glazewm\config.yaml' -ForegroundColor Green
