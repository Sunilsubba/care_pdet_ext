# TeleICU Assistant — Patient Analytics (Chrome MV3 Extension)

Focused, API-first **Patient Analytics** module for `https://teleicu.ohc.network` (Google Chrome Manifest V3, Windows / macOS / Linux).

## Scope
Extracts strictly **six fields** (plus encounter `id` for deduplication) and renders:
1. **Month filter** (defaults to the current calendar month)
2. **Total Admissions** (unique encounters admitted in selected month via `period.start`)
3. **Total Discharges** (unique encounters discharged in selected month via verified discharge date)
4. **Discharge Reason Analysis** (horizontal bar chart with counts and percentages)
5. **Patient Details table** (`Patient Name`, `Age`, `Gender`, `Admission Date`, `Discharge Date`, `Discharge Reason`) with search, column sorting, and pagination

All unrelated patient fields (phone numbers, addresses, pincodes, blood group, care team, tags, extensions) are discarded immediately during mapping.

## Install (Load unpacked)
1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Testing
### 1. Local UI preview (no TeleICU session needed)
1. Click the extension toolbar icon → **Preview floating button** (`demo-encounter.html`).
2. Switch between **Overview** / **Patients** (round button hidden) and **Encounter (demo)** (round emerald `T` button pops up bottom-right).
3. Click the round button to toggle the floating **Patient Analytics** panel, test the month filter, `Esc` / `×` close, and dock-to-side-panel icon.

### 2. Staging TeleICU (`https://teleicu.ohc.network`)
1. Reload the extension in `chrome://extensions` and refresh your TeleICU tab.
2. Navigate between **Overview / Queues** (button hidden) and **All Encounters** (button appears bottom-right; **Search by Location** `/encounters/locations` stays hidden).
3. Click the round `T` button (or open Chrome's side panel via the toolbar popup) and click **Load data**.
   - If the API lives on a separate domain from the frontend, you will see a clear non-JSON origin notice — set `apiOrigin` in `src/integration/encounterConfig.js` once confirmed.
   - On `401`/`403`, an expired-session alert prompts you to sign back in.

## Architecture
- `manifest.json` — MV3 manifest with only `sidePanel` permission and single-origin `content_scripts` for `https://teleicu.ohc.network/*` (no `<all_urls>`, no `host_permissions`, no `storage`).
- `src/data/field-mapping.js` — Declarative field register & raw-to-normalized projector (`VERIFIED` vs. `PENDING_VERIFICATION`).
- `src/data/analytics.js` — Pure module for month options, `id` deduplication, monthly aggregation, discharge reason distribution, search, sorting, and pagination.
- `src/integration/encounterApi.js` — Paginated `/api/v1/encounter/` loader (`limit`/`offset` against `count`), active-URL facility scoping, same-origin cookie session reuse (`credentials: "include"`), abort/error handling.
- `src/integration/encounterConfig.js` — Approved origin allowlist, optional `apiOrigin`, encounter route regexes, and exclusions.
- `src/integration/encounterDetector.js` — SPA-safe isolated-world encounter detector (`popstate`, `hashchange`, `pageshow`, click, `MutationObserver`).
- `src/ui/floatingPanel.js` & `src/ui/floatingButton.js` — Closed Shadow DOM round emerald `T` button + hover-over **Patient Analytics** dashboard (isolated from Care's CSS).
- `sidepanel.html` & `sidepanel.js` — Chrome side panel dashboard sharing `field-mapping.js` and `analytics.js`, requesting data from the active tab on demand.
- `src/content.js` & `background.js` — Wiring, message routing, and safe cleanup.

## Verification status
| Item | Status |
|---|---|
| `id`, `patient.name`, `patient.date_of_birth` / `patient.year_of_birth`, `patient.gender`, `period.start` | **Verified** on staging response sample |
| `count`, `results`, `limit`, `offset`, active URL `facility` | **Verified** |
| Discharge Date (`period.end` candidate) | **Pending** one discharged/completed encounter sample |
| Discharge Reason (`hospitalization.discharge_disposition` candidate + raw enums) | **Pending** one discharged encounter sample |
| API origin (`https://teleicuapi.ohc.network`) | **Verified** from DevTools Network headers |
| Auth mechanism (`care_access_token` Bearer header) | **Verified** — reads active browser session token in memory only |
| Timezone rule (`Asia/Kolkata` / IST) | **Confirmed** — month boundaries and displayed dates use IST |
| `encounter_class` scope | **Pending** confirmation (currently counts all encounter classes) |

## Security & privacy
- Never logs patient names, clinical data, tokens, or Authorization headers.
- Never hardcodes facility UUIDs, bearer tokens, cookies, or credentials.
- In-memory processing only — no `chrome.storage` persistence and no external transmissions.
