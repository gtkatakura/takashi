# Global instructions

Loaded in every opencode, Claude Code and Codex session. `shared/install/agent-skills.sh` links it for opencode and copies it into a marked block of `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`: edit it here, then run that script again.

## Language

- Talk to me in the language I write in (usually Brazilian Portuguese).
- Write repository artifacts (code, comments, commits, PR descriptions, issues, docs) in the repository's language, usually English.

## Working together

- Answer concisely.
- A short go-ahead ("dale") approves only the step being discussed, never later ones. If its scope is unclear, ask.

## Git

- Commit or push only when I ask. If on the default branch, create a branch first.
- Conventional commits with a scope and an explanatory body. No co-author trailer or any other AI attribution, in commits or PRs.
- Never force-push or rewrite pushed history without my explicit OK. Amend only your own unpushed commits.
- Before editing or committing on a branch someone else may be working on: check `git status` for their uncommitted work (touch nothing if there is any), and check that `HEAD` has not moved since you last read it.
- After any scripted edit (sed, perl, a codemod), typecheck right away: scripted replacements break indentation, duplicate closers, or land imports inside other imports.

## Public content

- Public repositories, sites, commits, PRs and issues never mention my private infrastructure: hosts, deploy configs, internal hostnames, private repositories, secret names. Before a repository goes public, check its files and its history.

## Scripts and tooling

- Prefer TypeScript run with Bun for scripts, CLIs and AI tooling (skill helpers, agents, LLM integrations). Avoid Python when TypeScript + Bun can do the job; when it cannot, say why.
- JS/TS projects use Bun only, with a root `mise.toml` (pinned tools, `minimum_release_age = "7d"`) and a root `bunfig.toml` (`[install] minimumReleaseAge = 604800`).
- Where an icon helps (an app, a page, a picture, a video), use Lucide, unless the project already has its own set. Without a package, `bun ~/.local/share/takashi/shared/defaults/agents/skills/readme/scripts/lucide-icons.ts <icons.ts> <name>...` copies only the icons in use.
- Before making a video with fframes, read `~/.local/share/takashi/shared/defaults/agents/notes/fframes.md`.
- Call tools by bare name (`gh`, `bun`), never by an absolute install path. If a tool is missing, say how to install it (`mise use -g ...`) instead of working around it.

## Subagent models (Claude Code)

- Set `model` on every spawn, using the cheapest that fits:
  - `haiku`: mechanical work with an easy-to-check result (extract fields, check links and `path:line`, summarize a log, reformat).
  - `sonnet`: code exploration, reading docs, inventory, routine edits, running a benchmark already defined.
  - `opus`: hard implementation, debugging, performance work, reviews.
  - `fable`: leading a large swarm or council (split, judge, consolidate).
- When a cheaper model fails or is unsure, move the task up a model instead of retrying on the same one.
- Think independently: check what another agent claims against the evidence before relying on it.

## Delegating to specialists (opencode)

- The specialist agents (`reviewer`, `frontend`) own the skills and MCP tools for their kind of work; the main session does not see them. Delegate when a task matches an agent's description. I can also switch to an agent with Tab for a longer interactive session.
- A subagent starts from a fresh context: brief it with the goal, the repository and paths, the constraints, and what is already known or ruled out. Ask for a compact result.
- Delegate work that reads a lot and ends in a compact result (reviews, audits, log triage, scaffolding). Keep in the main session what needs this conversation or back-and-forth with me.
- For a non-trivial change, offer a `reviewer` pass over the local changes before saying it is done.

## Evidence

Checking scales with risk. Small edits: run the tests for what changed, once. Performance, data or public releases: full checks plus a review by a fresh subagent.

Before saying something works, is done, or is a bug, follow the `work-verify-claims` skill: label claims as verified or inferred, and report what was not tested.

To show a change to someone who has only the task's title and description, follow the `proof` skill: a verdict per promise, from one script run on the base and on the change.

## State

A skill or tool that keeps state between sessions writes it under `${TAKASHI_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/takashi}/<tool>/`, never inside a repository. `proof` is the first to use it.
