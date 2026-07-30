# Fidelity-Gap Audit — turning "95%" into a ranked backlog

Audit of `extension/content.js` (the extractor) against what real components need. The goal is to
identify exactly *what* the missing ~5% is, ranked by **impact × frequency**, and to map each gap to
the tier that should own it (free / paid-backend) and rough effort.

This is the analytical half. The empirical half (capture → rebuild → diff) protocol is at the bottom —
run it to confirm and re-rank against real diffs.

## Severity legend
- **P0** — silently wrong or absent on *most* real components; the core of the missing 5%.
- **P1** — wrong/absent on a common subset (forms, icons, interactive elements, responsive layouts).
- **P2** — edge cases or polish.

---

## Progress (v0.0.12)

**Done:** #1 pseudo-elements, #2 inline SVG (verbatim markup, deduped), #3 text-align/text-shadow/
white-space, #6 truncation note, #9 backdrop-filter/mask-image, #11 overflow/min-max/aspect-ratio/
object-fit — plus **clip-path** (the non-rectangular button-shape fix, was unlisted). Asset bundling
references shared filenames so the LLM actually uses captured images (biggest single fidelity win).
**v0.0.12 deep-detail pass — Done:** #12 flex/grid item+container details (flex-grow/shrink/basis,
wrap, order, align-self, grid rows/auto-flow, grid-column/row, split row/col gap), #14 background
size/position/repeat (the grid-placement fix), #16 `cursor: pointer` signal — plus **per-side borders**
(bottom-only dividers/underlines/tab indicators, was unlisted) and **positioned offsets**
(`top/right/bottom/left` for absolute/fixed/sticky, was unlisted) and **text-decoration/font-style/
word-spacing**. Node/depth/text limits raised (160/11/180).
**Still open:** #4 fluid width (still emits computed px, not `%`/`auto` from declared CSS), #5
per-element states (stateRules still root-only), #7 form attributes, #8 multi-breakpoint, #10 outline
geometry (color harvested, ring shorthand not emitted per node), #13 cross-origin (paid).

## P0 — the missing 5% on typical SaaS/marketing components

| # | Gap | Why it breaks fidelity | Fix | Tier |
|---|-----|------------------------|-----|------|
| 1 | ✅ **Pseudo-elements `::before`/`::after`** (done v0.0.6) | `getComputedStyle(el, '::before')` was never called. Decorative dots, underlines, gradient overlays, badges, dividers, icon glyphs all vanished. | Capture computed styles + `content` for both pseudos on every node; emit as sub-entries. | Free |
| 2 | **Inline SVG not serialized — only counted** | Icons are everywhere and are inline `<svg>`. Today §8 just says "Inline SVGs: 4". The LLM invents icons. | Inline the `outerHTML` of small SVGs (cap size); for large, note viewBox + path count. | Free |
| 3 | **`text-align`, `text-shadow`, `white-space` not captured** | `describe()` omits these. Centered text becomes left, text-shadows disappear, `nowrap` labels wrap. High-frequency. | Add to `describe()` text block + token harvest. | Free |
| 4 | **Width/height frozen to computed px** | Every node emits `w: 1200px`. A `max-width:1200px; width:100%` container becomes rigidly fixed → rebuild is non-responsive and overflows. | Read *declared* width from same-origin CSSOM; for block/full-width elements emit `width: 100%`/auto instead of the pixel value; only emit px when explicitly set. | Free |
| 5 | **Per-element interaction states missed** | `stateRules()` runs on the **root only**. A button's `:hover` inside a captured card is lost. | Run state extraction per node (or for interactive tags: a, button, input, [role=button]). | Free |
| 6 | **Silent truncation at `MAX_NODES=120`** | Large components cut off with no note → the spec reads as complete when it isn't. | Track when the cap is hit; emit a "⚠️ truncated at N nodes" line in §1. | Free |

---

## P1 — common subsets (forms, responsive, glassmorphism, focus rings)

| # | Gap | Why it breaks fidelity | Fix | Tier |
|---|-----|------------------------|-----|------|
| 7 | **Form semantics absent** | `placeholder`, `value`, `type`, `name`, `checked`, `disabled`, `required` are attributes/props — `directText()` misses them. Inputs rebuild as empty generic boxes. | Capture key attributes for `input/select/textarea/button/a` (type, placeholder, value, href, disabled…). | Free |
| 8 | **Single viewport only** | No responsive capture. Mobile layout is guessed. (Documented TODO.) | Resize the viewport (or `matchMedia` per breakpoint), re-walk, emit per-breakpoint layout deltas. | Free (heavier) |
| 9 | **`backdrop-filter`, `mask-image`, `clip-path` missed** | Glassmorphism (`backdrop-filter: blur`) and masked shapes (Greptile's hero used `mask-image`) vanish. | Add to `describe()` + harvest. | Free |
| 10 | **Focus ring / `outline` width+style+offset not emitted** | `outlineColor` is harvested into colors but the ring geometry isn't emitted per node. Accessibility/polish. | Emit outline shorthand on focusable nodes. | Free |
| 11 | **`overflow`, `min/max-width/height`, `aspect-ratio`, `object-fit` missed** | Scroll containers, clamped widths, media fit all wrong. | Add to `describe()`. | Free |
| 12 | **Flex/grid details partial** | Only `gridTemplateColumns`; missing `grid-template-rows/areas/auto-flow`, `flex-grow/shrink/basis/wrap`, `order`, `align-self`. | Expand the flex/grid block in `describe()`. | Free |
| 13 | **Cross-origin `@font-face`/`:hover`/`@keyframes` unreadable** | Browser security blocks reading other-origin sheets from a content script. Real misses on CDN-hosted CSS. | Backend re-fetches the stylesheet (no CORS limit) and parses it. | **Paid** |

---

## P2 — polish & edge cases

| # | Gap | Fix | Tier |
|---|-----|-----|------|
| 14 | Multiple backgrounds / bg-position/size/repeat (only first `url()` matched) | Parse the full `background` shorthand. | Free |
| 15 | Variable-font `font-variation-settings`, `text-transform` per token | Add to harvest. | Free |
| 16 | `cursor`, `list-style`, `pointer-events` | Add where meaningful. | Free |
| 17 | Stacking-context list (z-index only emitted raw) | Walk stacking contexts; emit semantic order. | Free |
| 18 | `<picture>`/`srcset` responsive image candidates | Capture the srcset set. | Free |

---

## The genuine paid-tier wedge (what a backend does that a content script can't)

These aren't quick fixes — they're the reason the paid tier has defensible value:
- **#13 Cross-origin re-fetch** of stylesheets, fonts, and images (no CORS limit).
- **Bundle analysis** to detect libraries hidden in hashed chunks (the Greptile/`@paper-design` case — the
  client-side detector can't see it; a backend parsing the JS can).
- **Semantic token inference** — turn the flat color/space lists into a named 3-layer DTCG token system
  (primitive → semantic → component) with roles (bg/text/accent/border). This is the single biggest
  *quality* lever and is compute-heavy → the "enhancement pass."
- **Framework-targeted output** (React/Vue/Tailwind/HTML) and the multi-breakpoint merge.

---

## Recommended next implementation batch (highest leverage, all free-tier, client-side)

Do these together — they're the bulk of the missing 5% on ordinary components and none need a backend:
**#1 pseudo-elements, #2 inline SVG, #3 text-align/shadow/white-space, #7 form attributes, #6 truncation note.**
Then **#4 fluid width** and **#8 multi-breakpoint** as the next, heavier pass.

---

## Empirical protocol (run in your browser to validate & re-rank)

Pick 4 deliberately diverse components and run capture → rebuild → diff:

1. **A form** (signup/contact) — tests #7, #5, #10.
2. **An animated hero** (e.g. Greptile) — tests dynamic layers, #9, library detection.
3. **A data table or pricing grid** — tests #12 grid, #4 fluid width, #6 truncation.
4. **A card with icons + hover** (feature card) — tests #1 pseudo, #2 SVG, #5 hover.

For each: capture → paste the `.md` cold into an LLM ("rebuild exactly") → screenshot both → score each
of these dimensions 1–5: **layout, spacing, color, typography, icons/imagery, states, responsive.**
Log the lowest-scoring dimension per component. The dimensions that score worst across all four are the
real priority order — confirm or override the ranking above with that data.
