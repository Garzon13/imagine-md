<div align="center">

<img src="logo/imagine-icon-256.png" width="96" alt="Imagine">

# Imagine

**Turn any website's design into a structured spec your AI can actually rebuild.**

A zero-build Chrome MV3 extension that reads the *computed CSS* of any element you click
and writes an `imagine.md` — a model-agnostic design spec you paste into Claude, ChatGPT,
Cursor, or Codex to reproduce the design at ~95% fidelity.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-brightgreen)
![No build step](https://img.shields.io/badge/build-none-lightgrey)

<img src="store/screenshots/screenshot-1-home.png" width="720" alt="Imagine side panel">

</div>

---

## The thesis

Screenshots are a bad way to give an AI a design. The model has to *infer* every value —
and it guesses wrong: it rounds your sharp corners, invents a font stack, averages your
grain texture into flat color, and quietly substitutes its own taste wherever your design
didn't announce itself loudly enough.

Imagine takes the opposite approach. It reads `getComputedStyle` off the live DOM and emits
an explicit, closed set of design tokens — **use only these values, invent nothing**. The
result reproduces more faithfully *and* costs a fraction of the tokens a screenshot burns.

> **The single metric that matters is reproduction fidelity.** If the generated `.md` doesn't
> let a fresh AI rebuild the design closely, the product has no reason to exist.

## What it captures

| | |
|---|---|
| **Tokens** | Colors (text, background, every border side, outline, text-decoration, SVG fill/stroke) · full font stacks + weight/size/line-height/tracking/case · spacing scale · radii · shadows · gradients · motion (transitions, animations, resolved `@keyframes`) |
| **Structure** | Box model, component hierarchy with per-node styles, flex/grid **item** sizing (`flex`, `align-self`, `order`, `grid-column/row`), per-side borders, positioned offsets |
| **Detail** | `::before`/`::after` pseudo-elements · `clip-path` shapes · verbatim inline SVG (deduped) · `backdrop-filter` / `mask` / `overflow` / `aspect-ratio` · explicit `radius: 0 (sharp)` so LLMs don't auto-round |
| **Texture** | Background layers, gradients, grid patterns, and SVG `feTurbulence` **grain** detection — plus 2× magnified background close-ups, because a vision model downsamples the full screenshot and averages real grain away |
| **States** | `:hover` / `:focus` / `:active` from same-origin stylesheets, ARIA, `cursor: pointer` as an interactivity signal |
| **Escape hatch** | Detects animation/3D libraries (three.js, Vanta, GSAP, Lottie, Spline, Rive, tsParticles…) so the LLM rebuilds with the *real* library instead of guessing |

**Design principle:** anywhere a default differs from the design, state it explicitly.
Silence is exactly where an LLM falls back to its own taste.

## Install

No build step, no toolchain, no dependencies.

```
1. Clone this repo
2. Open chrome://extensions
3. Toggle Developer mode (top-right)
4. Load unpacked → select the extension/ folder
```

Then click the toolbar icon on any site, click an element, and copy the spec.
Full usage docs: [`extension/README.md`](extension/README.md).

## The validation loop

This is how the project is actually evaluated — not by feature count:

1. Capture a component → get `imagine.md`.
2. Paste it **cold** into a fresh LLM: *"Build this component exactly from the spec."*
3. Diff the rebuild against the original.
4. Every gap goes into [`docs/fidelity-audit.md`](docs/fidelity-audit.md) as backlog.

Tested against real production sites; currently reaching ~95% reproduction.

## Honest limits

- **Canvas/WebGL animation is not extractable from the DOM** — it's JavaScript, not CSS.
  The screenshot captures it visually and the library gets named, but nothing here can pull
  a shader out of inspect element. We don't claim otherwise.
- Single viewport — no multi-breakpoint capture yet.
- Cross-origin stylesheets can't be read, so some `:hover` rules and `@font-face` sources are missed.
- No CDP pseudo-state forcing (that would need the `debugger` permission); states come from CSSOM only.
- Native side panel is Chrome/Edge only. Firefox needs a `sidebar_action` port; Safari needs an in-page fallback.

## Security posture

- **Runs entirely locally.** No servers, no analytics, no telemetry, no accounts. Nothing you
  capture leaves your machine.
- **Narrow permissions:** `activeTab`, `tabs`, `scripting`, `sidePanel`. No host permissions,
  no `<all_urls>`.
- **No secrets ship in the bundle** — there is no backend to hold keys for.
- **All page-derived content is treated as untrusted.** Extracted text, styles, and URLs flow
  into `textarea.value` as inert plain text — never `innerHTML`. The only `innerHTML` is a
  static template with no interpolated page data.

See [`store/privacy-policy.md`](store/privacy-policy.md).

## Repo layout

```
extension/    the shipped MV3 extension (manifest, content script, side panel)
docs/         design-md spec, fidelity audit
store/        Chrome Web Store listing copy, privacy policy, screenshots
logo/         brand assets
CLAUDE.md     architecture + working notes
```

## Status

`v1.0.0` — submitted to the Chrome Web Store. Free, with monetization deferred.
A mature spike: no toolchain yet, but the thesis is validated.

## License

[MIT](LICENSE) © Mauricio Abad
