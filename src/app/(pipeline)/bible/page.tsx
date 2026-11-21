'use client';

/**
 * /bible — Story Bible workspace route page (Slice 4)
 *
 * Zero-write: no useEffect, no setCurrentStep, no store interaction.
 * Route-based step derivation from pathname '/bible'.
 * Zoom is applied centrally at the pipeline layout level (A11).
 */

import ReviewPage from '@/components/pipeline/ReviewPage';

export default function BiblePage() {
  return <ReviewPage />;
}
