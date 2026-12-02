[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory=$true)][string]$BackupRoot,
  [ValidateSet('Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday')]
  [string]$DayOfWeek = 'Sunday',
  [datetime]$WeeklyAt = [datetime]::Parse('03:00'),
  [switch]$Apply,
  [switch]$Enable
)
$ErrorActionPreference = 'Stop'
if ($Enable -and -not $Apply) { throw '-Enable requires -Apply.' }
$taskName = 'LIKE TURTLE Weekly Supabase Backup'
$taskPath = '\LIKE TURTLE\'
$powershell = Join-Path $PSHOME 'powershell.exe'
$runner = Join-Path $PSScriptRoot 'run-backup-task.ps1'
$arguments = "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$runner`" -ProjectRef $ProjectRef -BackupRoot `"$BackupRoot`""
if (-not $Apply) {
  [pscustomobject]@{ Task=$taskName; Schedule="Weekly $DayOfWeek $($WeeklyAt.ToString('HH:mm'))"; BackupRoot=$BackupRoot; WillRegister=$false; InitialState='disabled'; CatchUpMissedRun=$true; DuplicateRuns='ignored'; Retries='2 scheduler restarts plus 3 exporter attempts' } | Format-List
  Write-Host 'Dry run only. Registration requires -Apply; enabling the task requires the separate -Enable switch.'
  exit 0
}


$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $DayOfWeek -At $WeeklyAt
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 10)


$task = Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -ErrorAction Stop
if ($Enable) {
  Enable-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Out-Null
  Write-Host 'The task was registered and enabled. This action starts future automatic backups when scheduled.'
} else {
  Disable-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Out-Null
  Write-Host 'The task definition is registered but DISABLED; it will not run until explicitly enabled.'
}
Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath | Select-Object TaskName,State
