#!/usr/bin/env bun
// Capture helpers: a scenario written with them leaves evidence the report knows how to show.
//
//   const { screen } = await import(`${process.env.PROOF_KIT}/capture.ts`);
//   await screen(async ({ page, step, see, url }) => {
//     await step("Open the list", async () => { await page.goto(`${url}/items`); await see("Milk"); });
//   });
//     -> scenario.webm, NN-<step>.png (one per step), steps.json. The pointer and the clicks are drawn on
//        the video, never on the images. Needs playwright-core in $PROOF_RUN/scripts.
//
//   const { requests } = await import(`${process.env.PROOF_KIT}/capture.ts`);
//   await requests(async ({ send, check }) => {
//     const r = await send("An empty name is refused", "POST /items", { body: { name: "" } });
//     check("it answers 422", r.status === 422);
//   });
//     -> requests.json, and the same exchanges as one JSON array on stdout, ready for `--as json`.
//
//   bun "$PROOF_KIT/capture.ts" terminal [--cols 80] [--rows 24] -- <cmd>
//     -> terminal.cast (asciicast v2: colours and timing, from a real terminal), the plain text on stdout
//        and the command's own exit code.
//
// The address of the side comes from URL (`proof env <side> URL=...`), or from the `url` option.
// Exit codes: 0 every step and check passed, 1 one failed, 2 the scenario could not start (no browser, the
// address does not answer). So `--exit-base 1` never mistakes a stack that is down for a missing feature.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Step = { name: string; at: number; end: number; ms: number; ok: boolean; shot?: string; error?: string };
export type Steps = { video?: string; width: number; height: number; duration: number; steps: Step[]; problems: string[] };
export type Exchange = {
  name: string; method: string; path: string; ms: number; status: number;
  request: { headers: Record<string, string>; body?: unknown }; response: { headers: Record<string, string>; body?: unknown };
};
export type Requests = { exchanges: Exchange[]; checks: { name: string; ok: boolean }[]; error?: string };

// ---- secrets: the last line of defence, for text, headers and JSON bodies
const HEADER = "authorization|proxy-authorization|cookie|set-cookie|x-csrf-token|x-api-key";
const SECRET_LINE = new RegExp(`^(\\s*[<>*]?\\s*"?(?:${HEADER})"?\\s*[:=]\\s*).+$`, "gim");
const SECRET_KEY = /^(pass(word|wd|phrase)?|secret|token|(access|refresh|id|auth|session|csrf)[_-]?token|api[_-]?key|client[_-]?secret|private[_-]?key|session[_-]?id|cookie|authorization)$/i;
export const redact = (s: string) => s.replace(SECRET_LINE, "$1<redacted>");
const clean = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(clean)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) && x !== null && typeof x !== "object" ? "<redacted>" : clean(x)]))
  : v;
const cleanPath = (p: string) => p.replace(/([?&])([^=&#]+)=([^&#]*)/g, (all, sep, k) => (SECRET_KEY.test(k) ? `${sep}${k}=<redacted>` : all));
const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[()][A-Z0-9]|[@-Z\\-_=>])/g;
export const plain = (s: string) => s.replace(ANSI, "").replace(/\r+\n/g, "\n").replace(/^.*\r(?!\n)/gm, "");

const cannotStart = (msg: string): never => { console.error(`capture: ${msg}`); process.exit(2); };
const outDir = () => { const d = process.env.PROOF_OUT ?? cannotStart("PROOF_OUT is not set: run it through `proof pair`"); mkdirSync(d, { recursive: true }); return d; };
const firstLine = (e: unknown) => plain(e instanceof Error ? e.message : String(e)).split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "failed";
// Playwright says "Timeout 5000ms exceeded" and hides what it waited for in the log below it.
const why = (e: unknown) => {
  const text = plain(e instanceof Error ? e.message : String(e)), line = firstLine(e), target = text.match(/waiting for (.+)/)?.[1], ms = line.match(/Timeout (\d+)ms exceeded/)?.[1];
  if (!ms || !target) return line;
  const found = /resolved to/.test(text) ? `, which is there but ${text.match(/element is not \w+|intercepts pointer events/)?.[0] ?? "not ready"}` : "";
  return `nothing after ${Number(ms) / 1000} s waiting for ${target}${found}`;
};
const slug = (s: string) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_-]+/g, "-").slice(0, 48).replace(/-$/, "") || "step";
async function answering(url: string | undefined): Promise<string> {
  const u = (url ?? process.env.URL ?? cannotStart("no address: `proof env <side> URL=...`, or the `url` option")).replace(/\/+$/, "");
  await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch((e) => cannotStart(`${u} does not answer (${firstLine(e)})`));
  return u;
}

// ---- screens
export type ScreenOptions = {
  url?: string; width?: number; height?: number;
  hold?: number;      // ms each step stays on the video at least, so a person can follow it (default 1400)
  timeout?: number;   // ms an action or `see` waits before the step fails (default 5000)
  hide?: string[];    // CSS selectors to hide on video and images: what moves (a clock) or identifies (an e-mail)
  context?: Record<string, unknown>; // passed to browser.newContext: colorScheme, storageState, locale, ...
};
async function launch() {
  const roots = [join(process.env.PROOF_RUN ?? ".", "scripts"), process.env.PROOF_CHANGE_DIR, process.cwd()].filter((d): d is string => !!d);
  let playwright: any;
  for (const root of roots) for (const name of ["playwright-core", "playwright"]) {
    if (playwright) break;
    try { playwright = await import(Bun.resolveSync(name, root)); } catch { /* not installed there */ }
  }
  if (!playwright) cannotStart('playwright-core is missing: run `bun add playwright-core` in "$PROOF_RUN/scripts"');
  const chromium = playwright.chromium ?? playwright.default.chromium;
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const path = process.env.PROOF_BROWSER ?? ["chromium", "google-chrome-stable", "google-chrome", "chromium-browser", "microsoft-edge"].map((b) => Bun.which(b)).find(Boolean)
    ?? (existsSync(mac) ? mac : existsSync(chromium.executablePath()) ? chromium.executablePath() : cannotStart("no Chromium or Chrome found: install one, or set PROOF_BROWSER"));
  return chromium.launch({ executablePath: path }).catch((e: unknown) => cannotStart(`the browser did not start (${firstLine(e)})`));
}
export async function screen(scenario: (t: { page: any; context: any; url: string; step: (name: string, fn: () => Promise<unknown>) => Promise<void>; see: (text: string | RegExp) => Promise<void> }) => Promise<void>, o: ScreenOptions = {}) {
  const out = outDir(), url = await answering(o.url), width = o.width ?? 1440, height = o.height ?? 900, hold = o.hold ?? 1400, timeout = o.timeout ?? 5000;
  const browser = await launch();
  // Twice the density: the images stay sharp when the reader enlarges them. The video keeps the window's size.
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: "light", ...o.context });
  context.setDefaultTimeout(timeout);
  if (o.hide?.length) await context.addInitScript({ content: `{ const s = new CSSStyleSheet(); s.replaceSync(${JSON.stringify(`${o.hide.join(",")}{visibility:hidden!important}`)}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }` });
  const problems: string[] = [];
  const at = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };
  context.on("console", (m: any) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) problems.push(`console: ${redact(m.text()).slice(0, 300)}`); });
  context.on("weberror", (e: any) => problems.push(`uncaught: ${firstLine(e.error())}`));
  context.on("requestfailed", (r: any) => { if (r.failure()?.errorText !== "net::ERR_ABORTED") problems.push(`request: ${r.method()} ${at(r.url())} ${r.failure()?.errorText}`); });
  context.on("response", (r: any) => { if (r.status() >= 400) problems.push(`request: ${r.request().method()} ${at(r.url())} ${r.status()}`); });
  const page = await context.newPage();
  if (!page.screencast) cannotStart("this playwright is too old to record: run `bun add playwright-core@latest` in \"$PROOF_RUN/scripts\"");
  await page.screencast.start({ path: join(out, "scenario.webm"), size: { width, height } });
  const t0 = performance.now(), clock = () => (performance.now() - t0) / 1000;
  // The title would print the action's arguments on the video, a typed password included: the step names say it instead.
  await page.screencast.showActions({ duration: 900, style: { title: "display:none", highlight: "outline:3px solid rgb(29 78 216/.75);outline-offset:3px;border-radius:6px" } });
  const steps: Step[] = [];
  const shoot = async (name: string) => {
    const file = `${String(steps.length + 1).padStart(2, "0")}-${slug(name)}.png`;
    await page.screencast.hideOverlays();
    await page.screenshot({ path: join(out, file), animations: "disabled" });
    await page.screencast.showOverlays();
    return file;
  };
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const start = clock();
    let error: string | undefined;
    try { await fn(); } catch (e) { error = why(e); }
    const ms = Math.round((clock() - start) * 1000);
    await Bun.sleep(Math.max(error ? 1200 : 400, hold - ms));
    const shot = await shoot(name).catch(() => undefined);
    steps.push({ name, at: start, end: clock(), ms, ok: !error, shot, ...(error ? { error } : {}) });
    console.log(`${error ? "FAIL" : "ok  "} ${steps.length}. ${name}${error ? `: ${error}` : ""}`);
    if (error) throw new Error(error);
  };
  const see = (text: string | RegExp) => page.getByText(text).first().waitFor({ state: "visible" }).catch(() => { throw new Error(`expected to see ${text instanceof RegExp ? text : `"${text}"`}, and it is not on the screen`); });
  let failed = false;
  try { await scenario({ page, context, url, step, see }); }
  catch (e) {
    failed = true;
    if (steps.at(-1)?.ok !== false) { // thrown outside a step: it still needs a place in the evidence
      const shot = await shoot("outside a step").catch(() => undefined);
      steps.push({ name: "Outside a step", at: clock(), end: clock(), ms: 0, ok: false, shot, error: firstLine(e) });
      console.log(`FAIL ${steps.length}. ${firstLine(e)}`);
    }
  }
  await Bun.sleep(500);
  const duration = clock();
  await page.screencast.stop();
  await context.close();
  await browser.close();
  const record: Steps = { video: "scenario.webm", width, height, duration, steps, problems };
  writeFileSync(join(out, "steps.json"), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`browser problems: ${problems.length}${problems.map((p) => `\n  ${p}`).join("")}`);
  process.exit(failed ? 1 : 0);
}

// ---- HTTP
const SHOWN = new Set(["content-type", "location", "retry-after", "cache-control", "etag", "allow", "www-authenticate", "deprecation"]);
export async function requests(scenario: (t: {
  url: string; send: (name: string, line: string, init?: { body?: unknown; headers?: Record<string, string> }) => Promise<{ status: number; headers: Headers; body: any }>; check: (name: string, ok: boolean) => void;
}) => Promise<void>, o: { url?: string; headers?: string[]; timeout?: number } = {}) {
  const out = outDir(), url = await answering(o.url), record: Requests = { exchanges: [], checks: [] };
  const shown = (h: Headers) => Object.fromEntries([...h].filter(([k]) => SHOWN.has(k) || o.headers?.some((x) => x.toLowerCase() === k)).map(([k, v]) => [k, new RegExp(`^(${HEADER})$`, "i").test(k) ? "<redacted>" : v]));
  const send = async (name: string, line: string, init: { body?: unknown; headers?: Record<string, string> } = {}) => {
    const [method, path] = line.trim().split(/\s+/, 2);
    if (!path?.startsWith("/")) throw new Error(`send wants "METHOD /path", got "${line}"`);
    const headers = new Headers(init.headers);
    if (init.body !== undefined && typeof init.body !== "string" && !headers.has("content-type")) headers.set("content-type", "application/json");
    const t0 = performance.now();
    const res = await fetch(url + path, { method, headers, redirect: "manual", signal: AbortSignal.timeout(o.timeout ?? 30_000), body: init.body === undefined || typeof init.body === "string" ? (init.body as string | undefined) : JSON.stringify(init.body) });
    const text = await res.text(), ms = Math.round(performance.now() - t0);
    let body: unknown = text;
    try { body = JSON.parse(text); } catch { /* not JSON: kept as text */ }
    record.exchanges.push({
      name, method, path: cleanPath(path), status: res.status, ms,
      request: { headers: Object.fromEntries([...headers].map(([k, v]) => [k, SHOWN.has(k) ? v : "<redacted>"])), ...(init.body === undefined ? {} : { body: clean(init.body) }) },
      response: { headers: shown(res.headers), ...(text === "" ? {} : { body: typeof body === "string" ? redact(body).slice(0, 20_000) : clean(body) }) },
    });
    return { status: res.status, headers: res.headers, body: body as any };
  };
  const check = (name: string, ok: boolean) => { record.checks.push({ name, ok }); console.error(`${ok ? "ok  " : "FAIL"} ${name}`); };
  try { await scenario({ url, send, check }); } catch (e) { record.error = redact(firstLine(e)); console.error(`FAIL ${record.error}`); }
  writeFileSync(join(out, "requests.json"), `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify(record.exchanges.map((x) => ({ name: x.name, request: `${x.method} ${x.path}`, status: x.status, body: x.response.body ?? null })), null, 2));
  process.exit(record.error || record.checks.some((c) => !c.ok) ? 1 : 0);
}

// ---- terminal
async function terminal(argv: string[]) {
  const dash = argv.indexOf("--"), opts = argv.slice(0, dash < 0 ? 0 : dash), rest = argv.slice(dash + 1);
  const opt = (k: string, d: number) => { const i = opts.indexOf(k); return i < 0 ? d : Number(opts[i + 1]) || d; };
  if (dash < 0 || !rest.length) cannotStart("usage: capture.ts terminal [--cols 80] [--rows 24] -- <cmd>");
  const out = outDir(), cols = opt("--cols", 80), rows = opt("--rows", 24), decoder = new TextDecoder(), t0 = performance.now();
  const cmd = rest.length === 1 ? rest[0] : rest.map((s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`)).join(" ");
  let events: [number, "o", string][] = [];
  const { CI: _ci, NO_COLOR: _nc, ...env } = process.env;
  const p = Bun.spawn(["sh", "-c", cmd], {
    env: { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", COLUMNS: String(cols), LINES: String(rows) },
    terminal: { cols, rows, data(_t: unknown, bytes: Uint8Array) { events.push([Number(((performance.now() - t0) / 1000).toFixed(3)), "o", decoder.decode(bytes, { stream: true })]); } },
  } as any);
  const exit = await p.exited;
  await Bun.sleep(50); // the terminal hands over its last bytes after the exit
  // A secret may be split between two events, so what still matches once joined is kept as one.
  events = events.map(([t, k, s]) => [t, k, redact(s)]);
  const joined = events.map((e) => e[2]).join("");
  if (redact(joined) !== joined) events = [[events.at(-1)![0], "o", redact(joined)]];
  writeFileSync(join(out, "terminal.cast"), `${[{ version: 2, width: cols, height: rows, command: cmd }, ...events].map((e) => JSON.stringify(e)).join("\n")}\n`);
  await Bun.write(Bun.stdout, plain(redact(joined)));
  process.exit(exit);
}
if (import.meta.main) {
  const [what, ...args] = process.argv.slice(2);
  if (what === "terminal") await terminal(args);
  else cannotStart(`unknown "${what ?? ""}": only \`terminal\` runs from the command line; \`screen\` and \`requests\` are imported`);
}
