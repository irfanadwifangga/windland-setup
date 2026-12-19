# Plays a Windows sound for the windland toasts.
#   notification   the sound picked in Control Panel > Sound > Sounds > "Notification"
#                  (silent if it is set to "(None)")
# Windows itself plays it only with its own banners, which are turned off so the windland
# toasts are not doubled. Allowed actions are locked down in zpack.json.
param([Parameter(Mandatory)][ValidateSet('notification')][string]$Name)

$key = 'HKCU:\AppEvents\Schemes\Apps\.Default\Notification.Default\.Current'
$item = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
if ($item) {
    $file = $item.GetValue('')
    if (-not $file) { exit 0 } # "(None)" chosen
} else {
    $file = '%WINDIR%\Media\Windows Notify System Generic.wav'
}

$file = [Environment]::ExpandEnvironmentVariables($file)
if (Test-Path -LiteralPath $file) {
    (New-Object System.Media.SoundPlayer $file).PlaySync()
}
