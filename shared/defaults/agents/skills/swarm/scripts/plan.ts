// The plan of a swarm: a graph of tasks. This file checks it, works out what can run together and how long it
// takes, and picks a model per task. swarm.ts prints and launches it; page.ts draws it.
//
// plan.json  { lang, seats, review, read, tasks: [{ id, result, needs, files, kind, as, minutes, load, loadMinutes,
//              cores, gb, model, effort, why, start, prove, out }] }
//   needs        ids whose accepted code this task is built on
//   files        paths or globs (* ** ? {a,b}) it may change. A path also stands for everything inside it, and brackets
//                are plain characters, as in app/[id]. Two tasks that could run together never share one
//   kind         mechanical | routine | build | screen | hard: picks model and effort from references/models.json
//   as           claude | codex | agy. model and effort override what kind picks
//   minutes      writing time of the agent, a guess
//   load         light (default) | checks | alone: the heaviest command that proves it. loadMinutes: how long that runs;
//                cores and gb: what it takes (8 and 8 when missing)
//   why start prove out    fill the brief: why now, where to start, the red check, what to leave alone
//   seats        agents writing at once (6). review, read: minutes of a review, and of the lead reading one diff (5, 3)
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";

export const VENDORS = ["claude", "codex", "agy"] as const, KINDS = ["mechanical", "routine", "build", "screen", "hard"] as const, LOADS = ["light", "checks", "alone"] as const;
export type Vendor = (typeof VENDORS)[number];
export type Kind = (typeof KINDS)[number];
export type Load = (typeof LOADS)[number];
export type PlanTask = { id: string; result: string; needs: string[]; files: string[]; kind: Kind; as: Vendor; minutes: number; load: Load; loadMinutes: number; cores: number; gb: number; model?: string; effort?: string; why?: string; start?: string; prove?: string; out?: string };
export type Plan = { lang: string; seats: number; review: number; read: number; tasks: PlanTask[] };
export type Slot = { id: string; wave: number; start: number; write: number; wait: number; run: number; done: number };
export type Schedule = { slots: Map<string, Slot>; critical: string[]; total: number; serial: number; together: number; reading: number };

export const ID = /^[a-z][a-z0-9-]{2,22}$/;
export const goodId = (id: string) => ID.test(id) && /[a-z]{3}/.test(id);

// ---- files: could these two patterns name the same file?
const spread = (p: string): string[] => { const m = p.match(/\{([^{}]*)\}/); return m ? m[1].split(",").flatMap((x) => spread(p.slice(0, m.index) + x + p.slice(m.index! + m[0].length))) : [p]; };
// As folder names. Without a wildcard, a path may be a folder, so it stands for what is inside too.
function parts(p: string) {
  const clean = posix.normalize(p), names = clean.split("/").filter((x) => x && x !== ".");
  return clean.endsWith("/") || !/[*?]/.test(clean) ? [...names, "**"] : names;
}
function sameName(a: string, b: string) {
  if (a === b) return true;
  const [x, y] = [a, b].map((v) => (/[*?]/.test(v) ? new Bun.Glob(v.replace(/[[\]{}!\\]/g, "\\$&")) : undefined));
  if (!x && !y) return false;
  if (!x || !y) return (x ?? y)!.match(x ? b : a);
  // Two wildcards: apart only when their fixed ends cannot belong to one name, like *.ts and *.css.
  const [p, q] = [a, b].map((v) => v.split(/[*?]/)), starts = [p[0], q[0]], ends = [p.at(-1)!, q.at(-1)!];
  return (starts[0].startsWith(starts[1]) || starts[1].startsWith(starts[0])) && (ends[0].endsWith(ends[1]) || ends[1].endsWith(ends[0]));
}
function meet(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return [...a, ...b].every((x) => x === "**");
  if (a[0] === "**") return meet(a.slice(1), b) || meet(a, b.slice(1));
  return b[0] === "**" ? meet(b, a) : sameName(a[0], b[0]) && meet(a.slice(1), b.slice(1));
}
export const overlap = (a: string, b: string) => spread(a).some((x) => spread(b).some((y) => meet(parts(x), parts(y))));

// ---- reading it: every problem at once, so one edit can fix them all
export function parse(text: string): { plan: Plan; problems: string[] } {
  const raw = JSON.parse(text), problems: string[] = [];
  // What is wrong is reported and replaced, so whoever only reads the plan of a running swarm can go on.
  const number = (of: any, key: string, fallback: number, least = 0) => { const v = of[key]; if (v === undefined) return fallback; if (typeof v === "number" && v >= least) return v; problems.push(`${of.id ?? "plan"}: ${key} is a number${least ? ` from ${least} up` : ""}, not ${JSON.stringify(v)}`); return fallback; };
  const names = (of: any, key: string): string[] => { const v = of[key] ?? []; if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v; problems.push(`${of.id}: ${key} is a list of texts`); return []; };
  const tasks: PlanTask[] = (raw.tasks ?? []).map((t: any) => ({ ...t, needs: names(t, "needs"), files: names(t, "files"), kind: t.kind ?? "build", load: t.load ?? "light", minutes: number(t, "minutes", 0), loadMinutes: number(t, "loadMinutes", 3) * (t.load && t.load !== "light" ? 1 : 0), cores: number(t, "cores", 8, 1), gb: number(t, "gb", 8) }));
  const plan: Plan = { lang: raw.lang ?? "pt", seats: number(raw, "seats", 6) || 6, review: number(raw, "review", 5), read: number(raw, "read", 3), tasks };
  if (!tasks.length) problems.push("the plan has no tasks");
  const ids = new Set<string>(), one = (what: string, list: readonly string[], v: string, id: string) => { if (!list.includes(v)) problems.push(`${id}: ${what} is one of ${list.join(" ")}, not "${v}"`); };
  for (const t of tasks) {
    if (!goodId(t.id ?? "")) problems.push(`"${t.id}": an id is 3 to 23 of a-z 0-9 -, and a name a person can tell apart, like proxy-dns`);
    if (ids.has(t.id)) problems.push(`${t.id}: there are two`);
    ids.add(t.id);
    if (!t.result) problems.push(`${t.id}: result is missing`);
    if (!t.files.length) problems.push(`${t.id}: files is empty, so nothing can be said to run beside it`);
    if (!t.minutes) problems.push(`${t.id}: minutes is missing`);
    one("kind", KINDS, t.kind, t.id); one("load", LOADS, t.load, t.id); one("as", VENDORS, t.as, t.id);
  }
  for (const t of tasks) for (const n of t.needs) if (!ids.has(n)) problems.push(`${t.id}: needs "${n}", which is not in the plan`);
  if (problems.length) return { plan, problems };
  const loop = cycle(tasks); if (loop) problems.push(`these wait for each other: ${loop.join(" -> ")}`);
  else {
    const before = ancestors(tasks);
    tasks.forEach((a, i) => tasks.slice(i + 1).forEach((b) => {
      if (before.get(a.id)!.has(b.id) || before.get(b.id)!.has(a.id)) return;
      const shared = a.files.flatMap((x) => b.files.filter((y) => overlap(x, y)).map((y) => (x === y ? x : `${x} and ${y}`)));
      if (shared.length) problems.push(`${a.id} and ${b.id} could run together and both change ${shared[0]}: make one need the other, or cut the file's part out`);
    }));
  }
  return { plan, problems };
}
function cycle(tasks: PlanTask[]): string[] | undefined {
  const by = new Map(tasks.map((t) => [t.id, t])), done = new Set<string>();
  const walk = (id: string, path: string[]): string[] | undefined => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id)) return;
    for (const n of by.get(id)!.needs) { const found = walk(n, [...path, id]); if (found) return found; }
    done.add(id);
  };
  for (const t of tasks) { const found = walk(t.id, []); if (found) return found; }
}
function ancestors(tasks: PlanTask[]) {
  const by = new Map(tasks.map((t) => [t.id, t])), all = new Map<string, Set<string>>();
  const of = (id: string): Set<string> => { let s = all.get(id); if (!s) { s = new Set(by.get(id)!.needs.flatMap((n) => [n, ...of(n)])); all.set(id, s); } return s; };
  tasks.forEach((t) => of(t.id)); return all;
}

// Tasks with no path between them: the ones that may be running at the same time.
export function beside(plan: Plan, id: string) { const up = ancestors(plan.tasks); return plan.tasks.filter((t) => t.id !== id && !up.get(id)!.has(t.id) && !up.get(t.id)!.has(id)); }

// ---- time: the day played forward. Writing is limited by seats, heavy commands by the machine, reading by one lead
export function schedule(plan: Plan, machine: { cores: number; gb: number }): Schedule {
  const { tasks } = plan, by = new Map(tasks.map((t) => [t.id, t])), length = (t: PlanTask) => t.minutes + t.loadMinutes + plan.review + plan.read;
  const waves = new Map<string, number>(), wave = (id: string): number => { let w = waves.get(id); if (w === undefined) { w = Math.max(-1, ...by.get(id)!.needs.map(wave)) + 1; waves.set(id, w); } return w; };
  const after = new Map(tasks.map((t) => [t.id, tasks.filter((x) => x.needs.includes(t.id))])), tails = new Map<string, number>();
  const tail = (t: PlanTask): number => { let n = tails.get(t.id); if (n === undefined) { n = length(t) + Math.max(0, ...after.get(t.id)!.map(tail)); tails.set(t.id, n); } return n; };
  const slots = new Map<string, Slot>(), state = new Map<string, "todo" | "write" | "queue" | "run" | "review" | "unread" | "read" | "done">(tasks.map((t) => [t.id, "todo"])), until = new Map<string, number>(), queue: string[] = [], reading: string[] = [];
  let now = 0, lead: string | undefined, together = 0;
  const fits = (t: PlanTask) => { const on = tasks.filter((x) => state.get(x.id) === "run"); return t.load === "alone" ? !on.length : !on.some((x) => x.load === "alone") && (!on.length || (on.reduce((n, x) => n + x.cores, t.cores) <= machine.cores && on.reduce((n, x) => n + x.gb, t.gb) <= machine.gb)); };
  const set = (id: string, s: "write" | "run" | "review" | "read", minutes: number) => { state.set(id, s); until.set(id, now + minutes); };
  while ([...state.values()].some((s) => s !== "done")) {
    for (const t of tasks.filter((x) => state.get(x.id) === "todo" && x.needs.every((n) => state.get(n) === "done")).sort((a, b) => tail(b) - tail(a))) {
      if (tasks.filter((x) => ["write", "queue", "run"].includes(state.get(x.id)!)).length >= plan.seats) break;
      slots.set(t.id, { id: t.id, wave: wave(t.id), start: now, write: t.minutes, wait: 0, run: t.loadMinutes, done: 0 }); set(t.id, "write", t.minutes);
    }
    while (queue.length && fits(by.get(queue[0])!)) { const t = by.get(queue.shift()!)!, s = slots.get(t.id)!; s.wait = now - s.start - s.write; set(t.id, "run", t.loadMinutes); }
    if (!lead && reading.length) { lead = reading.shift()!; set(lead, "read", plan.read); }
    together = Math.max(together, tasks.filter((x) => state.get(x.id) === "write").length);
    now = Math.min(...tasks.filter((t) => ["write", "run", "review", "read"].includes(state.get(t.id)!)).map((t) => until.get(t.id)!));
    for (const t of tasks) {
      const s = state.get(t.id)!; if (!["write", "run", "review", "read"].includes(s) || until.get(t.id)! > now) continue;
      if (s === "write" && t.load !== "light") { state.set(t.id, "queue"); queue.push(t.id); }
      else if (s === "write" || s === "run") set(t.id, "review", plan.review);
      else if (s === "review") { state.set(t.id, "unread"); reading.push(t.id); }
      else { state.set(t.id, "done"); slots.get(t.id)!.done = now; lead = undefined; }
    }
  }
  // The longest chain of needs: the only place where a faster task makes the whole thing end sooner.
  const critical: string[] = []; let at: PlanTask | undefined = [...tasks].sort((a, b) => tail(b) - tail(a))[0];
  while (at) { critical.push(at.id); at = after.get(at.id)!.toSorted((a, b) => tail(b) - tail(a))[0]; }
  return { slots, critical, total: now, serial: tasks.reduce((n, t) => n + length(t), 0), together, reading: tasks.length * plan.read };
}

// Where the shape of the graph costs time. Hints for the lead, never a refusal.
export function hints(plan: Plan, s: Schedule): string[] {
  const out: string[] = [], { tasks } = plan;
  for (const t of tasks) { const waiting = tasks.filter((x) => x.needs.includes(t.id)); if (waiting.length >= 2 && t.minutes >= 15) out.push(`${waiting.map((x) => x.id).join(", ")} wait ${t.minutes} min for ${t.id}. If they only need what it agrees to (types, a signature, a file format), make that a short task of its own`); }
  for (const id of s.critical) { const t = tasks.find((x) => x.id === id)!; if (t.kind === "routine" && tasks.some((x) => x.needs.includes(id))) out.push(`${id} is on the critical path as routine: a second round there delays everything after it, so consider build`); }
  const alone = tasks.filter((t) => t.load === "alone"); if (alone.length > 1) out.push(`${alone.map((t) => t.id).join(", ")} each need the machine to themselves: one task that measures everything at the end costs one quiet window`);
  const held = [...s.slots.values()].filter((x) => x.wait >= 5); if (held.length) out.push(`${held.map((x) => `${x.id} ${Math.round(x.wait)} min`).join(", ")} waiting for the machine: prove with a narrower command, or lower cores`);
  if (s.reading > s.total * 0.5) out.push(`you would spend ${s.reading} of ${Math.round(s.total)} minutes reading diffs: fewer, larger tasks may end sooner`);
  const spread = new Map<string, number>(); for (const t of tasks) spread.set(t.as, (spread.get(t.as) ?? 0) + 1); if (tasks.length >= 4 && spread.size === 1) out.push(`every task runs on ${tasks[0].as}, on one quota`);
  return out;
}

// ---- who does it
const table = JSON.parse(readFileSync(join(import.meta.dir, "../references/models.json"), "utf8")) as Record<Kind, Record<Vendor, [string, string]>>;
export function pick(kind: Kind, vendor: Vendor, over: { model?: string; effort?: string } = {}) {
  const [model, effort] = table[kind][vendor]; return { model: over.model ?? model, effort: over.effort ?? (over.model && over.model !== model ? "" : effort) };
}
export const reviewer = (author: Vendor): Vendor => (author === "claude" ? "codex" : "claude");
// A family name (sol, neon) becomes the newest model of that family that the CLI itself lists. Anything else passes as it is.
export function resolveModel(vendor: Vendor, model: string, effort: string): string {
  if (vendor === "claude" || !/^[a-z]+$/.test(model)) return model;
  const newest = (names: string[], shape: RegExp) => names.map((n) => [n, n.match(shape)] as const).filter(([, m]) => m).sort(([, a], [, b]) => Number(b![1] ?? 0) - Number(a![1] ?? 0))[0]?.[0];
  if (vendor === "codex") {
    let names: string[] = []; try { names = JSON.parse(readFileSync(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "models_cache.json"), "utf8")).models.filter((m: any) => m.visibility !== "hide").map((m: any) => m.slug); } catch {}
    return newest(names, new RegExp(`^gpt-(\\d+(?:\\.\\d+)?)-${model}$`)) ?? fail(`Codex lists no ${model} model here: open codex once to refresh its list, or give --model the full name`);
  }
  const names = Bun.spawnSync(["agy", "models"]).stdout.toString().split("\n").map((l) => l.split(/\s/)[0]);
  return newest(names, new RegExp(`^gemini-(?:(\\d+)-)?${model}-${effort || "high"}$`)) ?? fail(`agy lists no ${model} model at ${effort || "high"}: see agy models`);
}
const fail = (m: string): never => { throw new Error(m); };
export const effortFlags = (vendor: Vendor, effort?: string) => (!effort || vendor === "agy" ? [] : vendor === "claude" ? ["--effort", effort] : ["-c", `model_reasoning_effort=${effort}`]);
