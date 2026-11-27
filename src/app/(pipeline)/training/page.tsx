'use client';

/** /training — Training Studio (Pro). Thin route page; the pipeline layout gives it the app header. */
import { Suspense } from 'react';
import TrainingStudio from '@/components/training/TrainingStudio';

export default function TrainingPage() {
  return (
    <Suspense fallback={null}>
      <TrainingStudio />
    </Suspense>
  );
}
