---
name: empirical-research
description: Judge one new ask or idea for this project — check it against PRINCIPLES.md, GOALS.md and the skills and code already there, run the smallest experiment that could prove it wrong, then decide or recommend. Use for "/empirical-research", "vale a pena adotar isso aqui?", "a gente devia fazer X?", a link to a tool, post or technique with "serve pra gente?", or a feature request before it is planned. Comparing many options is `research`; objections with nothing to run is `skeptic`; a library already chosen is `code-spike-library`.
metadata:
  kind: workflow
---

# Empirical research

A new idea is judged by what this project wants (`GOALS.md`), how it chooses (`PRINCIPLES.md`) and what happens when it is tried here. Popularity and a good argument are reasons to run the experiment, never its result.

## Steps

1. **Turn the ask into a claim that can fail**: "doing X moves <measure> from A to about B, because <mechanism>". A guard moves nothing on a good day, so its claim is about the past: "X would have stopped <these failures>". An ask with several parts gets a claim, and later a verdict, for each. Read the original source, not a summary of it. Keep the need apart from the solution it came with: the need may be real and the solution wrong.
2. **Check it against what is written.**
   - Goals: which measure does it move? None is a finding, not a blocker.
   - Principles: which ones apply, and does it break one?
   - Skills, code and closed decisions: what already does this, wholly or in part?

   Without `PRINCIPLES.md` or `GOALS.md`, or with drafts the owner has not approved, infer what is missing from the repository, label it unconfirmed, recommend instead of deciding, and offer `design-principles` or `project-goals` at the end.
3. **Stop early when the answer is already there**: it exists, it was rejected and nothing changed since, or it breaks a principle and brings no evidence against it. Go to step 6.
4. **Write the experiment before running it**: the base, the change, the one command that measures both, and the result that would make you say no. Choose the smallest one that could flip the verdict.
5. **Run it** in a worktree or copy made for this run, with its own `HOME` and `TMPDIR` when the command writes there, base and change with the same command. For a guard, replay it over past commits and count real catches and false alarms. When results vary between runs, repeat until the difference is larger than that spread. Keep the script and the output. What cannot be run here (weeks of use, other people's machines) stays an open question in the report.
6. **Give the verdict**: adopt · adapt (which part) · try (for how long, the measure, the way back) · not now (what would reopen it) · reject.
7. **Decide or ask.** Decide alone only when a principle settles it and `PRINCIPLES.md` lists the area under "Decides alone"; say so and name the principle. Otherwise recommend and ask one question. Deciding covers the verdict: building it follows the project's usual rules for changes.
8. **Feed it back.** The owner's answer is a new case for `design-principles`. Evidence against a principle is a proposal to change that principle, shown to the owner with the numbers.

## Evidence

Label each claim **ran** (command and result), **read** (`path:line`, or a link with the date) or **guess**. Adopt and adapt need at least one **ran** that shows the benefit, not only that the thing works. Without it, because nothing could be run or because a guard would have caught nothing, the most the verdict can be is try.

## Report

1. **Verdict** and the reason, in two sentences.
2. **The claim**, and what happened when it was tested: base, change, spread.
3. **Goals and principles** it touches, by name.
4. **What already covers it** here.
5. **What was not tested.**
6. **Decided** (by which principle) or the **one question** for the owner.

Leave out a section with nothing to say, and keep the whole under a page. The script and the raw output go behind a link or a path.
