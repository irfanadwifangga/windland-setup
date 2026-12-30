# Windland bits for the PowerShell profile (profile.ps1 dot-sources this file at its end):
#   - a toast when a command that ran 15 s or longer finishes while another window has focus
#     (`windland terminal done`: the bar's toast widget shows it, quiet mode holds it)
#   - Tab completion for `windland`
# Without windland on PATH this file does nothing.

if (-not (Get-Command windland -CommandType Application -ErrorAction SilentlyContinue)) { return }

# Seconds a command must run before its end gets a toast (change it per session if you like).
$global:WindlandDoneAfter = 15

# The last history entry already looked at, so each command is reported once.
$global:_WindlandSeenId = (Get-History -Count 1).Id

function global:Send-WindlandDone($Entry, [double]$Seconds) {
    $code = $global:LASTEXITCODE
    # Ctrl+C: you were there, no toast.
    if ($Entry.ExecutionStatus -eq 'Stopped') { return }
    # A native program (cargo, bun, git...) reports through its exit code, PowerShell commands
    # through their status.
    $first = ($Entry.CommandLine.Trim() -split '\s+', 2)[0]
    $native = [bool](Get-Command $first -CommandType Application -ErrorAction SilentlyContinue)
    $exit = if ($Entry.ExecutionStatus -ne 'Completed') { 1 } elseif ($native -and $code) { [int]$code } else { 0 }
    windland terminal done ([int]$Seconds) $exit $Entry.CommandLine *> $null
    $global:LASTEXITCODE = $code   # windland just set it: keep the command's own
}

# Runs after the prompt that was there before (Oh My Posh), which needs $? of the command first.
$global:_WindlandPreviousPrompt = $function:prompt
function global:prompt {
    $out = & $global:_WindlandPreviousPrompt
    $entry = Get-History -Count 1
    if ($entry -and $entry.Id -ne $global:_WindlandSeenId) {
        $global:_WindlandSeenId = $entry.Id
        $seconds = ($entry.EndExecutionTime - $entry.StartExecutionTime).TotalSeconds
        if ($seconds -ge $global:WindlandDoneAfter) { Send-WindlandDone $entry $seconds }
    }
    $out
}

# Tab completion. Keep in step with the commands in helper/src/main.rs (and their own `run`).
$global:_WindlandWords = @{
    ''                   = 'doctor', 'log', 'settings', 'media', 'volume', 'calendar', 'notifications', 'sound',
                           'quiet', 'notify', 'terminal', 'zoom', 'retile', 'layout', 'keys', 'idle', '--version'
    'media'              = 'timeline', 'art', 'watch', 'seek', 'follow'
    'media follow'       = 'auto'
    'volume'             = 'list', 'app'
    'volume app'         = 'current'
    'volume app current' = 'set', 'mute'
    'calendar'           = 'events'
    'notifications'      = 'list', 'watch'
    'sound'              = 'notification', 'which'
    'quiet'              = 'on', 'off', 'toggle', 'watch'
    'terminal'           = 'done'
    'zoom'               = '--dry-run'
    'retile'             = '--dry-run'
    'layout'             = 'list', 'save', 'restore', 'delete'
    'keys'               = 'list'
    'idle'               = 'seconds'
}

Register-ArgumentCompleter -Native -CommandName windland, windland.exe -ScriptBlock {
    param($wordToComplete, $commandAst, $cursorPosition)
    $words = @($commandAst.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.Extent.Text })
    # The word being typed is not part of the path to its options.
    if ($wordToComplete -and $words.Count -gt 0) { $words = @($words | Select-Object -SkipLast 1) }
    foreach ($option in $global:_WindlandWords[($words -join ' ')]) {
        if ($option -like "$wordToComplete*") {
            [System.Management.Automation.CompletionResult]::new($option, $option, 'ParameterValue', $option)
        }
    }
}
