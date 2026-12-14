# CI levers

Each lever has its **signal** (it applies), the **change**, the **gain** measured where it was applied (Go services on GitHub Actions, 2-CPU self-hosted runners unless noted), and the **guard** that keeps it safe. Ordered by yield per hour of work. Each is marked **first round** (pays on any machine: caches, dead work) or **second round** (depends on the runner or on the code; proposed only after the first round is measured). Go specifics are at the end; the ideas carry to any language with a package cache and a build cache.

## 1. Tools as pinned release binaries (first round)

- **Signal:** a tool compiled from source in CI (`go install`, `cargo install`, `pip install` of a CLI, `npm i -g`), `@latest` anywhere, or a tool version in the workflow that differs from the Makefile or the tool manifest.
- **Change:** pin each tool that publishes release binaries in one manifest with checksums (Mise: `mise.toml` with the `github:` or `aqua:` backend, `mise.lock`, `MISE_LOCKED=1`), at the version CI uses today. One `setup-tools` action; each job lists only the tools it runs. A tool with no release binary (private, built with a token) stays installed by script, and lever 4 caches its build.
- **Gain:** a linter 93.6 s (compiled) → 4.7 s cold, 1.3 s warm. A generate job lost ~4.5 min of compiling `buf`. Removes version drift.
- **Guard:** same version as today, so output does not change; a version bump is its own PR.

## 2. Dependency cache keyed by the lockfile, seeded once per run (first round)

- **Signal:** every job downloads dependencies, or a setup action's built-in cache (`actions/setup-go` `cache: true`, `setup-node` `cache:`) saves from pull requests into a ref-scoped cache.
- **Change** (paths, keys and guards per package manager in `stacks.md`):
  - A `dependencies` job runs first. Key: `<lang>-deps-<os>-<hash(lockfile)>`, no ref. `lookup-only`: on a hit it exits in seconds; on a miss it downloads and saves.
  - Consumers `needs: dependencies` with `if: ${{ !cancelled() }}`, restore the same key, and download on a miss with a `::warning::`.
  - Cache the downloaded archives, not the unpacked tree (Go: `$GOMODCACHE/cache/download`): restore plus verify 29 s → 5–6 s.
  - Turn off the setup action's own cache.
  - A job that only formats files and reads no dependencies does not wait for this job. Check before cutting it: a Makefile that evaluates `$(shell go list ./...)` on every call reads modules in every target.
- **Guard:** verify after every restore against the lockfile (`go mod verify`, `npm ci`, `pip install --require-hashes`).

## 3. Compiled third-party dependencies, per build flavor (first round)

- **Signal:** jobs compile on a cold build cache, and third-party packages are most of the compile (~70% in a Go service).
- **Change** (what compiled output each stack can cache in `stacks.md`):
  - Key: `<lang>-deps-build-<os>-<arch>-<toolchain version>-<hash(tags)>-<flavor>-<scope>-<hash(lockfiles)>`. Flavor is anything that changes object code for every package (Go `-race`).
  - The `dependencies` job looks up each flavor; a matrix leg compiles only the missing ones and saves.
  - Every job that compiles restores its flavor. A job that builds tools from source (lever 1 leftovers) compiles too: the seed also builds those tools, and the list of tools goes into the key.
  - Every job must compute the same key: keep the tool list as a constant in the shared action, never as an input given only to the seed job.
- **Gain:** test jobs −40% to −60% (Unit 10m37s → 4m02s, Integration 9m15s → 5m39s, BDD 6m44s → 3m55s). Cold runs get **slower**: the seed compiles ~1,000 packages on 2 CPUs (~8 min) before any test starts, and the tests wait for it.
- **Does not help:** linters that type-check from source (golangci-lint) still parse every dependency; give lint more CPUs or a faster linter instead.
- **Guard — scope split:** build caches are not verified. Pull requests share one scope and may fall back to the default branch's; the default branch reads and writes only its own.
- **Open:** on a miss, let the test jobs compile on their own while the seed fills the cache, so a cold run is no slower than before.

## 4. Own-code build cache, written by the default branch only (first round)

- **Signal:** the module's own packages still compile in every job after lever 3.
- **Change:** one cache per set of build flags. The seeding job saves on a push to the default branch, as its last step, only when it passed. Key carries the ISO week (`date -u +%G-%V`); pull requests restore by prefix and never save.
- **Gain:** shows only on pull requests opened after the default branch seeded; inside the PR that adds it, it is noise.
- **Guard:** only the default branch writes, so a crafted entry from a PR cannot pass a test or hide a lint finding.

## 5. Cache backend (first round, when the GitHub cache evicts or is slow)

- **Signal:** many large caches on self-hosted runners (GitHub cache: 10 GB per repo, eviction), or cloud credentials written to `$GITHUB_ENV` for a cache step.
- **Change:** an S3-backed cache action on self-hosted runners, credentials as step `env` on the cache steps only. On GitHub-hosted runners use `actions/cache/{restore,save}` v5 or later.
- **Guard:** S3 keys have no ref scoping: scope lives in the key. See `pitfalls.md` for the silent v4 fallback failure.

## 6. Runners, worker counts and memory limits (second round)

Their gain depends on the runner's real CPUs and memory, so a number measured on one pool does not carry to another. Propose them after the first round, one per PR, each benchmarked on the runner it will use. This includes the test runner's parallelism (Jest `maxWorkers`, `go test -p`, `GOMAXPROCS`, pytest `-n`) and memory settings (Jest `workerIdleMemoryLimit`, `NODE_OPTIONS=--max-old-space-size`).


- **Signal:** CPU-bound jobs on the critical path on small runners, jobs billed per minute on hosted runners, tools sized by `nproc`.
- **Change:** read the real CPUs from the cgroup (`cat /sys/fs/cgroup/cpu.max`; `nproc` reports the node). Move only critical-path jobs to a bigger pool, after the caches.
- **Gain:** a cold compile 6m51s on 2 CPUs → 2m06s on 8. In the other direction, moving a 6-second orchestration job off a busy heavy pool removed ~1.5 min of queue per run: the job had waited, not computed.
- **Guard:** the bigger pool queues. Five heavy jobs per PR queued 3–4 min with several PRs open; two or three queued 12–17 s. Watch queue time, not only wall.

## 7. Tests that wait instead of compute (second round)

Changes to test and application code: each gain is specific to that code, and each change needs the guard below.

- **Signal:** a slow package whose CPU profile is mostly idle, single tests over 10 s, tests skipped after a timeout.
- **Change, most frequent first:**
  - A test that waits for an external process and then skips (a headless browser that hangs: 120 s, then `SKIP`): skip it up front with `testing.Short()` (or the runner's equivalent) when CI passes `-short`.
  - Client retries and backoff against a closed port: no retries in test clients.
  - Production timeouts reached by tests: make them settable, keep the default.
  - Expensive hashing at its production cost (bcrypt `DefaultCost`, ~10× slower under `-race`): minimum cost in tests.
  - Fixed sleeps: wait on an observable signal.
  - Mock servers that delay on purpose (WireMock mappings spreading a stream over 2 s): shorten the delay to what the test asserts.
  - A config value in the wrong format makes boot retry (`REDIS_ADDR=redis://...` where `host:port` is expected: 3.3 s of retries per boot).
  - Boot that downloads data from the internet (catalog sync): turn it off in tests; the test also stops depending on the network.
  - Test dependencies started one after another (database, then mock server, then app): start them together.
  - Independent scenarios run serially: parallel subtests.
- **Gain:** one Unit suite 891 s → 653 s; an E2E poll fix −51%; an integration suite 81.7 s → 46.0 s from a profiling pass (one test 18.7 s → 5.7 s was 3,000 read-only queries run serially with the process 57% idle).
- **Guard:** reintroduce the bug a test guards and watch it fail. Keep tight-timing tests serial.

## 8. Dead and duplicated work (first round)

- **Signal, as found:**
  - The suite runs twice: a coverage tool that runs the tests again per package after the test run already wrote a profile (`package-coverage -c` runs `go test -coverprofile` in every package, without `-short`: ~6.5 of a 14-minute job).
  - A smoke test that pulls images it does not use (UI tools: grafana, kafka-ui, redis-commander, dashboards) or builds its image without a build cache.
  - Test registration functions nothing calls; report-only jobs on a pool that gating jobs need. (A deploy workflow that re-runs tests the PR already gated is real dead work, but outside the pull request scope: list it for the user.)
  - Coverage collected on every CI shard that nothing reads (Jest `--coverage` in `test:ci`).
  - Per-shard installs of what a published image already has: browser E2E shards installing Playwright's system packages took 2m45s to 19m18s each, against ~2m40s of tests.
- **Change:** compute coverage from the existing profile, or collect it only in a job that publishes it; run browser tests inside the official Playwright image (`container:` or `docker run`); start only the services the test uses; call or delete dead groups.
- **Gain:** dropping unread coverage, together with raising Jest's `workerIdleMemoryLimit` (512MB → 1GB, fewer worker restarts), took a 5-shard unit suite from 16m06s to 9m03s median shard, and its slowest shard from 20m27s to 12m27s. The two were measured together, so the share of each is unknown; the memory limit is second round (lever 6) and gets its own PR.

## 9. Third-party images and downloads from your own registry (first round, once validated on the runner)

- **Signal:** jobs pull images from Docker Hub or MCR, run `playwright install --with-deps`, `apt-get install`, or download browsers and binaries from a CDN on every run; failures like `429 Too Many Requests` or slow, variable setup steps.
- **Change:** mirror each image into the organization's registry (a list file plus a sync workflow in a shared repository), and pull from there. Run the job inside the image (`container:`, or a script with `docker run --network host --ipc host --init --user $(id -u)`, the repo mounted at the same path, and the toolchain binary mounted when the image lacks it).
- **Gain:** removes the anonymous pull limit and the apt and CDN variance (per-shard installs of 2m45s to 19m18s became one image pull).
- **Validate on the real runner before claiming it**, above all on self-hosted runners, where the network is the risk:
  - Docker is there: a daemon or a dind sidecar (Kubernetes runners often have neither, or run jobs in Kubernetes mode where `container:` works and `docker run` does not).
  - `--network host` reaches what the test needs: inside dind, "host" is the dind pod, so an app started by an earlier step on the runner may not be reachable. Check with a curl from inside the container.
  - DNS, the corporate proxy and egress rules let the container reach the registry, the app under test and any external test target.
  - The runner can pull from the mirror (registry login, IAM role), and the cold pull time on an ephemeral runner (no local image cache) beats the install it replaces. Measure it; do not assume it.
  - Shared memory is enough for browsers (`--ipc host` or `--shm-size`), and files the container writes in the workspace are owned by the runner's UID, or the next steps fail on permissions.
  - The image's architecture matches the runner's.
- **Guard:** the image tag must match the package version (`@playwright/test` 1.63.0 ↔ `playwright:v1.63.0-noble`); a version bump mirrors the new tag first, or the pull fails.

## 10. Run only what changed, and replay what did not (first round)

Two separate mechanisms; use both.

- **Affected only (skip work).** Run tasks only for the packages a PR touches and their dependents:
  - Turborepo: `turbo run lint test build --affected` (2.1+; compares against the base branch, `TURBO_SCM_BASE` overrides it), or `--filter='...[origin/main]'`. Checkout needs enough history for the merge base (`fetch-depth: 0`, or fetch the base branch).
  - Nx: `nx affected -t lint test build`.
  - Jest without a monorepo tool: `--changedSince=origin/main` runs only tests related to changed files.
  - Guard: the default branch and release builds run everything; a change to the root config, lockfile or CI files counts as touching every package (Turborepo's `globalDependencies`).
- **Task cache (replay).** A task whose inputs hash the same replays its outputs and logs instead of running:
  - `turbo.json` declares, per task, the `outputs` (build dirs; `[]` for lint and tests, `coverage/**` if tests write it), `inputs` when narrower than the package, and every env var that changes the result (`env`, `globalEnv`). An undeclared env var gives a wrong hit; an undeclared output replays nothing.
  - Tests are cacheable too: an unchanged package replays its test log.
  - Read the hashes before trusting hits: `turbo run test --dry=json` or `--summarize` shows each task's inputs and why it missed.
  - Never cache tasks with side effects (deploy, publish, migrations): `"cache": false`.
- **Where the task cache lives** (pick one; the backend comparison is in `stacks.md`):
  - Local cache in the CI cache: save `.turbo/cache` (or `cacheDir`) with key `turbo-<os>-<hash(lockfile)>-<sha>` and restore by prefix. Simplest; works with the GitHub cache, but each job downloads the whole directory.
  - Remote cache: Turborepo fetches only the artifacts of the tasks it runs. Point it with `TURBO_API`, `TURBO_TOKEN`, `TURBO_TEAM` at Vercel, or at a self-hosted server backed by S3 (the open-source `turborepo-remote-cache` server, or an action that starts it for the job), or at a local proxy to the GitHub cache (`rharkor/caching-for-turbo`).
  - Guard: pull requests read and the default branch writes (`--cache=local:rw,remote:r` on PRs in Turborepo 2), or sign artifacts (`remoteCache.signature: true` with `TURBO_REMOTE_CACHE_SIGNATURE_KEY`), so a PR cannot plant an artifact main will replay.
- **Gain:** a PR touching one package runs that package's tasks and replays the rest; measure with the task summary (cached versus executed count) and the job time.

## Sharding: what remains after the caches (first round, last)

Only when the **warm** wall is still above what the user wants after levers 1–4, 8 and 10. By then the critical path is usually a test job. Shard it by measured per-package (or per-file) time across runners, and merge coverage in a small final job. Sharding before the caches makes every shard pay the install and compile again. Measure best, worst and spread per round (`benchmark.md`); a wide spread means re-shard by time, not more shards.

## Go specifics

- Cache `$GOMODCACHE/cache/download` only; run `go mod verify` after restore, and `go mod download` before a linter that does not download modules itself.
- Compile the dependency set with `go list -deps -test -tags <all tags>`, skipping `.ForTest` variants and the module's own packages.
- Never set `GOFLAGS=-mod=mod` in CI or a seed: on an untidy `go.mod` it rewrites the file. The default `-mod=readonly` works.
- Locally, match `go.mod`'s Go with `mise exec go@<version> --` and `GOTOOLCHAIN=local`.
- `GOPRIVATE` matching is case-sensitive: list every casing the module paths use (`github.com/Org` and `github.com/org`).
</content>
</invoke>
