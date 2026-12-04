/**
 * SKETCH3D — Unified Printer & Slicer Profile Registry
 * ====================================================
 * Canonical pure-JS registry unifying Bambu Studio and OrcaSlicer targets
 * across Bambu Lab A1 (256^3), Bambu Lab A1 Mini (180^3), and Generic Orca (250^3).
 * Zero DOM dependencies: shared 1:1 by the web UI, exporters, and sketch3d-mcp.
 */

import { resolveTaperCoolingOverrides } from './taperCoolingAudit.js';

export const DEFAULT_PRINTER_ID = 'bambu_a1';
export const DEFAULT_SLICER_TARGET = 'bambu_studio';

export const SLICER_TARGETS = Object.freeze({
  bambu_studio: Object.freeze({ id: 'bambu_studio', label: 'Bambu Studio', application: 'BambuStudio' }),
  orcaslicer: Object.freeze({ id: 'orcaslicer', label: 'OrcaSlicer', application: 'OrcaSlicer' })
});

const SHARED_NOZZLE_LIMITS = Object.freeze({
  0.4: Object.freeze({ maxFlowMm3S: 15.0, maxBridgeMm: 6.0, maxZGapMm: 0.30, lineWidthMm: 0.45 }),
  0.6: Object.freeze({ maxFlowMm3S: 20.0, maxBridgeMm: 8.0, maxZGapMm: 0.45, lineWidthMm: 0.675 }),
  0.8: Object.freeze({ maxFlowMm3S: 24.0, maxBridgeMm: 10.0, maxZGapMm: 0.60, lineWidthMm: 1.20 })
});

const SHARED_COOLING = Object.freeze({ layer0Fan: 0, wallFan: 220, weaveBridgeFan: 255, clearGlassFan: 0 });
const SHARED_TEMPS_C = Object.freeze({
  nozzle: Object.freeze({ min: 190, max: 230, default: 210, petg: 245 }),
  bed: Object.freeze({ min: 45, max: 65, default: 60, petg: 65 })
});

function makePrinter(cfg) {
  const half = cfg.bedMm / 2;
  return Object.freeze({
    id: cfg.id,
    name: cfg.name,
    shortLabel: cfg.shortLabel,
    defaultSlicer: cfg.defaultSlicer,
    supportedSlicers: cfg.supportedSlicers,
    bedSizeMm: cfg.bedMm,
    bedWidthMm: cfg.bedMm,
    bedDepthMm: cfg.bedMm,
    maxHeightMm: cfg.bedMm,
    bedCenter: Object.freeze({ x: half, y: half }),
    safeBoundsXY: Object.freeze({ min: 10, max: cfg.bedMm - 10 }),
    safeBoundsZ: Object.freeze({ min: 0.1, max: cfg.maxSafeZ }),
    marginMm: 6.0,
    gapMm: 6.0,
    extrusionMode: 'M83',
    supportedNozzlesMm: [0.4, 0.6, 0.8],
    defaultNozzleMm: 0.4,
    nozzleLimits: SHARED_NOZZLE_LIMITS,
    cooling: SHARED_COOLING,
    tempsC: SHARED_TEMPS_C,
    purgeLine: Object.freeze({ x: 12.0, yStart: 12.0, yEnd: cfg.purgeYEnd, z: 0.28, e: cfg.purgeE }),
    gantryParkZ: cfg.gantryParkZ,
    exportFilePrefix: cfg.exportFilePrefix,
    slicerMetadata: Object.freeze(cfg.slicerMetadata)
  });
}

export const PRINTER_PROFILES = Object.freeze({
  bambu_a1: makePrinter({
    id: 'bambu_a1', name: 'Bambu Lab A1', shortLabel: 'A1', defaultSlicer: 'bambu_studio',
    supportedSlicers: ['bambu_studio', 'orcaslicer'], bedMm: 256, maxSafeZ: 250,
    purgeYEnd: 112.0, purgeE: 6.0, gantryParkZ: 245, exportFilePrefix: 'sketch3d_bambu_a1',
    slicerMetadata: { printer_model: 'Bambu Lab A1', printer_settings_id: 'Bambu Lab A1 0.4 nozzle', print_settings_id: '0.20mm Standard @BBL A1', curr_bed_type: 'Textured PEI Plate', gcode_flavor: 'marlin' }
  }),
  bambu_a1_mini: makePrinter({
    id: 'bambu_a1_mini', name: 'Bambu Lab A1 Mini', shortLabel: 'A1 Mini', defaultSlicer: 'bambu_studio',
    supportedSlicers: ['bambu_studio', 'orcaslicer'], bedMm: 180, maxSafeZ: 174,
    purgeYEnd: 92.0, purgeE: 5.0, gantryParkZ: 170, exportFilePrefix: 'sketch3d_bambu_a1_mini',
    slicerMetadata: { printer_model: 'Bambu Lab A1 mini', printer_settings_id: 'Bambu Lab A1 mini 0.4 nozzle', print_settings_id: '0.20mm Standard @BBL A1M', curr_bed_type: 'Textured PEI Plate', gcode_flavor: 'marlin' }
  }),
  orca_generic: makePrinter({
    id: 'orca_generic', name: 'Generic Orca (250³)', shortLabel: 'Orca 250', defaultSlicer: 'orcaslicer',
    supportedSlicers: ['orcaslicer', 'bambu_studio'], bedMm: 250, maxSafeZ: 244,
    purgeYEnd: 112.0, purgeE: 6.0, gantryParkZ: 240, exportFilePrefix: 'sketch3d_orca_250',
    slicerMetadata: { printer_model: 'Generic Orca Klipper/Marlin 250', printer_settings_id: 'Generic OrcaSlicer 0.4 nozzle', print_settings_id: '0.20mm Standard @Orca', curr_bed_type: 'Textured PEI Plate', gcode_flavor: 'klipper' }
  })
});

export const SLICER_PROFILE_PRESETS = Object.freeze({
  standard: {
    profile_name: 'Standard / Solid (PLA)', spiral_mode: '0', wall_loops: '3',
    sparse_infill_density: '20%', sparse_infill_pattern: 'gyroid', layer_height: '0.20',
    line_width: '0.42', outer_wall_line_width: '0.42', initial_layer_line_width: '0.42',
    outer_wall_speed: ['150'], inner_wall_speed: ['200'], initial_layer_speed: ['50'],
    initial_layer_infill_speed: ['105'], top_surface_speed: ['150'], sparse_infill_speed: ['220'],
    internal_solid_infill_speed: ['200'], gap_infill_speed: ['180'], bridge_speed: ['50'], travel_speed: ['500'],
    default_acceleration: ['6000'], outer_wall_acceleration: ['4000'], inner_wall_acceleration: ['6000'],
    sparse_infill_acceleration: ['6000'], top_surface_acceleration: ['4000'], travel_acceleration: ['8000'], initial_layer_acceleration: ['1500'],
    machine_max_acceleration_x: ['10000'], machine_max_acceleration_y: ['10000'],
    machine_max_acceleration_extruding: ['8000'], machine_max_acceleration_travel: ['10000'],
    enable_support: '0', nozzle_diameter: ['0.4'], nozzle_temperature: ['210'], nozzle_temperature_initial_layer: ['215'],
    bed_temperature: ['60'], textured_plate_temp: ['60'], textured_plate_temp_initial_layer: ['65'],
    filament_flow_ratio: ['0.98'], filament_max_volumetric_speed: ['15'],
    fan_min_speed: ['80'], fan_max_speed: ['100'], fan_cooling_layer_time: ['15'],
    slow_down_layer_time: ['2'], slow_down_min_speed: ['50'], close_fan_the_first_x_layers: ['1']
  },
  multi_perimeter: {
    profile_name: 'Multi-Perimeter (Hollow)', spiral_mode: '0', wall_loops: '4',
    sparse_infill_density: '0%', layer_height: '0.20', outer_wall_line_width: '0.45',
    nozzle_diameter: ['0.4'], nozzle_temperature: ['210'], bed_temperature: ['60'],
    filament_flow_ratio: ['0.98'], fan_min_speed: ['100'], fan_max_speed: ['100']
  },
  basket_weave_arachne: {
    profile_name: 'Basket-Weave Arachne (Open-Aperture)', spiral_mode: '0', wall_generator: 'arachne',
    wall_loops: '2', layer_height: '0.2', line_width: '0.42', outer_wall_line_width: '0.42',
    detect_overhang_wall: '1', bridge_speed: '50', overhang_4_4_speed: '10', enable_support: '0',
    nozzle_diameter: ['0.4'], nozzle_temperature: ['210'], bed_temperature: ['60'],
    filament_flow_ratio: ['0.98'], fan_min_speed: ['100'], fan_max_speed: ['100']
  },
  clear_glass: {
    profile_name: 'Clear Glass Look (Translucent PETG / PLA)', spiral_mode: '0',
    fan_min_speed: ['0'], fan_max_speed: ['0'], outer_wall_speed: '25', inner_wall_speed: '25',
    sparse_infill_speed: '25', filament_flow_ratio: ['1.05'], sparse_infill_pattern: 'alignedrectilinear',
    sparse_infill_density: '100%', outer_wall_line_width: '0.45', layer_height: '0.20',
    nozzle_diameter: ['0.4'], nozzle_temperature: ['245'], bed_temperature: ['65']
  },
  lfam: {
    profile_name: 'LFAM Wide-Bead (0.8 mm Nozzle)', spiral_mode: '0', outer_wall_line_width: '1.20',
    layer_height: '0.40', outer_wall_speed: '35', inner_wall_speed: '35',
    nozzle_diameter: ['0.8'], nozzle_temperature: ['215'], bed_temperature: ['60'],
    filament_flow_ratio: ['1.00'], fan_min_speed: ['80'], fan_max_speed: ['100']
  },
  vase: {
    profile_name: 'Vase Mode (PLA)', spiral_mode: '1', bottom_shell_layers: '4', bottom_shell_thickness: '0.8',
    outer_wall_line_width: '0.65', layer_height: '0.20', outer_wall_speed: '60', nozzle_diameter: ['0.4'],
    nozzle_temperature: ['210'], bed_temperature: ['60'], filament_flow_ratio: ['0.98'],
    fan_min_speed: ['100'], fan_max_speed: ['100']
  },
  clear_pla_vase: {
    profile_name: 'Clear Glass Vase (Translucent PLA - 20mm/s Validated)',
    spiral_mode: '1', wall_loops: '1', wall_generator: 'classic', top_shell_layers: '0', top_shell_thickness: '0',
    bottom_shell_layers: '4', bottom_shell_thickness: '0.8', sparse_infill_density: '0%', nozzle_diameter: ['0.4'],
    layer_height: '0.20', initial_layer_height: '0.20', initial_layer_print_height: '0.20',
    line_width: '0.60', outer_wall_line_width: '0.60', initial_layer_line_width: '0.60',
    outer_wall_speed: ['20'], inner_wall_speed: ['20'], initial_layer_speed: ['15'],
    initial_layer_infill_speed: ['20'], top_surface_speed: ['20'],
    internal_solid_infill_speed: ['20'], small_perimeter_speed: ['15'], travel_speed: ['180'],
    overhang_1_4_speed: ['20'], overhang_2_4_speed: ['20'], overhang_3_4_speed: ['20'],
    overhang_4_4_speed: ['15'], overhang_totally_speed: ['15'], bridge_speed: ['20'], gap_infill_speed: ['20'],
    outer_wall_acceleration: ['1000'], inner_wall_acceleration: ['1000'], default_acceleration: ['1000'],
    sparse_infill_acceleration: ['1000'], travel_acceleration: ['1500'], initial_layer_acceleration: ['500'],
    initial_layer_travel_acceleration: ['1500'], top_surface_acceleration: ['800'],
    nozzle_temperature: ['225'], nozzle_temperature_initial_layer: ['225'],
    bed_temperature: ['60'], textured_plate_temp: ['60'], textured_plate_temp_initial_layer: ['65'],
    filament_flow_ratio: ['1.02'], fan_min_speed: ['0'], fan_max_speed: ['0'],
    overhang_fan_speed: ['0'], close_fan_the_first_x_layers: ['4'],
    fan_cooling_layer_time: ['2.5'], slow_down_for_layer_cooling: ['1'],
    slow_down_layer_time: ['2.5'], slow_down_min_speed: ['12'],
    additional_cooling_fan_speed: ['0'], enable_support: '0', detect_overhang_wall: '1'
  }
});

export function normalizePrinterId(printerId = DEFAULT_PRINTER_ID) { return Object.prototype.hasOwnProperty.call(PRINTER_PROFILES, printerId) ? printerId : DEFAULT_PRINTER_ID; }
export function normalizeSlicerTarget(slicerTarget = DEFAULT_SLICER_TARGET) { return slicerTarget === 'orcaslicer' ? 'orcaslicer' : 'bambu_studio'; }
export function getPrinterProfile(printerId = DEFAULT_PRINTER_ID) { return PRINTER_PROFILES[normalizePrinterId(printerId)]; }
export function listPrinterProfiles() { return Object.values(PRINTER_PROFILES); }
export function getSlicerTargetInfo(slicerTarget = DEFAULT_SLICER_TARGET) { return SLICER_TARGETS[normalizeSlicerTarget(slicerTarget)]; }

export function getNozzleSafetyLimits(printerId = DEFAULT_PRINTER_ID, nozzleDiameter = 0.4) {
  const printer = getPrinterProfile(printerId);
  const key = Number(nozzleDiameter) === 0.8 ? 0.8 : (Number(nozzleDiameter) === 0.6 ? 0.6 : 0.4);
  const lim = printer.nozzleLimits[key] || printer.nozzleLimits[0.4];
  return {
    nozzleDiameter: key,
    ...lim,
    safeBoundsXY: { ...printer.safeBoundsXY },
    safeBoundsZ: { ...printer.safeBoundsZ }
  };
}

export function checkBoundsFitPrinter(dims, printerId = DEFAULT_PRINTER_ID) {
  const printer = getPrinterProfile(printerId);
  const w = Number(dims?.width ?? dims?.w ?? 0);
  const d = Number(dims?.depth ?? dims?.d ?? 0);
  const h = Number(dims?.height ?? dims?.h ?? 0);
  const widthOk = w <= printer.bedWidthMm + 1e-4;
  const depthOk = d <= printer.bedDepthMm + 1e-4;
  const heightOk = h <= printer.maxHeightMm + 1e-4;
  return {
    fits: widthOk && depthOk && heightOk, widthOk, depthOk, heightOk,
    printerId: printer.id, printerName: printer.name, shortLabel: printer.shortLabel,
    envelopeMm: [printer.bedWidthMm, printer.bedDepthMm, printer.maxHeightMm]
  };
}

const FILAMENT_KEYS = new Set([
  'nozzle_temperature', 'nozzle_temperature_initial_layer', 'textured_plate_temp', 'textured_plate_temp_initial_layer',
  'filament_flow_ratio', 'filament_max_volumetric_speed', 'fan_min_speed', 'fan_max_speed', 'overhang_fan_speed', 'overhang_fan_threshold',
  'pre_start_fan_time', 'close_fan_the_first_x_layers', 'fan_cooling_layer_time', 'slow_down_for_layer_cooling',
  'slow_down_layer_time', 'slow_down_min_speed', 'additional_cooling_fan_speed', 'reduce_fan_stop_start_freq',
  'retraction_length', 'retract_before_wipe', 'wipe', 'wipe_distance', 'z_hop'
]);
const NON_SYSTEM_KEYS = new Set([
  'profile_name', 'nozzle_diameter', 'bed_temperature', 'initial_layer_height', 'extrusion_mode', 'printer_profile',
  'printer_model', 'printer_settings_id', 'print_settings_id', 'filament_settings_id', 'filament_type',
  'filament_colour', 'flush_volumes_matrix', 'flush_volumes_vector', 'from',
  'curr_bed_type', 'gcode_flavor', 'printable_area', 'printable_height', 'slicer_target', 'slicer_application', 'different_settings_to_system'
]);

function resolveFilamentIds(types, profile, printerId, tags = []) {
  const sfx = printerId === 'bambu_a1_mini' ? '@BBL A1M' : (printerId === 'orca_generic' ? '' : '@BBL A1');
  return types.map((raw, i) => {
    const poly = String(raw || 'PLA').toUpperCase();
    const clear = tags[i] ? tags[i] === 'clear' : (profile === 'clear_pla_vase' || profile === 'clear_glass');
    if (printerId === 'orca_generic') return `Generic ${poly}`;
    if (poly === 'PETG') return `${clear ? 'Bambu PETG Translucent' : (printerId === 'bambu_a1_mini' ? 'Bambu PETG HF' : 'Bambu PETG Basic')} ${sfx}`;
    if (poly === 'ABS') return printerId === 'bambu_a1' ? 'Bambu ABS @BBL A1' : 'Bambu PLA Basic @BBL A1M';
    return `${clear ? 'Bambu PLA Translucent' : (tags[i] === 'matte' ? 'Bambu PLA Matte' : 'Bambu PLA Basic')} ${sfx}`;
  });
}

export function buildSlicerProjectSettings(profile = 'standard', slicerTarget = DEFAULT_SLICER_TARGET, printerId = DEFAULT_PRINTER_ID, options = {}) {
  const targetInfo = getSlicerTargetInfo(slicerTarget);
  const printer = getPrinterProfile(printerId);
  const preset = SLICER_PROFILE_PRESETS[profile] || SLICER_PROFILE_PRESETS.standard;
  const w = printer.bedWidthMm, d = printer.bedDepthMm;
  const brimEnabled = Boolean(options?.brimEnabled);
  const brimWidth = brimEnabled ? Math.max(2, Math.min(20, Number(options?.brimWidthMm ?? 5))) : 0;
  const fTypes = Array.isArray(options?.filamentTypes) && options.filamentTypes.length > 0
    ? [...options.filamentTypes]
    : [profile === 'clear_glass' ? 'PETG' : 'PLA'];
  const fIds = Array.isArray(options?.filamentSettingsIds) && options.filamentSettingsIds.length > 0
    ? [...options.filamentSettingsIds]
    : resolveFilamentIds(fTypes, profile, printer.id, options?.filamentMaterialTags || []);
  const fCount = fTypes.length;
  const cloned = Object.fromEntries(Object.entries(preset).map(([k, v]) => {
    if (!Array.isArray(v)) return [k, v];
    return [k, FILAMENT_KEYS.has(k) ? Array.from({ length: fCount }, (_, i) => v[i] ?? v[0]) : [...v]];
  }));
  if (options?.openBottom === true) { cloned.bottom_shell_layers = '0'; cloned.bottom_shell_thickness = '0'; }
  if (Number.isFinite(Number(options?.lineWidthMm)) && Number(options.lineWidthMm) > 0.2) {
    const lw = Number(options.lineWidthMm).toFixed(2);
    cloned.line_width = lw; cloned.outer_wall_line_width = lw; cloned.initial_layer_line_width = lw;
  }
  if (options?.wallGenerator) { cloned.wall_generator = String(options.wallGenerator); }
  if (Number.isFinite(Number(options?.wallLoops)) && Number(options.wallLoops) >= 1) { cloned.wall_loops = String(Math.round(Number(options.wallLoops))); }
  if (options?.sparseInfillDensity) { cloned.sparse_infill_density = String(options.sparseInfillDensity); }
  if (options?.sparseInfillPattern) { cloned.sparse_infill_pattern = String(options.sparseInfillPattern); }
  if (profile === 'clear_pla_vase' && options?.taperCooling) {
    const taperOv = resolveTaperCoolingOverrides(options.taperCooling);
    for (const [tk, tv] of Object.entries(taperOv)) {
      cloned[tk] = Array.isArray(tv) ? Array.from({ length: fCount }, (_, i) => tv[i] ?? tv[0]) : tv;
    }
  }
  const fColours = Array.isArray(options?.filamentColours) && options.filamentColours.length === fCount ? [...options.filamentColours] : fTypes.map((_, i) => ((options?.filamentMaterialTags?.[i] || (profile === 'clear_pla_vase' || profile === 'clear_glass' ? 'clear' : 'opaque')) === 'clear' ? '#C7F0FF' : '#F2F2F2'));
  const out = {
    ...cloned, from: 'project', brim_type: brimEnabled ? 'outer_only' : 'no_brim', brim_width: String(brimWidth), brim_object_gap: brimEnabled ? '0.1' : '0',
    filament_type: fTypes, filament_colour: fColours, filament_settings_id: fIds,
    flush_volumes_matrix: Array.from({ length: fCount * fCount }, (_, i) => (Math.floor(i / fCount) === i % fCount ? '0' : '140')),
    flush_volumes_vector: Array.from({ length: Math.max(8, fCount * 2) }, () => '140'),
    print_settings_id: printer.slicerMetadata.print_settings_id, printer_settings_id: printer.slicerMetadata.printer_settings_id,
    extrusion_mode: printer.extrusionMode, printer_profile: printer.id, printer_model: printer.slicerMetadata.printer_model,
    curr_bed_type: printer.slicerMetadata.curr_bed_type, printable_area: [`0x0`, `${w}x0`, `${w}x${d}`, `0x${d}`], printable_height: String(printer.maxHeightMm),
    gcode_flavor: targetInfo.id === 'orcaslicer' && printer.id === 'orca_generic' ? 'klipper' : printer.slicerMetadata.gcode_flavor,
    slicer_target: targetInfo.id, slicer_application: targetInfo.application
  };
  const procDiff = Object.keys(out).filter(k => !FILAMENT_KEYS.has(k) && !NON_SYSTEM_KEYS.has(k)).sort().join(';');
  const filDiff = Object.keys(out).filter(k => FILAMENT_KEYS.has(k)).sort().join(';');
  out.different_settings_to_system = [procDiff, ...Array(fCount).fill(filDiff), ''];
  return out;
}
