/**
 * SKETCH3D — Pre-Slice Taper Layer-Time Diagnostic & Cooling Ramp Builder
 * =========================================================================
 * Pure-JS module (zero DOM) estimating per-Z perimeter and layer time to
 * detect upper-Z thermal heat soak (< 6 s at 0% fan) and synthesize smooth
 * M104 nozzle temperature ramps + progressive fan curves for Bambu Studio / OrcaSlicer.
 */

export const TAPER_LAYER_TIME_THRESHOLD_S = 6.0;

export const TAPER_VARIANT_DEFAULTS = Object.freeze({
  tempStartC: 225,
  tempMidC: 214,
  tempMidZMm: 55,
  tempEndC: 202,
  rampStartZMm: 38,
  rampEndZMm: 95,
  fanMinPct: 0,
  fanMaxPct: 40,
  fanStartLayerTimeSec: 12,
  fanMaxLayerTimeSec: 3,
  overhangFanPct: 35,
  overhangThresholdPct: 25,
  preStartFanSec: 0.5,
  slowDownMinSpeedMmS: 12,
  closeFanFirstXLayers: 4,
  retractionLengthMm: 1.5,
  retractBeforeWipePct: 80,
  wipeDistanceMm: 1.5,
  roleBaseWipeSpeed: 0,
  wipeSpeedPct: 100,
  zHopMm: 0.8
});

function buildTempExpr(startC, endC, zStart, zEnd, zMid = null, midC = null) {
  const spanC = Math.round(startC - endC);
  const spanZ = Math.max(1, Number((zEnd - zStart).toFixed(2)));
  if (spanC === 0) return `M104 S${Math.round(startC)}`;
  if (Number.isFinite(zMid) && Number.isFinite(midC) && zMid > zStart && zMid < zEnd) {
    const sc1 = Math.round(startC - midC);
    const sz1 = Math.max(1, Number((zMid - zStart).toFixed(2)));
    const sc2 = Math.round(midC - endC);
    const sz2 = Math.max(1, Number((zEnd - zMid).toFixed(2)));
    return (
      `{if layer_z <= ${zStart}}M104 S${Math.round(startC)}` +
      `{elsif layer_z <= ${zMid}}M104 S{int(${Math.round(startC)} - (layer_z - ${zStart}) * ${sc1} / ${sz1} + 0.5)}` +
      `{elsif layer_z >= ${zEnd}}M104 S${Math.round(endC)}` +
      `{else}M104 S{int(${Math.round(midC)} - (layer_z - ${zMid}) * ${sc2} / ${sz2} + 0.5)}{endif}`
    );
  }
  return (
    `{if layer_z <= ${zStart}}M104 S${Math.round(startC)}` +
    `{elsif layer_z >= ${zEnd}}M104 S${Math.round(endC)}` +
    `{else}M104 S{int(${Math.round(startC)} - (layer_z - ${zStart}) * ${spanC} / ${spanZ} + 0.5)}{endif}`
  );
}

/**
 * Generates Bambu/Orca compatible layer_change_gcode with smooth 1 °C M104 Z-taper.
 * Supports optional By-Object layer-0 M109 re-stabilization and per-extruder B offset.
 */
export function buildTaperTempGcode(options = {}) {
  const startC = Number(options.tempStartC ?? TAPER_VARIANT_DEFAULTS.tempStartC);
  const endC = Number(options.tempEndC ?? TAPER_VARIANT_DEFAULTS.tempEndC);
  const zStart = Number(options.rampStartZMm ?? TAPER_VARIANT_DEFAULTS.rampStartZMm);
  const zEnd = Math.max(zStart + 1, Number(options.rampEndZMm ?? TAPER_VARIANT_DEFAULTS.rampEndZMm));
  const zMid = options.tempMidZMm !== undefined ? Number(options.tempMidZMm) : TAPER_VARIANT_DEFAULTS.tempMidZMm;
  const midC = options.tempMidC !== undefined ? Number(options.tempMidC) : TAPER_VARIANT_DEFAULTS.tempMidC;
  const mainExpr = buildTempExpr(startC, endC, zStart, zEnd, zMid, midC);
  const header =
    '; layer num/total_layer_count: {layer_num+1}/[total_layer_count]\n' +
    'M73 L{layer_num+1}\n' +
    'M991 S0 P{layer_num} ;notify layer change\n';

  const hasMultiB = Number.isFinite(options.extruder1EndC);
  const resetAtL0 = Boolean(options.resetTempAtObjectStart);
  if (!hasMultiB && !resetAtL0) {
    return `${header}${mainExpr}`;
  }
  const bExpr = hasMultiB ? buildTempExpr(startC, Number(options.extruder1EndC), zStart, zEnd, zMid, midC) : mainExpr;
  if (resetAtL0 && hasMultiB) {
    return (
      `${header}{if layer_z <= 0.25 && layer_num > 0}M109 S${Math.round(startC)}\n` +
      `{elsif current_extruder == 1}${bExpr}\n` +
      `{else}${mainExpr}\n{endif}`
    );
  }
  if (hasMultiB) {
    return `${header}{if current_extruder == 1}${bExpr}\n{else}${mainExpr}\n{endif}`;
  }
  return `${header}{if layer_z <= 0.25 && layer_num > 0}M109 S${Math.round(startC)}\n{else}${mainExpr}\n{endif}`;
}

/**
 * Builds slicer overrides for progressive fan ramp, overhang fan pre-start, and M104 Z-ramp.
 */
export function resolveTaperCoolingOverrides(options = {}) {
  const cfg = { ...TAPER_VARIANT_DEFAULTS, ...(typeof options === 'object' ? options : {}) };
  return {
    fan_min_speed: [String(cfg.fanMinPct)],
    fan_max_speed: [String(cfg.fanMaxPct)],
    fan_cooling_layer_time: [String(cfg.fanStartLayerTimeSec)],
    slow_down_for_layer_cooling: ['1'],
    slow_down_layer_time: [String(cfg.fanMaxLayerTimeSec)],
    slow_down_min_speed: [String(cfg.slowDownMinSpeedMmS)],
    overhang_fan_speed: [String(cfg.overhangFanPct)],
    overhang_fan_threshold: [`${cfg.overhangThresholdPct}%`],
    pre_start_fan_time: [String(cfg.preStartFanSec)],
    close_fan_the_first_x_layers: [String(cfg.closeFanFirstXLayers)],
    additional_cooling_fan_speed: ['0'],
    reduce_fan_stop_start_freq: ['0'],
    retraction_length: [String(cfg.retractionLengthMm)],
    retract_before_wipe: [`${cfg.retractBeforeWipePct}%`],
    wipe: ['1'],
    wipe_distance: [String(cfg.wipeDistanceMm)],
    role_base_wipe_speed: String(cfg.roleBaseWipeSpeed),
    wipe_speed: String(cfg.wipeSpeedPct),
    z_hop: [String(cfg.zHopMm)],
    layer_change_gcode: buildTaperTempGcode(cfg)
  };
}

function accumulatePlanePerimeter(pos, idx, zPlanes, perimeters, wallFactor) {
  const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx[t * 3] : t * 3;
    const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
    const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
    const y0 = pos.getY(i0), y1 = pos.getY(i1), y2 = pos.getY(i2);
    const triMinY = Math.min(y0, y1, y2);
    const triMaxY = Math.max(y0, y1, y2);
    if (triMaxY - triMinY < 1e-6) continue;
    const pts = [
      [pos.getX(i0), y0, pos.getZ(i0)],
      [pos.getX(i1), y1, pos.getZ(i1)],
      [pos.getX(i2), y2, pos.getZ(i2)]
    ];
    for (let k = 0; k < zPlanes.length; k++) {
      const yp = zPlanes[k];
      if (yp < triMinY || yp >= triMaxY) continue;
      let cx0 = 0, cz0 = 0, cx1 = 0, cz1 = 0, hits = 0;
      for (let e = 0; e < 3; e++) {
        const a = pts[e], b = pts[(e + 1) % 3];
        if ((a[1] <= yp && b[1] > yp) || (b[1] <= yp && a[1] > yp)) {
          const u = (yp - a[1]) / (b[1] - a[1]);
          const ix = a[0] + (b[0] - a[0]) * u;
          const iz = a[2] + (b[2] - a[2]) * u;
          if (hits === 0) { cx0 = ix; cz0 = iz; } else { cx1 = ix; cz1 = iz; }
          hits++;
        }
      }
      if (hits >= 2) perimeters[k] += Math.hypot(cx1 - cx0, cz1 - cz0) * wallFactor;
    }
  }
}

/**
 * Estimates per-Z perimeter (mm) and layer time (s) across horizontal Z bands.
 */
export function estimateMeshLayerTimes(parts = [], meshes = [], options = {}) {
  const valid = (meshes || []).filter(m => !m?.userData?.isThermalGuide && m?.geometry?.attributes?.position?.count >= 3);
  if (valid.length === 0) return { heightMm: 0, wallSpeedMmS: 20, samples: [] };

  let minY = Infinity, maxY = -Infinity;
  valid.forEach((m) => {
    m.geometry.computeBoundingBox?.();
    const b = m.geometry.boundingBox;
    if (b) { minY = Math.min(minY, b.min.y); maxY = Math.max(maxY, b.max.y); }
  });
  const heightMm = minY < Infinity ? +(maxY - minY).toFixed(2) : 0;
  const wallSpeedMmS = Math.max(1, Number(options.wallSpeedMmS ?? 20));
  if (heightMm < 2.0) return { heightMm, wallSpeedMmS, samples: [] };

  const stepMm = Math.max(1.0, heightMm / 48);
  const zPlanes = [];
  for (let z = minY + Math.min(2.0, heightMm * 0.15); z <= maxY - 0.4; z += stepMm) zPlanes.push(z);
  if (zPlanes.length === 0) zPlanes.push((minY + maxY) * 0.5);
  else if (maxY - 0.6 > zPlanes[zPlanes.length - 1] + 0.4) zPlanes.push(maxY - 0.6);

  const perimeters = new Float64Array(zPlanes.length);
  valid.forEach((m, idx) => {
    const pIdx = m?.userData?.partIndex ?? idx;
    const part = parts?.[pIdx] || parts?.[idx];
    const isHollow = Boolean(part?.shellEnabled && part?.shellMode === 'hollow');
    const pos = m.geometry.attributes.position;
    const triIdx = m.geometry.index ? m.geometry.index.array : null;
    accumulatePlanePerimeter(pos, triIdx, zPlanes, perimeters, isHollow ? 0.5 : 1.0);
  });

  const samples = zPlanes.map((yVal, k) => {
    const perim = +perimeters[k].toFixed(2);
    return {
      zMm: +(yVal - minY).toFixed(2),
      perimeterMm: perim,
      layerTimeSec: +(perim / wallSpeedMmS).toFixed(2)
    };
  }).filter(s => s.perimeterMm > 0.1);

  return { heightMm, wallSpeedMmS, samples };
}

/**
 * Pre-Slice Taper / Layer-Time Diagnostic: warns and enables tapered cooling
 * whenever upper-Z layer time drops below 6.0 s at 0% fan.
 */
export function auditTaperCooling(parts = [], meshes = [], options = {}) {
  const profile = options.slicerProfile || 'standard';
  const defaultSpeed = profile === 'clear_pla_vase' ? 20 : (profile === 'clear_glass' ? 25 : (profile === 'lfam' ? 35 : 60));
  const speed = Number(options.wallSpeedMmS ?? defaultSpeed);
  const thresholdSec = Number(options.thresholdSec ?? TAPER_LAYER_TIME_THRESHOLD_S);
  const est = estimateMeshLayerTimes(parts, meshes, { wallSpeedMmS: speed });

  if (est.samples.length === 0 || est.heightMm < 10.0) {
    return {
      heightMm: est.heightMm,
      wallSpeedMmS: est.wallSpeedMmS,
      thresholdSec,
      minLayerTimeSec: null,
      minLayerTimeZMm: null,
      firstBelowThresholdZMm: null,
      needsTaperedCooling: false,
      autoApplied: false,
      status: 'none',
      summary: 'Taper Layer-Time Check: --',
      recommendedConfig: null,
      samples: []
    };
  }

  let minT = Infinity, minZ = 0, firstBelowZ = null;
  for (const s of est.samples) {
    if (s.layerTimeSec < minT) { minT = s.layerTimeSec; minZ = s.zMm; }
    if (firstBelowZ === null && s.layerTimeSec < thresholdSec) firstBelowZ = s.zMm;
  }
  const needs = minT < thresholdSec;
  const rampEndZMm = Math.max(10, Math.round(est.heightMm - Math.min(5, est.heightMm * 0.08)));
  const rawStartZ = firstBelowZ !== null
    ? Math.min(Math.round(est.heightMm * 0.38), Math.max(5, Math.round(firstBelowZ - 30)))
    : Math.max(5, Math.round(est.heightMm * 0.38));
  const rampStartZMm = Math.min(rawStartZ, rampEndZMm - 10);
  const tempMidZMm = Math.round(est.heightMm * 0.55);
  const fineLayerStartZMm = Math.round(est.heightMm * 0.64);
  const tier2EntryZ = Math.min(50, est.heightMm * 0.45);
  const tier2Times = est.samples.filter(s => s.zMm >= tier2EntryZ).map(s => s.layerTimeSec);
  const tier2EntryTimeSec = tier2Times.length > 0 ? Math.max(...tier2Times) : 0;
  const wideBlowerGuard = tier2EntryTimeSec > 9.0;
  const fanMinPct = wideBlowerGuard ? 16 : 0;
  const fanStartLayerTimeSec = wideBlowerGuard ? Math.max(25, Math.ceil(tier2EntryTimeSec * 1.4) + 5) : 12;
  const closeFanFirstXLayers = wideBlowerGuard ? Math.max(4, Math.min(200, Math.round((est.heightMm * 0.25) / 0.20))) : 4;

  const recommendedConfig = needs
    ? {
        tempStartC: 225, tempMidC: 214, tempMidZMm, tempEndC: 202,
        rampStartZMm, rampEndZMm, fineLayerStartZMm,
        fanMinPct, fanMaxPct: 40, fanStartLayerTimeSec, closeFanFirstXLayers,
        overhangFanPct: 35, overhangThresholdPct: 25, preStartFanSec: 0.5
      }
    : null;
  const autoApplied = needs && profile === 'clear_pla_vase';
  const minStr = `${minT.toFixed(1)}s @ Z${minZ.toFixed(0)}mm`;
  const summary = needs
    ? (autoApplied
        ? `✓ Taper Ramp Active (${minStr} < ${thresholdSec}s · 225→214→202°C · ${fanMinPct}→40% fan)`
        : `⚠ Fast Upper Layers (${minStr} < ${thresholdSec}s) · Enable Tapered Cooling`)
    : `✓ Uniform Layer Time (Min ${minStr} >= ${thresholdSec}s)`;

  return {
    heightMm: est.heightMm,
    wallSpeedMmS: est.wallSpeedMmS,
    thresholdSec,
    minLayerTimeSec: +minT.toFixed(2),
    minLayerTimeZMm: +minZ.toFixed(2),
    firstBelowThresholdZMm: firstBelowZ,
    needsTaperedCooling: needs,
    autoApplied,
    status: needs ? (autoApplied ? 'taper_auto_enabled' : 'warn_heat_soak') : 'ok',
    summary,
    recommendedConfig,
    samples: est.samples
  };
}
