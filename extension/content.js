// Imagine — imagine.md spec extractor — injected on toolbar click.
// Re-injecting toggles the picker off. Everything lives in one IIFE so nothing leaks to the page.
(() => {
  const NS = "__imagineMdPicker";
  if (window[NS]) { window[NS].analyze(); return; } // already injected — re-read the page (picker arms via startPick)

  // ---- limits (keep the spec compact; research caps a component spec ~6k tokens) ----
  // `let` not `const`: the full-page DNA pass temporarily raises these, then restores them.
  let MAX_NODES = 160;
  let MAX_DEPTH = 11;
  const MAX_TEXT = 180;
  const SVG_TAGS = /^(svg|path|circle|rect|ellipse|line|polyline|polygon|g|use|text|tspan)$/i;

  // Ready-to-paste prompt. The BODY is universal; a thin per-agent LEAD changes how each tool ingests
  // the files (Claude Code reads, Codex uses the working dir, Cursor @-references). Most instruction
  // still lives in the .md RULES header; this just points the agent at the files + triggers the self-check.
  const PROMPT_BODY = `rebuild this component as one self-contained HTML file (inline CSS, no frameworks). Follow the RULES in imagine.md — reproduce exactly, do not redesign.

assets/screenshot.png is the visual source of truth. Build from the spec, then do ONE focused pass comparing to the screenshot and fix these specific details: sharp vs rounded corners, exact heights/padding, gaps and alignment, every background layer (grid + grain/texture), and exact colors. Then stop — one careful pass, don't loop endlessly.`;
  const PROMPT_LEAD = {
    claude: "In Claude Code, read imagine.md and the images in assets/, then",
    codex: "In Codex, use imagine.md and the images in assets/ from this directory to",
    cursor: "In Cursor, add imagine.md and the images in assets/ as context (e.g. @imagine.md), then",
  };
  const promptFor = (agent) => `${PROMPT_LEAD[agent] || "Read imagine.md and the images in assets/, then"} ${PROMPT_BODY}`;
  const PROMPT = promptFor("claude"); // default / back-compat

  // ================================================================= utils =====
  const round = (n, d = 0) => { const f = 10 ** d; return Math.round(parseFloat(n) * f) / f; };
  const px = (v) => `${round(v)}px`;

  // rgb()/rgba() -> #HEX when opaque, original rgba string when translucent (exactness > prettiness)
  function color(v) {
    if (!v) return null;
    const m = v.match(/rgba?\(([^)]+)\)/);
    if (!m) return v;
    const p = m[1].split(",").map((s) => s.trim());
    const a = p[3] !== undefined ? parseFloat(p[3]) : 1;
    if (a === 0) return "transparent";
    if (a < 1) return v.replace(/\s+/g, " ");
    const hex = "#" + p.slice(0, 3).map((n) => (+n).toString(16).padStart(2, "0")).join("");
    return hex.toUpperCase();
  }
  const isColor = (c) => c && c !== "transparent";

  // CSS matrix() -> named transforms; LLMs reproduce translate/rotate/scale far better than matrix().
  function decomposeTransform(t) {
    if (!t || t === "none") return null;
    const m = t.match(/matrix\(([^)]+)\)/);
    if (!m) return t; // matrix3d / already-named — leave as-is
    const [a, b, c, d, e, f] = m[1].split(",").map(parseFloat);
    const out = [];
    if (round(e, 2) || round(f, 2)) out.push(`translate(${px(e)}, ${px(f)})`);
    const rot = round((Math.atan2(b, a) * 180) / Math.PI, 1);
    if (rot) out.push(`rotate(${rot}deg)`);
    const sx = round(Math.hypot(a, b), 3), sy = round(Math.hypot(c, d), 3);
    if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) out.push(`scale(${sx}, ${sy})`);
    return out.join(" ") || null;
  }

  // collapse 4 sides into CSS shorthand
  function side4(t, r, b, l) {
    const a = [t, r, b, l].map((v) => px(v));
    if (a.every((v) => v === a[0])) return a[0] === "0px" ? null : a[0];
    if (a[0] === a[2] && a[1] === a[3]) return `${a[0]} ${a[1]}`;
    return a.join(" ");
  }

  const tag = (el) => el.tagName.toLowerCase();
  function selectorOf(el) {
    let s = tag(el);
    if (el.id) s += `#${el.id}`;
    if (el.classList.length) s += "." + [...el.classList].slice(0, 3).join(".");
    return s;
  }
  function directText(el) {
    let t = "";
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.textContent;
    t = t.replace(/\s+/g, " ").trim();
    return t ? t.slice(0, MAX_TEXT) : null;
  }

  // ============================================================ token store ====
  const tokens = { colors: new Set(), type: new Map(), space: new Set(), radii: new Set(), shadow: new Set(), gradient: new Set(), motion: new Set(), animNames: new Set() };
  const fontInfo = (cs) => `${cs.fontFamily} · ${cs.fontWeight} · ${round(cs.fontSize)}px · lh ${cs.lineHeight === "normal" ? "normal" : px(cs.lineHeight)}${cs.letterSpacing !== "normal" ? " · ls " + cs.letterSpacing : ""}${cs.textTransform !== "none" ? " · " + cs.textTransform : ""}`;

  function harvest(el, cs) {
    // colors — sample every place a color can hide (border sides, outline, text-decoration, SVG fill/stroke)
    const colorProps = [cs.color, cs.backgroundColor, cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor, cs.outlineColor, cs.textDecorationColor];
    if (SVG_TAGS.test(el.tagName)) colorProps.push(cs.fill, cs.stroke);
    colorProps.forEach((c) => { const h = color(c); if (isColor(h)) tokens.colors.add(h); });
    // typography — keep the full family stack, weight, size, line-height, tracking, case
    if (cs.fontFamily) tokens.type.set(fontInfo(cs), fontInfo(cs));
    // spacing
    [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.gap, cs.marginTop].forEach((v) => { const n = round(v); if (n > 0) tokens.space.add(n); });
    const rad = round(cs.borderTopLeftRadius);
    if (rad > 0) tokens.radii.add(px(rad));
    if (cs.boxShadow && cs.boxShadow !== "none") tokens.shadow.add(cs.boxShadow.replace(/\s+/g, " "));
    if (cs.backgroundImage && cs.backgroundImage.includes("gradient")) tokens.gradient.add(cs.backgroundImage.replace(/\s+/g, " "));
    // motion — transitions + animations (names resolved to @keyframes later)
    if (cs.transitionDuration && cs.transitionDuration !== "0s") tokens.motion.add(`transition: ${cs.transitionProperty} ${cs.transitionDuration} ${cs.transitionTimingFunction}${cs.transitionDelay !== "0s" ? " " + cs.transitionDelay : ""}`);
    if (cs.animationName && cs.animationName !== "none") {
      cs.animationName.split(",").forEach((n) => tokens.animNames.add(n.trim()));
      tokens.motion.add(`animation: ${cs.animationName} ${cs.animationDuration} ${cs.animationTimingFunction} ${cs.animationIterationCount}`);
    }
  }

  // resolve @keyframes bodies for animation names we saw (same-origin sheets only)
  function collectKeyframes(names) {
    const out = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      if (!rules) continue;
      for (const r of rules) if (r.type === 7 && names.has(r.name)) out.push(`@keyframes ${r.name} { ${[...r.cssRules].map((k) => `${k.keyText} { ${k.style.cssText} }`).join(" ")} }`);
    }
    return out;
  }

  // ============================================================ node describe ==
  // Condensed, rebuild-relevant styles for one node (tokens section carries the full palette).
  function describe(el) {
    const cs = getComputedStyle(el);
    harvest(el, cs);
    const parts = [];
    const add = (k, v) => { if (v != null && v !== "") parts.push(`${k}: ${v}`); };

    if (cs.display !== "inline") add("display", cs.display);
    if (/flex|grid/.test(cs.display)) {
      if (cs.flexDirection !== "row") add("flex-direction", cs.flexDirection);
      if (cs.flexWrap && cs.flexWrap !== "nowrap") add("flex-wrap", cs.flexWrap);
      if (cs.justifyContent !== "normal") add("justify", cs.justifyContent);
      if (cs.alignItems !== "normal") add("align", cs.alignItems);
      // row/col gap can differ — emit both when they do (grids often set only one axis)
      if (round(cs.rowGap) > 0 || round(cs.columnGap) > 0) add("gap", cs.rowGap === cs.columnGap ? px(cs.rowGap) : `${px(cs.rowGap)} ${px(cs.columnGap)}`);
      if (cs.gridTemplateColumns !== "none") add("grid-cols", cs.gridTemplateColumns);
      if (cs.gridTemplateRows !== "none") add("grid-rows", cs.gridTemplateRows);
      if (cs.gridAutoFlow && cs.gridAutoFlow !== "row") add("grid-auto-flow", cs.gridAutoFlow);
    }
    // flex/grid ITEM props — whether a child grows, shrinks, or holds a fixed size decides the whole layout
    const parentCS = el.parentElement && el.parentElement !== document.documentElement ? getComputedStyle(el.parentElement) : null;
    if (parentCS && /flex|grid/.test(parentCS.display)) {
      if (cs.flexGrow !== "0" || cs.flexShrink !== "1" || (cs.flexBasis !== "auto" && cs.flexBasis !== "0%")) add("flex", `${cs.flexGrow} ${cs.flexShrink} ${cs.flexBasis}`);
      if (cs.alignSelf !== "auto" && cs.alignSelf !== "normal") add("align-self", cs.alignSelf);
      if (cs.order !== "0") add("order", cs.order);
      if (parentCS.display.includes("grid")) {
        if (cs.gridColumn && cs.gridColumn !== "auto") add("grid-column", cs.gridColumn);
        if (cs.gridRow && cs.gridRow !== "auto") add("grid-row", cs.gridRow);
      }
    }
    if (cs.position !== "static") {
      add("position", `${cs.position}${cs.zIndex !== "auto" ? " z" + cs.zIndex : ""}`);
      // exact offsets place absolutely/fixed/sticky elements — a badge at top:-8px right:-8px must land there
      ["top", "right", "bottom", "left"].forEach((k) => { if (cs[k] && cs[k] !== "auto") add(k, cs[k]); });
    }
    const w = round(el.getBoundingClientRect().width), h = round(el.getBoundingClientRect().height);
    if (w) add("w", px(w));
    if (h) add("h", px(h));
    add("padding", side4(cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft));
    add("margin", side4(cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft));
    if (isColor(color(cs.backgroundColor))) add("background", color(cs.backgroundColor));
    if (cs.backgroundImage !== "none") {
      add("bg-image", cs.backgroundImage.replace(/\s+/g, " "));
      // size/position/repeat define grids, sprites, and tiled patterns — without them a grid bg can't be placed
      if (cs.backgroundSize && cs.backgroundSize !== "auto") add("bg-size", cs.backgroundSize);
      if (cs.backgroundPosition && !/^0(px|%)?\s+0(px|%)?$/.test(cs.backgroundPosition)) add("bg-position", cs.backgroundPosition);
      if (cs.backgroundRepeat && cs.backgroundRepeat !== "repeat") add("bg-repeat", cs.backgroundRepeat);
    }
    // Borders: emit as one value when uniform; when sides differ (dividers, underlines, tab indicators,
    // single-side rules) emit each present side — a bottom-only border is a real, common, easy-to-miss detail.
    const bSide = (w, s, c) => round(w) > 0 ? `${px(w)} ${s} ${color(c)}` : "none";
    const bT = bSide(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor);
    const bR = bSide(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor);
    const bB = bSide(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor);
    const bL = bSide(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor);
    if (bT === bR && bR === bB && bB === bL) { if (bT !== "none") add("border", bT); }
    else {
      if (bT !== "none") add("border-top", bT);
      if (bR !== "none") add("border-right", bR);
      if (bB !== "none") add("border-bottom", bB);
      if (bL !== "none") add("border-left", bL);
    }
    // Corner radius: absence is ambiguous — LLMs default to rounded. For box-like elements (have a fill,
    // image, or border) state radius EXPLICITLY, including "0 (sharp)", so corners aren't silently rounded.
    const radius = side4(cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius);
    const anyBorder = bT !== "none" || bR !== "none" || bB !== "none" || bL !== "none";
    const boxLike = isColor(color(cs.backgroundColor)) || cs.backgroundImage !== "none" || anyBorder;
    if (radius) add("radius", radius);
    else if (boxLike) add("radius", "0 (sharp corners — do NOT round)");
    if (cs.boxShadow !== "none") add("shadow", cs.boxShadow.replace(/\s+/g, " "));
    if (+cs.opacity < 1) add("opacity", cs.opacity);
    const tf = decomposeTransform(cs.transform); if (tf) add("transform", tf);
    if (cs.filter !== "none") add("filter", cs.filter);
    // shape & compositing — clip-path is what makes non-rectangular buttons (e.g. notched/hex); easy to miss
    const clip = cs.clipPath !== "none" ? cs.clipPath : (cs.webkitClipPath && cs.webkitClipPath !== "none" ? cs.webkitClipPath : null);
    if (clip) add("clip-path", clip);
    if (cs.backdropFilter && cs.backdropFilter !== "none") add("backdrop-filter", cs.backdropFilter);
    const mask = (cs.maskImage && cs.maskImage !== "none") ? cs.maskImage : (cs.webkitMaskImage && cs.webkitMaskImage !== "none" ? cs.webkitMaskImage : null);
    if (mask) add("mask-image", mask.replace(/\s+/g, " "));
    if (cs.mixBlendMode && cs.mixBlendMode !== "normal") add("blend", cs.mixBlendMode);
    // sizing constraints & media fit — needed for fluid/clamped layouts
    if (cs.overflow !== "visible") add("overflow", cs.overflow);
    if (cs.aspectRatio && cs.aspectRatio !== "auto") add("aspect-ratio", cs.aspectRatio);
    if (cs.objectFit && cs.objectFit !== "fill") add("object-fit", cs.objectFit);
    ["maxWidth", "minWidth", "maxHeight", "minHeight"].forEach((k) => { const v = cs[k]; if (v && v !== "none" && v !== "auto" && v !== "0px") add(k.replace(/([A-Z])/g, "-$1").toLowerCase(), v); });
    // font + text color on any node that holds its own text or is a leaf (covers icons, spans, links)
    const showText = directText(el) || el.children.length === 0;
    if (showText) {
      add("font", `${cs.fontFamily.split(",")[0].replace(/['"]/g, "").trim()} ${cs.fontWeight} ${round(cs.fontSize)}px`);
      if (cs.lineHeight !== "normal") add("line-height", px(cs.lineHeight));
      if (cs.letterSpacing !== "normal") add("letter-spacing", cs.letterSpacing);
      if (cs.wordSpacing && cs.wordSpacing !== "normal" && cs.wordSpacing !== "0px") add("word-spacing", cs.wordSpacing);
      if (cs.fontStyle && cs.fontStyle !== "normal") add("font-style", cs.fontStyle);
      if (cs.textDecorationLine && cs.textDecorationLine !== "none") add("text-decoration", `${cs.textDecorationLine}${cs.textDecorationStyle && cs.textDecorationStyle !== "solid" ? " " + cs.textDecorationStyle : ""}${isColor(color(cs.textDecorationColor)) ? " " + color(cs.textDecorationColor) : ""}`);
      if (cs.textTransform !== "none") add("text-transform", cs.textTransform);
      if (cs.textAlign !== "start" && cs.textAlign !== "left") add("text-align", cs.textAlign);
      if (cs.textShadow && cs.textShadow !== "none") add("text-shadow", cs.textShadow.replace(/\s+/g, " "));
      if (cs.whiteSpace !== "normal") add("white-space", cs.whiteSpace);
      if (isColor(color(cs.color))) add("color", color(cs.color));
    }
    if (cs.cursor === "pointer") add("cursor", "pointer");
    if (cs.transitionDuration && cs.transitionDuration !== "0s") add("transition", `${cs.transitionProperty} ${cs.transitionDuration} ${cs.transitionTimingFunction}`);
    if (cs.animationName && cs.animationName !== "none") add("animation", `${cs.animationName} ${cs.animationDuration} ${cs.animationTimingFunction} ${cs.animationIterationCount}`);
    return parts.join("; ");
  }

  // Pseudo-elements (::before/::after) hold decorative content: badges, dividers, glow layers, icon
  // glyphs, notch shapes. They're invisible to a plain DOM walk — capture them explicitly.
  function describePseudo(el, pseudo) {
    const cs = getComputedStyle(el, pseudo);
    if (!cs || cs.content === "none" || cs.content === "normal") return null;
    const parts = [];
    const add = (k, v) => { if (v != null && v !== "") parts.push(`${k}: ${v}`); };
    add("content", cs.content);
    if (cs.display !== "inline") add("display", cs.display);
    if (cs.position !== "static") add("position", cs.position);
    if (cs.width !== "auto") add("w", cs.width);
    if (cs.height !== "auto") add("h", cs.height);
    if (isColor(color(cs.backgroundColor))) { add("background", color(cs.backgroundColor)); tokens.colors.add(color(cs.backgroundColor)); }
    if (cs.backgroundImage !== "none") { add("bg-image", cs.backgroundImage.replace(/\s+/g, " ")); if (cs.backgroundSize !== "auto") add("bg-size", cs.backgroundSize); if (cs.backgroundPosition && !/^0(px|%)?\s+0(px|%)?$/.test(cs.backgroundPosition)) add("bg-position", cs.backgroundPosition); if (cs.backgroundImage.includes("gradient")) tokens.gradient.add(cs.backgroundImage.replace(/\s+/g, " ")); }
    if (round(cs.borderTopWidth) > 0) add("border", `${px(cs.borderTopWidth)} ${cs.borderTopStyle} ${color(cs.borderTopColor)}`);
    const rad = side4(cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius); if (rad) add("radius", rad);
    const clip = cs.clipPath !== "none" ? cs.clipPath : (cs.webkitClipPath !== "none" ? cs.webkitClipPath : null); if (clip) add("clip-path", clip);
    const tf = decomposeTransform(cs.transform); if (tf) add("transform", tf);
    if (cs.boxShadow !== "none") add("shadow", cs.boxShadow.replace(/\s+/g, " "));
    if (+cs.opacity < 1) add("opacity", cs.opacity);
    if (cs.animationName && cs.animationName !== "none") { add("animation", `${cs.animationName} ${cs.animationDuration} ${cs.animationTimingFunction} ${cs.animationIterationCount}`); cs.animationName.split(",").forEach((n) => tokens.animNames.add(n.trim())); }
    return parts.join("; ");
  }

  // ============================================================ tree walk ======
  let count = 0, truncated = false;
  function build(el, depth) {
    if (count >= MAX_NODES || depth > MAX_DEPTH) { truncated = true; return null; }
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return null;
    count++;
    const isSvg = el.tagName.toLowerCase() === "svg";
    const node = { sel: selectorOf(el), text: directText(el), styles: describe(el), children: [], pseudos: [], isSvg };
    const before = describePseudo(el, "::before"); if (before) node.pseudos.push(["::before", before]);
    const after = describePseudo(el, "::after"); if (after) node.pseudos.push(["::after", after]);
    // Don't descend into an <svg>'s internals — its path/shape geometry isn't in computed style, so it'd
    // produce noisy geometry-less nodes. The full markup is captured verbatim in §8 instead.
    if (!isSvg) for (const child of el.children) {
      if (/^(script|style|noscript|template|link|meta)$/i.test(child.tagName)) continue;
      const c = build(child, depth + 1);
      if (c) node.children.push(c);
    }
    return node;
  }
  function renderTree(node, indent = "") {
    let out = `${indent}- \`${node.sel}\``;
    if (node.text) out += ` — "${node.text}"`;
    if (node.styles) out += ` — ${node.styles}`;
    if (node.isSvg) out += ` — inline SVG (exact markup in §8 Inline SVG)`;
    out += "\n";
    for (const [name, st] of node.pseudos) out += `${indent}  - \`${name}\` — ${st}\n`;
    for (const c of node.children) out += renderTree(c, indent + "  ");
    return out;
  }

  // ===================================================== :hover/:focus rules ===
  // Best-effort: read matched pseudo-state rules from same-origin stylesheets (cross-origin throws).
  function stateRules(el) {
    const states = { hover: {}, focus: {}, active: {} };
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      if (!rules) continue;
      for (const rule of rules) {
        if (!rule.selectorText) continue;
        for (const sel of rule.selectorText.split(",")) {
          const s = sel.trim();
          const state = s.includes(":hover") ? "hover" : s.includes(":focus") ? "focus" : s.includes(":active") ? "active" : null;
          if (!state) continue;
          const base = s.replace(/:(hover|focus|focus-visible|focus-within|active)/g, "").trim();
          try {
            if (base && el.matches(base)) for (const p of rule.style) states[state][p] = rule.style.getPropertyValue(p);
          } catch { /* invalid base selector */ }
        }
      }
    }
    return states;
  }

  // ================================================================ assets =====
  function collectAssets(root) {
    const fonts = new Set();
    try { document.fonts.forEach((f) => { if (f.status === "loaded") fonts.add(`${f.family} ${f.weight}`); }); } catch {}
    const links = [...document.querySelectorAll('link[rel="stylesheet"][href*="font"], link[href*="fonts.googleapis"]')].map((l) => l.href);
    const faces = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      if (!rules) continue;
      for (const r of rules) if (r.type === 5) faces.push(`${r.style.getPropertyValue("font-family")}: ${r.style.getPropertyValue("src").slice(0, 200)}`);
    }
    return { fonts: [...fonts], links, faces };
  }

  // Capture inline <svg> markup verbatim (paths/viewBox) so icons reproduce exactly instead of being
  // invented. Dedupe repeated icons, skip nested svgs, and flag oversized ones (illustrations).
  function collectSvgs(root) {
    const all = root.matches("svg") ? [root, ...root.querySelectorAll("svg")] : [...root.querySelectorAll("svg")];
    const top = all.filter((s) => !(s.parentElement && s.parentElement.closest("svg"))); // top-level svgs only
    const map = new Map();
    for (const svg of top) {
      const markup = svg.outerHTML.replace(/\s+/g, " ").trim();
      const key = markup.replace(/\s(class|style|data-[\w-]+)="[^"]*"/g, ""); // dedupe ignoring volatile attrs
      const r = svg.getBoundingClientRect();
      if (map.has(key)) { map.get(key).count++; continue; }
      map.set(key, { markup, count: 1, w: round(r.width), h: round(r.height) });
      if (map.size >= 16) break;
    }
    return [...map.values()];
  }
  function renderSvgs(svgs) {
    if (!svgs.length) return "_(none)_";
    return svgs.map((s, i) => {
      const head = `**icon-${i + 1}** — ${s.w}×${s.h}${s.count > 1 ? `, used ${s.count}×` : ""}`;
      const body = s.markup.length > 8000 ? `(large SVG — ${s.markup.length} chars; treat as an illustration asset, reproduce the overall shape)` : s.markup;
      return `${head}\n\`\`\`svg\n${body}\n\`\`\``;
    }).join("\n\n");
  }

  // ---------------------------------------------------------------- images -----
  const abs = (u) => { try { return new URL(u, location.href).href; } catch { return u; } };
  const urlExt = (u) => { const m = (u || "").split(/[?#]/)[0].match(/\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i); return m ? (m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase()) : "png"; };
  let assetManifest = []; // shared by the spec (§8 references the filenames) and the ZIP bundle (same filenames)
  let screenshotDataUri = null; // full PNG of the selection (visual ground truth — see the rules header)
  let regionShots = [];          // close-up PNGs of each major sub-block (deep analysis for complex designs)
  let bgShots = [];              // magnified close-ups of complex backgrounds (grain/pattern/gradient/canvas)

  // Ask the background worker for a screenshot of the visible tab (content scripts can't call it).
  // A real screenshot captures EVERYTHING as rendered — including canvas/WebGL layers we can't extract.
  function captureViewport() {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage({ type: "captureVisibleTab" }, (resp) => resolve(resp ? resp.dataUrl : null)); }
      catch { resolve(null); }
    });
  }
  // Pick the "major" sub-blocks worth a detail close-up: significant area, not the whole thing, visible.
  function majorRegions(el) {
    const root = el.getBoundingClientRect();
    const area = root.width * root.height;
    if (!area) return [];
    const out = [];
    const visit = (node, depth) => {
      for (const c of node.children) {
        const r = c.getBoundingClientRect();
        const a = r.width * r.height;
        const cs = getComputedStyle(c);
        if (cs.display === "none" || cs.visibility === "hidden" || r.width < 60 || r.height < 40) continue;
        if (a > area * 0.05 && a < area * 0.92) out.push(c);
        if (depth < 1) visit(c, depth + 1); // one level deep keeps it to cards/blocks, not every leaf
      }
    };
    visit(el, 0);
    return out.slice(0, 6);
  }
  // A "complex" background (grain/noise, a filter overlay, a large background-image, or a canvas/WebGL
  // layer) is what makes a reproduction look flat when missed — and it's invisible at full-selection
  // scale because the vision model downsamples. Flag it so we attach magnified close-ups.
  function hasComplexBackground(el) {
    if (detectTexture(el).length) return true;
    if (el.tagName.toLowerCase() === "canvas" || el.querySelector("canvas")) return true;
    const root = el.getBoundingClientRect(); const area = root.width * root.height || 1;
    for (const n of [el, ...el.querySelectorAll("*")].slice(0, 200)) {
      const r = n.getBoundingClientRect();
      if (r.width * r.height < area * 0.3) continue; // only large layers define the background
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== "none") return true;
      if (cs.filter && cs.filter.includes("url(")) return true;
    }
    return false;
  }
  // Pick small patches likely to be pure background (corners + center) for a magnified close-up.
  // elementFromPoint skips our overlay (pointer-events:none) and lets us avoid patches sitting on text.
  function backgroundPatchRects(el) {
    const r = el.getBoundingClientRect();
    const size = Math.max(80, Math.min(160, Math.min(r.width, r.height) * 0.25));
    const inset = size / 2 + 8;
    const cands = [[r.left + inset, r.top + inset], [r.right - inset, r.top + inset], [r.left + inset, r.bottom - inset], [r.left + r.width / 2, r.top + r.height / 2]];
    const picked = [];
    for (const [cx, cy] of cands) {
      if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) continue;
      let hit = null; try { hit = document.elementFromPoint(cx, cy); } catch {}
      if (hit && directText(hit)) continue; // landed on text — not background
      picked.push({ x: cx - size / 2, y: cy - size / 2, w: size, h: size });
      if (picked.length >= 2) break;
    }
    if (!picked.length) picked.push({ x: r.left + 4, y: r.top + 4, w: size, h: size });
    return picked;
  }
  // ONE viewport capture, cropped into the full selection + each major region (cheap, no rate limits).
  async function captureScreens(el) {
    const fullUrl = await captureViewport();
    if (!fullUrl) return { full: null, regions: [], bg: [] };
    const img = new Image();
    try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = fullUrl; }); }
    catch { return { full: null, regions: [], bg: [] }; }
    const dpr = window.devicePixelRatio || 1;
    const crop = (r) => {
      const sx = Math.max(0, r.left * dpr), sy = Math.max(0, r.top * dpr);
      const sw = Math.min(r.width * dpr, img.naturalWidth - sx), sh = Math.min(r.height * dpr, img.naturalHeight - sy);
      if (sw < 2 || sh < 2) return null;
      const c = document.createElement("canvas"); c.width = Math.round(sw); c.height = Math.round(sh);
      c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    };
    // Magnified patch — small region blown up with smoothing OFF, so subtle grain/dither stays crisp
    // instead of being downsampled away (the model shrinks the full screenshot; fine texture is lost).
    const cropMag = (r, zoom) => {
      const sx = Math.max(0, r.x * dpr), sy = Math.max(0, r.y * dpr);
      const sw = Math.min(r.w * dpr, img.naturalWidth - sx), sh = Math.min(r.h * dpr, img.naturalHeight - sy);
      if (sw < 2 || sh < 2) return null;
      const c = document.createElement("canvas"); c.width = Math.round(sw * zoom); c.height = Math.round(sh * zoom);
      const ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    };
    const full = crop(el.getBoundingClientRect());
    const regions = [];
    for (const child of majorRegions(el)) {
      const uri = crop(child.getBoundingClientRect());
      if (uri) regions.push({ label: selectorOf(child), uri });
    }
    const bg = [];
    if (hasComplexBackground(el)) for (const pr of backgroundPatchRects(el)) {
      const uri = cropMag(pr, 2);
      if (uri) bg.push(uri);
    }
    return { full, regions, bg };
  }

  // Already-loaded <img> → canvas is synchronous, but toDataURL() THROWS if the image is
  // cross-origin without CORS (canvas taint). Downscale to keep the embedded blob usable.
  async function imgElToDataUri(imgEl) {
    const w = imgEl.naturalWidth, h = imgEl.naturalHeight;
    if (!w || !h) return null;
    for (const maxPx of [400, 200]) {
      try {
        const s = Math.min(1, maxPx / Math.max(w, h));
        const c = document.createElement("canvas");
        c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext("2d").drawImage(imgEl, 0, 0, c.width, c.height);
        const uri = c.toDataURL("image/png");
        if (uri.length < 300000) return uri;
      } catch { return null; } // tainted — cross-origin without CORS
    }
    return null;
  }
  // Fallback for background-images / tainted <img>: fetch the bytes (works only if the host sends CORS).
  async function urlToDataUri(url, cap = 250000) {
    try {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size > cap) return null;
      return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(blob); });
    } catch { return null; }
  }
  // Build ONE asset list shared by the spec and the bundle, so §8 references the exact filenames the
  // ZIP contains (image-1.png, canvas-1.png …). Without this, the LLM can't tell a listed URL is an
  // attached file and treats it as a reference — which is why captured images were getting ignored.
  function buildAssetManifest(root) {
    const m = [], seen = new Set();
    let imgN = 0, cvN = 0;
    const imgEls = root.matches("img") ? [root, ...root.querySelectorAll("img")] : [...root.querySelectorAll("img")];
    imgEls.slice(0, 10).forEach((im) => {
      const raw = im.currentSrc || im.src; if (!raw) return;
      if (raw.startsWith("data:")) { m.push({ file: `assets/image-${++imgN}.${mimeExt(raw)}`, kind: "data", url: raw, w: im.naturalWidth, h: im.naturalHeight, alt: im.alt }); return; }
      const u = abs(raw); if (seen.has(u)) return; seen.add(u);
      m.push({ file: `assets/image-${++imgN}.${urlExt(u)}`, kind: "img", el: im, url: u, w: im.naturalWidth, h: im.naturalHeight, alt: im.alt });
    });
    let bg = 0;
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (bg >= 6) break;
      const mm = getComputedStyle(el).backgroundImage.match(/url\((['"]?)(.*?)\1\)/);
      if (mm && mm[2] && !mm[2].startsWith("data:")) { const u = abs(mm[2]); if (seen.has(u)) continue; seen.add(u); m.push({ file: `assets/image-${++imgN}.${urlExt(u)}`, kind: "bg", url: u, sel: selectorOf(el) }); bg++; }
    }
    const canvases = root.matches("canvas") ? [root, ...root.querySelectorAll("canvas")] : [...root.querySelectorAll("canvas")];
    canvases.forEach((cv) => m.push({ file: `assets/canvas-${++cvN}.png`, kind: "canvas", el: cv, w: cv.width || round(cv.getBoundingClientRect().width), h: cv.height || round(cv.getBoundingClientRect().height) }));
    return m;
  }
  // Fetch the bytes for one manifest entry at download time (async; keeps spec generation fast).
  async function fetchAssetBytes(entry) {
    try {
      if (entry.kind === "data") return dataUriToBytes(entry.url);
      if (entry.kind === "canvas") { const uri = entry.el.toDataURL("image/png"); return uri.length > 1000 ? dataUriToBytes(uri) : null; }
      let uri = await urlToDataUri(entry.url);          // original bytes (matches the file extension)
      if (!uri && entry.el) uri = await imgElToDataUri(entry.el); // fallback: re-encode the loaded <img>
      return uri ? dataUriToBytes(uri) : null;
    } catch { return null; }
  }
  // ------------------------------------------------------------ zip bundle ----
  // Minimal STORE (no-compression) ZIP writer so "Download" can ship imagine.md + assets as one file,
  // with no external dependency (keeps the zero-build setup).
  function crc32(bytes) {
    let c = ~0;
    for (let i = 0; i < bytes.length; i++) { c ^= bytes[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
    return ~c >>> 0;
  }
  function dataUriToBytes(uri) {
    const bin = atob(uri.split(",")[1] || "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  const mimeExt = (uri) => { const m = uri.match(/^data:image\/(\w+)/); const e = m ? m[1] : "png"; return e === "jpeg" ? "jpg" : e; };
  function makeZip(files) {
    const enc = new TextEncoder(), chunks = [];
    let offset = 0;
    const u16 = (n) => new Uint8Array([n & 255, (n >> 8) & 255]);
    const u32 = (n) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
    const push = (a) => { chunks.push(a); offset += a.length; };
    const entries = [];
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length, at = offset;
      push(u32(0x04034b50)); push(u16(20)); push(u16(0)); push(u16(0)); push(u16(0)); push(u16(0));
      push(u32(crc)); push(u32(size)); push(u32(size)); push(u16(name.length)); push(u16(0));
      push(name); push(f.data);
      entries.push({ name, crc, size, at });
    }
    const cdStart = offset;
    for (const e of entries) {
      push(u32(0x02014b50)); push(u16(20)); push(u16(20)); push(u16(0)); push(u16(0)); push(u16(0)); push(u16(0));
      push(u32(e.crc)); push(u32(e.size)); push(u32(e.size)); push(u16(e.name.length)); push(u16(0)); push(u16(0));
      push(u16(0)); push(u16(0)); push(u32(0)); push(u32(e.at)); push(e.name);
    }
    const cdSize = offset - cdStart;
    push(u32(0x06054b50)); push(u16(0)); push(u16(0)); push(u16(entries.length)); push(u16(entries.length));
    push(u32(cdSize)); push(u32(cdStart)); push(u16(0));
    const out = new Uint8Array(offset);
    let p = 0;
    for (const a of chunks) { out.set(a, p); p += a.length; }
    return out;
  }

  // Render the image assets from the shared manifest, referencing the bundled filenames with an
  // explicit instruction to USE them (not treat them as references).
  function renderAssetImages(manifest) {
    const imgs = manifest.filter((e) => e.kind !== "canvas");
    if (!imgs.length) return "_(none)_";
    return imgs.map((e) => {
      const dim = e.w ? ` ${e.w}×${e.h}` : "";
      const where = e.kind === "bg" ? `background-image on \`${e.sel}\`` : "img";
      const src = e.url && e.kind !== "data" ? ` (original: ${e.url})` : "";
      return `- **\`${e.file}\`** — ${where}${dim}${e.alt ? ` alt "${e.alt}"` : ""}${src}\n  - This file is included in the bundle. **Use it as the actual asset** (\`<img src>\` / \`background-image\`). Do not invent, redraw, or omit it.`;
    }).join("\n");
  }
  // Identify known animation/3D libraries on the page so the LLM rebuilds dynamic layers with the
  // REAL library instead of guessing. Checks runtime globals + script URLs (covers most non-bundled cases).
  function detectLibraries() {
    const hits = new Set();
    const globals = { THREE: "three.js (WebGL 3D)", VANTA: "Vanta.js (animated bg)", tsParticles: "tsParticles", particlesJS: "particles.js", PIXI: "Pixi.js (WebGL 2D)", p5: "p5.js", regl: "regl (WebGL)", gsap: "GSAP", lottie: "Lottie", Lottie: "Lottie", Matter: "Matter.js (physics)", anime: "anime.js", Splitting: "Splitting.js" };
    for (const k in globals) { try { if (window[k]) hits.add(globals[k]); } catch {} }
    const sigs = [["three", "three.js"], ["vanta", "Vanta.js"], ["tsparticles", "tsParticles"], ["particles", "particles.js"], ["pixi", "Pixi.js"], ["ogl", "OGL (WebGL)"], ["curtains", "curtains.js"], ["lottie", "Lottie"], ["gsap", "GSAP"], ["framer-motion", "Framer Motion"], ["paper-design", "paper.design shaders (@paper-design/shaders-react)"], ["spline", "Spline (3D)"], ["rive", "Rive"], ["unicorn", "unicorn.studio"]];
    for (const s of document.scripts) {
      const u = (s.src || "").toLowerCase();
      if (u) for (const [sig, name] of sigs) if (u.includes(sig)) hits.add(name);
    }
    return [...hits];
  }

  // Detect background TEXTURE — the subtle stuff that makes a reproduction look flat when missing:
  // SVG feTurbulence grain, filter:url() overlays, and noise-style background images.
  function detectTexture(root) {
    const notes = [];
    const turb = document.querySelector("feTurbulence");
    if (turb) notes.push(`**Film grain / noise present** — SVG \`<feTurbulence>\` (type=${turb.getAttribute("type") || "turbulence"}, baseFrequency=${turb.getAttribute("baseFrequency") || "?"}, numOctaves=${turb.getAttribute("numOctaves") || "?"}). Add a subtle grain overlay (an feTurbulence layer at low opacity); the design is NOT flat.`);
    const filtered = [root, ...root.querySelectorAll("*")].filter((el) => { const f = getComputedStyle(el).filter; return f && f.includes("url("); });
    if (filtered.length) notes.push(`${filtered.length} element(s) apply an SVG \`filter: url(...)\` overlay (often grain/distortion) — replicate it.`);
    const noisyBg = [root, ...root.querySelectorAll("*")].some((el) => { const b = getComputedStyle(el).backgroundImage; return b && /data:image\/svg|noise|grain|turbulence/i.test(b); });
    if (noisyBg) notes.push(`A background-image looks like a noise/grain texture (inline SVG or noise asset) — reproduce it.`);
    return notes;
  }

  // Canvas / video are JS-driven layers with no CSS to extract. A frozen snapshot IS bundled — tell the
  // LLM to use it as a real background fallback so the visual is never dropped (the prior phrasing made
  // the LLM recreate-and-fail, discarding the captured image entirely).
  function listDynamic(manifest, root) {
    const out = [];
    manifest.filter((e) => e.kind === "canvas").forEach((e) => out.push(
      `- \`<canvas>\` ${e.w}×${e.h} — JS/WebGL animated layer. A frozen snapshot is bundled as **\`${e.file}\`**.\n` +
      `  - **Preferred:** reproduce the motion with the library detected below.\n` +
      `  - **Fallback (if you cannot reproduce the animation): use \`${e.file}\` directly as a static \`background-image\`** so the visual is preserved. **Do NOT omit this layer or replace it with a vague placeholder.** (If \`${e.file}\` is absent/blank — WebGL buffers can snapshot empty — then recreate it with the detected library.)`
    ));
    [...root.querySelectorAll("video")].forEach((v) => out.push(`- \`<video>\` src: ${abs(v.currentSrc || v.src || "(streamed)")}${v.poster ? ` poster: ${abs(v.poster)}` : ""}`));
    const libs = detectLibraries();
    if (libs.length) out.push(`- **Animation/3D libraries detected on this page:** ${libs.join(", ")} — reproduce dynamic layers with the matching library.`);
    return out.length ? out.join("\n") : "_(none detected)_";
  }

  // ============================================================ serialize ======
  function serialize(root) {
    count = 0; truncated = false;
    Object.values(tokens).forEach((t) => t.clear?.());
    const tree = build(root, 0);
    const cs = getComputedStyle(root);
    const rect = root.getBoundingClientRect();
    const assets = collectAssets(root);
    assetManifest = buildAssetManifest(root);
    const states = stateRules(root);
    const keyframes = collectKeyframes(tokens.animNames);
    const stateMd = Object.entries(states)
      .filter(([, v]) => Object.keys(v).length)
      .map(([k, v]) => `- **:${k}** — ${Object.entries(v).map(([p, val]) => `${p}: ${val}`).join("; ")}`)
      .join("\n") || "_None detected in same-origin stylesheets (cross-origin or JS-driven states not captured)._";

    const ariaEls = [...root.querySelectorAll("[role],[aria-label],[alt]")].slice(0, 10)
      .map((e) => `- \`${selectorOf(e)}\`${e.getAttribute("role") ? ` role=${e.getAttribute("role")}` : ""}${e.getAttribute("aria-label") ? ` aria-label="${e.getAttribute("aria-label")}"` : ""}`)
      .join("\n") || "_No explicit ARIA roles/labels on the selection._";

    return `<!-- imagine.md — generated by Imagine (design-spec extractor). Model-agnostic body; add a per-LLM preamble at injection time. -->
<!-- Source: ${location.href} -->

# ⚠️ RULES — reproduce, do not redesign

Build EXACTLY what this spec describes. Do not improve, restyle, simplify, re-theme, or add your own taste — fidelity over creativity.

1. **Use only the §2 tokens** — never invent, approximate, or round values.
2. **Use provided assets verbatim** — inline SVG (§8) and bundled images (\`assets/…\`). Never draw your own icons or use placeholders.
3. **Keep the §4 hierarchy** — same elements, nesting, and order; don't flatten or restructure.
4. **Honor exact measurements.** Widths, heights, padding, and gaps are given — match them (a block's height is its height; don't shrink it). **Corners are sharp (radius 0) unless a radius is listed — do NOT round them. Do not add shadows that aren't specified.**
5. **Reproduce ALL background layers** (§3 + §3.1): base color, gradients, grid/pattern, AND any grain/noise texture. The background is part of the design, not optional.
${screenshotDataUri ? "6. **`assets/screenshot.png` is the source of truth for appearance.** Build from the spec, then do **ONE focused pass** comparing to it — corner sharpness, element heights, spacing, background/texture, colors — and fix any mismatch. Then stop. (One careful pass; do not loop endlessly.)" : "6. After building, re-read the spec and confirm every value is reflected."}
${screenshotDataUri ? `
## 📸 Visual reference
- **\`assets/screenshot.png\`** — exact screenshot of the selection (includes canvas/WebGL layers that can't be extracted as code). The source of truth for appearance.
${regionShots.length ? regionShots.map((r, i) => `- **\`assets/region-${i + 1}.png\`** — close-up of \`${r.label}\`.`).join("\n") : ""}
${bgShots.length ? bgShots.map((_, i) => `- **\`assets/background-${i + 1}.png\`** — **magnified** close-up of the background. Read the actual grain/noise/pattern/gradient off this image (it's too subtle to see in the full screenshot) and reproduce that texture.`).join("\n") : ""}
` : ""}
# Component Spec: ${selectorOf(root)}

## 1. Identity
- selector: \`${selectorOf(root)}\`
- tag: \`${tag(root)}\`
- rendered size: ${round(rect.width)} × ${round(rect.height)} px
- captured viewport: ${window.innerWidth} px wide
- source: ${location.href}${truncated ? `\n- ⚠️ **TRUNCATED**: the selection exceeded the ${MAX_NODES}-node / depth-${MAX_DEPTH} cap, so some nested elements are omitted. Capture a smaller sub-section for full fidelity.` : ""}

## 2. Design Tokens (closed set — use only these)
### Colors
${[...tokens.colors].map((c) => `- ${c}`).join("\n") || "- (none)"}
### Typography
${[...tokens.type.keys()].map((t) => `- ${t}`).join("\n") || "- (none)"}
### Spacing scale (px)
${[...tokens.space].sort((a, b) => a - b).map((s) => `- ${s}`).join("  \n") || "- (none)"}
### Radii
${[...tokens.radii].map((r) => `- ${r}`).join("\n") || "- (none)"}
### Shadows
${[...tokens.shadow].map((s) => `- ${s}`).join("\n") || "- (none)"}
### Gradients
${[...tokens.gradient].map((g) => `- ${g}`).join("\n") || "- (none)"}
### Motion (transitions & animations)
${[...tokens.motion].map((m) => `- ${m}`).join("\n") || "- (none)"}
### @keyframes
${keyframes.length ? keyframes.map((k) => "```css\n" + k + "\n```").join("\n") : "_(none accessible — cross-origin sheets or JS-driven animation)_"}

## 3. Box Model (root, at captured viewport)
- ${describe(root).split("; ").join("\n- ")}

## 3.1 Background & texture layers (reproduce EVERY layer — the background is part of the design)
- base color: ${color(cs.backgroundColor) || "(transparent — set by an ancestor)"}
- background-image: ${cs.backgroundImage !== "none" ? cs.backgroundImage.replace(/\s+/g, " ") : "(none on root)"}
${detectTexture(root).map((n) => `- ${n}`).join("\n") || "- (no grain/filter texture detected)"}
${bgShots.length ? `- 🔍 **Magnified background close-up(s) bundled:** ${bgShots.map((_, i) => `\`assets/background-${i + 1}.png\``).join(", ")} — read the real texture/pattern off these, not the full screenshot.` : ""}

## 4. Component Hierarchy
${renderTree(tree).trimEnd()}

## 5. Interaction States
${stateMd}

## 6. Responsive Breakpoints
_Captured at a single viewport (${window.innerWidth}px). Multi-breakpoint capture is a known TODO (see docs/design-md-spec.md)._

## 7. Accessibility
${ariaEls}

## 8. Assets & Fonts
- Fonts loaded: ${assets.fonts.join(", ") || "(none reported)"}
- Font stylesheets: ${assets.links.join(", ") || "(none)"}
- @font-face: ${assets.faces.length ? "\n  - " + assets.faces.join("\n  - ") : "(none accessible)"}

### Inline SVG (reproduce this markup verbatim — do not invent icons)
${renderSvgs(collectSvgs(root))}

### Images (bundled under \`assets/\` — use these files as the real assets)
${renderAssetImages(assetManifest)}

### Dynamic / non-CSS layers
${listDynamic(assetManifest, root)}

## 9. Variant Deltas
_Single selection — no variants captured. Re-run on other states/variants to add deltas._
`;
  }

  // ============================================================ picker UI ======
  // The native side panel (sidepanel.html) is the results UI. The content script only draws the in-page
  // picker overlay (highlight box + hint bar) and runs ALL extraction here in the page, then posts the
  // generated .md back to the panel over chrome.runtime messaging. Nothing else leaks into the page.
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .box { position: fixed; border: 2px solid #3B82F6; background: rgba(59,130,246,.12); pointer-events: none; z-index: 1; border-radius: 3px; transition: all .04s; }
      .bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); background: #111827; color: #fff; font: 13px/1.4 ui-sans-serif,system-ui,sans-serif; padding: 8px 14px; border-radius: 8px; pointer-events: auto; box-shadow: 0 6px 24px rgba(0,0,0,.3); display: none; }
      .bar b { color: #93C5FD; }
    </style>
    <div class="box" hidden></div>
    <div class="bar">Imagine — hover an element, <b>click</b> to capture · <b>Esc</b> to cancel</div>`;
  (document.documentElement || document.body).appendChild(host);

  const box = shadow.querySelector(".box");
  const bar = shadow.querySelector(".bar");
  let picking = false, target = null, lastMd = "";

  // Post to the side panel. chrome.runtime broadcasts to every extension context, so the panel hears it.
  const notify = (msg) => { try { chrome.runtime.sendMessage(msg); } catch {} };

  function highlight(el) {
    const r = el.getBoundingClientRect();
    box.hidden = false;
    box.style.top = `${r.top}px`;
    box.style.left = `${r.left}px`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
  }
  const onMove = (e) => {
    if (!picking) return;
    const el = e.target;
    if (!el || el === host) return;
    target = el; highlight(el);
  };
  // Compact summary of the picked element for the side panel's Selection card (real values, not the
  // full spec). Reuses the serializer's color()/round() helpers.
  const selCap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  function selName(el) {
    const aria = el.getAttribute("aria-label"); if (aria) return aria.trim().slice(0, 40);
    const role = el.getAttribute("role"); if (role) return selCap(role);
    const tag = el.tagName.toLowerCase();
    const names = { nav: "Navigation", header: "Header", footer: "Footer", main: "Main content", aside: "Sidebar", form: "Form", button: "Button", a: "Link", input: "Input", select: "Select", textarea: "Text area", table: "Table", ul: "List", ol: "List", h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading", img: "Image", figure: "Figure", section: "Section", article: "Article", label: "Label", p: "Paragraph", li: "List item" };
    if (names[tag]) return names[tag];
    const txt = (el.textContent || "").trim().replace(/\s+/g, " "); if (txt && txt.length <= 32) return txt;
    return selCap(tag);
  }
  function selType(el) {
    const t = { nav: "Nav", header: "Header", footer: "Footer", button: "Button", a: "Link", input: "Input", textarea: "Input", select: "Input", img: "Image", form: "Form", section: "Section", article: "Card", aside: "Aside", ul: "List", ol: "List", li: "Item", h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", table: "Table", p: "Text", span: "Text", label: "Label", figure: "Media" };
    return t[el.tagName.toLowerCase()] || selCap(el.tagName.toLowerCase());
  }
  function selSelector(el) {
    const part = (n) => { let s = n.tagName.toLowerCase(); if (n.id) s += "#" + n.id; else if (n.classList && n.classList[0]) s += "." + n.classList[0]; return s; };
    const p = el.parentElement;
    const pre = p && p.tagName !== "BODY" && p.tagName !== "HTML" ? part(p) + " > " : "";
    return (pre + part(el)).slice(0, 48);
  }
  // Distinct colors used across the selection's subtree (bg / text / visible border), most-used first,
  // each with a usage count — so a section shows its real palette, not just the root's 3 values.
  function collectColors(root) {
    const map = new Map(); // hex -> { hex, role, count }
    const add = (hex, role) => {
      if (!hex || hex === "transparent") return;
      const k = hex.toLowerCase();
      const e = map.get(k);
      if (e) e.count++; else map.set(k, { hex, role, count: 1 });
    };
    let n = 0;
    (function walk(el) {
      if (n++ > 240) return; // keep big sections cheap
      const cs = getComputedStyle(el);
      add(color(cs.backgroundColor), "Background");
      add(color(cs.color), "Text");
      if ((parseFloat(cs.borderTopWidth) || 0) > 0) add(color(cs.borderTopColor), "Border");
      for (const c of el.children) walk(c);
    })(root);
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 18);
  }
  function selectionSummary(el) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const bw = parseFloat(cs.borderTopWidth) || 0;
    const fam = (cs.fontFamily || "").split(",")[0].replace(/["']/g, "").trim() || "—";
    const fsz = round(parseFloat(cs.fontSize) || 0);
    const lhRaw = parseFloat(cs.lineHeight); const lh = isFinite(lhRaw) ? round(lhRaw) : null;
    const radN = parseFloat(cs.borderTopLeftRadius) || 0;
    const padT = round(parseFloat(cs.paddingTop) || 0), padL = round(parseFloat(cs.paddingLeft) || 0);
    const shadow = cs.boxShadow && cs.boxShadow !== "none" ? "shadow" : "none";
    const tag = el.tagName.toLowerCase();
    const interactive = /^(a|button|input|select|textarea)$/.test(tag) || el.getAttribute("role") === "button" || cs.cursor === "pointer";
    const type = selType(el);
    return {
      name: selName(el),
      selector: selSelector(el),
      type,
      colors: collectColors(el),
      typeMeta: `${fam} · ${fsz}px${lh ? "/" + lh : ""} · ${cs.fontWeight}`,
      box: `${round(r.width)} × ${round(r.height)} · pad ${padT}/${padL}`,
      radius: radN ? `${round(radN)}px` : "0px · Sharp",
      borderShadow: `${bw ? round(bw) + "px " + cs.borderTopStyle : "0"} · ${shadow}`,
      states: interactive ? ["Hover", "Focus"] : [],
      summary: `${selCap(type)} — ${round(r.width)}×${round(r.height)}px, ${radN ? "rounded" : "sharp"} corners${bw ? ", bordered" : ""}, ${fam} type.`,
    };
  }

  // ---- whole-page design read: powers Design read, the home stats, AND the full Page System audit ----
  const pgRgb = (s) => { const m = (s || "").match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map((x) => parseFloat(x)); return [p[0] || 0, p[1] || 0, p[2] || 0]; };
  const pgLum = (c) => { const a = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  function hexHsl(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    return { s, l };
  }
  let lastPageMd = "", lastPagePrompt = "";
  function analyzePage() {
    try {
      const body = document.body || document.documentElement;
      const colorUsage = new Map(), fontCount = new Map(), typeStyles = new Map();
      let radSum = 0, radN = 0, mono = 0, gridFlex = 0, shadowN = 0, n = 0;
      // track WHERE each color is used (bg vs text vs border) so roles aren't guessed from luminance alone
      const addColor = (hex, kind) => { if (hex && hex[0] === "#") { const k = hex.toLowerCase(); let u = colorUsage.get(k); if (!u) { u = { bg: 0, text: 0, border: 0 }; colorUsage.set(k, u); } u[kind]++; } };
      (function walk(el) {
        if (n++ > 900) return;
        const cs = getComputedStyle(el);
        addColor(color(cs.backgroundColor), "bg"); addColor(color(cs.color), "text");
        if ((parseFloat(cs.borderTopWidth) || 0) > 0) addColor(color(cs.borderTopColor), "border");
        const fam = (cs.fontFamily || "").split(",")[0].replace(/["']/g, "").trim();
        if (fam) fontCount.set(fam, (fontCount.get(fam) || 0) + 1);
        if (/mono/i.test(cs.fontFamily || "")) mono++;
        if (cs.display === "grid" || cs.display === "flex") gridFlex++;
        if (cs.boxShadow && cs.boxShadow !== "none") shadowN++;
        if (el.getBoundingClientRect().width > 40) { radSum += parseFloat(cs.borderTopLeftRadius) || 0; radN++; }
        if (fam && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) {
          const sz = Math.round(parseFloat(cs.fontSize) || 0), w = cs.fontWeight, lh = Math.round(parseFloat(cs.lineHeight) || 0);
          const key = fam + "|" + sz + "|" + w, e = typeStyles.get(key);
          if (e) e.count++; else typeStyles.set(key, { fam, size: sz, weight: w, lh, count: 1, sample: el.textContent.trim().replace(/\s+/g, " ").slice(0, 48) });
        }
        for (const c of el.children) walk(c);
      })(body);

      // colors → groups (Brand/Accent vs Neutrals), most-used first, role by DOMINANT usage (bg/text/border)
      const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
      const distinct = [...colorUsage.entries()].map(([hex, u]) => ({ hex: hex.toUpperCase(), u, count: u.bg + u.text + u.border, hsl: hexHsl(hex) })).sort((a, b) => b.count - a.count);
      const brand = distinct.filter((c) => c.hsl.s >= 0.12), neutral = distinct.filter((c) => c.hsl.s < 0.12);
      // the page's base background = the color used most as a background → also decides dark vs light
      const baseBg = distinct.filter((c) => c.u.bg >= c.u.text).sort((a, b) => b.u.bg - a.u.bg)[0] || distinct[0];
      const textTop = distinct.filter((c) => c.u.text >= c.u.bg).sort((a, b) => b.u.text - a.u.text)[0];
      const dark = baseBg ? baseBg.hsl.l < 0.5 : true;
      const neutralRole = (c) => { const { bg, text, border } = c.u; if (border >= bg && border >= text) return "Border"; if (text > bg) return "Text"; return c === baseBg ? "Background" : "Surface"; };
      const mkBrand = (arr) => arr.slice(0, 9).map((c, i) => ({ hex: c.hex, count: c.count, role: i === 0 ? "Primary" : "Accent" }));
      const mkNeutral = (arr) => arr.slice(0, 9).map((c) => ({ hex: c.hex, count: c.count, role: neutralRole(c) }));
      const colorGroups = [];
      if (brand.length) colorGroups.push({ label: "Brand / Accent", items: mkBrand(brand) });
      if (neutral.length) colorGroups.push({ label: "Neutrals", items: mkNeutral(neutral) });

      // typefaces + type scale
      const typeFamilies = [...fontCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map((e) => e[0]);
      const ROLES = ["Display", "Heading", "Subhead", "Body", "Caption"];
      const seen = new Set(), picked = [];
      for (const st of [...typeStyles.values()].sort((a, b) => b.size - a.size)) { if (seen.has(st.size)) continue; seen.add(st.size); picked.push(st); if (picked.length >= 6) break; }
      const typeRows = picked.map((st, i) => ({
        sample: st.sample || st.fam,
        face: /mono/i.test(st.fam) ? "'Space Mono', monospace" : i === 0 ? "'Anybody', sans-serif" : "'DM Sans', sans-serif",
        weight: parseInt(st.weight) || 400, size: Math.min(30, Math.max(11, st.size)),
        role: /mono/i.test(st.fam) ? "Mono" : ROLES[Math.min(i, ROLES.length - 1)],
        meta: `${st.fam} · ${st.weight} · ${st.size}${st.lh ? "/" + st.lh : ""}`,
      }));

      // components (instance counts per type)
      const compDefs = [["Buttons", "button,[role=button]"], ["Inputs", "input,textarea,select"], ["Links", "a[href]"], ["Cards", "[class*=card]"], ["Nav", "nav"], ["Lists", "ul,ol"], ["Tables", "table"], ["Headings", "h1,h2,h3,h4"], ["Images", "img"], ["Icons", "svg"], ["Forms", "form"], ["Badges", "[class*=badge],[class*=chip],[class*=tag]"]];
      const componentCards = compDefs.map(([name, sel]) => { let c = 0; try { c = body.querySelectorAll(sel).length; } catch {} return { name, count: c }; }).filter((c) => c.count).sort((a, b) => b.count - a.count).slice(0, 8);

      const avgRad = radN ? radSum / radN : 0, isSharp = avgRad < 3, isRounded = avgRad > 12;
      const radius = avgRad < 1 ? "0px · Sharp" : Math.round(avgRad) + "px";
      const shadows = shadowN > 4 ? "Elevation present" : "Mostly flat";
      let contrast = null;
      if (baseBg && textTop) { const L1 = pgLum(hexRgb(baseBg.hex)), L2 = pgLum(hexRgb(textTop.hex)); contrast = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); }
      const isMono = mono > 3, hiC = contrast ? contrast >= 7 : false;
      const tags = [dark ? "Dark mode" : "Light mode", isSharp ? "Sharp corners" : isRounded ? "Rounded" : "Soft corners"];
      if (isMono) tags.push("Monospace");
      if (hiC) tags.push("High contrast");
      if (gridFlex > 6) tags.push("Grid-based");
      if (typeFamilies.length >= 3) tags.push("Type-rich");
      const summary = `${dark ? "Dark" : "Light"}, ${hiC ? "high-contrast" : "balanced"} and ${isSharp ? "sharp-edged" : isRounded ? "rounded" : "softly rounded"} — ${isMono ? "monospaced accents" : (typeFamilies[0] || "sans-serif") + " type"} on a ${gridFlex > 6 ? "tight grid" : "flowing"} layout.`;
      const siteName = location.hostname.replace(/^www\./, "").split(".")[0] || "Site";

      // full-page DNA markdown + a rebuild prompt
      const L = [];
      L.push(`<!-- imagine.md — full-page design DNA of ${location.hostname}. Reproduce, don't redesign. -->`);
      L.push(`# ${siteName} — page design system`); L.push(`Source: ${location.href}`); L.push("");
      L.push(`## Summary`); L.push(summary); L.push(`Traits: ${tags.join(", ")}`); L.push("");
      L.push(`## Colors (${colorUsage.size} distinct)`);
      colorGroups.forEach((g) => { L.push(`### ${g.label}`); g.items.forEach((it) => L.push(`- \`${it.hex}\` — ${it.role} (${it.count}×)`)); }); L.push("");
      L.push(`## Typography`); L.push(`Families: ${typeFamilies.join(", ") || "—"}`);
      typeRows.forEach((r) => L.push(`- **${r.role}** — ${r.meta}`)); L.push("");
      L.push(`## Components`); componentCards.forEach((c) => L.push(`- ${c.name}: ${c.count}`)); L.push("");
      L.push(`## Visual language`); L.push(`- Radius: ${radius}`); L.push(`- Shadows: ${shadows}`); L.push(`- Layout: ${gridFlex > 6 ? "grid/flex-heavy" : "flow"}`);
      lastPageMd = L.join("\n");
      lastPagePrompt = `Rebuild the landing page of ${siteName} (${location.href}) as one self-contained HTML file (inline CSS, no frameworks) from imagine.md and assets/page.png. Use ONLY the colors, typefaces and components in the spec; match the layout, spacing and ${isSharp ? "sharp" : "rounded"} corners exactly. Build, then do ONE pass against the screenshot fixing colors, sizes and spacing — then stop.`;

      notify({ type: "pageRead", read: {
        summary, tags, colors: colorUsage.size, typefaces: fontCount.size, components: componentCards.length,
        colorGroups, typeFamilies, typeRows, componentCards, radius, shadows, md: lastPageMd, prompt: lastPagePrompt,
      } });
    } catch {}
  }
  // Full-page bundle: imagine.md (the DNA) + a full-page screenshot, downloaded as a zip.
  function captureViewport() { return new Promise((res) => { try { chrome.runtime.sendMessage({ type: "captureVisibleTab" }, (r) => res(r && r.dataUrl ? r.dataUrl : null)); } catch { res(null); } }); }
  const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  // Scroll the page in viewport steps, capture each, and stitch into ONE tall, retina-crisp PNG.
  // The first slice keeps fixed/sticky chrome (header, cookie bars); later slices hide it so it
  // isn't duplicated down the page. Falls back to a single viewport shot if anything fails.
  async function captureFullPage() {
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const doc = document.documentElement, vw = doc.clientWidth, vh = window.innerHeight;
      const fullH = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
      const total = Math.min(fullH, vh * 8); // cap at 8 screens so the canvas/zip stay sane
      const origScroll = window.scrollY, origBehavior = doc.style.scrollBehavior;
      doc.style.scrollBehavior = "auto";
      const stuck = [];
      const shots = [];
      for (let y = 0; y < total; y += vh) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 360)); // settle layout + stay under the capture rate limit
        const url = await captureViewport();
        if (!url) break;
        shots.push({ y: window.scrollY, url });
        if (shots.length === 1) { // after the first slice, hide anything pinned so it doesn't repeat
          for (const el of doc.querySelectorAll("*")) { const p = getComputedStyle(el).position; if (p === "fixed" || p === "sticky") { stuck.push([el, el.style.visibility]); el.style.visibility = "hidden"; } }
        }
        if (window.scrollY + vh >= fullH) break;
      }
      for (const [el, v] of stuck) el.style.visibility = v;
      doc.style.scrollBehavior = origBehavior; window.scrollTo(0, origScroll);
      if (!shots.length) return null;
      if (shots.length === 1) return shots[0].url;
      const bottom = Math.min(shots[shots.length - 1].y + vh, total);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.min(Math.round(bottom * dpr), 16000);
      const ctx = canvas.getContext("2d");
      for (const s of shots) { const img = await loadImg(s.url); if (img) ctx.drawImage(img, 0, 0, img.width, img.height, 0, Math.round(s.y * dpr), canvas.width, Math.round(img.height * (canvas.width / img.width))); }
      return canvas.toDataURL("image/png");
    } catch { try { return await captureViewport(); } catch { return null; } }
  }
  // Build the WHOLE-PAGE imagine.md with the real deep extractor (serialize) — the same engine that
  // reaches ~95% on element captures — run on the page body with raised caps, plus a stitched
  // full-page screenshot. This is the buildable spec (layout/hierarchy/tokens/content/assets), not
  // the shallow stats summary that powers the on-screen audit.
  function pageSpec() {
    const root = document.querySelector("main") || document.body || document.documentElement;
    const sN = MAX_NODES, sD = MAX_DEPTH;
    MAX_NODES = 600; MAX_DEPTH = 16; // a full page needs far more headroom than a single section
    let md;
    try { md = serialize(root); }
    catch (err) { md = "Error generating page spec: " + (err && err.message); }
    finally { MAX_NODES = sN; MAX_DEPTH = sD; }
    return md;
  }
  async function downloadPageBundle() {
    notify({ type: "status", text: "Capturing full page…" });
    const shot = await captureFullPage();
    // feed the stitched full-page shot into serialize()'s visual-reference section (assets/screenshot.png)
    screenshotDataUri = shot || null; regionShots = []; bgShots = [];
    const md = pageSpec();
    const files = [{ name: "imagine.md", data: new TextEncoder().encode(md) }];
    if (shot) files.push({ name: "assets/screenshot.png", data: dataUriToBytes(shot) });
    const bundle = files.length > 1;
    const blob = bundle ? new Blob([makeZip(files)], { type: "application/zip" }) : new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = bundle ? "imagine-page-bundle.zip" : "imagine-page.md"; a.click();
    URL.revokeObjectURL(url);
    notify({ type: "status", text: shot ? "Full-page bundle downloaded ✓" : "Page .md downloaded ✓" });
  }

  const onClick = async (e) => {
    if (!picking) return;
    e.preventDefault(); e.stopPropagation();
    if (!target) return;
    const el = target;
    cancel(); // hide the overlay BEFORE the screenshot so it doesn't pollute the shot
    screenshotDataUri = null; regionShots = []; bgShots = [];
    notify({ type: "status", text: "Capturing…" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // let the hide repaint
    const shots = await captureScreens(el);
    screenshotDataUri = shots.full; regionShots = shots.regions; bgShots = shots.bg || [];
    try { lastMd = serialize(el); }
    catch (err) { lastMd = "Error generating spec: " + err.message; }
    let selection = null; try { selection = selectionSummary(el); } catch {}
    const prompts = { claude: promptFor("claude"), codex: promptFor("codex"), cursor: promptFor("cursor") };
    notify({ type: "picked", md: lastMd, prompt: PROMPT, prompts, selection, url: location.href });
  };
  const onKey = (e) => { if (e.key === "Escape") { cancel(); notify({ type: "status", text: "Pick cancelled." }); } };

  function start() {
    picking = true; box.hidden = true; bar.style.display = "";
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  }
  // Disarm the picker without tearing the content script down — the script stays resident so the panel
  // can re-arm it (Pick again) or trigger a download without a re-injection round-trip.
  function cancel() {
    picking = false; box.hidden = true; bar.style.display = "none";
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
  }

  // Build & download the bundle from the last capture. All DOM/asset access lives here in the page.
  async function downloadBundle() {
    if (!lastMd) { notify({ type: "status", text: "Pick an element first." }); return; }
    notify({ type: "status", text: "Bundling…" });
    const files = [{ name: "imagine.md", data: new TextEncoder().encode(lastMd) }];
    if (screenshotDataUri) files.push({ name: "assets/screenshot.png", data: dataUriToBytes(screenshotDataUri) });
    regionShots.forEach((r, i) => files.push({ name: `assets/region-${i + 1}.png`, data: dataUriToBytes(r.uri) }));
    bgShots.forEach((uri, i) => files.push({ name: `assets/background-${i + 1}.png`, data: dataUriToBytes(uri) }));
    // Bundle exactly the assets the spec (§8) references, with the same filenames — so the LLM can map
    // each "assets/…" reference to a real attached file. (WebGL canvases may snapshot blank: browser limit.)
    for (const entry of assetManifest) {
      const bytes = await fetchAssetBytes(entry);
      if (bytes) files.push({ name: entry.file, data: bytes });
    }
    const bundle = files.length > 1;
    const blob = bundle ? new Blob([makeZip(files)], { type: "application/zip" }) : new Blob([lastMd], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = bundle ? "imagine-md-bundle.zip" : "imagine.md"; a.click();
    URL.revokeObjectURL(url);
    notify({ type: "status", text: bundle ? `Downloaded ${files.length} files ✓` : "Downloaded imagine.md ✓" });
  }

  // Commands coming from the side panel (chrome.tabs.sendMessage → here).
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === "startPick") start();
    else if (msg.type === "download") downloadBundle();
    else if (msg.type === "cancelPick") cancel();
    else if (msg.type === "analyze") analyzePage();
    else if (msg.type === "downloadPage") downloadPageBundle();
  });

  window[NS] = { startPick: start, download: downloadBundle, analyze: analyzePage };
  analyzePage(); // on injection: read the page's design for the panel. Does NOT arm the picker — that
                 // waits for an explicit startPick (so opening the panel never leaves a stray picker).
})();
