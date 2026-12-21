const openPanelBtn = document.getElementById("open-panel");
const openPreviewBtn = document.getElementById("open-preview");
const errorEl = document.getElementById("popup-error");

function showError(message) {
  if (!errorEl) {
    return;
  }
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function clearError() {
  if (!errorEl) {
    return;
  }
  errorEl.textContent = "";
  errorEl.hidden = true;
}

openPanelBtn?.addEventListener("click", async () => {
  clearError();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId == null) {
      throw new Error("No active browser window found.");
    }
    await chrome.sidePanel.open({ windowId: tab.windowId });
    window.close();
  } catch (_err) {
    showError("Unable to open the side panel in this window.");
  }
});

openPreviewBtn?.addEventListener("click", async () => {
  clearError();
  try {
    const url = chrome.runtime.getURL("demo-encounter.html#/overview");
    await chrome.tabs.create({ url });
    window.close();
  } catch (_err) {
    showError("Unable to open the encounter preview page.");
  }
});
