# ICU ADT Data (Chrome MV3 Extension)

Simple, automatic **Patient ADT Analytics** overlay for Care / TeleICU deployments across any state instance and URL.

## Scope
Extracts strictly **six fields** (plus encounter `id` for deduplication) and renders:
1. **Month filter** (IST, defaults to the current calendar month)
2. **Total Admissions** (unique encounters admitted in the selected month via `period.start`)
3. **Total Discharges** (unique encounters discharged in the selected month via verified discharge date)
4. **Discharge Reason Analysis** (horizontal bar chart with counts and percentages)
5. **Patient Details table** (`Patient Name`, `Age`, `Gender`, `Admission Date`, `Discharge Date`, `Discharge Reason`) with search, column sorting, and pagination

All unrelated patient fields (phone numbers, addresses, pincodes, blood group, care team, tags, extensions) are discarded immediately during mapping.

## Install (Load unpacked)
1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Usage
1. Open any Care / TeleICU deployment and navigate to a facility **Encounters** page (`/facility/:id/encounters` — `/encounters/locations` stays excluded).
2. The floating animated green **pixel-heart** appears in the bottom-right corner (drag it anywhere within the viewport; your last position is saved).
3. Click the pixel-heart to open the **ICU ADT Data** viewer — encounter data loads automatically in memory (dragging never triggers data retrieval). Press `Esc` or click `×` (or the heart) to close.
4. Switching to another facility automatically clears the previous facility's data and loads the new one.

## Architecture
- `manifest.json` — MV3 manifest (`name: "ICU ADT Data"`, `storage` permission used strictly for the floating heart's `{ x, y }` coordinates, works across `https://*/*` and `http://*/*`).
- `src/integration/encounterConfig.js` — Standard Care encounter route regexes and API path constants (no hardcoded instance URLs).
- `src/integration/encounterDetector.js` — SPA-safe detector matching Care encounter routes **and** Care session/API signals (`care_access_token` or `/api/v1/` resource timing entries).
- `src/integration/encounterApi.js` — Dynamically discovers the active instance's API origin from the page's own `/api/v1/` resource timing entries (falling back strictly to same-origin), paginates `/api/v1/encounter/`, and projects records through `field-mapping.js`.
- `src/data/field-mapping.js` — Declarative field register & raw-to-normalized projector (`VERIFIED` vs. `PENDING_VERIFICATION`).
- `src/data/analytics.js` — Pure module for IST month options, `id` deduplication, monthly aggregation, discharge reason distribution, search, sorting, and pagination.
- `src/ui/floatingPanel.js` & `src/ui/floatingButton.js` — Closed Shadow DOM draggable animated pixel-heart + ADT Data Viewer overlay (isolated from Care's CSS).
- `src/content.js` & `background.js` — Auto-load controller and restricted `GET /api/v1/encounter/` proxy service worker.
- `popup.html` & `styles.css` — Minimal informational toolbar popup.

## Verification status
| Item | Status |
|---|---|
| `id`, `patient.name`, `patient.date_of_birth` / `patient.year_of_birth`, `patient.gender`, `period.start` | **Verified** |
| `count`, `results`, `limit`, `offset`, active URL `facility` | **Verified** |
| Multi-instance API origin discovery | Uses observed `/api/v1/` Resource Timing origin (fallback: same-origin) |
| Discharge Date (`period.end`) | **Verified** on live encounter response |
| Discharge Reason (`hospitalization.discharge_disposition`, 11 FHIR codes) | **Verified** against `ohcnetwork/care_fe` & live `/locale/en.json` (plus automatic merging of loaded plugin `en.json` overrides per instance) |
| Timezone rule (`Asia/Kolkata` / IST) | **Confirmed** |

## Security & privacy
- Never logs patient names, clinical data, tokens, URLs, or Authorization headers.
- Never hardcodes instance domains, facility UUIDs, bearer tokens, cookies, or credentials.
- In-memory processing only for clinical/encounter data — `chrome.storage.local` stores **only** the floating heart's `{ x, y }` screen position. No external transmissions.
- Background proxy accepts requests only from active Care encounter tabs and strictly for `GET /api/v1/encounter/`.
