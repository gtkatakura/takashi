#!/usr/bin/env python3
"""Tests for readme-check.py: python3 -I readme_check_test.py"""
import importlib.util, os, tempfile, unittest

spec = importlib.util.spec_from_file_location("rc", os.path.join(os.path.dirname(__file__), "readme-check.py"))
rc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rc)

HERO_ALT = "demo: checks one thing offline, at install and in CI, with an exit code as verdict."


def banner(name, alt):
    return (
        f'<picture>\n  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/assets/{name}-dark.svg">\n'
        f'  <img src=".github/readme/assets/{name}-light.svg" alt="{alt}" width="100%">\n</picture>\n'
    )


class Check(unittest.TestCase):
    def run_on(self, text, assets=("banner-hero", "section-install")):
        d = tempfile.mkdtemp()
        os.makedirs(os.path.join(d, ".github/readme/assets"))
        for a in assets:
            for t in ("light", "dark"):
                open(os.path.join(d, f".github/readme/assets/{a}-{t}.svg"), "w").close()
        p = os.path.join(d, "README.md")
        with open(p, "w") as f:
            f.write(text)
        return [f.split(": ")[1] for f in rc.check(p)]

    def test_clean(self):
        text = (
            banner("banner-hero", HERO_ALT)
            + '<p align="center"><a href="#install">Install</a></p>\n\n# demo\n\nIntro.\n\n'
            + banner("section-install", "Install: demo / curl · mise")
            + "\n## Install\n\n```sh\n# not a heading\n```\n"
        )
        self.assertEqual(self.run_on(text), [])

    def test_findings(self):
        text = (
            banner("banner-hero", "demo")  # alt too short
            + "[gone](#nowhere) [missing](docs/nope.md)\n\n"  # anchor, link
            + banner("section-install", "Install")  # alt repeats heading
            + "\n## Install\n\n## Usage\n"  # no H1, Usage has no banner
            + banner("section-orphan", "Orphan: demo / x")  # no heading, no files
        )
        self.assertEqual(
            sorted(self.run_on(text)),
            sorted(["h1", "anchor", "link", "alt", "alt", "banner-heading", "banner-heading", "link", "link"]),
        )

    def test_theme_pair(self):
        text = '<picture><img src=".github/readme/assets/diagram-flow-light.svg" alt="' + "x" * 50 + '"></picture>\n\n# demo\n'
        self.assertEqual(self.run_on(text, assets=("diagram-flow",)), ["theme-pair"])

    def test_slug(self):
        self.assertEqual(rc.slug("Hotplug: two ways, you `choose`"), "hotplug-two-ways-you-choose")
        self.assertEqual(rc.slug("[Docs](x.md) and go_mod"), "docs-and-go_mod")


if __name__ == "__main__":
    unittest.main()
