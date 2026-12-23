import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const kit = join(import.meta.dir, "swarm.ts");
let box = "", repo = "";
const sh = (cwd: string, ...cmd: string[]) => { const p = Bun.spawnSync(cmd, { cwd }); if (p.exitCode) throw new Error(p.stderr.toString()); return p.stdout.toString().trim(); };

// A stand-in for hc: keeps terminals in a JSON file and logs every call.
const FAKE = `#!/usr/bin/env bun
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const db = process.env.FAKE_HC + "/terms.json", [cmd, ...rest] = process.argv.slice(2);
const terms = existsSync(db) ? JSON.parse(readFileSync(db, "utf8")) : [];
appendFileSync(process.env.FAKE_HC + "/calls.jsonl", JSON.stringify([cmd, ...rest]) + "\\n");
const save = () => writeFileSync(db, JSON.stringify(terms));
if (cmd === "ls") console.log(JSON.stringify({ terminals: terms }));
if (cmd === "run" && existsSync(process.env.FAKE_HC + "/down")) { console.error("hc is down"); process.exit(1); }
if (cmd === "run") {
  const name = rest[rest.indexOf("--name") + 1];
  if (terms.some((t) => t.name === name && t.state === "live")) { console.error("name taken"); process.exit(1); }
  terms.push({ address: "t" + readFileSync(process.env.FAKE_HC + "/calls.jsonl", "utf8").split("\\n").filter((l) => l.startsWith('["run"')).length, name, state: "live", status: "working" }); save();
  console.log(JSON.stringify(terms.at(-1)));
}
if (cmd === "kill") { terms.find((t) => t.address === rest[0]).state = "finished"; save(); }
if (cmd === "rm") { terms.splice(terms.findIndex((t) => t.address === rest[0]), 1); save(); }
`;
const envOf = (o: { herdr?: boolean } = {}) => ({ ...process.env, PATH: `${join(box, "bin")}:${process.env.PATH}`, FAKE_HC: box, HC_TERMINAL_ID: o.herdr === false ? "" : "t0", TAKASHI_STATE_DIR: join(box, "state"), XDG_CACHE_HOME: join(box, "cache"), SWARM_DIR: "", HOME: box, CODEX_HOME: join(box, "codex"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const run = (args: string[], o: { cwd?: string; herdr?: boolean } = {}) => {
  const p = Bun.spawnSync(["bun", kit, ...args], { cwd: o.cwd ?? repo, env: envOf(o) });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};
const dir = () => join(box, "state/swarm/speed-up");
const calls = () => (existsSync(join(box, "calls.jsonl")) ? readFileSync(join(box, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]) : []);
const launches = () => calls().filter((c) => c[0] === "run");
const fill = (f: string) => writeFileSync(f, readFileSync(f, "utf8").replace(/\{\{[^}]*\}\}/g, "filled"));
const report = (name: string, text: string) => writeFileSync(join(dir(), "reports", `${name}.md`), text);
const edit = (f: string, fn: (v: any) => void) => { const v = JSON.parse(readFileSync(f, "utf8")); fn(v); writeFileSync(f, JSON.stringify(v)); };
const age = () => edit(join(dir(), "swarm.json"), (s) => { for (const t of s.tasks) for (const x of t.seats) x.at = "2020-01-01T00:00:00Z"; });
const ready = () => { run(["init", "--title", "Speed up"]); fill(join(dir(), "RULES.md")); run(["task", "proxy-dns", "--cpus", "0-1"]); fill(join(dir(), "tasks/proxy-dns.md")); };
const work = () => run(["launch", "proxy-dns", "--as", "codex"]);
const reviewed = (round: number, text = "Status: done\n### MAJOR: x\n") => { report(`proxy-dns-r${round}-work-codex`, "Status: done\nok"); run(["launch", "proxy-dns", "--as", "claude", "--review"]); report(`proxy-dns-r${round}-review-claude`, text); };

beforeEach(() => {
  box = realpathSync(mkdtempSync(join(tmpdir(), "swarm-"))); repo = join(box, "repo");
  mkdirSync(repo); mkdirSync(join(box, "bin")); writeFileSync(join(box, "bin/hc"), FAKE, { mode: 0o755 });
  sh(repo, "git", "init", "-q", "-b", "main"); writeFileSync(join(repo, "a.txt"), "a\n"); sh(repo, "git", "add", ".");
  sh(repo, "git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "first");
});
afterEach(() => rmSync(box, { recursive: true, force: true }));

test("a launch is refused while the rules or the brief have blanks", () => {
  run(["init", "--title", "Speed up"]); run(["task", "proxy-dns"]);
  expect(work().out).toContain("RULES.md still has blanks");
  fill(join(dir(), "RULES.md"));
  expect(work().out).toContain("proxy-dns.md still has blanks");
  expect(launches()).toHaveLength(0);
});

test("an id nobody can tell apart is refused", () => {
  run(["init", "--title", "Speed up"]);
  for (const id of ["t3", "a1", "Proxy", "x"]) expect(run(["task", id]).code).toBe(1);
});

test("a seat runs in its own worktree, with its own scratch and report path", () => {
  ready(); const r = work(); expect(r.out).toContain("work round 1 started");
  const c = launches()[0];
  expect(c[c.indexOf("--cwd") + 1]).toBe(join(box, "repo-proxy-dns"));
  expect(sh(join(box, "repo-proxy-dns"), "git", "branch", "--show-current")).toBe("swarm/proxy-dns");
  expect(c).toContain(`TMPDIR=${join(box, "cache/takashi/swarm/speed-up/proxy-dns")}`);
  if (process.platform === "linux") expect(c.join(" ")).toContain("taskset -c 0-1 codex --no-daemon");
  expect(c.at(-1)).toContain(join(dir(), "reports/proxy-dns-r1-work-codex.md"));
});

test("the same round cannot be launched twice, and the next needs a review and a brief", () => {
  ready(); work();
  expect(work().out).toContain("still open");
  report("proxy-dns-r1-work-codex", "Status: done\nok");
  expect(work().out).toContain("not reviewed");
  reviewed(1);
  expect(work().out).toContain("needs --brief");
  writeFileSync(join(box, "r2.md"), "fix x");
  expect(run(["launch", "proxy-dns", "--as", "codex", "--brief", join(box, "r2.md")]).out).toContain("round 2 sent to the running seat");
  expect(calls().find((c) => c[0] === "send")!.at(-1)).toContain("This is round 2");
  expect(run(["status"]).out).toContain("round 2 of 3");
});

test("a fourth round asks why", () => {
  ready(); work(); writeFileSync(join(box, "n.md"), "fix");
  for (const n of [1, 2]) { reviewed(n); expect(run(["launch", "proxy-dns", "--as", "codex", "--brief", join(box, "n.md")]).code).toBe(0); }
  reviewed(3);
  expect(run(["launch", "proxy-dns", "--as", "codex", "--brief", join(box, "n.md")]).out).toContain("3 rounds are spent");
  expect(run(["launch", "proxy-dns", "--as", "codex", "--brief", join(box, "n.md"), "--over-cap", "one line left"]).code).toBe(0);
});

test("status names the next move and counts the findings", () => {
  ready(); expect(run(["status"]).out).toContain("-> launch it");
  work(); expect(run(["status"]).out).toContain("-> wait");
  writeFileSync(join(box, "repo-proxy-dns/b.txt"), "b"); report("proxy-dns-r1-work-codex", "**Status: done**\n");
  const s = run(["status"]).out; expect(s).toContain("1 files changed"); expect(s).toContain("read its diff");
  reviewed(1, "Status: done\n### BLOCKER: a\n### MINOR: b\n### MINOR: c\n");
  expect(run(["status"]).out).toContain("1 blocker, 2 minor");
});

test("a seat waiting on a permission is shown as such", () => {
  ready(); work(); edit(join(box, "terms.json"), (v) => { v[0].status = "blocked"; });
  expect(run(["status"]).out).toContain("waits on a permission");
});

test("resume restarts what died and leaves finished and running seats alone", () => {
  ready(); work();
  expect(run(["resume"]).out).toContain("nothing to resume");
  rmSync(join(box, "terms.json")); report("proxy-dns-r1-work-codex", "Status: partial\nhalf");
  expect(run(["status"]).out).toContain("stopped without a finished report");
  expect(run(["resume"]).out).toContain("1 seats restarted");
  expect(launches()).toHaveLength(2); expect(launches()[1].at(-1)).toContain("stopped halfway");
  report("proxy-dns-r1-work-codex", "Status: done\n"); rmSync(join(box, "terms.json"));
  expect(run(["resume"]).out).toContain("nothing to resume");
});

test("a seat that is still starting is not taken for a stopped one", () => {
  ready(); work(); edit(join(box, "terms.json"), (v) => { v[0].status = "idle"; });
  expect(run(["status"]).out).toContain("-> wait");
  age(); expect(run(["status"]).out).toContain("stopped without a finished report");
  expect(run(["resume"]).out).toContain("sent to the running seat");
});

test("pause reaches only seats with work open", () => {
  ready(); work(); expect(run(["pause"]).out).toContain("proxy-dns-work (t1): sent");
  report("proxy-dns-r1-work-codex", "Status: done\n");
  expect(run(["pause"]).out).toContain("no live seat");
});

test("accept needs a review or a reason, and closes the terminals", () => {
  ready(); work(); report("proxy-dns-r1-work-codex", "Status: done\n");
  expect(run(["accept", "proxy-dns"]).out).toContain("no finished review");
  expect(run(["accept", "proxy-dns", "--unreviewed", "one-line typo"]).code).toBe(0);
  expect(JSON.parse(readFileSync(join(box, "terms.json"), "utf8"))).toHaveLength(0);
});

test("clean keeps a worktree with uncommitted work, and closes the run when all are gone", () => {
  ready(); work(); const wt = join(box, "repo-proxy-dns"); writeFileSync(join(wt, "b.txt"), "b");
  expect(run(["drop", "proxy-dns", "--why", "not needed"]).out).toContain("1 files");
  expect(run(["clean"]).out).toContain("kept"); expect(existsSync(join(wt, "b.txt"))).toBe(true);
  rmSync(join(wt, "b.txt"));
  expect(run(["clean"]).out).toContain("speed-up closed");
  expect(existsSync(wt)).toBe(false); expect(sh(repo, "git", "branch", "--list", "swarm/proxy-dns")).toContain("swarm/proxy-dns");
});

test("a checkout the lead brought is never removed", () => {
  run(["init", "--title", "Speed up"]); const mine = join(box, "mine"); sh(repo, "git", "worktree", "add", "-q", mine);
  run(["task", "own-tree", "--dir", mine]); run(["drop", "own-tree", "--why", "x"]); run(["clean"]);
  expect(existsSync(mine)).toBe(true);
});

test("the run is found from a task's worktree too", () => {
  ready(); expect(run(["status"], { cwd: join(box, "repo-proxy-dns") }).out).toContain("Speed up");
});

test("a seat starts with its report as the goal, said the way its vendor takes it", () => {
  ready(); const next = join(box, "r2.md"); writeFileSync(next, "fix x");
  run(["launch", "proxy-dns", "--as", "claude"]);
  const claude = launches()[0].at(-1)!;
  expect(claude.startsWith("/goal You are ")).toBe(true); expect(claude.endsWith("Or stop after 10 turns.")).toBe(true); expect(claude.length).toBeLessThan(4000);
  expect(claude).toContain("reports/proxy-dns-r1-work-claude.md is written and this conversation shows its first line and the output of the proof");
  expect(claude).toContain('"Status: partial" when the lead asked you to stop');
  report("proxy-dns-r1-work-claude", "Status: done\nok"); run(["launch", "proxy-dns", "--as", "codex", "--review"]);
  const codex = launches()[1].at(-1)!;
  expect(codex.startsWith("Before anything else, call your create_goal tool")).toBe(true); expect(codex).not.toContain("/goal"); expect(codex).toContain("its findings, each with what you ran");
  // What hc sends arrives wrapped, so a running Claude would read /goal as plain words.
  report("proxy-dns-r1-review-codex", "Status: done\n### MAJOR: x\n"); run(["launch", "proxy-dns", "--as", "claude", "--brief", next]);
  const again = calls().find((c) => c[0] === "send")!.at(-1)!;
  expect(again).toContain("This is round 2"); expect(again).not.toContain("/goal"); expect(again).toContain("You are finished when");
});

test("goal prints the end of the whole run, with no plan too, and in the plan's language", () => {
  run(["init", "--title", "Speed up"]);
  expect(run(["goal"]).out.startsWith('Finish "Speed up": every task accepted')).toBe(true);
  writeFileSync(join(dir(), "plan.json"), JSON.stringify({ lang: "pt-BR", tasks: [{ id: "proxy-dns", result: "r", why: "w", files: ["a.txt"], needs: [], kind: "routine", as: "claude", minutes: 5, load: "light", prove: "p" }] }));
  expect(run(["goal"]).out.startsWith('Concluir "Speed up": toda tarefa aceita')).toBe(true);
  run(["plan"]); expect(readFileSync(join(dir(), "plan.html"), "utf8")).toContain("<pre>/goal Concluir &quot;Speed up&quot;");
});

test("outside Herdr launch prints the prompt for a subagent", () => {
  ready(); const r = run(["launch", "proxy-dns", "--as", "claude"], { herdr: false });
  expect(r.out).toContain("your own subagents, claude default"); expect(r.out).toContain("Work only in"); expect(launches()).toHaveLength(0);
  report("proxy-dns-r1-work-claude", "Status: done\n");
  expect(run(["status"], { herdr: false }).out).toContain("launch a review");
});

// ---- with a plan
const step = (id: string, over: object = {}) => ({ id, result: `${id} works`, needs: [], files: [`${id}/**`], kind: "build", as: "codex", minutes: 10, why: "slow", start: "a.txt:1", prove: "bun test", out: "the rest", ...over });
const planned = (tasks: object[], over: object = {}) => {
  mkdirSync(join(box, "codex")); writeFileSync(join(box, "codex/models_cache.json"), JSON.stringify({ models: ["gpt-6.2-sol", "gpt-6-luna", "gpt-6.3-astra"].map((slug) => ({ slug, visibility: "list" })) }));
  run(["init", "--title", "Speed up"]); fill(join(dir(), "RULES.md")); writeFileSync(join(dir(), "plan.json"), JSON.stringify({ lang: "en", tasks, ...over }));
};
const names = () => launches().map((c) => c[c.indexOf("--name") + 1]);
// The seat writes a file and reports; the reviewer finds nothing; the lead commits and accepts.
const finish = (id: string, o: { author?: string; judge?: string; file?: string; text?: string; commit?: boolean } = {}) => {
  const wt = join(box, `repo-${id}`), file = o.file ?? `${id}.txt`; writeFileSync(join(wt, file), o.text ?? id);
  report(`${id}-r1-work-${o.author ?? "codex"}`, "Status: done\nok"); run(["launch", id, "--review"]); report(`${id}-r1-review-${o.judge ?? "claude"}`, "Status: done\n");
  if (o.commit !== false) { sh(wt, "git", "add", "."); sh(wt, "git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", id); }
  return run(["accept", id]).out;
};

test("a plan is refused with every problem, and an untouched one is no plan", () => {
  run(["init", "--title", "Speed up"]);
  expect(run(["plan"]).out).toContain("still has blanks"); expect(run(["status"]).out).toContain("no tasks yet");
  writeFileSync(join(dir(), "plan.json"), JSON.stringify({ tasks: [step("one-part"), step("two-part", { files: ["one-part/a"] })] }));
  const r = run(["plan"]); expect(r.code).toBe(1); expect(r.out).toContain("one-part and two-part could run together");
});

test("plan prints the waves and writes the page", () => {
  planned([step("contract", { kind: "hard", as: "claude" }), step("store", { needs: ["contract"] }), step("docs", { needs: ["contract"], kind: "mechanical" })]);
  const r = run(["plan"]); expect(r.out).toMatch(/wave 1\n {2}contract +opus xhigh[\s\S]*wave 2\n {2}store +sol high[\s\S]*docs +luna low/); expect(r.out).toContain("critical path: contract -> store");
  expect(readFileSync(join(dir(), "plan.html"), "utf8")).toContain("What waits for what");
});

test("--ready launches what waits for nothing, by whom and how hard the plan says, with the brief written", () => {
  planned([step("contract", { kind: "hard", as: "claude" }), step("docs", { kind: "mechanical" }), step("store", { needs: ["contract"] })]);
  run(["launch", "--ready"]); expect(names().sort()).toEqual(["contract-work", "docs-work"]);
  const [c, d] = ["contract-work", "docs-work"].map((n) => launches().find((x) => x.includes(n))!.join(" "));
  expect(c).toContain("--model opus --effort xhigh"); expect(d).toContain("--model gpt-6-luna -c model_reasoning_effort=low"); expect(d).toContain(`SWARM_TASK=docs`);
  const text = readFileSync(join(dir(), "tasks/contract.md"), "utf8"); expect(text).toContain("**Prove it with:** bun test"); expect(text).toContain("**Someone else's right now:** docs has `docs/**`"); expect(text).not.toContain("{{");
  expect(run(["status"]).out).toContain("waiting: store for contract");
});

test("a task starts from the accepted code it needs, joined when there are two", () => {
  planned([step("store"), step("cli"), step("final", { needs: ["store", "cli"] })]); run(["launch", "--ready"]);
  expect(run(["launch", "final"]).out).toContain('no task "final"'); expect(run(["task", "final"]).out).toContain("waits for store");
  finish("store"); expect(finish("cli")).toContain("ready now: final");
  expect(run(["launch", "--ready"]).out).toContain("work round 1 started");
  const wt = join(box, "repo-final"); expect(existsSync(join(wt, "store.txt")) && existsSync(join(wt, "cli.txt"))).toBe(true);
  // What it was given is not its own change.
  expect(run(["status"]).out).toMatch(/final {2}round 1 of 3 {2}swarm\/final {2}0 files changed/);
});

test("code that is accepted and not committed holds the next task", () => {
  planned([step("store"), step("final", { needs: ["store"] })]); run(["launch", "--ready"]);
  expect(finish("store", { commit: false })).toContain("once that is committed"); expect(run(["launch", "--ready"]).out).toContain("accepted but not committed");
});

test("two results that clash are left to the lead, with nothing half joined", () => {
  planned([step("store"), step("cli"), step("final", { needs: ["store", "cli"] })]); run(["launch", "--ready"]);
  finish("store", { file: "a.txt", text: "one" }); finish("cli", { file: "a.txt", text: "two" });
  expect(run(["launch", "--ready"]).out).toContain("cli does not merge with store"); expect(existsSync(join(box, "repo-final"))).toBe(false); expect(sh(repo, "git", "branch", "--list", "swarm/final")).toBe("");
});

test("seats limit who writes, and the critical path goes first", () => {
  planned([step("small-one"), step("small-two"), step("long-one", { minutes: 60 })], { seats: 1 });
  expect(run(["launch", "--ready"]).out).toContain("small-one: held, 1 are writing already"); expect(names()).toEqual(["long-one-work"]);
});

test("an open round goes to another agent with --instead, in the same worktree", () => {
  planned([step("store")]); run(["launch", "--ready"]); report("store-r1-work-codex", "Status: partial\nhalf");
  expect(run(["launch", "store", "--as", "claude"]).out).toContain("--instead");
  expect(run(["launch", "store", "--as", "claude", "--instead", "out of quota"]).out).toContain("started, claude opus medium");
  const c = launches().at(-1)!.at(-1)!; expect(c).toContain("handed-over"); expect(c).toContain("continue from there");
  const st = run(["status"]).out; expect(st).toContain("replaced: out of quota"); expect(st).toContain("-> wait"); expect(JSON.parse(readFileSync(join(box, "terms.json"), "utf8"))).toHaveLength(1);
});

test("a stronger model takes over from the live one in the next round", () => {
  planned([step("store")]); run(["launch", "--ready"]); report("store-r1-work-codex", "Status: done\n"); run(["launch", "store", "--review"]); report("store-r1-review-claude", "Status: done\n### MAJOR: x\n");
  writeFileSync(join(box, "n.md"), "fix"); expect(run(["launch", "store", "--brief", join(box, "n.md"), "--model", "astra", "--effort", "xhigh"]).out).toContain("round 2 started, codex gpt-6.3-astra xhigh");
});

test("stats count the model that answered, and status says when it is not the one asked for", () => {
  planned([step("store", { as: "claude", kind: "mechanical" })]); run(["launch", "--ready"]); const wt = join(box, "repo-store"), logs = join(box, ".claude/projects", wt.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(logs, { recursive: true }); writeFileSync(join(logs, "s.jsonl"), `{"text":"${join(dir(), "reports/store-r1-work-claude.md")}"}\n{"message":{"model":"claude-opus-9"}}\n`);
  report("store-r1-work-claude", "Status: done\n"); expect(run(["status"]).out).toContain("RAN ON ANOTHER MODEL: claude-opus-9");
  finish("store", { author: "claude", judge: "codex" }); expect(run(["stats"]).out).toMatch(/mechanical {2}claude {2}claude-opus-9 {2}-: 1,/);
});

test("the plan keeps the swarm open until it is built or cut", () => {
  planned([step("store"), step("final", { needs: ["store"] })]); run(["launch", "--ready"]); finish("store");
  expect(run(["clean"]).out).toContain("the plan still has final");
});

test("a seat's heavy command takes its load from the plan and is counted", () => {
  planned([step("store", { load: "alone", loadMinutes: 1 })]); run(["launch", "--ready"]);
  expect(run(["run", "--", "sh", "-c", "exit 3"], { cwd: join(box, "repo-store") }).code).toBe(3);
  expect(JSON.parse(readFileSync(join(dir(), "runs.jsonl"), "utf8"))).toMatchObject({ task: "store", load: "alone", code: 3 });
});

test("with a mistake in the plan nothing new starts, and what is already at work goes on", () => {
  planned([step("store"), step("final", { needs: ["store"] })]); run(["launch", "--ready"]);
  edit(join(dir(), "plan.json"), (p) => { p.tasks.push(step("extra-one", { files: ["store/x.ts"], why: "${{ github.ref }} is not a blank" })); });
  expect(run(["run", "--", "echo", "tests pass"], { cwd: join(box, "repo-store") })).toEqual({ code: 0, out: "tests pass\n" });
  const st = run(["status"]); expect(st.code).toBe(0); expect(st.out).toContain("no new task starts until plan passes"); expect(st.out).toContain("store and extra-one could run together");
  expect(finish("store")).toContain("ready now: final"); const held = run(["launch", "--ready"]); expect(held.code).toBe(1); expect(existsSync(join(box, "repo-final"))).toBe(false);
  // A blank is a mistake like any other, and never turns the plan into no plan.
  edit(join(dir(), "plan.json"), (p) => { p.tasks[2].files = ["extra-one/**"]; p.tasks[2].why = "{{the problem it removes}}"; });
  expect(run(["task", "final"]).out).toContain("still has blanks: the problem it removes"); expect(existsSync(join(box, "repo-final"))).toBe(false);
  edit(join(dir(), "plan.json"), (p) => { p.tasks[2].why = "${{ github.ref }} is not a blank"; }); expect(run(["launch", "--ready"]).code).toBe(0); expect(names()).toContain("extra-one-work");
});

test("a task starts from what was accepted, wherever that checkout is now", () => {
  planned([step("store"), step("final", { needs: ["store"] }), step("last-one", { needs: ["final"] })]); run(["launch", "--ready"]); finish("store");
  sh(join(box, "repo-store"), "git", "checkout", "-q", "--detach", "main"); expect(run(["launch", "--ready"]).code).toBe(0); expect(existsSync(join(box, "repo-final/store.txt"))).toBe(true);
  finish("final"); expect(run(["clean"]).out).toContain("final: worktree removed"); expect(run(["launch", "--ready"]).code).toBe(0); expect(existsSync(join(box, "repo-last-one/final.txt"))).toBe(true);
});

test("commits that are not on the accepted branch are asked about, not left behind", () => {
  planned([step("store"), step("final", { needs: ["store"] })]); run(["launch", "--ready"]); finish("store"); const wt = join(box, "repo-store");
  sh(wt, "git", "checkout", "-q", "--detach"); writeFileSync(join(wt, "more.txt"), "x"); sh(wt, "git", "add", "."); sh(wt, "git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "more");
  expect(run(["launch", "--ready"]).out).toContain("is at a commit that swarm/store does not have"); expect(existsSync(join(box, "repo-final"))).toBe(false);
  expect(run(["task", "final", "--base", "main"]).out).toContain("note: final needs store");
});

test("what stops one ready task does not stop the others", () => {
  planned([step("docs", { minutes: 60 }), step("cli")]); sh(repo, "git", "branch", "swarm/docs");
  const r = run(["launch", "--ready"]); expect(r.code).toBe(1); expect(r.out).toContain("docs: not launched"); expect(names()).toEqual(["cli-work"]);
});

test("a handover that cannot start loses nothing, and one that is refused touches nothing", () => {
  planned([step("store")]); run(["launch", "--ready"]); report("store-r1-work-codex", "Status: partial\nhalf"); writeFileSync(join(box, "down"), "");
  expect(run(["launch", "store", "--as", "claude", "--instead", "quota"]).out).toContain("hc is down"); expect(run(["status"]).out).toContain("store-work never started: resume starts it");
  // Handed on again by a seat that never wrote a word: the first half is still the one to read.
  expect(run(["launch", "store", "--as", "claude", "--model", "sonnet", "--instead", "still down"]).code).toBe(1); rmSync(join(box, "down"));
  expect(run(["resume"]).out).toContain("1 seats restarted"); const c = launches().at(-1)!; expect(c.join(" ")).toContain("--model sonnet");
  const half = c.at(-1)!.match(/\S*handed-over\S*\.md/)![0]; expect(readFileSync(half, "utf8")).toContain("half");
  report("store-r1-work-claude", "Status: done\n"); run(["launch", "store", "--review"]); report("store-r1-review-codex", "Status: done\n"); run(["launch", "store", "--review", "--as", "claude"]); report("store-r1-review-claude", "Status: partial\nhalf");
  expect(run(["launch", "store", "--review", "--as", "codex", "--instead", "slow"]).out).toContain("codex already has the review");
  expect(readFileSync(join(dir(), "reports/store-r1-review-claude.md"), "utf8")).toContain("half"); expect(run(["pause"]).out).toContain("store-review-claude (");
});

test("a seat that was replaced is not brought back", () => {
  planned([step("store")]); run(["launch", "--ready"]); run(["launch", "store", "--as", "claude", "--instead", "quota"]); rmSync(join(box, "terms.json")); age();
  expect(run(["resume"]).out).toContain("1 seats restarted"); expect(launches().at(-1)).toContain("claude");
});

test("two launches at once keep both seats", async () => {
  planned([step("store"), step("docs")]); run(["launch", "--ready"]); for (const id of ["store", "docs"]) report(`${id}-r1-work-codex`, "Status: done\nok");
  await Promise.all(["store", "docs"].map((id) => Bun.spawn(["bun", kit, "launch", id, "--review"], { cwd: repo, stdout: "ignore", stderr: "ignore", env: envOf() }).exited));
  expect(JSON.parse(readFileSync(join(dir(), "swarm.json"), "utf8")).tasks.map((t: any) => t.seats.length)).toEqual([2, 2]);
});

test("reviewers of a long id have names of their own, and a review is never left to a cheap model", () => {
  const id = "abcdefghijklmnopqrstuvw"; planned([step(id, { kind: "mechanical" })]); run(["launch", "--ready"]); report(`${id}-r1-work-codex`, "Status: done\n");
  for (const v of ["claude", "codex"]) expect(run(["launch", id, "--review", "--as", v]).out).toContain("started");
  expect(new Set(names()).size).toBe(3); expect(names().every((n) => n.length <= 32)).toBe(true); expect(JSON.parse(readFileSync(join(box, "terms.json"), "utf8")).filter((t: any) => t.state === "live")).toHaveLength(3);
  expect(launches().find((c) => c.includes("claude"))!.join(" ")).toContain("--model opus");
});

test("a seat is told where its swarm is and may use the queue", () => {
  planned([step("store"), step("docs", { as: "claude" })]); run(["launch", "--ready"]); const queue = join(box, "state/swarm/.queue"), [store, docs] = ["store", "docs"].map((id) => launches().find((c) => c.includes(`${id}-work`))!);
  expect(store).toContain(`SWARM_DIR=${dir()}`); expect(store[store.indexOf(queue) - 1]).toBe("--add-dir"); expect(docs).toContain(`Edit(/${queue}/**)`);
});
