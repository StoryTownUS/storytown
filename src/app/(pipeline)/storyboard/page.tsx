'use client';

/**
 * /storyboard — Storyboard workspace route page (Slice 4)
 *
 * Zero-write: no useEffect, no setCurrentStep, no store interaction.
 * Sub-tabs via ?tab= query param:
 *   - storyboard (default, step 6): ReviewPage
 *   - shots (step 4): ReviewPage
 * Route-based step derivation from pathname + tab.
 * Zoom is applied centrally at the pipeline layout level (A11).
 */

import ReviewPage from '@/components/pipeline/ReviewPage';

export default function StoryboardPage() {
  return <ReviewPage />;
}
