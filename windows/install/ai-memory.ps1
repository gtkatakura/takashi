# ai-memory (https://aimemory.sh) on Windows: shared/install/ai-memory.sh in PowerShell.
# The binary comes from ai-memory's own Windows installer, which checks the release's checksum and puts it in
# %LOCALAPPDATA%\Programs\ai-memory: a path that stays the same across upgrades, which matters because
# `ai-memory setup` writes it into the agents' hooks. Safe to run again; undo with
# `ai-memory uninstall --apply --mcp-url http://127.0.0.1:19374/mcp`, which keeps the recorded data.
# install.ps1 runs it inside try, so a failure here does not stop the rest of the setup.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\ai-memory'
$exe = Join-Path $installDir 'ai-memory.exe'

if (Test-Path -LiteralPath $exe) {
  Write-Green 'Upgrading ai-memory'
  & $exe upgrade
  if ($LASTEXITCODE -ne 0) { Write-Yellow 'ai-memory upgrade failed, keeping the version already installed' }
} else {
  Write-Green 'Installing ai-memory'
  # Its installer refuses a destination that already exists, even an empty one
  if (Test-Path -LiteralPath $installDir) { throw "$installDir exists without ai-memory.exe in it: remove it and run the setup again" }
  $installer = Invoke-RestMethod -UseBasicParsing https://github.com/akitaonrails/ai-memory/releases/latest/download/install.ps1
  Invoke-Expression $installer
}
if (($env:Path -split ';') -notcontains $installDir) { $env:Path = "$env:Path;$installDir" }

Write-Green 'Setting up ai-memory for Claude Code, Codex, opencode and Antigravity'
Invoke-Native { & $exe init }

# The config sits in the platform data folder: %APPDATA% on Windows, %LOCALAPPDATA% on some versions
$config = @(
  (Join-Path $env:APPDATA 'ai-memory\config.toml'),
  (Join-Path $env:LOCALAPPDATA 'ai-memory\config.toml')
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if ($config) {
  $text = Read-TextFile $config

  # Don't import the sessions already on this machine. Top-level key, so it goes above every [section];
  # a value set by hand stays
  if ($text -notmatch '(?m)^backfill_on_start') {
    $text = "backfill_on_start = false`n" + $text
    Write-TextFile $config $text
  }

  # opencode 2 runs its own service on ai-memory's default port, and fails to start when the port is taken.
  # A port set by hand stays
  if ($text -match '(?m)^bind = "127\.0\.0\.1:49374"\r?$') {
    Write-TextFile $config ($text -replace '(?m)^bind = "127\.0\.0\.1:49374"(\r?)$', 'bind = "127.0.0.1:19374"$1')
    # Setup leaves an earlier install on the old port: unwire it first. The recorded data stays
    Invoke-Native { & $exe uninstall --apply --yes }
  }
} else {
  Write-Yellow 'ai-memory config.toml not found: past sessions may be imported, and the port stays the default'
}

# Named, because setup only detects agents that have already been opened
& $exe setup --yes --agent claude-code --agent codex --agent open-code --agent antigravity-cli
$status = $LASTEXITCODE

# Setup points Codex at a token in the environment. Use the stdio bridge Claude Code gets instead: it reads
# the token from ai-memory's own file. Setup writes its version back, so this runs every time
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$codexToml = Join-Path $codexHome 'config.toml'
if (Test-Path -LiteralPath $codexToml) {
  # A TOML basic string: backslashes in the Windows path are escaped
  $bin = $exe -replace '\\', '\\'
  $inEntry = $false
  $out = foreach ($line in (Read-TextFile $codexToml) -split "`r?`n") {
    if ($line -match '^\[') { $inEntry = ($line -eq '[mcp_servers.ai-memory]') }
    if ($inEntry -and $line -match '^url *= *(.*)$') {
      "command = `"$bin`""
      "args = [`"mcp-bridge`", `"--no-session-id`", `"--server-url`", $($Matches[1])]"
    } elseif ($inEntry -and $line -match '^bearer_token_env_var *=') {
      continue
    } else {
      $line
    }
  }
  Write-TextFile $codexToml (($out -join "`n").TrimEnd("`n") + "`n")
}

if ($status -ne 0) { throw "ai-memory setup failed (exit code $status)" }
