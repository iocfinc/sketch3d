/**
 * SKETCH3D — Unified Bambu Studio & OrcaSlicer Multi-Object .3MF Exporter
 * =========================================================================
 * Client-side uncompressed ZIP writer with embedded Bambu Studio / OrcaSlicer print profiles:
 * 1. Vase Mode (PLA): 0.65mm outer wall, 0.20mm layer, spiral vase, 100% fan, 60mm/s
 * 2. Clear Glass Vase (Translucent PLA): 0.60mm classic wall, 0.20mm layer, spiral vase, 20mm/s, 1000mm/s² accel, 225°C, 0% fan
 * 3. Basket-Weave Arachne (Open-Aperture): Arachne wall generator, 2 loops, 0.42mm width, overhang speed control
 * 4. Clear Glass Look (Translucent PETG / PLA): 0% fan, 25mm/s speed, 1.05 flow, 100% aligned rectilinear
 * 5. LFAM Wide-Bead (0.8mm Nozzle): 1.20mm outer wall, 0.40mm layer, 35mm/s speed
 *
 * Centers all meshes at Bambu Lab A1 build plate center (X=128, Y=128, Z=0).
 */

import { getExportFilename } from '../geometry/testScale.js';
import {
  normalizePrinterId,
  normalizeSlicerTarget,
  getPrinterProfile,
  getSlicerTargetInfo,
  buildSlicerProjectSettings
} from './printerProfile.js';
import {
  computeThreeMFItemPlacements,
  buildAmsSlotMetadata,
  buildModelSettingsXml,
  buildLayerConfigRangesXml,
  isPartOpenBottom
} from './threemfLayout.js';
import { auditTaperCooling } from './taperCoolingAudit.js';
import { computeCRC32, buildZipBuffer } from './zipBuilder.js';
import {
  extractPrintableTriangles,
  checkManifoldEdges,
  analyzeBedContact,
  analyzeMeshOverhangs
} from './stlExporter.js';
import { buildLotReport, renderLotReportMarkdown, getLotReportFilenames } from './lotReport.js';

export { computeCRC32, buildZipBuffer };

export const DRYING_NOTIFICATION =
  'Dry Translucent PETG 65°C / 6–8h or Clear PLA 55°C / 4–6h before printing to prevent moisture frosting';

function getSlicerApplication(slicerTarget = 'bambu_studio') {
  return getSlicerTargetInfo(slicerTarget).application;
}

function resolveMaterialTag(part) {
  if (part?.materialTag === 'clear' || part?.materialTag === 'opaque') {
    return part.materialTag;
  }
  return part?.shellMode === 'vase_proxy' || part?.color === '#73E6F1' ? 'clear' : 'opaque';
}

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const TEXTURE_FIDELITY_MAP = {
  'open-weave': {
    mode: 'mesh_and_toolpath',
    label: 'Mesh + Toolpath',
    recommendedProfile: 'basket_weave_arachne'
  },
  'perforated-weave': {
    mode: 'mesh_and_toolpath',
    label: 'Mesh + Toolpath',
    recommendedProfile: 'basket_weave_arachne'
  },
  'lfam-rib': {
    mode: 'toolpath_only',
    label: 'Toolpath-Only',
    recommendedProfile: 'lfam'
  },
  none: {
    mode: 'base',
    label: 'Base Geometry',
    recommendedProfile: 'vase'
  }
};

/**
 * Returns Stage 4 texture execution fidelity metadata and recommended slicer profile.
 * @param {string} [pattern='none']
 * @returns {{ mode: 'mesh_and_toolpath'|'toolpath_only'|'base', label: string, recommendedProfile: 'basket_weave_arachne'|'vase'|'lfam' }}
 */
export function getTextureFidelityMetadata(pattern = 'none') {
  const key = pattern || 'none';
  if (TEXTURE_FIDELITY_MAP[key]) {
    return { ...TEXTURE_FIDELITY_MAP[key] };
  }
  return {
    mode: 'mesh_and_toolpath',
    label: 'Mesh + Toolpath',
    recommendedProfile: 'vase'
  };
}

/**
 * Resolves effective slicer profile, upgrading default 'vase'/'auto' to 'basket_weave_arachne'
 * when any part uses an open-aperture weave texture.
 * @param {Array<Object>} parts
 * @param {string} [requestedProfile='vase']
 * @returns {string}
 */
export function resolveAutoSlicerProfile(parts, requestedProfile = 'auto') {
  const list = Array.isArray(parts) ? parts : [];
  const hasOpenWeave = list.some(
    p => p?.texturePattern === 'open-weave' || p?.texturePattern === 'perforated-weave'
  );
  if (requestedProfile && requestedProfile !== 'auto') {
    if (hasOpenWeave && requestedProfile === 'vase') return 'basket_weave_arachne';
    return requestedProfile;
  }
  if (hasOpenWeave) return 'basket_weave_arachne';
  if (list.some(p => p?.texturePattern === 'lfam-rib')) return 'lfam';
  if (list.some(p => p?.shellEnabled && p?.shellMode === 'vase_proxy')) return 'vase';
  const hasHollow = list.some(p => p?.shellEnabled && p?.shellMode !== 'vase_proxy');
  if (hasHollow) {
    const multiWall = list.some(p => p?.shellEnabled && (Number(p.shellThickness || 1.2) > 1.0 || p.intent === 'lampshade'));
    return multiWall ? 'multi_perimeter' : 'vase';
  }
  return 'standard';
}

/**
 * Returns slicer profile configuration for Bambu Studio or OrcaSlicer.
 * @param {string} [profile='standard']
 * @param {string} [slicerTarget='bambu_studio']
 * @param {string} [printerId='bambu_a1']
 * @returns {Object}
 */
export function getSlicerProfileSettings(profile = 'standard', slicerTarget = 'bambu_studio', printerId = 'bambu_a1', options = {}) {
  return buildSlicerProjectSettings(profile, slicerTarget, printerId, options);
}

/**
 * Builds 3MF model XML and centered or un-nested mesh coordinates at active printer bed (Z=0).
 * @param {Array<Object>} parts
 * @param {Array<THREE.Mesh>} meshes
 * @param {string} [slicerTarget='bambu_studio']
 * @param {string} [printerId='bambu_a1']
 * @param {Object} [options]
 * @returns {string} XML content for 3D/3dmodel.model
 */
export function build3DModelXml(parts, meshes, slicerTarget = 'bambu_studio', printerId = 'bambu_a1', options = {}) {
  const slicerApp = getSlicerApplication(slicerTarget);
  const printer = getPrinterProfile(printerId);
  const unnestShells = Boolean(options?.unnestShells);

  let minZ = Infinity;
  const meshData = [];

  (meshes || []).forEach((m, idx) => {
    if (!m.geometry) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const pos = g.attributes.position;
    const count = pos.count;
    const tris = [];
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity, bMinZ = Infinity;

    for (let i = 0; i < count; i += 3) {
      const p1 = { x: pos.getX(i), y: -pos.getZ(i), z: pos.getY(i) };
      const p2 = { x: pos.getX(i + 1), y: -pos.getZ(i + 1), z: pos.getY(i + 1) };
      const p3 = { x: pos.getX(i + 2), y: -pos.getZ(i + 2), z: pos.getY(i + 2) };
      if (Number.isNaN(p1.x) || Number.isNaN(p2.x) || Number.isNaN(p3.x)) continue;

      bMinX = Math.min(bMinX, p1.x, p2.x, p3.x); bMaxX = Math.max(bMaxX, p1.x, p2.x, p3.x);
      bMinY = Math.min(bMinY, p1.y, p2.y, p3.y); bMaxY = Math.max(bMaxY, p1.y, p2.y, p3.y);
      bMinZ = Math.min(bMinZ, p1.z, p2.z, p3.z);
      minZ = Math.min(minZ, p1.z, p2.z, p3.z);
      tris.push([p1, p2, p3]);
    }

    g.dispose();
    const pIdx = m?.userData?.partIndex ?? idx;
    meshData.push({
      id: idx + 1,
      name: parts?.[pIdx]?.name || parts?.[idx]?.name || `Part ${idx + 1}`,
      tris,
      minZ: bMinZ < Infinity ? bMinZ : 0,
      bounds: { minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY }
    });
  });

  const groundZ = minZ !== Infinity ? minZ : 0;
  const placements = computeThreeMFItemPlacements(meshData.map(d => d.bounds), printer, unnestShells);

  let objectsXml = '';
  let buildItemsXml = '';

  meshData.forEach((item, idx) => {
    let verticesXml = '';
    let trianglesXml = '';
    const vMap = new Map();
    let vCount = 0;
    const pl = placements[idx] || { tx: printer.bedCenter.x, ty: printer.bedCenter.y, tz: 0 };
    const zBase = unnestShells ? item.minZ : groundZ;

    const fmtCoord = (v) => (Math.abs(v) < 0.0005 ? '0.000' : v.toFixed(3));
    const addVert = (pt) => {
      const x = fmtCoord(pt.x), y = fmtCoord(pt.y), z = fmtCoord(pt.z - zBase);
      const key = `${x}|${y}|${z}`;
      let vIdx = vMap.get(key);
      if (vIdx === undefined) {
        vIdx = vCount++;
        vMap.set(key, vIdx);
        verticesXml += `        <vertex x="${x}" y="${y}" z="${z}"/>\n`;
      }
      return vIdx;
    };

    item.tris.forEach(([p1, p2, p3]) => {
      const i1 = addVert(p1), i2 = addVert(p2), i3 = addVert(p3);
      if (i1 !== i2 && i2 !== i3 && i1 !== i3) {
        trianglesXml += `        <triangle v1="${i1}" v2="${i2}" v3="${i3}"/>\n`;
      }
    });

    objectsXml += `    <object id="${item.id}" type="model" name="${escapeXmlAttr(item.name)}">\n` +
      `      <mesh>\n` +
      `        <vertices>\n${verticesXml}        </vertices>\n` +
      `        <triangles>\n${trianglesXml}        </triangles>\n` +
      `      </mesh>\n` +
      `    </object>\n`;

    const xf = `1 0 0 0 1 0 0 0 1 ${pl.tx.toFixed(3)} ${pl.ty.toFixed(3)} 0.000`;
    buildItemsXml += `    <item objectid="${item.id}" transform="${xf}"/>\n`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n` +
    `  <metadata name="Application">SKETCH3D A1 Studio</metadata>\n` +
    `  <metadata name="SlicerTarget">${slicerApp}</metadata>\n` +
    `  <metadata name="PrinterProfile">${escapeXmlAttr(printer.id)}</metadata>\n` +
    `  <metadata name="PrinterModel">${escapeXmlAttr(printer.name)}</metadata>\n` +
    `  <resources>\n${objectsXml}  </resources>\n` +
    `  <build>\n${buildItemsXml}  </build>\n` +
    `</model>\n`;
}

function countNonManifoldEdges(triangles) {
  const counts = new Map();
  const vk = v => `${Math.round(v.x * 100)},${Math.round(v.y * 100)},${Math.round(v.z * 100)}`;
  for (const t of triangles) {
    for (const [u, w] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
      const a = vk(u), b = vk(w);
      const ek = a < b ? `${a}|${b}` : `${b}|${a}`;
      counts.set(ek, (counts.get(ek) || 0) + 1);
    }
  }
  let nonManifold = 0;
  counts.forEach(c => { if (c > 2) nonManifold++; });
  return nonManifold;
}

function buildMeshDfamSnapshot(meshes) {
  if (!Array.isArray(meshes) || meshes.length === 0) {
    return { manifoldReport: null, bedContactReport: null, overhangReport: null };
  }
  const { triangles } = extractPrintableTriangles(meshes);
  const openEdges = checkManifoldEdges(triangles);
  const nonManifoldEdges = countNonManifoldEdges(triangles);
  return {
    manifoldReport: {
      openEdges,
      nonManifoldEdges,
      isWatertight: openEdges === 0 && nonManifoldEdges === 0 && triangles.length > 0,
      triangleCount: triangles.length
    },
    bedContactReport: analyzeBedContact(meshes),
    overhangReport: analyzeMeshOverhangs(meshes)
  };
}

function triggerTextDownload(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function prepareThreeMFArchive(parts, meshes, slicerProfile = 'vase', slicerTarget = 'bambu_studio', printerId = 'bambu_a1', options = {}) {
  const target = normalizeSlicerTarget(slicerTarget);
  const slicerApplication = getSlicerApplication(target);
  const printer = getPrinterProfile(printerId);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n` +
    `  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n` +
    `  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n` +
    `  <Default Extension="config" ContentType="text/plain"/>\n` +
    `</Types>\n`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n` +
    `  <Relationship Target="/3D/3dmodel.model" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n` +
    `</Relationships>\n`;

  const effectiveProfile = resolveAutoSlicerProfile(parts, slicerProfile);
  const modelXml = build3DModelXml(parts, meshes, target, printer.id, options);
  const partList = Array.isArray(parts) ? parts : [];
  const allOpenBottom = partList.length > 0 && partList.every(isPartOpenBottom);
  const globalOpenBottom = options?.openBottom ?? allOpenBottom;
  const { filamentTypes, filamentMaterialTags } = buildAmsSlotMetadata(partList, resolveMaterialTag);
  const taperAudit = options?.taperCooling === false
    ? null
    : auditTaperCooling(partList, meshes, { slicerProfile: effectiveProfile });
  const effectiveTaperCooling = options?.taperCooling !== undefined
    ? options.taperCooling
    : (effectiveProfile === 'clear_pla_vase' && taperAudit?.needsTaperedCooling ? taperAudit.recommendedConfig : false);
  const projectSettings = getSlicerProfileSettings(effectiveProfile, target, printer.id, {
    brimEnabled: options?.brimEnabled,
    brimWidthMm: options?.brimWidthMm,
    lineWidthMm: options?.lineWidthMm,
    wallGenerator: options?.wallGenerator, wallLoops: options?.wallLoops,
    sparseInfillDensity: options?.sparseInfillDensity, sparseInfillPattern: options?.sparseInfillPattern,
    openBottom: globalOpenBottom,
    taperCooling: effectiveTaperCooling,
    filamentTypes,
    filamentMaterialTags,
    filamentSettingsIds: options?.filamentSettingsIds
  });
  const modelSettingsXml = buildModelSettingsXml(partList, { openBottom: options?.openBottom });
  const defaultRanges = (effectiveProfile === 'clear_pla_vase' && effectiveTaperCooling && taperAudit?.heightMm >= 60 && options?.fineUpperLayers !== false)
    ? [{ objectId: 1, minZ: taperAudit.recommendedConfig?.fineLayerStartZMm ?? Math.round(taperAudit.heightMm * 0.64), maxZ: Math.ceil(taperAudit.heightMm), layerHeight: 0.12 }]
    : [];
  const layerRangesXml = buildLayerConfigRangesXml(options?.layerConfigRanges ?? defaultRanges);
  const dfamSnap = options?.lotReport ? null : buildMeshDfamSnapshot(meshes);
  const lotReport = options?.lotReport || buildLotReport({
    parts: partList,
    meshes,
    projectSettings,
    taperAudit,
    manifoldReport: dfamSnap?.manifoldReport,
    bedContactReport: dfamSnap?.bedContactReport,
    overhangReport: dfamSnap?.overhangReport,
    slicerProfile: effectiveProfile,
    slicerTarget: target,
    printerProfile: printer.id,
    scaleMode: options?.scaleMode || 'full',
    modelId: options?.modelId,
    sourceUri: options?.sourceUri
  });
  const modelSummary = {
    version: '1.0.0', lotUuid: lotReport.lot_uuid, sourceUri: lotReport.source_uri,
    slicerTarget: target, slicerApplication,
    printerProfile: printer.id, printerModel: printer.name,
    unnestShells: Boolean(options?.unnestShells), openBottomGlobal: Boolean(globalOpenBottom),
    taperCoolingAudit: taperAudit ? {
      needsTaperedCooling: taperAudit.needsTaperedCooling,
      autoApplied: Boolean(effectiveTaperCooling),
      minLayerTimeSec: taperAudit.minLayerTimeSec,
      minLayerTimeZMm: taperAudit.minLayerTimeZMm,
      firstBelowThresholdZMm: taperAudit.firstBelowThresholdZMm,
      summary: taperAudit.summary
    } : null,
    objects: partList.map((p, i) => ({
      id: i + 1, name: p?.name || `Part ${i + 1}`, materialTag: resolveMaterialTag(p),
      polymer: String(p?.polymer || 'PLA').toUpperCase(),
      openBottom: options?.openBottom ?? isPartOpenBottom(p),
      extruder: Math.max(1, Math.min(4, Math.round(Number(p?.amsSlot ?? (i + 1)))))
    }))
  };

  const files = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: '3D/3dmodel.model', data: modelXml },
    { name: 'Metadata/project_settings.config', data: JSON.stringify(projectSettings, null, 2) },
    { name: 'Metadata/model_settings.config', data: modelSettingsXml },
    { name: 'Metadata/sketch3d_model.config', data: JSON.stringify(modelSummary, null, 2) },
    { name: 'Metadata/sketch3d_lot_report.config', data: JSON.stringify(lotReport, null, 2) }
  ];
  if (layerRangesXml) files.push({ name: 'Metadata/layer_config_ranges.xml', data: layerRangesXml });

  return { files, lotReport, effectiveProfile, printer, target };
}

/**
 * Generates binary .3mf archive buffer.
 * @param {Array<Object>} parts
 * @param {Array<THREE.Mesh>} meshes
 * @param {string} [slicerProfile='vase'] 'vase' | 'clear_pla_vase' | 'basket_weave_arachne' | 'clear_glass' | 'lfam'
 * @param {string} [slicerTarget='bambu_studio'] 'bambu_studio' | 'orcaslicer'
 * @param {string} [printerId='bambu_a1']
 * @param {Object} [options={}]
 * @returns {ArrayBuffer}
 */
export function buildThreeMFBuffer(parts, meshes, slicerProfile = 'vase', slicerTarget = 'bambu_studio', printerId = 'bambu_a1', options = {}) {
  const { files } = prepareThreeMFArchive(parts, meshes, slicerProfile, slicerTarget, printerId, options);
  return buildZipBuffer(files);
}

/**
 * Triggers client-side browser download for a .3mf file.
 * @param {ArrayBuffer} buffer
 * @param {string} filename
 */
export function downloadThreeMF(buffer, filename = 'sketch3d_bambu_a1.3mf') {
  const blob = new Blob([buffer], { type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * High-level .3MF export action coordinator with LOT_REPORT sidecar + drying advisory toast.
 * @param {Array<Object>} parts
 * @param {THREE.Group} partsGroup
 * @param {string} [slicerProfile='vase']
 * @param {string} [scaleMode='full']
 * @param {Function} [showToast=console.log]
 * @param {string} [slicerTarget='bambu_studio']
 * @param {string} [printerId='bambu_a1']
 */
export function exportThreeMFFile(
  parts,
  partsGroup,
  slicerProfile = 'vase',
  scaleMode = 'full',
  showToast = console.log,
  slicerTarget = 'bambu_studio',
  printerId = 'bambu_a1',
  options = {}
) {
  const meshes = partsGroup.children.filter(c => c.isMesh && !c.userData?.isThermalGuide);
  if (meshes.length === 0) {
    showToast('Draw a closed shape first!');
    return null;
  }

  const target = normalizeSlicerTarget(slicerTarget);
  const targetLabel = getSlicerTargetInfo(target).label;
  const printer = getPrinterProfile(printerId);
  const effectiveProfile = resolveAutoSlicerProfile(parts, slicerProfile);
  let baseFilename = getExportFilename(printer.exportFilePrefix, scaleMode);
  if (baseFilename.endsWith('.stl')) {
    baseFilename = baseFilename.slice(0, -4);
  }
  const filename = `${baseFilename}.3mf`;
  const archive = prepareThreeMFArchive(parts, meshes, effectiveProfile, target, printer.id, {
    ...options,
    scaleMode,
    modelId: options?.modelId || baseFilename,
    sourceUri: options?.sourceUri || `sketch3d:${baseFilename}:${effectiveProfile}`
  });
  const { lotReport, files } = archive;
  const sidecars = getLotReportFilenames(lotReport.slug, lotReport.lot_uuid);
  const buffer = buildZipBuffer(files);

  if (options?.emitSidecars !== false) {
    triggerTextDownload(JSON.stringify(lotReport, null, 2), sidecars.jsonFilename, 'application/json');
    triggerTextDownload(renderLotReportMarkdown(lotReport), sidecars.mdFilename, 'text/markdown');
  }
  downloadThreeMF(buffer, filename);

  if (effectiveProfile === 'clear_glass' || effectiveProfile === 'clear_pla_vase') {
    showToast(`Exported ${filename} (${targetLabel} · ${printer.shortLabel} · Lot ${lotReport.short_uuid})! ${DRYING_NOTIFICATION}`);
  } else {
    showToast(`Exported ${filename} (${targetLabel} · ${printer.shortLabel} · Lot ${lotReport.short_uuid}): ${meshes.length} object${meshes.length > 1 ? 's' : ''} (${effectiveProfile.toUpperCase()})`);
  }
  return { filename, lotReport, sidecars };
}
