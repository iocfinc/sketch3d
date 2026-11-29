/**
 * SKETCH3D — Scaled Test-Print & Tactile Swatch Engine
 * ====================================================
 * Implements 4-tier fabrication verification:
 * 1. full (100%): Native 1:1 dimensions
 * 2. mini (40% Mini Proof): Outer X/Y/Z 0.40×, re-shelled with >= 1.2mm wall,
 *    decoupled relief A >= 0.65 mm, safe finial radius guard >= 2.5mm
 * 3. half (50% Proof): Outer X/Y/Z 0.50×, re-shelled with >= 1.2mm wall,
 *    decoupled relief A >= 0.65 mm, safe finial radius guard >= 2.5mm
 * 4. swatch (35mm Swatch): 35mm tall ring at unscaled 1:1 texture amplitude
 */

export const SCALE_MODES = {
  FULL: 'full',
  MINI: 'mini',
  HALF: 'half',
  SWATCH: 'swatch'
};

export const MIN_PROOF_WALL_MM = 1.2;
export const MIN_PROOF_TIP_R_MM = 2.5;

export function resolveProofScaleFactor(scaleModeOrFactor = 'full') {
  if (typeof scaleModeOrFactor === 'number' && Number.isFinite(scaleModeOrFactor)) {
    return Math.max(0.2, Math.min(1.0, scaleModeOrFactor));
  }
  if (scaleModeOrFactor === 'mini') return 0.40;
  if (scaleModeOrFactor === 'half' || scaleModeOrFactor === '50pct') return 0.50;
  return 1.0;
}

/**
 * Returns decoupled texture and minimum wall parameters adjusted for test scale mode.
 * @param {Object} part
 * @param {string|number} scaleMode 'full' | 'mini' | 'half' | 'swatch' | number
 * @returns {{ scaleFactor: number, textureDepth: number, textureFreq: number, shellThickness: number }}
 */
export function getTestScaleParameters(part, scaleMode = 'full') {
  const baseDepth = part?.textureDepth ?? 0.8;
  const baseFreq = part?.textureFreq ?? 24;
  const baseShell = Number(part?.shellThickness || 1.2);
  const scaleFactor = resolveProofScaleFactor(scaleMode);

  if (scaleFactor < 0.999) {
    const depthMul = scaleFactor <= 0.42 ? 0.8 : 0.85;
    const freqMul = scaleFactor <= 0.42 ? 0.6 : 0.7;
    return {
      scaleFactor,
      // Decoupled tactile relief: never scale below 0.65 mm for a 0.4mm nozzle
      textureDepth: Math.max(0.65, baseDepth * depthMul),
      textureFreq: Math.max(8, Math.round(baseFreq * freqMul)),
      shellThickness: Math.max(MIN_PROOF_WALL_MM, baseShell)
    };
  }

  return {
    scaleFactor: 1.0,
    textureDepth: baseDepth,
    textureFreq: baseFreq,
    shellThickness: baseShell
  };
}

function scalePt(pt, s) {
  return { x: +(pt.x * s).toFixed(3), y: +(pt.y * s).toFixed(3) };
}

/**
 * Scales a parametric part definition for 40%/50% proof printing while preserving
 * printable >= 1.2mm shell walls, >= 2.5mm finial tip radius, and decoupled texture relief.
 * @param {Object} part
 * @param {string|number} [scaleModeOrFactor='full']
 * @returns {Object}
 */
export function createScaledProofPart(part, scaleModeOrFactor = 'full') {
  const s = resolveProofScaleFactor(scaleModeOrFactor);
  if (!part || s >= 0.999) return part;

  const params = getTestScaleParameters(part, scaleModeOrFactor);
  let points = (part.points || []).map(pt => scalePt(pt, s));
  const bezierNodes = (part.bezierNodes || []).map(nd => ({
    ...nd,
    x: +(nd.x * s).toFixed(3),
    y: +(nd.y * s).toFixed(3),
    ...(nd.cpIn ? { cpIn: scalePt(nd.cpIn, s) } : {}),
    ...(nd.cpOut ? { cpOut: scalePt(nd.cpOut, s) } : {})
  }));

  // Safe tip guard for tapered revolved finials on scaled proof prints
  if (part.type === 'revolve' && !part.isClosed && !(Number(part.topVentMm || 0) > 0.5) && points.length >= 2) {
    const maxR = Math.max(...points.map(p => Math.abs(p.x)));
    const topIdx = points[points.length - 1].y <= points[0].y ? points.length - 1 : 0;
    const topR = Math.abs(points[topIdx].x);
    if (maxR >= 7.5 && topR < maxR * 0.45 && topR < MIN_PROOF_TIP_R_MM) {
      const tipGuard = Math.min(maxR * 0.45, MIN_PROOF_TIP_R_MM);
      const minY = Math.min(...points.map(p => p.y));
      const maxY = Math.max(...points.map(p => p.y));
      const span = Math.max(1, maxY - minY);
      points = points.map(p => {
        const isTopZone = (topIdx === points.length - 1 ? p.y <= minY + span * 0.35 : p.y >= maxY - span * 0.35);
        return isTopZone && Math.abs(p.x) < tipGuard ? { ...p, x: +(Math.sign(p.x || 1) * tipGuard).toFixed(3) } : p;
      });
    }
  }

  const hasTex = part.texturePattern && part.texturePattern !== 'none';
  return {
    ...part,
    points,
    bezierNodes,
    holes: (part.holes || []).map(h => ({ x: +(h.x * s).toFixed(3), y: +(h.y * s).toFixed(3), r: Math.max(0.4, +(h.r * s).toFixed(3)) })),
    standoffs: (part.standoffs || []).map(st => scalePt(st, s)),
    cutouts: (part.cutouts || []).map(poly => poly.map(pt => scalePt(pt, s))),
    baseZ: +((part.baseZ || 0) * s).toFixed(3),
    extrudeHeight: Math.max(1, +((part.extrudeHeight || 8) * s).toFixed(3)),
    cornerRadius: Math.max(0, +((part.cornerRadius || 0) * s).toFixed(3)),
    bevelSize: Math.max(0, +((part.bevelSize || 0) * s).toFixed(3)),
    baseMountDiameterMm: part.baseMountDiameterMm ? +(part.baseMountDiameterMm * s).toFixed(3) : 0,
    topVentMm: part.topVentMm ? +(part.topVentMm * s).toFixed(3) : 0,
    cordSlot: part.cordSlot ? { width: Math.max(2, +(part.cordSlot.width * s).toFixed(2)), height: Math.max(2, +(part.cordSlot.height * s).toFixed(2)) } : null,
    shellThickness: part.shellEnabled ? params.shellThickness : part.shellThickness,
    floorThickness: part.floorThickness > 0 ? Math.max(MIN_PROOF_WALL_MM, Number(part.floorThickness)) : part.floorThickness,
    wallThicknessMm: part.wallThicknessMm ? Math.max(MIN_PROOF_WALL_MM, Number(part.wallThicknessMm)) : undefined,
    safeTipRadiusMm: MIN_PROOF_TIP_R_MM,
    splitMeta: part.splitMeta ? { ...part.splitMeta, wallThicknessMm: Math.max(1.6, Number(part.splitMeta.wallThicknessMm || 2.4)) } : null,
    textureDepth: hasTex ? params.textureDepth : (part.textureDepth ?? 0.8),
    textureFreq: hasTex ? params.textureFreq : (part.textureFreq ?? 24),
    bandDepth: part.bandEnabled ? Math.max(0.65, (part.bandDepth ?? 1.0) * 0.8) : part.bandDepth,
    weaveBands: part.weaveBands ? Math.max(1.8, +(part.weaveBands * s).toFixed(2)) : part.weaveBands
  };
}

/**
 * Re-shells or crops geometry for proof printing so 40%/50% scales preserve >= 1.2mm walls.
 * @param {Object} part
 * @param {string|number} scaleModeOrFactor
 * @param {Function} builderFn
 * @returns {THREE.BufferGeometry|null}
 */
export function buildScaledPartGeometry(part, scaleModeOrFactor = 'full', builderFn) {
  if (!part || typeof builderFn !== 'function') return null;
  if (scaleModeOrFactor === 'swatch') {
    return applyScaleModeToGeometry(builderFn(part), 'swatch');
  }
  const s = resolveProofScaleFactor(scaleModeOrFactor);
  if (s >= 0.999) return builderFn(part);
  return builderFn(createScaledProofPart(part, s));
}

/**
 * Transforms or crops geometry for test-print proofing (pure-geometry fallback & swatch crop).
 * @param {THREE.BufferGeometry} geometry
 * @param {string|number} scaleMode 'full' | 'mini' | 'half' | 'swatch' | number
 * @returns {THREE.BufferGeometry}
 */
export function applyScaleModeToGeometry(geometry, scaleMode = 'full') {
  if (!geometry || scaleMode === 'full') return geometry;

  geometry.computeBoundingBox();
  const bbox = geometry.boundingBox;
  const minY = bbox.min.y;
  const maxY = bbox.max.y;
  const height = maxY - minY;
  const factor = resolveProofScaleFactor(scaleMode);

  if (factor < 0.999) {
    const cloned = geometry.clone();
    cloned.scale(factor, factor, factor);
    cloned.computeBoundingBox();
    const newMinY = cloned.boundingBox.min.y;
    cloned.translate(0, -newMinY, 0);
    cloned.computeVertexNormals();
    cloned.computeBoundingBox();
    return cloned;
  }

  if (scaleMode === 'swatch') {
    const targetHeight = 35.0;
    const cloned = geometry.clone();

    if (height <= targetHeight) {
      cloned.translate(0, -minY, 0);
      cloned.computeBoundingBox();
      return cloned;
    }

    const midY = (minY + maxY) * 0.5;
    const sliceMinY = midY - targetHeight * 0.5;
    const sliceMaxY = midY + targetHeight * 0.5;

    const pos = cloned.attributes.position;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const y = pos.getY(i);
      const clampedY = Math.max(sliceMinY, Math.min(sliceMaxY, y));
      pos.setY(i, clampedY - sliceMinY);
    }

    pos.needsUpdate = true;
    cloned.computeVertexNormals();
    cloned.computeBoundingBox();
    return cloned;
  }

  return geometry;
}

/**
 * Returns export filename with proper test-print scale suffix.
 * @param {string} baseName
 * @param {string} scaleMode 'full' | 'mini' | 'half' | 'swatch'
 * @returns {string}
 */
export function getExportFilename(baseName = 'sketch3d_bambu_a1', scaleMode = 'full') {
  const cleanBase = baseName.replace(/\.stl$/i, '');
  if (scaleMode === 'mini') {
    return `${cleanBase}-mini-proof.stl`;
  }
  if (scaleMode === 'half' || scaleMode === '50pct') {
    return `${cleanBase}-50pct-proof.stl`;
  }
  if (scaleMode === 'swatch') {
    return `${cleanBase}-swatch.stl`;
  }
  return `${cleanBase}.stl`;
}
