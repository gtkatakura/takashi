#!/usr/bin/env bun
// Copies the Lucide icons a project uses into one small file, so it needs no icon package.
//
//   bun lucide-icons.ts <icons.ts> <name>...          adds icons, and keeps the ones already there
//   bun lucide-icons.ts <icons.ts> --drop <name>...   removes icons
//
// Names are the ones on https://lucide.dev/icons, such as git-pull-request.
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const VERSION = "1.92.0";
const FROM = process.env.LUCIDE_FROM ?? `https://cdn.jsdelivr.net/npm/lucide-static@${VERSION}`;
const die = (why: string): never => { console.error(`lucide-icons: ${why}`); process.exit(1); };

// The shapes inside one icon file, without the <svg> around them.
export const shapesOf = (svg: string) => [...svg.matchAll(/<(?:path|rect|circle|ellipse|line|polyline|polygon)\b[^>]*\/>/g)].map(([s]) => s.replace(/\s+/g, " "));

const key = (name: string) => (/-|^\d/.test(name) ? `'${name}'` : name);
export const fileOf = (icons: (readonly [name: string, shapes: string[]])[], licence: string) => `// The Lucide icons in use, 24 by 24, for a line of 1.75 to 2 with round ends.
// Shapes from lucide-static ${VERSION}. Names are on https://lucide.dev/icons.
/*
${licence.trim()}
*/

export const ICONS = {
${icons.map(([name, shapes]) => `  ${key(name)}: [\n${shapes.map((s) => `    '${s}',\n`).join("")}  ],`).join("\n")}
} satisfies Record<string, string[]>;

export type IconName = keyof typeof ICONS;
`;

// undefined when Lucide does not have the file; any other failure stops the run.
async function get(path: string): Promise<string | undefined> {
  const r = await fetch(`${FROM}/${path}`).catch((e: Error) => die(`could not reach ${FROM}: ${e.message}`));
  if (r.ok) return r.text();
  return r.status === 404 ? undefined : die(`${FROM}/${path} answered ${r.status}`);
}

if (import.meta.main) {
  const [out, ...rest] = process.argv.slice(2), drop = rest[0] === "--drop", names = drop ? rest.slice(1) : rest;
  if (!out?.endsWith(".ts") || !names.length) die("usage: lucide-icons.ts <icons.ts> [--drop] <name>...");
  const wrong = names.filter((n) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(n));
  if (wrong.length) die(`not an icon name: ${wrong.join(", ")}`);

  const file = resolve(out!), have = existsSync(file) ? Object.keys((await import(file)).ICONS ?? die(`${out} has no ICONS`)) : [];
  const absent = drop ? names.filter((n) => !have.includes(n)) : [];
  if (absent.length) die(`${out} has no ${absent.join(", ")}`);

  const want = [...new Set(drop ? have.filter((n) => !names.includes(n)) : [...have, ...names])].sort();
  const icons = await Promise.all(want.map(async (n) => [n, shapesOf((await get(`icons/${n}.svg`)) ?? "")] as const));
  const unknown = icons.filter(([, shapes]) => !shapes.length).map(([n]) => n);
  if (unknown.length) die(`Lucide ${VERSION} has no ${unknown.join(", ")}: look for another name on https://lucide.dev/icons`);
  await Bun.write(file, fileOf(icons, (await get("LICENSE")) ?? die("the licence is missing")));
  console.log(`${out}: ${want.length} icons`);
}
