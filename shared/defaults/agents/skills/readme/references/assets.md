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
- **Sizes**: hero 1200 × 600, section card 960 × 168, diagram 1200 wide and as tall as it needs, each plus its [room](#room-and-line).
- **Text as outlines**: GitHub shows a README SVG as an image, without web fonts. Every glyph is a `<path>` in `<defs>` used through `<use>`, with the project's own fonts (the docs site's `@fontsource` packages, or the brand fonts).
- **Accessible**: `role="img"`, `aria-label` and `<title>` carry the same text as the README's `alt`.
- **Colours** from the project's design tokens (the docs site's `tokens.css`), converted to hex; a project without tokens fixes one palette at the top of the script. Dark is a real dark theme, not an inverted light one.
- **Deterministic**: output depends only on the script, the fonts and the tokens, rounded coordinates, no dates or random ids. The test renders in memory and compares with the files on disk.

## What goes on each picture

- **Hero**: the mark and wordmark, the one-line promise with its key phrase in the accent colour, two short lines of what it does, then one or two rows of the concrete facts a user scans for (the lockfiles it reads, the exit codes). The README `alt` spells out all of it.
- **Section card**: the mark, a muted mono crumb `project  /  <the section's key commands or names>`, the heading in the display font, and one large icon at the right. The `alt` is `Heading: project / crumb`, so the crumb carries information the heading does not.
- **Diagram**: drawn from the code, not from memory: read the modules, the config and the commands before placing a box. A crumb and a heading that state the point, a one or two line lede, boxes for the parts, dashed regions for trust or machine boundaries, the checks written under the step that does them. Its `alt` narrates the whole flow in sentences, numbers included.

## Icons

Icons come from [Lucide](https://lucide.dev/icons), or from the set the project already uses where its licence lets the shapes be in the repository. `scripts/lucide-icons.ts` copies only the ones in use, with the licence, into an `icons.ts` beside the generator:

```sh
bun <skill-dir>/scripts/lucide-icons.ts docs/assets/src/icons.ts git-pull-request rocket
```

```ts
icon(name: IconName, x: number, y: number, size: number, stroke: string) {
  this.body.push(`<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name].join("")}</g>`);
}
```

- **Where**: one per section card (80 px), one per step of a flow, and one per item of a list of apps or parts in the hero (about 24 px). Commands, exit codes and prose go without.
- **Beside its name**: the icon helps to find a thing, and the text says what it is.
- **One thing, one icon**: an app or a step keeps its icon in every picture.
- **The thing itself**: a site is a browser window (`app-window`), a phone app a `smartphone`, contributing a `handshake`. When the first idea needs explaining, compare a few on the real card and pick the one a stranger reads right.

## Room and line

GitHub leaves 16 px between a paragraph and a picture, and nothing between a picture and the text under it. A card then reads as the end of the section before it. So a picture brings its own transparent room, in the `viewBox`:

| Picture | Room | Line |
| --- | --- | --- |
| Section card | 62 above | across the full width, 26 from the top of the room, in GitHub's border colour (`#d1d9e0` light, `#3d444d` dark) |
| Hero, diagram | 24 below | none |

A card is then 960 × 230 with `viewBox="0 -62 960 230"`, and its drawing keeps the coordinates of 960 × 168.

## Look at each one

Render every SVG to PNG in both themes and look at it: text that overflows a box, arrows that miss, contrast lost in dark. Then look at the whole README, where the room between sections shows. Render at the SVG's own size with a headless browser (a Playwright screenshot of the file at its `width` and `height`) or `rsvg-convert`. Skip `qlmanage`: it squares and crops the picture. Fix the script, never the SVG.
