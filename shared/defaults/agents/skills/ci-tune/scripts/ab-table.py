#!/usr/bin/env python3
"""Render a before/after Markdown table for a PR description from GitHub Actions job runs.

Usage:
  ab-table.py OWNER/REPO [--job "Lint" [--step "Lint"]] [--title "CI, cold, 2-CPU runner"]
              --before RUN_ID[:ATTEMPT] ... --after RUN_ID[:ATTEMPT] ...

Without --job it times the whole run: first job created to last job completed (the PR's wall time).

Each RUN_ID:ATTEMPT is one sample (a rerun of the job is a new attempt of the same run).
Times come from the jobs API (job and step start/end); for a disputed number read the job log.
A step that never ended (runner lost) counts until the job ended and is shown as a lower bound (≥).
"""
import argparse, json, statistics, subprocess, sys
from datetime import datetime


def gh(path):
    r = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"gh api {path}: {r.stderr.strip()}")
    return json.loads(r.stdout)


def secs(a, b):
    f = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (f(b) - f(a)).total_seconds()


def sample(repo, spec, job, step):
    run, _, attempt = spec.partition(":")
    path = f"repos/{repo}/actions/runs/{run}/attempts/{attempt}/jobs" if attempt else f"repos/{repo}/actions/runs/{run}/jobs"
    alljobs = gh(path + "?per_page=100")["jobs"]
    if not job:
        ran = [j for j in alljobs if j.get("started_at") and j.get("completed_at") and j["conclusion"] not in ("skipped", "cancelled")]
        if not ran:
            sys.exit(f"run {spec}: no job ran")
        wall = (max(datetime.fromisoformat(j["completed_at"].replace("Z", "+00:00")) for j in ran)
                - min(datetime.fromisoformat(j["created_at"].replace("Z", "+00:00")) for j in ran)).total_seconds()
        return {"url": ran[0]["html_url"].split("/job/")[0], "sha": ran[0]["head_sha"][:9], "lower": False, "job": wall, "step": None}
    jobs = [j for j in alljobs if j["name"] == job]
    if not jobs:
        sys.exit(f"run {spec}: no job named {job!r}")
    j = jobs[0]
    out = {"url": j["html_url"], "sha": j["head_sha"][:9], "lower": False,
           "job": secs(j["started_at"], j["completed_at"]), "step": None}
    if step:
        s = [s for s in j["steps"] if s["name"] == step and s.get("started_at")]
        if not s:
            sys.exit(f"run {spec}: job {job!r} has no step {step!r}")
        end = s[0].get("completed_at") or j["completed_at"]
        out["lower"] = not s[0].get("completed_at") or s[0]["conclusion"] not in ("success", "failure")
        out["step"] = secs(s[0]["started_at"], end)
    return out


def fmt(s):
    return f"{int(s) // 60}m{int(s) % 60:02d}s"


def cell(xs, lower):
    if not xs:
        return "—"
    m = statistics.median(xs)
    rng = f" ({fmt(min(xs))}–{fmt(max(xs))})" if len(xs) > 1 else ""
    return f"{'≥ ' if lower else ''}{fmt(m)}{rng}"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("repo")
    p.add_argument("--job", help="omit to time the whole run (wall)")
    p.add_argument("--step")
    p.add_argument("--title", default="CI")
    p.add_argument("--before", nargs="+", required=True)
    p.add_argument("--after", nargs="+", required=True)
    a = p.parse_args()
    B = [sample(a.repo, r, a.job, a.step) for r in a.before]
    A = [sample(a.repo, r, a.job, a.step) for r in a.after]
    print(f"### {a.title} (n = {len(B)} before, {len(A)} after)\n")
    print("| What | Before (median, range) | After (median, range) | Δ % |")
    print("| --- | ---: | ---: | ---: |")
    for key, label in (("step", f"{a.job} · `{a.step}` step"), ("job", f"{a.job} · whole job" if a.job else "Whole run (wall)")):
        if key == "step" and not a.step:
            continue
        b = [x[key] for x in B]; f = [x[key] for x in A]
        lb = any(x["lower"] for x in B) if key == "step" else False
        la = any(x["lower"] for x in A) if key == "step" else False
        d = (statistics.median(f) - statistics.median(b)) / statistics.median(b) * 100
        d = "—" if lb or la else f"**{d:+.1f}%**"
        print(f"| {label} | {cell(b, lb)} | {cell(f, la)} | {d} |")
    links = lambda xs: ", ".join(f"[{i + 1}]({x['url']})" for i, x in enumerate(xs))
    print(f"\nRuns: before {links(B)} (`{B[0]['sha']}`); after {links(A)} (`{A[0]['sha']}`).")
    if any(x["lower"] for x in B + A):
        print("\n`≥` marks a step that never finished (runner lost or job cancelled): its time is a lower bound and it has no Δ.")


if __name__ == "__main__":
    main()
