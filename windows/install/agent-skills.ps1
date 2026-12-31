# The agent harness on Windows: shared/install/agent-skills.sh in PowerShell.
# Skills are copied into ~/.agents/skills for opencode and Codex, and ~/.claude/skills for Claude Code.
# Commands, agents, AGENTS.md and the opencode overlay are symlinks when Windows allows them (Developer Mode),
# and copies otherwise: re-run this script after editing them. Claude Code and Codex get AGENTS.md as a copy
# inside a marked block.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

$agentsSrc = Join-Path $Takashi 'shared\defaults\agents'
$opencodeDir = Join-Path $ConfigHome 'opencode'
# The files this script copied, because a symlink was refused: those it may replace on the next run
$copiesFile = Join-Path $HOME '.local\state\takashi\agent-file-copies.txt'

Write-Green 'Installing agent skills'

# Through mise's node, like on the other systems. Arguments as one array: a function's own arguments lose `--`
function Invoke-SkillsCli([string[]] $SkillsArgs) { Invoke-Native { mise exec node -- npx -y skills @SkillsArgs } }

$skillAgents = '-a', 'opencode', '-a', 'claude-code', '-a', 'codex'

# Own skills: re-run this script after editing one (they are copies)
Invoke-SkillsCli (@('add', (Join-Path $agentsSrc 'skills'), '-g') + $skillAgents + @('-s', '*', '-y', '--copy'))

# Third-party skills, each pinned to an upstream commit: one install per source and commit
$lock = Get-Content -Raw -LiteralPath (Join-Path $agentsSrc 'skills-lock.json') | ConvertFrom-Json
$lock.skills.PSObject.Properties |
  Group-Object { "$($_.Value.source)#$($_.Value.ref)" } |
  ForEach-Object {
    $names = @($_.Group | ForEach-Object { $_.Name })
    Invoke-SkillsCli (@('add', $_.Name, '-g') + $skillAgents + @('-s') + $names + @('-y', '--copy'))
  }

$copies = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
foreach ($entry in (Read-TextFile $copiesFile) -split "`r?`n") { if ($entry) { [void]$copies.Add($entry) } }
$symlinksRefused = $false

# Link a file this repo owns; never replace a real file or someone else's symlink
function Set-AgentFile([string] $Source, [string] $Dest) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dest) | Out-Null
  $item = Get-Item -LiteralPath $Dest -Force -ErrorAction SilentlyContinue
  if ($item -and $item.LinkType -eq 'SymbolicLink') {
    $target = @($item.Target)[0]
    if (-not $target.StartsWith($agentsSrc, [StringComparison]::OrdinalIgnoreCase)) {
      Write-Yellow "Skipping ${Dest}: it links somewhere else ($target)"
      return
    }
    Remove-Item -LiteralPath $Dest -Force
  } elseif ($item -and -not $copies.Contains($Dest)) {
    Write-Yellow "Skipping ${Dest}: a real file is already there"
    return
  }

  if (-not $script:symlinksRefused) {
    try {
      if ($item) { Remove-Item -LiteralPath $Dest -Force }
      New-Item -ItemType SymbolicLink -Path $Dest -Target $Source -ErrorAction Stop | Out-Null
      [void]$copies.Remove($Dest)
      return
    } catch {
      $script:symlinksRefused = $true
      Write-Yellow 'Windows refused a symlink: copying instead. Turn on Developer Mode to get links that follow the repository.'
    }
  }
  Copy-Item -LiteralPath $Source -Destination $Dest -Force
  [void]$copies.Add($Dest)
}

Write-Green 'Linking opencode commands, agents and global instructions'
foreach ($prompt in Get-ChildItem (Join-Path $agentsSrc 'prompts\*.md')) {
  Set-AgentFile $prompt.FullName (Join-Path $opencodeDir "commands\$($prompt.Name)")
}
foreach ($agent in Get-ChildItem (Join-Path $agentsSrc 'opencode\agents\*.md')) {
  Set-AgentFile $agent.FullName (Join-Path $opencodeDir "agents\$($agent.Name)")
}
Set-AgentFile (Join-Path $agentsSrc 'AGENTS.md') (Join-Path $opencodeDir 'AGENTS.md')
Set-AgentFile (Join-Path $agentsSrc 'opencode\opencode.jsonc') (Join-Path $opencodeDir 'opencode.jsonc')

Write-Green 'Linking Claude Code commands'
foreach ($prompt in Get-ChildItem (Join-Path $agentsSrc 'prompts\*.md')) {
  Set-AgentFile $prompt.FullName (Join-Path $HOME ".claude\commands\$($prompt.Name)")
}

Write-TextFile $copiesFile ((@($copies) | Sort-Object) -join "`n")

# Copy AGENTS.md into a marked block of a global instructions file, keeping everything around it.
# Not a symlink: `rtk init` appends to these files and would write through it into this repo.
function Write-AgentBlock([string] $Dest) {
  $begin = '<!-- takashi:begin -->'
  $end = '<!-- takashi:end -->'
  $item = Get-Item -LiteralPath $Dest -Force -ErrorAction SilentlyContinue
  if ($item -and $item.LinkType -eq 'SymbolicLink' -and @($item.Target)[0].StartsWith($agentsSrc, [StringComparison]::OrdinalIgnoreCase)) {
    Write-Yellow "Skipping ${Dest}: it links into this repo"
    return
  }
  $lines = @((Read-TextFile $Dest) -split "`r?`n")
  if ($item -and @($lines | Where-Object { $_ -ceq $begin }).Count -ne @($lines | Where-Object { $_ -ceq $end }).Count) {
    Write-Yellow "Skipping ${Dest}: its takashi block is missing a marker"
    return
  }
  $kept = New-Object System.Collections.Generic.List[string]
  $skip = $false
  foreach ($line in $lines) {
    if ($line -ceq $begin) { $skip = $true }
    if (-not $skip) { $kept.Add($line) }
    if ($line -ceq $end) { $skip = $false }
  }
  $keptText = ($kept -join "`n").TrimEnd("`n")
  $block = "$begin`n" + (Read-TextFile (Join-Path $agentsSrc 'AGENTS.md')).TrimEnd("`n") + "`n$end`n"
  $content = if ($keptText) { "$keptText`n`n$block" } else { $block }
  # Written in place, so a symlink to a file shared between agents stays a symlink
  Write-TextFile $Dest $content
}

Write-Green 'Writing global instructions for Claude Code and Codex'
Write-AgentBlock (Join-Path $HOME '.claude\CLAUDE.md')
Write-AgentBlock (Join-Path $HOME '.codex\AGENTS.md')

# Codex discovers ~/.agents/skills directly. Its CLI invokes skills with $, not custom slash commands.
Write-Green 'Codex skills installed: type $proof or select proof from /skills'
