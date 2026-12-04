/**
 * SKETCH3D — Per-File Manufacturing Traceability (LOT_REPORT Sidecar)
 * =====================================================================
 * Pure-JS module (zero DOM, browser + Node compatible) generating deterministic
 * RFC 4122 UUIDv5 identifiers and LOT_REPORT_<slug>_<short_uuid>.json / .md sidecars.
 */

const NAMESPACE_URL_BYTES = new Uint8Array([
  0x6b, 0xa7, 0xb8, 0x11, 0x9d, 0xad, 0x11, 0xd1,
  0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8
]);

function rol32(v, n) {
  return ((v << n) | (v >>> (32 - n))) >>> 0;
}

/**
 * Pure-JS RFC 3174 SHA-1 digest over Uint8Array (synchronous for browser + Node).
 * @param {Uint8Array} msg
 * @returns {Uint8Array}
 */
function sha1Digest(msg) {
  const bitLen = msg.length * 8;
  const padLen = ((msg.length + 8) >>> 6) + 1;
  const buf = new Uint8Array(padLen * 64);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  view.setUint32(buf.length - 8, hi >>> 0, false);
  view.setUint32(buf.length - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rol32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f = 0, k = 0;
      if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const temp = (rol32(a, 5) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = rol32(b, 30); b = a; a = temp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, h0, false); ov.setUint32(4, h1, false); ov.setUint32(8, h2, false);
  ov.setUint32(12, h3, false); ov.setUint32(16, h4, false);
  return out;
}

/**
 * Generates deterministic RFC 4122 UUIDv5 under NAMESPACE_URL matching Python uuid.uuid5.
 * @param {string} name
 * @returns {string}
 */
export function uuidv5UrlNamespace(name) {
  const nameBytes = new TextEncoder().encode(String(name));
  const payload = new Uint8Array(NAMESPACE_URL_BYTES.length + nameBytes.length);
  payload.set(NAMESPACE_URL_BYTES, 0);
  payload.set(nameBytes, NAMESPACE_URL_BYTES.length);
  const hash = sha1Digest(payload);
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Sanitizes a model name or stem into a safe filesystem slug.
 * @param {string} raw
 * @param {number} [maxLen=48]
 * @returns {string}
 */
export function slugifyLotName(raw, maxLen = 48) {
  const cleaned = String(raw || 'sketch3d-model')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/g, '');
  return cleaned || 'sketch3d_model';
}

/**
 * Computes deterministic UUIDv5 identity from source, model_id, and profile_id.
 * @param {Object} [opts]
 * @returns {Object}
 */
export function computeLotIdentity(opts = {}) {
  const source = String(opts.source || 'sketch3d').trim() || 'sketch3d';
  const modelId = String(opts.modelId || 'sketch3d_model').trim() || 'sketch3d_model';
  const profileId = String(opts.profileId || 'standard').trim() || 'standard';
  const uuidKey = `sketch3d:${source}:${modelId}:${profileId}`;
  const lotUuid = uuidv5UrlNamespace(uuidKey);
  const shortUuid = lotUuid.slice(0, 8);
  const slug = slugifyLotName(opts.slug || opts.title || modelId);
  const sourceUri = String(opts.sourceUri || `${source}:${modelId}:${profileId}`);
  return {
    lot_uuid: lotUuid,
    short_uuid: shortUuid,
    slug,
    uuid_key: uuidKey,
    source,
    model_id: modelId,
    profile_id: profileId,
    source_uri: sourceUri
  };
}

/**
 * Returns deterministic LOT_REPORT_<slug>_<short_uuid>.json and .md sidecar filenames.
 * @param {string} slug
 * @param {string} lotUuid
 * @returns {{ jsonFilename: string, mdFilename: string }}
 */
export function getLotReportFilenames(slug, lotUuid) {
  const safeSlug = slugifyLotName(slug);
  const shortId = String(lotUuid || '00000000').slice(0, 8);
  return {
    jsonFilename: `LOT_REPORT_${safeSlug}_${shortId}.json`,
    mdFilename: `LOT_REPORT_${safeSlug}_${shortId}.md`
  };
}

function firstVal(val) {
  return Array.isArray(val) ? val[0] : val;
}

function numOrNull(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function resolveMinWallMm(parts = [], projectSettings = {}) {
  const candidates = [];
  for (const p of parts || []) {
    if (p?.shellEnabled) {
      const sh = Number(p.shellThickness ?? p.wallThicknessMm);
      if (Number.isFinite(sh) && sh > 0) candidates.push(sh);
    }
  }
  const outerW = Number(firstVal(projectSettings?.outer_wall_line_width) ?? firstVal(projectSettings?.line_width));
  const loops = Math.max(1, Number(firstVal(projectSettings?.wall_loops) ?? 1));
  if (Number.isFinite(outerW) && outerW > 0) candidates.push(+(outerW * loops).toFixed(3));
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

function buildGeometryDfam(parts, ps, manifold, overhang, bedContact, taper) {
  const openEdges = manifold?.openEdges ?? 0;
  const nonManifold = manifold?.nonManifoldEdges ?? 0;
  const triCount = manifold?.triangleCount ?? 0;
  const watertight = manifold?.isWatertight ?? (openEdges === 0 && nonManifold === 0 && triCount > 0);
  const maxOverhangDeg = overhang?.maxOverhangDeg ?? 0;
  const supportFree = overhang?.supportFree ?? (maxOverhangDeg <= 45.05);
  let verdict = 'PASS';
  if (triCount === 0) verdict = 'PENDING';
  else if (!watertight || nonManifold > 0 || !supportFree) verdict = 'FAIL';
  else if (bedContact?.isLowContact) verdict = 'WARN';

  const isSpiral = String(firstVal(ps.spiral_mode) ?? '0') === '1';
  const maxContours = isSpiral ? 1 : Math.max(1, parts.length);
  return {
    verdict,
    manifold: {
      is_watertight: watertight,
      open_edges: openEdges,
      non_manifold_edges: nonManifold,
      triangle_count: triCount,
      volume_mm3: manifold?.volumeMm3 ?? null
    },
    max_overhang_deg: maxOverhangDeg,
    support_free: supportFree,
    min_wall_mm: resolveMinWallMm(parts, ps),
    contours_per_z: {
      max_contours_per_z: maxContours,
      is_spiral_valid: isSpiral && maxContours === 1,
      sample_count: Array.isArray(taper?.samples) ? taper.samples.length : 0
    },
    bed_contact: bedContact || null
  };
}

function buildThermalCoolingProfile(ps, taper) {
  const tStart = numOrNull(firstVal(ps.nozzle_temperature));
  const tEnd = taper?.autoApplied ? numOrNull(taper?.recommendedConfig?.tempEndC) : tStart;
  return {
    nozzle_temp_c: tStart,
    nozzle_temp_initial_layer_c: numOrNull(firstVal(ps.nozzle_temperature_initial_layer)) ?? tStart,
    bed_temp_c: numOrNull(firstVal(ps.textured_plate_temp)) ?? numOrNull(firstVal(ps.bed_temperature)),
    m104_curve: {
      min_c: tEnd,
      max_c: tStart,
      ramp_active: Boolean(taper?.autoApplied || ps.layer_change_gcode),
      ramp_start_z_mm: taper?.autoApplied ? (taper?.recommendedConfig?.rampStartZMm ?? null) : null,
      ramp_end_z_mm: taper?.autoApplied ? (taper?.recommendedConfig?.rampEndZMm ?? null) : null,
      has_layer_change_gcode: Boolean(ps.layer_change_gcode)
    },
    m106_curve: {
      min_pct: numOrNull(firstVal(ps.fan_min_speed)),
      max_pct: numOrNull(firstVal(ps.fan_max_speed)),
      fan_cooling_layer_time_s: numOrNull(firstVal(ps.fan_cooling_layer_time)),
      close_fan_first_x_layers: numOrNull(firstVal(ps.close_fan_the_first_x_layers)),
      overhang_fan_speed_pct: numOrNull(firstVal(ps.overhang_fan_speed)),
      overhang_fan_threshold: firstVal(ps.overhang_fan_threshold) ?? null
    },
    layer_time_floor_s: taper?.minLayerTimeSec ?? null,
    first_below_6s_z_mm: taper?.firstBelowThresholdZMm ?? null,
    needs_tapered_cooling: Boolean(taper?.needsTaperedCooling)
  };
}

/**
 * Builds canonical LOT_REPORT schema payload for a SKETCH3D .3MF export.
 * @param {Object} [opts]
 * @returns {Object}
 */
export function buildLotReport(opts = {}) {
  const parts = Array.isArray(opts.parts) ? opts.parts : [];
  const ps = opts.projectSettings || {};
  const taper = opts.taperAudit || null;
  const profileId = opts.profileId || opts.slicerProfile || 'standard';
  const fallbackModel = parts.map(p => p?.name || p?.id).filter(Boolean).join('_') || 'sketch3d_model';
  const identity = computeLotIdentity({
    source: opts.source || 'sketch3d',
    modelId: opts.modelId || slugifyLotName(fallbackModel),
    profileId,
    sourceUri: opts.sourceUri,
    title: opts.title || opts.modelId || fallbackModel
  });

  return {
    schema_version: '1.0.0',
    lot_uuid: identity.lot_uuid,
    short_uuid: identity.short_uuid,
    slug: identity.slug,
    uuid_key: identity.uuid_key,
    source_uri: identity.source_uri,
    provenance: {
      source: identity.source,
      model_id: identity.model_id,
      profile_id: identity.profile_id,
      slicer_target: opts.slicerTarget || ps.slicer_target || 'bambu_studio',
      printer_profile: opts.printerProfile || ps.printer_profile || 'bambu_a1',
      slicer_profile: opts.slicerProfile || profileId,
      scale_mode: opts.scaleMode || 'full'
    },
    geometry_dfam: buildGeometryDfam(parts, ps, opts.manifoldReport, opts.overhangReport, opts.bedContactReport, taper),
    thermal_cooling_profile: buildThermalCoolingProfile(ps, taper),
    orcaslicer_gcode_audit: opts.orcaslicerGcodeAudit || {
      status: 'not_sliced',
      slicer: null,
      verdict: 'PENDING',
      print_time_s: null,
      grams: null,
      retracts: null,
      support_count: null
    },
    physical_outcome: {
      tier_1_lux_transmittance: null,
      tier_2_lux_transmittance: null,
      capture_4shot_id: null,
      vision_judge_score_0_10: null,
      print_status: 'pending',
      notes: ''
    }
  };
}

/**
 * Renders a concise, structured LOT_REPORT Markdown sidecar.
 * @param {Object} report
 * @returns {string}
 */
export function renderLotReportMarkdown(report) {
  const g = report.geometry_dfam || {};
  const m = g.manifold || {};
  const t = report.thermal_cooling_profile || {};
  const o = report.orcaslicer_gcode_audit || {};
  const p = report.physical_outcome || {};
  const m104 = t.m104_curve || {};
  const m106 = t.m106_curve || {};
  return [
    `# LOT REPORT — \`${report.slug}\` (\`${report.short_uuid}\`)`,
    '',
    `- **Lot UUID:** \`${report.lot_uuid}\``,
    `- **UUIDv5 Key:** \`${report.uuid_key}\``,
    `- **Source URI:** \`${report.source_uri}\``,
    `- **Printer / Slicer / Profile:** \`${report.provenance?.printer_profile}\` · \`${report.provenance?.slicer_target}\` · \`${report.provenance?.slicer_profile}\``,
    '',
    '## 1. Geometry & DFAM',
    `- **Verdict:** \`${g.verdict}\``,
    `- **Watertight / Open / Non-Manifold:** \`${m.is_watertight}\` (open=${m.open_edges}, non_manifold=${m.non_manifold_edges}, tris=${m.triangle_count})`,
    `- **Max Overhang:** \`${g.max_overhang_deg}°\` (support-free: \`${g.support_free}\`)`,
    `- **Min Wall:** \`${g.min_wall_mm ?? 'n/a'} mm\``,
    `- **Max Contours / Z:** \`${g.contours_per_z?.max_contours_per_z ?? 'n/a'}\` (spiral valid: \`${g.contours_per_z?.is_spiral_valid}\`)`,
    '',
    '## 2. Thermal & Cooling Profile',
    `- **M104 Nozzle Trajectory:** \`${m104.min_c ?? 'n/a'}..${m104.max_c ?? 'n/a'} °C\` (ramp active: \`${m104.ramp_active}\`)`,
    `- **M106 Fan Curve:** \`${m106.min_pct ?? 'n/a'}..${m106.max_pct ?? 'n/a'}%\` (layer_time=${m106.fan_cooling_layer_time_s ?? 'n/a'}s, close_first=${m106.close_fan_first_x_layers ?? 'n/a'})`,
    `- **Layer-Time Floor:** \`${t.layer_time_floor_s ?? 'n/a'} s\` (first <6s Z=${t.first_below_6s_z_mm ?? 'none'})`,
    '',
    '## 3. OrcaSlicer G-Code Audit',
    `- **Status / Verdict:** \`${o.status}\` / \`${o.verdict}\``,
    `- **Print Time (s):** \`${o.print_time_s ?? 'pending'}\` | **Grams:** \`${o.grams ?? 'pending'}\``,
    `- **Retracts:** \`${o.retracts ?? 'pending'}\` | **Support Count:** \`${o.support_count ?? 'pending'}\``,
    '',
    '## 4. Physical Outcome Template',
    `- **Tier 1 Lux Transmittance:** \`${p.tier_1_lux_transmittance ?? ''}\``,
    `- **Tier 2 Lux Transmittance:** \`${p.tier_2_lux_transmittance ?? ''}\``,
    `- **4-Shot Capture ID:** \`${p.capture_4shot_id ?? ''}\``,
    `- **Vision Judge Score (0-10):** \`${p.vision_judge_score_0_10 ?? ''}\``,
    ''
  ].join('\n');
}
