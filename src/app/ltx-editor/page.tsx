'use client';
import dynamic from 'next/dynamic';
const LtxEditorMount = dynamic(() => import('@/components/vpb/ltx/LtxEditorMount'), { ssr: false });

// Story Town: placeholder canvas to prove the center-pane seam (Canvas <-> Preview toggle).
// Replaced by the real Muybridge node graph in the next step.
function PlaceholderCanvas() {
  return (
    <div style={{
      height: '100%', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'repeating-linear-gradient(45deg,#0d0f13,#0d0f13 14px,#111319 14px,#111319 28px)',
      color: '#6d737d', fontFamily: 'system-ui', fontSize: 14, flexDirection: 'column', gap: 8,
    }}>
      <div style={{ fontSize: 18, color: '#a5abb5' }}>Muybridge canvas mounts here</div>
      <div>Toggle &ldquo;Preview&rdquo; (top-right) to see the LTX monitors &middot; timeline stays pinned below</div>
    </div>
  );
}

export default function Page() {
  return (
    <div style={{ height: '100vh', width: '100vw', overflow: 'hidden' }}>
      <LtxEditorMount centerContent={<PlaceholderCanvas />} />
    </div>
  );
}
