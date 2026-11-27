"use client";

import * as React from "react";

/**
 * Ripple Circles — from 21st.dev (ruixen.ui)
 * Restyled to Story Town golden metallic palette.
 *
 * Three-tone metallic gold on each ring:
 *   - Highlight: bright warm cream (top, where light catches)
 *   - Mid-gold:  rich saturated gold (ring body)
 *   - Shadow:    deep warm copper (bottom, where shadow sits)
 */

/* ── Per-ring style configs (innermost → outermost) ── */
const RINGS: {
  inset: string;
  borderTop: string;
  borderSide: string;
  borderBottom: string;
  bgTop: string;
  bgMid: string;
  bgBot: string;
  shimmerPeak: number;
  rippleDelay: string;
  shimmerDelay: string;
  z: number;
}[] = [
  {
    inset: '40%',
    borderTop:    '2px solid rgba(255, 210, 130, 0.95)',
    borderSide:   '1.5px solid rgba(210, 150, 50, 0.80)',
    borderBottom: '1.5px solid rgba(150, 85, 15, 0.60)',
    bgTop:  'rgba(255, 220, 150, 0.55)',
    bgMid:  'rgba(218, 155, 55, 0.45)',
    bgBot:  'rgba(160, 90, 20, 0.32)',
    shimmerPeak: 0.24,
    rippleDelay: '0s',
    shimmerDelay: '0.5s',
    z: 98,
  },
  {
    inset: '30%',
    borderTop:    '1.5px solid rgba(255, 205, 120, 0.80)',
    borderSide:   '1.5px solid rgba(200, 135, 40, 0.62)',
    borderBottom: '1px solid rgba(140, 75, 10, 0.45)',
    bgTop:  'rgba(255, 212, 135, 0.42)',
    bgMid:  'rgba(208, 142, 45, 0.32)',
    bgBot:  'rgba(150, 82, 18, 0.22)',
    shimmerPeak: 0.18,
    rippleDelay: '0.3s',
    shimmerDelay: '0.8s',
    z: 97,
  },
  {
    inset: '20%',
    borderTop:    '1.5px solid rgba(242, 195, 110, 0.60)',
    borderSide:   '1px solid rgba(190, 125, 35, 0.44)',
    borderBottom: '1px solid rgba(130, 68, 8, 0.30)',
    bgTop:  'rgba(238, 198, 118, 0.32)',
    bgMid:  'rgba(198, 130, 40, 0.22)',
    bgBot:  'rgba(142, 75, 15, 0.15)',
    shimmerPeak: 0.12,
    rippleDelay: '0.6s',
    shimmerDelay: '1.1s',
    z: 96,
  },
  {
    inset: '10%',
    borderTop:    '1px solid rgba(232, 185, 100, 0.40)',
    borderSide:   '1px solid rgba(180, 115, 30, 0.28)',
    borderBottom: '1px solid rgba(120, 62, 5, 0.20)',
    bgTop:  'rgba(228, 185, 108, 0.20)',
    bgMid:  'rgba(188, 118, 32, 0.14)',
    bgBot:  'rgba(132, 68, 10, 0.08)',
    shimmerPeak: 0.08,
    rippleDelay: '0.9s',
    shimmerDelay: '1.4s',
    z: 95,
  },
  {
    inset: '0',
    borderTop:    '1px solid rgba(222, 175, 90, 0.24)',
    borderSide:   '1px solid rgba(170, 105, 25, 0.16)',
    borderBottom: '1px solid rgba(110, 58, 5, 0.12)',
    bgTop:  'rgba(218, 175, 100, 0.12)',
    bgMid:  'rgba(178, 108, 28, 0.07)',
    bgBot:  'transparent',
    shimmerPeak: 0.05,
    rippleDelay: '1.2s',
    shimmerDelay: '1.7s',
    z: 94,
  },
];

export const RippleCircles: React.FC = () => {
  return (
    <div style={{ position: 'relative', width: 125, height: 125 }}>
      {/* Radial glow — warm cream center fading through saturated gold */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(255, 230, 170, 0.58) 0%, rgba(218, 155, 55, 0.35) 25%, rgba(160, 90, 20, 0.16) 50%, transparent 70%)',
          pointerEvents: 'none',
        }}
      />

      {RINGS.map((ring, i) => (
        <span
          key={i}
          style={{
            position: 'absolute',
            borderRadius: '50%',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            inset: ring.inset,
            zIndex: ring.z,

            /* Per-side metallic border */
            borderTop: ring.borderTop,
            borderRight: ring.borderSide,
            borderLeft: ring.borderSide,
            borderBottom: ring.borderBottom,

            /* Shimmer (cream-white flash) over vertical metallic gradient */
            backgroundImage: `
              linear-gradient(
                105deg,
                transparent 20%,
                rgba(255, 248, 230, ${ring.shimmerPeak * 0.6}) 45%,
                rgba(255, 248, 230, ${ring.shimmerPeak}) 50%,
                rgba(255, 248, 230, ${ring.shimmerPeak * 0.6}) 55%,
                transparent 80%
              ),
              linear-gradient(to bottom, ${ring.bgTop}, ${ring.bgMid}, ${ring.bgBot})
            `,
            backgroundSize: '200% 100%, 100% 100%',

            animation: `ripple 3.5s infinite ease-in-out ${ring.rippleDelay}, shimmer 4s infinite linear ${ring.shimmerDelay}`,
          }}
        />
      ))}
    </div>
  );
};
