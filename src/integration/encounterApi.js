/**
 * API-first encounter data loader for any Care / TeleICU deployment.
 *
 * Discovers the active instance's API origin dynamically from the page's own
 * `/api/v1/` resource timing entries (falling back strictly to same-origin,
 * never guessing third-party hosts).
 *
 * SAFETY & SECURITY:
 * - Never hardcodes instance URLs, facility UUIDs, bearer tokens, or credentials.
 * - Never logs Authorization headers, URLs, or raw patient objects.
 * - Paginates through all pages (`limit` / `offset` against `count`) and
 *   deduplicates by encounter `id` via TeleICUFieldMapping + TeleICUAnalytics.
 */
(function initTeleICUEncounterApi(globalScope) {
  "use strict";

  const DEFAULT_PAGE_LIMIT = 100;
  const MAX_PAGES = 50; // Safety guard against runaway pagination (5,000 rows).
  const ENCOUNTER_ENDPOINT_PATH = "/api/v1/encounter/";
  const API_PATH_PREFIX = "/api/v1/";
  const API_DISCOVERY_WAIT_MS = 3000;
  let cachedLocaleOrigin = null;
  let cachedLocaleSignature = null;
  let cachedLocaleLabels = null;

  /**
   * Collects all loaded `en.json` locale URLs from Resource Timing (both the
   * base `/locale/en.json` and any Care plugin/MFE override `en.json` files).
   * Base same-origin `/locale/en.json` is ordered first so plugin overrides
   * always take precedence.
   */
  function readObservedLocaleUrls() {
    const pageOrigin = globalScope.location?.origin;
    const baseUrls = [];
    const pluginUrls = [];
    const seen = new Set();

    if (pageOrigin && /^https?:\/\//i.test(pageOrigin)) {
      const defaultUrl = new URL("/locale/en.json", pageOrigin).toString();
      baseUrls.push(defaultUrl);
      seen.add(defaultUrl);
    }

    const perf = globalScope.performance;
    if (perf && typeof perf.getEntriesByType === "function") {
      let entries = [];
      try {
        entries = perf.getEntriesByType("resource") || [];
      } catch (_err) {
        entries = [];
      }
      entries.forEach((entry) => {
        const parsed = isCompatibleApiUrl(entry?.name);
        if (!parsed) {
          return;
        }
        if (!/\/en\.json$/i.test(parsed.pathname)) {
          return;
        }
        const urlStr = parsed.toString();
        if (seen.has(urlStr)) {
          return;
        }
        seen.add(urlStr);
        if (parsed.origin === pageOrigin && parsed.pathname === "/locale/en.json") {
          baseUrls.push(urlStr);
        } else {
          pluginUrls.push(urlStr);
        }
      });
    }

    return [...baseUrls, ...pluginUrls];
  }

  /**
   * Loads the active instance's base `/locale/en.json` AND any loaded plugin
   * `en.json` overrides in memory, merging their
   * `encounter_discharge_disposition__*` labels over the verified built-in map.
   */
  async function loadDischargeLabelMap(mapper, signal) {
    const baseMap = mapper.DISCHARGE_DISPOSITION_MAP || {};
    const pageOrigin = globalScope.location?.origin;
    if (
      !pageOrigin ||
      !/^https?:\/\//i.test(pageOrigin) ||
      typeof globalScope.fetch !== "function"
    ) {
      return baseMap;
    }

    const localeUrls = readObservedLocaleUrls();
    const signature = localeUrls.join("\n");
    if (
      cachedLocaleOrigin === pageOrigin &&
      cachedLocaleSignature === signature &&
      cachedLocaleLabels
    ) {
      return { ...baseMap, ...cachedLocaleLabels };
    }

    const merged = {};
    const results = await Promise.all(
      localeUrls.map(async (localeUrl) => {
        try {
          const isSameOrigin = new URL(localeUrl).origin === pageOrigin;
          const response = await globalScope.fetch(localeUrl, {
            method: "GET",
            credentials: isSameOrigin ? "same-origin" : "omit",
            signal,
          });
          if (!response.ok) {
            return {};
          }
          const contentType = (response.headers.get("content-type") || "").toLowerCase();
          if (!contentType.includes("application/json")) {
            return {};
          }
          const json = await response.json();
          return mapper.extractDischargeLabelsFromLocale(json);
        } catch (err) {
          if (err && err.name === "AbortError") {
            throw err;
          }
          return {};
        }
      })
    );

    // Apply in order: base /locale/en.json first, then plugin overrides on top.
    results.forEach((extracted) => {
      Object.assign(merged, extracted);
    });

    if (Object.keys(merged).length > 0) {
      cachedLocaleOrigin = pageOrigin;
      cachedLocaleSignature = signature;
      cachedLocaleLabels = merged;
      return { ...baseMap, ...merged };
    }
    return baseMap;
  }

  /**
   * Extracts the active facility UUID from Care's URL (`/facility/:id/...`).
   * Returns null if not on a facility-scoped route.
   */
  function extractFacilityId(pathname = globalScope.location?.pathname || "") {
    const match = /^\/facility\/([^/?#]+)(?:\/|$)/i.exec(pathname);
    return match ? decodeURIComponent(match[1]) : null;
  }

  function createApiError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function createAbortError() {
    const err = new Error("Aborted");
    err.name = "AbortError";
    return err;
  }

  /**
   * Reads the active Care session's access token from page localStorage
   * in memory at request time (when present). Never caches, persists, or logs it.
   */
  function getActiveSessionToken() {
    try {
      const token = globalScope.localStorage?.getItem("care_access_token");
      return typeof token === "string" && token.trim() ? token.trim() : null;
    } catch (_err) {
      return null;
    }
  }

  function isCompatibleApiUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) {
      return null;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }
      if (globalScope.location?.protocol === "https:" && parsed.protocol !== "https:") {
        return null;
      }
      return parsed;
    } catch (_err) {
      return null;
    }
  }

  function readObservedApiOrigins(config = globalScope.TeleICUConfig) {
    const perf = globalScope.performance;
    if (!perf || typeof perf.getEntriesByType !== "function") {
      return [];
    }
    const apiPrefix = config?.apiPathPrefix || API_PATH_PREFIX;
    const encounterPath = config?.encounterApiPath || ENCOUNTER_ENDPOINT_PATH;

    const encounterOrigins = [];
    const otherApiOrigins = [];
    const seen = new Set();

    let entries = [];
    try {
      entries = perf.getEntriesByType("resource") || [];
    } catch (_err) {
      return [];
    }

    entries.forEach((entry) => {
      const parsed = isCompatibleApiUrl(entry?.name);
      if (!parsed || !parsed.pathname.startsWith(apiPrefix)) {
        return;
      }
      if (seen.has(parsed.origin)) {
        return;
      }
      seen.add(parsed.origin);
      if (parsed.pathname.startsWith(encounterPath)) {
        encounterOrigins.push(parsed.origin);
      } else {
        otherApiOrigins.push(parsed.origin);
      }
    });

    return [...encounterOrigins, ...otherApiOrigins];
  }

  function waitForObservedApiOrigin({ signal, waitMs = API_DISCOVERY_WAIT_MS, config } = {}) {
    const existing = readObservedApiOrigins(config);
    if (existing.length > 0) {
      return Promise.resolve(existing);
    }
    if (
      typeof PerformanceObserver !== "function" ||
      typeof globalScope.setTimeout !== "function" ||
      waitMs <= 0
    ) {
      return Promise.resolve([]);
    }
    const apiPrefix = config?.apiPathPrefix || API_PATH_PREFIX;

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }

      let settled = false;
      let timerId = null;
      let observer = null;

      function cleanup() {
        if (timerId != null) {
          globalScope.clearTimeout(timerId);
          timerId = null;
        }
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (signal) {
          signal.removeEventListener("abort", handleAbort);
        }
      }

      function finish(result) {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(result);
      }

      function handleAbort() {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(createAbortError());
      }

      try {
        observer = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const matched = entries.some((entry) => {
            const parsed = isCompatibleApiUrl(entry?.name);
            return Boolean(parsed && parsed.pathname.startsWith(apiPrefix));
          });
          if (matched) {
            finish(readObservedApiOrigins(config));
          }
        });
        observer.observe({ type: "resource", buffered: true });
      } catch (_err) {
        finish([]);
        return;
      }

      if (signal) {
        signal.addEventListener("abort", handleAbort, { once: true });
      }

      timerId = globalScope.setTimeout(() => {
        finish(readObservedApiOrigins(config));
      }, waitMs);
    });
  }

  /**
   * Discovers candidate API origins for the active Care deployment:
   *  1. Exact `/api/v1/encounter/` origin observed in Resource Timing
   *  2. Any other `/api/v1/` origin observed in Resource Timing
   *  3. Same-origin (`location.origin`) strictly as last-resort fallback
   */
  async function discoverApiOrigins({ signal, waitMs = API_DISCOVERY_WAIT_MS } = {}) {
    const config = globalScope.TeleICUConfig;
    const observed = await waitForObservedApiOrigin({ signal, waitMs, config });
    if (observed.length > 0) {
      return observed;
    }
    const pageOrigin = globalScope.location?.origin;
    if (pageOrigin && /^https?:\/\//i.test(pageOrigin)) {
      return [pageOrigin];
    }
    return [];
  }

  function requestViaBackground(url, token) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        { type: "TELEICU_API_GET", url, token },
        (resp) => {
          if (chrome.runtime.lastError) {
            reject(
              createApiError(
                "EXTENSION_CONTEXT",
                "Extension updated—please refresh this tab."
              )
            );
            return;
          }
          resolve(resp);
        }
      );
    });
  }

  /**
   * Fetches one page of encounters from `/api/v1/encounter/`.
   */
  async function fetchEncounterPage({
    apiOrigin,
    facilityId,
    limit = DEFAULT_PAGE_LIMIT,
    offset = 0,
    signal,
  }) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const safeLimit = Math.max(1, Number(limit) || DEFAULT_PAGE_LIMIT);
    const token = getActiveSessionToken();
    const endpointPath = globalScope.TeleICUConfig?.encounterApiPath || ENCOUNTER_ENDPOINT_PATH;
    const url = new URL(endpointPath, apiOrigin);
    url.searchParams.set("facility", facilityId);
    url.searchParams.set("limit", String(safeLimit));
    url.searchParams.set("offset", String(offset));

    let status;
    let ok;
    let isJson;
    let payload;

    if (
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      typeof chrome.runtime.sendMessage === "function"
    ) {
      const resp = await requestViaBackground(url.toString(), token);
      if (signal?.aborted) {
        throw createAbortError();
      }
      if (!resp || (resp.ok === false && resp.status == null)) {
        throw createApiError(
          resp?.code || "NETWORK_ERROR",
          resp?.error || "Could not reach the encounters API."
        );
      }
      status = resp.status;
      ok = resp.ok;
      isJson = resp.isJson;
      payload = resp.body;
    } else {
      const headers = { Accept: "application/json" };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      let response;
      try {
        response = await fetch(url.toString(), {
          method: "GET",
          credentials: "same-origin",
          headers,
          signal,
        });
      } catch (err) {
        if (err && err.name === "AbortError") {
          throw err;
        }
        throw createApiError(
          "NETWORK_ERROR",
          "Could not reach the encounters API."
        );
      }
      status = response.status;
      ok = response.ok;
      isJson = (response.headers.get("content-type") || "")
        .toLowerCase()
        .includes("application/json");
      if (isJson) {
        try {
          payload = await response.json();
        } catch (_jsonErr) {
          payload = null;
        }
      } else {
        payload = null;
      }
    }

    if (status === 401 || status === 403) {
      throw createApiError(
        "AUTH_EXPIRED",
        "Session expired or unauthorized. Please sign in and reopen this panel."
      );
    }

    if (!ok) {
      throw createApiError(
        "HTTP_ERROR",
        `Encounters API returned status ${status}.`
      );
    }

    if (!isJson) {
      throw createApiError(
        "API_HOST_MISMATCH",
        "Could not locate the JSON encounters API for this instance."
      );
    }

    if (!payload || !Array.isArray(payload.results)) {
      throw createApiError(
        "INVALID_PAYLOAD",
        "Unexpected encounter response structure (expected count and results)."
      );
    }

    return {
      count: typeof payload.count === "number" ? payload.count : payload.results.length,
      results: payload.results,
    };
  }

  /**
   * Loads all encounter pages for the active facility and projects every item
   * strictly through `TeleICUFieldMapping.mapEncounterRecord`.
   */
  async function fetchAllEncounters({
    apiOrigin,
    facilityId = extractFacilityId(),
    limit = DEFAULT_PAGE_LIMIT,
    maxPages = MAX_PAGES,
    signal,
    onProgress,
  } = {}) {
    const mapper = globalScope.TeleICUFieldMapping;
    const analytics = globalScope.TeleICUAnalytics;
    if (!mapper || !analytics) {
      throw createApiError(
        "MISSING_MODULES",
        "Required mapping or analytics modules are not loaded."
      );
    }

    if (!facilityId) {
      throw createApiError(
        "MISSING_FACILITY",
        "Open a facility encounters page to load ICU ADT Data."
      );
    }

    const [candidates, labelMap] = await Promise.all([
      apiOrigin ? Promise.resolve([apiOrigin]) : discoverApiOrigins({ signal }),
      loadDischargeLabelMap(mapper, signal),
    ]);

    if (candidates.length === 0) {
      throw createApiError(
        "INVALID_ORIGIN",
        "Could not detect an API origin for this Care instance."
      );
    }

    let resolvedOrigin = null;
    let firstPage = null;
    let lastErr = null;

    for (const candidate of candidates) {
      if (!/^https?:\/\//i.test(candidate)) {
        continue;
      }
      try {
        firstPage = await fetchEncounterPage({
          apiOrigin: candidate,
          facilityId,
          limit,
          offset: 0,
          signal,
        });
        resolvedOrigin = candidate;
        break;
      } catch (err) {
        if (err && (err.name === "AbortError" || err.code === "AUTH_EXPIRED")) {
          throw err;
        }
        lastErr = err;
      }
    }

    if (!resolvedOrigin || !firstPage) {
      throw (
        lastErr ||
        createApiError(
          "NETWORK_ERROR",
          "Could not reach the encounters API for this instance."
        )
      );
    }

    const collected = [];
    let offset = 0;
    let totalCount = firstPage.count;
    let truncated = false;

    const firstMapped = firstPage.results
      .map((item) => mapper.mapEncounterRecord(item, { labelMap }))
      .filter(Boolean);
    collected.push(...firstMapped);

    if (typeof onProgress === "function") {
      onProgress({
        loaded: collected.length,
        total: totalCount,
      });
    }

    if (firstPage.results.length > 0 && firstPage.results.length < totalCount) {
      offset = firstPage.results.length;
      for (let pageIndex = 1; pageIndex < maxPages; pageIndex += 1) {
        const page = await fetchEncounterPage({
          apiOrigin: resolvedOrigin,
          facilityId,
          limit,
          offset,
          signal,
        });

        totalCount = page.count;
        const mapped = page.results
          .map((item) => mapper.mapEncounterRecord(item, { labelMap }))
          .filter(Boolean);
        collected.push(...mapped);

        if (typeof onProgress === "function") {
          onProgress({
            loaded: collected.length,
            total: totalCount,
          });
        }

        if (page.results.length === 0 || offset + page.results.length >= totalCount) {
          break;
        }

        offset += page.results.length;
        if (pageIndex === maxPages - 1) {
          truncated = true;
        }
      }
    }

    return {
      facilityId,
      apiOrigin: resolvedOrigin,
      records: analytics.deduplicateById(collected),
      totalCount: totalCount ?? collected.length,
      truncated,
      pendingMappings: mapper.hasPendingFieldMappings(),
    };
  }

  globalScope.TeleICUEncounterApi = Object.freeze({
    ENCOUNTER_ENDPOINT_PATH,
    extractFacilityId,
    readObservedApiOrigins,
    readObservedLocaleUrls,
    discoverApiOrigins,
    fetchEncounterPage,
    fetchAllEncounters,
  });
})(globalThis);
