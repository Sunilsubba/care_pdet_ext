/**
 * Content controller for ICU ADT Data.
 *
 * Connects multi-instance Care encounter detection, automatic API-first loading,
 * and the floating ICU ADT Data overlay.
 *
 * SAFETY:
 * - Zero patient data is logged, persisted to storage, or sent off-origin.
 * - Loads encounter data automatically only on active Care encounter routes.
 */
(function initTeleICUContent(globalScope) {
  "use strict";

  const INIT_FLAG = "__teleicuAssistantInitialized";
  if (globalScope[INIT_FLAG]) {
    return;
  }
  globalScope[INIT_FLAG] = true;

  const config = globalScope.TeleICUConfig;
  const detector = globalScope.TeleICUEncounterDetector;
  const fabFactory = globalScope.TeleICUFloatingButton;
  const api = globalScope.TeleICUEncounterApi;

  if (!config || !detector || !fabFactory || !api) {
    return;
  }

  let buttonInstance = null;
  let stopObserving = null;
  let activeAbort = null;
  let loadedFacilityId = null;
  let loadingFacilityId = null;
  let loadGeneration = 0;
  let isPanelLoading = false;
  let lastStatus = "idle"; // "idle" | "loading" | "connected" | "error"
  let inEncounterContext = false;

  async function fetchNormalizedAnalytics(facilityId, onProgress) {
    if (activeAbort) {
      activeAbort.abort();
    }
    const controller = new AbortController();
    activeAbort = controller;

    try {
      return await api.fetchAllEncounters({
        facilityId,
        signal: controller.signal,
        onProgress,
      });
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  function resetPanelState() {
    loadGeneration += 1;
    isPanelLoading = false;
    loadingFacilityId = null;
    loadedFacilityId = null;
    lastStatus = "idle";
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    buttonInstance?.setPanelStatus({
      status: "idle",
      records: [],
      truncated: false,
      pendingMappings: false,
      errorMessage: "",
      loadingMessage: "",
    });
  }

  async function autoLoadEncounters({ force = false } = {}) {
    if (!buttonInstance || !inEncounterContext) {
      return;
    }

    const currentFacilityId = api.extractFacilityId();
    if (!currentFacilityId) {
      return;
    }

    if (!force) {
      if (lastStatus === "connected" && loadedFacilityId === currentFacilityId) {
        return;
      }
      if (isPanelLoading && loadingFacilityId === currentFacilityId) {
        return;
      }
    }

    const requestGen = ++loadGeneration;
    isPanelLoading = true;
    loadingFacilityId = currentFacilityId;
    lastStatus = "loading";

    buttonInstance.setPanelStatus({
      status: "loading",
      loadingMessage: "Loading encounters automatically...",
      errorMessage: "",
    });

    try {
      const result = await fetchNormalizedAnalytics(
        currentFacilityId,
        ({ loaded, total }) => {
          if (requestGen !== loadGeneration) {
            return;
          }
          buttonInstance?.setPanelStatus({
            status: "loading",
            loadingMessage: `Loading encounters (${loaded} of ${total})...`,
          });
        }
      );

      if (requestGen !== loadGeneration) {
        return;
      }
      isPanelLoading = false;
      loadingFacilityId = null;
      loadedFacilityId = result.facilityId || currentFacilityId;
      lastStatus = "connected";
      buttonInstance.setPanelStatus({
        status: "connected",
        records: result.records,
        truncated: result.truncated,
        pendingMappings: result.pendingMappings,
        errorMessage: "",
        loadingMessage: "",
      });
    } catch (err) {
      if (requestGen !== loadGeneration) {
        return;
      }
      isPanelLoading = false;
      loadingFacilityId = null;
      if (err && err.name === "AbortError") {
        lastStatus = "idle";
        buttonInstance.setPanelStatus({
          status: "idle",
          records: [],
          loadingMessage: "",
          errorMessage: "",
        });
        return;
      }
      loadedFacilityId = null;
      lastStatus = "error";
      buttonInstance.setPanelStatus({
        status: "error",
        records: [],
        errorMessage: err?.message || "Unable to load encounter data.",
        loadingMessage: "",
      });
    }
  }

  function handleContextChange(isEncounter) {
    inEncounterContext = Boolean(isEncounter);
    if (inEncounterContext) {
      ensureButton().setVisible(true);
    } else {
      buttonInstance?.setVisible(false);
      if (loadedFacilityId || isPanelLoading || lastStatus !== "idle") {
        resetPanelState();
      }
    }
  }

  function handleRouteChange(_href, isEncounter) {
    inEncounterContext = Boolean(isEncounter);
    if (!inEncounterContext) {
      if (loadedFacilityId || isPanelLoading || lastStatus !== "idle") {
        resetPanelState();
      }
      return;
    }

    const currentFacilityId = api.extractFacilityId();
    const activeFacility = loadedFacilityId || loadingFacilityId;
    if (activeFacility && currentFacilityId !== activeFacility) {
      resetPanelState();
    }
  }

  function ensureButton() {
    if (!buttonInstance) {
      buttonInstance = fabFactory.createFloatingButton({
        onOpen: () => {
          autoLoadEncounters();
        },
      });
    }
    return buttonInstance;
  }

  function start() {
    if (!detector.isAllowedOrigin(globalScope.location)) {
      return;
    }

    stopObserving = detector.observeEncounterContext(
      config,
      handleContextChange,
      { onRouteChange: handleRouteChange }
    );

    globalScope.addEventListener("pagehide", (event) => {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
      // Keep listeners and UI alive when the page enters bfcache so Back restores it cleanly.
      if (event && event.persisted) {
        if (isPanelLoading) {
          resetPanelState();
        }
        return;
      }
      if (stopObserving) {
        stopObserving();
        stopObserving = null;
      }
      if (buttonInstance) {
        buttonInstance.destroy();
        buttonInstance = null;
      }
      loadedFacilityId = null;
      loadingFacilityId = null;
      isPanelLoading = false;
      lastStatus = "idle";
      globalScope[INIT_FLAG] = false;
    });
  }

  if (globalScope.document.readyState === "loading") {
    globalScope.document.addEventListener("DOMContentLoaded", start, {
      once: true,
    });
  } else {
    start();
  }
})(globalThis);
