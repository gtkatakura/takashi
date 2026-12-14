# Cache strategy per stack

Levers 2 to 4 in `levers.md` follow one pattern for every stack. This file maps it onto each package manager and build tool.

## The pattern

1. **Seed once per run.** A `dependencies` job runs first: it looks the key up (`lookup-only`); on a hit it exits in seconds, on a miss it downloads, fills the cache and saves it. Every other job `needs` it and restores the same key.
2. **Key from the lockfile.** `<stack>-<what>-<os>-<arch>-<hash(lockfiles)>`. Add the runtime version when the cached files depend on it (native addons, compiled objects), and the hash of anything else that changes the content: build tags, flags, tool list.
3. **Cache the download store, not the installed tree.** The store holds what the network gives; the install from a warm store is fast and still checks the lockfile. Cache the installed tree (`node_modules`, `.venv`) only when the install step itself is the slow part, and then key it with the runtime version, OS and arch.
4. **Install in frozen mode after every restore.** It is the guard: a restored entry that disagrees with the lockfile fails or re-downloads instead of being used.
5. **Compiled output is a second cache,** with the toolchain version in the key and a scope split: pull requests read the default branch's entry and write their own; the default branch writes only its own.
6. **Same key in every job.** Compute it in one shared action, from files every job has; never from an input only the seed job gets.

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
| Turborepo, Nx | their task cache (local dir or remote cache) | handled by the tool's own hashing |
| Native Node addons | `node_modules` of the packages that run `node-gyp` | Node ABI (`node -p process.versions.modules`), OS, arch |
| Docker | BuildKit layer cache (`--cache-from`/`--cache-to`, `type=gha` or a registry) | Dockerfile and context hashes, handled by BuildKit |

The default branch alone writes the cache of the project's own compiled code (lever 4); pull requests only read it. Tool caches keyed by file content (Jest, ESLint `content`) follow the same rule.

Measured: a pinned Jest cache took 60 suites from 52.4 s cold to 46.0 s warm locally (−12%). It is a quick win, smaller than removing unread coverage, so measure it in CI before claiming more.

## Choosing for a new stack

- Find what the first install downloads and where it lands: that path is the store.
- Find the file that pins every version: that is the key.
- Find the install flag that refuses to change the lockfile: that is the guard.
- Time a cold and a warm install locally before writing the workflow. If the warm install is still slow, the time is in linking or compiling, and the installed tree or the compiled output is the cache to add.
</content>
</invoke>
