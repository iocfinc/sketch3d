/**
 * SKETCH3D — Unified Parametric Mesh Builder
 * ===========================================
 * Integrates Round (fillets), Bevel, Twist, 3D Shelling (Hollow / Vase Proxy),
 * Standoffs, and Procedural Surface Textures across Extrude & Revolve modes.
 */

import { computeShellInner, buildHollowExtrudeGeometry, subdividePolygon2D, subdivideLatheProfile2D, computePolygonCentroid2D, normalizeLatheProfile2D, triangulatePolygon2D, polyArea } from './shell3d.js';
import { applySurfaceTexture } from './textures.js';
import { syncBezierToPoints } from './bezier2d.js';
import { DATUM_PLANES, transformGeometryToPlane } from '../canvas/planeSelector.js';
import { createCompatGeometry, buildOpenWeaveMesh } from './openWeaveMesh.js';
import { buildLoftGeometry } from './loftBuilder.js';
import { buildSplitPartGeometry } from './splitGeometry.js';
import { buildMultiLoopRecessedExtrude, prepareRevolvePoints, buildHollowLatheProfileEx, cutCordSlotOnGeometry } from './extrudeMods.js';
import { buildStralaGeneratorGeometry } from './stralaLampMount.js';

export { createCompatGeometry };

/**
 * Builds filleted 2D segments for polygon corners.
 * @param {Array<{x: number, y: number}>} pts
 * @param {number} radius
 * @param {boolean} closed
 * @returns {Array<Object>|null}
 */
export function buildFilletedSegments(pts, radius, closed) {
  if (!pts || pts.length < 3 || !radius || radius <= 0 || !closed) return null;
  const segs = [];
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 0.01 || l2 < 0.01) continue;

    const d = Math.min(radius, 0.45 * l1, 0.45 * l2);
    segs.push({
      pIn: { x: curr.x + (v1x / l1) * d, y: curr.y + (v1y / l1) * d },
      ctrl: curr,
      pOut: { x: curr.x + (v2x / l2) * d, y: curr.y + (v2y / l2) * d }
    });
  }
  return segs.length >= 3 ? segs : null;
}

/**
 * Samples filleted quadratic corners into an explicit 2D polygon loop so
 * Corner Round, Edge Bevel, and Hollow Shell compose deterministically.
 */
export function sampleRoundedPolygon2D(pts, radius, closed, arcSteps = 6) {
  const segs = buildFilletedSegments(pts, radius, closed);
  if (!segs || segs.length < 3) return pts;
  const out = [];
  segs.forEach((s) => {
    for (let k = 0; k <= arcSteps; k++) {
      const t = k / arcSteps;
      const mt = 1 - t;
      out.push({
        x: mt * mt * s.pIn.x + 2 * mt * t * s.ctrl.x + t * t * s.pOut.x,
        y: mt * mt * s.pIn.y + 2 * mt * t * s.ctrl.y + t * t * s.pOut.y
      });
    }
  });
  return out;
}

/**
 * Creates a THREE.Shape from polygon points, corner fillets, cutouts, and holes.
 * @param {Object} part
 * @returns {THREE.Shape}
 */
export function createPartShape(part, THREE = globalThis.THREE) {
  if (!THREE?.Shape) return null;
  const shape = new THREE.Shape();
  const segs = buildFilletedSegments(part.points, part.cornerRadius, part.isClosed);

  if (segs && segs.length >= 3) {
    shape.moveTo(segs[0].pIn.x, -segs[0].pIn.y);
    segs.forEach((s, i) => {
      shape.quadraticCurveTo(s.ctrl.x, -s.ctrl.y, s.pOut.x, -s.pOut.y);
      const next = segs[(i + 1) % segs.length];
      shape.lineTo(next.pIn.x, -next.pIn.y);
    });
    shape.closePath();
  } else {
    part.points.forEach((pt, idx) => {
      if (idx === 0) shape.moveTo(pt.x, -pt.y);
      else shape.lineTo(pt.x, -pt.y);
    });
    shape.closePath();
  }

  // Add Screw Holes
  const holePad = Number(part._bevelHoleOffset || 0);
  (part.holes || []).forEach(h => {
    const hp = new THREE.Path();
    hp.absarc(h.x, -h.y, Math.max(0.2, h.r + holePad), 0, Math.PI * 2, true);
    shape.holes.push(hp);
  });

  // Add Cutout Polygons
  (part.cutouts || []).forEach(poly => {
    if (poly.length < 3) return;
    const cp = new THREE.Path();
    poly.forEach((pt, idx) => {
      if (idx === 0) cp.moveTo(pt.x, -pt.y);
      else cp.lineTo(pt.x, -pt.y);
    });
    cp.closePath();
    shape.holes.push(cp);
  });

  return shape;
}

/**
 * Builds 3D mesh geometry for Revolve 360° (Lathe).
 * @param {Object} part
 * @returns {THREE.BufferGeometry|null}
 */
export function buildRevolveGeometry(part, THREE = globalThis.THREE) {
  if (part.profileType === 'bezier' && part.bezierNodes && part.bezierNodes.length >= 2) {
    syncBezierToPoints(part, 0.5);
  }
  if (!part.points || part.points.length < 2) return null;

  // Adaptive circumferential subdivision to prevent wave facet aliasing
  const freq = part.textureFreq || 24;
  const hasTex = (part.texturePattern && part.texturePattern !== 'none') || !!part.bandEnabled || !!part.bayonetCollar?.enabled;
  const latheSegments = Math.max(48, Number(part.radialSegments) || (hasTex ? Math.min(288, Math.max(240, freq * 16)) : freq * 4));
  const profileStepMm = Math.max(0.12, Number(part.profileStepMm) || 1.0);
  const revPts = prepareRevolvePoints(part);

  let geom = null;
  let lathePts = null;
  const isHollow = part.shellEnabled && part.shellMode === 'hollow';
  const isOpenBottom = Boolean(part.openBottom ?? (part.intent === 'lampshade'));

  if (isHollow) {
    lathePts = buildHollowLatheProfileEx(revPts, part.shellThickness, {
      openBottom: isOpenBottom,
      floorThickness: part.floorThickness,
      topVentMm: part.topVentMm,
      safeTipRadiusMm: part.safeTipRadiusMm,
      subdivideOuter: hasTex
    }, THREE);
  } else {
    const profile = normalizeLatheProfile2D(revPts);
    const subProfile = hasTex ? subdivideLatheProfile2D(profile, profileStepMm) : profile;
    const mkPt = (r, y, isOuter) => {
      const v = THREE?.Vector2 ? new THREE.Vector2(r, y) : { x: r, y, clone() { return { x: this.x, y: this.y, isOuter: this.isOuter, clone: this.clone }; } };
      v.isOuter = isOuter;
      return v;
    };
    lathePts = subProfile.map(p => mkPt(p.r, p.y, true));
    if (part.solidCaps && !part.isClosed && lathePts.length >= 2) {
      lathePts.unshift(mkPt(0, lathePts[0].y, false));
      lathePts.push(mkPt(0, lathePts[lathePts.length - 1].y, false));
    } else if (part.isClosed && lathePts.length > 0) {
      const vClose = lathePts[0].clone();
      vClose.isOuter = true;
      lathePts.push(vClose);
    }
  }

  if (lathePts && lathePts.length >= 2) {
    const positions = [], indices = [], outerMasks = [];
    const nPts = lathePts.length;
    for (let s = 0; s < latheSegments; s++) {
      const th = (s / latheSegments) * Math.PI * 2;
      const sinT = Math.sin(th), cosT = Math.cos(th);
      for (let i = 0; i < nPts; i++) {
        const r = Math.max(0, lathePts[i].x);
        positions.push(r * sinT, lathePts[i].y, r * cosT);
        outerMasks.push(lathePts[i].isOuter ? 1.0 : 0.0);
      }
    }
    for (let s = 0; s < latheSegments; s++) {
      const sNext = (s + 1) % latheSegments;
      for (let i = 0; i < nPts - 1; i++) {
        const r0 = lathePts[i].x, r1 = lathePts[i + 1].x;
        if (r0 <= 1e-4 && r1 <= 1e-4) continue;
        const a = s * nPts + i, b = sNext * nPts + i;
        const c = sNext * nPts + i + 1, d = s * nPts + i + 1;
        if (r0 > 1e-4) indices.push(a, b, d);
        if (r1 > 1e-4) indices.push(b, c, d);
      }
    }
    geom = createCompatGeometry(positions, null, indices, outerMasks, THREE);
  }
  if (!geom) return null;

  geom.computeBoundingBox();
  geom.translate(0, -geom.boundingBox.min.y + (part.baseZ || 0), 0);

  // Apply Surface Texture
  if (hasTex) {
    applySurfaceTexture(geom, {
      pattern: part.texturePattern || 'none',
      depth: part.textureDepth ?? 0.8,
      freq: part.textureFreq ?? 24,
      rimMargin: part.rimMarginMm ?? 4.0,
      rimMarginBot: part.rimMarginBotMm ?? null,
      rimMarginTop: part.rimMarginTopMm ?? null,
      maxSlopeAngle: part.maxSlopeAngle ?? 55,
      topTaperAttenuation: part.topTaperAttenuation ?? 'auto',
      topTaperStartZMm: part.topTaperStartZMm ?? 55.0,
      topTaperMinFactor: part.topTaperMinFactor ?? 0.28,
      bayonetCollar: part.bayonetCollar || null,
      bandEnabled: !!part.bandEnabled,
      bandCount: part.bandCount ?? 8,
      bandMode: part.bandMode || 'weave',
      bandFreq: part.bandFreq ?? 10,
      bandPhaseDeg: part.bandPhaseDeg ?? 90,
      bandDepth: part.bandDepth ?? 1.0,
      bandFlareDeg: part.bandFlareDeg ?? 10,
      bandPivot: part.bandPivot || 'midpoint',
      bandAltFlare: part.bandAltFlare ?? true
    });
  }

  if (part.cordSlot) {
    geom = cutCordSlotOnGeometry(geom, part.cordSlot, THREE);
  }

  return geom;
}

/**
 * Builds 3D mesh geometry for Extrude.
 * @param {Object} part
 * @returns {THREE.BufferGeometry|null}
 */
export function buildExtrudeGeometry(part, THREE = globalThis.THREE) {
  if (!part.points || part.points.length < 3) return null;

  const height = Math.max(1, part.extrudeHeight || 8);
  const twistDeg = part.twistDeg || 0;
  const isHollow = part.shellEnabled && part.shellMode === 'hollow';
  const isOpenBottom = Boolean(part.openBottom ?? (part.intent === 'lampshade'));
  const basePts = (part.cornerRadius > 0 && part.isClosed)
    ? sampleRoundedPolygon2D(part.points, part.cornerRadius, true, 6)
    : part.points;

  if (part.splitMeta) {
    const splitGeom = buildSplitPartGeometry(part, basePts, THREE);
    if (splitGeom) return splitGeom;
  }

  let geom = null;

  if (isHollow && part.isClosed) {
    const innerPts = computeShellInner(basePts, part.shellThickness || 1.2);
    if (innerPts && innerPts.length >= 3) {
      const floorT = part.floorThickness > 0 ? Number(part.floorThickness) : Math.max(0.8, part.shellThickness || 1.2);
      geom = buildHollowExtrudeGeometry(basePts, innerPts, height, floorT, twistDeg, isOpenBottom, {
        texturePattern: part.texturePattern || 'none',
        textureFreq: part.textureFreq || 24
      }, THREE);
    }
  } else if (!isHollow && part.isClosed && part.floorThickness > 0 && part.cutouts?.length > 0 && twistDeg === 0) {
    geom = buildMultiLoopRecessedExtrude(basePts, part.cutouts, height, part.floorThickness, THREE);
  }

  if (!geom) {
    // Solid Extrude or Vase Proxy Manifold (Corner Round -> Inward Edge Bevel -> Twist)
    const hasTex = part.texturePattern && part.texturePattern !== 'none';
    let solidPts = basePts;
    if (hasTex && !(part.cornerRadius > 0)) {
      let perimeter = 0;
      for (let i = 0; i < solidPts.length; i++) {
        perimeter += Math.hypot(solidPts[(i + 1) % solidPts.length].x - solidPts[i].x, solidPts[(i + 1) % solidPts.length].y - solidPts[i].y);
      }
      const maxStepMm = Math.max(0.4, Math.min(1.2, perimeter / Math.max(48, (part.textureFreq || 24) * 4)));
      solidPts = subdividePolygon2D(solidPts, maxStepMm);
    }
    const rawBevel = Math.max(0, Number(part.bevelSize) || 0);
    const effBevel = rawBevel > 0 ? Math.min(rawBevel, height * 0.25) : 0;
    const insetPts = (effBevel > 0 && part.isClosed) ? computeShellInner(solidPts, effBevel) : null;
    const useInwardBevel = Boolean(THREE?.ExtrudeGeometry && insetPts && insetPts.length >= 3);
    const steps = (twistDeg > 0 || hasTex) ? Math.max(24, Math.round(height / 1.0)) : 1;

    if (THREE?.ExtrudeGeometry) {
      const shapePart = useInwardBevel
        ? { ...part, points: insetPts, cornerRadius: 0, _bevelHoleOffset: effBevel }
        : { ...part, points: solidPts, cornerRadius: 0 };
      const shape = createPartShape(shapePart, THREE);
      geom = new THREE.ExtrudeGeometry(shape, {
        depth: useInwardBevel ? Math.max(0.2, height - 2 * effBevel) : height,
        steps,
        bevelEnabled: useInwardBevel,
        bevelThickness: useInwardBevel ? effBevel : 0,
        bevelSize: useInwardBevel ? effBevel : 0,
        bevelSegments: 2
      });
      geom.rotateX(-Math.PI / 2);
      if (useInwardBevel) geom.translate(0, effBevel, 0);
    } else {
      const positions = [], indices = [], masks = [];
      const outerCCW = polyArea(solidPts) > 0;
      const n = solidPts.length;
      for (let s = 0; s < steps; s++) {
        const y0 = (s / steps) * height, y1 = ((s + 1) / steps) * height;
        for (let i = 0; i < n; i++) {
          const a = solidPts[i], b = solidPts[(i + 1) % n];
          const base = positions.length / 3;
          positions.push(a.x, y0, -a.y, b.x, y0, -b.y, b.x, y1, -b.y, a.x, y1, -a.y);
          masks.push(1, 1, 1, 1);
          if (outerCCW) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
          else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
        }
      }
      const tris = triangulatePolygon2D(solidPts);
      for (const [i, j, k] of tris) {
        const b0 = positions.length / 3;
        positions.push(solidPts[i].x, 0, -solidPts[i].y, solidPts[j].x, 0, -solidPts[j].y, solidPts[k].x, 0, -solidPts[k].y);
        masks.push(0, 0, 0);
        if (outerCCW) indices.push(b0, b0 + 2, b0 + 1); else indices.push(b0, b0 + 1, b0 + 2);
        const b1 = positions.length / 3;
        positions.push(solidPts[i].x, height, -solidPts[i].y, solidPts[j].x, height, -solidPts[j].y, solidPts[k].x, height, -solidPts[k].y);
        masks.push(0, 0, 0);
        if (outerCCW) indices.push(b1, b1 + 1, b1 + 2); else indices.push(b1, b1 + 2, b1 + 1);
      }
      geom = createCompatGeometry(positions, null, indices, masks, THREE);
    }

    if (twistDeg > 0) {
      const centroid = computePolygonCentroid2D(part.points);
      const cx3d = centroid.x;
      const cz3d = centroid.y;
      const pos = geom.attributes.position;
      const maxRad = (twistDeg * Math.PI) / 180;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const angle = (Math.max(0, y) / height) * maxRad;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const rx = x - cx3d;
        const rz = z - cz3d;
        pos.setX(i, rx * cosA - rz * sinA + cx3d);
        pos.setZ(i, rx * sinA + rz * cosA + cz3d);
      }
      geom.computeVertexNormals();
    }
  }

  if (part.baseZ > 0) {
    geom.translate(0, part.baseZ, 0);
  }

  // Apply Surface Texture
  if (part.texturePattern && part.texturePattern !== 'none') {
    applySurfaceTexture(geom, {
      pattern: part.texturePattern,
      depth: part.textureDepth ?? 0.8,
      freq: part.textureFreq ?? 24
    });
  }

  if (part.cordSlot) {
    geom = cutCordSlotOnGeometry(geom, part.cordSlot, THREE);
  }

  return geom;
}

/**
 * Builds standoff bosses geometry for M3/M4 screws.
 * @param {Object} part
 * @returns {Array<THREE.Mesh>}
 */
export function buildStandoffMeshes(part, material, THREE = globalThis.THREE) {
  if (!part.standoffs || part.standoffs.length === 0 || !THREE?.Shape) return [];
  const meshes = [];
  const height = Math.max(1, part.extrudeHeight || 8);

  part.standoffs.forEach(s => {
    const bossShape = new THREE.Shape();
    bossShape.absarc(s.x, -s.y, 3.6, 0, Math.PI * 2, false);
    const holePath = new THREE.Path();
    holePath.absarc(s.x, -s.y, 1.6, 0, Math.PI * 2, true);
    bossShape.holes.push(holePath);

    const bGeom = new THREE.ExtrudeGeometry(bossShape, { depth: height, bevelEnabled: false });
    bGeom.rotateX(-Math.PI / 2);
    if (part.baseZ > 0) bGeom.translate(0, part.baseZ, 0);

    const m = new THREE.Mesh(bGeom, material?.clone ? material.clone() : material);
    meshes.push(m);
  });

  return meshes;
}

/**
 * Unified geometry builder entry point.
 * @param {Object} part
 * @param {any} [THREE]
 * @returns {any}
 */
export function buildPartGeometry(part, THREE = globalThis.THREE) {
  if (!part) return null;
  if (part.generator === 'strala_base' || part.generator === 'strala_fit_coupon') {
    const genGeom = buildStralaGeneratorGeometry(part.generator, part.lampParams || {}, THREE);
    if (genGeom) {
      if (part.baseZ > 0) genGeom.translate(0, part.baseZ, 0);
      return genGeom;
    }
  }
  if (!part.points || part.points.length < 2) return null;
  let geom;
  if (part.texturePattern === 'open-weave' || part.texturePattern === 'perforated-weave') {
    geom = buildOpenWeaveMesh(part, THREE);
  } else if (part.type === 'loft') {
    geom = buildLoftGeometry(part, THREE);
  } else {
    geom = part.type === 'revolve' ? buildRevolveGeometry(part, THREE) : buildExtrudeGeometry(part, THREE);
  }
  if (geom && part.type !== 'revolve' && part.sketchPlane && part.sketchPlane !== 'XY' && DATUM_PLANES[part.sketchPlane]) {
    if (THREE) transformGeometryToPlane(geom, DATUM_PLANES[part.sketchPlane], THREE);
    else geom.applyMatrix4?.({ elements: DATUM_PLANES[part.sketchPlane].matrix });
  }
  return geom;
}
