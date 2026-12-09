$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../scripts/backup-task-marker.ps1')

$script:requests = 0
$script:reply = 'OK'
$script:httpStatus = 200
$script:transportFailure = $false
$script:expectedSuffix = ''
$check = [guid]::NewGuid().ToString('D')
$fixture = [IO.DirectoryInfo]::new($PSScriptRoot)
function Import-Clixml {
  param([string]$LiteralPath)
  if ($LiteralPath -cne 'synthetic-credential') { throw 'unexpected credential path' }
  ConvertTo-SecureString $check -AsPlainText -Force
}
function Invoke-WebRequest {
  [CmdletBinding()]
  param($Uri, $Method, $TimeoutSec, $MaximumRedirection, [switch]$UseBasicParsing, $Body, $Headers)
  $script:requests++
  if ($Uri -cne "https://hc-ping.com/$check$script:expectedSuffix" -or $Method -cne 'Get' -or $MaximumRedirection -ne 0 -or
      $TimeoutSec -ne 10 -or $PSBoundParameters.ContainsKey('Body') -or $PSBoundParameters.ContainsKey('Headers')) {
    throw 'unexpected outbound request'
  }
  if ($script:transportFailure) { throw "Synthetic timeout for $Uri" }
  [pscustomobject]@{ StatusCode=$script:httpStatus; Content=$script:reply }
}

function Assert-SanitizedRejection {
  try {
    Send-VerifiedBackupHeartbeat 0 $fixture 'synthetic-credential'
    throw 'Bad response was accepted'
  } catch {
    if ($_.Exception.Message -cne 'External backup success signal was not acknowledged.' -or
        ($_ | Out-String).Contains($check)) { throw 'Unsafe or incorrect monitor diagnostic' }
  }
}

if (Send-VerifiedBackupHeartbeat 1 $fixture 'synthetic-credential') { throw 'Exporter failure sent a success signal' }
if (Send-VerifiedBackupHeartbeat 0 $null 'synthetic-credential') { throw 'Unverified snapshot sent a success signal' }
if (Send-VerifiedBackupHeartbeat 0 $fixture '') { throw 'Unconfigured monitor sent a success signal' }
if ($requests) { throw 'A skipped case contacted the monitor' }
if (!(Send-VerifiedBackupHeartbeat 0 $fixture 'synthetic-credential') -or $requests -ne 1) {
  throw 'Expected one authenticated, bodyless ping after verification'
}
foreach ($script:reply in 'OK (not found)','OK (rate limited)') {
  Assert-SanitizedRejection
}
$script:reply = 'OK'
foreach ($script:httpStatus in 302, 429, 503) { Assert-SanitizedRejection }
$script:transportFailure = $true
Assert-SanitizedRejection
$script:transportFailure = $false
$script:httpStatus = 200
$script:expectedSuffix = '/fail'
if (!(Send-BackupMonitorSignal -CredentialPath 'synthetic-credential' -Failure)) { throw 'Expected failure signal' }
$script:transportFailure = $true
try {
  Send-BackupMonitorSignal -CredentialPath 'synthetic-credential' -Failure
  throw 'Transport failure was accepted'
} catch {
  if ($_.Exception.Message -cne 'External backup failure signal was not acknowledged.' -or ($_ | Out-String).Contains($check)) {
    throw 'Unsafe or incorrect failure signal diagnostic'
  }
}
'PASS verified success, bodyless failure, and sanitized transport rejection'
