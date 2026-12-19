# Benchmarking a CI change

How to get a before/after number that survives review.

## What one sample is

- **One full run of the workflow** for the pull request's wall time: first job created → last job completed. One job's run for a step or job comparison.
- **Time source:** the jobs API is fine for screening; the job log's own timestamps settle a disputed number (check-run times trail the log when GitHub is degraded).
- **Report the step and the job.** The step is the tool alone; the job adds fixed setup, so its Δ is smaller. Queue (`created_at` → `started_at`) is reported apart.
- **A runner lost mid-step** leaves no end time: count it until the job ended, show it as a lower bound (`≥ 16m01s`) and say it failed.

## Cold versus warm

Real pull requests run both: cold on a PR's first run, after a lockfile change or when the key rolls over; warm on most other runs. A lever can win warm and lose cold (a seed job on the critical path), so measure and report both.

- **Prove the state from the log, per sample.** Cold: `Cache not found` (or a miss) for every cache the job uses. Warm: `Cache restored from key:` with the expected key.
- **Cold samples without deleting caches:** a temporary commit on every side appends `-cold-${{ github.run_id }}-${{ github.run_attempt }}` to every cache key, drops `restore-keys`, and turns off the built-in caches of setup actions. Every run and every rerun then starts empty. Revert the commit afterwards; the revert's run seeds the caches (not sampled), and its reruns are the warm samples.
- **n = 3 per side and state:** the push run plus 2 reruns (`gh run rerun <run>`), all sides at the same time so they meet the same runner load.
- **Same treatment on both sides:** same cache steps, runner, flags, lint scope. A CI that lints only changed files against a tool that lints the whole module compares scopes, not tools.

## Noise and invalid samples

- Samples of one side differed 2–3× within n = 3; neighbouring runs of one job differ by about ±60 s. Report median and range; a Δ inside the range is not a result.
- **Drop samples that failed outside the change** and rerun that side. Detect them from the failed jobs' logs: `429 Too Many Requests`, `toomanyrequests`, `create container: context deadline exceeded`, `Cannot connect to the Docker daemon`, `resource_exhausted: too many requests`. A sample whose test job died early on a registry limit shows a short, false wall time.
- **Benchmark at most 2 repositories at a time.** More overloads the runner pool (queue enters the wall) and the shared outbound IP's registry quota (every side's legs pull images at once). When a limit persists, pause: each rerun spends more quota, and other teams' CI shares it.
- One table per runner pool, never a mix.
- **Sharded jobs:** the slowest shard sets the wall. Report best, worst, median and spread (worst − best) per round; the spread shows the imbalance left to fix by re-sharding.
- Keep negative results: a lever that made things slower stays in the record as reverted, with its numbers, so nobody tries it again blind.

## Stacks of PRs

- Each PR opens with one line: `Stack N of M, base #<below>`, the order of the whole stack, and where the cumulative table lives.
- A lever that lost or did not pay is closed with its numbers and the reason ("5 heavy jobs per PR queued 3–4 min"), and its branch kept for a later try.

## Local benchmarks (hyperfine)

- Check each command alone first: exit 0, expected output. A broken command looks fast. Never `--ignore-failure`.
- Cold: clear the tool's cache in `--prepare`; warm: `--warmup 1`. Nothing else running; record CPU, cores, versions, peak memory.
- Local numbers rank options; CI numbers are the result.

## The table, in the PR description

Every PR that claims a gain carries a `## Benchmark` section, the single place its numbers live:

1. At open: `## Benchmark` with `_Pending: CI runs, cold and warm, n = 3._`
2. After each batch:
   ```bash
   python3 scripts/ab-table.py OWNER/REPO --job Unit --title "CI, cold, 2-CPU runner" \
     --before 111:1 111:2 111:3 --after 222:1 222:2 222:3
   ```
   `RUN:ATTEMPT` is one sample. Without `--step` it times the job; without `--job`, the whole run's wall time. One table per scenario.
3. Assemble: one line of method (time source, Δ formula, how cold and warm were proven), the tables, notes (dropped samples and why, failures as lower bounds). Replace only that section: `gh pr view N --json body -q .body` → edit → `gh pr edit N --body-file <file>`.

| Field | Rule |
|---|---|
| Rows | one per scenario: cold, warm, each runner pool |
| Cells | median (min–max), n |
| Δ % | (after − before) / before; negative is faster |
| Links | every run |
| Names | each stage by what it adds, never a letter |
</content>
</invoke>
