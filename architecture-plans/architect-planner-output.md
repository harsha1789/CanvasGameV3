# Architect Planner Output
**Generated:** 2026-03-04
**Input/Pointers:** Self-discovered
**Codebase Snapshot:** Playwright-based casino game testing framework (v1.0.0) with 13 test spec files across slots/table-games/live-casino/validation, 9 utility modules (canvas-helper, image-template, HAR recorder, load-tester, gameplay-actions, game-validator, game-launch-helpers, test-framework, load-test-report-generator), a GamePulse Express dashboard (server.ts + 3 route files + 6 service files), 18 games in catalog across 4 categories (slots, crash, table, live-casino) and 9 providers. Template matching supports both OpenCV (Python) and JS fallback. Pipeline validation runs an 11-step game test sequence with screenshot diffing.

---

## Executive Summary

The Betway CANVAS-Automation framework is a functionally rich test platform with strong canvas interaction, template matching, HAR-based load testing, and a real-time dashboard. However, it currently operates as a single-user, single-machine tool with no CI/CD integration, no test result persistence, hardcoded credentials scattered across 12+ files, no centralized configuration management, and no structured mechanism to detect, track, or quarantine flaky tests. To elevate this from an effective local tool to an enterprise-grade test automation platform, six strategic enhancements are proposed -- focusing on reliability infrastructure, security hardening, CI/CD pipeline maturity, historical analytics, centralized configuration, and structured error taxonomy.

---

## Feature PRD #1: Flaky Test Detection, Quarantine, and Auto-Retry Intelligence

### Problem Statement
Canvas-based casino game testing is inherently non-deterministic: game load times vary by provider, template matching scores fluctuate with rendering differences, and network conditions affect iframe/canvas availability. Currently, there is no mechanism to distinguish a genuine regression from a flaky test. The `retries: process.env.CI ? 2 : 0` in `playwright.config.ts` blindly retries all failures without tracking patterns. When tests fail intermittently, the team loses confidence in results and wastes time investigating phantom failures.

### Proposed Solution
Introduce a **Flakiness Intelligence Layer** that tracks per-test pass/fail history across runs, computes a flakiness score per test-game combination, automatically quarantines tests that exceed a flakiness threshold, and provides a dashboard view of flakiness trends. The system will use a local SQLite database (zero external dependencies) to persist results and expose data through the existing GamePulse dashboard.

### Scope & Requirements
- **Must Have:**
  - Custom Playwright reporter (`reporters/flakiness-reporter.ts`) that records every test result (test name, game ID, step, pass/fail, duration, error snippet, retry count) to a SQLite database
  - Flakiness score calculation: `flakinessScore = inconsistentRuns / totalRuns` over a rolling 30-run window per test-game pair
  - Quarantine list: tests with flakinessScore > 0.3 are tagged `@quarantined` and auto-skipped in CI (but still run in a separate "quarantine check" job)
  - CLI command `npm run flakiness:report` that generates a flakiness summary
  - Integration with existing `test-framework.ts` fixtures to attach flakiness metadata to `testInfo`
- **Should Have:**
  - GamePulse dashboard tab showing flakiness trends per game, per provider, and per step
  - Auto-retry budget: tests with low flakiness get 0 retries; tests with moderate flakiness get 2 retries; quarantined tests get 3 retries with increased timeouts
  - Failure pattern clustering: group failures by error message similarity (Levenshtein distance) to surface systemic issues
- **Nice to Have:**
  - Slack/Teams webhook notification when a test transitions from stable to flaky
  - ML-lite prediction: flag tests likely to become flaky based on recent score trajectory

### Technical Approach
Create a new Playwright custom reporter that implements `onTestEnd` to write results to `data/flakiness.db` (SQLite via `better-sqlite3`). The reporter will be added to the `reporter` array in both `playwright.config.ts` and `playwright.pipeline.config.ts`. The existing `TestExecutionHelper.retryWithBackoff()` in `utils/test-framework.ts` will be enhanced to consult the flakiness database for dynamic retry counts. A new dashboard route `GET /api/flakiness` will serve trend data to a new UI tab.

### Files Impacted
- **New files:**
  - `reporters/flakiness-reporter.ts` -- custom Playwright reporter
  - `utils/flakiness-db.ts` -- SQLite wrapper for flakiness data
  - `scripts/flakiness-report.ts` -- CLI report generator
  - `dashboard/routes/flakiness-routes.ts` -- API endpoints for flakiness data
- **Modified files:**
  - `playwright.config.ts` -- add reporter to reporter array
  - `playwright.pipeline.config.ts` -- add reporter to reporter array
  - `utils/test-framework.ts` -- add flakiness-aware retry logic to `TestExecutionHelper`
  - `dashboard/server.ts` -- register flakiness routes
  - `dashboard/public/index.html` -- add flakiness tab to UI
  - `dashboard/public/js/gamepulse.js` -- add flakiness chart rendering
  - `package.json` -- add `better-sqlite3` dependency and `flakiness:report` script

### Implementation Prompt
> You are implementing a Flaky Test Detection and Quarantine system for the Betway CANVAS-Automation Playwright framework. The project is at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`.
>
> **Step 1: Database Layer.** Create `utils/flakiness-db.ts`. Use `better-sqlite3` (add to package.json dependencies). The database file should be at `data/flakiness.db`. Create a table `test_results` with columns: `id INTEGER PRIMARY KEY`, `testName TEXT`, `gameId TEXT`, `gameName TEXT`, `step TEXT`, `status TEXT` (passed/failed/skipped), `durationMs INTEGER`, `errorSnippet TEXT`, `retryCount INTEGER`, `runTimestamp TEXT`, `configProject TEXT`. Create a table `flakiness_scores` as a materialized view refreshed on insert. Expose functions: `insertResult(...)`, `getFlakinessScore(testName, gameId): number`, `getQuarantinedTests(): string[]`, `getTrends(gameId?, dayRange?): TrendData[]`.
>
> **Step 2: Custom Reporter.** Create `reporters/flakiness-reporter.ts` implementing Playwright's `Reporter` interface. In `onTestEnd(test, result)`, extract the game ID from the test title or annotations, then call `insertResult(...)`. In `onEnd()`, recalculate flakiness scores and log a summary. Follow the pattern of the existing `['json', { outputFile: 'reports/results.json' }]` reporter in `playwright.config.ts`.
>
> **Step 3: Config Integration.** In `playwright.config.ts`, add `['./reporters/flakiness-reporter.ts']` to the `reporter` array (line ~20). Do the same in `playwright.pipeline.config.ts`. In `utils/test-framework.ts`, modify `TestExecutionHelper.retryWithBackoff()` to accept an optional `testName` + `gameId`, query the flakiness DB for the score, and set `maxRetries` dynamically: score < 0.1 = 1 retry, 0.1-0.3 = 2 retries, > 0.3 = 3 retries with 1.5x timeout multiplier.
>
> **Step 4: Dashboard API.** Create `dashboard/routes/flakiness-routes.ts` with endpoints: `GET /api/flakiness/scores` (all scores), `GET /api/flakiness/trends?gameId=X&days=30` (trend data), `GET /api/flakiness/quarantined` (quarantine list). Register in `dashboard/server.ts` at line ~32 pattern. Add a "Flakiness" tab to `dashboard/public/index.html` with a table and Chart.js line chart (follow existing chart patterns in `dashboard/public/js/charts.js`).
>
> **Step 5: npm script.** Add `"flakiness:report": "ts-node scripts/flakiness-report.ts"` to package.json scripts. The script should print a formatted table of the top-20 flakiest test-game combinations.
>
> **Acceptance Criteria:** Running `npx playwright test` should populate `data/flakiness.db`. The dashboard at `http://localhost:4000` should show a Flakiness tab. `npm run flakiness:report` should output a summary table. No existing tests should break.

### Effort Estimate
- **Complexity:** Medium
- **Files Changed:** ~6
- **New Files:** ~4

### Priority & Rationale
**P1 -- Critical for enterprise readiness.** A QA Director needs to know which test failures are real regressions versus noise. Without flakiness management, teams either over-investigate (wasting time) or under-investigate (missing real bugs). This is the single highest-impact improvement for test reliability confidence.

---

## Feature PRD #2: Centralized Configuration & Secrets Management

### Problem Statement
Credentials (`BETWAY_USERNAME`, `BETWAY_PASSWORD`) are hardcoded with fallback defaults in **12+ files** across the codebase: `pages/LoginPage.ts:309-310`, `pages/GamePage.ts:614,622`, `utils/har-recorder.ts:124-125`, `dashboard/services/recording-service.ts:119-120`, `tests/validation/game-pipeline-validation.spec.ts:1016-1017`, `tests/validation/all-games-validation.spec.ts:306-307,315,319,710,724`, `tests/validation/game-launch-validation.spec.ts:27-28`, `tests/validation/game-launch-checklist.spec.ts:76-77`, `tests/slots/hot-hot-betway.spec.ts:17-18`, and `scripts/generate-test-config-from-csv.ts:90-91`. The default passwords (`1234567890`) are visible in source code. Region configurations are duplicated between `utils/test-framework.ts:loadRegionConfig()` and `playwright.config.ts` projects. There is no validation that required environment variables are set before tests run.

### Proposed Solution
Create a **single-source-of-truth configuration module** (`config/app-config.ts`) that loads, validates, and exposes all configuration. Introduce a `.env.example` file documenting all variables. Replace all 12+ hardcoded credential locations with a single `getCredentials()` call. Add a startup validator that fails fast with clear messages when required config is missing.

### Scope & Requirements
- **Must Have:**
  - `config/app-config.ts` module with typed config object, validation, and export
  - `.env.example` documenting all environment variables with descriptions
  - Refactor all 12+ files to import credentials from `config/app-config.ts` instead of inline `process.env` with hardcoded fallbacks
  - Startup validation: `validateConfig()` function that throws descriptive errors for missing required vars
  - Region config consolidated into `config/regions.json` consumed by both `app-config.ts` and `playwright.config.ts`
- **Should Have:**
  - Support for `.env.local` override (for per-developer settings) loaded after `.env`
  - `npm run config:validate` script that checks all required variables are set
  - Config documentation auto-generated from the typed config interface
- **Nice to Have:**
  - Integration with Azure Key Vault / AWS Secrets Manager via a provider pattern
  - Config encryption for the `.env` file using a local key

### Technical Approach
Create `config/app-config.ts` that uses `dotenv` (already a dependency) to load `.env`, defines a `Config` TypeScript interface, validates required fields, and exports a singleton. The `getCredentials(gameOverrides?)` function will check: (1) per-game overrides passed as arguments, (2) environment variables, (3) never fall back to hardcoded values -- instead throw a clear error. The `loadRegionConfig(region)` function will read from `config/regions.json`. All files currently using `process.env.BETWAY_*` with fallbacks will be updated to use `import { config } from '../config/app-config'`.

### Files Impacted
- **New files:**
  - `config/app-config.ts` -- centralized config module
  - `config/regions.json` -- region definitions
  - `.env.example` -- documented environment variable template
  - `scripts/validate-config.ts` -- config validation CLI
- **Modified files:**
  - `pages/LoginPage.ts` -- replace `process.env.BETWAY_*` with config import (line 309-310)
  - `pages/GamePage.ts` -- replace hardcoded credentials (line 614, 622)
  - `utils/har-recorder.ts` -- replace credentials (line 124-125)
  - `utils/test-framework.ts` -- replace `loadRegionConfig()` to use `config/regions.json` (line 181-209)
  - `dashboard/services/recording-service.ts` -- replace credentials (line 119-120)
  - `tests/validation/game-pipeline-validation.spec.ts` -- replace credentials (line 1016-1017)
  - `tests/validation/all-games-validation.spec.ts` -- replace credentials (line 306-307, 315, 319, 710, 724)
  - `tests/validation/game-launch-validation.spec.ts` -- replace credentials (line 27-28)
  - `tests/validation/game-features-validation.spec.ts` -- replace credentials (line 25-26)
  - `tests/validation/game-launch-checklist.spec.ts` -- replace credentials (line 76-77)
  - `tests/slots/hot-hot-betway.spec.ts` -- replace credentials (line 17-18)
  - `scripts/generate-test-config-from-csv.ts` -- replace credentials (line 90-91)
  - `package.json` -- add `config:validate` script

### Implementation Prompt
> You are implementing Centralized Configuration and Secrets Management for the Betway CANVAS-Automation project at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`.
>
> **Step 1: Create config module.** Create `config/app-config.ts`:
> ```typescript
> import * as dotenv from 'dotenv';
> import * as path from 'path';
> import * as fs from 'fs';
>
> // Load .env then .env.local (override)
> dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
> const localEnv = path.resolve(__dirname, '..', '.env.local');
> if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });
>
> export interface AppConfig {
>   baseUrl: string;
>   dashboardPort: number;
>   credentials: { username: string; password: string };
>   ci: boolean;
>   pipelineFastMode: boolean;
>   pipelineSanityMode: boolean;
>   pipelineImageMatcher: 'opencv' | 'builtin';
>   pipelineAnnotateClicks: boolean;
> }
> ```
> Define `getCredentials(overrides?: { username?: string; password?: string })` that returns overrides if provided, else `process.env.BETWAY_USERNAME`/`BETWAY_PASSWORD`, else throws `Error('BETWAY_USERNAME and BETWAY_PASSWORD must be set in .env')`. **NEVER** fall back to hardcoded values. Export a `config` singleton and a `validateConfig()` function.
>
> **Step 2: Create `.env.example`.** Document every env var used in the project: `BASE_URL`, `BETWAY_USERNAME`, `BETWAY_PASSWORD`, `DASHBOARD_PORT`, `CI`, `PIPELINE_FAST_MODE`, `PIPELINE_SANITY_MODE`, `PIPELINE_IMAGE_MATCHER`, `PIPELINE_ANNOTATE_CLICKS`, `PIPELINE_GAMES_JSON`, `PIPELINE_TEST_TIMEOUT_MS`, `START_SERVER`, `DASHBOARD_URL`, `REPORT_PATH`.
>
> **Step 3: Create `config/regions.json`.** Move the region configs from `utils/test-framework.ts` lines 181-209 into JSON format: `{ "za": { "baseURL": "...", "locale": "en-ZA", "currency": "ZAR", "timezone": "Africa/Johannesburg" }, ... }`.
>
> **Step 4: Refactor all credential usages.** In each of the following files, replace `process.env.BETWAY_USERNAME || '222212222'` and `process.env.BETWAY_PASSWORD || '1234567890'` with `import { getCredentials } from '../config/app-config'` (adjust relative path) then `const { username, password } = getCredentials()`:
> - `pages/LoginPage.ts` (line 309-310)
> - `pages/GamePage.ts` (line 614, 622)
> - `utils/har-recorder.ts` (line 124-125)
> - `dashboard/services/recording-service.ts` (line 119-120)
> - `tests/validation/game-pipeline-validation.spec.ts` (line 1016-1017) -- here use `getCredentials({ username: currentGame?.username, password: currentGame?.password })`
> - `tests/validation/all-games-validation.spec.ts` (line 306-307, 315, 319, 710, 724)
> - `tests/validation/game-launch-validation.spec.ts` (line 27-28)
> - `tests/validation/game-features-validation.spec.ts` (line 25-26)
> - `tests/validation/game-launch-checklist.spec.ts` (line 76-77)
> - `tests/slots/hot-hot-betway.spec.ts` (line 17-18)
> - `scripts/generate-test-config-from-csv.ts` (line 90-91)
>
> **Step 5: Validation script.** Add `"config:validate": "ts-node scripts/validate-config.ts"` to package.json. The script imports `validateConfig()` and reports all missing variables in a single error message.
>
> **Acceptance Criteria:** `grep -r "222212222" --include="*.ts"` returns zero results. `grep -r "1234567890" --include="*.ts"` returns zero results. All tests still compile and run when `.env` has the credentials set. Running without `.env` throws a clear error message naming the missing variables.

### Effort Estimate
- **Complexity:** Medium
- **Files Changed:** ~14
- **New Files:** ~4

### Priority & Rationale
**P1 -- Security critical.** Hardcoded credentials in source code are an immediate security risk. Any code review or audit would flag this. Centralizing config also reduces maintenance burden across 12+ files and prevents config drift between environments.

---

## Feature PRD #3: CI/CD Pipeline Integration with GitHub Actions

### Problem Statement
The project has `process.env.CI` checks in `playwright.config.ts` (lines 15-17) but no actual CI/CD pipeline definition (no `.github/workflows/`, no `azure-pipelines.yml`, no `Jenkinsfile`). The pipeline validation tests exist but are designed to run only locally via the dashboard. There is no automated way to run tests on pull requests, schedule nightly regression runs, or generate reports that are accessible to the broader team. The `playwright.pipeline.config.ts` extends timeouts for pipeline use but has no pipeline to consume it.

### Proposed Solution
Implement a **multi-stage GitHub Actions pipeline** with: (1) a PR check workflow that runs a fast sanity subset, (2) a nightly full regression workflow, (3) automated Playwright report publishing to GitHub Pages, and (4) a manual dispatch workflow for on-demand testing of specific games or categories.

### Scope & Requirements
- **Must Have:**
  - `.github/workflows/pr-check.yml` -- runs `test:fast:validation` on every PR, uses `playwright.pipeline.config.ts`, uploads Playwright HTML report as artifact
  - `.github/workflows/nightly-regression.yml` -- scheduled cron job running the full game pipeline validation with all 18 games, uploads report + screenshots
  - `.github/workflows/manual-test.yml` -- workflow_dispatch with inputs for game category, specific game IDs, fast mode toggle
  - Playwright report published as GitHub Pages artifact or downloadable zip
  - Matrix strategy for chromium-desktop (required) + firefox-desktop (optional/allow-failure)
- **Should Have:**
  - Test result summary posted as a PR comment using `actions/github-script`
  - Slack notification on nightly failure via webhook
  - Caching of Playwright browsers (`~/.cache/ms-playwright`) for faster runs
  - Dashboard health check step that starts the dashboard server and runs `tests/validation/dashboard-game-testing-ui.spec.ts`
- **Nice to Have:**
  - Parallel sharding across multiple runners for the 18-game catalog
  - GitHub Actions integration with the flakiness database (upload/download artifact between runs)
  - Badge in README showing latest pipeline status

### Technical Approach
GitHub Actions workflows will use `mcr.microsoft.com/playwright:v1.40.0-jammy` Docker image for consistent browser versions. Secrets (`BETWAY_USERNAME`, `BETWAY_PASSWORD`, `BASE_URL`) will be stored in GitHub repository secrets and passed as environment variables. The PR check will use `PIPELINE_FAST_MODE=1` and `PIPELINE_SANITY_MODE=1` for speed. The nightly run will use full mode. Reports will be uploaded using `actions/upload-artifact@v4` and optionally published to GitHub Pages using `actions/deploy-pages@v4`.

### Files Impacted
- **New files:**
  - `.github/workflows/pr-check.yml`
  - `.github/workflows/nightly-regression.yml`
  - `.github/workflows/manual-test.yml`
- **Modified files:**
  - `playwright.pipeline.config.ts` -- ensure it works headless in CI (already does)
  - `package.json` -- add `test:ci:fast` and `test:ci:full` scripts that set `CI=1` and use pipeline config

### Implementation Prompt
> You are implementing CI/CD Pipeline Integration with GitHub Actions for the Betway CANVAS-Automation project at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`.
>
> **Step 1: PR Check Workflow.** Create `.github/workflows/pr-check.yml`:
> - Trigger: `pull_request` on `main`
> - Jobs: `test` running on `ubuntu-latest`
> - Steps: checkout, setup Node.js 20, `npm ci`, install Playwright browsers (`npx playwright install --with-deps chromium`), run `npx playwright test tests/validation/game-pipeline-validation.spec.ts --config=playwright.pipeline.config.ts --project=chromium-desktop --workers=2` with env vars `CI=1`, `PIPELINE_FAST_MODE=1`, `PIPELINE_SANITY_MODE=1`, `BASE_URL=${{ secrets.BASE_URL }}`, `BETWAY_USERNAME=${{ secrets.BETWAY_USERNAME }}`, `BETWAY_PASSWORD=${{ secrets.BETWAY_PASSWORD }}`
> - Upload `playwright-report/` and `reports/` as artifacts using `actions/upload-artifact@v4` with `if: always()`
> - Add a step using `actions/github-script@v7` to post a comment on the PR with test result summary (parse `reports/results.json`)
> - Cache `~/.cache/ms-playwright` using `actions/cache@v4` keyed on playwright version
>
> **Step 2: Nightly Regression Workflow.** Create `.github/workflows/nightly-regression.yml`:
> - Trigger: `schedule: [cron: '0 2 * * *']` (2 AM UTC daily) + `workflow_dispatch`
> - Jobs: `full-regression` running on `ubuntu-latest` with 30-minute timeout
> - Steps: same setup as PR check but run ALL games with `PIPELINE_FAST_MODE=0`
> - Use matrix strategy: `project: [chromium-desktop, firefox-desktop]` with firefox as `continue-on-error: true`
> - Upload artifacts: `playwright-report/`, `reports/pipeline-validation/`, `reports/results.json`
> - Add Slack notification step on failure: `curl -X POST ${{ secrets.SLACK_WEBHOOK_URL }}` (skip if secret not set)
>
> **Step 3: Manual Test Workflow.** Create `.github/workflows/manual-test.yml`:
> - Trigger: `workflow_dispatch` with inputs: `game_category` (choice: all/slots/crash-games/table-game/live-casino), `game_ids` (string, comma-separated, optional), `fast_mode` (boolean, default true)
> - Build the `PIPELINE_GAMES_JSON` env var from inputs to filter which games run
> - Same test execution pattern as nightly but with input-driven config
>
> **Step 4: Package.json scripts.** Add to `package.json` scripts:
> - `"test:ci:fast": "CI=1 PIPELINE_FAST_MODE=1 playwright test tests/validation/game-pipeline-validation.spec.ts --config=playwright.pipeline.config.ts --project=chromium-desktop --workers=2"`
> - `"test:ci:full": "CI=1 playwright test tests/validation/game-pipeline-validation.spec.ts --config=playwright.pipeline.config.ts --project=chromium-desktop --workers=1"`
>
> **Acceptance Criteria:** All three workflow files are valid YAML. `act -l` (if available) lists the workflows. The PR check workflow takes < 15 minutes. Secrets are never logged. Playwright reports are downloadable as artifacts.

### Effort Estimate
- **Complexity:** Medium
- **Files Changed:** ~2
- **New Files:** ~3

### Priority & Rationale
**P1 -- Fundamental for enterprise operations.** Without CI/CD, every test run requires manual intervention on a developer's machine. Enterprise QA teams need automated regression detection on every code change and scheduled nightly runs with accessible reports. This is table stakes for any production test automation platform.

---

## Feature PRD #4: Historical Test Analytics & Trend Dashboard

### Problem Statement
Test results are ephemeral -- each run overwrites the previous `reports/results.json` and `playwright-report/`. There is no way to answer critical enterprise questions: "Are our games getting more stable over time?", "Which provider's games have the most failures?", "What is our average test duration trend?", "How does game-launch success rate compare across regions?". The GamePulse dashboard shows current-session data only; it has no historical dimension.

### Proposed Solution
Implement a **Historical Analytics Engine** that persists every test run's results to a time-series database (SQLite for zero-ops deployment), computes aggregate metrics, and exposes trend visualization through the GamePulse dashboard. This transforms GamePulse from a session monitor into a strategic analytics tool.

### Scope & Requirements
- **Must Have:**
  - `utils/analytics-db.ts` -- SQLite database storing: `test_runs` table (run_id, timestamp, config_project, total_tests, passed, failed, duration_ms, git_sha), `test_case_results` table (run_id, test_name, game_id, game_name, category, provider, status, duration_ms, step_results JSON, error_message)
  - Playwright custom reporter `reporters/analytics-reporter.ts` that writes to the analytics DB after every run
  - Dashboard "Analytics" tab with four charts: (a) Pass rate over time (line), (b) Failures by provider (bar), (c) Average duration by game category (bar), (d) Top 10 slowest games trend (table)
  - API endpoints: `GET /api/analytics/summary?days=30`, `GET /api/analytics/trends?metric=passRate&groupBy=provider`, `GET /api/analytics/runs` (paginated list of historical runs)
- **Should Have:**
  - Per-game drill-down: click a game name to see its full test history
  - Export analytics data as CSV for external reporting tools
  - Comparison view: compare two runs side by side (e.g., before/after a deployment)
  - Git SHA tracking: correlate test results with code changes
- **Nice to Have:**
  - Automated anomaly detection: alert when pass rate drops > 10% from rolling average
  - Provider SLA tracking: compute uptime/availability scores per game provider based on test results
  - Integration with Grafana via a Prometheus metrics endpoint

### Technical Approach
The analytics database (`data/analytics.db`) will be a SQLite database managed by `better-sqlite3` (shared dependency with PRD #1). A new Playwright reporter `reporters/analytics-reporter.ts` will collect results in `onTestEnd` and batch-write in `onEnd`. The dashboard will add a new "Analytics" tab following the existing tab pattern in `dashboard/public/index.html` (the app already uses a tab-based SPA architecture). Chart.js (already used in `dashboard/public/js/charts.js`) will render trend visualizations. The existing SSE infrastructure in `dashboard/routes/sse-routes.ts` can be extended to push live analytics updates during test runs.

### Files Impacted
- **New files:**
  - `utils/analytics-db.ts` -- database layer
  - `reporters/analytics-reporter.ts` -- Playwright reporter
  - `dashboard/routes/analytics-routes.ts` -- REST API endpoints
  - `dashboard/public/js/analytics.js` -- frontend charting logic
- **Modified files:**
  - `playwright.config.ts` -- add analytics reporter
  - `playwright.pipeline.config.ts` -- add analytics reporter
  - `dashboard/server.ts` -- register analytics routes
  - `dashboard/public/index.html` -- add Analytics tab
  - `dashboard/public/css/gamepulse.css` -- styles for analytics components
  - `package.json` -- add `analytics:export` script

### Implementation Prompt
> You are implementing Historical Test Analytics for the Betway CANVAS-Automation project at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`.
>
> **Step 1: Analytics Database.** Create `utils/analytics-db.ts` using `better-sqlite3`. Database file: `data/analytics.db`. Tables:
> - `test_runs`: `run_id TEXT PRIMARY KEY`, `started_at TEXT`, `ended_at TEXT`, `config_project TEXT`, `total_tests INTEGER`, `passed INTEGER`, `failed INTEGER`, `skipped INTEGER`, `total_duration_ms INTEGER`, `git_sha TEXT`, `git_branch TEXT`, `ci_run_id TEXT`
> - `test_case_results`: `id INTEGER PRIMARY KEY`, `run_id TEXT REFERENCES test_runs`, `test_name TEXT`, `game_id TEXT`, `game_name TEXT`, `category TEXT`, `provider TEXT`, `status TEXT`, `duration_ms INTEGER`, `error_message TEXT`, `retry_count INTEGER`, `step_results TEXT` (JSON array of step pass/fail)
>
> Expose functions: `createRun(...)`, `addTestResult(...)`, `getSummary(days)`, `getTrends(metric, groupBy, days)`, `getRunList(page, pageSize)`, `getGameHistory(gameId, limit)`, `exportCsv(runId?): string`.
>
> **Step 2: Playwright Reporter.** Create `reporters/analytics-reporter.ts`. In `onBegin(config, suite)`, create a new run with `createRun({ configProject: config.projects[0]?.name, gitSha: execSync('git rev-parse HEAD').toString().trim() })`. In `onTestEnd(test, result)`, parse the game ID and name from the test title (existing tests use the pattern `'[gameId] Step N: ...'`), then call `addTestResult(...)`. In `onEnd(result)`, finalize the run with totals.
>
> **Step 3: Dashboard API.** Create `dashboard/routes/analytics-routes.ts` with Router. Endpoints:
> - `GET /api/analytics/summary?days=30` -- returns `{ passRate, totalRuns, totalTests, avgDuration, byProvider: [...], byCategory: [...] }`
> - `GET /api/analytics/trends?metric=passRate&groupBy=provider&days=30` -- returns time-series data for Chart.js
> - `GET /api/analytics/runs?page=1&pageSize=20` -- paginated run list
> - `GET /api/analytics/game/:gameId?limit=50` -- per-game history
> - `GET /api/analytics/export?format=csv&runId=X` -- CSV export
> Register in `dashboard/server.ts` at line 32: `app.use('/api/analytics', analyticsRouter);`
>
> **Step 4: Dashboard UI.** Add an "Analytics" tab to `dashboard/public/index.html` following the existing tab structure. Create `dashboard/public/js/analytics.js` that fetches from the API endpoints and renders four Chart.js charts: pass rate line chart, failures by provider horizontal bar, avg duration by category bar, and a sortable HTML table of the top 10 slowest games. Use the existing CSS class patterns from `dashboard/public/css/gamepulse.css`.
>
> **Acceptance Criteria:** After running `npx playwright test` twice, `GET /api/analytics/summary?days=30` returns data with `totalRuns: 2`. The Analytics tab shows charts with real data. `GET /api/analytics/export?format=csv` returns a downloadable CSV. The database file persists between runs.

### Effort Estimate
- **Complexity:** High
- **Files Changed:** ~6
- **New Files:** ~4

### Priority & Rationale
**P2 -- Strategic for QA leadership.** A VP of Engineering or QA Director needs trend data to make investment decisions: "Should we allocate more time to test infrastructure?", "Is quality improving?", "Which provider needs attention?". Historical analytics transforms test automation from a pass/fail gate into a strategic intelligence tool.

---

## Feature PRD #5: Structured Error Taxonomy & Intelligent Failure Classification

### Problem Statement
When a test fails, the current output is a raw error message like `"Spin validation failed: Timeout 15000ms exceeded"` or `"Game loading failed: waiting for selector"`. These messages give no indication of *where* in the system the failure occurred (network, game provider, framework, environment) or *what action* to take. The pipeline validation test (`game-pipeline-validation.spec.ts`) produces step-level PASS/FAIL results but classifies all failures the same way. The dashboard's `StepResult` type (in `pipeline-routes.ts`) has only `status: 'PASS' | 'FAIL' | 'WARN' | 'SKIP'` with a free-text `details` field -- no structured taxonomy.

### Proposed Solution
Introduce a **Failure Taxonomy** that classifies every test failure into a structured category (environment, provider, framework, network, authentication, game-state) with a severity level and suggested remediation. This enables automated routing (provider issue = escalate to provider; auth issue = check credentials; framework issue = file bug), reduces MTTR, and gives leadership clear failure breakdowns.

### Scope & Requirements
- **Must Have:**
  - `utils/error-taxonomy.ts` -- defines the taxonomy enum, classification function, and remediation map
  - Error categories: `NETWORK_TIMEOUT`, `PROVIDER_ERROR`, `AUTH_FAILURE`, `GAME_LOAD_FAILURE`, `CANVAS_NOT_FOUND`, `IFRAME_CROSS_ORIGIN`, `TEMPLATE_MATCH_FAILURE`, `ELEMENT_NOT_VISIBLE`, `ENVIRONMENT_ERROR`, `FRAMEWORK_BUG`, `UNKNOWN`
  - Classification function: `classifyError(error: Error, context: { step: string; gameId: string; url: string }): ClassifiedError`
  - Integration with `game-pipeline-validation.spec.ts` -- every `StepResult` gets an `errorCategory` and `remediation` field
  - Dashboard failure breakdown: pie chart showing error categories distribution
- **Should Have:**
  - Pattern matching against known error signatures (e.g., `Error XXXXX` from `game-launch-helpers.ts:105` maps to `PROVIDER_ERROR`)
  - Auto-retry only for transient categories (`NETWORK_TIMEOUT`, `GAME_LOAD_FAILURE`) but not for `AUTH_FAILURE` or `PROVIDER_ERROR`
  - Remediation guide: each category maps to an actionable message (e.g., `NETWORK_TIMEOUT` = "Check VPN connection and proxy settings")
- **Nice to Have:**
  - ML-based classification that learns from manual re-classifications
  - Integration with JIRA/ServiceNow to auto-create tickets categorized by error type

### Technical Approach
Create `utils/error-taxonomy.ts` with a `classifyError()` function that uses regex pattern matching on error messages, stack traces, and context (which step failed, what URL was being accessed). The function returns a `ClassifiedError` object with `category`, `severity` (critical/high/medium/low), `remediation` text, and `retryable` boolean. The `StepResult` interface in `dashboard/routes/pipeline-routes.ts` (line 41) will be extended with `errorCategory?: string` and `remediation?: string`. The pipeline validation test will call `classifyError()` in every catch block. The dashboard will add a failure breakdown chart to the pipeline results view.

### Files Impacted
- **New files:**
  - `utils/error-taxonomy.ts` -- taxonomy definitions and classifier
- **Modified files:**
  - `dashboard/routes/pipeline-routes.ts` -- extend `StepResult` interface (line 41-46) with `errorCategory` and `remediation`
  - `tests/validation/game-pipeline-validation.spec.ts` -- wrap catch blocks with `classifyError()` calls
  - `utils/game-validator.ts` -- add error classification to `ValidationResult` interface (line 24-29)
  - `utils/game-launch-helpers.ts` -- classify errors in `isGamePlayable()` and `verifyCreditsWithRetry()`
  - `dashboard/public/index.html` -- add failure breakdown chart to pipeline results section
  - `dashboard/public/js/gamepulse.js` -- render failure category pie chart

### Implementation Prompt
> You are implementing a Structured Error Taxonomy and Failure Classification system for the Betway CANVAS-Automation project at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`.
>
> **Step 1: Taxonomy Module.** Create `utils/error-taxonomy.ts`:
> ```typescript
> export enum ErrorCategory {
>   NETWORK_TIMEOUT = 'NETWORK_TIMEOUT',
>   PROVIDER_ERROR = 'PROVIDER_ERROR',
>   AUTH_FAILURE = 'AUTH_FAILURE',
>   GAME_LOAD_FAILURE = 'GAME_LOAD_FAILURE',
>   CANVAS_NOT_FOUND = 'CANVAS_NOT_FOUND',
>   IFRAME_CROSS_ORIGIN = 'IFRAME_CROSS_ORIGIN',
>   TEMPLATE_MATCH_FAILURE = 'TEMPLATE_MATCH_FAILURE',
>   ELEMENT_NOT_VISIBLE = 'ELEMENT_NOT_VISIBLE',
>   ENVIRONMENT_ERROR = 'ENVIRONMENT_ERROR',
>   FRAMEWORK_BUG = 'FRAMEWORK_BUG',
>   UNKNOWN = 'UNKNOWN',
> }
>
> export interface ClassifiedError {
>   category: ErrorCategory;
>   severity: 'critical' | 'high' | 'medium' | 'low';
>   remediation: string;
>   retryable: boolean;
>   originalMessage: string;
> }
> ```
> Implement `classifyError(error: Error, context: { step: string; gameId: string; url?: string }): ClassifiedError`. Classification rules:
> - Message contains `Timeout` + context step is lobby/navigation = `NETWORK_TIMEOUT` (retryable, medium)
> - Message contains `Error \d{4,}` (matching `game-launch-helpers.ts` line 105 pattern) = `PROVIDER_ERROR` (not retryable, high)
> - Message contains `login` or `credential` or `password` = `AUTH_FAILURE` (not retryable, critical)
> - Message contains `canvas` and `not found`/`not visible` = `CANVAS_NOT_FOUND` (retryable, high)
> - Message contains `cross-origin` or `SecurityError` = `IFRAME_CROSS_ORIGIN` (not retryable, medium)
> - Message contains `template` or `score` = `TEMPLATE_MATCH_FAILURE` (retryable, low)
> - Message contains `loading` or `domcontentloaded` = `GAME_LOAD_FAILURE` (retryable, high)
> - Default = `UNKNOWN` (retryable, medium)
>
> Add a `REMEDIATION_MAP` Record mapping each category to an actionable string.
>
> **Step 2: Extend StepResult.** In `dashboard/routes/pipeline-routes.ts`, extend the `StepResult` interface (around line 41) to add `errorCategory?: string` and `remediation?: string`. Update the `GameResult` interface to include a computed `failureSummary?: Record<string, number>` (counts by error category).
>
> **Step 3: Integrate into pipeline validation.** In `tests/validation/game-pipeline-validation.spec.ts`, import `classifyError` from `utils/error-taxonomy.ts`. In every step's catch block where a `StepResult` with `status: 'FAIL'` is created, add: `const classified = classifyError(error, { step: stepName, gameId: currentGame.id, url: page.url() })` and set `stepResult.errorCategory = classified.category` and `stepResult.remediation = classified.remediation`.
>
> **Step 4: Dashboard visualization.** In `dashboard/public/index.html`, add a pie chart (using Chart.js) to the pipeline results section that shows the distribution of error categories across all failed steps. The data comes from the existing `/api/pipeline/results` endpoint enhanced with the new fields.
>
> **Acceptance Criteria:** When a test fails, the step result JSON includes `errorCategory` and `remediation` fields. The dashboard shows a failure breakdown pie chart after a pipeline run. Running `classifyError(new Error('Timeout 15000ms exceeded'), { step: 'lobby', gameId: 'starburst' })` returns `{ category: 'NETWORK_TIMEOUT', retryable: true, ... }`.

### Effort Estimate
- **Complexity:** Medium
- **Files Changed:** ~6
- **New Files:** ~1

### Priority & Rationale
**P2 -- Critical for operational efficiency.** Without failure classification, triage is manual and slow. Enterprise teams need to quickly answer: "Is this a provider outage, a framework bug, or an environment issue?" Structured error taxonomy enables automated routing, reduces MTTR, and feeds into SLA reporting for game providers.

---

## Feature PRD #6: Multi-Environment & Test Data Management

### Problem Statement
The framework is hardcoded to a single environment (`https://www.betway.co.za`) with a single set of credentials. While `playwright.config.ts` defines regional projects (`betway-za`, `betway-ng`, `betway-ke`), these only set `baseURL` and locale -- they do not configure credentials, game catalogs, or test data per region. The game catalog (`config/games-catalog.json`) is a single file with 18 games from Betway ZA. There is no way to manage test data for different environments (staging vs production), different regions, or different test accounts (fresh account vs account with balance vs restricted account). The `har-load-test-config.json` is a single static file with no per-environment overrides.

### Proposed Solution
Implement a **Multi-Environment Configuration System** that supports environment profiles (dev, staging, production) and region profiles (za, ng, ke, gh), each with their own credentials, game catalog, base URLs, and test data. Add a test data factory that manages different account states for different test scenarios.

### Scope & Requirements
- **Must Have:**
  - `config/environments/` directory with per-environment configs: `staging.json`, `production.json`
  - `config/regions/` directory with per-region game catalogs: `za-games.json`, `ng-games.json`, `ke-games.json`
  - `ENV_PROFILE` environment variable (defaults to `production`) that selects the active environment config
  - `REGION` environment variable (defaults to `za`) that selects the active region and game catalog
  - Environment-aware config loader in `config/app-config.ts` that merges base + environment + region configs
  - Test data fixtures: `config/test-accounts.json` mapping account types to env-specific credentials
- **Should Have:**
  - `npm run test:staging` and `npm run test:production` convenience scripts
  - Per-environment HAR load test configs (staging has relaxed thresholds vs production)
  - Dashboard environment selector dropdown that switches the active profile
  - Game catalog merging: base catalog + region-specific additions/overrides
- **Nice to Have:**
  - Test data seeding script that creates test accounts via API (if available)
  - Environment health check: verify base URL is reachable before starting tests
  - Docker Compose setup with different environment profiles

### Technical Approach
Create a `config/environments/` directory with JSON files per environment. Each file specifies `baseURL`, `credentials` (referencing env vars per environment: `BETWAY_USERNAME_STAGING`, etc.), timeout overrides, and retry counts. The `config/app-config.ts` module (from PRD #2) will be extended with an `loadEnvironment(envProfile, region)` function that deep-merges configs in order: base -> environment -> region. The `playwright.config.ts` regional projects will be generated dynamically from `config/regions/` files instead of being hardcoded. The game catalog loader in `dashboard/routes/api-routes.ts:loadGameCatalog()` (line 77) will be updated to load the region-specific catalog.

### Files Impacted
- **New files:**
  - `config/environments/staging.json`
  - `config/environments/production.json`
  - `config/regions/za-games.json` (move current `games-catalog.json` content)
  - `config/regions/ng-games.json` (placeholder with region-specific games)
  - `config/regions/ke-games.json` (placeholder)
  - `config/test-accounts.json` -- account type mappings
- **Modified files:**
  - `config/app-config.ts` -- add environment/region loading (from PRD #2, extend it)
  - `playwright.config.ts` -- dynamically generate regional projects from `config/regions/`
  - `dashboard/routes/api-routes.ts` -- update `loadGameCatalog()` (line 77) to be region-aware
  - `dashboard/routes/pipeline-routes.ts` -- update catalog loading to be region-aware
  - `dashboard/public/index.html` -- add environment/region selector
  - `package.json` -- add `test:staging` and `test:production` scripts

### Implementation Prompt
> You are implementing Multi-Environment and Test Data Management for the Betway CANVAS-Automation project at `D:/BETWAY/CANVAS-automation/betway-automation/betway-automation`. This builds on the centralized config module from PRD #2 (`config/app-config.ts`).
>
> **Step 1: Environment configs.** Create `config/environments/production.json`:
> ```json
> {
>   "name": "production",
>   "baseURL": "https://www.betway.co.za",
>   "credentialEnvVars": { "username": "BETWAY_USERNAME", "password": "BETWAY_PASSWORD" },
>   "timeouts": { "navigation": 30000, "action": 15000, "test": 120000 },
>   "retries": 2,
>   "workers": 1
> }
> ```
> Create `config/environments/staging.json` with staging URL, separate credential env vars (`BETWAY_USERNAME_STAGING`, `BETWAY_PASSWORD_STAGING`), and relaxed timeouts (2x).
>
> **Step 2: Region game catalogs.** Move the `games` array from `config/games-catalog.json` into `config/regions/za-games.json`. Create `config/regions/ng-games.json` and `config/regions/ke-games.json` as stubs with `{ "region": "ng", "games": [] }`. Keep `config/games-catalog.json` as a backward-compatible wrapper that loads from the active region.
>
> **Step 3: Extend app-config.ts.** Add to `config/app-config.ts`:
> - `ENV_PROFILE` env var support (default: `production`)
> - `REGION` env var support (default: `za`)
> - `loadEnvironmentConfig()`: reads `config/environments/${ENV_PROFILE}.json`
> - `loadRegionCatalog()`: reads `config/regions/${REGION}-games.json`
> - Deep merge: base config <- environment config <- region overrides
> - Export `getGameCatalog(): GameCatalog` that returns the region-specific catalog
>
> **Step 4: Test account fixtures.** Create `config/test-accounts.json`:
> ```json
> {
>   "accounts": {
>     "standard": { "description": "Normal account with balance", "envVars": { "username": "BETWAY_USERNAME", "password": "BETWAY_PASSWORD" } },
>     "fresh": { "description": "New account, no play history", "envVars": { "username": "BETWAY_FRESH_USERNAME", "password": "BETWAY_FRESH_PASSWORD" } },
>     "restricted": { "description": "Account with responsible gambling limits", "envVars": { "username": "BETWAY_RESTRICTED_USERNAME", "password": "BETWAY_RESTRICTED_PASSWORD" } }
>   }
> }
> ```
>
> **Step 5: Playwright config integration.** In `playwright.config.ts`, dynamically generate regional projects by reading `config/regions/` directory. Replace the hardcoded `betway-za`, `betway-ng`, `betway-ke` blocks (lines 94-116) with a loop that reads region configs.
>
> **Step 6: Dashboard integration.** Update `loadGameCatalog()` in `dashboard/routes/api-routes.ts` (line 77) to use `getGameCatalog()` from `config/app-config.ts`. Add an environment/region selector dropdown to the dashboard header in `dashboard/public/index.html`.
>
> **Step 7: Convenience scripts.** Add to `package.json`:
> - `"test:staging": "ENV_PROFILE=staging REGION=za npx playwright test --config=playwright.pipeline.config.ts"`
> - `"test:production": "ENV_PROFILE=production REGION=za npx playwright test"`
> - `"test:region:ng": "REGION=ng npx playwright test --project=betway-ng"`
>
> **Acceptance Criteria:** Setting `ENV_PROFILE=staging REGION=ng` loads staging URL + NG games catalog. The default behavior (no env vars) matches current production/ZA behavior exactly (backward compatible). The dashboard shows the active environment and region. `config/games-catalog.json` still works as a fallback.

### Effort Estimate
- **Complexity:** High
- **Files Changed:** ~7
- **New Files:** ~6

### Priority & Rationale
**P3 -- Essential for multi-market expansion.** Betway operates in multiple African markets (ZA, NG, KE, GH). Testing each market requires different game catalogs, base URLs, and credentials. Currently this requires manual `.env` file editing. An enterprise platform must support multi-environment testing as a first-class feature, especially for pre-production validation.

---

## Implementation Roadmap
| Phase | Features | Dependencies |
|-------|----------|-------------|
| Phase 1 (Foundation) | PRD #2: Centralized Config & Secrets, PRD #3: CI/CD Pipeline | None -- these are independent prerequisites |
| Phase 2 (Reliability) | PRD #1: Flaky Test Detection, PRD #5: Error Taxonomy | Phase 1 (needs centralized config for DB paths; needs CI to collect multi-run data) |
| Phase 3 (Intelligence) | PRD #4: Historical Analytics, PRD #6: Multi-Environment | Phase 1 + Phase 2 (analytics needs the reporter pattern from PRD #1; multi-env extends PRD #2 config) |

---

## Risk Assessment
| Risk | Impact | Mitigation |
|------|--------|-----------|
| SQLite dependency (`better-sqlite3`) has native bindings that may fail to compile in CI Linux containers | PRD #1 and #4 blocked in CI | Use the `better-sqlite3` prebuilt binaries, or fallback to `sql.js` (pure WASM). Test the npm install in the GitHub Actions workflow first. |
| Removing hardcoded credential fallbacks (PRD #2) breaks tests for developers who don't have `.env` set up | All local test runs fail | Ship `.env.example` with clear instructions. Add a `postinstall` script that warns if `.env` is missing. Make `getCredentials()` throw a descriptive error. |
| CI/CD pipeline (PRD #3) will incur costs from GitHub Actions minutes for nightly runs against production Betway site | Budget overrun, rate limiting by Betway | Use `PIPELINE_FAST_MODE=1` for PR checks (minimal games). Schedule nightly runs only on weekdays. Implement request throttling in load tests. Add concurrency limits to workflows. |
| Historical analytics database (PRD #4) can grow unbounded over time | Disk space, query performance | Add a retention policy (auto-delete runs older than 90 days). Use indexed columns for common queries. Implement pagination on all list endpoints. |
| Multi-environment config (PRD #6) increases complexity of the config system | Config bugs, environment confusion | Default behavior must be 100% backward compatible. Add a `config:validate` step that runs before tests. Log the active environment/region at test start. |
| OpenCV Python dependency for template matching is fragile across environments | Template-based steps fail in CI | The existing fallback to JS-based matching (`image-template.ts` lines 42-45) handles this. Ensure `PIPELINE_IMAGE_MATCHER=builtin` is set in CI workflows as a safety net. |
