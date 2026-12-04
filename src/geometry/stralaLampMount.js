/**
 * SKETCH3D — IKEA STRÅLA E14 Lamp Mount, Tripod Base, Fit Coupon & Bayonet Kernel
 * ================================================================================
 * Pure-JS + Manifold-3D WASM constructors for the v7 Lamp Craft Study:
 * 1. Single-contour 3-lobe bayonet cam collar for Spiral Vase shades (<= 42° overhangs)
 * 2. Watertight Structural Base + 3 Integrated Tripod Legs (28.5 mm E14 bore,
 *    44 mm collar-nut open well, 6.8 mm recessed bottom cord channel + strain clip,
 *    6 shelf chimney vents + 3 neck vents, and 3-slot 39° bayonet lock collar)
 * 3. Fast-print 15-minute Physical Fit Coupon testing all 4 hardware interfaces
 * 4. Mathematical 3D clearance audit against 56 mm E14 holder + Ø45×75 mm LED bulb
 */

import { STRALA_E14_LAMP_SPEC } from '../config/hardwarePresets.js';
import { getCsg, CsgScope } from './csgKernel.js';
import { createCompatGeometry } from './openWeaveMesh.js';

const DEG = Math.PI / 180;

/**
 * Evaluates single-contour 3-lobe bayonet cam displacement for a revolved shade.
 * Maintains strictly 1 closed contour per Z height and <= 42° overhang ramps.
 */
export function computeBayonetCollarDisplacement(theta, zRel, options = {}) {
  if (!options?.enabled) return 0;
  const lobes = Math.max(2, Math.round(Number(options.lobes ?? 3)));
  const protrusion = Number(options.camProtrusionMm ?? 2.6);
  const zBot = Number(options.zBotMm ?? 1.5);
  const zHoldBot = Number(options.zHoldBotMm ?? 4.7);
  const zHoldTop = Number(options.zHoldTopMm ?? 6.2);
  const zTop = Number(options.zTopMm ?? 9.4);

  if (zRel <= zBot || zRel >= zTop) return 0;
  let zFactor = 1.0;
  if (zRel < zHoldBot) zFactor = (zRel - zBot) / Math.max(0.1, zHoldBot - zBot);
  else if (zRel > zHoldTop) zFactor = (zTop - zRel) / Math.max(0.1, zTop - zHoldTop);

  const halfArc = Number(options.lobeHalfArcDeg ?? 17.0) * DEG;
  const flatHalfArc = Number(options.lobeFlatHalfArcDeg ?? 8.0) * DEG;
  const sector = (2 * Math.PI) / lobes;
  const phase = Number(options.phaseDeg ?? 0) * DEG;
  let local = ((theta - phase) % sector + sector * 1.5) % sector - sector * 0.5;
  local = Math.abs(local);
  if (local >= halfArc) return 0;
  let aFactor = 1.0;
  if (local > flatHalfArc) {
    const t = (local - flatHalfArc) / Math.max(1e-4, halfArc - flatHalfArc);
    aFactor = 0.5 * (1 + Math.cos(Math.PI * t));
  }
  return protrusion * zFactor * aFactor;
}

function buildSectorPrism(csg, rIn, rOut, z0, z1, aStartDeg, aEndDeg, arcSteps = 12) {
  const pts = [];
  const a0 = aStartDeg * DEG;
  const a1 = aEndDeg * DEG;
  // Counter-clockwise winding in XY: sweep outer arc a0->a1, then inner arc a1->a0
  for (let i = 0; i <= arcSteps; i++) {
    const a = a0 + ((a1 - a0) * i) / arcSteps;
    pts.push([rOut * Math.cos(a), rOut * Math.sin(a)]);
  }
  for (let i = arcSteps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / arcSteps;
    pts.push([rIn * Math.cos(a), rIn * Math.sin(a)]);
  }
  const cs = csg.CrossSection.ofPolygons([pts]);
  const solid = csg.Manifold.extrude(cs, z1 - z0).translate([0, 0, z0]);
  cs.delete();
  return solid;
}

function buildPeakedArchCutter(csg, scope, widthMm, straightZ, archSlopeDeg, rMin, rMax, angleDeg, zBase = -0.5) {
  const halfW = widthMm * 0.5;
  const peakH = halfW / Math.tan(archSlopeDeg * DEG);
  const zStraight = straightZ;
  const zPeak = zStraight + peakH;
  const poly = [
    [-halfW, zBase],
    [halfW, zBase],
    [halfW, zStraight],
    [0, zPeak],
    [-halfW, zStraight]
  ];
  const cs = scope.track(csg.CrossSection.ofPolygons([poly]));
  const span = Math.max(2, rMax - rMin);
  const raw = scope.track(csg.Manifold.extrude(cs, span));
  const oriented = scope.track(raw.rotate([90, 0, 90]).translate([rMin, 0, 0]));
  return scope.track(oriented.rotate([0, 0, angleDeg]));
}

function addBayonetLockTabs(csg, scope, solid, cfg) {
  const { zSeat, zTop, rTrackInner, rStopInner, rOuter } = cfg;
  const zLipStart = zSeat + 6.5; // 6.5 mm vertical slot clearance for cam lug (4.7..6.2 mm)
  const zLipFull = zTop - 1.2;   // 1.2 mm solid vertical lock lip (6 layers @ 0.2 mm) above <=40 deg ramp
  const rOuterSafe = rOuter - 0.15; // Keep completely flush inside outer wall (no exterior step)
  // Smooth <=40 deg conical bayonet ramp + solid top locking land, revolved 360 deg
  const rampCs = scope.track(csg.CrossSection.ofPolygons([[
    [rTrackInner + 0.25, zLipStart],
    [rOuterSafe, zLipStart],
    [rOuterSafe, zTop],
    [rStopInner, zTop],
    [rStopInner, zLipFull]
  ]]));
  const rampRing = scope.track(csg.Manifold.revolve(rampCs, 96));
  let current = solid;
  const pocketList = Array.isArray(cfg.pockets) ? cfg.pockets : [0, 1, 2];
  const stopEndOffset = Number(cfg.stopEndDeg ?? 98);
  for (const k of pocketList) {
    const baseDeg = k * 120;
    const trackMask = scope.track(buildSectorPrism(csg, rStopInner - 1.0, rOuterSafe + 0.05, zLipStart - 0.1, zTop + 0.1, baseDeg + 22, baseDeg + 68, 12));
    const tab = scope.track(rampRing.intersect(trackMask));
    current = scope.track(current.add(tab));
    // Positive vertical end-stop wall, embedded cleanly into Z<=zSeat shelf
    const stop = scope.track(buildSectorPrism(csg, rStopInner, rOuterSafe, zSeat - 0.25, zTop, baseDeg + 68, baseDeg + stopEndOffset, 8));
    current = scope.track(current.add(stop));
  }
  return current;
}

function addCordChannelAndClip(csg, scope, solid, cfg) {
  const { cordWidth, cordHeight, rStart, rEnd, angleDeg = 0 } = cfg;
  const cutter = buildPeakedArchCutter(csg, scope, cordWidth, cordHeight, 40.0, rStart, rEnd, angleDeg, -0.5);
  let out = scope.track(solid.subtract(cutter));
  // Add 2 symmetric 37.7 deg strain-relief retention nibs inside channel walls (always CCW in YZ!)
  const nibSpan = 6.0;
  const rMid = Math.min(rEnd - 4, Math.max(rStart + 6, rEnd - 10));
  for (const side of [-1, 1]) {
    const wallY = side * (cordWidth * 0.5);
    const tipY = side * (cordWidth * 0.5 - 0.45);
    const baseY = wallY + side * 0.4;
    const nibPoly = side > 0
      ? [[tipY, 1.9], [baseY, 0.8], [baseY, 4.0], [tipY, 2.9]]
      : [[baseY, 0.8], [tipY, 1.9], [tipY, 2.9], [baseY, 4.0]];
    const cs = scope.track(csg.CrossSection.ofPolygons([nibPoly]));
    const raw = scope.track(csg.Manifold.extrude(cs, nibSpan));
    const oriented = scope.track(raw.rotate([90, 0, 90]).translate([rMid, 0, 0]).rotate([0, 0, angleDeg]));
    out = scope.track(out.add(oriented));
  }
  return out;
}

function buildBaseRevolveSolid(csg, scope, cfg) {
  const { boreR, shelfZ, shelfThickness, wellR, seatZ, seatR, trackR, outerTopR, outerBotR, collarTopZ } = cfg;
  const coneBotZ = 22.0;
  const boreBotZ = shelfZ - shelfThickness;
  // Closed CCW half-plane profile (r, z) in Manifold revolve coordinates
  const rz = [
    [42.0, 0.0],
    [outerBotR, 0.0],
    [outerTopR, 48.0],
    [outerTopR, collarTopZ],
    [trackR, collarTopZ],
    [trackR, seatZ],
    [seatR, seatZ],
    [wellR, seatZ],
    [wellR, shelfZ],
    [boreR, shelfZ],
    [boreR, boreBotZ],
    [wellR, coneBotZ],
    [42.0, 0.0]
  ];
  const poly = rz.slice(0, -1).map(([r, z]) => [r, z]);
  const cs = scope.track(csg.CrossSection.ofPolygons([poly]));
  return scope.track(csg.Manifold.revolve(cs, 96));
}

function buildStralaBaseManifold(csg, scope, opts = {}) {
  const spec = STRALA_E14_LAMP_SPEC;
  const boreR = Number(opts.e14BoreMm ?? spec.e14BoreMm) * 0.5;
  const seatR = Number(opts.bayonetSeatDiaMm ?? spec.bayonetSeatDiaMm) * 0.5 + Number(opts.bayonetRadialClearanceMm ?? spec.bayonetRadialClearanceMm);
  const trackR = seatR + 2.9; // clears 44 + 2.6 = 46.6 mm cam lobe by +0.65 mm radial
  const cfg = {
    boreR,
    shelfZ: Number(opts.clampShelfTopZMm ?? spec.clampShelfTopZMm),
    shelfThickness: Number(opts.clampShelfThicknessMm ?? spec.clampShelfThicknessMm),
    wellR: 34.0, // Ø68 mm well: +12 mm radial finger clearance around 44 mm collar nut
    seatZ: Number(opts.shadeBaseSeatZMm ?? spec.shadeBaseSeatZMm),
    seatR,
    trackR,
    outerTopR: 52.0,
    outerBotR: 58.0,
    collarTopZ: 69.5
  };

  let solid = buildBaseRevolveSolid(csg, scope, cfg);

  // 1. Subtract 3 gothic-arch tripod leg windows at 60, 180, 300 deg (40 deg roof <= 45 deg, rMin=35 keeps inner cone intact)
  for (const ang of [60, 180, 300]) {
    const win = buildPeakedArchCutter(csg, scope, 48.0, 11.0, 40.0, 35.0, 64.0, ang, -0.5);
    solid = scope.track(solid.subtract(win));
  }

  // 2. Subtract 6 vertical chimney vent slots around collar nut (R = 24.2..32.5 mm, 0 deg walls)
  for (let k = 0; k < 6; k++) {
    const slotW = 5.6;
    const r0 = 24.2, r1 = 32.5;
    const rect = csg.CrossSection.ofPolygons([[[r0, -slotW * 0.5], [r1, -slotW * 0.5], [r1, slotW * 0.5], [r0, slotW * 0.5]]]);
    scope.track(rect);
    const slotCyl = scope.track(csg.Manifold.extrude(rect, 38.0).translate([0, 0, 18.0]).rotate([0, 0, k * 60 + 30]));
    solid = scope.track(solid.subtract(slotCyl));
  }

  // 3. Subtract 3 upper neck side vents (Z = 45.5..54.5 mm, below Z=58 seat) at 60, 180, 300 deg
  for (const ang of [60, 180, 300]) {
    const nv = buildPeakedArchCutter(csg, scope, 12.0, 48.8, 40.0, 30.0, 56.0, ang, 45.5);
    solid = scope.track(solid.subtract(nv));
  }

  // 4. Add 3 bayonet locking ramps + end stops on upper rim (Z = 58..68.5 mm, rStopInner clears 44mm neck by +0.5 mm)
  solid = addBayonetLockTabs(csg, scope, solid, {
    zSeat: cfg.seatZ,
    zTop: cfg.collarTopZ,
    rTrackInner: cfg.trackR,
    rStopInner: cfg.seatR + 0.05,
    rOuter: cfg.outerTopR
  });

  // 5. Cut 6.8 mm recessed bottom cord channel + strain clip along Leg 1 (0 deg)
  solid = addCordChannelAndClip(csg, scope, solid, {
    cordWidth: Number(opts.cordChannelWidthMm ?? spec.cordChannelWidthMm),
    cordHeight: Number(opts.cordChannelHeightMm ?? spec.cordChannelHeightMm),
    rStart: 36.0,
    rEnd: 62.0,
    angleDeg: 0
  });

  return solid;
}

function buildStralaFitCouponManifold(csg, scope, opts = {}) {
  const spec = STRALA_E14_LAMP_SPEC;
  const boreR = Number(opts.e14BoreMm ?? spec.e14BoreMm) * 0.5;
  const seatR = Number(opts.bayonetSeatDiaMm ?? spec.bayonetSeatDiaMm) * 0.5 + Number(opts.bayonetRadialClearanceMm ?? spec.bayonetRadialClearanceMm);
  const trackR = seatR + 2.9;
  const outerR = 49.3;
  const seatZ = 2.0;
  const topZ = 13.5;

  // Compact ~15-minute 2-pocket C-arc physical fit coupon (-16..214 deg, 230 deg sweep):
  // Tests 28.5 mm E14 bore, 44 mm nut clearance, 2 opposite 88.9 mm bayonet locks, and 6.8 mm cord clip.
  const hubPts = [
    [boreR, 0.0], [21.0, 0.0], [21.0, seatZ], [boreR, seatZ]
  ];
  const hubCs = scope.track(csg.CrossSection.ofPolygons([hubPts]));
  let solid = scope.track(csg.Manifold.revolve(hubCs, 72));

  const ringFloor = scope.track(buildSectorPrism(csg, 42.8, outerR, 0.0, seatZ, -16, 214, 48));
  const ringWall = scope.track(buildSectorPrism(csg, trackR, outerR, seatZ - 0.05, topZ, -16, 214, 48));
  solid = scope.track(solid.add(ringFloor).add(ringWall));

  // 3 radial spokes distributed across the C-arc (0, 95, 190 deg) for rigid bore-to-collar concentricity
  for (const ang of [0, 95, 190]) {
    const spokeW = 5.6;
    const spCs = scope.track(csg.CrossSection.ofPolygons([[[19.0, -spokeW * 0.5], [44.2, -spokeW * 0.5], [44.2, spokeW * 0.5], [19.0, spokeW * 0.5]]]));
    const spoke = scope.track(csg.Manifold.extrude(spCs, seatZ).rotate([0, 0, ang]));
    solid = scope.track(solid.add(spoke));
  }

  // Add outer cord-channel test tab on Leg 1 (0 deg, R=48.0..58.5, Z=0..10.2 mm) so 6.8 mm cord channel + clip have full roof clearance
  const tabCs = scope.track(csg.CrossSection.ofPolygons([[[48.0, -7.2], [58.5, -7.2], [58.5, 7.2], [48.0, 7.2]]]));
  const cordTab = scope.track(csg.Manifold.extrude(tabCs, 10.2));
  solid = scope.track(solid.add(cordTab));

  // Add 2 bayonet locking tabs (pockets 0 @ 0 deg & 1 @ 120 deg) inside -16..214 deg arc
  solid = addBayonetLockTabs(csg, scope, solid, {
    zSeat: seatZ,
    zTop: topZ,
    rTrackInner: trackR,
    rStopInner: seatR + 0.05,
    rOuter: outerR,
    pockets: [0, 1],
    stopEndDeg: 94
  });

  // Cut 6.8 mm cord channel + retention nibs through the outer cord-test tab (R=47.5..60.5)
  solid = addCordChannelAndClip(csg, scope, solid, {
    cordWidth: Number(opts.cordChannelWidthMm ?? spec.cordChannelWidthMm),
    cordHeight: Number(opts.cordChannelHeightMm ?? spec.cordChannelHeightMm),
    rStart: 47.5,
    rEnd: 60.5,
    angleDeg: 0
  });

  return solid;
}

function manifoldToYUpGeometry(solid, THREE) {
  const mesh = solid.getMesh();
  const numProp = mesh.numProp || 3;
  const pos = new Float32Array(mesh.numVert * 3);
  for (let i = 0; i < mesh.numVert; i++) {
    // Manifold Z-up (mx, my, mz) -> SKETCH3D Three.js Y-up (mx, mz, -my)
    pos[i * 3] = mesh.vertProperties[i * numProp];
    pos[i * 3 + 1] = mesh.vertProperties[i * numProp + 2];
    pos[i * 3 + 2] = -mesh.vertProperties[i * numProp + 1];
  }
  const geom = createCompatGeometry(pos, null, new Uint32Array(mesh.triVerts), null, THREE);
  geom.computeVertexNormals?.();
  return geom;
}

export function buildStralaGeneratorGeometry(generatorName, lampParams = {}, THREE = globalThis.THREE) {
  const csg = getCsg();
  if (!csg) return null;
  const scope = new CsgScope();
  try {
    const solid = generatorName === 'strala_fit_coupon'
      ? buildStralaFitCouponManifold(csg, scope, lampParams)
      : buildStralaBaseManifold(csg, scope, lampParams);
    const geom = manifoldToYUpGeometry(solid, THREE);
    geom.computeBoundingBox?.();
    if (geom.boundingBox) {
      geom.translate(0, -geom.boundingBox.min.y, 0);
      geom.computeBoundingBox();
    }
    return geom;
  } finally {
    scope.dispose();
  }
}

/**
 * Deterministic 3D E14 + SOLHETTA LED bulb cavity clearance proof across Z slices.
 */
export function auditStralaAssemblyClearance(shadeGeom, options = {}) {
  const spec = { ...STRALA_E14_LAMP_SPEC, ...options };
  const pos = shadeGeom?.attributes?.position;
  if (!pos || pos.count < 3) return { passed: false, reason: 'Missing shade geometry' };
  shadeGeom.computeBoundingBox?.();
  const minY = shadeGeom.boundingBox?.min?.y ?? 0;
  const maxY = shadeGeom.boundingBox?.max?.y ?? 0;
  const shadeH = maxY - minY;
  const wallMm = Number(options.wallWidthMm ?? 0.60);
  // In assembly Z: clamp shelf at 50 mm, E14 socket top lip at ~72 mm (14 mm inside shade above Z=58 seat)
  // Exposed E14 LED bulb (Ø45 x 75 mm overall, ~18 mm screw cap inside socket -> ~57 mm exposed; also test worst-case full 75 mm above seat)
  const socketAboveSeatMm = Number(options.socketProtrusionMm ?? 14.0);
  const bulbExposedMm = Number(options.bulbExposedMm ?? 61.0);
  const bulbTopShadeZ = socketAboveSeatMm + bulbExposedMm; // 75 mm above shade base
  const bulbR = spec.bulbOdMm * 0.5;
  const socketR = spec.threadNominalMm * 0.5;

  let minRadialGapMm = Infinity;
  let worstZMm = 0;
  const slices = [];
  for (let z = 1.0; z <= shadeH - 0.5; z += 2.0) {
    let minR = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) - minY;
      if (Math.abs(y - z) <= 1.1) {
        const r = Math.hypot(pos.getX(i), pos.getZ(i));
        if (r > 0.5 && r < minR) minR = r;
      }
    }
    if (!Number.isFinite(minR)) continue;
    const innerR = minR - wallMm;
    let keepoutR = 0;
    if (z <= socketAboveSeatMm) keepoutR = Math.max(socketR, bulbR * 0.7);
    else if (z <= bulbTopShadeZ - bulbR) keepoutR = bulbR;
    else if (z <= bulbTopShadeZ) {
      const dz = z - (bulbTopShadeZ - bulbR);
      keepoutR = Math.sqrt(Math.max(0, bulbR * bulbR - dz * dz));
    }
    if (keepoutR > 0) {
      const gap = innerR - keepoutR;
      if (gap < minRadialGapMm) { minRadialGapMm = gap; worstZMm = z; }
      slices.push({ shadeZMm: +z.toFixed(1), innerShadeRMm: +innerR.toFixed(2), keepoutRMm: +keepoutR.toFixed(2), radialGapMm: +gap.toFixed(2) });
    }
  }
  const verticalAirGapMm = +(shadeH - wallMm - bulbTopShadeZ).toFixed(2);
  const passed = minRadialGapMm >= spec.minAirGapMm && verticalAirGapMm >= spec.minAirGapMm;
  return {
    passed,
    shadeHeightMm: +shadeH.toFixed(2),
    bulbEnvelopeTopShadeZMm: +bulbTopShadeZ.toFixed(2),
    minRadialGapMm: Number.isFinite(minRadialGapMm) ? +minRadialGapMm.toFixed(2) : 0,
    worstZMm: +worstZMm.toFixed(1),
    verticalAirGapMm,
    requiredMinGapMm: spec.minAirGapMm,
    slices
  };
}
