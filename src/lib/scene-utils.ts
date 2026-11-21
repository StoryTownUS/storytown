/* ─── Scene Utilities ─── */

import type { LightingStyle } from '@/lib/imageTypes';

/**
 * Derive the effective lighting for a scene.
 * If the scene has an explicit `lighting` override, use it.
 * Otherwise, infer from `timeOfDay`.
 */
export function deriveLighting(
  timeOfDay: string,
  explicitLighting?: LightingStyle
): LightingStyle {
  if (explicitLighting) return explicitLighting;

  switch (timeOfDay) {
    case 'morning':
      return 'natural';
    case 'midday':
      return 'natural';
    case 'golden-hour':
      return 'golden-hour';
    case 'evening':
      return 'dramatic';
    case 'night':
      return 'night';
    case 'overcast':
      return 'overcast';
    default:
      return 'natural';
  }
}
