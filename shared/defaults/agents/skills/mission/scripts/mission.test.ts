import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let box = "", repo = "";
const kit = join(import.meta.dir, "mission.ts");
const sh = (cwd: string, ...cmd: string[]) => Bun.spawnSync(cmd, { cwd });
const run = (args: string[], o: { cwd?: string; session?: string } = {}) => {
  const p = Bun.spawnSync(["bun", kit, ...args], { cwd: o.cwd ?? repo, env: { ...process.env, TAKASHI_STATE_DIR: join(box, "state"), CLAUDE_CODE_SESSION_ID: o.session ?? "" } });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
};
const file = (name: string, slug = "ship-it") => readFileSync(join(box, "state/mission", slug, name), "utf8");
const patch = (f: (m: any) => void) => { const m = JSON.parse(file("mission.json")); f(m); writeFileSync(join(box, "state/mission/ship-it/mission.json"), JSON.stringify(m)); };
const init = (title = "Ship it", o = {}) => run(["init", "--title", title, "--goal", "Release 1.0", "--done", "CI is green"], o);

beforeEach(() => {
  box = realpathSync(mkdtempSync(join(tmpdir(), "mission-"))); repo = join(box, "repo"); mkdirSync(repo);
  sh(repo, "git", "init", "-q", "-b", "main"); sh(repo, "git", "remote", "add", "origin", "git@github.com:acme/app.git");
  sh(repo, "git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "first");
});
afterEach(() => rmSync(box, { recursive: true, force: true }));

test("status without a mission says how to start one", () => {
  expect(run(["status"]).out).toContain("no open mission");
});

test("the page says it is behind after a change, and current after publishing", () => {
  init(); run(["item", "a", "--title", "Build"]);
  run(["published", "--url", "https://claude.ai/x"]);
  expect(run(["status"]).out).toContain("current");
  run(["item", "a", "--state", "done"]);
  expect(run(["status"]).out).toContain("1 changes BEHIND");
});

test("an estimate is corrected by how finished items ran", () => {
  init();
  for (const id of ["a", "b"]) run(["item", id, "--title", id, "--eta", "10m", "--state", "done"]);
  run(["item", "c", "--title", "c", "--eta", "1h"]);
  patch((m) => { m.items[0].spentMin = 20; m.items[1].spentMin = 20; });
  expect(run(["status"]).out).toMatch(/~2 h of agent work.*2\.0x/);
});

test("needs you requires the question, and leads the page", () => {
  init();
  expect(run(["item", "a", "--title", "Merge", "--state", "you"]).code).toBe(1);
  run(["item", "a", "--title", "Merge", "--state", "you", "--note", "Merge #12?"]); run(["page"]);
  const html = file("index.html");
  expect(html).toContain("Precisa de você");
  expect(html).toContain('<a href="https://github.com/acme/app/issues/12">#12</a>');
});

test("text from an item cannot inject markup", () => {
  init(); run(["item", "a", "--title", "<img src=x onerror=alert(1)>", "--note", "see https://x.dev/a?b=1&c=2."]); run(["page"]);
  expect(file("index.html")).not.toContain("<img");
  expect(file("index.html")).toContain('href="https://x.dev/a?b=1&#38;c=2"');
});

test("a credential is refused by a flag, a log line and a brief", () => {
  init(); const token = `ghp_${"a".repeat(30)}`;
  writeFileSync(join(box, "b.md"), `use ${token}`);
  expect(run(["item", "a", "--title", token]).code).toBe(1);
  expect(run(["log", "finding", `key ${token}`]).code).toBe(1);
  expect(run(["brief", "--file", join(box, "b.md")]).code).toBe(1);
  expect(file("mission.json")).not.toContain(token);
});

test("a checkpoint stops the clocks and names what exists only here", () => {
  init(); run(["item", "a", "--title", "Build", "--state", "doing"]);
  writeFileSync(join(repo, "wip.txt"), "x");
  const { out } = run(["checkpoint"]);
  expect(out).toContain("1 uncommitted files, branch never pushed");
  expect(out).toContain("missing  brief");
  expect(file("HANDOFF.md")).toContain("`wip.txt`");
  expect(run(["status"]).out).toContain("stopped at the checkpoint");
});

test("worktrees share the mission; two missions in one folder need a name; a session keeps its own", () => {
  init(); sh(repo, "git", "worktree", "add", "-q", "-b", "side", join(box, "side"));
  expect(run(["status"], { cwd: join(box, "side") }).out).toContain("[ship-it]");
  init("Other", { session: "s2" });
  expect(run(["item", "x", "--title", "x"])).toMatchObject({ code: 1, out: expect.stringContaining("2 missions are open here") });
  expect(run(["status"], { session: "s2" }).out).toContain("[other]");
  run(["status", "--mission", "ship-it"], { session: "s3" });
  expect(run(["item", "x", "--title", "x"], { session: "s3" }).code).toBe(0);
  expect(file("mission.json")).toContain('"id": "x"');
});

test("a typo in a flag or a state fails instead of being ignored", () => {
  init();
  expect(run(["item", "a", "--titel", "x"]).code).toBe(1);
  expect(run(["item", "a", "--title", "x", "--state", "finished"]).code).toBe(1);
});
