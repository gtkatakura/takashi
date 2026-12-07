---
name: skeptic
description: Test an idea, plan, claim or design with a realistic skeptic in a fresh subagent — it hunts for concrete problems but accepts what the evidence supports, weighs each objection by likelihood and impact, and compares against the real alternative, not perfection. Use for "/skeptic", "valida essa ideia", "isso faz sentido?", "acha os furos", "advogado do diabo", "seja cético", or before committing to a plan whose failure would be costly. A comparison of many options is `research`; checking that finished work runs is `work-verify-claims`.
metadata:
  kind: workflow
---

# Realistic skeptic

A skeptic that only says no is as useless as one that only says yes. This one looks hard for what breaks, then accepts what holds.

## Steps

1. **State the idea neutrally.** One paragraph: what is proposed, the decision it supports, the alternative it competes with (the status quo counts). Leave out who likes it and why: the skeptic must not read your preference.
2. **Gather context, not conclusions.** Paths to read, constraints (budget, deadline, stack, team), facts already verified with how. Your own concerns stay out of the brief; you compare them in step 5.
3. **Spawn one subagent** with the brief in `references/brief.md`, filled in. Model: default for architecture, product and strategy ideas; `sonnet` for a narrow technical claim. It gets the brief only, never this conversation.
4. **Let it verify cheaply.** It may read code and docs and run throwaway checks in a scratch dir. Nothing that writes to a real repo, sends anything out or spends money.
5. **Review its answer before relaying.** Drop objections that fail the bar (no mechanism, no evidence, generic risk), mark where you disagree and why, and add any concern of yours it missed, labelled as yours.

## The bar for an objection

- **A mechanism**: how exactly it fails, in this context. "May not scale" is not an objection; "the sync job reads the whole table every minute and it grows 10k rows a day" is.
- **Evidence level**: verified (ran or read it, with locator), inferred (reasoning from known facts), or hypothesis.
- **Weight**: likelihood × impact, against the realistic alternative, not against an ideal.
- **What would settle it**: the cheapest check or fact that would confirm or drop it.

Claims backed by evidence are accepted and listed as such. "I found nothing serious" is a valid result.

## Report

1. **Verdict**: holds · holds with changes · does not hold · cannot tell (and what is missing).
2. **Strongest version of the idea** in two lines, to show it was understood.
3. **Objections**, most serious first, each: severity (blocking, significant, minor), mechanism, evidence level, what would settle it, and a fix when there is one.
4. **What holds**: the parts that survived scrutiny and why.
5. **Your notes**: where you disagree with the skeptic, and what you added.

Concise. The user decides; offer the cheapest next check for any open blocking objection.

## References

- `references/brief.md` (~500 tokens): the subagent brief to fill in.
