import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const kit = join(import.meta.dir, "video.ts");
const CPS = 10; // the fake voice reads ten characters a second
let box = "", asked: any[] = [], heard = "", server: ReturnType<typeof Bun.serve>;
const run = async (args: string[], o: { key?: boolean } = {}) => {
  const p = Bun.spawn(["bun", kit, ...args], { cwd: box, env: { ...process.env, ELEVENLABS_API_KEY: o.key ? "test-key" : "", ELEVENLABS_BASE_URL: String(server.url).replace(/\/$/, "") }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err };
};
const script = (over: object = {}) => writeFileSync(join(box, "script.json"), JSON.stringify({ title: "Demo <b>", lang: "en", voice: { id: "v1" }, lead: 1, gap: 0.5, tail: 1, scenes: [{ id: "one", text: "{a}Hello there. [p1.0] {b}SQL is here." }, { id: "two", text: "Second scene." }], ...over }));
const timeline = () => JSON.parse(readFileSync(join(box, "audio/timeline.json"), "utf8"));
const seconds = (f: string) => Number(Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(box, f)]).stdout.toString());

beforeAll(() => {
  server = Bun.serve({ port: 0, async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/v1/speech-to-text") { await req.formData(); return Response.json({ text: heard }); }
    const body: any = await req.json(); asked.push({ path, key: req.headers.get("xi-api-key"), ...body });
    const n = body.text.length, tone = Bun.spawnSync(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", `sine=f=300:r=44100:d=${n / CPS}`, "-f", "mp3", "-"]).stdout;
    return Response.json({ audio_base64: tone.toString("base64"), alignment: { characters: body.text.split(""), character_start_times_seconds: [...Array(n).keys()].map((i) => i / CPS), character_end_times_seconds: [...Array(n).keys()].map((i) => (i + 1) / CPS) } });
  } });
});
afterAll(() => server.stop(true));
beforeEach(() => { box = mkdtempSync(join(tmpdir(), "video-test-")); asked = []; });
afterEach(() => rmSync(box, { recursive: true, force: true }));

test("without a key the timeline is estimated, and says so", async () => {
  script(); const r = await run(["narrate"]);
  expect(r.code).toBe(0); expect(r.out).toContain("ESTIMATED"); expect(asked).toHaveLength(0);
  expect(timeline().estimated).toEqual(["one", "two"]); expect(seconds("audio/narration.wav")).toBeCloseTo(timeline().duration, 1);
});

test("cues and words follow the voice, moved by the silence added before them", async () => {
  script(); expect((await run(["narrate"], { key: true })).out).not.toContain("ESTIMATED");
  const [one, two] = timeline().scenes;
  // "Hello there. " is 13 characters: 1.3 s, plus the 1 s lead and the 1 s pause.
  expect(one.cues.a).toBeCloseTo(1, 2); expect(one.cues.b).toBeCloseTo(1 + 1.3 + 1, 2);
  expect(one.words[0]).toEqual(["Hello", 1, 1.5]); expect(one.words[2][1]).toBeCloseTo(3.3, 2);
  expect(two.start).toBeCloseTo(one.end + 0.5, 2);
  expect(seconds("audio/narration.wav")).toBeCloseTo(timeline().duration, 1);
});

test("say changes what is read and leaves the captions as written", async () => {
  script({ say: { SQL: "sequel" } }); await run(["narrate"], { key: true });
  expect(asked[0].text).toBe("Hello there. sequel is here."); expect(asked[0].next_text).toBe("Second scene."); expect(asked[0].key).toBe("test-key");
  const srt = readFileSync(join(box, "audio/captions.srt"), "utf8"); expect(srt).toContain("SQL is here."); expect(srt).not.toContain("sequel");
  const [word, start, end] = timeline().scenes[0].words[2]; expect(word).toBe("SQL"); expect(end - start).toBeCloseTo(0.6, 2);
});

test("editing one scene records one scene, and --dry records none", async () => {
  script(); await run(["narrate"], { key: true }); expect(asked).toHaveLength(2);
  await run(["narrate"], { key: true }); expect(asked).toHaveLength(2);
  script({ scenes: [{ id: "one", text: "{a}Hello there. [p2.0] {b}SQL is here." }, { id: "two", text: "Another second scene." }] });
  expect((await run(["narrate", "--dry"], { key: true })).out).toContain("to record: two (21 characters)"); expect(asked).toHaveLength(2);
  await run(["narrate"], { key: true }); expect(asked).toHaveLength(3); expect(asked[2].text).toBe("Another second scene.");
  await run(["narrate", "--again", "one"], { key: true }); expect(asked).toHaveLength(4);
});

test("captions stay within two lines and never overlap", async () => {
  script({ scenes: [{ id: "long", text: "When the processor needs a number that is not close by, it waits for the memory to answer, and that wait is longer than the sum itself by two orders of magnitude, every single time it happens." }] });
  await run(["narrate"]);
  const caps = timeline().captions; expect(caps.length).toBeGreaterThan(1);
  for (const [i, [t, a, b]] of caps.entries()) { expect(t.length).toBeLessThanOrEqual(84); expect(b).toBeGreaterThan(a); if (caps[i + 1]) expect(b).toBeLessThan(caps[i + 1][1]); }
  expect(caps.map((c: any) => c[0]).join(" ")).toBe(timeline().scenes[0].text);
});

test("a broken script is refused with the scene's name", async () => {
  script({ scenes: [{ id: "one", text: "x" }, { id: "one", text: "y" }] }); expect((await run(["narrate"])).out).toContain('two scenes are called "one"');
  script({ scenes: [{ id: "one", text: "{a}[p0.3]" }] }); expect((await run(["narrate"])).out).toContain('scene "one" has no text');
});

test("listen lists what was heard differently from what was sent", async () => {
  script({ say: { SQL: "sequel" } }); await run(["narrate"], { key: true }); heard = "Hello there. See quell is here.";
  const r = await run(["listen", "one"], { key: true }); expect(r.out).toContain('script "sequel"  heard "see quell"');
});

test("the starter page renders, and check reads the result", async () => {
  await run(["init", "--title", "Demo", "--lang", "en"]); await run(["narrate"]);
  const r = await run(["render", "film.html", "--out", "out/v1.mp4", "--fps", "10", "--size", "640x360", "--workers", "2"]);
  expect(r.out).toContain("frames in"); expect(seconds("out/v1.mp4")).toBeCloseTo(timeline().duration, 0);
  const c = await run(["check", "out/v1.mp4"]); expect(c.code).toBe(1); // the voice is still silence
  expect(c.out).toContain("640x360"); expect(c.out).toContain("scenes without a voice yet: problem"); expect(c.out).toContain("the sound is silence"); expect(c.out).not.toContain("black for");
  expect(existsSync(join(box, "out/v1-sheet.jpg"))).toBe(true); expect(readdirSync(join(box, "out/v1-cues"))).toHaveLength(3);
  const s = await run(["stills", "film.html", "problem.turn", "1.5"]); expect(s.code).toBe(0); expect(readdirSync(join(box, "out/stills"))).toHaveLength(2);
}, 60_000);

test("a page that remembers earlier frames is refused before rendering", async () => {
  writeFileSync(join(box, "bad.html"), "<body><h1 id=n></h1><script>let n = 0; window.DURATION = 2; window.render = () => { document.getElementById('n').textContent = ++n; }</script>");
  expect((await run(["render", "bad.html", "--size", "320x180"])).out).toContain("drew two different frames");
  writeFileSync(join(box, "throws.html"), "<script>window.DURATION = 2; window.render = (t) => { nothing.here(t); }</script>");
  expect((await run(["render", "throws.html", "--size", "320x180"])).out).toContain("nothing is not defined");
}, 30_000);

test("the page leads with the latest version and escapes the title", async () => {
  script(); for (const n of [1, 2]) Bun.spawnSync(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=64x36:d=1", "-pix_fmt", "yuv420p", join(box, `v${n}.mp4`)]);
  expect((await run(["add", "v1.mp4"])).out).toContain("--note is missing");
  await run(["add", "v1.mp4", "--note", "first"]); await run(["add", "v2.mp4", "--note", "slower ending", "--scores", "claude=9,codex=8.5"]);
  const html = readFileSync(join(box, "index.html"), "utf8");
  expect(html.indexOf("v2.mp4")).toBeLessThan(html.indexOf("v1.mp4")); expect(html).toContain("claude 9 · codex 8.5"); expect(html).toContain("Demo &lt;b&gt;"); expect(html).toContain("SQL is here.");
});
