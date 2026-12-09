[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory=$true)][string]$BackupRoot,
  [DayOfWeek]$WeeklyDay = [DayOfWeek]::Sunday,
  [datetime]$WeeklyAt,
  [switch]$Apply,
  [switch]$Enable,
  [switch]$RetentionOnly,
  [pscredential]$RunAsCredential
)
$ErrorActionPreference = 'Stop'
if ($Enable -and -not $Apply) { throw '-Enable requires -Apply.' }
if (-not $PSBoundParameters.ContainsKey('WeeklyAt')) {
  $WeeklyAt = [datetime]::Today.AddHours(5)
  if ($RetentionOnly) { $WeeklyAt = $WeeklyAt.AddMinutes(30) }
}
$taskName = if ($RetentionOnly) { 'LIKE TURTLE Daily Backup Retention' } else { 'LIKE TURTLE Weekly Supabase Backup' }
$taskPath = '\LIKE TURTLE\'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$runner = Join-Path $PSScriptRoot 'run-backup-task.ps1'
$arguments = "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$runner`" -ProjectRef $ProjectRef -BackupRoot `"$BackupRoot`""
if ($RetentionOnly) { $arguments += ' -RetentionOnly' }
if (-not $Apply) {
  $schedule = if ($RetentionOnly) { "Daily $($WeeklyAt.ToString('HH:mm'))" } else { "Weekly $WeeklyDay $($WeeklyAt.ToString('HH:mm'))" }
  $logon = if ($RunAsCredential) { 'Password' } else { 'Interactive' }
  [pscustomobject]@{ Task=$taskName; Schedule=$schedule; BackupRoot=$BackupRoot; Logon=$logon; WillRegister=$false; InitialState='disabled'; CatchUpMissedRun=$true; DuplicateRuns='ignored' } | Format-List
  Write-Host 'Dry run only. Registration requires -Apply; enabling the task requires the separate -Enable switch.'
  exit 0
}


$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $PSScriptRoot
$trigger = if ($RetentionOnly) { New-ScheduledTaskTrigger -Daily -At $WeeklyAt } else { New-ScheduledTaskTrigger -Weekly -DaysOfWeek $WeeklyDay -At $WeeklyAt }
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 10)
$settings.Enabled = [bool]$Enable


$definition = @{ TaskName=$taskName; TaskPath=$taskPath; Action=$action; Trigger=$trigger; Settings=$settings; Force=$true; ErrorAction='Stop' }
if ($RunAsCredential) {
  # Task Scheduler stores Windows logon credentials; never write them to a file or command line.
  $task = Register-ScheduledTask @definition -User $RunAsCredential.UserName -Password $RunAsCredential.GetNetworkCredential().Password -RunLevel Limited
} else {
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  $task = Register-ScheduledTask @definition -Principal $principal
}
if ($Enable) {
  Enable-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Out-Null
  Write-Host 'The task was registered and enabled. This action starts future automatic backups when scheduled.'
} else {
  Disable-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Out-Null
  Write-Host 'The task definition is registered but DISABLED; it will not run until explicitly enabled.'
}
Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Select-Object TaskName,State
