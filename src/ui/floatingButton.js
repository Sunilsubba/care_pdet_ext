/**
 * Floating round action button + hover-over workspace controller (UI layer).
 *
 * Renders a minimal circular emerald button inside an isolated closed Shadow DOM
 * host so its styles never collide with the host TeleICU / Care frontend.
 * Clicking the round button toggles a floating workspace overlay directly over
 * the page (without resizing the viewport or opening Chrome's side panel).
 */
(function initTeleICUFloatingButton(globalScope) {
  "use strict";

  const HOST_ID = "teleicu-assistant-fab-host";
  const PANEL_ID = "teleicu-assistant-floating-panel";

  const BUTTON_STYLES = `
    :host {
      all: initial;
      position: fixed;
      right: 24px;
      bottom: 24px;
      z-index: 2147483640;
      font-family: "Figtree Variable", Figtree, system-ui, -apple-system, sans-serif;
      color-scheme: light;
    }

    .fab-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transform: translateY(10px) scale(0.92);
      pointer-events: none;
      transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .fab-wrap[data-visible="true"] {
      opacity: 1;
      transform: translateY(0) scale(1);
      pointer-events: auto;
    }

    .fab-button {
      width: 48px;
      height: 48px;
      padding: 0;
      border: 1px solid #047857;
      border-radius: 9999px;
      background: #065f46;
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow:
        0 6px 18px rgba(6, 95, 70, 0.24),
        0 2px 6px rgba(10, 10, 10, 0.14);
      transition: background-color 140ms ease, transform 140ms ease, box-shadow 140ms ease;
    }

    .fab-button:hover {
      background: #047857;
      transform: translateY(-1px);
      box-shadow:
        0 10px 24px rgba(6, 95, 70, 0.28),
        0 3px 8px rgba(10, 10, 10, 0.16);
    }

    .fab-button:active {
      background: #064e3b;
      transform: translateY(0) scale(0.96);
    }

    .fab-button:focus-visible {
      outline: 3px solid #6ee7b7;
      outline-offset: 2px;
    }

    .fab-tooltip {
      position: absolute;
      right: 58px;
      top: 50%;
      transform: translateY(-50%) translateX(4px);
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid #e5e5e5;
      background: #0a0a0a;
      color: #fafafa;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.25;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
      transition: opacity 120ms ease, transform 120ms ease;
    }

    .fab-wrap[data-visible="true"][data-open="false"]:hover .fab-tooltip,
    .fab-wrap[data-visible="true"][data-open="false"]:focus-within .fab-tooltip {
      opacity: 1;
      transform: translateY(-50%) translateX(0);
    }

    .fab-mark {
      font-family: "Figtree Variable", Figtree, system-ui, -apple-system, sans-serif;
      font-size: 18px;
      font-weight: 700;
      line-height: 1;
      letter-spacing: -0.02em;
      user-select: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    @media (max-width: 640px) {
      :host {
        right: 16px;
        bottom: 16px;
      }

      .fab-button {
        width: 44px;
        height: 44px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .fab-wrap,
      .fab-button,
      .fab-tooltip {
        transition: none;
      }
    }
  `;

  function createCloseIcon(doc) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const path = doc.createElementNS(svgNS, "path");
    path.setAttribute("d", "M18 6L6 18 M6 6l12 12");
    svg.appendChild(path);
    return svg;
  }

  function createFloatingButton({ onOpenSidePanel, onLoadData } = {}) {
    const doc = globalScope.document;
    const panelModule = globalScope.TeleICUFloatingPanel;
    if (!panelModule || typeof panelModule.createWorkspacePanel !== "function") {
      throw new Error("TeleICUFloatingPanel module must be loaded first.");
    }

    const existing = doc.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    const host = doc.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-teleicu-extension", "floating-overlay");

    const shadow = host.attachShadow({ mode: "closed" });

    const styleEl = doc.createElement("style");
    styleEl.textContent = `${BUTTON_STYLES}\n${panelModule.PANEL_STYLES}`;

    let isVisible = false;
    let isOpen = false;

    const panel = panelModule.createWorkspacePanel({
      panelId: PANEL_ID,
      onClose: () => setOpen(false, { restoreFocus: true }),
      onOpenSidePanel,
      onLoadData,
    });

    const wrap = doc.createElement("div");
    wrap.className = "fab-wrap";
    wrap.setAttribute("data-visible", "false");
    wrap.setAttribute("data-open", "false");
    wrap.setAttribute("aria-hidden", "true");

    const tooltip = doc.createElement("span");
    tooltip.className = "fab-tooltip";
    tooltip.id = "teleicu-fab-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.textContent = "Open TeleICU workspace";

    const button = doc.createElement("button");
    button.type = "button";
    button.className = "fab-button";
    button.setAttribute("aria-label", "Open TeleICU workspace");
    button.setAttribute("aria-describedby", tooltip.id);
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", PANEL_ID);
    button.tabIndex = -1;

    const mark = doc.createElement("span");
    mark.className = "fab-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "T";

    button.appendChild(mark);
    wrap.appendChild(tooltip);
    wrap.appendChild(button);

    shadow.appendChild(styleEl);
    shadow.appendChild(panel.element);
    shadow.appendChild(wrap);

    function renderButtonState() {
      wrap.setAttribute("data-open", String(isOpen));
      button.setAttribute("aria-expanded", String(isOpen));
      button.setAttribute(
        "aria-label",
        isOpen ? "Close TeleICU workspace" : "Open TeleICU workspace"
      );

      mark.textContent = "";
      if (isOpen) {
        mark.appendChild(createCloseIcon(doc));
      } else {
        mark.textContent = "T";
      }
    }

    function setOpen(nextOpen, { restoreFocus = false } = {}) {
      const target = Boolean(nextOpen) && isVisible;
      if (target === isOpen) {
        return;
      }
      isOpen = target;
      panel.setOpen(isOpen);
      renderButtonState();

      if (isOpen) {
        panel.focusInitial();
      } else if (restoreFocus && isVisible) {
        button.focus();
      }
    }

    function handleButtonClick() {
      setOpen(!isOpen);
    }

    function handleDocumentKeydown(event) {
      if (event.key === "Escape" && isOpen) {
        event.stopPropagation();
        setOpen(false, { restoreFocus: true });
      }
    }

    button.addEventListener("click", handleButtonClick);
    doc.addEventListener("keydown", handleDocumentKeydown, true);

    if (doc.body) {
      doc.body.appendChild(host);
    } else {
      doc.documentElement.appendChild(host);
    }

    return {
      setVisible(visible) {
        isVisible = Boolean(visible);
        wrap.setAttribute("data-visible", String(isVisible));
        wrap.setAttribute("aria-hidden", String(!isVisible));
        button.tabIndex = isVisible ? 0 : -1;

        if (!isVisible && isOpen) {
          setOpen(false);
        }
      },

      setPanelStatus(nextState) {
        panel.setStatus(nextState);
      },

      destroy() {
        button.removeEventListener("click", handleButtonClick);
        doc.removeEventListener("keydown", handleDocumentKeydown, true);
        host.remove();
      },
    };
  }

  globalScope.TeleICUFloatingButton = Object.freeze({
    createFloatingButton,
  });
})(globalThis);
