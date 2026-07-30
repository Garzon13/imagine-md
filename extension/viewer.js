// Spec viewer — renders the imagine.md a "Open spec" was clicked on. The panel stashes it in
// chrome.storage.local under "imagine_view"; this page reads it. All spec text goes through
// textContent (never innerHTML), so page-derived content can't inject markup.
const $ = (id) => document.getElementById(id);

chrome.storage.local.get("imagine_view", (r) => {
  const v = (r && r.imagine_view) || {};
  const md = v.md || "(no spec found)";
  $("name").textContent = v.name || "Spec";
  $("sel").textContent = v.selector || "";
  $("md").textContent = md;
  document.title = "imagine — " + (v.name || "spec");

  $("copy").onclick = async () => {
    try { await navigator.clipboard.writeText(md); const b = $("copy"); b.textContent = "Copied ✓"; setTimeout(() => (b.textContent = "Copy"), 1400); } catch {}
  };
  $("dl").onclick = () => {
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "imagine.md";
    a.click();
    URL.revokeObjectURL(url);
  };
});
