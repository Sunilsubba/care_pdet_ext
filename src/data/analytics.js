/**
 * Pure analytics calculation module for Patient Analytics.
 *
 * Responsibilities:
 * - Calendar-month option building & timezone-consistent month matching
 * - Deduplication by unique encounter `id`
 * - Monthly admission/discharge counts (never substituting created_date)
 * - Discharge reason distribution (count + percentage)
 * - Search, column sorting, and client-side table pagination
 *
 * No network calls, DOM access, storage, or logging live here.
 */
(function initTeleICUAnalytics(globalScope) {
  "use strict";

  const REPORTING_TIMEZONE = "Asia/Kolkata";

  const MONTH_NAMES = Object.freeze([
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ]);

  const IST_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORTING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const IST_DISPLAY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
    timeZone: REPORTING_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  /**
   * Returns `{ year, month, day }` (1-indexed month) in IST (`Asia/Kolkata`).
   */
  function getDatePartsInIST(dateValue) {
    if (!dateValue) {
      return null;
    }
    const parsed = dateValue instanceof Date ? dateValue : new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    const parts = IST_PARTS_FORMATTER.formatToParts(parsed);
    const map = {};
    parts.forEach(({ type, value }) => {
      map[type] = value;
    });
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
    };
  }

  function buildMonthOptions(count = 12, now = new Date()) {
    const safeCount = Number.isFinite(Number(count))
      ? Math.max(0, Math.floor(Number(count)))
      : 12;
    const istNow = getDatePartsInIST(now) || getDatePartsInIST(new Date());
    const startYear = istNow.year;
    const startMonthIdx = istNow.month - 1;
    const options = [];

    for (let i = 0; i < safeCount; i += 1) {
      const date = new Date(Date.UTC(startYear, startMonthIdx - i, 1));
      const year = date.getUTCFullYear();
      const monthIdx = date.getUTCMonth();
      const value = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
      const label = `${MONTH_NAMES[monthIdx]} ${year}`;
      options.push({
        value,
        label,
        subtitle: i === 0 ? "This month" : label,
      });
    }

    return options;
  }

  /**
   * Formats a date value to `YYYY-MM` in IST (`Asia/Kolkata`) so month
   * boundaries are consistent across all user machines.
   */
  function toMonthKey(dateValue) {
    const parts = getDatePartsInIST(dateValue);
    if (!parts) {
      return null;
    }
    return `${parts.year}-${String(parts.month).padStart(2, "0")}`;
  }

  function deduplicateById(records) {
    if (!Array.isArray(records)) {
      return [];
    }
    const seen = new Set();
    const unique = [];

    records.forEach((row) => {
      if (!row || typeof row !== "object") {
        return;
      }
      const id =
        typeof row.id === "string" || typeof row.id === "number"
          ? String(row.id).trim()
          : "";
      if (id) {
        if (seen.has(id)) {
          return;
        }
        seen.add(id);
      }
      unique.push(row);
    });

    return unique;
  }

  /**
   * Aggregates admissions, discharges, and discharge reasons for a month key.
   * When `connected` is false, counts stay null so the UI shows "—".
   */
  function summarizeByMonth(records, monthKey, { connected = false } = {}) {
    if (!connected || !Array.isArray(records)) {
      return {
        totalAdmissions: null,
        totalDischarges: null,
        filteredRecords: [],
        reasonCounts: [],
      };
    }

    const uniqueRecords = deduplicateById(records);
    let totalAdmissions = 0;
    let totalDischarges = 0;
    const reasonMap = new Map();

    const filteredRecords = uniqueRecords.filter((row) => {
      const admInMonth = toMonthKey(row.admissionDate) === monthKey;
      const disInMonth = toMonthKey(row.dischargeDate) === monthKey;

      if (admInMonth) {
        totalAdmissions += 1;
      }
      if (disInMonth) {
        totalDischarges += 1;
        if (row.dischargeReason) {
          const reason = String(row.dischargeReason).trim();
          if (reason) {
            reasonMap.set(reason, (reasonMap.get(reason) || 0) + 1);
          }
        }
      }

      return admInMonth || disInMonth;
    });

    const reasonCounts = Array.from(reasonMap.entries())
      .map(([reason, count]) => ({
        reason,
        count,
        percentage:
          totalDischarges > 0
            ? Math.round((count / totalDischarges) * 100)
            : 0,
      }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

    return {
      totalAdmissions,
      totalDischarges,
      filteredRecords,
      reasonCounts,
    };
  }

  function toComparableValue(row, column) {
    const val = row?.[column];
    if (val == null || val === "") {
      return null;
    }
    if (column === "age") {
      return typeof val === "number" && Number.isFinite(val) ? val : null;
    }
    if (column === "admissionDate" || column === "dischargeDate") {
      const ms = new Date(val).getTime();
      return Number.isNaN(ms) ? null : ms;
    }
    return String(val).toLowerCase();
  }

  /**
   * Filters rows by search term and sorts by the selected column.
   * Null/missing values always sort to the end regardless of direction.
   */
  function filterAndSortRecords(
    records,
    { searchQuery = "", sortBy = "admissionDate", sortDir = "desc" } = {}
  ) {
    const list = Array.isArray(records) ? records.slice() : [];
    const query = String(searchQuery || "").trim().toLowerCase();

    const searched = query
      ? list.filter((row) => {
          return [
            row.patientName,
            row.gender,
            row.diagnosis,
            row.dischargeReason,
          ]
            .filter(Boolean)
            .some((field) => String(field).toLowerCase().includes(query));
        })
      : list;

    const factor = sortDir === "asc" ? 1 : -1;

    searched.sort((a, b) => {
      const av = toComparableValue(a, sortBy);
      const bv = toComparableValue(b, sortBy);

      if (av === null && bv === null) {
        return 0;
      }
      if (av === null) {
        return 1;
      }
      if (bv === null) {
        return -1;
      }
      if (typeof av === "number" && typeof bv === "number") {
        return (av - bv) * factor;
      }
      return String(av).localeCompare(String(bv)) * factor;
    });

    return searched;
  }

  /**
   * Returns a safe page slice and pagination metadata.
   */
  function paginateRecords(records, { page = 1, pageSize = 10 } = {}) {
    const list = Array.isArray(records) ? records : [];
    const safeSize = Math.max(1, Number(pageSize) || 10);
    const totalItems = list.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
    const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const startIdx = (currentPage - 1) * safeSize;

    return {
      items: list.slice(startIdx, startIdx + safeSize),
      currentPage,
      totalPages,
      totalItems,
      pageSize: safeSize,
      startIndex: totalItems === 0 ? 0 : startIdx + 1,
      endIndex: Math.min(startIdx + safeSize, totalItems),
    };
  }

  function formatDisplayDate(dateValue) {
    if (!dateValue) {
      return "—";
    }
    const parsed = dateValue instanceof Date ? dateValue : new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) {
      return "—";
    }
    return IST_DISPLAY_FORMATTER.format(parsed);
  }

  globalScope.TeleICUAnalytics = Object.freeze({
    REPORTING_TIMEZONE,
    getDatePartsInIST,
    buildMonthOptions,
    toMonthKey,
    deduplicateById,
    summarizeByMonth,
    filterAndSortRecords,
    paginateRecords,
    formatDisplayDate,
  });
})(globalThis);
