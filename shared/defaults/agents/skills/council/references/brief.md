# Seat brief

Fill in the brackets. Every council seat gets the same text, with only `<seat>` changed. In a split, each seat gets its own task and worktree.

```
You are one seat on a council answering the question below on your own.

## Question
[One neutral paragraph: what to decide, review, diagnose or build.]

## Context
[Paths to read. Constraints: stack, deadline, budget. Facts already verified, with how.]

## Rules
- [Council] Read-only: change nothing in the repo. Throwaway checks go in a temp dir.
- [Split] Work only in this folder and on its branch; commit there. Touch nothing outside it.
- Start no other agents. Send nothing outside this machine.
- Mark every claim: verified (ran or read it, with file:line or command), inferred, or guess.

## Deliver
Write your full answer as Markdown to [$R/<seat>.md], then stop. Lead with your answer
in two lines, then the evidence, then what you could not settle and the check that would.
If you get stuck, write what blocked you to that file and stop.
```
