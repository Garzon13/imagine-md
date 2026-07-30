# Imagine — imagine.md extractor — spike

Minimal, zero-build MV3 extension that turns a selected on-page element into a structured
`imagine.md` spec. Purpose: **validate the core thesis** — that a text spec reproduces a design
faithfully when fed cold to an LLM. This is a spike, not the product.

## Load it (Chrome / Edge / Brave / Arc)

1. Open `chrome://extensions`.
2. Toggle **Developer mode** (top-right).
3. **Load unpacked** → select this `extension/` folder.
4. Pin the extension. There is **no build step** — edit a file, then hit the reload ↻ on the card.

## Use it

1. Go to any website.
2. Click the extension's toolbar icon → the **side panel opens on the right** (docked in browser chrome,
   like Apollo/Grammarly) and the picker arms automatically.
3. Hover to highlight, **click** an element (e.g. a card, a button, a hero section) to capture.
   `Esc` cancels the pick; **Pick an element** in the panel re-arms it. (The panel persists across tab
   switches and page navigations.)
4. The captured `imagine.md` appears in the panel. Buttons:
   - **Copy .md** — `imagine.md` text to clipboard (paste into your chat).
   - **Copy prompt** — a ready-to-paste chat prompt to clipboard (points the LLM at the files and
     triggers the screenshot self-check). Most instructions live in the `.md` RULES header; this is
     the thin trigger.
   - **⬇ Download bundle** — bundles `imagine.md` + screenshots (`assets/screenshot.png`, `region-*`,
     `background-*`) + any downloadable assets (`assets/image-*`, best-effort `assets/canvas-*`) into one
     `imagine-md-bundle.zip`; falls back to a plain `imagine.md` when there are no assets. (Zero-dependency
     ZIP writer — no build step.)

**Architecture note:** the panel is the native Chrome **Side Panel** (an extension page) and has no DOM
access to the site. All extraction runs in a content script injected into the page; the two talk over
`chrome.runtime` / `chrome.tabs` messaging. Native side panel is Chrome/Edge only — Firefox/Safari ports
will need `sidebar_action` / an in-page fallback respectively.

## Run the validation loop (the whole point)

1. Capture a component → get `imagine.md`.
2. Paste it cold into Claude / ChatGPT / Gemini with: *"Build this component exactly from the spec."*
3. Compare the rebuild to the original. Note what's missing or wrong.
4. That gap list is the backlog for `docs/design-md-spec.md`, and the diff quality is the data
   for setting the fidelity benchmark (the last open business decision).

## What it captures today

Every `.md` opens with a strict **RULES header** instructing the LLM to reproduce — not redesign —
the component, use only the provided tokens/assets, and match the screenshot. The bundle also includes
**`assets/screenshot.png`**, a real `captureVisibleTab` screenshot of the exact selection (cropped to
the element), which gives a vision LLM the ground truth — including canvas/WebGL layers that can't be
extracted as code. Major sub-blocks get their own close-ups (**`assets/region-N.png`**), and when a
**complex background** is detected (grain/noise, a filter overlay, a large background-image, or a
canvas/WebGL layer) the bundle adds **`assets/background-N.png`** — a small background patch magnified
2× with smoothing off, so subtle texture survives instead of being averaged away when the vision model
downsamples the full screenshot. §3.1 points the LLM at these to read the real texture.

Computed-CSS extraction (not screenshots): a closed design-token set — colors (sampled from text,
background, all border sides, outline, text-decoration, and SVG fill/stroke), typography (full font
stack + weight + size + line-height + tracking + case), spacing, radii, shadows, gradients, and
**motion** (transitions, animations, and resolved `@keyframes`). Plus the root box model, the
component hierarchy with per-node styles (font/size/color shown on every text or leaf node),
pseudo-elements (`::before`/`::after`), `clip-path` shapes, verbatim **inline SVG** icon markup,
explicit **sharp-corner** notes (radius: 0, so LLMs don't auto-round), a **Background & texture**
section (base color, gradients, grid pattern, and SVG `feTurbulence` **grain/noise** detection),
best-effort `:hover/:focus/:active` rules from same-origin stylesheets, fonts/`@font-face`/images,
and basic ARIA. Transforms are decomposed from `matrix()` to named functions.

**Deep per-element detail.** The walk captures the small things that silently break reproductions:
**per-side borders** (a bottom-only divider, an underline, a tab indicator — not just uniform boxes),
**positioned offsets** (`top/right/bottom/left`, so an absolutely-placed badge lands exactly where it
should), **flex/grid item sizing** (`flex`, `align-self`, `order`, `grid-column/row` — whether a child
stretches or holds a fixed size, which decides the whole layout), **background `size`/`position`/`repeat`**
(so grids, sprites, and tiled patterns are placeable, not just present), **`text-decoration` /
`font-style` / `word-spacing`**, grid rows + auto-flow, split row/column gap, flex-wrap, and
`cursor: pointer` as an interactivity signal.

## Images & dynamic layers

The spec (§8) lists images as **clean absolute URLs** — it does NOT inline base64. (Inlining bloats
the `.md`, drowns the design tokens, and eats the LLM's context window, which makes the rebuild
*worse*.) To reproduce the actual pixels, use the **⬇ Images** button to download the files, then
**attach them to your chat** alongside the `.md`. A text LLM cannot "see" an image from a URL or
from pasted base64 — it needs the file attached. Download works for same-origin / CORS-enabled
images; cross-origin-without-CORS bytes can't be fetched from a content script (a backend that
re-fetches them with no CORS limit is a planned paid-tier feature).

`<canvas>` and `<video>` are flagged in §8 but **cannot be extracted** — a canvas animation is
JavaScript/WebGL, not CSS. The spec tells the LLM to recreate that layer procedurally.

To make that recreation accurate, §8 also **detects known animation/3D libraries** on the page
(three.js, Vanta, tsParticles, Pixi, GSAP, Lottie, paper.design shaders, Spline, Rive, etc.) via
runtime globals + script URLs, and names them so the LLM rebuilds with the *real* library instead of
guessing. Limit: libraries bundled into hashed chunks (e.g. a Next.js build) with no global and no
recognizable script URL won't be detected — the canvas is still flagged, just without the library name.

## Known gaps (deliberate, for the spike)

- Single viewport only — no multi-breakpoint capture yet.
- Cross-origin stylesheets/images can't be read, so some `:hover` rules, `@font-face` srcs, and
  image embeds are missed (URL kept as fallback).
- No CDP pseudo-state forcing (would need the `debugger` permission); states come from CSSOM only.
- JS-driven animations (GSAP, Framer Motion) aren't in CSS, so they can't be captured as keyframes.
- No token *referencing* in the hierarchy (it lists raw values + the token set separately).

## Security convention (keep it this way)

All page-derived content (text, styles, URLs) flows into `textarea.value` — inert plain text,
never `innerHTML`. The only `innerHTML` is the static UI template with no interpolated page data.
Treat extracted page content as untrusted; never route it into HTML.
