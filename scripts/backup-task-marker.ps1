function Get-BackupMarkerWarning {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory=$true)][string]$Path,
    [datetime]$Now = (Get-Date),
    [ValidateRange(24, 8760)][int]$OverdueAfterHours = 192
  )

  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    return 'WARNING no previous successful backup marker exists.'
  }

  try {
    $last = Get-Content -LiteralPath $Path -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  } catch {
    return 'WARNING last-run marker could not be read.'
  }

  if ($null -eq $last -or [string]::IsNullOrWhiteSpace([string]$last.lastSuccess)) {
    return 'WARNING no successful backup is recorded in the last-run marker.'
  }

  try {
    if ($last.lastSuccess -is [datetime]) {
      # Windows PowerShell may auto-convert ISO timestamps while parsing JSON.
      $lastSuccess = [DateTimeOffset]$last.lastSuccess
    } else {
      $lastSuccess = [DateTimeOffset]::Parse(
        [string]$last.lastSuccess,
        [Globalization.CultureInfo]::InvariantCulture
      )
    }
  } catch {
    return 'WARNING last-run marker has an invalid success timestamp.'
  }

  $elapsedHours = (([DateTimeOffset]$Now).ToUniversalTime() - $lastSuccess.ToUniversalTime()).TotalHours
  if ($elapsedHours -lt 0) {
    return 'WARNING last-run marker has a future success timestamp.'
  }
  if ($elapsedHours -gt $OverdueAfterHours) {
    return "WARNING scheduled weekly backup is overdue by more than $OverdueAfterHours hours."
  }

  return $null
}

function Test-BackupSnapshot {
  param([string]$Directory, [string]$ProjectRef)
  try {
    $root = [IO.Path]::GetFullPath($Directory)
    if ((Get-Item -LiteralPath $root -Force -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    if (Test-Path -LiteralPath (Join-Path $root 'INCOMPLETE')) { return $false }
    $manifestFile = Get-Item -LiteralPath (Join-Path $root 'manifest.json') -Force -ErrorAction Stop
    if ($manifestFile.PSIsContainer -or ($manifestFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    $manifest = Get-Content -LiteralPath $manifestFile.FullName -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    if ($manifest.format -cne 'like-turtle-backup-v1' -or $manifest.projectRef -cne $ProjectRef -or !$manifest.files) { return $false }
    $seen = @{}
    foreach ($entry in $manifest.files) {
      $relative = $entry.path
      if ($relative -isnot [string] -or $relative -match '[\\:]' -or $entry.sha256 -cnotmatch '^[0-9a-f]{64}$' -or
          ($entry.bytes -isnot [int] -and $entry.bytes -isnot [long]) -or $entry.bytes -lt 0 -or $seen.ContainsKey($relative)) { return $false }
      $file = $root
      foreach ($segment in ($relative -split '/')) {
        if ($segment -in '','.','..' -or $segment -match '[. ]$') { return $false }
        $file = Join-Path $file $segment
        $info = Get-Item -LiteralPath $file -Force -ErrorAction Stop
        if ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
      }
      if ($info.PSIsContainer -or $info.Length -ne $entry.bytes -or
          (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant() -cne $entry.sha256) { return $false }
      $seen[$relative] = $true
    }
    foreach ($required in 'public.dump','public.list','managed-hooks.dump','managed-hooks.list',
        'managed-hooks-preupload.list','managed-hooks-deferred.list','auth-users.json','storage-manifest.json') {
      if (!$seen.ContainsKey($required)) { return $false }
    }
    return $true
  } catch {
    return $false
  }
}

function Get-NewBackupSnapshot {
  param([string]$Root, [string]$ProjectRef, [string[]]$PreviousNames)
  $candidates = @(Get-ChildItem -LiteralPath $Root -Directory -Filter "lt-backup-*$ProjectRef" -ErrorAction Stop |
    Where-Object { $_.Name -notin $PreviousNames })
  if ($candidates.Count -eq 1 -and (Test-BackupSnapshot $candidates[0].FullName $ProjectRef)) {
    return $candidates[0]
  }
}

function Send-VerifiedBackupHeartbeat {
  param([int]$BackupExitCode, [IO.DirectoryInfo]$VerifiedSnapshot, [string]$CredentialPath)
  if ($BackupExitCode -ne 0 -or !$VerifiedSnapshot -or !$CredentialPath) { return $false }
  Send-BackupMonitorSignal -CredentialPath $CredentialPath
}

function Send-BackupMonitorSignal {
  param([string]$CredentialPath, [switch]$Failure)
  if (!$CredentialPath) { return $false }
  # Inherited web-cmdlet defaults must not attach headers, a body, or tracing.
  $PSDefaultParameterValues = @{}
  $ProgressPreference = 'SilentlyContinue'
  $VerbosePreference = 'SilentlyContinue'
  $DebugPreference = 'SilentlyContinue'
  try {
    $secret = Import-Clixml -LiteralPath $CredentialPath -ErrorAction Stop
    if ($secret -isnot [Security.SecureString]) { throw 'Invalid check credential' }
    $checkId = [Net.NetworkCredential]::new('', $secret).Password
    if ($checkId -cnotmatch '\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z') { throw 'Invalid check ID' }
    # Only the provider-issued check ID goes to the fixed HTTPS endpoint.
    $suffix = if ($Failure) { '/fail' } else { '' }
    $request = @{
      Uri = "https://hc-ping.com/$checkId$suffix"
      Method = 'Get'
      TimeoutSec = 10
      MaximumRedirection = 0
      UseBasicParsing = $true
      ErrorAction = 'Stop'
    }
    $reply = Invoke-WebRequest @request
    if ($reply.StatusCode -ne 200 -or ([string]$reply.Content).Trim() -cne 'OK') { throw 'Check not acknowledged' }
    return $true
  } catch {
    if ($Failure) { throw 'External backup failure signal was not acknowledged.' }
    throw 'External backup success signal was not acknowledged.'
  } finally {
    if ($secret -is [Security.SecureString]) { $secret.Dispose() }
    $checkId = $null
  }
}
