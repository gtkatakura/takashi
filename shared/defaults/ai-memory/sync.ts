#!/usr/bin/env bun
// Share ai-memory pages between machines through a private git repository. Every machine keeps its own ai-memory.
// This copies the pages of the chosen projects both ways: ai-memory-wikisync moves them between the server and a
// clone, git moves them between the machines.
//
//   ai-memory-sync                     sync now; the timer runs this
//   ai-memory-sync status              when it last worked and what needs you
//   ai-memory-sync add <project>...    share more projects, named as in `ai-memory list-projects`
//
// Shared: session summaries and notes. Not shared: handoffs, the inbox, raw events, and deletes, so a page deleted
// on one machine stays on the others. A project starts to arrive after the first session that opens it on the machine.
// When two machines edit the same page, one version keeps the name and the other becomes `<page>.conflict-<id>.md`.
//
// Config: ${XDG_CONFIG_HOME:-~/.config}/takashi/ai-memory-sync.json  {"repo": "<git url>", "projects": ["owner-repo"]}
// State:  ${TAKASHI_STATE_DIR:-${XDG_STATE_HOME:-~/.local/state}/takashi}/ai-memory-sync/  the clone and the last result
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, hostname, platform } from "node:os";
import { dirname, join } from "node:path";

type Config = { repo: string; projects: string[] };
type Last = { at?: string; ok?: string; error?: string; notified?: string; conflicts?: string[] };
type Result = { code: number; out: string };
type Page = { id: string; title: string; frontmatter: Record<string, unknown> };
type File = { meta: Record<string, unknown>; body: string };

const env = process.env;
const home = env.HOME ?? homedir();
const mac = platform() === "darwin";
const configFile = join(env.XDG_CONFIG_HOME ?? join(home, ".config"), "takashi/ai-memory-sync.json");
const stateDir = join(env.TAKASHI_STATE_DIR ?? join(env.XDG_STATE_HOME ?? join(home, ".local/state"), "takashi"), "ai-memory-sync");
const clone = join(stateDir, "repo");
const lastFile = join(stateDir, "last.json");
const lockDir = join(stateDir, "lock");
const dataDir =
  env.AI_MEMORY_DATA_DIR ??
  (mac ? join(home, "Library/Application Support/ai-memory") : join(env.XDG_DATA_HOME ?? join(home, ".local/share"), "ai-memory"));

const WORKSPACE = "default";
/** Pages ai-memory writes about this machine only: syncing them would conflict on every run. */
const LOCAL_FAMILIES = /^(_lint|_pending|_slots|_meta\.md|index\.md|log([.-].*)?\.md)$/;
/** Frontmatter `memory_write_page` can write back. Any other extra key means the page cannot be rewritten whole. */
const WRITABLE = ["kind", "abstract", "entities", "relations", "source_files", "expires_at"];
/** Frontmatter the server makes again on each write. */
const REGENERATED = ["title", "tier", "pinned", "tags", "type", "generated", "last_modified_by", "stale_after"];

/** Nothing is wrong, this run just cannot happen now. */
class Skip extends Error {}

const readJson = <T>(file: string, fallback: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : fallback);
const writeJson = (file: string, value: unknown) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

const exec = async (cmd: string[], extra: Record<string, string> = {}): Promise<Result> => {
  const p = Bun.spawn(cmd, { env: { ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 120_000 });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out: `${out}${err}`.trim() };
};
// The commits are automatic: they carry the tool's name, and no signature, which could ask for a password
const git = (...args: string[]) =>
  exec(
    ["git", "-C", clone, "-c", "commit.gpgsign=false", "-c", "rerere.enabled=false", "-c", "core.autocrlf=false", "-c", `user.name=ai-memory-sync on ${hostname()}`, "-c", "user.email=ai-memory-sync@localhost", ...args],
    { GIT_TERMINAL_PROMPT: "0" },
  );
/** A file as git holds it: `<commit>:<path>`, or `:2:<path>` (ours) and `:3:<path>` (theirs) inside a merge. */
const blob = (ref: string) => {
  const p = Bun.spawnSync(["git", "-C", clone, "cat-file", "blob", ref]);
  return p.exitCode === 0 ? p.stdout : undefined;
};
const must = async (result: Promise<Result>, what: string) => {
  const r = await result;
  if (r.code !== 0) throw new Error(`${what}: ${r.out}`);
  return r.out;
};

const server = () => {
  const toml = join(dataDir, "config.toml");
  const bind = existsSync(toml) ? readFileSync(toml, "utf8").match(/^bind *= *"([^"]+)"/m)?.[1] : undefined;
  return { url: `http://${bind ?? "127.0.0.1:49374"}`, token: readFileSync(join(dataDir, "auth-tokens/default"), "utf8").trim() };
};
const api = async (path: string) => {
  const { url, token } = server();
  const r = await fetch(`${url}/api/v1/workspaces/${WORKSPACE}/projects/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return undefined;
  if (!r.ok) throw new Error(`ai-memory answered ${r.status} for ${path}`);
  return (await r.json()) as unknown;
};
const writePage = async (project: string, path: string, file: File, extra: Record<string, unknown>) =>
  exec(["ai-memory", "call", "memory_write_page", JSON.stringify({ workspace: WORKSPACE, project, path, body: file.body, ...file.meta, ...extra })]);

/** The file format of ai-memory-wikisync: one JSON value per frontmatter line, then the body as it is. */
const parse = (text: string): File => {
  const end = text.indexOf("\n---\n", 3);
  if (!text.startsWith("---\n") || end < 0) throw new Error("no frontmatter");
  const lines = text.slice(4, end).split("\n").filter(Boolean);
  return { meta: Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(":")), JSON.parse(l.slice(l.indexOf(":") + 1))])), body: text.slice(end + 5) };
};

const files = (dir: string): string[] =>
  existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".md") && !f.startsWith(".")).sort() : [];
const families = (paths: string[]) => [...new Set(paths.map((p) => p.split("/")[0]!))].filter((f) => !LOCAL_FAMILIES.test(f)).sort();

/** Keeps a second version of a page next to it, as a page of its own. */
const setAside = (file: string, content: string, conflicts: string[]) => {
  const copy = file.replace(/\.md$/, `.conflict-${sha256(content).slice(0, 8)}.md`);
  writeFileSync(join(clone, copy), content);
  conflicts.push(copy);
};

const commitAll = async (message: string) => {
  await must(git("add", "-A"), "git add");
  if ((await git("diff", "--cached", "--quiet")).code !== 0) await must(git("commit", "-q", "-m", message), "git commit");
};

const openClone = async (repo: string) => {
  if (!existsSync(join(clone, ".git"))) {
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const r = await exec(["git", "clone", "-q", repo, clone], { GIT_TERMINAL_PROMPT: "0" });
    if (r.code !== 0) throw new Error(`git clone: ${r.out}`);
    if ((await git("rev-parse", "-q", "--verify", "HEAD")).code !== 0) await must(git("symbolic-ref", "HEAD", "refs/heads/main"), "git symbolic-ref");
  }
  await git("remote", "set-url", "origin", repo);
  // A run that was cut short may have left a merge open. Its pages are on the server or on the remote
  if (existsSync(join(clone, ".git/MERGE_HEAD"))) await must(git("merge", "--abort"), "git merge --abort");
};

/** Brings in what the other machines sent. A page changed on both sides keeps this machine's version in place. */
const receive = async (conflicts: string[]) => {
  const fetched = await git("fetch", "-q", "origin");
  if (fetched.code !== 0) {
    if (/could not resolve host|unable to access|timed out|network is unreachable|connection refused/i.test(fetched.out) && !/\b40[13]\b/.test(fetched.out)) throw new Skip("offline, the next run catches up");
    throw new Error(`git fetch: ${fetched.out}`);
  }
  if ((await git("rev-parse", "-q", "--verify", "origin/main")).code !== 0) return;
  const merged = await git("merge", "-q", "--no-edit", "origin/main");
  if (merged.code === 0) return;
  const unmerged = (await must(git("diff", "--name-only", "--diff-filter=U", "-z"), "git diff")).split("\0").filter(Boolean);
  if (!unmerged.length) throw new Error(`git merge: ${merged.out}`);
  for (const file of unmerged) {
    const [ours, theirs] = [blob(`:2:${file}`), blob(`:3:${file}`)];
    writeFileSync(join(clone, file), (ours ?? theirs)!);
    if (ours && theirs && file.endsWith(".md")) setAside(file, theirs.toString(), conflicts);
  }
  await must(git("add", "-A"), "git add");
  await must(git("commit", "-q", "--no-edit"), "git commit");
};

const wikisync = async (project: string, include: string[], extra: string[] = []) => {
  const { url, token } = server();
  const args = ["sync", "--server", url, "--workspace", WORKSPACE, "--project", project, "--dest", join(clone, project), "--apply", ...include.flatMap((f) => ["--include", f]), ...extra];
  const r = await exec(["ai-memory-wikisync", ...args], { AI_MEMORY_AUTH_TOKEN: token });
  const refused = [...r.out.matchAll(/^ *REFUSED +(\S+) — (.*)$/gm)].map((m) => ({ path: m[1]!, reason: m[2]! }));
  return { ...r, refused };
};

/** The file as the last sync left it, found in the history by the hash wikisync recorded. */
const lastSynced = async (project: string, path: string) => {
  const state = readJson<{ pages?: Record<string, { hash?: string }> }>(join(clone, project, ".ai-memory-wikisync/state.json"), {});
  const hash = state.pages?.[path]?.hash;
  for (const commit of (await must(git("log", "--format=%H", "--", `${project}/${path}`), "git log")).split("\n").filter(Boolean)) {
    const version = blob(`${commit}:${project}/${path}`);
    if (version && sha256(version) === hash) return version;
  }
  return undefined;
};

/** wikisync writes nothing while one page is refused, so every refusal is settled here. */
const settle = async (project: string, path: string, reason: string, conflicts: string[]) => {
  const file = join(clone, project, path);
  if (/^changed in the repository and on the server/.test(reason)) {
    setAside(`${project}/${path}`, readFileSync(file, "utf8"), conflicts);
    return true; // the caller then lets the server's version win in place
  }
  if (!/^cannot import: (the server page carries metadata|a full write would replace)/.test(reason)) return false;
  // wikisync cannot write the page without clearing some of its metadata. Write it with that metadata
  const text = readFileSync(file, "utf8");
  const page = (await api(`${project}/pages/${path}`)) as Page | undefined;
  const extra = Object.entries(page?.frontmatter ?? {}).filter(([key]) => !REGENERATED.includes(key));
  if (page && extra.every(([key]) => WRITABLE.includes(key))) {
    const r = await writePage(project, path, parse(text), { ...Object.fromEntries(extra), expected_page_id: page.id });
    if (r.code === 0) return true;
  }
  const before = await lastSynced(project, path);
  if (!before) return false;
  setAside(`${project}/${path}`, text, conflicts);
  writeFileSync(file, before);
  return true;
};

const syncProject = async (project: string, conflicts: string[]) => {
  const dir = join(clone, project);
  const inRepo = files(dir);
  const onServer = (await api(`${project}/pages`)) as { path: string }[] | { pages: { path: string }[] } | undefined;
  // Only a session ties a project to its git repository. Created from here, it would become a second project
  // the first time an agent opens the checkout, and the memory would be split between the two
  if (onServer === undefined) return `${project}: not opened on this machine yet, its pages come after the first session here`;
  const pages = Array.isArray(onServer) ? onServer : onServer.pages;
  const include = families([...inRepo, ...pages.map((p) => p.path)]);
  if (!include.length) return `${project}: nothing to share yet`;
  mkdirSync(dir, { recursive: true });
  let r = await wikisync(project, include);
  if (r.refused.length) {
    for (const { path, reason } of r.refused) if (!(await settle(project, path, reason, conflicts))) throw new Error(`${project}/${path}: ${reason}`);
    r = await wikisync(project, include, ["--prefer", "server"]);
  }
  if (r.code !== 0) throw new Error(`${project}: ${r.out}`);
  return `${project}: ${r.out.match(/^ *sync: (.*)$/m)?.[1] ?? "synced"}`;
};

const sync = async (config: Config, conflicts: string[]) => {
  const lines: string[] = [];
  await openClone(config.repo);
  await commitAll("finish an interrupted sync");
  for (let attempt = 1; ; attempt++) {
    await receive(conflicts);
    lines.length = 0;
    for (const project of config.projects) lines.push(await syncProject(project, conflicts));
    await commitAll(`sync from ${hostname()}`);
    const remote = (await git("rev-parse", "-q", "--verify", "origin/main")).out;
    const head = await git("rev-parse", "-q", "--verify", "HEAD");
    if (head.code !== 0 || head.out === remote) return lines;
    const pushed = await git("push", "-q", "origin", "HEAD:main");
    if (pushed.code === 0) return lines;
    // Another machine sent its pages in the meantime: take them in and try again
    if (attempt === 3 || !/rejected|fetch first|non-fast-forward/.test(pushed.out)) throw new Error(`git push: ${pushed.out}`);
  }
};

const notify = async (text: string) => {
  const cmd = mac ? ["osascript", "-e", `display notification ${JSON.stringify(text)} with title "ai-memory-sync"`] : ["notify-send", "ai-memory-sync", text];
  if (Bun.which(cmd[0]!)) await exec(cmd);
};

const locked = async <T>(run: () => Promise<T>): Promise<T> => {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  // Every command here stops after two minutes, so an older lock belongs to a run that died
  if (existsSync(lockDir) && Date.now() - statSync(lockDir).mtimeMs > 30 * 60_000) rmSync(lockDir, { recursive: true });
  try {
    mkdirSync(lockDir);
  } catch {
    throw new Skip("another sync is running");
  }
  try {
    return await run();
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
};

const main = async () => {
  const [command = "run", ...rest] = process.argv.slice(2);
  const config = readJson<Config>(configFile, { repo: "", projects: [] });
  const last = readJson<Last>(lastFile, {});
  const now = new Date().toISOString();

  if (command === "status") {
    console.log(`projects: ${config.projects.join(", ") || "none"}`);
    console.log(`last good sync: ${last.ok ?? "never"}`);
    if (last.error) console.log(`last run failed (${last.at}): ${last.error}`);
    const waiting = files(clone).filter((f) => /\.conflict-[0-9a-f]{8}\.md$/.test(f));
    if (waiting.length) console.log(`edited on two machines, merge by hand and delete the copy:\n${waiting.map((f) => `  ${f}`).join("\n")}`);
    return 0;
  }
  if (command === "add") {
    if (!rest.length) throw new Error("usage: ai-memory-sync add <project>...");
    writeJson(configFile, { ...config, projects: [...new Set([...config.projects, ...rest])] });
    return 0;
  }
  if (command !== "run") throw new Error(`unknown command: ${command}`);
  if (!config.repo) throw new Error(`no repository set in ${configFile}`);

  const conflicts: string[] = [];
  try {
    const lines = await locked(() => sync(config, conflicts));
    console.log(lines.join("\n"));
    if (conflicts.length) await notify(`Edited on two machines, both versions kept: ${conflicts.join(", ")}`);
    writeJson(lastFile, { at: now, ok: now } satisfies Last);
    return 0;
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
    console.error(error);
    if (e instanceof Skip) return 0;
    // One notice a day, once a day has passed without a good sync
    const stale = (since?: string) => Date.now() - Date.parse(since ?? "1970-01-01") > 24 * 3600_000;
    const tell = stale(last.ok) && stale(last.notified);
    if (tell) await notify(`Not syncing: ${error.slice(0, 200)}`);
    writeJson(lastFile, { ...last, at: now, error, ...(tell ? { notified: now } : {}) } satisfies Last);
    return 1;
  }
};

process.exit(await main().catch((e: Error) => (console.error(e.message), 2)));
