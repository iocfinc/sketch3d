/**
 * SKETCH3D — Concentric Revolve & Stepped Flange Tool (Lab 2 Hubs & Pulleys)
 * =========================================================================
 * Generates concentric revolved half-plane profiles from stepped segments.
 * Features automated 45° support-free chamfer insertion and overhang auditing.
 */

/**
 * Audit stepped segments or 2D (r, y) / (x, y) revolve points for overhang risks (> 45° from vertical).
 * @param {Array<{od?: number, id?: number, height?: number, chamfer45?: boolean, r?: number, x?: number, y?: number}>} segments
 * @param {number} [maxAngleDeg=45]
 * @returns {{ isSupportFree: boolean, maxOverhangDeg: number, warnings: Array<string> }}
 */
export function auditRevolveOverhangs(segments, maxAngleDeg = 45) {
  const warnings = [];
  let isSupportFree = true;
  let maxOverhangDeg = 0;
  if (!Array.isArray(segments) || segments.length === 0) {
    return { isSupportFree: true, maxOverhangDeg: 0, warnings: [] };
  }

  // Handle 2D revolve profile points ({ r, y } or { x, y })
  if (segments[0].od === undefined && (segments[0].r !== undefined || segments[0].x !== undefined)) {
    const pts = segments.map(p => ({
      r: Math.abs(Number(p.r ?? p.x ?? 0)),
      z: p.y <= 0 && segments.some(q => q.y < -0.01) ? -Number(p.y) : Number(p.y ?? 0)
    }));
    const ascending = pts[pts.length - 1].z >= pts[0].z;
    const ordered = ascending ? pts : [...pts].reverse();
    for (let i = 0; i < ordered.length - 1; i++) {
      const dr = ordered[i + 1].r - ordered[i].r;
      const dz = ordered[i + 1].z - ordered[i].z;
      if (dr > 0.01) {
        const ang = dz <= 1e-4 ? 90 : (Math.atan2(dr, dz) * 180) / Math.PI;
        if (ang > maxOverhangDeg) maxOverhangDeg = ang;
        if (ang > maxAngleDeg + 0.05) {
          isSupportFree = false;
          warnings.push(`Segment ${i} -> ${i + 1}: underside slope ${ang.toFixed(1)}° exceeds ${maxAngleDeg}° limit (|dR/dZ|=${(dr / Math.max(1e-4, dz)).toFixed(2)}).`);
        }
      }
    }
    return { isSupportFree, maxOverhangDeg: +maxOverhangDeg.toFixed(1), warnings };
  }

  for (let i = 0; i < segments.length - 1; i++) {
    const current = segments[i];
    const next = segments[i + 1];
    const currentR = current.od / 2;
    const nextR = next.od / 2;

    if (nextR > currentR) {
      if (!current.chamfer45 && !next.chamfer45) {
        isSupportFree = false;
        maxOverhangDeg = 90;
        warnings.push(
          `Step ${i} -> ${i + 1}: diameter expands ${current.od}mm -> ${next.od}mm without 45° support chamfer (overhang requires supports).`
        );
      } else {
        maxOverhangDeg = Math.max(maxOverhangDeg, 45);
      }
    }
  }

  return { isSupportFree, maxOverhangDeg: +maxOverhangDeg.toFixed(1), warnings };
}

/**
 * Build 2D (R, Z) cross-section half-plane points for stepped concentric revolve
 * @param {Array<{od: number, id?: number, height: number, chamfer45?: boolean}>} segments
 * @param {object} [options]
 * @param {boolean} [options.autoChamfer=true] Auto-insert 45° chamfers on upward steps
 * @returns {Array<{r: number, z: number}>}
 */
export function buildSteppedRevolveProfile(segments, options = {}) {
  const autoChamfer = options.autoChamfer ?? true;
  if (!segments || segments.length === 0) return [];

  const outerPoints = [];
  const innerPoints = [];
  let currentZ = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const rOuter = Math.max(0.5, seg.od / 2);
    const rInner = Math.max(0, (seg.id || 0) / 2);
    const segH = Math.max(0.1, seg.height);

    // If starting or continuing outer wall
    if (i > 0) {
      const prevOuter = outerPoints[outerPoints.length - 1].r;
      const deltaR = rOuter - prevOuter;

      if (deltaR > 0.01) {
        // Stepping outward (potential overhang)
        if (autoChamfer || seg.chamfer45) {
          // 45° transition: deltaZ = deltaR
          const chamferZ = deltaR;
          outerPoints.push({ r: prevOuter, z: currentZ });
          outerPoints.push({ r: rOuter, z: currentZ + chamferZ });
          currentZ += chamferZ;
        } else {
          // 90° horizontal ledge
          outerPoints.push({ r: prevOuter, z: currentZ });
          outerPoints.push({ r: rOuter, z: currentZ });
        }
      } else if (deltaR < -0.01) {
        // Stepping inward (top ledge)
        outerPoints.push({ r: prevOuter, z: currentZ });
        outerPoints.push({ r: rOuter, z: currentZ });
      }
    } else {
      outerPoints.push({ r: rOuter, z: currentZ });
    }

    currentZ += segH;
    outerPoints.push({ r: rOuter, z: currentZ });

    // Track inner profile (going up, will be reversed later)
    innerPoints.push({ r: rInner, z: currentZ - segH });
    innerPoints.push({ r: rInner, z: currentZ });
  }

  // Combine outer points (bottom to top) with inner points reversed (top to bottom)
  // to form a continuous closed loop in the (R, Z) plane.
  const closedLoop = [...outerPoints];

  for (let j = innerPoints.length - 1; j >= 0; j--) {
    const pt = innerPoints[j];
    // Avoid duplicate point if inner radius is 0
    closedLoop.push({ r: pt.r, z: pt.z });
  }

  return closedLoop;
}

import { createCompatGeometry } from './openWeaveMesh.js';

/**
 * Revolve an (R, Z) half-plane profile into a watertight 3D BufferGeometry
 * @param {Array<{r: number, z: number}>} rzPoints
 * @param {number} [radialSegments=48]
 * @param {any} [THREE]
 * @returns {any}
 */
export function createRevolvedConcentricGeometry(rzPoints, radialSegments = 48, THREE = globalThis.THREE) {
  if (!rzPoints || rzPoints.length < 3) {
    return createCompatGeometry([], null, null, null, THREE);
  }

  if (THREE?.LatheGeometry && THREE?.Vector2) {
    const points2D = rzPoints.map(p => new THREE.Vector2(Math.max(0.001, p.r), p.z));
    const latheGeom = new THREE.LatheGeometry(points2D, radialSegments, 0, Math.PI * 2);
    latheGeom.computeVertexNormals();
    return latheGeom;
  }

  const segs = Math.max(12, Math.round(radialSegments));
  const nPts = rzPoints.length;
  const positions = [];
  const indices = [];
  for (let s = 0; s <= segs; s++) {
    const th = (s / segs) * Math.PI * 2;
    const sinT = Math.sin(th), cosT = Math.cos(th);
    for (let i = 0; i < nPts; i++) {
      const r = Math.max(0.001, rzPoints[i].r);
      positions.push(r * sinT, rzPoints[i].z, r * cosT);
    }
  }
  for (let s = 0; s < segs; s++) {
    for (let i = 0; i < nPts - 1; i++) {
      const a = s * nPts + i, b = (s + 1) * nPts + i;
      const c = (s + 1) * nPts + i + 1, d = s * nPts + i + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  return createCompatGeometry(positions, null, indices, null, THREE);
}

/**
 * Builds stepped concentric revolve geometry from segment descriptors.
 */
export function buildSteppedRevolveGeometry(segments, options = {}, THREE = globalThis.THREE) {
  const rzPoints = buildSteppedRevolveProfile(segments, options);
  return createRevolvedConcentricGeometry(rzPoints, options.radialSegments || 48, THREE);
}

function sampleOuterRAtY(sorted, y) {
  if (y <= sorted[0].y) return sorted[0].r;
  const last = sorted[sorted.length - 1];
  if (y >= last.y) return last.r;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (y <= b.y + 1e-6) {
      const span = b.y - a.y;
      const t = span > 1e-6 ? Math.max(0, Math.min(1, (y - a.y) / span)) : 0;
      return a.r + (b.r - a.r) * t;
    }
  }
  return last.r;
}

/**
 * Emits hollow lathe points with a solid 12-15mm apex cap & <=42° internal cavity roof.
 */
function buildApexCappedHollowPoints(sorted, thickness, floorT, openBottom, addPt) {
  const minY = sorted[0].y;
  const maxY = sorted[sorted.length - 1].y;
  const H = Math.max(1, maxY - minY);
  const minCapFloor = openBottom ? minY + 4.0 : minY + floorT + 4.0;
  const targetCapH = H >= 36 ? 13.5 : Math.min(13.5, Math.max(6.0, H * 0.35));
  let yCap = Math.max(minCapFloor, maxY - targetCapH);
  while (yCap > minCapFloor && sampleOuterRAtY(sorted, yCap) - thickness < 1.2) {
    yCap = Math.max(minCapFloor, yCap - 1.0);
  }
  const maxRoofTan = Math.tan((42 * Math.PI) / 180);
  const clipOuter = sorted.filter(p => p.y < yCap - 1e-4);
  clipOuter.push({ r: sampleOuterRAtY(sorted, yCap), y: yCap });

  const innerPts = [];
  for (let i = clipOuter.length - 1; i > 0; i--) {
    const hi = clipOuter[i], lo = clipOuter[i - 1];
    const wHi = Math.max(0.4, hi.r - thickness), wLo = Math.max(0.4, lo.r - thickness);
    const rHiRoof = maxRoofTan * (yCap - hi.y), rLoRoof = maxRoofTan * (yCap - lo.y);
    const dHi = wHi - rHiRoof, dLo = wLo - rLoRoof;
    const valHi = Math.min(wHi, rHiRoof);
    if (i < clipOuter.length - 1 && hi.y < yCap - 0.25 && valHi > 0.05) {
      innerPts.push({ r: valHi, y: hi.y });
    }
    if (dHi * dLo < -1e-6) {
      const t = Math.abs(dHi) / (Math.abs(dHi) + Math.abs(dLo));
      const yInt = hi.y + (lo.y - hi.y) * t;
      const rInt = maxRoofTan * (yCap - yInt);
      if (yInt < yCap - 0.25 && rInt > 0.05) innerPts.push({ r: rInt, y: yInt });
    }
  }
  const bot = clipOuter[0];
  innerPts.push({ r: Math.max(0.4, Math.min(bot.r - thickness, maxRoofTan * (yCap - bot.y))), y: bot.y });

  if (!openBottom) addPt(0, minY, false);
  for (let i = 0; i < sorted.length; i++) addPt(sorted[i].r, sorted[i].y, true);
  addPt(0, maxY, false);
  addPt(0, yCap, false);
  for (let i = 0; i < innerPts.length; i++) {
    const pt = innerPts[i];
    if (!openBottom && pt.y <= minY + floorT) continue;
    addPt(pt.r, pt.y, false);
  }
  if (openBottom) {
    addPt(sorted[0].r, minY, false);
  } else {
    const rAtFloor = Math.max(0.4, Math.min(sampleOuterRAtY(sorted, minY + floorT) - thickness, maxRoofTan * (yCap - (minY + floorT))));
    addPt(rAtFloor, minY + floorT, false);
    addPt(0, minY + floorT, false);
  }
}

/**
 * Builds hollow lathe profile points with a 12-15mm solid apex cap & safe tip guard
 * whenever a revolved profile tapers into a closed finial/apex without a top vent.
 * @param {Array<{r: number, y: number}>} sortedInput
 * @param {number} shellThickness
 * @param {object} [options]
 * @param {any} [THREE]
 * @returns {Array<any>}
 */
export function buildHollowLathePoints(sortedInput, shellThickness, options = {}, THREE = globalThis.THREE) {
  if (!sortedInput || sortedInput.length < 2) return [];
  const thickness = Math.max(0.4, Number(shellThickness) || 1.2);
  const openBottom = Boolean(options.openBottom);
  const sorted = sortedInput.map(p => ({ r: p.r, y: p.y }));
  const minY = sorted[0].y;
  const maxY = sorted[sorted.length - 1].y;
  const H = Math.max(1, maxY - minY);
  const rawFloor = options.floorThickness > 0 ? Number(options.floorThickness) : thickness;
  const floorT = Math.min(H * 0.9, Math.max(0.8, rawFloor));
  const hasTopVent = Number(options.topVentMm || 0) > 0.5;
  const topOrig = sorted[sorted.length - 1];
  const maxR = Math.max(...sorted.map(p => p.r));
  const needsApexCap = !hasTopVent && H > 18 && (topOrig.r <= 5.0 || topOrig.r - thickness < 2.2);

  if (needsApexCap && maxR >= 7.5) {
    const safeTipR = Math.min(maxR * 0.45, Math.max(topOrig.r, Number(options.safeTipRadiusMm ?? 2.5)));
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].y > minY + H * 0.65 && sorted[i].r < safeTipR) {
        sorted[i].r = safeTipR;
      }
    }
  }

  const latheProfile = [];
  const addPt = (r, y, isOuter = false) => {
    const v = THREE?.Vector2
      ? new THREE.Vector2(r, y)
      : { x: r, y, clone() { return { x: this.x, y: this.y, isOuter: this.isOuter, clone: this.clone }; } };
    v.isOuter = isOuter;
    latheProfile.push(v);
  };

  if (needsApexCap) {
    buildApexCappedHollowPoints(sorted, thickness, floorT, openBottom, addPt);
    return latheProfile;
  }

  if (openBottom) {
    const bottomOuter = sorted[0], topOuter = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length; i++) addPt(sorted[i].r, sorted[i].y, true);
    addPt(Math.max(0.8, topOuter.r - thickness), topOuter.y, false);
    for (let i = sorted.length - 1; i >= 0; i--) addPt(Math.max(0.8, sorted[i].r - thickness), sorted[i].y, false);
    addPt(bottomOuter.r, bottomOuter.y, false);
  } else {
    addPt(0.01, minY, false);
    for (let i = 0; i < sorted.length; i++) addPt(sorted[i].r, sorted[i].y, true);
    const topOuter = sorted[sorted.length - 1];
    addPt(Math.max(0.8, topOuter.r - thickness), topOuter.y, false);
    for (let i = sorted.length - 1; i >= 0; i--) {
      addPt(Math.max(0.8, sorted[i].r - thickness), Math.max(minY + floorT, sorted[i].y), false);
    }
    addPt(0.01, minY + floorT, false);
  }
  return latheProfile;
}
