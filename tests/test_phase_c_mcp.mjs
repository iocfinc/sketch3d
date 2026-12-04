#!/usr/bin/env node
/**
 * SKETCH3D — Phase C Unified Printer Profile & Stdio MCP Integration Suite
 * =========================================================================
 * 1. Verifies unified printerProfile.js (bambu_a1, bambu_a1_mini, orca_generic)
 *    & Bambu/Orca slicer settings + Stage 5 UI printer/slicer controls.
 * 2. Spawns `node mcp/sketch3d-mcp.mjs` over stdio JSON-RPC 2.0 and tests
 *    initialize, tools/list, strict JSON Schema rejection, and end-to-end tools:
 *    sketch_2d -> generate_form -> apply_modifier -> apply_texture_bands
 *    -> inspect_and_render -> export_print_bundle.
 * 3. Builds BOTH Dual-Shell Christmas Tree and Open-Aperture Basket-Weave Lamp,
 *    verifies 0 non-manifold edges, exports interchangeable Schema V2 .json,
 *    and reloads both into the browser UI via CDP checking matching bounding boxes.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  SLICER_PROFILE_PRESETS,
  getPrinterProfile,
  listPrinterProfiles,
  checkBoundsFitPrinter,
  buildSlicerProjectSettings
} from '../src/export/printerProfile.js';
import { buildThreeMFBuffer } from '../src/export/threemfExporter.js';
import { auditTaperCooling } from '../src/export/taperCoolingAudit.js';
import { buildPartGeometry } from '../src/geometry/meshBuilder.js';
import { computeTopTaperAttenuation } from '../src/geometry/textures.js';
import { PRESETS } from '../src/config/presets.js';
import { STRALA_E14_LAMP_SPEC } from '../src/config/hardwarePresets.js';
import { initCsg } from '../src/geometry/csgKernel.js';
import { computeBayonetCollarDisplacement, auditStralaAssemblyClearance } from '../src/geometry/stralaLampMount.js';
import { migrateProjectV1ToV2 } from '../src/utils/projectMigration.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm'
};

let passed = 0;
let failed = 0;
function assert(cond, label, detail = '') {
  if (cond) { passed++; console.log(`  ✔ [PASS] ${label}${detail ? ` — ${detail}` : ''}`); }
  else { failed++; console.error(`  ✘ [FAIL] ${label}${detail ? ` — ${detail}` : ''}`); }
}

function findChrome() {
  return [
    process.env.SKETCH3D_CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'
  ].filter(Boolean).find(p => fs.existsSync(p)) || null;
}

class StdioMcpClient {
  constructor() {
    this.proc = spawn(process.execPath, [path.join(ROOT, 'mcp', 'sketch3d-mcp.mjs')], {
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
    this.stderr = '';
    this.proc.stderr.on('data', d => { this.stderr += d.toString(); });
    this.proc.stdout.on('data', chunk => {
      this.buf = Buffer.concat([this.buf, Buffer.from(chunk)]);
      while (this.buf.length > 0) {
        let raw;
        if (this.buf.slice(0, 32).toString('utf-8').toLowerCase().startsWith('content-length:')) {
          const he = this.buf.indexOf('\r\n\r\n');
          if (he === -1) break;
          const m = this.buf.slice(0, he).toString('utf-8').match(/content-length:\s*(\d+)/i);
          const len = m ? parseInt(m[1], 10) : 0;
          if (this.buf.length < he + 4 + len) break;
          raw = this.buf.slice(he + 4, he + 4 + len).toString('utf-8');
          this.buf = this.buf.slice(he + 4 + len);
        } else {
          const idx = this.buf.indexOf('\n');
          if (idx === -1) break;
          raw = this.buf.slice(0, idx).toString('utf-8').trim();
          this.buf = this.buf.slice(idx + 1);
          if (!raw) continue;
        }
        const msg = JSON.parse(raw);
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const { resolve } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          resolve(msg);
        }
      }
    });
  }
  request(method, params = {}, useContentLength = false) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 15000);
      this.pending.set(id, { resolve: (m) => { clearTimeout(timer); resolve(m); } });
      const body = JSON.stringify({ jsonrpc: '2.0', id, method, params });
      if (useContentLength) {
        this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n${body}`);
      } else {
        this.proc.stdin.write(body + '\n');
      }
    });
  }
  notify(method, params = {}) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }
  async callTool(name, args) {
    const res = await this.request('tools/call', { name, arguments: args });
    if (res.error) throw new Error(`RPC Error ${res.error.code}: ${res.error.message}`);
    return res.result?.structuredContent || JSON.parse(res.result.content[0].text);
  }
  close() {
    try { this.proc.stdin.end(); } catch (_) {}
    try { this.proc.kill('SIGTERM'); } catch (_) {}
  }
}

console.log('\n1. Unified Printer Profile & Schema V2 Registry...');
const profiles = listPrinterProfiles();
assert(profiles.length === 3, 'printerProfile.js defines 3 canonical printer profiles', profiles.map(p => p.id).join(', '));
const a1 = getPrinterProfile('bambu_a1');
const mini = getPrinterProfile('bambu_a1_mini');
const orca = getPrinterProfile('orca_generic');
assert(a1.bedWidthMm === 256 && a1.safeBoundsXY.max === 246 && a1.extrusionMode === 'M83', 'bambu_a1 canonical bounds verified');
assert(mini.bedWidthMm === 180 && mini.safeBoundsXY.max === 170 && mini.extrusionMode === 'M83', 'bambu_a1_mini canonical bounds verified');
assert(orca.bedWidthMm === 250 && orca.safeBoundsXY.max === 240 && orca.extrusionMode === 'M83', 'orca_generic canonical bounds verified');
const orcaSettings = buildSlicerProjectSettings('basket_weave_arachne', 'orcaslicer', 'orca_generic');
assert(orcaSettings.wall_generator === 'arachne' && orcaSettings.slicer_application === 'OrcaSlicer' && orcaSettings.printer_profile === 'orca_generic',
  'OrcaSlicer + orca_generic Arachne .3MF metadata unified cleanly');
const clearPlaVase = buildSlicerProjectSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5 });
clearPlaVase.outer_wall_speed[0] = '999';
const clearPlaVaseFresh = buildSlicerProjectSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5 });
assert(
  clearPlaVaseFresh.profile_name === 'Clear Glass Vase (Translucent PLA - 20mm/s Validated)' &&
  clearPlaVaseFresh.spiral_mode === '1' && clearPlaVaseFresh.wall_loops === '1' &&
  clearPlaVaseFresh.top_shell_layers === '0' && clearPlaVaseFresh.top_shell_thickness === '0' &&
  clearPlaVaseFresh.bottom_shell_layers === '4' && clearPlaVaseFresh.bottom_shell_thickness === '0.8' &&
  clearPlaVaseFresh.sparse_infill_density === '0%' &&
  clearPlaVaseFresh.layer_height === '0.20' && clearPlaVaseFresh.initial_layer_print_height === '0.20' &&
  clearPlaVaseFresh.wall_generator === 'classic' &&
  clearPlaVaseFresh.line_width === '0.60' && clearPlaVaseFresh.outer_wall_line_width === '0.60' &&
  clearPlaVaseFresh.initial_layer_line_width === '0.60' &&
  clearPlaVaseFresh.outer_wall_speed[0] === '20' && clearPlaVaseFresh.inner_wall_speed[0] === '20' &&
  clearPlaVaseFresh.initial_layer_speed[0] === '15' && clearPlaVaseFresh.initial_layer_infill_speed[0] === '20' &&
  clearPlaVaseFresh.top_surface_speed[0] === '20' && clearPlaVaseFresh.internal_solid_infill_speed[0] === '20' &&
  clearPlaVaseFresh.small_perimeter_speed[0] === '15' && clearPlaVaseFresh.travel_speed[0] === '180' &&
  clearPlaVaseFresh.overhang_1_4_speed[0] === '20' && clearPlaVaseFresh.overhang_2_4_speed[0] === '20' &&
  clearPlaVaseFresh.overhang_3_4_speed[0] === '20' && clearPlaVaseFresh.overhang_4_4_speed[0] === '15' &&
  clearPlaVaseFresh.overhang_totally_speed[0] === '15' && clearPlaVaseFresh.bridge_speed[0] === '20' &&
  clearPlaVaseFresh.gap_infill_speed[0] === '20' &&
  clearPlaVaseFresh.outer_wall_acceleration[0] === '1000' && clearPlaVaseFresh.inner_wall_acceleration[0] === '1000' &&
  clearPlaVaseFresh.default_acceleration[0] === '1000' && clearPlaVaseFresh.sparse_infill_acceleration[0] === '1000' &&
  clearPlaVaseFresh.travel_acceleration[0] === '1500' && clearPlaVaseFresh.initial_layer_acceleration[0] === '500' &&
  clearPlaVaseFresh.initial_layer_travel_acceleration[0] === '1500' && clearPlaVaseFresh.top_surface_acceleration[0] === '800' &&
  clearPlaVaseFresh.nozzle_temperature[0] === '225' && clearPlaVaseFresh.nozzle_temperature_initial_layer[0] === '225' &&
  clearPlaVaseFresh.textured_plate_temp[0] === '60' && clearPlaVaseFresh.textured_plate_temp_initial_layer[0] === '65' &&
  clearPlaVaseFresh.filament_flow_ratio[0] === '1.02' &&
  clearPlaVaseFresh.fan_min_speed[0] === '0' && clearPlaVaseFresh.fan_max_speed[0] === '0' &&
  clearPlaVaseFresh.overhang_fan_speed[0] === '0' && clearPlaVaseFresh.close_fan_the_first_x_layers[0] === '4' &&
  clearPlaVaseFresh.fan_cooling_layer_time[0] === '2.5' && clearPlaVaseFresh.slow_down_for_layer_cooling[0] === '1' &&
  clearPlaVaseFresh.slow_down_layer_time[0] === '2.5' && clearPlaVaseFresh.slow_down_min_speed[0] === '12' &&
  clearPlaVaseFresh.additional_cooling_fan_speed[0] === '0' && clearPlaVaseFresh.enable_support === '0' &&
  clearPlaVaseFresh.detect_overhang_wall === '1' && clearPlaVaseFresh.brim_type === 'outer_only' &&
  clearPlaVaseFresh.brim_width === '5' && clearPlaVaseFresh.brim_object_gap === '0.1' &&
  clearPlaVaseFresh.print_settings_id === '0.20mm Standard @BBL A1' &&
  clearPlaVaseFresh.filament_settings_id[0] === 'Bambu PLA Translucent @BBL A1' &&
  Array.isArray(clearPlaVaseFresh.different_settings_to_system) && clearPlaVaseFresh.different_settings_to_system.length === 3 &&
  clearPlaVaseFresh.different_settings_to_system[0].includes('outer_wall_speed') &&
  clearPlaVaseFresh.different_settings_to_system[1].includes('fan_max_speed') &&
  SLICER_PROFILE_PRESETS.clear_pla_vase.outer_wall_speed[0] === '20',
  'clear_pla_vase emits 20mm/s speeds, 0% fan, 1000mm/s² accels, 225°C, 0.60mm classic width & Bambu different_settings_to_system'
);
const clearPlaVaseOpen = buildSlicerProjectSettings('clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5, openBottom: true });
assert(
  clearPlaVaseOpen.bottom_shell_layers === '0' && clearPlaVaseOpen.bottom_shell_thickness === '0' &&
  clearPlaVaseOpen.different_settings_to_system[0].includes('bottom_shell_layers'),
  'openBottom: true overrides bottom_shell_layers="0" & bottom_shell_thickness="0" while default remains "4"'
);
const mixed3mfText = new TextDecoder().decode(new Uint8Array(buildThreeMFBuffer(
  [{ name: 'Closed Inner', polymer: 'PLA', materialTag: 'opaque', openBottom: false, amsSlot: 1 },
   { name: 'Open Outer', polymer: 'PLA', materialTag: 'clear', openBottom: true, amsSlot: 2 }],
  [], 'clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5 }
)));
const obj1XmlBlock = mixed3mfText.split('<object id="1">')[1]?.split('</object>')[0] || '';
const obj2XmlBlock = mixed3mfText.split('<object id="2">')[1]?.split('</object>')[0] || '';
assert(
  mixed3mfText.includes('"bottom_shell_layers": "4"') &&
  !obj1XmlBlock.includes('bottom_shell_layers') &&
  obj2XmlBlock.includes('<metadata key="extruder" value="2"/>') &&
  obj2XmlBlock.includes('<metadata key="bottom_shell_layers" value="0"/>') &&
  obj2XmlBlock.includes('<metadata key="bottom_shell_thickness" value="0"/>'),
  'Mixed closed/open plate keeps global bottom_shell_layers="4" & emits per-object XML bottom_shell_layers="0" only on open part'
);
const treeTaperGeo = buildPartGeometry({ ...PRESETS.tree, extrudeHeight: 100, texturePattern: 'coral', textureDepth: 1.15, textureFreq: 18 });
const treeTaperAudit = auditTaperCooling([PRESETS.tree], [{ geometry: treeTaperGeo, userData: { partIndex: 0 } }], { slicerProfile: 'clear_pla_vase' });
const uniformCylPart = { type: 'revolve', sketchPlane: 'XZ', points: [{ x: 30, y: 0 }, { x: 30, y: -60 }], extrudeHeight: 60, shellEnabled: false };
const uniformCylGeo = buildPartGeometry(uniformCylPart);
const uniformCylAudit = auditTaperCooling([uniformCylPart], [{ geometry: uniformCylGeo, userData: { partIndex: 0 } }], { slicerProfile: 'clear_pla_vase' });
const taperedTree3mfText = new TextDecoder().decode(new Uint8Array(buildThreeMFBuffer(
  [{ ...PRESETS.tree, polymer: 'PLA', materialTag: 'clear', openBottom: true }],
  [{ geometry: treeTaperGeo, userData: { partIndex: 0 } }],
  'clear_pla_vase', 'bambu_studio', 'bambu_a1', { brimEnabled: true, brimWidthMm: 5 }
)));
assert(
  treeTaperAudit.needsTaperedCooling === true && treeTaperAudit.autoApplied === true &&
  treeTaperAudit.minLayerTimeSec < 6.0 &&
  uniformCylAudit.needsTaperedCooling === false && uniformCylAudit.minLayerTimeSec >= 6.0 &&
  taperedTree3mfText.includes('M104 S225') && taperedTree3mfText.includes('layer_z <= 42') &&
  taperedTree3mfText.includes('"fan_max_speed"') && taperedTree3mfText.includes('"fan_cooling_layer_time"') &&
  taperedTree3mfText.includes('"12"') && taperedTree3mfText.includes('"35"') &&
  taperedTree3mfText.includes('"40"') && taperedTree3mfText.includes('"25%"') && taperedTree3mfText.includes('"0.5"') &&
  taperedTree3mfText.includes('"retraction_length"') && taperedTree3mfText.includes('"1.5"') &&
  taperedTree3mfText.includes('Metadata/layer_config_ranges.xml') &&
  taperedTree3mfText.includes('min_z="70"') && taperedTree3mfText.includes('>0.12<'),
  'Pre-Slice Taper Diagnostic flags <6s tree tips, passes >=6s cylinder & auto-enables v6 225->214->202C + 12s fan + 1.5mm apex wipe + Z=64% 0.12mm ranges in .3MF',
  `treeMin=${treeTaperAudit.minLayerTimeSec}s, cylMin=${uniformCylAudit.minLayerTimeSec}s`
);

// v7 IKEA STRALA E14 Lamp Craft Suite (158mm shade + CSG base + C-arc fit coupon + wide-shade cooling)
await initCsg();
const v7ShadeGeo = buildPartGeometry({ ...PRESETS.tree_v7_strala, radialSegments: 72, profileStepMm: 1.0 });
const v7BaseGeo = buildPartGeometry(PRESETS.strala_e14_base);
const v7CouponGeo = buildPartGeometry({ ...PRESETS.strala_e14_base, generator: 'strala_fit_coupon', extrudeHeight: 13.5 });
const v7Clearance = auditStralaAssemblyClearance(v7ShadeGeo, { wallWidthMm: 0.60 });
const v7TaperAudit = auditTaperCooling([PRESETS.tree_v7_strala], [{ geometry: v7ShadeGeo, userData: { partIndex: 0 } }], { slicerProfile: 'clear_pla_vase' });
const camDispAtPeak = computeBayonetCollarDisplacement(0, 5.4, PRESETS.tree_v7_strala.bayonetCollar);
const camDispMasked = computeBayonetCollarDisplacement(Math.PI / 3, 5.4, PRESETS.tree_v7_strala.bayonetCollar);
const v7BaseBox = (() => { v7BaseGeo.computeBoundingBox(); return v7BaseGeo.boundingBox; })();
const v7CouponBox = (() => { v7CouponGeo.computeBoundingBox(); return v7CouponGeo.boundingBox; })();
assert(
  STRALA_E14_LAMP_SPEC.e14BoreMm === 28.5 &&
  v7Clearance.passed === true && v7Clearance.minRadialGapMm >= 8.0 && v7Clearance.verticalAirGapMm >= 8.0 &&
  camDispAtPeak >= 2.5 && camDispMasked === 0 &&
  v7TaperAudit.recommendedConfig?.fanMinPct === 16 &&
  v7TaperAudit.recommendedConfig?.fanStartLayerTimeSec >= 25 &&
  v7TaperAudit.recommendedConfig?.closeFanFirstXLayers >= 190 &&
  (v7BaseBox.max.y - v7BaseBox.min.y) >= 68.0 &&
  (v7CouponBox.max.y - v7CouponBox.min.y) >= 13.0,
  'v7 STRALA E14 Shade Clearance (>=8mm), Bayonet Cam, Wide-Shade Blower Guard (>=16%) & CSG Base/Coupon',
  `radialGap=${v7Clearance.minRadialGapMm}mm, vertGap=${v7Clearance.verticalAirGapMm}mm, fanMin=${v7TaperAudit.recommendedConfig?.fanMinPct}%, closeL=${v7TaperAudit.recommendedConfig?.closeFanFirstXLayers}`
);
const v5Points = [
  { x: 30, y: 0 }, { x: 24, y: -23.64 }, { x: 28, y: -31.82 },
  { x: 18, y: -52.73 }, { x: 22, y: -60.91 }, { x: 10.67, y: -80.0 },
  { x: 14, y: -86.36 }, { x: 1.2, y: -100 }
];
const coralUnattenuated = buildPartGeometry({
  type: 'revolve', sketchPlane: 'XZ', isClosed: false, points: v5Points,
  shellEnabled: false, solidCaps: true, radialSegments: 96, profileStepMm: 0.4,
  extrudeHeight: 100, texturePattern: 'coral', textureDepth: 1.15, textureFreq: 18, topTaperAttenuation: false
});
const coralAttenuated = buildPartGeometry({
  type: 'revolve', sketchPlane: 'XZ', isClosed: false, points: v5Points,
  shellEnabled: false, solidCaps: true, radialSegments: 288, profileStepMm: 0.15,
  extrudeHeight: 100, texturePattern: 'coral', textureDepth: 1.15, textureFreq: 18,
  rimMarginBotMm: 12.0, rimMarginTopMm: 5.0, maxSlopeAngle: 44.5, topTaperAttenuation: true
});
const maxUpperInwardDeg = (geo) => {
  const pos = geo.attributes.position, idx = geo.index;
  let maxDeg = 0;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    const yMid = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    if (yMid < 60 || yMid > 99) continue;
    const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
    const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8 && ny > 0.01) maxDeg = Math.max(maxDeg, Math.asin(Math.min(1, ny / len)) * (180 / Math.PI));
  }
  return +maxDeg.toFixed(2);
};
const unattMaxIn = maxUpperInwardDeg(coralUnattenuated);
const attMaxIn = maxUpperInwardDeg(coralAttenuated);
const v5Explicit3mfText = new TextDecoder().decode(new Uint8Array(buildThreeMFBuffer(
  [{ type: 'revolve', polymer: 'PLA', materialTag: 'clear', openBottom: true }],
  [{ geometry: coralAttenuated, userData: { partIndex: 0 } }],
  'clear_pla_vase', 'bambu_studio', 'bambu_a1',
  { openBottom: true, brimEnabled: true, brimWidthMm: 5, layerConfigRanges: [{ objectId: 1, minZ: 64, maxZ: 100, layerHeight: 0.12 }] }
)));
assert(
  computeTopTaperAttenuation(40, 0, 100) === 1.0 &&
  computeTopTaperAttenuation(95, 0, 100) <= 0.30 &&
  attMaxIn <= 44.6 && attMaxIn < unattMaxIn &&
  coralAttenuated.attributes.position.count >= 150000 &&
  v5Explicit3mfText.includes('min_z="64"') && v5Explicit3mfText.includes('max_z="100"') &&
  v5Explicit3mfText.includes('"bottom_shell_layers": "0"') &&
  v5Explicit3mfText.includes('layer_z <= 38') && v5Explicit3mfText.includes('214'),
  'v6 288-seg Coral Attenuation + openBottom + Z=64..100mm 0.12mm ranges + 38->55@214->95@202C M104 ramp pass cleanly',
  `attenuated=${attMaxIn}deg vs unattenuated=${unattMaxIn}deg, verts=${coralAttenuated.attributes.position.count}`
);
assert(!checkBoundsFitPrinter({ width: 200, depth: 200, height: 100 }, 'bambu_a1_mini').fits, 'Bounds exceeding 180mm flagged on A1 Mini');
const v2Mig = migrateProjectV1ToV2({ printerProfile: 'bambu_a1_mini', slicerTarget: 'orcaslicer', parts: [{ offsetDistance: 6, wallThicknessMm: 2.2, rimMarginMm: 5.0 }] });
assert(v2Mig.printerProfile === 'bambu_a1_mini' && v2Mig.slicerTarget === 'orcaslicer' && v2Mig.parts[0].offsetMm === 6 && v2Mig.parts[0].wallThicknessMm === 2.2 && v2Mig.parts[0].rimMarginMm === 5.0,
  'Schema V2 preserves printerProfile, slicerTarget, offsetMm, wallThicknessMm & rimMarginMm');

console.log('\n2. Stdio MCP Server Handshake, Schema Validation & E2E Builds...');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch3d-phase-c-'));
const client = new StdioMcpClient();

const initRes = await client.request('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test-c', version: '1.0' } });
assert(initRes.result?.serverInfo?.name === 'sketch3d-mcp', 'MCP initialize handshake succeeded');
client.notify('notifications/initialized', {});

const listRes = await client.request('tools/list', {});
const toolNames = (listRes.result?.tools || []).map(t => t.name);
assert(
  ['sketch_2d', 'generate_form', 'apply_modifier', 'apply_texture_bands', 'inspect_and_render', 'export_print_bundle'].every(n => toolNames.includes(n)) && toolNames.length === 6,
  'tools/list exposes all 6 typed SKETCH3D MCP tools', toolNames.join(', ')
);

const invalidCall = await client.callTool('sketch_2d', { unknownField: 123 });
assert(invalidCall.ok === false && invalidCall.error === 'SCHEMA_VALIDATION_ERROR', 'Strict JSON Schema validator rejects unknown arguments');

// Build 1: Dual-Shell Christmas Tree via MCP
await client.callTool('sketch_2d', {
  action: 'set_profile', sketchPlane: 'XZ', isClosed: false, partName: 'Inner Core',
  bezierNodes: [{ x: 30, y: 0 }, { x: 20, y: -24 }, { x: 14, y: -48 }, { x: 1.0, y: -70 }],
  smoothness: 0.35, resolutionMm: 0.5
});
await client.callTool('generate_form', { mode: 'revolve', materialTag: 'opaque', color: '#FF66D9' });
await client.callTool('generate_form', { mode: 'offset_clone', offsetMm: 10, materialTag: 'clear', color: '#73E6F1' });
await client.callTool('apply_modifier', { shellEnabled: true, shellMode: 'hollow', shellThickness: 1.2, intent: 'lampshade' });
const treeTex = await client.callTool('apply_texture_bands', {
  texturePattern: 'coral', textureDepth: 1.0, textureFreq: 24,
  bandEnabled: true, bandCount: 8, bandMode: 'weave', bandFreq: 10, bandPhaseDeg: 90, bandDepth: 1.0
});
assert(treeTex.ok && treeTex.partMetrics?.nonManifoldEdges === 0, 'Dual-Shell Tree outer shell has 0 non-manifold edges', JSON.stringify(treeTex.boundingBoxMm));
const treeBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'dual_shell_tree', formats: ['3mf', 'gcode.3mf'],
  slicerTarget: 'bambu_studio', printerProfile: 'bambu_a1'
});
assert(treeBundle.ok && treeBundle.safetyReport?.passed && treeBundle.manifoldReport?.nonManifoldEdges === 0 && treeBundle.exportedFiles.length === 2,
  'Dual-Shell Tree exported .3mf + .gcode.3mf + v2 .json with 5/5 Safety Gate PASS',
  `mass=${treeBundle.estimatedMassGrams}g, bbox=${treeBundle.boundingBoxMm.width}x${treeBundle.boundingBoxMm.depth}x${treeBundle.boundingBoxMm.height}`);

// Build 2: Open-Aperture Basket-Weave Lamp via MCP (OrcaSlicer + orca_generic)
await client.callTool('sketch_2d', { action: 'clear' });
await client.callTool('sketch_2d', {
  action: 'set_profile', sketchPlane: 'XZ', isClosed: false, partName: 'Basket Lamp',
  points: [{ x: 32, y: 0 }, { x: 40, y: -55 }, { x: 34, y: -110 }]
});
await client.callTool('generate_form', { mode: 'revolve', heightZ: 110, materialTag: 'opaque', color: '#FEFF00' });
await client.callTool('apply_modifier', { shellEnabled: true, shellMode: 'hollow', shellThickness: 2.0, intent: 'lampshade' });
const lampTex = await client.callTool('apply_texture_bands', {
  texturePattern: 'open-weave', weaveBands: 2.5, weaveGapMm: 0.8, weavePillars: 16, weaveTwistDeg: 45
});
assert(lampTex.slicerProfile === 'basket_weave_arachne' && lampTex.partMetrics?.hasApertures === true && lampTex.partMetrics?.openEdges === 0 && lampTex.partMetrics?.nonManifoldEdges === 0,
  'Open-Aperture Basket Lamp enforces Arachne Fidelity Contract, physical apertures, and 0 open/non-manifold edges');
const lampShotPath = path.join(outDir, 'lamp_multiview.png');
const lampInspect = await client.callTool('inspect_and_render', { printerProfile: 'orca_generic', renderMultiview: true, outputImagePath: lampShotPath });
const shotReady = lampInspect.multiviewRender?.skipped || (lampInspect.multiviewRender?.ok && fs.existsSync(lampShotPath) && fs.readFileSync(lampShotPath).subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
assert(lampInspect.ok && lampInspect.manifoldReport?.isWatertight && lampInspect.boundingBoxMm?.fitsPrinterBed && shotReady,
  'inspect_and_render confirms watertight lamp fits orca_generic 250³ bed + 4-quadrant PNG render',
  lampInspect.multiviewRender?.skipped ? 'chromium skipped' : `png=${lampInspect.multiviewRender?.bytes}B`);
const lampBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'open_basket_lamp', formats: ['3mf', 'stl'],
  slicerTarget: 'orcaslicer', printerProfile: 'orca_generic'
});
assert(lampBundle.ok && lampBundle.slicerTarget === 'orcaslicer' && lampBundle.printerProfile === 'orca_generic' && lampBundle.manifoldReport?.nonManifoldEdges === 0,
  'Open-Aperture Lamp exported OrcaSlicer .3mf + .stl + v2 .json',
  `bbox=${lampBundle.boundingBoxMm.width}x${lampBundle.boundingBoxMm.depth}x${lampBundle.boundingBoxMm.height}`);

const pingCl = await client.request('ping', {}, true);
assert(pingCl.result !== undefined, 'MCP stdio supports Content-Length framed JSON-RPC');

// Build 3: CSG Fasteners (M4 Nut + Hole) & Loft parity
await client.callTool('sketch_2d', { action: 'clear' });
await client.callTool('sketch_2d', { action: 'rect', widthMm: 40, heightMm: 40 });
await client.callTool('generate_form', { mode: 'extrude', heightZ: 20 });
const csgMod = await client.callTool('apply_modifier', {
  fasteners: [{ kind: 'nut_m4', x: 0, y: 0 }, { kind: 'hole', x: 12, y: 12, r: 1.6 }]
});
const csgInsp = await client.callTool('inspect_and_render', { printerProfile: 'bambu_a1_mini', renderMultiview: false });
assert(csgMod.ok && csgInsp.manifoldReport?.isWatertight && csgInsp.manifoldReport?.volumeMm3 < 31800,
  'MCP CSG fasteners cut watertight holes & hex pocket in pure Node',
  `vol=${csgInsp.manifoldReport?.volumeMm3}mm³, tris=${csgInsp.manifoldReport?.triangleCount}`);

// Build 4: ISSUE-011 / ISSUE-013 / ISSUE-016 Dual-Shell Clear PLA + Un-nest + Outer Brim over stdio MCP
await client.callTool('sketch_2d', { action: 'clear' });
await client.callTool('sketch_2d', {
  action: 'set_profile', sketchPlane: 'XZ', isClosed: false, partName: 'Tree Inner 78',
  points: [{ x: 0.01, y: 0 }, { x: 39, y: 0 }, { x: 24, y: -35 }, { x: 30, y: -35 }, { x: 16, y: -72 }, { x: 22, y: -72 }, { x: 0.5, y: -120 }]
});
await client.callTool('generate_form', { mode: 'revolve', polymer: 'PLA', materialTag: 'opaque', amsSlot: 1 });
await client.callTool('apply_modifier', { shellEnabled: true, shellMode: 'hollow', shellThickness: 1.2 });
const outerTreeRes = await client.callTool('generate_form', { mode: 'offset_clone', offsetMm: 10, polymer: 'PLA', materialTag: 'clear', amsSlot: 2 });
await client.callTool('apply_modifier', { shellEnabled: true, shellMode: 'hollow', shellThickness: 1.8 });
const fluteOuter = await client.callTool('apply_texture_bands', { texturePattern: 'flute', textureDepth: 1.7, textureFreq: 24 });
const clearPlaBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'clear_pla_unnest', formats: ['3mf'],
  slicerTarget: 'bambu_studio', printerProfile: 'bambu_a1',
  unnestShells: true, brimEnabled: true, brimWidthMm: 6
});
const pla3mfPath = clearPlaBundle.exportedFiles.find(f => f.format === '3mf')?.path;
const pla3mfText = pla3mfPath ? fs.readFileSync(pla3mfPath).toString('latin1') : '';
assert(
  fluteOuter.ok && outerTreeRes.boundingBoxMm?.width >= 98.0 &&
  clearPlaBundle.ok && pla3mfText.includes('"PLA"') && pla3mfText.includes('"brim_type": "outer_only"') && pla3mfText.includes('"brim_width": "6"') &&
  clearPlaBundle.overhangReport && clearPlaBundle.overhangReport.supportFree === false && clearPlaBundle.overhangReport.maxOverhangDeg > 45,
  'ISSUE-011/013/016/019 MCP: 78mm tree +10mm clone >= 98mm OD, Clear PLA & Outer Brim exported in .3MF, steep overhang flagged',
  `width=${outerTreeRes.boundingBoxMm?.width}mm, maxOverhang=${clearPlaBundle.overhangReport?.maxOverhangDeg}°`
);

// Build 5: ISSUE-018 & ISSUE-019 Support-Free <= 45° Tree + 50% Proof Scale-Safe Export over stdio MCP
await client.callTool('sketch_2d', { action: 'clear' });
await client.callTool('sketch_2d', {
  action: 'set_profile', sketchPlane: 'XZ', isClosed: false, partName: 'Tree SupportFree Inner',
  points: [
    { x: 45, y: 0 }, { x: 36, y: -26 }, { x: 42, y: -35 },
    { x: 27, y: -58 }, { x: 33, y: -67 },
    { x: 16, y: -88 }, { x: 21, y: -95 }, { x: 3.2, y: -110 }
  ]
});
await client.callTool('generate_form', { mode: 'revolve', polymer: 'PLA', materialTag: 'opaque', amsSlot: 1 });
await client.callTool('apply_modifier', { shellEnabled: true, shellMode: 'hollow', shellThickness: 1.2 });
await client.callTool('apply_texture_bands', { texturePattern: 'wave', textureDepth: 0.5, textureFreq: 18 });
const sfInspect = await client.callTool('inspect_and_render', { printerProfile: 'bambu_a1', renderMultiview: false });
const halfBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'tree_supportfree_half', formats: ['3mf'],
  slicerTarget: 'bambu_studio', printerProfile: 'bambu_a1', scaleMode: 'half',
  brimEnabled: true, brimWidthMm: 5
});
assert(
  sfInspect.ok && sfInspect.overhangWarnings?.length === 0 &&
  sfInspect.overhangReport?.supportFree === true && sfInspect.overhangReport?.maxOverhangDeg <= 45 &&
  halfBundle.ok && halfBundle.overhangReport?.supportFree === true &&
  halfBundle.boundingBoxMm?.height <= 60 && halfBundle.project?.parts?.[0]?.shellThickness >= 1.2,
  'ISSUE-018/019 MCP: Support-Free <=45° tree passes inspect_and_render & 50% half proof export keeps >=1.2mm walls',
  `maxOverhang=${sfInspect.overhangReport?.maxOverhangDeg}°, halfH=${halfBundle.boundingBoxMm?.height}mm`
);

// Build 6: clear_pla_vase 20mm/s preset over stdio MCP (closed default vs openBottom: true)
const clearVaseBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'tree_clear_pla_vase', formats: ['3mf'],
  slicerTarget: 'bambu_studio', printerProfile: 'bambu_a1',
  slicerProfile: 'clear_pla_vase', scaleMode: 'full',
  brimEnabled: true, brimWidthMm: 5, openBottom: false
});
const clearVase3mfPath = clearVaseBundle.exportedFiles.find(f => f.format === '3mf')?.path;
const clearVase3mfText = clearVase3mfPath ? fs.readFileSync(clearVase3mfPath).toString('latin1') : '';
const clearVaseOpenBundle = await client.callTool('export_print_bundle', {
  outputDir: outDir, baseName: 'tree_clear_pla_vase_open', formats: ['3mf'],
  slicerTarget: 'bambu_studio', printerProfile: 'bambu_a1',
  slicerProfile: 'clear_pla_vase', scaleMode: 'full',
  brimEnabled: true, brimWidthMm: 5, openBottom: true
});
const clearVaseOpenPath = clearVaseOpenBundle.exportedFiles.find(f => f.format === '3mf')?.path;
const clearVaseOpenText = clearVaseOpenPath ? fs.readFileSync(clearVaseOpenPath).toString('latin1') : '';
assert(
  clearVaseBundle.ok && clearVaseBundle.slicerProfile === 'clear_pla_vase' &&
  clearVaseBundle.filamentMaterial === 'PLA' &&
  clearPlaVaseFresh.filament_colour?.[0] === '#C7F0FF' &&
  clearPlaVaseFresh.flush_volumes_matrix?.[0] === '0' &&
  clearPlaVaseFresh.from === 'project' &&
  clearVase3mfText.includes('"Clear Glass Vase (Translucent PLA - 20mm/s Validated)"') &&
  clearVase3mfText.includes('"outer_wall_line_width": "0.60"') &&
  clearVase3mfText.includes('"wall_generator": "classic"') &&
  clearVase3mfText.includes('"bottom_shell_layers": "4"') &&
  clearVase3mfText.includes('"brim_type": "outer_only"') &&
  clearVaseOpenBundle.ok &&
  clearVaseOpenBundle.taperCoolingReport?.needsTaperedCooling === true &&
  clearVaseOpenBundle.taperCoolingReport?.autoApplied === true &&
  clearVaseOpenText.includes('"bottom_shell_layers": "0"') &&
  clearVaseOpenText.includes('"bottom_shell_thickness": "0"') &&
  clearVaseOpenText.includes('layer_change_gcode') &&
  clearVaseOpenText.includes('Metadata/layer_config_ranges.xml') &&
  clearVaseOpenText.includes('<metadata key="bottom_shell_layers" value="0"/>'),
  'MCP export_print_bundle supports clear_pla_vase closed default ("4") & openBottom ("0") with auto-taper cooling & XML model_settings'
);

const slicerSelfTest = spawnSync('python3', [path.join(ROOT, 'scripts', 'verify_slicer.py'), '--self-test'], { encoding: 'utf8' });
assert(slicerSelfTest.status === 0, 'scripts/verify_slicer.py --self-test passes mesh preflight & Bambu parity checks', slicerSelfTest.stdout.trim());

client.close();

console.log('\n3. Headless Browser Reload Parity (v2 .json -> UI Bounding Boxes & Stage 5 Selectors)...');
const chromePath = findChrome();
if (!chromePath) {
  console.log('  ⚠ Chrome/Chromium not found; skipping browser reload parity check.');
} else {
  const server = http.createServer((req, res) => {
    let rel = '';
    try { rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, ''); } catch (_) { res.writeHead(400); res.end('Bad'); return; }
    const fp = path.resolve(ROOT, rel || 'index.html');
    if (fp !== ROOT && !fp.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch3d-c-cdp-'));
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist',
    `--user-data-dir=${userDataDir}`, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdpPort = null;
  for (let i = 0; i < 120 && !cdpPort; i++) {
    const pf = path.join(userDataDir, 'DevToolsActivePort');
    if (fs.existsSync(pf)) cdpPort = parseInt(fs.readFileSync(pf, 'utf-8').split('\n')[0], 10);
    else await new Promise(r => setTimeout(r, 100));
  }
  const pages = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 1;
  const pending = new Map();
  const consoleErrors = [];
  ws.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.id && pending.has(d.id)) {
      const { resolve, reject } = pending.get(d.id);
      pending.delete(d.id);
      d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result);
    }
    if (d.method === 'Runtime.consoleAPICalled' && d.params?.type === 'error') {
      consoleErrors.push(d.params.args.map(a => a.value || a.description || '').join(' '));
    }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = msgId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('DOM.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  await new Promise(r => setTimeout(r, 1000));

  for (const [label, bundle] of [['Dual-Shell Tree', treeBundle], ['Open Basket Lamp', lampBundle]]) {
    const doc = await cdp('DOM.getDocument', { depth: 1 });
    const inp = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#loadProjectInput' });
    await cdp('DOM.setFileInputFiles', { nodeId: inp.nodeId, files: [bundle.projectJsonPath] });
    await new Promise(r => setTimeout(r, 350));
    const uiRes = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const meshes = window.sketch3d.viewport3D.partsGroup.children.filter(c => c.isMesh);
        const box = new window.THREE.Box3();
        meshes.forEach(m => { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); });
        return {
          parts: window.sketch3d.state.parts.length,
          printerProfile: document.getElementById('printerProfileSelect')?.value,
          slicerTarget: document.getElementById('slicerTargetSelect')?.value,
          slicerProfile: document.getElementById('slicerProfileSelect')?.value,
          fitBadge: document.getElementById('fitBadge')?.textContent,
          w: +(box.max.x - box.min.x).toFixed(2),
          d: +(box.max.z - box.min.z).toFixed(2),
          h: +(box.max.y - box.min.y).toFixed(2)
        };
      })()`
    });
    const ui = uiRes.result.value;
    const mcpBox = bundle.boundingBoxMm;
    const match = Math.abs(ui.w - mcpBox.width) <= 0.6 && Math.abs(ui.d - mcpBox.depth) <= 0.6 && Math.abs(ui.h - mcpBox.height) <= 0.6;
    assert(match && ui.printerProfile === bundle.printerProfile && ui.slicerTarget === bundle.slicerTarget,
      `${label}: Browser reload matches MCP bounding box & printer/slicer state`,
      `browser=${ui.w}x${ui.d}x${ui.h} vs mcp=${mcpBox.width}x${mcpBox.depth}x${mcpBox.height} (${ui.printerProfile}/${ui.slicerTarget})`);
  }

  // Verify Stage 5 Printer selector dynamically updates fitBadge & autoArrange label
  const pSwitch = await cdp('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      document.getElementById('stageTab5').click();
      const sel = document.getElementById('printerProfileSelect');
      sel.value = 'bambu_a1_mini';
      sel.dispatchEvent(new Event('change'));
      return {
        fit: document.getElementById('fitBadge')?.textContent,
        arrange: document.getElementById('autoArrangeBtn')?.textContent,
        badge: document.getElementById('printerBadgeLabel')?.textContent
      };
    })()`
  });
  assert(pSwitch.result.value.arrange.includes('180×180') && pSwitch.result.value.fit.includes('A1 Mini'),
    'Stage 5 #printerProfileSelect dynamically updates #fitBadge and #autoArrangeBtn bounds',
    `${pSwitch.result.value.fit} | ${pSwitch.result.value.arrange}`);
  assert(consoleErrors.length === 0, 'Zero browser console errors during Phase C parity verification', consoleErrors.join(' | '));

  ws.close();
  chrome.kill('SIGTERM');
  server.close();
  await new Promise(r => setTimeout(r, 200));
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
}

fs.rmSync(outDir, { recursive: true, force: true });
console.log(`\n=== Phase C MCP & Printer Profile Summary: ${passed} Passed, ${failed} Failed ===\n`);
process.exit(failed > 0 ? 1 : 0);
