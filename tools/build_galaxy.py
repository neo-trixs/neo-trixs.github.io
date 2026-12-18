#!/usr/bin/env python3
"""Build the GALAXY capability network from the **capability registry**.

Source of truth: `<repo>/.neo/capability_registry.json` — the same file the topology
gate reconciles against real code paths. The landing page describes every planet as
"a capability module from .neo/capability_registry.json", so the map must be derived
from that file and not from a filesystem scan.

That was the earlier bug (fixed 2026-12-18): the script walked `neotrix-core/src`
and mapped filenames to domains, which silently drifted from the registry —
the page showed 373 planets / 931 tags / 87 edges while the registry held
416 modules / 998 tags / 94 edges. A map built from a different source than the
number printed next to it is worse than no map: it looks authoritative.

Output: RegistryExport-style JSON consumed by index.html and starmap.html:
  {"nodes":[{"id","domain","layer","caps"}],"edges":[["a","b"],...]}

Usage:
    python3 tools/build_galaxy.py /path/to/Neo [out.js]

With no out path it prints the counts only (a cheap check).
"""

import json
import os
import sys

REGISTRY = ".neo/capability_registry.json"


def load_registry(repo):
    path = os.path.join(repo, REGISTRY)
    try:
        reg = json.load(open(path, encoding="utf-8"))
    except OSError as exc:
        sys.exit("cannot read %s: %s" % (path, exc))
    return [n for n in reg.get("nodes", []) if not n.get("deprecated")]


def build(repo):
    nodes = load_registry(repo)
    ids = {n["id"] for n in nodes}

    planets = [
        {
            "id": n["id"],
            "domain": n.get("domain") or "unknown",
            "layer": n.get("layer") or "unknown",
            "caps": [c for c in (n.get("provides") or []) if c],
        }
        for n in nodes
    ]

    # 与 tools/collect_evidence.py 的 registry_counts 用**同一条**边口径：
    # requires + dependents 双向去重成无向对，且两端都必须是活着的节点。
    # 口径分叉过一次（星图 87 条 vs 证据 94 条），所以这里照抄而不是"再想一遍"。
    links = {
        tuple(sorted((n["id"], d)))
        for n in nodes
        for d in (n.get("requires") or []) + (n.get("dependents") or [])
        if d in ids and d != n["id"]
    }
    edges = sorted([a, b] for a, b in links)

    planets.sort(key=lambda p: p["id"])
    return {"nodes": planets, "edges": edges}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    repo = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else None
    galaxy = build(repo)
    caps = sum(len(p["caps"]) for p in galaxy["nodes"])
    unique = {c for p in galaxy["nodes"] for c in p["caps"]}
    if out:
        with open(out, "w", encoding="utf-8") as f:
            f.write("const GALAXY = " + json.dumps(galaxy, ensure_ascii=False) + ";\n")
    print(
        "nodes %d, edges %d, caps %d (%d unique)"
        % (len(galaxy["nodes"]), len(galaxy["edges"]), caps, len(unique))
    )


if __name__ == "__main__":
    main()
