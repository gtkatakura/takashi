---
name: page-templates
description: Start a technical HTML page from one of 20 tested templates — decision proposal, PR review or explainer, handoff, status board, rollout tracker, benchmark, parity matrix, landscape map, architecture explainer, risk audit, plan and roadmap, bug report, issue drafts, triage board, proof report, research study, UI proposals, slide deck, dossier shell — all on one shared kit (tokens, light and dark, status vocabulary, sortable tables, filters, tabs, copy buttons). Use when making a report, a review, a status page, a deck or any page for other engineers to read ("faz uma página", "monta um relatório", "artefato pra explicar", "status page", "deck"), before writing a page from scratch.
metadata:
  kind: reference
---

# Page templates

Twenty page templates for technical work, built from the shapes that worked in past artifacts. Each one fixes the section order for its job, so the reader gets the answer first and the proof after. All share `kit/kit.css` and `kit/kit.js`; open `index.html` for the gallery.

## Steps

1. **Pick the template** from the table below by the reader's job, not by the topic. Two jobs on one link: `dossier-shell` with one tab per template.
2. **Read its head comment.** Every template opens with a comment stating its job and its fixed section order. Keep the order; delete a section only when it has nothing true to say, and say so.
3. **Copy the template and `kit/`** side by side (templates link `../kit/kit.css` and `../kit/kit.js`). For a single-file page, inline both files in place of the two links.
4. **Fill every `[placeholder]`.** Placeholders are in PT-BR; write the page in the reader's language. A claim without proof becomes `.pill.hyp` (hypothesis), never plain text.
5. **Data that feeds counts and filters** goes in one `<script type="application/json" id="data">` block (see `parity-matrix`, `triage-board`), so a count and its list never diverge.
6. **Check it renders**: `node scripts/check.cjs` opens every template in Chrome at 1280 light, 1280 dark and 390 light, and reports console errors, failed requests and horizontal overflow. It needs `playwright-core` (set `PLAYWRIGHT_CORE` to its path when it is not resolvable) and a system Chrome; screenshots go to `$SHOTS` or the temp dir.

## Templates

| Template | Reader's job | What it does well |
|---|---|---|
| `decision-proposal` | The owner must decide | Three-column verdict on top; "what you approve" box; recommended option marked; "would change my mind if"; review table; "what this does not claim" |
| `pr-review` | Sceptical review of a PR | Verdict and requests above the fold; objections by severity with who raised and how verified; what holds; reviewer disagreements; triaged bots; not verified |
| `pr-explainer` | Explain a PR to its reviewer | Read in data-flow order; letter markers tie code lines to paragraphs; decision (solid) / premise (dashed) / rejected (faded); before/after per case |
| `handoff` | Hand work to another session | State strip in chips; "where it is" plus "do now"; copyable resume command; rules before details; phases with a meter |
| `status-board` | Live plan or board | Five states (done, running, waiting, you, blocked) in pill, border and meter; "needs you" on top; lanes with "you are here"; log; update stamp |
| `rollout-tracker` | One change across N repos, services or environments | KPI colour is the verdict; one sortable, filterable row per unit; before × after bar; PRs as chips; environments; pending items with owner |
| `benchmark-report` | A performance number | Headline number; one colour for the subject; segmented control per phase; bar with target mark; full table; method and "what the number does not say" |
| `parity-matrix` | Challenger vs incumbent feature matrix | Data in one JSON block; value by shape and colour; all / differences / gaps filters; proof panel per cell; verdict as a range; confidence levels |
| `landscape-map` | Competitors, frameworks, catalogue | Thesis first; scenario × option grid with an evidence note per cell; profiles with copy / avoid; ≥3 sources per direct competitor |
| `architecture-explainer` | How the pieces fit | Narrow column, wide diagrams; same owner legend on every diagram; solid = sync, dashed = async; one run step by step; decision with its cost |
| `risk-audit` | Security, risk, routes × permissions | Severity × likelihood matrix linked to the list; fixed finding anatomy; hand-checked kept apart from tool output |
| `plan-roadmap` | Executable plan or roadmap | Station map first; phase = exit criterion; task = precondition, do, verify, roll back; owner questions with a recommendation |
| `bug-report` | One defect, in depth | Fact strip; who is affected; when it fires; cause as a chain; reported × reproduced evidence; still open |
| `issue-drafts` | Drafts to post | "Copy as Markdown" with the exact body in `data-md`; summary table with a "posted" checkbox; severity bar |
| `triage-board` | Decide N PRs or bugs at once | Tiers t1…t5 as scale; flags that explain the tier; duplicates and conflict chains; data in JSON |
| `proof-report` | Prove a change; evidence diary | Promise → verdict → evidence; same script on base and change; diary per stage; limits last |
| `research-study` | Study page | Answer stands alone on the first tab; stop criteria; proof levels; waiting on you; tabs Answer / Map / Decisions / How it was done; mirrors a `study.json` |
| `ui-proposals` | Screen proposals, mockups | Problem and user jobs first; each proposal a real HTML window with its own palette and container query; state matrix; scenario × variant with lightbox |
| `slide-deck` | Present live, one file | 1920×1080 stage scaled to fit; stacks as a document on phones; title = claim; notes in `<aside>`; `#n` in the hash |
| `dossier-shell` | One link for several pages | Tabs grouped by intent; each tab a lazy iframe of another template; glossary popover; theme passed down |

## Kit

- **Tokens**: `light-dark()` follows the OS; `data-theme="light|dark"` on `<html>` forces one. System font stacks, no CDN.
- **Status vocabulary**: classes `ok warn bad info you na acc` set `--c`/`--cb`, and the same class colours `.pill`, `.card`, `details.item`, `.kpi`, `.meter`, `.track`, `td` and `.timeline li`. "Needs you" always uses `you`, never the accent.
- **Behaviours** (`kit.js`, each runs only when its markup is present): theme toggle saved in localStorage; `table.stack` becomes label/value on phones; sort by `data-v` or text; filter chips `[data-filter]` with `data-tags` and `[data-count-for]`; search `[data-search]`; segmented control `[data-seg]`; ARIA tabs with hash routing; copy button on every `<pre>` and `[data-copy]` (copies `data-md`); checklist persistence `input[data-keep]`; lightbox `img[data-zoom]`; scroll-spy.

## Rules

- Answer first: verdict, number or request above the fold; proof after.
- Every claim carries proof (`file:line`, command, dated link); without it, mark it as a hypothesis.
- Keep the honesty sections: "not verified", "what this does not claim", "limits".
- Tables always inside `.scroll`; no horizontal overflow on the page.
