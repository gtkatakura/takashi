---
name: ui-review
description: Review how a running web app behaves for the person using it — opened in a real browser on an emulated phone, a slow network and a slow CPU, driven by touch — and report each problem with a screenshot or a measurement and its fix. Covers mobile defects, loading, empty and error states, motion, perceived performance and interaction details. Use for "/ui-review", "revisa a UI", "como fica no celular?", "a tela parece lenta", "tá travando no mobile", or a PR that changes a screen. Designing or restyling a page is `hallmark`; proving a change before and after is `proof`.
compatibility: Requires node or bun and Playwright with Chromium; the app must be reachable at a URL.
metadata:
  kind: workflow
---

# UI review

A read-only review of a running app's **felt quality**: what a person notices with a phone in hand on a weak connection, not what the code looks like. Every finding is something seen or measured in the browser, never inferred from source alone. Source is read only to locate the fix.

## Steps

1. **Pin the target**: the URL, the screens and flows in scope (from the PR, the issue or the user), and how to sign in. Start the app yourself when it runs locally. No URL reachable means stop and ask.
2. **Write one script** that drives every screen in scope on two profiles, phone and desktop, with the setup in `references/harness.md`. It collects screenshots, console errors, failed and duplicate requests, and the measurements each check needs. Every run of a check is the same script, so a rerun after a fix compares like with like.
3. **Walk the checklist** in `references/checklist.md`, every section, on every screen in scope. A check that does not apply says why in one line. Look at each screenshot yourself: a script proves a number, your eyes prove the screen.
4. **Confirm before reporting**: each finding reproduces on a second run and has its evidence file. A flaky measurement is reported as plausible, with the spread you saw.

## Done when

- Every checklist section has findings or a line saying it passed or did not apply, per screen.
- Both profiles ran, and each finding names the profile where it shows.
- The project's files are unchanged; the script and its output live in the scratch directory.

## Report

Findings by severity, most serious first:

| Severity | Meaning |
| --- | --- |
| `blocker` | A main flow cannot be finished on the phone profile: a control out of reach, a dead tap, content hidden behind the notch or keyboard |
| `high` | Clearly felt on a main path: layout shift on load, a tap with no feedback, LCP or INP in the poor range, a lost upload |
| `medium` | Felt on a secondary path, or a main-path problem only on slow network or CPU |
| `low` | A polish detail: tap flash, numbers that jitter, a widow in a heading |

```markdown
### [severity] Short title (checklist section)

- **Where:** screen or URL, profile, the step of the flow
- **Seen:** what the person experiences, in one line
- **Evidence:** screenshot path, or the measurement against its threshold
- **Fix:** the concrete change, with the file and line when you found it
```

Then the measurements per screen and profile (LCP, CLS, INP, requests, transferred bytes), the checks skipped with the reason, and one closing line: findings per severity. Write in the user's language.

## References

| Read | When |
| --- | --- |
| `references/harness.md` (~900 tokens) | Writing the script: profiles, throttling, touch, measurements |
| `references/checklist.md` (~1,600 tokens) | Step 3: every check, how to see it and the usual fix |
