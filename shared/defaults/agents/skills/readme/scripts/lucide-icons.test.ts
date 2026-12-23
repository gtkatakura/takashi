import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ICON: Record<string, string> = {
  tag: '<svg\n  class="lucide"\n>\n  <path d="M1 1" />\n  <circle\n    cx="7" cy="7" r=".5" />\n</svg>',
  "git-merge": '<svg><path d="M2 2" /></svg>',
};
let box = "", down = false, server: ReturnType<typeof Bun.serve>;
const file = () => join(box, "icons.ts"), text = () => readFileSync(file(), "utf8");
const run = async (...args: string[]) => {
  const p = Bun.spawn(["bun", join(import.meta.dir, "lucide-icons.ts"), file(), ...args], { env: { ...process.env, LUCIDE_FROM: String(server.url).replace(/\/$/, "") }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err };
};
// Read in a new process, as a generator would, past the import cache of this one.
const icons = () => JSON.parse(Bun.spawnSync(["bun", "-e", `console.log(JSON.stringify((await import(${JSON.stringify(file())})).ICONS))`]).stdout.toString());

beforeAll(() => {
  server = Bun.serve({ port: 0, fetch(req) {
    if (down) return new Response("", { status: 503 });
    const path = new URL(req.url).pathname, svg = ICON[path.match(/^\/icons\/(.+)\.svg$/)?.[1] ?? ""];
    return path === "/LICENSE" ? new Response("ISC License\n") : svg ? new Response(svg) : new Response("", { status: 404 });
  } });
});
afterAll(() => server.stop(true));
beforeEach(() => { box = mkdtempSync(join(tmpdir(), "lucide-test-")); down = false; });
afterEach(() => rmSync(box, { recursive: true, force: true }));

test("writes the shapes and the licence", async () => {
  expect((await run("tag")).code).toBe(0);
  expect(icons()).toEqual({ tag: ['<path d="M1 1" />', '<circle cx="7" cy="7" r=".5" />'] });
  expect(text()).toContain("ISC License");
});

test("adds to the file, once per icon and in order", async () => {
  await run("tag");
  await run("git-merge");
  await run("tag");
  expect(Object.keys(icons())).toEqual(["git-merge", "tag"]);
});

test("drops an icon, and says when it was not there", async () => {
  await run("tag", "git-merge");
  expect((await run("--drop", "tag")).code).toBe(0);
  expect(Object.keys(icons())).toEqual(["git-merge"]);
  expect(await run("--drop", "tag")).toEqual({ code: 1, out: expect.stringContaining("has no tag") });
});

test("leaves the file alone when a name is unknown or the server fails", async () => {
  await run("tag");
  const before = text();
  expect(await run("rocket-ship")).toEqual({ code: 1, out: expect.stringContaining("has no rocket-ship") });
  expect(await run("../LICENSE")).toEqual({ code: 1, out: expect.stringContaining("not an icon name") });
  down = true;
  expect(await run("git-merge")).toEqual({ code: 1, out: expect.stringContaining("answered 503") });
  expect(text()).toBe(before);
});

test("keeps an existing file that is not an icon file", async () => {
  writeFileSync(file(), "export const other = 1;\n");
  expect(await run("tag")).toEqual({ code: 1, out: expect.stringContaining("has no ICONS") });
  expect(existsSync(file()) && text()).toBe("export const other = 1;\n");
});
