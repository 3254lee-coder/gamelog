[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory=$true)][string]$BackupRoot,
  [string]$CredentialPath = "$env:LOCALAPPDATA\LikeTurtle\backup-credentials.xml",
  [int]$MinimumFreeGb = 5,
  [int]$Retries = 3,
  [ValidateRange(24, 8760)][int]$OverdueAfterHours = 192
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
function Convert-SecureToText([Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
function Test-Snapshot([string]$Directory) {
  $manifestPath = Join-Path $Directory 'manifest.json'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $false }
  try {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    if ($manifest.format -ne 'like-turtle-backup-v1' -or -not $manifest.files) { return $false }
    foreach ($entry in $manifest.files) {
      $file = Join-Path $Directory $entry.path.Replace('/', [IO.Path]::DirectorySeparatorChar)
      $resolved = [IO.Path]::GetFullPath($file)
      $base = [IO.Path]::GetFullPath($Directory) + [IO.Path]::DirectorySeparatorChar
      if (-not $resolved.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { return $false }
      if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) { return $false }
      $info = Get-Item -LiteralPath $resolved
      if ($info.Length -ne $entry.bytes) { return $false }
      if ((Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.sha256) { return $false }
    }
    return -not (Test-Path -LiteralPath (Join-Path $Directory 'INCOMPLETE'))
  } catch { return $false }
}

$mutex = [Threading.Mutex]::new($false, 'Local\LikeTurtleWeeklyBackup')
$hasLock = $false
try {
  $hasLock = $mutex.WaitOne(0)
  if (-not $hasLock) { Write-Status 'SKIPPED duplicate run; another backup task owns the lock.'; exit 0 }
  if (Test-Path $lastRunPath) {
    try {
      $last = Get-Content $lastRunPath -Raw | ConvertFrom-Json
      if ($last.lastSuccess -and ((Get-Date) - [DateTime]$last.lastSuccess).TotalHours -gt $OverdueAfterHours) { Write-Status "WARNING scheduled weekly backup is overdue by more than $OverdueAfterHours hours." }
    } catch { Write-Status 'WARNING last-run marker could not be read.' }
  }
  if (-not (Test-Path -LiteralPath $CredentialPath -PathType Leaf)) { throw 'Encrypted credential file is missing.' }
  $resolvedBackupRoot = [IO.Path]::GetFullPath($BackupRoot)
  if ([IO.Path]::GetFileName($resolvedBackupRoot.TrimEnd('\')) -notin @('LIKE-TURTLE-backup','LIKE-TURTLE-backups')) { throw 'BackupRoot must be a dedicated LIKE-TURTLE-backup(s) directory.' }
  if (Test-Path -LiteralPath $resolvedBackupRoot) {
    $rootInfo = Get-Item -LiteralPath $resolvedBackupRoot -Force
    if ($rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'BackupRoot cannot be a reparse point or symbolic link.' }
  }
  $drive = [IO.Path]::GetPathRoot($resolvedBackupRoot)
  $volume = Get-BitLockerVolume -MountPoint $drive -ErrorAction Stop
  if ($volume.ProtectionStatus -ne 'On' -or $volume.VolumeStatus -ne 'FullyEncrypted') { throw 'Backup volume is not fully BitLocker encrypted.' }
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($drive.TrimEnd('\'))'"
  if (-not $disk -or $disk.FreeSpace -lt ($MinimumFreeGb * 1GB)) { throw 'Backup volume has insufficient free space.' }
  New-Item -ItemType Directory -Path $resolvedBackupRoot -Force | Out-Null
  $identitySid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $resolvedBackupRoot /inheritance:r /grant:r "*$identitySid`:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /T /C | Out-Null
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
    & node $scriptPath --execute --project-ref $ProjectRef --confirm-project-ref $ProjectRef *> (Join-Path $logRoot "attempt-$attempt.log")
    $exitCode = $LASTEXITCODE
    $candidate = Get-ChildItem -LiteralPath $BackupRoot -Directory -Filter "lt-backup-*$ProjectRef" -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if ($exitCode -eq 0 -and $candidate -and (Test-Snapshot $candidate.FullName)) {
      $success = $true
      $now = (Get-Date).ToUniversalTime().ToString('o')
      @{ lastSuccess=$now; projectRef=$ProjectRef; snapshotName=$candidate.Name } | ConvertTo-Json -Compress | Set-Content -LiteralPath $lastRunPath -Encoding utf8
      Write-Status "SUCCESS snapshot=$($candidate.Name) integrity=verified."
      break
    }
    Write-Status "FAILURE attempt=$attempt exit=$exitCode snapshotIntegrity=not-verified."
    if ($attempt -lt $Retries) { Start-Sleep -Seconds ([Math]::Min(30 * [Math]::Pow(2, $attempt - 1), 300)) }
  }
  if (-not $success) { throw 'Weekly snapshot failed after configured retries; inspect local attempt logs.' }
} catch {
  Write-Status "ERROR category=$($_.Exception.GetType().Name); message=$($_.Exception.Message)"
  exit 1
} finally {
  Remove-Item Env:SUPABASE_URL,Env:SUPABASE_SERVICE_ROLE_KEY,Env:SUPABASE_DB_URL,Env:BACKUP_ROOT -ErrorAction SilentlyContinue
  if ($hasLock) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
