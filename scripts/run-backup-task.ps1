[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory=$true)][string]$BackupRoot,
  [string]$CredentialPath = "$env:LOCALAPPDATA\LikeTurtle\backup-credentials.xml",
  [int]$MinimumFreeGb = 5,
  [int]$Retries = 3,
  [ValidateRange(24, 8760)][int]$OverdueAfterHours = 192,
  [string]$HealthcheckCredentialPath,
  [switch]$RetentionOnly
)
$ErrorActionPreference = 'Stop'
$logRoot = "$env:LOCALAPPDATA\LikeTurtle\logs"
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$logPath = Join-Path $logRoot 'backup-task.log'
$lastRunPath = Join-Path $logRoot 'last-run.json'
if ((Test-Path $logPath) -and (Get-Item $logPath).Length -gt 5MB) {
  for ($n = 4; $n -ge 1; $n--) {
    $old = "$logPath.$n"
    $prior = "$logPath.$($n - 1)"
    if (Test-Path $old) { if ($n -eq 4) { Remove-Item -LiteralPath $old -Force } else { Move-Item -LiteralPath $old -Destination "$logPath.$($n + 1)" -Force } }
    if ($n -eq 1 -and (Test-Path $logPath)) { Move-Item -LiteralPath $logPath -Destination "$logPath.1" -Force }
  }
}
function Write-Status([string]$Message) {
  Add-Content -LiteralPath $logPath -Value "$(Get-Date -Format o) $Message" -Encoding utf8
}
. (Join-Path $PSScriptRoot 'backup-task-marker.ps1')
function Convert-SecureToText([Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
$mutex = [Threading.Mutex]::new($false, 'Global\LikeTurtleWeeklyBackup')
$hasLock = $false
try {
  $hasLock = $mutex.WaitOne(0)
  if (-not $hasLock) {
    Write-Status 'SKIPPED another backup maintenance task owns the lock.'
    if ($RetentionOnly) { throw 'Retention could not acquire the maintenance lock.' }
    exit 0
  }
  $markerWarning = Get-BackupMarkerWarning -Path $lastRunPath -Now (Get-Date) -OverdueAfterHours $OverdueAfterHours
  if ($markerWarning) { Write-Status $markerWarning }
  $resolvedBackupRoot = [IO.Path]::GetFullPath($BackupRoot)
  if ([IO.Path]::GetFileName($resolvedBackupRoot.TrimEnd('\')) -notin @('LIKE-TURTLE-backup','LIKE-TURTLE-backups')) { throw 'BackupRoot must be a dedicated LIKE-TURTLE-backup(s) directory.' }
  if (Test-Path -LiteralPath $resolvedBackupRoot) {
    $rootInfo = Get-Item -LiteralPath $resolvedBackupRoot -Force
    if ($rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'BackupRoot cannot be a reparse point or symbolic link.' }
  }
  $drive = [IO.Path]::GetPathRoot($resolvedBackupRoot)
  & (Join-Path $PSScriptRoot 'assert-backup-encryption.ps1') -TargetPath $resolvedBackupRoot
  if ($RetentionOnly) {
    $retention = Join-Path $PSScriptRoot 'ops-backup-retention.mjs'
    $audit = & node $retention --root $resolvedBackupRoot --confirm-root $resolvedBackupRoot --project-ref $ProjectRef --days 30 --execute
    $retentionCode = $LASTEXITCODE
    foreach ($entry in $audit) { Write-Status "RETENTION $entry" }
    if ($retentionCode -ne 0) { throw 'Retention could not finish or a recovery point requires operator action.' }
    try {
      if (Send-BackupMonitorSignal -CredentialPath $HealthcheckCredentialPath) {
        Write-Status 'External retention success signal acknowledged.'
      }
    } catch {
      Write-Status 'WARNING external retention success signal was not acknowledged.'
    }
    exit 0
  }
  if (-not (Test-Path -LiteralPath $CredentialPath -PathType Leaf)) { throw 'Encrypted credential file is missing.' }
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($drive.TrimEnd('\'))'"
  if (-not $disk -or $disk.FreeSpace -lt ($MinimumFreeGb * 1GB)) { throw 'Backup volume has insufficient free space.' }
  New-Item -ItemType Directory -Path $resolvedBackupRoot -Force | Out-Null
  $identitySid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $resolvedBackupRoot /inheritance:r /grant:r "*$identitySid`:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not restrict backup snapshot access to the current operator, SYSTEM, and local administrators.' }
  $probe = Join-Path $resolvedBackupRoot '.write-probe'
  [IO.File]::WriteAllText($probe, 'LIKE TURTLE backup permission check')
  Remove-Item -LiteralPath $probe -Force

  $credential = Import-Clixml -LiteralPath $CredentialPath
  $env:SUPABASE_URL = Convert-SecureToText $credential.SupabaseUrl
  $env:SUPABASE_SERVICE_ROLE_KEY = Convert-SecureToText $credential.ServiceRoleKey
  $env:SUPABASE_DB_URL = Convert-SecureToText $credential.DatabaseUrl
  $env:BACKUP_ROOT = $resolvedBackupRoot
  $scriptPath = Join-Path $PSScriptRoot 'ops-backup.mjs'
  $success = $false
  for ($attempt = 1; $attempt -le $Retries; $attempt++) {
    Write-Status "START attempt=$attempt scheduled-weekly snapshot exporter."
    $previousNames = @(Get-ChildItem -LiteralPath $BackupRoot -Directory -Filter "lt-backup-*$ProjectRef" | Select-Object -ExpandProperty Name)
    & node $scriptPath --execute --project-ref $ProjectRef --confirm-project-ref $ProjectRef *> (Join-Path $logRoot "attempt-$attempt.log")
    $exitCode = $LASTEXITCODE
    $candidate = Get-NewBackupSnapshot $BackupRoot $ProjectRef $previousNames
    if ($exitCode -eq 0 -and $candidate) {
      $success = $true
      $now = (Get-Date).ToUniversalTime().ToString('o')
      @{ lastSuccess=$now; projectRef=$ProjectRef; snapshotName=$candidate.Name } | ConvertTo-Json -Compress | Set-Content -LiteralPath $lastRunPath -Encoding utf8
      Write-Status "SUCCESS snapshot=$($candidate.Name) integrity=verified."
      try {
        if (Send-VerifiedBackupHeartbeat $exitCode $candidate $HealthcheckCredentialPath) {
          Write-Status 'External backup success signal acknowledged.'
        }
      } catch {
        Write-Status 'WARNING external success signal was not acknowledged; verified backup preserved.'
      }
      break
    }
    Write-Status "FAILURE attempt=$attempt exit=$exitCode snapshotIntegrity=not-verified."
    if ($attempt -lt $Retries) { Start-Sleep -Seconds ([Math]::Min(30 * [Math]::Pow(2, $attempt - 1), 300)) }
  }
  if (-not $success) { throw 'Weekly snapshot failed after configured retries; inspect local attempt logs.' }
} catch {
  Write-Status "ERROR category=$($_.Exception.GetType().Name)"
  try {
    if (Send-BackupMonitorSignal -CredentialPath $HealthcheckCredentialPath -Failure) {
      Write-Status 'External job failure signal acknowledged.'
    }
  } catch {
    Write-Status 'WARNING external job failure signal was not acknowledged.'
  }
  exit 1
} finally {
  Remove-Item Env:SUPABASE_URL,Env:SUPABASE_SERVICE_ROLE_KEY,Env:SUPABASE_DB_URL,Env:BACKUP_ROOT -ErrorAction SilentlyContinue
  if ($hasLock) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
