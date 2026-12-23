# Proving a screen

One script drives a real browser on both sides. Clicking through each side by hand does not put both in the same state, and a pair taken at two window sizes or with two different records shows the difference between the runs, not the change.

## The script

Write the scenario with `screen` of `capture.ts`. It records the video with the pointer drawn on it, takes one sharp image per step, notes console errors and failed requests, and names the step where a side stops. The report turns that into a player where both sides walk the same steps together.

```ts
// $PROOF_RUN/scripts/due-date.ts, after `bun add playwright-core` in that folder
const { screen } = await import(`${process.env.PROOF_KIT}/capture.ts`);
await screen(async ({ page, step, see, url }) => {
  await step("Open the list", async () => { await page.goto(`${url}/items`); await see("Milk"); });
  await step("Set the due date", () => page.getByLabel("Due date").fill("2026-12-24"));
  await step("See it in the list", () => see("Due 2026-12-24"));
}, { hide: ["#clock", ".user-email"] });
```

- **Steps are the reader's captions**: what the person does or sees, in the words of the task ("Set the due date"), one action each. End on a step that `see`s the promised result, so the last frame is the proof.
- The side's address is `URL` (`proof env base URL=...`). `page` is a plain Playwright page, `context` its context; other options are at the top of `capture.ts`.
- `hide` takes what moves (a clock, an avatar) and what identifies (an e-mail), on the video and on the images. Look at every step image before keeping the run: no e-mail address, no sign-in code, no token.
- Same window on both sides, by default 1440 by 900; pass `width` and `height` when the promise is about another size, or when the subject is small in the frame.
- Same seeded data on both sides. Close tours and overlays in the first step.
- Sign in before the scenario and pass `context: { storageState }` when signing in is not the promise. A cookie belongs to a host, not a port (see `api.md`).
- A Playwright trace stores cookies and request bodies: use one to debug, outside `$PROOF_OUT`.

## Which method

Ask the owner when more than one fits.

- **Video** (`--as exit --show video`): anything with more than one step, or that happens over time: a flow, a toast, a stream, a loading state, drag, focus. The default for a new feature with a screen. The verdict comes from the steps; the video is for the reader.
- **Screenshot pair** (`--as image`): a static change, where one image tells it. One promise per screen, `changed`, with `--assert` saying what to look at. The reader gets side by side, a slider and the difference.
- **Visual diff**: when the promise is "only this changed" or "nothing changed": a CSS refactor, a design system or library upgrade, a sweep of many screens. `--expect same` on the screens that must not move, always with `--self`. Skip it when the change is large and obvious, or when what moves cannot be hidden.
- **Size and theme matrix**: the layout changed. One scenario per size or theme (`width`, `context: { colorScheme: "dark" }`), and a promise for each one that matters.
- **Accessibility**: markup or interaction changed. Print the scan's violation ids, sorted, per side: `same` for "no new violation", `changed` with `--gone` for a fix. Add a keyboard walk when focus order is the promise.

```sh
proof claim set-due --text "A person can set a due date and see it in the list" --surface screen --method "e2e with video" \
  --show video --where "/items" --expect changed --as exit --exit-base 1 --exit-change 0 --assert "the date field, and the date under the item"
proof pair set-due -- 'bun "$PROOF_RUN/scripts/due-date.ts"'

proof claim list-screen --text "The list shows the due date under each item" --surface screen \
  --method "screenshot pair" --where "/items" --expect changed --as image --assert "a due date line under each item's name"
proof pair list-screen --self --file 01-open-the-list.png -- 'bun "$PROOF_RUN/scripts/list.ts"'
```

## A screen the base cannot reach

When the feature does not exist before the change, the base still gets the same steps: it stops where it cannot go on, exits 1, and the report shows that moment beside the change. A side whose stack is down exits 2, so it never passes for a missing feature.

## Reading the verdict

- `changed` on an image means the pixels differ. It does not mean they differ in the way promised: that is what `--assert` tells the reader to check, and why you look at the pair yourself before reporting.
- `not-proven` because the base differs from itself: something on the screen moves. `hide` it and run again.
