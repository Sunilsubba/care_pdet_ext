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

    // Route patterns for the encounters section across Care 3.0 & 3.1+:
    // - All Encounters list: /facility/:id/encounters...
    // - Care 3.1+ encounter view: /facility/:id/patient/:id/encounter/:id...
    // - Care 3.0 encounter view: /facility/:id/encounter/:id/...
    encounterPathPatterns: [
      /^\/facility\/[^/]+\/encounters(?:\/|$)/i,
      /^\/facility\/[^/]+\/patient\/[^/]+\/encounter(?:\/|$)/i,
      /^\/facility\/[^/]+\/encounter\/[^/]+(?:\/|$)/i,
    ],

    // Routes explicitly excluded even though they live under encounter paths.
    excludedPathPatterns: [
      /^\/facility\/[^/]+\/encounters\/locations(?:\/|$)/i,
      /^\/facility\/[^/]+\/encounter\/[^/]+\/prescriptions\/print(?:\/|$)/i,
    ],

    // Optional DOM selector fallback if a future route does not change the URL.
    encounterDomSelector: null,
  });

  globalScope.TeleICUConfig = DEFAULT_CONFIG;
})(globalThis);
