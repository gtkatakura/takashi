# Agent harness

Everything the coding agents share is in [`shared/defaults/agents`](../shared/defaults/agents). [`shared/install/agent-skills.sh`](../shared/install/agent-skills.sh) puts it in place for Claude Code, Codex and opencode. The [README](../README.md#agent-harness) lists the skills written here, and [setup.gtkatakura.com/agent-harness](https://setup.gtkatakura.com/agent-harness) shows them in depth.

## Refresh it

Skills, and the global instructions of Claude Code and Codex, are copies. After editing one, or to install them all without the full machine setup, run:

```sh
bash -c 'source ~/.local/share/takashi/shared/defaults/bash/utils.sh; source ~/.local/share/takashi/shared/install/agent-skills.sh'
```

It needs the clone at `~/.local/share/takashi`, mise with Node, and `jq`. It installs Bun through mise when it is missing.

Commands, the opencode agents and the opencode instructions are links, so they follow the clone. A real file already in the place of a link is never replaced, and neither is a link that points somewhere else. The script says which ones it skipped.

## Commands

Each file in [`prompts/`](../shared/defaults/agents/prompts) is a slash command in Claude Code and opencode. It loads a skill and passes on what you typed. In Codex, type `$proof` or select `proof` from `/skills`.

| Command | What it does |
|---|---|
| `/code-simplify` | Simplifies code in small verified commits, behaviour unchanged |
| `/code-spike-library` | Evaluates a library with a PASS/FAIL spike per capability |
| `/design-principles` | Writes the principles agents use to decide on your behalf, and tests them on past decisions |
| `/empirical-research` | Judges a new idea against the project's principles and goals, with an experiment |
| `/git-pr` | Ships the branch to green CI, or updates the PR description or the roadmap issue |
| `/git-watch-commits` | Reviews or fixes each new commit on the branch against a checklist |
| `/handoff` | Hands the work to another session or machine, through the mission page |
| `/mission` | Starts, resumes or reports on a long piece of work |
| `/parity` | Compares a challenger with the tool it wants to replace |
| `/project-goals` | Defines how the project and its subsystems measure success |
| `/proof` | Proves a change, with a verdict per promise |
| `/readme` | Audits or rewrites a README to one house style |
| `/research` | Runs a study that supports one decision |
| `/review-local` | Reviews local changes not merged yet |
| `/review-plan` | Reviews an implementation plan |
| `/review-pr` | Reviews a GitHub pull request |
| `/swarm` | Splits a change between several agents and leads them to a reviewed result |
| `/ui-review` | Reviews a running app on an emulated phone and a slow network |
| `/video` | Makes or revises a narrated video |

## Letting agents decide

Three skills work as one loop, so that an agent asks you less as it learns how you choose:

1. `design-principles` turns decisions you already made into `PRINCIPLES.md`.
2. `project-goals` writes what success is into `GOALS.md`, with a command for each number.
3. `empirical-research` judges each new idea against both files and an experiment. Your answer to what they do not settle becomes the next decision to learn from.

An agent decides alone only in the areas you listed in `PRINCIPLES.md`. An area is proposed after a fresh agent, given only the principles, chose as you did on past decisions it had not seen. The idea and the three names come from [a post by Lauren Tan](https://x.com/poteto/status/2137630422595231887); the text here is not a copy of those skills, which were not published when this was written.

## opencode agents

opencode also gets two agents and an [overlay](../shared/defaults/agents/opencode/opencode.jsonc) on its settings:

| Agent | What it is for |
|---|---|
| [`reviewer`](../shared/defaults/agents/opencode/agents/reviewer.md) | Read-only reviews. It cannot edit a file, commit or push, and it is the only agent that sees `review-changes` |
| [`frontend`](../shared/defaults/agents/opencode/agents/frontend.md) | The only agent with the Figma, Chrome DevTools and Playwright MCP servers. It asks before a commit or a push |

The overlay starts the two browser servers with `/usr/bin/chromium`, a Linux path. On macOS, change it.

## Skills from other authors

They are installed beside the ones here, each pinned to a commit of its source in [`skills-lock.json`](../shared/defaults/agents/skills-lock.json).

| Source | Skills |
|---|---|
| [mattpocock/skills](https://github.com/mattpocock/skills) | `domain-modeling`, `grill-me`, `grill-with-docs`, `grilling`, `improve-codebase-architecture`, `writing-for-agents` |
| [vercel-labs/skills](https://github.com/vercel-labs/skills) | `find-skills` |
| [nutlope/hallmark](https://github.com/nutlope/hallmark) | `hallmark` |
| [MeLlamoPablo/skills](https://github.com/MeLlamoPablo/skills) | `summarize-pr` |

## Global instructions

[`AGENTS.md`](../shared/defaults/agents/AGENTS.md) reaches every session: language, git rules, tooling, which model to use for a subagent, and how to back a claim. For Claude Code and Codex it is written between `<!-- takashi:begin -->` and `<!-- takashi:end -->`, and the rest of your file stays as it is.

## State

A skill that keeps state between sessions writes it under `~/.local/state/takashi/<skill>/`, never inside a repository. `TAKASHI_STATE_DIR` moves that folder.
