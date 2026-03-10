/**
 * Vision-based UI element matcher using Midscene.js
 *
 * Uses multimodal AI (Gemini, Qwen, Doubao, etc.) to locate game UI elements
 * by natural language description instead of reference images.
 *
 * This is an alternative/fallback to template matching — no reference images needed.
 *
 * Setup:
 *   npm install @midscene/web @midscene/core
 *
 * Required env vars:
 *   MIDSCENE_MODEL_API_KEY     - API key for the vision model
 *   MIDSCENE_MODEL_BASE_URL    - Model API endpoint (e.g., https://generativelanguage.googleapis.com/v1beta/openai/)
 *   MIDSCENE_MODEL_NAME        - Model name (e.g., gemini-2.5-flash)
 *   MIDSCENE_MODEL_FAMILY      - Model family (e.g., gemini)
 *
 * Optional:
 *   PIPELINE_VISION_MATCHER    - Set to "midscene" to enable as primary matcher
 */

import type { Page } from '@playwright/test';
import type { TemplateMatchResult, TemplateMatchRegion } from './image-template';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

// â"€â"€ Types â"€â"€

export interface VisionLocateResult {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number; // 0..1 (lower is better, for compatibility with template matcher)
  description: string;
  method: 'vision-ai';
}

export interface VisionMatcherOptions {
  /** Constrain search to a region of the canvas (pixel coords) */
  region?: TemplateMatchRegion;
  /** Timeout for the AI model call in ms */
  timeoutMs?: number;
}

// â"€â"€ State â"€â"€

let visionEnabled: boolean | null = null;
let initWarned = false;

export function isVisionEnabled(): boolean {
  if (visionEnabled !== null) return visionEnabled;
  const mode = (process.env.PIPELINE_VISION_MATCHER || '').toLowerCase();
  const hasKey = !!process.env.MIDSCENE_MODEL_API_KEY;
  visionEnabled = mode === 'midscene' && hasKey;
  if (mode === 'midscene' && !hasKey && !initWarned) {
    initWarned = true;
    console.warn('[vision-matcher] PIPELINE_VISION_MATCHER=midscene but MIDSCENE_MODEL_API_KEY is not set. Vision matcher disabled.');
  }
  return visionEnabled;
}

// â"€â"€ PlaywrightAgent-based matcher (live page) â"€â"€

/**
 * Locate a UI element on a live Playwright page using AI vision.
 *
 * @param page - Playwright Page object
 * @param description - Natural language description (e.g., "the spin button", "hamburger menu icon")
 * @returns Match result compatible with template matcher, or null if not found
 */
export async function visionLocate(
  page: Page,
  description: string,
  options: VisionMatcherOptions = {}
): Promise<VisionLocateResult | null> {
  // Roboflow path — runs when PIPELINE_VISION_MATCHER=roboflow
  if (isRoboflowEnabled()) {
    const roboResult = await roboflowLocate(page, description, options);
    if (roboResult) return roboResult;
    console.log(`[vision-matcher] Roboflow found nothing for "${description}"`);
    return null;
  }

  if (!isVisionEnabled()) return null;

  try {
    const { PlaywrightAgent } = require('@midscene/web');
    const agent = new PlaywrightAgent(page);
    const locateResult = await agent.aiLocate(description);

    if (!locateResult || !locateResult.center) {
      console.log(`[vision-matcher] "${description}" not found by AI`);
      return null;
    }

    const rect = locateResult.rect || {
      left: locateResult.center.x - 20,
      top: locateResult.center.y - 20,
      width: 40,
      height: 40,
    };

    const result: VisionLocateResult = {
      x: rect.left ?? (locateResult.center.x - (rect.width || 40) / 2),
      y: rect.top ?? (locateResult.center.y - (rect.height || 40) / 2),
      width: rect.width || 40,
      height: rect.height || 40,
      score: 0.05, // AI vision is high confidence when it finds something
      description,
      method: 'vision-ai',
    };

    // Apply region constraint if provided
    if (options.region) {
      const r = options.region;
      if (result.x < r.x0 || result.x > r.x1 || result.y < r.y0 || result.y > r.y1) {
        console.log(`[vision-matcher] "${description}" found at (${result.x}, ${result.y}) but outside region`);
        return null;
      }
    }

    console.log(`[vision-matcher] "${description}" found at (${result.x}, ${result.y}) size ${result.width}x${result.height}`);
    return result;
  } catch (err) {
    console.warn(`[vision-matcher] Error locating "${description}":`, (err as Error).message);
    return null;
  }
}

/**
 * Click a UI element found by AI vision on a live Playwright page.
 *
 * @returns true if element was found and clicked
 */
export async function visionClick(
  page: Page,
  description: string,
  options: VisionMatcherOptions = {}
): Promise<boolean> {
  if (!isVisionEnabled()) return false;

  try {
    const { PlaywrightAgent } = require('@midscene/web');
    const agent = new PlaywrightAgent(page);
    await agent.aiTap(description);
    console.log(`[vision-matcher] Tapped: "${description}"`);
    return true;
  } catch (err) {
    console.warn(`[vision-matcher] Failed to tap "${description}":`, (err as Error).message);
    return false;
  }
}

/**
 * Assert a visual condition on the page using AI.
 *
 * @returns true if the assertion passes
 */
export async function visionAssert(
  page: Page,
  condition: string
): Promise<boolean> {
  if (!isVisionEnabled()) return false;

  try {
    const { PlaywrightAgent } = require('@midscene/web');
    const agent = new PlaywrightAgent(page);
    await agent.aiAssert(condition);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait for a visual condition on the page using AI.
 *
 * @returns true if the condition was met before timeout
 */
export async function visionWaitFor(
  page: Page,
  condition: string,
  timeoutMs: number = 10000
): Promise<boolean> {
  if (!isVisionEnabled()) return false;

  try {
    const { PlaywrightAgent } = require('@midscene/web');
    const agent = new PlaywrightAgent(page);
    await agent.aiWaitFor(condition, { timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/**
 * Extract structured data from the page using AI vision.
 */
export async function visionQuery<T>(
  page: Page,
  prompt: string
): Promise<T | null> {
  if (!isVisionEnabled()) return null;

  try {
    const { PlaywrightAgent } = require('@midscene/web');
    const agent = new PlaywrightAgent(page);
    const result = await agent.aiQuery(prompt);
    return result as T;
  } catch (err) {
    console.warn(`[vision-matcher] Query failed:`, (err as Error).message);
    return null;
  }
}

// â"€â"€ Game-specific convenience functions â"€â"€

/** Locate the spin/play button on a casino game canvas */
export async function visionLocateSpin(page: Page): Promise<VisionLocateResult | null> {
  return visionLocate(page, 'the spin button or play button on the slot game');
}

/** Locate the bet/stake button */
export async function visionLocateBet(page: Page): Promise<VisionLocateResult | null> {
  return visionLocate(page, 'the bet amount button or stake button on the slot game');
}

/** Locate the auto-spin/auto-play button */
export async function visionLocateAutoSpin(page: Page): Promise<VisionLocateResult | null> {
  return visionLocate(page, 'the auto-spin or auto-play button on the slot game');
}

/** Locate the hamburger menu or settings icon */
export async function visionLocateMenu(page: Page): Promise<VisionLocateResult | null> {
  return visionLocate(page, 'the hamburger menu icon or three-line menu button');
}

/** Locate the paytable/info icon */
export async function visionLocatePaytable(page: Page): Promise<VisionLocateResult | null> {
  return visionLocate(page, 'the paytable icon, info icon (i), or help button');
}

/** Check if the game reels are currently spinning */
export async function visionIsSpinning(page: Page): Promise<boolean> {
  return visionAssert(page, 'the slot game reels are currently spinning or animating');
}

/** Check if a bet popup/panel is open */
export async function visionIsBetPopupOpen(page: Page): Promise<boolean> {
  return visionAssert(page, 'a bet amount selection popup or panel is currently visible');
}

/** Read the current balance/credits displayed on the game */
export async function visionReadBalance(page: Page): Promise<string | null> {
  const result = await visionQuery<{ balance: string }>(
    page,
    '{ balance: string } - find the player balance or credits amount displayed on the game screen'
  );
  return result?.balance || null;
}

// â"€â"€ Hybrid matcher: template first, vision AI fallback â"€â"€

/**
 * Try template matching first, fall back to vision AI if template fails.
 * This is the recommended integration point for the pipeline.
 *
 * @param page - Playwright page (needed for vision fallback)
 * @param templateMatchFn - Function that attempts template matching (returns result or null)
 * @param visionDescription - Natural language description for AI fallback
 * @returns Template match result (from either method) or null
 */
export async function hybridLocate(
  page: Page,
  templateMatchFn: () => TemplateMatchResult | null,
  visionDescription: string,
  options: VisionMatcherOptions = {}
): Promise<(TemplateMatchResult & { method?: string }) | null> {
  // 1. Roboflow-first: when enabled, prioritize Roboflow over template matching
  if (isRoboflowEnabled()) {
    const roboResult = await roboflowLocate(page, visionDescription, options);
    if (roboResult) {
      return {
        x: roboResult.x,
        y: roboResult.y,
        width: roboResult.width,
        height: roboResult.height,
        score: roboResult.score,
        method: 'roboflow',
      };
    }
  }

  // 2. Template matching (fast, no API cost) — fallback when Roboflow finds nothing or is disabled
  const templateResult = templateMatchFn();
  if (templateResult) {
    return { ...templateResult, method: 'template' };
  }

  // 3. Midscene.js vision AI (optional multimodal LLM)
  const visionResult = await visionLocate(page, visionDescription, options);
  if (visionResult) {
    return {
      x: visionResult.x,
      y: visionResult.y,
      width: visionResult.width,
      height: visionResult.height,
      score: visionResult.score,
      method: 'vision-ai',
    };
  }

  return null;
}

// ── Roboflow Inference API matcher ──

export interface RoboflowPrediction {
  x: number;
  y: number;
  width: number;
  height: number;
  class: string;
  confidence: number;
}

export function isRoboflowEnabled(): boolean {
  const mode = (process.env.PIPELINE_VISION_MATCHER || '').toLowerCase();
  return mode === 'roboflow' && !!process.env.ROBOFLOW_API_KEY;
}

/**
 * Run Roboflow object detection on the current page screenshot.
 * Returns raw predictions from the hosted model.
 *
 * Env vars (set via dashboard Roboflow config panel or .env):
 *   ROBOFLOW_API_KEY             - Roboflow private API key (general detection)
 *   ROBOFLOW_MODEL_ID            - General detection model path (e.g. "athrv/ggl-instant-1/1")
 *   ROBOFLOW_CLASSIFIER_MODEL_ID - Screen classifier model (e.g. "screen-classifier-k23p5/3")
 *   ROBOFLOW_WORKSPACE           - Workspace slug (optional, for private models)
 *   ROBOFLOW_SPIN_API_KEY        - API key for spin button detection model
 *   ROBOFLOW_SPIN_MODEL_ID       - Spin button model path (e.g. "naitik-test/1")
 *
 * @param spinModelOverride - If true, uses ROBOFLOW_SPIN_* vars instead of defaults
 */
export async function roboflowDetect(page: Page, spinModelOverride = false): Promise<RoboflowPrediction[]> {
  if (!isRoboflowEnabled()) return [];

  const apiKey = spinModelOverride && process.env.ROBOFLOW_SPIN_API_KEY
    ? process.env.ROBOFLOW_SPIN_API_KEY
    : process.env.ROBOFLOW_API_KEY!;
  const modelId = spinModelOverride && process.env.ROBOFLOW_SPIN_MODEL_ID
    ? process.env.ROBOFLOW_SPIN_MODEL_ID
    : (process.env.ROBOFLOW_MODEL_ID || 'casino-ui/1');
  // Note: workspace is NOT prepended to the URL path — Roboflow detect endpoint uses project/version only
  const endpoint = `https://detect.roboflow.com/${modelId}?api_key=${apiKey}&image_type=base64`;

  try {
    const screenshotBuffer = await page.screenshot({ type: 'jpeg', quality: 85 });
    const base64 = screenshotBuffer.toString('base64');

    // Use curl to bypass Node.js DNS/TLS issues on corporate networks
    const tmpDir = path.resolve(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const tmpFile = path.join(tmpDir, `_rf_detect_${Date.now()}.tmp`).replace(/\\/g, '/');
    fs.writeFileSync(tmpFile, base64);

    try {
      const curlCmd = `curl -s -S -k --retry 2 --retry-delay 2 --retry-all-errors --max-time 60 -X POST "${endpoint}" -H "Content-Type: application/x-www-form-urlencoded" -d @"${tmpFile}"`;
      const result = execSync(
        curlCmd,
        { maxBuffer: 50 * 1024 * 1024, timeout: 130000, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      const text = result.toString().trim();
      if (!text) {
        console.warn('[roboflow] Empty response from API');
        return [];
      }
      const data = JSON.parse(text) as { predictions?: RoboflowPrediction[]; message?: string };
      if (data.message) {
        console.warn(`[roboflow] API error: ${data.message}`);
        return [];
      }
      console.log(`[roboflow] ${data.predictions?.length || 0} predictions returned`);
      return data.predictions || [];
    } finally {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  } catch (err: any) {
    const stderr = err?.stderr?.toString?.()?.trim?.() || '';
    console.warn(`[roboflow] Detection error: ${(err as Error).message}${stderr ? `\n[roboflow] curl stderr: ${stderr}` : ''}`);
    return [];
  }
}

/**
 * Locate a game UI element using Roboflow object detection.
 * Matches predictions by class name similarity to the natural language description.
 */
export async function roboflowLocate(
  page: Page,
  description: string,
  options: VisionMatcherOptions = {}
): Promise<VisionLocateResult | null> {
  if (!isRoboflowEnabled()) return null;

  // Route spin-related queries to the dedicated spin button model if available
  const isSpinQuery = /spin|play button/i.test(description);
  const useSpinModel = isSpinQuery && !!process.env.ROBOFLOW_SPIN_MODEL_ID;
  const predictions = await roboflowDetect(page, useSpinModel);
  if (!predictions.length) return null;

  // Map natural language descriptions to known Roboflow class names from the ggl/2 model.
  // This avoids word-matching failures when the description doesn't share exact words with the class.
  const CLASS_ALIASES: Record<string, string[]> = {
    'spin button': ['spin', 'play button', 'play'],
    'autoplay': ['auto-spin', 'auto-play', 'auto spin', 'auto play'],
    'wager manager': ['bet amount', 'bet button', 'stake button', 'bet', 'wager'],
    'wager increase': ['increase bet', 'bet up', 'plus bet'],
    'wager decrease': ['decrease bet', 'bet down', 'minus bet', 'min bet'],
    'max bet': ['max bet', 'maximum bet'],
    'balance': ['balance', 'credits'],
    'continue': ['continue', 'accept', 'ok button'],
    'press anywhere': ['press anywhere', 'tap anywhere', 'click anywhere'],
    'boost on': ['boost on', 'boost'],
    'boost off': ['boost off'],
    'winnings': ['win', 'winnings'],
  };

  const descLower = description.toLowerCase();

  let best: RoboflowPrediction | null = null;
  let bestScore = 0;

  for (const pred of predictions) {
    const classLower = pred.class.toLowerCase().replace(/[_-]/g, ' ');
    let score = 0;

    // Direct class alias matching (highest priority)
    for (const [className, aliases] of Object.entries(CLASS_ALIASES)) {
      if (classLower.includes(className) || className.includes(classLower)) {
        if (aliases.some(alias => descLower.includes(alias)) || descLower.includes(className)) {
          score = pred.confidence;
          break;
        }
      }
    }

    // Fallback: word overlap matching
    if (score === 0) {
      const descWords = descLower.replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 2);
      const matchCount = descWords.filter(w => classLower.includes(w) || w.includes(classLower)).length;
      score = (matchCount / Math.max(descWords.length, 1)) * pred.confidence;
    }

    if (score > bestScore) { bestScore = score; best = pred; }
  }

  if (!best || bestScore < 0.1) {
    console.log(`[roboflow] No match for "${description}" (${predictions.length} predictions, best score=${bestScore.toFixed(2)})`);
    return null;
  }

  // Roboflow returns center x/y; convert to top-left origin
  const x = Math.round(best.x - best.width / 2);
  const y = Math.round(best.y - best.height / 2);

  if (options.region) {
    const r = options.region;
    if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) {
      console.log(`[roboflow] "${description}" found at (${x}, ${y}) but outside region`);
      return null;
    }
  }

  console.log(`[roboflow] "${description}" → class="${best.class}" confidence=${best.confidence.toFixed(2)} at (${x}, ${y})`);
  return {
    x,
    y,
    width: Math.round(best.width),
    height: Math.round(best.height),
    score: 1 - best.confidence,
    description,
    method: 'vision-ai',
  };
}
