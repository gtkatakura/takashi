# Apps and command-line tools, from winget: the Windows side of macbook/install.sh. One line per package:
# delete a line to leave its tool out. A package winget cannot install is skipped with a warning.
# Windows asks for permission (UAC) when an app installs for every user.
#
# An app already on the machine is left alone, whoever installed it (Chocolatey, its own installer, the Store):
# winget's --no-upgrade only knows its own ids, and would install a second copy or fight the other manager
# over updates. Name is a regex on the program's name in "Installed apps"; Command and Path find
# portable tools and apps that do not register there.

$ErrorActionPreference = 'Stop'
. (Join-Path $HOME '.local\share\takashi\windows\lib.ps1')

Write-Green 'Installing apps and tools with winget'

$packages = @(
  # Shell: PowerShell 7 and Windows Terminal, in place of Ghostty
  @{ Id = 'Microsoft.PowerShell'; Command = 'pwsh' }
  @{ Id = 'Microsoft.WindowsTerminal' }

  # No tiling window manager or launcher yet, in place of HyprMac and Raycast: see docs/windows.md#follow-ups
  @{ Id = 'SuperUltra.superwhisper'; Name = '^superwhisper' }

  # Browsers
  @{ Id = 'Brave.Brave'; Name = '^Brave' }
  @{ Id = 'Google.Chrome'; Name = '^Google Chrome' }
  @{ Id = 'Mozilla.Firefox'; Name = '^Mozilla Firefox' }

  # Editors
  @{ Id = 'Anysphere.Cursor'; Name = '^Cursor'; Command = 'cursor' }
  @{ Id = 'Herdr.Herdr'; Name = '^herdr'; Command = 'herdr'; Path = '%LOCALAPPDATA%\Programs\herdr-app' }

  @{ Id = 'DBeaver.DBeaver.Community'; Name = '^DBeaver' }

  # Apps
  @{ Id = 'Discord.Discord'; Name = '^Discord' }
  @{ Id = 'SlackTechnologies.Slack'; Name = '^Slack' }
  @{ Id = 'Zoom.Zoom'; Name = '^Zoom' }
  @{ Id = 'Figma.Figma'; Name = '^Figma' }
  @{ Id = 'Spotify.Spotify'; Name = '^Spotify' }
  @{ Id = 'Obsidian.Obsidian'; Name = '^Obsidian' }
  @{ Id = 'Notion.Notion'; Name = '^Notion' }
  @{ Id = 'AgileBits.1Password.CLI'; Command = 'op' }

  # Mobile
  @{ Id = 'facebook.watchman'; Command = 'watchman' }
  @{ Id = 'Google.AndroidStudio'; Name = '^Android Studio' }
  @{ Id = 'Google.PlatformTools'; Command = 'adb' }
  @{ Id = 'Vysor.Vysor'; Name = '^Vysor' }

  @{ Id = 'Amazon.AWSVPNClient'; Name = '^AWS VPN Client' }

  # Terminal tools
  @{ Id = 'MikeFarah.yq'; Command = 'yq' }
  @{ Id = 'eza-community.eza'; Command = 'eza' }
  @{ Id = 'junegunn.fzf'; Command = 'fzf' }
  @{ Id = 'ajeetdsouza.zoxide'; Command = 'zoxide' }
  @{ Id = 'sharkdp.bat'; Command = 'bat' }
  @{ Id = 'GnuPG.GnuPG'; Name = '^GNU Privacy Guard|^Gpg4win'; Command = 'gpg' }
  @{ Id = 'GitHub.cli'; Command = 'gh' }
  @{ Id = 'JesseDuffield.lazygit'; Command = 'lazygit' }
  @{ Id = 'JesseDuffield.Lazydocker'; Command = 'lazydocker' }

  # Containers: Docker Desktop in place of OrbStack. It runs on WSL 2, which it sets up, and may ask for a reboot
  @{ Id = 'Docker.DockerDesktop'; Name = '^Docker Desktop' }

  # Charm tools
  @{ Id = 'charmbracelet.crush'; Command = 'crush' }
  @{ Id = 'charmbracelet.freeze'; Command = 'freeze' }
  @{ Id = 'charmbracelet.glow'; Command = 'glow' }
  @{ Id = 'charmbracelet.mods'; Command = 'mods' }
  @{ Id = 'charmbracelet.vhs'; Command = 'vhs' }

  # Benchmarking tool
  @{ Id = 'sharkdp.hyperfine'; Command = 'hyperfine' }

  # Color manipulation CLI
  @{ Id = 'sharkdp.pastel'; Command = 'pastel' }
)

$installedNames = Get-InstalledAppNames
$skipped = @()
foreach ($package in $packages) {
  $existing = Find-ExistingApp $package $installedNames
  if ($existing) {
    Write-Host "  $($package.Id): already there, $existing" -ForegroundColor DarkGray
    continue
  }
  if (-not (Install-WingetPackage $package.Id)) { $skipped += $package.Id }
}

if ($skipped) { Write-Yellow "Not installed: $($skipped -join ', '). Run winget install --id <id> to see why." }
