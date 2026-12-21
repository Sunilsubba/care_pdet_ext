/**
 * Side panel controller for Patient Analytics.
 * Uses the exact same TeleICUAnalytics module as the floating overlay and
 * asks the active TeleICU tab's content script to fetch authorized encounter
 * data in memory (zero host_permissions or token storage needed).
 */
(function initSidePanel() {
  "use strict";

  const analytics = globalThis.TeleICUAnalytics;
  if (!analytics) {
    return;
  }

  const COLUMNS = Object.freeze([
    { key: "patientName", label: "Patient Name" },
    { key: "age", label: "Age" },
    { key: "gender", label: "Gender" },
    { key: "admissionDate", label: "Admission Date" },
    { key: "dischargeDate", label: "Discharge Date" },
    { key: "dischargeReason", label: "Discharge Reason" },
  ]);
  const PAGE_SIZE = 8;

  const statusChip = document.getElementById("sp-status-chip");
  const loadBtn = document.getElementById("sp-load-btn");
  const bannerEl = document.getElementById("sp-banner");
  const monthSelect = document.getElementById("sp-month-filter");
  const admValue = document.getElementById("sp-total-admissions");
  const disValue = document.getElementById("sp-total-discharges");
  const admSub = document.getElementById("sp-adm-sub");
  const disSub = document.getElementById("sp-dis-sub");
  const reasonContainer = document.getElementById("sp-reason-container");
  const recordCount = document.getElementById("sp-record-count");
  const searchInput = document.getElementById("sp-search");
  const headRow = document.getElementById("sp-head-row");
  const detailsBody = document.getElementById("sp-details-body");
  const paginationBar = document.getElementById("sp-pagination");
  const pageSummary = document.getElementById("sp-page-summary");
  const pageLabel = document.getElementById("sp-page-label");
  const prevBtn = document.getElementById("sp-prev-btn");
  const nextBtn = document.getElementById("sp-next-btn");

  if (!monthSelect || !headRow || !detailsBody) {
    return;
  }

  const monthOptions = analytics.buildMonthOptions(12);
  let selectedMonth = monthOptions[0]?.value || "";
  let searchQuery = "";
  let sortBy = "admissionDate";
  let sortDir = "desc";
  let currentPage = 1;

  let state = {
    status: "idle", // "idle" | "loading" | "connected" | "error"
    records: [],
    errorMessage: "",
    truncated: false,
    pendingMappings: true,
  };

  monthOptions.forEach((opt) => {
    const optionEl = document.createElement("option");
    optionEl.value = opt.value;
    optionEl.textContent = opt.label;
    monthSelect.appendChild(optionEl);
  });
  monthSelect.value = selectedMonth;

  const sortIndicators = new Map();
  const headerCells = new Map();

  COLUMNS.forEach(({ key, label }) => {
    const th = document.createElement("th");
    th.setAttribute("scope", "col");
    th.setAttribute("aria-sort", "none");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sort-btn";

    const text = document.createElement("span");
    text.textContent = label;
    const ind = document.createElement("span");
    ind.className = "sort-ind";
    ind.setAttribute("aria-hidden", "true");

    btn.appendChild(text);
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
    sortIndicators.set(key, ind);
    headerCells.set(key, th);
  });

  function updateBanner() {
    bannerEl.removeAttribute("data-tone");
    if (state.status === "loading") {
      bannerEl.hidden = false;
      bannerEl.setAttribute("data-tone", "info");
      bannerEl.setAttribute("role", "status");
      bannerEl.textContent = "Loading encounters from active TeleICU tab...";
    } else if (state.status === "error") {
      bannerEl.hidden = false;
      bannerEl.setAttribute("data-tone", "error");
      bannerEl.setAttribute("role", "alert");
      bannerEl.textContent =
        state.errorMessage || "Unable to load encounter data.";
    } else if (state.status === "connected" && state.truncated) {
      bannerEl.hidden = false;
      bannerEl.setAttribute("data-tone", "warn");
      bannerEl.setAttribute("role", "status");
      bannerEl.textContent =
        "Large dataset capped at the safety page limit.";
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
    const active =
      monthOptions.find((opt) => opt.value === selectedMonth) || monthOptions[0];
    const subtitle = active ? active.subtitle : selectedMonth;
    const monthLabel = active ? active.label : selectedMonth;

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
      statusChip.textContent = "Draft";
    }

    loadBtn.disabled = state.status === "loading";
    loadBtn.textContent = connected ? "Refresh" : "Load data";

    updateBanner();

    const summary = analytics.summarizeByMonth(state.records, selectedMonth, {
      connected,
    });

    admValue.textContent =
      summary.totalAdmissions == null ? "—" : String(summary.totalAdmissions);
    disValue.textContent =
      summary.totalDischarges == null ? "—" : String(summary.totalDischarges);
    admSub.textContent = subtitle;
    disSub.textContent = subtitle;

    reasonContainer.textContent = "";
    if (!connected) {
      const note = document.createElement("p");
      note.className = "muted small";
      note.textContent =
        "Click Load data on an active TeleICU encounters tab.";
      reasonContainer.appendChild(note);
    } else if (summary.reasonCounts.length === 0) {
      const note = document.createElement("p");
      note.className = "muted small";
      note.textContent = `No verified discharge reasons for ${monthLabel}.`;
      reasonContainer.appendChild(note);
    } else {
      const chart = document.createElement("ul");
      chart.className = "chart-list";
      chart.setAttribute("aria-label", `Discharge reasons for ${monthLabel}`);
      const maxCount = Math.max(...summary.reasonCounts.map((r) => r.count), 1);

      summary.reasonCounts.forEach(({ reason, count, percentage }) => {
        const li = document.createElement("li");
        li.className = "chart-row";

        const labelEl = document.createElement("span");
        labelEl.className = "chart-label";
        labelEl.textContent = reason;
        labelEl.title = reason;

        const track = document.createElement("div");
        track.className = "chart-track";
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.width = `${Math.max(4, Math.round((count / maxCount) * 100))}%`;
        track.appendChild(bar);

        const stat = document.createElement("span");
        stat.className = "chart-stat";
        stat.textContent = `${count} (${percentage}%)`;

        li.appendChild(labelEl);
        li.appendChild(track);
        li.appendChild(stat);
        chart.appendChild(li);
      });
      reasonContainer.appendChild(chart);
    }

    COLUMNS.forEach(({ key }) => {
      const th = headerCells.get(key);
      const ind = sortIndicators.get(key);
      if (sortBy === key) {
        th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
        ind.textContent = sortDir === "asc" ? "▲" : "▼";
      } else {
        th.setAttribute("aria-sort", "none");
        ind.textContent = "";
      }
    });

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

    recordCount.textContent = `${paged.totalItems} ${paged.totalItems === 1 ? "record" : "records"}`;
    detailsBody.textContent = "";

    if (!connected) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.className = "table-empty";
      td.textContent =
        state.status === "loading"
          ? "Loading encounter records..."
          : `No patient records loaded for ${monthLabel}.`;
      tr.appendChild(td);
      detailsBody.appendChild(tr);
    } else if (paged.items.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.className = "table-empty";
      td.textContent = searchQuery
        ? "No matching records for your search."
        : `No patient records found for ${monthLabel}.`;
      tr.appendChild(td);
      detailsBody.appendChild(tr);
    } else {
      paged.items.forEach((row) => {
        const tr = document.createElement("tr");
        [
          row.patientName || "—",
          row.age != null ? String(row.age) : "—",
          row.gender || "—",
          analytics.formatDisplayDate(row.admissionDate),
          analytics.formatDisplayDate(row.dischargeDate),
          row.dischargeReason || "—",
        ].forEach((val) => {
          const td = document.createElement("td");
          td.textContent = val;
          tr.appendChild(td);
        });
        detailsBody.appendChild(tr);
      });
    }

    if (paged.totalItems === 0) {
      paginationBar.hidden = true;
    } else {
      paginationBar.hidden = false;
      pageSummary.textContent = `Showing ${paged.startIndex}–${paged.endIndex} of ${paged.totalItems}`;
      pageLabel.textContent = `Page ${paged.currentPage} of ${paged.totalPages}`;
      prevBtn.disabled = paged.currentPage <= 1;
      nextBtn.disabled = paged.currentPage >= paged.totalPages;
    }
  }

  async function requestFromActiveTab() {
    state = { ...state, status: "loading", errorMessage: "" };
    render();

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        throw new Error("No active browser tab found.");
      }

      const response = await new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(
          tab.id,
          { type: "TELEICU_FETCH_ANALYTICS" },
          (resp) => {
            if (chrome.runtime.lastError) {
              reject(
                new Error(
                  "Open an authorized TeleICU encounters tab and refresh it, then retry."
                )
              );
              return;
            }
            resolve(resp);
          }
        );
      });

      if (!response || !response.ok) {
        throw new Error(response?.error || "Unable to load encounter data.");
      }

      state = {
        status: "connected",
        records: response.result.records || [],
        truncated: Boolean(response.result.truncated),
        pendingMappings: Boolean(response.result.pendingMappings),
        errorMessage: "",
      };
    } catch (err) {
      state = {
        ...state,
        status: "error",
        errorMessage: err?.message || "Unable to load encounter data.",
      };
    }

    render();
  }

  loadBtn.addEventListener("click", requestFromActiveTab);
  monthSelect.addEventListener("change", () => {
    selectedMonth = monthSelect.value;
    currentPage = 1;
    render();
  });
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    currentPage = 1;
    render();
  });
  prevBtn.addEventListener("click", () => {
    currentPage -= 1;
    render();
  });
  nextBtn.addEventListener("click", () => {
    currentPage += 1;
    render();
  });

  render();
})();
