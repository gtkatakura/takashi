#!/usr/bin/env bun
// Video kit: the part of a narrated video that is the same whatever draws the picture. One script.json gives the
// voice, the timeline every animation is cut to, the captions, and the numbers a reviewer checks.
// Run it from the video's folder, or pass --dir.
//
//   video.ts init --title <t> [--lang pt]       script.json to fill in, and film.html, a starter page to draw on
//   video.ts narrate [--again <scene>] [--dry]  records what changed (ElevenLabs, charged per character), then writes
//                                               audio/narration.wav, audio/timeline.json, timeline.js, captions.srt.
//                                               Without a key: silence with estimated times, so the picture can start
//   video.ts listen [<scene>...]                transcribes the narration back and lists what was heard differently
//   video.ts stills <page.html> <seconds|scene|scene.cue|cues>...    frames as images, without a render
//   video.ts render <page.html> [--out out/v1.mp4] [--fps 30] [--size 1920x1080] [--workers 8] [--from s] [--to s]
//   video.ts check <video.mp4>                  length, loudness, pace, frozen and black stretches, a contact sheet and
//                                               one frame per cue. Works on a video from any tool
//   video.ts add <video.mp4> --note <what changed> [--scores claude=9,codex=8.5]    registers a version
//   video.ts page                               index.html: the latest version first, earlier ones and their notes below
//
// script.json  { title, lang, voice: { id, model, settings }, gap, lead, tail, say: { "SQL": "sequel" },
//                scenes: [{ id, text, hold, seed, source }] }
//   text       {name} marks a moment the picture waits for; [p0.4] adds 0.4 s of silence
//   say        what the voice reads in place of a term. Captions keep the term as written
//   hold       seconds after the scene, instead of gap. seed: another take of the same words
//   source     where the scene's numbers come from. For the reviewer, never spoken
//
// A page for stills and render defines window.render(t), which draws second t and depends on nothing else, and may
// define window.DURATION. It is opened with ?render=1. Rendering needs ffmpeg and a Chromium (VIDEO_BROWSER picks it).
// Env: ELEVENLABS_API_KEY, ELEVENLABS_BASE_URL (tests).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Scene = { id: string; text: string; hold?: number; seed?: number; source?: string };
type Script = { title: string; lang: string; voice: { id: string; model?: string; settings?: Record<string, unknown> }; gap?: number; lead?: number; tail?: number; say?: Record<string, string>; scenes: Scene[] };
type Word = [text: string, start: number, end: number];
type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
type Timeline = { title: string; lang: string; duration: number; estimated: string[]; scenes: { id: string; start: number; end: number; next: number; wpm: number; cues: Record<string, number>; words: Word[]; text: string }[]; captions: Word[] };

const RATE = 48_000, CHARS_PER_SECOND = 14, LINE = 42, PACE = [150, 170] as const;
const die = (msg: string): never => { console.error(`video: ${msg}`); process.exit(1); };
const [cmd = "", ...argv] = process.argv.slice(2);
const KNOWN: Record<string, string[]> = { init: ["title", "lang"], narrate: ["again", "dry"], listen: [], stills: ["size", "out"], render: ["out", "fps", "size", "workers", "from", "to"], check: [], add: ["note", "scores"], page: [] };
if (!KNOWN[cmd]) die(`no command "${cmd}": the header of this file lists them`);
const flags: Record<string, string> = {}, words: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith("--")) { words.push(argv[i]); continue; }
  const name = argv[i].slice(2);
  if (name !== "dir" && !KNOWN[cmd].includes(name)) die(`${cmd} has no flag --${name}`);
  flags[name] = name === "dry" ? "yes" : argv[++i] ?? die(`--${name} needs a value`);
}
const dir = resolve(flags.dir ?? "."), at = (...p: string[]) => join(dir, ...p);
const round = (n: number, d = 3) => Number(n.toFixed(d));
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const number = (name: string, fallback: number) => { const n = Number(flags[name] ?? fallback); return Number.isFinite(n) && n >= 0 ? n : die(`--${name} is a number`); };
function ffmpeg(args: string[], tool = "ffmpeg") {
  const p = Bun.spawnSync(tool === "ffmpeg" ? [tool, "-hide_banner", "-nostdin", "-y", ...args] : [tool, ...args], { maxBuffer: 2 ** 31 });
  if (p.exitCode) die(`${tool} failed: ${p.stderr.toString().trim().split("\n").slice(-4).join("\n")}`);
  return p;
}

// ---- the script
function script(): Script {
  if (!existsSync(at("script.json"))) die(`${at("script.json")} is missing: init writes one`);
  const s = JSON.parse(readFileSync(at("script.json"), "utf8")) as Script, ids = new Set<string>();
  if (!s.scenes?.length) die("script.json has no scenes");
  for (const [term, to] of Object.entries(s.say ?? {})) if (!to?.trim()) die(`say has nothing to read for "${term}"`);
  for (const sc of s.scenes) {
    if (!/^[a-z][a-z0-9-]*$/.test(sc.id ?? "")) die(`scene id "${sc.id}": a-z 0-9 -, starting with a letter`);
    if (ids.has(sc.id)) die(`two scenes are called "${sc.id}"`);
    if (!parse(sc.text ?? "").text) die(`scene "${sc.id}" has no text`);
    ids.add(sc.id);
  }
  return s;
}
// Marks leave the text; what stays is what the captions show. Offsets point into that.
function parse(raw: string) {
  let text = ""; const cues: [string, number][] = [], pauses: [number, number][] = [];
  let last = 0;
  for (const m of raw.matchAll(/\{([\w-]+)\}|\s*\[p(\d*\.?\d+)\]\s*/g)) {
    text += raw.slice(last, m.index); last = m.index + m[0].length;
    if (m[1]) cues.push([m[1], text.length]);
    else { if (text && !/\s$/.test(text)) text += " "; pauses.push([text.length, Number(m[2])]); }
  }
  text += raw.slice(last);
  const cut = text.length - text.trimStart().length;
  return { text: text.trim(), cues: cues.map(([n, o]) => [n, Math.max(0, o - cut)] as const), pauses: pauses.map(([o, s]) => [Math.max(0, o - cut), s] as const) };
}
// The words sent to the voice, and for each character shown, where it is in them.
function speak(text: string, say: Record<string, string> = {}) {
  const terms = Object.keys(say).sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  let spoken = "", last = 0; const map: number[] = [];
  const keep = (part: string) => { for (let k = 0; k < part.length; k++) map.push(spoken.length + k); spoken += part; };
  if (terms.length) for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`, "gu"))) {
    keep(text.slice(last, m.index)); last = m.index + m[0].length;
    const to = say[m[0]];
    for (let k = 0; k < m[0].length; k++) map.push(spoken.length + Math.min(to.length - 1, Math.floor((k / Math.max(1, m[0].length - 1)) * (to.length - 1))));
    spoken += to;
  }
  keep(text.slice(last));
  return { spoken, map };
}

// ---- voice
const base = process.env.ELEVENLABS_BASE_URL || "https://api.elevenlabs.io", key = process.env.ELEVENLABS_API_KEY;
async function api(path: string, body: string | FormData) {
  const r = await fetch(base + path, { method: "POST", body, headers: { "xi-api-key": key!, ...(typeof body === "string" ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(300_000) });
  if (!r.ok) die(`ElevenLabs answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json() as Promise<any>;
}
const pcm = (file: string) => { const b = ffmpeg(["-loglevel", "error", "-i", file, "-f", "s16le", "-ar", String(RATE), "-ac", "1", "-"]).stdout; return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~1))); };
function wav(file: string, samples: Int16Array) {
  const h = Buffer.alloc(44), n = samples.byteLength;
  h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
  writeFileSync(file, Buffer.concat([h, Buffer.from(samples.buffer, samples.byteOffset, n)]));
}
async function narrate() {
  const s = script(), parsed = s.scenes.map((sc) => { const p = parse(sc.text); return { ...p, ...speak(p.text, s.say) }; });
  if (flags.again && !s.scenes.some((x) => x.id === flags.again)) die(`no scene "${flags.again}"`);
  mkdirSync(at("audio/cache"), { recursive: true });
  const model = s.voice?.model ?? "eleven_multilingual_v2", settings = s.voice?.settings ?? { stability: 0.5, similarity_boost: 0.8, use_speaker_boost: true, speed: 1 };
  // A take is named by its own words, voice and seed. The neighbours go along for intonation only: editing one scene re-records one scene.
  const take = (i: number) => at("audio/cache", new Bun.CryptoHasher("sha256").update(JSON.stringify([s.voice?.id, model, settings, parsed[i].spoken, s.scenes[i].seed ?? null])).digest("hex").slice(0, 16));
  const missing = s.scenes.map((_, i) => i).filter((i) => s.scenes[i].id === flags.again || !existsSync(`${take(i)}.json`));
  if (missing.length) console.log(`to record: ${missing.map((i) => s.scenes[i].id).join(", ")} (${missing.reduce((n, i) => n + parsed[i].spoken.length, 0)} characters)`);
  if (flags.dry) return;
  if (key && missing.length && !s.voice?.id) die("script.json has no voice.id");
  if (key) for (const i of missing) {
    const r = await api(`/v1/text-to-speech/${encodeURIComponent(s.voice.id)}/with-timestamps?output_format=mp3_44100_192`, JSON.stringify({ text: parsed[i].spoken, model_id: model, voice_settings: settings, previous_text: parsed[i - 1]?.spoken, next_text: parsed[i + 1]?.spoken, seed: s.scenes[i].seed }));
    if (!r.audio_base64 || !r.alignment) die(`scene "${s.scenes[i].id}": the answer has no audio or no timing`);
    writeFileSync(`${take(i)}.mp3`, Buffer.from(r.audio_base64, "base64")); writeFileSync(`${take(i)}.json`, JSON.stringify(r.alignment));
  }
  const tl: Timeline = { title: s.title, lang: s.lang, duration: 0, estimated: [], scenes: [], captions: [] }, parts: [number, Int16Array][] = [];
  let t0 = s.lead ?? 0.6;
  s.scenes.forEach((sc, i) => {
    const { text, spoken, map, cues, pauses } = parsed[i], real = existsSync(`${take(i)}.json`), chars = [...Array(spoken.length).keys()];
    const al: Alignment = real ? JSON.parse(readFileSync(`${take(i)}.json`, "utf8")) : { characters: spoken.split(""), character_start_times_seconds: chars.map((n) => n / CHARS_PER_SECOND), character_end_times_seconds: chars.map((n) => (n + 1) / CHARS_PER_SECOND) };
    let sound = real ? pcm(`${take(i)}.mp3`) : new Int16Array(Math.ceil((spoken.length / CHARS_PER_SECOND + 0.3) * RATE));
    if (!real) tl.estimated.push(sc.id);
    const starts = al.character_start_times_seconds, ends = al.character_end_times_seconds;
    if (starts.length !== spoken.length) console.log(`note: ${sc.id} has ${starts.length} timed characters for ${spoken.length} sent; its cues may drift`);
    const spot = (o: number) => Math.min(map[Math.min(o, map.length - 1)] ?? 0, starts.length - 1);
    // Silence goes in the middle of the gap the voice already left before the mark.
    const cuts = pauses.map(([o, len]) => { if (o >= text.length) return [sound.length / RATE, len] as const; let j = spot(o) - 1; while (j > 0 && /\s/.test(al.characters[j])) j--; return [j < 0 ? 0 : (ends[j] + starts[spot(o)]) / 2, len] as const; });
    const late = (t: number) => t + cuts.reduce((n, [c, len]) => n + (t >= c ? len : 0), 0);
    if (cuts.length) {
      const out = new Int16Array(sound.length + cuts.reduce((n, [, len]) => n + Math.round(len * RATE), 0));
      let from = 0, to = 0;
      for (const [c, len] of cuts) { const end = Math.min(sound.length, Math.round(c * RATE)); out.set(sound.subarray(from, end), to); to += end - from + Math.round(len * RATE); from = end; }
      out.set(sound.subarray(from), to); sound = out;
    }
    const dur = sound.length / RATE, w: Word[] = [...text.matchAll(/\S+/g)].map((m) => [m[0], round(t0 + late(starts[spot(m.index)])), round(t0 + late(ends[spot(m.index + m[0].length - 1)]))]);
    const next = t0 + dur + (sc.hold ?? s.gap ?? 0.6), first = (o: number) => o + (text.slice(o).match(/^\s*/)?.[0].length ?? 0);
    tl.scenes.push({ id: sc.id, start: round(t0), end: round(t0 + dur), next: round(next), wpm: Math.round((w.length / dur) * 60), cues: Object.fromEntries(cues.map(([n, o]) => [n, round(first(o) >= text.length ? t0 + dur : t0 + late(starts[spot(first(o))]))])), words: w, text });
    wav(at("audio", `${sc.id}.wav`), sound); parts.push([t0, sound]); t0 = next;
  });
  tl.duration = round(t0 + (s.tail ?? 1.2)); tl.captions = captions(tl);
  const all = new Int16Array(Math.ceil(tl.duration * RATE)); for (const [t, x] of parts) all.set(x, Math.round(t * RATE));
  wav(at("audio/raw.wav"), all);
  // Two passes: measure, then one constant gain. A single pass rides the volume and pumps between sentences.
  const target = "loudnorm=I=-16:TP=-1.5:LRA=11", got = JSON.parse(ffmpeg(["-i", at("audio/raw.wav"), "-af", `${target}:print_format=json`, "-f", "null", "-"]).stderr.toString().match(/\{[^{}]*\}\s*$/)?.[0] ?? "{}");
  if (Number.isFinite(Number(got.input_i))) ffmpeg(["-loglevel", "error", "-i", at("audio/raw.wav"), "-af", `${target}:measured_I=${got.input_i}:measured_TP=${got.input_tp}:measured_LRA=${got.input_lra}:measured_thresh=${got.input_thresh}:offset=${got.target_offset}:linear=true`, "-ar", String(RATE), at("audio/narration.wav")]);
  else copyFileSync(at("audio/raw.wav"), at("audio/narration.wav"));
  writeFileSync(at("audio/timeline.json"), JSON.stringify(tl, null, 1)); writeFileSync(at("audio/timeline.js"), `window.TIMELINE = ${JSON.stringify(tl)};\n`);
  writeFileSync(at("audio/captions.srt"), srt(tl.captions));
  console.log(`${clock(tl.duration)} in ${tl.scenes.length} scenes${tl.estimated.length ? `. ESTIMATED times, silent audio: ${tl.estimated.join(", ")}${key ? "" : " (set ELEVENLABS_API_KEY to record)"}` : ""}`);
  pace(tl);
}
const pace = (tl: Timeline) => { for (const x of tl.scenes) if (!tl.estimated.includes(x.id) && x.words.length > 12 && (x.wpm < PACE[0] || x.wpm > PACE[1])) console.log(`pace: ${x.id} runs at ${x.wpm} words a minute: ${x.wpm > PACE[1] ? "cut words" : "drop a pause, or say more"}`); };

// ---- captions: whole clauses, at most two lines
function captions(tl: Timeline): Word[] {
  const out: Word[] = [];
  for (const s of tl.scenes) {
    let cur: Word[] = [];
    s.words.forEach((w, i) => {
      cur.push(w);
      const len = cur.map((x) => x[0]).join(" ").length, after = s.words[i + 1], bare = w[0].replace(/["”’)\]]+$/, "");
      if (!after || /[.?!…]$/.test(bare) || (/[,:;]$/.test(bare) && len > LINE) || len + 1 + after[0].length > 2 * LINE || after[1] - w[2] > 0.9) { out.push([cur.map((x) => x[0]).join(" "), cur[0][1], w[2]]); cur = []; }
    });
  }
  return out.map(([t, a, b], i) => [t, a, round(Math.min(Math.max(b + 0.3, a + 1.1), (out[i + 1]?.[1] ?? Infinity) - 0.02))]);
}
const wrap = (t: string) => { if (t.length <= LINE) return t; let cut = -1; for (let i = 0; i < t.length; i++) if (t[i] === " " && (cut < 0 || Math.abs(i - t.length / 2) < Math.abs(cut - t.length / 2))) cut = i; return cut < 0 ? t : `${t.slice(0, cut)}\n${t.slice(cut + 1)}`; };
const stamp = (t: number) => { const ms = Math.round(t * 1000), p = (n: number, w = 2) => String(n).padStart(w, "0"); return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
const srt = (c: Word[]) => c.map(([t, a, b], i) => `${i + 1}\n${stamp(a)} --> ${stamp(b)}\n${wrap(t)}\n`).join("\n");

const timeline = (): Timeline => (existsSync(at("audio/timeline.json")) ? JSON.parse(readFileSync(at("audio/timeline.json"), "utf8")) : die("audio/timeline.json is missing: run narrate"));

// ---- listening back
async function listen() {
  if (!key) die("listen needs ELEVENLABS_API_KEY");
  const tl = timeline(), bare = (s: string) => s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  for (const id of words) if (!tl.scenes.some((x) => x.id === id)) die(`no scene "${id}"`);
  const chosen = tl.scenes.filter((x) => (!words.length || words.includes(x.id)) && !tl.estimated.includes(x.id));
  if (!chosen.length) die("nothing recorded yet");
  const heard = await Promise.all(chosen.map(async (x) => { const f = new FormData(); f.set("model_id", "scribe_v1"); f.set("language_code", tl.lang.slice(0, 2)); f.set("file", Bun.file(at("audio", `${x.id}.wav`))); return (await api("/v1/speech-to-text", f)).text as string; }));
  const say = script().say ?? {};
  chosen.forEach((x, i) => {
    const a = bare(speak(x.text, say).spoken), b = bare(heard[i]), d = diff(a, b);
    console.log(`\n${x.id}: ${d.length ? `${d.length} differences` : "as written"}\n  heard: ${heard[i]}`);
    for (const [p, q] of d) console.log(`  script "${p}"  heard "${q}"`);
  });
  console.log("\nA number written as digits on one side is not a mistake. A wrong word is: respell it under say, or take another seed.");
}
function diff(a: string[], b: string[]): [string, string][] {
  const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: [string, string][] = []; let i = 0, j = 0, x: string[] = [], y: string[] = [];
  const flush = () => { if (x.length || y.length) out.push([x.join(" "), y.join(" ")]); x = []; y = []; };
  while (i < n || j < m) { if (i < n && j < m && a[i] === b[j]) { flush(); i++; j++; } else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) x.push(a[i++]); else y.push(b[j++]); }
  flush(); return out;
}

// ---- drawing a page, frame by frame, over the browser's own debugging socket
const size = () => { const m = (flags.size ?? "1920x1080").match(/^(\d+)x(\d+)$/) ?? die("--size is like 1920x1080"); return [Number(m[1]), Number(m[2])] as const; };
const browser = () => [process.env.VIDEO_BROWSER, "chromium", "google-chrome-stable", "google-chrome", "brave", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"].find((b) => b && Bun.which(b)) ?? die("no Chromium found: install one or set VIDEO_BROWSER");
// Browsers and their profiles go away with this process, also when it is stopped halfway.
const leftovers = new Set<() => void>();
process.on("exit", () => leftovers.forEach((f) => f())); for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => process.exit(130));
async function open(page: string) {
  const file = resolve(page); if (!existsSync(file)) die(`${file} is missing`);
  const profile = mkdtempSync(join(tmpdir(), "video-")), [width, height] = size();
  const p = Bun.spawn([browser(), "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--mute-audio", "--font-render-hinting=none", "--force-color-profile=srgb", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-gpu-vsync", "--disable-frame-rate-limit", "about:blank"], { stdout: "ignore", stderr: "pipe" });
  const sweep = () => { p.kill(9); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }; leftovers.add(sweep);
  let url = "", log = ""; const reader = p.stderr.getReader(), dec = new TextDecoder();
  while (!url) { const { value, done } = await reader.read(); if (done) die(`the browser did not start: ${log.slice(-300)}`); log += dec.decode(value); url = log.match(/ws:\/\/\S+/)?.[0] ?? ""; }
  void (async () => { while (!(await reader.read()).done); })();
  const ws = new WebSocket(url), waiting = new Map<number, [(v: any) => void, (e: Error) => void]>(), errors: string[] = []; let id = 0, session: string | undefined, loaded = () => {};
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w?.[1](new Error(m.error.message)) : w?.[0](m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === "Page.loadEventFired") loaded(); };
  const send = (method: string, params = {}) => new Promise<any>((ok, no) => { waiting.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId: session })); });
  // The tab the browser starts with is the one in front. A second tab is a background tab, and its screenshots can wait forever.
  const { targetId } = (await send("Target.getTargets")).targetInfos.find((t: any) => t.type === "page") ?? (await send("Target.createTarget", { url: "about:blank" }));
  session = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const ready = new Promise<void>((ok) => { loaded = ok; });
  await send("Page.navigate", { url: `${pathToFileURL(file)}?render=1` }); await ready;
  const run = async (expression: string) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const close = async () => { ws.close(); p.kill(); await p.exited; sweep(); };
  const fail = async (why: string) => { await close(); return die(why); };
  await run("document.fonts.ready.then(() => 1)");
  if (errors.length) await fail(`${basename(page)} failed to load: ${errors[0]}`);
  if ((await run("typeof window.render")) !== "function") await fail(`${basename(page)} does not define window.render(t)`);
  // Now and then Chromium never answers a screenshot, more often under load. Asking again gets the same picture at once.
  const shot = async (format: "jpeg" | "png") => {
    for (let n = 0; n < 10; n++) { const r = await Promise.race([send("Page.captureScreenshot", { format, ...(format === "jpeg" ? { quality: 95 } : {}) }), Bun.sleep(700 * (n + 1))]); if (r) return Buffer.from(r.data, "base64"); }
    return fail("the browser stopped answering: run fewer --workers, or try another one with VIDEO_BROWSER");
  };
  const frame = async (t: number, format: "jpeg" | "png" = "jpeg") => { try { await run(`(async () => { await render(${t}); })()`); } catch (e) { await fail(`render(${t}) threw: ${(e as Error).message}`); } return shot(format); };
  return { run, frame, close };
}
function moments(tl: Timeline | undefined, names: string[]): [string, number][] {
  return names.flatMap((n): [string, number][] => {
    if (/^\d+(\.\d+)?$/.test(n)) return [[`t${Number(n).toFixed(2).padStart(7, "0")}`, Number(n)]];
    // Half a second in, what the word calls for should be there.
    if (n === "cues") return tl!.scenes.flatMap((s) => Object.entries({ "": s.start, ...s.cues }).map(([c, t]): [string, number] => [`${String(Math.round(t * 100)).padStart(6, "0")}-${s.id}${c && `.${c}`}`, t + 0.5]));
    const [sid, cue] = n.split("."), s = tl!.scenes.find((x) => x.id === sid) ?? die(`no scene "${sid}"`);
    return [[n, (cue ? s.cues[cue] ?? die(`${sid} has no cue "${cue}": ${Object.keys(s.cues).join(", ")}`) : s.start) + 0.5]];
  });
}
async function stills() {
  const [page, ...names] = words; if (!page || !names.length) die("stills <page.html> <seconds|scene|scene.cue|cues>...");
  const list = moments(names.every((n) => /^\d/.test(n)) ? undefined : timeline(), names), out = resolve(flags.out ?? at("out/stills")); mkdirSync(out, { recursive: true });
  const b = await open(page);
  for (const [name, t] of list) { const f = join(out, `${name}.png`); writeFileSync(f, await b.frame(t, "png")); console.log(`${f}  ${t.toFixed(2)} s`); }
  await b.close();
}
async function render() {
  const page = words[0] ?? die("render <page.html>"), fps = number("fps", 30), out = resolve(flags.out ?? at("out/draft.mp4")), began = Date.now();
  const probe = await open(page), own = await probe.run("window.DURATION"), total = typeof own === "number" ? own : timeline().duration;
  const from = number("from", 0), to = Math.min(number("to", total), total); if (to <= from) die("--to must be after --from");
  // Workers start in the middle of the film: a page that remembers earlier frames would tear at the seams.
  const mid = from + (to - from) * 0.6, one = await probe.frame(mid); await probe.frame(from); await probe.frame(to); const two = await probe.frame(mid); await probe.close();
  if (!one.equals(two)) die(`render(${mid.toFixed(2)}) drew two different frames: something in the page depends on the frames before it, on the clock, or on Math.random`);
  const frames = Math.max(1, Math.round((to - from) * fps)), workers = Math.min(Math.max(1, number("workers", 8)), Math.ceil(frames / fps)), per = Math.ceil(frames / workers), parts = `${out}.parts`;
  mkdirSync(parts, { recursive: true });
  const files = await Promise.all([...Array(workers).keys()].map(async (w) => {
    const file = join(parts, `${w}.mp4`), b = await open(page);
    const enc = Bun.spawn(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-", "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709", "-c:v", "libx264", "-threads", "3", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", file], { stdin: "pipe", stderr: "inherit" });
    for (let f = w * per; f < Math.min(frames, (w + 1) * per); f++) { enc.stdin.write(await b.frame(from + f / fps)); await enc.stdin.flush(); }
    enc.stdin.end(); if (await enc.exited) die("ffmpeg failed while encoding"); await b.close(); return file;
  }));
  writeFileSync(join(parts, "list.txt"), files.map((f) => `file '${basename(f)}'`).join("\n"));
  const sound = at("audio/narration.wav"), has = existsSync(sound);
  ffmpeg(["-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(parts, "list.txt"), ...(has ? ["-ss", String(from), "-t", String(to - from), "-i", sound, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k"] : []), "-c:v", "copy", "-movflags", "+faststart", out]);
  rmSync(parts, { recursive: true, force: true });
  console.log(`${out}  ${clock(to - from)}, ${frames} frames in ${((Date.now() - began) / 1000).toFixed(0)} s${has ? "" : ", no sound: narrate has not run"}`);
}

// ---- checking any video
function check() {
  const file = resolve(words[0] ?? die("check <video.mp4>")); if (!existsSync(file)) die(`${file} is missing`);
  const info = JSON.parse(ffmpeg(["-v", "error", "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height,avg_frame_rate,pix_fmt", "-of", "json", file], "ffprobe").stdout.toString());
  const v = info.streams.find((s: any) => s.codec_type === "video") ?? die("no picture in this file"), sound = info.streams.some((s: any) => s.codec_type === "audio"), dur = Number(info.format.duration);
  const [n, d] = v.avg_frame_rate.split("/").map(Number), problems: string[] = [], tl = existsSync(at("audio/timeline.json")) ? timeline() : undefined;
  const log = ffmpeg(["-i", file, "-filter_complex", `[0:v]scale=480:-2,freezedetect=n=0.0005:d=5,blackdetect=d=0.7:pix_th=0.02[v]${sound ? ";[0:a]ebur128=peak=true[a]" : ""}`, "-map", "[v]", ...(sound ? ["-map", "[a]"] : []), "-f", "null", "-"]).stderr.toString();
  console.log(`${basename(file)}  ${clock(dur)}  ${v.width}x${v.height} at ${round(n / d, 2)} fps, ${v.codec_name} ${v.pix_fmt}, ${(info.format.size / 2 ** 20).toFixed(1)} MB`);
  if (v.pix_fmt !== "yuv420p") problems.push(`${v.pix_fmt} does not play in every browser: encode as yuv420p`);
  if (!sound) problems.push("no sound");
  else {
    const last = log.slice(log.lastIndexOf("Summary:")), level = Number(last.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]), lufs = level > -69 ? level : NaN, peak = Number(last.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1]);
    if (lufs) console.log(`loudness ${lufs} LUFS, true peak ${peak} dBTP`);
    if (!(Math.abs(lufs + 16) <= 1.5)) problems.push(lufs ? `loudness is ${lufs}, the target is -16 LUFS` : "the sound is silence");
    if (peak > -1) problems.push(`true peak ${peak} dBTP will clip on some players: keep it under -1`);
  }
  for (const m of log.matchAll(/freeze_start: ([\d.]+)[\s\S]*?(?:freeze_duration: ([\d.]+)|$)/g)) problems.push(`the picture stands still from ${clock(Number(m[1]))}${m[2] ? ` for ${Math.round(Number(m[2]))} s` : " to the end"}`);
  for (const m of log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)) problems.push(`black for ${round(Number(m[2]) - Number(m[1]), 1)} s from ${clock(Number(m[1]))}`);
  if (tl) {
    if (Math.abs(tl.duration - dur) > 0.5) problems.push(`the video is ${dur.toFixed(1)} s and the narration ${tl.duration.toFixed(1)} s`);
    if (tl.estimated.length) problems.push(`scenes without a voice yet: ${tl.estimated.join(", ")}`);
    const spoken = tl.scenes.reduce((a, s) => a + s.words.length, 0), time = tl.scenes.reduce((a, s) => a + s.end - s.start, 0);
    console.log(`pace ${Math.round((spoken / time) * 60)} words a minute (${tl.scenes.map((s) => `${s.id} ${s.wpm}`).join(", ")})`);
  }
  const stem = join(dirname(file), basename(file).replace(/\.\w+$/, "")), every = Math.max(1, dur / 60), rows = Math.ceil(dur / every / 6);
  ffmpeg(["-loglevel", "error", "-i", file, "-vf", `fps=1/${every},scale=480:-2,tile=6x${rows}`, "-frames:v", "1", "-q:v", "3", `${stem}-sheet.jpg`]);
  console.log(`${stem}-sheet.jpg  a frame every ${round(every, 1)} s, left to right`);
  if (tl) {
    const list = moments(tl, ["cues"]).filter(([, t]) => t < dur), out = `${stem}-cues`; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
    for (const [name, t] of list) ffmpeg(["-loglevel", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", "scale=960:-2", "-q:v", "3", join(out, `${name}.jpg`)]);
    console.log(`${out}/  ${list.length} frames, half a second after each cue`);
  }
  for (const p of problems) console.log(`PROBLEM  ${p}`);
  if (tl) pace(tl);
  if (problems.length) process.exitCode = 1; else console.log("no mechanical problem found: now watch it");
}

// ---- versions
type Version = { file: string; note: string; scores: Record<string, number>; at: string; seconds: number };
const versions = (): Version[] => (existsSync(at("versions.json")) ? JSON.parse(readFileSync(at("versions.json"), "utf8")) : []);
function add() {
  const file = resolve(words[0] ?? die("add <video.mp4> --note <what changed>")); if (!existsSync(file)) die(`${file} is missing`);
  const list = versions(), name = relative(dir, file); if (name.startsWith("..")) die(`${file} is outside ${dir}`);
  const scores = Object.fromEntries((flags.scores ?? "").split(",").filter(Boolean).map((x) => { const [who, n] = x.split("="); return who && Number.isFinite(Number(n)) && n ? [who, Number(n)] : die("--scores is like claude=9,codex=8.5"); }));
  const old = list.find((v) => v.file === name);
  const seconds = Number(ffmpeg(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], "ffprobe").stdout.toString());
  const v: Version = { file: name, note: flags.note ?? old?.note ?? die("--note is missing: what changed since the last version"), scores: { ...old?.scores, ...scores }, at: old?.at ?? new Date().toISOString(), seconds };
  writeFileSync(at("versions.json"), JSON.stringify([...list.filter((x) => x !== old), v].sort((a, b) => a.at.localeCompare(b.at)), null, 1)); page();
}
function page() {
  const list = versions().toReversed(); if (!list.length) die("no version yet: add one");
  const s = script(), pt = s.lang.startsWith("pt"), h = (x: string) => Bun.escapeHTML(x);
  const T = pt ? { now: "Versão atual", old: "Versões anteriores", notes: "O que mudou", scores: "Notas", script: "Roteiro", source: "Fonte" } : { now: "Current version", old: "Earlier versions", notes: "What changed", scores: "Scores", script: "Script", source: "Source" };
  const label = (v: Version) => basename(v.file).replace(/\.\w+$/, ""), marks = (v: Version) => Object.entries(v.scores).map(([w, n]) => `${h(w)} ${n}`).join(" · ");
  const when = (v: Version) => new Date(v.at).toLocaleString(pt ? "pt-BR" : "en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const player = (v: Version, main = false) => `<video controls playsinline preload="${main ? "metadata" : "none"}" src="${h(encodeURI(v.file))}"></video>`;
  writeFileSync(at("index.html"), `<!DOCTYPE html>
<html lang="${h(s.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(s.title)}</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#111416);--fg:light-dark(#15191c,#e8ecee);--soft:light-dark(#566067,#9aa5ac);--line:light-dark(#dde2e5,#2b3135)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,sans-serif}main{max-width:1040px;margin:auto;padding:32px 20px 64px}
h1{font-size:30px;line-height:1.2;margin:0 0 20px}h2{font-size:20px;margin:40px 0 12px}video{display:block;width:100%;aspect-ratio:16/9;background:#000;border-radius:8px}
p{margin:8px 0;max-width:70ch}.soft{color:var(--soft);font-size:14px}details{border-top:1px solid var(--line);padding:12px 0}summary{cursor:pointer}details video{margin-top:12px}
</style></head><body><main>
<h1>${h(s.title)}</h1>
${player(list[0], true)}
<p><strong>${T.now}: ${h(label(list[0]))}</strong> <span class="soft">${clock(list[0].seconds)} · ${when(list[0])}${marks(list[0]) && ` · ${T.scores}: ${marks(list[0])}`}</span></p>
<p>${h(list[0].note)}</p>
${list.length > 1 ? `<h2>${T.old}</h2>\n${list.slice(1).map((v) => `<details><summary>${h(label(v))} <span class="soft">${clock(v.seconds)} · ${when(v)}${marks(v) && ` · ${marks(v)}`}</span></summary><p>${h(v.note)}</p>${player(v)}</details>`).join("\n")}` : ""}
<h2>${T.script}</h2>
${s.scenes.map((x) => `<p>${h(parse(x.text).text)}${x.source ? `<br><span class="soft">${T.source}: ${h(x.source)}</span>` : ""}</p>`).join("\n")}
</main></body></html>
`);
  console.log(at("index.html"));
}

if (cmd === "init") {
  const title = flags.title ?? die("--title is missing"); if (existsSync(at("script.json"))) die(`${at("script.json")} exists`);
  mkdirSync(dir, { recursive: true });
  const s: Script = { title, lang: flags.lang ?? "pt", voice: { id: "", model: "eleven_multilingual_v2", settings: { stability: 0.5, similarity_boost: 0.8, use_speaker_boost: true, speed: 1 } }, gap: 0.6, lead: 0.6, tail: 1.2, say: {}, scenes: [{ id: "problem", text: "{problem}Write the problem here, with one real number. [p0.4] {turn}Then what changes.", hold: 1, source: "file:line, command or link behind the number" }] };
  writeFileSync(at("script.json"), JSON.stringify(s, null, 2)); if (!existsSync(at("film.html"))) copyFileSync(join(import.meta.dir, "../references/film.html"), at("film.html"));
  console.log(`${at("script.json")}\n${at("film.html")}`);
} else await { narrate, listen, stills, render, check, add, page }[cmd]!();
