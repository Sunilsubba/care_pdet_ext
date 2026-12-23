/**
 * Field mapping specification & raw-to-normalized projector for TeleICU.
 *
 * Strictly extracts ONLY the six approved patient/encounter fields plus `id`
 * for deduplication. All unrelated properties (phone numbers, addresses,
 * pincodes, blood group, care team, tags, extensions) are discarded here.
 *
 * VERIFICATION STATUS (verified against live Care/TeleICU & care_fe locale):
 * - Verified: `id`, `patient.name`, `patient.date_of_birth`,
 *   `patient.year_of_birth`, `patient.gender`, `period.start`, `period.end`,
 *   and `hospitalization.discharge_disposition` (all 11 FHIR codes).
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
      apiProperty: "period.end",
      dataType: "string (ISO-8601 UTC timestamp) | undefined",
      transformation: "Use period.end when present",
      displayLabel: "Discharge Date",
      missingHandling: 'Display "—"; exclude from monthly discharge count',
      status: "VERIFIED",
    }),
    dischargeReason: Object.freeze({
      apiProperty: "hospitalization.discharge_disposition",
      dataType: "string enum | undefined",
      transformation: "Map raw FHIR code via verified DISCHARGE_DISPOSITION_MAP",
      displayLabel: "Discharge Reason",
      missingHandling: 'Display "—"; exclude from reason chart',
      status: "VERIFIED",
    }),
    diagnosis: Object.freeze({
      apiProperty: "diagnosis / /api/v1/patient/{patient_id}/diagnosis/",
      dataType: "array | string | undefined",
      transformation:
        "Extract unique diagnosis display labels (code.display), excluding refuted/entered_in_error",
      displayLabel: "Diagnosis",
      missingHandling: 'Display "—"',
      status: "VERIFIED",
    }),
  });

  /**
   * Exact FHIR code -> clinician-friendly label mapping from Care's frontend
   * (`ohcnetwork/care_fe` `public/locale/en.json` and `encounterCodes.ts`).
   * Verified live against `https://teleicu.ohc.network/locale/en.json`.
   */
  const DISCHARGE_DISPOSITION_LOCALE_PREFIX = "encounter_discharge_disposition__";

  const DISCHARGE_DISPOSITION_MAP = Object.freeze({
    home: "Home",
    other_hcf: "Other health care facility",
    aadvice: "Left against advice",
    exp: "Expired",
    alt_home: "Alternate home",
    hosp: "Hospice",
    long: "Long term care",
    psy: "Psychiatric hospital",
    rehab: "Rehabilitation",
    snf: "Skilled nursing facility",
    oth: "Other",
  });

  function extractDischargeLabelsFromLocale(localeJson) {
    const overrides = {};
    if (!localeJson || typeof localeJson !== "object") {
      return overrides;
    }
    Object.keys(localeJson).forEach((key) => {
      if (!key.startsWith(DISCHARGE_DISPOSITION_LOCALE_PREFIX)) {
        return;
      }
      const code = key.slice(DISCHARGE_DISPOSITION_LOCALE_PREFIX.length).trim();
      const label = localeJson[key];
      if (code && typeof label === "string" && label.trim()) {
        overrides[code] = label.trim();
        overrides[code.toLowerCase()] = label.trim();
      }
    });
    return overrides;
  }

  const IST_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  function getTodayInIST(referenceDate = new Date()) {
    const parsed = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const map = {};
    IST_PARTS_FORMATTER.formatToParts(safeDate).forEach(({ type, value }) => {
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

    if (typeof patient.date_of_birth === "string") {
      const dob = patient.date_of_birth.trim();
      const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(dob);
      if (match) {
        const birthYear = Number(match[1]);
        const birthMonth = Number(match[2]) - 1;
        const birthDay = Number(match[3]);
        const probe = new Date(Date.UTC(birthYear, birthMonth, birthDay));
        const validDate =
          probe.getUTCFullYear() === birthYear &&
          probe.getUTCMonth() === birthMonth &&
          probe.getUTCDate() === birthDay;
        if (validDate) {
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
    }

    // Care 3.1+ returns `year_of_birth` as an integer (e.g. 1990), while
    // Care 3.0's PatientListSpec types it as a date string (e.g. "1990-01-01").
    let birthYear = null;
    if (
      typeof patient.year_of_birth === "number" &&
      Number.isFinite(patient.year_of_birth)
    ) {
      birthYear = patient.year_of_birth;
    } else if (typeof patient.year_of_birth === "string") {
      const yobMatch = /^(\d{4})(?:$|-)/.exec(patient.year_of_birth.trim());
      if (yobMatch) {
        birthYear = Number(yobMatch[1]);
      }
    }
    if (birthYear != null) {
      const age = today.year - birthYear;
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
    if (typeof rawValue !== "string" && typeof rawValue !== "number") {
      return null;
    }
    const key = String(rawValue).trim();
    if (!key) {
      return null;
    }
    if (labelMap && typeof labelMap === "object") {
      if (Object.prototype.hasOwnProperty.call(labelMap, key)) {
        return labelMap[key];
      }
      const lowerKey = key.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(labelMap, lowerKey)) {
        return labelMap[lowerKey];
      }
    }
    // Preserve raw string if an unrecognized future code arrives.
    return key;
  }

  const EXCLUDED_DIAGNOSIS_VERIFICATION_STATUSES = new Set([
    "refuted",
    "entered_in_error",
    "entered-in-error",
  ]);

  function extractSingleDiagnosisLabel(item) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      return trimmed || null;
    }
    if (!item || typeof item !== "object") {
      return null;
    }
    if (
      Object.prototype.hasOwnProperty.call(item, "category") &&
      String(item.category || "")
        .trim()
        .toLowerCase() !== "encounter_diagnosis"
    ) {
      return null;
    }
    const verificationStatus =
      typeof item.verification_status === "string"
        ? item.verification_status.trim().toLowerCase()
        : "";
    if (
      verificationStatus &&
      EXCLUDED_DIAGNOSIS_VERIFICATION_STATUSES.has(verificationStatus)
    ) {
      return null;
    }

    const candidates = [
      item.code?.display,
      item.code?.code,
      item.display,
      item.name,
      item.diagnosis,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim();
      }
    }
    return null;
  }

  function formatDiagnosisList(items) {
    if (typeof items === "string") {
      const trimmed = items.trim();
      return trimmed || null;
    }
    const list = Array.isArray(items) ? items : items ? [items] : [];
    const seen = new Set();
    const labels = [];

    list.forEach((item) => {
      const label = extractSingleDiagnosisLabel(item);
      if (!label) {
        return;
      }
      const key = label.toLowerCase();
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      labels.push(label);
    });

    return labels.length > 0 ? labels.join(", ") : null;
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

    const rawId =
      typeof raw.id === "string" || typeof raw.id === "number"
        ? String(raw.id).trim()
        : "";
    const rawPatientId =
      patient && (typeof patient.id === "string" || typeof patient.id === "number")
        ? String(patient.id).trim()
        : "";

    const embeddedDiagnosis = formatDiagnosisList(
      raw.diagnoses ?? raw.diagnosis ?? raw.conditions
    );

    return {
      id: rawId || null,
      patientId: rawPatientId || null,
      patientName:
        patient && typeof patient.name === "string" && patient.name.trim()
          ? patient.name.trim()
          : null,
      age: computeAge(patient, referenceDate),
      gender: formatGender(patient?.gender),
      diagnosis: embeddedDiagnosis,
      admissionDate:
        period && typeof period.start === "string" && period.start
          ? period.start
          : null,
      dischargeDate:
        period && typeof period.end === "string" && period.end
          ? period.end
          : null,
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
    DISCHARGE_DISPOSITION_LOCALE_PREFIX,
    DISCHARGE_DISPOSITION_MAP,
    extractDischargeLabelsFromLocale,
    computeAge,
    formatGender,
    resolveDischargeLabel,
    formatDiagnosisList,
    mapEncounterRecord,
    hasPendingFieldMappings,
  });
})(globalThis);
