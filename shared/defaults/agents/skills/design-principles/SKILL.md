---
name: design-principles
description: Write the durable principles an agent uses to decide on the owner's behalf in a project — mined from decisions already made, kept in PRINCIPLES.md, and scored against the owner's real choices before the agent may decide alone. Use for "/design-principles", "quais são os princípios desse projeto?", "decide por mim", "quando você pode decidir sozinho?", or when the owner overrules an agent's choice. How success is measured is `project-goals`; judging one new idea is `empirical-research`.
metadata:
  kind: workflow
---

# Design principles

A principle settles a trade-off the way the owner would, so the agent can decide instead of asking. The owner stays in the loop while the principles are few and untested, and leaves it one area at a time, as the score earns it.

A **case** is one decision the owner really made: the situation, the options, the choice, the reason, a link.

## Pick the path

- **No `PRINCIPLES.md`**: every step below.
- **About to ask the owner to choose**: "Asking" below. This is how most of the score is earned.
- **The owner overruled a choice made alone**: record the case, fix the one principle it touches, show the owner the edit, and take the area out of "Decides alone" until it is ready again.
- **"Can you decide alone?"**: `references/eval.md`.

## Steps

1. **Have the cases collected.** Spawn a subagent with the brief in `references/eval.md`. It writes `cases.md` and `held-out.md`, and tells you only the counts and the sources. You write the principles, so you never open `held-out.md`.
2. **Draft** five to twelve principles from `cases.md`, in the format below.
3. **Ask the owner** what the cases leave open: the order of the principles, where two cases conflict, and any principle that rests on one case. As many batches as that takes, up to four questions each, each a concrete situation with two defensible answers and your recommendation.
4. **Write `PRINCIPLES.md`** at the root, or where the project already keeps them, once the owner approves the text. Then add one line to the root instruction file the project's agents load (`CLAUDE.md` for Claude Code, `AGENTS.md` for most others), creating it if there is none: `Before choosing between designs, read PRINCIPLES.md; it says what you may decide alone.` Without that line no session reads it. With the owner away, leave a draft, mark what they have not confirmed, and hold the line back.
5. **Score it** on the held-out cases: `references/eval.md`. Expect a first score, not a hand-over.

## Format

```markdown
# Principles

Higher wins when two conflict.

## 1. <X over Y>

When <the situation where both are attractive>, choose X, because <reason>.
Gives up: <what Y would have brought>.
Except: <when Y wins>.
From: <links to the cases>

## Decides alone

| Area | Since | Score |
|---|---|---|

Everything else: recommend, name the principle, and ask.
Always ask first: what cannot be undone, spends money, publishes, or touches other people's work.
```

## What earns a place

- **It decides.** A sensible project could choose the opposite. "Write clean code" has no opposite, so it settles nothing.
- **It lasts.** It still holds after the framework is replaced. A rule about one tool goes in `AGENTS.md`, and a rule a linter can hold goes in the linter.
- **It has a source.** A case, or the owner's own words with the date. Your inference is a question for the owner until they confirm it.

## Asking

1. Before you ask, append a row to `predictions.md`: `| date | area | situation and options | your prediction | principle, or "none" | answer: pending |`.
2. Ask, with that option as your recommendation.
3. Replace `pending` with the owner's answer, and match or miss. It is now a case.
4. On a miss, or when no principle applied, propose the one principle to fix or add.
5. When the area becomes ready (`references/eval.md`), propose handing it over, with the score. It goes under "Decides alone" only on the owner's yes.

In an area already handed over, decide, and name the principle where the owner will read it: "kept the shell script (principle 2)". Ask anyway when no principle applies, or two conflict and the order does not settle it.

## State

`${TAKASHI_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/takashi}/design-principles/<owner>-<repo>/`: `cases.md`, `held-out.md` and `predictions.md`. They stay out of the repository because they quote the owner, and because an agent that can read the answers cannot be tested on them.
