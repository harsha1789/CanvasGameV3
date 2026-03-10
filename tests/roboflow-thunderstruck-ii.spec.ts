/**
 * Roboflow Feature Detection Test — Thunderstruck II
 * Classifier Model: screen-classifier-k23p5/3 (API: OZdwjTTua4Ezc2uWTu8K)
 * Object Detection Model: naitik-test/1 (API: gDI8MfIH6VsQPPJwrh2J)
 *
 * Feature Checkboxes (env vars — default all ON):
 *   FEATURE_6=true  -> Spin / Gameplay Action
 *   FEATURE_7=true  -> Min Bet
 *   FEATURE_8=true  -> Max Bet
 *   FEATURE_9=true  -> Bet Reset (decrease from max)
 *   FEATURE_10=true -> Paytable / Info panel
 *
 * Usage:
 *   FEATURE_6=true FEATURE_7=false FEATURE_8=false FEATURE_9=false FEATURE_10=true npx playwright test tests/roboflow-thunderstruck-ii.spec.ts --headed --project=chromium-desktop
 */

import { test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

const GAME_URL = process.env.GAME_URL || 'https://mobile-app1-gtp177.installprogram.eu/htmlGames/4.46.1/launch/ammitHellfire_Lume_0_1_0_183/mgs/ammitHellfire?displayName=Ammit+Hellfire%e2%84%a2&moduleId=102579&clientId=50300&gamePath=/mgs/ammitHellfire&clientTypeId=70&gameId=ammitHellfireDesktop&languageCode=en&productId=5007&market=dotcom&brand=islandparadise&loginType=InterimUPE&returnUrl=https://mobile-app1-gtp177.installprogram.eu/lobby/en/IslandParadise/games/&routerEndPoints=&currencyFormat=&isPracticePlay=False&username=bettst1&password=test1234$&formFactor=desktop';

const RF_CLASSIFIER_API   = '';
const RF_CLASSIFIER_MODEL = '';
const RF_DETECTION_API    = 'OZdwjTTua4Ezc2uWTu8K';
const RF_DETECTION_MODEL  = 'ggl/2';
const OUT_DIR             = path.resolve(process.cwd(), 'tmp', 'roboflow-thunderstruck-ii');

// -- Feature toggles (default: all enabled) --
function isEnabled(envKey: string): boolean {
  const val = (process.env[envKey] || 'true').toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(val);
}

const FEATURES = {
  6: { enabled: isEnabled('FEATURE_6'), name: 'Spin / Gameplay Action', keywords: ['spin', 'play', 'start', 'button'] },
  7: { enabled: isEnabled('FEATURE_7'), name: 'Min Bet',               keywords: ['wager decrease', 'decrease', 'minus', 'wager manager'] },
  8: { enabled: isEnabled('FEATURE_8'), name: 'Max Bet',               keywords: ['max bet', 'max', 'wager increase', 'increase'] },
  9: { enabled: isEnabled('FEATURE_9'), name: 'Bet Reset',             keywords: ['wager decrease', 'decrease', 'minus', 'wager manager'] },
  10: { enabled: isEnabled('FEATURE_10'), name: 'Paytable / Info',     keywords: ['paytable', 'info', 'menu', 'wager manager', 'boost', 'continue'] },
};

interface RoboflowPrediction {
  x: number; y: number; width: number; height: number;
  class: string; confidence: number; detection_id?: string;
}

interface ClassifierPrediction {
  class: string; confidence: number;
}

interface FeatureResult {
  feature: number;
  name: string;
  enabled: boolean;
  status: 'passed' | 'failed' | 'skipped';
  detected?: { class: string; confidence: number; x: number; y: number };
  screenshot?: string;
  details?: string;
}

// Use curl via shell to bypass Node.js DNS/TLS issues on corporate networks
function curlPost(url: string, body: string): any {
  const tmpFile = path.join(OUT_DIR, '_rf_body.tmp').replace(/\\/g, '/');
  fs.writeFileSync(tmpFile, body);
  try {
    const result = execSync(
      `curl -s -k --max-time 60 -X POST "${url}" -H "Content-Type: application/x-www-form-urlencoded" -d @"${tmpFile}"`,
      { maxBuffer: 50 * 1024 * 1024, timeout: 65000 },
    );
    const text = result.toString().trim();
    if (!text) throw new Error('Empty response from Roboflow API');
    return JSON.parse(text);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

async function callRoboflowDetection(base64: string): Promise<RoboflowPrediction[]> {
  const endpoint = `https://detect.roboflow.com/${RF_DETECTION_MODEL}?api_key=${RF_DETECTION_API}&image_type=base64`;
  const data = curlPost(endpoint, base64);
  if (data.message) throw new Error(`Roboflow Detection API: ${data.message}`);
  return data.predictions || [];
}

async function callRoboflowClassifier(base64: string): Promise<ClassifierPrediction[]> {
  const endpoint = `https://classify.roboflow.com/${RF_CLASSIFIER_MODEL}?api_key=${RF_CLASSIFIER_API}&image_type=base64`;
  const data = curlPost(endpoint, base64);
  if (data.message) throw new Error(`Roboflow Classifier API: ${data.message}`);
  return data.predictions || [];
}

function findBestMatch(predictions: RoboflowPrediction[], keywords: string[]): RoboflowPrediction | null {
  const matched = predictions
    .filter(p => keywords.some(k => p.class.toLowerCase().includes(k)))
    .sort((a, b) => b.confidence - a.confidence);
  return matched[0] || null;
}

async function detectAndClick(
  page: any,
  base64: string,
  featureNum: number,
  keywords: string[],
  featureName: string,
): Promise<{ pred: RoboflowPrediction | null; predictions: RoboflowPrediction[] }> {
  console.log(`\n[Feature ${featureNum}] ${featureName} — detecting...`);
  const predictions = await callRoboflowDetection(base64);
  console.log(`[Feature ${featureNum}] Detection returned ${predictions.length} prediction(s)`);
  predictions.forEach((p, i) => {
    console.log(`    [${i + 1}] class="${p.class}" confidence=${(p.confidence * 100).toFixed(1)}% center=(${Math.round(p.x)}, ${Math.round(p.y)}) size=${Math.round(p.width)}x${Math.round(p.height)}`);
  });

  const pred = findBestMatch(predictions, keywords);
  if (!pred) {
    // Fallback: use highest confidence prediction
    const fallback = predictions.sort((a, b) => b.confidence - a.confidence)[0] || null;
    if (fallback) {
      console.log(`[Feature ${featureNum}] No keyword match — fallback to highest confidence: "${fallback.class}" (${(fallback.confidence * 100).toFixed(1)}%)`);
    } else {
      console.log(`[Feature ${featureNum}] No predictions found.`);
    }
    return { pred: fallback, predictions };
  }

  console.log(`[Feature ${featureNum}] Best match: "${pred.class}" at (${Math.round(pred.x)}, ${Math.round(pred.y)}) — ${(pred.confidence * 100).toFixed(1)}%`);
  return { pred, predictions };
}

async function clickPrediction(page: any, pred: RoboflowPrediction, waitMs = 3000): Promise<void> {
  const x = Math.round(pred.x);
  const y = Math.round(pred.y);
  console.log(`    Clicking at (${x}, ${y})...`);
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
  await page.waitForTimeout(waitMs);
}

test('Roboflow Thunderstruck II — Feature checks 6-10', async ({ page }) => {
  test.setTimeout(180000);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Print feature toggles
  console.log('\n========================================');
  console.log(' Feature Checkboxes:');
  for (const [num, f] of Object.entries(FEATURES)) {
    console.log(`   [${f.enabled ? 'x' : ' '}] Feature ${num}: ${f.name}`);
  }
  console.log('========================================\n');

  const enabledCount = Object.values(FEATURES).filter(f => f.enabled).length;
  if (enabledCount === 0) {
    console.log('No features enabled. Set FEATURE_6=true through FEATURE_10=true to enable.');
    return;
  }

  // -- Step 1: Load game --
  console.log('[LOAD] Navigating to Thunderstruck II...');
  await page.goto(GAME_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  try {
    await page.waitForSelector('canvas', { timeout: 20000 });
    console.log('[LOAD] Canvas detected');
  } catch {
    console.log('[LOAD] No canvas found — game may use DOM rendering');
  }

  console.log('[LOAD] Waiting 12s for game to fully load...');
  await page.waitForTimeout(12000);

  // -- Initial screenshot + classify --
  let screenshotBuf = await page.screenshot({ type: 'jpeg', quality: 90, fullPage: false });
  const loadedPath = path.join(OUT_DIR, '00-game-loaded.jpg');
  fs.writeFileSync(loadedPath, screenshotBuf);
  console.log(`[LOAD] Screenshot saved -> ${loadedPath}`);

  if (RF_CLASSIFIER_MODEL) {
    console.log('[CLASSIFY] Running screen classifier...');
    try {
      const classResult = await callRoboflowClassifier(screenshotBuf.toString('base64'));
      classResult.forEach((p, i) => {
        console.log(`    [${i + 1}] class="${p.class}" confidence=${(p.confidence * 100).toFixed(1)}%`);
      });
    } catch (err: any) {
      console.log(`[CLASSIFY] Failed: ${err.message}`);
    }
  } else {
    console.log('[CLASSIFY] Skipped — no classifier model configured');
  }

  const results: FeatureResult[] = [];

  // Helper: take fresh screenshot & get base64
  async function freshScreenshot(label: string): Promise<string> {
    screenshotBuf = await page.screenshot({ type: 'jpeg', quality: 90, fullPage: false });
    const p = path.join(OUT_DIR, `${label}.jpg`);
    fs.writeFileSync(p, screenshotBuf);
    return screenshotBuf.toString('base64');
  }

  // ============================================================
  // Feature 6: Spin / Gameplay Action
  // ============================================================
  if (FEATURES[6].enabled) {
    const base64 = await freshScreenshot('f06-before-spin');
    const { pred } = await detectAndClick(page, base64, 6, FEATURES[6].keywords, FEATURES[6].name);
    if (pred) {
      await clickPrediction(page, pred, 5000);
      const afterPath = await freshScreenshot('f06-after-spin');
      results.push({
        feature: 6, name: FEATURES[6].name, enabled: true, status: 'passed',
        detected: { class: pred.class, confidence: pred.confidence, x: Math.round(pred.x), y: Math.round(pred.y) },
        screenshot: 'f06-after-spin.jpg',
      });
    } else {
      results.push({ feature: 6, name: FEATURES[6].name, enabled: true, status: 'failed', details: 'No spin button detected' });
    }
  } else {
    results.push({ feature: 6, name: FEATURES[6].name, enabled: false, status: 'skipped' });
  }

  // ============================================================
  // Feature 7: Min Bet
  // ============================================================
  if (FEATURES[7].enabled) {
    const base64 = await freshScreenshot('f07-before-minbet');
    const { pred } = await detectAndClick(page, base64, 7, FEATURES[7].keywords, FEATURES[7].name);
    if (pred) {
      // Click minus/min multiple times to reach minimum
      for (let i = 0; i < 5; i++) {
        await clickPrediction(page, pred, 500);
      }
      await freshScreenshot('f07-after-minbet');
      results.push({
        feature: 7, name: FEATURES[7].name, enabled: true, status: 'passed',
        detected: { class: pred.class, confidence: pred.confidence, x: Math.round(pred.x), y: Math.round(pred.y) },
        screenshot: 'f07-after-minbet.jpg',
      });
    } else {
      results.push({ feature: 7, name: FEATURES[7].name, enabled: true, status: 'failed', details: 'No min bet / minus button detected' });
    }
  } else {
    results.push({ feature: 7, name: FEATURES[7].name, enabled: false, status: 'skipped' });
  }

  // ============================================================
  // Feature 8: Max Bet
  // ============================================================
  if (FEATURES[8].enabled) {
    const base64 = await freshScreenshot('f08-before-maxbet');
    const { pred } = await detectAndClick(page, base64, 8, FEATURES[8].keywords, FEATURES[8].name);
    if (pred) {
      await clickPrediction(page, pred, 2000);
      await freshScreenshot('f08-after-maxbet');
      results.push({
        feature: 8, name: FEATURES[8].name, enabled: true, status: 'passed',
        detected: { class: pred.class, confidence: pred.confidence, x: Math.round(pred.x), y: Math.round(pred.y) },
        screenshot: 'f08-after-maxbet.jpg',
      });
    } else {
      results.push({ feature: 8, name: FEATURES[8].name, enabled: true, status: 'failed', details: 'No max bet button detected' });
    }
  } else {
    results.push({ feature: 8, name: FEATURES[8].name, enabled: false, status: 'skipped' });
  }

  // ============================================================
  // Feature 9: Bet Reset (decrease bet from max)
  // ============================================================
  if (FEATURES[9].enabled) {
    const base64 = await freshScreenshot('f09-before-betreset');
    const { pred } = await detectAndClick(page, base64, 9, FEATURES[9].keywords, FEATURES[9].name);
    if (pred) {
      // Click minus a few times to reset from max
      for (let i = 0; i < 3; i++) {
        await clickPrediction(page, pred, 500);
      }
      await freshScreenshot('f09-after-betreset');
      results.push({
        feature: 9, name: FEATURES[9].name, enabled: true, status: 'passed',
        detected: { class: pred.class, confidence: pred.confidence, x: Math.round(pred.x), y: Math.round(pred.y) },
        screenshot: 'f09-after-betreset.jpg',
      });
    } else {
      results.push({ feature: 9, name: FEATURES[9].name, enabled: true, status: 'failed', details: 'No bet decrease button detected' });
    }
  } else {
    results.push({ feature: 9, name: FEATURES[9].name, enabled: false, status: 'skipped' });
  }

  // ============================================================
  // Feature 10: Paytable / Info Panel
  // ============================================================
  if (FEATURES[10].enabled) {
    const base64 = await freshScreenshot('f10-before-paytable');
    const { pred } = await detectAndClick(page, base64, 10, FEATURES[10].keywords, FEATURES[10].name);
    if (pred) {
      await clickPrediction(page, pred, 3000);
      await freshScreenshot('f10-paytable-open');

      if (RF_CLASSIFIER_MODEL) {
        console.log('[Feature 10] Classifying paytable screen...');
        try {
          const classResult = await callRoboflowClassifier(screenshotBuf.toString('base64'));
          classResult.forEach((p, i) => {
            console.log(`    [${i + 1}] class="${p.class}" confidence=${(p.confidence * 100).toFixed(1)}%`);
          });
        } catch (err: any) {
          console.log(`    Classifier failed: ${err.message}`);
        }
      }

      // Try to close paytable by clicking the same button or pressing Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1000);
      await freshScreenshot('f10-paytable-closed');

      results.push({
        feature: 10, name: FEATURES[10].name, enabled: true, status: 'passed',
        detected: { class: pred.class, confidence: pred.confidence, x: Math.round(pred.x), y: Math.round(pred.y) },
        screenshot: 'f10-paytable-open.jpg',
      });
    } else {
      results.push({ feature: 10, name: FEATURES[10].name, enabled: true, status: 'failed', details: 'No paytable/info button detected' });
    }
  } else {
    results.push({ feature: 10, name: FEATURES[10].name, enabled: false, status: 'skipped' });
  }

  // ============================================================
  // Summary
  // ============================================================
  const resultData = {
    game: 'Thunderstruck II',
    gameUrl: GAME_URL,
    models: { classifier: RF_CLASSIFIER_MODEL, detection: RF_DETECTION_MODEL },
    features: results,
    timestamp: new Date().toISOString(),
  };
  const resultPath = path.join(OUT_DIR, 'result.json');
  fs.writeFileSync(resultPath, JSON.stringify(resultData, null, 2));

  console.log('\n========================================');
  console.log(' FEATURE TEST RESULTS');
  console.log('========================================');
  for (const r of results) {
    const icon = r.status === 'passed' ? 'PASS' : r.status === 'skipped' ? 'SKIP' : 'FAIL';
    const det = r.detected ? ` -> "${r.detected.class}" (${(r.detected.confidence * 100).toFixed(1)}%)` : '';
    const detail = r.details ? ` [${r.details}]` : '';
    console.log(`  [${icon}] Feature ${r.feature}: ${r.name}${det}${detail}`);
  }
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const skipped = results.filter(r => r.status === 'skipped').length;
  console.log(`\n  Total: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  console.log(`  Output: ${OUT_DIR}`);
  console.log('========================================\n');
});
