---
name: project-goals
description: Define how a project and each of its subsystems measure success — a few numbers with the command that produces each, a baseline run today, a target and what must not get worse, kept in GOALS.md so agents can tell a good change from a busy one. Use for "/project-goals", "qual o objetivo desse projeto?", "como a gente mede sucesso?", "o que priorizar?", or when work cannot name what it improves. How to choose between designs is `design-principles`; judging one new idea is `empirical-research`.
metadata:
  kind: workflow
---

# Project goals

An agent that knows what success is can rank its own work and stop when it is done. The owner decides what matters and the targets; the agent finds the measures and runs them.

## Steps

1. **Read what exists**: README, roadmap, issues, benchmarks, dashboards, the last 20 merged changes. Draft an answer to each question in step 2 before asking it.
2. **Ask the owner** what reading did not settle, up to four questions a batch, each with your recommended answer:
   - Who is it for, and what can they do when it works?
   - What would make you call it a failure, even with every feature shipped?
   - Which one number would you keep if you could keep only one?
   - What would you refuse to make worse to improve that number?
3. **Name the subsystems** the way someone using or running the project would, three to seven of them. A folder is not a subsystem unless it can succeed or fail on its own.
4. **Find the measures**: one to three for the project, one or two per subsystem. Run each command now and write down the number and the date, unless it would change a real machine, data or money: that one is `not measured`. A subsystem measure names the project measure it moves or the limit it protects, and how. One that does neither points at a project measure you are missing.
5. **Test it on real work.** Take the last ten merged changes, chores left out, and say which measure each one should have moved, at any level. When more than three moved none, the goals miss what the owner spends time on: name what those changes have in common, turn it into a measure, and go back to step 4. For a single stray, ask the owner whether it was needed.
6. **Write `GOALS.md`** at the root, or where the project already keeps its goals, once the owner approves the text and the targets. Then add one line to the root instruction file the project's agents load (`CLAUDE.md` for Claude Code, `AGENTS.md` for most others), creating it if there is none: `Before planning or ranking work, read GOALS.md.` With the owner away, leave a draft with `(proposed)` after each target, and hold the line back.

## Format

```markdown
# Goals

**Success:** <one sentence, from the point of view of who it is for>

| Measure | Today (date) | Target | How to measure |
|---|---|---|---|
| <what they notice> | <number> | <number> | `<command or query>` |

**Must not get worse:**
- <measure, its limit, its command>

**Not a goal:** <what people may assume, and is not>

## <Subsystem>

Moves (or protects): <project measure or limit>, because <mechanism>.

| Measure | Today (date) | Target | How to measure |
|---|---|---|---|
```

## What earns a place

- **Someone can run it.** With no command yet, write `not measured` under Today and the cheapest way to get the number. An invented baseline is worse than a blank one.
- **It is an outcome.** "Setup finishes on a clean machine" is one; "write the setup script" is a task.
- **It is hard to cheat.** Name the cheapest way to move the number without helping anyone. If that is easier than the real work (an empty test file counts as "has tests"), measure something else. If it is the best you have, say what it stands for, and put what the cheat would damage under "Must not get worse".
- **The target is the owner's.** Report a target that looks wrong; the owner changes it.

## Using them

Before starting work, say which measure it should move. After, run the command and report before and after. If the number did not move, say so, whatever else got better.

Run every command again when a target is reached, when the owner asks how the project is going, and when a number is older than the last change that could have moved it.
