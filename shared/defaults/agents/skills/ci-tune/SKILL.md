---
name: ci-tune
description: Make a repository's pull request CI faster without losing coverage — baseline the workflow that gates a pull request from the jobs API, match the repo against a catalog of levers, build the certain ones first (caches warmed from the default branch, dead work, then sharding if the warm run is still slow) and leave machine-dependent tuning (worker counts, memory limits, bigger runners) to a second round, estimate before building, ship one lever per stacked draft PR, and prove each gain with a cold and warm benchmark table in the PR description. Works on one repo or a fleet. Use for "deixa o CI mais rápido", "otimiza o pipeline", "por que o CI demora?", "tuning de CI/CD", "quanto ganha com cache?", or before touching a slow GitHub Actions workflow.
metadata:
  kind: workflow
---

# Tune CI

**Tune = measure, change one lever, measure again.** A number without a baseline on the same base commit, the same runner and the same cache state is not a result.

**Scope: the pull request workflow.** What a developer waits on before merging is the workflow that runs on `pull_request`. Deploy, release, nightly and other workflows on a push to the default branch are out of scope unless the user asks for them. The one exception is a cache seed on the default branch: pull requests read the default branch's caches, so its push run is what keeps them warm (`stacks.md`, rule 7).

**Two rounds.** The first builds only what pays on any machine: caches, dead work, then sharding if the warm run is still slow. Tuning that depends on the machine (worker counts such as Jest `maxWorkers`, `go test -p`, pytest `-n`; memory limits such as `workerIdleMemoryLimit`; bigger runners) and changes to test and application code go to a second round, proposed only after the first is measured.

## References

| When | Read |
|---|---|
| Step 2 onwards: each lever with its signal, change, measured gain and guard | `references/levers.md` |
| Step 3 and 4, any cache: store path, key, frozen install and compiled output per stack (npm, Yarn, pnpm, Bun, pip, uv, Go, Cargo, Gradle, Docker...) | `references/stacks.md` |
| Step 4, writing the workflow: the shared composite actions (`setup-tools`, `install-<ecosystem>-deps`), their modes, plan step and secret handling | `references/actions.md` |
| Step 5: what one sample is, cold versus warm, noise, the table | `references/benchmark.md` |
| Before pushing a workflow change, and when a number looks wrong | `references/pitfalls.md` |

## Steps

### 1. Baseline

```bash
python3 scripts/ci-times.py OWNER/REPO --workflow <pull request workflow file> --runs 5
```

- Only runs triggered by `pull_request` count: the script's default `--event`. Runs of the same workflow on a push to the default branch have other jobs and a seeded cache, so they are not the baseline.

- Per run, three numbers: **wall** (first job created → last job completed), **machine** (sum of job durations), **queue** (sum of each job's wait for a runner). Medians over 5 successful runs, plus per-job and per-step medians.
- Name the **critical path**: the chain of `needs` ending in the slowest job. It is what the developer waits on.
- Report all three numbers: a wall drop can hide a pool that started queuing.
- Money: sum 14 days of job minutes per runner label and price them, prices written down as assumptions. Developer wait is usually the bigger gain.

**Done when** the baseline table has wall, machine and queue, the critical path, and every step over 10 s on it.

### 2. Open the slow steps

The step name hides the cause. For each step over a minute on the critical path, read its log and split its time: tool install, dependency download, compile, test run, image pulls, waits.

- Read timestamps around phase markers (`go: downloading`, `Pulled`, `exporting to image`, the test runner's per-package lines).
- A long silent stretch is a clue: open the Makefile target or script it runs and find what it executes.

**Done when** every step over a minute on the critical path has its time split into named phases, each with seconds.

### 3. Match the levers and estimate

Read `references/levers.md`. For every lever, grep workflows, composite actions, Makefile and its includes, tool manifests and scripts for its **signal**, and attach the phase seconds from step 2 it would cut.

- Per applying lever, estimate each affected step as a range (low, high) from the gains in the catalog. Recompute each job; the slowest is the new wall.
- **First round**, in this order, each still measured:
  1. Cache-only changes that touch no code: pinned tool binaries, the lockfile-keyed dependency cache, and the tools' own caches (Jest, ESLint, Prettier, `tsbuildinfo`, Next.js, Turborepo; table in `stacks.md`). Every cache a pull request uses must be warmed from the default branch (`stacks.md`, rule 7).
  2. Dead work that is a one-line config change: unread coverage, duplicate test runs, images and services the test does not use.
  3. Structural caches with a seed job (compiled dependencies, own-code build), which need the cold-path check.
  4. Sharding, only if the **warm** wall is still above what the user wants after 1 to 3: split the slowest test job by measured time (`levers.md`, Sharding). Sharding before the caches makes every shard pay the install and compile again.
- **Second round**, proposed after the first round's tables, never mixed into it: worker counts and memory limits, runner size and pool moves, and changes to test and application code (tests that wait). Their gain depends on the runner's CPUs and memory and on the code, so each needs its own benchmark on the runner it will run on.
- Inside each group, rank by seconds removed from the critical path, then by machine minutes.
- Check the estimate against step 2: a lever that cuts compile time does nothing for a job whose time is test runs or waits.
- In a fleet, group repos by workflow shape (same jobs, same setup actions): one shape, one implementation, piloted on one repo.

**Done when** every lever is marked `applies` (file:line of its signal, seconds at stake, first or second round), `done` or `n/a` (why), and the user has the ranked table and chose what to build.

### 4. One lever per pull request

- One draft PR per lever, stacked, so each review shows its own diff and each CI run shows the cumulative effect. Name each stage after what it adds ("+ tool binaries", "+ module cache"), never a letter.
- A tool swap gets a **parity base** first: one PR bumps the old tool to the version the new one targets, and the swap goes on top. The comparison is then the tool alone.
- Keep `runs-on`, worker counts and memory limits unchanged in a first-round PR; a change to any of them is a second-round PR of its own.
- Put cache and tool logic in the shared actions of `references/actions.md`, never inline in a workflow.
- Ship the lever's **guard** from `levers.md` in the same PR.
- Check each cache in a consumer job's log: `Cache restored from key:` with the key you expect. A green run proves nothing about a cache (`continue-on-error` hides every miss).

**Done when** each PR ran CI on its own head, every cache it adds shows a real restore in a consumer job, and its description states what changed, why, the guard, and a `## Benchmark` section marked pending.

### 5. Measure

Read `references/benchmark.md` first.

- **Same base, same runner, same treatment** on both sides.
- **Cold and warm separately, n = 3 each**, every sample's cache state proven from its log.
- Drop samples that failed on something outside the change (registry rate limits, lost runners) and resample.
- Fill each PR's `## Benchmark` with `scripts/ab-table.py`: median (range), Δ % = (after − before) / before, run links.
- In a stack, keep one cumulative table (tracking issue or status page): one column per stage, Δ against the base.

**Done when** every PR has cold and warm tables with n = 3 valid samples per side, and the cumulative table shows each stage's own Δ.

### 6. Prove no regression

- Give a fresh reviewer (`skeptic`, or a subagent) the diffs and the numbers, not your conclusions.
- Re-run a PR that changes the dependency lockfile after the default branch has seeded caches: key bugs show only on that path.

**Done when** the review's objections are fixed or written down as gaps, and the lockfile-change path ran green.

## Fleet mode

For one lever across many repos, split coordinator and workers:

- **Playbook:** one file the worker agents read: what to change per repo, what never to change, the reference PRs to mirror, the result-file schema. Every correction a worker reports goes back into the playbook, with the repo it came from, before the next worker reads it.
- **Result file per repo** (`results/<repo>.json`), written when the repo finishes or blocks. The coordinator reads files, not agent replies.
- **Workers never benchmark:** the coordinator does, serialized, at most 2 repos at a time (step 5).
- **Status page** with one row per repo: PRs, today's time, each stage's time, Δ. Estimates and measured medians look different, and a result sentence per finished repo plus a findings list sits above the table.
</content>
</invoke>
