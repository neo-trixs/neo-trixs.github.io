# Design review — NeoTrix star map (2026-12)

Reviewed with the `apple-design` skill (Apple HIG, 124 reference pages). Scope: the homepage in
this repo (`index.html`) — a dark, WebGL capability star map plus a documentation page set. Web
surfaces, so Apple's principles are applied where they apply and not translated literally
(there is no iOS tab bar here; there is type, contrast, targets, focus, motion and hierarchy).

## Summary

**Good.** The page has a real point of view — a capability graph rendered as an astronomical
object, where every planet is a registry node — and that is the one thing it will be remembered
by. Navigation and controls stay conventional; the boldness is spent in one place, the map.
Before this pass the accessibility floor was the weak part: functional labels ran at 7–10 px and
one token sat at 3.04:1. Both are fixed.

## Critical (fixed)

- **Type floor.** Function labels (`.t-item`, `.hint`, `.lc-item span`, `.cp-p`, `.foot-signal`)
  were 7–10 px. `typography.md › Minimum sizes` expects at least 11 pt for functional text on
  mobile and 10 pt on desktop; with no native point unit on web, this is 11 px minimum.
  **Fix:** an explicit floor, `font-size:max(11px,0.6875rem)`, plus a 12 px chip size.
- **Contrast of muted text.** `--ink3` `#5d5580` on `#020108` measured **3.04:1**, under the
  4.5:1 needed below 18 pt (`color.md › Contrast`). **Fix:** `#8f87b5` → **6.24:1**; violet used
  as text moved to `#9a7bff` (**6.58:1**), chip text to `#b39dff` (**9.09:1**). Both measured
  against the actual background, not estimated.

## Improvements made

- **Hit targets (High).** Nav links and the language toggle were below 44 px tall.
  `accessibility.md › Controls` — 44×44 pt default. Now `min-height:44px` on nav links, buttons,
  doc links and a `92×44` toggle.
- **Keyboard focus (High).** No visible focus ring existed. Now `:focus-visible` with a 2 px
  `#ffd76a` outline at 3 px offset, verified in the browser (`outline: solid 3px rgb(255,215,106)`).
- **Skip link (Medium).** Added, visible on focus, jumping to the capability registry section.
- **Reduced motion (High).** Auto-rotation was already switched off under
  `prefers-reduced-motion`, but pulses and drifts kept running (`motion.md › Reduce motion`).
  Now all animations and transitions collapse to `0.001ms` in that mode.
- **Contrast and transparency preferences (Medium).** `prefers-contrast: more` raises secondary
  text and makes glass surfaces opaque with a stronger hairline; `prefers-reduced-transparency`
  drops the blur. `liquid-glass.md › Accessibility states` asks exactly for these fallbacks.
- **Glass layering (Medium).** Glass stays on the floating functional layer (nav, language
  toggle, detail panel) and is never placed behind body paragraphs, which matches the two-layer
  model in `liquid-glass.md`. No change needed; recorded here so a future edit does not break it.

## Craft notes

- **Point of view:** one — the registry *is* the picture. The new capability-overview section
  makes that explicit in text for crawlers and for people who cannot use the canvas.
- **Numbers instead of adjectives:** the page now derives its counts (373 modules, 87 links,
  931 capability tags) from `GALAXY` at runtime, so a copied number cannot drift.
- **Remove one accessory:** the telemetry strip duplicates footer facts (version, unsafe, counts).
  Kept, because it is the page's live-instrument voice and it is cheap; flagged so the next
  redesign decides deliberately rather than by accident.

## What works (keep)

- Canvas has `role="img"` with an `aria-label`, and the same information now exists as text in
  the capability grid — the canvas is an enhancement, not the only carrier.
- Language toggle keeps a system-style state model and flips every string, including dynamic
  search text (covered by `tests/galaxy.test.mjs`).
- Semantic colour mapping (four dimensions, one colour each) survives the contrast changes.

## Not done

- **Light appearance.** The page is dark-only by design (a star map). Desktop app surfaces are
  covered by `design-system.md`, which carries both appearances. If the landing page ever gains
  a light mode, `dark-mode.md` and `color.md` are the files to reopen.
- **Documentation pages.** The VitePress pages are generated from the NeoTrix repo and were not
  audited here.
