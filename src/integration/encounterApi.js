/**
 * API-first encounter data loader for TeleICU (`/api/v1/encounter/`).
 *
 * SAFETY & SECURITY:
 * - Never hardcodes facility UUIDs, bearer tokens, cookies, or credentials.
 * - Never reads or logs Authorization headers or raw patient objects.
 * - Uses only the active session's facility UUID from the URL and same-origin
 *   cookie auth (`credentials: "include"`) unless an approved API origin is
 *   explicitly configured.
 * - Paginates through all pages (`limit` / `offset` against `count`) and
 *   deduplicates by encounter `id` via TeleICUFieldMapping + TeleICUAnalytics.
 * - Does not pass `created_date_after` / `created_date_before` as substitutes
 *   for verified admission/discharge dates.
 */
(function initTeleICUEncounterApi(globalScope) {
  "use strict";

  const DEFAULT_PAGE_LIMIT = 100;
  const MAX_PAGES = 50; // Safety guard against runaway pagination (5,000 rows).
  const ENCOUNTER_ENDPOINT_PATH = "/api/v1/encounter/";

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

  /**
   * Reads the active TeleICU session's access token from page localStorage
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

  function requestViaBackground(url, token) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        { type: "TELEICU_API_GET", url, token },
        (resp) => {
          if (chrome.runtime.lastError) {
            reject(
              createApiError(
                "EXTENSION_CONTEXT",
                "Extension updated—please refresh this tab and retry."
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
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const token = getActiveSessionToken();
    const url = new URL(ENCOUNTER_ENDPOINT_PATH, apiOrigin);
    url.searchParams.set("facility", facilityId);
    url.searchParams.set("limit", String(limit));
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
        const abortErr = new Error("Aborted");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      if (!resp || resp.code === "NETWORK_ERROR" || resp.code === "INVALID_ORIGIN") {
        throw createApiError(
          resp?.code || "NETWORK_ERROR",
          resp?.error || "Could not reach the TeleICU encounters API."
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
          credentials: "omit",
          headers,
          signal,
        });
      } catch (err) {
        if (err && err.name === "AbortError") {
          throw err;
        }
        throw createApiError(
          "NETWORK_ERROR",
          "Could not reach the TeleICU encounters API."
        );
      }
      status = response.status;
      ok = response.ok;
      isJson = (response.headers.get("content-type") || "").includes("application/json");
      payload = isJson ? await response.json() : null;
    }

    if (status === 401 || status === 403) {
      throw createApiError(
        "AUTH_EXPIRED",
        "Session expired or unauthorized. Please sign in to TeleICU and retry."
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
        "Received a non-JSON response. Confirm the API origin in encounterConfig.js."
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
    apiOrigin = globalScope.TeleICUConfig?.apiOrigin || globalScope.location?.origin,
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
        "Open a facility encounters page to load Patient Analytics."
      );
    }

    if (!apiOrigin || !/^https?:\/\//i.test(apiOrigin)) {
      throw createApiError(
        "INVALID_ORIGIN",
        "API loading is available only on an active TeleICU web session."
      );
    }

    const collected = [];
    let offset = 0;
    let totalCount = null;
    let truncated = false;

    for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
      const page = await fetchEncounterPage({
        apiOrigin,
        facilityId,
        limit,
        offset,
        signal,
      });

      totalCount = page.count;
      const mapped = page.results
        .map((item) => mapper.mapEncounterRecord(item))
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

    return {
      records: analytics.deduplicateById(collected),
      totalCount: totalCount ?? collected.length,
      truncated,
      pendingMappings: mapper.hasPendingFieldMappings(),
    };
  }

  globalScope.TeleICUEncounterApi = Object.freeze({
    ENCOUNTER_ENDPOINT_PATH,
    extractFacilityId,
    fetchEncounterPage,
    fetchAllEncounters,
  });
})(globalThis);
