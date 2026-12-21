/**
 * Approved target configuration for TeleICU encounter detection.
 *
 * SAFETY NOTE:
 * - Scoped strictly to https://teleicu.ohc.network (no broad host permissions).
 * - Only inspects the route pathname (and hash route in local preview mode);
 *   does not read, store, log, or transmit patient data.
 */
(function initTeleICUConfig(globalScope) {
  "use strict";

  const DEFAULT_CONFIG = Object.freeze({
    // Exact approved origin observed in the TeleICU Care app.
    allowedOrigins: ["https://teleicu.ohc.network"],

    // Exact approved API origin observed in DevTools Network headers.
    apiOrigin: "https://teleicuapi.ohc.network",

    // Route patterns for the encounters section:
    // - All Encounters list & patient-centric tabs: /facility/:id/encounters...
    // - Individual encounter view: /facility/:id/patient/:id/encounter/:id...
    // - Bundled demo preview hash route: #/encounter/demo-001
    encounterPathPatterns: [
      /^\/facility\/[^/]+\/encounters(?:\/|$)/i,
      /^\/facility\/[^/]+\/patient\/[^/]+\/encounter(?:\/|$)/i,
      /^\/encounter(?:\/|$)/i,
    ],

    // Routes explicitly excluded even though they live under /encounters/.
    // Search by Location is excluded so the button stays tied to patient encounters.
    excludedPathPatterns: [
      /^\/facility\/[^/]+\/encounters\/locations(?:\/|$)/i,
    ],

    // Enable hash-route matching for the bundled preview page (and any hash router).
    matchHashRoute: true,

    // Optional DOM selector fallback if a future route does not change the URL.
    encounterDomSelector: null,

    // Allow the bundled extension preview page (demo-encounter.html) to run
    // the exact same floating-button flow without host permissions.
    allowExtensionPreview: true,
    previewPathnameSuffix: "/demo-encounter.html",
  });

  globalScope.TeleICUConfig = DEFAULT_CONFIG;
})(globalThis);
