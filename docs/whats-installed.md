# What is installed

Every tool the setup scripts install, per system. The Omarchy side is one file per tool in [`omarchy/install`](../omarchy/install). The macOS side is [`macbook/install.sh`](../macbook/install.sh).

| In the tables | Meaning |
|---|---|
| yes | The setup installs it |
| included | It is a base package of Omarchy 4.6, so the setup leaves it alone |
| package | Omarchy offers it as an optional package. The setup does not install it |
| — | The setup does not install it |

## Browsers

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Brave | yes | yes | Privacy-focused browser with built-in ad blocking |
| Google Chrome | included | yes | Google's browser |
| Firefox | — | yes | Mozilla's browser |

## Editors and IDEs

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Cursor | yes | yes | Code editor with an agent, built on VS Code |
| Orca | yes | — | Runs coding agents in parallel. An AppImage in `~/.local/share/orca` that updates itself |
| Visual Studio Code | — | yes | Microsoft's code editor |
| Vim | yes | — | Command-line editor, and the editor git opens on both systems |
| JetBrains Toolbox | yes | — | Installs and updates the JetBrains IDEs |
| Android Studio | by hand | yes | IDE for Android. On Omarchy, install it from JetBrains Toolbox |

## Terminal

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Ghostty | — | yes | Terminal emulator, with [two shortcuts](../macbook/defaults/ghostty/config): a global one opens a window, Cmd+R searches the history |
| mise | included | yes | Installs and switches versions of languages and tools |
| Bun | when missing | yes | JavaScript runtime and package manager, through mise |
| Node.js | included | yes | JavaScript runtime. On macOS, through mise |
| GitHub CLI (`gh`) | package | yes | GitHub from the command line |
| AWS CLI v2 | yes | — | Amazon Web Services from the command line |
| Heroku CLI | yes | — | Heroku from the command line |
| jq | included | yes | Reads and reshapes JSON |
| yq | yes | yes | The same for YAML |
| eza | included | yes | A modern `ls` |
| fzf | included | yes | Fuzzy search for files and shell history |
| zoxide | included | yes | A `cd` that learns your habits |
| bat | included | — | A `cat` with syntax colours |
| lazygit | included | yes | Terminal interface for git |
| lazydocker | — | yes | Terminal interface for Docker |
| Hyperfine | yes | yes | Command-line benchmarks |
| Pastel | yes | yes | Generates, analyses and converts colours |
| grpcurl | yes | — | Talks to gRPC servers |
| mkcert | yes | — | Locally trusted development certificates |
| Comby | yes | — | Structural code search and replace |
| Watchman | yes | yes | File watching service |
| GnuPG | — | yes | Signs and encrypts |

### Charm tools

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| freeze | yes | yes | Images of code and terminal output |
| glow | yes | yes | Markdown in the terminal |
| mods | yes | yes | AI on the command line |
| sequin | yes | yes | Shows ANSI escape sequences in readable form |
| vhs | yes | yes | Terminal recordings from a script |
| Crush | package | yes | Charm's coding agent |
| gum | included | — | Prompts for shell scripts |

## AI

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Claude Code, Codex, opencode, oh-my-pi | package | yes | Coding agents. On macOS, through mise |
| pi | included | yes | Coding agent. On macOS, through mise |
| Antigravity CLI, Grok CLI | yes | yes | Coding agents, through mise |
| Agent skills | yes | yes | The [agent harness](agent-harness.md) |
| [ai-memory](https://aimemory.sh) | yes | yes | Local memory server shared by Claude Code, Codex, opencode and Antigravity. Hooks record every session on this machine, MCP searches them, and the notes are markdown files |
| Herdr | included | Apple Silicon | Terminal multiplexer and desktop app for coding agents |
| RTK | when missing | yes | Trims command output before it reaches an agent |
| ccusage | when missing | yes | Usage and cost of Claude Code, from its local logs |
| LM Studio | yes | — | Runs language models on the machine |

mise installs the newest version that is at least 7 days old, because the [cooldown](dependency-guards.md) applies to it. ai-memory comes from the AUR and from its Homebrew tap, so the cooldown does not cover it. [`shared/install/ai-memory.sh`](../shared/install/ai-memory.sh) wires the agents and leaves out the sessions from before the install.

RTK, ccusage and Bun also serve the [token cost study](token-cost/README.md) and its scripts.

## Databases and APIs

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| DBeaver Community | yes | yes | SQL client for most databases |
| Postman | yes | — | Builds and tests API requests |

## Containers and virtual machines

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Docker and Docker Compose | included | yes | Containers. On Omarchy, the setup starts Docker at boot |
| docker-hostmanager | yes | — | A container that writes each container's name into `/etc/hosts` |
| OrbStack | — | yes | Runs containers and Linux machines on a Mac |
| VirtualBox | yes | — | Virtual machines |
| Quickemu and Quickgui | yes | — | Creates and runs a virtual machine quickly |
| QEMU, libvirt and virt-manager | yes | — | Virtualization, for the Android emulator too |

## Mobile

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Android platform tools | — | yes | ADB and the other device tools |
| Vysor | yes | yes | Shows and controls an Android device |
| Expo Orbit | — | yes | Launches builds and manages simulators |

## Apps

| Tool | Omarchy | macOS | What it is |
|---|---|---|---|
| Discord | yes | yes | Voice and text chat. On Omarchy it replaces the web app |
| Slack | yes | yes | Team chat |
| Zoom | — | yes | Video calls |
| Spotify | yes | yes | Music |
| Obsidian | included | yes | Notes in Markdown files |
| Notion | — | yes | Notes and shared documents |
| Figma | — | yes | Interface design |
| Superwhisper | yes | yes | Dictation. On Omarchy, the setup makes it the backend for F9 and Right Alt |
| Raycast | — | yes | Launcher |
| HyprMac | — | yes | Tiling window manager in the style of Hyprland: automatic layout, ten workspaces, keyboard first |
| Steam | yes | — | Flatpak Steam, one instance per account side by side, each with its own launcher entry, managed with `steam-account`. See the [cheat sheet](../cheat-sheets/steam.md) |
| CoolerControl | yes | — | Shows temperatures and sets fan and pump speeds, by hand or with a curve. With liquidctl, for liquid coolers |
| AWS VPN Client | — | yes | Client for AWS Client VPN endpoints |
| 1Password CLI | — | yes | 1Password from the command line |
| Rosetta 2 | — | yes | Runs x86 apps on Apple Silicon |

## Shell and system settings

| Setting | Omarchy | macOS | What it is |
|---|---|---|---|
| Git aliases | yes | yes | [Shortcuts](../shared/install/terminal/set-git-aliases.sh) such as `git ls`, `git undo` and `git publish` |
| Shell aliases | yes | yes | [git, Docker, Cursor, the coding agents](../shared/defaults/bash/aliases.sh) and more |
| Claude Code status line | yes | yes | Model, running subagents, effort, git state, session time, context, cost, lines changed and the 7-day limit ([script](../shared/defaults/claude/statusline.sh)) |
| Antigravity CLI status line | yes | yes | Model, running subagents, effort, git state, context, cost, lines changed, 5-hour and weekly quota ([script](../shared/defaults/antigravity/statusline.sh)) |
| No telemetry | yes | yes | Turns off telemetry, error reporting and session sharing in Antigravity CLI, Claude Code, Codex, opencode, pi and `gh`, with [settings](../shared/install/terminal/set-agent-telemetry.sh) and [variables](../shared/defaults/bash/telemetry.sh). Copilot CLI only gets the general `DO_NOT_TRACK=1` |
| No agent attribution | yes | yes | Claude Code and Cursor CLI add no co-author trailer and no "Generated with" line to commits and PRs ([script](../shared/install/terminal/set-agent-attribution.sh)) |
| Dependency-download guards | yes | yes | See [their page](dependency-guards.md) |
| Prompt | yes | yes | A [Starship file](../omarchy/defaults/starship.toml) on Omarchy, a [short prompt with the git branch](../shared/defaults/bash/prompt.sh) on macOS |
| Two keyboard layouts | yes | — | US for code and US International for text, switched with Alt+Space. `kc` and `kt` pick one |
| Workspaces on the numpad | yes | — | Super and a numpad key switch the workspace. With Shift the window moves there, and with Shift+Alt it moves without taking you along |
| Discord shortcuts | yes | — | Alt+A mutes, Alt+D deafens |

These aliases start an agent without permission prompts: `cc` and `ccc` (Claude Code), `cx` and `cxc` (Codex, with no sandbox either) and `aa` (Antigravity CLI). `ccc` and `cxc` resume the last session. `c` opens Cursor and `a` opens Antigravity CLI: both replace Omarchy's own.

## How each system works

**Omarchy** is Arch Linux with the Hyprland compositor. The setup needs version 4 or later, on x86_64. It layers on top of Omarchy's defaults, and installs with Omarchy's own `omarchy-pkg-add` and `omarchy-pkg-aur-add` (pacman, the `[omarchy]` repository and the AUR), preferring prebuilt packages. Keyboard layouts and numpad keys are Lua files loaded from Hyprland's `input.lua` and `bindings.lua`.

**macOS** installs with Homebrew. HyprMac gives it tiling windows and workspaces like the Omarchy desktop.

## Known gaps on macOS

- The shared alias `cat` calls `bat`, which the macOS setup does not install. Run `brew install bat`.
- The setup writes its line to `~/.bash_profile` only. A Mac opens zsh by default, which does not read that file. Add the same line to `~/.zshrc`.
