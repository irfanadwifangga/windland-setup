<#
  Media timeline helper for the windland sidebar (run by Zebar via shellExec).

  Windows reports a media position only as "position at LastUpdatedTime", and browsers
  update it rarely (play/pause/seek). Zebar exposes the position but not the timestamp,
  so the widget asks this script instead.

  Usage (Windows PowerShell 5.1, needed for WinRT):
    powershell -NoProfile -File media.ps1 timeline     -> JSON with the live position
    powershell -NoProfile -File media.ps1 seek 93.5    -> JSON { ok }
    powershell -NoProfile -File media.ps1 art          -> JSON { ok, title, dataUrl } (cover/thumbnail)
#>
param(
    [Parameter(Position = 0)][ValidateSet('timeline', 'seek', 'art')][string]$Action = 'timeline',
    [Parameter(Position = 1)][double]$Seconds = 0
)

$ErrorActionPreference = 'Stop'

try {
    . (Join-Path $PSScriptRoot '_winrt.ps1')

    $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $manager = Await ($managerType::RequestAsync()) $managerType
    $session = $manager.GetCurrentSession()

    if (-not $session) {
        Write-Json @{ ok = $false; error = 'no-session' }
        exit 0
    }

    if ($Action -eq 'seek') {
        $ticks = [long]($Seconds * 10000000)
        $ok = Await ($session.TryChangePlaybackPositionAsync($ticks)) ([bool])
        Write-Json @{ ok = [bool]$ok }
        exit 0
    }

    if ($Action -eq 'art') {
        $propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
        $props = Await ($session.TryGetMediaPropertiesAsync()) $propsType
        if (-not $props.Thumbnail) {
            Write-Json @{ ok = $false; error = 'no-art'; title = $props.Title }
            exit 0
        }

        $streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $stream = Await ($props.Thumbnail.OpenReadAsync()) $streamType
        # PowerShell 5.1 wraps this stream in a plain COM object: properties work, but its
        # methods cannot be called and PowerShell refuses to pass it where a WinRT stream type
        # is expected. .NET reflection does accept it (the runtime asks the COM object for the
        # interface itself), so build the DataReader through reflection. The stream is
        # released when the process exits right after.
        $contentType = if ($stream.ContentType -like 'image/*') { $stream.ContentType } else { 'image/jpeg' }
        $inputStreamType = [Windows.Storage.Streams.IInputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $readerType = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $reader = $readerType.GetConstructor([Type[]]@($inputStreamType)).Invoke(@($stream))

        # Browsers report Size = 0 for thumbnails, so read in chunks until the stream ends
        # instead of trusting the size. Partial = return whatever is available per call.
        $reader.InputStreamOptions = [Windows.Storage.Streams.InputStreamOptions, Windows.Storage.Streams, ContentType = WindowsRuntime]::Partial
        $buffer = New-Object System.IO.MemoryStream
        $maxBytes = 5MB
        while ($buffer.Length -lt $maxBytes) {
            $loaded = Await ($reader.LoadAsync(65536)) ([uint32])
            if ($loaded -eq 0) { break }
            $chunk = New-Object byte[] $loaded
            $reader.ReadBytes($chunk)
            $buffer.Write($chunk, 0, $chunk.Length)
        }
        $bytes = $buffer.ToArray()

        if ($bytes.Length -eq 0) {
            Write-Json @{ ok = $false; error = 'empty-art'; title = $props.Title }
            exit 0
        }

        Write-Json @{
            ok      = $true
            title   = $props.Title
            dataUrl = "data:$contentType;base64,$([Convert]::ToBase64String($bytes))"
        }
        exit 0
    }

    $timeline = $session.GetTimelineProperties()
    $info = $session.GetPlaybackInfo()
    $playing = $info.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing
    $rate = if ($info.PlaybackRate) { [double]$info.PlaybackRate } else { 1.0 }

    $start = $timeline.StartTime.TotalSeconds
    $end = $timeline.EndTime.TotalSeconds
    $position = $timeline.Position.TotalSeconds

    # Move the reported position forward by the time passed since the player reported it.
    if ($playing -and $timeline.LastUpdatedTime.Year -gt 1601) {
        $elapsed = ([DateTimeOffset]::Now - $timeline.LastUpdatedTime).TotalSeconds
        if ($elapsed -gt 0) { $position += $elapsed * $rate }
    }
    if ($end -gt 0) { $position = [Math]::Min($position, $end) }

    Write-Json @{
        ok       = $true
        position = [Math]::Round($position - $start, 3)
        duration = [Math]::Round($end - $start, 3)
        playing  = $playing
        rate     = $rate
        canSeek  = [bool]$info.Controls.IsPlaybackPositionEnabled
    }
}
catch {
    # Plain ConvertTo-Json: Write-Json may not exist if _winrt.ps1 failed to load.
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
    exit 1
}
