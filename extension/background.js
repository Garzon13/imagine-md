// Service worker. On toolbar click we (1) open the native side panel — the results UI — and
// (2) inject the picker/extractor content script into the active tab. activeTab (granted by the
// click) authorizes both the injection and captureVisibleTab, so we need NO broad host_permissions
// (keeps the install warning minimal — see docs/business-and-security-plan.md §3).
chrome.action.onClicked.addListener((tab) => {
  if (!tab || !tab.id) return;
  // open() must be called in the user-gesture turn (the click) — do it first, before any await.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => console.warn("[Imagine] sidePanel.open:", err.message));
  // NOTE: content.js (the picker/extractor) is deliberately NOT injected on open anymore. It auto-arms
  // the on-page picker the moment it's injected (content.js: `start()`), so injecting on every toolbar
  // click left an orphaned picker highlighting the page — and it never disarmed when the panel closed,
  // because the redesigned panel doesn't drive the picker yet. Injection will be re-added on an explicit
  // "Pick" action once the capture flow (pick → imagine.md → copy/download) is wired into the new UI.
  // Tell the panel to re-read the active tab so its title tracks the current site. Harmless if the
  // panel isn't listening yet (first open) — the panel also reads the tab itself on load.
  chrome.runtime.sendMessage({ type: "refreshSite" }).catch(() => {});
});

// Content scripts can't call captureVisibleTab — they ask us to do it and we return the PNG.
// activeTab (granted on the toolbar click) authorizes capture for this tab.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "captureVisibleTab" && sender.tab) {
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" }, (dataUrl) => {
      sendResponse({ dataUrl: chrome.runtime.lastError ? null : dataUrl });
    });
    return true; // keep the message channel open for the async response
  }
});
