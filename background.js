/**
 * MV3 service worker for TeleICU Assistant.
 *
 * - Opens Chrome's side panel when requested by the floating overlay.
 * - Proxies authorized GET requests to the approved TeleICU API origin
 *   (`https://teleicuapi.ohc.network`) so cross-origin session cookies and
 *   Bearer tokens work cleanly under MV3 host_permissions without CORS errors.
 * - Never logs URLs, tokens, headers, or patient data.
 */

const ALLOWED_API_ORIGINS = new Set(["https://teleicuapi.ohc.network"]);

chrome.runtime.onInstalled.addListener(() => {
  // No background polling or scraping enabled.
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender?.id !== chrome.runtime.id) {
    return false;
  }

  if (message?.type === "OPEN_SIDE_PANEL") {
    (async () => {
      try {
        let windowId = sender.tab?.windowId;
        if (windowId == null) {
          const currentWindow = await chrome.windows.getLastFocused();
          windowId = currentWindow?.id;
        }
        if (windowId == null) {
          throw new Error("No active browser window found.");
        }

        await chrome.sidePanel.open({ windowId });
        sendResponse({ ok: true });
      } catch (_err) {
        sendResponse({ ok: false, error: "Could not open side panel." });
      }
    })();
    return true;
  }

  if (message?.type === "TELEICU_API_GET") {
    (async () => {
      try {
        const parsedUrl = new URL(String(message.url || ""));
        if (!ALLOWED_API_ORIGINS.has(parsedUrl.origin)) {
          sendResponse({
            ok: false,
            code: "INVALID_ORIGIN",
            error: "Blocked request to unapproved API origin.",
          });
          return;
        }

        const headers = { Accept: "application/json" };
        if (typeof message.token === "string" && message.token.trim()) {
          headers.Authorization = `Bearer ${message.token.trim()}`;
        }

        const response = await fetch(parsedUrl.toString(), {
          method: "GET",
          credentials: "include",
          headers,
        });

        const contentType = response.headers.get("content-type") || "";
        const isJson = contentType.includes("application/json");
        const body = isJson ? await response.json() : null;

        sendResponse({
          ok: response.ok,
          status: response.status,
          isJson,
          body,
        });
      } catch (_err) {
        sendResponse({
          ok: false,
          code: "NETWORK_ERROR",
          error: "Could not reach the TeleICU encounters API.",
        });
      }
    })();
    return true;
  }

  return false;
});
