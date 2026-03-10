# Dashboard Tester Report
**Generated:** 2026-03-09
**Test File:** `tests/validation/dashboard-gametesting-full.spec.ts`
**Project:** chromium-desktop

---

## Summary
| Metric | Count |
|--------|-------|
| Tests Run | 52 |
| Passed | 40 |
| Failed | 5 |
| Skipped | 7 |
| Bugs Logged | 0 (2 already tracked) |

### Bugs by Priority
| Priority | Count | Status |
|----------|-------|--------|
| P1 (High) | 1 | Already tracked: `betway-automation-1w3` |
| P2 (Medium) | 1 | Already tracked: `betway-automation-pf9` |

### Failures Skipped (Not Bugs)
| Test | Reason |
|------|--------|
| POST /api/pipeline/run with valid game returns 200 + sessionId | Test isolation flake — got 409 because parallel worker left server in "running" state. Passes in isolation. |
| POST /api/pipeline/clear resets session | Test isolation flake — server in "running" state from parallel worker. Passes in isolation. |
| clear button clears log output | Test isolation flake — log output polluted by parallel pipeline run. Passes in isolation. |

---

## Bugs Tracked

### Bug #1: [Functional] Run GGL Sanity button has no click handler
- **Beads ID:** `betway-automation-1w3`
- **Priority:** P1
- **Category:** Functional
- **Test:** `Run GGL Sanity button has a click handler`
- **Description:** `#pt-run-ggl-sanity` button exists in HTML but has no addEventListener registration in gamepulse.js. Clicking it does nothing.
- **Selector:** `#pt-run-ggl-sanity`

### Bug #2: [Functional] Roboflow API key validation alert does not fire
- **Beads ID:** `betway-automation-pf9`
- **Priority:** P2
- **Category:** Functional
- **Test:** `Run Selected alerts when Roboflow enabled with no API key`
- **Description:** When Roboflow is enabled with empty API key and Run Selected is clicked, no validation alert fires. The validation code exists in `startPipelineTests()` at gamepulse.js:908-913 but does not execute.
- **Selector:** `#pt-run-selected`, `#pt-roboflow`

---

## Test Results Detail

### Passed Tests (40)
- manual input fields are visible (URL, name, category, provider, username, password, Add)
- category dropdown has correct options
- run control checkboxes are present
- run buttons are present
- abort button is initially disabled
- select all / deselect all buttons visible
- selected count element visible and starts at zero
- Roboflow toggle is present in actions row
- Roboflow config panel hidden by default
- toggling Roboflow checkbox shows config panel
- toggling Roboflow checkbox hides config panel on uncheck
- Roboflow config panel has API key, model ID, classifier ID and workspace fields
- Roboflow config fields accept known model values
- enabling Roboflow disables Vision AI (mutual exclusion)
- enabling Vision AI disables Roboflow (mutual exclusion)
- POST /api/pipeline/run includes roboflowMatcher when Roboflow enabled
- adding game with URL auto-detects name
- adding game populates manual queue
- empty URL shows validation (alert or no addition)
- fields clear after adding game
- remove button removes game from queue
- catalog grid loads with games
- Select All selects all catalog checkboxes
- Deselect All clears all catalog checkboxes
- selected count updates correctly
- individual checkbox toggle works
- POST /api/pipeline/run with empty games returns 400
- POST /api/pipeline/run while already running returns 409
- GET /api/pipeline/results returns session state
- POST /api/pipeline/abort when idle
- GET /api/pipeline/screenshot with invalid params returns 404
- GET /api/games/catalog returns valid catalog
- logs panel initially hidden
- collapse/expand toggle works
- results panel initially hidden
- download report button disabled initially
- validate report button disabled initially
- modal hidden by default
- escape key closes modal
- overlay click closes modal

### Failed Tests (5)
1. **Run Selected alerts when Roboflow enabled with no API key** — No dialog fired (genuine bug, tracked)
2. **POST /api/pipeline/run with valid game returns 200** — Got 409 (test isolation flake)
3. **POST /api/pipeline/clear resets session** — response.ok() false (test isolation flake)
4. **clear button clears log output** — Log polluted by parallel run (test isolation flake)
5. **Run GGL Sanity button has a click handler** — No handler in gamepulse.js (genuine bug, tracked)

### Skipped Tests (7)
- Vision AI Config: config panel hidden by default
- Vision AI Config: toggling checkbox shows/hides config panel (x2)
- Vision AI Config: API key input and model selector present
- Vision AI Config: custom model selection shows extra fields
- Integration Flow: full flow (add game -> run -> progress -> results)
- Integration Flow: SSE events fire during test run

---

## Recommendations
- **Test isolation:** 3 of 5 failures are caused by parallel workers sharing server state. Consider using `test.describe.serial()` for API-stateful tests, or adding `beforeEach` cleanup that aborts+clears the pipeline.
- **P1 — GGL Sanity handler:** Add `addEventListener('click', ...)` for `#pt-run-ggl-sanity` in gamepulse.js.
- **P2 — Roboflow validation:** Debug why the Roboflow API key alert in `startPipelineTests()` doesn't fire. Check if the toggle component properly updates the checkbox `checked` property.
- **Vision AI tests:** 5 tests skipped — unblock for full coverage.
- **Duplicate Beads issues:** There are 3 duplicate GGL Sanity bugs (`1w3`, `1hf`, `cc5`, `140`). Consider closing duplicates.
