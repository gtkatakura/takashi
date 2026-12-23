---
name: mission
description: Steer work that outlives one sitting from a single state file on disk — plan, progress, decisions, live page and handoff all rendered from it. Use when starting work with several stages or agents; when the person asks where it stands ("estado atual?", "falta o quê?", "próximas etapas?", "quanto tempo?", "o artefato tá atualizado?"); when they are leaving or moving machine ("vou desligar", "salva o progresso", "/handoff"); or when picking work up ("continua", a HANDOFF.md, a mission page).
compatibility: Requires `bun` and `git`. Publishing the page needs an artifact tool; without one it opens from disk.
metadata:
  kind: workflow
---

# Mission

Long work fails its owner in three ways: they cannot tell where it stands, the page they were given is stale, and shutting the machine down loses what only the conversation knew. A mission is one **ledger** on disk. The chat status, the page, the handoff and the goal text are all rendered from it, so they cannot disagree.

The kit is `bun <this skill's folder>/scripts/mission.ts`; below it is `mission`. Its header lists every command and flag.

## Steps

1. **Resume or start.** `mission status` first, always. An open mission means resume it. Given a HANDOFF.md or a page from another machine, start a mission from it and carry over its plan, decisions and dead ends. Otherwise `mission init`, with the goal in the owner's words and one `--done` per check that would end the work.
2. **Lay out the plan.** One `mission item` per result the owner would recognise, grouped by `--phase`, each with an `--eta`. Six to fifteen items: a commit is too small, "the backend" too big.
3. **Publish the page early**, as soon as the plan exists: `mission page`, then publish `index.html` from disk with the artifact tool (the bytes never pass through you), then `mission published --url <u> --version <v>`. Without an artifact tool, open the file in the owner's browser.
4. **Write to the ledger as things happen**, in the same step as the event: an item starts, waits, blocks or ends; a decision, a number or a dead end appears. A state change the owner cares about (an item done, a new question for them, a changed plan) also republishes the page.
5. **Checkpoint** when the owner leaves, the machine restarts, or the context is about to be compacted: see Leaving.
6. **Close** when every `--done` check holds, with the evidence logged: `mission close`.

## Answering "where does it stand?"

Run `mission status`, then answer in the owner's language, in this shape and no longer. Skip a line that has nothing to say.

> **4 de 9 prontos**, andando.
> **Agora:** what is running, in words the owner uses.
> **Falta:** the rest, grouped, in one line.
> **Preciso de você:** the exact question, with your recommendation. Or "nada".
> **Tempo:** ~1 h 30 of work, plus what is being waited on.
> The page's link, already current.

- **The question is not a stop.** Answer, then keep working in the same turn. If nothing was running, say what stopped it and start the next item.
- **Behind means publish first.** When `status` says the page is behind, bring it up to date before giving the link.
- Every pull request, issue, run and commit is a link.
- Lead with what changed for the owner, not with what you did.

## Time

- Estimate in agent time, from what finished items of this mission took. `status` corrects the estimates by that ratio; quote its number, not your first guess.
- Keep waits apart: CI, a review, an answer from the owner. "40 min of work, plus one CI run" is an estimate; "1 to 2 weeks" for work an agent does is not.
- No finished item to compare with yet: say it is a first guess.

## Leaving

The owner may give minutes. In this order, so that running out of time loses the least:

1. `mission checkpoint`: stops the clocks, records branch, commit, uncommitted files and unpushed commits of every checkout named by an item's `--dir`, and writes the page and `HANDOFF.md`.
2. Tell running agents to stop at a safe point and write what they have to their report (`swarm` has the command). Start nothing new.
3. `mission brief --file <md>` with what only this conversation knows: why the plan looks like this, what was tried and dropped, how to run and check things, traps, what the owner has said about how they want it. Written for someone with no other source. Point to files and links instead of copying them.
4. `mission checkpoint` again, publish, and give the link.
5. **Say what exists only on this machine** (`checkpoint` lists it as `local`). Moving to another machine needs those branches pushed: ask, and push only on a yes.

The handoff lives in the ledger's folder and on the page. `/tmp` is memory on many machines and is gone after a shutdown.

## State

`~/.local/state/takashi/mission/<slug>/` (`TAKASHI_STATE_DIR` moves the root): `mission.json` (the ledger), `index.html`, `HANDOFF.md`. Several missions can be open in one folder, one per session: the kit remembers which one this session named, and refuses to guess otherwise. Only the lead writes; a helper reports to the lead. The kit refuses text that looks like a credential, and the page is read by everyone it is shared with: keep private hosts and names out when that is wider than the owner.

## Done when

- `mission status` matches reality: nothing marked `doing` that is not running, every open question under `you`.
- The page is current, and someone with only its "Continue" section could go on.

## References

- `scripts/mission.ts`: the kit; commands, flags and states in its header.
- Another kind of page for a reader (a proposal, a report, a benchmark): `page-templates`. Several agents at once: `swarm`.
