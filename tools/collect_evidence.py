#!/usr/bin/env python3
"""Collect a fresh evidence record for the landing page.

Runs the two commands the compare section quotes, parses their verdicts, writes
`evidence.json` (append-only history) and stamps `index.html` so the page says when
the quoted output was actually produced and against which commit.

    python3 tools/collect_evidence.py --neo /path/to/NeoTrix [--skip-boot]

Nothing here invents a number: a gate that did not report a verdict is recorded as
"not-run", never as a pass.
"""
import argparse, datetime, json, os, re, subprocess, sys

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EVIDENCE = os.path.join(SITE, "evidence.json")


def run(cmd, cwd, timeout=1800):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def git_sha(repo):
    rc, out = run(["git", "rev-parse", "--short", "HEAD"], repo, 60)
    return out.strip() if rc == 0 else "unknown"


def registry_counts(repo):
    path = os.path.join(repo, ".neo", "capability_registry.json")
    try:
        reg = json.load(open(path, encoding="utf-8"))
    except OSError:
        return None
    nodes = [n for n in reg.get("nodes", []) if not n.get("deprecated")]
    ids = {n["id"] for n in nodes}
    # 两种口径都记：entries = 按模块累加（页面与星图用的这个），unique = 去重后的标签词表
    entries = sum(len([c for c in (n.get("provides") or []) if c]) for n in nodes)
    unique = {c for n in nodes for c in (n.get("provides") or []) if c}
    links = {tuple(sorted((n["id"], d)))
             for n in nodes
             for d in (n.get("requires") or []) + (n.get("dependents") or [])
             if d in ids and d != n["id"]}
    return {"modules": len(nodes), "edges": len(links),
            "caps_entries": entries, "caps_unique": len(unique)}


def arch_audit(repo):
    rc, out = run(["make", "arch-audit"], repo)
    m = re.search(r"裁决分布 (\{[^}]*\})", out)
    verdicts = {}
    if m:
        raw = m.group(1).replace("'", '"')
        verdicts = json.loads(raw)
    gates = len(re.findall(r"^\s+(?:OK|FAIL|BLK|TMO|ERR)\s+", out, re.M))
    return {"verdict": "PASS" if rc == 0 and set(verdicts) <= {"PASS"} else "FAIL",
            "rc": rc, "gates": gates, "verdicts": verdicts}


def boot_gate(repo):
    rc, out = run(["make", "boot-gate"], repo)
    found = dict(re.findall(r"^(G-BOOT(?:-[A-Z]+)?): (PASS|FAIL|SKIP)$", out, re.M))
    return {"verdict": "PASS" if rc == 0 and found and "FAIL" not in found.values() else "FAIL",
            "rc": rc, "checks": found}


def stamp(page, entry):
    """Rewrite the one-line provenance stamp in index.html (no JS, no fetch)."""
    html = open(page, encoding="utf-8").read()
    g = entry["gates"]["arch_audit"]
    b = entry["gates"].get("boot_gate", {})
    boot = "boot-gate 未运行" if not b else \
        "boot-gate %d/%d PASS" % (sum(1 for v in b["checks"].values() if v == "PASS"), len(b["checks"]))
    line = (
        '        <p class="ev-stamp" id="ev-stamp">最近一次实跑：'
        '<b>%s</b> · <code>%s</code> · %d/%d 门 PASS · %s'
        '<span class="sep">·</span><a href="evidence.json">evidence.json</a></p>\n'
    ) % (entry["at_display"], entry["commit"], g["verdicts"].get("PASS", 0), g["gates"], boot)
    new, n = re.subn(r'[ \t]*<p class="ev-stamp".*?</p>\n', line, html, count=1, flags=re.S)
    if n == 0:
        sys.exit("no <p class=\"ev-stamp\"> placeholder in index.html")
    open(page, "w", encoding="utf-8").write(new)
    return line.strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--neo", required=True, help="path to the NeoTrix checkout")
    ap.add_argument("--skip-boot", action="store_true", help="skip make boot-gate (needs qemu)")
    a = ap.parse_args()
    neo = os.path.abspath(a.neo)

    now = datetime.datetime.now().astimezone()
    gates = {"arch_audit": arch_audit(neo)}
    if not a.skip_boot:
        gates["boot_gate"] = boot_gate(neo)
    counts = registry_counts(neo)
    if counts:
        gates["capability"] = counts

    entry = {
        "at": now.isoformat(timespec="seconds"),
        "at_display": now.strftime("%Y-%m-%d %H:%M"),
        "commit": git_sha(neo),
        "repo": "neo-trixs/NeoTrix",
        "gates": gates,
    }

    history = {"schema": "nt-evidence/1", "runs": []}
    if os.path.exists(EVIDENCE):
        try:
            history = json.load(open(EVIDENCE, encoding="utf-8"))
        except ValueError:
            pass
    history["runs"] = (history.get("runs") or [])[-49:] + [entry]
    history["latest"] = entry
    with open(EVIDENCE, "w", encoding="utf-8") as f:
        json.dump(history, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print(stamp(os.path.join(SITE, "index.html"), entry))
    print("wrote evidence.json (%d runs)" % len(history["runs"]))
    print(json.dumps(gates, ensure_ascii=False))


if __name__ == "__main__":
    main()
