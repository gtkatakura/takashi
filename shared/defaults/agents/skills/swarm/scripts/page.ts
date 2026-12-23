// The plan as one page: the graph, the day it makes, and who does what. The owner approves this before anything runs.
import { pick, type Plan, type PlanTask, type Schedule } from "./plan.ts";

const WORDS = {
  pt: { tasks: "tarefas", about: "cerca de", one: "se fosse uma por vez", together: "escrevendo ao mesmo tempo", graph: "O que espera o quê", graphNote: "Cada coluna pode andar junta. A linha grossa é o caminho crítico: só o que está nele muda a hora de terminar.", day: "Como o tempo passa", dayNote: "Estimativa. Os comandos pesados fazem fila para não disputar a máquina.", write: "escrevendo", wait: "esperando a máquina", run: "comando pesado", review: "revisão e leitura", who: "Quem faz o quê", task: "Tarefa", agent: "Agente", files: "Arquivos", load: "Peso", needs: "Espera", state: "Estado", light: "leve", checks: "testes", alone: "máquina sozinha", nothing: "nada", hints: "O que pode melhorar", goal: "Para ir até o fim", goalNote: "Depois de aprovar, cole isto na sessão que lidera: ela só para quando tudo isso valer.", accepted: "pronta", dropped: "descartada", open: "andando", ready: "pode começar", waits: "esperando", min: "min", consent: "Aprovar este plano inclui commits locais nas branches das tarefas, porque uma tarefa parte do código da outra. Push, PR e merge continuam dependendo de você." },
  en: { tasks: "tasks", about: "about", one: "one at a time", together: "writing at once", graph: "What waits for what", graphNote: "Everything in a column can run together. The thick line is the critical path: only what is on it changes when this ends.", day: "How the time goes", dayNote: "An estimate. Heavy commands queue so they do not fight over the machine.", write: "writing", wait: "waiting for the machine", run: "heavy command", review: "review and reading", who: "Who does what", task: "Task", agent: "Agent", files: "Files", load: "Load", needs: "Waits for", state: "State", light: "light", checks: "checks", alone: "whole machine", nothing: "nothing", hints: "What could be better", goal: "To go all the way", goalNote: "Once you approve, paste this into the session that leads: it stops only when all of it holds.", accepted: "done", dropped: "dropped", open: "running", ready: "can start", waits: "waiting", min: "min", consent: "Approving this plan includes local commits on the task branches, because one task starts from another's code. Push, pull request and merge still wait for your word." },
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), h = (s: string) => Bun.escapeHTML(s);
export const who = (t: PlanTask) => { const m = pick(t.kind, t.as, t); return `${cap(m.model)}${m.effort ? ` ${m.effort}` : ""}`; };
export const hours = (min: number) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`; };

// The end of the whole run in one text, for the person to paste after /goal. The model that judges it reads only the
// conversation, so every condition asks for its proof to be shown there.
export const goal = (title: string, lang = "en") => lang.startsWith("pt")
  ? `Concluir "${title}": toda tarefa aceita, ou descartada com o motivo, como mostra a saída de "swarm status" nesta conversa; e o resultado junto passando nos testes do projeto, com a saída de uma execução feita depois da última junção. Também termina quando o que falta depende só de mim, com a pergunta escrita. Push, pull request e merge só quando eu pedir. Ou pare depois de 40 turnos.`
  : `Finish "${title}": every task accepted, or dropped with its reason, as the output of "swarm status" in this conversation shows; and the joined result passing the project's tests, with the output of a run made after the last join. It also ends when all that is left depends on me, with the question written out. Push, pull request and merge only when I ask. Or stop after 40 turns.`;

export function page(title: string, plan: Plan, s: Schedule, tips: string[], state: (t: PlanTask) => "accepted" | "dropped" | "open" | "ready" | "waits"): string {
  const T = WORDS[plan.lang.startsWith("pt") ? "pt" : "en"], { tasks } = plan, critical = new Set(s.critical);
  // Columns by wave, rows near the average row of what they need, so the lines cross little.
  const W = 208, H = 74, GX = 76, GY = 18, at = new Map<string, [number, number]>(), columns = Math.max(...[...s.slots.values()].map((x) => x.wave)) + 1; let rows = 0;
  for (let c = 0; c < columns; c++) {
    const mean = (t: PlanTask) => t.needs.reduce((n, x) => n + at.get(x)![1], 0) / (t.needs.length || 1);
    const column = tasks.filter((t) => s.slots.get(t.id)!.wave === c).sort((a, b) => mean(a) - mean(b)); rows = Math.max(rows, column.length); column.forEach((t, r) => at.set(t.id, [c, r]));
  }
  const width = columns * (W + GX) - GX + 4, height = rows * (H + GY) - GY + 4, x = (id: string) => at.get(id)![0] * (W + GX) + 2, y = (id: string) => at.get(id)![1] * (H + GY) + 2;
  const step = (a: string, b: string) => critical.has(a) && s.critical[s.critical.indexOf(a) + 1] === b;
  const lines = tasks.flatMap((t) => t.needs.map((n) => { const x1 = x(n) + W, y1 = y(n) + H / 2, x2 = x(t.id), y2 = y(t.id) + H / 2, m = (x1 + x2) / 2; return `<path class="${step(n, t.id) ? "crit" : ""}" d="M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}"/>`; }));
  const boxes = tasks.map((t) => `<g class="${critical.has(t.id) ? "crit " : ""}${state(t)}" transform="translate(${x(t.id)} ${y(t.id)})"><rect width="${W}" height="${H}" rx="8"/><text x="12" y="24" class="id">${h(t.id)}</text><text x="12" y="44">${h(who(t))}</text><text x="12" y="62" class="soft">${t.minutes} ${T.min}${t.load === "light" ? "" : ` + ${T[t.load]}`}</text></g>`);
  const pct = (n: number) => `${((n / s.total) * 100).toFixed(2)}%`, order = [...tasks].sort((a, b) => s.slots.get(a.id)!.start - s.slots.get(b.id)!.start || s.slots.get(a.id)!.done - s.slots.get(b.id)!.done);
  const bars = order.map((t) => { const k = s.slots.get(t.id)!; const part = (name: "write" | "wait" | "run" | "review", n: number) => (n > 0 ? `<i class="${name}" style="width:${pct(n)}" title="${T[name]}: ${hours(n)}"></i>` : ""); return `<div class="lane"><span>${h(t.id)}</span><div><b style="width:${pct(k.start)}"></b>${part("write", k.write)}${part("wait", k.wait)}${part("run", k.run)}${part("review", k.done - k.start - k.write - k.wait - k.run)}</div></div>`; });
  const every = [5, 10, 15, 30, 60, 120, 240].find((n) => s.total / n <= 7) ?? 480, ticks = [...Array(Math.floor((s.total * 0.94) / every) + 1).keys()].map((i) => `<u style="left:${pct(i * every)}">${hours(i * every)}</u>`);
  const table = order.map((t) => `<tr><td><strong>${h(t.id)}</strong><br>${h(t.result)}</td><td data-l="${T.agent}">${h(who(t))} <br><span class="soft">${cap(t.as)}</span></td><td data-l="${T.files}">${t.files.map((f) => `<code>${h(f)}</code>`).join(" <br>")}</td><td data-l="${T.load}">${T[t.load]}</td><td data-l="${T.needs}">${t.needs.map(h).join(" <br>") || T.nothing}</td><td data-l="${T.state}">${T[state(t)]}</td></tr>`);
  return `<!DOCTYPE html>
<html lang="${plan.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)}</title>
<meta name="claude:search" content="${h(`${title}. ${T.graph}, ${T.day.toLowerCase()}, ${T.who.toLowerCase()}.`)}">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0f1217);--ink:light-dark(#10131a,#e9ecf1);--soft:light-dark(#525a66,#a3acb8);--line:light-dark(#c9cfd8,#39414e);--blue:light-dark(#0b4f8a,#7db8ea);--write:light-dark(#0b4f8a,#3d86c6);--run:light-dark(#c1121f,#d9535c);--review:light-dark(#aab3bf,#5a6473);--done:light-dark(#e4f1e8,#16301f);--now:light-dark(#e5eef7,#152a3d)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-x:clip}main{max-width:1120px;margin:auto;padding:36px max(5vw,16px) 64px}
h1{font-size:clamp(30px,5vw,44px);line-height:1.08;letter-spacing:-.02em;margin:0 0 8px}h2{font-size:24px;line-height:1.2;margin:48px 0 4px}p{margin:6px 0;max-width:72ch}.soft{color:var(--soft)}.sum{font-size:18px}.scroll{overflow-x:auto;margin-top:16px}code{font:13px ui-monospace,monospace;overflow-wrap:anywhere}li{margin:6px 0;max-width:80ch}pre{margin:12px 0 0;padding:14px 16px;max-width:80ch;border:1px solid var(--line);border-radius:8px;font:14px/1.55 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}
svg{display:block}svg path{fill:none;stroke:var(--line);stroke-width:1.5}svg path.crit{stroke:var(--blue);stroke-width:3.5}rect{fill:var(--bg);stroke:var(--line);stroke-width:1.5}.crit rect{stroke:var(--blue);stroke-width:2.5}.accepted rect{fill:var(--done)}.open rect{fill:var(--now)}.dropped{opacity:.45}text{fill:var(--ink);font-size:13px}text.id{font-weight:700;font-size:14px}text.soft{fill:var(--soft)}
.lane{display:grid;grid-template-columns:170px minmax(0,1fr);gap:12px;align-items:center;margin:6px 0;font-size:14px}.lane span{overflow-wrap:anywhere}.lane div{display:flex;height:20px}.lane i{display:block}.write{background:var(--write)}.run{background:var(--run)}.review{background:var(--review)}.wait{background:repeating-linear-gradient(135deg,transparent 0 4px,var(--line) 4px 6px)}
.axis div{position:relative;height:20px}.axis u{position:absolute;text-decoration:none;font-size:13px;color:var(--soft);border-left:1px solid var(--line);padding-left:4px;white-space:nowrap}.key{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px}.key i{display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:-2px}
table{width:100%;border-collapse:collapse;font-size:15px}th{text-align:left;font-weight:500;color:var(--soft);font-size:14px}td,th{padding:10px 14px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}td:nth-child(2),td:nth-child(5){white-space:nowrap}td:nth-child(3){min-width:180px}
@media(max-width:700px){td:nth-child(n){white-space:normal;min-width:0}.axis u:nth-child(even){display:none}.lane{grid-template-columns:104px minmax(0,1fr);font-size:13px}thead{display:none}tr{display:block;padding:12px 0;border-bottom:1px solid var(--line)}td{display:block;border:0;padding:2px 0}td[data-l]::before{content:attr(data-l) ": ";color:var(--soft)}td br{display:none}td:first-child br{display:inline}td code{margin-right:6px}}
</style></head><body><main>
<h1>${h(title)}</h1>
<p class="sum"><strong>${tasks.length} ${T.tasks}, ${T.about} ${hours(s.total)}.</strong> ${cap(hours(s.serial))} ${T.one}. ${s.together} ${T.together}.</p>
<p class="soft">${T.consent}</p>
<h2>${T.graph}</h2><p class="soft">${T.graphNote}</p>
<div class="scroll"><svg style="width:100%;min-width:${columns * 214}px;max-width:${width}px" viewBox="0 0 ${width} ${height}" role="img" aria-label="${T.graph}">${lines.join("")}${boxes.join("")}</svg></div>
<h2>${T.day}</h2><p class="soft">${T.dayNote}</p>
<p class="key">${(["write", "wait", "run", "review"] as const).map((k) => `<span><i class="${k}"></i>${T[k]}</span>`).join("")}</p>
${bars.join("\n")}
<div class="lane axis"><span></span><div>${ticks.join("")}</div></div>
${tips.length ? `<h2>${T.hints}</h2><ul>${tips.map((t) => `<li>${h(t)}</li>`).join("")}</ul>` : ""}
<h2>${T.goal}</h2><p class="soft">${T.goalNote}</p><pre>/goal ${h(goal(title, plan.lang))}</pre>
<h2>${T.who}</h2>
<table><thead><tr><th>${T.task}</th><th>${T.agent}</th><th>${T.files}</th><th>${T.load}</th><th>${T.needs}</th><th>${T.state}</th></tr></thead><tbody>${table.join("\n")}</tbody></table>
</main></body></html>
`;
}
