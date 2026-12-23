---
name: readme
description: Audit or rewrite a project's README to the house style of fastvuln, fbr-collections and mitoshi — a light and dark hero banner whose alt text is the pitch, a nav row, a banner card over every section, diagrams drawn from the code, plain short prose, tables for commands and options, numbers with the command that reproduces them, limits said plainly, depth pushed to docs — with a script that checks the mechanical rules and one SVG generator per repository. Use for "/readme", "melhora o README", "revisa o readme", "deixa o README no padrão", or a new project that needs its first README.
compatibility: The checker needs python3, and the icon script bun. The SVG generator needs bun (or the repository's own runtime) and the project's fonts.
metadata:
  kind: workflow
---

# README

A README is the project's **front page**: in one screen a stranger learns what it does, how to install it and the first command to run, and every later section answers one question they will have next. Each claim in it is true of the code today: a command in the README ran, a number has the command that measured it.

## Modes

- **Audit** ("revisa", "o que falta"): steps 1 and 2, then the report. The repository stays unchanged.
- **Rewrite** ("melhora", "deixa no padrão", a first README): every step, shipped as one draft pull request.

## Steps

1. **Read the project**: the current README, `docs/`, the manifests and task runner (`mise.toml`, `package.json`, `go.mod`), the CLI's `--help`, the existing asset generator if there is one (`.github/readme/`, or an older place such as `scripts/readme-assets.*` or `docs/assets/src/`). Then the baseline:

   ```sh
   python3 -I <skill-dir>/scripts/readme-check.py README.md
   ```

2. **Walk the style** in `references/style.md`, every rule, against the README. Each rule ends as passed, a finding with its line, or not applicable with the reason.
3. **Rewrite the text**, one section at a time, to `references/style.md`. Check each command, flag, path and number against the code or by running it; a cheap command runs, an expensive one (a deploy, a full benchmark) is marked as not run in the report. Detail that does not fit the section's question moves to `docs/` behind a link.
4. **Draw the assets** in `.github/readme/`, to `references/assets.md`: the hero, one card per `##`, and a diagram where a flow is easier seen than read, with Lucide icons on the cards, steps and parts. Render every SVG in both themes and look at each one.
5. **Check until clean**: `readme-check.py` exits 0, and the style rules from step 2 all pass. Ship with the `git-pr` skill as a draft pull request: the README, the assets, the generator and its test in one change.

## Done when

- `readme-check.py README.md` prints `clean`.
- Every rule of `references/style.md` passed or is noted as not applicable, with the reason.
- Every command in the README ran on this machine or is listed as not run.
- Every SVG was looked at in light and dark.

## Report

For an audit, findings by section, in reading order:

```markdown
### Section name

- **Line N, rule:** what is wrong, in one line. **Fix:** the change.
```

Then the checker output, and one closing line: findings per rule. For a rewrite, the pull request description carries the same list as what changed, plus the commands not run. Write in the user's language; the README itself is in English unless the project's is not.

## References

| Read | When |
| --- | --- |
| `references/style.md` | Steps 2 and 3: the structure, each section's job, the prose and table rules |
| `references/assets.md` | Step 4: the `.github/readme/` folder, file names, sizes, icons, room between sections, the generator contract and its test |
| `scripts/lucide-icons.ts` | Step 4: adds or drops icons by name; run `bun test scripts/` after changing it |
| `scripts/readme-check.py` | What the checker enforces; run `scripts/readme_check_test.py` after changing it |
