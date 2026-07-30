# The `design.md` Format Specification

This is the most important artifact in the project. The extension's entire value is the quality
of this spec. Research-backed (June 2026); see decisions and rationale below.

## Core decision: ONE universal format + a thin per-LLM preamble

We do **not** maintain separate spec formats per LLM. Every production design-to-code tool (v0,
design-extract, etc.) and the relevant research (SpecifyUI, GameUIAgent) use a **single canonical
spec** fed to whichever model. Differences between Claude / GPT / Gemini are real but live entirely
in a ~10-line **preamble wrapper**, not in the spec body:

- **Claude:** wrap sections in XML tags (`<instructions>`, `<component_spec>`); put the generation
  instruction **last**; add an explicit "prefer the simplest correct implementation" constraint
  (Claude tends to over-engineer).
- **GPT:** front-load the instruction; use an explicit `IMPORTANT:` / `CRITICAL:` framing.
- **Gemini:** keep it short and direct.

The spec body below is identical across all three. Maintaining per-model schemas is rejected — no
examined system or paper found the structured *content* needed to differ by model, only the framing.

## Why structured text beats screenshots (the product thesis, validated)

- Structured specs measured **~17–19% better** on pixel/semantic fidelity than free-text prompts
  (SpecifyUI). Schema-driven generation showed large quality + coverage gains (GameUIAgent); removing
  the schema collapsed them.
- Screenshot-to-code's dominant failure is **element omission (~85% of errors)** — models get
  overwhelmed by visual complexity. Our DOM/CSS route sidesteps this: values are **exact, not
  inferred** (`getComputedStyle`), fonts/weights are lossless, and states/breakpoints are
  programmatically capturable.

## Token layer: W3C DTCG, closed set

Express values as a **closed design-token set** in the W3C Design Tokens (DTCG) format (stable
1.0, Oct 2025). LLMs fabricate values when not given an explicit allowed set — enumerate the tokens
and instruct the model to use **only** them. Three-layer indirection (primitive → semantic →
component) prevents magic-number hallucination.

## Canonical 9-section structure

1. **Identity** — name, role, page-context, variants, default-variant.
2. **Design Tokens (DTCG subset, closed set)** — colors, typography (family+weight+size+line-height+
   letter-spacing+transform together), spacing scale, effects (shadows/radii/gradients), motion.
3. **Box Model** — computed width/height/padding/border/radius/shadow/background/display at the
   default viewport.
4. **Component Hierarchy** — the sub-element tree with per-node layout and conditional nodes.
5. **Interaction States** — hover/focus-visible/active/disabled as **property deltas** (only what
   changes from default), not full snapshots — keeps the spec compact.
6. **Responsive Breakpoints** — named breakpoints with per-breakpoint layout deltas.
7. **Accessibility** — role, ARIA labels, contrast ratios, focus order.
8. **Assets & Fonts** — font **source URLs** (not just names), inline SVGs, image refs.
9. **Variant Deltas** — what each variant changes vs the default.

(A full worked example of all 9 sections lives in the research notes; replicate that shape.)

## Extraction pitfalls that must be handled (where fidelity is won or lost)

These are the things naive extractors drop — handling them is the competitive edge:

- **Fonts:** computed style gives the name but not the source. Also read the FontFace API
  (`document.fonts`) to capture the **source URL + weights used**, or the LLM can't emit the right
  `@import`/`<link>`.
- **Shadows:** serialize the **full computed `box-shadow` string verbatim**, including multi-layer
  lists. Never paraphrase.
- **Gradients:** capture the full `background-image` value verbatim (`linear/radial/conic`, including
  `oklch()`/`hsl()` stops).
- **Transforms:** computed values are matrices (`matrix(1,0,0,1,0,-2)`). **Decompose back to named
  functions** (`translateX/Y`, `rotate`, `scale`) — LLMs reproduce named transforms far better.
- **Hover/focus/active:** force pseudo-states during extraction via Chrome DevTools Protocol
  `CSS.forcePseudoState` (more reliable than walking the CSSOM), capture the delta.
- **Responsive:** `getComputedStyle` only reflects the current viewport — resize/`matchMedia` across
  breakpoints and re-capture layout deltas.
- **Z-index:** `z-index` is `auto` unless in a stacking context. Walk the tree for stacking contexts
  and serialize as a semantic stacking-order list, not raw integers.

## Practical ceiling

Keep the serialized spec under a ~6,000-token budget per component (quality degrades past it). The
state-delta and closed-token approaches above are what keep it compact.

## The fidelity strategy (path toward pixel-perfect)

Structured extraction alone plateaus around ~90–95% on complex designs (canvas layers, fine detail).
The strategy to push past that, in priority order:

1. **Maximal structured spec** — the closed-token spec + verbatim assets (inline SVG, clip-path,
   pseudo-elements). This is the editable, correct-code backbone. (Implemented.)
2. **Visual ground truth — multi-region screenshots.** One `captureVisibleTab` per capture, cropped
   into the full selection (`assets/screenshot.png`) **plus a detail close-up of each major sub-block**
   (`assets/region-N.png`). A real screenshot also captures canvas/WebGL layers we can't extract as
   code. Depth is complexity-aware: simple selections get just the full shot; composite designs get the
   region close-ups. (Implemented v0.0.9.)
3. **Self-correcting render→diff→fix loop.** The single biggest lever for pixel-accuracy: the consumer
   renders the generated code, screenshots it, diffs against the reference, and iterates. The `.md`
   RULES header now *instructs* the LLM to do this (rule 7). **Automating this loop** (render the output,
   compute the visual diff, feed it back) is the highest-value future capability — and a natural
   **paid/backend** feature, since it needs a rendering+diffing harness, not a content script.

Note: you cannot screenshot an isolated *rendered* layer (background vs foreground) directly — they're
composited. DOM-hide-foreground-then-shoot is possible but fragile; region close-ups deliver most of
that benefit more reliably.

## Before locking the format: validate empirically

Generate a `design.md`, feed it **cold** to Claude/GPT/Gemini, rebuild, and **diff against the
original**. The pass/fail threshold of that diff is the product's north-star metric (still to be set).
This format is the source of truth both the extractor and the serializer target.
