# Settings of the coding agents and of git, the same as on the other systems.
# The shared scripts that only edit files in the home folder run as they are, in Git Bash; the status lines
# need a Windows path to bash, so they are set here.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

Write-Green 'Turning off telemetry and co-author lines in the coding agents'
Invoke-SharedBashScript 'shared\install\terminal\set-agent-telemetry.sh'
Invoke-SharedBashScript 'shared\install\terminal\set-agent-attribution.sh'

Write-Green 'Adding git aliases'
Invoke-SharedBashScript 'shared\install\terminal\set-git-aliases.sh'

# The status lines are bash scripts that read the session with jq. Git Bash runs them, named by its full path:
# a bare `bash` may be C:\Windows\System32\bash.exe, which starts WSL
Write-Green 'Setting the Claude Code and Antigravity CLI status lines'
$bash = ConvertTo-ForwardSlash (Get-GitBash)

function Get-StatusLineCommand([string] $RelativePath) {
  $script = ConvertTo-ForwardSlash (Join-Path $Takashi $RelativePath)
  "`"$bash`" `"$script`""
}

# The command reaches jq through the environment: Windows PowerShell 5.1 would drop its quotes in an argument
function Set-StatusLine([string] $SettingsPath, [string] $Command) {
  $env:TAKASHI_STATUSLINE = $Command
  try {
    Set-JsonFile $SettingsPath '.statusLine = {type: "command", command: env.TAKASHI_STATUSLINE}'
  } finally {
    Remove-Item Env:TAKASHI_STATUSLINE -ErrorAction SilentlyContinue
  }
}

Set-StatusLine (Join-Path $HOME '.claude\settings.json') (Get-StatusLineCommand 'shared\defaults\claude\statusline.sh')
Set-StatusLine (Join-Path $HOME '.gemini\antigravity-cli\settings.json') (Get-StatusLineCommand 'shared\defaults\antigravity\statusline.sh')
