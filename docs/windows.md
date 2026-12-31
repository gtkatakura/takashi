# Windows

The Windows setup is [`windows/`](../windows), in PowerShell. It installs apps with winget and the runtimes and coding agents with mise, like the macOS setup, and puts the same agent harness, guards and agent settings in place.

## Run it

In Windows PowerShell or PowerShell 7, **not as administrator**:

```powershell
irm https://raw.githubusercontent.com/gtkatakura/takashi/main/windows/boot.ps1 | iex
```

| Before you run it | Why |
|---|---|
| Windows 11 with winget ("App Installer") | Every package comes from winget |
| A normal, not elevated, PowerShell | winget puts per-user apps such as Spotify and Discord in the wrong profile when elevated. Windows asks for permission (UAC) when an app installs for every user |
| Developer Mode, optional | Lets the setup link the slash commands and opencode files to the repository. Without it they are copies, refreshed when the setup runs again |

Run the same command again to update. To install from a branch:

```powershell
$env:TAKASHI_REF = '<branch>'; irm https://raw.githubusercontent.com/gtkatakura/takashi/<branch>/windows/boot.ps1 | iex
```

To run the installer again without cloning:

```powershell
powershell -ExecutionPolicy Bypass -File ~\.local\share\takashi\windows\install.ps1
```

## What it does

| Step | Script | What happens |
|---|---|---|
| 1 | [`boot.ps1`](../windows/boot.ps1) | Installs Git for Windows when missing. Deletes `~\.local\share\takashi` and clones it again, with LF line endings so Git Bash can run the shared scripts |
| 2 | [`install.ps1`](../windows/install.ps1) | Installs git, jq and mise, and puts mise's shims on the user PATH |
| 3 | [`install/profile.ps1`](../windows/install/profile.ps1) | Sets the execution policy of your user to `RemoteSigned`, and adds one line to the profile of Windows PowerShell and of PowerShell 7. The line checks that the file exists, since Documents is often in OneDrive and the profile reaches PCs without takashi |
| 4 | [`install/supply-chain.ps1`](../windows/install/supply-chain.ps1) | The [dependency-download guards](dependency-guards.md). The setup stops if they cannot be put in place |
| 5 | [`install/agent-settings.ps1`](../windows/install/agent-settings.ps1) | No telemetry, no co-author lines, git aliases (the shared bash scripts, run in Git Bash), and the Claude Code and Antigravity CLI status lines |
| 6 | [`install/apps.ps1`](../windows/install/apps.ps1) | Apps and CLI tools from winget, one line per package |
| 7 | [`install/coding-agents.ps1`](../windows/install/coding-agents.ps1) | Bun, Node.js, Claude Code, Codex, Antigravity CLI, pi, oh-my-pi, opencode, Grok CLI, RTK and ccusage through mise |
| 8 | [`install/agent-skills.ps1`](../windows/install/agent-skills.ps1) | The [agent harness](agent-harness.md): skills, slash commands, global instructions |
| 9 | [`install/ai-memory.ps1`](../windows/install/ai-memory.ps1) | ai-memory from its own Windows installer, wired into the agents. A failure here does not stop the setup |

An app that is already on the machine is left alone, however it got there: Chocolatey, its own installer or the Store. [`apps.ps1`](../windows/install/apps.ps1) looks for it by its name in Installed apps, by its command or by its folder, because winget alone knows only its own ids and would install a second copy. The same goes for a coding agent installed outside mise, such as Claude Code from winget: mise's shims come first on the PATH, and a second copy would quietly take over.

A winget package or a mise tool that fails to install is skipped with a warning, and the setup goes on. Git, jq, mise and the guards are the exceptions: without them it stops.

## Where it differs from macOS

| macOS | Windows |
|---|---|
| Ghostty | Windows Terminal and PowerShell 7 |
| Raycast, HyprMac | Nothing yet: see [follow-ups](#follow-ups) |
| Visual Studio Code | Not installed: Cursor only. `code` opens Cursor, like on the other systems |
| OrbStack | Docker Desktop, on WSL 2. It may ask for a reboot |
| `~/.bash_profile` and the bash aliases | [`windows/defaults/powershell/profile.ps1`](../windows/defaults/powershell/profile.ps1): the same aliases, variables and prompt in PowerShell |
| `alias cd=z` | `zoxide init powershell --cmd cd` |
| Symlinks for commands and opencode files | Symlinks with Developer Mode, copies without it |
| Expo Orbit, Rosetta 2 | Not installed: no Windows build in winget, or not needed |

The status lines stay the bash scripts in [`shared/defaults`](../shared/defaults). Their command names Git Bash by its full path, because a bare `bash` on Windows may be WSL's.

The profile removes some of PowerShell's built-in aliases in the sessions that load it, so the shared names work: `gc` is `git checkout` and no longer `Get-Content`, `gp` is `git pull`, `gcm` is `npx git-cz`, `r` is `reload`, `cat` is `bat -p`, `ls` is `eza` and `cd` is zoxide.

## Known gaps

- `rdocker` is not there: restart Docker Desktop from its tray icon.
- The ai-memory sync between machines ([`ai-memory-sync.md`](ai-memory-sync.md)) is not set up on Windows.
- The mise tools without a Windows build are skipped with a warning at the end of step 7.

## Follow-ups

- Tiling windows, a status bar and a launcher, in place of HyprMac and Raycast: komorebi with whkd and yasb, and PowerToys' Command Palette, with their config in the repository and keys close to Omarchy's (Super and a number for a workspace, Super and the arrows to move the focus). Windows keeps some Super keys for itself, such as Super+L, so a few need another modifier.

## Undo it

- Remove the line that loads `windows\defaults\powershell\profile.ps1` from both PowerShell profiles (`notepad $PROFILE`).
- Remove `%LOCALAPPDATA%\mise\shims` from the user PATH.
- The agent settings, guards and harness are the same files as on the other systems: see [what it changes](what-it-changes.md#undo-it).
- Apps: `winget uninstall --id <id>`, with the ids in [`apps.ps1`](../windows/install/apps.ps1).
