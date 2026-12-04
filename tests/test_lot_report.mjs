#!/usr/bin/env node
/**
 * SKETCH3D — Pure-JS LOT_REPORT Traceability & MCP Sidecar Tests
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  computeLotIdentity,
  getLotReportFilenames,
  buildLotReport,
  renderLotReportMarkdown
} from '../src/export/lotReport.js';
import { buildThreeMFBuffer, exportThreeMFFile } from '../src/export/threemfExporter.js';
import { buildPartGeometry } from '../src/geometry/meshBuilder.js';
import { PRESETS } from '../src/config/presets.js';
import { executeMcpTool, createMcpSession } from '../mcp/toolHandlers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
let failed = 0;

function assert(cond, label, detail = '') {
  if (cond) { passed++; console.log(`  ✔ [PASS] ${label}${detail ? ` — ${detail}` : ''}`); }
  else { failed++; console.error(`  ✘ [FAIL] ${label}${detail ? ` — ${detail}` : ''}`); }
}

console.log('\n=== SKETCH3D JS LOT_REPORT Traceability Suite ===');

// 1. Deterministic UUIDv5 & filename contract
const idA = computeLotIdentity({ source: 'makerworld', modelId: '12345', profileId: '67890' });
const idB = computeLotIdentity({ source: 'makerworld', modelId: '12345', profileId: '67890' });
const names = getLotReportFilenames('MakerWorld Test Vase!', idA.lot_uuid);
assert(
  idA.lot_uuid === idB.lot_uuid &&
  idA.lot_uuid === '16814461-d783-57d6-89af-8d5122080439' &&
  names.jsonFilename === 'LOT_REPORT_makerworld_test_vase_16814461.json' &&
  names.mdFilename === 'LOT_REPORT_makerworld_test_vase_16814461.md',
  'Pure-JS RFC 4122 UUIDv5 & LOT_REPORT_<slug>_<short_uuid> filenames are deterministic',
  `${idA.lot_uuid} -> ${names.jsonFilename}`
);

// 2. buildLotReport schema + embedded .3MF metadata + browser export order
const rectPart = {
  id: 'p_box', name: 'Trace Box', type: 'extrude', sketchPlane: 'XY',
  points: [{ x: -20, y: -20 }, { x: 20, y: -20 }, { x: 20, y: 20 }, { x: -20, y: 20 }],
  isClosed: true, extrudeHeight: 30, shellEnabled: true, shellMode: 'hollow', shellThickness: 1.6, polymer: 'PLA'
};
const geo = buildPartGeometry(rectPart);
const meshObj = { isMesh: true, geometry: geo, userData: { partIndex: 0 } };
const rep = buildLotReport({
  parts: [rectPart],
  meshes: [meshObj],
  slicerProfile: 'standard',
  modelId: 'trace_box'
});
const md = renderLotReportMarkdown(rep);
assert(
  rep.lot_uuid && rep.source_uri === 'sketch3d:trace_box:standard' &&
  rep.geometry_dfam?.min_wall_mm === 1.6 &&
  rep.physical_outcome?.tier_1_lux_transmittance === null &&
  rep.physical_outcome?.vision_judge_score_0_10 === null &&
  md.includes('# LOT REPORT') && md.includes('Physical Outcome Template'),
  'buildLotReport & renderLotReportMarkdown emit complete canonical schema & physical_outcome template'
);

const bufText = new TextDecoder().decode(new Uint8Array(
  buildThreeMFBuffer([rectPart], [meshObj], 'standard', 'bambu_studio', 'bambu_a1', { modelId: 'trace_box' })
));
assert(
  bufText.includes('Metadata/sketch3d_lot_report.config') && bufText.includes(rep.lot_uuid),
  'buildThreeMFBuffer embeds Metadata/sketch3d_lot_report.config with matching deterministic UUIDv5'
);

// Mock DOM downloads to verify LOT_REPORT sidecars download BEFORE the .3mf file
const downloads = [];
const prevDoc = globalThis.document;
const prevUrl = globalThis.URL;
try {
  globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
  globalThis.document = {
    body: { appendChild: () => {}, removeChild: () => {} },
    createElement: () => ({ href: '', download: '', click() { downloads.push(this.download); } })
  };
  const expRes = exportThreeMFFile([rectPart], { children: [meshObj] }, 'standard', 'full', () => {});
  const treePart = { ...PRESETS.tree, extrudeHeight: 100, texturePattern: 'coral', textureDepth: 1.0, textureFreq: 18 };
  const treeMesh = { isMesh: true, geometry: buildPartGeometry(treePart), userData: { partIndex: 0 } };
  const treeExp = exportThreeMFFile([treePart], { children: [treeMesh] }, 'clear_pla_vase', 'full', () => {});
  assert(
    downloads.length === 6 &&
    downloads[0].startsWith('LOT_REPORT_') && downloads[0].endsWith('.json') &&
    downloads[1].startsWith('LOT_REPORT_') && downloads[1].endsWith('.md') &&
    downloads[2].endsWith('.3mf') &&
    expRes?.lotReport?.lot_uuid?.length === 36 &&
    treeExp?.lotReport?.thermal_cooling_profile?.m104_curve?.has_layer_change_gcode === true &&
    treeExp?.lotReport?.thermal_cooling_profile?.m104_curve?.ramp_active === true,
    'exportThreeMFFile emits LOT_REPORT sidecars before .3mf & captures resolved auto-taper M104 ramp',
    downloads.slice(0, 3).join(' -> ')
  );
} finally {
  globalThis.document = prevDoc;
  globalThis.URL = prevUrl;
}

// 3. MCP export_print_bundle sidecar emission
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch3d-lot-mcp-'));
try {
  const session = createMcpSession({ outputDir: outDir });
  await executeMcpTool('sketch_2d', { action: 'rect', widthMm: 40, heightMm: 40 }, session);
  await executeMcpTool('generate_form', { mode: 'extrude', heightZ: 25 }, session);
  const bundle = await executeMcpTool('export_print_bundle', {
    outputDir: outDir, baseName: 'lot_test_box', formats: ['3mf'],
    slicerTarget: 'orcaslicer', printerProfile: 'bambu_a1'
  }, session);
  assert(
    bundle.ok === true &&
    bundle.exportedFiles.length === 1 &&
    bundle.lotReport?.lot_uuid &&
    fs.existsSync(bundle.lotReport.jsonPath) &&
    fs.existsSync(bundle.lotReport.mdPath),
    'MCP export_print_bundle writes LOT_REPORT sidecars on disk while keeping exportedFiles unchanged',
    path.basename(bundle.lotReport?.jsonPath || '')
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

console.log(`\n=== JS LOT_REPORT Summary: ${passed} Passed, ${failed} Failed ===\n`);
process.exit(failed > 0 ? 1 : 0);
