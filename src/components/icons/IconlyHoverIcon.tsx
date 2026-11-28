/* ═══════════════════════════════════════════════════════════════
   Shared "hover-to-play" icon wrapper for Iconly Pro icons.

   LICENSED 2026-10-17 (the owner bought the Iconly Lifetime commercial licence,
   $189 — covers StoryTown's commercial web-app use). Files served locally from
   public/icons/iconly/ (see src/components/icons/iconly-picks-data.ts).

   Rules (the owner, 2026-10-17):
   • Static at rest, animates ONCE per hover — "not moving the whole time".
   • The resting picture IS the first frame of the same animation (<key>.png is
     frame 0 of <key>.gif), so nothing changes shape when it starts or stops.
   • Touching the whole BUTTON/box starts it, not just the little icon: the
     listener sits on the nearest clickable parent (button / [role=button] /
     .bible-dock-icon-wrapper / .bible-dock-mood-wrap), falling back to itself.
   ═══════════════════════════════════════════════════════════════ */
'use client';
import React from 'react';
import { FREE_ICONS, freeIconFor } from './free-icon-picks';

const HOVER_BOX = 'button, [role="button"], a, .bible-dock-icon-wrapper, .bible-dock-mood-wrap';

export function IconlyHoverIcon({
  gif, png, size = 20, alt = '', durationMs = 1500, tone = 'light', still = false,
}: {
  gif: string; png: string; size?: number; alt?: string; durationMs?: number
  tone?: 'light' | 'gold'
  /** Menus pass still — the icon never swaps to the GIF. House rule: MENU icons are STILL,
      only page/toolbar icons animate. */
  still?: boolean
}) {
  const [playing, setPlaying] = React.useState(false);
  const [playKey, setPlayKey] = React.useState(0);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const spanRef = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    if (still) return;               // menu icons never move
    const self = spanRef.current;
    if (!self) return;
    const box = (self.parentElement?.closest(HOVER_BOX) as HTMLElement | null) ?? self;
    const onEnter = () => {
      setPlaying(true);
      setPlayKey((k) => k + 1);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setPlaying(false), durationMs);
    };
    box.addEventListener('mouseenter', onEnter);
    return () => {
      box.removeEventListener('mouseenter', onEnter);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [durationMs, still]);

  // Public copy (no Iconly files shipped): the Lucide twin, still — same box, same tone.
  if (FREE_ICONS) {
    const Free = freeIconFor(png);
    return (
      <span ref={spanRef} className="iconly-hover-icon" aria-hidden
        style={{ display: 'inline-flex', width: size, height: size, flexShrink: 0, color: tone === 'gold' ? '#e8b04a' : undefined }}>
        <Free size={size} strokeWidth={1.75} aria-label={alt || undefined} />
      </span>
    );
  }

  // Black-on-transparent artwork → light grey on the dark app, or the house gold (#e8b04a).
  const filter = tone === 'gold'
    ? 'invert(72%) sepia(52%) saturate(620%) hue-rotate(352deg) brightness(98%)'
    : 'var(--iconly-filter, invert(1) brightness(1.5))'; // theme-aware: globals.css --iconly-filter

  return (
    <span
      ref={spanRef}
      className="iconly-hover-icon"
      aria-hidden
      style={{ display: 'inline-flex', width: size, height: size, flexShrink: 0 }}
    >
      <img
        key={!still && playing ? `play-${playKey}` : 'rest'}
        src={!still && playing ? gif : png}
        width={size}
        height={size}
        draggable={false}
        style={{ filter, objectFit: 'contain', pointerEvents: 'none' }}
        alt={alt}
      />
    </span>
  );
}
