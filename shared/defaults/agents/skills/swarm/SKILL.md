---
name: swarm
description: Lead several agents that each build a part of one change at the same time — a dependency graph of tasks, model and effort per task, worktree and brief each, a queue for heavy commands, review by another vendor, a cap on rounds. Use for "coloca os agentes pra fazer em paralelo", "usa codex e opus nisso", "desenha o plano com dependências", "o que dá pra paralelizar?", "/swarm", or work that cuts into parts that touch different files. One question to several models is `council`.
compatibility: Requires `bun` and `git`. Inside the Herdr app seats are hc terminals; elsewhere the kit prints the prompts for your own subagents.
metadata:
  kind: workflow
---

# Swarm

You are the **lead**. Agents write code; you decide what is worth writing, read every diff, commit, and answer to the owner. Most of the cost of a swarm is rework, and rework comes from a vague brief or a review with no end. The kit handles the mechanics so your attention goes to those two.

The kit is `bun <this skill's folder>/scripts/swarm.ts`; below it is `swarm`. Its header lists every command. `swarm status` prints the next move for each task: run it first, and after every interruption.

## When it pays

Parts can be written and tested without waiting for each other, and touch different files. **Writing parallelises; heavy commands and your reading do not**: the plan exists to get as much writing side by side as the other two allow. A chain of steps with no cut, a small fix, or a design still open is faster with you alone: settle the design first, then split.

## Steps

1. **Plan.** `swarm init --title …`, then write `plan.json` as `references/plan.md` says: one task per result the owner would recognise, what each needs, its files, how heavy its proof is, and who does it. The owner reads the task names on screen: `proxy-dns`, not `t3`. Run `swarm plan` until it reports no problem and every hint has been used or answered.
2. **Write the rules.** Fill every blank in `RULES.md`. The facts already established and the ideas already dropped are what stop three agents from deriving them again.
3. **Show the plan.** `plan.html` has the graph, the hours and who does what: publish it with an artifact tool or open it, and wait for the owner's yes. That yes covers local commits on the task branches, because a task starts from the code of the ones it needs. Pushing, pull requests and merging are asked for separately. With the plan, offer the text of `swarm goal`: pasted after `/goal`, it keeps you going until the whole run is over. Only the owner can type that command in Claude; with a goal tool of your own, set it once they say yes.
4. **Launch.** `swarm launch --ready` cuts a worktree and a brief for every task that waits for nothing, and starts them. The brief comes from the plan: read each one as if you knew nothing else, and complete it before the launch if something is missing. A task it could not launch is named with the reason, and the others go on.
5. **Work on your own part**, then `hc wait --children all`, one wait per call. When it returns, `swarm status`.
6. **Read the diff yourself** when a report says done, and run its proof, heavy ones through `swarm run --`. A report is a claim.
7. **Review by another vendor**: `swarm launch <id> --review`.
8. **Triage the findings.** Each one is accepted, refused, or moved out of scope: reviewers are wrong often enough that passing the list straight on costs a round. A refusal cites a command and its output, or a file:line; "I disagree" is not one. Refusing more than half means reading them all again, since defending the work is the usual mistake. A finding that comes back after a fix was fixed at the wrong place: reproduce the reviewer's evidence before trying again. Write the accepted ones as the next brief, with what to do about each: `swarm launch <id> --brief next.md`. The cap is three rounds; past it, cut the scope or redesign.
9. **Accept and go on.** Commit in the task's worktree in the project's style, `swarm accept <id>`, and `swarm launch --ready` again: it says what became ready. When the plan turns out wrong, change `plan.json`, run `plan`, and tell the owner what moved. A mistake left in it holds back new tasks only; those at work go on.
10. **Land it.** Integrate, push and merge as far as the owner's word goes. Few pull requests: group what a reviewer would read together. `swarm clean` once the branches are merged or dropped.

One or two tasks need no plan: `swarm task <id>`, fill its brief, `swarm launch <id> --as <agent>`. Commits then wait for the owner's word too.

## While it runs

- **Measurements** go through `swarm run --load alone -- <command>`, yours included: it waits for the running heavy commands and holds the next ones.
- **A seat waiting on a permission** is a question for the owner. Answer it yourself only for a trust dialog on a repository you are already working in: a new one asks once per vendor.
- **Out of quota, or the wrong agent for it**: `swarm launch <id> --as <other> --instead "<why>"` hands the open round over, worktree and all.
- **`RAN ON ANOTHER MODEL`** in `status`: the CLI answered with a model nobody asked for. Judge the result as that model's, and find out why before the next launch.
- **Every seat works toward its report**: Claude starts under `/goal`, Codex is told to create its own goal, and either goes on by itself when it stops short. In a later round sent to a running Claude seat the same condition is only words, so read its report's first line.
- **A seat that drifts**: `swarm tell <id> "…"` once. If it drifts again the brief is wrong: fix the brief and start over.
- **Machine about to stop**: `swarm pause`, wait for the partial reports, then the `mission` skill's Leaving. After it returns, `swarm resume`.
- **The owner asks how it goes**: answer in results ("two of four parts reviewed"), with the seat names so they can watch.

## State

`~/.local/state/takashi/swarm/<slug>/` (`TAKASHI_STATE_DIR` moves the root): `plan.json`, `plan.html`, `RULES.md`, `tasks/`, `reports/`, `swarm.json`. The queue of heavy commands sits beside them and is one for the whole machine. Scratch is in `~/.cache/takashi/swarm/`, on disk. The decisions of long work belong in a `mission`; the swarm holds only who is building what.

## Done when

- `swarm status` shows every task accepted or dropped with a reason, and `clean` has closed the run.
- Every accepted task was read by you, reviewed by an agent that did not write it (or `--unreviewed` says why not), and its proof ran after the last change.
- The integrated result passes the project's checks as a whole: parts that pass alone can fail together.

## References

- `references/plan.md`: how to cut the graph, load, and which model for which task. Read it before writing `plan.json`.
- `references/models.json`: model and effort per kind of task and vendor. `swarm stats` shows how they did here.
- `references/rules.md`, `references/task.md`: the templates the kit copies; read one only to change it.
- `scripts/swarm.ts`: the kit. It uses `council`'s `judge-mode.sh` for permissions, so the two are installed together.
