# GamePulse Demo Talk Track -- Game Testing Tab

## Opening (30 sec)
> "This is GamePulse -- our in-house automation framework for validating casino games across Betway regions. What you're seeing is the **Game Testing** tab, which runs an **11-step validation pipeline** on any game -- fully automated, on canvas-based games that have no DOM to inspect."

---

## Section 1: Game Input (1-2 min)
> "There are two ways to add games:"
- **Manual URL** -- paste any Betway game URL, optionally provide region-specific credentials
- **Game Catalog** -- expandable catalog with search, select individual games or click "All" for the full suite

> "The catalog currently has 350+ games across slots, table games, and live casino -- organized by provider."

---

## Section 2: Run Options (2 min)
Walk through each option:

| Option | What it does |
|---|---|
| **Headed Mode** | Shows the browser live on the host machine |
| **Click Annotation** | Draws red circles on controls it clicked -- visual proof |
| **Launch Sanity Only** | Steps 1-5 only -- quick health check |
| **Live View** | Streams screenshots to the dashboard in real-time -- works for **remote users** too |

> "So even if you're running this on a server, the team can watch the test execute from their browser."

---

## Section 3: Vision Providers (2 min)
> "This is where it gets interesting. Games render on HTML Canvas -- no buttons, no DOM elements. So we built a **3-tier vision system**:"

| Provider | How it works |
|---|---|
| **OpenCV Template** | Pixel-level template matching -- fastest, works for known UI patterns |
| **Vision AI (Midscene.js)** | Multimodal AI (Gemini/GPT-4o/Claude) -- describes what to find, AI locates it |
| **Roboflow** | Custom-trained object detection models -- detects spin buttons, bet controls, etc. |

> "They cascade: OpenCV first, then Roboflow, then AI. So we get speed where we can, intelligence where we need it."

---

## Section 4: The 11-Step Pipeline (3-4 min)
> "Every game goes through 11 validation steps:"

| Step | What it validates |
|---|---|
| 1. **Lobby** | Game tile found in casino lobby |
| 2. **Play** | Play/launch button clicked successfully |
| 3. **Load** | Game canvas loaded and rendered |
| 4. **Continue** | Age gate / terms popups handled |
| 5. **Credits** | Balance/credits detected on screen |
| 6. **Spin** | Spin button found and clicked, reels animated |
| 7. **Min Bet** | Bet decreased to minimum |
| 8. **Max Bet** | Bet increased to maximum |
| 9. **Bet Reset** | Bet returns to default after adjustment |
| 10. **Paytable** | Paytable/info screen opens and displays |
| 11. **Auto-Spin** | Auto-spin feature activates |

> "Each step captures a screenshot with evidence. If a step fails, you can click the cell to see exactly what went wrong."

---

## Section 5: Live Logs & Live View (1 min)
> "While tests run, you see real-time logs streaming here, and if Live View is on, actual browser screenshots updating every few seconds."

---

## Section 6: Results (2 min)
> "Results show as a matrix -- every game x every step. Green pass, red fail, yellow warning. Each cell is clickable for the screenshot evidence. You can download the full report as well."

---

## Future Enhancements (2-3 min)

> "Here's what's on the roadmap:"

1. **Multi-Region Parallel Testing** -- Run ZA, NG, KE simultaneously, compare results side-by-side
2. **Mobile Device Emulation** -- Pipeline runs on iPhone/Pixel/iPad viewports, catches responsive issues
3. **Regression Baseline** -- Store "golden" screenshots, auto-detect visual regressions between releases
4. **Scheduled Runs** -- Cron-based nightly pipeline, morning report in Teams/email
5. **Provider Scorecards** -- Aggregate pass rates by provider (Microgaming vs Pragmatic vs NetEnt), identify problematic providers
6. **Win/Loss Validation** -- Verify credit balance changes after spin, detect math engine issues
7. **Self-Learning Templates** -- When AI vision succeeds but template matching fails, auto-capture the new template for next time
8. **CI/CD Integration** -- Block game deployments if pipeline validation fails
9. **Accessibility Testing** -- Screen reader compatibility, color contrast checks on game UIs
10. **Performance Budgets** -- Fail games that take >X seconds to load or >Y MB to download

---

## Closing (30 sec)
> "The entire framework is packaged as a protected executable -- source code compiled to V8 bytecode, not reversible. Team gets the tool, we retain the IP."

---

## Pre-Demo Checklist
- [ ] VPN connected / can access betway.co.za
- [ ] Valid test credentials in .env
- [ ] Pre-run one pipeline test to warm up browser cache
- [ ] 2-3 reliable games ready (ones that consistently pass all 11 steps)
- [ ] Dashboard running at localhost:4000
