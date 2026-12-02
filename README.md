<p align="center">
  <img src="logo-animated.svg" alt="NeoTrix" width="560">
</p>

<p align="center">
  <em>The cognitive OS that draws its own capability map</em><br>
  <code>neo-trixs.github.io</code> — the NeoTrix homepage
</p>

---

## What this is

The GitHub Pages site for **NeoTrix** — an open-source, self-evolving cognitive operating
system in Rust (v0.30.0). The homepage is a live capability star map, not a marketing shell:
every planet is a capability module from `.neo/capability_registry.json`, the same registry the
topology gate reconciles against real code paths.

| Path | Content |
|------|---------|
| `index.html` | Capability star map: consciousness core, 8 code galaxies, 4 dimension nebulae, SEAL ring |
| `llms.txt` | Machine-readable summary for AI crawlers and answer engines |
| `robots.txt` / `sitemap.xml` | Crawl policy (AI agents explicitly allowed) and 21-page sitemap |
| `/guide/*` | Documentation built from the NeoTrix repo (getting started, CLI, desktop, rules) |
| `/api/*` | API, events and MCP ecosystem docs |
| `galaxy-3d-v1.html`, `product-landing-index.html` | Earlier visualisations, kept as reference |

## The star map is generated, not drawn by hand

```sh
# one command: patch index.html's GALAXY line and re-pin the expected export
python3 tools/build_galaxy.py /path/to/NeoTrix --publish .
# → published 373 nodes / 87 edges / 931 caps
```

Other modes:

```sh
python3 tools/build_galaxy.py /path/to/NeoTrix --check tools/galaxy.expected.json  # drift gate
python3 tools/build_galaxy.py /path/to/NeoTrix --pin  tools/galaxy.expected.json   # re-pin only
python3 tools/build_galaxy.py /path/to/NeoTrix -o galaxy.js                        # print the JS line
```

`tools/build_galaxy.py` maps registry domains to the eight display galaxies and registry
abstraction layers to the three code shells (composite → orchestrator → domain service). The
capability overview cards below the map compute their counts from `GALAXY` at runtime, so the
page cannot drift from its data.

The data itself is pinned and gated:

```sh
python3 tools/build_galaxy.py /path/to/NeoTrix --check tools/galaxy.expected.json
# OK: registry matches tools/galaxy.expected.json (373 nodes, 87 edges)
```

`npm test` runs `tests/galaxy.data.test.mjs`, which fails when the `GALAXY` embedded in
`index.html` differs from `tools/galaxy.expected.json`, when a domain has no display
dimension, or when a node carries a layer the scene does not render. So a hand edit to the
map data, or a registry change that was not re-exported, breaks the build instead of quietly
drawing a wrong picture.

## Automation

`.github/workflows/rebuild-docs.yml` rebuilds `/guide` and `/api` from
`neo-trixs/NeoTrix@main:docs/` daily (03:17 UTC) and on manual dispatch. It syncs only the
generated directories and files, runs the site gates, and commits only when something
changed — the star map, `llms.txt`, `robots.txt` and `sitemap.xml` are never touched.

To rebuild immediately after a docs change, run the workflow from the Actions tab
(`workflow_dispatch`). A push-triggered rebuild would need a PAT stored as a secret in the
NeoTrix repo; until then the daily run is the backstop.

## Local development

The guide and API pages are built from `docs/` in the
[NeoTrix repository](https://github.com/neo-trixs/NeoTrix) with VitePress; the homepage in this
repo is plain HTML plus three.js and needs no build.

```sh
python3 -m http.server 8000      # preview the homepage and built docs
npm test                          # static gates + galaxy module tests
npm run bench                     # render-loop budget benchmark
```

`npm test` gates duplicate ids, tag balance, required anchors, a module syntax check, i18n
switching, search, wheel zoom, the reduced-motion configuration, and the `GALAXY` data
contract against the pinned registry export.

## Design and accessibility

The page follows Apple's Human Interface Guidelines where they apply to the web: an 11 px type
floor for functional labels, ≥ 4.5:1 contrast for body text (measured, not assumed), 44 px hit
targets, visible keyboard focus, a skip link, `prefers-reduced-motion`, `prefers-contrast` and
`prefers-reduced-transparency` fallbacks, and glass only on the floating functional layer — never
behind body text.
