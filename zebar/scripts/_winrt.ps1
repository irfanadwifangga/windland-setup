<#
  Shared helpers for the windland scripts (dot-sourced, not run directly).
  WinRT needs Windows PowerShell 5.1 (`powershell`), not PowerShell 7 (`pwsh`).
#>

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$script:AsTaskGeneric = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

# Waits for a WinRT IAsyncOperation<T> and returns its result.
function Await($operation, [Type]$resultType) {
    $task = $script:AsTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($operation))
    $null = $task.Wait(5000)
    $task.Result
}

function Write-Json($value) {
    $value | ConvertTo-Json -Compress -Depth 4
}
