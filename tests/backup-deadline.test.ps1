$ErrorActionPreference = 'Stop'
$checker = Join-Path $PSScriptRoot '../scripts/check-backup-deadline.ps1'
$path = Join-Path ([IO.Path]::GetTempPath()) ('lt-backup-deadline-' + [guid]::NewGuid().ToString('N') + '.json')
$project = 'syntheticproject0001'
$start = '2026-12-06T03:00:00+09:00'
$deadline = '2026-12-06T05:00:00+09:00'

function Assert-Observation($Expected, $ExitCode, $At) {
  $actual = & (Get-Process -Id $PID).Path -NoProfile -NonInteractive -File $checker -MarkerPath $path -ProjectRef $project -WindowStart $start -Deadline $deadline -Now $At
  if ($LASTEXITCODE -ne $ExitCode -or $actual -cne $Expected) {
    throw "Expected $Expected exit $ExitCode; got $actual exit $LASTEXITCODE"
  }
}

function Save-Evidence($At, $Ref = $project) {
  @{ projectRef=$Ref; snapshotName="lt-backup-20261206T040000-$Ref"; lastSuccess=$At } |
    ConvertTo-Json -Compress | Set-Content -LiteralPath $path
}

try {
  Assert-Observation 'WAITING' 0 '2026-12-06T04:00:00+09:00'
  Assert-Observation 'MISSING_EVIDENCE' 1 $deadline
  Save-Evidence '2026-11-29T04:00:00+09:00'
  Assert-Observation 'MISSED' 1 $deadline
  Save-Evidence '2026-12-06T04:00:00+09:00'
  Assert-Observation 'ON_TIME' 0 $deadline
  Save-Evidence '2026-12-06T05:05:00+09:00'
  Assert-Observation 'LATE' 1 '2026-12-06T05:10:00+09:00'
  Assert-Observation 'INVALID_EVIDENCE' 1 $deadline
  Save-Evidence '2026-12-06T04:00:00+09:00' ('a' * 20)
  Assert-Observation 'INVALID_EVIDENCE' 1 $deadline
  'PASS observer detects missing, stale, late, future and wrong-project evidence without running backup'
} finally {
  Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue
}
# Expected failure cases leave a nonzero native exit code in the caller.
exit 0
