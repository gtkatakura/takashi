// The HTML report: verdicts first, then one section per promise with its evidence inside it.
// `exhibits` picks how each promise is shown and says what is missing for it to be shown well (the gaps).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { Exchange, Requests, Step, Steps } from "./capture.ts";
import type { Claim, Manifest, Side, Status } from "./proof.ts";

export const SHOWS = ["video", "screens", "requests", "terminal", "diff", "chart"] as const;
export type Show = (typeof SHOWS)[number];
export const SHOW_WORD: Record<Show, string> = { video: "video of both sides", screens: "screens side by side", requests: "requests and answers", terminal: "terminal", diff: "difference in the output", chart: "chart of the runs" };
export const showOf = (c: Claim): Show => c.show ?? (c.as === "image" ? "screens" : c.as === "number" ? "chart" : c.as === "exit" || c.expect === "holds" ? "terminal" : "diff");

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const json = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");
const IMAGE = /\.(png|jpe?g|webp|gif)$/i, VIDEO = /\.(webm|mp4)$/i;
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".webm": "video/webm", ".mp4": "video/mp4" };
const NAME: Record<string, string> = { base: "Base", change: "Change", manual: "Seen by hand" };
const tag = (side: string) => `<span class="side ${side}">${NAME[side] ?? side}</span>`;
const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const list = (dir: string, root = dir): string[] => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(dir, e.name), root) : [relative(root, join(dir, e.name))])).sort();

// ---- markdown, the subset a task description and the notes use
const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)_([^_]+)_(?=\W|$)/g, "$1<em>$2</em>");
export function mdToHtml(md: string): string {
  const out: string[] = [];
  let open = "", code = false;
  const end = (next = "") => { if (open !== next) { if (open) out.push(open === "table" ? "</table></div>" : `</${open}>`); open = ""; } };
  for (const line of md.split("\n")) {
    if (/^\s*```/.test(line)) { end(); out.push(code ? "</pre>" : "<pre>"); code = !code; continue; }
    if (code) { out.push(esc(line)); continue; }
    const h = line.match(/^#{1,6} (.*)$/), li = line.match(/^(\s*)(?:[-*]|(\d+)[.)]) (.*)$/);
    if (h) { end(); out.push(`<p class="mdh">${inline(h[1])}</p>`); }
    else if (line.startsWith("|")) {
      if (/^\|[\s|:-]+\|$/.test(line)) continue;
      const kind = open === "table" ? "td" : "th", cells = line.trim().slice(1, -1).split(/(?<!\\)\|/).map((x) => `<${kind}>${inline(x.trim().replaceAll("\\|", "|"))}</${kind}>`);
      if (open !== "table") { end(); out.push('<div class="scroll"><table>'); open = "table"; }
      out.push(`<tr>${cells.join("")}</tr>`);
    } else if (li) {
      const kind = li[2] ? "ol" : "ul";
      if (open !== kind) { end(); out.push(`<${kind}>`); open = kind; }
      out.push(`<li${li[1] ? ' class="sub"' : ""}>${inline(li[3])}</li>`);
    } else { end(); if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
  }
  end();
  return out.join("\n");
}

// ---- differences
type Row = { a?: string; b?: string; an?: number; bn?: number; skipped?: number };
const alike = (a: string, b: string) => {
  const [x, y] = [a.trim(), b.trim()], n = Math.min(x.length, y.length);
  if (!n || !/\w/.test(x) || !/\w/.test(y)) return 0; // a lone brace is not a version of another
  let p = 0, s = 0;
  while (p < n && x[p] === y[p]) p++;
  while (s < n - p && x.at(-1 - s) === y.at(-1 - s)) s++;
  return (p + s) / Math.max(x.length, y.length);
};
// Lines that are versions of each other share a row; the rest stand alone.
function align(del: string[], add: string[], an: number, bn: number): Row[] {
  const n = del.length, m = add.length, rows: Row[] = [];
  if (n * m > 40_000) return [...del.map((a, i) => ({ a, an: an + i })), ...add.map((b, i) => ({ b, bn: bn + i }))];
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const score = (i: number, j: number) => { const s = alike(del[i], add[j]); return s >= 0.5 ? s : -1; };
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], score(i, j) + best[i + 1][j + 1]);
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && score(i, j) > 0 && best[i][j] === score(i, j) + best[i + 1][j + 1]) { rows.push({ a: del[i], b: add[j], an: an + i++, bn: bn + j++ }); continue; }
    if (i < n && (j >= m || best[i][j] === best[i + 1][j])) rows.push({ a: del[i], an: an + i++ });
    else rows.push({ b: add[j], bn: bn + j++ });
  }
  return rows;
}
export function patchRows(patch: string): Row[] {
  const rows: Row[] = [];
  let a = 1, b = 1, del: string[] = [], add: string[] = [], inHunk = false;
  const flush = () => { rows.push(...align(del, add, a, b)); a += del.length; b += add.length; del = []; add = []; };
  for (const line of patch.replace(/\n$/, "").split("\n")) {
    const h = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (h) { flush(); const na = Number(h[1]) + (h[2] === "0" ? 1 : 0); if (na > a) rows.push({ skipped: na - a }); a = na; b = Number(h[3]) + (h[4] === "0" ? 1 : 0); inHunk = true; }
    else if (!inHunk || line.startsWith("\\")) continue;
    else if (line.startsWith("-")) { if (add.length) flush(); del.push(line.slice(1)); }
    else if (line.startsWith("+")) add.push(line.slice(1));
    else { flush(); const text = line.slice(1); rows.push({ a: text, b: text, an: a++, bn: b++ }); }
  }
  flush();
  return rows;
}
const blob = (s: string) => Bun.spawnSync(["git", "hash-object", "-w", "--stdin"], { stdin: Buffer.from(s), stdout: "pipe", stderr: "pipe", env: { ...process.env, ...scratchGit() } }).stdout.toString().trim();
let scratch: string | undefined;
function scratchGit() { // an object store of its own: nothing is written to the repository under proof
  if (!scratch) { scratch = Bun.spawnSync(["mktemp", "-d"], { stdout: "pipe" }).stdout.toString().trim(); Bun.spawnSync(["git", "init", "-q", "--bare", scratch]); process.on("exit", () => Bun.spawnSync(["rm", "-rf", scratch!])); }
  return { GIT_DIR: scratch };
}
function textRows(a: string, b: string): Row[] {
  const lines = (s: string) => s.replace(/\n$/, "").split("\n");
  if (a === b) return lines(a).map((t, i) => ({ a: t, b: t, an: i + 1, bn: i + 1 }));
  const p = Bun.spawnSync(["git", "diff", "--no-color", "-U1000000", blob(`${a}\n`), blob(`${b}\n`)], { stdout: "pipe", env: { ...process.env, ...scratchGit() } });
  return patchRows(p.stdout.toString());
}
type Marks = { match?: RegExp; gone?: RegExp; same?: (a: string, b: string) => boolean };
function diffHtml(rows: Row[], marks: Marks = {}, limit = 240, more = ""): string {
  const cell = (cls: string, n: number | undefined, text: string | undefined, html: string, hit: boolean) => text === undefined ? `<div class="${cls} none"></div>` : `<div class="${cls}${hit ? " hit" : ""}"><i>${n}</i><code>${html || " "}</code></div>`;
  const body = rows.slice(0, limit).map((r) => {
    if (r.skipped) return `<div class="skip">${r.skipped} line${r.skipped > 1 ? "s" : ""} the same on both sides</div>`;
    const { a, b } = r, same = a !== undefined && b !== undefined && (a === b || !!marks.same?.(a, b));
    let [ha, hb] = [esc(a ?? ""), esc(b ?? "")];
    if (!same && a !== undefined && b !== undefined) {
      const n = Math.min(a.length, b.length);
      let p = 0, s = 0;
      while (p < n && a[p] === b[p]) p++;
      while (s < n - p && a.at(-1 - s) === b.at(-1 - s)) s++;
      const mark = (t: string) => `${esc(t.slice(0, p))}${t.length - s > p ? `<mark>${esc(t.slice(p, t.length - s))}</mark>` : ""}${esc(t.slice(t.length - s))}`;
      [ha, hb] = [mark(a), mark(b)];
    }
    return `<div class="row${same ? " same" : ""}">${cell("a", r.an, a, ha, !same && !!marks.gone?.test(a ?? ""))}${cell("b", r.bn, b, hb, !same && !!marks.match?.test(b ?? ""))}</div>`;
  });
  return `<div class="diff">${body.join("")}${rows.length > limit ? `<div class="skip">${rows.length - limit} more lines${more}</div>` : ""}</div>`;
}

// ---- terminal: enough of one to show colours, progress lines and full-screen programs. Also sent to the page, for the replay.
export function vt(cols: number, rows: number) {
  type Cell = { c: string; s: string };
  const screen: Cell[][] = [[]];
  let x = 0, y = 0, pending = "", saved = [0, 0], st: Record<string, string> = {};
  const escape = (s: string) => s.replace(/[&<>]/g, (ch) => (ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;"));
  const line = (n: number) => { while (screen.length <= n) screen.push([]); return screen[n]; };
  const top = () => Math.max(0, screen.length - rows);
  const colour = (n: number) => {
    if (n < 16) return `var(--t${n})`;
    if (n > 231) { const g = 8 + (n - 232) * 10; return `rgb(${g} ${g} ${g})`; }
    const v = (k: number) => (k ? 55 + k * 40 : 0), m = n - 16;
    return `rgb(${v(Math.floor(m / 36))} ${v(Math.floor(m / 6) % 6)} ${v(m % 6)})`;
  };
  const css = () => {
    const fg = st.inv ? (st.bg ?? "var(--tbg)") : st.fg, bg = st.inv ? (st.fg ?? "var(--tfg)") : st.bg;
    return [fg && `color:${fg}`, bg && `background:${bg}`, st.b && "font-weight:700", st.d && "opacity:.65", st.i && "font-style:italic", st.u && "text-decoration:underline"].filter(Boolean).join(";");
  };
  const sgr = (p: number[]) => {
    for (let i = 0; i < p.length; i++) {
      const n = p[i];
      if (n === 0) st = {};
      else if (n === 1) st.b = "1"; else if (n === 2) st.d = "1"; else if (n === 3) st.i = "1"; else if (n === 4) st.u = "1"; else if (n === 7) st.inv = "1";
      else if (n === 22) { delete st.b; delete st.d; } else if (n === 23) delete st.i; else if (n === 24) delete st.u; else if (n === 27) delete st.inv;
      else if (n === 39) delete st.fg; else if (n === 49) delete st.bg;
      else if (n === 38 || n === 48) {
        const k = n === 38 ? "fg" : "bg";
        if (p[i + 1] === 5) { st[k] = colour(p[i + 2] ?? 0); i += 2; } else if (p[i + 1] === 2) { st[k] = `rgb(${p[i + 2] ?? 0} ${p[i + 3] ?? 0} ${p[i + 4] ?? 0})`; i += 4; }
      } else if (n >= 30 && n < 38) st.fg = colour(n - 30); else if (n >= 40 && n < 48) st.bg = colour(n - 40);
      else if (n >= 90 && n < 98) st.fg = colour(n - 82); else if (n >= 100 && n < 108) st.bg = colour(n - 92);
    }
  };
  const csi = (args: string, op: string) => {
    const p = args.replace(/^\?/, "").split(/[;:]/).map(Number), n = p[0] || 1;
    if (op === "m") sgr(p);
    else if (op === "A") y = Math.max(0, y - n); else if (op === "B" || op === "E") { y += n; if (op === "E") x = 0; } else if (op === "C") x += n; else if (op === "D") x = Math.max(0, x - n);
    else if (op === "F") { y = Math.max(0, y - n); x = 0; } else if (op === "G") x = n - 1; else if (op === "d") y = top() + n - 1;
    else if (op === "H" || op === "f") { y = top() + n - 1; x = (p[1] || 1) - 1; }
    else if (op === "K") { const l = line(y); if (p[0] === 1) for (let i = 0; i <= x && i < l.length; i++) l[i] = { c: " ", s: "" }; else l.length = p[0] === 2 ? 0 : Math.min(l.length, x); }
    else if (op === "J") { if (p[0] >= 2) { const t = top(); for (let i = t; i < screen.length; i++) screen[i] = []; } else if (!p[0]) { line(y).length = Math.min(line(y).length, x); screen.length = y + 1; } }
    else if (op === "s") saved = [x, y]; else if (op === "u") [x, y] = saved;
    else if (op === "h" && args === "?1049") { screen.length = 0; x = y = 0; }
  };
  return {
    feed(data: string) {
      let s = pending + data;
      const cut = s.match(/\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*\x1b?|[()])?$/);
      pending = cut ? cut[0] : "";
      if (cut) s = s.slice(0, cut.index);
      for (const m of s.matchAll(/\x1b\[([0-?]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b.|[\x00-\x1f\x7f]|[^\x00-\x1f\x7f]/gsu)) {
        const c = m[0];
        if (m[2]) csi(m[1], m[2]);
        else if (c === "\n") { y++; x = 0; line(y); } else if (c === "\r") x = 0; else if (c === "\b") x = Math.max(0, x - 1); else if (c === "\t") x = (Math.floor(x / 8) + 1) * 8;
        else if (c.length === 1 ? c >= " " && c !== "\x7f" : c[0] !== "\x1b") {
          if (x >= cols) { x = 0; y++; }
          const l = line(y);
          while (l.length < x) l.push({ c: " ", s: "" });
          l[x++] = { c, s: css() };
        }
      }
    },
    html(hit?: RegExp) {
      const lines = screen.map((l) => {
        let end = l.length, out = "", i = 0;
        while (end && l[end - 1].c === " " && !l[end - 1].s) end--;
        while (i < end) { let j = i, t = ""; while (j < end && l[j].s === l[i].s) t += l[j++].c; out += l[i].s ? `<span style="${l[i].s}">${escape(t)}</span>` : escape(t); i = j; }
        return hit && hit.test(l.map((k) => k.c).join("")) ? `<span class="hit">${out}</span>` : out;
      });
      while (lines.length && !lines.at(-1)) lines.pop();
      return lines.join("\n");
    },
  };
}

// ---- exhibits
export type Asset = (path: string) => string;
type Part = { html: string; gaps: string[] };
type Ctx = { run: string; c: Claim; asset: Asset; sides: Side[] };
const dirOf = (x: Ctx, side: string) => join(x.run, "evidence", x.c.id, side);
const src = (x: Ctx, side: string, file: string) => x.asset(`evidence/${x.c.id}/${side}/${file}`);
const readJson = <T>(file: string): T | null => { try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return null; } };
const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const regex = (s: string | undefined) => (s ? new RegExp(s) : undefined);
const mark = (ok: boolean | undefined) => ok === undefined ? '<span class="mk na">not reached</span>' : `<span class="mk ${ok ? "ok" : "bad"}">${ok ? "ok" : "fails"}</span>`;

function video(x: Ctx): Part {
  const gaps: string[] = [];
  const runs = x.sides.map((side) => {
    const rec = readJson<Steps>(join(dirOf(x, side), "steps.json"));
    const file = rec?.video ?? list(dirOf(x, side)).find((f) => VIDEO.test(f));
    const there = !!file && existsSync(join(dirOf(x, side), file)) && statSync(join(dirOf(x, side), file)).size > 1000;
    if (!there) gaps.push(`no video on the ${side} side: record it with \`screen\` of capture.ts`);
    else if (!rec) gaps.push(`the ${side} video has no steps, so the reader cannot jump to one: record it with \`screen\` of capture.ts`);
    return { side, rec, file: there ? file : undefined };
  }).filter((r) => r.file);
  if (!runs.length) return { html: "", gaps };
  const longest = runs.map((r) => r.rec?.steps ?? []).reduce((a, b) => (b.length > a.length || (b.length === a.length && b.every((s) => s.ok)) ? b : a), [] as Step[]);
  const figures = runs.map(({ side, rec, file }) => {
    const bad = rec?.steps.find((s) => !s.ok), last = rec?.steps.at(-1)?.shot;
    const says = !rec ? "" : bad ? `stops at step ${rec.steps.indexOf(bad) + 1}: ${bad.error}` : `all ${rec.steps.length} steps pass`;
    return `<figure data-side="${side}"><figcaption>${tag(side)} <span class="${bad ? "t-bad" : ""}">${esc(says)}</span></figcaption><video controls muted playsinline preload="metadata" ${rec ? `width="${rec.width}" height="${rec.height}"` : ""} data-marks="${esc(json(rec?.steps.map((s, i) => [s.at, rec.steps[i + 1]?.at ?? rec.duration]) ?? []))}" ${last && existsSync(join(dirOf(x, side), last)) ? `poster="${esc(src(x, side, last))}"` : ""} src="${esc(src(x, side, file!))}"></video></figure>`;
  });
  const of = (side: string) => runs.find((r) => r.side === side)?.rec?.steps;
  const steps = longest.map((s, i) => `<li><button type="button" data-step="${i}"><b>${i + 1}</b><span>${esc(s.name)}</span>${runs.map((r) => `<span class="m">${runs.length > 1 ? `${NAME[r.side]} ` : ""}${mark(of(r.side)?.[i]?.ok)}</span>`).join("")}<time>${secs(s.at)}</time></button></li>`);
  const two = runs.length > 1;
  return {
    gaps,
    html: `<div class="player" data-view="both"><div class="bar" hidden><button type="button" class="play" data-play>Play${two ? " both" : ""}</button><span class="seg" role="group" aria-label="Speed"><button type="button" data-rate="0.5" aria-pressed="false">0.5×</button><button type="button" data-rate="1" aria-pressed="true">1×</button><button type="button" data-rate="2" aria-pressed="false">2×</button></span>${two ? views(["both", "base", "change"]) : ""}<button type="button" data-full>Full screen</button></div>
<div class="sides stage">${figures.join("")}</div>${steps.length ? `<ol class="steps">${steps.join("")}</ol>` : ""}</div>${problems(runs.map((r) => [r.side, r.rec?.problems ?? []]))}`,
  };
}
const VIEW: Record<string, string> = { both: "Side by side", slide: "Slider", diff: "Difference", base: "Base", change: "Change" };
const views = (names: string[]) => `<span class="seg" role="group" aria-label="View">${names.map((v, i) => `<button type="button" data-set-view="${v}" aria-pressed="${i === 0}">${VIEW[v]}</button>`).join("")}</span>`;
function problems(sides: [string, string[]][]): string {
  if (!sides.some(([, p]) => p.length)) return '<p class="quiet">No console error and no failed request on either side.</p>'.replace(" on either side", sides.length > 1 ? " on either side" : "");
  return `<details class="more"><summary>Console errors and failed requests: ${sides.map(([s, p]) => `${NAME[s].toLowerCase()} ${p.length}`).join(", ")}</summary><div class="sides">${sides.map(([s, p]) => `<div>${tag(s)}<ul class="plain">${p.map((l) => `<li><code>${esc(l)}</code></li>`).join("") || "<li>none</li>"}</ul></div>`).join("")}</div></details>`;
}

const pngWidth = (file: string) => { if (extname(file).toLowerCase() !== ".png") return null; const b = readFileSync(file); return b.length > 24 ? b.readUInt32BE(16) : null; };
function blank(file: string): boolean {
  if (!Bun.which("magick")) return false;
  const p = Bun.spawnSync(["magick", file, "-colorspace", "Gray", "-format", "%[fx:standard_deviation]", "info:"], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 && Number(p.stdout.toString()) < 0.002;
}
function screens(x: Ctx, only?: string[]): Part {
  const gaps: string[] = [], have = Object.fromEntries(x.sides.map((s) => [s, list(dirOf(x, s)).filter((f) => IMAGE.test(f))]));
  const names = [...new Set(x.sides.flatMap((s) => have[s]))].filter((f) => !only || only.includes(f));
  if (!names.length) return { html: "", gaps: ["no image: write one per side into `$PROOF_OUT`, under the same name"] };
  const html = names.map((f) => {
    const on = x.sides.filter((s) => have[s].includes(f)), diff = x.c.verdict?.diff?.endsWith(".png") && f === x.c.verdict.normalization.file ? `evidence/${x.c.id}/${x.c.verdict.diff}` : null;
    if (only) {
      if (on.length < x.sides.length) gaps.push(`${f} is only on the ${on.join(", ")} side`);
      const widths = on.map((s) => pngWidth(join(dirOf(x, s), f))); // the height may follow the content
      if (widths.length === 2 && widths[0] !== widths[1]) gaps.push(`${f} is ${widths.join(" and ")} pixels wide: take both with the same window`);
      for (const s of on) if (blank(join(dirOf(x, s), f))) gaps.push(`${f} is blank on the ${s} side`);
    }
    const fig = (side: string, url: string, label: string) => `<figure data-side="${side}"><figcaption>${label}</figcaption><a href="${esc(url)}" data-zoom="${side === "diff" ? "Difference" : NAME[side]}"><img loading="lazy" src="${esc(url)}" alt="${esc(`${NAME[side] ?? "Difference"}: ${f}`)}"></a></figure>`;
    const modes = [...(on.length > 1 ? ["both", "slide"] : []), ...(diff && existsSync(join(x.run, diff)) ? ["diff"] : [])];
    return `<div class="compare" data-view="both"><div class="bar"><span class="file">${esc(f)}</span>${modes.length > 1 ? `<span class="js" hidden>${views(modes)}</span>` : ""}</div><div class="sides stage">${on.map((s) => fig(s, src(x, s, f), tag(s))).join("")}${modes.includes("diff") ? fig("diff", x.asset(diff!), '<span class="side">Difference</span> what moved is in red') : ""}</div>${on.length > 1 ? '<input class="slide" type="range" min="0" max="100" value="50" aria-label="Slide between base and change">' : ""}</div>`;
  });
  return { html: html.join(""), gaps };
}

const STATUS = (s: number) => (s >= 500 ? "bad" : s >= 400 ? "warn" : s >= 300 ? "info" : "ok");
const pretty = (b: unknown) => (b === undefined ? "" : typeof b === "string" ? b : JSON.stringify(b, null, 2));
const curl = (e: Exchange) => [`curl -i -X ${e.method} "$URL${e.path}"`, ...Object.entries(e.request.headers).map(([k, v]) => `-H '${k}: ${v}'`), ...(e.request.body === undefined ? [] : [`-d '${(typeof e.request.body === "string" ? e.request.body : JSON.stringify(e.request.body)).replaceAll("'", `'\\''`)}'`])].join(" \\\n  ");
function requests(x: Ctx, marks: Marks): Part {
  const recs = x.sides.map((s) => ({ s, r: readJson<Requests>(join(dirOf(x, s), "requests.json")) }));
  const gaps = recs.filter((k) => !k.r?.exchanges.length).map((k) => `no request recorded on the ${k.s} side: send it with \`requests\` of capture.ts`);
  const got = recs.filter((k) => k.r?.exchanges.length) as { s: Side; r: Requests }[];
  if (!got.length) return { html: "", gaps };
  const names = [...new Set(got.flatMap((k) => k.r.exchanges.map((e) => e.name)))];
  const blocks = names.map((name, i) => {
    const on = got.map((k) => ({ s: k.s, e: k.r.exchanges.find((e) => e.name === name) })), first = on.find((o) => o.e)!.e!;
    // A header is worth the space when it differs, or says more than "this is JSON".
    const lines = (e: Exchange) => [...Object.entries(e.response.headers).filter(([k, v]) => k !== "content-type" || !/json/.test(v)).map(([k, v]) => `${k}: ${v}`), pretty(e.response.body) || "(empty body)"].join("\n");
    const both = on.length === 2 && on.every((o) => o.e);
    const heads = on.map((o) => `<div>${tag(o.s)} ${o.e ? `<b class="status ${STATUS(o.e.status)}">${o.e.status}</b> <span class="quiet">${o.e.ms} ms</span>` : '<span class="quiet">not sent: the scenario stopped before it</span>'}</div>`).join("");
    const only = on.find((o) => o.e)!;
    const body = both ? diffHtml(textRows(lines(on[0].e!), lines(on[1].e!)), marks) : `<pre>${esc(lines(only.e!))}</pre>`;
    return `<article class="xchg"><h3>${names.length > 1 ? `${i + 1}. ` : ""}${esc(name)}</h3><div class="req"><b>${esc(first.method)}</b> <code>${esc(first.path)}</code><button type="button" class="js" hidden data-copy="${esc(curl(first))}">Copy as curl</button></div>${first.request.body === undefined ? "" : `<pre class="sent">${esc(pretty(first.request.body))}</pre>`}<div class="heads${on.length > 1 ? "" : " one"}">${heads}</div>${body}</article>`;
  });
  const checks = [...new Set(got.flatMap((k) => k.r.checks.map((c) => c.name)))];
  const table = checks.length ? `<ol class="steps">${checks.map((n, i) => `<li><div><b>${i + 1}</b><span>${esc(n)}</span>${got.map((k) => `<span class="m">${got.length > 1 ? `${NAME[k.s]} ` : ""}${mark(k.r.checks.find((c) => c.name === n)?.ok)}</span>`).join("")}</div></li>`).join("")}</ol>` : "";
  return { html: `${blocks.join("")}${table}${got.filter((k) => k.r.error).map((k) => `<p class="warnline">${tag(k.s)} the scenario stopped: ${esc(k.r.error!)}</p>`).join("")}`, gaps };
}

function terminal(x: Ctx): Part {
  const gaps: string[] = [];
  const html = x.sides.map((side) => {
    const dir = dirOf(x, side), result = x.c.evidence?.sides[side], cast = read(join(dir, "terminal.cast")), hit = regex(side === "base" ? x.c.gone : x.c.match);
    const [head, ...events] = cast.trim() ? cast.trim().split("\n").map((l) => JSON.parse(l)) : [{ width: Infinity, height: 1000 }];
    const out = read(join(dir, "stdout.txt")), err = read(join(dir, "stderr.txt")), term = vt(head.width, head.height);
    if (cast) for (const e of events) term.feed(e[2]);
    else term.feed([out.trimEnd(), err.trimEnd()].filter(Boolean).join("\n"));
    const all = term.html(hit).split("\n"), body = all.length > 400 ? [`… ${all.length - 400} earlier lines, in the evidence folder`, ...all.slice(-400)] : all;
    if (!body.join("").trim()) gaps.push(`the command printed nothing on the ${side} side: print what it did, step by step`);
    const printed = out.split("\n").filter((l) => l.trim()), logs = printed.filter((l) => /^\{"(level|time|ts|timestamp|severity)":/.test(l)).length;
    if (logs > 3 && logs * 2 > printed.length) gaps.push(`${logs} of the ${printed.length} lines on the ${side} side are server logs, and the result is lost among them: send the logs to a file`);
    const code = result ? `<span class="mk ${result.exit === 0 ? "ok" : "bad"}">exit ${result.exit}</span>` : "";
    return `<figure class="term" data-side="${side}"><figcaption>${tag(side)} ${code}${cast && events.length > 1 ? `<button type="button" class="js" hidden data-replay>Replay</button><script type="application/json">${json({ w: head.width, h: head.height, e: events.map((e: [number, string, string]) => [e[0], e[2]]) })}</script>` : ""}</figcaption><pre tabindex="0"><span class="cmd">$ ${esc(head.command ?? x.c.evidence?.cmd ?? "")}</span>\n<span class="out">${body.join("\n") || "(no output)"}</span></pre></figure>`;
  });
  return { html: `<div class="sides">${html.join("")}</div>`, gaps };
}

function diff(x: Ctx, marks: Marks): Part {
  const v = x.c.verdict, file = v?.diff?.endsWith(".patch") ? join(x.run, "evidence", x.c.id, v.diff) : null;
  if (file && existsSync(file)) return { html: `<div class="heads">${x.sides.map((s) => `<div>${tag(s)}</div>`).join("")}</div>${diffHtml(patchRows(readFileSync(file, "utf8")), marks, 240, `, in <code>evidence/${esc(x.c.id)}/${esc(v!.diff!)}</code>`)}`, gaps: [] };
  const same = read(join(x.run, "evidence", x.c.id, "compared", "change.txt"));
  if (!same.trim()) return { html: "", gaps: [x.c.evidence ? "both sides printed nothing: print what was compared even when it is empty, such as `0 of 120 tests fail`" : "the pair was not run"] };
  const lines = same.trimEnd().split("\n");
  return { html: `<p class="same-note">Identical on both sides: ${lines.length} line${lines.length > 1 ? "s" : ""} compared.</p><details class="more"${lines.length <= 12 ? " open" : ""}><summary>What was compared</summary><pre>${esc(lines.slice(0, 400).join("\n"))}${lines.length > 400 ? `\n… ${lines.length - 400} more lines` : ""}</pre></details>`, gaps: [] };
}

function chart(x: Ctx): Part {
  const st = x.c.verdict?.stats, ev = x.c.evidence;
  if (!st || !ev) return { html: "", gaps: ["the pair was not run"] };
  const time = x.c.verdict!.normalization.metric === "time", unit = time ? " ms" : "";
  const runs = Object.fromEntries(x.sides.map((s) => [s, ev.sides[s]!.runs.map((r) => (time ? r.ms : (r.value ?? 0)))]));
  const max = Math.max(...x.sides.flatMap((s) => [...runs[s], st[s].mean])) || 1, n = st.base.n, d = x.c.verdict!.deltaPct ?? 0;
  const f = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 10 ? 1 : 2 }));
  const rows = x.sides.map((s) => `<div class="bar-row"><span>${tag(s)}</span><div class="track"><div class="bar-fill ${s}" style="width:${(100 * st[s].mean) / max}%"></div><div class="dots">${runs[s].map((v, i) => `<i class="${s}" style="left:${(100 * v) / max}%" title="run ${i + 1}: ${f(v)}${unit}"></i>`).join("")}</div></div><span class="val"><b>${f(st[s].mean)}${unit}</b> ± ${f(st[s].sd)}</span></div>`);
  return {
    gaps: n < 3 ? [`only ${n} run${n > 1 ? "s" : ""} per side: pass --runs 5 or more, or the reader cannot tell the change from noise`] : [],
    html: `<p class="delta">${Number.isFinite(d) ? `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(1)}%` : "from zero"} <span>${time ? "wall time" : "value printed by the command"}, mean of ${n} run${n > 1 ? "s" : ""}; each dot is one run</span></p><div class="chart">${rows.join("")}</div><details class="more"><summary>Every run</summary><div class="scroll"><table><tr><th>Run</th>${x.sides.map((s) => `<th>${NAME[s]}${unit && " (ms)"}</th>`).join("")}</tr>${runs.base.map((_: number, i: number) => `<tr><td>${i + 1}</td>${x.sides.map((s) => `<td>${f(runs[s][i])}</td>`).join("")}</tr>`).join("")}</table></div></details>`,
  };
}

const TITLE: Record<Show, string> = { video: "Video", screens: "Screens", requests: "Requests and answers", terminal: "What the command printed", diff: "Raw output, compared", chart: "Runs" };
export function exhibits(run: string, c: Claim, asset: Asset = (p) => p): { main: string; more: string; gaps: string[] } {
  const x: Ctx = { run, c, asset, sides: c.expect === "holds" ? ["change"] : ["base", "change"] }, show = showOf(c), n = c.verdict?.normalization;
  const marks: Marks = {
    match: regex(c.match), gone: regex(c.gone),
    same: (a, b) => { // what the comparison was told to ignore is not shown as a change
      const key = a.match(/^\s*"([^"]+)":/)?.[1];
      if (key && n?.ignoreKeys.includes(key) && b.includes(`"${key}":`)) return true;
      const norm = (s: string) => (n?.ignore ?? []).reduce((t, re) => t.replace(new RegExp(re, "gm"), "‹…›"), s);
      return norm(a) === norm(b);
    },
  };
  const files = x.sides.flatMap((s) => list(dirOf(x, s))), named = n?.file && IMAGE.test(n.file) ? [n.file] : [...new Set(files.filter((f) => IMAGE.test(f)))];
  const make: Record<Show, () => Part> = { video: () => video(x), screens: () => screens(x, named), requests: () => requests(x, marks), terminal: () => terminal(x), diff: () => diff(x, marks), chart: () => chart(x) };
  if (!c.evidence) return { main: "", more: "", gaps: [] };
  const main = make[show]();
  const rest: [Show, () => Part][] = [];
  if (show !== "video" && files.some((f) => VIDEO.test(f))) rest.push(["video", make.video]);
  const others = [...new Set(files.filter((f) => IMAGE.test(f) && !(show === "screens" && named.includes(f))))];
  if (others.length) rest.push(["screens", () => ({ ...screens(x, others), gaps: [] })]);
  if (show !== "requests" && files.includes("requests.json")) rest.push(["requests", make.requests]);
  if (show !== "diff" && c.verdict?.diff?.endsWith(".patch")) rest.push(["diff", make.diff]);
  if (show !== "terminal") rest.push(["terminal", make.terminal]);
  const more = rest.map(([k, f]) => { const p = f(); return p.html ? `<details class="more"><summary>${k === "screens" && show === "video" ? "Every step as an image" : TITLE[k]}</summary>${p.html}</details>` : ""; }).join("");
  return { main: main.html, more, gaps: c.status === "blocked" ? [] : main.gaps };
}

// ---- the page
export type Page = { m: Manifest; run: string; word: Record<Status, string>; details: (c: Claim) => string[]; header: string; extra: string[]; limits: string[]; repeat: string; standalone?: boolean };
const TONE: Record<Status, string> = { proven: "ok", contradicted: "bad", "not-proven": "warn", observed: "info", blocked: "warn", planned: "na" };
const SHORT: Record<Status, string> = { proven: "Proven", contradicted: "Contradicted", "not-proven": "Not proven", observed: "Observed", blocked: "Blocked", planned: "Not run" };
export function reportHtml(p: Page): string {
  const { m, run } = p;
  const asset: Asset = (path) => {
    if (p.standalone) return `data:${MIME[extname(path).toLowerCase()] ?? "application/octet-stream"};base64,${readFileSync(join(run, path)).toString("base64")}`;
    return path.split("/").map(encodeURIComponent).join("/");
  };
  const count = (s: Status) => m.claims.filter((c) => c.status === s).length, total = m.claims.length, proven = count("proven");
  const others = (["contradicted", "not-proven", "observed", "blocked", "planned"] as Status[]).filter(count).map((s) => `<span class="t-${TONE[s]}">${count(s)} ${SHORT[s].toLowerCase()}</span>`);
  const look = (c: Claim) => c.assert ?? (c.expect === "same" ? "no difference between the two sides" : c.match ? `${c.match} in the output` : `the command passes on the change${c.exitChange ? ` with exit ${c.exitChange}` : ""}`);
  const promise = (c: Claim) => {
    const e = exhibits(run, c, asset), by = (c.manual ?? []).map((h) => `<div class="hand"><p>${tag("manual")} ${esc(h.note)}</p>${h.files.filter((f) => IMAGE.test(f) || VIDEO.test(f)).map((f) => { const u = esc(asset(`evidence/${c.id}/manual/${f}`)); return VIDEO.test(f) ? `<video controls muted playsinline preload="metadata" src="${u}"></video>` : `<a href="${u}" data-zoom="${esc(f)}"><img loading="lazy" src="${u}" alt="${esc(f)}"></a>`; }).join("")}</div>`).join("");
    const reason = c.status === "blocked" ? c.blocked : c.status !== "proven" ? c.verdict?.reason : c.as === "image" ? c.verdict?.pixels : undefined;
    return `<section class="promise ${TONE[c.status]}" id="${esc(c.id)}"><header><span class="pill ${TONE[c.status]}">${SHORT[c.status]}</span><h2>${inline(c.text)}</h2><p class="look"><b>Look for</b> ${inline(look(c))}</p>${reason ? `<p class="reason">${esc(reason)}</p>` : ""}</header>
${e.gaps.length ? `<p class="warnline">This evidence is weaker than planned: ${e.gaps.map(inline).join("; ")}.</p>` : ""}${e.main}${by}${e.more}<details class="more"><summary>How this was checked</summary>${mdToHtml(p.details(c).join("\n"))}</details></section>`;
  };
  const long = m.task.description.length > 700;
  const bullets = (xs: string[]) => mdToHtml(xs.map((x) => (x.startsWith("- ") ? x : `- ${x}`)).join("\n"));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Proof: ${esc(m.task.title)}</title><style>${CSS}</style></head>
<body><header class="hero"><div class="wrap"><p class="eyebrow">Proof</p><h1>${inline(m.task.title)}</h1>
<p class="verdict">${proven === total && total ? `<span class="t-ok">${total === 1 ? "The promise is proven" : `All ${total} promises proven`}</span>` : `${proven} of ${total} promises proven${others.length ? `, ${others.join(", ")}` : ""}`}</p>
<ol class="index">${m.claims.map((c) => `<li><a href="#${esc(c.id)}"><span class="pill ${TONE[c.status]}">${SHORT[c.status]}</span><span>${inline(c.text)}</span><small>${c.evidence ? SHOW_WORD[showOf(c)] : c.manual ? "seen by hand" : ""}</small></a></li>`).join("")}</ol>
<div class="meta">${mdToHtml(p.header)}</div></div></header>
<main class="wrap"><details class="task"${long ? "" : " open"}><summary>The task as it was asked</summary>${mdToHtml(m.task.description) || "<p>No description.</p>"}</details>
${m.claims.map(promise).join("\n")}
<section class="tail"><h2>The diff does more than the task says</h2>${p.extra.length ? bullets(p.extra) : "<p>Nothing recorded.</p>"}</section>
<section class="tail"><h2>Not proven, and limits</h2>${p.limits.length ? bullets(p.limits) : "<p>Every promise is proven, and no limit was recorded.</p>"}</section>
<section class="tail"><h2>Repeat it yourself</h2>${mdToHtml(p.repeat)}</section>
${m.amendments.length ? `<section class="tail"><h2>Changes to the plan after it was approved</h2>${bullets(m.amendments.map((a) => `${a.at} \`${a.claim}\`: ${a.reason}`))}</section>` : ""}</main>
<dialog class="zoom" aria-label="Enlarged image"><div class="bar"><span class="seg" role="group"></span><span class="quiet">← → switches sides in place</span><button type="button" data-close>Close</button></div><div class="pane"><img alt=""></div></dialog>
<script>(${client})(${vt})</script></body></html>
`;
}

// Runs in the page. Without it every video keeps its own controls and every image its link.
function client(vtOf: typeof vt) {
  const D = (globalThis as any).document;
  const each = (root: any, sel: string, fn: (el: any) => void) => root.querySelectorAll(sel).forEach(fn);
  const press = (group: any, on: any) => each(group, "button", (b) => b.setAttribute("aria-pressed", String(b === on)));
  each(D, ".js[hidden],.player>.bar[hidden]", (el) => { el.hidden = false; });
  each(D, "[data-set-view]", (b) => { b.onclick = () => { b.closest("[data-view]").dataset.view = b.dataset.setView; press(b.parentNode, b); }; });
  each(D, "[data-copy]", (b) => { const label = b.textContent; b.onclick = () => { (globalThis as any).navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = "Copied"; }, () => { b.textContent = "Copy failed"; }); setTimeout(() => { b.textContent = label; }, 1500); }; });
  each(D, ".compare", (el) => { const r = el.querySelector(".slide"); if (r) r.oninput = () => el.style.setProperty("--x", `${r.value}%`); });

  // Both videos walk the same steps: the side that finishes a step first waits for the other.
  each(D, ".player", (el) => {
    const vids: any[] = [...el.querySelectorAll("video")], marks: number[][][] = vids.map((v) => JSON.parse(v.dataset.marks)), buttons: any[] = [...el.querySelectorAll("[data-step]")], play = el.querySelector("[data-play]"), idle = play.textContent;
    const last = Math.max(...marks.map((m) => m.length), 1) - 1;
    let step = 0, playing = false, started = false;
    vids.forEach((v) => { v.controls = false; v.onclick = () => play.click(); });
    const show = () => { buttons.forEach((b, i) => { if (started && i === step) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); }); play.textContent = playing ? "Pause" : idle; };
    const bounds = (k: number) => (marks[k].length ? marks[k][step] : [0, Infinity]);
    const seek = (n: number) => { step = n; started = true; vids.forEach((v, k) => { const b = bounds(k); v.currentTime = b ? b[0] + 0.02 : marks[k].at(-1)![1] - 0.05; }); };
    const tick = () => {
      if (!playing) return;
      const done = vids.map((v, k) => { const b = bounds(k), d = !b || v.ended || v.currentTime >= b[1] - 0.04; if (d && !v.paused) v.pause(); return d; });
      if (done.every(Boolean)) {
        if (step >= last) { playing = false; show(); return; }
        step++; show();
        vids.forEach((v, k) => { if (bounds(k)) v.play(); });
      }
      requestAnimationFrame(tick);
    };
    const requestAnimationFrame = (globalThis as any).requestAnimationFrame;
    const start = () => { playing = true; vids.forEach((v, k) => { if (bounds(k)) v.play(); }); show(); requestAnimationFrame(tick); };
    play.onclick = () => { if (playing) { playing = false; vids.forEach((v) => v.pause()); show(); return; } if (!started || step >= last) seek(0); start(); };
    buttons.forEach((b, i) => { b.onclick = () => { seek(i); if (!playing) start(); else { vids.forEach((v, k) => { if (bounds(k)) v.play(); }); show(); } }; });
    each(el, "[data-rate]", (b) => { b.onclick = () => { vids.forEach((v) => { v.playbackRate = Number(b.dataset.rate); }); press(b.parentNode, b); }; });
    el.querySelector("[data-full]").onclick = () => el.querySelector(".stage").requestFullscreen();
  });

  each(D, "[data-replay]", (b) => {
    const data = JSON.parse(b.nextElementSibling.textContent), out = b.closest("figure").querySelector(".out"), pre = out.parentNode, final = out.innerHTML;
    let timer: any;
    const stop = () => { clearTimeout(timer); timer = undefined; out.innerHTML = final; pre.style.minHeight = ""; b.textContent = "Replay"; };
    b.onclick = () => {
      if (timer) return stop();
      const term = vtOf(data.w, data.h);
      let i = 0;
      b.textContent = "Stop"; pre.style.minHeight = `${pre.offsetHeight}px`;
      const next = () => {
        term.feed(data.e[i][1]); out.innerHTML = term.html(); pre.scrollTop = pre.scrollHeight;
        if (++i >= data.e.length) { timer = setTimeout(stop, 600); return; }
        timer = setTimeout(next, Math.min(1200, (data.e[i][0] - data.e[i - 1][0]) * 1000)); // a long wait is cut short
      };
      out.textContent = ""; timer = setTimeout(next, 300);
    };
  });
  each(D, ".term pre", (pre) => { const hit = pre.querySelector(".hit"); pre.scrollTop = hit ? hit.offsetTop - pre.clientHeight / 2 : pre.scrollHeight; }); // the promised line, or the outcome

  // Enlarged, the sides replace each other in place: what moved is what blinks.
  const box = D.querySelector("dialog.zoom"), img = box.querySelector("img"), seg = box.querySelector(".seg");
  let set: any[] = [], at = 0;
  const put = (i: number) => { at = (i + set.length) % set.length; img.src = set[at].href; img.alt = set[at].dataset.zoom; press(seg, seg.children[at]); };
  each(D, "[data-zoom]", (a) => {
    a.onclick = (e: any) => {
      e.preventDefault();
      set = [...(a.closest(".compare") ?? a.parentNode).querySelectorAll("[data-zoom]")];
      seg.replaceChildren(...set.map((s, i) => { const b = D.createElement("button"); b.type = "button"; b.textContent = s.dataset.zoom; b.onclick = () => put(i); return b; }));
      put(set.indexOf(a)); box.showModal();
    };
  });
  box.onkeydown = (e: any) => { if (e.key === "ArrowRight") put(at + 1); else if (e.key === "ArrowLeft") put(at - 1); };
  box.onclick = (e: any) => { if (e.target === box || e.target.closest("[data-close]")) box.close(); };
}

const CSS = `:root{color-scheme:light dark;--bg:light-dark(#f6f7f5,#111412);--surface:light-dark(#fff,#171b18);--soft:light-dark(#eef1ee,#1e2420);--ink:light-dark(#171a18,#e7ebe8);--ink-2:light-dark(#4a524d,#a3aca6);--rule:light-dark(#d9ddd8,#2c322e);--accent:light-dark(#17634c,#6cc9a3);--accent-bg:light-dark(#dcebe4,#1f3a2f);
--ok:light-dark(#22703f,#63c084);--ok-bg:light-dark(#dff0e4,#183324);--warn:light-dark(#8a5a00,#e2b45c);--warn-bg:light-dark(#f6ecd6,#33281a);--bad:light-dark(#a3302f,#ec8c8a);--bad-bg:light-dark(#f6e1e0,#3a2020);--info:light-dark(#1d4ed8,#8fb0ff);--info-bg:light-dark(#e0e8fb,#1c2640);--na:light-dark(#5d6560,#a3aca6);--na-bg:light-dark(#e6e9e5,#242925);
--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--tbg:#12161a;--tfg:#dfe5e8;--t0:#5b6670;--t1:#ff8f87;--t2:#7fd99a;--t3:#eac46a;--t4:#8ab4ff;--t5:#d7a6f5;--t6:#75d5dc;--t7:#dfe5e8;--t8:#8a96a0;--t9:#ffaba5;--t10:#a0ebb6;--t11:#f6d98f;--t12:#afccff;--t13:#e7c5fb;--t14:#a0e9ee;--t15:#fff}
*,*::before,*::after{box-sizing:border-box;min-width:0}html{scroll-padding-top:16px;-webkit-text-size-adjust:100%}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:clip}
.wrap{max-width:1240px;margin:0 auto;padding:0 20px}h1{font-size:clamp(1.6rem,3.4vw,2.4rem);line-height:1.15;letter-spacing:-.015em;margin:0;max-width:26em;text-wrap:balance}h2{font-size:1.35rem;line-height:1.25;margin:0;text-wrap:balance}h3{font-size:1rem;margin:0}p,li{max-width:46rem}a{color:var(--accent)}
code{font:.88em var(--mono);background:var(--soft);padding:.1em .35em;border-radius:4px;overflow-wrap:anywhere}pre{margin:0;background:var(--soft);border:1px solid var(--rule);border-radius:8px;padding:12px 14px;overflow:auto;font:.82rem/1.55 var(--mono)}pre code{background:none;padding:0}
button{font:inherit;color:inherit}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hero{background:var(--surface);border-bottom:1px solid var(--rule);padding:44px 0 24px}.eyebrow{font:600 .8rem/1 var(--mono);color:var(--ink-2);margin:0 0 12px}.verdict{font-size:1.25rem;font-weight:600;margin:14px 0 20px}
.t-ok{color:var(--ok)}.t-bad{color:var(--bad)}.t-warn{color:var(--warn)}.t-info{color:var(--info)}.t-na{color:var(--na)}
.index{list-style:none;margin:0;padding:0;border-top:1px solid var(--rule)}.index li{max-width:none;border-bottom:1px solid var(--rule)}.index a{display:grid;grid-template-columns:7.6rem 1fr auto;gap:12px;align-items:baseline;padding:10px 4px;color:inherit;text-decoration:none}.index a:hover{background:var(--soft)}.index small{color:var(--ink-2);font-size:.82rem}
.meta{color:var(--ink-2);font-size:.82rem;margin-top:16px}.meta p{max-width:none;margin:0}
.pill{display:inline-block;font:600 .78rem/1 system-ui,sans-serif;padding:5px 10px;border-radius:999px;justify-self:start;background:var(--na-bg);color:var(--na)}.pill.ok,.mk.ok,.status.ok{background:var(--ok-bg);color:var(--ok)}.pill.bad,.mk.bad,.status.bad{background:var(--bad-bg);color:var(--bad)}.pill.warn,.status.warn{background:var(--warn-bg);color:var(--warn)}.pill.info,.status.info{background:var(--info-bg);color:var(--info)}
.task{margin:28px 0 0}.task>summary,.more>summary{cursor:pointer;color:var(--ink-2);font-size:.92rem;padding:6px 0;width:fit-content}.task>summary:hover,.more>summary:hover{color:var(--ink)}.mdh{font-weight:650;margin:1.1em 0 .3em}li.sub{margin-left:20px}
.promise{margin:52px 0 0;padding-top:28px;border-top:1px solid var(--rule)}.promise>header{margin-bottom:18px}.promise>header h2{margin:12px 0 6px;max-width:34em}.look{margin:0;color:var(--ink-2)}.look b{color:var(--ink);font-weight:600;margin-right:4px}.reason{margin:4px 0 0;font-size:.92rem;color:var(--ink-2)}.more{margin-top:2px}:not(.more)+.more{margin-top:12px}.more>:not(summary){margin-top:8px;margin-bottom:12px}
.warnline{background:var(--warn-bg);color:var(--ink);padding:10px 14px;border-radius:8px;max-width:none}.quiet{color:var(--ink-2);font-size:.86rem;margin:10px 0 0}.same-note{margin:0;font-weight:600}
.side{display:inline-block;font:600 .78rem/1 system-ui,sans-serif;padding:4px 8px;border-radius:5px;background:var(--na-bg);color:var(--ink)}.side.change{background:var(--accent-bg);color:var(--accent)}
.sides{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))}figure{margin:0}figcaption{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:.86rem;color:var(--ink-2);margin-bottom:8px;min-height:26px}
img,video{display:block;width:100%;height:auto;border:1px solid var(--rule);border-radius:8px;background:var(--soft)}.stage a{cursor:zoom-in;display:block}.compare img{max-height:80vh;object-fit:contain;object-position:top}
.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.bar>button,.term button,.req button{cursor:pointer;background:var(--surface);border:1px solid var(--rule);border-radius:7px;padding:6px 12px;font-size:.86rem}.bar>button:hover{border-color:var(--ink-2)}.bar>.play{background:var(--accent);border-color:var(--accent);color:var(--bg);font-weight:600;min-width:7em}.bar .file{font:.82rem var(--mono);color:var(--ink-2);margin-right:auto}
.seg{display:inline-flex;border:1px solid var(--rule);border-radius:7px;overflow:hidden;background:var(--surface)}.seg button{all:unset;cursor:pointer;padding:6px 11px;font-size:.86rem;line-height:1.6}.seg button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.seg button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.compare+.compare{margin-top:28px}.compare [data-side=diff],.compare .slide{display:none}.compare[data-view=diff] [data-side]{display:none}.compare[data-view=diff] [data-side=diff]{display:block}
.compare[data-view=slide] .stage{grid-template-columns:1fr}.compare[data-view=slide] figure{grid-area:1/1}.compare[data-view=slide] [data-side=change] figcaption{justify-content:flex-end}.compare[data-view=slide] [data-side=change] a{clip-path:inset(0 0 0 var(--x,50%))}.compare[data-view=slide] [data-side=change]{pointer-events:none}.compare[data-view=slide] .slide{display:block;width:100%;margin:10px 0 0;accent-color:var(--accent)}
.compare:not([data-view=both]) img{max-height:none}.player[data-view=base] [data-side=change],.player[data-view=change] [data-side=base]{display:none}.stage:fullscreen{background:var(--bg);padding:20px;align-content:center}
.steps{list-style:none;margin:14px 0 0;padding:0;border:1px solid var(--rule);border-radius:8px;overflow:hidden;background:var(--surface)}.steps li{max-width:none}.steps li+li{border-top:1px solid var(--rule)}.steps li>*{all:unset;box-sizing:border-box;width:100%;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;padding:9px 14px;font-size:.92rem}.steps button{cursor:pointer}.steps button:hover{background:var(--soft)}.steps button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.steps [aria-current]{background:var(--accent-bg)}.steps b{color:var(--ink-2);font-weight:500;font-variant-numeric:tabular-nums}.steps b+span{flex:1 1 14em}.steps .m,.steps time{font-size:.82rem;color:var(--ink-2)}.steps time{font-family:var(--mono)}
.mk{display:inline-block;font-size:.8rem;font-weight:600;padding:1px 8px;border-radius:5px;background:var(--na-bg);color:var(--na)}.plain{padding:0;list-style:none}.plain li{margin:6px 0}
.xchg+.xchg{margin-top:32px}.req{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}.req b{font:700 .86rem var(--mono)}.req code{font-size:.92rem}.req button{margin-left:auto}.sent{margin-bottom:12px;max-height:260px}.status{font:700 .92rem/1 var(--mono);padding:4px 8px;border-radius:5px}
.heads{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--rule);border-bottom:0;border-radius:8px 8px 0 0;background:var(--surface)}.heads.one{grid-template-columns:1fr}.heads>div{padding:9px 12px}.heads>div .quiet{margin:0}.heads>div+div{border-left:1px solid var(--rule)}.heads+.diff,.heads+pre{border-radius:0 0 8px 8px}
.diff{border:1px solid var(--rule);border-radius:8px;overflow:auto;max-height:640px;background:var(--surface);font:.8rem/1.6 var(--mono)}.row{display:grid;grid-template-columns:1fr 1fr}.row>div{display:grid;grid-template-columns:3.2em 1fr;padding-right:10px}.row>.b{border-left:1px solid var(--rule)}.row i{font-style:normal;text-align:right;padding-right:1em;color:var(--ink-2);opacity:.7;user-select:none}.row code{font:inherit;background:none;padding:0;white-space:pre-wrap}.row:not(.same)>.a:not(.none){background:var(--bad-bg)}.row:not(.same)>.b:not(.none){background:var(--ok-bg)}.row .none{background:var(--soft)}.row mark{background:color-mix(in srgb,currentColor 20%,transparent);color:inherit;border-radius:3px;font-weight:700}.row .hit,.term .hit{box-shadow:inset 3px 0 0 var(--warn)}.row .hit code{font-weight:700}.skip{padding:5px 14px;color:var(--ink-2);background:var(--soft);font-size:.92em}
.term pre{background:var(--tbg);color:var(--tfg);border-color:var(--tbg);max-height:460px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.78rem;position:relative}.term .cmd{color:var(--t8)}.term .hit{display:inline-block;width:100%;background:rgb(226 180 92/.16);padding-left:8px}.term button{margin-left:auto;padding:3px 10px;font-size:.82rem}
.delta{font-size:1.9rem;font-weight:650;line-height:1.2;margin:0 0 14px;max-width:none}.delta span{font-size:.9rem;font-weight:400;color:var(--ink-2);margin-left:6px}.chart{display:grid;gap:14px}.bar-row{display:grid;grid-template-columns:5.5em 1fr 11em;gap:12px;align-items:start}.track{padding-right:6px}.bar-fill{height:18px;border-radius:0 4px 4px 0}.bar-fill.base,.dots i.base{background:var(--na)}.bar-fill.change,.dots i.change{background:var(--accent)}.dots{position:relative;height:16px;margin-top:3px}.dots i{position:absolute;top:3px;width:10px;height:10px;margin-left:-5px;border-radius:50%;opacity:.75;border:1px solid var(--bg)}.val{font-size:.9rem;font-variant-numeric:tabular-nums;color:var(--ink-2)}.val b{color:var(--ink)}
.scroll{overflow-x:auto;border:1px solid var(--rule);border-radius:8px;background:var(--surface)}table{border-collapse:collapse;width:100%;font-size:.9rem;font-variant-numeric:tabular-nums}th,td{text-align:left;vertical-align:top;padding:8px 12px;border-bottom:1px solid var(--rule)}th{color:var(--ink-2);font-weight:600;font-size:.82rem}tr:last-child td{border-bottom:0}
.hand{margin-top:14px}.hand img,.hand video{max-width:900px}.tail{margin-top:52px;padding-top:24px;border-top:1px solid var(--rule)}main{padding-bottom:80px!important}
.zoom{border:0;padding:12px;width:98vw;max-width:98vw;height:98vh;max-height:98vh;background:var(--bg);color:var(--ink);border-radius:10px}.zoom::backdrop{background:rgb(0 0 0/.7)}.zoom[open]{display:flex;flex-direction:column}.zoom .pane{flex:1;overflow:auto}.zoom img{width:auto;max-width:100%;margin:0 auto}.zoom .quiet{margin:0 auto 0 0}
@media(max-width:700px){.steps b+span{flex-basis:calc(100% - 2.5em)}.index a{grid-template-columns:1fr auto}.index a>span:nth-child(2){grid-column:1/-1;grid-row:2}.row{grid-template-columns:1fr}.row>.b{border-left:0}.row.same>.a,.row .none{display:none}.bar-row{grid-template-columns:1fr auto}.bar-row .track{grid-column:1/-1;grid-row:2}.zoom .quiet{display:none}}
@media print{.bar,.js,[data-replay]{display:none!important}.promise{break-inside:avoid-page}.diff,.term pre{max-height:none}}`;
