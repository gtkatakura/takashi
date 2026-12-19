# The review script

One script, in the scratch directory with its own `package.json` and `playwright` installed there (`bun add -d playwright && bunx playwright install chromium`). A file outside the project does not see the project's `node_modules`. Check the installed version's API before relying on an option.

## Profiles

| Profile | Context | Network and CPU |
| --- | --- | --- |
| `phone` | `devices['Pixel 7']`: 412×915, `isMobile`, `hasTouch`, mobile user agent | Slow 4G: 150 ms latency, 1.6 Mbps down, 750 kbps up; CPU 4× slower |
| `desktop` | 1440×900, mouse, no touch | Unthrottled |

Chromium only: CDP throttling and the layout-shift and event-timing entries are Chromium's. Safari-only defects (the `100vh` toolbar jump, input zoom) are caught by reading the computed styles, not by WebKit.

```ts
import { chromium, devices } from 'playwright';

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', {
  offline: false, latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
});
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
```

Sign in inside the script. Seed the same data every run. Leave animations on: motion is under review.

## Collect on every page

- Console errors and `pageerror`, failed requests (`requestfailed`, status ≥ 400).
- **Duplicate requests**: the same method and URL fired twice within one navigation or action.
- **Web vitals**, with an init script registered before navigation:

```ts
await context.addInitScript(() => {
  const v = (window as any).__vitals = { lcp: 0, cls: 0, inp: 0 };
  new PerformanceObserver(l => { for (const e of l.getEntries()) v.lcp = e.startTime; })
    .observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) v.cls += e.value; })
    .observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries() as any[]) if (e.interactionId) v.inp = Math.max(v.inp, e.duration); })
    .observe({ type: 'event', buffered: true, durationThreshold: 16 } as any);
});
```

  Read `__vitals` after the page settles and after the flow's interactions. Thresholds (good / poor): LCP 2.5 s / 4 s, CLS 0.1 / 0.25, INP 200 ms / 500 ms. With the CPU throttled, INP is an upper bound: report the profile with it.
- Transferred bytes and request count, from `response` events or `performance.getEntriesByType('resource')`.

## Driving

- On `phone`, act with `locator.tap()`, never `click()`: a tap fires touch and pointer events the way a finger does, and leaves the hover state a finger leaves.
- Screenshot after every step, named `<screen>-<profile>-<step>.png`. For a loading state, screenshot before the response lands: hold the response with `page.route` and release it after the shot.
- For motion, record a video (`recordVideo` on the context) or take shots at fixed intervals after the trigger.
- To see an error or empty state, make it happen: `page.route` returning 500, an empty list, or `offline: true` in the network conditions.

## Reading styles in the page

Some checks read the stylesheet and computed styles with `page.evaluate`. Cross-origin sheets throw on `cssRules`: skip them and say so.

```ts
const rules = await page.evaluate(() => {
  const out: string[] = [];
  const walk = (list: CSSRuleList, media = '') => {
    for (const r of Array.from(list)) {
      if (r instanceof CSSMediaRule) walk(r.cssRules, media + r.conditionText);
      else if (r instanceof CSSStyleRule) out.push(`${media} || ${r.selectorText} { ${r.style.cssText} }`);
    }
  };
  for (const s of Array.from(document.styleSheets)) { try { walk(s.cssRules); } catch { /* cross-origin */ } }
  return out;
});
```
