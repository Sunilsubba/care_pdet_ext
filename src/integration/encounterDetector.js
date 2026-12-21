/**
 * Encounter section detector (integration layer).
 *
 * Works across any Care / TeleICU deployment origin by combining:
 *  1. HTTP(S) web origin check
 *  2. Care encounter pathname check (excluding `/encounters/locations`)
 *  3. Care instance signal (`care_access_token` in localStorage or observed
 *     `/api/v1/` resource timing entry)
 *
 * Observes SPA navigation from the MV3 isolated world without monkey-patching
 * the host page's main world or reading patient data.
 */
(function initTeleICUEncounterDetector(globalScope) {
  "use strict";

  function isAllowedOrigin(locationObj) {
    if (!locationObj) {
      return false;
    }
    return locationObj.protocol === "https:" || locationObj.protocol === "http:";
  }

  function matchesEncounterPath(path, patterns, excludedPatterns) {
    if (!path) {
      return false;
    }
    if (excludedPatterns.some((pattern) => pattern.test(path))) {
      return false;
    }
    return patterns.some((pattern) => pattern.test(path));
  }

  function hasCareSessionToken(scope) {
    try {
      const token = scope?.localStorage?.getItem("care_access_token");
      return typeof token === "string" && token.trim().length > 0;
    } catch (_err) {
      return false;
    }
  }

  function isCareApiUrl(rawUrl, apiPrefix) {
    if (typeof rawUrl !== "string" || !rawUrl) {
      return false;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return false;
      }
      return parsed.pathname.startsWith(apiPrefix);
    } catch (_err) {
      return false;
    }
  }

  function hasCareApiResource(scope, config) {
    const perf = scope?.performance;
    if (!perf || typeof perf.getEntriesByType !== "function") {
      return false;
    }
    const apiPrefix = config?.apiPathPrefix || "/api/v1/";
    try {
      const entries = perf.getEntriesByType("resource");
      return entries.some((entry) => isCareApiUrl(entry?.name, apiPrefix));
    } catch (_err) {
      return false;
    }
  }

  function isCareInstance(scope, config) {
    return hasCareSessionToken(scope) || hasCareApiResource(scope, config);
  }

  function matchesRouteOnly(locationObj, doc, config) {
    if (!isAllowedOrigin(locationObj) || !config) {
      return false;
    }

    const patterns = Array.isArray(config.encounterPathPatterns)
      ? config.encounterPathPatterns
      : [];
    const excludedPatterns = Array.isArray(config.excludedPathPatterns)
      ? config.excludedPathPatterns
      : [];

    if (matchesEncounterPath(locationObj.pathname || "", patterns, excludedPatterns)) {
      return true;
    }

    if (config.encounterDomSelector && doc) {
      try {
        return Boolean(doc.querySelector(config.encounterDomSelector));
      } catch (_err) {
        return false;
      }
    }

    return false;
  }

  /**
   * Pure check for whether the current page state is an active Care encounter section.
   */
  function isEncounterContext(locationObj, doc, config, scope = globalScope) {
    if (!matchesRouteOnly(locationObj, doc, config)) {
      return false;
    }
    return isCareInstance(scope, config);
  }

  /**
   * Starts observing SPA navigation and Care API/session readiness.
   * Calls `onChange(isEncounter)` immediately and whenever visibility changes.
   * Calls optional `onRouteChange(href, isEncounter)` whenever the URL changes.
   * Returns a cleanup function that removes all listeners/observers.
   */
  function observeEncounterContext(config, onChange, { onRouteChange } = {}) {
    if (typeof onChange !== "function") {
      throw new TypeError("onChange callback is required");
    }

    const win = globalScope;
    const doc = globalScope.document;
    const apiPrefix = config?.apiPathPrefix || "/api/v1/";

    let lastHref = null;
    let lastMatch = null;
    let rafId = null;
    let clickTimerId = null;

    function evaluate() {
      rafId = null;
      const currentHref = win.location?.href || "";
      const hrefChanged = currentHref !== lastHref;
      if (hrefChanged) {
        lastHref = currentHref;
      }

      const matched = isEncounterContext(win.location, doc, config, win);

      if (matched !== lastMatch) {
        lastMatch = matched;
        onChange(matched);
      }

      if (hrefChanged && typeof onRouteChange === "function") {
        onRouteChange(currentHref, matched);
      }
    }

    function scheduleEvaluate() {
      if (rafId != null) {
        return;
      }
      if (typeof win.requestAnimationFrame === "function") {
        rafId = win.requestAnimationFrame(evaluate);
      } else {
        evaluate();
      }
    }

    function handleClick() {
      scheduleEvaluate();
      // Catch async SPA transitions that update the URL shortly after click.
      if (clickTimerId != null) {
        win.clearTimeout(clickTimerId);
      }
      clickTimerId = win.setTimeout(() => {
        clickTimerId = null;
        scheduleEvaluate();
      }, 150);
    }

    function handleStorage(event) {
      if (!event || !event.key || event.key === "care_access_token") {
        scheduleEvaluate();
      }
    }

    win.addEventListener("popstate", scheduleEvaluate, { passive: true });
    win.addEventListener("hashchange", scheduleEvaluate, { passive: true });
    win.addEventListener("pageshow", scheduleEvaluate, { passive: true });
    win.addEventListener("storage", handleStorage, { passive: true });
    doc.addEventListener("click", handleClick, {
      capture: true,
      passive: true,
    });

    // Observe SPA route/DOM updates from the isolated world without touching
    // the host app's window.history implementation.
    let observer = null;
    if (typeof MutationObserver === "function" && doc.documentElement) {
      observer = new MutationObserver(() => {
        const hrefChanged = (win.location?.href || "") !== lastHref;
        const pendingCareSignal =
          !lastMatch && matchesRouteOnly(win.location, doc, config);
        if (hrefChanged || pendingCareSignal || config?.encounterDomSelector) {
          scheduleEvaluate();
        }
      });

      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
      });
    }

    // Detect the first `/api/v1/` request on cookie-only or freshly loaded Care tabs.
    let perfObserver = null;
    if (typeof PerformanceObserver === "function") {
      try {
        perfObserver = new PerformanceObserver((list) => {
          if (lastMatch) {
            return;
          }
          const entries = list.getEntries();
          if (entries.some((entry) => isCareApiUrl(entry?.name, apiPrefix))) {
            scheduleEvaluate();
          }
        });
        perfObserver.observe({ type: "resource", buffered: true });
      } catch (_err) {
        perfObserver = null;
      }
    }

    // Initial evaluation.
    evaluate();

    return function destroy() {
      if (rafId != null && typeof win.cancelAnimationFrame === "function") {
        win.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (clickTimerId != null) {
        win.clearTimeout(clickTimerId);
        clickTimerId = null;
      }
      win.removeEventListener("popstate", scheduleEvaluate);
      win.removeEventListener("hashchange", scheduleEvaluate);
      win.removeEventListener("pageshow", scheduleEvaluate);
      win.removeEventListener("storage", handleStorage);
      doc.removeEventListener("click", handleClick, { capture: true });
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (perfObserver) {
        perfObserver.disconnect();
        perfObserver = null;
      }
    };
  }

  globalScope.TeleICUEncounterDetector = Object.freeze({
    isAllowedOrigin,
    isCareInstance,
    isEncounterContext,
    observeEncounterContext,
  });
})(globalThis);
