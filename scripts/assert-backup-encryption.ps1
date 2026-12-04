[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$TargetPath,
  [switch]$VerifyFiles
)
$ErrorActionPreference = 'Stop'
$fullPath = [IO.Path]::GetFullPath($TargetPath)
for ($parent = [IO.DirectoryInfo]::new($fullPath); $null -ne $parent; $parent = $parent.Parent) {
  if ($parent.Exists -and ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Backup encryption check rejects reparse points in the directory path.'
  }
}
if (Test-Path -LiteralPath $fullPath) {
  $item = Get-Item -LiteralPath $fullPath -Force
  if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Backup encryption check requires a physical directory.'
  }
  if ($item.Attributes -band [IO.FileAttributes]::Encrypted) {
    if ($VerifyFiles) {
      $directories = [Collections.Generic.Stack[string]]::new()
      $directories.Push($fullPath)
      while ($directories.Count) {
        foreach ($child in Get-ChildItem -LiteralPath ($directories.Pop()) -Force) {
          if (($child.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
              -not ($child.Attributes -band [IO.FileAttributes]::Encrypted)) {
            throw 'A backup component did not inherit EFS protection.'
          }
          if ($child.PSIsContainer) { $directories.Push($child.FullName) }
        }
      }
    }
    return
  }
}

$volume = Get-BitLockerVolume -MountPoint ([IO.Path]::GetPathRoot($fullPath)) -ErrorAction Stop
if ($volume.ProtectionStatus -ne 'On' -or $volume.VolumeStatus -ne 'FullyEncrypted') {
  throw 'Use a verified EFS directory or a fully protected BitLocker volume.'
}
