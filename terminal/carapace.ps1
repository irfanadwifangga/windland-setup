# Tab for the arguments of outside programs: git, gh, bun, uv, cargo, winget and a few hundred more.
# PowerShell itself can only offer file names there; carapace knows the subcommands, flags, git branches,
# package.json scripts and so on. profile.ps1 loads this file at the first Tab, so a terminal opens as
# fast as before. Without carapace, Tab works as it always did.
#
# The list is shown by fzf directly, not through PSFzf: PSFzf adds a \ when a folder happens to have the
# same name ("bun run build" turns into "bun run build\") and quotes every result that ends with a space.

$global:_Carapace = (Get-Command carapace -CommandType Application -ErrorAction Ignore | Select-Object -First 1).Source

# Asks carapace. $Words: the program's name, then the words up to the cursor (the last one may be empty).
function global:Get-CarapaceResult([string[]]$Words) {
    $start = [Diagnostics.ProcessStartInfo]::new($global:_Carapace)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = [Text.Encoding]::UTF8
    $start.WorkingDirectory = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath } else { $HOME }
    foreach ($argument in @($Words[0], 'powershell') + $Words) { $start.ArgumentList.Add($argument) }
    $start.Environment['CARAPACE_MATCH'] = '1'    # upper and lower case are the same, as in PowerShell's own completion
    if ($global:_StarshipGit) { $start.Environment['PATH'] = "$global:_StarshipGit;$env:PATH" }    # see profile.ps1

    $process = [Diagnostics.Process]::Start($start)
    $answer  = $process.StandardOutput.ReadToEndAsync()
    $null    = $process.StandardError.ReadToEndAsync()
    # winget and gh sometimes ask the internet. No answer after 5 seconds counts as none, the terminal must not hang.
    if (-not $answer.Wait(5000)) { $process.Kill($true); return }

    foreach ($item in ($answer.Result | ConvertFrom-Json)) {
        if ($item.CompletionText -match '^ERR\d*$') { continue }    # an error message, such as "not a git repository"
        [pscustomobject]@{
            # git add: a name with a space comes in double quotes as well ('"my file.txt"'), which git would not find
            Text = $item.CompletionText -replace "^'""(.+)""'", "'`$1'"
            Row  = $item.ListItemText.Replace('`e[', "`e[")
        }
    }
}

# $true: Tab was handled here. $false: go on with the usual completion.
function global:Invoke-CarapaceTab {
    if (-not $global:_Carapace) { return $false }
    $line = $ast = $tokens = $errors = $cursor = $null
    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$ast, [ref]$tokens, [ref]$errors, [ref]$cursor)

    # The command the cursor is in: the last one that starts before it, with nothing but spaces in between.
    $command = $ast.FindAll({ param($node) $node -is [Management.Automation.Language.CommandAst] -and $node.Extent.StartOffset -lt $cursor }, $true) |
        Select-Object -Last 1
    if (-not $command) { return $false }
    $end = $command.Extent.EndOffset
    if ($end -lt $cursor -and $line.Substring($end, $cursor - $end).Trim()) { return $false }

    # cat is an alias of bat: ask about the program, not the name that was typed. Not for cmdlets and functions.
    $name = $command.GetCommandName()
    if (-not $name) { return $false }
    $app = Get-Command $name -ErrorAction Ignore | Select-Object -First 1
    if ($app.CommandType -eq 'Alias') { $app = $app.ResolvedCommand }
    if ($app.CommandType -ne 'Application') { return $false }
    $program = [IO.Path]::GetFileNameWithoutExtension($app.Name)

    # The words up to the cursor, without quotes. $word: the one being typed; none when the cursor follows a space.
    $before = @($command.CommandElements | Where-Object { $_.Extent.StartOffset -lt $cursor })
    $word   = $before | Where-Object { $_.Extent.EndOffset -ge $cursor } | Select-Object -Last 1
    $words  = @(foreach ($element in $before | Select-Object -Skip 1) {
        $length = [Math]::Min($element.Extent.EndOffset, $cursor) - $element.Extent.StartOffset
        $element.Extent.Text.Substring(0, $length).Trim("'", '"')
    })
    if (-not $word) { $words += '' }
    if (-not $words.Count) { return $false }      # still typing the program's name

    $found = @(Get-CarapaceResult (@($program) + $words))
    if (-not $found) { return $false }
    # Nothing but files and folders: leave it to the usual file list. Except for git, which names only changed files.
    # carapace ends a folder with /, so "build" without it is a script, even next to a folder called build.
    $other = $found | Where-Object {
        $path = $_.Text.Trim(' ', "'")
        -not (Test-Path -LiteralPath $path -PathType ($path.EndsWith('/') ? 'Container' : 'Leaf'))
    } | Select-Object -First 1
    if ($program -ne 'git' -and -not $other) { return $false }

    $pick = $found[0]
    if ($found.Count -gt 1) {
        $rows = for ($i = 0; $i -lt $found.Count; $i++) { "$i`t$($found[$i].Row)" }
        $row  = $rows | fzf --ansi --layout=reverse --delimiter="`t" --with-nth=2 --bind=tab:accept
        if (-not $row) { return $true }           # Esc: the line stays as it is
        $pick = $found[[int]($row -split "`t")[0]]
    }
    $from   = if ($word) { $word.Extent.StartOffset } else { $cursor }
    $length = if ($word) { $word.Extent.EndOffset - $from } else { 0 }
    [Microsoft.PowerShell.PSConsoleReadLine]::Replace($from, $length, $pick.Text)
    return $true
}
