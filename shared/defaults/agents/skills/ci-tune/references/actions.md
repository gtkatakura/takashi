# Shared actions: one standard for every job

Write the cache levers once, as local composite actions in `.github/actions/`, so every job uses the same keys, the same guards and the same secret handling. Workflows call the actions and hold no cache logic of their own.

## Naming: the verb is the stage

| Verb | Stage | Owns |
|---|---|---|
| `setup-<x>` | puts binaries on PATH | tool versions (one manifest with a lock, such as `mise.toml` + `mise.lock`) and the tool cache |
| `install-<ecosystem>-deps` | installs what the code imports, from its lockfile | that lockfile's dependency cache and the build caches that go with it |

One action per stage and ecosystem: `setup-tools`, `install-go-deps`, `install-node-deps`, `install-python-deps`. Work that is neither (publish, report, deploy) gets its own action with its own verb. It is never added as an input to an existing one.

`.github/actions/README.md` lists every action, when to use it, its order in a job and the rules below, with one complete example job. Read it before adding a job.

## `setup-tools`

- Input `tools:` lists only the binaries this job runs (`tools: go gotestsum`), and the action installs exactly those from the manifest.
- Make targets check their tool with an `ensure-tool.sh <binary>...` that looks at PATH and never installs. In CI a missing tool fails and names the job's `tools` list; locally it asks for `mise install`.
- **Package-manager agnostic.** The manifest defines the manager's commands once (Mise `[env]`: `PM_INSTALL`, `PM_RUN`, `PM_EXEC`), the action exports them, and workflows call `$PM_INSTALL` and `$PM_RUN <script>`, never `yarn`, `npm` or `bun` directly. The dependency key hashes every lockfile name the repo could have (`hashFiles('yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'package-lock.json')`). Moving a monorepo from Yarn 1 to Bun then touched 5 CI files (+9 −9) instead of 25 (+111 −132).
- It checks the toolchain version against the project's own pin (`go.mod`'s `go` line, `engines`, `.python-version`) and fails on a mismatch.

## `install-<ecosystem>-deps`: the interface

Every cache gets one input with three modes, so the workflow reads like a table of who seeds and who reads:

| Input | `off` | `seed` | `restore` |
|---|---|---|---|
| `deps-cache` (download store) | download | lookup-only; download and save on a miss, from any ref | restore, verify, download on a miss with a `::warning::` |
| `deps-build` (compiled third-party output, per `deps-build-flavor`) | nothing | compile the missing flavor and save | restore |
| `build-cache` (own code, per `build-cache-name`) | nothing | restore the latest; on a push to the default branch output `build-seed-key` | restore the latest by prefix, never save |

Other inputs: `working-directory` (the module or package root), private-registry credentials, cache-backend credentials.

Outputs: the cache-hit flags, each flavor's key (so the seed job can look them up), and `build-seed-key` plus `build-cache-paths`. A composite action has no post step, so the job itself saves the build cache as its last step, only when it passed and `build-seed-key` is not empty.

## Inside the action, in order

1. **Plan:** one step computes every key and path and writes them to `$GITHUB_OUTPUT`. It is the single place keys are built, so every job gets the same key from the same files. It also checks the toolchain version and exports what later steps need (tool bin dir, private-registry settings without the token).
2. **Restore** each cache with `continue-on-error`: a cache outage slows CI, never fails it.
3. **Verify** after a hit: `go mod verify`, `npm ci`, `--frozen-lockfile`, `--locked` (the guard for each stack is in `stacks.md`).
4. **Download** only on a miss, with the token in this step's `env` alone. For git, use `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_0`/`GIT_CONFIG_VALUE_0` with an `insteadOf` URL: the token is never written to disk and no other step receives it.
5. **Save** what this mode seeds, also with `continue-on-error`.

Cache-backend credentials reach only the cache steps, as step `env`, never `$GITHUB_ENV`.

## The workflow around it

```yaml
jobs:
  dependencies:            # seeds every cache once per run
    runs-on: <runner>
    steps:
      - uses: actions/checkout@<sha>
      - uses: ./.github/actions/setup-tools
        with: { tools: <toolchain> }
      - id: deps
        uses: ./.github/actions/install-<ecosystem>-deps
        with: { deps-cache: seed, deps-build: seed }  # several flavors: a matrix leg per flavor

  unit:
    needs: dependencies
    if: ${{ !cancelled() }}  # a failed seed slows the job, never skips it
    runs-on: <runner>
    steps:
      - uses: actions/checkout@<sha>
      - uses: ./.github/actions/setup-tools
        with: { tools: <toolchain> <test runner> }
      - id: deps
        uses: ./.github/actions/install-<ecosystem>-deps
        with: { deps-cache: restore, deps-build: restore, build-cache: seed, build-cache-name: unit }
      - run: make test
      - if: steps.deps.outputs.build-seed-key != ''
        continue-on-error: true
        uses: actions/cache/save@<sha>
        with:
          path: ${{ steps.deps.outputs.build-cache-paths }}
          key: ${{ steps.deps.outputs.build-seed-key }}
```

- A job that only formats files or reads source restores nothing it does not use; it may skip `needs: dependencies`.
- A job that builds tools from source counts as compiling: it restores `deps-build`, and the seed builds the same tools, with their list inside the action as a constant and its hash in the key.

## Adapting to a repository

- Copy the actions from a pilot PR's commit, then change only the plan step's paths and the ecosystem's commands.
- Keep the repository's own private-registry setup if it has one; move its token into the download step's `env`.
- Check in CI, from a consumer job's log, that each cache shows `Cache restored from key:` with the planned key.
</content>
</invoke>
