# Windows setup. boot.ps1 runs it after cloning; run it again by hand with
#   powershell -ExecutionPolicy Bypass -File ~\.local\share\takashi\windows\install.ps1

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

try {
  # Git, jq and mise first: everything after them needs them
  Write-Green 'Installing git, jq and mise'
  Install-WingetPackage Git.Git -Required | Out-Null
  Install-WingetPackage jqlang.jq -Required | Out-Null
  Install-WingetPackage jdx.mise -Required | Out-Null
  Update-SessionPath
  # Shims rather than `mise activate`: they work in Windows PowerShell 5.1, cmd, Git Bash and in the
  # processes the agents start, none of which read the PowerShell profile
  Add-UserPath (Join-Path $env:LOCALAPPDATA 'mise\shims') -Prepend

  # The PowerShell profile: aliases, prompt, and the variables that turn off telemetry
  & (Join-Path $Takashi 'windows\install\profile.ps1')

  # Guards before mise, npm, pnpm or bun download anything
  & (Join-Path $Takashi 'windows\install\supply-chain.ps1')

  # Coding agents' settings: no telemetry, no co-author lines, status lines, git aliases
  & (Join-Path $Takashi 'windows\install\agent-settings.ps1')

  & (Join-Path $Takashi 'windows\install\apps.ps1')
  Update-SessionPath

  & (Join-Path $Takashi 'windows\install\coding-agents.ps1')

  # Skills after node, bun and the coding agents are in place
  & (Join-Path $Takashi 'windows\install\agent-skills.ps1')

  try {
    & (Join-Path $Takashi 'windows\install\ai-memory.ps1')
  } catch {
    Write-Yellow "ai-memory is not fully set up: $($_.Exception.Message)"
  }

  Write-Green 'Done. Open a new terminal to load the profile and the new PATH.'
  Write-Host 'What is left to do by hand: MANUAL_SETUP.md, and docs/windows.md for what differs on Windows.'
} catch {
  Write-Red $_.Exception.Message
  exit 1
}
