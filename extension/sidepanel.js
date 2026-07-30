// Imagine side panel — faithful vanilla port of design/Imagine Extension.dc.html (a Claude Design
// React/DC file). Drives ONLY the design's own interactions: view navigation (menu / page-system /
// company / similar), the audit empty·loading·done state, collapsible sections, save toggles, the pin
// toggle, and selection clear/select. The extension's real capture flow (pick → imagine.md →
// copy/download) and the dynamic site title are NOT wired yet — next pass, together.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---- view navigation: menu / pagesystem / company / similar ----
function setView(view) {
  const inApp = view === "company" || view === "similar";
  $("#view-menu").hidden = view !== "menu";
  $("#view-pagesystem").hidden = view !== "pagesystem";
  $("#view-app").hidden = !inApp;
  if (inApp) {
    $("#view-company").hidden = view !== "company";
    $("#view-similar").hidden = view !== "similar";
  }
}
$$("[data-view]").forEach((el) => el.addEventListener("click", () => setView(el.dataset.view)));

// ---- collapsible sections (about / colors / typo / components / visual / captures / compat / news /
//      selection). The toggle element carries aria-expanded (CSS rotates its chevron); [data-panel]
//      holds the body. ----
$$("[data-toggle]").forEach((el) => {
  el.addEventListener("click", () => {
    const key = el.dataset.toggle;
    const open = el.getAttribute("aria-expanded") !== "true";
    el.setAttribute("aria-expanded", String(open));
    const panel = $(`[data-panel="${key}"]`);
    if (panel) panel.hidden = !open;
  });
});

// ---- save toggle (+ ⇄ ✓) ----
// "Send to" agents (claude/codex/cursor) are a single-select TARGET — picking one tailors the prompt
// format and clears the others. Other save buttons (Popular Designs) stay multi-select.
const AGENTS = ["claude", "codex", "cursor"];
const AGENT_NAME = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };
let targetAgent = null;
function setSaved(btn, on) {
  btn.classList.toggle("saved", on);
  $(".ic-plus", btn).hidden = on;
  $(".ic-check", btn).hidden = !on;
}
// "Send to": clicking an agent card selects it as the target and VISIBLY relabels the Copy Prompt button
// + the helper line, so it's obvious the choice changes the output. Company save buttons stay plain toggles.
function selectAgent(key) {
  targetAgent = targetAgent === key ? null : key; // click the active one again to clear
  $$("[data-save]").forEach((b) => { if (AGENTS.includes(b.dataset.save)) setSaved(b, b.dataset.save === targetAgent); });
  const copyBtn = $('[data-action="copyPrompt"]');
  if (copyBtn) copyBtn.textContent = targetAgent ? "Copy for " + AGENT_NAME[targetAgent] : "Copy Prompt";
  const info = $("[data-sendinfo]");
  if (info) info.textContent = targetAgent
    ? "Target: " + AGENT_NAME[targetAgent] + " — Copy Prompt now gives the " + AGENT_NAME[targetAgent] + " format."
    : "Pick your target — imagine.md is formatted for the agent you select.";
}
$$("[data-save]").forEach((btn) => {
  const key = btn.dataset.save;
  const card = AGENTS.includes(key) ? btn.closest(".toolcard") : null; // agent cards live in .toolcard
  if (card) { card.style.cursor = "pointer"; card.addEventListener("click", () => selectAgent(key)); }
  else { btn.addEventListener("click", () => setSaved(btn, !btn.classList.contains("saved"))); }
});

// ---- Page System Language audit: empty → loading → done ----
let auditTimer = null;
function setAudit(state) {
  $("#audit-empty").hidden = state !== "empty";
  $("#audit-loading").hidden = state !== "loading";
  $("#audit-done").hidden = state !== "done";
}

// ---- selection card show/hide ----
function setSelection(has) {
  $("#selection-card").hidden = !has;
  $("#no-selection").hidden = has;
  if (has) {
    const chev = $('.chev[data-toggle="selection"]');
    if (chev) chev.setAttribute("aria-expanded", "true");
    $('[data-panel="selection"]').hidden = false;
  }
}

// ---- capture: arm the on-page picker (content.js), then receive the picked element ----
async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ? tab.id : null;
}
async function startSelect() {
  const id = await activeTabId();
  if (id == null) return;
  try {
    await chrome.tabs.sendMessage(id, { type: "startPick" }); // content.js already there → re-arm
  } catch {
    // not injected yet → inject (it analyzes the page on load), then arm the picker
    try {
      await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content.js"] });
      await chrome.tabs.sendMessage(id, { type: "startPick" });
    } catch { /* chrome:// / Web Store / PDF reject injection — nothing to pick there */ }
  }
}
async function cancelPick() {
  const id = await activeTabId();
  if (id != null) { try { await chrome.tabs.sendMessage(id, { type: "cancelPick" }); } catch {} }
}
// Ask content.js to read the current page's design (injects it if needed; it analyzes on load).
async function analyzeSite() {
  const id = await activeTabId();
  if (id == null) return;
  try { await chrome.tabs.sendMessage(id, { type: "analyze" }); }
  catch {
    try { await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content.js"] }); }
    catch { /* restricted page — keep the placeholder design read */ }
  }
}
// Fill the home "Design read" line + trait tags + the 3 stats (content.js → {type:"pageRead", read}).
function fillRead(d) {
  if (!d) return;
  const sum = $('[data-read="summary"]'); if (sum && d.summary) sum.textContent = d.summary;
  const stat = (k, v) => { const el = $(`[data-read="${k}"]`); if (el && v != null) el.textContent = String(v); };
  stat("colors", d.colors); stat("typefaces", d.typefaces); stat("components", d.components);
  const tagsC = $('[data-read="tags"]');
  if (tagsC && d.tags) {
    tagsC.textContent = "";
    d.tags.forEach((t) => {
      const sp = document.createElement("span");
      sp.style.cssText = "background:rgba(var(--fg-rgb),0.1); border:1px solid rgba(var(--fg-rgb),0.3); color:rgba(var(--fg-rgb),0.8); font-family:'Space Mono', monospace; font-size:11px; padding:6px 10px;";
      sp.textContent = t; // trait labels come from content.js, not raw page text
      tagsC.appendChild(sp);
    });
  }
  // ---- Page System Language audit (real page data) ----
  const pg = (k, v) => { const el = $(`[data-pg="${k}"]`); if (el && v != null) el.textContent = String(v); };
  pg("colors", d.colors); pg("typefaces", d.typefaces); pg("components", d.components);
  if (d.radius) pg("radius", d.radius);
  renderPgColors(d.colorGroups);
  renderPgType(d.typeFamilies, d.typeRows);
  renderPgComponents(d.componentCards);
  pagePrompt = d.prompt || "";
}
function renderPgColors(groups) {
  const cont = $("[data-pg-colors]"); if (!cont) return;
  cont.textContent = "";
  (groups || []).forEach((g) => {
    cont.appendChild(elx("div", "font-family:'Space Mono', monospace; font-size:10px; letter-spacing:0.4px; text-transform:uppercase; color:rgba(var(--fg-rgb),0.5); margin:6px 0 9px;", g.label));
    const grid = elx("div", "display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px;");
    (g.items || []).forEach((it) => grid.appendChild(colorSwatch(it)));
    cont.appendChild(grid);
  });
}
function renderPgType(families, rows) {
  const cont = $("[data-pg-type]"); if (!cont) return;
  cont.textContent = "";
  const fams = elx("div", "display:flex; flex-wrap:wrap; gap:8px; margin-bottom:6px;");
  (families || []).forEach((f) => fams.appendChild(elx("span", "background:rgba(var(--fg-rgb),0.1); border:1px solid rgba(var(--fg-rgb),0.3); color:rgba(var(--fg-rgb),0.8); font-family:'Space Mono', monospace; font-size:11px; padding:6px 10px;", f)));
  cont.appendChild(fams);
  (rows || []).forEach((r) => {
    const row = elx("div", "padding:13px 0; border-top:1px dashed rgba(var(--fg-rgb),0.15);");
    const top = elx("div", "display:flex; align-items:baseline; justify-content:space-between; gap:10px;");
    top.appendChild(elx("div", "flex:1; min-width:0; font-family:" + r.face + "; font-weight:" + r.weight + "; font-size:" + r.size + "px; color:rgb(var(--fg-rgb)); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;", r.sample));
    top.appendChild(elx("span", "flex:0 0 auto; font-family:'Space Mono', monospace; font-size:9px; letter-spacing:0.3px; text-transform:uppercase; color:rgb(var(--accent-rgb)); border:1px solid rgba(var(--accent-rgb),0.4); padding:2px 6px;", r.role));
    row.appendChild(top);
    row.appendChild(elx("div", "font-family:'Space Mono', monospace; font-size:10px; color:rgba(var(--fg-rgb),0.5); margin-top:5px;", r.meta));
    cont.appendChild(row);
  });
}
function renderPgComponents(cards) {
  const cont = $("[data-pg-comp]"); if (!cont) return;
  cont.textContent = "";
  const LINE = '<svg style="position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none;" preserveAspectRatio="none" viewBox="0 0 100 100"><rect class="cardline" x="0" y="0" width="100" height="100" fill="none" stroke="currentColor" stroke-opacity="0.4" stroke-width="1" vector-effect="non-scaling-stroke" pathLength="100" stroke-dasharray="1.6 1.6"></rect></svg>';
  (cards || []).forEach((c) => {
    const card = elx("div", "position:relative; background:var(--surface); padding:11px; display:flex; flex-direction:column; gap:9px;");
    card.className = "toolcard";
    const tmp = document.createElement("div"); tmp.innerHTML = LINE; if (tmp.firstChild) card.appendChild(tmp.firstChild); // static svg, no page data
    const prev = elx("div", "height:46px; border:1px solid rgba(var(--fg-rgb),0.2); display:flex; align-items:center; justify-content:center; background:rgba(var(--fg-rgb),0.04);");
    prev.appendChild(elx("span", "font-family:'Space Mono', monospace; font-size:8px; letter-spacing:0.4px; text-transform:uppercase; color:rgba(var(--fg-rgb),0.55); border:1px solid rgba(var(--fg-rgb),0.3); padding:3px 8px;", c.name));
    const row = elx("div", "display:flex; align-items:center; justify-content:space-between;");
    row.appendChild(elx("span", "font-family:'Anybody', sans-serif; font-weight:600; font-size:14px; color:rgb(var(--fg-rgb));", c.name));
    row.appendChild(elx("span", "font-family:'Space Mono', monospace; font-size:12px; font-weight:700; color:rgb(var(--accent2-rgb));", String(c.count)));
    card.append(prev, row);
    cont.appendChild(card);
  });
}
async function sendDownloadPage() {
  const id = await activeTabId(); if (id == null) return;
  try { await chrome.tabs.sendMessage(id, { type: "downloadPage" }); }
  catch { try { await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content.js"] }); await chrome.tabs.sendMessage(id, { type: "downloadPage" }); } catch {} }
}
// One color swatch (same style as the Page System Language palette swatches).
function colorSwatch(c) {
  const cell = document.createElement("div");
  cell.style.cssText = "border:1px dashed rgba(var(--fg-rgb),0.3); background:rgba(var(--fg-rgb),0.04);";
  const block = document.createElement("div");
  block.style.cssText = "height:34px; border-bottom:1px solid rgba(var(--fg-rgb),0.2);";
  block.style.background = c.hex; // a parsed CSS color from getComputedStyle — set as a property, never HTML
  const pad = document.createElement("div");
  pad.style.cssText = "padding:6px 7px;";
  const hex = document.createElement("div");
  hex.style.cssText = "font-family:'Space Mono', monospace; font-size:10px; font-weight:700; color:rgb(var(--fg-rgb)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;";
  hex.textContent = c.hex;
  const meta = document.createElement("div");
  meta.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:5px; margin-top:2px;";
  const role = document.createElement("span");
  role.style.cssText = "font-family:'Space Mono', monospace; font-size:9px; color:rgba(var(--fg-rgb),0.6); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;";
  role.textContent = c.role || "";
  const count = document.createElement("span");
  count.style.cssText = "flex:0 0 auto; font-family:'Space Mono', monospace; font-size:9px; color:rgb(var(--accent2-rgb));";
  count.textContent = c.count ? c.count + "×" : "";
  meta.append(role, count);
  pad.append(hex, meta);
  cell.append(block, pad);
  return cell;
}
// Fill the Selection card from the real picked element (content.js → {type:"picked", selection}).
function fillSelection(s) {
  if (!s) return;
  const set = (k, v) => { const el = $(`[data-sel="${k}"]`); if (el && v != null) el.textContent = v; };
  set("name", s.name); set("selector", s.selector); set("type", s.type);
  set("typeMeta", s.typeMeta); set("box", s.box); set("radius", s.radius);
  set("borderShadow", s.borderShadow); set("summary", s.summary);
  const colorsCont = $('[data-sel="colors"]'); // dynamic count — one swatch per distinct color
  if (colorsCont) {
    colorsCont.textContent = "";
    (s.colors || []).forEach((c) => colorsCont.appendChild(colorSwatch(c)));
  }
  const wrap = $('[data-sel="states-wrap"]');
  const cont = $('[data-sel="states"]');
  if (cont) {
    cont.textContent = "";
    (s.states || []).forEach((st) => {
      const sp = document.createElement("span");
      sp.style.cssText = "background:rgba(var(--fg-rgb),0.1); border:1px solid rgba(var(--fg-rgb),0.3); color:rgba(var(--fg-rgb),0.8); font-family:'Space Mono', monospace; font-size:10px; padding:4px 8px;";
      sp.textContent = st; // state names come from content.js, not page content
      cont.appendChild(sp);
    });
  }
  if (wrap) wrap.hidden = !(s.states && s.states.length);
}

// ---- export: Generate .md (downloads the bundle) + Copy Prompt, acting on the most recent capture ----
let lastPrompt = "", lastPrompts = null, hasCapture = false, pending = null, pendingBtn = null;
let pagePrompt = ""; // whole-page rebuild prompt (Page System Language → "Prompt" button)
async function sendDownload() {
  const id = await activeTabId();
  if (id != null) { try { await chrome.tabs.sendMessage(id, { type: "download" }); } catch {} } // content.js builds + downloads
}
async function copyPromptText() {
  const p = (lastPrompts && targetAgent && lastPrompts[targetAgent]) || lastPrompt; // tailored to the "Send to" target
  if (p) { try { await navigator.clipboard.writeText(p); } catch {} }
}
function flash(btn, text) {
  if (!btn) return;
  const orig = btn.innerHTML; // preserve icon markup (text set via textContent stays injection-safe)
  btn.textContent = text;
  setTimeout(() => { btn.innerHTML = orig; }, 1500);
}

// ---- Recent captures (persisted in chrome.storage.local) ----
const elx = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
const iconx = (svg) => { const s = document.createElement("span"); s.style.cssText = "display:inline-flex; flex:0 0 auto;"; s.innerHTML = svg; return s; }; // svg = static string, never page data
function prettyUrl(u) { // host + path, trimmed — so you see the exact page it came from
  try { const x = new URL(u); const s = x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, ""); return s.length > 30 ? s.slice(0, 29) + "…" : s; } catch { return ""; }
}
function timeAgo(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return m + "m ago";
  const h = Math.round(m / 60); if (h < 24) return h + "h ago";
  return Math.round(h / 24) + "d ago";
}
function captureCard(cap) {
  const FILE = '<svg viewBox="0 0 256 256" width="14" height="14" fill="currentColor" fill-opacity="0.4"><path d="M213.66,82.34l-56-56A8,8,0,0,0,152,24H56A16,16,0,0,0,40,40V216a16,16,0,0,0,16,16H200a16,16,0,0,0,16-16V88A8,8,0,0,0,213.66,82.34ZM160,51.31,188.69,80H160ZM200,216H56V40h88V88a8,8,0,0,0,8,8h48V216Z"></path></svg>';
  const GREP = '<svg width="13" height="14" viewBox="0 0 367 420" fill="currentColor" style="color:rgb(var(--pos-rgb))" xmlns="http://www.w3.org/2000/svg"><path d="M240.269 49.8154L166.804 115.963L115.966 159.44L181.335 220.585L249.784 162.048L196.78 112.47L253.068 61.7881L362.605 164.246L178.739 321.489L3.14502 157.242L187.011 0L240.269 49.8154Z"></path></svg>';
  const ARROW = '<svg viewBox="0 0 256 256" width="12" height="12" fill="currentColor"><path d="M221.66,133.66l-72,72a8,8,0,0,1-11.32-11.32L196.69,136H40a8,8,0,0,1,0-16H196.69L138.34,61.66a8,8,0,0,1,11.32-11.32l72,72A8,8,0,0,1,221.66,133.66Z"></path></svg>';
  const card = elx("div", "display:flex; flex-direction:column; background:var(--surface); border:1px dashed rgba(var(--fg-rgb),0.3);");
  const head = elx("div", "display:flex; align-items:center; gap:8px; padding:10px 14px; border-bottom:1px dashed rgba(var(--fg-rgb),0.3); color:rgba(var(--fg-rgb),0.6);");
  head.appendChild(iconx(FILE));
  head.appendChild(elx("span", "min-width:0; font-family:'Space Mono', monospace; font-weight:700; font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:rgba(var(--fg-rgb),0.6);", cap.selector || ""));
  card.appendChild(head);
  if (cap.colors && cap.colors.length) {
    const row = elx("div", "display:flex; border-bottom:1px dashed rgba(var(--fg-rgb),0.3);");
    cap.colors.forEach((hex) => { const bar = elx("div", "flex:1; height:18px;"); bar.style.background = hex; row.appendChild(bar); });
    card.appendChild(row);
  }
  const body = elx("div", "padding:12px 14px;");
  const meta = elx("div", "display:flex; align-items:center; gap:8px;");
  meta.appendChild(iconx(GREP));
  meta.appendChild(elx("span", "font-family:'DM Sans', sans-serif; font-size:13px; color:rgba(var(--fg-rgb),0.7);", "captured · " + timeAgo(cap.time)));
  if (cap.host) { // source website link — opens the site in a new tab
    const ext = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"></path><path d="M10 14L21 3"></path><path d="M18 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path></svg>';
    const host = elx("span", "margin-left:auto; flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; font-family:'Space Mono', monospace; font-size:11px; color:rgb(var(--accent-rgb)); cursor:pointer;", prettyUrl(cap.url) || cap.host);
    host.title = cap.url || cap.host;
    host.appendChild(iconx(ext));
    if (cap.url) host.addEventListener("click", (e) => { e.stopPropagation(); chrome.tabs.create({ url: cap.url }); });
    meta.appendChild(host);
  }
  body.appendChild(meta);
  const r2 = elx("div", "display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px;");
  r2.appendChild(elx("p", "margin:0; min-width:0; font-family:'Anybody', sans-serif; font-weight:600; font-size:14px; line-height:18px; letter-spacing:-0.14px; color:rgb(var(--fg-rgb)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;", cap.name || "Capture"));
  r2.appendChild(elx("span", "flex:0 0 auto; font-family:'Space Mono', monospace; font-size:10px; letter-spacing:0.5px; text-transform:uppercase; color:rgb(var(--pos-rgb)); border:1px solid rgba(var(--pos-rgb),0.45); padding:3px 7px;", (cap.tokens || 0) + " tokens"));
  body.appendChild(r2);
  card.appendChild(body);
  const foot = elx("div", "display:flex; align-items:center; justify-content:center; gap:6px; padding:11px; background:rgba(var(--fg-rgb),0.15); border-top:1px dashed rgba(var(--fg-rgb),0.3); font-family:'Space Mono', monospace; font-size:11px; letter-spacing:0.55px; text-transform:uppercase; color:rgba(var(--fg-rgb),0.8); cursor:pointer;", "Open spec ");
  foot.appendChild(iconx(ARROW));
  foot.addEventListener("click", () => openSpec(cap));
  card.appendChild(foot);
  return card;
}
function renderInto(cont, empty, list) {
  if (!cont) return;
  cont.textContent = "";
  if (empty) empty.hidden = !!(list && list.length);
  (list || []).forEach((cap) => cont.appendChild(captureCard(cap)));
}
function renderCaptures(list) {
  list = list || [];
  // home preview: first 2 + a "See all" link when there are more
  renderInto($("#captures-list"), $("#captures-empty"), list.slice(0, 2));
  const more = $("#captures-more");
  if (more) { more.hidden = list.length <= 2; more.textContent = "See all " + list.length + " captures →"; }
  // full "Recent Captures" page: everything + a count badge
  renderInto($("#captures-full"), $("#captures-full-empty"), list);
  const count = $("[data-caps-count]");
  if (count) count.textContent = list.length + " saved";
}
function loadCaptures() {
  chrome.storage.local.get("captures", (r) => renderCaptures((r && r.captures) || []));
}
function saveCapture(cap) {
  chrome.storage.local.get("captures", (r) => {
    const list = [cap, ...((r && r.captures) || [])].slice(0, 10);
    chrome.storage.local.set({ captures: list }, () => renderCaptures(list));
  });
}
async function openSpec(cap) {
  if (!cap || !cap.md) return;
  await chrome.storage.local.set({ imagine_view: { name: cap.name || "Capture", selector: cap.selector || "", md: cap.md } });
  chrome.tabs.create({ url: chrome.runtime.getURL("viewer.html") }); // a bundled viewer page renders the spec
}

// ---- click actions ----
const actions = {
  runAudit: () => {
    setAudit("loading");
    analyzeSite(); // actually re-read the live page (fillRead repaints the audit on pageRead)
    clearTimeout(auditTimer);
    auditTimer = setTimeout(() => setAudit("done"), 1500);
  },
  clearSelection: () => { setSelection(false); cancelPick(); },
  selectElement: startSelect,
  // Header refresh = soft "start from 0": back to home, drop in-memory selection/capture/target state,
  // and re-read the current page. Recent Captures live in chrome.storage and are NOT deleted.
  refreshAll: () => {
    setView("company");
    setSelection(false);
    cancelPick();
    if (targetAgent) selectAgent(targetAgent); // toggle the Send-to target off + restore the Copy button
    lastPrompt = ""; lastPrompts = null; hasCapture = false; pending = null; pendingBtn = null; pagePrompt = "";
    setAudit("done");
    refreshSite(); analyzeSite(); loadCaptures(); // re-read site identity, design audit, and capture list
    const ic = $(".refresh-ic"); if (ic && ic.animate) ic.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 600, easing: "ease" });
  },
  // Page System Language hero: download the whole-page imagine.md + screenshot bundle / copy its prompt.
  pageDownload: (btn) => { sendDownloadPage(); flash(btn, "Building bundle…"); },
  pagePrompt: (btn) => {
    if (pagePrompt) { navigator.clipboard.writeText(pagePrompt).catch(() => {}); flash(btn, "Copied ✓"); }
    else { analyzeSite(); flash(btn, "Reading page…"); }
  },
  // Generate .md / Copy Prompt act on the latest capture; if none yet, arm the picker and queue the
  // action so it fires automatically once the user picks an element.
  genMd: (btn) => {
    if (hasCapture) { sendDownload(); flash(btn, "Downloaded ✓"); }
    else { pending = "download"; pendingBtn = btn; startSelect(); flash(btn, "Pick an element…"); }
  },
  copyPrompt: (btn) => {
    if (hasCapture) { copyPromptText(); flash(btn, "Copied ✓"); }
    else { pending = "copy"; pendingBtn = btn; startSelect(); flash(btn, "Pick an element…"); }
  },
  // Menu → Share: native share sheet if available, else copy a share blurb to the clipboard.
  shareImagine: () => {
    const text = "Imagine — capture any website's design as a structured imagine.md spec that any AI can rebuild from. Chrome extension.";
    const label = $("[data-share-label]");
    const done = (m) => { if (label) { const o = label.textContent; label.textContent = m; setTimeout(() => (label.textContent = o), 1500); } };
    if (navigator.share) navigator.share({ title: "Imagine", text }).then(() => done("Shared ✓")).catch(() => {});
    else navigator.clipboard.writeText(text).then(() => done("Copied to clipboard ✓")).catch(() => done("Copy failed"));
  },
  // Menu → Report: opens the user's email client prefilled (no GitHub / no backend needed).
  reportIssue: async () => {
    const v = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "";
    let page = "";
    try { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); page = (t && t.url) || ""; } catch {}
    const subject = encodeURIComponent(`Imagine feedback (v${v})`);
    const body = encodeURIComponent(`Describe the issue or feedback here:\n\n\n— — —\nImagine v${v}\nPage: ${page}`);
    try { chrome.tabs.create({ url: `mailto:imagine.help.app@gmail.com?subject=${subject}&body=${body}` }); } catch {}
  },
};
$$("[data-action]").forEach((el) =>
  el.addEventListener("click", () => {
    const fn = actions[el.dataset.action];
    if (fn) fn(el);
  })
);

setView("company"); // default landing view (matches the design's initial state)

// ---- site name/host = the website loaded in the active tab ----
// Every [data-site-name] shows a brand derived from the hostname; every [data-site-host] shows the host.
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
function brandFromUrl(url) {
  try {
    const parts = new URL(url).hostname.replace(/^www\./, "").split(".");
    if (parts.length < 2) return cap(parts[0]);
    const sld = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
    let i = parts.length - 2;
    if (parts.length >= 3 && sld.has(parts[i])) i = parts.length - 3; // amazon.co.uk → amazon
    return cap(parts[i]);
  } catch {
    return null;
  }
}
const hostFromUrl = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; } };

async function refreshSite() {
  try {
    // activeTab (granted on toolbar click) + the "tabs" permission let us read the active tab's URL.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) return; // keep the design fallbacks on chrome:// / restricted pages
    const name = brandFromUrl(tab.url) || tab.title;
    const host = hostFromUrl(tab.url);
    if (name) $$("[data-site-name]").forEach((el) => (el.textContent = name));
    if (host) $$("[data-site-host]").forEach((el) => (el.textContent = host));
    setBadge(tab.favIconUrl);
  } catch {
    /* keep fallbacks */
  }
}
// Swap the inner green logo for the active site's REAL favicon (the one Chrome already loaded — no
// external request). The green box keeps its color + shape; on missing/blank favicons or restricted
// pages we restore the default Imagine glyph.
function setBadge(favUrl) {
  const ok = typeof favUrl === "string" && /^(https?:|data:)/.test(favUrl);
  $$("[data-site-badge]").forEach((box) => {
    if (!box.dataset.orig) box.dataset.orig = box.innerHTML; // stash the green-logo fallback (static svg)
    if (!ok) { box.innerHTML = box.dataset.orig; return; }
    const probe = new Image();
    probe.onload = () => {
      const img = document.createElement("img");
      img.src = favUrl; img.alt = "";
      img.style.cssText = "width:20px; height:20px; object-fit:contain; display:block;";
      box.textContent = ""; box.appendChild(img);
    };
    probe.onerror = () => { box.innerHTML = box.dataset.orig; };
    probe.src = favUrl;
  });
}
refreshSite(); // on open
analyzeSite(); // on open: read the page's design into "Design read" + the 3 stats
loadCaptures(); // on open: render saved captures from storage
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || !msg.type) return;
  if (msg.type === "refreshSite") refreshSite();
  else if (msg.type === "status") { const b = $('[data-action="pageDownload"]'); if (b && msg.text) flash(b, msg.text); } // full-page capture progress
  else if (msg.type === "pageRead") fillRead(msg.read); // whole-page design analysis
  else if (msg.type === "picked") {
    lastPrompt = msg.prompt || ""; lastPrompts = msg.prompts || null; hasCapture = true;
    fillSelection(msg.selection); setSelection(true);
    const sel = msg.selection || {};
    saveCapture({ // add to Recent captures (persisted)
      id: String(Date.now()),
      time: Date.now(),
      name: sel.name || "Capture",
      selector: sel.selector || "",
      type: sel.type || "",
      tokens: (sel.colors ? sel.colors.length : 0) + (sel.states ? sel.states.length : 0) + 4,
      colors: (sel.colors || []).slice(0, 6).map((c) => c.hex),
      url: msg.url || "",
      host: hostFromUrl(msg.url || "") || "",
      md: msg.md || "",
    });
    if (pending === "download") { sendDownload(); flash(pendingBtn, "Downloaded ✓"); }
    else if (pending === "copy") { copyPromptText(); flash(pendingBtn, "Copied ✓"); }
    pending = null; pendingBtn = null;
  }
});
chrome.tabs.onActivated.addListener(() => refreshSite());                 // switched tabs
chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (tab.active && (info.url || info.favIconUrl)) refreshSite(); }); // navigated / favicon loaded
