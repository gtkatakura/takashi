---
name: swarm
description: Lead several agents that each build a part of one change at the same time — worktree, CPUs and scratch folder per task, a shared rules file, a brief each, review by another vendor, and a cap on rounds. Use for "coloca os agentes pra fazer em paralelo", "usa codex e opus nisso", "divide o trabalho", "/swarm", or work that cuts into parts that touch different files. One question to several models is `council`.
compatibility: Requires `bun` and `git`. Inside the Herdr app seats are hc terminals; elsewhere the kit prints the prompts for your own subagents.
metadata:
  kind: workflow
---

# Swarm

You are the **lead**. Agents write code; you decide what is worth writing, read every diff, commit, and answer to the owner. Most of the cost of a swarm is rework, and rework comes from a vague brief or a review with no end. The kit handles the mechanics so your attention goes to those two.

The kit is `bun <this skill's folder>/scripts/swarm.ts`; below it is `swarm`. Its header lists every command. `swarm status` prints the next move for each task: run it first, and after every interruption.

## When it pays

Each part can be written, tested and judged without waiting for another, and touches different files. Two to four tasks at a time is what one lead can read carefully; queue the rest. A chain of steps, a small fix, or a design still open is faster with you alone: settle the design first, then split.

## Steps

1. **Split.** One task per result the owner would recognise, cut along files so no two seats edit the same one. When two tasks meet at an interface, write that contract yourself before launching either. Name each task for what it does (`proxy-dns`), since the owner reads these names on screen.
2. **Write the rules.** `swarm init --title …`, then fill every blank in `RULES.md`. The facts already established and the ideas already dropped are what stop three agents from deriving them again.
3. **Write the briefs.** `swarm task <id> [--cpus 8-15]` cuts the worktree and a brief to fill. "Prove it with" is a check that is red today. With heavy builds, give each task its own CPU range and leave some for the owner.
4. **Launch.** `swarm launch <id> --as claude|codex|agy [--model …]`. Take the model by difficulty, as your global instructions say. The kit refuses blanks, passes on your own permissions, and pins CPUs and scratch. Agents of the same vendor share one quota: spread the tasks.
5. **Work on your own part**, then `hc wait --children all`, one wait per call. When it returns, `swarm status`.
6. **Read the diff yourself** when a report says done, and run its proof. A report is a claim.
7. **Review by another vendor**: `swarm launch <id> --as <other> --review`.
8. **Triage the findings.** Each one is accepted, refused with a reason, or moved out of scope: reviewers are wrong often enough that passing the list straight on costs a round. Write the accepted ones as the next brief, with what to do about each: `swarm launch <id> --as <author> --brief next.md`. The cap is three rounds; past it, cut the scope or redesign.
9. **Land it.** `swarm accept <id>`, then commit, integrate, push and merge as far as the owner's word goes: with no word on commits, show them the diff and ask. Commits carry the project's style. Few pull requests: group what a reviewer would read together.
10. **Clean.** `swarm clean` once the branches are merged or dropped.

## While it runs

- **Measurements** need the machine quiet. Collect them all for one window: `swarm tell all` to hold, measure, release. Counts (instructions, allocations, bytes) need no window.
- **A seat waiting on a permission** is a question for the owner. Answer it yourself only for a trust dialog on a repository you are already working in.
- **Out of quota**: relaunch the same task with another vendor; the worktree and the brief are all it needs.
- **A seat that drifts**: `swarm tell <id> "…"` once. If it drifts again the brief is wrong: fix the brief and start over.
- **Machine about to stop**: `swarm pause`, wait for the partial reports, then the `mission` skill's Leaving. After it returns, `swarm resume`.
- **The owner asks how it goes**: answer in results ("two of four parts reviewed"), with the seat names so they can watch.

## State

`~/.local/state/takashi/swarm/<slug>/` (`TAKASHI_STATE_DIR` moves the root): `RULES.md`, `tasks/`, `reports/`, `swarm.json`. Scratch is in `~/.cache/takashi/swarm/`, on disk. The plan and the decisions of long work belong in a `mission`; the swarm holds only who is building what.

## Done when

- `swarm status` shows every task accepted or dropped with a reason, and `clean` has closed the run.
- Every accepted task was read by you, reviewed by an agent that did not write it (or `--unreviewed` says why not), and its proof ran after the last change.
- The integrated result passes the project's checks as a whole: parts that pass alone can fail together.

## References

- `references/rules.md`, `references/task.md`: the templates the kit copies; read one only to change it.
- `scripts/swarm.ts`: the kit. It uses `council`'s `judge-mode.sh` for permissions, so the two are installed together.
