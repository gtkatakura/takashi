# Planning a swarm

`plan.json` is a graph of tasks. The kit checks it, finds what can run together, simulates the day and launches it. The fields are described at the top of `scripts/plan.ts`. What the kit cannot do is find the right cut: that is this page.

## Cut for writing at the same time

Writing is what parallelises; running and reading do not. So look for the shape that lets the most code be written at once.

1. **List the results**, one task each, with the files each one touches. A file two tasks need is a cut in the wrong place: move the shared part out, or put the tasks in line. In `files` a path covers everything under it, `*`, `**`, `?` and `{a,b}` work as in a shell, and brackets are plain characters.
2. **Question every dependency.** Does B need A's *code*, or only what A *agrees to*: a type, a signature, a file format, a route? If it is the agreement, make that a short task of its own (`cache-contract`), written first by a strong model, and let A and B both start from it. This one move turns most chains into fans.
3. **Tests from the agreement.** Whoever writes the test needs only the contract too, so a hard part can have its tests written beside it by someone else.
4. **Push heavy work to the end and join it.** Three tasks that each benchmark cost three quiet windows; one task that measures everything costs one.
5. **Look at the critical path** that `plan` prints. Shortening anything else changes nothing. Split the longest task on it, start it first, give it the stronger model.
6. **Stop splitting** when a task takes less time to write than its diff takes to brief, review and read: about five minutes of writing. The reader is one lead.

## Load

| `load` | For | What happens |
| --- | --- | --- |
| `light` | Reading, writing, typechecking or testing one package | Never waits |
| `checks` | A whole suite, a build, a browser, containers | Runs beside others while `cores` and `gb` fit, on cores of its own |
| `alone` | A benchmark, anything that measures time | Waits for the rest, then holds the queue. It cannot start from inside a `checks` run |

Set `cores` and `gb` from a run you watched, not from hope: the queue is only as right as they are. One swarm shares the queue with every other on the machine.

## Who does what

`kind` picks model and effort for the vendor in `as`, from `models.json`. Choose it by what a mistake would look like:

| `kind` | Choose it when |
| --- | --- |
| `mechanical` | The result can be checked at a glance: rename, extract, reformat, fill in a table |
| `routine` | The brief says how: a test for known behaviour, a page of docs, one more of something that exists |
| `build` | The brief says what and the agent decides how |
| `screen` | The result has to be looked at in a browser |
| `hard` | Being wrong is expensive or hard to notice: contracts, concurrency, data formats, performance, a bug nobody understood |

- **Spread the vendors.** One vendor is one quota, and the reviewer should be the other one: `launch --review` does that by itself, with the `build` model at least, however simple the task.
- **When a task fails, name the reason before spending more.** It lacked a fact: fix the brief, same model. It saw the problem and rushed it: more `--effort`. It did not see the problem: the next `kind` up. Out of quota: `--instead`, another vendor.
- **More effort is slower.** On a `mechanical` task it buys nothing.
- The table is a starting opinion. `swarm stats` shows time, rounds and serious findings per kind and model, from the model that really answered: when it disagrees over a few tasks, change `models.json`.

## Before showing it to the owner

- `plan` reports no problem, and each hint was used or has a reason not to be.
- Every `prove` is a command that is red today, and every `result` a sentence someone could check.
- The minutes are guesses of agent time. When `plan` says how far past guesses were off, correct them by it.
