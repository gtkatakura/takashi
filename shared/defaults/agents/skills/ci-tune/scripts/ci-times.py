#!/usr/bin/env python3
"""Measure a GitHub Actions workflow from the jobs API: wall, machine and queue time per run,
and the median duration of every job and of each step of the slowest jobs.

Usage: ci-times.py OWNER/REPO [--workflow NAME_OR_FILE] [--event pull_request] [--branch B]
                   [--runs 5] [--run-id ID ...] [--json]

Without --workflow it picks the workflow with the most successful runs for the event.
Needs `gh` authenticated. Check-run times can trail a job's own log when GitHub is degraded:
for a disputed number, read the job log's first and last timestamps.
"""
import argparse, json, statistics, subprocess, sys
from datetime import datetime


def gh(path):
    r = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"gh api {path}: {r.stderr.strip()}")
    return json.loads(r.stdout)


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def secs(a, b):
    return (ts(b) - ts(a)).total_seconds()


def med(xs):
    return round(statistics.median(xs)) if xs else None


def fmt(s):
    return "—" if s is None else f"{int(s) // 60}m{int(s) % 60:02d}s"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("repo")
    p.add_argument("--workflow")
    p.add_argument("--event", default="pull_request")
    p.add_argument("--branch")
    p.add_argument("--runs", type=int, default=5)
    p.add_argument("--run-id", nargs="*", default=[])
    p.add_argument("--json", action="store_true")
    a = p.parse_args()

    if a.run_id:
        runs = [gh(f"repos/{a.repo}/actions/runs/{i}") for i in a.run_id]
    else:
        q = f"repos/{a.repo}/actions/runs?status=success&per_page=100&event={a.event}"
        if a.branch:
            q += f"&branch={a.branch}"
        runs = gh(q)["workflow_runs"]
        if a.workflow:
            runs = [r for r in runs if a.workflow in (r["name"], r["path"].split("/")[-1])]
        else:
            names = [r["name"] for r in runs]
            runs = [r for r in runs if names and r["name"] == max(set(names), key=names.count)]
        runs = runs[: a.runs]
    if not runs:
        sys.exit("no matching runs")

    per_run, jobs_d, jobs_q, steps_d = [], {}, {}, {}
    for r in runs:
        jobs = [j for j in gh(f"repos/{a.repo}/actions/runs/{r['id']}/jobs?per_page=100")["jobs"]
                if j.get("started_at") and j.get("completed_at") and j["conclusion"] != "skipped"]
        if not jobs:
            continue
        wall = secs(min(j["created_at"] for j in jobs), max(j["completed_at"] for j in jobs))
        machine = sum(secs(j["started_at"], j["completed_at"]) for j in jobs)
        queue = sum(max(0, secs(j["created_at"], j["started_at"])) for j in jobs)
        per_run.append({"id": r["id"], "sha": r["head_sha"][:9], "wall": wall, "machine": machine, "queue": queue})
        for j in jobs:
            jobs_d.setdefault(j["name"], []).append(secs(j["started_at"], j["completed_at"]))
            jobs_q.setdefault(j["name"], []).append(max(0, secs(j["created_at"], j["started_at"])))
            for s in j.get("steps") or []:
                if s.get("started_at") and s.get("completed_at"):
                    steps_d.setdefault(j["name"], {}).setdefault(s["name"], []).append(
                        secs(s["started_at"], s["completed_at"]))

    out = {
        "repo": a.repo, "workflow": runs[0]["name"], "runs": per_run,
        "wall": med([x["wall"] for x in per_run]), "machine": med([x["machine"] for x in per_run]),
        "queue": med([x["queue"] for x in per_run]),
        "jobs": {k: {"dur": med(v), "queue": med(jobs_q[k]),
                     "steps": {s: med(d) for s, d in sorted(steps_d.get(k, {}).items(), key=lambda kv: -statistics.median(kv[1]))[:6]}}
                 for k, v in sorted(jobs_d.items(), key=lambda kv: -statistics.median(kv[1]))},
    }
    if a.json:
        print(json.dumps(out, indent=1))
        return
    print(f"{a.repo} · {out['workflow']} · {len(per_run)} runs ({', '.join(x['sha'] for x in per_run)})")
    print(f"wall {fmt(out['wall'])} · machine {fmt(out['machine'])} · queue (sum of jobs) {fmt(out['queue'])}  [medians]")
    for k, v in list(out["jobs"].items())[:10]:
        print(f"  {fmt(v['dur']):>7}  queue {fmt(v['queue']):>6}  {k}")
        for s, d in list(v["steps"].items())[:4]:
            print(f"           {fmt(d):>7}  · {s}")


if __name__ == "__main__":
    main()
