/**
 * Floating hover-over ICU ADT Data dashboard (UI layer).
 *
 * Renders strictly inside a closed Shadow DOM so styles never collide with the
 * Care / TeleICU frontend stylesheet:
 *   1. Header with status badge and close button
 *   2. Month filter at the top
 *   3. Total Admissions | Total Discharges cards side by side
 *   4. Discharge Reason Analysis horizontal bar chart
 *   5. Patient Details table with search, column sorting, and pagination
 */
(function initTeleICUFloatingPanel(globalScope) {
  "use strict";

  const COLUMNS = Object.freeze([
    { key: "patientName", label: "Patient Name" },
    { key: "age", label: "Age" },
    { key: "gender", label: "Gender" },
    { key: "diagnosis", label: "Diagnosis" },
    { key: "admissionDate", label: "Admission Date" },
    { key: "dischargeDate", label: "Discharge Date" },
    { key: "dischargeReason", label: "Discharge Reason" },
  ]);

  const PAGE_SIZE = 8;

  const PANEL_STYLES = `
    .fab-panel {
      position: fixed;
      right: 24px;
      bottom: 84px;
      width: min(760px, calc(100vw - 32px));
      max-height: min(680px, calc(100vh - 108px));
      display: flex;
      flex-direction: column;
      border: 1px solid #e5e5e5;
      border-radius: 14px;
      background: #ffffff;
      color: #0a0a0a;
      box-shadow:
        0 20px 50px rgba(10, 10, 10, 0.16),
        0 4px 14px rgba(6, 95, 70, 0.08);
      overflow: hidden;
      opacity: 0;
      transform: translateY(10px) scale(0.98);
      transform-origin: bottom right;
      pointer-events: none;
      transition:
        opacity 160ms ease,
        transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
      font-family: "Figtree Variable", Figtree, system-ui, -apple-system, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      text-align: left;
    }

    .fab-panel[data-open="true"] {
      opacity: 1;
      transform: translateY(0) scale(1);
      pointer-events: auto;
    }

    .fab-panel *,
    .fab-panel *::before,
    .fab-panel *::after {
      box-sizing: border-box;
    }

    .fab-panel [hidden] {
      display: none;
    }

    .fp-header {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 13px 16px;
      border-bottom: 1px solid #e5e5e5;
      background: #ffffff;
    }

    .fp-brand-mark {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      user-select: none;
    }

    .fp-brand-mark svg {
      width: 100%;
      height: 100%;
      display: block;
    }

    .fp-title {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: 15px;
      font-weight: 650;
      letter-spacing: -0.015em;
      color: #0a0a0a;
    }

    .fp-chip {
      padding: 3px 9px;
      border-radius: 999px;
      background: #f5f5f5;
      border: 1px solid #e5e5e5;
      color: #404040;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }

    .fp-chip[data-tone="ok"] {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #065f46;
    }

    .fp-chip[data-tone="error"] {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }

    .fp-btn-refresh {
      padding: 5px 10px;
      border: 1px solid #d1fae5;
      border-radius: 7px;
      background: #ecfdf5;
      color: #065f46;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 120ms ease, border-color 120ms ease;
    }

    .fp-btn-refresh:hover:not(:disabled) {
      background: #d1fae5;
      border-color: #a7f3d0;
    }

    .fp-btn-refresh:disabled {
      opacity: 0.65;
      cursor: wait;
    }

    .fp-icon-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: 7px;
      background: transparent;
      color: #525252;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
    }

    .fp-icon-btn:hover:not(:disabled) {
      background: #f5f5f5;
      color: #0a0a0a;
      border-color: #e5e5e5;
    }

    .fp-icon-btn:focus-visible,
    .fp-btn-refresh:focus-visible,
    .fp-select:focus-visible,
    .fp-search:focus-visible,
    .fp-sort-btn:focus-visible,
    .fp-page-btn:focus-visible {
      outline: 2px solid #059669;
      outline-offset: 2px;
    }

    .fp-body {
      flex: 1;
      overflow-y: auto;
      padding: 15px 16px 16px;
      overscroll-behavior: contain;
    }

    .fp-banner {
      margin: 0 0 12px;
      padding: 9px 11px;
      border-radius: 8px;
      font-size: 12px;
      line-height: 1.4;
      border: 1px solid #e5e5e5;
      background: #fafafa;
      color: #404040;
    }

    .fp-banner[data-tone="error"] {
      border-color: #fecaca;
      background: #fef2f2;
      color: #991b1b;
    }

    .fp-banner[data-tone="info"] {
      border-color: #d1fae5;
      background: #ecfdf5;
      color: #065f46;
    }

    .fp-banner[data-tone="warn"] {
      border-color: #fde68a;
      background: #fffbeb;
      color: #92400e;
    }

    .fp-filter-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
      padding-bottom: 12px;
      border-bottom: 1px solid #f0f0f0;
    }

    .fp-filter-label {
      font-size: 12px;
      font-weight: 600;
      color: #525252;
      white-space: nowrap;
    }

    .fp-select {
      min-width: 170px;
      padding: 7px 10px;
      border: 1px solid #e5e5e5;
      border-radius: 8px;
      background: #fafafa;
      color: #0a0a0a;
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }

    .fp-select:hover {
      background: #f5f5f5;
      border-color: #d4d4d4;
    }

    .fp-metrics-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }

    .fp-metric {
      padding: 13px 14px;
      border: 1px solid #e5e5e5;
      border-radius: 10px;
      background: #fafafa;
    }

    .fp-metric-label {
      margin: 0 0 6px;
      font-size: 12px;
      font-weight: 500;
      color: #525252;
    }

    .fp-metric-value {
      margin: 0 0 4px;
      font-size: 26px;
      font-weight: 650;
      line-height: 1.1;
      letter-spacing: -0.02em;
      color: #0a0a0a;
      font-variant-numeric: tabular-nums;
    }

    .fp-metric-sub {
      margin: 0;
      font-size: 12px;
      color: #525252;
    }

    .fp-section {
      padding-top: 14px;
      border-top: 1px solid #e5e5e5;
      margin-top: 14px;
    }

    .fp-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }

    .fp-section-title {
      margin: 0;
      font-size: 14px;
      font-weight: 650;
      letter-spacing: -0.01em;
      color: #0a0a0a;
    }

    .fp-muted-note {
      margin: 0;
      font-size: 12px;
      color: #525252;
    }

    .fp-chart {
      display: grid;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .fp-chart-row {
      display: grid;
      grid-template-columns: minmax(110px, 160px) 1fr auto;
      align-items: center;
      gap: 10px;
      font-size: 12px;
    }

    .fp-chart-label {
      color: #0a0a0a;
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-chart-track {
      height: 10px;
      border-radius: 999px;
      background: #f5f5f5;
      overflow: hidden;
    }

    .fp-chart-bar {
      height: 100%;
      border-radius: 999px;
      background: #065f46;
      min-width: 4px;
      transition: width 220ms ease;
    }

    .fp-chart-stat {
      color: #404040;
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .fp-toolbar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }

    .fp-search {
      flex: 1;
      min-width: 0;
      padding: 7px 10px;
      border: 1px solid #e5e5e5;
      border-radius: 8px;
      background: #fafafa;
      color: #0a0a0a;
      font: inherit;
      font-size: 12px;
    }

    .fp-search::placeholder {
      color: #737373;
    }

    .fp-table-wrap {
      overflow-x: auto;
      border: 1px solid #e5e5e5;
      border-radius: 10px;
      background: #ffffff;
    }

    .fp-table {
      width: 100%;
      min-width: 640px;
      border-collapse: collapse;
      font-size: 12px;
      text-align: left;
    }

    .fp-table th {
      padding: 0;
      background: #fafafa;
      border-bottom: 1px solid #e5e5e5;
      white-space: nowrap;
    }

    .fp-sort-btn {
      width: 100%;
      padding: 9px 10px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 0;
      background: transparent;
      color: #525252;
      font: inherit;
      font-size: 11px;
      font-weight: 650;
      text-align: left;
      cursor: pointer;
    }

    .fp-sort-btn:hover {
      color: #0a0a0a;
      background: #f5f5f5;
    }

    .fp-sort-ind {
      font-size: 9px;
      color: #065f46;
      min-width: 9px;
    }

    .fp-table td {
      padding: 9px 10px;
      border-top: 1px solid #f0f0f0;
      color: #0a0a0a;
      vertical-align: top;
      font-variant-numeric: tabular-nums;
    }

    .fp-table tbody tr:first-child td {
      border-top: 0;
    }

    .fp-table-empty {
      padding: 18px 12px;
      color: #525252;
      text-align: center;
    }

    .fp-pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 10px;
      font-size: 11px;
      color: #525252;
    }

    .fp-page-controls {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .fp-page-btn {
      padding: 4px 10px;
      border: 1px solid #e5e5e5;
      border-radius: 7px;
      background: #ffffff;
      color: #0a0a0a;
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }

    .fp-page-btn:hover:not(:disabled) {
      background: #f5f5f5;
    }

    .fp-page-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .fp-footer {
      padding-top: 12px;
      color: #525252;
      font-size: 11px;
      text-align: center;
    }

    @media (max-width: 640px) {
      .fab-panel {
        right: 16px;
        bottom: 72px;
        width: calc(100vw - 32px);
        max-height: calc(100vh - 92px);
      }

      .fp-filter-row {
        flex-wrap: wrap;
      }

      .fp-select {
        width: 100%;
      }

      .fp-chart-row {
        grid-template-columns: 100px 1fr auto;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .fab-panel,
      .fp-icon-btn,
      .fp-btn-refresh,
      .fp-chart-bar {
        transition: none;
      }
    }
  `;

  function createIconSvg(doc, pathData) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const path = doc.createElementNS(svgNS, "path");
    path.setAttribute("d", pathData);
    svg.appendChild(path);
    return svg;
  }

  function createCareLogoSvg(doc) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 128 128");
    svg.setAttribute("aria-hidden", "true");

    const addGrad = (id, attrs, stops) => {
      const grad = doc.createElementNS(svgNS, "linearGradient");
      grad.setAttribute("id", id);
      Object.keys(attrs).forEach((k) => grad.setAttribute(k, attrs[k]));
      stops.forEach(([offset, color]) => {
        const stop = doc.createElementNS(svgNS, "stop");
        stop.setAttribute("offset", offset);
        stop.setAttribute("stop-color", color);
        grad.appendChild(stop);
      });
      return grad;
    };

    const defs = doc.createElementNS(svgNS, "defs");
    const lightStops = [
      ["0", "#6dbf86"],
      ["1", "#499d65"],
    ];
    defs.appendChild(addGrad("fp-care-b", { x1: "128.66", y1: "74.61", x2: "171.8", y2: "122.24", gradientTransform: "translate(54.03 248) rotate(-90)", gradientUnits: "userSpaceOnUse" }, lightStops));
    defs.appendChild(addGrad("fp-care-c", { x1: "236.61", y1: "79.43", x2: "275.9", y2: "118.71", gradientTransform: "translate(159.39 353.36) rotate(-90)", gradientUnits: "userSpaceOnUse" }, lightStops));
    defs.appendChild(addGrad("fp-care-d", { x1: "184.86", y1: "130.19", x2: "225.76", y2: "279.79", gradientUnits: "userSpaceOnUse" }, [["0", "#498e59"], ["1", "#093a12"]]));
    defs.appendChild(addGrad("fp-care-e", { x1: "293.12", y1: "123.42", x2: "318.33", y2: "169.36", gradientTransform: "translate(159.39 458.71) rotate(-90)", gradientUnits: "userSpaceOnUse" }, lightStops));
    defs.appendChild(addGrad("fp-care-f", { x1: "85.26", y1: "128.19", x2: "110.48", y2: "164.61", gradientTransform: "translate(-51.32 248) rotate(-90)", gradientUnits: "userSpaceOnUse" }, lightStops));

    const g = doc.createElementNS(svgNS, "g");
    g.setAttribute("transform", "translate(64 64) scale(0.42) translate(-203.7 -176)");

    [
      ["M132.2,70.64h45.15v52.68h-45.15c-4.15,0-7.53-3.37-7.53-7.53v-37.63c0-4.15,3.37-7.53,7.53-7.53Z", "translate(248 -54.03) rotate(90)", "url(#fp-care-b)"],
      ["M237.56,70.64h45.15v52.68h-45.15c-4.15,0-7.53-3.37-7.53-7.53v-37.63c0-4.15,3.37-7.53,7.53-7.53Z", "translate(353.36 -159.39) rotate(90)", "url(#fp-care-c)"],
      ["M230.03,176v-52.68h-52.68v52.68h-52.68v45.15c0,4.16,3.37,7.53,7.53,7.53h45.15v45.15c0,4.16,3.37,7.53,7.53,7.53h37.63c4.16,0,7.53-3.37,7.53-7.53v-45.15h45.15c4.16,0,7.53-3.37,7.53-7.53v-45.15h-52.68Z", null, "url(#fp-care-d)"],
      ["M290.24,123.32h37.63c4.15,0,7.53,3.37,7.53,7.53v45.15h-52.68v-45.15c0-4.15,3.37-7.53,7.53-7.53Z", "translate(458.71 -159.39) rotate(90)", "url(#fp-care-e)"],
      ["M72,123.32h52.68v45.15c0,4.15-3.37,7.53-7.53,7.53h-37.63c-4.15,0-7.53-3.37-7.53-7.53v-45.15h0Z", "translate(248 51.32) rotate(90)", "url(#fp-care-f)"],
    ].forEach(([d, transform, fill]) => {
      const path = doc.createElementNS(svgNS, "path");
      path.setAttribute("d", d);
      if (transform) {
        path.setAttribute("transform", transform);
      }
      path.setAttribute("fill", fill);
      g.appendChild(path);
    });

    svg.appendChild(defs);
    svg.appendChild(g);
    return svg;
  }

  function createEl(doc, tag, className, text) {
    const el = doc.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (text != null) {
      el.textContent = text;
    }
    return el;
  }

  function createWorkspacePanel({
    panelId,
    onClose,
    onMonthChange,
    onVisibleRowsChange,
  }) {
    const doc = globalScope.document;
    const analytics = globalScope.TeleICUAnalytics;
    if (!analytics) {
      throw new Error("TeleICUAnalytics module must be loaded first.");
    }

    const SEARCH_DEBOUNCE_MS = 150;
    const monthOptions = analytics.buildMonthOptions(12);
    let selectedMonth = monthOptions[0]?.value || "";
    let searchQuery = "";
    let searchTimerId = null;
    let sortBy = "admissionDate";
    let sortDir = "desc";
    let currentPage = 1;

    let cachedSummaryKey = null;
    let cachedSummaryRecords = null;
    let cachedSummary = null;

    let state = {
      status: "idle", // "idle" | "loading" | "connected" | "error"
      records: [],
      errorMessage: "",
      loadingMessage: "",
      truncated: false,
      pendingMappings: false,
    };

    const panel = doc.createElement("section");
    panel.id = panelId;
    panel.className = "fab-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "ICU ADT Data");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("data-open", "false");
    panel.setAttribute("aria-hidden", "true");

    // Header
    const header = createEl(doc, "header", "fp-header");
    const brandMark = createEl(doc, "div", "fp-brand-mark");
    brandMark.appendChild(createCareLogoSvg(doc));
    header.appendChild(brandMark);
    header.appendChild(createEl(doc, "h2", "fp-title", "ICU ADT Data"));

    const statusChip = createEl(doc, "span", "fp-chip", "Loading…");
    header.appendChild(statusChip);

    const closeBtn = createEl(doc, "button", "fp-icon-btn");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close ICU ADT Data");
    closeBtn.title = "Close (Esc)";
    closeBtn.appendChild(createIconSvg(doc, "M18 6L6 18 M6 6l12 12"));
    closeBtn.addEventListener("click", () => {
      if (typeof onClose === "function") {
        onClose();
      }
    });
    header.appendChild(closeBtn);

    // Body
    const body = createEl(doc, "div", "fp-body");

    const bannerEl = createEl(doc, "p", "fp-banner");
    bannerEl.setAttribute("role", "alert");
    bannerEl.hidden = true;
    body.appendChild(bannerEl);

    // 1. Month filter
    const filterRow = createEl(doc, "div", "fp-filter-row");
    const filterLabel = createEl(doc, "label", "fp-filter-label", "Filter by month");
    filterLabel.setAttribute("for", "teleicu-month-filter");

    const monthSelect = createEl(doc, "select", "fp-select");
    monthSelect.id = "teleicu-month-filter";
    monthSelect.setAttribute("aria-label", "Filter analytics by month");
    monthOptions.forEach((opt) => {
      const optionEl = doc.createElement("option");
      optionEl.value = opt.value;
      optionEl.textContent = opt.label;
      monthSelect.appendChild(optionEl);
    });
    monthSelect.value = selectedMonth;

    filterRow.appendChild(filterLabel);
    filterRow.appendChild(monthSelect);
    body.appendChild(filterRow);

    // 2. Total Admissions | Total Discharges
    const metricsGrid = createEl(doc, "div", "fp-metrics-grid");
    metricsGrid.setAttribute("aria-live", "polite");

    const admCard = createEl(doc, "div", "fp-metric");
    admCard.appendChild(createEl(doc, "p", "fp-metric-label", "Total Admissions"));
    const admValue = createEl(doc, "p", "fp-metric-value", "—");
    const admSub = createEl(doc, "p", "fp-metric-sub", "This month");
    admCard.appendChild(admValue);
    admCard.appendChild(admSub);

    const disCard = createEl(doc, "div", "fp-metric");
    disCard.appendChild(createEl(doc, "p", "fp-metric-label", "Total Discharges"));
    const disValue = createEl(doc, "p", "fp-metric-value", "—");
    const disSub = createEl(doc, "p", "fp-metric-sub", "This month");
    disCard.appendChild(disValue);
    disCard.appendChild(disSub);

    metricsGrid.appendChild(admCard);
    metricsGrid.appendChild(disCard);
    body.appendChild(metricsGrid);

    // 3. Discharge Reason Analysis chart
    const reasonSection = createEl(doc, "section", "fp-section");
    const reasonHead = createEl(doc, "div", "fp-section-head");
    reasonHead.appendChild(
      createEl(doc, "h3", "fp-section-title", "Discharge Reason Analysis")
    );
    reasonSection.appendChild(reasonHead);
    const reasonContainer = doc.createElement("div");
    reasonSection.appendChild(reasonContainer);
    body.appendChild(reasonSection);

    // 4. Patient Details table (search + sort + pagination)
    const detailsSection = createEl(doc, "section", "fp-section");
    const detailsHead = createEl(doc, "div", "fp-section-head");
    detailsHead.appendChild(
      createEl(doc, "h3", "fp-section-title", "Patient Details")
    );
    const recordCountChip = createEl(doc, "span", "fp-chip", "0 records");
    detailsHead.appendChild(recordCountChip);
    detailsSection.appendChild(detailsHead);

    const toolbar = createEl(doc, "div", "fp-toolbar");
    const searchInput = createEl(doc, "input", "fp-search");
    searchInput.type = "search";
    searchInput.placeholder =
      "Search patient name, gender, diagnosis, or discharge reason";
    searchInput.setAttribute("aria-label", "Search patient records");
    toolbar.appendChild(searchInput);
    detailsSection.appendChild(toolbar);

    const tableWrap = createEl(doc, "div", "fp-table-wrap");
    const table = createEl(doc, "table", "fp-table");
    const thead = doc.createElement("thead");
    const headRow = doc.createElement("tr");

    const sortButtons = new Map();
    const headerCells = new Map();

    COLUMNS.forEach(({ key, label }) => {
      const th = doc.createElement("th");
      th.setAttribute("scope", "col");
      th.setAttribute("aria-sort", "none");

      const btn = createEl(doc, "button", "fp-sort-btn");
      btn.type = "button";
      btn.appendChild(createEl(doc, "span", "", label));
      const ind = createEl(doc, "span", "fp-sort-ind", "");
      ind.setAttribute("aria-hidden", "true");
      btn.appendChild(ind);

      btn.addEventListener("click", () => {
        if (sortBy === key) {
          sortDir = sortDir === "asc" ? "desc" : "asc";
        } else {
          sortBy = key;
          sortDir = key === "admissionDate" || key === "dischargeDate" ? "desc" : "asc";
        }
        currentPage = 1;
        render();
      });

      th.appendChild(btn);
      headRow.appendChild(th);
      sortButtons.set(key, { btn, ind });
      headerCells.set(key, th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = doc.createElement("tbody");
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    detailsSection.appendChild(tableWrap);

    const paginationBar = createEl(doc, "div", "fp-pagination");
    const pageSummary = createEl(doc, "span", "", "");
    const pageControls = createEl(doc, "div", "fp-page-controls");
    const prevBtn = createEl(doc, "button", "fp-page-btn", "Previous");
    prevBtn.type = "button";
    const pageLabel = createEl(doc, "span", "", "Page 1 of 1");
    const nextBtn = createEl(doc, "button", "fp-page-btn", "Next");
    nextBtn.type = "button";

    prevBtn.addEventListener("click", () => {
      currentPage -= 1;
      render();
    });
    nextBtn.addEventListener("click", () => {
      currentPage += 1;
      render();
    });

    pageControls.appendChild(prevBtn);
    pageControls.appendChild(pageLabel);
    pageControls.appendChild(nextBtn);
    paginationBar.appendChild(pageSummary);
    paginationBar.appendChild(pageControls);
    detailsSection.appendChild(paginationBar);

    body.appendChild(detailsSection);
    body.appendChild(
      createEl(
        doc,
        "footer",
        "fp-footer",
        "ICU ADT Data · Local in-memory processing only"
      )
    );

    panel.appendChild(header);
    panel.appendChild(body);

    function syncTabIndices(isOpen) {
      const idx = isOpen ? 0 : -1;
      closeBtn.tabIndex = idx;
      monthSelect.tabIndex = idx;
      searchInput.tabIndex = idx;
      prevBtn.tabIndex = idx;
      nextBtn.tabIndex = idx;
      sortButtons.forEach(({ btn }) => {
        btn.tabIndex = idx;
      });
    }

    function updateBanner() {
      bannerEl.removeAttribute("data-tone");
      if (state.status === "loading") {
        bannerEl.hidden = false;
        bannerEl.setAttribute("data-tone", "info");
        bannerEl.setAttribute("role", "status");
        bannerEl.textContent =
          state.loadingMessage || "Loading encounters automatically...";
      } else if (state.status === "error" || state.errorMessage) {
        bannerEl.hidden = false;
        bannerEl.setAttribute("data-tone", "error");
        bannerEl.setAttribute("role", "alert");
        bannerEl.textContent = state.errorMessage || "Unable to load encounter data.";
      } else if (state.status === "connected" && state.truncated) {
        bannerEl.hidden = false;
        bannerEl.setAttribute("data-tone", "warn");
        bannerEl.setAttribute("role", "status");
        bannerEl.textContent =
          "Large dataset capped at the safety page limit. Narrow the facility range if needed.";
      } else if (state.status === "connected" && state.pendingMappings) {
        bannerEl.hidden = false;
        bannerEl.setAttribute("data-tone", "warn");
        bannerEl.setAttribute("role", "status");
        bannerEl.textContent =
          "Discharge Date and Discharge Reason keys are pending verification against a discharged encounter sample.";
      } else {
        bannerEl.hidden = true;
        bannerEl.textContent = "";
      }
    }

    function render() {
      const connected = state.status === "connected";
      const activeOption =
        monthOptions.find((opt) => opt.value === selectedMonth) || monthOptions[0];
      const subtitle = activeOption ? activeOption.subtitle : selectedMonth;
      const monthLabel = activeOption ? activeOption.label : selectedMonth;

      // Status chip + refresh button
      statusChip.removeAttribute("data-tone");
      if (state.status === "loading") {
        statusChip.textContent = "Loading…";
      } else if (connected) {
        statusChip.textContent = "Connected";
        statusChip.setAttribute("data-tone", "ok");
      } else if (state.status === "error") {
        statusChip.textContent = "Error";
        statusChip.setAttribute("data-tone", "error");
      } else {
        statusChip.textContent = "Ready";
      }

      updateBanner();

      // Summary metrics (memoized per records + month + connection state)
      const summaryKey = `${selectedMonth}:${connected}`;
      if (
        cachedSummaryRecords !== state.records ||
        cachedSummaryKey !== summaryKey ||
        !cachedSummary
      ) {
        cachedSummaryRecords = state.records;
        cachedSummaryKey = summaryKey;
        cachedSummary = analytics.summarizeByMonth(state.records, selectedMonth, {
          connected,
        });
      }
      const summary = cachedSummary;

      admValue.textContent =
        summary.totalAdmissions == null ? "—" : String(summary.totalAdmissions);
      disValue.textContent =
        summary.totalDischarges == null ? "—" : String(summary.totalDischarges);
      admSub.textContent = subtitle;
      disSub.textContent = subtitle;

      // Discharge Reason Analysis chart
      reasonContainer.textContent = "";
      if (!connected) {
        reasonContainer.appendChild(
          createEl(
            doc,
            "p",
            "fp-muted-note",
            state.status === "loading"
              ? "Loading encounters automatically..."
              : "Encounter data will load automatically on an active Care encounter page."
          )
        );
      } else if (summary.reasonCounts.length === 0) {
        reasonContainer.appendChild(
          createEl(
            doc,
            "p",
            "fp-muted-note",
            `No verified discharge reasons for ${monthLabel}.`
          )
        );
      } else {
        const chart = createEl(doc, "ul", "fp-chart");
        chart.setAttribute("aria-label", `Discharge reasons for ${monthLabel}`);
        const maxCount = Math.max(...summary.reasonCounts.map((r) => r.count), 1);

        summary.reasonCounts.forEach(({ reason, count, percentage }) => {
          const row = createEl(doc, "li", "fp-chart-row");
          const labelEl = createEl(doc, "span", "fp-chart-label", reason);
          labelEl.title = reason;

          const track = createEl(doc, "div", "fp-chart-track");
          const bar = createEl(doc, "div", "fp-chart-bar");
          bar.style.width = `${Math.min(100, Math.max(4, Math.round((count / maxCount) * 100)))}%`;
          track.appendChild(bar);

          const stat = createEl(
            doc,
            "span",
            "fp-chart-stat",
            `${count} (${percentage}%)`
          );

          row.appendChild(labelEl);
          row.appendChild(track);
          row.appendChild(stat);
          chart.appendChild(row);
        });
        reasonContainer.appendChild(chart);
      }

      // Sort header indicators
      COLUMNS.forEach(({ key }) => {
        const th = headerCells.get(key);
        const { ind } = sortButtons.get(key);
        if (sortBy === key) {
          th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
          ind.textContent = sortDir === "asc" ? "▲" : "▼";
        } else {
          th.setAttribute("aria-sort", "none");
          ind.textContent = "";
        }
      });

      // Patient Details rows (search -> sort -> paginate)
      const processed = connected
        ? analytics.filterAndSortRecords(summary.filteredRecords, {
            searchQuery,
            sortBy,
            sortDir,
          })
        : [];
      const paged = analytics.paginateRecords(processed, {
        page: currentPage,
        pageSize: PAGE_SIZE,
      });
      currentPage = paged.currentPage;

      recordCountChip.textContent = `${paged.totalItems} ${paged.totalItems === 1 ? "record" : "records"}`;
      tbody.textContent = "";

      if (!connected) {
        const tr = doc.createElement("tr");
        const td = createEl(
          doc,
          "td",
          "fp-table-empty",
          state.status === "loading"
            ? "Loading encounter records..."
            : `No patient records loaded for ${monthLabel}.`
        );
        td.colSpan = COLUMNS.length;
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else if (paged.items.length === 0) {
        const tr = doc.createElement("tr");
        const td = createEl(
          doc,
          "td",
          "fp-table-empty",
          searchQuery
            ? "No matching records for your search."
            : `No patient records found for ${monthLabel}.`
        );
        td.colSpan = COLUMNS.length;
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else {
        paged.items.forEach((row) => {
          const tr = doc.createElement("tr");
          [
            row.patientName || "—",
            row.age != null ? String(row.age) : "—",
            row.gender || "—",
            row.diagnosis || "—",
            analytics.formatDisplayDate(row.admissionDate),
            analytics.formatDisplayDate(row.dischargeDate),
            row.dischargeReason || "—",
          ].forEach((val) => {
            tr.appendChild(createEl(doc, "td", "", val));
          });
          tbody.appendChild(tr);
        });
      }

      // Pagination controls
      if (paged.totalItems === 0) {
        paginationBar.hidden = true;
      } else {
        paginationBar.hidden = false;
        pageSummary.textContent = `Showing ${paged.startIndex}–${paged.endIndex} of ${paged.totalItems}`;
        pageLabel.textContent = `Page ${paged.currentPage} of ${paged.totalPages}`;
        prevBtn.disabled = paged.currentPage <= 1;
        nextBtn.disabled = paged.currentPage >= paged.totalPages;
      }

      if (connected && typeof onVisibleRowsChange === "function") {
        onVisibleRowsChange(paged.items);
      }
    }

    monthSelect.addEventListener("change", () => {
      selectedMonth = monthSelect.value;
      currentPage = 1;
      render();
      if (typeof onMonthChange === "function") {
        onMonthChange(selectedMonth);
      }
    });

    searchInput.addEventListener("input", () => {
      const nextQuery = searchInput.value;
      if (searchTimerId != null) {
        globalScope.clearTimeout(searchTimerId);
        searchTimerId = null;
      }
      if (!nextQuery.trim()) {
        searchQuery = nextQuery;
        currentPage = 1;
        render();
        return;
      }
      searchTimerId = globalScope.setTimeout(() => {
        searchTimerId = null;
        searchQuery = nextQuery;
        currentPage = 1;
        render();
      }, SEARCH_DEBOUNCE_MS);
    });

    function setOpen(open) {
      const isOpen = Boolean(open);
      panel.setAttribute("data-open", String(isOpen));
      panel.setAttribute("aria-hidden", String(!isOpen));
      syncTabIndices(isOpen);
    }

    function setStatus(nextState) {
      state = { ...state, ...nextState };
      render();
    }

    render();
    setOpen(false);

    return {
      element: panel,
      setOpen,
      setStatus,
      getSelectedMonth() {
        return selectedMonth;
      },
      focusInitial() {
        monthSelect.focus();
      },
    };
  }

  globalScope.TeleICUFloatingPanel = Object.freeze({
    PANEL_STYLES,
    createWorkspacePanel,
  });
})(globalThis);
