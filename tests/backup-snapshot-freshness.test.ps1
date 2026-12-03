$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../scripts/backup-task-marker.ps1')

$project = 'syntheticproject0001'
$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$root = [IO.Path]::GetFullPath((Join-Path $temp ('lt-snapshot-' + [guid]::NewGuid().ToString('N'))))
if ([IO.Path]::GetDirectoryName($root) -ne $temp.TrimEnd([IO.Path]::DirectorySeparatorChar)) {
  throw 'Invalid test directory'
}
$snapshot = Join-Path $root "lt-backup-synthetic-$project"
New-Item -ItemType Directory -Path $snapshot | Out-Null
try {
  $files = foreach ($name in 'public.dump','public.list','managed-hooks.dump','managed-hooks.list',
      'managed-hooks-preupload.list','managed-hooks-deferred.list','auth-users.json','storage-manifest.json') {
    $file = Join-Path $snapshot $name
    [IO.File]::WriteAllText($file, 'synthetic test data')
    @{ path=$name; bytes=(Get-Item -LiteralPath $file).Length; sha256=(Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() }
  }
  $manifest = @{ format='like-turtle-backup-v1'; projectRef=$project; files=@($files) }
  $manifestPath = Join-Path $snapshot 'manifest.json'
  function Save-Manifest { $manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath }
  Save-Manifest
  if (!(Get-NewBackupSnapshot $root $project @())) { throw 'Valid new snapshot rejected' }
  if (Get-NewBackupSnapshot $root $project @((Split-Path $snapshot -Leaf))) { throw 'Stale snapshot accepted' }
  $manifest.projectRef = 'wrongproject'
  Save-Manifest
  if (Test-BackupSnapshot $snapshot $project) { throw 'Wrong project accepted' }
  $manifest.projectRef = $project
  $manifest.files = @($files | Where-Object path -ne 'auth-users.json')
  Save-Manifest
  if (Test-BackupSnapshot $snapshot $project) { throw 'Missing component accepted' }
  $manifest.files = @($files) + @($files[0])
  Save-Manifest
  if (Test-BackupSnapshot $snapshot $project) { throw 'Duplicate manifest path accepted' }
  $manifest.files = @($files)
  Save-Manifest
  [IO.File]::WriteAllText((Join-Path $snapshot 'public.dump'), 'synthetic test DATA')
  if (Test-BackupSnapshot $snapshot $project) { throw 'Corrupt data accepted' }
  'PASS new snapshots only; project, completeness, duplicate path and byte integrity verified'
} finally {
  Remove-Item -LiteralPath $root -Recurse -Force
}
