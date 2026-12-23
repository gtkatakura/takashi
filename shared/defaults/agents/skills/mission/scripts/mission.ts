#!/usr/bin/env bun
// Mission kit: one file holds the plan and the state of a long piece of work, and everything a person or
// the next agent reads is rendered from it: the chat status, the page, HANDOFF.md, the goal text.
//
//   mission.ts status [--all]             where it stands and what to do next (always run first)
//   mission.ts init --title <t> --goal <g> --done <criterion>... [--slug <s>] [--lang pt|en] [--gh owner/repo]
//   mission.ts item <id> [--title <t>] [--phase <p>] [--state <s>] [--note <n>] [--eta <90m|2h>] [--dir <checkout>] [--link <url>]...
//                                         adds or changes one item; only the flags given change
//                                         states: todo doing waiting you blocked done dropped
//   mission.ts log <decision|finding|dead-end|number> <words>
//   mission.ts brief --file <md>          what only this conversation knows, for whoever continues
//   mission.ts checkpoint                 stops the clocks, records the git state of every --dir, writes the page
//   mission.ts page                       writes index.html and HANDOFF.md, prints both paths
//   mission.ts published --url <u> [--version <v>]     where the page lives, and that it is current
//   mission.ts goal                       the goal as one text, to paste in /goal
//   mission.ts close [--reason <r>]
//
// Which mission: `--mission <slug>` (any command), else the one this session last named or started, else the only
// open one of this folder. With several open here and none named, it lists them and stops: other sessions own them.
// Env: TAKASHI_STATE_DIR (default ${XDG_STATE_HOME:-~/.local/state}/takashi).
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const STATES = ["todo", "doing", "waiting", "you", "blocked", "done", "dropped"] as const;
type State = (typeof STATES)[number];
const KINDS = ["decision", "finding", "dead-end", "number"] as const;
type Kind = (typeof KINDS)[number];
type Item = { id: string; title: string; phase?: string; state: State; note?: string; etaMin?: number; dir?: string; links: string[]; spentMin: number; since?: string; at: string };
type Git = { dir: string; branch: string; head: string; subject: string; dirty: string[]; unpushed: number | null };
type Mission = {
  version: 1; slug: string; title: string; goal: string; done: string[]; lang: "pt" | "en"; gh?: string; root: string; created: string; closed?: { at: string; reason?: string };
  items: Item[]; log: { at: string; kind: Kind; text: string }[]; brief?: string; git?: { at: string; repos: Git[] };
  changes: number; sessions: string[]; page?: { url: string; version?: string; at: string; changes: number };
};

const home = homedir();
const missions = join(process.env.TAKASHI_STATE_DIR || join(process.env.XDG_STATE_HOME || join(home, ".local/state"), "takashi"), "mission");
const die = (msg: string): never => { console.error(`mission: ${msg}`); process.exit(1); };
const now = () => new Date().toISOString();
const slugify = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-$/, "");
const tilde = (s: string) => s.replaceAll(home, "~");
const git = (dir: string, ...args: string[]) => { const p = Bun.spawnSync(["git", "-C", dir, ...args], { stderr: "ignore" }); return p.exitCode === 0 ? p.stdout.toString().trimEnd() : null; };

// The page gets published and the handoff gets sent: a credential must never reach the file they come from.
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_|github_pat_|sk-|sk_|xox[abpr]-|AKIA|AIza|glpat-|npm_)[A-Za-z0-9_-]{12,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.|\b(?:password|passwd|senha|token|secret|api[_-]?key)\s*[:=]\s*["']?[^\s"'<>]{8,}/i;
const safe = (s: string) => { const hit = s.match(SECRET); return hit ? die(`this looks like a credential (${hit[0].slice(0, 6)}…): write where it is kept, not its value`) : s; };

// ---- arguments
const [cmd = "status", ...argv] = process.argv.slice(2);
const flags: Record<string, string[]> = {}, words: string[] = [];
const SWITCHES = new Set(["all"]);
const KNOWN: Record<string, string[]> = {
  status: ["all"], init: ["title", "goal", "done", "slug", "lang", "gh"], item: ["title", "phase", "state", "note", "eta", "dir", "link"],
  log: [], brief: ["file"], checkpoint: [], page: [], published: ["url", "version"], goal: [], close: ["reason"],
};
if (!KNOWN[cmd]) die(`no command "${cmd}": the header of this file lists them`);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith("--")) { words.push(argv[i]); continue; }
  const name = argv[i].slice(2);
  if (name !== "mission" && !KNOWN[cmd].includes(name)) die(`${cmd} has no flag --${name}`);
  const value = SWITCHES.has(name) ? "yes" : argv[++i] ?? die(`--${name} needs a value`);
  (flags[name] ??= []).push(safe(value));
}
const flag = (name: string) => flags[name]?.at(-1);

// ---- the file
const fileOf = (slug: string) => join(missions, slug, "mission.json");
const load = (slug: string): Mission => existsSync(fileOf(slug)) ? JSON.parse(readFileSync(fileOf(slug), "utf8")) : die(`no mission "${slug}" in ${tilde(missions)}`);
const put = (path: string, text: string) => { writeFileSync(`${path}.tmp`, text); renameSync(`${path}.tmp`, path); };
const save = (m: Mission, changed = true) => { if (changed) m.changes++; mkdirSync(join(missions, m.slug), { recursive: true }); put(fileOf(m.slug), JSON.stringify(m, null, 1)); };
const every = () => (existsSync(missions) ? readdirSync(missions).filter((s) => existsSync(fileOf(s))).map(load) : []);
const touched = (m: Mission) => [m.created, ...m.items.map((i) => i.at), ...m.log.map((l) => l.at)].sort().at(-1)!;
// Every worktree of a repository shares one mission; outside a repository the folder itself is the root.
const rootOf = (dir: string) => { const common = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir"); return realpathSync(common?.endsWith("/.git") ? common.slice(0, -5) : dir); };
const open = () => every().filter((m) => !m.closed).sort((a, b) => (touched(a) < touched(b) ? 1 : -1));
const session = process.env.CLAUDE_CODE_SESSION_ID;
const line = (m: Mission) => `  ${m.slug.padEnd(28)} ${m.title} (${T.en.of(count(m).done, count(m).all)}, last change ${span(minutes(touched(m)))} ago, ${tilde(m.root)})`;
function current(): Mission | undefined {
  const slug = flag("mission");
  if (slug) {
    const m = load(slug);
    if (session && m.sessions.at(-1) !== session) { m.sessions = [...m.sessions.filter((s) => s !== session), session]; save(m, false); }
    return m;
  }
  const all = open(), mine = session && all.find((m) => m.sessions.includes(session));
  if (mine) return mine;
  const here = rootOf(process.cwd()), near = all.filter((m) => here === m.root || here.startsWith(`${m.root}/`));
  const closest = near.filter((m) => m.root.length === Math.max(...near.map((n) => n.root.length)));
  if (closest.length > 1) die(`${closest.length} missions are open here: name yours with --mission <slug>\n${closest.map(line).join("\n")}`);
  return closest[0];
}
const must = () => current() ?? die(`no open mission here. ${open().length ? `Open elsewhere (--mission <slug>):\n${open().map(line).join("\n")}` : "Start one with init"}`);

// ---- time, in minutes of agent work: the clock runs only while an item is "doing"
const minutes = (from: string) => (Date.now() - Date.parse(from)) / 60_000;
const spent = (i: Item) => i.spentMin + (i.since ? minutes(i.since) : 0);
const span = (min: number) => { const m = Math.max(1, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`; };
const parseEta = (s: string) => { const m = s.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+)m(?:in)?)?$/); return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : die(`--eta ${s}: write it as 45m, 2h or 1h30m`); };
function forecast(m: Mission) {
  const ratios = m.items.filter((i) => i.state === "done" && i.etaMin && i.spentMin >= 1).map((i) => i.spentMin / i.etaMin!).sort((a, b) => a - b);
  const factor = ratios.length >= 2 ? ratios[ratios.length >> 1] : 1;
  const left = m.items.filter((i) => ["todo", "doing", "blocked"].includes(i.state)), timed = left.filter((i) => i.etaMin);
  const min = timed.reduce((sum, i) => sum + Math.max(0, i.etaMin! * factor - spent(i)), 0);
  return { min, factor, samples: ratios.length, untimed: left.length - timed.length, timed: timed.length };
}
const setState = (i: Item, state: State) => {
  if (i.since && state !== "doing") { i.spentMin = spent(i); delete i.since; }
  if (state === "doing" && !i.since) i.since = now();
  i.state = state;
};

// ---- words, in the mission's language
const T = {
  pt: {
    state: { todo: "a fazer", doing: "andando", waiting: "esperando", you: "precisa de você", blocked: "travado", done: "pronto", dropped: "descartado" } as Record<State, string>,
    of: (d: number, n: number) => `${d} de ${n} ${n === 1 ? "pronto" : "prontos"}`, needs: "Precisa de você", now: "Agora", plan: "Plano", finished: "Pronto quando", log: "Decisões e achados", go: "Continuar",
    kind: { decision: "Decisão", finding: "Achado", "dead-end": "Beco sem saída", number: "Número" } as Record<Kind, string>,
    updated: "Atualizado em", copy: "Copiar", copied: "Copiado", nothing: "Nada andando agora.", next: "A seguir", item: "Item", st: "Estado", note: "Nota", time: "Tempo", left: "de trabalho pela frente", closed: "Encerrada",
    goText: "Cole em uma sessão nova: tem tudo que é preciso para continuar do zero.", where: "Onde está o código", only: "só nesta máquina", clean: "limpo", files: "arquivos sem commit", unpushed: "commits sem push", noUp: "branch nunca enviada", context: "Contexto", goal: "Objetivo", goalText: "Objetivo pronto para o /goal",
  },
  en: {
    state: { todo: "to do", doing: "in progress", waiting: "waiting", you: "needs you", blocked: "blocked", done: "done", dropped: "dropped" } as Record<State, string>,
    of: (d: number, n: number) => `${d} of ${n} done`, needs: "Needs you", now: "Now", plan: "Plan", finished: "Done when", log: "Decisions and findings", go: "Continue",
    kind: { decision: "Decision", finding: "Finding", "dead-end": "Dead end", number: "Number" } as Record<Kind, string>,
    updated: "Updated", copy: "Copy", copied: "Copied", nothing: "Nothing is running right now.", next: "Next", item: "Item", st: "State", note: "Note", time: "Time", left: "of work ahead", closed: "Closed",
    goText: "Paste into a fresh session: it holds everything needed to continue from zero.", where: "Where the code is", only: "only on this machine", clean: "clean", files: "uncommitted files", unpushed: "unpushed commits", noUp: "branch never pushed", context: "Context", goal: "Goal", goalText: "The goal, ready for /goal",
  },
};
const count = (m: Mission) => { const live = m.items.filter((i) => i.state !== "dropped"); return { done: live.filter((i) => i.state === "done").length, all: live.length }; };
const by = (m: Mission, ...s: State[]) => m.items.filter((i) => s.includes(i.state));
const goalOf = (m: Mission) => `${m.goal}\n\n${T[m.lang].finished}:\n${m.done.map((d) => `- ${d}`).join("\n")}`;
const stamp = (iso: string, lang: "pt" | "en") => new Date(iso).toLocaleString(lang === "pt" ? "pt-BR" : "en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// ---- HANDOFF.md
const gitLine = (g: Git, t: (typeof T)["pt"] | (typeof T)["en"]) => [g.dirty.length ? `${g.dirty.length} ${t.files}` : t.clean, g.unpushed === null ? t.noUp : g.unpushed ? `${g.unpushed} ${t.unpushed}` : ""].filter(Boolean).join(", ") + (g.dirty.length || g.unpushed !== 0 ? ` (${t.only})` : "");
function handoff(m: Mission) {
  const t = T[m.lang], c = count(m), first = [...by(m, "doing"), ...by(m, "you", "blocked", "waiting"), ...by(m, "todo")];
  const line = (i: Item) => `- **${i.id}** ${i.title} · ${t.state[i.state]}${i.note ? `: ${i.note}` : ""}${i.links.length ? ` ${i.links.join(" ")}` : ""}${i.dir ? ` · \`${tilde(i.dir)}\`` : ""}`;
  const parts = [
    `# ${m.title}`, `${t.of(c.done, c.all)}. ${t.updated} ${stamp(now(), m.lang)}.${m.page ? ` ${m.page.url}` : ""}`,
    m.lang === "pt" ? `Para retomar nesta máquina, carregue a skill \`mission\` e rode \`mission.ts status --mission ${m.slug}\`. Em outra máquina, este texto é o ponto de partida.` : `To resume on this machine, load the \`mission\` skill and run \`mission.ts status --mission ${m.slug}\`. On another machine, start from this text.`,
    `## ${t.goal}`, goalOf(m), `## ${t.plan}`, first.map(line).join("\n") || "-", by(m, "done", "dropped").map(line).join("\n"),
  ];
  if (m.git) parts.push(`## ${t.where} (${stamp(m.git.at, m.lang)})`, m.git.repos.map((g) => `- \`${tilde(g.dir)}\` · \`${g.branch}\` @ \`${g.head}\` ${g.subject} · ${gitLine(g, t)}${g.dirty.length ? `\n  ${g.dirty.slice(0, 12).map((f) => `\`${f}\``).join(", ")}${g.dirty.length > 12 ? ` +${g.dirty.length - 12}` : ""}` : ""}`).join("\n"));
  if (m.log.length) parts.push(`## ${t.log}`, m.log.map((l) => `- ${t.kind[l.kind]}: ${l.text}`).join("\n"));
  if (m.brief) parts.push(`## ${t.context}`, m.brief.trim());
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}

// ---- index.html: one file, no network, readable at 390 px, light and dark
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const shortUrl = (u: string) => { const g = u.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:pull|issues)\/(\d+)/), r = u.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)/); return g ? `${g[1]}#${g[2]}` : r ? `run ${r[2]}` : u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 48); };
// Every mention of a pull request, an issue or an address becomes a link.
const rich = (m: Mission) => (s: string) => s.split(/(`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<>()]*[^\s<>().,;:!?]|\b[\w.-]+\/[\w.-]+#\d+\b|(?<![\w/&])#\d+\b)/).map((p, i) => {
  if (i % 2 === 0) return esc(p);
  if (p[0] === "`") return `<code>${esc(p.slice(1, -1))}</code>`;
  const a = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`, md = p.match(/^\[([^\]]+)\]\((.+)\)$/);
  if (md) return a(md[2], md[1]);
  if (p.startsWith("http")) return a(p, shortUrl(p));
  const [repo, n] = p.split("#");
  return repo || m.gh ? a(`https://github.com/${repo || m.gh}/issues/${n}`, p) : esc(p);
}).join("");

function page(m: Mission) {
  const t = T[m.lang], c = count(m), r = rich(m), f = forecast(m), live = m.items.filter((i) => i.state !== "dropped");
  const links = (i: Item) => i.links.map((u) => `<a href="${esc(u)}">${esc(shortUrl(u))}</a>`).join(" ");
  const pill = (s: State) => `<span class="pill s-${s}">${t.state[s]}</span>`;
  const card = (tagged: boolean) => (i: Item) => `<li${tagged ? ` class="tagged">${pill(i.state)}` : ">"}<div><b>${r(i.title)}</b>${i.note ? `<p>${r(i.note)}</p>` : ""}${i.links.length ? `<p>${links(i)}</p>` : ""}</div></li>`;
  const time = (i: Item) => (i.state === "done" ? (i.spentMin >= 1 ? span(i.spentMin) : "") : i.etaMin ? `~${span(i.etaMin)}` : "");
  const phases = [...new Set(m.items.map((i) => i.phase ?? ""))];
  const table = (items: Item[]) => `<table class="stack"><thead><tr><th>${t.item}<th>${t.st}<th>${t.note}<th>${t.time}</tr></thead><tbody>${items.map((i) => `<tr id="${esc(i.id)}"${i.state === "dropped" ? ' class="off"' : ""}><td data-l="${t.item}"><b>${r(i.title)}</b><td data-l="${t.st}">${pill(i.state)}<td data-l="${t.note}">${[i.note ? r(i.note) : "", links(i)].filter(Boolean).join("<br>")}<td data-l="${t.time}">${time(i)}</tr>`).join("")}</tbody></table>`;
  const active = by(m, "doing", "waiting", "blocked"), you = by(m, "you"), next = by(m, "todo").slice(0, 3);
  return `<!DOCTYPE html>
<html lang="${m.lang === "pt" ? "pt-BR" : "en"}"><head><meta charset="utf-8"><title>${esc(m.title)}</title>
<meta name="claude:search" content="Status page of one long piece of work: how much is done, what is running, what needs a decision, the plan item by item, decisions and findings, and a text to copy that lets someone else continue it.">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body>
<header><div class="wrap"><h1>${esc(m.title)}</h1>
<p class="big">${t.of(c.done, c.all)}${f.timed && !m.closed ? `<span> · ~${span(f.min)} ${t.left}</span>` : ""}${m.closed ? ` · ${t.closed}` : ""}</p>
<div class="bar" role="img" aria-label="${t.of(c.done, c.all)}">${["done", "doing", "waiting", "you", "blocked", "todo"].flatMap((s) => live.filter((i) => i.state === s)).map((i) => `<i class="s-${i.state}" title="${esc(i.title)}"></i>`).join("")}</div>
<nav class="scroll"><a href="#agora">${t.now}</a><a href="#plano">${t.plan}</a>${m.log.length ? `<a href="#achados">${t.log}</a>` : ""}<a href="#continuar">${t.go}</a></nav>
<p class="quiet">${t.updated} ${stamp(now(), m.lang)}</p></div></header>
<main class="wrap">
${you.length ? `<section class="you"><h2>${t.needs}</h2><ul class="cards">${you.map(card(false)).join("")}</ul></section>` : ""}
<section id="agora"><h2>${t.now}</h2>${active.length ? `<ul class="cards">${active.map(card(true)).join("")}</ul>` : `<p>${t.nothing}</p>`}${next.length ? `<h3>${t.next}</h3><ul class="cards">${next.map(card(false)).join("")}</ul>` : ""}</section>
<section id="plano"><h2>${t.plan}</h2><p>${r(m.goal)}</p>${phases.map((p) => `${p ? `<h3>${r(p)}</h3>` : ""}${table(m.items.filter((i) => (i.phase ?? "") === p))}`).join("")}
<h3>${t.finished}</h3><ul>${m.done.map((d) => `<li>${r(d)}</li>`).join("")}</ul></section>
${m.log.length ? `<section id="achados"><h2>${t.log}</h2><ul class="log">${m.log.toReversed().map((l) => `<li><span class="pill">${t.kind[l.kind]}</span> ${r(l.text)}</li>`).join("")}</ul></section>` : ""}
<section id="continuar"><h2>${t.go}</h2><p>${t.goText}</p><button type="button" data-copy="handoff">${t.copy}</button><pre id="handoff">${esc(handoff(m))}</pre>
<h3>${t.goalText}</h3><button type="button" data-copy="goal">${t.copy}</button><pre id="goal">${esc(goalOf(m))}</pre></section></main>
<script>for(const b of document.querySelectorAll("[data-copy]"))b.onclick=()=>{const e=document.getElementById(b.dataset.copy),w=s=>{b.textContent=s;setTimeout(()=>{b.textContent=${JSON.stringify(t.copy)}},1500)};navigator.clipboard.writeText(e.textContent).then(()=>w(${JSON.stringify(t.copied)}),()=>{getSelection().selectAllChildren(e)})}</script></body></html>
`;
}
const CSS = `:root{color-scheme:light dark;--bg:light-dark(#fff,#121413);--soft:light-dark(#f1f4f2,#1b1f1d);--ink:light-dark(#161917,#e8ece9);--ink2:light-dark(#4c554f,#a5aea8);--rule:light-dark(#d7ddd9,#2d3430);--link:light-dark(#0b57a4,#8ab8f5);
--ok:light-dark(#1f7a44,#5fc387);--run:light-dark(#1d4ed8,#8fb0ff);--wait:light-dark(#6b7280,#9aa3ad);--need:light-dark(#b45309,#f0b35a);--bad:light-dark(#b42318,#f08a80);--idle:light-dark(#cbd3ce,#39423d)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}html{scroll-padding-top:16px;background:var(--bg)}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-x:clip}
.wrap{max-width:1040px;margin:auto;padding:0 20px}header{background:var(--soft);padding:36px 0 18px}h1{margin:0;font-size:clamp(26px,5vw,38px);line-height:1.1;text-wrap:balance}h2{margin:0 0 12px;font-size:24px;line-height:1.2}h3{margin:28px 0 10px;font-size:17px}
.big{margin:14px 0 12px;font-size:20px;font-weight:600}.big span,.quiet{color:var(--ink2);font-weight:400}.quiet{margin:10px 0 0;font-size:14px}a{color:var(--link);overflow-wrap:anywhere}
.bar{display:flex;gap:3px;height:14px}.bar i{flex:1;background:var(--c,var(--idle));border-radius:2px}nav{display:flex;gap:20px;margin-top:16px}nav a{padding:10px 0;flex:none}.scroll{overflow-x:auto}section{padding:30px 0;border-bottom:1px solid var(--rule)}section:last-child{border:0}
.s-done{--c:var(--ok)}.s-doing{--c:var(--run)}.s-waiting{--c:var(--wait)}.s-you{--c:var(--need)}.s-blocked{--c:var(--bad)}
.pill{display:inline-block;padding:1px 9px;border:1px solid var(--c,var(--idle));border-radius:99px;color:var(--c,var(--ink2));font-size:13px;line-height:1.6;white-space:nowrap}
ul{padding-left:20px}ul.cards,ul.log{list-style:none;margin:0;padding:0}.cards li{padding:9px 0}.tagged{display:grid;grid-template-columns:104px minmax(0,1fr);gap:14px}.tagged>.pill{place-self:start}.cards p{margin:4px 0 0;color:var(--ink2)}.log li{padding:7px 0}
table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:15px}th{text-align:left;font-size:13px;color:var(--ink2);font-weight:500}th,td{padding:9px 12px 9px 0;border-bottom:1px solid var(--rule);vertical-align:top}th:first-child{width:36%}th:nth-child(2){width:138px}th:last-child{width:84px}td:last-child{white-space:nowrap}.off{opacity:.55}code{overflow-wrap:anywhere}
pre{max-height:380px;overflow:auto;padding:16px;background:var(--soft);border-radius:8px;font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}button{min-height:44px;padding:0 18px;border:1px solid var(--ink);border-radius:8px;background:var(--ink);color:var(--bg);font:inherit;cursor:pointer}:focus-visible{outline:3px solid var(--link);outline-offset:2px}
@media(max-width:640px){.tagged{grid-template-columns:1fr;gap:4px}.stack thead{display:none}.stack tr{display:block;padding:10px 0;border-bottom:1px solid var(--rule)}.stack td,.stack td:first-child{display:block;width:auto;border:0;padding:3px 0;white-space:normal}.stack td:empty{display:none}}`;
const render = (m: Mission) => { const dir = join(missions, m.slug); put(join(dir, "index.html"), page(m)); put(join(dir, "HANDOFF.md"), handoff(m)); return dir; };

// ---- commands
function status() {
  const m = current(), others = open().filter((o) => o.slug !== m?.slug);
  if (!m) return console.log(`no open mission for ${tilde(process.cwd())}${others.length ? `\nopen elsewhere:\n${others.map(line).join("\n")}` : ""}\nnext     init --title <t> --goal <g> --done <criterion>, or --mission <slug> to resume one`);
  const c = count(m), f = forecast(m), row = (label: string, text: string) => console.log(`${label.padEnd(8)} ${text}`);
  const list = (label: string, items: Item[], extra = (_: Item) => "") => items.forEach((i, n) => row(n ? "" : label, `${i.id}: ${i.title}${extra(i)}${i.note ? ` | ${i.note}` : ""}${i.links.length ? ` | ${i.links.join(" ")}` : ""}`));
  row("mission", `${m.title} [${m.slug}]${m.closed ? " CLOSED" : ""}`);
  row("done", `${c.done} of ${c.all}, last change ${span(minutes(touched(m)))} ago`);
  list("you", by(m, "you")); list("doing", by(m, "doing"), (i) => ` (${span(spent(i))} so far${i.etaMin ? `, estimated ${span(i.etaMin)}` : ""}${i.since ? "" : "; stopped at the checkpoint, --state doing restarts it"})`);
  list("blocked", by(m, "blocked")); list("waiting", by(m, "waiting")); list("next", by(m, "todo").slice(0, flag("all") ? 999 : 5));
  if (flag("all")) list("ready", by(m, "done"));
  if (c.all > c.done) row("left", f.timed ? `~${span(f.min)} of agent work if done one after another${f.samples >= 2 ? `, corrected by ${f.factor.toFixed(1)}x (how the last ${f.samples} estimates ran)` : ", estimates not yet checked against finished items"}${f.untimed ? `; ${f.untimed} items have no estimate` : ""}` : "no estimates: add --eta to the open items");
  const behind = m.page ? m.changes - m.page.changes : 0;
  row("page", m.page ? `${m.page.url}${m.page.version ? ` @ ${m.page.version}` : ""} published ${span(minutes(m.page.at))} ago, ${behind ? `${behind} changes BEHIND: run page, publish, then published` : "current"}` : `never published: ${tilde(join(missions, m.slug, "index.html"))}`);
  if (!by(m, "doing").length && by(m, "todo").length && !m.closed) row("idle", "nothing is marked as doing: start the next item, or say what stops it");
  if (others.length) row("others", others.map((o) => o.slug).join(", "));
}
function snapshot(m: Mission) {
  const dirs = [...new Set([m.root, ...m.items.filter((i) => i.dir && i.state !== "dropped").map((i) => i.dir!)])];
  const repos = dirs.flatMap((dir): Git[] => {
    const head = existsSync(dir) ? git(dir, "log", "-1", "--format=%h%x09%s") : null;
    if (!head) return [];
    const [h, subject] = head.split("\t"), ahead = git(dir, "rev-list", "--count", "@{upstream}..HEAD");
    return [{ dir, branch: git(dir, "branch", "--show-current") || "(detached)", head: h, subject: subject.replace(SECRET, "<redacted>"), dirty: (git(dir, "status", "--porcelain") ?? "").split("\n").filter(Boolean).map((l) => l.slice(3)), unpushed: ahead === null ? null : Number(ahead) }];
  });
  m.git = { at: now(), repos };
}

if (cmd === "status") status();
else if (cmd === "init") {
  const title = flag("title") ?? die("--title is missing"), goal = flag("goal") ?? die("--goal is missing"), done = flags.done ?? die("--done is missing: say how you will know it is finished");
  const slug = slugify(flag("slug") ?? title) || die("--slug needs letters or digits"), lang = flag("lang") ?? "pt";
  if (existsSync(fileOf(slug))) die(`"${slug}" exists${load(slug).closed ? " (closed)" : ""}: resume it with --mission ${slug}, or pass another --slug`);
  if (lang !== "pt" && lang !== "en") die("--lang is pt or en");
  const root = rootOf(process.cwd()), gh = flag("gh") ?? git(root, "remote", "get-url", "origin")?.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/)?.[1];
  const m: Mission = { version: 1, slug, title, goal, done, lang: lang as "pt" | "en", gh, root, created: now(), items: [], log: [], changes: 0, sessions: session ? [session] : [] };
  save(m); console.log(`${slug} started in ${tilde(join(missions, slug))}\nnext     add the plan with item, then page`);
} else if (cmd === "goal") console.log(goalOf(must()));
else {
  const m = must();
  if (m.closed && cmd !== "page") die(`"${m.slug}" is closed`);
  if (cmd === "item") {
    const id = words[0] ?? die("item needs an id"), found = m.items.find((i) => i.id === id), state = flag("state") as State | undefined;
    if (!/^[A-Za-z0-9][\w.-]*$/.test(id)) die(`"${id}": use letters, digits, dot, dash`);
    if (state && !STATES.includes(state)) die(`--state is one of ${STATES.join(" ")}`);
    const i: Item = found ?? { id, title: flag("title") ?? die(`new item "${id}" needs --title`), state: "todo", links: [], spentMin: 0, at: now() };
    if (state === "you" && !(flag("note") ?? i.note)) die("--state you needs --note: the exact question or action for the person");
    if (!found) m.items.push(i);
    if (flag("title")) i.title = flag("title")!;
    if (flag("phase")) i.phase = flag("phase");
    if (flag("note") !== undefined) i.note = flag("note") || undefined;
    if (flag("eta")) i.etaMin = parseEta(flag("eta")!);
    if (flag("dir")) i.dir = realpathSync(resolve(flag("dir")!));
    for (const u of flags.link ?? []) { if (!/^https?:\/\//.test(u)) die(`--link ${u}: a full address`); if (!i.links.includes(u)) i.links.push(u); }
    if (state) setState(i, state);
    i.at = now(); save(m); console.log(`${id}: ${i.state}`);
  } else if (cmd === "log") {
    const kind = words.shift() as Kind, text = safe(words.join(" "));
    if (!KINDS.includes(kind) || !text) die(`log <${KINDS.join("|")}> <words>`);
    m.log.push({ at: now(), kind, text }); save(m); console.log(`${kind} recorded`);
  } else if (cmd === "brief") {
    m.brief = safe(readFileSync(flag("file") ?? die("--file is missing"), "utf8")); save(m); console.log("context recorded");
  } else if (cmd === "checkpoint") {
    for (const i of m.items) if (i.since) { i.spentMin = spent(i); delete i.since; }
    snapshot(m); save(m); const dir = render(m), risky = m.git!.repos.filter((g) => g.dirty.length || g.unpushed !== 0);
    console.log(`page     ${tilde(join(dir, "index.html"))}\nhandoff  ${tilde(join(dir, "HANDOFF.md"))}`);
    risky.forEach((g) => console.log(`local    ${tilde(g.dir)} ${g.branch}: ${gitLine(g, T.en)}`));
    if (!m.brief) console.log("missing  brief: what only this conversation knows");
  } else if (cmd === "page") { const dir = render(m); console.log(`${join(dir, "index.html")}\n${join(dir, "HANDOFF.md")}`); }
  else if (cmd === "published") {
    const url = flag("url") ?? m.page?.url ?? die("--url is missing");
    m.page = { url, version: flag("version"), at: now(), changes: m.changes }; save(m, false); console.log("page recorded as current");
  } else if (cmd === "close") {
    for (const i of m.items) if (i.since) { i.spentMin = spent(i); delete i.since; }
    m.closed = { at: now(), reason: flag("reason") }; save(m); render(m); console.log(`${m.slug} closed`);
  }
}
