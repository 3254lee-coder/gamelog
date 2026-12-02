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
