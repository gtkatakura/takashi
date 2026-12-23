// Two real ai-memory servers, each with its own home, that share pages through a bare git repository.
// Needs `ai-memory` and `ai-memory-wikisync` in the PATH; skipped without them.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "sync.ts");
const ready = !!Bun.which("ai-memory") && !!Bun.which("ai-memory-wikisync");
const project = "example-demo";

let box = "";
let remote = "";
type Machine = { name: string; home: string; url: string; env: Record<string, string>; server?: Bun.Subprocess };
let laptop: Machine, desktop: Machine;

const run = (m: Machine, cmd: string[], stdin?: string) => {
  const p = Bun.spawnSync(cmd, { env: m.env, cwd: m.home, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin) });
  return { code: p.exitCode, out: `${p.stdout}${p.stderr}` };
};
const sync = (m: Machine, ...args: string[]) => run(m, [process.execPath, script, ...args]);
const good = (m: Machine) => {
  const r = sync(m);
  expect(r).toMatchObject({ code: 0 });
  return r.out;
};
const call = (m: Machine, tool: string, args: object) => {
  const r = run(m, ["ai-memory", "call", tool, JSON.stringify({ workspace: "default", project, ...args })]);
  if (r.code !== 0) throw new Error(r.out);
  return r.out;
};
const note = (m: Machine, path: string, body: string, extra: object = {}) => call(m, "memory_write_page", { path, body, ...extra });
const page = async (m: Machine, path: string) => {
  const token = readFileSync(join(m.home, ".local/share/ai-memory/auth-tokens/default"), "utf8").trim();
  const r = await fetch(`${m.url}/api/v1/workspaces/default/projects/${project}/pages/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as { id: string; body_markdown: string; frontmatter: Record<string, unknown> }) : undefined;
};
const body = async (m: Machine, path: string) => (await page(m, path))?.body_markdown;
const session = (m: Machine, id: string, prompt: string) => {
  const cwd = join(m.home, "demo");
  for (const [event, extra] of [["session-start", { source: "startup" }], ["user-prompt-submit", { prompt }], ["stop", {}], ["session-end", { reason: "exit" }]] as const)
    run(m, ["ai-memory", "hook", "--event", event, "--agent", "claude-code", "--server-url", m.url], JSON.stringify({ session_id: id, cwd, hook_event_name: event, ...extra }));
};
const shared = (m: Machine) => join(m.home, ".local/state/takashi/ai-memory-sync/repo", project);
const copies = (m: Machine, folder: string) => readdirSync(join(shared(m), folder)).filter((f) => f.includes(".conflict-"));
const commits = () => Bun.spawnSync(["git", "-C", remote, "rev-list", "--count", "main"]).stdout.toString().trim();

const start = async (name: string, port: number): Promise<Machine> => {
  const home = join(box, name);
  mkdirSync(join(home, "demo"), { recursive: true });
  const m: Machine = {
    name, home, url: `http://127.0.0.1:${port}`,
    env: { HOME: home, PATH: process.env.PATH!, LANG: "en_US.UTF-8", AI_MEMORY_EMBEDDING_PROVIDER: "none", GIT_CONFIG_GLOBAL: "/dev/null" },
  };
  Bun.spawnSync(["git", "init", "-q", join(home, "demo")]);
  Bun.spawnSync(["git", "-C", join(home, "demo"), "remote", "add", "origin", "https://github.com/example/demo.git"]);
  run(m, ["ai-memory", "init"]);
  const toml = [join(home, ".local/share/ai-memory/config.toml"), join(home, "Library/Application Support/ai-memory/config.toml")].find(existsSync)!;
  writeFileSync(toml, readFileSync(toml, "utf8").replace(/^bind = .*$/m, `bind = "127.0.0.1:${port}"`));
  mkdirSync(join(home, ".config/takashi"), { recursive: true });
  writeFileSync(join(home, ".config/takashi/ai-memory-sync.json"), JSON.stringify({ repo: remote, projects: [project] }));
  await up(m);
  return m;
};
const up = async (m: Machine) => {
  m.server = Bun.spawn(["ai-memory", "serve", "--transport", "http", "--enable-web"], { env: m.env, stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 80; i++) {
    if (await fetch(`${m.url}/healthz`).then((r) => r.ok, () => false)) return;
    await Bun.sleep(100);
  }
  throw new Error(`${m.name} did not start`);
};
const down = async (m: Machine) => { m.server?.kill(); await m.server?.exited; };

describe.skipIf(!ready)("two machines", () => {
  beforeAll(async () => {
    box = realpathSync(mkdtempSync(join(tmpdir(), "ai-memory-sync-")));
    remote = join(box, "remote.git");
    Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "main", remote]);
    [laptop, desktop] = await Promise.all([start("laptop", 19511), start("desktop", 19512)]);
  }, 30_000);
  afterAll(async () => {
    await Promise.all([down(laptop), down(desktop)]);
    rmSync(box, { recursive: true, force: true });
  });

  test("before the first session, it waits and sends nothing", () => {
    expect(good(laptop)).toContain("not opened on this machine yet");
    expect(commits()).toBe("");
  });

  test("a session and a note reach the other machine once it opens the project, and do not split it", async () => {
    session(laptop, "11111111-1111-4111-8111-111111111111", "Name the importer queue zebrafinch");
    note(laptop, "decisions/queue.md", "# Queue\n\nWe picked wolverine.");
    await Bun.sleep(1000);
    good(laptop);
    expect(good(desktop)).toContain("not opened on this machine yet");
    run(desktop, ["ai-memory", "hook", "--event", "session-start", "--agent", "claude-code", "--server-url", desktop.url],
      JSON.stringify({ session_id: "33333333-3333-4333-8333-333333333333", cwd: join(desktop.home, "demo"), hook_event_name: "session-start", source: "startup" }));
    await Bun.sleep(1000);
    good(desktop);
    expect(run(desktop, ["ai-memory", "list-projects"]).out.match(/demo/g)).toHaveLength(1);
    expect(await body(desktop, "sessions/11111111-1111-4111-8111-111111111111.md")).toContain("zebrafinch");
    expect(await body(desktop, "decisions/queue.md")).toContain("wolverine");
    expect(run(desktop, ["ai-memory", "search", "--workspace", "default", "--project", project, "zebrafinch"]).out).toContain("11111111");
  }, 30_000);

  test("work goes back the other way, and a new edit replaces the old text", async () => {
    session(desktop, "22222222-2222-4222-8222-222222222222", "Rename marmoset to primates");
    note(desktop, "decisions/queue.md", "# Queue\n\nWe moved to kafka.");
    await Bun.sleep(1000);
    good(desktop); good(laptop);
    expect(await body(laptop, "sessions/22222222-2222-4222-8222-222222222222.md")).toContain("marmoset");
    expect(await body(laptop, "decisions/queue.md")).toBe("# Queue\n\nWe moved to kafka.");
  }, 30_000);

  test("with nothing new, no commit is made", () => {
    good(laptop); good(desktop);
    const before = commits();
    good(laptop); good(desktop);
    expect(commits()).toBe(before);
  }, 30_000);

  test("a note edited on both machines keeps both versions, the same on both", async () => {
    note(laptop, "decisions/queue.md", "# Queue\n\nLaptop says rabbit.");
    note(desktop, "decisions/queue.md", "# Queue\n\nDesktop says redis.");
    good(laptop); good(desktop); good(laptop); good(desktop);
    const [copy, ...more] = copies(laptop, "decisions");
    expect(more).toEqual([]);
    expect(copies(desktop, "decisions")).toEqual([copy!]);
    for (const m of [laptop, desktop]) {
      expect(await body(m, "decisions/queue.md")).toContain("redis");
      expect(await body(m, `decisions/${copy}`)).toContain("rabbit");
    }
    expect(sync(laptop, "status").out).toContain(copy!);
  }, 60_000);

  test("editing the other machine's note keeps the metadata it has there", async () => {
    note(laptop, "gotchas/port.md", "# Port\n\nUse 1.", { kind: "gotcha", abstract: "Which port", tags: ["net"] });
    good(laptop); good(desktop);
    note(desktop, "gotchas/port.md", "# Port\n\nUse 2.", { tags: ["net"] });
    good(desktop); good(laptop);
    const there = await page(laptop, "gotchas/port.md");
    expect(there?.body_markdown).toBe("# Port\n\nUse 2.");
    expect(there?.frontmatter).toMatchObject({ kind: "gotcha", abstract: "Which port", tags: ["net"] });
    expect(copies(laptop, "gotchas")).toEqual([]);
  }, 60_000);

  test("an edit that cannot be written back is kept as a copy and blocks nothing", async () => {
    const path = "sessions/11111111-1111-4111-8111-111111111111.md";
    const mine = await body(laptop, path);
    note(desktop, path, "# Changed by hand", { tier: "episodic" });
    note(desktop, "notes/after.md", "# After\n\nStill arrives.");
    good(desktop); good(laptop); good(desktop); good(laptop);
    expect(await body(laptop, path)).toBe(mine!);
    expect(await body(laptop, "notes/after.md")).toContain("Still arrives");
    const [copy, ...more] = copies(laptop, "sessions");
    expect(more).toEqual([]);
    for (const m of [laptop, desktop]) expect(await body(m, `sessions/${copy}`)).toContain("Changed by hand");
    expect(await body(desktop, path)).toBe(mine!);
  }, 60_000);

  test("a run cut short in the middle of a merge recovers", async () => {
    note(laptop, "notes/a.md", "# A\n\nlaptop");
    good(laptop);
    const repo = join(shared(desktop), "..");
    writeFileSync(join(repo, project, "notes/a.md"), "---\ntitle: \"A\"\n---\n# A\n\nleft over");
    const g = (...a: string[]) => Bun.spawnSync(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { env: desktop.env });
    g("add", "-A"); g("commit", "-q", "-m", "x"); g("fetch", "-q"); g("merge", "origin/main");
    expect(existsSync(join(repo, ".git/MERGE_HEAD"))).toBe(true);
    good(desktop); good(laptop);
    const all = [await body(laptop, "notes/a.md"), ...(await Promise.all(copies(laptop, "notes").map((f) => body(laptop, `notes/${f}`))))].join("\n");
    expect(all).toContain("laptop");
    expect(all).toContain("left over");
  }, 60_000);

  test("a stopped server or a wrong repository fails with the reason, and status shows it", async () => {
    await down(desktop);
    expect(sync(desktop).code).toBe(1);
    expect(sync(desktop, "status").out).toContain("last run failed");
    await up(desktop);
    good(desktop);
    expect(sync(desktop, "status").out).not.toContain("last run failed");
    const config = join(desktop.home, ".config/takashi/ai-memory-sync.json");
    writeFileSync(config, JSON.stringify({ repo: join(box, "missing.git"), projects: [project] }));
    const r = sync(desktop);
    expect(r.code).toBe(1);
    expect(r.out).toContain("git fetch");
    writeFileSync(config, JSON.stringify({ repo: remote, projects: [project] }));
  }, 60_000);

  test("the token never reaches the repository, and the commits name the tool", () => {
    const token = readFileSync(join(laptop.home, ".local/share/ai-memory/auth-tokens/default"), "utf8").trim();
    expect(Bun.spawnSync(["git", "-C", remote, "grep", "-lF", token, "main"]).exitCode).toBe(1);
    const names = Bun.spawnSync(["git", "-C", remote, "log", "--format=%an <%ae>", "main"]).stdout.toString().trim().split("\n");
    expect(names.every((n) => /^ai-memory-sync on .* <ai-memory-sync@localhost>$/.test(n) || n === "t <t@t>")).toBe(true);
    expect(Bun.spawnSync(["git", "-C", remote, "ls-tree", "-r", "--name-only", "main"]).stdout.toString()).not.toContain("state.json");
  });
});
