// One queue of heavy commands for the whole machine, shared by every swarm and every agent on it. Code is written in
// parallel; what fills the CPUs or the memory takes a turn, on cores of its own, in the order it asked.
//
// checks  runs beside others while cores and memory last
// alone   waits for every running command to end, and holds the later ones: for a timing that must mean something
//
// A ticket lives while its process keeps marking it, so a killed agent frees its place by itself. The mark is a time
// and not a process id: a sandbox may give the same id to two processes. An old mark alone proves nothing, since after
// a sleep every mark is old: whoever sees one gives its process two beats of its own waking time to mark it again.
//
// The command runs in a process group of its own. A signal reaches the whole group, and the place is free only when the
// group is gone; if this process is killed outright, a watcher ends the group. A run that could not start exits with 125.
import { Database } from "bun:sqlite";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { availableParallelism, cpus, freemem, totalmem } from "node:os";
import { dirname, join } from "node:path";
import type { Load } from "./plan.ts";

export const NOT_RUN = 125;
const STALE = Number(process.env.SWARM_STALE_MS) || 30_000, BEAT = STALE / 10, GB = 2 ** 30;
export type Ticket = { id: number; owner: string; load: Load; cores: number; gb: number; cmd: string; state: "waiting" | "running"; cpus: string; asked: number; began: number | null; seen: number };
export type Run = { task: string; cmd: string; load: Load; waited: number; ran: number; code: number; at: string };

// Some of the machine stays with the person using it.
export const machine = () => {
  const all = Number(process.env.SWARM_CORES_TOTAL) || Math.max(cpus().length, availableParallelism());
  return { all, cores: Math.max(1, all - Math.max(1, Math.round(all / 8))), gb: Math.max(1, Math.floor((totalmem() / GB) * 0.8)) };
};
export function open(root: string) {
  mkdirSync(join(root, ".queue"), { recursive: true });
  const db = new Database(join(root, ".queue/queue.db")); db.run("PRAGMA busy_timeout = 10000");
  db.run("CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, load TEXT, cores INT, gb REAL, cmd TEXT, state TEXT, cpus TEXT, asked INT, began INT, seen INT)");
  return db;
}
export const waiting = (root: string): Ticket[] => {
  if (!existsSync(join(root, ".queue/queue.db"))) return [];
  let db: Database | undefined; try { db = open(root); return db.query("SELECT * FROM tickets WHERE seen > ? ORDER BY id").all(Date.now() - STALE) as Ticket[]; } catch { return []; } finally { db?.close(); }
};

const parseCpus = (s: string) => s.split(",").filter(Boolean).map(Number);
// Strictly in order: a small command never slips past a large one, or the large one would wait forever.
function admit(db: Database, id: number, doubts: Map<number, number>): Ticket[] | string {
  return db.transaction(() => {
    const all = (db.query("SELECT * FROM tickets ORDER BY id").all() as Ticket[]).filter((t) => {
      if (t.id === id || t.seen > Date.now() - STALE) { doubts.delete(t.id); return true; }
      const since = doubts.get(t.id) ?? performance.now(); doubts.set(t.id, since);
      if (performance.now() - since < 2 * BEAT) return true;
      db.run("DELETE FROM tickets WHERE id = ?", [t.id]); return false;
    }), me = all.find((t) => t.id === id), ahead = all.filter((t) => t.id < id && t.state === "waiting"), on = all.filter((t) => t.state === "running"), m = machine();
    if (!me) return on; // cleared by someone who took this process for dead: the next mark puts it back
    if (ahead.length || on.some((t) => t.load === "alone")) return [...on, ...ahead];
    if (on.length && (me.load === "alone" || on.reduce((n, t) => n + t.cores, me.cores) > m.cores || on.reduce((n, t) => n + t.gb, me.gb) > m.gb || freemem() / GB < me.gb)) return on;
    // The first cores stay with the person; each command gets the highest free ones.
    const used = new Set(on.flatMap((t) => parseCpus(t.cpus))), free = [...Array(m.all).keys()].reverse().filter((c) => !used.has(c)), mine = me.load === "alone" ? "" : free.slice(0, me.cores).join(",");
    db.run("UPDATE tickets SET state = 'running', began = ?, cpus = ? WHERE id = ?", [Date.now(), mine, id]);
    return mine;
  }).immediate();
}
const span = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

// Everything the command started, not only its first process.
const alive = (group: number) => { try { process.kill(-group, 0); return true; } catch (e) { return (e as { code?: string }).code !== "ESRCH"; } };
const gone = async (group: number, ms: number) => { for (const end = performance.now() + ms; performance.now() < end; await Bun.sleep(50)) if (!alive(group)) return true; return !alive(group); };

export async function run(root: string, o: { owner: string; load: Load; cores: number; gb: number; cmd: string[]; log?: string }): Promise<number> {
  const outer = process.env.SWARM_QUEUED, direct = Boolean(o.load === "light" || outer), shown = o.cmd.join(" ").slice(0, 160), asked = Date.now(), m = machine();
  let cpuList = "", release = () => {}, began = asked, child: Bun.Subprocess | undefined, stopped = false;
  if (o.load === "alone" && outer && outer !== "alone") { console.error("swarm: --load alone inside a command that shares the machine would not be alone. Put it on the outer run"); return NOT_RUN; }
  if (!direct) {
    let db: Database; try { db = open(root); } catch (e) { console.error(`swarm: the command did not run, because the queue in ${join(root, ".queue")} cannot be written: ${(e as Error).message}`); return NOT_RUN; }
    const doubts = new Map<number, number>(), cores = Math.min(o.cores, m.cores), gb = Math.min(o.gb, m.gb);
    const id = Number(db.run("INSERT INTO tickets (owner, load, cores, gb, cmd, state, cpus, asked, seen) VALUES (?, ?, ?, ?, ?, 'waiting', '', ?, ?)", [o.owner, o.load, cores, gb, shown, asked, asked]).lastInsertRowid);
    // Written back whole: a machine that slept wakes with every mark old, and another process may have cleared this one.
    const beat = setInterval(() => { const n = db.run("UPDATE tickets SET seen = ? WHERE id = ?", [Date.now(), id]).changes; if (!n) db.run("INSERT INTO tickets VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, o.owner, o.load, cores, gb, shown, began > asked ? "running" : "waiting", cpuList, asked, began, Date.now()]); }, BEAT);
    let open_ = true; release = () => { if (!open_) return; open_ = false; clearInterval(beat); db.run("DELETE FROM tickets WHERE id = ?", [id]); db.close(); };
    process.on("exit", release); for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => { stopped = true; if (!child) process.exit(130); try { process.kill(-child.pid, sig); } catch {} });
    for (let said = ""; ; await Bun.sleep(400)) {
      const got = admit(db, id, doubts); if (typeof got === "string") { cpuList = got; break; }
      const line = got.map((t) => `${t.owner} ${t.state === "running" ? `running ${t.cmd}` : "waiting"}`).join("; ");
      if (line !== said) console.error(`swarm: waiting for the machine, ${got.length} ahead (${line.slice(0, 300)}). This is a queue, not a hang`); said = line;
    }
    began = Math.max(Date.now(), asked + 1);
    if (began - asked > 1000) console.error(`swarm: my turn after ${span(began - asked)}${cpuList ? `, on ${cpuList.split(",").length} cores` : ", alone"}`);
  }
  const pin = cpuList && process.platform === "linux" && Bun.which("taskset") ? ["taskset", "-c", cpuList] : [], count = cpuList ? { SWARM_CORES: String(cpuList.split(",").length), GOMAXPROCS: String(cpuList.split(",").length) } : {};
  let code = 127;
  try {
    child = Bun.spawn([...pin, ...o.cmd], { detached: !direct, stdin: "inherit", stdout: "inherit", stderr: "inherit", env: { ...process.env, ...count, SWARM_QUEUED: outer || o.load } });
    // The watcher reads until this process says it is done or disappears, and only then acts.
    const group = child.pid, watcher = direct ? undefined : Bun.spawn(["sh", "-c", 'read -r done || kill -KILL -- "-$1"', "sh", String(group)], { detached: true, stdin: "pipe", stdout: "ignore", stderr: "ignore" });
    code = (await child.exited) ?? 130;
    if (watcher) {
      if (!(await gone(group, stopped ? 10_000 : 1000))) {
        if (stopped) { try { process.kill(-group, "SIGKILL"); } catch {} await gone(group, 5000); }
        else console.error("swarm: the command ended and left something running, which no longer counts in the queue");
      }
      watcher.stdin!.write("done\n"); await watcher.stdin!.end(); await watcher.exited;
    }
  } catch (e) { console.error(`swarm: ${(e as Error).message}`); }
  release();
  // A seat may be allowed to run the command and not to write here: its result matters more than the count.
  if (o.log && !direct) try { mkdirSync(dirname(o.log), { recursive: true }); appendFileSync(o.log, JSON.stringify({ task: o.owner, cmd: shown, load: o.load, waited: Math.round((began - asked) / 1000), ran: Math.round((Date.now() - began) / 1000), code, at: new Date(asked).toISOString() } satisfies Run) + "\n"); } catch {}
  return code;
}
