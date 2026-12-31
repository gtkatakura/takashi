# The takashi profile for Windows PowerShell 5.1 and PowerShell 7: the same aliases, variables and prompt
# as shared/defaults/bash, in PowerShell. windows/install/profile.ps1 adds the line that loads it.

# --- Variables (shared/defaults/bash/telemetry.sh, supply-chain.sh, git.sh) ---

# https://consoledonottrack.com/
$env:DO_NOT_TRACK = '1'
$env:DISABLE_TELEMETRY = '1'
$env:DISABLE_ERROR_REPORTING = '1'
$env:OPENCODE_DISABLE_SHARE = 'true'
$env:PI_TELEMETRY = '0'
$env:GH_TELEMETRY = 'false'

# No background self-update: these change only through `mise upgrade`
$env:COPILOT_AUTO_UPDATE = 'false'
$env:AGY_CLI_DISABLE_AUTO_UPDATE = 'true'

# pip outside a virtualenv can't touch the user or system site-packages
$env:PIP_REQUIRE_VIRTUALENV = '1'

# Git for Windows ships vim
$env:GIT_EDITOR = 'vim'

# --- Built-in aliases in the way ---
# PowerShell maps these names to its own cmdlets (gc is Get-Content, gp Get-ItemProperty, r Invoke-History...).
# Removing them here affects only the sessions that load this profile
foreach ($name in 'cat', 'ls', 'gc', 'gp', 'gcm', 'r', 'p', 'w', 'e', 'c', 'a', 'ga', 'gb', 'gd', 'gr', 'gs', 'd', 'g', 'm', 'n', 'y') {
  if (Test-Path "Alias:$name") { Remove-Item "Alias:$name" -Force -ErrorAction SilentlyContinue }
}

function Test-Command([string] $Name) { [bool](Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue) }

# --- Shell ---

if (Test-Command bat) { function cat { bat -p @args } } else { Set-Alias cat Get-Content -Scope Global }

if (Test-Command eza) {
  function ls { eza -lh --group-directories-first @args }
  function lsa { eza -lh --group-directories-first -a @args }
  function lt { eza --tree --level=2 --long --git @args }
  function lta { eza --tree --level=2 --long --git -a @args }
} else {
  Set-Alias ls Get-ChildItem -Scope Global
}

if (Test-Command fzf) {
  function ff { fzf --preview 'bat --style=numbers --color=always {}' @args }
}

# zoxide takes over cd, like `alias cd=z` on the other systems
if (Test-Command zoxide) {
  Invoke-Expression (& { (zoxide init powershell --cmd cd | Out-String) })
}

function .. { Set-Location .. }
function ... { Set-Location ..\.. }
function .... { Set-Location ..\..\.. }

# --- AWS ---

function awslocal {
  $saved = @{ id = $env:AWS_ACCESS_KEY_ID; secret = $env:AWS_SECRET_ACCESS_KEY; region = $env:AWS_DEFAULT_REGION }
  $region = if ($env:DEFAULT_REGION) { $env:DEFAULT_REGION } else { $env:AWS_DEFAULT_REGION }
  $hostName = if ($env:LOCALSTACK_HOST) { $env:LOCALSTACK_HOST } else { 'localhost' }
  try {
    $env:AWS_ACCESS_KEY_ID = 'test'; $env:AWS_SECRET_ACCESS_KEY = 'test'; $env:AWS_DEFAULT_REGION = $region
    aws --endpoint-url="http://${hostName}:4566" @args
  } finally {
    $env:AWS_ACCESS_KEY_ID = $saved.id; $env:AWS_SECRET_ACCESS_KEY = $saved.secret; $env:AWS_DEFAULT_REGION = $saved.region
  }
}

# --- Editors ---

function code { cursor @args }
function c { cursor . }
function n { if ($args.Count -eq 0) { vim . } else { vim @args } }

# --- Coding agents. cc, cx and aa run without permission prompts ---

function cc { claude --dangerously-skip-permissions @args }
function ccc { claude --dangerously-skip-permissions --continue @args }
function cx { codex --dangerously-bypass-approvals-and-sandbox @args }
function cxc { codex --dangerously-bypass-approvals-and-sandbox resume --last @args }
function a { agy @args }
function aa { agy --dangerously-skip-permissions @args }

# --- Git ---

function g { git @args }
function gp { git pull @args }
function gs { git status @args }
function ga { git add @args }
function gr { git reset @args }
function gb { git branch @args }
function gd { git diff @args }
function gc { git checkout @args }
function gco { git commit @args }
function gls { git ls @args }
function gldr { git ldr @args }
function gcm { npx git-cz @args }
function gcwip { git commit -m 'wip' --no-verify @args }
function lzg { lazygit @args }

# Check out the first branch whose name contains the text
function gor([string] $Pattern) {
  $branch = git branch | Where-Object { $_ -like "*$Pattern*" } | Select-Object -First 1
  if ($branch) { git checkout ($branch -replace '^[* ]+', '').Trim() }
}

# Check out main, or master
function gom {
  $branch = git branch | ForEach-Object { ($_ -replace '^[* ]+', '').Trim() } | Where-Object { $_ -eq 'main' -or $_ -eq 'master' } | Select-Object -First 1
  if ($branch) { git checkout $branch }
}

# Open the pull request of this branch in the browser, or the repository on this branch
function w {
  gh pr view *> $null
  if ($LASTEXITCODE -eq 0) {
    gh pr view --web
  } elseif (git upstream-name 2> $null) {
    gh repo view --web --branch="$(git branch-name)"
  } else {
    gh repo view --web
  }
}

# --- Docker ---

function d { docker @args }
function dc { docker compose @args }
function dcu { docker compose up @args }
function dcd { docker compose down @args }
function dcs { docker compose stop @args }
function dcr { docker compose run @args }
function dcrr { docker compose run --rm @args }
function dcb { docker compose run --rm --service-ports @args }
function lzd { lazydocker @args }

# --- Node.js and make ---

function m { make @args }
function y { yarn @args }
function turbo { npx turbo @args }
function eas { npx eas @args }
function p { pnpm @args }

# --- Utilities ---

function checkip { (Invoke-RestMethod https://checkip.amazonaws.com).Trim() }
function checkip6 { (Invoke-RestMethod https://ifconfig.me).Trim() }

# A fresh shell in place of this one: re-running the profile here would keep removed functions and variables
function reload {
  & (Get-Process -Id $PID).Path -NoLogo
  exit
}
function r { reload }
function rr { Clear-Host; reload }

# Stop the processes listening on a TCP port
function killport([int] $Port) {
  Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique |
    ForEach-Object { Stop-Process -Id $_ -Force }
}
function kp([int] $Port) { killport $Port }
function e { exit }

# --- Prompt: the folder and the git branch, like shared/defaults/bash/prompt.sh ---

$global:TakashiHasGit = Test-Command git

function prompt {
  $branch = if ($global:TakashiHasGit) { git rev-parse --abbrev-ref HEAD 2> $null }
  $esc = [char]27
  $location = $executionContext.SessionState.Path.CurrentLocation.Path -replace [regex]::Escape($HOME), '~'
  $git = if ($branch) { "$esc[0;33m($branch) " } else { '' }
  "$esc[0;32m$location $git$esc[0m$ "
}
