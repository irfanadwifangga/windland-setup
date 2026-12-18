<#
  Quick settings helper for the windland sidebar (run by Zebar via shellExec).

  Usage (Windows PowerShell 5.1, needed for WinRT):
    powershell -NoProfile -File quick.ps1 status            -> JSON state of all toggles
    powershell -NoProfile -File quick.ps1 wifi on|off
    powershell -NoProfile -File quick.ps1 bluetooth on|off
    powershell -NoProfile -File quick.ps1 dark on|off       -> Windows app + system dark mode

  Wi-Fi and Bluetooth use the Windows.Devices.Radios API (same switches as the
  Action Center), so no admin rights are needed. Every call prints the full status.
#>
param(
    [Parameter(Position = 0)][ValidateSet('status', 'wifi', 'bluetooth', 'dark')][string]$Action = 'status',
    [Parameter(Position = 1)][ValidateSet('on', 'off', '')][string]$State = ''
)

$ErrorActionPreference = 'Stop'

$personalizeKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'

function Get-Radios {
    $radioType = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
    $null = Await ($radioType::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
    $listType = [System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]
    Await ($radioType::GetRadiosAsync()) $listType
}

function Get-RadioState($radios, [string]$kind) {
    $radio = $radios | Where-Object { $_.Kind -eq $kind } | Select-Object -First 1
    if (-not $radio) { return @{ present = $false; on = $false } }
    @{ present = $true; on = ($radio.State -eq 'On') }
}

function Set-RadioState($radios, [string]$kind, [bool]$on) {
    $radio = $radios | Where-Object { $_.Kind -eq $kind } | Select-Object -First 1
    if (-not $radio) { throw "No $kind radio on this device." }
    $target = if ($on) { 'On' } else { 'Off' }
    $result = Await ($radio.SetStateAsync($target)) ([Windows.Devices.Radios.RadioAccessStatus])
    if ("$result" -ne 'Allowed') { throw "Windows refused to switch $kind ($result)." }
}

function Get-DarkMode {
    $value = (Get-ItemProperty -Path $personalizeKey -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme
    $value -eq 0
}

function Set-DarkMode([bool]$on) {
    $light = if ($on) { 0 } else { 1 }
    Set-ItemProperty -Path $personalizeKey -Name AppsUseLightTheme -Value $light -Type DWord
    Set-ItemProperty -Path $personalizeKey -Name SystemUsesLightTheme -Value $light -Type DWord

    # Tell running apps (Explorer, taskbar, UWP) to re-read the theme, like Settings does.
    Add-Type -Namespace Windland -Name Native -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, UIntPtr wParam, string lParam,
    uint flags, uint timeout, out UIntPtr result);
'@
    $HWND_BROADCAST = [IntPtr]0xffff
    $WM_SETTINGCHANGE = 0x001A
    $SMTO_ABORTIFHUNG = 0x0002
    $result = [UIntPtr]::Zero
    $null = [Windland.Native]::SendMessageTimeout($HWND_BROADCAST, $WM_SETTINGCHANGE, [UIntPtr]::Zero, 'ImmersiveColorSet', $SMTO_ABORTIFHUNG, 1000, [ref]$result)
}

try {
    . (Join-Path $PSScriptRoot '_winrt.ps1')

    if ($Action -ne 'status' -and -not $State) { throw "Missing on|off for '$Action'." }
    $turnOn = $State -eq 'on'
    $radios = Get-Radios

    switch ($Action) {
        'wifi' { Set-RadioState $radios 'WiFi' $turnOn }
        'bluetooth' { Set-RadioState $radios 'Bluetooth' $turnOn }
        'dark' { Set-DarkMode $turnOn }
    }

    if ($Action -ne 'status') {
        # Give the radio a moment to report its new state.
        Start-Sleep -Milliseconds 300
        $radios = Get-Radios
    }

    Write-Json @{
        ok        = $true
        wifi      = Get-RadioState $radios 'WiFi'
        bluetooth = Get-RadioState $radios 'Bluetooth'
        dark      = Get-DarkMode
    }
}
catch {
    # Plain ConvertTo-Json: Write-Json may not exist if _winrt.ps1 failed to load.
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
    exit 1
}
