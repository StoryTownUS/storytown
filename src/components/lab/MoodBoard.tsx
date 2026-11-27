'use client';

/* ═══════════════════════════════════════════════════════════════
   LOOK SPACE — Visual DNA (evolved per Directive #72 Part B)
   ═══════════════════════════════════════════════════════════════
   Full-screen overlay. Formerly a fixed image grid; now an OPEN
   CANVAS (LookSpaceCanvas): drop images, video clips and audio as
   free-floating reference cards, with the ComfyUI recipe machine
   (test free on the local GPU → save named Looks) on the same
   canvas. The Visual-DNA confirm flow is unchanged: image refs go
   to Gemini Vision, the style description + thumbnails inject
   into every Bible generation prompt.

   #72 design pass: chrome shares the canvas token system (film
   gold, neutral greys), the reference count reads as a progress
   meter toward the 5-image threshold, and the film-grammar dock
   is collapsible so it stops fighting the footer for attention.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { scopedKey } from '@/lib/user-storage';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import LookSpaceCanvas from '@/components/look/LookSpaceCanvas';
import { Ico } from '@/components/look/look-nodes';
import s from '@/components/look/LookSpace.module.css';

const STORAGE_KEY_RAW = 'st_mood_board_refs';
const STYLE_KEY_RAW = 'st_mood_board_style';
const REQUIRED_REFS = 5;

interface MoodBoardProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (images: string[]) => void;
  children?: React.ReactNode;
}

function createThumbnail(dataUrl: string, maxDim = 160): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ratio = Math.min(maxDim / img.width, maxDim / img.height);
      canvas.width = img.width * ratio;
      canvas.height = img.height * ratio;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.6));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// ── Public getters ──
export function getSavedReferences(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(scopedKey(STORAGE_KEY_RAW));
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export function getStyleDescription(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(scopedKey(STYLE_KEY_RAW)) || '';
}

// ── Private setters ──
function saveReferences(thumbnails: string[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(scopedKey(STORAGE_KEY_RAW), JSON.stringify(thumbnails));
}

function saveStyleDescription(desc: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(scopedKey(STYLE_KEY_RAW), desc);
}

// ═══════════════════════════════════════════════════════════════
// LOOK SPACE OVERLAY
// ═══════════════════════════════════════════════════════════════

export default function MoodBoard({ isOpen, onClose, onConfirm, children }: MoodBoardProps) {
  // Image reference data-URIs, reported live by the canvas.
  const [refImages, setRefImages] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  // "Browse references" lives in the Visual Signature panel header — host owns the trigger.
  const [browserOpen, setBrowserOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRefImages([]);
      setAnalyzing(false);
      setAnalysisError(null);
      setBrowserOpen(false);
    }
  }, [isOpen]);

  // ── CONFIRM: Analyze + Save (unchanged Visual-DNA flow) ──
  const handleConfirm = useCallback(async () => {
    if (refImages.length === 0) return;
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const { getProviderConfig } = await import('@/lib/providerStore');
      const userConfig = getProviderConfig();
      const res = await fetch('/api/analyze-mood-board', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          images: refImages,
          providerKeys: {
            googleKey: userConfig.googleKey,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Style analysis failed');

      const thumbnails = await Promise.all(refImages.map(u => createThumbnail(u)));
      saveReferences(thumbnails);
      saveStyleDescription(data.styleDescription);

      onConfirm(refImages);
      onClose();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  }, [refImages, onConfirm, onClose]);

  if (!isOpen) return null;
  const imageCount = refImages.length;
  const isReady = imageCount >= REQUIRED_REFS;
  const pct = Math.min(100, (imageCount / REQUIRED_REFS) * 100);

  return createPortal(
    <div className={s.shell}>
      {/* ── Header ── */}
      <div className={`${s.bar} ${s.barTop}`}>
        <div className={s.mark}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 15c6.667-6 13.333 0 20-6" />
            <path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993" />
            <path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993" />
          </svg>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className={s.title}>Look Space</div>
          <div className={s.subtitle}>
            Drop references, test looks free on your GPU, save the film&apos;s visual DNA
          </div>
        </div>

        <div style={{ flex: 1 }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ textAlign: 'right' }}>
            <div className={s.overline} style={{ color: isReady ? 'var(--lk-accent)' : undefined }}>
              {isReady ? 'Ready to extract' : `${imageCount} / ${REQUIRED_REFS} references`}
            </div>
            <div className={s.meter} style={{ marginTop: 5 }}>
              <div className={`${s.meterFill} ${isReady ? s.meterFillReady : ''}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
          <button className={s.iconBtn} onClick={onClose} title="Close Look Space">
            <Ico n="close" size={15} />
          </button>
        </div>
      </div>

      {/* ── Body — the open canvas ── */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <LookSpaceCanvas
          onImagesChange={setRefImages}
          {...(children ? { browserOpen, onBrowserOpenChange: setBrowserOpen } : {})}
        />
      </div>

      {/* ── Visual Signature — the look controls, with reference browsing folded in ── */}
      {children && (
        <details className={s.dock}>
          <summary className={s.dockSummary}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
            Visual Signature
            <span className={s.dockNote}>— stock, grade, grain, era, body, lens</span>
            {/* preventDefault so clicking Browse doesn't toggle the <details> */}
            <button className={`${s.btn} ${s.dockBrowse}`}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setBrowserOpen(true); }}
              title="Search real film stills & photos for this look">
              <Ico n="ref" size={12} /> Browse references
            </button>
          </summary>
          <div className={`${s.dockBody} ${s.scroll}`}>{children}</div>
        </details>
      )}

      {/* ── Footer — Visual-DNA extraction ── */}
      <div className={`${s.bar} ${s.barBottom}`}>
        <div className={s.hint} style={{ maxWidth: '62%', color: analysisError ? 'var(--lk-danger)' : undefined }}>
          {analyzing
            ? 'Reading every reference — extracting your visual DNA…'
            : analysisError
              ? analysisError
              : imageCount === 0
                ? 'Drop image references on the canvas to build the film’s visual DNA. Clips and sound are mood context.'
                : isReady
                  ? `${imageCount} image references ready. Confirm to extract the visual identity.`
                  : `${imageCount} image reference${imageCount > 1 ? 's' : ''} — add at least ${REQUIRED_REFS - imageCount} more before extracting.`
          }
        </div>
        <div style={{ flex: 1 }} />
        <button
          onClick={handleConfirm}
          disabled={!isReady || analyzing}
          className={isReady && !analyzing ? s.btnPrimary : s.btn}
          style={{ padding: '11px 22px', fontSize: 13 }}
        >
          {analyzing
            ? <><span className={s.spin}><Ico n="spinner" size={14} /></span> Analyzing…</>
            : <>Confirm &amp; Extract Style</>}
        </button>
      </div>
    </div>,
    document.body
  );
}

// ═══════════════════════════════════════════════════════════════
// REFERENCE STRIP — persistent thumbnail bar + style excerpt
// ═══════════════════════════════════════════════════════════════

export function MoodBoardReferenceStrip() {
  const [refs, setRefs] = useState<string[]>([]);
  const [style, setStyle] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setRefs(getSavedReferences());
    setStyle(getStyleDescription());
    const handler = () => { setRefs(getSavedReferences()); setStyle(getStyleDescription()); };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  if (refs.length === 0) return null;

  return (
    <div style={{ borderBottom: '1px solid rgba(255,255,255,0.075)', background: '#0b0d10' }}>
      <button onClick={() => setIsExpanded(!isExpanded)} style={{
        width: '100%', padding: '7px 16px',
        display: 'flex', alignItems: 'center', gap: '7px',
        background: 'none', border: 'none', cursor: 'pointer',
        color: '#a5abb5', fontSize: '10px', fontWeight: 700,
        letterSpacing: '0.1em', textTransform: 'uppercase',
        fontFamily: "'DM Sans', system-ui, sans-serif",
      }}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
        Visual DNA · {refs.length} references
        {style && (
          <span style={{ color: '#6d737d', marginLeft: '6px', fontWeight: 500, letterSpacing: 0, textTransform: 'none' }}>
            — {style.slice(0, 60)}…
          </span>
        )}
      </button>

      {isExpanded && (
        <div style={{ padding: '4px 16px 12px' }}>
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: style ? '9px' : '0' }}>
            {refs.map((thumb, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={thumb} alt={`Ref ${i + 1}`} style={{
                width: '52px', height: '52px', objectFit: 'cover', borderRadius: '7px',
                border: '1px solid rgba(255,255,255,0.075)', flexShrink: 0,
              }} />
            ))}
          </div>
          {style && (
            <div style={{
              fontSize: '11px', color: '#a5abb5', lineHeight: 1.55,
              padding: '9px 11px', background: '#15171b', borderRadius: '9px',
              border: '1px solid rgba(255,255,255,0.075)', maxHeight: '64px', overflow: 'auto',
            }}>
              <span style={{ color: '#d4a24a', fontWeight: 700 }}>Visual DNA: </span>{style}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
