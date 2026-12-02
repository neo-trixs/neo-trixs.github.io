#!/usr/bin/env python3
"""Build the GALAXY capability network for the star map.

Two modes:

1. registry mode (default, deterministic and curated):
   reads `.neo/capability_registry.json` from the NeoTrix repo — the single
   source of truth for capability nodes, checked against the code tree by
   `plugins/scripts/ops/nt_capability_topology.py`. Node = capability module,
   caps = its `provides` tags, edges = requires/dependents links.

2. code mode (fallback):
   python3 tools/build_galaxy.py --code /path/to/neotrix
   scans neo-core/src for nt_* modules and derives nodes from filenames.

Usage:
  python3 tools/build_galaxy.py /path/to/neotrix -o galaxy.js
  python3 tools/build_galaxy.py /path/to/neotrix --check tools/galaxy.expected.json
  python3 tools/build_galaxy.py /path/to/neotrix --pin tools/galaxy.expected.json
  python3 tools/build_galaxy.py /path/to/neotrix --publish .
"""

import json
import os
import re
import sys
from collections import defaultdict

# registry domain -> the four display dimensions used by the star map
DOMAIN_XIANG = {
    "core": "core",
    "memory": "memory",
    "mind": "mind",
    "act": "act",
    "io": "io",
    "world": "world",
    "shield": "shield",
    "repair": "repair",
    # capability families that live beside the eight code galaxies
    "file_ability": "io",
    "meta": "mind",
    "governance": "core",
    "nexus": "core",
    "neobot": "act",
}

# registry abstraction layer -> the map's three code shells
LAYER_SHELL = {
    "primitive": "l1composite",
    "composite": "l1composite",
    "orchestrator": "l2orchestrator",
    "domainservice": "l3domainservice",
    "capability": "l3domainservice",
    "cognition": "l3domainservice",
    "self": "l3domainservice",
    "world": "l3domainservice",
    "autonomic": "l3domainservice",
    "memory": "l3domainservice",
}


def from_registry(root: str) -> dict:
    path = os.path.join(root, ".neo", "capability_registry.json")
    reg = json.load(open(path, encoding="utf-8"))
    raw = [n for n in reg["nodes"] if not n.get("deprecated")]
    ids = {n["id"] for n in raw}

    nodes = []
    for n in sorted(raw, key=lambda x: x["id"]):
        domain = DOMAIN_XIANG.get(n.get("domain"), "core")
        caps = [c for c in (n.get("provides") or []) if c]
        nodes.append({
            "id": n["id"],
            "domain": domain,
            "layer": LAYER_SHELL.get(n.get("layer"), "l2orchestrator"),
            "caps": caps,
        })

    links = set()
    for n in raw:
        for dep in (n.get("requires") or []) + (n.get("dependents") or []):
            if dep in ids and dep != n["id"]:
                links.add(tuple(sorted((n["id"], dep))))
    edges = [list(e) for e in sorted(links)]
    return {"nodes": nodes, "edges": edges}


def canonical(g):
    """Key-order-independent form, so a re-formatted JSON file is not a false alarm."""
    return {
        "nodes": sorted(([n["id"], n["domain"], n["layer"], list(n.get("caps") or [])]
                         for n in g["nodes"]), key=lambda n: n[0]),
        "edges": sorted((sorted(e) for e in g["edges"]), key=lambda e: e[0] + e[1]),
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    root = sys.argv[1]
    galaxy = from_registry(root)

    if "--check" in sys.argv:
        i = sys.argv.index("--check")
        pinned = json.load(open(sys.argv[i + 1], encoding="utf-8"))
        if canonical(galaxy) != canonical(pinned):
            a, b = canonical(galaxy), canonical(pinned)
            an = {n[0]: n for n in a["nodes"]}
            bn = {n[0]: n for n in b["nodes"]}
            only_reg = sorted(set(an) - set(bn))
            only_pin = sorted(set(bn) - set(an))
            changed = sorted(k for k in set(an) & set(bn) if an[k] != bn[k])
            print(f"DRIFT: registry {len(a['nodes'])} nodes / {len(a['edges'])} edges vs "
                  f"pinned {len(b['nodes'])} / {len(b['edges'])}")
            for label, items in (("in registry, not in pin", only_reg),
                                 ("in pin, not in registry", only_pin),
                                 ("changed fields", changed)):
                if items:
                    more = f" (+{len(items) - 5} more)" if len(items) > 5 else ""
                    print(f"  {label}: {', '.join(items[:5])}{more}")
            sys.exit(1)
        print(f"OK: registry matches {sys.argv[i + 1]} "
              f"({len(galaxy['nodes'])} nodes, {len(galaxy['edges'])} edges)")
        sys.exit(0)

    if "--pin" in sys.argv:
        dest = sys.argv[sys.argv.index("--pin") + 1]
        with open(dest, "w", encoding="utf-8") as f:
            json.dump(galaxy, f, ensure_ascii=False, indent=1, sort_keys=True)
            f.write("\n")
        print(f"pinned {len(galaxy['nodes'])} nodes / {len(galaxy['edges'])} edges -> {dest}")
        sys.exit(0)

    if "--publish" in sys.argv:
        site = sys.argv[sys.argv.index("--publish") + 1]
        line = "const GALAXY = " + json.dumps(galaxy, ensure_ascii=False,
                                             separators=(",", ":")) + ";"
        page = os.path.join(site, "index.html")
        html = open(page, encoding="utf-8").read()
        new, n = re.subn(r"const GALAXY = \{.*?\};", lambda m: line, html, count=1, flags=re.S)
        if n != 1:
            sys.exit(f"no single `const GALAXY = {{...}};` line in {page}")
        open(page, "w", encoding="utf-8").write(new)
        with open(os.path.join(site, "tools/galaxy.expected.json"), "w", encoding="utf-8") as f:
            json.dump(galaxy, f, ensure_ascii=False, indent=1, sort_keys=True)
            f.write("\n")
        caps = sum(len(n["caps"]) for n in galaxy["nodes"])
        print(f"published {len(galaxy['nodes'])} nodes / {len(galaxy['edges'])} edges / "
              f"{caps} caps -> {page} + tools/galaxy.expected.json")
        sys.exit(0)

    out = sys.argv[2] if len(sys.argv) > 2 else None
    js = "const GALAXY = " + json.dumps(galaxy, ensure_ascii=False, separators=(",", ":")) + ";\n"
    if out:
        with open(out, "w", encoding="utf-8") as f:
            f.write(js)
        caps = sum(len(n["caps"]) for n in galaxy["nodes"])
        print(f"wrote {len(galaxy['nodes'])} nodes, {len(galaxy['edges'])} edges, {caps} caps -> {out}")
    else:
        print(json.dumps({"nodes": len(galaxy["nodes"]), "edges": len(galaxy["edges"])}, indent=2))
