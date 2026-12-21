# README assets

The pictures are generated, never drawn by hand: one script in the repository writes every SVG into `docs/assets/`, and a test regenerates them and compares, so the pictures cannot drift from the script.

## One generator per repository

Reuse the generator the repository already has (`scripts/readme-assets.ts`, `docs/assets/src/generate.py`) and extend it. Write one only when there is none. A brand directory (`docs/assets/brand/`: mark, wordmark, favicon) is input to the generator, not a second generator.

The reference implementation is fastvuln's `scripts/readme-assets.ts` with its test `scripts/test/readme-assets.test.ts`. Fetch both and port them:

```sh
gh api repos/NSXBet/fastvuln/contents/scripts/readme-assets.ts -H "Accept: application/vnd.github.raw" > scripts/readme-assets.ts
gh api repos/NSXBet/fastvuln/contents/scripts/test/readme-assets.test.ts -H "Accept: application/vnd.github.raw" > scripts/test/readme-assets.test.ts
```

What to change when porting: the fonts' and tokens' paths (`loadFonts`, `render`), the brand `mark`, the project name in `header` and the section cards, `BANNER_LABEL` and the banner's drawing, `SECTIONS`, and the diagrams. Keep the `Canvas` and the pieces (`chip`, `node`, `region`, `arrow`, `verdict`). Wire it as a task (`mise run readme-assets`) and the test into the CI the repository already runs.

## The contract

- **Names**: `banner-hero`, `section-<slug>` (one per `##`, slug from the heading), `diagram-<what>`, each as `-light.svg` and `-dark.svg`.
- **Sizes**: hero 1200 × 600, section card 960 × 168, diagram 1200 wide and as tall as it needs.
- **Text as outlines**: GitHub shows a README SVG as an image, without web fonts. Every glyph is a `<path>` in `<defs>` used through `<use>`, with the project's own fonts (the docs site's `@fontsource` packages, or the brand fonts).
- **Accessible**: `role="img"`, `aria-label` and `<title>` carry the same text as the README's `alt`.
- **Colours** from the project's design tokens (the docs site's `tokens.css`), converted to hex; a project without tokens fixes one palette at the top of the script. Dark is a real dark theme, not an inverted light one.
- **Deterministic**: output depends only on the script, the fonts and the tokens, rounded coordinates, no dates or random ids. The test renders in memory and compares with the files on disk.

## What goes on each picture

- **Hero**: the mark and wordmark, the one-line promise with its key phrase in the accent colour, two short lines of what it does, then one or two rows of the concrete facts a user scans for (the lockfiles it reads, the exit codes). The README `alt` spells out all of it.
- **Section card**: the mark, a muted mono crumb `project  /  <the section's key commands or names>`, and the heading in the display font. The `alt` is `Heading: project / crumb`, so the crumb carries information the heading does not.
- **Diagram**: drawn from the code, not from memory: read the modules, the config and the commands before placing a box. A crumb and a heading that state the point, a one or two line lede, boxes for the parts, dashed regions for trust or machine boundaries, the checks written under the step that does them. Its `alt` narrates the whole flow in sentences, numbers included.

## Look at each one

Render every SVG to PNG in both themes and look at it: text that overflows a box, arrows that miss, contrast lost in dark. Render at the SVG's own size with a headless browser (a Playwright screenshot of the file at its `width` and `height`) or `rsvg-convert`. Skip `qlmanage`: it squares and crops the picture. Fix the script, never the SVG.
