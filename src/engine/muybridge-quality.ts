/* ═══════════════════════════════════════════════════════════════════════
   MUYBRIDGE QUALITY GATE
   
   Client-side coherence scoring between consecutive video clips.
   Compares HSV color histograms to detect lighting/tone mismatches.
   Connects to §1 tension system via entropy flags.
   
   Thresholds: 🟢 ≥ 0.75 | 🟡 0.60–0.74 | 🔴 < 0.60
   ═══════════════════════════════════════════════════════════════════════ */

import type { Shot } from '@/lib/types';

/* ─── Types ─── */

export interface ClipQualityReport {
  shotIndex: number;
  coherenceScore: number;       // 0–1 (vs previous shot)
  framingVariety: boolean;      // different framing from previous
  flags: string[];              // human-readable issues
  pass: boolean;                // coherence >= 0.65
  label: 'good' | 'review' | 'poor';
}

/* ─── HSV Histogram Comparison ─── */

/** 
 * Convert RGB pixel to HSV.
 * H: 0–360, S: 0–1, V: 0–1.
 */
function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
      case g: h = ((b - r) / d + 2) * 60; break;
      case b: h = ((r - g) / d + 4) * 60; break;
    }
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

/**
 * Build a quantized HSV histogram from image data.
 * H: 12 bins (30° each), S: 4 bins, V: 4 bins → 192 bins total.
 */
function buildHsvHistogram(imageData: ImageData): number[] {
  const H_BINS = 12;
  const S_BINS = 4;
  const V_BINS = 4;
  const bins = new Array(H_BINS * S_BINS * V_BINS).fill(0);
  const data = imageData.data;
  const len = data.length;
  let totalPixels = 0;

  // Sample every 4th pixel for performance
  for (let i = 0; i < len; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [h, s, v] = rgbToHsv(r, g, b);

    const hBin = Math.min(H_BINS - 1, Math.floor(h / 30));
    const sBin = Math.min(S_BINS - 1, Math.floor(s * S_BINS));
    const vBin = Math.min(V_BINS - 1, Math.floor(v * V_BINS));

    bins[hBin * S_BINS * V_BINS + sBin * V_BINS + vBin]++;
    totalPixels++;
  }

  // Normalize
  if (totalPixels > 0) {
    for (let i = 0; i < bins.length; i++) {
      bins[i] /= totalPixels;
    }
  }

  return bins;
}

/**
 * Compare two HSV histograms using histogram intersection.
 * Returns similarity in [0, 1] (1 = identical).
 */
function histogramSimilarity(hist1: number[], hist2: number[]): number {
  let intersection = 0;
  for (let i = 0; i < hist1.length; i++) {
    intersection += Math.min(hist1[i], hist2[i]);
  }
  return intersection; // already normalized since both histograms sum to ~1
}

/* ─── Frame Image Data Extraction ─── */

/**
 * Extract ImageData from a data URL or video frame.
 * Returns null if extraction fails.
 */
function imageDataFromDataUrl(dataUrl: string, targetWidth = 320): Promise<ImageData | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const scale = targetWidth / img.width;
      const w = targetWidth;
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(null); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(ctx.getImageData(0, 0, w, h));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/* ─── Quality Scoring ─── */

/**
 * Score coherence between two consecutive clips.
 * Uses the storyboard images (approved frames) as proxy when video frames aren't available.
 * 
 * @param prevFrame - data URL of previous shot's last frame (or storyboard image)
 * @param currFrame - data URL of current shot's first frame (or storyboard image)
 * @param prevShot - previous Shot definition (for framing comparison)
 * @param currShot - current Shot definition
 */
export async function scoreCoherence(
  prevFrame: string,
  currFrame: string,
  prevShot?: Shot,
  currShot?: Shot,
): Promise<Omit<ClipQualityReport, 'shotIndex'>> {
  const flags: string[] = [];

  // 1. HSV histogram comparison
  const [prevData, currData] = await Promise.all([
    imageDataFromDataUrl(prevFrame),
    imageDataFromDataUrl(currFrame),
  ]);

  let coherenceScore = 0.5; // fallback if extraction fails
  if (prevData && currData) {
    const prevHist = buildHsvHistogram(prevData);
    const currHist = buildHsvHistogram(currData);
    coherenceScore = histogramSimilarity(prevHist, currHist);
  } else {
    flags.push('frame_extraction_failed');
  }

  // 2. Framing variety check
  const prevFraming = prevShot?.grammarLock?.framing;
  const currFraming = currShot?.grammarLock?.framing;
  const framingVariety = !prevFraming || !currFraming || prevFraming !== currFraming;
  if (!framingVariety) {
    flags.push('framing_repetition');
  }

  // 3. Lighting/tone mismatch flag
  if (coherenceScore < 0.5) {
    flags.push('lighting_mismatch');
  }

  // 4. Label
  const label: ClipQualityReport['label'] =
    coherenceScore >= 0.75 ? 'good' :
    coherenceScore >= 0.60 ? 'review' :
    'poor';

  return {
    coherenceScore: Math.round(coherenceScore * 100) / 100,
    framingVariety,
    flags,
    pass: coherenceScore >= 0.65,
    label,
  };
}
