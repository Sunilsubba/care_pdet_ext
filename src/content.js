/**
 * Content controller connecting encounter-route detection, API-first loading,
 * the floating Patient Analytics overlay, and optional side-panel docking.
 *
 * SAFETY:
 * - Zero patient data is logged, persisted to storage, or sent off-origin.
 * - API requests run only when the user clicks Load data / Refresh.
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

  if (!config || !detector || !fabFactory) {
    return;
  }

  let buttonInstance = null;
  let stopObserving = null;
  let activeAbort = null;
  let messageListener = null;

  function requestSidePanelOpen() {
    return new Promise((resolve, reject) => {
      if (
        typeof chrome === "undefined" ||
        !chrome.runtime ||
        typeof chrome.runtime.sendMessage !== "function"
      ) {
        reject(new Error("Extension runtime unavailable."));
        return;
      }

      try {
        chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL" }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (response && response.ok === false) {
            reject(new Error(response.error || "Unable to open side panel."));
            return;
          }
          resolve();
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function fetchNormalizedAnalytics(onProgress) {
    if (!api) {
      throw new Error("Encounter API module is not loaded.");
    }

    if (globalScope.location?.protocol === "chrome-extension:") {
      const previewError = new Error(
        "Demo preview mode has no live TeleICU session. Open All Encounters on TeleICU to load data."
      );
      previewError.code = "PREVIEW_MODE";
      throw previewError;
    }

    if (activeAbort) {
      activeAbort.abort();
    }
    activeAbort = new AbortController();

    try {
      return await api.fetchAllEncounters({
        signal: activeAbort.signal,
        onProgress,
      });
    } finally {
      activeAbort = null;
    }
  }

  async function loadIntoFloatingPanel() {
    if (!buttonInstance) {
      return;
    }

    buttonInstance.setPanelStatus({
      status: "loading",
      loadingMessage: "Loading encounters from TeleICU...",
      errorMessage: "",
    });

    try {
      const result = await fetchNormalizedAnalytics(({ loaded, total }) => {
        buttonInstance?.setPanelStatus({
          status: "loading",
          loadingMessage: `Loading encounters (${loaded} of ${total})...`,
        });
      });

      buttonInstance.setPanelStatus({
        status: "connected",
        records: result.records,
        truncated: result.truncated,
        pendingMappings: result.pendingMappings,
        errorMessage: "",
        loadingMessage: "",
      });
    } catch (err) {
      if (err && err.name === "AbortError") {
        return;
      }
      buttonInstance.setPanelStatus({
        status: "error",
        errorMessage: err?.message || "Unable to load encounter data.",
        loadingMessage: "",
      });
    }
  }

  function ensureButton() {
    if (!buttonInstance) {
      buttonInstance = fabFactory.createFloatingButton({
        onOpenSidePanel: requestSidePanelOpen,
        onLoadData: loadIntoFloatingPanel,
      });
    }
    return buttonInstance;
  }

  function start() {
    if (!detector.isAllowedOrigin(globalScope.location, config)) {
      return;
    }

    const button = ensureButton();

    stopObserving = detector.observeEncounterContext(config, (isEncounter) => {
      button.setVisible(isEncounter);
    });

    if (
      typeof chrome !== "undefined" &&
      chrome.runtime &&
      chrome.runtime.onMessage
    ) {
      messageListener = (message, sender, sendResponse) => {
        if (sender?.id !== chrome.runtime.id) {
          return false;
        }
        if (message?.type !== "TELEICU_FETCH_ANALYTICS") {
          return false;
        }

        (async () => {
          try {
            const result = await fetchNormalizedAnalytics();
            sendResponse({ ok: true, result });
          } catch (err) {
            sendResponse({
              ok: false,
              error: err?.message || "Unable to load encounter data.",
            });
          }
        })();

        return true;
      };
      chrome.runtime.onMessage.addListener(messageListener);
    }

    globalScope.addEventListener(
      "pagehide",
      () => {
        if (activeAbort) {
          activeAbort.abort();
          activeAbort = null;
        }
        if (stopObserving) {
          stopObserving();
          stopObserving = null;
        }
        if (messageListener && chrome?.runtime?.onMessage) {
          chrome.runtime.onMessage.removeListener(messageListener);
          messageListener = null;
        }
        if (buttonInstance) {
          buttonInstance.destroy();
          buttonInstance = null;
        }
        globalScope[INIT_FLAG] = false;
      },
      { once: true }
    );
  }

  if (globalScope.document.readyState === "loading") {
    globalScope.document.addEventListener("DOMContentLoaded", start, {
      once: true,
    });
  } else {
    start();
  }
})(globalThis);
