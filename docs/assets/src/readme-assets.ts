#!/usr/bin/env bun
// Draws the pictures of the README: the hero, a card per section and the
// diagrams, each in a light and a dark version, into docs/assets (or the
// directory given with --out).
//
// GitHub shows a README's SVG as an image, without web fonts or scripts. So
// text is drawn as glyph outlines (<path id="gN"> in <defs>, used through
// <use>), and the words are in role="img", aria-label and <title>.
//
// The output depends only on this file, the fonts and ../brand/mark.svg, so
// readme-assets.test.ts can draw everything again and compare.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore: the package ships no types
import * as opentype from "opentype.js";

const assetsDir = join(import.meta.dir, "..");

// ---------------------------------------------------------------- colours

type Hsl = [h: number, s: number, l: number];

// hex converts a token from hsl to sRGB hex.
function hex([h, s, l]: Hsl): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

// mix moves hex colour a toward b by t (0 to 1), channel by channel.
function mix(a: string, b: string, t: number): string {
  const channel = (c: string, i: number) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

// The tokens of https://setup.gtkatakura.com.
const TOKENS = {
  light: {
    bg: [220, 33, 99],
    surface: [0, 0, 100],
    ink: [222, 47, 11],
    soft: [219, 16, 36],
    line: [218, 22, 87],
    primary: [192, 82, 26],
    proven: [160, 84, 24],
    observed: [36, 92, 30],
  },
  dark: {
    bg: [224, 44, 7],
    surface: [223, 40, 10],
    ink: [214, 32, 91],
    soft: [215, 20, 68],
    line: [220, 30, 19],
    primary: [188, 86, 53],
    proven: [158, 64, 52],
    observed: [43, 96, 56],
  },
} satisfies Record<string, Record<string, Hsl>>;

type Theme = keyof typeof TOKENS;
type Palette = Record<keyof (typeof TOKENS)["light"] | "primarySoft" | "edge" | "dots", string> & { theme: Theme };

function palette(theme: Theme): Palette {
  const t = Object.fromEntries(Object.entries(TOKENS[theme]).map(([k, v]) => [k, hex(v as Hsl)])) as Omit<
    Palette,
    "theme" | "primarySoft" | "edge" | "dots"
  >;
  return {
    ...t,
    theme,
    primarySoft: mix(t.surface, t.primary, theme === "light" ? 0.09 : 0.14),
    edge: mix(t.line, t.ink, 0.16), // boxes and lines that must stay visible at README size
    dots: mix(t.line, t.primary, 0.35),
  };
}

// ------------------------------------------------------------------ fonts

type Glyph = {
  index: number;
  advanceWidth?: number;
  path: { commands: { type: string; x: number; y: number; x1: number; y1: number; x2: number; y2: number }[] };
};
type Font = { unitsPerEm: number; charToGlyph(c: string): Glyph; getKerningValue(a: Glyph, b: Glyph): number };

const FONTS = {
  sans400: ["ibm-plex-sans", 400],
  sans500: ["ibm-plex-sans", 500],
  sans600: ["ibm-plex-sans", 600],
  mono400: ["ibm-plex-mono", 400],
  mono500: ["ibm-plex-mono", 500],
} as const;
type FontKey = keyof typeof FONTS;

function loadFonts(): Record<FontKey, Font> {
  const out = {} as Record<FontKey, Font>;
  for (const [key, [pkg, weight]] of Object.entries(FONTS)) {
    const file = join(import.meta.dir, "node_modules", "@fontsource", pkg, "files", `${pkg}-latin-${weight}-normal.woff`);
    const buf = readFileSync(file);
    out[key as FontKey] = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  return out;
}

// The brand mark, as a symbol the canvas can place at any size. Its gradient
// id is renamed so it can never meet a glyph's id.
function loadMark(): string {
  const svg = readFileSync(join(assetsDir, "brand", "mark.svg"), "utf8");
  const gradient = svg.match(/<linearGradient id="g"[\s\S]*?<\/linearGradient>/)?.[0];
  const shapes = svg.match(/<\/defs>([\s\S]*)<\/svg>/)?.[1];
  if (!gradient || !shapes) throw new Error("brand/mark.svg does not have the shape this script reads");
  return `${gradient.replace('id="g"', 'id="mark-fill"')}<g id="mark">${shapes.trim().replaceAll("url(#g)", "url(#mark-fill)")}</g>`;
}

// ------------------------------------------------------------- the canvas

// num prints a coordinate: two decimals at most, no trailing zeros.
const num = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type TextStyle = { font: FontKey; size: number; fill: string; tracking?: number };
type Anchor = "start" | "middle" | "end";
type Run = TextStyle & { text: string };

class Canvas {
  private body: string[] = [];
  private defs: string[] = [];
  private glyphIds = new Map<string, string>();

  constructor(
    readonly fonts: Record<FontKey, Font>,
    readonly markDefs: string,
    readonly c: Palette,
    readonly w: number,
    readonly h: number,
    readonly label: string,
  ) {}

  // layout puts a string in font units: each glyph with its pen position.
  private layout(text: string, font: FontKey, size: number, tracking = 0) {
    const f = this.fonts[font];
    const scale = size / f.unitsPerEm;
    const glyphs: { g: Glyph; x: number }[] = [];
    let x = 0;
    let previous: Glyph | undefined;
    for (const ch of text) {
      const g = f.charToGlyph(ch);
      if (g.index === 0) throw new Error(`${font} has no glyph for ${JSON.stringify(ch)} in ${JSON.stringify(text)}`);
      if (previous) x += f.getKerningValue(previous, g) + tracking / scale;
      glyphs.push({ g, x });
      x += g.advanceWidth ?? 0;
      previous = g;
    }
    return { glyphs, width: x * scale, scale };
  }

  measure(text: string, font: FontKey, size: number, tracking = 0): number {
    return this.layout(text, font, size, tracking).width;
  }

  private glyphId(font: FontKey, g: Glyph): string {
    const key = `${font}:${g.index}`;
    const known = this.glyphIds.get(key);
    if (known !== undefined) return known;
    const r = Math.round;
    const d = g.path.commands
      .map((c) => {
        switch (c.type) {
          case "M":
          case "L":
            return `${c.type}${r(c.x)} ${r(c.y)}`;
          case "Q":
            return `Q${r(c.x1)} ${r(c.y1)} ${r(c.x)} ${r(c.y)}`;
          case "C":
            return `C${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} ${r(c.x)} ${r(c.y)}`;
          default:
            return "Z";
        }
      })
      .join("");
    const id = d ? `g${this.defs.length}` : ""; // a space draws nothing
    if (d) this.defs.push(`<path id="${id}" d="${d}"/>`);
    this.glyphIds.set(key, id);
    return id;
  }

  // text draws one line and returns its width. y is the baseline.
  text(text: string, x: number, y: number, style: TextStyle, anchor: Anchor = "start"): number {
    return this.runs([{ text, ...style }], x, y, anchor);
  }

  // runs draws differently styled pieces of one line, one after another.
  runs(runs: Run[], x: number, y: number, anchor: Anchor = "start"): number {
    const laid = runs.map((run) => ({ run, ...this.layout(run.text, run.font, run.size, run.tracking) }));
    const total = laid.reduce((sum, l) => sum + l.width, 0);
    let pen = anchor === "middle" ? x - total / 2 : anchor === "end" ? x - total : x;
    if (pen < 0 || pen + total > this.w) throw new Error(`text leaves the picture: ${runs.map((r) => r.text).join("")}`);
    for (const l of laid) {
      const uses = l.glyphs
        .map(({ g, x: gx }) => {
          const id = this.glyphId(l.run.font, g);
          return id ? `<use href="#${id}"${gx ? ` x="${Math.round(gx)}"` : ""}/>` : "";
        })
        .join("");
      const s = Number(l.scale.toPrecision(5));
      if (uses) this.add(`<g fill="${l.run.fill}" transform="translate(${num(pen)} ${num(y)}) scale(${s} ${-s})">${uses}</g>`);
      pen += l.width;
    }
    return total;
  }

  add(svg: string) {
    this.body.push(svg);
  }

  rect(x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; rx?: number; dash?: boolean }) {
    const stroke = o.stroke ? ` stroke="${o.stroke}" stroke-width="1.5"` : "";
    const dash = o.dash ? ` stroke-dasharray="6 5"` : "";
    this.add(
      `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${o.rx ?? 0}" fill="${o.fill ?? "none"}"${stroke}${dash}/>`,
    );
  }

  line(d: string, stroke: string, width = 1.8) {
    this.add(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`);
  }

  // arrow follows the points and puts a head at the last one.
  arrow(points: [number, number][], color: string) {
    const [x2, y2] = points.at(-1)!;
    const [x1, y1] = points.at(-2)!;
    const a = Math.atan2(y2 - y1, x2 - x1);
    const bx = x2 - Math.cos(a) * 10;
    const by = y2 - Math.sin(a) * 10;
    const path = [...points.slice(0, -1), [bx, by] as const];
    this.line(path.map(([x, y], i) => `${i ? "L" : "M"}${num(x)} ${num(y)}`).join(""), color);
    const px = Math.sin(a) * 5;
    const py = -Math.cos(a) * 5;
    this.add(`<path d="M${num(x2)} ${num(y2)}L${num(bx + px)} ${num(by + py)}L${num(bx - px)} ${num(by - py)}Z" fill="${color}"/>`);
  }

  mark(x: number, y: number, size: number) {
    this.add(`<use href="#mark" transform="translate(${num(x)} ${num(y)}) scale(${num(size / 256)})"/>`);
  }

  // frame draws the card. A glow and a field of dots sit around (gx, gy), as
  // on the site's hero; without them the card is plain, for pictures full of
  // text.
  frame(glow?: { x: number; y: number; r: number }) {
    const { w, h, c } = this;
    this.add(`<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="16" fill="${c.bg}"/>`);
    if (glow) {
      const at = `cx="${glow.x}" cy="${glow.y}" r="${glow.r}" gradientUnits="userSpaceOnUse"`;
      const strength = c.theme === "light" ? 0.17 : 0.2;
      this.defs.push(
        `<radialGradient id="glow" ${at}><stop offset="0" stop-color="${c.primary}" stop-opacity="${strength}"/><stop offset="1" stop-color="${c.primary}" stop-opacity="0"/></radialGradient>`,
        `<radialGradient id="fade" ${at}><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`,
        `<pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1.2" fill="${c.dots}"/></pattern>`,
        `<mask id="dot-area"><rect width="${w}" height="${h}" fill="url(#fade)"/></mask>`,
      );
      this.add(
        `<g clip-path="url(#card)"><rect width="${w}" height="${h}" fill="url(#glow)"/><rect width="${w}" height="${h}" fill="url(#dots)" mask="url(#dot-area)"/></g>`,
      );
    }
    this.add(`<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="16" fill="none" stroke="${c.line}" stroke-width="1.5"/>`);
  }

  toString(): string {
    const { w, h } = this;
    const label = escapeXml(this.label);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">` +
      `<title>${label}</title>` +
      `<defs><clipPath id="card"><rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="15"/></clipPath>${this.markDefs}${this.defs.join("")}</defs>` +
      `${this.body.join("")}</svg>\n`
    );
  }
}

// ------------------------------------------------------------------ pieces

const NAME = "takashi";

// chip draws a rounded label and returns its width.
function chip(cv: Canvas, text: string, x: number, y: number, size = 18): number {
  const w = chipWidth(cv, text, size);
  const h = size + 20;
  cv.rect(x, y, w, h, { fill: cv.c.surface, stroke: cv.c.edge, rx: 8 });
  cv.text(text, x + 14, y + h / 2 + size * 0.34, { font: "mono400", size, fill: cv.c.ink });
  return w;
}

const chipWidth = (cv: Canvas, text: string, size = 18) => cv.measure(text, "mono400", size) + 28;

// caption draws a small label in capitals.
const caption = (cv: Canvas, text: string, x: number, y: number, fill = cv.c.soft) =>
  cv.text(text.toUpperCase(), x, y, { font: "mono500", size: 15, fill, tracking: 1.2 });

// fits throws when a text is wider than the room it has, so a changed word
// fails the script instead of leaving its box.
function fits(cv: Canvas, text: string, font: FontKey, size: number, room: number) {
  const w = cv.measure(text, font, size);
  if (w > room) throw new Error(`${JSON.stringify(text)} is ${Math.ceil(w)} px wide and has ${Math.floor(room)}`);
}

// header draws the crumb, the heading and the lede of a diagram, and returns
// the y under them.
function header(cv: Canvas, crumb: string, heading: string, lede: string[]): number {
  const { c } = cv;
  cv.mark(48, 34, 28);
  cv.text(`${NAME}  /  ${crumb}`, 88, 54, { font: "mono400", size: 18, fill: c.soft });
  cv.text(heading, 48, 112, { font: "sans600", size: 40, fill: c.ink, tracking: -0.6 });
  lede.forEach((l, i) => cv.text(l, 48, 152 + i * 29, { font: "sans400", size: 20, fill: c.soft }));
  return 152 + (lede.length - 1) * 29;
}

// ------------------------------------------------------------------ assets

type Asset = {
  name: string;
  w: number;
  h: number;
  label: string;
  glow?: { x: number; y: number; r: number };
  draw: (cv: Canvas) => void;
};

const COMMAND = "bash <(curl -fsSL setup.gtkatakura.com/install.sh)";

// Skill names on the hero, in rows. The README's table lists them all.
const HERO_SKILLS = [
  ["proof", "review-changes"],
  ["work-verify-claims", "swarm"],
  ["mission", "git-pr", "ci-tune"],
  ["research", "parity", "video"],
  ["ui-review", "code-simplify"],
];

const hero: Asset = {
  name: "banner-hero",
  w: 1200,
  h: 600,
  glow: { x: 900, y: 250, r: 460 },
  label:
    "takashi: one command sets up the whole machine. Shell, apps, coding agents and guards on package downloads, on Omarchy and macOS. " +
    `Or take only the agent skills, for Claude Code, Codex and opencode, such as ${HERO_SKILLS.flat().join(", ")}. ` +
    `The command is ${COMMAND}. It edits files in your home folder: read what it changes first.`,
  draw(cv) {
    const { c } = cv;
    cv.mark(64, 58, 60);
    cv.text(NAME, 142, 102, { font: "mono500", size: 42, fill: c.ink, tracking: -0.6 });

    cv.text("One command sets up", 64, 210, { font: "sans600", size: 64, fill: c.ink, tracking: -1.4 });
    cv.text("the whole machine.", 64, 282, { font: "sans600", size: 64, fill: c.primary, tracking: -1.4 });

    const lede = { font: "sans400", size: 24, fill: c.soft } as const;
    cv.text("Shell, apps, coding agents and guards on package", 64, 340, lede);
    cv.text("downloads, on Omarchy and macOS.", 64, 373, lede);
    cv.text("Or take only the agent skills.", 64, 406, lede);

    // The skills, on the dots.
    const left = 736;
    caption(cv, "Agent skills", left, 104, c.primary);
    HERO_SKILLS.forEach((row, r) => {
      let x = left;
      for (const name of row) x += chip(cv, name, x, 126 + r * 50) + 10;
      if (x - 10 > 1136) throw new Error(`hero row ${row.join(" ")} is too wide`);
    });
    cv.text("for Claude Code, Codex and opencode", left, 404, { font: "sans400", size: 20, fill: c.soft });

    // The command.
    cv.rect(64, 448, 1072, 72, { fill: c.surface, stroke: c.edge, rx: 12 });
    cv.runs(
      [
        { text: "$ ", font: "mono500", size: 26, fill: c.primary },
        { text: COMMAND, font: "mono500", size: 26, fill: c.ink },
      ],
      90,
      493,
    );
    cv.text("It edits files in your home folder. Read what it changes first.", 64, 556, {
      font: "sans400",
      size: 20,
      fill: c.soft,
    });
  },
};

// The README's sections: [file, heading, crumb].
const SECTIONS: [string, string, string][] = [
  ["what-it-does", "What it does", "machine setup · agent harness · package guards"],
  ["set-up-a-machine", "Set up a machine", "Omarchy · macOS · one command"],
  ["what-it-changes", "What it changes", "startup file · agent settings · sudo"],
  ["agent-harness", "Agent harness", "skills · commands · global instructions"],
  ["dependency-download-guards", "Dependency-download guards", "7-day cooldown · malware scanner"],
  ["make-it-yours", "Make it yours", "fork · three boot.sh files · TAKASHI_REF"],
  ["repository-layout", "Repository layout", "omarchy · macbook · shared · docs"],
];

const sections: Asset[] = SECTIONS.map(([file, heading, crumb]) => ({
  name: `section-${file}`,
  w: 960,
  h: 168,
  glow: { x: 800, y: 70, r: 330 },
  label: `${heading}: ${NAME} / ${crumb}`,
  draw(cv) {
    const { c } = cv;
    cv.mark(48, 34, 28);
    cv.text(`${NAME}  /  ${crumb}`, 88, 54, { font: "mono400", size: 18, fill: c.soft });
    cv.text(heading, 48, 124, { font: "sans600", size: 50, fill: c.ink, tracking: -1 });
  },
}));

// What boot.sh, <system>/boot.sh and <system>/install.sh do, in their order.
// The third value marks a step that runs files from shared/.
type Step = [title: string, detail: string, shared?: true];

const OMARCHY_STEPS: Step[] = [
  ["Clone", "deletes ~/.local/share/takashi, clones it again"],
  ["Check and update", "needs x86_64, asks for sudo, updates the system"],
  ["Shared setup", "package guards, agent settings, git aliases", true],
  ["Terminal", "a line in ~/.bashrc, CLI tools, Docker at boot"],
  ["Agent harness", "skills, commands, global instructions", true],
  ["Desktop", "apps, Steam, Hyprland keys; offers a reboot"],
];

const MACOS_STEPS: Step[] = [
  ["Homebrew, git, clone", "deletes ~/.local/share/takashi, clones it again"],
  ["Shell and apps", "a line in ~/.bash_profile, casks and formulas"],
  ["Shared setup", "package guards, agent settings, git aliases", true],
  ["Coding agents", "Claude Code, Codex and five more, with mise"],
  ["Agent harness", "skills, commands, global instructions", true],
  ["The rest", "ai-memory, more CLI tools, Rosetta 2 with sudo"],
];

const describeSteps = (steps: Step[]) =>
  steps.map(([title, detail], i) => `${i + 1}, ${title.toLowerCase().replace("homebrew", "Homebrew")}: ${detail}`).join(". ");

const oneCommand: Asset = {
  name: "diagram-one-command",
  w: 1200,
  h: 888,
  label:
    "What one command does. install.sh is this repository's boot.sh: it reads the system's name. On any system other than Omarchy and macOS it stops and changes nothing. " +
    `On Omarchy: ${describeSteps(OMARCHY_STEPS)}. ` +
    `On macOS: ${describeSteps(MACOS_STEPS)}. ` +
    "The shared setup and the agent harness run from the same files in shared/ on both systems.",
  draw(cv) {
    const { c } = cv;
    const top = header(cv, "set up a machine", "One command, two systems, one shared setup", [
      "Each system has its own script and its own order. The highlighted steps run the same files from shared/.",
    ]);

    // The command, the question and the way out.
    const y = top + 40;
    const h = 64;
    const mid = y + h / 2;
    cv.rect(48, y, 560, h, { fill: c.surface, stroke: c.edge, rx: 10 });
    fits(cv, COMMAND, "mono400", 17, 560 - 32);
    cv.text(COMMAND, 66, mid + 6, { font: "mono400", size: 17, fill: c.ink });
    cv.rect(652, y, 236, h, { fill: c.surface, stroke: c.edge, rx: 10 });
    cv.text("boot.sh", 670, y + 28, { font: "mono500", size: 18, fill: c.ink });
    cv.text("which system is this?", 670, y + 51, { font: "sans400", size: 18, fill: c.soft });
    cv.arrow([[608, mid], [650, mid]], c.primary);
    cv.arrow([[888, mid], [930, mid]], c.soft);
    cv.text("any other: it stops,", 944, mid - 5, { font: "sans400", size: 18, fill: c.soft });
    cv.text("nothing is changed", 944, mid + 18, { font: "sans400", size: 18, fill: c.soft });

    // One column per system.
    const columnTop = y + h + 62;
    const columnW = 540;
    const row = 76;
    const columns: [number, string, Step[]][] = [
      [48, "Omarchy", OMARCHY_STEPS],
      [612, "macOS", MACOS_STEPS],
    ];
    const fork = y + h + 30;
    for (const [x, name, steps] of columns) {
      cv.arrow([[770, y + h], [770, fork], [x + columnW / 2, fork], [x + columnW / 2, columnTop - 2]], c.primary);
      cv.rect(x, columnTop, columnW, 56 + steps.length * row + 10, { stroke: c.edge, rx: 14, dash: true });
      caption(cv, name, x + 24, columnTop + 34, c.primary);
      steps.forEach(([title, detail, shared], i) => {
        const sy = columnTop + 54 + i * row;
        cv.rect(x + 16, sy, columnW - 32, row - 10, {
          fill: shared ? c.primarySoft : c.surface,
          stroke: shared ? c.primary : c.line,
          rx: 10,
        });
        cv.text(String(i + 1), x + 42, sy + 40, { font: "mono500", size: 20, fill: c.primary }, "middle");
        cv.text(title, x + 68, sy + 28, { font: "sans600", size: 20, fill: c.ink });
        fits(cv, detail, "sans400", 18, columnW - 32 - 52 - 14);
        cv.text(detail, x + 68, sy + 52, { font: "sans400", size: 18, fill: c.soft });
        if (shared) cv.text("shared/", x + columnW - 30, sy + 28, { font: "mono400", size: 16, fill: c.primary }, "end");
      });
    }
  },
};

// What shared/install/agent-skills.sh puts where. A cell without a way (copy
// or link) has nothing on disk.
type Cell = { text: string; note?: string; way?: "copy" | "link" };
type Row = { source: string; what: string[]; cells: [claude: Cell, codex: Cell, opencode: Cell] };

const AGENTS = ["Claude Code", "Codex", "opencode"];
const HARNESS: Row[] = [
  {
    source: "skills/",
    what: ["the skills here, and", "others from a lock file"],
    cells: [
      { text: "~/.claude/skills", way: "copy" },
      { text: "~/.agents/skills", way: "copy" },
      { text: "~/.agents/skills", way: "copy" },
    ],
  },
  {
    source: "prompts/",
    what: ["slash commands"],
    cells: [
      { text: "~/.claude/commands", way: "link" },
      { text: "no commands:", note: "type $ and a skill's name" },
      { text: "~/.config/opencode/commands", way: "link" },
    ],
  },
  {
    source: "AGENTS.md",
    what: ["global instructions"],
    cells: [
      { text: "~/.claude/CLAUDE.md", note: "a marked block", way: "copy" },
      { text: "~/.codex/AGENTS.md", note: "a marked block", way: "copy" },
      { text: "~/.config/opencode/AGENTS.md", way: "link" },
    ],
  },
  {
    source: "opencode/",
    what: ["two agents, and the", "MCP servers"],
    cells: [
      { text: "not used" },
      { text: "not used" },
      { text: "~/.config/opencode", note: "agents/, opencode.jsonc", way: "link" },
    ],
  },
];

const describeRow = ({ source, cells }: Row) => {
  const parts = cells.flatMap((cell, i) =>
    cell.way ? [`${cell.way === "copy" ? "copied" : "linked"} to ${cell.text}${cell.note ? ` (${cell.note})` : ""} for ${AGENTS[i]}`] : [],
  );
  return `${source} is ${parts.join(", ")}.`;
};

const harness: Asset = {
  name: "diagram-harness",
  w: 1200,
  h: 708,
  label:
    "Where shared/install/agent-skills.sh puts the folder shared/defaults/agents for each agent. " +
    `${HARNESS.map(describeRow).join(" ")} Codex has no slash commands: type $ and a skill's name. ` +
    "A link follows the repository on its own. A copy changes only when the script runs again.",
  draw(cv) {
    const { c } = cv;
    const top = header(cv, "agent harness", "One folder, wired into three agents", [
      "A link follows the repository on its own. A copy changes only when agent-skills.sh runs again.",
    ]);

    const sourceW = 216;
    const gap = 12;
    const columnW = (1104 - sourceW - 3 * gap) / 3;
    const columnX = (i: number) => 48 + sourceW + gap + i * (columnW + gap);
    const headY = top + 52;
    cv.text("shared/defaults/agents", 48, headY, { font: "mono400", size: 15, fill: c.soft });
    AGENTS.forEach((agent, i) => cv.text(agent, columnX(i) + 2, headY, { font: "sans600", size: 21, fill: c.ink }));

    const rowH = 100;
    HARNESS.forEach(({ source, what, cells }, r) => {
      const y = headY + 20 + r * (rowH + gap);
      cv.text(source, 48, y + 34, { font: "mono500", size: 20, fill: c.primary });
      what.forEach((line, i) => {
        fits(cv, line, "sans400", 18, sourceW - 8);
        cv.text(line, 48, y + 60 + i * 23, { font: "sans400", size: 18, fill: c.soft });
      });
      cells.forEach((cell, i) => {
        const x = columnX(i);
        if (!cell.way) {
          cv.text(cell.text, x + 16, y + 38, { font: "sans400", size: 18, fill: c.soft });
          if (cell.note) cv.text(cell.note, x + 16, y + 62, { font: "sans400", size: 18, fill: c.soft });
          return;
        }
        const color = cell.way === "link" ? c.proven : c.observed;
        cv.rect(x, y, columnW, rowH, { fill: c.surface, stroke: color, rx: 10, dash: cell.way === "copy" });
        fits(cv, cell.text, "mono400", 15, columnW - 24);
        cv.text(cell.text, x + 14, y + 38, { font: "mono400", size: 15, fill: c.ink });
        const way = cv.text(cell.way, x + 14, y + 74, { font: "mono500", size: 17, fill: color });
        if (cell.note) {
          fits(cv, cell.note, "sans400", 17, columnW - way - 40);
          cv.text(cell.note, x + 14 + way + 12, y + 74, { font: "sans400", size: 17, fill: c.soft });
        }
      });
    });
  },
};

const ASSETS: Asset[] = [hero, ...sections, oneCommand, harness];

// render draws every asset in both themes: file name → SVG.
export function render(): Map<string, string> {
  const fonts = loadFonts();
  const mark = loadMark();
  const out = new Map<string, string>();
  for (const asset of ASSETS) {
    for (const theme of ["light", "dark"] as const) {
      const cv = new Canvas(fonts, mark, palette(theme), asset.w, asset.h, asset.label);
      cv.frame(asset.glow);
      asset.draw(cv);
      out.set(`${asset.name}-${theme}.svg`, cv.toString());
    }
  }
  return out;
}

if (import.meta.main) {
  const flag = process.argv.indexOf("--out");
  const dir = flag > 0 ? process.argv[flag + 1]! : assetsDir;
  mkdirSync(dir, { recursive: true });
  const files = render();
  for (const [name, svg] of files) writeFileSync(join(dir, name), svg);
  console.log(`Wrote ${files.size} SVGs to ${dir}`);
}
