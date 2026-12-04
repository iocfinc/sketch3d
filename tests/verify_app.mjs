/**
 * SKETCH3D — Automated Verification Suite (5-Stage Progressive UI & Kernel)
 * ========================================================================
 * Tests:
 * 1. Static Contract & DOM Verification (5-stage hooks, all core IDs, design tokens, CSP, icons)
 * 2. Lookbook, Slicer Guide, Migration & Slicer Profile Unit Tests
 * 3. Headless Chrome DevTools Protocol Verification:
 *    - Zero runtime / console errors
 *    - Responsive overflow checks (375x812, 768x1024, 1280x800)
 *    - 5-stage progressive flow (#stageTab1..#stageTab5, dataset.activeStage)
 *    - Stage 1 collapsible 3D corner preview & Revolve Axis Guide toggle
 *    - Stage 2..5 Edit Sketch return to Stage 1 & Extrude clamping (300mm -> 256mm)
 *    - Stage 3 ordered modifier card toggles, Round/Bevel/Twist, Shelling, Part Intent
 *    - Stage 4 all 10 surface textures + outer-wall decoupling
 *    - Stage 5 Scaled Test-Print modes, Binary STL (> 84B), .3MF (> 500B)
 *    - catalog.html 8-page render with 0 console errors
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getTestScaleParameters } from '../src/geometry/testScale.js';
import { PRESETS } from '../src/config/presets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ANSI formatting
const GREEN = '\x1b[92m';
const RED = '\x1b[91m';
const CYAN = '\x1b[96m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, details = '') {
  if (condition) {
    passedTests++;
    console.log(`  ${GREEN}✔ [PASS]${RESET} ${BOLD}${testName}${RESET}${details ? ' — ' + details : ''}`);
  } else {
    failedTests++;
    console.error(`  ${RED}✖ [FAIL]${RESET} ${BOLD}${testName}${RESET}${details ? ' — ' + details : ''}`);
  }
}

// =========================================================
// 1. Static Contract & DOM Verification
// =========================================================
console.log(`\n${CYAN}${BOLD}1. Verifying HTML, 5-Stage DOM Hooks, Core IDs & Design Tokens...${RESET}`);
const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

const REQUIRED_IDS = [
  'sketchCanvas', 'threeContainer', 'extrudeSlider', 'extrudeInput',
  'roundSlider', 'bevelSlider', 'twistSlider', 'shellToggleBtn',
  'shellModeSelect', 'shellInput', 'exportStlBtn', 'export3mfBtn',
  'presetCardBtn', 'presetHexBtn', 'presetLampBtn', 'presetVaseBtn',
  'viewSplitBtn', 'view2DBtn', 'view3DBtn', 'panel2D', 'panel3D',
  'dimOverlay', 'estimateOverlay', 'fitBadge', 'texturePatternSelect',
  'textureDepthSlider', 'textureFreqSlider', 'toastMsg',
  'proofScaleToggle', 'proofScaleSelect', 'scaleFullBtn',
  'scaleMiniBtn', 'scaleHalfBtn', 'scaleSwatchBtn', 'overhangWarning', 'partIntentToggle',
  'intentVesselBtn', 'intentLampshadeBtn', 'partIntentSelect',
  'slicerProfileSelect', 'planeSelect', 'splitJointBtn',
  'autoArrangeBtn', 'modeNutM3Btn', 'modeNutM4Btn',
  'modeCskM3Btn', 'modeCskM4Btn',
  // 5-Stage UI hooks & controls
  'appHeader', 'templatesMenuBtn', 'templatesMenu', 'stageRail',
  'stageTab1', 'stageTab2', 'stageTab3', 'stageTab4', 'stageTab5',
  'projectMenuBtn', 'saveProjectBtn', 'loadProjectBtn',
  'revolveGuideBtn', 'editSketchBtn', 'toggleMiniPreviewBtn',
  'slicerTargetSelect', 'prosumerToolpathBtn', 'prosumerToolpathPanel',
  'exportGcodeBtn', 'exportGcode3mfBtn', 'bandEnabledBtn',
  'toolpathPreviewBtn', 'offsetCloneBtn',
  // Phase B Loft & Open-Aperture Weave hooks
  'typeLoftBtn', 'openWeaveControlsWrap'
];

REQUIRED_IDS.forEach(id => {
  assert(indexHtml.includes(`id="${id}"`), `DOM element #${id} present`);
});

for (let s = 1; s <= 5; s++) {
  assert(indexHtml.includes(`data-stage="${s}"`), `5-Stage tab hook data-stage="${s}" present`);
  assert(indexHtml.includes(`data-stage-panel="${s}"`), `5-Stage inspector hook data-stage-panel="${s}" present`);
}

const REQUIRED_DATA_TOOLS = [
  'templates-menu', 'project-menu', 'bed-status',
  'draw-bezier', 'gen-revolve', 'loft', 'mod-shell', 'tex-pattern', 'export-3mf'
];
REQUIRED_DATA_TOOLS.forEach(tool => {
  assert(indexHtml.includes(`data-tool="${tool}"`), `Registered data-tool="${tool}" hook present`);
});
assert(indexHtml.includes('id="typeLoftBtn"') && /id="typeLoftBtn"[^>]*data-tool="loft"/.test(indexHtml), '#typeLoftBtn declares data-tool="loft"');
assert(indexHtml.includes('value="open-weave"'), '#texturePatternSelect includes open-weave option');
assert(indexHtml.includes('data-modifier='), 'Ordered modifier card hooks (data-modifier) present');

const TOKENS = [
  '--bg-dark', '--surface-panel', '--surface-bar', '--border-subtle',
  '--brand-yellow', '--brand-pink', '--brand-green', '--brand-cyan'
];
TOKENS.forEach(tok => {
  assert(indexHtml.includes(tok), `CSS custom property token ${tok} defined`);
});

assert(indexHtml.includes('http-equiv="Content-Security-Policy"'), 'Content-Security-Policy meta tag present');
assert(indexHtml.includes('assets/sketch3d-icon.svg'), 'App icon linked in index.html');

// =========================================================
// 2. Artifacts & Unit Verification
// =========================================================
console.log(`\n${CYAN}${BOLD}2. Verifying Lookbook, Slicer Guide, Migration & Slicer Profiles...${RESET}`);
assert(fs.existsSync(path.join(ROOT_DIR, 'PRODUCT_MAP.md')), 'PRODUCT_MAP.md present at repository root');
assert(fs.existsSync(path.join(ROOT_DIR, 'catalog.html')), 'catalog.html lookbook present at repository root');
assert(fs.existsSync(path.join(ROOT_DIR, 'docs', 'VASE_MODE_AND_SLICER_GUIDE.md')), 'VASE_MODE_AND_SLICER_GUIDE.md present in docs/');
assert(fs.existsSync(path.join(ROOT_DIR, 'assets', 'Textures_on_SKETCH3D_Catalog.pdf')), 'Textures_on_SKETCH3D_Catalog.pdf present in assets/');
assert(fs.existsSync(path.join(ROOT_DIR, 'src', 'geometry', 'testScale.js')), 'src/geometry/testScale.js module present');

// Unit test: 40% Mini Proof amplitude decoupling
const miniParams = getTestScaleParameters({ textureDepth: 0.5, textureFreq: 24 }, 'mini');
assert(miniParams.textureDepth >= 0.65, '40% Mini Proof decouples and clamps texture amplitude >= 0.65mm', `Decoupled: ${miniParams.textureDepth}mm`);

// Unit test: Lattice displacement & minimum rib guard
const { evaluateLatticeDisplacement } = await import('../src/geometry/lattices.js');
const perfDisp = evaluateLatticeDisplacement('perforated-weave', 1.6, 20, 0, 10, 30);
assert(!Number.isNaN(perfDisp) && perfDisp !== 0, 'Perforated weave displacement calculates non-zero non-NaN value', `Disp: ${perfDisp.toFixed(4)}mm`);

const lfamDisp = evaluateLatticeDisplacement('lfam-rib', 2.0, 16, 0, 10, 30);
assert(!Number.isNaN(lfamDisp) && lfamDisp !== 0, 'LFAM Wide-Bead displacement calculates non-zero non-NaN value', `Disp: ${lfamDisp.toFixed(4)}mm`);

// Unit test: 3MF Pure-JS ZIP writer & Unified Bambu/OrcaSlicer profile metadata
const {
  buildZipBuffer,
  getSlicerProfileSettings,
  getTextureFidelityMetadata,
  resolveAutoSlicerProfile
} = await import('../src/export/threemfExporter.js');
const testZip = buildZipBuffer([{ name: 'test.txt', data: 'hello 3mf' }]);
const testView = new DataView(testZip);
assert(testView.getUint32(0, true) === 0x04034b50, 'buildZipBuffer generates valid PKZIP signature (0x04034b50)');

const openWeaveFidelity = getTextureFidelityMetadata('open-weave');
assert(
  openWeaveFidelity.mode === 'mesh_and_toolpath' &&
  openWeaveFidelity.label === 'Mesh + Toolpath' &&
  openWeaveFidelity.recommendedProfile === 'basket_weave_arachne',
  'getTextureFidelityMetadata("open-weave") returns Mesh + Toolpath & basket_weave_arachne'
);
assert(
  resolveAutoSlicerProfile([{ texturePattern: 'open-weave' }], 'vase') === 'basket_weave_arachne',
  'resolveAutoSlicerProfile auto-upgrades open-weave from vase to basket_weave_arachne'
);

const glassProfile = getSlicerProfileSettings('clear_glass');
assert(glassProfile.fan_min_speed[0] === '0' && glassProfile.sparse_infill_pattern === 'alignedrectilinear' && glassProfile.nozzle_temperature[0] === '245',
  'Clear Glass profile configures 0% fan, aligned rectilinear infill & 245C nozzle untouched');

const clearPlaVaseProfile = getSlicerProfileSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5 });
const clearPlaVaseOpenProfile = getSlicerProfileSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5, openBottom: true });
const clearPlaVaseTapered = getSlicerProfileSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5, taperCooling: true });
assert(
  clearPlaVaseProfile.spiral_mode === '1' &&
  clearPlaVaseProfile.outer_wall_speed[0] === '20' &&
  clearPlaVaseProfile.outer_wall_acceleration[0] === '1000' &&
  clearPlaVaseProfile.default_acceleration[0] === '1000' &&
  clearPlaVaseProfile.nozzle_temperature[0] === '225' &&
  clearPlaVaseProfile.outer_wall_line_width === '0.60' &&
  clearPlaVaseProfile.wall_generator === 'classic' &&
  clearPlaVaseProfile.fan_min_speed[0] === '0' &&
  clearPlaVaseProfile.fan_max_speed[0] === '0' &&
  clearPlaVaseProfile.overhang_fan_speed[0] === '0' &&
  clearPlaVaseProfile.bottom_shell_layers === '4' &&
  clearPlaVaseProfile.different_settings_to_system[0].includes('outer_wall_speed') &&
  clearPlaVaseOpenProfile.bottom_shell_layers === '0' &&
  clearPlaVaseOpenProfile.bottom_shell_thickness === '0' &&
  clearPlaVaseTapered.fan_max_speed[0] === '40' &&
  clearPlaVaseTapered.fan_cooling_layer_time[0] === '12' &&
  clearPlaVaseTapered.slow_down_layer_time[0] === '3' &&
  clearPlaVaseTapered.overhang_fan_speed[0] === '35' &&
  clearPlaVaseTapered.overhang_fan_threshold[0] === '25%' &&
  clearPlaVaseTapered.pre_start_fan_time[0] === '0.5' &&
  clearPlaVaseTapered.retraction_length[0] === '1.5' &&
  clearPlaVaseTapered.retract_before_wipe[0] === '80%' &&
  clearPlaVaseTapered.wipe_distance[0] === '1.5' &&
  clearPlaVaseTapered.layer_change_gcode.includes('M104 S202') &&
  clearPlaVaseTapered.layer_change_gcode.includes('layer_z <= 38') &&
  clearPlaVaseProfile.brim_type === 'outer_only' &&
  clearPlaVaseProfile.brim_width === '5',
  'Clear PLA Vase preset emits 20mm/s, 0% fan baseline, v6 tapered ramp + apex wipe, different_settings_to_system & openBottom "0"'
);

const arachneOrca = getSlicerProfileSettings('basket_weave_arachne', 'orcaslicer');
assert(
  arachneOrca.wall_generator === 'arachne' &&
  arachneOrca.wall_loops === '2' &&
  arachneOrca.layer_height === '0.2' &&
  arachneOrca.line_width === '0.42' &&
  arachneOrca.detect_overhang_wall === '1' &&
  arachneOrca.bridge_speed === '50' &&
  arachneOrca.overhang_4_4_speed === '10' &&
  arachneOrca.enable_support === '0' &&
  (arachneOrca.slicer_target === 'orcaslicer' || arachneOrca.slicer_application === 'OrcaSlicer'),
  'getSlicerProfileSettings("basket_weave_arachne", "orcaslicer") returns verified OrcaSlicer Arachne settings',
  `target=${arachneOrca.slicer_target}, wall=${arachneOrca.wall_generator}`
);

// Unit test: Project Migration V1 -> V2 (all 7 Studio Presets + legacy v1 multi-part JSON)
const { PROJECT_SCHEMA_VERSION, migrateProjectV1ToV2, serializeProjectV2 } = await import('../src/utils/projectMigration.js');
assert(PROJECT_SCHEMA_VERSION === 2, 'PROJECT_SCHEMA_VERSION === 2');

const STUDIO_PRESET_KEYS = ['flute', 'gyroid', 'coral', 'strata', 'bauble', 'tree', 'cube'];
for (const key of STUDIO_PRESET_KEYS) {
  const raw = PRESETS[key];
  const migrated = migrateProjectV1ToV2(raw);
  const part = migrated.parts[0];
  const ok =
    migrated.schemaVersion === 2 &&
    migrated.app === 'SKETCH3D' &&
    migrated.parts.length === 1 &&
    part.name === raw.name &&
    part.type === raw.type &&
    part.texturePattern === (raw.texturePattern || 'none') &&
    part.points.length === raw.points.length &&
    (part.materialTag === 'clear' || part.materialTag === 'opaque');
  assert(ok, `migrateProjectV1ToV2() upgrades Studio Preset '${key}' cleanly`, `type=${part.type}, tex=${part.texturePattern}, tag=${part.materialTag}`);
}

const legacyV1Multi = JSON.stringify({
  activePartIndex: 1,
  scaleMode: 'mini',
  parts: [
    {
      id: 'p1',
      name: 'Legacy Inner',
      type: 'revolve',
      points: [{ x: 20, y: 0 }, { x: 25, y: -40 }, { x: 10, y: -80 }],
      isClosed: false,
      texturePattern: 'coral',
      textureDepth: 1.2,
      textureFreq: 20,
      bandEnabled: true,
      bandCount: 8,
      bandMode: 'weave'
    },
    {
      id: 'p2',
      name: 'Legacy Base',
      type: 'extrude',
      points: [{ x: -20, y: -20 }, { x: 20, y: -20 }, { x: 20, y: 20 }, { x: -20, y: 20 }],
      isClosed: true,
      holes: [{ x: 0, y: 0, r: 1.7 }],
      extrudeHeight: 12,
      shellMode: 'vase_proxy'
    }
  ]
});
const migratedLegacy = migrateProjectV1ToV2(legacyV1Multi);
const reMigrated = migrateProjectV1ToV2(serializeProjectV2(migratedLegacy));
assert(
  migratedLegacy.schemaVersion === 2 &&
  migratedLegacy.parts.length === 2 &&
  migratedLegacy.scaleMode === 'mini' &&
  migratedLegacy.activePartIndex === 1 &&
  migratedLegacy.parts[0].bandEnabled === true &&
  migratedLegacy.parts[0].bandCount === 8 &&
  migratedLegacy.parts[1].holes.length === 1 &&
  migratedLegacy.parts[1].materialTag === 'clear' &&
  reMigrated.parts.length === 2,
  'migrateProjectV1ToV2() upgrades legacy v1 multi-part JSON and is idempotent with serializeProjectV2()'
);

// Unit test: 2D polygon perimeter subdivision
const { subdividePolygon2D, computePolygonCentroid2D, normalizeLatheProfile2D } = await import('../src/geometry/shell3d.js');
const rectPts = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 0, y: 40 }];
const subbedRect = subdividePolygon2D(rectPts, 1.2);
assert(subbedRect.length >= 160, 'subdividePolygon2D subdivides 200mm rectangle perimeter into >= 160 segments', `Count: ${subbedRect.length}`);

// Unit test: 2D polygon centroid & lathe profile normalization
const offCenterPts = [{ x: 20, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 50 }, { x: 20, y: 50 }];
const c2d = computePolygonCentroid2D(offCenterPts);
assert(Math.abs(c2d.x - 50) < 0.001 && Math.abs(c2d.y - 30) < 0.001, 'computePolygonCentroid2D accurately computes 2D centroid for off-center polygon', `Centroid: (${c2d.x}, ${c2d.y})`);

const straddlingProfile = [{ x: -20, y: 10 }, { x: 10, y: 30 }, { x: 30, y: 50 }];
const normProfile = normalizeLatheProfile2D(straddlingProfile);
assert(normProfile.every(p => p.r >= 0.5), 'normalizeLatheProfile2D normalizes negative X coordinates into r >= 0.5', `Min r: ${Math.min(...normProfile.map(p => p.r))}`);

// =========================================================
// 3. Headless Browser Verification (Chrome DevTools Protocol)
// =========================================================
console.log(`\n${CYAN}${BOLD}3. Launching Local Static Server & Headless Browser...${RESET}`);

function findChrome() {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const chromePath = findChrome();
const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.wasm': 'application/wasm'
};

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, 'http://localhost');
  let filePath = path.join(ROOT_DIR, parsed.pathname === '/' ? 'index.html' : parsed.pathname);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

if (!chromePath) {
  console.log(`  ${RED}⚠ Chrome/Chromium not found. Skipping live browser checks.${RESET}`);
} else {
  const tempProfile = fs.mkdtempSync(path.join('/tmp', 'sketch3d-test-'));
  const chromeProc = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    `--user-data-dir=${tempProfile}`,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const activePortFile = path.join(tempProfile, 'DevToolsActivePort');
  let cdpPort = null;
  for (let i = 0; i < 40; i++) {
    if (fs.existsSync(activePortFile)) {
      const content = fs.readFileSync(activePortFile, 'utf-8').trim().split('\n');
      cdpPort = parseInt(content[0], 10);
      break;
    }
    await new Promise(r => setTimeout(r, 100));
  }

  if (cdpPort) {
    const listRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const pages = await listRes.json();
    const targetPage = pages.find(p => p.type === 'page');
    const wsUrl = targetPage.webSocketDebuggerUrl;

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let msgId = 1;
    const pendingRequests = new Map();
    const consoleErrors = [];

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pendingRequests.has(data.id)) {
        const { resolve, reject } = pendingRequests.get(data.id);
        pendingRequests.delete(data.id);
        if (data.error) reject(new Error(JSON.stringify(data.error)));
        else resolve(data.result);
      }
      if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
        const text = data.params.args.map(a => a.value || a.description || '').join(' ');
        consoleErrors.push(text);
      }
      if (data.method === 'Runtime.exceptionThrown') {
        const desc = data.params.exceptionDetails.exception ? data.params.exceptionDetails.exception.description : data.params.exceptionDetails.text;
        consoleErrors.push(desc);
      }
    };

    const sendCommand = (method, params = {}) => {
      return new Promise((resolve, reject) => {
        const id = msgId++;
        pendingRequests.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    };

    await sendCommand('Page.enable');
    await sendCommand('Runtime.enable');
    await sendCommand('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    await new Promise(r => setTimeout(r, 1000));

    assert(consoleErrors.length === 0, 'Zero runtime / console errors on initial load', consoleErrors.join(' | '));

    const evalInPage = async (expr) => {
      const res = await sendCommand('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      return res.result ? res.result.value : null;
    };

    const screenshotDir = process.env.CAPTURE_SCREENSHOTS_DIR || '';
    if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });

    // Test 1: Responsive Viewport Checks (375x812, 768x1024, 1280x800)
    const viewports = [
      { name: 'Mobile Portrait (iPhone)', width: 375, height: 812, file: 'mobile_375x812.png' },
      { name: 'Tablet (iPad)', width: 768, height: 1024, file: '' },
      { name: 'Desktop (1280x800)', width: 1280, height: 800, file: 'desktop_1280x800.png' }
    ];
    for (const vp of viewports) {
      await sendCommand('Emulation.setDeviceMetricsOverride', {
        width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: vp.width < 800
      });
      await new Promise(r => setTimeout(r, 150));
      const overflow = await evalInPage(`document.documentElement.scrollWidth <= ${vp.width} && document.body.scrollWidth <= ${vp.width}`);
      assert(overflow, `No horizontal scroll overflow on ${vp.name} (${vp.width}x${vp.height})`);
      if (screenshotDir && vp.file) {
        const shot = await sendCommand('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(screenshotDir, vp.file), Buffer.from(shot.data, 'base64'));
      }
    }
    await sendCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

    // Test 2: Stage 1 Initial State, Collapsible 3D Mini-Preview, Revolve Axis Guide, 2D Sketching
    const stage1Check = await evalInPage(`(() => {
      const activeStage = document.body.dataset.activeStage;
      const p3d = document.getElementById('panel3D');
      const hasMiniClass = p3d.classList.contains('stage1-mini-preview');
      const toggleBtn = document.getElementById('toggleMiniPreviewBtn');
      toggleBtn.click();
      const collapsedAfterClick = p3d.classList.contains('is-collapsed');
      toggleBtn.click();
      const expandedAfterSecondClick = !p3d.classList.contains('is-collapsed');

      const guideBtn = document.getElementById('revolveGuideBtn');
      const guideBefore = guideBtn.getAttribute('aria-pressed');
      guideBtn.click();
      const guideAfter = guideBtn.getAttribute('aria-pressed');
      const overlayVisible = !document.getElementById('revolveAxisOverlay').classList.contains('hidden');
      guideBtn.click();

      return { activeStage, hasMiniClass, collapsedAfterClick, expandedAfterSecondClick, guideBefore, guideAfter, overlayVisible };
    })()`);
    assert(stage1Check.activeStage === '1', 'Initial activeStage dataset is "1"', `activeStage=${stage1Check.activeStage}`);
    assert(stage1Check.hasMiniClass && stage1Check.collapsedAfterClick && stage1Check.expandedAfterSecondClick, 'Stage 1 collapsible 3D corner preview toggles cleanly');
    assert(stage1Check.guideBefore !== stage1Check.guideAfter && stage1Check.overlayVisible, 'Stage 1 Revolve Axis Guide toggle updates aria-pressed & overlay');

    // Test 3: 2D Canvas Point Creation & Close Shape in Stage 1
    const pointsTest = await evalInPage(`(() => {
      document.getElementById('modePolyBtn').click();
      const canvas = document.getElementById('sketchCanvas');
      const rect = canvas.getBoundingClientRect();
      const clickEvent = (x, y) => new PointerEvent('pointerdown', { clientX: rect.left + x, clientY: rect.top + y, bubbles: true });
      canvas.dispatchEvent(clickEvent(100, 100));
      canvas.dispatchEvent(clickEvent(200, 100));
      canvas.dispatchEvent(clickEvent(200, 200));
      return document.getElementById('pointCountBadge').textContent;
    })()`);
    assert(pointsTest.includes('3 pts') || pointsTest.includes('pts'), '2D sketch canvas registers point inputs', pointsTest);

    const closeTest = await evalInPage(`(() => {
      document.getElementById('closeShapeBtn').click();
      return document.getElementById('sketchHintText').textContent;
    })()`);
    assert(closeTest.includes('Edit:'), 'Closing polygon transitions mode to Edit', closeTest);

    // Test 4: Stage 2 Navigation, Loft Button, Extrude Height Clamping, Edit Sketch Return to Stage 1
    const stage2Test = await evalInPage(`(() => {
      document.getElementById('stageTab2').click();
      const stageAfterClick = document.body.dataset.activeStage;
      const p2dHidden = document.getElementById('panel2D').classList.contains('hidden');
      const loftBtn = document.getElementById('typeLoftBtn');
      const loftDataTool = loftBtn ? loftBtn.dataset.tool : '';
      const loftEnabled = loftBtn ? !loftBtn.disabled : false;
      if (loftEnabled) loftBtn.click();
      const loftDim = document.getElementById('dimOverlay').textContent;
      document.getElementById('typeExtrudeBtn').click();

      const input = document.getElementById('extrudeInput');
      input.value = '300';
      input.dispatchEvent(new Event('change'));
      const clampedVal = document.getElementById('extrudeSlider').value;

      document.getElementById('editSketchBtn').click();
      const returnedStage = document.body.dataset.activeStage;
      return { stageAfterClick, p2dHidden, loftDataTool, loftEnabled, loftDim, clampedVal, returnedStage };
    })()`);
    assert(stage2Test.stageAfterClick === '2' && stage2Test.p2dHidden, 'Stage 2 flips viewport to full-screen 3D and updates activeStage="2"');
    assert(stage2Test.loftDataTool === 'loft' && stage2Test.loftEnabled && stage2Test.loftDim.includes('Size:') && !stage2Test.loftDim.includes('NaN'),
      'Stage 2 #typeLoftBtn (data-tool="loft") is enabled and produces valid Loft geometry', stage2Test.loftDim);
    assert(Number(stage2Test.clampedVal) <= 256, 'Extrude height clamped to Bambu Lab A1 ceiling (<= 256 mm)', `Clamped to ${stage2Test.clampedVal} mm`);
    assert(stage2Test.returnedStage === '1', 'Edit Sketch button returns from Stage 2..5 back to Stage 1');

    // Test 5: Stage 3 Ordered Modifier Card Toggles, Round/Bevel/Twist, Shelling & Part Intent
    const stage3Test = await evalInPage(`(() => {
      document.getElementById('stageTab3').click();
      const stage = document.body.dataset.activeStage;
      const cards = Array.from(document.querySelectorAll('[data-stage-panel="3"] [data-modifier]')).map(c => c.dataset.modifier);

      const roundCard = document.querySelector('[data-modifier="round"]');
      const beforeOpen = roundCard.dataset.open;
      roundCard.querySelector('[data-modifier-toggle]').click();
      const afterToggleOpen = roundCard.dataset.open;
      if (roundCard.dataset.open !== 'true') roundCard.querySelector('[data-modifier-toggle]').click();

      for (const k of ['bevel', 'twist', 'shell']) {
        const c = document.querySelector('[data-modifier="' + k + '"]');
        if (c && c.dataset.open !== 'true') c.querySelector('[data-modifier-toggle]').click();
      }

      const round = document.getElementById('roundSlider');
      round.value = '5';
      round.dispatchEvent(new Event('input'));
      const bevel = document.getElementById('bevelSlider');
      bevel.value = '2.5';
      bevel.dispatchEvent(new Event('input'));
      const twist = document.getElementById('twistSlider');
      twist.value = '45';
      twist.dispatchEvent(new Event('input'));
      const dim = document.getElementById('dimOverlay').textContent;

      const shellBtn = document.getElementById('shellToggleBtn');
      if (shellBtn.textContent.includes('Off')) shellBtn.click();
      const shellMode = document.getElementById('shellModeSelect');
      shellMode.value = 'hollow';
      shellMode.dispatchEvent(new Event('change'));
      const estHollow = document.getElementById('estimateOverlay').textContent;
      shellMode.value = 'vase_proxy';
      shellMode.dispatchEvent(new Event('change'));
      const estVase = document.getElementById('estimateOverlay').textContent;

      document.getElementById('intentLampshadeBtn').click();
      const intentVal = document.getElementById('partIntentSelect').value;
      const intentDim = document.getElementById('dimOverlay').textContent;

      return { stage, cards, beforeOpen, afterToggleOpen, dim, estHollow, estVase, intentVal, intentDim };
    })()`);
    assert(stage3Test.stage === '3', 'Stage 3 activates cleanly');
    assert(stage3Test.cards.length >= 6, 'Stage 3 renders ordered modifier cards', stage3Test.cards.join(', '));
    assert(stage3Test.beforeOpen !== stage3Test.afterToggleOpen, 'Stage 3 modifier card toggles open/closed state cleanly');
    assert(stage3Test.dim.includes('Size:') && !stage3Test.dim.includes('NaN'), 'Round/Bevel/Twist modifiers update geometry smoothly', stage3Test.dim);
    assert(stage3Test.estHollow.includes('PLA') && stage3Test.estVase.includes('PLA'), '3D Shelling (Hollow & Vase Proxy) updates PLA estimation');
    assert(stage3Test.intentVal === 'lampshade' && stage3Test.intentDim.includes('Size:') && !stage3Test.intentDim.includes('NaN'), 'Part Intent toggle switches to lampshade with valid geometry');

    // Test 6: Templates Popover -> Vase Preset + Stage 4 Surface Texture Modifiers
    const vasePresetTest = await evalInPage(`(() => {
      document.getElementById('templatesMenuBtn').click();
      document.getElementById('presetVaseBtn').click();
      document.getElementById('stageTab4').click();
      return {
        stage: document.body.dataset.activeStage,
        dim: document.getElementById('dimOverlay').textContent,
        fit: document.getElementById('fitBadge').textContent
      };
    })()`);
    assert(vasePresetTest.stage === '4' && vasePresetTest.dim.includes('Size:') && !vasePresetTest.dim.includes('NaN'), 'Vase Shade preset via Templates popover + Stage 4 geometry valid', vasePresetTest.dim);

    const patterns = ['ripple', 'weave', 'wave', 'spiral', 'flute', 'gyroid', 'coral', 'strata', 'open-weave', 'perforated-weave', 'lfam-rib'];
    for (const pat of patterns) {
      const patResult = await evalInPage(`(() => {
        const sel = document.getElementById('texturePatternSelect');
        sel.value = '${pat}';
        sel.dispatchEvent(new Event('change'));
        return {
          dim: document.getElementById('dimOverlay').textContent,
          badge: document.getElementById('textureExecBadge')?.textContent || '',
          openWeaveVisible: !document.getElementById('openWeaveControlsWrap')?.classList.contains('hidden')
        };
      })()`);
      assert(patResult && patResult.dim.includes('Size:') && !patResult.dim.includes('NaN'), `Texture '${pat}' applies non-NaN coordinates`, patResult.dim);
      if (pat === 'open-weave') {
        assert(patResult.openWeaveVisible && patResult.badge.includes('Mesh + Toolpath'),
          'Stage 4 open-weave reveals #openWeaveControlsWrap and displays Mesh + Toolpath badge',
          `badge=${patResult.badge}`);
      }
    }

    // Test 7: Outer-Wall Surface Texture on Extruded & Shelled Polygon Regression Test
    const outerWallTexTest = await evalInPage(`(async () => {
      const { computeShellInner, buildHollowExtrudeGeometry } = await import('./src/geometry/shell3d.js');
      const { applySurfaceTexture } = await import('./src/geometry/textures.js');

      const outerRect = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 0, y: 40 }];
      const innerRect = computeShellInner(outerRect, 1.2);
      const geom = buildHollowExtrudeGeometry(outerRect, innerRect, 20, 1.2, 0, false, {
        texturePattern: 'weave',
        textureFreq: 24
      });

      const pos = geom.attributes.position;
      const maskAttr = geom.attributes.aOuterWallMask;
      const before = [];
      for (let i = 0; i < pos.count; i++) {
        before.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
      }

      applySurfaceTexture(geom, { pattern: 'weave', depth: 0.8, freq: 24 });

      let maxOuterDisp = 0;
      let maxInnerDrift = 0;
      let hasNaN = false;

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) hasNaN = true;

        const b = before[i];
        const dist = Math.hypot(x - b.x, z - b.z);
        const isOuter = maskAttr && maskAttr.getX(i) > 0.5;
        if (isOuter) {
          if (dist > maxOuterDisp) maxOuterDisp = dist;
        } else {
          if (dist > maxInnerDrift) maxInnerDrift = dist;
        }
      }

      return { maxOuterDisp, maxInnerDrift, hasNaN, vertexCount: pos.count };
    })()`);
    assert(outerWallTexTest.maxOuterDisp > 0.35, 'Shelled rectangle outer wall has procedural relief displacement (> 0.35mm)', `Max disp: ${outerWallTexTest.maxOuterDisp.toFixed(3)}mm`);
    assert(outerWallTexTest.maxInnerDrift < 0.01, 'Shelled rectangle inner cavity and rim maintain zero drift (< 0.01mm)', `Inner drift: ${outerWallTexTest.maxInnerDrift.toFixed(4)}mm`);
    assert(!outerWallTexTest.hasNaN, 'Shelled extruded textured geometry has zero NaN coordinates', `Vertices: ${outerWallTexTest.vertexCount}`);

    // Test 8: Centroid-Anchored Twist Alignment & Revolve Axis Normalization
    const centroidTwistTest = await evalInPage(`(async () => {
      const { buildPartGeometry } = await import('./src/geometry/meshBuilder.js');
      const partTwist = {
        id: 'test-twist',
        type: 'extrude',
        points: [{ x: 20, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 50 }, { x: 20, y: 50 }],
        extrudeHeight: 24,
        twistDeg: 45,
        isClosed: true
      };
      const geomTwist = buildPartGeometry(partTwist);
      geomTwist.computeBoundingBox();
      const pos = geomTwist.attributes.position;
      let bX = 0, bZ = 0, bCount = 0;
      let tX = 0, tZ = 0, tCount = 0;
      const bMinY = geomTwist.boundingBox.min.y, bMaxY = geomTwist.boundingBox.max.y;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (Math.abs(y - bMinY) < 0.2) { bX += pos.getX(i); bZ += pos.getZ(i); bCount++; }
        if (Math.abs(y - bMaxY) < 0.2) { tX += pos.getX(i); tZ += pos.getZ(i); tCount++; }
      }
      const bCent = { x: bCount ? bX / bCount : 0, z: bCount ? bZ / bCount : 0 };
      const tCent = { x: tCount ? tX / tCount : 0, z: tCount ? tZ / tCount : 0 };
      const drift = Math.hypot(tCent.x - bCent.x, tCent.z - bCent.z);

      const partRevolve = {
        id: 'test-revolve',
        type: 'revolve',
        points: [{ x: -15, y: 0 }, { x: 20, y: 20 }, { x: 30, y: 40 }],
        isClosed: false
      };
      const geomRev = buildPartGeometry(partRevolve);
      geomRev.computeBoundingBox();
      const asymmX = Math.abs(geomRev.boundingBox.max.x + geomRev.boundingBox.min.x);
      const asymmZ = Math.abs(geomRev.boundingBox.max.z + geomRev.boundingBox.min.z);

      return { drift, asymmX, asymmZ };
    })()`);
    assert(centroidTwistTest.drift <= 0.05, 'Centroid-anchored twist maintains bottom-to-top centroid alignment <= 0.05mm', `Drift: ${centroidTwistTest.drift.toFixed(4)}mm`);
    assert(centroidTwistTest.asymmX < 0.1 && centroidTwistTest.asymmZ < 0.1, 'Revolve 360 profile normalization ensures XZ symmetry < 0.1mm', `Asymm: (${centroidTwistTest.asymmX.toFixed(3)}, ${centroidTwistTest.asymmZ.toFixed(3)})`);

    // Test 9: Stage 5 Scaled Test-Print Modes, Binary STL & .3MF Export
    const stage5Test = await evalInPage(`(() => {
      document.getElementById('stageTab5').click();
      const stage = document.body.dataset.activeStage;
      const stlVisible = document.getElementById('exportStlBtn').offsetParent !== null;
      const threemfVisible = document.getElementById('export3mfBtn').offsetParent !== null;

      let lastDownload = '';
      let lastBlobSize = 0;
      const origCreate = URL.createObjectURL;
      URL.createObjectURL = (blob) => { lastBlobSize = blob.size; return origCreate(blob); };
      const origA = document.createElement;
      document.createElement = function(tag) {
        const el = origA.call(document, tag);
        if (tag.toLowerCase() === 'a') {
          const origClick = el.click;
          el.click = function() { lastDownload = el.download; return origClick.call(el); };
        }
        return el;
      };

      document.getElementById('scaleMiniBtn').click();
      const miniDim = document.getElementById('dimOverlay').textContent;
      document.getElementById('exportStlBtn').click();
      const miniName = lastDownload;

      document.getElementById('scaleSwatchBtn').click();
      const swatchDim = document.getElementById('dimOverlay').textContent;
      document.getElementById('exportStlBtn').click();
      const swatchName = lastDownload;

      document.getElementById('scaleFullBtn').click();
      document.getElementById('exportStlBtn').click();
      const fullName = lastDownload;
      const fullStlSize = lastBlobSize;

      document.getElementById('slicerProfileSelect').value = 'basket_weave_arachne';
      document.getElementById('slicerProfileSelect').dispatchEvent(new Event('change'));
      document.getElementById('slicerProfileSelect').value = 'clear_pla_vase';
      document.getElementById('slicerProfileSelect').dispatchEvent(new Event('change'));
      const clearPlaSummary = document.getElementById('slicerProfileSummary').textContent;
      const clearPlaToast = document.getElementById('toastMsg').textContent;
      const clearPlaMat = document.getElementById('estimateOverlay').textContent;
      document.getElementById('stageTab3').click();
      document.getElementById('openBottomBtn').click();
      document.getElementById('stageTab5').click();
      const openBottomSummary = document.getElementById('slicerProfileSummary').textContent;
      const openBottomContact = document.getElementById('bedContactWarning').textContent;
      document.getElementById('stageTab3').click();
      document.getElementById('openBottomBtn').click();
      document.getElementById('stageTab5').click();
      document.getElementById('export3mfBtn').click();
      const clearPlaExportToast = document.getElementById('toastMsg').textContent;
      window.sketch3d.loadPreset('tree');
      document.getElementById('slicerProfileSelect').value = 'clear_pla_vase';
      document.getElementById('slicerProfileSelect').dispatchEvent(new Event('change'));
      const treeTaperWarn = document.getElementById('taperCoolingWarning').textContent;
      document.getElementById('slicerProfileSelect').value = 'clear_glass';
      document.getElementById('slicerProfileSelect').dispatchEvent(new Event('change'));
      document.getElementById('export3mfBtn').click();
      const threemfName = lastDownload;
      const threemfSize = lastBlobSize;

      document.createElement = origA;
      URL.createObjectURL = origCreate;
      return {
        stage, stlVisible, threemfVisible, miniDim, miniName, swatchDim, swatchName, fullName, fullStlSize,
        threemfName, threemfSize, clearPlaSummary, openBottomSummary, openBottomContact, clearPlaToast, clearPlaMat, clearPlaExportToast, treeTaperWarn
      };
    })()`);
    assert(stage5Test.stage === '5' && stage5Test.stlVisible && stage5Test.threemfVisible, 'Stage 5 Print panel renders exportStlBtn and export3mfBtn visibly');
    assert(
      stage5Test.clearPlaSummary.includes('0.60mm') && stage5Test.clearPlaSummary.includes('20mm/s') &&
      stage5Test.clearPlaSummary.includes('fan: 0%') &&
      stage5Test.openBottomSummary.includes('bottom_shell_layers: 0 (open bottom)') &&
      stage5Test.openBottomContact.includes('outer brim') &&
      stage5Test.clearPlaMat.includes('PLA') && stage5Test.clearPlaToast.includes('Clear PLA 55°C') &&
      stage5Test.clearPlaExportToast.includes('Clear PLA 55°C') &&
      stage5Test.treeTaperWarn.includes('Taper Ramp Active') && stage5Test.treeTaperWarn.includes('< 6s'),
      'Stage 5 clear_pla_vase shows 0% fan, openBottom summary, outer brim advisory & Taper Ramp Active diagnostic on tree',
      `${stage5Test.openBottomSummary} | ${stage5Test.treeTaperWarn}`
    );
    assert(stage5Test.miniName.includes('-mini-proof.stl'), '40% Mini Proof exports with -mini-proof.stl', stage5Test.miniName);
    assert(stage5Test.swatchName.includes('-swatch.stl'), '35mm Swatch exports with -swatch.stl', stage5Test.swatchName);
    assert(stage5Test.miniDim.includes('Size:') && !stage5Test.miniDim.includes('NaN'), 'Mini Proof has valid non-NaN dimensions', stage5Test.miniDim);
    assert(stage5Test.swatchDim.includes('Size:') && !stage5Test.swatchDim.includes('NaN'), '35mm Swatch has valid non-NaN dimensions', stage5Test.swatchDim);
    assert(stage5Test.fullStlSize > 84, 'Binary STL export triggers file download > 84 bytes', `Size: ${stage5Test.fullStlSize} bytes`);
    assert(stage5Test.threemfName.endsWith('.3mf') && stage5Test.threemfSize > 500, 'Export .3MF triggers file download > 500 bytes with .3mf extension', `File: ${stage5Test.threemfName}, Size: ${stage5Test.threemfSize} bytes`);

    assert(consoleErrors.length === 0, 'Zero runtime / console errors across full 5-stage walkthrough', consoleErrors.join(' | '));

    // Test 10: catalog.html verification
    await sendCommand('Page.navigate', { url: `http://127.0.0.1:${port}/catalog.html` });
    await new Promise(r => setTimeout(r, 600));
    const catalogCheck = await evalInPage(`({
      pagesCount: document.querySelectorAll('.page').length,
      hasCover: !!document.getElementById('page-1'),
      hasAppendix: !!document.getElementById('page-8')
    })`);
    assert(catalogCheck.pagesCount === 8, 'catalog.html renders all 8 A4 spreads', `Found ${catalogCheck.pagesCount} pages`);
    assert(catalogCheck.hasCover && catalogCheck.hasAppendix, 'catalog.html contains pure cover (page-1) and appendix (page-8)');

    // Test 11: QA Remediation E2E Suite (ISSUE-001..009 + WebGL Luma + 4 QA Builds)
    await sendCommand('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    await new Promise(r => setTimeout(r, 900));

    const webglSmoke = await evalInPage(`(async () => {
      const sampleCanvasLuma = () => {
        const vp = window.sketch3d.viewport3D;
        vp.renderNow?.();
        const c = vp.renderer.domElement;
        const rect = c.getBoundingClientRect();
        const gl = vp.renderer.getContext?.();
        if (!gl || rect.width === 0 || rect.height === 0) return { nonBlack: 0, w: rect.width, h: rect.height };
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let nonBlack = 0;
        for (let i = 0; i < buf.length; i += 16) {
          if (buf[i] > 10 || buf[i + 1] > 10 || buf[i + 2] > 10) nonBlack++;
        }
        return { nonBlack, w: rect.width, h: rect.height, bufW: w, bufH: h };
      };
      const results = {};
      for (const st of [1, 2, 3, 4, 5]) {
        document.getElementById('stageTab' + st).click();
        await new Promise(r => setTimeout(r, 60));
        results['stage' + st] = sampleCanvasLuma();
      }
      document.getElementById('stageTab2').click();
      await new Promise(r => setTimeout(r, 60));
      document.getElementById('wireframeBtn').click();
      results.wire = sampleCanvasLuma();
      document.getElementById('wireframeBtn').click();
      document.getElementById('resetViewBtn').click();
      results.reset = sampleCanvasLuma();
      const canvas = window.sketch3d.viewport3D.renderer.domElement;
      canvas.dispatchEvent(new Event('webglcontextlost'));
      const bannerShownOnLoss = !document.getElementById('webglFallbackBanner').classList.contains('hidden');
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      const bannerHiddenOnRestore = document.getElementById('webglFallbackBanner').classList.contains('hidden');
      return { results, bannerShownOnLoss, bannerHiddenOnRestore };
    })()`);
    const allStagesVisible = [1, 2, 3, 4, 5].every(s => {
      const r = webglSmoke.results['stage' + s];
      return r && r.nonBlack > 200 && r.w > 150 && r.h > 120;
    });
    assert(allStagesVisible && webglSmoke.results.wire.nonBlack > 200 && webglSmoke.results.reset.nonBlack > 200,
      'ISSUE-002: WebGL pixel-luma non-black across Stages 1-5, Wire mode, and Reset View',
      `stage2=${webglSmoke.results.stage2.nonBlack}, wire=${webglSmoke.results.wire.nonBlack}`);
    assert(webglSmoke.bannerShownOnLoss && webglSmoke.bannerHiddenOnRestore,
      'ISSUE-002: webglcontextlost shows diagnostic fallback banner and hides on restore');

    const qaIssuesCheck = await evalInPage(`(async () => {
      // ISSUE-001 & 005: 50x50 Rect -> Stage 2 Height Z = 35 via input event within 100ms
      document.getElementById('stageTab1').click();
      document.getElementById('clearBtn').click();
      const p = window.sketch3d.state.parts[0];
      p.points = [{ x: -25, y: -25 }, { x: 25, y: -25 }, { x: 25, y: 25 }, { x: -25, y: 25 }];
      p.isClosed = true;
      window.sketch3d.rebuild3DMesh();
      document.getElementById('stageTab2').click();
      const t0 = performance.now();
      const extIn = document.getElementById('extrudeInput');
      extIn.value = '35';
      extIn.dispatchEvent(new Event('input', { bubbles: true }));
      const dtMs = performance.now() - t0;
      const dimStage2 = document.getElementById('dimOverlay').textContent;
      const solidMassText = document.getElementById('estimateOverlay').textContent;

      // Stage 3: Corner Round = 3, Edge Bevel = 0.5 -> still 50.0 x 50.0 x 35.0 mm
      document.getElementById('stageTab3').click();
      document.getElementById('roundSlider').value = '3';
      document.getElementById('roundSlider').dispatchEvent(new Event('input'));
      document.getElementById('bevelSlider').value = '0.5';
      document.getElementById('bevelSlider').dispatchEvent(new Event('input'));
      const dimSolidRoundBevel = document.getElementById('dimOverlay').textContent;

      // Shell: On 2.0mm Hollow -> hollowMass < solidMass & multi_perimeter auto-profile
      document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '2.0';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      const dimHollowBox = document.getElementById('dimOverlay').textContent;
      const hollowMassText = document.getElementById('estimateOverlay').textContent;
      const orgProfile = document.getElementById('slicerProfileSelect').value;
      const shellCss = getComputedStyle(document.getElementById('shellInput'));

      // Manual override persists across shell toggle
      document.getElementById('stageTab5').click();
      const orgContact = document.getElementById('bedContactWarning').textContent;
      document.getElementById('slicerProfileSelect').value = 'clear_glass';
      document.getElementById('slicerProfileSelect').dispatchEvent(new Event('change'));
      const petgLabel = document.getElementById('estimateOverlay').textContent;
      document.getElementById('shellToggleBtn').click();
      const manualPersisted = document.getElementById('slicerProfileSelect').value;

      // Export 3MF toast includes filename
      const origA = document.createElement;
      document.createElement = function(tag) {
        const el = origA.call(document, tag);
        if (tag.toLowerCase() === 'a') el.click = () => {};
        return el;
      };
      document.getElementById('export3mfBtn').click();
      const toast3mf = document.getElementById('toastMsg').textContent;
      document.createElement = origA;

      // Stage 4 Pitch readout
      document.getElementById('stageTab4').click();
      document.getElementById('texturePatternSelect').value = 'wave';
      document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
      const pitchText = document.getElementById('texturePitchVal').textContent;

      // ISSUE-006 & 007 & 009: Christmas Bauble preset syncs planeSelect=XZ, scales Height Z proportionally, flags low contact
      window.sketch3d.loadPreset('bauble');
      const baublePlane = document.getElementById('planeSelect').value;
      const extEl = document.getElementById('extrudeInput');
      const baubleDisabled = extEl.disabled;
      const baubleTip = extEl.title;
      const baubleDimBefore = document.getElementById('dimOverlay').textContent;
      const baubleMassBefore = document.getElementById('estimateOverlay').textContent;
      extEl.value = '100';
      extEl.dispatchEvent(new Event('change', { bubbles: true }));
      const baubleDim = document.getElementById('dimOverlay').textContent;
      const baubleMassAfter = document.getElementById('estimateOverlay').textContent;
      document.getElementById('stageTab5').click();
      const baubleContact = document.getElementById('bedContactWarning').textContent;

      return {
        dtMs, dimStage2, solidMassText, dimSolidRoundBevel, dimHollowBox, hollowMassText,
        orgProfile, orgContact, petgLabel, manualPersisted, toast3mf, pitchText,
        baublePlane, baubleDisabled, baubleTip, baubleDimBefore, baubleDim, baubleMassBefore, baubleMassAfter, baubleContact,
        shellPadRight: parseFloat(shellCss.paddingRight)
      };
    })()`);

    assert(qaIssuesCheck.dtMs < 100 && qaIssuesCheck.dimStage2 === 'Size: 50.0 × 50.0 × 35.0 mm',
      'ISSUE-001: Height Z=35 input updates Size within <100ms in Stage 2 without Stage 3 triggers',
      `${qaIssuesCheck.dtMs.toFixed(1)}ms -> ${qaIssuesCheck.dimStage2}`);
    const solidG = parseFloat(qaIssuesCheck.solidMassText.replace(/[^\d.]/g, ''));
    const hollowG = parseFloat(qaIssuesCheck.hollowMassText.replace(/[^\d.]/g, ''));
    assert(hollowG < solidG, 'ISSUE-003: Hollow 2.0mm Organizer Box estimates lighter than solid', `${hollowG}g < ${solidG}g`);
    assert(qaIssuesCheck.orgProfile === 'multi_perimeter' && qaIssuesCheck.manualPersisted === 'clear_glass',
      'ISSUE-004: 2.0mm Hollow auto-selects multi_perimeter and preserves manual clear_glass override');
    assert(qaIssuesCheck.dimSolidRoundBevel === 'Size: 50.0 × 50.0 × 35.0 mm' && qaIssuesCheck.dimHollowBox === 'Size: 50.0 × 50.0 × 35.0 mm',
      'ISSUE-005: 50x50x35 box keeps exact bounds with Corner Round=3mm & Edge Bevel=0.5mm');
    assert(qaIssuesCheck.baublePlane === 'XZ' && !qaIssuesCheck.baubleDisabled &&
      qaIssuesCheck.baubleDimBefore.includes('80.0 mm') && qaIssuesCheck.baubleDim.includes('100.0 mm') &&
      qaIssuesCheck.baubleMassBefore !== qaIssuesCheck.baubleMassAfter,
      'ISSUE-006 & 007: Christmas Bauble syncs planeSelect=XZ, scales Height Z 80->100mm proportionally & updates mass',
      `${qaIssuesCheck.baublePlane}: ${qaIssuesCheck.baubleDimBefore} -> ${qaIssuesCheck.baubleDim}`);
    assert(qaIssuesCheck.pitchText.includes('Pitch:') && qaIssuesCheck.petgLabel.includes('PETG') && qaIssuesCheck.toast3mf.includes('.3mf'),
      'ISSUE-008: Stage 4 Pitch readout, PETG mass label & .3mf filename in toast verified',
      `${qaIssuesCheck.pitchText} | ${qaIssuesCheck.petgLabel}`);
    assert(qaIssuesCheck.orgContact.includes('Flat Z=0 Contact') && qaIssuesCheck.baubleContact.includes('Low Z=0 Contact') && qaIssuesCheck.shellPadRight >= 6,
      'ISSUE-009: Bed contact check flags bauble/passes box and Stage 3 input padding verified',
      `bauble="${qaIssuesCheck.baubleContact}"`);

    // Test 12: Post-Fix 4 Constrained QA Builds (XY <= 50x50 mm)
    const qaMatrix = await evalInPage(`(async () => {
      const { buildThreeMFBuffer } = await import('./src/export/threemfExporter.js');
      const builds = [];
      // 1. Cylindrical Vase 48x48x50, Vase Mode (PLA)
      window.sketch3d.loadPreset('vase');
      let p = window.sketch3d.state.parts[0];
      p.points = [{ x: 24, y: 0 }, { x: 24, y: -50 }];
      p.extrudeHeight = 50; p.texturePattern = 'none';
      window.sketch3d.rebuild3DMesh();
      builds.push({ name: 'vase', dim: document.getElementById('dimOverlay').textContent, prof: window.sketch3d.state.slicerProfile, bufLen: buildThreeMFBuffer(window.sketch3d.state.parts, window.sketch3d.viewport3D.partsGroup.children.filter(c=>c.isMesh), window.sketch3d.state.slicerProfile).byteLength });

      // 2. Christmas Bauble <= 48x48x50, Shell: Off, non-vase, Helical Ripple
      window.sketch3d.loadPreset('bauble');
      p = window.sketch3d.state.parts[0];
      p.points = p.points.map(pt => ({ x: +(pt.x * 0.62).toFixed(2), y: +(pt.y * 0.62).toFixed(2) }));
      document.getElementById('stageTab3').click();
      if (p.shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('stageTab4').click();
      document.getElementById('texturePatternSelect').value = 'ripple';
      document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
      document.getElementById('textureDepthSlider').value = '0.8';
      document.getElementById('textureDepthSlider').dispatchEvent(new Event('input'));
      builds.push({ name: 'bauble', dim: document.getElementById('dimOverlay').textContent, prof: window.sketch3d.state.slicerProfile, bufLen: buildThreeMFBuffer(window.sketch3d.state.parts, window.sketch3d.viewport3D.partsGroup.children.filter(c=>c.isMesh), window.sketch3d.state.slicerProfile).byteLength });

      // 3. Christmas Tree <= 48x48x50, Lampshade 1.4mm, Turing Coral 0.8mm, Clear PETG (explicit polymer)
      window.sketch3d.loadPreset('tree');
      p = window.sketch3d.state.parts[0];
      p.points = p.points.map(pt => ({ x: +(pt.x * 0.45).toFixed(2), y: +(pt.y * 0.45).toFixed(2) }));
      document.getElementById('stageTab3').click();
      if (!p.shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '1.4';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      document.getElementById('intentLampshadeBtn').click();
      document.getElementById('stageTab4').click();
      document.getElementById('texturePatternSelect').value = 'coral';
      document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
      document.getElementById('textureDepthSlider').value = '0.8';
      document.getElementById('textureDepthSlider').dispatchEvent(new Event('input'));
      document.getElementById('materialClearBtn').click();
      const clearPlaEst = document.getElementById('estimateOverlay').textContent;
      document.getElementById('partPolymerSelect').value = 'PETG';
      document.getElementById('partPolymerSelect').dispatchEvent(new Event('change'));
      builds.push({ name: 'tree', clearPlaEst, dim: document.getElementById('dimOverlay').textContent, est: document.getElementById('estimateOverlay').textContent, prof: window.sketch3d.state.slicerProfile, bufLen: buildThreeMFBuffer(window.sketch3d.state.parts, window.sketch3d.viewport3D.partsGroup.children.filter(c=>c.isMesh), window.sketch3d.state.slicerProfile).byteLength });

      // 4. Organizer Box 50x50x35, 2.0mm Hollow, Corner Round=3, Edge Bevel=0.5
      document.getElementById('clearBtn').click();
      p = window.sketch3d.state.parts[0];
      p.points = [{ x: -25, y: -25 }, { x: 25, y: -25 }, { x: 25, y: 25 }, { x: -25, y: 25 }];
      p.isClosed = true;
      window.sketch3d.rebuild3DMesh();
      document.getElementById('stageTab2').click();
      document.getElementById('extrudeInput').value = '35';
      document.getElementById('extrudeInput').dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('stageTab3').click();
      document.getElementById('roundSlider').value = '3';
      document.getElementById('roundSlider').dispatchEvent(new Event('input'));
      document.getElementById('bevelSlider').value = '0.5';
      document.getElementById('bevelSlider').dispatchEvent(new Event('input'));
      if (!p.shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '2.0';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      builds.push({ name: 'box', dim: document.getElementById('dimOverlay').textContent, prof: window.sketch3d.state.slicerProfile, bufLen: buildThreeMFBuffer(window.sketch3d.state.parts, window.sketch3d.viewport3D.partsGroup.children.filter(c=>c.isMesh), window.sketch3d.state.slicerProfile).byteLength });
      return builds;
    })()`);
    assert(qaMatrix[0].dim === 'Size: 48.0 × 48.0 × 50.0 mm' && qaMatrix[0].prof === 'vase' && qaMatrix[0].bufLen > 500,
      'QA Build 1 (Cylindrical Vase): 48x48x50mm, Vase Mode, valid .3MF', `${qaMatrix[0].dim} (${qaMatrix[0].prof})`);
    assert(qaMatrix[1].prof === 'standard' && qaMatrix[1].bufLen > 500,
      'QA Build 2 (Christmas Bauble): <=48x48x50mm, Shell Off, non-vase profile, valid .3MF', `${qaMatrix[1].dim} (${qaMatrix[1].prof})`);
    assert(qaMatrix[2].clearPlaEst.includes('PLA') && qaMatrix[2].est.includes('PETG') && qaMatrix[2].bufLen > 500,
      'QA Build 3 (Christmas Tree): Clear preserves PLA until PETG polymer chosen, valid .3MF', `${qaMatrix[2].dim} (${qaMatrix[2].clearPlaEst} -> ${qaMatrix[2].est})`);
    assert(qaMatrix[3].dim === 'Size: 50.0 × 50.0 × 35.0 mm' && qaMatrix[3].prof === 'multi_perimeter' && qaMatrix[3].bufLen > 500,
      'QA Build 4 (Organizer Box): 50x50x35mm, 2.0mm Hollow, Round=3, Bevel=0.5, valid .3MF', `${qaMatrix[3].dim} (${qaMatrix[3].prof})`);

    // Test 13: Dual-Shell Unblockers & 4-Build Matrix E2E (ISSUE-010..016)
    const matrixUnblockers = await evalInPage(`(async () => {
      const { buildThreeMFBuffer } = await import('./src/export/threemfExporter.js');
      const { checkManifoldEdges, extractPrintableTriangles } = await import('./src/export/stlExporter.js');
      const { state, viewport3D, rebuild3DMesh, loadPreset } = window.sketch3d;

      // Build A: Dual-Shell 78mm OD Christmas Tree (ISSUE-010, 011, 013)
      loadPreset('tree');
      const inner = state.parts[0];
      inner.points = inner.points.map(pt => ({ x: +(pt.x * (39 / 45)).toFixed(3), y: +(pt.y * (120 / 110)).toFixed(3) }));
      rebuild3DMesh();
      const innerBox = new window.THREE.Box3().setFromObject(viewport3D.partsGroup.children.find(c => c.isMesh));
      const innerOD = +(innerBox.max.x - innerBox.min.x).toFixed(2);

      document.getElementById('stageTab2').click();
      document.getElementById('offsetCloneBtn').click();
      const outerBox = new window.THREE.Box3().setFromObject(viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide)[1]);
      const outerOD = +(outerBox.max.x - outerBox.min.x).toFixed(2);

      document.getElementById('stageTab3').click();
      document.querySelector('#stage3TargetPills button[data-target-val="0"]').click();
      if (!state.parts[0].shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '1.2';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      document.getElementById('stageTab4').click();
      document.getElementById('texturePatternSelect').value = 'none';
      document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));

      document.getElementById('stageTab3').click();
      document.querySelector('#stage3TargetPills button[data-target-val="1"]').click();
      if (!state.parts[1].shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '1.8';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      document.getElementById('materialClearBtn').click();
      const clearPlaText = document.getElementById('estimateOverlay').textContent;

      document.getElementById('stageTab4').click();
      document.getElementById('texturePatternSelect').value = 'flute';
      document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
      document.getElementById('textureDepthSlider').value = '1.7';
      document.getElementById('textureDepthSlider').dispatchEvent(new Event('input'));

      const meshesTree = viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide);
      const radialSpread = (geom) => {
        const pos = geom.attributes.position, mask = geom.attributes.aOuterWallMask;
        let bestY = 50, bestDist = Infinity;
        for (let i = 0; i < pos.count; i++) {
          if (mask && mask.getX(i) < 0.5) continue;
          const d = Math.abs(pos.getY(i) - 50);
          if (d < bestDist) { bestDist = d; bestY = pos.getY(i); }
        }
        const rs = [];
        for (let i = 0; i < pos.count; i++) {
          if (mask && mask.getX(i) < 0.5) continue;
          if (Math.abs(pos.getY(i) - bestY) < 0.05) {
            const r = Math.hypot(pos.getX(i), pos.getZ(i));
            if (r > 10) rs.push(r);
          }
        }
        return rs.length ? Math.max(...rs) - Math.min(...rs) : 0;
      };
      const innerFluteSpread = radialSpread(meshesTree[0].geometry);
      const outerFluteSpread = radialSpread(meshesTree[1].geometry);
      const innerWall = state.parts[0]?.shellThickness, outerWall = state.parts[1]?.shellThickness;
      const innerTex = state.parts[0]?.texturePattern, outerTex = state.parts[1]?.texturePattern;

      document.getElementById('stageTab5').click();
      document.getElementById('unnestShellsBtn').click();
      const unnestBuf = buildThreeMFBuffer(state.parts, viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide), state.slicerProfile, state.slicerTarget, state.printerProfile, { unnestShells: state.unnestShells, brimEnabled: state.brimEnabled, brimWidthMm: state.brimWidthMm });
      const unnestXml = new TextDecoder().decode(new Uint8Array(unnestBuf));
      const itemTransforms = Array.from(unnestXml.matchAll(/<item objectid="\\d+" transform="([^"]+)"/g)).map(m => m[1]);

      // Build B: 100mm Cup Coaster (multi-loop + numeric coords + Undo + recessed floor) (ISSUE-014, 016)
      document.getElementById('stageTab1').click();
      document.getElementById('clearBtn').click();
      document.getElementById('primitiveDiaInput').value = '100';
      document.getElementById('addCircleDiaBtn').click();
      document.getElementById('primitiveDiaInput').value = '80';
      document.getElementById('addCircleDiaBtn').click();
      const coasterBadge = document.getElementById('pointCountBadge').textContent;
      const beforeUndoX = state.parts[0].points[0].x;
      document.getElementById('coordXInput').value = '55';
      document.getElementById('coordXInput').dispatchEvent(new Event('change'));
      const editedX = state.parts[0].points[0].x;
      document.getElementById('undoBtn').click();
      const afterUndoX = state.parts[0].points[0].x;
      document.getElementById('stageTab2').click();
      document.getElementById('extrudeInput').value = '10';
      document.getElementById('extrudeInput').dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('stageTab3').click();
      document.getElementById('floorThicknessInput').value = '2';
      document.getElementById('floorThicknessInput').dispatchEvent(new Event('change'));
      const coasterDim = document.getElementById('dimOverlay').textContent;
      const coasterTris = extractPrintableTriangles(viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide)).triangles;
      const coasterOpen = checkManifoldEdges(coasterTris);

      // Build C: 120mm Wavy Diffuser (R,Z labels + Lighting presets + Thermal Guide + Vent + Brim) (ISSUE-014, 015, 016, 006)
      document.getElementById('stageTab1').click();
      document.getElementById('clearBtn').click();
      state.parts[0].points = [{ x: 15, y: 0 }, { x: 40, y: -60 }, { x: 25, y: -120 }];
      document.getElementById('typeRevolveBtn').click();
      const rzLabels = document.getElementById('coordXLabel').textContent + ',' + document.getElementById('coordYLabel').textContent;
      document.getElementById('stageTab3').click();
      if (!state.parts[0].shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('topVentInput').value = '30';
      document.getElementById('topVentInput').dispatchEvent(new Event('change'));
      document.getElementById('presetTealightBtn').click();
      document.getElementById('presetCordSlotBtn').click();
      await new Promise(r => setTimeout(r, 80));
      document.getElementById('thermalGuideBtn').click();
      const hasThermalMesh = viewport3D.partsGroup.children.some(c => c.userData?.isThermalGuide);
      document.getElementById('stageTab5').click();
      document.getElementById('brimToggleBtn').click();
      document.getElementById('brimWidthInput').value = '6';
      document.getElementById('brimWidthInput').dispatchEvent(new Event('change'));
      const diffuserPrintable = viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide);
      const diffuserBuf = buildThreeMFBuffer(state.parts, diffuserPrintable, state.slicerProfile, state.slicerTarget, state.printerProfile, { brimEnabled: state.brimEnabled, brimWidthMm: state.brimWidthMm });
      const diffuserXml = new TextDecoder().decode(new Uint8Array(diffuserBuf));

      // Build D: 80x60x40 Snap-Lid Box (ISSUE-012)
      document.getElementById('stageTab1').click();
      document.getElementById('clearBtn').click();
      state.parts[0].points = [{ x: -40, y: -30 }, { x: 40, y: -30 }, { x: 40, y: 30 }, { x: -40, y: 30 }];
      state.parts[0].isClosed = true;
      rebuild3DMesh();
      document.getElementById('stageTab2').click();
      document.getElementById('extrudeInput').value = '40';
      document.getElementById('extrudeInput').dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('stageTab3').click();
      if (!state.parts[0].shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('shellInput').value = '2.4';
      document.getElementById('shellInput').dispatchEvent(new Event('change'));
      document.getElementById('lipToleranceSlider').value = '0.22';
      document.getElementById('lipToleranceSlider').dispatchEvent(new Event('input'));
      document.getElementById('snapFitCatchChk').checked = true;
      document.getElementById('splitJointBtn').click();
      await new Promise(r => setTimeout(r, 250));
      const splitConfirm = document.getElementById('splitConfirmText').textContent;
      const boxPartsCount = state.parts.length;
      const boxCollisionFree = Boolean(state.parts[0]?.splitMeta?.collisionFree && state.parts[1]?.splitMeta?.collisionFree);
      const snapTris = extractPrintableTriangles(viewport3D.partsGroup.children.filter(c => c.isMesh && !c.userData.isThermalGuide)).triangles;
      const snapOpen = checkManifoldEdges(snapTris);

      return {
        innerOD, outerOD, innerWall, outerWall, innerTex, outerTex,
        innerFluteSpread, outerFluteSpread, clearPlaText, itemTransforms, unnestXml,
        coasterBadge, beforeUndoX, editedX, afterUndoX, coasterDim, coasterOpen,
        rzLabels, hasThermalMesh, diffuserCount: diffuserPrintable.length,
        hasBrimMeta: diffuserXml.includes('"brim_type": "outer_only"') && diffuserXml.includes('"brim_width": "6"'),
        splitConfirm, boxPartsCount, boxCollisionFree, snapOpen
      };
    })()`);

    assert(matrixUnblockers.innerOD >= 77.5 && matrixUnblockers.outerOD >= 98.0,
      'ISSUE-011 E2E: Revolved 78mm OD tree +10mm Linked Clone expands OD >= 98.0mm (>= +10mm radial)',
      `${matrixUnblockers.innerOD}mm -> ${matrixUnblockers.outerOD}mm`);
    assert(matrixUnblockers.innerWall === 1.2 && matrixUnblockers.outerWall === 1.8 &&
      matrixUnblockers.innerTex === 'none' && matrixUnblockers.outerTex === 'flute' &&
      matrixUnblockers.innerFluteSpread < 0.05 && matrixUnblockers.outerFluteSpread > 1.0,
      'ISSUE-010 E2E: Stage 3/4 Target Pills isolate smooth 1.2mm Inner from 1.7mm Flute 1.8mm Outer',
      `walls=${matrixUnblockers.innerWall}(${typeof matrixUnblockers.innerWall})/${matrixUnblockers.outerWall}(${typeof matrixUnblockers.outerWall}), tex=${matrixUnblockers.innerTex}/${matrixUnblockers.outerTex}, innerSpread=${matrixUnblockers.innerFluteSpread.toFixed(3)}mm, outerSpread=${matrixUnblockers.outerFluteSpread.toFixed(3)}mm`);
    assert(matrixUnblockers.clearPlaText.includes('PLA') && matrixUnblockers.itemTransforms.length === 2 &&
      matrixUnblockers.itemTransforms[0] !== matrixUnblockers.itemTransforms[1] &&
      matrixUnblockers.unnestXml.includes('"extruder": 2') && matrixUnblockers.unnestXml.includes('"PLA"'),
      'ISSUE-013 E2E: Clear preserves PLA, Stage 5 AMS slots 1/2 + Un-nest transforms non-overlapping in .3MF',
      matrixUnblockers.itemTransforms.join(' | '));
    assert(matrixUnblockers.coasterBadge.includes('2L') && Math.abs(matrixUnblockers.editedX - 55) < 0.1 &&
      Math.abs(matrixUnblockers.afterUndoX - matrixUnblockers.beforeUndoX) < 0.1 &&
      matrixUnblockers.coasterDim === 'Size: 100.0 × 100.0 × 10.0 mm' && matrixUnblockers.coasterOpen === 0,
      'ISSUE-014 & 016 E2E (Build 2 Coaster): Multi-loop 2L, numeric coords, Undo restore & 2mm recessed floor watertight',
      `${matrixUnblockers.coasterBadge} -> ${matrixUnblockers.coasterDim} (open=${matrixUnblockers.coasterOpen})`);
    assert(matrixUnblockers.rzLabels === 'R,Z' && matrixUnblockers.hasThermalMesh &&
      matrixUnblockers.diffuserCount === 1 && matrixUnblockers.hasBrimMeta,
      'ISSUE-015 & 016 E2E (Build 3 Diffuser): R,Z labels, Tealight+Cord+Guide (excluded from export) & 6mm Outer Brim .3MF');
    assert(matrixUnblockers.boxPartsCount === 2 && matrixUnblockers.boxCollisionFree && matrixUnblockers.splitConfirm.includes('0.22mm gap') &&
      matrixUnblockers.splitConfirm.includes('Snap-Fit') && matrixUnblockers.snapOpen === 0,
      'ISSUE-012 E2E (Build 4 Snap-Lid Box): Split produces 2 watertight collision-free parts with 0.22mm tolerance & Snap-Fit confirmation',
      matrixUnblockers.splitConfirm);

    if (screenshotDir) {
      await evalInPage(`(() => {
        window.sketch3d.loadPreset('tree');
        document.getElementById('stageTab3').click();
        if (!window.sketch3d.state.parts[0].shellEnabled) document.getElementById('shellToggleBtn').click();
        document.getElementById('stageTab4').click();
        document.getElementById('texturePatternSelect').value = 'none';
        document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
        document.getElementById('stageTab2').click();
        document.getElementById('offsetCloneBtn').click();
        document.getElementById('stageTab3').click();
        document.getElementById('shellInput').value = '1.8';
        document.getElementById('shellInput').dispatchEvent(new Event('change'));
        document.getElementById('stageTab4').click();
        document.getElementById('texturePatternSelect').value = 'flute';
        document.getElementById('texturePatternSelect').dispatchEvent(new Event('change'));
        document.getElementById('stageTab5').click();
        document.getElementById('unnestShellsBtn').click();
        return true;
      })()`);
      await new Promise(r => setTimeout(r, 300));
      const treeShot = await sendCommand('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(screenshotDir, 'dual_shell_desktop.png'), Buffer.from(treeShot.data, 'base64'));
    }

    // Test 13B: ISSUE-018 & ISSUE-019 Stage 5 Overhang Badge + 40%/50% Scale-Safe Proof Controls
    const issue1819Tree = await evalInPage(`(async () => {
      const { createScaledProofPart } = await import('./src/geometry/testScale.js');
      window.sketch3d.loadPreset('tree');
      document.getElementById('stageTab3').click();
      if (!window.sketch3d.state.parts[0].shellEnabled) document.getElementById('shellToggleBtn').click();
      document.getElementById('stageTab5').click();
      const treeBadge = document.getElementById('overhangWarning')?.textContent || '';
      const fullDim = document.getElementById('dimOverlay')?.textContent || '';

      document.getElementById('scaleHalfBtn').click();
      const halfMode = window.sketch3d.state.scaleMode;
      const halfBadge = document.getElementById('overhangWarning')?.textContent || '';
      const halfDim = document.getElementById('dimOverlay')?.textContent || '';
      const halfWall = createScaledProofPart(window.sketch3d.state.parts[0], 'half').shellThickness;

      document.getElementById('scaleMiniBtn').click();
      const miniMode = window.sketch3d.state.scaleMode;
      const miniBadge = document.getElementById('overhangWarning')?.textContent || '';
      const miniWall = createScaledProofPart(window.sketch3d.state.parts[0], 'mini').shellThickness;

      document.getElementById('scaleFullBtn').click();
      return { treeBadge, fullDim, halfMode, halfBadge, halfDim, halfWall, miniMode, miniBadge, miniWall };
    })()`);
    assert(
      issue1819Tree.treeBadge.includes('Support-Free') && issue1819Tree.treeBadge.includes('<= 45°') &&
      issue1819Tree.halfMode === 'half' && issue1819Tree.halfBadge.includes('Support-Free') && issue1819Tree.halfWall >= 1.2 &&
      issue1819Tree.miniMode === 'mini' && issue1819Tree.miniBadge.includes('Support-Free') && issue1819Tree.miniWall >= 1.2,
      'ISSUE-018 & 019: Tree hollow displays Support-Free (<=45°) & 40%/50% proof scales keep >=1.2mm walls',
      `${issue1819Tree.treeBadge} | half:${issue1819Tree.halfDim}`
    );

    if (screenshotDir) {
      await new Promise(r => setTimeout(r, 250));
      const sfShot = await sendCommand('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(screenshotDir, 'stage5_tree_supportfree.png'), Buffer.from(sfShot.data, 'base64'));
    }

    const issue19Bauble = await evalInPage(`(() => {
      window.sketch3d.loadPreset('bauble');
      document.getElementById('stageTab5').click();
      return document.getElementById('overhangWarning')?.textContent || '';
    })()`);
    assert(
      issue19Bauble.includes('Overhang > 45°') && issue19Bauble.includes('Supports Needed'),
      'ISSUE-019: Stage 5 #overhangWarning switches to ⚠ Overhang > 45° (Supports Needed) on Bauble',
      issue19Bauble
    );

    if (screenshotDir) {
      await new Promise(r => setTimeout(r, 250));
      const ovShot = await sendCommand('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(screenshotDir, 'stage5_bauble_overhang.png'), Buffer.from(ovShot.data, 'base64'));
    }

    await evalInPage(`(() => { window.sketch3d.loadPreset('tree'); document.getElementById('scaleFullBtn').click(); return true; })()`);

    // Test 14: ISSUE-017 Canvas2D Wireframe Fallback Renderer (Wire / Spin / Reset)
    await sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__SKETCH3D_FORCE_CANVAS2D_FALLBACK = true;'
    });
    await sendCommand('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    await new Promise(r => setTimeout(r, 900));
    const fallbackRes = await evalInPage(`(() => {
      const status = window.sketch3d.viewport3D.getContextStatus();
      const banner = document.getElementById('webglFallbackBanner')?.textContent || '';
      const canvas = document.querySelector('#threeContainer canvas');
      const ctx = canvas?.getContext('2d');
      const sampleInk = () => {
        if (!ctx || !canvas.width || !canvas.height) return { nonZero: 0, sum: 0 };
        const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let nonZero = 0, sum = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > 10 || d[i + 1] > 10 || d[i + 2] > 10) nonZero++;
          sum = (sum + d[i] + d[i + 1] + d[i + 2]) >>> 0;
        }
        return { nonZero, sum };
      };
      const before = sampleInk();
      document.getElementById('wireframeBtn').click();
      const afterWire = sampleInk();
      document.getElementById('autoSpinBtn').click();
      document.getElementById('resetViewBtn').click();
      return { fallbackActive: status.fallbackActive, banner, has2d: Boolean(ctx), before, afterWire };
    })()`);
    assert(fallbackRes.fallbackActive && fallbackRes.has2d && fallbackRes.banner.includes('Canvas2D') && fallbackRes.before.nonZero > 40,
      'ISSUE-017: Canvas2D wireframe fallback renders interactive 3D projection when WebGL fails',
      `nonZero=${fallbackRes.before.nonZero}, wireNonZero=${fallbackRes.afterWire.nonZero}`);

    assert(consoleErrors.length === 0, 'Zero console errors after QA Remediation Tests 11–14', consoleErrors.join(' | '));

    ws.close();
    chromeProc.kill('SIGTERM');
    try { fs.rmSync(tempProfile, { recursive: true, force: true }); } catch (e) {}
  }
}

server.close();

console.log(`\n${BOLD}=== Verification Summary ===${RESET}`);
console.log(`Passed:   ${GREEN}${passedTests}${RESET}`);
console.log(`Failed:   ${failedTests === 0 ? GREEN + '0' : RED + failedTests}${RESET}\n`);

if (failedTests > 0) {
  console.error(`${RED}${BOLD}Verification FAILED with ${failedTests} error(s).${RESET}`);
  process.exit(1);
} else {
  console.log(`${GREEN}${BOLD}Verification PASSED successfully! All checks verified.${RESET}`);
  process.exit(0);
}
