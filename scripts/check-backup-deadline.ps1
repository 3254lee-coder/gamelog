# Run from an observer independent of the backup task and its host.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$MarkerPath,
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [Parameter(Mandatory=$true)][DateTimeOffset]$WindowStart,
  [Parameter(Mandatory=$true)][DateTimeOffset]$Deadline,
  [DateTimeOffset]$Now = [DateTimeOffset]::UtcNow
)

$ErrorActionPreference = 'Stop'
$status = 'INVALID_WINDOW'
if ($WindowStart -lt $Deadline) {
  $status = 'WAITING'
  if ($Now -ge $Deadline) {
    $status = 'MISSING_EVIDENCE'
    try {
      $file = Get-Item -LiteralPath $MarkerPath -Force -ErrorAction Stop
      if ($file.PSIsContainer -or $file.Length -le 0 -or $file.Length -gt 4096 -or
          ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Invalid marker file'
      }
      $marker = Get-Content -LiteralPath $MarkerPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
      $status = 'INVALID_EVIDENCE'
      if ($marker.projectRef -ceq $ProjectRef -and
          $marker.snapshotName -cmatch ('\Alt-backup-[a-zA-Z0-9.-]+-' + [regex]::Escape($ProjectRef) + '\z')) {
        $success = [DateTimeOffset]$marker.lastSuccess
        if ($success -gt $Now) { $status = 'INVALID_EVIDENCE' }
        elseif ($success -lt $WindowStart) { $status = 'MISSED' }
        elseif ($success -gt $Deadline) { $status = 'LATE' }
        else { $status = 'ON_TIME' }
      }
    } catch {
      if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { $status = 'INVALID_EVIDENCE' }
    }
  }
}
Write-Output $status
if ($status -in @('WAITING','ON_TIME')) { exit 0 }
exit 1
