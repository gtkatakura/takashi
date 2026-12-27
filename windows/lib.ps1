# Helpers for the Windows setup. Dot-source it: . "$HOME\.local\share\takashi\windows\lib.ps1"
# Written for Windows PowerShell 5.1, which every Windows 11 has, so the setup needs nothing installed first.

$Takashi = Join-Path $HOME '.local\share\takashi'
$ConfigHome = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $HOME '.config' }

# Native tools print UTF-8: read it as UTF-8, or jq's output and the agents' settings come back garbled
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8

function Write-Green([string] $Text) { Write-Host $Text -ForegroundColor Green }
function Write-Yellow([string] $Text) { Write-Host $Text -ForegroundColor Yellow }
function Write-Red([string] $Text) { Write-Host $Text -ForegroundColor Red }

# PowerShell 5.1 does not stop on a native command that fails: run it through this to make it throw.
# It takes a script block, Invoke-Native { mise use -g bun@latest }, because a function's arguments lose `--`
function Invoke-Native([scriptblock] $Block) {
  $global:LASTEXITCODE = 0
  & $Block
  if ($LASTEXITCODE -ne 0) { throw "$($Block.ToString().Trim()) failed with exit code $LASTEXITCODE" }
}

# UTF-8 without a BOM and with LF: Set-Content and Out-File in 5.1 write neither, and jq, TOML readers and bash choke on a BOM
function Write-TextFile([string] $Path, [string] $Content) {
  $dir = Split-Path -Parent $Path
  if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  [IO.File]::WriteAllText($Path, ($Content -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
}

function Read-TextFile([string] $Path) {
  if (Test-Path -LiteralPath $Path) { [IO.File]::ReadAllText($Path) } else { '' }
}

# Reload PATH from the registry, so a tool winget or mise just installed runs in this same session
function Update-SessionPath {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = (@($machine, $user) | Where-Object { $_ }) -join ';'
}

# Add a folder to the user PATH, kept as an unexpanded string so entries like %JAVA_HOME%\bin keep following their variable
function Add-UserPath([string] $Dir, [switch] $Prepend) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
  try {
    $raw = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    $entries = @($raw -split ';' | Where-Object { $_ })
    $expanded = $entries | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') }
    if ($expanded -notcontains $Dir.TrimEnd('\')) {
      $entries = if ($Prepend) { @($Dir) + $entries } else { $entries + @($Dir) }
      $key.SetValue('Path', ($entries -join ';'), 'ExpandString')
      # Broadcasts WM_SETTINGCHANGE, so terminals opened from now on see the new PATH
      [Environment]::SetEnvironmentVariable('TAKASHI_PATH_NOTIFY', $null, 'User')
    }
  } finally {
    $key.Dispose()
  }
  if (($env:Path -split ';') -notcontains $Dir) {
    $env:Path = if ($Prepend) { "$Dir;$env:Path" } else { "$env:Path;$Dir" }
  }
}

# winget exit codes that mean the package is already there
$WingetAlreadyInstalled = @(-1978335189, -1978335135)

# Install one package with winget. -Required stops the setup when it fails; otherwise it warns and goes on
function Install-WingetPackage {
  param([Parameter(Mandatory)] [string] $Id, [string] $Source = 'winget', [switch] $Required)
  Write-Host "  $Id"
  winget install --id $Id --exact --source $Source --silent --no-upgrade `
    --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Null
  $code = $LASTEXITCODE
  if ($code -eq 0 -or $WingetAlreadyInstalled -contains $code) { return $true }
  $message = "winget could not install $Id (exit code $code)"
  if ($Required) { throw $message }
  Write-Yellow "  $message, skipping it"
  return $false
}

# The display names of every installed program, from the registry: these include apps that came from
# Chocolatey, from their own installer or from the Store, which winget lists without an id and would install again
function Get-InstalledAppNames {
  $keys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
  @(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName } | ForEach-Object { $_.DisplayName })
}

# Whether a package is already on the machine by another way than winget's id: a program name (regex),
# a command on the PATH, or a folder. Returns what was found, or $null
function Find-ExistingApp([hashtable] $Package, [string[]] $InstalledNames) {
  if ($Package.Name) {
    $match = $InstalledNames | Where-Object { $_ -match $Package.Name } | Select-Object -First 1
    if ($match) { return "installed as `"$match`"" }
  }
  if ($Package.Command) {
    $command = Get-Command $Package.Command -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return "on the PATH at $($command.Source)" }
  }
  if ($Package.Path) {
    $path = [Environment]::ExpandEnvironmentVariables($Package.Path)
    if (Test-Path -LiteralPath $path) { return "found at $path" }
  }
  return $null
}

# Run jq on a JSON settings file in place, creating it as {} when missing or empty.
# The filter goes through a file: Windows PowerShell 5.1 drops the double quotes inside native arguments
function Set-JsonFile([string] $Path, [string] $Filter) {
  if (-not (Read-TextFile $Path).Trim()) { Write-TextFile $Path '{}' }
  $filterFile = [IO.Path]::GetTempFileName()
  try {
    Write-TextFile $filterFile $Filter
    $result = & jq -f $filterFile $Path
    if ($LASTEXITCODE -ne 0) { throw "jq could not update $Path" }
    Write-TextFile $Path (($result -join "`n") + "`n")
  } finally {
    Remove-Item -LiteralPath $filterFile -Force -ErrorAction SilentlyContinue
  }
}

# Git for Windows' own bash, never C:\Windows\System32\bash.exe, which starts WSL
function Get-GitBash {
  $git = (Get-Command git -ErrorAction SilentlyContinue).Source
  if ($git) {
    # ...\Git\cmd\git.exe or ...\Git\bin\git.exe
    $bash = Join-Path (Split-Path -Parent (Split-Path -Parent $git)) 'bin\bash.exe'
    if (Test-Path -LiteralPath $bash) { return $bash }
  }
  foreach ($root in @($env:ProgramFiles, "$env:LOCALAPPDATA\Programs")) {
    $bash = Join-Path $root 'Git\bin\bash.exe'
    if (Test-Path -LiteralPath $bash) { return $bash }
  }
  throw 'Git Bash not found: install Git for Windows (winget install Git.Git)'
}

# Run one of the shared bash scripts that only edit files in the home folder, so both systems keep one copy of them
function Invoke-SharedBashScript([string] $RelativePath) {
  $script = (Join-Path $Takashi $RelativePath) -replace '\\', '/'
  $bash = Get-GitBash
  Invoke-Native { & $bash -c "source ~/.local/share/takashi/shared/defaults/bash/utils.sh && source '$script'" }
}

# A path for settings files that run their command through a shell: forward slashes work in cmd, PowerShell and bash
function ConvertTo-ForwardSlash([string] $Path) { $Path -replace '\\', '/' }
