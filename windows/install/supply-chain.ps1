# The dependency-download guards of shared/install/terminal/set-supply-chain.sh, on Windows:
# a 7-day cooldown, Socket's malware scanner, no unapproved install scripts. See docs/dependency-guards.md.
# The setup runs it before it installs any package through mise, npm, pnpm or bun, and stops if it fails:
# installing on without the guards would defeat them.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

Write-Green 'Putting the dependency-download guards in place'

$scannerDir = Join-Path $HOME '.local\share\bun-security-scanner'
$cooldownDays = 7
$cooldownSeconds = $cooldownDays * 86400
$cooldownMinutes = $cooldownDays * 1440

# mise first, so every tool installed from here on waits 7 days too
Invoke-Native { mise settings set minimum_release_age "${cooldownDays}d" }
Invoke-Native { mise settings set paranoid provenance }
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) { Invoke-Native { mise use -g bun@latest } }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Invoke-Native { mise use -g node@latest } }
Update-SessionPath

# Bun: the cooldown alone first, because the scanner fails closed and has to be installed before the
# config points at it. Bun on Windows reads $XDG_CONFIG_HOME/.bunfig.toml or ~/.bunfig.toml: write both
$bunfigs = @((Join-Path $ConfigHome '.bunfig.toml'), (Join-Path $HOME '.bunfig.toml'))
$cooldown = "[install]`nminimumReleaseAge = $cooldownSeconds`n"
foreach ($bunfig in $bunfigs) { Write-TextFile $bunfig $cooldown }

New-Item -ItemType Directory -Force -Path $scannerDir | Out-Null
foreach ($file in 'package.json', 'bun.lock', 'scanner.mjs') {
  Copy-Item -LiteralPath (Join-Path $Takashi "shared\defaults\bun-security-scanner\$file") -Destination $scannerDir -Force
}
Invoke-Native { bun install --cwd $scannerDir --frozen-lockfile }

# Forward slashes: a TOML string takes them as they are, where backslashes are escapes
$scanner = ConvertTo-ForwardSlash (Join-Path $scannerDir 'scanner.mjs')
foreach ($bunfig in $bunfigs) { Write-TextFile $bunfig ($cooldown + "`n[install.security]`nscanner = `"$scanner`"`n") }

# mise npm: tools install through aube, which takes the same scanner. It may read %APPDATA% on Windows: write both
foreach ($aubeDir in @((Join-Path $ConfigHome 'aube'), (Join-Path $env:APPDATA 'aube'))) {
  Write-TextFile (Join-Path $aubeDir 'config.toml') "securityScanner = `"$scanner`"`n"
}

# npm, for third-party projects that use it
Invoke-Native { npm config set --location=user min-release-age $cooldownDays }
Invoke-Native { npm config set --location=user strict-allow-scripts true }
Invoke-Native { npm config set --location=user allow-git root }
Invoke-Native { npm config set --location=user allow-remote root }

# pnpm, for third-party projects that use it: 10 keeps its own config file, 11+ another
foreach ($pnpm in 'pnpm@10', 'pnpm@latest') {
  Invoke-Native { mise x -C $HOME $pnpm -- pnpm config set --global minimumReleaseAge $cooldownMinutes }
  Invoke-Native { mise x -C $HOME $pnpm -- pnpm config set --global trustPolicy no-downgrade }
}

# uv, and the pip of third-party projects (PIP_REQUIRE_VIRTUALENV is set in the PowerShell profile).
# uv on Windows reads %APPDATA%\uv\uv.toml, or $XDG_CONFIG_HOME\uv\uv.toml when that is set
$uvDir = if ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME 'uv' } else { Join-Path $env:APPDATA 'uv' }
$uvToml = Join-Path $uvDir 'uv.toml'
$uvContent = Read-TextFile $uvToml
if ($uvContent -notmatch '(?m)^exclude-newer *=') {
  Write-TextFile $uvToml ("exclude-newer = `"$cooldownDays days`"`n" + $uvContent)
}

# Bundler, for third-party Ruby projects. The key takes effect from Bundler 4.0.13 on
if (Get-Command bundle -ErrorAction SilentlyContinue) {
  Invoke-Native { bundle config set --global cooldown $cooldownDays }
}

# Agent CLIs don't update themselves, so they change only through `mise upgrade`
Set-JsonFile (Join-Path $HOME '.claude\settings.json') '.env.DISABLE_AUTOUPDATER = "1" | .env.DISABLE_UPDATES = "1"'
Set-JsonFile (Join-Path $HOME '.copilot\config.json') '.autoUpdate = false'
Set-JsonFile (Join-Path $ConfigHome 'opencode\opencode.json') '.autoupdate = false'

$codexToml = Join-Path $HOME '.codex\config.toml'
$codex = Read-TextFile $codexToml
if ($codex -notmatch '(?m)^check_for_update_on_startup') {
  Write-TextFile $codexToml ("check_for_update_on_startup = false`n" + $codex)
}

$grokToml = Join-Path $HOME '.grok\config.toml'
$grok = Read-TextFile $grokToml
if ($grok -notmatch '(?m)^auto_update *= *false') {
  if ($grok -match '(?m)^\[cli\]') {
    $cli = New-Object regex '(?m)^\[cli\][^\r\n]*(\r?\n)?'
    $grok = $cli.Replace($grok, [Text.RegularExpressions.MatchEvaluator] { param($m) $m.Value.TrimEnd("`r", "`n") + "`nauto_update = false`n" }, 1)
  } else {
    $grok += "`n[cli]`nauto_update = false`n"
  }
  Write-TextFile $grokToml $grok
}
