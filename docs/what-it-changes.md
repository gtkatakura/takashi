# What the setup changes

Every file and setting the setup scripts write, besides the [packages they install](whats-installed.md). Read from the scripts, which are linked in each section.

"Overwritten" means your own content in that file is lost. "Set" means only the named keys change, and the rest of the file stays.

## On both systems

| Where | Change | Written by |
|---|---|---|
| `~/.local/share/takashi` | Deleted and cloned again on every run | [`omarchy/boot.sh`](../omarchy/boot.sh), [`macbook/boot.sh`](../macbook/boot.sh) |
| Global git config | The aliases of this setup are set | [`set-git-aliases.sh`](../shared/install/terminal/set-git-aliases.sh) |
| `~/.claude`, `~/.agents`, `~/.codex/AGENTS.md`, `~/.config/opencode` | The [agent harness](agent-harness.md): skills copied, commands and agents linked, instructions in a marked block | [`agent-skills.sh`](../shared/install/agent-skills.sh) |
| ai-memory | A local service, hooks and an MCP server for Claude Code, Codex, opencode and Antigravity, on port 19374. It records every session on this machine | [`ai-memory.sh`](../shared/install/ai-memory.sh) |

Only if you [share ai-memory between machines](ai-memory-sync.md): `~/.config/takashi/ai-memory-sync.json`, `~/.local/state/takashi/ai-memory-sync`, two programs in `~/.local/bin` and a job that runs every 10 minutes. Written by [`ai-memory-sync.sh`](../shared/install/ai-memory-sync.sh).

### Settings of the coding agents

Each file is created when it is missing, so an agent installed later picks it up.

| File | Set |
|---|---|
| `~/.claude/settings.json` | Status line (replaces yours), empty commit and PR attribution, no telemetry, no error reports, no self-update |
| `~/.codex/config.toml` | No analytics, no update check at startup, the ai-memory MCP server |
| `~/.config/opencode/opencode.json` | No session sharing, no self-update |
| `~/.gemini/antigravity-cli/settings.json` | Status line (replaces yours), no telemetry |
| `~/.cursor/cli-config.json` | No attribution in commits and PRs |
| `~/.copilot/config.json` | No self-update |
| `~/.grok/config.toml` | No self-update |
| `~/.pi/agent/settings.json` | No install telemetry |

### Settings of the package managers

Written by [`set-supply-chain.sh`](../shared/install/terminal/set-supply-chain.sh). [Dependency-download guards](dependency-guards.md) explains them.

| Where | Change |
|---|---|
| `~/.config/.bunfig.toml` | Overwritten |
| `~/.config/aube/config.toml` | Overwritten |
| `~/.local/share/bun-security-scanner` | The scanner, installed there |
| mise settings | `minimum_release_age` and `paranoid` set |
| npm user config | `min-release-age`, `strict-allow-scripts`, `allow-git` and `allow-remote` set |
| pnpm global config, for 10 and 11+ | `minimumReleaseAge` and `trustPolicy` set |
| `~/.config/uv/uv.toml` | `exclude-newer` set, unless you already have one |
| Bundler global config, when Bundler is installed | `cooldown` set |

On macOS, `~/.bunfig.toml` and `~/Library/Application Support/aube/config.toml` are replaced by links to the first two files, unless `XDG_CONFIG_HOME` points somewhere else.

## On Omarchy

| Where | Change | Written by |
|---|---|---|
| The whole system | Updated first, with `omarchy-update -y` | [`omarchy/install.sh`](../omarchy/install.sh) |
| `~/.bashrc` | One `source` line, right after Omarchy's own | [`omarchy/install/terminal.sh`](../omarchy/install/terminal.sh) |
| `~/.config/hypr/input.lua` | One line that loads the keyboard layouts | [`set-keyboard.sh`](../omarchy/install/terminal/set-keyboard.sh) |
| `~/.config/hypr/bindings.lua` | Two lines, for the numpad keys and the Discord shortcuts | [`set-hypr-numpad-bindings.sh`](../omarchy/install/desktop/set-hypr-numpad-bindings.sh), [`app-discord.sh`](../omarchy/install/desktop/app-discord.sh) |
| Docker | Starts at boot. The `docker-hostmanager` container always runs, reads the Docker socket and writes to `/etc/hosts` | [`apps-docker.sh`](../omarchy/install/terminal/apps-docker.sh) |
| CoolerControl | Its daemon starts at boot, and listens only on this machine. It changes no fan or pump speed until you set one in the app | [`app-coolercontrol.sh`](../omarchy/install/desktop/app-coolercontrol.sh) |
| Your user | Joins the `kvm` and `libvirt` groups. The libvirt socket starts at boot | [`app-android-studio.sh`](../omarchy/install/desktop/app-android-studio.sh) |
| Discord | The web app is removed, `~/.config/discord-flags.conf` is overwritten, the update prompt is turned off | [`app-discord.sh`](../omarchy/install/desktop/app-discord.sh) |
| Dictation | Superwhisper becomes the backend | [`app-superwhisper.sh`](../omarchy/install/desktop/app-superwhisper.sh) |
| Flatpak | Flathub is added for your user | [`app-steam.sh`](../omarchy/install/desktop/app-steam.sh) |
| `~/.local/bin/steam-account` | A link into the clone | [`app-steam.sh`](../omarchy/install/desktop/app-steam.sh) |
| `~/.local/share/applications` | Launcher entries for Orca and Steam | [`app-orca.sh`](../omarchy/install/desktop/app-orca.sh), [`app-steam.sh`](../omarchy/install/desktop/app-steam.sh) |

The Hyprland lines are guarded: Hyprland keeps loading when the clone is gone. At the end the setup offers to remove leftover build packages, then to reboot.

## On macOS

| Where | Change |
|---|---|
| Homebrew | Installed when it is missing |
| `~/.bash_profile` | One `source` line at the end |
| `~/.config/ghostty/config` | One import line at the top |
| Rosetta 2 | Requested with `sudo` |

All four are in [`macbook/boot.sh`](../macbook/boot.sh) and [`macbook/install.sh`](../macbook/install.sh).

## In the shell

The `source` line loads the [aliases](../shared/defaults/bash/aliases.sh), the prompt, `GIT_EDITOR=vim`, `PIP_REQUIRE_VIRTUALENV=1` and the variables that turn off [telemetry](../shared/defaults/bash/telemetry.sh). They come straight from the clone, so a new shell uses whatever the clone holds.

## Undo it

There is no uninstall command. By hand:

1. Remove the `source` line from your startup file, before you delete the clone.
2. If you share the memory, run `bash ~/.local/share/takashi/shared/install/ai-memory-sync.sh --remove`. Then run `ai-memory uninstall --apply --mcp-url http://127.0.0.1:19374/mcp`. Both keep the recorded notes.
3. Remove the block between `<!-- takashi:begin -->` and `<!-- takashi:end -->` in `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`.
4. Remove the settings above that you do not want.
5. Delete `~/.local/share/takashi`, and the links that pointed into it.

Packages stay installed. Remove them with your package manager.
