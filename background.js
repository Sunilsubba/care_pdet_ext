/**
 * MV3 service worker for ICU ADT Data.
 *
 * - Proxies authorized read-only GET requests strictly to `/api/v1/encounter/`
 *   for active Care / TeleICU encounter tabs on any deployment origin, so
 *   cross-origin API subdomains work cleanly without CORS errors.
 * - Never logs URLs, tokens, headers, or patient data.
 */

const ALLOWED_API_PATHS = new Set(["/api/v1/encounter/"]);
const ALLOWED_API_PATH_PATTERNS = [
  /^\/api\/v1\/patient\/[^/]+\/diagnosis\/?$/i,
];
const ENCOUNTER_PATH_PATTERNS = [
  /^\/facility\/[^/]+\/encounters(?:\/|$)/i,
  /^\/facility\/[^/]+\/patient\/[^/]+\/encounter(?:\/|$)/i,
  /^\/facility\/[^/]+\/encounter\/[^/]+(?:\/|$)/i,
];
const EXCLUDED_PATH_PATTERNS = [
  /^\/facility\/[^/]+\/encounters\/locations(?:\/|$)/i,
  /^\/facility\/[^/]+\/encounter\/[^/]+\/prescriptions\/print(?:\/|$)/i,
];
const REQUEST_TIMEOUT_MS = 30000;

function parseHttpUrl(raw) {
  if (typeof raw !== "string" || !raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed;
  } catch (_err) {
    return null;
  }
}

function isEncounterTabSender(sender) {
  if (sender?.id !== chrome.runtime.id) {
    return null;
  }
  const senderUrl = parseHttpUrl(sender.tab?.url || sender.url);
  if (!senderUrl) {
    return null;
  }
  const pathname = senderUrl.pathname;
  if (EXCLUDED_PATH_PATTERNS.some((pattern) => pattern.test(pathname))) {
    return null;
  }
  if (!ENCOUNTER_PATH_PATTERNS.some((pattern) => pattern.test(pathname))) {
    return null;
  }
  return senderUrl;
}

chrome.runtime.onInstalled.addListener(() => {
  // No background polling or scraping enabled.
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "TELEICU_API_GET") {
    return false;
  }

  const senderUrl = isEncounterTabSender(sender);
  if (!senderUrl) {
    return false;
  }

  (async () => {
    try {
      const parsedUrl = parseHttpUrl(String(message.url || ""));
      if (!parsedUrl) {
        sendResponse({
          ok: false,
          code: "INVALID_ORIGIN",
          error: "Blocked request to invalid API URL.",
        });
        return;
      }

      if (senderUrl.protocol === "https:" && parsedUrl.protocol !== "https:") {
        sendResponse({
          ok: false,
          code: "INVALID_ORIGIN",
          error: "Blocked insecure API request from an HTTPS page.",
        });
        return;
      }

      const isAllowedPath =
        ALLOWED_API_PATHS.has(parsedUrl.pathname) ||
        ALLOWED_API_PATH_PATTERNS.some((pattern) =>
          pattern.test(parsedUrl.pathname)
        );
      if (!isAllowedPath) {
        sendResponse({
          ok: false,
          code: "INVALID_PATH",
          error: "Blocked request to unapproved API endpoint.",
        });
        return;
      }

      const headers = { Accept: "application/json" };
      if (typeof message.token === "string" && message.token.trim()) {
        headers.Authorization = `Bearer ${message.token.trim()}`;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(parsedUrl.toString(), {
          method: "GET",
          credentials: "include",
          headers,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const isJson = contentType.includes("application/json");
      let body = null;
      if (isJson) {
        try {
          body = await response.json();
        } catch (_jsonErr) {
          body = null;
        }
      }

      sendResponse({
        ok: response.ok,
        status: response.status,
        isJson,
        body,
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        sendResponse({
          ok: false,
          code: "TIMEOUT",
          error: "Request to the encounters API timed out.",
        });
        return;
      }
      sendResponse({
        ok: false,
        code: "NETWORK_ERROR",
        error: "Could not reach the encounters API.",
      });
    }
  })();

  return true;
});
