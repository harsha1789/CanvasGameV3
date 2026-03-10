/**
 * Roboflow Spin Button Detection — Focused Test
 * Game: Ammit Hellfire (external GTP URL)
 * Model: naitik-test/1 (spin button detection)
 */

import { test, APIRequestContext } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const GAME_URL = 'https://mobile-app1-gtp177.installprogram.eu/htmlGames/4.46.1/launch/ammitHellfire_Lume_0_1_0_183/mgs/ammitHellfire?displayName=Ammit+Hellfire%e2%84%a2&moduleId=102579&clientId=50300&gamePath=/mgs/ammitHellfire&clientTypeId=70&gameId=ammitHellfireDesktop&languageCode=en&productId=5007&market=dotcom&brand=islandparadise&loginType=InterimUPE&returnUrl=https://mobile-app1-gtp177.installprogram.eu/lobby/en/IslandParadise/games/&routerEndPoints=&currencyFormat=&isPracticePlay=False&username=bettst1&password=test1234$&formFactor=desktop';

const RF_API_KEY  = 'gDI8MfIH6VsQPPJwrh2J';
const RF_MODEL_ID = 'naitik-test/1';
const OUT_DIR     = path.resolve(process.cwd(), 'tmp', 'roboflow-spin-run');

interface RoboflowPrediction {
  x: number; y: number; width: number; height: number;
  class: string; confidence: number; detection_id?: string;
}

// Use page.request (browser network stack) so proxy/DNS settings match the browser
async function callRoboflow(request: APIRequestContext, base64: string): Promise<RoboflowPrediction[]> {
  const endpoint = `https://detect.roboflow.com/${RF_MODEL_ID}?api_key=${RF_API_KEY}&image_type=base64`;
  const res = await request.post(endpoint, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    data: base64,
  });
  if (!res.ok()) {
    const txt = await res.text();
    throw new Error(`Roboflow API ${res.status()}: ${txt}`);
  }
  const data = await res.json() as { predictions?: RoboflowPrediction[] };
  return data.predictions || [];
}

test('Roboflow spin button detection — Ammit Hellfire', async ({ page, request }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // ── Step 1: Load game ──────────────────────────────────────────────
  console.log('\n[1] Navigating to game...');
  await page.goto(GAME_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Wait for canvas to appear
  try {
    await page.waitForSelector('canvas', { timeout: 20000 });
    console.log('[1] Canvas detected');
  } catch {
    console.log('[1] No canvas found — game may use DOM rendering');
  }

  // Extra settle time for animations / loading screens
  console.log('[1] Waiting 10s for game to fully load...');
  await page.waitForTimeout(10000);

  // ── Step 2: Screenshot before detection ────────────────────────────
  const screenshotBuf = await page.screenshot({ type: 'jpeg', quality: 90, fullPage: false });
  const screenshotPath = path.join(OUT_DIR, '01-game-loaded.jpg');
  fs.writeFileSync(screenshotPath, screenshotBuf);
  console.log(`[2] Screenshot saved → ${screenshotPath}`);

  // ── Step 3: Call Roboflow ──────────────────────────────────────────
  console.log(`[3] Calling Roboflow model "${RF_MODEL_ID}"...`);
  const base64 = screenshotBuf.toString('base64');
  const predictions = await callRoboflow(request, base64);

  console.log(`[3] Roboflow returned ${predictions.length} prediction(s)`);

  if (predictions.length === 0) {
    console.log('[3] ⚠ No predictions — model may not have detected any elements.');
    console.log('    Check the screenshot at:', screenshotPath);
    // Save a result JSON anyway
    fs.writeFileSync(path.join(OUT_DIR, 'result.json'), JSON.stringify({ predictions: [], clicked: false }, null, 2));
    return;
  }

  // Print all predictions
  predictions.forEach((p, i) => {
    console.log(`    [${i + 1}] class="${p.class}" confidence=${(p.confidence * 100).toFixed(1)}% center=(${Math.round(p.x)}, ${Math.round(p.y)}) size=${Math.round(p.width)}×${Math.round(p.height)}`);
  });

  // ── Step 4: Find best spin prediction ─────────────────────────────
  const spinKeywords = ['spin', 'play', 'start', 'button'];
  let spinPred = predictions
    .filter(p => spinKeywords.some(k => p.class.toLowerCase().includes(k)))
    .sort((a, b) => b.confidence - a.confidence)[0];

  if (!spinPred) {
    // Fall back to highest confidence prediction
    spinPred = predictions.sort((a, b) => b.confidence - a.confidence)[0];
    console.log(`[4] No explicit spin class — using highest confidence: "${spinPred.class}"`);
  } else {
    console.log(`[4] Best spin match: class="${spinPred.class}" confidence=${(spinPred.confidence * 100).toFixed(1)}%`);
  }

  // ── Step 5: Click the detected button ─────────────────────────────
  const clickX = Math.round(spinPred.x);
  const clickY = Math.round(spinPred.y);
  console.log(`[5] Clicking at (${clickX}, ${clickY})...`);

  await page.mouse.move(clickX, clickY);
  await page.waitForTimeout(300);
  await page.mouse.click(clickX, clickY);
  await page.waitForTimeout(4000); // wait for spin animation

  // ── Step 6: Post-click screenshot ─────────────────────────────────
  const afterBuf = await page.screenshot({ type: 'jpeg', quality: 90, fullPage: false });
  const afterPath = path.join(OUT_DIR, '02-after-click.jpg');
  fs.writeFileSync(afterPath, afterBuf);
  console.log(`[6] Post-click screenshot saved → ${afterPath}`);

  // ── Step 7: Second Roboflow call to verify spin happened ───────────
  console.log('[7] Re-running Roboflow on post-click screenshot...');
  const afterPreds = await callRoboflow(request, afterBuf.toString('base64'));
  console.log(`[7] Post-click predictions: ${afterPreds.length}`);
  afterPreds.forEach((p, i) => {
    console.log(`    [${i + 1}] class="${p.class}" confidence=${(p.confidence * 100).toFixed(1)}% center=(${Math.round(p.x)}, ${Math.round(p.y)})`);
  });

  // ── Step 8: Write result JSON ──────────────────────────────────────
  const result = {
    gameUrl: GAME_URL,
    model: RF_MODEL_ID,
    beforeClick: { predictions, spinDetected: !!spinPred, clicked: { x: clickX, y: clickY, class: spinPred.class, confidence: spinPred.confidence } },
    afterClick: { predictions: afterPreds },
    screenshots: { before: screenshotPath, after: afterPath },
  };
  const resultPath = path.join(OUT_DIR, 'result.json');
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  console.log(`\n[8] Result JSON saved → ${resultPath}`);
  console.log('\n── SUMMARY ──────────────────────────────────────');
  console.log(`  Model:       ${RF_MODEL_ID}`);
  console.log(`  Predictions: ${predictions.length} before click, ${afterPreds.length} after`);
  console.log(`  Spin class:  "${spinPred.class}" at (${clickX}, ${clickY}) — ${(spinPred.confidence * 100).toFixed(1)}% confidence`);
  console.log(`  Output dir:  ${OUT_DIR}`);
  console.log('──────────────────────────────────────────────────\n');
});
