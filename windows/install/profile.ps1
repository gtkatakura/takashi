# One line in the profile of Windows PowerShell and of PowerShell 7, which loads windows/defaults/powershell/profile.ps1

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

Write-Green 'Loading the takashi profile in PowerShell'

# Windows 11 ships with the Restricted policy, which refuses every profile. RemoteSigned runs local
# scripts and asks for a signature only on downloaded ones. A stricter policy from Group Policy wins anyway
$policy = Get-ExecutionPolicy -Scope CurrentUser
if ($policy -eq 'Undefined' -or $policy -eq 'Restricted' -or $policy -eq 'AllSigned') {
  try {
    Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
  } catch [System.Security.SecurityException] {
    # The installer runs with a process-level Bypass. PowerShell may report an override after saving CurrentUser.
    if ($_.FullyQualifiedErrorId -ne 'ExecutionPolicyOverride,Microsoft.PowerShell.Commands.SetExecutionPolicyCommand' -or
        (Get-ExecutionPolicy -Scope CurrentUser) -ne 'RemoteSigned') {
      throw
    }
  }
}

# Guarded: Documents is often in OneDrive, which syncs this profile to PCs that have no takashi
$line = '$takashiProfile = "$HOME\.local\share\takashi\windows\defaults\powershell\profile.ps1"; if (Test-Path $takashiProfile) { . $takashiProfile }'
# My Documents may be in OneDrive, so ask Windows where it is
$documents = [Environment]::GetFolderPath('MyDocuments')

foreach ($profilePath in @(
    (Join-Path $documents 'WindowsPowerShell\Microsoft.PowerShell_profile.ps1'),
    (Join-Path $documents 'PowerShell\Microsoft.PowerShell_profile.ps1')
  )) {
  $content = Read-TextFile $profilePath
  if (($content -split "`r?`n") -notcontains $line) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $profilePath) | Out-Null
    # Appended, so the rest of the file keeps its encoding and line endings
    $prefix = if ($content -and -not $content.EndsWith("`n")) { "`r`n" } else { '' }
    [IO.File]::AppendAllText($profilePath, $prefix + $line + "`r`n", (New-Object Text.UTF8Encoding $false))
  }
}
