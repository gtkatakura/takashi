# Cache strategy per stack

Levers 2 to 4 in `levers.md` follow one pattern for every stack. This file maps it onto each package manager and build tool.

## The pattern

1. **Seed once per run.** A `dependencies` job runs first: it looks the key up (`lookup-only`); on a hit it exits in seconds, on a miss it downloads, fills the cache and saves it. Every other job `needs` it and restores the same key.
2. **Key from the lockfile.** `<stack>-<what>-<os>-<arch>-<hash(lockfiles)>`. Add the runtime version when the cached files depend on it (native addons, compiled objects), and the hash of anything else that changes the content: build tags, flags, tool list.
3. **Cache the download store, not the installed tree.** The store holds what the network gives; the install from a warm store is fast and still checks the lockfile. Cache the installed tree (`node_modules`, `.venv`) only when the install step itself is the slow part, and then key it with the runtime version, OS and arch.
4. **Install in frozen mode after every restore.** It is the guard: a restored entry that disagrees with the lockfile fails or re-downloads instead of being used.
5. **Compiled output is a second cache,** with the toolchain version in the key and a scope split: pull requests read the default branch's entry and write their own; the default branch writes only its own.
6. **Same key in every job.** Compute it in one shared action, from files every job has; never from an input only the seed job gets.
7. **Pull requests start warm from the default branch.** The GitHub cache lets a pull request read the default branch's entries (never a sibling PR's). So:
   - The workflow also runs on `push` to the default branch, and the seed saves there. A workflow that runs only on `pull_request` gives every new PR a cold first run, because nothing it can read was ever saved.
   - Dependency caches carry no ref in the key: a PR with the default branch's lockfile hits the default branch's entry on its first run. A PR is cold only when it changes the lockfile.
   - Compiled and tool caches restore the exact key first, then the default branch's latest by prefix (`restore-keys`, same lockfile hash), and only the default branch saves them (rule 5, lever 4 in `levers.md`).
   - On S3 there is no ref scoping: put `main` and `pr` in the key and restore `pr` then `main` by hand.

## Package managers

| Stack | Download store to cache | Lockfile in the key | Frozen install (the guard) | Notes |
|---|---|---|---|---|
| npm | `npm config get cache` (`~/.npm`) | `package-lock.json` | `npm ci` | `npm ci` deletes `node_modules`, so caching `node_modules` with it does nothing. |
| Yarn 1 | `yarn cache dir` | `yarn.lock` | `yarn install --frozen-lockfile` | Cache `node_modules` too only if install dominates; key it with the Node version. |
| Yarn 2+ (Berry) | `yarn config get cacheFolder` (global by default in Yarn 4), or the repo's `.yarn/cache` | `yarn.lock` | `yarn install --immutable` | With `.yarn/cache` committed (zero-install) there is nothing to download; cache the install state (`.yarn/install-state.gz`) and `node_modules` if any. |
| pnpm | `pnpm store path` | `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` | Content-addressed store; `node_modules` is hard links into it, so cache the store only. |
| Bun | `bun pm cache` (`~/.bun/install/cache`) | `bun.lock` (or `bun.lockb`) | `bun install --frozen-lockfile` | A list of package names or versions next to `bun.lock` adds nothing to the key. |
| pip | `pip cache dir` | `requirements*.txt` (with hashes) | `pip install --require-hashes -r ...` | The cache also keeps wheels built from sdists: the compiled-dependency cache for free. |
| uv | `uv cache dir` | `uv.lock` | `uv sync --locked` | Run `uv cache prune --ci` before saving: it drops what is cheap to download again. |
| Poetry | `poetry config cache-dir` | `poetry.lock` | `poetry sync` (Poetry 2; `poetry install --sync` in 1.x) after `poetry check --lock` | |
| Go | `$GOMODCACHE/cache/download` | `go.sum` | `go mod verify` after restore | Archives only: 2,206 files instead of 44,511, restore plus verify 29 s → 5–6 s. |
| Cargo | `~/.cargo/registry/index`, `~/.cargo/registry/cache`, `~/.cargo/git/db` | `Cargo.lock` | `cargo fetch --locked` | |
| Gradle | `~/.gradle/caches/modules-2`, `~/.gradle/wrapper` | `*.gradle*`, `gradle/libs.versions.toml`, `gradle-wrapper.properties` | dependency verification (`gradle/verification-metadata.xml`) | |
| Maven | `~/.m2/repository` | every `pom.xml` | `mvn -B dependency:go-offline` in the seed | |

## Compiled output

| Stack | What to cache | Extra key parts |
|---|---|---|
| Go | the build cache filled with third-party packages (`go list -deps -test`), one entry per flavor (`-race` or not) | Go version, tags, flavor, tool list |
| Rust | `target/` with dependencies built (`cargo build --locked` on the dependency set) | `rustc -V`, profile, features |
| Gradle | the build cache (`org.gradle.caching=true`), local or remote | JDK version |
| TypeScript | `*.tsbuildinfo` (incremental) | TypeScript version, `tsconfig` hash |
| Next.js | `.next/cache` | Next version, lockfile |
| Jest | the transform cache. Its default `cacheDirectory` is under the OS temp dir, so an ephemeral runner starts empty every run: pin it (`cacheDirectory: '<rootDir>/.jest-cache'`) and cache that path | Jest version, Jest and Babel/SWC config hash, lockfile; prefix restore so a config change still restores a near entry |
| ESLint, Prettier | `--cache` files (`.eslintcache`, `node_modules/.cache/prettier`); ESLint needs `--cache-strategy content` in CI, because checkout resets file times | tool version, config hash |
| Turborepo, Nx | their task cache: local dir in the CI cache, or a remote cache (lever 10 in `levers.md`) | handled by the tool's own hashing; declare outputs and env vars |
| Native Node addons | `node_modules` of the packages that run `node-gyp` | Node ABI (`node -p process.versions.modules`), OS, arch |
| Docker | BuildKit layer cache (`--cache-from`/`--cache-to`, `type=gha` or a registry) | Dockerfile and context hashes, handled by BuildKit |

The default branch alone writes the cache of the project's own compiled code (lever 4); pull requests only read it. Tool caches keyed by file content (Jest, ESLint `content`) follow the same rule.

Measured: a pinned Jest cache took 60 suites from 52.4 s cold to 46.0 s warm locally (−12%). It is a quick win, smaller than removing unread coverage, so measure it in CI before claiming more.

## Test runners

| Runner | What it can cache | Affected-only | Notes |
|---|---|---|---|
| Jest | transform cache (`cacheDirectory`; default under the OS temp dir, so pin it to the repo and cache it) | `--changedSince=origin/main`, `--onlyChanged` | `--shard=i/n` splits by file; `workerIdleMemoryLimit` trades restarts for memory |
| Vitest | result data used to order runs (failed and slow files first), in Vite's `cacheDir` (`node_modules/.vite/vitest`); transforms are redone each run | `--changed origin/main` | `--shard=i/n`; the dependency pre-bundle (`node_modules/.vite`) is worth caching with the lockfile key |
| Bun test | the runtime transpiler cache (`BUN_RUNTIME_TRANSPILER_CACHE_PATH`; it only stores large files) | no built-in changed filter that we know of: select affected packages with Turborepo or Nx | fast to start; the cache matters little, affected selection matters more |
| go test | test results in `GOCACHE`: an unchanged package with unchanged inputs prints `(cached)` and does not run | the result cache is the selection | `-count=1` turns it off: remove it unless a test reads state Go cannot see. Restoring the default branch's build cache (lever 4) replays unchanged packages on PRs |
| pytest | `.pytest_cache` (last failed: `--lf`, `--ff`) | `pytest-testmon` selects tests whose covered code changed | `pytest-xdist` (`-n auto`) for parallel runs |
| Gradle (JUnit) | test task outputs in the build cache: an up-to-date task does not run | build cache plus `--build-cache` | needs `org.gradle.caching=true` |

Check the current docs of the version in use: these flags move between releases.

## Finding the cache of any tool

For a tool not listed, answer four questions before adding a cache step:

1. **Does it cache, and what?** Transforms or compiles (saves CPU), results (skips the run), order or last failures (saves little time), downloads (saves network). Search its docs for `cache`, `--cache`, `cacheDir`, `incremental`, `changed`, `affected`.
2. **Where does it write?** A default under the OS temp dir or the home dir is empty on every ephemeral runner: pin it inside the workspace or cache that exact path.
3. **What invalidates an entry?** Content hashes are safe to share between runs; file times are not (checkout resets them: use the content mode, as ESLint's `--cache-strategy content`). Put the tool version, its config hash and the lockfile in the key.
4. **Can it run only what changed?** A changed-files or affected flag, or a monorepo tool's selection, skips work outright; a cache only makes the work cheaper.

Then measure cold against warm locally first; a cache that saves less than its restore time is removed.

## Cache backend: GitHub cache or S3

Every cache above works on either backend; the key design does not change.

| | GitHub cache (`actions/cache` v5+) | S3 (a cache action with an S3 backend, or a Turborepo remote cache server on S3) |
|---|---|---|
| Setup | none | a bucket, a lifecycle rule to expire entries, credentials or an IAM role for the runners |
| Size | 10 GB per repository, least recently used evicted | no limit beyond the bucket's cost |
| Scope | per ref: a PR reads its own and the default branch's entries, never a sibling PR's | none: scope lives in the key (`pr`/`main`), and anyone with write access can write any key |
| Speed | good on GitHub-hosted runners; from self-hosted runners it crosses the internet | fast from self-hosted runners in the same cloud region |
| Pick it when | GitHub-hosted runners, small caches, no infra team | self-hosted runners in the cloud, large caches (compiled output, Turborepo artifacts), several jobs reading the same entries |

- Start on the GitHub cache: it needs no infra. Move to S3 when the 10 GB limit evicts entries you still use, or when restore time from self-hosted runners shows on the critical path.
- With S3, give the credentials only to the cache steps (step `env`), never `$GITHUB_ENV`, and put the scope in every key.
- Check each restore in a consumer job's log on either backend: a failing backend with `continue-on-error` looks like a green run.

## Choosing for a new stack

- Find what the first install downloads and where it lands: that path is the store.
- Find the file that pins every version: that is the key.
- Find the install flag that refuses to change the lockfile: that is the guard.
- Time a cold and a warm install locally before writing the workflow. If the warm install is still slow, the time is in linking or compiling, and the installed tree or the compiled output is the cache to add.
</content>
</invoke>
