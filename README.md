<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-hero-dark.svg">
  <img src="docs/assets/banner-hero-light.svg" alt="takashi: one command sets up the whole machine. Shell, apps, coding agents and guards on package downloads, on Omarchy and macOS. Or take only the agent skills, for Claude Code, Codex and opencode, such as proof, review-changes, work-verify-claims, swarm, mission, git-pr, ci-tune, research, parity, video, ui-review, code-simplify. The command is bash &lt;(curl -fsSL setup.gtkatakura.com/install.sh). It edits files in your home folder: read what it changes first." width="100%">
</picture>

<p align="center">
  <a href="#what-it-does"><b>What it does</b></a> &nbsp;·&nbsp;
  <a href="#set-up-a-machine"><b>Set up</b></a> &nbsp;·&nbsp;
  <a href="#what-it-changes">What it changes</a> &nbsp;·&nbsp;
  <a href="#agent-harness"><b>Agent harness</b></a> &nbsp;·&nbsp;
  <a href="#take-only-the-skills">Only the skills</a> &nbsp;·&nbsp;
  <a href="#dependency-download-guards">Guards</a> &nbsp;·&nbsp;
  <a href="#make-it-yours">Make it yours</a> &nbsp;·&nbsp;
  <a href="#repository-layout">Layout</a>
</p>

# takashi

The scripts that set up my machines, on [Omarchy](https://omarchy.org) and macOS, and the agent harness I use on them: skills, commands and global instructions for Claude Code, Codex and opencode. Run it all with one command, or take only the skills. [setup.gtkatakura.com](https://setup.gtkatakura.com) shows each piece in depth.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-what-it-does-dark.svg">
  <img src="docs/assets/section-what-it-does-light.svg" alt="What it does: takashi / machine setup · agent harness · package guards" width="100%">
</picture>

## What it does

takashi turns a fresh install into a machine ready for web, mobile (React Native and Android) and DevOps work. It has three parts:

| Part | What you get |
|---|---|
| Machine setup | Browsers, editors, terminal tools, containers, coding agents, shell and git aliases: [the full list, per system](docs/whats-installed.md) |
| [Agent harness](#agent-harness) | Skills, slash commands and global instructions, shared by Claude Code, Codex and opencode |
| [Package guards](#dependency-download-guards) | A 7-day cooldown on what Bun, npm, pnpm, uv and mise download, and a malware scanner in Bun |

```sh
bash <(curl -fsSL setup.gtkatakura.com/install.sh)
npx skills add https://github.com/gtkatakura/takashi/tree/main/shared/defaults/agents/skills -g -s '*'
```

The first line sets up the whole machine. Read [what it changes](#what-it-changes) before you run it. The second line installs only the skills, and leaves the rest of the machine alone.

This is one person's setup, not a framework. It has no menu to pick parts from: to leave something out, [make it yours](#make-it-yours).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-set-up-a-machine-dark.svg">
  <img src="docs/assets/section-set-up-a-machine-light.svg" alt="Set up a machine: takashi / Omarchy · macOS · one command" width="100%">
</picture>

## Set up a machine

On the machine you want to set up, run this in Bash or zsh:

```sh
bash <(curl -fsSL setup.gtkatakura.com/install.sh)
```

| System | Before you run it |
|---|---|
| Omarchy | Version 4 or later, on x86_64 |
| macOS | Nothing on Apple Silicon: Homebrew is installed when it is missing. On an Intel Mac, install Homebrew first |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-one-command-dark.svg">
  <img src="docs/assets/diagram-one-command-light.svg" alt="What one command does. install.sh is this repository's boot.sh: it reads the system's name. On any system other than Omarchy and macOS it stops and changes nothing. On Omarchy: 1, clone: deletes ~/.local/share/takashi, clones it again. 2, check and update: needs x86_64, asks for sudo, updates the system. 3, shared setup: package guards, agent settings, git aliases. 4, terminal: a line in ~/.bashrc, CLI tools, Docker at boot. 5, agent harness: skills, commands, global instructions. 6, desktop: apps, Steam, Hyprland keys; offers a reboot. On macOS: 1, Homebrew, git, clone: deletes ~/.local/share/takashi, clones it again. 2, shell and apps: a line in ~/.bash_profile, casks and formulas. 3, shared setup: package guards, agent settings, git aliases. 4, coding agents: Claude Code, Codex and five more, with mise. 5, agent harness: skills, commands, global instructions. 6, the rest: ai-memory, more CLI tools, Rosetta 2 with sudo. The shared setup and the agent harness run from the same files in shared/ on both systems." width="100%">
</picture>

`install.sh` is this repository's [`boot.sh`](boot.sh). It reads the system's name, then runs [`omarchy/boot.sh`](omarchy/boot.sh) or [`macbook/boot.sh`](macbook/boot.sh) from GitHub.

Run the same command again to update. It fetches the newest version and goes through every step again. To install from a branch, for example to test a pull request, name the branch:

```sh
TAKASHI_REF=<branch> bash <(curl -fsSL setup.gtkatakura.com/install.sh)
```

### After the setup

Some steps need you: `gh auth login`, browser and editor sync, SSH keys in 1Password, and a few permissions. [MANUAL_SETUP.md](MANUAL_SETUP.md) lists them.

On Omarchy, install Claude Code, Codex and opencode from Omarchy's own packages. This setup adds only Antigravity CLI and Grok CLI there. On macOS it installs them all.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-what-it-changes-dark.svg">
  <img src="docs/assets/section-what-it-changes-light.svg" alt="What it changes: takashi / startup file · agent settings · sudo" width="100%">
</picture>

## What it changes

The setup works on your real home folder and on the whole system, with `sudo`. These are the main changes. [Every file it writes](docs/what-it-changes.md) is listed in the docs.

| Where | What happens |
|---|---|
| `~/.local/share/takashi` | Deleted and cloned again on every run. Changes you made there are lost |
| `~/.bashrc` on Omarchy, `~/.bash_profile` on macOS | One new line, which loads the aliases and the prompt. For zsh, add the same line to `~/.zshrc` |
| Git | Global aliases, such as `git ls` and `git publish` |
| Settings of the coding agents | A status line, which replaces yours. No telemetry, no co-author lines, no self-update |
| `~/.config/.bunfig.toml`, `~/.config/aube/config.toml` | Overwritten with the guards. npm, pnpm, uv and mise get single settings |
| `~/.claude`, `~/.agents`, `~/.codex`, `~/.config/opencode` | The agent harness. A real file is never replaced by a link |
| [ai-memory](https://aimemory.sh) | A local service that records the sessions of Claude Code, Codex, opencode and Antigravity on this machine |
| Omarchy itself | A full system update first. Docker starts at boot, a container writes container names into `/etc/hosts`, and your user joins the `kvm` and `libvirt` groups. Hyprland loads three small files from the clone |
| macOS itself | Homebrew packages, Rosetta 2, and one line in the Ghostty settings |

There is no uninstall command. The docs say [how to undo it by hand](docs/what-it-changes.md#undo-it).

The aliases `cc`, `cx` and `aa` start Claude Code, Codex and Antigravity CLI **without permission prompts**. Type the full command name when you want the prompts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-agent-harness-dark.svg">
  <img src="docs/assets/section-agent-harness-light.svg" alt="Agent harness: takashi / skills · commands · global instructions" width="100%">
</picture>

## Agent harness

A skill is a folder of instructions that an agent loads when the task matches. These are the ones I wrote:

| When you need to | Skill | What it does |
|---|---|---|
| **Trust a result** | [`work-verify-claims`](shared/defaults/agents/skills/work-verify-claims/SKILL.md) | Labels each claim as verified or inferred, and says what was not tested. It loads by itself |
| | [`proof`](shared/defaults/agents/skills/proof/SKILL.md) | Turns a task's description into promises, runs one script on the base and on the change, and gives a verdict per promise |
| | [`skeptic`](shared/defaults/agents/skills/skeptic/SKILL.md) | Sends an idea or a plan to a fresh subagent that looks for what breaks, and accepts what holds |
| **Review** | [`review-changes`](shared/defaults/agents/skills/review-changes/SKILL.md) | Reviews a pull request, local changes or a plan on three axes: standards, spec and failures. It changes nothing |
| | [`git-watch-commits`](shared/defaults/agents/skills/git-watch-commits/SKILL.md) | Reviews or fixes each new commit against a checklist, and spends no tokens while none lands |
| | [`ui-review`](shared/defaults/agents/skills/ui-review/SKILL.md) | Drives a running web app on an emulated phone and a slow network. Each problem comes with a screenshot or a measurement |
| **Ship** | [`git-pr`](shared/defaults/agents/skills/git-pr/SKILL.md) | Pushes, follows CI until it is green on the last commit, and keeps the pull request description true |
| | [`ci-tune`](shared/defaults/agents/skills/ci-tune/SKILL.md) | Makes pull request CI faster, one change at a time, with cold and warm benchmarks |
| | [`readme`](shared/defaults/agents/skills/readme/SKILL.md) | Audits or rewrites a README to one house style, with generated banners. This page came from it |
| **Change code** | [`code-simplify`](shared/defaults/agents/skills/code-simplify/SKILL.md) | Refactors in small verified steps, one simplification per commit |
| | [`code-spike-library`](shared/defaults/agents/skills/code-spike-library/SKILL.md) | Tests a library before you adopt it, with a pass or fail check per capability |
| **Let agents decide** | [`design-principles`](shared/defaults/agents/skills/design-principles/SKILL.md) | Writes the principles you decide by, from decisions you already made, and tests an agent on others it has not seen before it may decide alone |
| | [`project-goals`](shared/defaults/agents/skills/project-goals/SKILL.md) | Defines how the project and each subsystem measure success, with a command and today's number for each |
| | [`empirical-research`](shared/defaults/agents/skills/empirical-research/SKILL.md) | Checks a new idea against those principles and goals, and runs the smallest experiment that could prove it wrong |
| **Decide** | [`research`](shared/defaults/agents/skills/research/SKILL.md) | Runs a study that supports one decision, with independent authors, a separate judge and an audit |
| | [`parity`](shared/defaults/agents/skills/parity/SKILL.md) | Compares a tool with the one it wants to replace, and maps each gap |
| | [`council`](shared/defaults/agents/skills/council/SKILL.md) | Asks Claude, Codex and Antigravity the same question, then weighs the answers. It needs the Herdr desktop app |
| **Run long or parallel work** | [`mission`](shared/defaults/agents/skills/mission/SKILL.md) | Keeps the plan, the progress and the decisions in one file, and writes the status, a live page and the handoff from it |
| | [`swarm`](shared/defaults/agents/skills/swarm/SKILL.md) | Leads a swarm of agents planned as a dependency graph, with a model per task, a worktree each, one queue for heavy commands and review by another vendor |
| **Present** | [`page-templates`](shared/defaults/agents/skills/page-templates/SKILL.md) | Twenty tested HTML templates for reports, reviews, status boards and decks |
| | [`video`](shared/defaults/agents/skills/video/SKILL.md) | Makes a narrated video from one script file, which drives the voice, the captions and the checks |

[setup.gtkatakura.com/agent-harness](https://setup.gtkatakura.com/agent-harness) shows how they work.

### Take only the skills

```sh
npx skills add https://github.com/gtkatakura/takashi/tree/main/shared/defaults/agents/skills -g -s '*'
```

It needs Node. For one skill, put its name in the place of the star: `-s proof`. The helper scripts of `git-watch-commits`, `mission`, `proof`, `swarm` and `video` run on Bun, those of `ci-tune` on Python 3, and those of `readme` on both.

The slash commands, the opencode agents, the global instructions and the [skills from other authors](docs/agent-harness.md#skills-from-other-authors) come only with the full setup.

### Where the full setup puts it

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagram-harness-dark.svg">
  <img src="docs/assets/diagram-harness-light.svg" alt="Where shared/install/agent-skills.sh puts the folder shared/defaults/agents for each agent. skills/ is copied to ~/.claude/skills for Claude Code, copied to ~/.agents/skills for Codex, copied to ~/.agents/skills for opencode. prompts/ is linked to ~/.claude/commands for Claude Code, linked to ~/.config/opencode/commands for opencode. AGENTS.md is copied to ~/.claude/CLAUDE.md (a marked block) for Claude Code, copied to ~/.codex/AGENTS.md (a marked block) for Codex, linked to ~/.config/opencode/AGENTS.md for opencode. opencode/ is linked to ~/.config/opencode (agents/, opencode.jsonc) for opencode. Codex has no slash commands: type $ and a skill's name. A link follows the repository on its own. A copy changes only when the script runs again." width="100%">
</picture>

Everything comes from [`shared/defaults/agents`](shared/defaults/agents). After you edit a skill there, [refresh the copies](docs/agent-harness.md#refresh-it) with one command. The same page lists the slash commands and the two opencode agents.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-dependency-download-guards-dark.svg">
  <img src="docs/assets/section-dependency-download-guards-light.svg" alt="Dependency-download guards: takashi / 7-day cooldown · malware scanner" width="100%">
</picture>

## Dependency-download guards

Bun, npm, pnpm, uv, mise and Bundler get strict settings of their own, written before the setup installs anything through them. There is no proxy, no alias and no wrapper script, so `bun run`, `bun test` and `python3` cost nothing extra.

| Guard | What it does | Covers |
|---|---|---|
| 7-day cooldown | Refuses a version published less than 7 days ago | Bun, npm, pnpm, uv, mise, Bundler 4.0.13+ |
| [Socket](https://socket.dev) malware scanner | Stops the install when a package in the tree is known malware | Bun, and the `npm:` tools of mise |
| Install scripts | Run only after you approve them | Bun, npm, pnpm, mise |
| pip | Installs only inside a virtualenv | pip |

Check it in an empty folder:

```sh
cd "$(mktemp -d)" && bun add safe-chain-test
```

It must stop with `FATAL` and exit 1. The package is a harmless placeholder that Socket flags as malware.

The scanner fails closed: with no network, or with Socket down, `bun install` stops. Go modules, Homebrew, pacman and AUR packages are not covered. [The guards page](docs/dependency-guards.md) has each setting, what to do when an install is stopped, and how to work offline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-make-it-yours-dark.svg">
  <img src="docs/assets/section-make-it-yours-light.svg" alt="Make it yours: takashi / fork · three boot.sh files · TAKASHI_REF" width="100%">
</picture>

## Make it yours

Fork it, point it at your fork, and delete what you do not want:

1. Fork the repository.
2. Change `gtkatakura/takashi` to your fork in the three boot files: [`boot.sh`](boot.sh), [`omarchy/boot.sh`](omarchy/boot.sh) and [`macbook/boot.sh`](macbook/boot.sh).
3. Keep the folder name `~/.local/share/takashi`. The scripts use that path.
4. Edit what you want different:

| To change | Edit |
|---|---|
| The tools on Omarchy | [`omarchy/install`](omarchy/install): one file per tool. Delete a file to leave its tool out |
| The tools on macOS | [`macbook/install.sh`](macbook/install.sh): one line per package |
| The aliases | [`shared/defaults/bash/aliases.sh`](shared/defaults/bash/aliases.sh) |
| The global instructions | [`shared/defaults/agents/AGENTS.md`](shared/defaults/agents/AGENTS.md). They are written for me, so replace them |
| The skills | [`shared/defaults/agents/skills`](shared/defaults/agents/skills): one folder per skill |

Then run your own copy:

```sh
bash <(curl -fsSL https://raw.githubusercontent.com/<you>/takashi/main/boot.sh)
```

The repository has no license file yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/section-repository-layout-dark.svg">
  <img src="docs/assets/section-repository-layout-light.svg" alt="Repository layout: takashi / omarchy · macbook · shared · docs" width="100%">
</picture>

## Repository layout

Each system has its folder, and what both use is in `shared/`.

| Path | What |
|---|---|
| [`boot.sh`](boot.sh) | The entry point, served as `install.sh` |
| [`omarchy/`](omarchy) | The Omarchy setup, and its Hyprland and shell files |
| [`macbook/`](macbook) | The macOS setup, and the token cost scripts |
| [`shared/install`](shared/install) | The setup steps both systems run |
| [`shared/defaults`](shared/defaults) | Aliases, status lines, the scanner and the agent harness |
| [`cheat-sheets/`](cheat-sheets) | Short notes: AWS, Bash, Docker, ESLint, Snap, Steam |
| [`docs/`](docs) | The pages below, and the pictures of this one |

| If you want... | Read |
|---|---|
| Every tool, per system | [`docs/whats-installed.md`](docs/whats-installed.md) |
| Every file the setup writes | [`docs/what-it-changes.md`](docs/what-it-changes.md) |
| How to share ai-memory between machines | [`docs/ai-memory-sync.md`](docs/ai-memory-sync.md) |
| The commands, agents and pinned skills | [`docs/agent-harness.md`](docs/agent-harness.md) |
| The guards, and what to do when one stops you | [`docs/dependency-guards.md`](docs/dependency-guards.md) |
| Where the cost of Claude Code goes, measured | [`docs/token-cost/README.md`](docs/token-cost/README.md) |
| Several Steam accounts side by side | [`cheat-sheets/steam.md`](cheat-sheets/steam.md) |

The pictures on this page are drawn by [`docs/assets/src/readme-assets.ts`](docs/assets/src/readme-assets.ts):

```sh
cd docs/assets/src
bun install --frozen-lockfile
bun run draw
bun test
```

`bun install` fetches the fonts. `bun run draw` writes every picture. `bun test` fails when a picture, its alt text or the skills table is out of date. The repository has no CI, so run it after a change here.
