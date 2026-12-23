#!/usr/bin/env bun
// Swarm kit: the mechanical part of leading several agents. It cuts a worktree per task, launches each seat
// with your permissions, its own CPUs and its own scratch folder, counts rounds, finds dead seats and cleans up.
// Briefs and reports are files, so a restart loses a process and never the work.
//
//   swarm.ts status                       every task, its round, its seats and the next move (always run first)
//   swarm.ts init --title <t> [--slug <s>]       the run folder, with RULES.md and plan.json to fill in
//   swarm.ts plan                         checks plan.json (fields in plan.ts), prints the graph, and writes plan.html
//   swarm.ts goal                         the end of the whole run as one text, for the person to paste after /goal
//   swarm.ts task <id> [--base <ref>] [--branch <b>] [--dir <existing checkout>] [--cpus 8-15]
//                                         a worktree and tasks/<id>.md to fill in. A planned task starts from the
//                                         accepted code it needs. The id says what it does: proxy-dns, not t3
//   swarm.ts launch --ready               cuts and launches every planned task whose needs are accepted
//   swarm.ts launch <id> [--as claude|codex|agy] [--review] [--model <m>] [--effort <e>] [--brief <md>]
//            [--instead <why>] [--over-cap <why>]
//                                         work, or a review of it, by whom the plan says unless told otherwise. After a
//                                         review, launching work again is the next round and needs --brief: the findings
//                                         you accepted, in your words. --instead gives an open round to another agent
//   swarm.ts run [--load checks|alone] [--cores <n>] [--gb <n>] -- <command>
//                                         a heavy command, in the machine's queue. Load and cost come from the plan. Its
//                                         exit code is the command's own, or 125 when the command did not run
//   swarm.ts stats                        per kind of task and model: time, rounds, findings, over every swarm
//   swarm.ts tell <id|all> <words>        a message to the live seats
//   swarm.ts pause                        asks every live seat to stop at a safe point and write a partial report
//   swarm.ts resume                       restarts every seat that stopped without a finished report
//   swarm.ts accept <id> [--unreviewed <why>]    done: closes its terminals
//   swarm.ts drop <id> --why <reason>
//   swarm.ts clean                        removes worktrees and scratch of accepted and dropped tasks; git refuses a
//                                         worktree with uncommitted work, and branches stay
//
// Outside the Herdr app (no HC_TERMINAL_ID) launch prints the model and the prompt for one of your own subagents instead.
// Env: TAKASHI_STATE_DIR (default ${XDG_STATE_HOME:-~/.local/state}/takashi), XDG_CACHE_HOME for scratch.
// `--swarm <slug>` picks a run when several are open here.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { goal, page } from "./page.ts";
import { beside, effortFlags, goodId, hints, KINDS, LOADS, parse, pick, resolveModel, reviewer, schedule, VENDORS, type Load, type Plan, type PlanTask, type Vendor } from "./plan.ts";
import { machine, NOT_RUN, run, waiting, type Run } from "./queue.ts";

const CAP = 3;
type Role = "work" | "review";
type Seat = { role: Role; vendor: Vendor; model?: string; effort?: string; ran?: string; replaced?: string; earlier?: string; round: number; name: string; terminal?: string; report: string; brief?: string; at: string };
type Task = { id: string; dir: string; ours: boolean; branch: string; base: string; cpus?: string; kind?: string; minutes?: number; round: number; state: "open" | "accepted" | "dropped"; why?: string; seats: Seat[] };
type Swarm = { version: 1; slug: string; title: string; root: string; created: string; closed?: string; tasks: Task[] };

const home = homedir(), skill = join(import.meta.dir, "..");
// A seat is told where its swarm lives; it does not inherit the lead's environment.
const root = process.env.SWARM_DIR ? dirname(process.env.SWARM_DIR) : join(process.env.TAKASHI_STATE_DIR || join(process.env.XDG_STATE_HOME || join(home, ".local/state"), "takashi"), "swarm");
const scratch = join(process.env.XDG_CACHE_HOME || join(home, ".cache"), "takashi/swarm");
class Stop extends Error {}
let several = false; // while one command does many tasks, what stops one does not stop the others
const die = (msg: string): never => { if (several) throw new Stop(msg); console.error(`swarm: ${msg}`); process.exit(cmd === "run" ? NOT_RUN : 1); };
const tilde = (s: string) => s.replaceAll(home, "~");
const slugify = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-$/, "");
const sh = (...cmd: string[]) => { const p = Bun.spawnSync(cmd); return { ok: p.exitCode === 0, out: p.stdout.toString().trimEnd(), err: p.stderr.toString().trim() }; };
const git = (dir: string, ...args: string[]) => sh("git", "-C", dir, ...args);
const herdr = Boolean(process.env.HC_TERMINAL_ID);

// ---- arguments
const [cmd = "status", ...rest] = process.argv.slice(2), split = cmd === "run" ? rest.indexOf("--") : -1;
const argv = split < 0 ? rest : rest.slice(0, split), command = split < 0 ? [] : rest.slice(split + 1);
const KNOWN: Record<string, string[]> = {
  status: [], init: ["title", "slug"], task: ["base", "branch", "dir", "cpus"], plan: [], goal: [], launch: ["ready", "as", "review", "model", "effort", "brief", "instead", "over-cap"], run: ["load", "cores", "gb"], stats: [],
  tell: [], pause: [], resume: [], accept: ["unreviewed"], drop: ["why"], clean: [],
};
if (!KNOWN[cmd]) die(`no command "${cmd}": the header of this file lists them`);
const flags: Record<string, string> = {}, words: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith("--")) { words.push(argv[i]); continue; }
  const name = argv[i].slice(2);
  if (name !== "swarm" && !KNOWN[cmd].includes(name)) die(`${cmd} has no flag --${name}`);
  flags[name] = name === "review" || name === "ready" ? "yes" : argv[++i] ?? die(`--${name} needs a value`);
}

// ---- the run
const folder = (s: Swarm) => join(root, s.slug);
const read = (slug: string): Swarm => { const f = join(root, slug, "swarm.json"); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : die(`no swarm "${slug}"`); };
const save = (s: Swarm) => { const f = join(folder(s), "swarm.json"); writeFileSync(`${f}.tmp`, JSON.stringify(s, null, 1)); renameSync(`${f}.tmp`, f); };
const mainOf = (dir: string) => { const g = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir"); return realpathSync(g.ok && g.out.endsWith("/.git") ? g.out.slice(0, -5) : dir); };
function current(): Swarm {
  if (flags.swarm) return read(flags.swarm);
  const here = mainOf(process.cwd()), open = (existsSync(root) ? readdirSync(root) : []).filter((d) => existsSync(join(root, d, "swarm.json"))).map(read).filter((s) => !s.closed);
  const mine = open.filter((s) => s.root === here);
  if (mine.length === 1) return mine[0];
  return die(mine.length ? `several swarms are open here: --swarm ${mine.map((s) => s.slug).join(" | ")}` : `no open swarm for ${tilde(here)}${open.length ? ` (elsewhere: ${open.map((s) => s.slug).join(", ")})` : ""}. Start one with init`);
}
// Two commands at once would each save over what the other did, so whoever changes a swarm holds it from read to save.
// The lock is the system's: it goes with the process, however that ends.
let held: Database | undefined;
function hold(s: Swarm): Swarm {
  held = new Database(join(folder(s), ".lock")); held.run("PRAGMA busy_timeout = 60000");
  try { held.run("BEGIN EXCLUSIVE"); } catch { die("another command has been changing this swarm for a minute: try again when it ends"); }
  return read(s.slug);
}
const taskOf = (s: Swarm, id = words[0]) => s.tasks.find((t) => t.id === id) ?? die(`no task "${id ?? ""}": ${s.tasks.map((t) => t.id).join(", ") || "none yet"}`);
const brief = (s: Swarm, t: Task) => join(folder(s), "tasks", `${t.id}.md`);
const rules = (s: Swarm) => join(folder(s), "RULES.md");
// Not ${{ github.ref }} or {{ .Values.name }}: that is text of the project.
const blanks = (file: string) => (existsSync(file) ? [...readFileSync(file, "utf8").matchAll(/(?<!\$)\{\{(?![\s.])([^}]*)\}\}/g)].map((m) => m[1].trim()) : die(`${tilde(file)} is missing`));
const filled = (file: string) => { const b = blanks(file); if (b.length) die(`${tilde(file)} still has blanks: ${b.slice(0, 4).join(" · ")}${b.length > 4 ? ` · +${b.length - 4}` : ""}`); };

const planFile = (s: Swarm) => join(folder(s), "plan.json");
// An init that nobody planned on leaves the example in place: that is a swarm without a plan.
const unplanned = (s: Swarm) => !existsSync(planFile(s)) || readFileSync(planFile(s), "utf8") === readFileSync(join(skill, "references/plan.json"), "utf8");
// Building from a wrong plan stops here. Everything else of a swarm already at work only says so and goes on.
let said = false;
function planOf(s: Swarm, wrong: "stop" | "say" | "quiet" = "say"): Plan | undefined {
  if (unplanned(s)) return;
  const file = tilde(planFile(s)), left = blanks(planFile(s)), problems = left.length ? [`still has blanks: ${left.slice(0, 3).join(" · ")}. Its fields are described in ${join(import.meta.dir, "plan.ts")}`] : [];
  let plan: Plan | undefined; try { const got = parse(readFileSync(planFile(s), "utf8")); plan = got.plan; problems.push(...got.problems); } catch (e) { problems.push(`cannot be read: ${(e as Error).message}`); }
  if (problems.length && wrong === "stop") die(`${file}\n  ${problems.join("\n  ")}`);
  if (problems.length && wrong === "say" && !said) { said = true; console.error(`swarm: no new task starts until plan passes. ${file}\n  ${problems.join("\n  ")}`); }
  return plan;
}
const progress = (s: Swarm) => (t: PlanTask): "accepted" | "dropped" | "open" | "ready" | "waits" => { const on = s.tasks.find((x) => x.id === t.id); return on ? on.state : t.needs.every((n) => s.tasks.find((x) => x.id === n)?.state === "accepted") ? "ready" : "waits"; };

// ---- terminals
type Terminal = { address: string; state: string; status?: string | null; reason?: string };
function terminals(): Map<string, Terminal> {
  if (!herdr) return new Map();
  const p = sh("hc", "ls", "--all");
  if (!p.ok) die(`hc ls failed: ${p.err}`);
  return new Map((JSON.parse(p.out).terminals as Terminal[]).map((t) => [t.address, t]));
}
type Report = { state: "none" | "partial" | "blocked" | "done"; text: string };
const report = (seat: Seat): Report => {
  const text = existsSync(seat.report) ? readFileSync(seat.report, "utf8").trim() : "";
  const word = text.match(/^\W*status\W+(done|partial|blocked)/i)?.[1].toLowerCase();
  return { state: !text ? "none" : ((word ?? "done") as Report["state"]), text };
};
const findings = (text: string) => { const n = (w: string) => text.match(new RegExp(`^#+\\s*${w}\\b`, "gim"))?.length ?? 0; return ["blocker", "major", "minor"].map((w) => [n(w), w] as const).filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(", ") || "no findings"; };
// An agent takes a while to draw its screen and read its task; until then "idle" means starting, not stopped.
const starting = (seat: Seat) => Date.now() - Date.parse(seat.at) < 60_000;
const live = (seat: Seat, ts: Map<string, Terminal>) => (seat.terminal ? ts.get(seat.terminal)?.state === "live" : false);

// The model that answered, from the CLI's own session log. What was asked for proves nothing. agy keeps no such record.
function ranModel(t: Task, seat: Seat): string | undefined {
  const since = Date.parse(seat.at) - 5_000, newest = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f)).filter((f) => statSync(f).mtimeMs >= since) : []), last = (text: string, re: RegExp) => [...text.matchAll(re)].at(-1)?.[1];
  if (seat.vendor === "claude") return newest(join(home, ".claude/projects", t.dir.replace(/[^a-zA-Z0-9]/g, "-"))).map((f) => readFileSync(f, "utf8")).filter((x) => x.includes(seat.report)).map((x) => last(x, /"model":"(claude-[^"]+)"/g)).findLast(Boolean);
  if (seat.vendor !== "codex") return;
  const days = [0, 1].map((n) => { const d = new Date(Date.parse(seat.at) + n * 86_400_000); return join(process.env.CODEX_HOME || join(home, ".codex"), "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")); });
  return days.flatMap(newest).map((f) => readFileSync(f, "utf8")).filter((x) => x.includes(seat.report)).map((x) => last(x, /"type":"turn_context".*?"model":"([^"]+)"/g)).findLast(Boolean);
}
const asked = (x: Seat) => [x.model, x.vendor === "agy" ? "" : x.effort].filter(Boolean).join(" ") || "default";
const strayed = (x: Seat) => Boolean(x.ran && x.model && !x.ran.includes(x.model));

// A seat inherits the lead's permissions, no more and no fewer: council's script reads the live mode.
function permissions(vendor: Vendor): string[] {
  const script = join(skill, "../council/scripts/judge-mode.sh");
  if (!existsSync(script)) die("the council skill is not installed beside this one: its scripts/judge-mode.sh says which permissions a seat gets");
  const p = sh("bash", script, vendor);
  return p.ok ? p.out.split(" ").filter(Boolean) : die(`judge-mode.sh failed: ${p.err}`);
}
function argvOf(s: Swarm, t: Task, seat: Seat, prompt: string): string[] {
  const tmp = join(scratch, s.slug, t.id), model = [...(seat.model ? ["--model", seat.model] : []), ...effortFlags(seat.vendor, seat.effort)], queue = join(root, ".queue"), add = [folder(s), tmp, queue].flatMap((d) => ["--add-dir", d]);
  mkdirSync(tmp, { recursive: true }); mkdirSync(queue, { recursive: true });
  const pin = t.cpus && process.platform === "linux" ? ["taskset", "-c", t.cpus] : [];
  // claude asks a person to trust each --add-dir in every new session, so it gets rules for the same folders instead.
  // --allowedTools takes every word up to the next flag: the permission flags must follow it.
  const allow = ["--allowedTools", `Read(/${folder(s)}/**)`, `Edit(/${join(folder(s), "reports")}/**)`, ...[tmp, queue].flatMap((d) => [`Read(/${d}/**)`, `Edit(/${d}/**)`])];
  const agent = { claude: ["claude", ...allow, ...permissions("claude"), ...model, prompt], codex: ["codex", "--no-daemon", ...add, ...permissions("codex"), ...model, prompt], agy: ["agy", ...add, ...permissions("agy"), ...model, "-i", prompt] }[seat.vendor];
  return ["env", `TMPDIR=${tmp}`, `GOTMPDIR=${tmp}`, `SWARM_DIR=${folder(s)}`, `SWARM_TASK=${t.id}`, ...pin, ...agent];
}
function promptOf(s: Swarm, t: Task, seat: Seat, again = false) {
  const lead = `You are ${seat.name}, one of several agents on "${s.title}". Read ${rules(s)} first, then ${brief(s, t)}.`;
  const cont = again ? ` An earlier run of this same task stopped halfway: read \`git status\`, \`git diff\` and ${seat.earlier ?? seat.report} if it exists, and continue from there instead of starting over.` : "";
  const end = ` Write your report to ${seat.report} in the shape RULES.md gives, then stop.`;
  return seat.role === "review"
    ? `${lead} You are the reviewer of round ${seat.round}: follow the Reviewer section. The change is in ${t.dir}: \`git diff ${t.base}\` plus untracked files. Read-only: leave its files as they are.${seat.brief ? ` Also read ${seat.brief}.` : ""}${cont}${end}`
    : `${lead} Work only in ${t.dir}.${seat.round > 1 ? ` This is round ${seat.round}: do what ${seat.brief} says, on top of what is already there.` : ""}${cont}${end}`;
}
// A seat goes on until its report is finished instead of stopping halfway. Claude takes the goal as the first words it is
// given, and only there: what hc sends later arrives wrapped. Codex sets one with a tool of its own. Others read it.
function toward(seat: Seat, prompt: string, fresh: boolean): string {
  const shown = seat.role === "review" ? "its first line and its findings, each with what you ran to confirm it" : "its first line and the output of the proof the brief names, run after your last change";
  const met = `${seat.report} is written and this conversation shows ${shown}. A first line of "Status: blocked" with its reason also counts, and so does "Status: partial" when the lead asked you to stop`;
  if (seat.vendor === "codex") return `Before anything else, call your create_goal tool with this objective (skip this only if you have no such tool): ${met}.\n\n${prompt}`;
  const text = `/goal ${prompt} The goal is met when ${met}. Or stop after 10 turns.`;
  return seat.vendor === "claude" && fresh && text.length <= 4000 ? text : `${prompt} You are finished when ${met}.`;
}
const end = (id: string, ts: Map<string, Terminal>) => { if (ts.get(id)?.state === "live") sh("hc", "kill", id); sh("hc", "rm", id); };
function start(s: Swarm, t: Task, seat: Seat, again = false) {
  const prompt = promptOf(s, t, seat, again);
  if (!herdr) { console.log(`not inside Herdr: give this prompt to one of your own subagents, ${seat.vendor} ${asked(seat)}\n\n${prompt}`); return; }
  const ts = terminals(), prior = t.seats.findLast((o) => o !== seat && o.role === seat.role && o.vendor === seat.vendor && o.model === seat.model && o.effort === seat.effort && !o.replaced && live(o, ts)) ?? (live(seat, ts) ? seat : undefined);
  if (prior) {
    const p = sh("hc", "send", prior.terminal!, toward(seat, prompt, false));
    if (!p.ok) die(`hc send ${prior.terminal} failed: ${p.err || p.out}`);
    seat.terminal = prior.terminal; seat.name = prior.name;
    return console.log(`${seat.name} (${seat.terminal}): round ${seat.round} sent to the running seat`);
  }
  // A terminal keeps its name until it is removed, and this seat takes over from whoever had it.
  for (const old of t.seats) if (old !== seat && old.name === seat.name && old.terminal && ts.has(old.terminal)) end(old.terminal, ts);
  if (seat.terminal && ts.get(seat.terminal)?.state === "finished") sh("hc", "rm", seat.terminal);
  const p = sh("hc", "run", "--bg", "--name", seat.name, "--cwd", t.dir, "--", ...argvOf(s, t, seat, toward(seat, prompt, true)));
  if (!p.ok) die(`hc run failed: ${p.err || p.out}\n${seat.name} is recorded without a terminal: resume starts it, --instead <why> gives it to another agent`);
  seat.terminal = JSON.parse(p.out).address;
  console.log(`${seat.name} (${seat.terminal}): ${seat.role} round ${seat.round} started, ${seat.vendor} ${asked(seat)}`);
}
const close = (t: Task) => { const ts = terminals(); for (const id of new Set(t.seats.map((x) => x.terminal).filter(Boolean) as string[])) if (ts.has(id)) end(id, ts); };

// ---- tasks
const everySwarm = () => (existsSync(root) ? readdirSync(root) : []).filter((d) => existsSync(join(root, d, "swarm.json"))).map(read);
function where(): { s: Swarm; t: Task } | undefined {
  const cwd = realpathSync(process.cwd()), slug = process.env.SWARM_DIR && basename(process.env.SWARM_DIR);
  for (const s of slug ? [read(slug)] : everySwarm().filter((x) => !x.closed)) { const t = s.tasks.find((x) => (slug ? x.id === process.env.SWARM_TASK : cwd === x.dir || cwd.startsWith(`${x.dir}/`))); if (t) return { s, t }; }
}
function cut(s: Swarm, id: string): Task {
  if (!goodId(id)) die(`"${id}": 3 to 23 of a-z 0-9 -, and a name a person can tell apart, like proxy-dns`);
  if (s.tasks.some((t) => t.id === id)) die(`"${id}" exists`);
  if (flags.cpus && !/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(flags.cpus)) die("--cpus is a list like 8-15 or 0,2,4");
  const plan = planOf(s, "stop"), p = plan?.tasks.find((t) => t.id === id), needs = (p?.needs ?? []).map((n) => s.tasks.find((t) => t.id === n && t.state === "accepted") ?? die(`${id} waits for ${n}, which is not accepted yet`));
  for (const n of needs) if (existsSync(n.dir) && git(n.dir, "status", "--porcelain").out) die(`${n.id} is accepted but not committed in ${tilde(n.dir)}: ${id} is built on that commit`);
  // The branch is what was accepted; its checkout may have moved on since.
  const tipOf = (n: Task) => {
    if (n.branch === "(detached)") return existsSync(n.dir) ? git(n.dir, "rev-parse", "HEAD").out : die(`the checkout of ${n.id} is gone and it had no branch: task ${id} --base <its commit>`);
    if (!git(s.root, "rev-parse", "--verify", "-q", `${n.branch}^{commit}`).ok) die(`the branch ${n.branch} of ${n.id} is gone: task ${id} --base <where its code is now>`);
    if (existsSync(n.dir) && !git(n.dir, "merge-base", "--is-ancestor", "HEAD", n.branch).ok) die(`${tilde(n.dir)} is at a commit that ${n.branch} does not have: put it on that branch, or task ${id} --base <where the code of ${n.id} is>`);
    return n.branch;
  };
  let dir: string, ours = false;
  if (flags.dir) dir = realpathSync(resolve(flags.dir));
  else {
    const branch = flags.branch ?? `swarm/${id}`, tips = flags.base ? [] : needs.map(tipOf);
    dir = join(dirname(s.root), `${basename(s.root)}-${id}`);
    const p = git(s.root, "worktree", "add", "-b", branch, dir, flags.base ?? tips[0] ?? "HEAD");
    if (!p.ok) die(p.err);
    ours = true;
    for (const [i, tip] of tips.entries()) {
      if (!i || git(dir, "merge-base", "--is-ancestor", tip, "HEAD").ok) continue;
      const m = git(dir, "merge", "--no-edit", "-m", `Merge ${needs[i].id} into ${id}`, tip); if (m.ok) continue;
      git(dir, "merge", "--abort"); git(s.root, "worktree", "remove", "--force", dir); git(s.root, "branch", "-D", branch);
      die(`${needs[i].id} does not merge with ${needs.slice(0, i).map((n) => n.id).join(" and ")}: join them yourself on a branch, then task ${id} --base <that branch>\n${m.err || m.out}`);
    }
  }
  const base = git(dir, "rev-parse", flags.dir && flags.base ? flags.base : "HEAD"), branch = git(dir, "branch", "--show-current").out || "(detached)";
  if (!base.ok) die(`${dir}: ${base.err}`);
  if (flags.dir || flags.base) for (const n of needs) if (!git(dir, "merge-base", "--is-ancestor", n.branch, "HEAD").ok) console.log(`note: ${id} needs ${n.id}, and this checkout does not have the branch ${n.branch}`);
  const t: Task = { id, dir, ours, branch, base: base.out, cpus: flags.cpus, kind: p?.kind, minutes: p?.minutes, round: 1, state: "open", seats: [] };
  let text = readFileSync(join(skill, "references/task.md"), "utf8").replaceAll("<id>", id);
  if (plan && p) {
    const near = beside(plan, id).filter((x) => !["accepted", "dropped"].includes(progress(s)(x)));
    const known: Record<string, string | undefined> = { "Result": p.result, "Why now": p.why, "Yours to change": p.files.map((f) => `\`${f}\``).join(", "), "Someone else's right now": near.map((x) => `${x.id} has ${x.files.map((f) => `\`${f}\``).join(", ")}`).join("; ") || "nothing overlaps", "Start from": p.start, "Prove it with": p.prove, "Out of scope": p.out };
    for (const [label, value] of Object.entries(known)) if (value) text = text.replace(new RegExp(`(\\*\\*${label}:\\*\\* )\\{\\{[^}]*\\}\\}`), (_, a) => a + value);
  }
  writeFileSync(brief(s, t), text); s.tasks.push(t); save(s); return t;
}
function launch(s: Swarm, t: Task, o: Record<string, string>) {
  if (t.state !== "open") die(`${t.id} is ${t.state}`);
  const role: Role = o.review ? "review" : "work", at = t.seats.filter((x) => x.round === t.round && !x.replaced), worked = at.findLast((x) => x.role === "work"), reviewed = at.some((x) => x.role === "review" && report(x).state === "done");
  const author = worked?.vendor, p = planOf(s)?.tasks.find((x) => x.id === t.id), vendor = (o.as ?? (role === "review" ? author && reviewer(author) : author ?? p?.as) ?? die(`--as is one of ${VENDORS.join(" ")}`)) as Vendor;
  if (!VENDORS.includes(vendor)) die(`--as is one of ${VENDORS.join(" ")}`);
  filled(rules(s)); filled(brief(s, t));
  // A cheap model may write a change; judging one takes at least what builds one.
  const kind = p && KINDS.includes(p.kind) ? (role === "review" && ["mechanical", "routine"].includes(p.kind) ? "build" : p.kind) : undefined, same = role === "work" && worked?.vendor === vendor && !o.model && !o.effort && !o.instead;
  const chosen = same ? { model: worked.model, effort: worked.effort } : kind ? pick(kind, vendor, role === "work" && vendor === p?.as ? { model: o.model ?? p.model, effort: o.effort ?? p.effort } : o) : { model: o.model, effort: o.effort };
  let model: string | undefined; try { model = chosen.model && resolveModel(vendor, chosen.model, chosen.effort ?? ""); } catch (e) { die((e as Error).message); }
  let file = o.brief ? realpathSync(resolve(o.brief)) : undefined, round = t.round, earlier: string | undefined;
  const open = o.instead ? at.findLast((x) => x.role === role && report(x).state !== "done") ?? die(`no open ${role} in round ${round} to hand over`) : undefined;
  const kept = open?.report.replace(/\.md$/, `.handed-over-${t.seats.length}.md`);
  // A seat that wrote nothing passes on what it was given itself.
  if (open) { file ??= open.brief; earlier = existsSync(open.report) ? kept : open.earlier; }
  else if (role === "review") {
    if (!worked || report(worked).state !== "done") die(`nothing finished to review in round ${round}`);
    if (author === vendor) console.log(`note: ${vendor} also wrote this change; another vendor catches more`);
  } else if (worked) {
    if (!reviewed && report(worked).state === "done") die(`round ${round} is done and not reviewed: launch --review first`);
    if (!reviewed) die(`round ${round} is still open: resume restarts a dead seat, tell reaches a live one, --instead <why> gives it to another agent`);
    round++;
    if (!file) die(`round ${round} needs --brief: the findings you accepted, with what to do about each`);
    if (round > CAP && !o["over-cap"]) die(`${CAP} rounds are spent on ${t.id}. New findings this late usually mean the design is wrong or the scope too wide: cut it, redesign it, or accept with the gap written down. To go on anyway: --over-cap <why>`);
  }
  if (t.seats.some((x) => x !== open && !x.replaced && x.role === role && x.vendor === vendor && x.round === round)) die(`${vendor} already has the ${role} of round ${round}`);
  // hc takes names of 32: a long id gets a short ending, since two long ids may begin the same.
  const name = role === "work" ? `${t.id}-work` : `${t.id}-review-${vendor}`;
  const seat: Seat = { role, vendor, model, effort: chosen.effort || undefined, round, name: name.length > 32 ? `${t.id}-r-${vendor}` : name, report: join(folder(s), "reports", `${t.id}-r${round}-${role}-${vendor}.md`), brief: file, earlier, at: new Date().toISOString() };
  if (herdr) permissions(vendor); // whatever can fail does so before anything of the old seat is touched
  if (open) { if (existsSync(open.report)) renameSync(open.report, kept!); open.replaced = o.instead; open.report = kept!; }
  // Saved before it starts: when the start fails, or this process dies in it, resume knows what was meant.
  t.seats.push(seat); t.round = round; save(s);
  if (open?.terminal) { const ts = terminals(); if (ts.has(open.terminal)) end(open.terminal, ts); }
  start(s, t, seat, Boolean(open)); save(s);
}

// ---- what past swarms say
const median = (n: number[]) => { const a = [...n].sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : 0; };
const took = (x: Seat) => (existsSync(x.report) ? (statSync(x.report).mtimeMs - Date.parse(x.at)) / 60_000 : 0);
const workOf = (t: Task) => t.seats.filter((x) => x.role === "work" && !x.replaced && report(x).state === "done");
const finished = () => everySwarm().flatMap((s) => s.tasks.filter((t) => t.state === "accepted" && workOf(t).length));
// How far guesses are off: only what has been built can say.
const drift = () => { const n = finished().filter((t) => t.minutes).map((t) => workOf(t).filter((x) => x.round === 1).reduce((a, x) => a + took(x), 0) / t.minutes!); return n.length >= 3 ? median(n) : undefined; };
function stats() {
  const groups = Map.groupBy(finished(), (t) => { const x = workOf(t)[0]; return [t.kind ?? "-", x.vendor, x.ran ?? `${x.model ?? "default"} (not confirmed)`, x.effort ?? "-"].join("  "); });
  if (!groups.size) return console.log("no accepted task yet");
  console.log("kind  agent  model  effort: tasks, median minutes writing, median rounds, blockers and majors in the first review");
  for (const [k, ts] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const serious = ts.flatMap((t) => t.seats.filter((x) => x.role === "review" && x.round === 1 && report(x).state === "done").map((x) => report(x).text.match(/^#+\s*(BLOCKER|MAJOR)\b/gim)?.length ?? 0));
    console.log(`${k}: ${ts.length}, ${median(ts.map((t) => workOf(t).reduce((a, x) => a + took(x), 0))).toFixed(1)} min, ${median(ts.map((t) => t.round))}, ${serious.length ? (serious.reduce((a, n) => a + n, 0) / serious.length).toFixed(1) : "no review"}`);
  }
  const heavy = everySwarm().map((s) => join(folder(s), "runs.jsonl")).filter((f) => existsSync(f)).flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Run)), sum = (k: "ran" | "waited") => Math.round(heavy.reduce((n, x) => n + x[k], 0) / 60);
  if (heavy.length) console.log(`heavy commands: ${heavy.length}, ${sum("ran")} min running, ${sum("waited")} min in the queue`);
  const d = drift(); if (d) console.log(`writing took ${d.toFixed(1)}x the planned minutes`);
}

// ---- commands
function next(t: Task, ts: Map<string, Terminal>): string {
  if (!t.seats.length) return "launch it";
  const running = t.seats.filter((x) => x.round === t.round && !x.replaced && report(x).state !== "done");
  for (const x of running) {
    const st = x.terminal ? ts.get(x.terminal) : undefined, r = report(x).state;
    if (st?.status === "blocked") return `${x.name} waits on a permission or a question: hc read ${x.terminal}`;
    if (st?.status === "error") return `${x.name} hit an error: hc read ${x.terminal}, then launch ${t.id} --as <another vendor> --instead <why> if it is a quota`;
    if (r === "blocked") return `${x.name} is blocked: read ${tilde(x.report)}`;
    if (herdr && !x.terminal) return `${x.name} never started: resume starts it`;
    if (herdr && !(st?.state === "live" && (st.status === "working" || starting(x)))) return `${x.name} stopped without a finished report: hc read ${x.terminal}, then resume`;
  }
  if (running.length) return "wait";
  const reviews = t.seats.filter((x) => x.role === "review" && x.round === t.round);
  if (!reviews.length) return "read its diff, then launch a review by another vendor";
  return `weigh the findings, then ${t.round >= CAP ? "accept, or cut the scope: this is the last round" : "launch the next round with --brief, or accept"}`;
}
function status() {
  const s = current(), ts = terminals();
  console.log(`${s.title} [${s.slug}]  ${tilde(folder(s))}`);
  const b = blanks(rules(s)); if (b.length) console.log(`RULES.md has ${b.length} blanks to fill before the first launch`);
  const plan = planOf(s), heavy = waiting(root), waits = plan?.tasks.filter((t) => progress(s)(t) === "waits") ?? [], ready = plan?.tasks.filter((t) => progress(s)(t) === "ready") ?? [];
  for (const t of s.tasks) {
    const files = existsSync(t.dir) ? new Set([...git(t.dir, "diff", "--name-only", t.base).out.split("\n"), ...git(t.dir, "ls-files", "--others", "--exclude-standard").out.split("\n")].filter(Boolean)).size : 0;
    console.log(`\n${t.id}  ${t.state === "open" ? `round ${t.round} of ${CAP}` : t.state.toUpperCase()}  ${t.branch}  ${files} files changed${t.cpus ? `  cpus ${t.cpus}` : ""}${t.why ? `  (${t.why})` : ""}\n  ${tilde(t.dir)}`);
    for (const x of t.seats) {
      const r = report(x), st = x.terminal ? ts.get(x.terminal) : undefined;
      console.log(`  r${x.round} ${x.role.padEnd(6)} ${x.vendor.padEnd(6)} ${asked(x).padEnd(18)} ${(x.terminal ?? "-").padEnd(6)} ${(st ? (st.state === "live" ? st.status ?? "live" : `ended ${st.reason ?? ""}`.trim()) : "gone").padEnd(9)} report: ${r.state}${r.state === "done" && x.role === "review" ? `, ${findings(r.text)}` : ""}${x.replaced ? `  replaced: ${x.replaced}` : ""}${strayed({ ...x, ran: x.ran ?? (r.state === "done" ? ranModel(t, x) : undefined) }) ? `  RAN ON ANOTHER MODEL: ${x.ran ?? ranModel(t, x)}` : ""}`);
    }
    if (t.state === "open") console.log(`  -> ${next(t, ts)}`);
    else if (t.seats.some((x) => live(x, ts))) console.log("  -> still has a live terminal: accept or drop it again to close it");
  }
  if (ready.length) console.log(`\nready: ${ready.map((t) => t.id).join(", ")}\n  -> launch --ready`);
  if (waits.length) console.log(`\nwaiting: ${waits.map((t) => `${t.id} for ${t.needs.filter((n) => s.tasks.find((x) => x.id === n)?.state !== "accepted").join(" and ")}`).join("; ")}`);
  if (heavy.length) console.log(`\nheavy commands on this machine: ${heavy.map((x) => `${x.owner} ${x.state} ${x.cmd.slice(0, 60)}`).join("; ")}`);
  if (!s.tasks.length && !plan) console.log(`no tasks yet: fill in ${tilde(planFile(s))} and run plan, or add one with task <id>`);
}

if (cmd === "status") status();
else if (cmd === "init") {
  const title = flags.title ?? die("--title is missing"), slug = slugify(flags.slug ?? title) || die("--slug needs letters or digits");
  const s: Swarm = { version: 1, slug, title, root: mainOf(process.cwd()), created: new Date().toISOString(), tasks: [] };
  if (!git(s.root, "rev-parse", "HEAD").ok) die("run it from a git repository with at least one commit");
  if (existsSync(folder(s))) die(`"${slug}" exists: use --swarm ${slug}, or another --slug`);
  for (const d of ["tasks", "reports"]) mkdirSync(join(folder(s), d), { recursive: true });
  writeFileSync(rules(s), readFileSync(join(skill, "references/rules.md"), "utf8").replaceAll("<run>", `bun ${import.meta.path} run`));
  writeFileSync(planFile(s), readFileSync(join(skill, "references/plan.json"), "utf8")); save(s);
  console.log(`fill in ${rules(s)}\nand     ${planFile(s)}\nthen    plan`);
} else if (cmd === "run") {
  if (!command.length) die("run [--load checks|alone] [--cores <n>] [--gb <n>] -- <command>");
  const own = where(), plan = own && planOf(own.s, "quiet"), t = plan?.tasks.find((x) => x.id === own!.t.id), known = t && LOADS.includes(t.load) && t.load !== "light" ? t.load : undefined, load = (flags.load ?? known ?? "checks") as Load;
  if (!LOADS.includes(load)) die(`--load is one of ${LOADS.join(" ")}`);
  if (own && !plan && !flags.load && !unplanned(own.s)) console.error("swarm: plan.json cannot be read right now, so this counts as checks");
  const amount = (name: "cores" | "gb", least: number) => { const n = Number(flags[name] ?? t?.[name] ?? 8); return Number.isFinite(n) && n >= least ? n : die(`--${name} is a number${least ? ` from ${least} up` : ""}, not "${flags[name]}"`); };
  process.exit(await run(root, { owner: own ? own.t.id : "someone", load, cores: amount("cores", 1), gb: amount("gb", 0), cmd: command, log: own && join(folder(own.s), "runs.jsonl") }));
} else if (cmd === "stats") stats();
else if (cmd === "goal") { const s = current(); console.log(goal(s.title, planOf(s, "quiet")?.lang)); }
else if (cmd === "plan") {
  const s = current(), plan = planOf(s, "stop") ?? die(`${tilde(planFile(s))} ${existsSync(planFile(s)) ? `still has blanks: its fields are described in ${join(import.meta.dir, "plan.ts")}` : "is missing"}`), m = machine(), day = schedule(plan, m), tips = hints(plan, day), state = progress(s);
  const waves = Map.groupBy(plan.tasks, (t) => day.slots.get(t.id)!.wave), about = (n: number) => (n < 60 ? `${Math.round(n)} min` : `${Math.floor(n / 60)} h ${String(Math.round(n % 60)).padStart(2, "0")}`);
  console.log(`${plan.tasks.length} tasks, about ${about(day.total)} (${about(day.serial)} one at a time), up to ${day.together} writing at once`);
  for (const [w, list] of [...waves].sort(([a], [b]) => a - b)) { console.log(`\nwave ${w + 1}`); for (const t of list) { const p = pick(t.kind, t.as, t); console.log(`  ${t.id.padEnd(23)} ${`${p.model} ${p.effort}`.padEnd(14)} ${String(t.minutes).padStart(3)} min${t.load === "light" ? "" : ` + ${t.loadMinutes} ${t.load}`}${t.needs.length ? `  needs ${t.needs.join(", ")}` : ""}${state(t) === "waits" ? "" : `  ${state(t)}`}`); } }
  console.log(`\ncritical path: ${day.critical.join(" -> ")}`);
  for (const t of tips) console.log(`hint: ${t}`);
  const d = drift(); if (d) console.log(`your finished tasks took ${d.toFixed(1)}x their guessed minutes: correct these the same way`);
  for (const t of plan.tasks) { const p = pick(t.kind, t.as, t); try { resolveModel(t.as, p.model, p.effort); } catch (e) { console.log(`problem: ${t.id}: ${(e as Error).message}`); process.exitCode = 1; } }
  const f = join(folder(s), "plan.html"); writeFileSync(f, page(s.title, plan, day, tips, state)); console.log(`\n${f}`);
} else {
  const s = ["tell", "pause"].includes(cmd) ? current() : hold(current());
  if (cmd === "task") {
    const t = cut(s, words[0] ?? die("task needs an id")), left = blanks(brief(s, t)).length;
    console.log(`worktree ${t.dir} on ${t.branch}\n${left ? "fill in " : "brief   "} ${brief(s, t)}`);
  } else if (cmd === "launch" && flags.ready) {
    const plan = planOf(s, "stop") ?? die(`no plan yet: fill in ${tilde(planFile(s))} and run plan`), state = progress(s), day = schedule(plan, machine());
    filled(rules(s));
    const writing = () => s.tasks.filter((t) => t.state === "open" && t.seats.some((x) => x.role === "work" && x.round === t.round && !x.replaced && report(x).state !== "done")).length;
    // The longest road first: when seats run out, what waits is what delays nothing.
    const rank = (t: PlanTask) => (day.critical.includes(t.id) ? -1 : day.slots.get(t.id)!.start), ready = plan.tasks.filter((t) => state(t) === "ready" || (state(t) === "open" && !taskOf(s, t.id).seats.length)).sort((a, b) => rank(a) - rank(b));
    if (!ready.length) console.log("nothing is ready: accept what the next tasks wait for");
    for (const p of ready) {
      if (writing() >= plan.seats) { console.log(`${p.id}: held, ${plan.seats} are writing already`); continue; }
      several = true;
      try {
        const t = s.tasks.find((x) => x.id === p.id) ?? cut(s, p.id), left = blanks(brief(s, t));
        if (left.length) console.log(`${p.id}: held, ${tilde(brief(s, t))} still has blanks: ${left.join(" · ")}`); else launch(s, t, {});
      } catch (e) { if (!(e instanceof Stop)) throw e; console.log(`${p.id}: not launched, ${e.message}`); process.exitCode = 1; }
      several = false;
    }
  } else if (cmd === "launch") launch(s, taskOf(s), flags);
  else if (cmd === "tell" || cmd === "pause") {
    const all = cmd === "pause" || words[0] === "all", text = cmd === "pause" ? 'The machine is about to stop. Finish the step you are in, start nothing new, and leave the files as they are. Write your report now with "Status: partial" on the first line: what is done, what is half done and in which files, and the next step. Then stop.' : words.slice(1).join(" ");
    if (!text) die("tell <id|all> <words>");
    const ts = terminals(), targets = (all ? s.tasks.filter((t) => t.state === "open") : [taskOf(s)]).flatMap((t) => t.seats.filter((x) => live(x, ts) && report(x).state !== "done"));
    const once = [...new Map(targets.map((x) => [x.terminal, x])).values()];
    if (!once.length) console.log("no live seat with work open");
    for (const x of once) { const p = sh("hc", "send", x.terminal!, text); console.log(`${x.name} (${x.terminal}): ${p.ok ? "sent" : `NOT sent: ${p.err || p.out}`}`); }
  } else if (cmd === "resume") {
    if (!herdr) die("outside Herdr the seats are your own subagents: launch them again yourself");
    const ts = terminals();
    let n = 0;
    for (const t of s.tasks.filter((x) => x.state === "open")) for (const x of t.seats.filter((y) => y.round === t.round && !y.replaced)) {
      const r = report(x).state, st = x.terminal ? ts.get(x.terminal) : undefined;
      if (r === "done" || r === "blocked" || (st?.state === "live" && (starting(x) || (st.status !== "idle" && st.status !== "done")))) continue;
      x.at = new Date().toISOString(); start(s, t, x, true); save(s); n++;
    }
    console.log(n ? `${n} seats restarted` : "nothing to resume");
  } else if (cmd === "accept" || cmd === "drop") {
    const t = taskOf(s);
    if (cmd === "accept" && t.state === "open" && !flags.unreviewed && !t.seats.some((x) => x.role === "review" && x.round === t.round && report(x).state === "done")) die(`round ${t.round} of ${t.id} has no finished review: launch --review, or --unreviewed <why>`);
    t.state = cmd === "accept" ? "accepted" : "dropped"; t.why = flags.unreviewed ? `unreviewed: ${flags.unreviewed}` : flags.why ?? (cmd === "drop" ? die("--why is missing") : undefined);
    for (const x of t.seats) x.ran ??= ranModel(t, x);
    close(t); save(s);
    const ready = planOf(s)?.tasks.filter((x) => progress(s)(x) === "ready") ?? [];
    const dirty = git(t.dir, "status", "--porcelain").out.split("\n").filter(Boolean).length;
    console.log(`${t.id} ${t.state}, terminals closed${dirty ? `; ${dirty} files in ${tilde(t.dir)} are not committed yet: that is yours to do` : ""}${ready.length ? `\nready now: ${ready.map((x) => x.id).join(", ")}${dirty ? ", once that is committed" : ""}` : ""}`);
  } else if (cmd === "clean") {
    for (const t of s.tasks.filter((x) => x.state !== "open")) {
      const tmp = join(scratch, s.slug, t.id);
      rmSync(tmp, { recursive: true, force: true });
      if (!t.ours || !existsSync(t.dir)) continue;
      const p = git(s.root, "worktree", "remove", t.dir);
      console.log(p.ok ? `${t.id}: worktree removed, branch ${t.branch} kept` : `${t.id}: kept ${tilde(t.dir)} (${p.err.split("\n")[0]})`);
    }
    const left = planOf(s)?.tasks.filter((t) => ["ready", "waits"].includes(progress(s)(t))) ?? [];
    if (left.length) console.log(`the plan still has ${left.map((t) => t.id).join(", ")}: build them, or take them out of plan.json`);
    else if (s.tasks.length && s.tasks.every((t) => t.state !== "open" && !(t.ours && existsSync(t.dir)))) { s.closed = new Date().toISOString(); save(s); console.log(`${s.slug} closed; briefs and reports stay in ${tilde(folder(s))}`); }
  }
}
