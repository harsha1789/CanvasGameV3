/**
 * Build Distribution Script
 *
 * Compiles the project into a protected distributable:
 * 1. TypeScript → JavaScript (tsc)
 * 2. JavaScript → V8 Bytecode (bytenode) — not reversible
 * 3. Dashboard server → Standalone .exe (pkg) — no Node.js needed
 * 4. Test files → Bytecode with thin JS loaders (Playwright can load them)
 *
 * Output: dist-package/ folder ready to zip and share
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PACKAGE_DIR = path.join(ROOT, 'dist-package');

// Files/folders to include in distribution
const STATIC_ASSETS = [
  'dashboard/public',
  'config',
  'eng.traineddata',
];

const CONFIG_FILES = [
  'playwright.config.ts',        // Playwright needs these
  'playwright.pipeline.config.ts',
  'playwright.fast.config.ts',
];

// ── Helpers ──

function run(cmd, opts = {}) {
  console.log(`  → ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit', shell: true, ...opts });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    ensureDir(dest);
    for (const item of fs.readdirSync(src)) {
      copyRecursive(path.join(src, item), path.join(dest, item));
    }
  } else {
    ensureDir(path.dirname(dest));
    fs.copyFileSync(src, dest);
  }
}

function getAllJsFiles(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const item of fs.readdirSync(dir)) {
    const full = path.join(dir, item);
    if (fs.statSync(full).isDirectory()) {
      // Skip node_modules inside dist
      if (item === 'node_modules') continue;
      getAllJsFiles(full, files);
    } else if (item.endsWith('.js') && !item.endsWith('.loader.js')) {
      files.push(full);
    }
  }
  return files;
}

// ── Step 1: Clean ──

console.log('\n═══ Step 1: Clean previous builds ═══');
if (fs.existsSync(DIST)) {
  fs.rmSync(DIST, { recursive: true, force: true });
}
if (fs.existsSync(PACKAGE_DIR)) {
  fs.rmSync(PACKAGE_DIR, { recursive: true, force: true });
}
ensureDir(PACKAGE_DIR);

// ── Step 2: Compile TypeScript ──

console.log('\n═══ Step 2: Compile TypeScript → JavaScript ═══');
// Use a temporary tsconfig that excludes non-project dirs and skips errors
const buildTsConfig = {
  compilerOptions: {
    target: 'ES2020',
    module: 'commonjs',
    lib: ['ES2020', 'DOM'],
    outDir: './dist',
    rootDir: './',
    strict: false,
    esModuleInterop: true,
    skipLibCheck: true,
    forceConsistentCasingInFileNames: true,
    resolveJsonModule: true,
    moduleResolution: 'node',
    types: ['node'],
    sourceMap: false,
    noEmitOnError: false,
  },
  include: [
    'pages/**/*.ts',
    'utils/**/*.ts',
    'tests/**/*.ts',
    'dashboard/**/*.ts',
    'scripts/**/*.ts',
    'types/**/*.ts',
    'playwright.config.ts',
    'playwright.pipeline.config.ts',
    'playwright.fast.config.ts',
  ],
  exclude: ['node_modules', 'dist', 'dist-package', 'repo-push', 'architecture-plans'],
};
const buildTsConfigPath = path.join(ROOT, 'tsconfig.build.json');
fs.writeFileSync(buildTsConfigPath, JSON.stringify(buildTsConfig, null, 2));
try {
  run(`npx tsc --project "${buildTsConfigPath}"`);
} catch (e) {
  // tsc may exit with errors for pre-existing type issues,
  // but noEmitOnError:false ensures JS files are still emitted
  console.log('  ⚠ TypeScript reported errors (JS files still emitted)');
}

// ── Step 3: Compile JS to V8 Bytecode ──

console.log('\n═══ Step 3: Compile JavaScript → V8 Bytecode (bytenode) ═══');

const jsFiles = getAllJsFiles(DIST);
console.log(`  Found ${jsFiles.length} JS files to compile`);

for (const jsFile of jsFiles) {
  const relPath = path.relative(DIST, jsFile);
  try {
    // Compile to .jsc bytecode
    run(`npx bytenode -c "${jsFile}"`, { stdio: 'pipe' });

    // Create thin JS loader that loads the .jsc file
    const baseName = path.basename(jsFile, '.js');
    const loaderContent = `'use strict';
require('bytenode');
module.exports = require('./${baseName}.jsc');
`;
    // Replace original .js with the loader
    fs.writeFileSync(jsFile, loaderContent);

    console.log(`  ✓ ${relPath}`);
  } catch (err) {
    console.log(`  ⚠ Skipped ${relPath} (${err.message?.split('\n')[0] || 'error'})`);
  }
}

// ── Step 4: Build standalone dashboard executable ──

console.log('\n═══ Step 4: Package dashboard as standalone .exe ═══');

// Create a pkg entry point that bootstraps bytenode
const pkgEntry = path.join(DIST, '_pkg-entry.js');
fs.writeFileSync(pkgEntry, `'use strict';
require('bytenode');
require('./dashboard/server.jsc');
`);

// Create pkg config
const pkgConfig = {
  name: 'gamepulse',
  bin: '_pkg-entry.js',
  pkg: {
    // Assets to bundle inside the executable
    assets: [
      '**/*.jsc',
      '../dashboard/public/**/*',
      '../config/**/*',
    ],
    targets: ['node18-win-x64'],
    outputPath: path.join(PACKAGE_DIR),
  }
};

const pkgJsonPath = path.join(DIST, 'package.json');
fs.writeFileSync(pkgJsonPath, JSON.stringify(pkgConfig, null, 2));

try {
  run(`npx pkg "${pkgEntry}" --targets node18-win-x64 --output "${path.join(PACKAGE_DIR, 'gamepulse.exe')}" --config "${pkgJsonPath}"`);
  console.log('  ✓ gamepulse.exe created');
} catch (err) {
  console.log('  ⚠ pkg build failed, will use bytenode-only distribution');
  console.log('    (Team will need Node.js installed)');
}

// ── Step 5: Assemble distribution folder ──

console.log('\n═══ Step 5: Assemble distribution package ═══');

// Copy compiled bytecode files (for Playwright test runner)
copyRecursive(DIST, path.join(PACKAGE_DIR, 'dist'));

// Copy static assets
for (const asset of STATIC_ASSETS) {
  const src = path.join(ROOT, asset);
  const dest = path.join(PACKAGE_DIR, asset);
  if (fs.existsSync(src)) {
    copyRecursive(src, dest);
    console.log(`  ✓ ${asset}`);
  }
}

// Copy Playwright config files (needed by test runner)
for (const cfg of CONFIG_FILES) {
  const src = path.join(ROOT, cfg);
  if (fs.existsSync(src)) {
    // Copy the compiled JS version from dist
    const jsName = cfg.replace('.ts', '.js');
    const distSrc = path.join(DIST, jsName);
    if (fs.existsSync(distSrc)) {
      // Copy the loader + .jsc pair
      const jscSrc = distSrc.replace('.js', '.jsc');
      fs.copyFileSync(distSrc, path.join(PACKAGE_DIR, jsName));
      if (fs.existsSync(jscSrc)) {
        fs.copyFileSync(jscSrc, path.join(PACKAGE_DIR, jsName.replace('.js', '.jsc')));
      }
      console.log(`  ✓ ${jsName} (bytecode)`);
    }
  }
}

// Create minimal package.json for the distribution
const distPkg = {
  name: 'gamepulse-automation',
  version: '1.0.0',
  description: 'GamePulse — Betway Casino Game Testing Automation',
  private: true,
  scripts: {
    'start': 'gamepulse.exe',
    'start:node': 'node -r bytenode dist/dashboard/server.js',
    'test': 'npx playwright test --config=dist/playwright.config.js',
    'test:pipeline': 'npx playwright test dist/tests/validation/game-pipeline-validation.spec.js --config=dist/playwright.pipeline.config.js --project=chromium-desktop --workers=2',
    'setup': 'npm install && npx playwright install chromium',
  },
  dependencies: {
    '@playwright/test': '^1.40.0',
    'bytenode': '^1.5.6',
    'express': '^5.2.1',
    'axios': '^1.6.0',
    'cheerio': '^1.0.0-rc.12',
    'dotenv': '^16.3.1',
    'multer': '^2.0.2',
    'opencv-wasm': '^4.3.0-10',
    'pixelmatch': '^5.3.0',
    'pngjs': '^7.0.0',
    'tesseract.js': '^7.0.0',
    'xlsx': '^0.18.5',
  },
};

fs.writeFileSync(
  path.join(PACKAGE_DIR, 'package.json'),
  JSON.stringify(distPkg, null, 2)
);
console.log('  ✓ package.json');

// ── Step 6: Create setup & launcher scripts ──

console.log('\n═══ Step 6: Create launcher scripts ═══');

// setup.bat — one-time setup for the team
const setupBat = `@echo off
echo ═══════════════════════════════════════════════════
echo   GamePulse Setup
echo ═══════════════════════════════════════════════════
echo.
echo Installing dependencies...
call npm install --production
echo.
echo Installing Playwright browsers...
call npx playwright install chromium
echo.
echo ═══════════════════════════════════════════════════
echo   Setup complete! Run start.bat to launch.
echo ═══════════════════════════════════════════════════
pause
`;
fs.writeFileSync(path.join(PACKAGE_DIR, 'setup.bat'), setupBat);
console.log('  ✓ setup.bat');

// start.bat — launches the dashboard
const startBat = `@echo off
echo Starting GamePulse Dashboard...
if exist gamepulse.exe (
  gamepulse.exe
) else (
  echo Falling back to Node.js mode...
  node -r bytenode dist\\dashboard\\server.js
)
`;
fs.writeFileSync(path.join(PACKAGE_DIR, 'start.bat'), startBat);
console.log('  ✓ start.bat');

// run-tests.bat — runs Playwright tests
const testBat = `@echo off
echo Running GamePulse Pipeline Tests...
npx playwright test dist\\tests\\validation\\game-pipeline-validation.spec.js --config=dist\\playwright.pipeline.config.js --project=chromium-desktop --workers=2 --headed
`;
fs.writeFileSync(path.join(PACKAGE_DIR, 'run-tests.bat'), testBat);
console.log('  ✓ run-tests.bat');

// ── Step 7: Create .gitignore for dist-package ──

fs.writeFileSync(path.join(PACKAGE_DIR, '.gitignore'), `node_modules/
tmp/
reports/
screenshots/
test-results/
playwright-report/
`);

// ── Done ──

console.log('\n═══════════════════════════════════════════════════════════');
console.log('  Build complete!');
console.log('');
console.log(`  Output: ${PACKAGE_DIR}`);
console.log('');
console.log('  Distribution contents:');
console.log('    gamepulse.exe     — Dashboard (standalone, no Node needed)');
console.log('    dist/             — V8 bytecode files (.jsc) — NOT readable');
console.log('    config/           — Game catalogs & templates');
console.log('    dashboard/public/ — Dashboard UI assets');
console.log('    setup.bat         — One-time setup (installs Playwright)');
console.log('    start.bat         — Launch dashboard');
console.log('    run-tests.bat     — Run pipeline tests');
console.log('');
console.log('  To distribute:');
console.log('    1. Zip the dist-package/ folder');
console.log('    2. Send to team');
console.log('    3. Team runs setup.bat once, then start.bat');
console.log('═══════════════════════════════════════════════════════════\n');
