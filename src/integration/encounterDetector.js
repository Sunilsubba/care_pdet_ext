/**
 * Encounter section detector (integration layer).
 *
 * Determines whether the current view is inside the approved application's
 * encounter section and observes SPA navigation from the MV3 isolated world
 * without monkey-patching the host page's main world or reading patient data.
 */
(function initTeleICUEncounterDetector(globalScope) {
  "use strict";

  /**
   * Normalizes a hash string like "#/encounter/123?tab=notes" to "/encounter/123".
   * Returns an empty string when the hash is not route-shaped.
   */
  function extractHashPath(hashValue) {
    if (!hashValue || typeof hashValue !== "string") {
      return "";
    }
    const withoutHash = hashValue.replace(/^#/, "");
    const pathOnly = withoutHash.split("?")[0];
    return pathOnly.startsWith("/") ? pathOnly : "";
  }

  /**
   * Checks whether the given location matches an approved origin (or the
   * bundled extension preview page when enabled).
   */
  function isAllowedOrigin(locationObj, config) {
    if (!locationObj || !config) {
      return false;
    }

    const isExtensionPreview =
      config.allowExtensionPreview &&
      locationObj.protocol === "chrome-extension:" &&
      typeof config.previewPathnameSuffix === "string" &&
      locationObj.pathname.endsWith(config.previewPathnameSuffix);

    if (isExtensionPreview) {
      return true;
    }

    return (
      Array.isArray(config.allowedOrigins) &&
      config.allowedOrigins.includes(locationObj.origin)
    );
  }

  /**
   * Checks whether a normalized path matches encounter rules and is not excluded.
   */
  function matchesEncounterPath(path, patterns, excludedPatterns) {
    if (!path) {
      return false;
    }
    if (excludedPatterns.some((pattern) => pattern.test(path))) {
      return false;
    }
    return patterns.some((pattern) => pattern.test(path));
  }

  /**
   * Pure check for whether the current page state is in an encounter section.
   */
  function isEncounterContext(locationObj, doc, config) {
    if (!isAllowedOrigin(locationObj, config)) {
      return false;
    }

    const patterns = Array.isArray(config.encounterPathPatterns)
      ? config.encounterPathPatterns
      : [];
    const excludedPatterns = Array.isArray(config.excludedPathPatterns)
      ? config.excludedPathPatterns
      : [];

    if (
      matchesEncounterPath(
        locationObj.pathname || "",
        patterns,
        excludedPatterns
      )
    ) {
      return true;
    }

    if (config.matchHashRoute) {
      const hashPath = extractHashPath(locationObj.hash);
      if (matchesEncounterPath(hashPath, patterns, excludedPatterns)) {
        return true;
      }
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
   * Starts observing navigation and optional DOM marker changes.
   * Calls `onChange(isEncounter)` immediately and whenever visibility changes.
   * Returns a cleanup function that removes all listeners/observers.
   */
  function observeEncounterContext(config, onChange) {
    if (typeof onChange !== "function") {
      throw new TypeError("onChange callback is required");
    }

    let lastHref = globalScope.location?.href || "";
    let lastMatch = null;
    let rafId = null;
    let clickTimerId = null;

    function evaluate() {
      rafId = null;
      const currentHref = globalScope.location?.href || "";
      if (currentHref !== lastHref) {
        lastHref = currentHref;
      }

      const matched = isEncounterContext(
        globalScope.location,
        globalScope.document,
        config
      );

      if (matched !== lastMatch) {
        lastMatch = matched;
        onChange(matched);
      }
    }

    function scheduleEvaluate() {
      if (rafId != null) {
        return;
      }
      if (typeof globalScope.requestAnimationFrame === "function") {
        rafId = globalScope.requestAnimationFrame(evaluate);
      } else {
        evaluate();
      }
    }

    function handleClick() {
      scheduleEvaluate();
      // Catch async SPA transitions (e.g., TanStack Router loaders) that update
      // the URL shortly after the click event.
      if (clickTimerId != null) {
        globalScope.clearTimeout(clickTimerId);
      }
      clickTimerId = globalScope.setTimeout(() => {
        clickTimerId = null;
        scheduleEvaluate();
      }, 150);
    }

    const win = globalScope;
    const doc = globalScope.document;

    win.addEventListener("popstate", scheduleEvaluate, { passive: true });
    win.addEventListener("hashchange", scheduleEvaluate, { passive: true });
    win.addEventListener("pageshow", scheduleEvaluate, { passive: true });
    doc.addEventListener("click", handleClick, {
      capture: true,
      passive: true,
    });

    // Observes SPA route/DOM updates from the isolated world without touching
    // the host app's window.history implementation.
    let observer = null;
    if (typeof MutationObserver === "function" && doc.documentElement) {
      observer = new MutationObserver(() => {
        const hrefChanged = (win.location?.href || "") !== lastHref;
        if (hrefChanged || config.encounterDomSelector) {
          scheduleEvaluate();
        }
      });

      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
      });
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
      doc.removeEventListener("click", handleClick, { capture: true });
      if (observer) {
        observer.disconnect();
        observer = null;
      }
    };
  }

  globalScope.TeleICUEncounterDetector = Object.freeze({
    isAllowedOrigin,
    isEncounterContext,
    observeEncounterContext,
  });
})(globalThis);
