#!/usr/bin/env python3
"""Check a README against the mechanical rules of the house style.

Usage: readme-check.py [README.md]

Checks, outside fenced code blocks:
  - one H1 (`# name`);
  - every `##` heading sits right under its section banner, and every section banner
    has its `##` heading (a `<a id>` line between them is allowed);
  - every generated picture (`.github/readme/assets`, or wherever it lives) comes as a `-light` and `-dark` pair, both on disk;
  - alt text: a section banner says more than its heading, a hero or diagram says
    what the picture shows (40 characters at least);
  - every `#anchor` link resolves to a heading or an explicit id;
  - every relative link, src and srcset points to a file or directory that exists.

Prints one line per finding, `README.md:LINE: rule: detail`, and exits 1 when there
is any, 0 when there is none.
"""
import os, re, sys

FENCE = re.compile(r"^\s*(```|~~~)")
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
PICTURE_SRC = re.compile(r'(?:srcset|src)="([^"]+)"')
ALT = re.compile(r'alt="([^"]*)"')
ANCHOR_ID = re.compile(r'<a\s+(?:id|name)="([^"]+)"')
HREF_ANCHOR = re.compile(r'(?:href="#([^"]+)"|\]\(#([^)\s]+)\))')
REL_LINK = re.compile(r'(?:href|src|srcset)="([^"#][^"]*)"|\]\(([^)\s#][^)\s]*)\)')
ASSET = re.compile(r"(?:^|/)(banner-hero|section-[\w-]+?|diagram-[\w-]+?)-(light|dark)\.svg$")


def slug(text):
    """GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens."""
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"[`*~]|\[([^\]]*)\]\([^)]*\)", lambda m: m.group(1) or "", text)
    return re.sub(r"[^\w\- ]", "", text.strip().lower()).replace(" ", "-")


def blocks(lines):
    """Yield (start line, text) of each <picture>…</picture> or lone <img> outside code."""
    i = 0
    while i < len(lines):
        if "<picture" in lines[i]:
            j = i
            while j < len(lines) and "</picture>" not in lines[j]:
                j += 1
            yield i, j, "\n".join(lines[i : j + 1])
            i = j + 1
        else:
            i += 1


def check(path):
    root = os.path.dirname(os.path.abspath(path))
    with open(path, encoding="utf-8") as f:
        raw = f.read().splitlines()
    # Blank out fenced code so nothing inside it counts.
    lines, inside = [], False
    for line in raw:
        if FENCE.match(line):
            inside = not inside
            lines.append("")
        else:
            lines.append("" if inside else line)

    out = []
    say = lambda n, rule, detail: out.append(f"{os.path.basename(path)}:{n + 1}: {rule}: {detail}")

    headings = [(n, len(m.group(1)), m.group(2)) for n, l in enumerate(lines) if (m := HEADING.match(l))]
    h1 = [h for h in headings if h[1] == 1] + [(n, 1, "") for n, l in enumerate(lines) if "<h1" in l]
    if len(h1) != 1:
        say(h1[1][0] if h1 else 0, "h1", f"want one H1, found {len(h1)}")

    # Anchors: heading slugs (with GitHub's -1, -2 for repeats) and explicit ids.
    anchors, seen = set(), {}
    for _, _, text in headings:
        s = slug(text)
        anchors.add(f"{s}-{seen[s]}" if s in seen else s)
        seen[s] = seen.get(s, 0) + 1
    for l in lines:
        anchors.update(ANCHOR_ID.findall(l))
        anchors.update(re.findall(r'\sid="([^"]+)"', l))
    for n, l in enumerate(lines):
        for a, b in HREF_ANCHOR.findall(l):
            if (a or b) not in anchors:
                say(n, "anchor", f"#{a or b} matches no heading or id")

    # Relative links, src and srcset.
    for n, l in enumerate(lines):
        for a, b in REL_LINK.findall(l):
            target = (a or b).split("#")[0].split("?")[0]
            if not target or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("//"):
                continue
            if not os.path.exists(os.path.join(root, target.lstrip("/"))):
                say(n, "link", f"{target} does not exist")

    # Pictures: theme pairs, alt text, banner and heading pairing.
    banner_at = {}  # line after the picture -> heading text expected
    for start, end, block in blocks(lines):
        srcs = PICTURE_SRC.findall(block)
        alt = (ALT.findall(block) or [""])[0]
        names = {m.group(1): set() for s in srcs if (m := ASSET.search(s))}
        for s in srcs:
            if m := ASSET.search(s):
                names[m.group(1)].add(m.group(2))
        for name, themes in names.items():
            if themes != {"light", "dark"}:
                say(start, "theme-pair", f"{name} has only {', '.join(sorted(themes))}")
        if not names:
            continue
        name = next(iter(names))
        if name.startswith("section-"):
            banner_at[end] = (start, alt)
        elif len(alt) < 40:
            say(start, "alt", f"{name} alt says too little to replace the picture: {alt!r}")

    h2_lines = {n: text for n, level, text in headings if level == 2}
    paired = set()
    for end, (start, alt) in banner_at.items():
        n = end + 1
        while n < len(lines) and (not lines[n].strip() or ANCHOR_ID.match(lines[n].strip())):
            n += 1
        if n in h2_lines:
            paired.add(n)
            heading = re.sub(r"[`*]", "", h2_lines[n]).strip().lower()
            if alt.strip().lower() in ("", heading):
                say(start, "alt", f"section banner alt only repeats its heading: {alt!r}; add the crumb")
        else:
            say(start, "banner-heading", "section banner has no ## heading right under it")
    for n, text in h2_lines.items():
        if n not in paired:
            say(n, "banner-heading", f"## {text} has no section banner right above it")
    return out


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "README.md"
    findings = check(path)
    print("\n".join(findings) if findings else f"{path}: clean")
    sys.exit(1 if findings else 0)


if __name__ == "__main__":
    main()
