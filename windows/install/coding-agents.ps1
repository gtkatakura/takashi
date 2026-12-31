# Runtimes and coding agents through mise, like on macOS, which keeps them at the newest version past the cooldown.
# One install per tool, so a tool with no Windows build is skipped instead of stopping the rest.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

Write-Green 'Installing bun, node and the coding agents with mise'

Invoke-Native { mise use -g bun@latest }
# node first: opencode and ccusage come from npm
Invoke-Native { mise use -g node@latest }

# Each tool with the command it puts on the PATH
$tools = [ordered]@{
  'claude@latest' = 'claude'
  'codex@latest' = 'codex'
  'antigravity-cli@latest' = 'agy'
  'pi@latest' = 'pi'
  'oh-my-pi@latest' = 'omp'
  'opencode@latest' = 'opencode'
  'grok@latest' = 'grok'
  'rtk@latest' = 'rtk'
  'npm:ccusage@latest' = 'ccusage'
}

# A tool installed another way (winget, npm, its own installer) is left alone: mise's shims come first on
# the PATH, so a second copy would quietly take over from the one already in use
$miseDirs = @((Join-Path $env:LOCALAPPDATA 'mise'), (Join-Path $HOME '.local\share\mise'))
function Get-OtherInstall([string] $Command) {
  $found = Get-Command $Command -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $found) { return $null }
  foreach ($dir in $miseDirs) { if ($found.Source.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase)) { return $null } }
  return $found.Source
}

$skipped = @()
foreach ($tool in $tools.Keys) {
  $other = Get-OtherInstall $tools[$tool]
  if ($other) {
    Write-Host "  ${tool}: already installed outside mise, at $other" -ForegroundColor DarkGray
    continue
  }
  Write-Host "  $tool"
  # --yes accepts the build scripts opencode's package asks to run
  mise use -g --yes $tool
  if ($LASTEXITCODE -ne 0) { $skipped += $tool }
}

if ($skipped) { Write-Yellow "mise could not install: $($skipped -join ', '). They may have no Windows build yet." }
Update-SessionPath
