# Checklist

Each check names what the person feels, how to **see** it in the browser, and the usual **fix**. Run every section on every screen in scope, on the profile it names.

## 1. Mobile, by touch (`phone`)

- **Hover that sticks**: after a tap, the element keeps its hover style. See: `:hover` rules outside `@media (hover: hover)`, then tap the element and screenshot. Fix: wrap hover styles in `@media (hover: hover) and (pointer: fine)`.
- **Tap flash**: a grey or blue box on tap. See: computed `-webkit-tap-highlight-color` on tappable elements is not transparent and the element has its own pressed state. Fix: `-webkit-tap-highlight-color: transparent` plus an `:active` style.
- **Wrong height**: content hidden under the browser toolbar, or a jump when it collapses. See: `100vh` in rules for full-height containers. Fix: `100dvh` (or `100svh` for what must never move), keeping `100vh` as the fallback before it.
- **Zoom on focus**: iOS zooms into an input below 16 px. See: computed `font-size` < 16px on `input`, `select`, `textarea`. Fix: 16 px or more on mobile; never `maximum-scale=1` in the viewport meta.
- **Slow or dead tap**: no feedback until the action finishes. See: screenshot right after `tap()` with the response held; nothing changed means no feedback. Fix: pressed state on `pointerdown`, `touch-action: manipulation` on controls.
- **Pull-to-refresh or scroll chaining**: a modal, drawer or inner scroller drags the page behind it. See: scroll inside it past its end and check `window.scrollY` moved. Fix: `overscroll-behavior: contain` on the scroller (`none` on the body for app shells).
- **Notch and home indicator**: content or a fixed bar under the cutout. See: viewport meta lacks `viewport-fit=cover` while fixed bars sit at the edges, or has it without `env(safe-area-inset-*)` padding. Fix: both together.
- **Long press selects text** on controls that are not text. See: `user-select` on buttons, tabs, cards that act as buttons. Fix: `user-select: none` on controls only, never on content.
- **Carousel fights the page**: a horizontal swiper captures vertical scroll. See: vertical swipe over it moves the carousel or nothing. Fix: `touch-action: pan-y` on the horizontal track.
- **Status bar colour**: no `theme-color` meta, or one that ignores dark mode. Fix: one `theme-color` per `prefers-color-scheme`.
- **Touch targets**: tappable boxes below 24×24 px fail WCAG 2.5.8; below 44×44 is small for a main action. See: bounding boxes of every `a`, `button`, `[role=button]`, input. Fix: padding or an invisible hit area (pseudo-element), not a bigger icon.
- **Horizontal overflow**: `document.documentElement.scrollWidth > innerWidth`. Fix: find the widest element and constrain it; `overflow-x: clip` on the root only as a last guard.
- **Keyboard covers the input** being typed into. See: focus a low input, screenshot. Fix: `scrollIntoView` on focus, or `interactive-widget=resizes-content` in the viewport meta.

## 2. Waiting and states (both profiles)

- **Loading shape**: a skeleton only where the layout is known in advance, matching it so nothing jumps when data lands; a spinner or progress for unknown shapes and short waits. See: shot with the response held, then after; compare positions and CLS.
- **Empty, error, offline**: each data view has a designed empty state with a next action, an error with retry that keeps what the user typed, and a sensible offline message. See: force each with `page.route` or offline.
- **Optimistic update with undo** for reversible actions (delete, archive, toggle): the change shows at once, a toast offers undo, a failure rolls back visibly. Confirmation dialogs for reversible actions are a finding.
- **Duplicate calls**: the same request twice per navigation or action, or a fetch per keystroke in a search. Fix: dedupe, cache, debounce search (≈250 ms).
- **Stale while revalidate**: returning to a visited screen shows the cached data at once and refreshes quietly, instead of a blank load.
- **Double submit**: tap a submit twice fast; two requests is a finding. Fix: disable while pending, and an idempotency key on the server for payments and creates.
- **Long lists** above a few hundred rows are virtualized or paginated. See: DOM node count and INP while scrolling.
- **AI or long responses** stream instead of arriving all at once after a long wait.

## 3. Motion (`phone` for timing, both for reduced motion)

- **Duration**: UI transitions 150–300 ms; anything longer on a frequent action is a finding. See: computed `transition-duration` and `animation-duration`, or the video.
- **Interruptible**: tap again or back mid-animation; the UI follows from where it is, not after the animation ends. Fix: CSS transitions or springs over keyframe animations for state changes.
- **Origin**: menus, popovers and sheets grow from what opened them (`transform-origin`).
- **Response time**: the system answers an action within 400 ms (Doherty threshold), or shows progress.
- **Reduced motion**: with `reducedMotion: 'reduce'` on the context, large movement, parallax and auto-play stop. Fix: `@media (prefers-reduced-motion: reduce)` swaps movement for fades.
- **Frequency**: an animation seen many times a day (list items, tabs) is short or absent; delight belongs to rare moments.

## 4. Perceived performance (`phone`)

- **Web vitals** against the thresholds in `harness.md`. For a poor LCP, name the LCP element and why it is late (lazy-loaded hero, render-blocking CSS or font, client-side render).
- **Layout shift sources**: images without `width`/`height` or `aspect-ratio`, late fonts, ads and banners pushing content.
- **Images**: large JPEG or PNG where WebP or AVIF would do, no `srcset` for the phone width, below-the-fold images without `loading="lazy"`.
- **Third-party scripts** loaded before the app's own, or blocking render. Fix: `defer`, `async` or load after interaction.
- **JavaScript size**: transferred JS for the first screen; one bundle for every route is a finding when a route split is cheap.
- **Fonts**: self-hosted, few weights, `font-display: swap` or `optional`, preloaded when above the fold.
- **Compression and caching**: text responses without `br` or `gzip`, static assets without long `cache-control`.
- **Re-renders**: a keystroke or scroll that drops frames (INP high on typing). Name the component when the profiler shows it.

## 5. Interaction details (both profiles)

- **Numbers that jitter** in counters, timers, prices and tables. Fix: `font-variant-numeric: tabular-nums`.
- **Headlines** with a single orphan word. Fix: `text-wrap: balance` on headings, `pretty` on paragraphs.
- **Submenu safe triangle** (`desktop`): moving the pointer diagonally to a submenu closes it.
- **Keyboard**: shortcut hints shown where shortcuts exist; a command menu where the app has many actions; visible `:focus-visible` on every control; focus trapped in modals and returned on close.
- **Sheets and dialogs** on `phone` close by swipe down and by back, not only by a small ×.
- **Auto height**: an accordion or expanding box that snaps instead of animating. Fix: `interpolate-size: allow-keywords` with a fallback.

## 6. Forms and uploads (both profiles)

- **Inputs**: `type`, `inputmode` and `autocomplete` right for the field (email, tel, one-time code with `autocomplete="one-time-code"`), so the right keyboard and autofill appear.
- **Errors** next to the field, after blur or submit, never on the first keystroke; the form keeps its values.
- **Uploads**: the drop zone reacts on drag over; real progress per file, not a spinner; each file in its own queue; a failed file retries without restarting the others; a preview before sending.
