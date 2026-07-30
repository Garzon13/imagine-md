# Imagine — Chrome Web Store listing copy

Paste each field into the matching box in the Developer Dashboard.

---

## Item name
Imagine — design to imagine.md

## Summary (132 characters max)
Pick any element on a page and get a structured imagine.md spec any AI can use to rebuild the design with high fidelity.

## Category
Developer Tools

## Language
English (United States)

---

## Detailed description

Imagine turns any website's design into a clean, structured spec your AI coding tool can actually rebuild from — not a vague screenshot, a precise blueprint.

Browse to any page, open the side panel, and select a section you like. Imagine reads the live design directly from the page — layout, spacing, colors, typography, components, borders, and states — and generates an **imagine.md**: a model-agnostic Markdown spec you can paste into Claude, ChatGPT, Gemini, Cursor, Codex, or any AI coding assistant to reproduce the design with high fidelity.

WHY IT WORKS
Feeding an AI a precise structured spec reproduces a design far more faithfully — and far more cheaply — than handing it a screenshot and hoping it infers the details. Imagine captures the things models usually get wrong: exact spacing, sharp vs. rounded corners, real color tokens, the full type scale, and component structure.

WHAT YOU GET
• imagine.md — a structured, model-agnostic design spec (tokens, box model, component hierarchy, states)
• Full-page DNA — generate a spec for an entire landing page, plus a full-page screenshot
• Page System Language — an at-a-glance audit of any site's colors, typefaces, components, and visual language
• A bundled screenshot as a visual reference, so the AI has both the spec and the picture
• One-click copy of a ready-to-paste prompt, tailored to Claude Code, Codex, or Cursor
• Recent Captures — your saved specs, with the exact page each came from

PRIVATE BY DESIGN
Everything runs locally in your browser. Imagine does not collect, transmit, or sell your data. It reads a page only when you ask it to.

Free to use.

---

## Single purpose (required)
Imagine extracts the design of a web page or a selected element and generates a structured "imagine.md" specification (and a screenshot) that a user can give to an AI tool to reproduce that design.

---

## Permission justifications (one per permission)

**activeTab**
Used to read the design of the page the user is actively looking at when they click the extension or pick an element. Access is limited to that tab and only after the user acts.

**tabs**
Used to read the active tab's URL, title, and favicon so the side panel can show which site is loaded and label captures with the exact page they came from. No browsing history is stored or transmitted.

**scripting**
Used to inject the content script that reads the page's computed styles (getComputedStyle) and lets the user hover-and-select an element to capture. Injection happens only on the active tab when the user starts a capture.

**sidePanel**
The extension's entire interface is a side panel: it shows the selection, the generated spec, the page audit, and the saved captures.

**storage**
Used to save the user's recent captures locally (chrome.storage.local) so they persist between sessions. Stored only on the user's machine; never sent anywhere.

**Host access / "Read your browsing history" warning**
The extension needs to read page content (computed CSS, DOM structure) to extract the design, and the active tab's URL to label the capture. It reads pages only on user action and does not track or transmit browsing activity.

---

## Data usage disclosures (check on the Privacy tab)
- Does NOT collect or use personally identifiable information
- Does NOT collect health, financial, authentication, personal communications, location, or web history data for any server
- Does NOT sell or transfer user data to third parties
- Does NOT use or transfer data for purposes unrelated to the item's single purpose
- Does NOT use or transfer data to determine creditworthiness or for lending

All processing is local to the user's browser. Certify the three required compliance checkboxes.

## Privacy policy URL
Host the text in store/privacy-policy.md somewhere public (GitHub Pages or a "anyone with the link" Google Doc) and paste that URL here.
