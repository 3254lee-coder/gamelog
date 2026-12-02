$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\scripts\backup-task-marker.ps1')

$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('lt-backup-marker-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
$markerPath = Join-Path $testRoot 'last-run.json'
$now = [datetime]::SpecifyKind([datetime]'2026-12-02T12:00:00', [DateTimeKind]::Utc)

function Assert-Warning([string]$Case, [string]$Expected, [string]$Actual) {
  if ($Expected -ne $Actual) {
    throw "$Case expected '$Expected' but got '$Actual'."
  }
  Write-Output "PASS $Case"
}

try {
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'missing marker warns' 'WARNING no previous successful backup marker exists.' $warning

  Set-Content -LiteralPath $markerPath -Value '{"projectRef":"synthetic-project-0001","snapshotName":"synthetic"}' -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'marker without success warns' 'WARNING no successful backup is recorded in the last-run marker.' $warning

  Set-Content -LiteralPath $markerPath -Value '{ invalid json' -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'corrupt marker warns' 'WARNING last-run marker could not be read.' $warning

  $old = $now.AddHours(-193).ToString('o')
  Set-Content -LiteralPath $markerPath -Value (@{ lastSuccess=$old } | ConvertTo-Json -Compress) -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'overdue marker warns' 'WARNING scheduled weekly backup is overdue by more than 192 hours.' $warning

  $boundary = $now.AddHours(-192).ToString('o')
  Set-Content -LiteralPath $markerPath -Value (@{ lastSuccess=$boundary } | ConvertTo-Json -Compress) -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning '192 hour boundary is current' $null $warning

  $recent = $now.AddHours(-1).ToString('o')
  Set-Content -LiteralPath $markerPath -Value (@{ lastSuccess=$recent } | ConvertTo-Json -Compress) -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'recent marker is current' $null $warning

  $future = $now.AddMinutes(5).ToString('o')
  Set-Content -LiteralPath $markerPath -Value (@{ lastSuccess=$future } | ConvertTo-Json -Compress) -Encoding utf8
  $warning = Get-BackupMarkerWarning -Path $markerPath -Now $now
  Assert-Warning 'future marker warns' 'WARNING last-run marker has a future success timestamp.' $warning
} finally {
  Remove-Item -LiteralPath $testRoot -Recurse -Force
}
