import * as fs from 'fs';
import * as path from 'path';

/**
 * Per-Provider Template Resolver
 *
 * Resolves provider-specific layout configurations and template images for the
 * game pipeline validation.  Each provider (Habanero, NetEnt, Pragmatic Play, etc.)
 * can have its own region definitions in:
 *
 *   config/game-templates/{provider}/layout.json
 *
 * If a provider-specific config does not exist the system falls back to
 * `config/game-templates/_default/layout.json`.
 *
 * Template images are resolved with provider-first precedence:
 *   1. config/game-templates/{provider}/{feature}*.png
 *   2. tmp/{feature}*.png  (legacy global templates)
 */

// ── Paths ──

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TEMPLATE_ROOT = path.resolve(PROJECT_ROOT, 'config', 'game-templates');
const TMP_DIR = path.resolve(PROJECT_ROOT, 'tmp');

// ── Types ──

export interface RegionPct {
  x0Pct: number;
  y0Pct: number;
  x1Pct: number;
  y1Pct: number;
}

export interface ProviderLayout {
  provider: string;
  displayName: string;
  description?: string;
  regions: Record<string, RegionPct>;
  matchThresholds: {
    maxScore: number;
    relaxedMaxScore: number;
  };
  scales: number[];
}

export interface ResolvedTemplates {
  layout: ProviderLayout;
  templates: Record<string, Buffer[]>;
}

export interface PixelRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// ── In-memory layout cache ──
//
// Layout JSON files are small and do not change at runtime.
// Cache them to avoid repeated disk reads during multi-game pipeline runs.

const layoutCache = new Map<string, ProviderLayout>();

// ── Provider Name Normalisation ──

/**
 * Normalise a human-readable provider name to the directory name used in
 * `config/game-templates/`.  The convention is lowercase, hyphenated:
 *
 *   "Pragmatic Play" -> "pragmatic-play"
 *   "Play'n GO"      -> "play-n-go"
 *   "Red Tiger"      -> "red-tiger"
 *   "Felt Gaming"    -> "felt-gaming"
 */
export function normalizeProviderName(provider: string): string {
  return (provider || '_default')
    .toLowerCase()
    .replace(/['`\u2018\u2019]/g, '-') // apostrophes / smart quotes -> hyphen (Play'n GO -> play-n-go)
    .replace(/[^\w]+/g, '-')           // non-word chars -> hyphen
    .replace(/-+/g, '-')               // collapse consecutive hyphens
    .replace(/^-|-$/g, '');            // trim leading/trailing hyphens
}

// ── Layout Loading ──

/**
 * Load the layout configuration for a given provider.
 *
 * Resolution order:
 *   1. `config/game-templates/{normalised-provider}/layout.json`
 *   2. `config/game-templates/_default/layout.json`
 *
 * Returns the parsed `ProviderLayout` object.  The result is cached so
 * subsequent calls for the same provider are free.
 */
export function loadProviderLayout(provider: string): ProviderLayout {
  const normalised = normalizeProviderName(provider);
  const cacheKey = normalised || '_default';

  const cached = layoutCache.get(cacheKey);
  if (cached) return cached;

  // Try provider-specific first
  const providerPath = path.join(TEMPLATE_ROOT, normalised, 'layout.json');
  let layout = tryReadLayoutJson(providerPath);

  // Fall back to _default
  if (!layout) {
    const defaultPath = path.join(TEMPLATE_ROOT, '_default', 'layout.json');
    layout = tryReadLayoutJson(defaultPath);
  }

  // Ultimate fallback: hardcoded defaults that match the legacy behaviour
  if (!layout) {
    layout = hardcodedDefaultLayout();
    console.warn(
      `[template-resolver] No layout.json found for provider "${provider}" or _default; using hardcoded fallback.`
    );
  }

  layoutCache.set(cacheKey, layout);
  return layout;
}

/**
 * List all provider names that have a `layout.json` on disk.
 * Useful for dashboard/reporting enumeration.
 */
export function listAvailableProviders(): string[] {
  if (!fs.existsSync(TEMPLATE_ROOT)) return [];
  try {
    return fs.readdirSync(TEMPLATE_ROOT, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .filter(d => {
        const layoutPath = path.join(TEMPLATE_ROOT, d.name, 'layout.json');
        return fs.existsSync(layoutPath);
      })
      .map(d => d.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Clear the in-memory layout cache.  Primarily useful for tests or after
 * updating layout files on disk at runtime.
 */
export function clearLayoutCache(): void {
  layoutCache.clear();
}

// ── Region Resolution ──

/**
 * Convert a percentage-based region definition to absolute pixel coordinates
 * for a given canvas/element width and height.
 *
 *   resolveRegion({ x0Pct: 0.86, y0Pct: 0.80, x1Pct: 0.998, y1Pct: 0.99 }, 1280, 720)
 *   => { x0: 1100, y0: 576, x1: 1277, y1: 712 }
 */
export function resolveRegion(
  regionPct: RegionPct,
  canvasWidth: number,
  canvasHeight: number
): PixelRegion {
  return {
    x0: Math.floor(canvasWidth * regionPct.x0Pct),
    y0: Math.floor(canvasHeight * regionPct.y0Pct),
    x1: Math.floor(canvasWidth * regionPct.x1Pct),
    y1: Math.floor(canvasHeight * regionPct.y1Pct),
  };
}

/**
 * Resolve all named regions in a layout to pixel coordinates for the given
 * canvas dimensions.  Returns a map keyed by the same region names as the
 * layout (e.g. "spin", "bet", "menu").
 */
export function resolveAllRegions(
  layout: ProviderLayout,
  canvasWidth: number,
  canvasHeight: number
): Record<string, PixelRegion> {
  const result: Record<string, PixelRegion> = {};
  for (const [name, regionPct] of Object.entries(layout.regions)) {
    result[name] = resolveRegion(regionPct, canvasWidth, canvasHeight);
  }
  return result;
}

// ── Template Image Loading ──

/**
 * Load all PNG template images for a given provider + feature name.
 *
 * Resolution order (provider-specific templates take precedence):
 *   1. `config/game-templates/{provider}/{feature}*.png`
 *   2. `tmp/{feature}*.png`
 *
 * The feature name is matched as a prefix: "spin" matches "spin.png",
 * "spin-active.png", etc.  Results are de-duplicated by file path.
 *
 * Returns an array of PNG buffers (may be empty).
 */
export function loadTemplatesForFeature(provider: string, feature: string): Buffer[] {
  const normalised = normalizeProviderName(provider);
  const collected = new Map<string, Buffer>(); // path -> buffer, for dedup

  // 1. Provider-specific templates
  const providerDir = path.join(TEMPLATE_ROOT, normalised);
  collectMatchingPngs(providerDir, feature, collected);

  // 2. Legacy global templates in tmp/
  collectMatchingPngs(TMP_DIR, feature, collected);

  return Array.from(collected.values());
}

/**
 * High-level helper: load the layout AND all relevant templates for a provider
 * in a single call.  Accepts a list of feature names to load templates for
 * (defaults to the standard pipeline set).
 */
export function resolveProviderTemplates(
  provider: string,
  featureNames?: string[]
): ResolvedTemplates {
  const layout = loadProviderLayout(provider);
  const features = featureNames ?? [
    'spin',
    'bet',
    'auto-spin',
    'menu',
    'hamburger',
    'paytable',
    'balance',
  ];

  const templates: Record<string, Buffer[]> = {};
  for (const feature of features) {
    templates[feature] = loadTemplatesForFeature(provider, feature);
  }

  return { layout, templates };
}

// ── Catalog Integration ──

/**
 * Look up a game in the catalog and return its provider name.
 * Accepts the parsed catalog object (from `config/games-catalog.json`) and a
 * game id.  Returns the raw provider string or `undefined` if not found.
 */
export function getProviderForGame(
  catalog: { games: Array<{ id: string; provider: string }> },
  gameId: string
): string | undefined {
  const game = catalog.games.find(
    g => g.id === gameId || g.id.toLowerCase() === gameId.toLowerCase()
  );
  return game?.provider;
}

/**
 * Convenience: load the games catalog from disk and return the parsed object.
 * Returns `null` if the file cannot be read.
 */
export function loadGamesCatalog(): { games: Array<{ id: string; provider: string; [key: string]: unknown }> } | null {
  const catalogPath = path.resolve(PROJECT_ROOT, 'config', 'games-catalog.json');
  try {
    const raw = fs.readFileSync(catalogPath, 'utf-8');
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/**
 * End-to-end helper: given a gameId, look up the provider from the catalog,
 * then resolve the layout and templates for that provider.
 */
export function resolveForGame(
  gameId: string,
  featureNames?: string[]
): ResolvedTemplates {
  const catalog = loadGamesCatalog();
  const provider = catalog ? (getProviderForGame(catalog, gameId) ?? '_default') : '_default';
  return resolveProviderTemplates(provider, featureNames);
}

// ── Private Helpers ──

function tryReadLayoutJson(filePath: string): ProviderLayout | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));

    // Basic validation: must have regions and matchThresholds
    if (!parsed.regions || typeof parsed.regions !== 'object') return null;
    if (!parsed.matchThresholds || typeof parsed.matchThresholds !== 'object') return null;

    return {
      provider: parsed.provider || '_default',
      displayName: parsed.displayName || parsed.provider || 'Unknown',
      description: parsed.description,
      regions: parsed.regions,
      matchThresholds: {
        maxScore: Number(parsed.matchThresholds.maxScore) || 0.22,
        relaxedMaxScore: Number(parsed.matchThresholds.relaxedMaxScore) || 0.28,
      },
      scales: Array.isArray(parsed.scales) ? parsed.scales.filter((s: unknown) => typeof s === 'number' && s > 0) : [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3],
    };
  } catch {
    return null;
  }
}

/**
 * Scan a directory for PNG files whose name starts with the given feature prefix.
 * Case-insensitive matching.  Collects into the provided Map, keyed by absolute
 * path so the same file is not loaded twice.
 */
function collectMatchingPngs(dir: string, feature: string, collected: Map<string, Buffer>): void {
  if (!fs.existsSync(dir)) return;

  const featureLower = feature.toLowerCase();

  // Also build alternate forms: "autoSpin" -> "auto-spin", "auto_spin"
  const altHyphen = featureLower.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
  const altUnderscore = featureLower.replace(/-/g, '_');
  const prefixes = new Set([featureLower, altHyphen, altUnderscore]);

  try {
    const entries = fs.readdirSync(dir);
    for (const entry of entries) {
      if (!entry.toLowerCase().endsWith('.png')) continue;

      const nameLower = entry.toLowerCase();
      const matches = Array.from(prefixes).some(prefix => nameLower.startsWith(prefix));
      if (!matches) continue;

      const fullPath = path.join(dir, entry);
      if (collected.has(fullPath)) continue;

      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size === 0) continue;
        collected.set(fullPath, fs.readFileSync(fullPath));
      } catch {
        // skip unreadable files
      }
    }
  } catch {
    // directory not readable
  }
}

/**
 * Hardcoded fallback layout that mirrors the original project defaults.
 * Used only when no layout.json files can be found on disk.
 */
function hardcodedDefaultLayout(): ProviderLayout {
  return {
    provider: '_default',
    displayName: 'Default (Hardcoded Fallback)',
    regions: {
      spin: { x0Pct: 0.86, y0Pct: 0.80, x1Pct: 0.998, y1Pct: 0.99 },
      bet: { x0Pct: 0.84, y0Pct: 0.76, x1Pct: 0.998, y1Pct: 0.995 },
      menu: { x0Pct: 0.86, y0Pct: 0.0, x1Pct: 0.998, y1Pct: 0.72 },
      paytable: { x0Pct: 0.86, y0Pct: 0.0, x1Pct: 0.998, y1Pct: 0.72 },
      autoSpin: { x0Pct: 0.65, y0Pct: 0.70, x1Pct: 0.998, y1Pct: 0.995 },
      balance: { x0Pct: 0.0, y0Pct: 0.85, x1Pct: 0.5, y1Pct: 0.99 },
    },
    matchThresholds: { maxScore: 0.22, relaxedMaxScore: 0.28 },
    scales: [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3],
  };
}
