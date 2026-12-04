/**
 * SKETCH3D — Stage 4/5 Telemetry, Filament Material & Slicer Sync Helpers
 * ======================================================================
 * Keeps Stage 4 pitch readout, Stage 5 filament material unit labels,
 * Z=0 bed-contact safety banner, and auto-derived slicer profile in sync.
 */

import { analyzeBedContact, analyzeMeshOverhangs } from '../export/stlExporter.js';
import { resolveAutoSlicerProfile } from '../export/threemfExporter.js';
import { getPrinterProfile, checkBoundsFitPrinter } from '../export/printerProfile.js';
import { isPartOpenBottom } from '../export/threemfLayout.js';
import { auditTaperCooling } from '../export/taperCoolingAudit.js';

export const PROFILE_SUMMARIES = {
  standard: 'spiral_mode: 0 · wall_loops: 3 · infill: 20% · layer: 0.20mm',
  multi_perimeter: 'spiral_mode: 0 · wall_loops: 4 · hollow_shell · layer: 0.20mm',
  vase: 'spiral_mode: 1 · wall: 0.65mm · layer: 0.20mm',
  clear_pla_vase: 'spiral_mode: 1 · wall: 0.60mm · classic · 20mm/s · 225°C · fan: 0% · flow: 1.02',
  basket_weave_arachne: 'wall_generator: arachne · loops: 2 · layer: 0.2 · overhang: 10mm/s · support: 0',
  clear_glass: 'fan: 0% · flow: 1.05 · alignedrectilinear · 25mm/s',
  lfam: 'nozzle: 0.8mm · wall: 1.20mm · layer: 0.40mm'
};

export function formatSlicerProfileSummary(profile = 'standard', parts = [], taperAudit = null) {
  const base = PROFILE_SUMMARIES[profile] || '';
  const list = Array.isArray(parts) ? parts : [];
  const anyOpen = list.length > 0 && list.some(isPartOpenBottom);
  const openSuffix = anyOpen
    ? (list.every(isPartOpenBottom) ? 'bottom_shell_layers: 0 (open bottom)' : 'bottom_shell_layers: 0 (per-part open bottom)')
    : '';
  const taperSuffix = (profile === 'clear_pla_vase' && taperAudit?.autoApplied)
    ? 'taper: 225→214→202°C / 0→40% fan'
    : '';
  return [base, openSuffix, taperSuffix].filter(Boolean).join(' · ');
}

export function syncSlicerProfileSummary(state, taperAudit = null) {
  const sum = document.getElementById('slicerProfileSummary');
  if (sum) sum.textContent = formatSlicerProfileSummary(state?.slicerProfile, state?.parts, taperAudit);
}

export function getActiveFilamentMaterial(state, part) {
  if (part?.polymerManual && (part.polymer === 'PLA' || part.polymer === 'PETG' || part.polymer === 'ABS')) {
    return part.polymer;
  }
  if (state?.slicerProfile === 'clear_glass') return 'PETG';
  if (state?.slicerProfile === 'clear_pla_vase') return 'PLA';
  if (part?.polymer === 'PETG' || part?.polymer === 'ABS') return part.polymer;
  return 'PLA';
}

export function getPartEffectiveHeightMm(part) {
  if (part?.type === 'revolve' && part.points?.length >= 2) {
    let minY = Infinity, maxY = -Infinity;
    for (const pt of part.points) {
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    return Math.max(1, maxY - minY);
  }
  return Math.max(1, part?.extrudeHeight || 8);
}

export function syncPitchReadout(state, part) {
  const el = document.getElementById('texturePitchVal');
  if (!el || !part) return;
  const h = getPartEffectiveHeightMm(part) * (state?.scaleMode === 'mini' ? 0.4 : (state?.scaleMode === 'half' ? 0.5 : 1));
  const w = Math.max(1, Number(part.textureFreq || 24));
  el.textContent = `Pitch: ${(h / w).toFixed(2)} mm (${h.toFixed(1)}/${w})`;
}

export function syncBedContactStatus(meshes, state = null) {
  const el = document.getElementById('bedContactWarning');
  if (!el) return;
  if (!meshes || meshes.length === 0) {
    el.textContent = 'Z=0 Bed Contact: --';
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#1e1e2a] bg-[#07070b] text-zinc-400';
    return;
  }
  const c = analyzeBedContact(meshes);
  const brimOn = Boolean(state?.brimEnabled);
  const brimW = Number(state?.brimWidthMm ?? 5);
  const hasOpenSpiral = Boolean(state?.parts?.some(isPartOpenBottom)) &&
    (state?.slicerProfile === 'clear_pla_vase' || state?.slicerProfile === 'vase');
  if (c.isLowContact) {
    el.textContent = brimOn
      ? `✓ Low Z=0 Contact (${c.contactAreaMm2} mm²) · Outer Brim ${brimW}mm active`
      : `⚠ Low Z=0 Contact (${c.contactAreaMm2} mm²) · ${hasOpenSpiral ? `Add outer brim >= ${brimW}mm for open-bottom spiral` : 'Add brim or flatten base'}`;
  } else if (hasOpenSpiral && !brimOn) {
    el.textContent = `⚠ Open-Bottom Spiral (${c.contactAreaMm2} mm²) · Add outer brim >= 5mm for bed adhesion`;
  } else {
    el.textContent = `✓ Flat Z=0 Contact (${c.contactAreaMm2} mm² · ${Math.round(c.contactRatio * 100)}%)${brimOn ? ` · Brim ${brimW}mm` : ''}`;
  }
  el.className = (c.isLowContact || hasOpenSpiral) && !brimOn
    ? 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#FEFF00]/60 bg-[#FEFF00]/15 text-[#FEFF00]'
    : 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#00E56D]/40 bg-[#00E56D]/10 text-[#00E56D]';
}

export function syncOverhangStatus(meshes) {
  const el = document.getElementById('overhangWarning');
  if (!el) return null;
  if (!meshes || meshes.length === 0) {
    el.textContent = 'Overhang (<= 45°): --';
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#1e1e2a] bg-[#07070b] text-zinc-400';
    return null;
  }
  const o = analyzeMeshOverhangs(meshes);
  el.textContent = o.supportFree
    ? `✓ Support-Free (<= 45°) · Peak ${o.maxOverhangDeg.toFixed(1)}°`
    : `⚠ Overhang > 45° (Supports Needed) · Peak ${o.maxOverhangDeg.toFixed(1)}°`;
  el.className = o.supportFree
    ? 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#00E56D]/40 bg-[#00E56D]/10 text-[#00E56D]'
    : 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#FEFF00]/60 bg-[#FEFF00]/15 text-[#FEFF00]';
  return o;
}

export function syncTaperCoolingStatus(meshes, state = null) {
  const el = document.getElementById('taperCoolingWarning');
  const audit = auditTaperCooling(state?.parts || [], meshes, { slicerProfile: state?.slicerProfile || 'standard' });
  syncSlicerProfileSummary(state, audit);
  if (!el) return audit;
  el.textContent = audit.summary;
  if (audit.status === 'none') {
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#1e1e2a] bg-[#07070b] text-zinc-400';
  } else if (audit.status === 'taper_auto_enabled') {
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#73E6F1]/50 bg-[#73E6F1]/10 text-[#73E6F1]';
  } else if (audit.status === 'warn_heat_soak') {
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#FEFF00]/60 bg-[#FEFF00]/15 text-[#FEFF00]';
  } else {
    el.className = 'text-[10px] font-mono px-2.5 py-1.5 rounded-lg border border-[#00E56D]/40 bg-[#00E56D]/10 text-[#00E56D]';
  }
  return audit;
}

const SCALE_TOASTS = {
  mini: '40% Mini Proof (Re-shelled >= 1.2mm Wall)',
  half: '50% Proof Print (Re-shelled >= 1.2mm Wall)',
  swatch: '35mm Swatch (1:1 Ring)',
  full: '100% Full Scale'
};

export function syncProofScaleButtons(mode) {
  const sel = document.getElementById('proofScaleSelect');
  if (sel) sel.value = mode;
  [['scaleFullBtn', 'full'], ['scaleMiniBtn', 'mini'], ['scaleHalfBtn', 'half'], ['scaleSwatchBtn', 'swatch']].forEach(([id, m]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.className = mode === m
      ? 'text-[10px] font-bold px-1.5 py-1 rounded-md bg-[#FEFF00] text-[#020203]'
      : 'text-[10px] font-semibold px-1.5 py-1 rounded-md text-zinc-300';
  });
  return SCALE_TOASTS[mode] || SCALE_TOASTS.full;
}

export function syncAutoSlicerProfile(state, force = false) {
  if (!force && state.slicerProfileManual) { syncSlicerProfileSummary(state); return; }
  state.slicerProfile = resolveAutoSlicerProfile(state.parts, 'auto');
  const sel = document.getElementById('slicerProfileSelect');
  if (sel) sel.value = state.slicerProfile;
  syncSlicerProfileSummary(state);
}

export function syncPrinterFitBadge(fitBadge, dims, printerId = 'bambu_a1') {
  if (!fitBadge) return true;
  const printer = getPrinterProfile(printerId);
  if (!dims) {
    fitBadge.textContent = `${printer.shortLabel} Max: ${printer.bedWidthMm}×${printer.bedDepthMm}×${printer.maxHeightMm} mm`;
    fitBadge.className = 'text-[11px] sm:text-xs font-bold px-2 py-1 rounded-lg bg-[#00E56D]/15 text-[#00E56D] border border-[#00E56D]/40 font-mono';
    return true;
  }
  const fit = checkBoundsFitPrinter({ width: Number(dims.w), depth: Number(dims.d), height: Number(dims.h) }, printer.id);
  fitBadge.textContent = fit.fits
    ? `✓ Fits ${printer.shortLabel} Bed (${dims.w}×${dims.d}×${dims.h}mm)`
    : `⚠️ Exceeds ${printer.shortLabel} Bed (${dims.w}×${dims.d}×${dims.h}mm)`;
  fitBadge.className = fit.fits
    ? 'text-[11px] sm:text-xs font-bold px-2 py-1 rounded-lg bg-[#00E56D]/15 text-[#00E56D] border border-[#00E56D]/40 font-mono'
    : 'text-[11px] sm:text-xs font-bold px-2 py-1 rounded-lg bg-[#FEFF00]/15 text-[#FEFF00] border border-[#FEFF00]/60 font-mono';
  return fit.fits;
}
