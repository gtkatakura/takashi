import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { page } from "./page.ts";
import { beside, hints, overlap, parse, pick, resolveModel, schedule, type PlanTask } from "./plan.ts";

const task = (id: string, over: Partial<PlanTask> = {}) => ({ id, result: `${id} works`, needs: [], files: [`src/${id}/**`], kind: "build", as: "claude", minutes: 10, ...over });
const plan = (tasks: object[], over: object = {}) => parse(JSON.stringify({ tasks, review: 0, read: 0, ...over }));
const big = { cores: 28, gb: 48 };
let box = "";
beforeEach(() => { box = realpathSync(mkdtempSync(join(tmpdir(), "swarm-plan-"))); });
afterEach(() => rmSync(box, { recursive: true, force: true }));

test("two patterns clash when they can name the same file", () => {
  for (const [a, b] of [["src/a.ts", "src/a.ts"], ["src", "src/a.ts"], ["src/**", "src/a/b.ts"], ["src/a/**", "src/a/b/**"], ["./src/a.ts", "src/a.ts"], ["src/*.ts", "src/a.ts"], ["**/*.test.ts", "src/auth"], ["packages/*/package.json", "packages/core/"], [".", "src/a.ts"], ["src//a.ts", "src/a.ts"], ["src/{a,b}/x.ts", "src/b"], ["app/[id]", "app/**"], ["app/[id]/page.tsx", "app/[id]/*.tsx"]]) { expect(overlap(a, b)).toBe(true); expect(overlap(b, a)).toBe(true); }
  for (const [a, b] of [["src/a.ts", "src/ab.ts"], ["src/a/**", "src/b/**"], ["src/a", "src/ab/c.ts"], ["docs/**", "src/a.ts"], ["src/**/*.ts", "src/**/*.css"], ["packages/*/src/**", "packages/*/README.md"], ["app/[id]/page.tsx", "app/[slug]/page.tsx"], ["src/*", "src/a/b.ts"]]) { expect(overlap(a, b)).toBe(false); expect(overlap(b, a)).toBe(false); }
});

test("tasks that could run together never share a file, tasks in line may", () => {
  expect(plan([task("one-part"), task("two-part", { files: ["src/one-part/x.ts"] })]).problems[0]).toContain("one-part and two-part could run together");
  expect(plan([task("one-part"), task("two-part", { files: ["src/one-part/x.ts"], needs: ["one-part"] })]).problems).toEqual([]);
  // In line through a third task counts too.
  expect(plan([task("one-part"), task("mid-part", { needs: ["one-part"] }), task("end-part", { needs: ["mid-part"], files: ["src/one-part/**"] })]).problems).toEqual([]);
});

test("a loop is named, and every other problem comes at once", () => {
  expect(plan([task("one-part", { needs: ["two-part"] }), task("two-part", { needs: ["one-part"] })]).problems[0]).toContain("one-part -> two-part -> one-part");
  const { problems } = plan([task("t1", { files: [] }), task("two-part", { needs: ["ghost"], kind: "genius" as any, minutes: 0 })]);
  expect(problems.join("\n")).toMatch(/"t1"[\s\S]*files is empty[\s\S]*minutes is missing[\s\S]*kind is one of[\s\S]*ghost/);
});

test("a cost that is not a number is a problem, and never reaches the queue as one", () => {
  const { plan: p, problems } = plan([task("one-part", { cores: "all", gb: "40GB", load: "checks" } as any), task("two-part", { cores: 0, needs: "one-part" } as any)], { seats: "4" });
  expect(problems.join("\n")).toMatch(/one-part: cores is a number from 1 up, not "all"[\s\S]*one-part: gb is a number, not "40GB"[\s\S]*two-part: needs is a list[\s\S]*two-part: cores is a number from 1 up, not 0[\s\S]*plan: seats is a number/);
  expect([p.tasks[0].cores, p.tasks[0].gb, p.seats]).toEqual([8, 8, 6]);
});

test("independent tasks share the clock, dependent ones do not", () => {
  const p = plan([task("contract", { minutes: 5 }), task("store", { needs: ["contract"], minutes: 20 }), task("cli", { needs: ["contract"], minutes: 10 }), task("final", { needs: ["store", "cli"], minutes: 5 })]).plan, s = schedule(p, big);
  expect(s.total).toBe(30); expect(s.serial).toBe(40); expect(s.together).toBe(2);
  expect(s.critical).toEqual(["contract", "store", "final"]); expect([...s.slots.values()].map((x) => x.wave)).toEqual([0, 1, 1, 2]);
  expect(beside(p, "store").map((t) => t.id)).toEqual(["cli"]);
});

test("heavy commands queue while writing goes on, and one that needs the machine gets it alone", () => {
  const heavy = (id: string, over: object = {}) => task(id, { load: "checks", loadMinutes: 10, cores: 20, ...over } as any);
  const two = schedule(plan([heavy("one-part"), heavy("two-part")]).plan, big);
  expect(two.together).toBe(2); expect(two.total).toBe(30); expect(two.slots.get("two-part")!.wait).toBe(10);
  expect(schedule(plan([heavy("one-part", { cores: 8 }), heavy("two-part", { cores: 8 })]).plan, big).total).toBe(20);
  expect(schedule(plan([heavy("one-part", { cores: 1 }), heavy("bench-part", { cores: 1, load: "alone" })]).plan, big).total).toBe(30);
  // Larger than the machine still runs, by itself.
  expect(schedule(plan([heavy("one-part", { cores: 500 })]).plan, big).total).toBe(20);
});

test("seats and the one reader limit the day", () => {
  const four = ["aaa-part", "bbb-part", "ccc-part", "ddd-part"].map((id) => task(id));
  expect(schedule(plan(four, { seats: 2 }).plan, big).total).toBe(20);
  expect(schedule(plan(four, { read: 5 }).plan, big).total).toBe(30);
});

test("hints name what costs time in the shape of the graph", () => {
  const p = plan([task("contract", { minutes: 30, kind: "routine" }), task("store", { needs: ["contract"] }), task("cli", { needs: ["contract"] }), task("docs", { needs: ["contract"] })]).plan, h = hints(p, schedule(p, big)).join("\n");
  expect(h).toContain("store, cli, docs wait 30 min for contract"); expect(h).toContain("contract is on the critical path as routine"); expect(h).toContain("on one quota");
});

test("kind picks the model, the plan may override it, and a family becomes its newest model", () => {
  expect(pick("hard", "claude")).toEqual({ model: "opus", effort: "xhigh" }); expect(pick("mechanical", "claude")).toEqual({ model: "haiku", effort: "" });
  expect(pick("build", "codex", { effort: "xhigh" })).toEqual({ model: "sol", effort: "xhigh" }); expect(pick("build", "codex", { model: "luna" })).toEqual({ model: "luna", effort: "" });
  const before = process.env.CODEX_HOME; process.env.CODEX_HOME = box;
  try {
    writeFileSync(join(box, "models_cache.json"), JSON.stringify({ models: ["gpt-6-sol", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6.10-sol", "gpt-9-sol"].map((slug) => ({ slug, visibility: slug === "gpt-9-sol" ? "hide" : "list" })) }));
    expect(resolveModel("codex", "sol", "high")).toBe("gpt-6.2-sol"); expect(resolveModel("codex", "gpt-6-sol", "")).toBe("gpt-6-sol"); expect(resolveModel("claude", "opus", "")).toBe("opus");
    expect(() => resolveModel("codex", "terra", "")).toThrow("no terra model");
  } finally { if (before === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = before; }
});

test("the page shows every task and escapes what the plan says", () => {
  const p = plan([task("contract", { result: "<script>x</script>" }), task("store", { needs: ["contract"], load: "alone", loadMinutes: 4 } as any)], { lang: "en" }).plan, s = schedule(p, big);
  const html = page("Speed <up>", p, s, hints(p, s), () => "waits");
  expect(html).not.toContain("<script>x"); expect(html).toContain("Speed &lt;up&gt;"); expect(html).toContain("whole machine"); expect(html.match(/class="crit/g)!.length).toBe(3);
});

// ---- the machine's queue, with real processes on a pretend machine of 8 cores, 7 of them for the swarm
const kit = join(import.meta.dir, "swarm.ts");
const env = (over: object = {}) => ({ ...process.env, SWARM_DIR: "", SWARM_QUEUED: "", TAKASHI_STATE_DIR: box, SWARM_CORES_TOTAL: "8", ...over });
const heavy = (name: string, args: string[], seconds: number, over: object = {}) => Bun.spawn(["bun", kit, "run", ...args, "--", "sh", "-c", `echo ${name}+ >> log; sleep ${seconds}; echo ${name}- >> log`], { cwd: box, env: env(over), stdout: "pipe", stderr: "pipe" });
const tickets = <T>(fn: (db: Database) => T) => { const db = new Database(join(box, "swarm/.queue/queue.db")); db.run("PRAGMA busy_timeout = 5000"); try { return fn(db); } finally { db.close(); } };
// Is a sleep of this test still there? Told from others by the folder it runs in.
const sleeping = (seconds: string) => Bun.spawnSync(["pgrep", "-f", `^sleep ${seconds}$`]).stdout.toString().split("\n").filter(Boolean).some((pid) => { try { return !existsSync("/proc") || realpathSync(`/proc/${pid}/cwd`) === box; } catch { return false; } });
const log = () => readFileSync(join(box, "log"), "utf8").trim().split("\n");
const until = async (line: string) => { for (let i = 0; i < 100; i++) { try { if (log().includes(line)) return; } catch {} await Bun.sleep(50); } throw new Error(`${line} never came`); };

test("commands run side by side while they fit, and take turns when they do not", async () => {
  const a = heavy("a", ["--cores", "3", "--gb", "1"], 1.2); await until("a+");
  const b = heavy("b", ["--cores", "3", "--gb", "1"], 1.2); await until("b+"); expect(log()).toEqual(["a+", "b+"]);
  const c = heavy("c", ["--cores", "3", "--gb", "1"], 0.1); await Promise.all([a.exited, b.exited, c.exited]);
  expect(log().indexOf("c+")).toBeGreaterThan(log().indexOf("a-")); expect(await new Response(c.stderr).text()).toContain("a queue, not a hang");
}, 15_000);

test("alone waits for everyone and holds whoever comes later", async () => {
  const a = heavy("a", ["--cores", "2", "--gb", "1"], 1); await until("a+");
  const alone = heavy("x", ["--load", "alone", "--cores", "1", "--gb", "1"], 0.4); await Bun.sleep(400);
  const late = heavy("b", ["--cores", "1", "--gb", "1"], 0.1); await Promise.all([a.exited, alone.exited, late.exited]);
  expect(log()).toEqual(["a+", "a-", "x+", "x-", "b+", "b-"]);
}, 15_000);

test("a killed command gives its place back, takes its work with it, and a run inside a run does not wait for itself", async () => {
  // The work goes on behind a shell, which is what most commands are.
  const dead = heavy("a", ["--load", "alone"], 30, { SWARM_STALE_MS: "900" }); await until("a+"); expect(sleeping("30")).toBe(true); dead.kill(9);
  const next = heavy("b", ["--load", "alone"], 0, { SWARM_STALE_MS: "900" }); expect(await next.exited).toBe(0); expect(log()).toEqual(["a+", "b+", "b-"]); expect(sleeping("30")).toBe(false);
  const inner = Bun.spawnSync(["bun", kit, "run", "--load", "alone", "--", "bun", kit, "run", "--load", "alone", "--", "sh", "-c", "exit 7"], { cwd: box, env: { ...process.env, SWARM_DIR: "", TAKASHI_STATE_DIR: box }, timeout: 8000 });
  expect(inner.exitCode).toBe(7);
}, 20_000);

test("a signal reaches everything the command started, and the place is free only when all of it is gone", async () => {
  // The suite takes a moment to stop, as real ones do: its shell is gone long before.
  writeFileSync(join(box, "suite.sh"), 'trap "sleep 1; echo suite- >> log; exit" TERM; echo suite+ >> log; while :; do sleep 0.05; done\n');
  const a = Bun.spawn(["bun", kit, "run", "--load", "alone", "--", "sh", "-c", "sh suite.sh; true"], { cwd: box, env: env(), stdout: "ignore", stderr: "ignore" }); await until("suite+");
  const b = heavy("b", ["--load", "alone"], 0); await Bun.sleep(600); a.kill("SIGTERM");
  await Promise.all([a.exited, b.exited]); expect(log()).toEqual(["suite+", "suite-", "b+", "b-"]);
}, 20_000);

test("after the machine slept, nobody takes the place of a command that is still running", async () => {
  const slept = { SWARM_STALE_MS: "6000" }, a = heavy("a", ["--load", "alone"], 3, slept); await until("a+");
  const b = heavy("b", ["--load", "alone"], 0, slept); await Bun.sleep(500);
  tickets((db) => db.run("UPDATE tickets SET seen = seen - 60000"));
  // One was waiting already, and one asks right after the wake.
  const c = heavy("c", ["--load", "alone"], 0, slept); await Promise.all([a.exited, b.exited, c.exited]);
  expect(log()).toEqual(["a+", "a-", "b+", "b-", "c+", "c-"]);
}, 20_000);

test("a running command keeps marking its ticket, and puts it back when someone cleared it", async () => {
  const a = heavy("a", ["--load", "alone"], 2.5, { SWARM_STALE_MS: "900" }); await until("a+");
  await Bun.sleep(1200); expect(tickets((db) => (db.query("SELECT seen FROM tickets").get() as { seen: number }).seen)).toBeGreaterThan(Date.now() - 600);
  tickets((db) => db.run("DELETE FROM tickets")); await Bun.sleep(400);
  expect(tickets((db) => db.query("SELECT owner, load, state FROM tickets").all())).toEqual([{ owner: "someone", load: "alone", state: "running" }]);
  await a.exited; expect(tickets((db) => db.query("SELECT * FROM tickets").all())).toEqual([]);
}, 15_000);

test("memory counts as cores do", async () => {
  const a = heavy("a", ["--cores", "1", "--gb", "9999"], 0.8); await until("a+");
  const b = heavy("b", ["--cores", "1", "--gb", "9999"], 0); await Promise.all([a.exited, b.exited]);
  expect(log()).toEqual(["a+", "a-", "b+", "b-"]);
}, 15_000);

test.if(process.platform === "linux" && Boolean(Bun.which("taskset")))("each command gets cores of its own, and the first one stays with the person", async () => {
  const cpus = (name: string) => Bun.spawn(["bun", kit, "run", "--cores", "2", "--gb", "1", "--", "sh", "-c", `grep Cpus_allowed_list /proc/self/status > ${name}; echo ${name}+ >> log; sleep 1`], { cwd: box, env: env(), stdout: "ignore", stderr: "ignore" });
  const a = cpus("a"); await until("a+"); const b = cpus("b"); await Promise.all([a.exited, b.exited]);
  const [x, y] = ["a", "b"].map((n) => readFileSync(join(box, n), "utf8").split(/\s+/)[1]); expect([x, y]).toEqual(["6-7", "4-5"]);
}, 15_000);

test("what never ran says so with a code of its own", () => {
  const go = (args: string[], over: object = {}) => { const p = Bun.spawnSync(["bun", kit, "run", ...args, "--", "sh", "-c", "echo ran"], { cwd: box, env: { ...env(), ...over } }); return [p.exitCode, p.stdout.toString() + p.stderr.toString()] as const; };
  for (const bad of [["--cores", "abc"], ["--cores", "0"], ["--cores", "-5"], ["--gb", "40GB"], ["--load", "heavy"]]) { const [code, out] = go(bad); expect(code).toBe(125); expect(out).not.toContain("ran\n"); }
  const [code, out] = go(["--load", "alone"], { SWARM_QUEUED: "checks" }); expect(code).toBe(125); expect(out).toContain("would not be alone");
  if (process.getuid?.() === 0) return; // root writes anywhere
  mkdirSync(join(box, "swarm")); chmodSync(join(box, "swarm"), 0o555);
  try { const [c, o] = go([]); expect(c).toBe(125); expect(o).toContain("cannot be written"); expect(o.trim().split("\n")).toHaveLength(1); } finally { chmodSync(join(box, "swarm"), 0o755); }
});
