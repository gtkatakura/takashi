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
if (cmd === "run") {
  const name = rest[rest.indexOf("--name") + 1];
  if (terms.some((t) => t.name === name && t.state === "live")) { console.error("name taken"); process.exit(1); }
  terms.push({ address: "t" + (terms.length + 1), name, state: "live", status: "working" }); save();
  console.log(JSON.stringify(terms.at(-1)));
}
if (cmd === "kill") { terms.find((t) => t.address === rest[0]).state = "finished"; save(); }
if (cmd === "rm") { terms.splice(terms.findIndex((t) => t.address === rest[0]), 1); save(); }
`;
const run = (args: string[], o: { cwd?: string; herdr?: boolean } = {}) => {
  const p = Bun.spawnSync(["bun", kit, ...args], { cwd: o.cwd ?? repo, env: { ...process.env, PATH: `${join(box, "bin")}:${process.env.PATH}`, FAKE_HC: box, HC_TERMINAL_ID: o.herdr === false ? "" : "t0", TAKASHI_STATE_DIR: join(box, "state"), XDG_CACHE_HOME: join(box, "cache") } });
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

test("outside Herdr launch prints the prompt for a subagent", () => {
  ready(); const r = run(["launch", "proxy-dns", "--as", "claude"], { herdr: false });
  expect(r.out).toContain("your own subagents"); expect(r.out).toContain("Work only in"); expect(launches()).toHaveLength(0);
  report("proxy-dns-r1-work-claude", "Status: done\n");
  expect(run(["status"], { herdr: false }).out).toContain("launch a review");
});
