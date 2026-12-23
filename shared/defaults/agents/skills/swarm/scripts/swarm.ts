#!/usr/bin/env bun
// Swarm kit: the mechanical part of leading several agents. It cuts a worktree per task, launches each seat
// with your permissions, its own CPUs and its own scratch folder, counts rounds, finds dead seats and cleans up.
// Briefs and reports are files, so a restart loses a process and never the work.
//
//   swarm.ts status                       every task, its round, its seats and the next move (always run first)
//   swarm.ts init --title <t> [--slug <s>]       the run folder, with RULES.md to fill in
//   swarm.ts task <id> [--base <ref>] [--branch <b>] [--dir <existing checkout>] [--cpus 8-15]
//                                         a worktree and tasks/<id>.md to fill in. The id says what it does: proxy-dns, not t3
//   swarm.ts launch <id> --as claude|codex|agy [--review] [--model <m>] [--brief <md>] [--over-cap <why>]
//                                         work, or a review of it. After a review, launching work again is the next
//                                         round and needs --brief: the findings you accepted, in your words
//   swarm.ts tell <id|all> <words>        a message to the live seats
//   swarm.ts pause                        asks every live seat to stop at a safe point and write a partial report
//   swarm.ts resume                       restarts every seat that stopped without a finished report
//   swarm.ts accept <id> [--unreviewed <why>]    done: closes its terminals
//   swarm.ts drop <id> --why <reason>
//   swarm.ts clean                        removes worktrees and scratch of accepted and dropped tasks; git refuses a
//                                         worktree with uncommitted work, and branches stay
//
// Outside the Herdr app (no HC_TERMINAL_ID) launch prints the prompt for one of your own subagents instead.
// Env: TAKASHI_STATE_DIR (default ${XDG_STATE_HOME:-~/.local/state}/takashi), XDG_CACHE_HOME for scratch.
// `--swarm <slug>` picks a run when several are open here.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const CAP = 3;
const VENDORS = ["claude", "codex", "agy"] as const;
type Vendor = (typeof VENDORS)[number];
type Role = "work" | "review";
type Seat = { role: Role; vendor: Vendor; model?: string; round: number; name: string; terminal?: string; report: string; brief?: string; at: string };
type Task = { id: string; dir: string; ours: boolean; branch: string; base: string; cpus?: string; round: number; state: "open" | "accepted" | "dropped"; why?: string; seats: Seat[] };
type Swarm = { version: 1; slug: string; title: string; root: string; created: string; closed?: string; tasks: Task[] };

const home = homedir(), skill = join(import.meta.dir, "..");
const root = join(process.env.TAKASHI_STATE_DIR || join(process.env.XDG_STATE_HOME || join(home, ".local/state"), "takashi"), "swarm");
const scratch = join(process.env.XDG_CACHE_HOME || join(home, ".cache"), "takashi/swarm");
const die = (msg: string): never => { console.error(`swarm: ${msg}`); process.exit(1); };
const tilde = (s: string) => s.replaceAll(home, "~");
const slugify = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-$/, "");
const sh = (...cmd: string[]) => { const p = Bun.spawnSync(cmd); return { ok: p.exitCode === 0, out: p.stdout.toString().trimEnd(), err: p.stderr.toString().trim() }; };
const git = (dir: string, ...args: string[]) => sh("git", "-C", dir, ...args);
const herdr = Boolean(process.env.HC_TERMINAL_ID);

// ---- arguments
const [cmd = "status", ...argv] = process.argv.slice(2);
const KNOWN: Record<string, string[]> = {
  status: [], init: ["title", "slug"], task: ["base", "branch", "dir", "cpus"], launch: ["as", "review", "model", "brief", "over-cap"],
  tell: [], pause: [], resume: [], accept: ["unreviewed"], drop: ["why"], clean: [],
};
if (!KNOWN[cmd]) die(`no command "${cmd}": the header of this file lists them`);
const flags: Record<string, string> = {}, words: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith("--")) { words.push(argv[i]); continue; }
  const name = argv[i].slice(2);
  if (name !== "swarm" && !KNOWN[cmd].includes(name)) die(`${cmd} has no flag --${name}`);
  flags[name] = name === "review" ? "yes" : argv[++i] ?? die(`--${name} needs a value`);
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
const taskOf = (s: Swarm, id = words[0]) => s.tasks.find((t) => t.id === id) ?? die(`no task "${id ?? ""}": ${s.tasks.map((t) => t.id).join(", ") || "none yet"}`);
const brief = (s: Swarm, t: Task) => join(folder(s), "tasks", `${t.id}.md`);
const rules = (s: Swarm) => join(folder(s), "RULES.md");
const blanks = (file: string) => (existsSync(file) ? [...readFileSync(file, "utf8").matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1].trim()) : die(`${tilde(file)} is missing`));
const filled = (file: string) => { const b = blanks(file); if (b.length) die(`${tilde(file)} still has blanks: ${b.slice(0, 4).join(" · ")}${b.length > 4 ? ` · +${b.length - 4}` : ""}`); };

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

// A seat inherits the lead's permissions, no more and no fewer: council's script reads the live mode.
function permissions(vendor: Vendor): string[] {
  const script = join(skill, "../council/scripts/judge-mode.sh");
  if (!existsSync(script)) die("the council skill is not installed beside this one: its scripts/judge-mode.sh says which permissions a seat gets");
  const p = sh("bash", script, vendor);
  return p.ok ? p.out.split(" ").filter(Boolean) : die(`judge-mode.sh failed: ${p.err}`);
}
function argvOf(s: Swarm, t: Task, seat: Seat, prompt: string): string[] {
  const tmp = join(scratch, s.slug, t.id), model = seat.model ? ["--model", seat.model] : [], add = ["--add-dir", folder(s), "--add-dir", tmp];
  mkdirSync(tmp, { recursive: true });
  const pin = t.cpus && process.platform === "linux" ? ["taskset", "-c", t.cpus] : [];
  // claude asks a person to trust each --add-dir in every new session, so it gets rules for the same folders instead.
  // --allowedTools takes every word up to the next flag: the permission flags must follow it.
  const allow = ["--allowedTools", `Read(/${folder(s)}/**)`, `Edit(/${join(folder(s), "reports")}/**)`, `Read(/${tmp}/**)`, `Edit(/${tmp}/**)`];
  const agent = { claude: ["claude", ...allow, ...permissions("claude"), ...model, prompt], codex: ["codex", "--no-daemon", ...add, ...permissions("codex"), ...model, prompt], agy: ["agy", ...add, ...permissions("agy"), ...model, "-i", prompt] }[seat.vendor];
  return ["env", `TMPDIR=${tmp}`, `GOTMPDIR=${tmp}`, ...pin, ...agent];
}
function promptOf(s: Swarm, t: Task, seat: Seat, again = false) {
  const lead = `You are ${seat.name}, one of several agents on "${s.title}". Read ${rules(s)} first, then ${brief(s, t)}.`;
  const cont = again ? ` An earlier run of this same task stopped halfway: read \`git status\`, \`git diff\` and ${seat.report} if it exists, and continue from there instead of starting over.` : "";
  const end = ` Write your report to ${seat.report} in the shape RULES.md gives, then stop.`;
  return seat.role === "review"
    ? `${lead} You are the reviewer of round ${seat.round}: follow the Reviewer section. The change is in ${t.dir}: \`git diff ${t.base}\` plus untracked files. Read-only.${seat.brief ? ` Also read ${seat.brief}.` : ""}${cont}${end}`
    : `${lead} Work only in ${t.dir}.${seat.round > 1 ? ` This is round ${seat.round}: do what ${seat.brief} says, on top of what is already there.` : ""}${cont}${end}`;
}
function start(s: Swarm, t: Task, seat: Seat, again = false) {
  const prompt = promptOf(s, t, seat, again);
  if (!herdr) { console.log(`not inside Herdr: give this prompt to one of your own subagents\n\n${prompt}`); return; }
  const ts = terminals(), prior = t.seats.findLast((o) => o !== seat && o.role === seat.role && o.vendor === seat.vendor && live(o, ts)) ?? (live(seat, ts) ? seat : undefined);
  if (prior) {
    const p = sh("hc", "send", prior.terminal!, prompt);
    if (!p.ok) die(`hc send ${prior.terminal} failed: ${p.err || p.out}`);
    seat.terminal = prior.terminal; seat.name = prior.name;
    return console.log(`${seat.name} (${seat.terminal}): round ${seat.round} sent to the running seat`);
  }
  // A finished terminal keeps its name until it is removed.
  for (const old of t.seats) if (old.name === seat.name && old.terminal && ts.get(old.terminal)?.state === "finished") sh("hc", "rm", old.terminal);
  const p = sh("hc", "run", "--bg", "--name", seat.name, "--cwd", t.dir, "--", ...argvOf(s, t, seat, prompt));
  if (!p.ok) die(`hc run failed: ${p.err || p.out}`);
  seat.terminal = JSON.parse(p.out).address;
  console.log(`${seat.name} (${seat.terminal}): ${seat.role} round ${seat.round} started`);
}
const close = (t: Task) => { const ts = terminals(); for (const id of new Set(t.seats.map((x) => x.terminal).filter(Boolean) as string[])) { if (!ts.has(id)) continue; if (ts.get(id)!.state === "live") sh("hc", "kill", id); sh("hc", "rm", id); } };

// ---- commands
function next(t: Task, ts: Map<string, Terminal>): string {
  if (!t.seats.length) return "launch it";
  const running = t.seats.filter((x) => x.round === t.round && report(x).state !== "done");
  for (const x of running) {
    const st = x.terminal ? ts.get(x.terminal) : undefined, r = report(x).state;
    if (st?.status === "blocked") return `${x.name} waits on a permission or a question: hc read ${x.terminal}`;
    if (st?.status === "error") return `${x.name} hit an error: hc read ${x.terminal}, then relaunch with another vendor if it is a quota`;
    if (r === "blocked") return `${x.name} is blocked: read ${tilde(x.report)}`;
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
  for (const t of s.tasks) {
    const files = existsSync(t.dir) ? new Set([...git(t.dir, "diff", "--name-only", t.base).out.split("\n"), ...git(t.dir, "ls-files", "--others", "--exclude-standard").out.split("\n")].filter(Boolean)).size : 0;
    console.log(`\n${t.id}  ${t.state === "open" ? `round ${t.round} of ${CAP}` : t.state.toUpperCase()}  ${t.branch}  ${files} files changed${t.cpus ? `  cpus ${t.cpus}` : ""}${t.why ? `  (${t.why})` : ""}\n  ${tilde(t.dir)}`);
    for (const x of t.seats) {
      const r = report(x), st = x.terminal ? ts.get(x.terminal) : undefined;
      console.log(`  r${x.round} ${x.role.padEnd(6)} ${x.vendor.padEnd(6)} ${(x.terminal ?? "-").padEnd(6)} ${(st ? (st.state === "live" ? st.status ?? "live" : `ended ${st.reason ?? ""}`.trim()) : "gone").padEnd(9)} report: ${r.state}${r.state === "done" && x.role === "review" ? `, ${findings(r.text)}` : ""}`);
    }
    if (t.state === "open") console.log(`  -> ${next(t, ts)}`);
    else if (t.seats.some((x) => live(x, ts))) console.log("  -> still has a live terminal: accept or drop it again to close it");
  }
  if (!s.tasks.length) console.log("no tasks yet: add one with task <id>");
}

if (cmd === "status") status();
else if (cmd === "init") {
  const title = flags.title ?? die("--title is missing"), slug = slugify(flags.slug ?? title) || die("--slug needs letters or digits");
  const s: Swarm = { version: 1, slug, title, root: mainOf(process.cwd()), created: new Date().toISOString(), tasks: [] };
  if (!git(s.root, "rev-parse", "HEAD").ok) die("run it from a git repository with at least one commit");
  if (existsSync(folder(s))) die(`"${slug}" exists: use --swarm ${slug}, or another --slug`);
  for (const d of ["tasks", "reports"]) mkdirSync(join(folder(s), d), { recursive: true });
  copyFileSync(join(skill, "references/rules.md"), rules(s)); save(s);
  console.log(`fill in ${rules(s)}\nthen     task <id>`);
} else {
  const s = current();
  if (cmd === "task") {
    const id = words[0] ?? die("task needs an id");
    if (!/^[a-z][a-z0-9-]{2,22}$/.test(id) || !/[a-z]{3}/.test(id)) die(`"${id}": 3 to 23 of a-z 0-9 -, and a name a person can tell apart, like proxy-dns`);
    if (s.tasks.some((t) => t.id === id)) die(`"${id}" exists`);
    if (flags.cpus && !/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(flags.cpus)) die("--cpus is a list like 8-15 or 0,2,4");
    let dir: string, ours = false;
    if (flags.dir) dir = realpathSync(resolve(flags.dir));
    else {
      dir = join(dirname(s.root), `${basename(s.root)}-${id}`);
      const p = git(s.root, "worktree", "add", "-b", flags.branch ?? `swarm/${id}`, dir, flags.base ?? "HEAD");
      if (!p.ok) die(p.err);
      ours = true;
    }
    const base = git(dir, "rev-parse", flags.dir && flags.base ? flags.base : "HEAD"), branch = git(dir, "branch", "--show-current").out || "(detached)";
    if (!base.ok) die(`${dir}: ${base.err}`);
    const t: Task = { id, dir, ours, branch, base: base.out, cpus: flags.cpus, round: 1, state: "open", seats: [] };
    writeFileSync(brief(s, t), readFileSync(join(skill, "references/task.md"), "utf8").replaceAll("<id>", id));
    s.tasks.push(t); save(s); console.log(`worktree ${dir} on ${branch}\nfill in  ${brief(s, t)}`);
  } else if (cmd === "launch") {
    const t = taskOf(s), vendor = flags.as as Vendor, role: Role = flags.review ? "review" : "work";
    if (!VENDORS.includes(vendor)) die(`--as is one of ${VENDORS.join(" ")}`);
    if (t.state !== "open") die(`${t.id} is ${t.state}`);
    filled(rules(s)); filled(brief(s, t));
    const at = t.seats.filter((x) => x.round === t.round), worked = at.findLast((x) => x.role === "work"), reviewed = at.some((x) => x.role === "review" && report(x).state === "done");
    const file = flags.brief ? realpathSync(resolve(flags.brief)) : undefined;
    let round = t.round;
    if (role === "review") {
      if (!worked || report(worked).state !== "done") die(`nothing finished to review in round ${round}`);
      if (worked?.vendor === vendor) console.log(`note: ${vendor} also wrote this change; another vendor catches more`);
    } else if (worked) {
      if (!reviewed && report(worked).state === "done") die(`round ${round} is done and not reviewed: launch --review first`);
      if (!reviewed) die(`round ${round} is still open: resume restarts a dead seat, tell reaches a live one`);
      round++;
      if (!file) die(`round ${round} needs --brief: the findings you accepted, with what to do about each`);
      if (round > CAP && !flags["over-cap"]) die(`${CAP} rounds are spent on ${t.id}. New findings this late usually mean the design is wrong or the scope too wide: cut it, redesign it, or accept with the gap written down. To go on anyway: --over-cap <why>`);
    }
    const seat: Seat = { role, vendor, model: flags.model, round, name: `${t.id}-${role === "work" ? "work" : `review-${vendor}`}`.slice(0, 32), report: join(folder(s), "reports", `${t.id}-r${round}-${role}-${vendor}.md`), brief: file, at: new Date().toISOString() };
    if (at.some((x) => x.role === role && x.vendor === vendor && x.round === round)) die(`${vendor} already has the ${role} of round ${round}`);
    t.seats.push(seat); start(s, t, seat); t.round = round; save(s);
  } else if (cmd === "tell" || cmd === "pause") {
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
    for (const t of s.tasks.filter((x) => x.state === "open")) for (const x of t.seats.filter((y) => y.round === t.round)) {
      const r = report(x).state, st = x.terminal ? ts.get(x.terminal) : undefined;
      if (r === "done" || r === "blocked" || (st?.state === "live" && (starting(x) || (st.status !== "idle" && st.status !== "done")))) continue;
      x.at = new Date().toISOString(); start(s, t, x, true); save(s); n++;
    }
    console.log(n ? `${n} seats restarted` : "nothing to resume");
  } else if (cmd === "accept" || cmd === "drop") {
    const t = taskOf(s);
    if (cmd === "accept" && t.state === "open" && !flags.unreviewed && !t.seats.some((x) => x.role === "review" && x.round === t.round && report(x).state === "done")) die(`round ${t.round} of ${t.id} has no finished review: launch --review, or --unreviewed <why>`);
    t.state = cmd === "accept" ? "accepted" : "dropped"; t.why = flags.unreviewed ? `unreviewed: ${flags.unreviewed}` : flags.why ?? (cmd === "drop" ? die("--why is missing") : undefined);
    close(t); save(s);
    const dirty = git(t.dir, "status", "--porcelain").out.split("\n").filter(Boolean).length;
    console.log(`${t.id} ${t.state}, terminals closed${dirty ? `; ${dirty} files in ${tilde(t.dir)} are not committed yet: that is yours to do` : ""}`);
  } else if (cmd === "clean") {
    for (const t of s.tasks.filter((x) => x.state !== "open")) {
      const tmp = join(scratch, s.slug, t.id);
      rmSync(tmp, { recursive: true, force: true });
      if (!t.ours || !existsSync(t.dir)) continue;
      const p = git(s.root, "worktree", "remove", t.dir);
      console.log(p.ok ? `${t.id}: worktree removed, branch ${t.branch} kept` : `${t.id}: kept ${tilde(t.dir)} (${p.err.split("\n")[0]})`);
    }
    if (s.tasks.length && s.tasks.every((t) => t.state !== "open" && !(t.ours && existsSync(t.dir)))) { s.closed = new Date().toISOString(); save(s); console.log(`${s.slug} closed; briefs and reports stay in ${tilde(folder(s))}`); }
  }
}
