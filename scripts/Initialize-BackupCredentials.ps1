[CmdletBinding()]
param([string]$CredentialPath = "$env:LOCALAPPDATA\LikeTurtle\backup-credentials.xml")
$ErrorActionPreference = 'Stop'

Write-Host 'Enter the local/isolated Supabase URL, service-role key, and database URL.'
Write-Host 'Values are entered as secure strings and encrypted for this Windows user with DPAPI.'
$credential = [pscustomobject]@{
  SupabaseUrl = Read-Host 'Supabase URL' -AsSecureString
  ServiceRoleKey = Read-Host 'Supabase service-role key' -AsSecureString
  DatabaseUrl = Read-Host 'Postgres connection URL' -AsSecureString
}
$parent = Split-Path -Parent $CredentialPath
New-Item -ItemType Directory -Path $parent -Force | Out-Null
$credential | Export-Clixml -LiteralPath $CredentialPath -Force
& icacls.exe $parent /inheritance:r /grant:r "$env:USERNAME`:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict backup credential folder permissions.' }
& icacls.exe $CredentialPath /inheritance:r /grant:r "$env:USERNAME`:F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict backup credential file permissions.' }
Write-Host 'Encrypted credential file prepared. It can be decrypted only by this Windows user on this computer.'
