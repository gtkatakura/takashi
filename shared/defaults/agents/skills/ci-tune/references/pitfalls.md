# Pitfalls seen in the field

Each one passed CI green while doing the wrong thing, or broke a run in a way the diff did not show.

## Caches that miss while CI stays green

- **`continue-on-error` on a cache step hides every failure.** Read a consumer job's log for `Cache restored from key:` before claiming a cache works.
- **Retired cache API.** Actions bundling `@actions/cache` 3.x (for example the `runs-on/cache` v4 fallback to the GitHub cache when no S3 bucket is set) fail on GitHub-hosted runners: `Failed to restore: Cache service responded with 400`, `Our services aren't available right now`. Use `actions/cache/{restore,save}` v5 or later there.
- **No run on the default branch, so no warm cache for anyone.** A workflow that runs only on `pull_request` saves its caches in each PR's own scope, which no other PR can read: every new PR starts cold. Add `push` to the default branch so it seeds what PRs read.
- **GitHub cache is ref-scoped.** A stacked PR cannot read what the PR below it saved; each stage seeds its own entry on its first run. Count that when reading a stage's first run.
- **A key already saved without the new content.** Adding tools to a seed without changing the key: the lookup hits the old entry and the seed never runs. Put the hash of everything the seed adds into the key.
- **Different keys per job.** An input given only to the seed job (a tool list, a flag) makes the seed's key differ from the consumers' keys: every restore misses. Compute the key in one shared action from the same inputs everywhere.
- **Prefix `restore-keys` on analysis caches** (lint, build) can bring an entry from another lockfile that points at modules not on disk: restore the dependency cache before the linter, or keep the prefix within the same lockfile hash.

## Workflow mechanics

- **`bash -e` and `&&` in a command substitution.** `x=$([[ -n "$y" ]] && echo "-$y")` returns 1 when `$y` is empty and fails the step. Use `if`.
- **Tokens only on some steps.** A repo that passes its private-package token as `env` on the test step alone needs the same `env` on the install step, or a cache miss cannot download private packages.
- **Dependabot runs have no repository secrets.** Skip a step when the secret is absent (`if: env.HAS_TOKEN == 'true'`), never with `continue-on-error`.
- **Diff-gated lint in a stack.** Lint that runs only on changed files skips (or fails on a missing tool) in stacked PRs whose base already has the code changes. Expect it, and leave the gate as it is.
- **Tool manifests read twice.** Mise also reads `.tool-versions`; with `MISE_LOCKED=1` it warns about every tool there missing from `mise.lock`. Set `MISE_OVERRIDE_TOOL_VERSIONS_FILENAMES=none` in the setup step.
- **Unpinned `@latest`** in a tool install drifts between the seed and the consumer: the consumer compiles again until the key changes. Pin the version or accept the occasional miss.

## Templates and stacks

- **Copy templates from a pilot PR's commit**, not a branch head: during a benchmark the branch may carry a temporary cold-key commit.
- **A Makefile that evaluates `$(shell <tool> list ...)` on every call** makes every target read dependencies, formatting included.
- **Tests that build inside a Dockerfile** do not see the runner's caches; the cache change does nothing for them.

## External limits

- **Registry rate limits fail jobs on their own** (Docker Hub, Buf registry): resample, never count. Many parallel legs pulling images from one outbound IP hit Docker Hub's anonymous limit fast; authenticated pulls or a pull-through mirror remove it.
- **Company proxies with an age policy** block packages younger than N days; an exemption covers one module path. Bypassing the proxy skips the supply-chain check.
</content>
</invoke>
