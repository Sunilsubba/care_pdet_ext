/**
 * Floating, draggable animated green pixel-heart button (UI layer).
 *
 * Renders ONLY the original Care-inspired 5-segment pixel-heart SVG inside a
 * closed Shadow DOM host (no container, border, circle, or decorative chrome).
 *
 * Features:
 * - Free pointer-based dragging anywhere inside the visible viewport
 * - Viewport clamping on drag, window resize, and browser zoom changes
 * - Strict drag-vs-click separation (dragging never triggers ADT retrieval)
 * - Hover enlargement, green pixel glow, staggered pixel lighting, and
 *   "ADT Data Viewer" tooltip
 * - Click plays the flowing pixel wave and toggles the ADT Data Viewer panel
 * - Position persistence via `chrome.storage.local` (coordinates only — zero
 *   patient data, URLs, or tokens stored)
 */
(function initTeleICUFloatingButton(globalScope) {
  "use strict";

  const HOST_ID = "teleicu-assistant-fab-host";
  const PANEL_ID = "teleicu-assistant-floating-panel";
  const POSITION_STORAGE_KEY = "icuAdtHeartPosition";
  const DRAG_THRESHOLD_PX = 5;
  const VIEWPORT_MARGIN_PX = 12;
  const DEFAULT_EDGE_OFFSET_PX = 24;
  const PANEL_GAP_PX = 12;
  const WAVE_DURATION_MS = 1900;

  const HEART_PATHS = Object.freeze([
    {
      cls: "pixel p1",
      d: "M132.2,70.64h45.15v52.68h-45.15c-4.15,0-7.53-3.37-7.53-7.53v-37.63c0-4.15,3.37-7.53,7.53-7.53Z",
      transform: "translate(248 -54.03) rotate(90)",
      fill: "url(#icu-care-b)",
    },
    {
      cls: "pixel p2",
      d: "M237.56,70.64h45.15v52.68h-45.15c-4.15,0-7.53-3.37-7.53-7.53v-37.63c0-4.15,3.37-7.53,7.53-7.53Z",
      transform: "translate(353.36 -159.39) rotate(90)",
      fill: "url(#icu-care-c)",
    },
    {
      cls: "pixel p3",
      d: "M230.03,176v-52.68h-52.68v52.68h-52.68v45.15c0,4.16,3.37,7.53,7.53,7.53h45.15v45.15c0,4.16,3.37,7.53,7.53,7.53h37.63c4.16,0,7.53-3.37,7.53-7.53v-45.15h45.15c4.16,0,7.53-3.37,7.53-7.53v-45.15h-52.68Z",
      transform: null,
      fill: "url(#icu-care-d)",
    },
    {
      cls: "pixel p4",
      d: "M290.24,123.32h37.63c4.15,0,7.53,3.37,7.53,7.53v45.15h-52.68v-45.15c0-4.15,3.37-7.53,7.53-7.53Z",
      transform: "translate(458.71 -159.39) rotate(90)",
      fill: "url(#icu-care-e)",
    },
    {
      cls: "pixel p5",
      d: "M72,123.32h52.68v45.15c0,4.15-3.37,7.53-7.53,7.53h-37.63c-4.15,0-7.53-3.37-7.53-7.53v-45.15h0Z",
      transform: "translate(248 51.32) rotate(90)",
      fill: "url(#icu-care-f)",
    },
  ]);

  const BUTTON_STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483640;
      pointer-events: none;
      font-family: "Figtree Variable", Figtree, system-ui, -apple-system, sans-serif;
      color-scheme: light;
    }

    .fab-anchor {
      position: fixed;
      left: 0;
      top: 0;
      width: 64px;
      height: 64px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transform: scale(0.9);
      pointer-events: none;
      transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
      will-change: left, top;
    }

    .fab-anchor[data-visible="true"] {
      opacity: 1;
      transform: scale(1);
      pointer-events: auto;
    }

    .fab-button {
      width: 100%;
      height: 100%;
      padding: 0;
      margin: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      display: grid;
      place-items: center;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      -webkit-tap-highlight-color: transparent;
      transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), filter 180ms ease;
      filter: drop-shadow(0 3px 6px rgba(6, 95, 70, 0.18));
    }

    .fab-button:hover {
      transform: scale(1.09);
      filter:
        drop-shadow(0 0 8px rgba(52, 211, 153, 0.55))
        drop-shadow(0 4px 12px rgba(6, 95, 70, 0.28));
    }

    .fab-anchor[data-open="true"] .fab-button {
      filter:
        drop-shadow(0 0 10px rgba(52, 211, 153, 0.65))
        drop-shadow(0 4px 12px rgba(6, 95, 70, 0.3));
    }

    .fab-anchor[data-dragging="true"] .fab-button {
      cursor: grabbing;
      transform: scale(1.06);
      transition: filter 120ms ease;
      filter:
        drop-shadow(0 0 10px rgba(52, 211, 153, 0.5))
        drop-shadow(0 8px 18px rgba(6, 95, 70, 0.26));
    }

    .fab-button:focus-visible {
      outline: 2px solid #059669;
      outline-offset: 4px;
      border-radius: 10px;
    }

    .pixel-heart {
      width: 100%;
      height: 100%;
      display: block;
      overflow: visible;
      pointer-events: none;
    }

    .pixel {
      animation: icu-pixel-breathe 2.4s ease-in-out infinite;
    }
    .p1 { animation-delay: 0s; }
    .p2 { animation-delay: 0.16s; }
    .p3 { animation-delay: 0.32s; }
    .p4 { animation-delay: 0.48s; }
    .p5 { animation-delay: 0.64s; }

    .fab-button:hover .pixel {
      animation-name: icu-pixel-hover;
      animation-duration: 1.05s;
    }
    .fab-button:hover .p1 { animation-delay: 0s; }
    .fab-button:hover .p2 { animation-delay: 0.12s; }
    .fab-button:hover .p3 { animation-delay: 0.24s; }
    .fab-button:hover .p4 { animation-delay: 0.36s; }
    .fab-button:hover .p5 { animation-delay: 0.48s; }

    .fab-button:active .pixel {
      animation-duration: 0.45s;
    }

    .fab-button.running .pixel {
      animation-name: icu-pixel-wave;
      animation-duration: 0.85s;
    }
    .fab-button.running .p1 { animation-delay: 0s; }
    .fab-button.running .p2 { animation-delay: 0.11s; }
    .fab-button.running .p3 { animation-delay: 0.22s; }
    .fab-button.running .p4 { animation-delay: 0.33s; }
    .fab-button.running .p5 { animation-delay: 0.44s; }

    .fab-tooltip {
      position: absolute;
      top: 50%;
      right: calc(100% + 10px);
      transform: translateY(-50%) translateX(4px);
      padding: 5px 9px;
      border-radius: 7px;
      background: #0a0a0a;
      color: #fafafa;
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.25;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
      transition: opacity 130ms ease, transform 130ms ease;
    }

    .fab-anchor[data-tooltip-side="right"] .fab-tooltip {
      right: auto;
      left: calc(100% + 10px);
      transform: translateY(-50%) translateX(-4px);
    }

    .fab-anchor[data-visible="true"][data-open="false"][data-dragging="false"]:hover .fab-tooltip,
    .fab-anchor[data-visible="true"][data-open="false"][data-dragging="false"]:focus-within .fab-tooltip {
      opacity: 1;
      transform: translateY(-50%) translateX(0);
    }

    @keyframes icu-pixel-breathe {
      0%, 100% { filter: brightness(1); opacity: 1; }
      50% { filter: brightness(1.18); opacity: 0.94; }
    }

    @keyframes icu-pixel-hover {
      0%, 100% { filter: brightness(1); opacity: 1; }
      50% { filter: brightness(1.36); opacity: 0.92; }
    }

    @keyframes icu-pixel-wave {
      0%, 100% { filter: brightness(1); opacity: 1; }
      50% { filter: brightness(1.48); opacity: 0.88; }
    }

    @media (max-width: 640px) {
      .fab-anchor {
        width: 56px;
        height: 56px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .fab-anchor,
      .fab-button,
      .fab-tooltip {
        transition: none;
      }
      .pixel {
        animation: none !important;
      }
    }
  `;

  function createGradient(doc, svgNS, id, attrs, stops) {
    const grad = doc.createElementNS(svgNS, "linearGradient");
    grad.setAttribute("id", id);
    Object.keys(attrs).forEach((key) => grad.setAttribute(key, attrs[key]));
    stops.forEach(([offset, color]) => {
      const stop = doc.createElementNS(svgNS, "stop");
      stop.setAttribute("offset", offset);
      stop.setAttribute("stop-color", color);
      grad.appendChild(stop);
    });
    return grad;
  }

  function createPixelHeartSvg(doc) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "pixel-heart");
    svg.setAttribute("viewBox", "0 0 128 128");
    svg.setAttribute("aria-hidden", "true");

    const defs = doc.createElementNS(svgNS, "defs");
    const lightStops = [
      ["0", "#6dbf86"],
      ["1", "#499d65"],
    ];
    defs.appendChild(
      createGradient(
        doc,
        svgNS,
        "icu-care-b",
        {
          x1: "128.66",
          y1: "74.61",
          x2: "171.8",
          y2: "122.24",
          gradientTransform: "translate(54.03 248) rotate(-90)",
          gradientUnits: "userSpaceOnUse",
        },
        lightStops
      )
    );
    defs.appendChild(
      createGradient(
        doc,
        svgNS,
        "icu-care-c",
        {
          x1: "236.61",
          y1: "79.43",
          x2: "275.9",
          y2: "118.71",
          gradientTransform: "translate(159.39 353.36) rotate(-90)",
          gradientUnits: "userSpaceOnUse",
        },
        lightStops
      )
    );
    defs.appendChild(
      createGradient(
        doc,
        svgNS,
        "icu-care-d",
        {
          x1: "184.86",
          y1: "130.19",
          x2: "225.76",
          y2: "279.79",
          gradientUnits: "userSpaceOnUse",
        },
        [
          ["0", "#498e59"],
          ["1", "#093a12"],
        ]
      )
    );
    defs.appendChild(
      createGradient(
        doc,
        svgNS,
        "icu-care-e",
        {
          x1: "293.12",
          y1: "123.42",
          x2: "318.33",
          y2: "169.36",
          gradientTransform: "translate(159.39 458.71) rotate(-90)",
          gradientUnits: "userSpaceOnUse",
        },
        lightStops
      )
    );
    defs.appendChild(
      createGradient(
        doc,
        svgNS,
        "icu-care-f",
        {
          x1: "85.26",
          y1: "128.19",
          x2: "110.48",
          y2: "164.61",
          gradientTransform: "translate(-51.32 248) rotate(-90)",
          gradientUnits: "userSpaceOnUse",
        },
        lightStops
      )
    );

    const group = doc.createElementNS(svgNS, "g");
    group.setAttribute("transform", "translate(64 64) scale(0.355) translate(-203.7 -176)");

    HEART_PATHS.forEach(({ cls, d, transform, fill }) => {
      const path = doc.createElementNS(svgNS, "path");
      path.setAttribute("class", cls);
      path.setAttribute("d", d);
      if (transform) {
        path.setAttribute("transform", transform);
      }
      path.setAttribute("fill", fill);
      group.appendChild(path);
    });

    svg.appendChild(defs);
    svg.appendChild(group);
    return svg;
  }

  function getViewportSize() {
    const vv = globalScope.visualViewport;
    if (vv && Number.isFinite(vv.width) && Number.isFinite(vv.height)) {
      return {
        width: Math.max(0, Math.round(vv.width)),
        height: Math.max(0, Math.round(vv.height)),
      };
    }
    return {
      width: globalScope.innerWidth || globalScope.document?.documentElement?.clientWidth || 1024,
      height: globalScope.innerHeight || globalScope.document?.documentElement?.clientHeight || 768,
    };
  }

  function getButtonSize(viewportWidth) {
    return viewportWidth <= 640 ? 56 : 64;
  }

  function clampPosition(x, y, size, viewport) {
    const maxX = Math.max(VIEWPORT_MARGIN_PX, viewport.width - size - VIEWPORT_MARGIN_PX);
    const maxY = Math.max(VIEWPORT_MARGIN_PX, viewport.height - size - VIEWPORT_MARGIN_PX);
    return {
      x: Math.round(Math.min(Math.max(VIEWPORT_MARGIN_PX, x), maxX)),
      y: Math.round(Math.min(Math.max(VIEWPORT_MARGIN_PX, y), maxY)),
    };
  }

  function getDefaultPosition(size, viewport) {
    return clampPosition(
      viewport.width - size - DEFAULT_EDGE_OFFSET_PX,
      viewport.height - size - DEFAULT_EDGE_OFFSET_PX,
      size,
      viewport
    );
  }

  function readStoredPosition() {
    return new Promise((resolve) => {
      try {
        const area = globalScope.chrome?.storage?.local;
        if (!area || typeof area.get !== "function") {
          resolve(null);
          return;
        }
        area.get([POSITION_STORAGE_KEY], (result) => {
          if (globalScope.chrome?.runtime?.lastError) {
            resolve(null);
            return;
          }
          const saved = result?.[POSITION_STORAGE_KEY];
          if (
            saved &&
            typeof saved.x === "number" &&
            Number.isFinite(saved.x) &&
            typeof saved.y === "number" &&
            Number.isFinite(saved.y)
          ) {
            resolve({ x: saved.x, y: saved.y });
            return;
          }
          resolve(null);
        });
      } catch (_err) {
        resolve(null);
      }
    });
  }

  function saveStoredPosition(pos) {
    try {
      const area = globalScope.chrome?.storage?.local;
      if (!area || typeof area.set !== "function") {
        return;
      }
      area.set({
        [POSITION_STORAGE_KEY]: { x: Math.round(pos.x), y: Math.round(pos.y) },
      });
    } catch (_err) {
      // Ignore storage failures silently (never breaks the UI).
    }
  }

  function createFloatingButton({
    onOpen,
    onMonthChange,
    onVisibleRowsChange,
  } = {}) {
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
    let isDestroyed = false;
    let waveTimerId = null;

    let viewport = getViewportSize();
    let currentSize = getButtonSize(viewport.width);
    let currentPos = getDefaultPosition(currentSize, viewport);

    // Drag state
    let pointerId = null;
    let dragStartClientX = 0;
    let dragStartClientY = 0;
    let dragStartPosX = 0;
    let dragStartPosY = 0;
    let hasMovedBeyondThreshold = false;
    let suppressNextClick = false;
    let suppressResetTimerId = null;

    const panel = panelModule.createWorkspacePanel({
      panelId: PANEL_ID,
      onClose: () => setOpen(false, { restoreFocus: true }),
      onMonthChange,
      onVisibleRowsChange,
    });

    const anchor = doc.createElement("div");
    anchor.className = "fab-anchor";
    anchor.setAttribute("data-visible", "false");
    anchor.setAttribute("data-open", "false");
    anchor.setAttribute("data-dragging", "false");
    anchor.setAttribute("data-tooltip-side", "left");
    anchor.setAttribute("aria-hidden", "true");

    const tooltip = doc.createElement("span");
    tooltip.className = "fab-tooltip";
    tooltip.id = "teleicu-fab-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.textContent = "ADT Data Viewer";

    const button = doc.createElement("button");
    button.type = "button";
    button.className = "fab-button";
    button.setAttribute("aria-label", "Open ADT Data Viewer");
    button.setAttribute("aria-describedby", tooltip.id);
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", PANEL_ID);
    button.tabIndex = -1;
    button.appendChild(createPixelHeartSvg(doc));

    anchor.appendChild(tooltip);
    anchor.appendChild(button);

    shadow.appendChild(styleEl);
    shadow.appendChild(panel.element);
    shadow.appendChild(anchor);

    function positionPanelNearHeart() {
      const panelEl = panel.element;
      const vp = viewport;
      const panelWidth = Math.min(760, Math.max(280, vp.width - 32));
      const measuredHeight = panelEl.offsetHeight || Math.min(640, vp.height - 96);

      // Horizontal alignment: align right edge when heart is on right half.
      const heartCenterX = currentPos.x + currentSize / 2;
      const alignRight = heartCenterX >= vp.width / 2;
      let panelLeft = alignRight
        ? currentPos.x + currentSize - panelWidth
        : currentPos.x;
      panelLeft = Math.min(
        Math.max(16, panelLeft),
        Math.max(16, vp.width - panelWidth - 16)
      );

      // Vertical placement: prefer opening above heart if space permits.
      const spaceAbove = currentPos.y - PANEL_GAP_PX - 16;
      const spaceBelow = vp.height - (currentPos.y + currentSize) - PANEL_GAP_PX - 16;
      const openAbove = spaceAbove >= Math.min(measuredHeight, 360) || spaceAbove >= spaceBelow;

      let panelTop;
      let maxPanelHeight;
      if (openAbove) {
        maxPanelHeight = Math.max(220, Math.min(680, spaceAbove));
        const effectiveHeight = Math.min(measuredHeight, maxPanelHeight);
        panelTop = Math.max(16, currentPos.y - PANEL_GAP_PX - effectiveHeight);
      } else {
        maxPanelHeight = Math.max(220, Math.min(680, spaceBelow));
        panelTop = Math.min(
          vp.height - 16 - maxPanelHeight,
          currentPos.y + currentSize + PANEL_GAP_PX
        );
        panelTop = Math.max(16, panelTop);
      }

      panelEl.style.left = `${Math.round(panelLeft)}px`;
      panelEl.style.top = `${Math.round(panelTop)}px`;
      panelEl.style.right = "auto";
      panelEl.style.bottom = "auto";
      panelEl.style.maxHeight = `${Math.round(maxPanelHeight)}px`;
      panelEl.style.transformOrigin = `${openAbove ? "bottom" : "top"} ${alignRight ? "right" : "left"}`;
    }

    function applyPosition(pos, { clamp = true } = {}) {
      viewport = getViewportSize();
      currentSize = getButtonSize(viewport.width);
      currentPos = clamp ? clampPosition(pos.x, pos.y, currentSize, viewport) : pos;

      anchor.style.left = `${currentPos.x}px`;
      anchor.style.top = `${currentPos.y}px`;
      anchor.setAttribute(
        "data-tooltip-side",
        currentPos.x < 170 ? "right" : "left"
      );

      if (isOpen) {
        positionPanelNearHeart();
      }
    }

    function triggerPixelWave() {
      button.classList.remove("running");
      // Force reflow so rapid clicks restart the wave cleanly.
      void button.offsetWidth;
      button.classList.add("running");
      if (waveTimerId != null) {
        globalScope.clearTimeout(waveTimerId);
      }
      waveTimerId = globalScope.setTimeout(() => {
        waveTimerId = null;
        button.classList.remove("running");
      }, WAVE_DURATION_MS);
    }

    function renderButtonState() {
      anchor.setAttribute("data-open", String(isOpen));
      button.setAttribute("aria-expanded", String(isOpen));
      button.setAttribute(
        "aria-label",
        isOpen ? "Close ADT Data Viewer" : "Open ADT Data Viewer"
      );
    }

    function setOpen(nextOpen, { restoreFocus = false } = {}) {
      const target = Boolean(nextOpen) && isVisible;
      if (target === isOpen) {
        return;
      }
      isOpen = target;
      if (isOpen) {
        positionPanelNearHeart();
      }
      panel.setOpen(isOpen);
      renderButtonState();

      if (isOpen) {
        globalScope.requestAnimationFrame?.(() => {
          if (isOpen && !isDestroyed) {
            positionPanelNearHeart();
          }
        });
        panel.focusInitial();
        if (typeof onOpen === "function") {
          onOpen();
        }
      } else if (restoreFocus && isVisible) {
        button.focus();
      }
    }

    function clearDragSuppressionLater() {
      if (suppressResetTimerId != null) {
        globalScope.clearTimeout(suppressResetTimerId);
      }
      suppressResetTimerId = globalScope.setTimeout(() => {
        suppressResetTimerId = null;
        suppressNextClick = false;
      }, 200);
    }

    function handlePointerDown(event) {
      if (event.button !== 0 || !isVisible) {
        return;
      }
      pointerId = event.pointerId;
      dragStartClientX = event.clientX;
      dragStartClientY = event.clientY;
      dragStartPosX = currentPos.x;
      dragStartPosY = currentPos.y;
      hasMovedBeyondThreshold = false;
      suppressNextClick = false;

      if (typeof button.setPointerCapture === "function") {
        try {
          button.setPointerCapture(pointerId);
        } catch (_err) {
          // Safe to continue without capture.
        }
      }
    }

    function handlePointerMove(event) {
      if (pointerId == null || event.pointerId !== pointerId) {
        return;
      }
      const dx = event.clientX - dragStartClientX;
      const dy = event.clientY - dragStartClientY;

      if (!hasMovedBeyondThreshold) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
          return;
        }
        hasMovedBeyondThreshold = true;
        anchor.setAttribute("data-dragging", "true");
      }

      event.preventDefault();
      applyPosition({ x: dragStartPosX + dx, y: dragStartPosY + dy });
    }

    function finishPointerInteraction(event) {
      if (pointerId == null || event.pointerId !== pointerId) {
        return;
      }
      const activePointerId = pointerId;
      pointerId = null;

      if (typeof button.releasePointerCapture === "function") {
        try {
          if (button.hasPointerCapture?.(activePointerId)) {
            button.releasePointerCapture(activePointerId);
          }
        } catch (_err) {
          // Ignore release errors.
        }
      }

      if (hasMovedBeyondThreshold) {
        hasMovedBeyondThreshold = false;
        suppressNextClick = true;
        anchor.setAttribute("data-dragging", "false");
        saveStoredPosition(currentPos);
        clearDragSuppressionLater();
      }
    }

    function handleButtonClick(event) {
      // Ignore synthetic click immediately following a drag gesture.
      if (suppressNextClick) {
        suppressNextClick = false;
        if (suppressResetTimerId != null) {
          globalScope.clearTimeout(suppressResetTimerId);
          suppressResetTimerId = null;
        }
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      triggerPixelWave();
      setOpen(!isOpen);
    }

    function handleDocumentKeydown(event) {
      if (event.key === "Escape" && isOpen) {
        event.stopPropagation();
        setOpen(false, { restoreFocus: true });
      }
    }

    function handleViewportChange() {
      applyPosition(currentPos);
    }

    button.addEventListener("pointerdown", handlePointerDown);
    button.addEventListener("pointermove", handlePointerMove);
    button.addEventListener("pointerup", finishPointerInteraction);
    button.addEventListener("pointercancel", finishPointerInteraction);
    button.addEventListener("click", handleButtonClick);
    doc.addEventListener("keydown", handleDocumentKeydown, true);
    globalScope.addEventListener("resize", handleViewportChange, { passive: true });
    globalScope.visualViewport?.addEventListener("resize", handleViewportChange, { passive: true });

    applyPosition(currentPos);

    if (doc.body) {
      doc.body.appendChild(host);
    } else {
      doc.documentElement.appendChild(host);
    }

    // Restore persisted user position asynchronously (clamped to current viewport).
    readStoredPosition().then((saved) => {
      if (!isDestroyed && saved && pointerId == null) {
        applyPosition(saved);
      }
    });

    return {
      setVisible(visible) {
        isVisible = Boolean(visible);
        anchor.setAttribute("data-visible", String(isVisible));
        anchor.setAttribute("aria-hidden", String(!isVisible));
        button.tabIndex = isVisible ? 0 : -1;

        if (!isVisible && isOpen) {
          setOpen(false);
        }
      },

      setPanelStatus(nextState) {
        panel.setStatus(nextState);
        if (isOpen) {
          globalScope.requestAnimationFrame?.(() => {
            if (isOpen && !isDestroyed) {
              positionPanelNearHeart();
            }
          });
        }
      },

      getSelectedMonth() {
        return panel.getSelectedMonth();
      },

      destroy() {
        isDestroyed = true;
        if (waveTimerId != null) {
          globalScope.clearTimeout(waveTimerId);
          waveTimerId = null;
        }
        if (suppressResetTimerId != null) {
          globalScope.clearTimeout(suppressResetTimerId);
          suppressResetTimerId = null;
        }
        button.removeEventListener("pointerdown", handlePointerDown);
        button.removeEventListener("pointermove", handlePointerMove);
        button.removeEventListener("pointerup", finishPointerInteraction);
        button.removeEventListener("pointercancel", finishPointerInteraction);
        button.removeEventListener("click", handleButtonClick);
        doc.removeEventListener("keydown", handleDocumentKeydown, true);
        globalScope.removeEventListener("resize", handleViewportChange);
        globalScope.visualViewport?.removeEventListener("resize", handleViewportChange);
        host.remove();
      },
    };
  }

  globalScope.TeleICUFloatingButton = Object.freeze({
    POSITION_STORAGE_KEY,
    DRAG_THRESHOLD_PX,
    clampPosition,
    createFloatingButton,
  });
})(globalThis);
