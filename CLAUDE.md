# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status: working spike (v0.0.23) — thesis validated; "Imagine" brand; side panel is a faithful port of the full "Imagine Extension" design (functionality wiring pending)

**Branding:** the app is **Imagine**; the output file is **`imagine.md`** (bundle `imagine-md-bundle.zip`).
The filename is pure branding — LLMs read content, not filenames — so the prompt + download filename are
the only things that must stay in sync (they do).
**Side panel (v0.0.23):** `extension/sidepanel.html` is a **faithful vanilla port of the user's
"Imagine Extension" Claude Design file** (`design/Imagine Extension.dc.html`, a React `<x-dc>` DC file).
Same dark-teal terminal system (`--surface:#203650`/`--chrome:#17293D`, Anybody + DM Sans + Space Mono
via Google Fonts CDN, sharp corners, dashed borders, accent-blue/pos-green/teal/pink, dot-"+"-grid bg,
new bracket-`i` logo). **Four views** driven by `sidepanel.js`: **company/home** (default — site identity
+ stats, *Design read* [collapsed], *Selection* card with swatches/spec-facts/states, *Recent captures*
diff card, *Send to* Claude/Codex/Cursor target picker using `extension/assets/codex.png`, *Quick start*),
**Page System Language** = the full design-audit page (empty·loading·done states; Colors / Typography /
Components / Visual-language sections), the ☰ **menu**, and **Popular designs**. `sidepanel.js` drives
ONLY the design's own interactions (view nav, audit state machine, collapsibles, 9 save toggles, pin
toggle, selection clear/select). **Dynamic site title WIRED (v0.0.24):** `[data-site-name]` (3 spots — home
title, Page System header, the Typography display specimen) show a brand derived from the active tab's
hostname (`brandFromUrl`); `[data-site-host]` (4 spots) show the host. Live across tab switches +
navigations via `chrome.tabs.onActivated`/`onUpdated` + the `refreshSite` ping from `background.js` (now
live) — uses the `tabs` permission. On `chrome://`/restricted pages it keeps the "Greptile"/"greptile.com"
design fallbacks. **Capture pick→inspect WIRED (v0.0.25):** the home "Select a section to inspect" empty
state arms the on-page picker (panel injects `content.js` / sends `startPick`); on pick, `content.js`
posts `{type:"picked", md, prompt, selection}` and the panel fills the **Selection** card (`[data-sel=…]`
fields) with the element's REAL values (name/selector/type/colors/type-meta/box/radius/border-shadow/
states/summary) and shows it. Default is now the empty `#no-selection` state (the filled card was only a
preview); `content.js` gained `selectionSummary(el)`. **Still NOT wired:** the Generate-md / Open-spec /
Copy / Send-to buttons → no copy/download yet (`content.js`'s `downloadBundle` exists, unbound); and the
picker doesn't auto-cancel when the panel closes (a `runtime.Port` onDisconnect → cancelPick is the TODO). Verified faithful via headless render — note headless clamps the viewport
to 500px min, so render at ≥500px wide (392 captures just crop a 500 layout; `clientWidth==scrollWidth`,
no real overflow).

A capable **zero-build, vanilla-JS MV3 extension** lives in `extension/`. It picks an on-page element,
extracts a structured `imagine.md`, takes screenshots, and bundles everything into a ZIP. Tested
against real sites (Greptile) and reaches ~95% reproduction; the thesis is validated. Still a spike
(no toolchain), but a mature one — the rest of this file mixes current reality with intended direction.

### Run / develop (no build step)
- `chrome://extensions` → Developer mode → **Load unpacked** → `extension/`.
- Edit a file → click **reload ↻** on the card (required; Chrome won't auto-pick-up edits).
- **Always `node --check extension/content.js`** after editing — `serialize()` returns one huge
  template literal and a stray backtick silently breaks it (this has happened; the check catches it).
- **Bump `manifest.json` version on every change** (currently `0.0.23`, patch increments during spike;
  the ☰-menu footer in `sidepanel.html` shows the version too — keep it in sync with the manifest)
  so a reload is verifiable on the card. Only skip the bump if the user explicitly says so.
- After editing the side panel, the panel reloads with the card; the content script re-injects on the
  next toolbar click. `node --check` `content.js`, `background.js`, **and** `sidepanel.js` after edits.

### Extension file map (`extension/`)
- `manifest.json` — MV3; permissions are `activeTab` + `tabs` + `scripting` + `sidePanel` (still no host
  perms). `captureVisibleTab` is authorized by `activeTab`. **`tabs` (added v0.0.21)** lets the panel read
  the active tab's URL/title as the user switches tabs / navigates, so the company title can live-track
  the current site; it adds a **"Read your browsing history"** install warning (the cost of live
  tab-tracking — `activeTab` alone only sees the tab the icon was clicked on). `sidePanel` itself warns
  nothing. `side_panel.default_path` → `sidepanel.html`.
- `background.js` — on toolbar click: `chrome.sidePanel.open()` (must be called in the click gesture,
  before any `await`) + pings the panel (`refreshSite`). **No longer injects `content.js` on open
  (v0.0.22):** content.js auto-arms the picker on injection (`start()`), so injecting on every open left
  an orphaned picker highlighting the page that never disarmed when the panel closed — the redesigned
  panel doesn't drive the picker yet. Re-add injection on an explicit "Pick" action when the capture flow
  is wired. Still relays the `captureVisibleTab` message.
- **Architecture is a SPLIT (v0.0.14, the Apollo-style side panel):**
  - `sidepanel.html` / `sidepanel.js` — the **results UI** (runs in the native side panel, an extension
    document — persistent, nothing leaks into the page). Thin remote control + preview: Pick / Copy .md /
    Copy prompt / ⬇ Download buttons + a textarea preview + status line. It has **no DOM access to the
    page** — it talks to the content script over messaging.
  - `content.js` — the **picker overlay + ALL extraction** (a content script is the only context that
    can `getComputedStyle` the page). One IIFE, shadow-DOM picker (highlight box + hint bar only, the
    results panel was removed). Computed-CSS extractor, `imagine.md` serializer, screenshots, hand-rolled
    ZIP writer, the clipboard PROMPT. On pick it posts `{type:"picked", md, prompt}` to the panel; it
    listens for `startPick` / `download` / `cancelPick` commands. Stays resident after a pick (re-arm
    without re-injecting); re-injection calls `window[NS].startPick()`.
  - **Messaging contract:** panel → content via `chrome.tabs.sendMessage(tabId, {type})`; content →
    panel via `chrome.runtime.sendMessage({type:"picked"|"status", …})` (broadcasts to all contexts).
- **Cross-browser caveat:** native side panel is Chrome/Edge only. Firefox = `sidebar_action` (port
  later), Safari = no docked panel (fall back to the old in-page panel). Chrome-first by decision.
- `README.md` — usage + the capture→rebuild→diff validation loop.

### What `content.js` captures today (the "engine")
Closed design-token set (colors; full font stack; spacing; radii; shadows; gradients; motion +
resolved `@keyframes`), box model, component hierarchy with per-node styles, **pseudo-elements**
(`::before`/`::after`), **`clip-path`** shapes, **explicit `radius: 0 (sharp)`** on box-like elements
(so LLMs don't auto-round — a real fix from testing), `text-align`/`text-shadow`/`white-space`,
`backdrop-filter`/`mask`/`overflow`/`aspect-ratio`/`object-fit`, **verbatim inline SVG** (deduped),
**§3.1 Background & texture** (base color, gradients, grid pattern, SVG `feTurbulence` **grain**
detection), `:hover/:focus` from same-origin CSS, fonts/`@font-face`, ARIA, animation-**library**
detection (three.js/OGL/Vanta/etc.), and a truncation warning.
**Deep per-element detail (v0.0.12):** per-side borders (bottom-only dividers/underlines/tab
indicators, not just uniform), positioned offsets (`top/right/bottom/left` so absolute badges land
right), flex/grid **item** sizing (`flex`/`align-self`/`order`/`grid-column`/`grid-row` — whether a
child stretches vs holds a fixed size), background `size`/`position`/`repeat` (so grids/sprites/tiled
patterns are placeable), `text-decoration`/`font-style`/`word-spacing`, grid rows + auto-flow, split
row/column gap, flex-wrap, and `cursor: pointer` as an interactivity signal. Limits raised
(nodes 120→160, depth 9→11, text 120→180). Principle: **anywhere a default differs from the design,
state it explicitly — silence is where LLMs fall back to their own taste.**

### Screenshots + bundle (key architecture)
- One `captureVisibleTab` per capture, cropped to the selection (`assets/screenshot.png`) **and** to
  each major sub-block (`assets/region-N.png`) — complexity-aware deep analysis.
- **Magnified background close-ups** (`assets/background-N.png`, v0.0.13): when a complex background is
  detected (grain/noise, filter overlay, large bg-image, or canvas/WebGL), 1–2 background patches are
  cropped and blown up 2× with `imageSmoothingEnabled=false` so subtle texture survives. Rationale: the
  vision model downsamples the full screenshot and averages grain away — only a magnified patch shows it.
  §3.1 + the visual-reference list point the LLM at these for the real texture.
- **`assetManifest` is shared** so the spec's §8 filenames exactly match the ZIP filenames. This was
  the fix that made LLMs actually *use* captured images instead of treating them as references —
  do not break this invariant.
- Hand-rolled vanilla ZIP writer (validated with system `unzip`): `imagine.md` + screenshot + regions +
  images. Panel buttons: **Copy .md / Copy prompt / ⬇ Download / Close**.
- Every `.md` opens with a strict **RULES header** (reproduce-don't-redesign; sharp corners; reproduce
  ALL background layers; **ONE bounded verify pass** — not an endless loop, which caused a 20-min run).

### Hard boundary (don't promise past it)
Canvas/WebGL animations are **not extractable from the DOM** — they're JS. The screenshot captures
them *visually*; truly reproducing them needs the library (detected) or backend JS-source analysis
(paid). Never claim the extractor can pull canvas/JS animation out of inspect element.

## What we are building

A cross-browser extension (Chrome first; Safari and Firefox if the manifest allows) that lets a user — designer, developer, or non-coder — browse to any website, activate the extension, **select a region of the page they like**, and get a generated **`imagine.md`** file. That `.md` file is a structured, model-agnostic description of the selected design (layout, spacing, color, typography, components, states) that can be pasted into any AI coding tool (Claude Code, ChatGPT, Gemini, etc.) to reproduce the design with very high fidelity.

The core thesis: feeding an AI a precise **structured text spec** of a design reproduces it more faithfully and far more cheaply than feeding it a screenshot and asking it to infer. The product's value lives entirely in the quality of that spec. **The bar is near-pixel reproduction (~99%) from the `.md` alone.** If the generated `.md` does not let a fresh AI rebuild the design closely, the product has no reason to exist — treat reproduction fidelity as the single metric that matters.

## Intended architecture

Two parts, kept strictly separated:

1. **Extension (client, runs in the browser)** — Manifest V3.
   - *Content script*: handles element selection (hover-to-highlight, click-to-pick a subtree), then extracts the design from the live DOM. Extraction reads **computed styles** (`getComputedStyle`), the box model, the DOM tree, fonts, and resolved colors — **not screenshots**. This is the whole point: structured DOM/CSS data, not pixels.
   - *Extractor → `imagine.md` serializer*: turns the captured tree into the canonical Markdown spec (the format below).
   - *Popup/UI*: activate, pick, preview, copy/download the `.md`, tier state.
   - *Background/service worker*: messaging, auth/license state, calls to the backend for paid features.

2. **Backend (server, optional for free tier, required for paid)** — handles licensing, the paid "enhanced" generation pass, and rate limiting. Keep secrets, license validation, and any paid model calls **server-side only**; the extension must never ship API keys or do trusted billing logic client-side.

### Tiers — monetization DEFERRED
- **v1.0.0 ships FREE.** Extraction runs entirely local (zero server cost), so the free tier
  scales at no marginal cost and there is nothing to bill for yet.
- **Scope DECIDED**: build the **`.md` generator only**, NOT a design-/code-generating SaaS (that's a
  commodity owned by v0/Lovable/Bolt). "Render with your LLM" is a later **BYOK** Phase 2.
- A paid server-backed enhancement tier remains a future option, not a current workstream.
  Tier matrix, licensing/billing architecture, and IP position are kept in a private planning
  doc that is intentionally not published in this repo.

## The `imagine.md` format is the product

The spec format is the most important artifact in this repo — invest there before features. It must be **model-agnostic** (no assumption about which AI consumes it) and **deterministic** (same selection → same output). It should capture at minimum: layout structure and hierarchy, the box model and spacing scale, a derived color palette and per-element colors, typography (family, size, weight, line-height) as a scale, component identification, and interaction states where detectable. Prefer expressing values as a small inferred **design-token system** (spacing scale, color tokens, type scale) over dumping raw per-element pixel values — tokens reproduce better and read cleaner.

The ranked list of what the extractor currently misses (the "missing 5%"), with each gap mapped to
free vs paid tier and effort, is in `docs/fidelity-audit.md`.

The format is **one universal spec + a thin per-LLM preamble** — not separate formats per model.
The full specification (9-section structure, DTCG token layer, extraction pitfalls, validation
method) lives in `docs/design-md-spec.md` and is the source of truth that both the extractor and
the serializer target. Validate empirically before locking it: generate a `imagine.md`, feed it cold
to an AI, and diff the rebuild against the original.

## Working notes

- **No build commands exist yet.** Pick the toolchain when scaffolding (a bundler that targets MV3, e.g. Vite/CRXJS or wbn, is the conventional choice) and record the real `build` / `dev` / `test` / `lint` commands here once they exist.
- **Cross-browser**: write to the WebExtensions API and avoid Chrome-only APIs where a portable equivalent exists, so Firefox/Safari ports stay cheap. Note any Chrome-only API you do depend on.
- **Security posture** (the user explicitly prioritizes this): never embed secrets in the extension bundle; keep license/billing validation server-side; request the **narrowest** host permissions and `activeTab` rather than broad `<all_urls>` where feasible; treat any page content the extension reads as untrusted input.
