/* ═══════════════════════════════════════════════════════════════════════
   MUYBRIDGE UTILITIES
   
   Shared logic for the Muybridge phase:
   1. Hierarchical prompt builder (Global/Subject/Camera/Scene)
   2. Frame extraction from generated video clips
   3. Continuity hint generation
   ═══════════════════════════════════════════════════════════════════════ */

import type { ShotDisplayInput } from '@/lib/shot-display';

/* ─── Hierarchical Prompt Builder ─── */

interface HierarchicalPromptInput {
  /** Approved storyboard shot label (scene description) */
  shotLabel: string;
  /** Shot definition from the pipeline (has grammarLock, subjectDescription, etc.) */
  shotDef?: ShotDisplayInput;
  /** Camera motion string from MuybridgeState */
  motionPrompt: string;
  /** User's storyWorld creative context from wizard store */
  storyWorld?: string;
  /** Semantic continuity hint (from frame anchoring) */
  continuityHint?: string;
  /** Actor direction / action description (from MuybridgeState.actorNotes) */
  actorDirection?: string;
  /** Dialogue text — if present, inject "speaking to camera" into prompt */
  dialogue?: string;
  /** Motion intensity 1-10 — scales the camera movement descriptor (M3.1) */
  motionIntensity?: number;
  /** Camera noise 0-0.1 — adds handheld shake descriptor (M3.1) */
  cameraNoise?: number;
}

/**
 * Build a structured prompt with 4 layers:
 *   Global → Subject → Camera → Scene
 * 
 * Single string output for API compatibility.
 * Subject anchor prevents identity drift across 3–5+ shots.
 */
export function buildHierarchicalPrompt(input: HierarchicalPromptInput): string {
  const { shotLabel, shotDef, motionPrompt, storyWorld, continuityHint, actorDirection, dialogue,
          motionIntensity, cameraNoise } = input;

  // Layer 1: Global context (creative vision)
  const global = storyWorld?.trim()
    ? storyWorld.trim()
    : 'Cinematic, professional production quality';

  // Layer 2: Subject anchor (who/what is on screen)
  const subject = shotDef?.subjectDescription?.trim()
    ? `SUBJECT: ${shotDef.subjectDescription.trim()}`
    : '';

  // Layer 3: Camera instruction — now includes intensity and handheld descriptors (M3.1)
  const framing = shotDef?.grammarLock?.framing || 'Medium shot';
  const movement = motionPrompt || 'static';
  const isStatic = !movement || movement === 'static' || movement.toLowerCase().includes('static');

  // M3.1: Motion intensity descriptor (only when camera is actually moving)
  let intensityDesc = '';
  if (!isStatic && motionIntensity !== undefined && motionIntensity > 1) {
    if (motionIntensity <= 3) intensityDesc = 'subtle';
    else if (motionIntensity <= 5) intensityDesc = 'moderate';
    else if (motionIntensity <= 7) intensityDesc = 'strong';
    else intensityDesc = 'dramatic, pronounced';
  }

  // M3.1: Handheld / camera noise descriptor
  let handheldDesc = '';
  if (cameraNoise !== undefined && cameraNoise > 0) {
    if (cameraNoise <= 0.03) handheldDesc = 'subtle handheld shake, slight natural camera movement';
    else if (cameraNoise <= 0.06) handheldDesc = 'noticeable handheld camera, natural imperfection and human sway';
    else handheldDesc = 'heavy handheld, shaky cam, raw documentary-style camera movement';
  }

  // Assemble camera layer
  const cameraParts = [framing, intensityDesc ? `${intensityDesc} ${movement}` : movement];
  if (handheldDesc) cameraParts.push(handheldDesc);
  const camera = `CAMERA: ${cameraParts.join(', ')}`;

  // Layer 4: Scene description
  const scene = shotLabel;

  // Layer 5: Actor direction / action description (what should happen in the clip)
  const action = actorDirection?.trim()
    ? `ACTION: ${actorDirection.trim()}`
    : '';

  // Layer 6: Performance cue — auto-inject speaking direction when dialogue is present
  const performance = dialogue?.trim()
    ? `PERFORMANCE: character speaking to camera, mouth moving, talking, delivering dialogue naturally`
    : '';

  // Assemble — filter empty layers
  const layers = [global, subject, camera, scene, action, performance].filter(Boolean);

  // Append continuity hint for frame-anchored shots
  if (continuityHint) {
    layers.push(continuityHint);
  }

  return layers.join('. ');
}

/* ─── Continuity Hint ─── */

export const CONTINUITY_HINT = `Continuing from previous shot. Maintain: character identity and clothing, lighting direction and intensity, camera axis (180-degree rule), spatial layout`;

/* ─── Frame Extraction ─── */

/**
 * Extract the last frame from a video URL as a JPEG data URL.
 * Production-safe: waits for metadata load, seeks to end, captures on seeked event.
 * Returns null if extraction fails (CORS, codec, etc.).
 */
export async function extractLastFrame(videoUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;

    const timeout = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 10000); // 10s timeout

    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('seeked', onSeeked);
      video.onerror = null;
      video.src = '';
    }

    function onMeta() {
      if (!isFinite(video.duration) || video.duration === 0) {
        cleanup();
        resolve(null);
        return;
      }
      video.currentTime = Math.max(0, video.duration - 0.05);
    }

    function onSeeked() {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) { cleanup(); resolve(null); return; }
        ctx.drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        cleanup();
        resolve(dataUrl);
      } catch {
        cleanup();
        resolve(null);
      }
    }

    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('seeked', onSeeked);
    video.onerror = () => { cleanup(); resolve(null); };
  });
}
