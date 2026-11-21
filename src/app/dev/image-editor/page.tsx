'use client';
/* DEV HARNESS — renders the real ImageEditLightbox so we can screenshot the chrome.
   Not linked anywhere; /dev/image-editor only. Safe to delete. */
import { useState } from 'react';
import dynamic from 'next/dynamic';
import '@/components/ImageEditLightbox.css';

const ImageEditLightbox = dynamic(
  () => import('@/components/ImageEditLightbox').then(m => m.ImageEditLightbox),
  { ssr: false },
);

const SAMPLE = 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=900&q=80';

export default function DevImageEditorPage() {
  const [open, setOpen] = useState(true);
  // ?mode=crop|adjust|… opens straight on that tool (for screenshots).
  const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const startMode = qs?.get('mode') || 'describe';
  const imgUrl = qs?.get('img') || SAMPLE; // ?img=… to try another picture (e.g. a wide one)
  return (
    <div style={{ minHeight: '100vh', background: '#05070c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {!open && <button onClick={() => setOpen(true)} style={{ padding: 12 }}>Open editor</button>}
      {open && (
        <ImageEditLightbox
          imageUrl={imgUrl}
          label="Nous · main image"
          initialMode={startMode as 'describe'}
          onClose={() => setOpen(false)}
          onPrev={() => {}}
          onNext={() => {}}
          onRegenerate={() => {}}
          onDelete={() => {}}
          contextPanel={{
            title: 'Nous — sent to model',
            fields: [
              { label: 'Subject', value: 'Nous' },
              { label: 'Gender', value: 'female' },
              { label: 'Hair', value: 'blue' },
              { label: 'Wardrobe', value: 'headphones' },
            ],
            promptBase: 'Nous, female, blue hair, wearing headphones.',
          }}
        />
      )}
    </div>
  );
}
