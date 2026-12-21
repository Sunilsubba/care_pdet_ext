/**
 * Target configuration for multi-instance Care / TeleICU encounter detection.
 *
 * SAFETY NOTE:
 * - Works across any Care / TeleICU deployment URL without hardcoded domains.
 * - Activates only on Care encounter routes where a Care session or `/api/v1/`
 *   API call is detected; does not read, store, log, or transmit patient data.
 */
(function initTeleICUConfig(globalScope) {
  "use strict";

  const DEFAULT_CONFIG = Object.freeze({
    // Standard Care API path prefix and encounters endpoint.
    apiPathPrefix: "/api/v1/",
    encounterApiPath: "/api/v1/encounter/",

    // Route patterns for the encounters section across Care deployments:
    // - All Encounters list & patient-centric tabs: /facility/:id/encounters...
    // - Individual encounter view: /facility/:id/patient/:id/encounter/:id...
    encounterPathPatterns: [
      /^\/facility\/[^/]+\/encounters(?:\/|$)/i,
      /^\/facility\/[^/]+\/patient\/[^/]+\/encounter(?:\/|$)/i,
    ],

    // Routes explicitly excluded even though they live under /encounters/.
    excludedPathPatterns: [
      /^\/facility\/[^/]+\/encounters\/locations(?:\/|$)/i,
    ],

    // Optional DOM selector fallback if a future route does not change the URL.
    encounterDomSelector: null,
  });

  globalScope.TeleICUConfig = DEFAULT_CONFIG;
})(globalThis);
