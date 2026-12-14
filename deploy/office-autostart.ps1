# Run on the dedicated PC after verifying the pilot. Live mode requires the migrated database.
[CmdletBinding(SupportsShouldProcess)]
param([switch] $Live)
$ErrorActionPreference = 'Stop'
$root = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'office.mjs')) {
    $PSScriptRoot
} else {
    Split-Path -Parent $PSScriptRoot
}
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$arguments = if (Test-Path -LiteralPath (Join-Path $root 'office.mjs')) {
    'office.mjs'
} else {
    '--import tsx src/office/run.ts'
}
if ($Live) { $arguments += ' --live' }
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$name = 'Acceleret Office Controller'
if ($WhatIfPreference) {
    Write-Output "Preview only. At sign-in run $node $arguments from $root as $user."
    return
}
$existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($existing) { throw "An office task already exists. Inspect its mode and working directory before changing it." }
if ($PSCmdlet.ShouldProcess($name, 'Register at user sign-in')) {
    $action = New-ScheduledTaskAction -Execute $node -Argument $arguments -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 8 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $name -Principal $principal -Action $action -Trigger $trigger -Settings $settings
}
