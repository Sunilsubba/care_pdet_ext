/**
 * Field mapping specification & raw-to-normalized projector for TeleICU.
 *
 * Strictly extracts ONLY the six approved patient/encounter fields plus `id`
 * for deduplication. All unrelated properties (phone numbers, addresses,
 * pincodes, blood group, care team, tags, extensions) are discarded here.
 *
 * VERIFICATION STATUS (staging `/api/v1/encounter/` sample, Dec 2026):
 * - Verified on live sample: `id`, `patient.name`, `patient.date_of_birth`,
 *   `patient.year_of_birth`, `patient.gender`, `period.start`.
 * - Pending discharged sample: `period.end` and
 *   `hospitalization.discharge_disposition` (including raw enum codes).
 */
(function initTeleICUFieldMapping(globalScope) {
  "use strict";

  /**
   * Declarative register documenting each field's API source, type,
   * transformation, display label, missing-value handling, and status.
   */
  const FIELD_REGISTER = Object.freeze({
    id: Object.freeze({
      apiProperty: "id",
      dataType: "string (UUID)",
      transformation: "Trimmed string used only to deduplicate encounters",
      displayLabel: "Encounter ID (internal)",
      missingHandling: "Retain row without dedup key; never fabricate",
      status: "VERIFIED",
    }),
    patientName: Object.freeze({
      apiProperty: "patient.name",
      dataType: "string",
      transformation: "Trim whitespace",
      displayLabel: "Patient Name",
      missingHandling: 'Display "—"',
      status: "VERIFIED",
    }),
    age: Object.freeze({
      apiProperty: "patient.date_of_birth (fallback: patient.year_of_birth)",
      dataType: "string (YYYY-MM-DD) | number (year) | null",
      transformation:
        "Compute years from date_of_birth; fallback to currentYear - year_of_birth",
      displayLabel: "Age",
      missingHandling: 'Display "—"',
      status: "VERIFIED",
    }),
    gender: Object.freeze({
      apiProperty: "patient.gender",
      dataType: "string enum",
      transformation: 'Title-case enum (e.g., "male" -> "Male")',
      displayLabel: "Gender",
      missingHandling: 'Display "—"',
      status: "VERIFIED",
    }),
    admissionDate: Object.freeze({
      apiProperty: "period.start",
      dataType: "string (ISO-8601 UTC timestamp)",
      transformation: "Use period.start directly (never created_date)",
      displayLabel: "Admission Date",
      missingHandling: 'Display "—"; exclude from monthly admission count',
      status: "VERIFIED",
    }),
    dischargeDate: Object.freeze({
      apiProperty: "period.end (candidate — pending discharged sample)",
      dataType: "string (ISO-8601 UTC timestamp) | undefined",
      transformation: "Use period.end when present",
      displayLabel: "Discharge Date",
      missingHandling: 'Display "—"; exclude from monthly discharge count',
      status: "PENDING_VERIFICATION",
    }),
    dischargeReason: Object.freeze({
      apiProperty:
        "hospitalization.discharge_disposition (candidate — pending discharged sample)",
      dataType: "string enum | undefined",
      transformation: "Map raw enum via verified DISCHARGE_DISPOSITION_MAP",
      displayLabel: "Discharge Reason",
      missingHandling: 'Display "—"; exclude from reason chart',
      status: "PENDING_VERIFICATION",
    }),
  });

  /**
   * Human-readable discharge disposition labels observed in TeleICU translations.
   */
  const OBSERVED_DISCHARGE_LABELS = Object.freeze([
    "Recovered",
    "Long term care",
    "Referred",
    "Left against advice",
    "Alternate home",
    "Expired",
    "Home",
    "Hospice",
    "Other",
    "Psychiatric hospital",
    "Rehabilitation",
    "Skilled nursing facility",
  ]);

  /**
   * Raw enum -> display label map.
   * Intentionally empty until raw enum strings are verified from a discharged
   * encounter response (do not guess enum keys from display text).
   */
  const DISCHARGE_DISPOSITION_MAP = Object.freeze({});

  const IST_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  function getTodayInIST(referenceDate = new Date()) {
    const map = {};
    IST_PARTS_FORMATTER.formatToParts(referenceDate).forEach(({ type, value }) => {
      map[type] = value;
    });
    return {
      year: Number(map.year),
      month: Number(map.month) - 1,
      day: Number(map.day),
    };
  }

  function computeAge(patient, referenceDate = new Date()) {
    if (!patient || typeof patient !== "object") {
      return null;
    }

    const today = getTodayInIST(referenceDate);

    if (typeof patient.date_of_birth === "string" && patient.date_of_birth) {
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(patient.date_of_birth);
      if (match) {
        const birthYear = Number(match[1]);
        const birthMonth = Number(match[2]) - 1;
        const birthDay = Number(match[3]);
        let age = today.year - birthYear;
        const beforeBirthday =
          today.month < birthMonth ||
          (today.month === birthMonth && today.day < birthDay);
        if (beforeBirthday) {
          age -= 1;
        }
        return age >= 0 ? age : null;
      }
    }

    if (
      typeof patient.year_of_birth === "number" &&
      Number.isFinite(patient.year_of_birth)
    ) {
      const age = today.year - patient.year_of_birth;
      return age >= 0 ? age : null;
    }

    return null;
  }

  function formatGender(rawGender) {
    if (typeof rawGender !== "string") {
      return null;
    }
    const trimmed = rawGender.trim();
    if (!trimmed) {
      return null;
    }
    return trimmed
      .split(/[_\s]+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(" ");
  }

  function resolveDischargeLabel(rawValue, labelMap = DISCHARGE_DISPOSITION_MAP) {
    if (rawValue == null) {
      return null;
    }
    const key = String(rawValue).trim();
    if (!key) {
      return null;
    }
    if (
      labelMap &&
      typeof labelMap === "object" &&
      Object.prototype.hasOwnProperty.call(labelMap, key)
    ) {
      return labelMap[key];
    }
    // Preserve raw verified string if no translation entry exists yet.
    return key;
  }

  /**
   * Projects one raw `/api/v1/encounter/` item strictly to the approved fields.
   * Never retains phone numbers, addresses, pincodes, care team, or extensions.
   */
  function mapEncounterRecord(raw, { referenceDate = new Date(), labelMap = DISCHARGE_DISPOSITION_MAP } = {}) {
    if (!raw || typeof raw !== "object") {
      return null;
    }

    const patient =
      raw.patient && typeof raw.patient === "object" ? raw.patient : null;
    const period =
      raw.period && typeof raw.period === "object" ? raw.period : null;
    const hospitalization =
      raw.hospitalization && typeof raw.hospitalization === "object"
        ? raw.hospitalization
        : null;

    return {
      id: raw.id != null && raw.id !== "" ? String(raw.id) : null,
      patientName:
        patient && typeof patient.name === "string" && patient.name.trim()
          ? patient.name.trim()
          : null,
      age: computeAge(patient, referenceDate),
      gender: formatGender(patient?.gender),
      admissionDate:
        period && typeof period.start === "string" && period.start
          ? period.start
          : null,
      // Pending verification on a discharged encounter response:
      dischargeDate:
        period && typeof period.end === "string" && period.end
          ? period.end
          : null,
      // Pending verification on a discharged encounter response:
      dischargeReason: resolveDischargeLabel(
        hospitalization?.discharge_disposition,
        labelMap
      ),
    };
  }

  function hasPendingFieldMappings() {
    return Object.values(FIELD_REGISTER).some(
      (entry) => entry.status !== "VERIFIED"
    );
  }

  globalScope.TeleICUFieldMapping = Object.freeze({
    FIELD_REGISTER,
    OBSERVED_DISCHARGE_LABELS,
    DISCHARGE_DISPOSITION_MAP,
    computeAge,
    formatGender,
    resolveDischargeLabel,
    mapEncounterRecord,
    hasPendingFieldMappings,
  });
})(globalThis);
