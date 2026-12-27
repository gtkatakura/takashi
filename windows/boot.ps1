# Windows entry point. In Windows PowerShell or PowerShell 7, not as administrator:
#
#   irm https://raw.githubusercontent.com/gtkatakura/takashi/main/windows/boot.ps1 | iex
#
# It installs Git for Windows when it is missing, clones this repository into ~/.local/share/takashi
# and runs windows/install.ps1. $env:TAKASHI_REF picks a branch, e.g. to test a PR before it is merged.
#
# Everything runs inside one function, called on the last line, so a download cut short runs nothing,
# and errors are thrown rather than `exit`, so a failure under `iex` does not close the window.

function Start-TakashiBoot {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  # Windows PowerShell 5.1 may still default to TLS 1.0; GitHub needs 1.2
  if ($PSVersionTable.PSVersion.Major -lt 6) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  }

  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    # winget installs per-user apps (Spotify, Discord) into the administrator's profile, or refuses them
    throw 'Run the setup from a normal PowerShell, not as administrator. Windows asks for permission when an app needs it.'
  }

  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw 'winget is missing: install "App Installer" from the Microsoft Store, then run this again.'
  }

  Write-Host 'Begin installation (or abort with ctrl+c)...'

  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host 'Installing git...'
    winget install --id Git.Git --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
    if ($LASTEXITCODE -ne 0) { throw "winget could not install Git (exit code $LASTEXITCODE)" }
    $env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'
  }

  $ref = if ($env:TAKASHI_REF) { $env:TAKASHI_REF } else { 'main' }
  $takashi = Join-Path $HOME '.local\share\takashi'

  Write-Host "Cloning Takashi ($ref)..."
  if (Test-Path -LiteralPath $takashi) { Remove-Item -LiteralPath $takashi -Recurse -Force }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $takashi) | Out-Null
  # LF line endings: Git for Windows turns them into CRLF by default, and bash cannot run the shared scripts then
  git clone -q -c core.autocrlf=false -c core.symlinks=false -b $ref https://github.com/gtkatakura/takashi.git $takashi
  if ($LASTEXITCODE -ne 0) { throw "git clone failed (exit code $LASTEXITCODE)" }

  Write-Host 'Installation starting...'
  # A process of its own, so the execution policy does not block the cloned scripts
  $shell = (Get-Process -Id $PID).Path
  & $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $takashi 'windows\install.ps1')
  if ($LASTEXITCODE -ne 0) { throw "The setup stopped (exit code $LASTEXITCODE). Fix the error above and run the same command again." }
}

Start-TakashiBoot
