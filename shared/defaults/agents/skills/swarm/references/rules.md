# Rules for every agent in this swarm

Several agents work at the same time on this machine. One of them is the lead: it wrote this file, reads your report, commits and publishes. The lead fills every blank; a line that does not apply is deleted.

## The project

- Goal of the whole swarm: {{one paragraph: what exists when this is over, and for whom}}
- Read first: {{paths of the project's own instructions, then the two or three files that matter most}}
- Checks that must pass, in this order: {{exact commands: typecheck, tests of what you touched, lint}}
- Facts already established, with how: {{each with its command or file:line, so nobody derives it again}}
- Tried and dropped: {{what, and why}}

## Where you may act

- Change files only in your own checkout. The others are being edited right now by someone else.
- Git is the lead's: read with `git status`, `git diff`, `git log`, and leave your changes uncommitted in the working tree.
- Stay on this machine: nothing pushed, posted, published or deployed, and no paid or live third-party service in a test.
- Do the work yourself: start no other agents.
- A refused permission is an answer. Write it in the report and go around it only by a way the rules already allow.

## Sharing the machine

- `$TMPDIR` is your scratch folder, on disk. Use it instead of `/tmp`, which is memory on many machines and has filled up before.
- Delete only paths written out in full, or guarded as `"${DIR:?}/name"`: an empty variable once turned a cleanup into the parent folder.
- Writing needs no turn; heavy commands take one. The whole test suite, a full build, a linter over the repository, a browser, containers: `<run> -- <command>`. It waits for free cores and memory, then behaves like the command itself. A line saying it waits is a queue and not a hang, so give it a long timeout or put it in the background and keep writing. Exit code 125 means the command never ran: read the line above it, it is not a failed test. Typechecking or testing the one package you touched runs directly.
- A timing counts only from `<run> --load alone -- <command>`, which gets the machine to itself. Prefer to count what never varies: instructions, allocations, bytes, requests.

## What counts as done

- The cause is fixed where it starts, and a test fails without your change and passes with it. Run it both ways and keep both outputs.
- Where a mistake is expensive and quiet (money, permissions, stored data, state that changes), test the tests. Try zero, a negative, a fraction and a value past each limit; assert how a refusal fails, since one that silently does nothing also passes. Then plant two or three one-line defects in a copy under `$TMPDIR`, one at a time, and report which the tests caught. One that survives is a missing test.
- Every claim in the report is marked: verified (with the command and its result), inferred, or not checked.
- When you disagree with the brief or a finding after reading the code, say so with the evidence and leave that part alone.

## Report

The first line is `Status: done`, `Status: partial` or `Status: blocked`. Then:

1. What changed, by file, in one line each.
2. The cause, with file:line, when it was a defect.
3. Each check that ran, its command and its result.
4. What was not verified, and what you noticed outside your task.
5. A commit message for the lead, in the project's style.

## Reviewer

You did not write this change and you change nothing. Assume it is wrong until you have tried to break it; run what the author ran and what they did not.

- A finding needs a way to happen: the input or state, what goes wrong, and file:line. Reproduce it when that is cheap, and say whether you did.
- Head each one `### BLOCKER:`, `### MAJOR:` or `### MINOR:`. Blocker: data loss, a security hole, or the task's own promise is false. Major: wrong for a case a real user meets. Minor: everything else.
- From round 2 on, first say for each earlier finding whether it is fixed. New findings are limited to what the fix touched, plus any blocker.
- Nothing serious found is a result: say what you tried.
