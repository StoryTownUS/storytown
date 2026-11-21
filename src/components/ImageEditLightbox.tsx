'use client';
import { askConfirm } from '@/components/ui/confirm-host';

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { getProviderConfig } from '@/lib/providerStore';
import { appToast } from '@/hooks/use-app-toast';
import { type ImageRecipe, makeRecipeThumb, sanitizeRecipe, recipeLine, recipeSizeText, readImageSize, blobToPng, embedRecipeInPng, readRecipeFromPng } from '@/lib/image-recipe';
import { imageUrlToDataUrl, imageUrlToDataUrlForApi, ensureDataUrl } from '@/lib/image-utils';
import { saveExport } from '@/lib/authorship/app/export-door';
import { useI18n } from '@/lib/i18n';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { useOutputTarget } from '@/stores/output-target-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { meetsFloor, TARGET_LABEL, targetToImageSize } from '@/lib/resolution-floor';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { getEditorProviderOptions, missingKeyLine, needsKeyChip, resolveEnginePick, type EditorProviderOption } from './image-editor-providers';
import { runBridgeJob } from '@/lib/studio-bridge/run-bridge-job';
import { makePicture } from '@/lib/image-make';
import { EXPAND_INSTRUCTION, ANGLE_PRESETS, EXPAND_RATIOS, placeForRatio, type ExpandRatio, snapAspectRatio, expandPicture, frameFromPlace, frameAllRound, upscalePicture, facePicture, anglePicture, changePicture, recreatePicture } from '@/lib/image-tools/picture-actions';
import { EXPAND_ALL_ROUND_MAX, EXPAND_ALL_ROUND_DEFAULT, type ExpandSpaceMode } from '@/lib/image-tools/expand-frame';
import { Input } from '@/components/ui/input';
import { useBibleMentionBox } from '@/components/BibleMentions';
import { refsWithoutPicture, refsWithoutPictureLine, type MentionLink } from '@/lib/bible-mentions';
import { NoPictureHold } from '@/components/bible/MakeItsPicture';
import type { Capability, GenerationRequest } from '@/lib/studio-bridge/types';
import { Select, SelectTrigger, SelectContent, SelectItem } from '@/components/ui/select';
import { ImageModelMenu } from '@/components/vpb/ImageEngineSelect';
import { coverageShots } from '@/components/vpb/run-modifier';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';

// ── Tool → Studio-Bridge capability (drives the capability-aware engine picker) ──
// Each model-tool declares the capability it routes through; the picker is populated by
// getEditorProviderOptions(capability) = every provider the user has keys for (proven first; untested flagged).
// `null` = the tool does NOT route through a bridge capability yet (Expand rides the legacy
// Google mask route until bridgedev lands the `outpaint` capability). Local tools omitted.
import {
  CROP_ASPECTS, centeredRectForAspect, resizeFromCorner, clampRect, rectToPixels, isFullRect, FULL_RECT,
  cropImage, adjustImage, ADJUST_SLIDERS, NO_ADJUST, isNoAdjust, type CropRect, type Adjustments,
} from '@/lib/image-local-ops';
type _EditModeForCap = 'describe' | 'area' | 'recreate' | 'upscale' | 'expand' | 'angle' | 'face' | 'coverage' | 'removebg' | 'relight' | 'change';
// Full EditMode union — includes all tools (model + local: crop, adjust, extras)
type EditMode = _EditModeForCap | 'extras' | 'crop' | 'adjust' | 'layers';
/** Local tab tools (run on this computer, $0). */
const isLocalMode = (m: EditMode) => m === 'crop' || m === 'adjust' || m === 'layers';
const MODE_CAPABILITY: Record<_EditModeForCap, Capability | null> = {
  describe: 'text-to-image',      // generate / describe a NEW image (no source needed)
  area: 'inpaint',               // masked area edit
  recreate: 'character-composite', // compose from references
  upscale: 'upscale',            // dedicated up-res model
  expand: 'outpaint',            // canvas extend — FLUX.1 Fill (mask-based outpaint)
  angle: 'character-angle',      // rotate the subject to a new camera angle (Qwen Multi-Angle)
  face: 'image-edit',            // face / skin detail enhancement
  coverage: 'character-angle',   // a SET of shots — loops character-angle over a preset shot-list
  removebg: 'remove-background', // subject cut-out → transparent PNG
  relight: 'relight',            // v1.22 new light on the same shot (describe the light)
  change: 'instruct-edit',       // v1.22 change the picture by instruction ("make it sunny")
};

/* Job 47: top-bar icons for the labels that collapse to icon + tooltip on a narrow window
   (.iel-collapse-1 / -2 + @container iel-app in the CSS). Lucide-style 24px strokes. */
const ICO_FULLRES = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7';
const ICO_EXTRACT = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75';
const ICO_PIN = 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z';
const ICO_DOWNLOAD = 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3';
const ICO_DELETE = 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2';
function TopIcon({ d }: { d: string }) {
  return (
    <svg className="iel-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// snapAspectRatio (source dims → nearest supported ratio) lives in lib/image-tools/picture-actions.

// ── Client-side fetch timeout (loud-errors) ────────────────────────────────
// The edit/generate fetches previously had NO timeout: when the server pended,
// isEditing stayed true forever (button stuck on 'Editing…') and the catch that
// sets the error toast NEVER ran (an untimed fetch that pends never rejects).
// This budget is slightly LONGER than the server's ~110s so the server's own
// loud error wins first WHEN present, but it is still finite so the client
// ALWAYS recovers even if the server-side timeout isn't deployed yet.
const IMAGE_FETCH_TIMEOUT_MS = 125_000;
// The Expand instruction lives in lib/image-tools/picture-actions (EXPAND_INSTRUCTION) — ONE source for the
// request AND the panel's "Also sent" box, so what's shown is exactly what's sent.
const newRefId = () => `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// BridgeError / bridgeError (plain-English bridge failures) live in image-editor/bridge-error.ts,
// unchanged — shared with Layers → Cut out.

const IMAGE_TIMEOUT_MESSAGE = 'The image service took too long — try again or pick a different provider.';

// Wrap fetch with an AbortSignal timeout and map the abort/timeout DOMException
// to a specific, human message so the existing catch can surface it as a toast.
// AbortSignal.timeout() rejects with a DOMException named 'TimeoutError';
// a manual AbortController.abort() rejects with one named 'AbortError'. Map both
// to the friendly message so callers never see a raw stack for a timeout.
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = IMAGE_FETCH_TIMEOUT_MS,
): Promise<Response> {
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new Error(IMAGE_TIMEOUT_MESSAGE);
    }
    throw err;
  }
}

/* ─── Types ──────────────────────────────────────────────────── */

export interface ImageEditLightboxProps {
  imageUrl: string;
  /** 'drawer' = a slim panel on the right side (e.g. over the Department desk). Same tools. */
  layout?: 'full' | 'drawer';
  /** Media key for self-healing: re-resolves the image if the blob URL was revoked. */
  mediaKey?: string;
  label?: string;
  onImageEdited?: (newImageUrl: string, recipe?: Record<string, unknown>) => void;
  /** Pre-fill the prompt (e.g. when re-opened via Recook). */
  initialPrompt?: string;
  /** Job 4: the prompt's @ picks by id at open (a wired Story Bible card / camera — canvas-cables applyCables). */
  initialMentions?: MentionLink[];
  /** REFERENCE PICTURES (owner 2026-11-13): wired Story Bible cards by id (the Edit card's cables). One with no picture
   *  that is still in the words holds a run that would SEND the words, with the line + "Make its picture"; every other tool runs. */
  heldRefIds?: string[];
  /** Open directly in a given mode (e.g. 'upscale' from a resolution-floor fix). */
  initialMode?: EditMode;
  /** Open with a saved recipe loaded (tool, prompt, refs, model, resolution). Never auto-generates. */
  initialRecipe?: ImageRecipe;
  /** Earlier saved images of this same subject (oldest first). Shown in the versions strip so
   *  nothing that was made before is ever out of sight. */
  priorVersions?: string[];
  /** Tool that made each of those versions (url → "Generate", "Inpaint", "Compose"…), from the host's
   *  saved take records. Missing = blank tag. There is NO "Original" tag: the version in use is "Selected". */
  versionTags?: Record<string, string>;
  /** How many takes the PROJECT records for this shot. If the strip shows fewer, the editor says so
   *  (loud error) instead of a blank line that pretends nothing exists. */
  recordedTakes?: number;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onRegenerate?: () => void;
  /** Delete / discard the current image. */
  onDelete?: () => void;
  /**
   * Optional: when given, the top bar grows ONE plain-text button ("View full resolution")
   * that lets the host raise its own full-size viewer (Muybridge: BinQuickLook, already has
   * Download + Loupe) on the ORIGINAL full-size picture, without leaving the editor. The
   * editor stays agnostic — it only reports the click. Absent = no button, so every existing
   * door renders exactly as before.
   */
  onViewFull?: () => void;
  /**
   * Job 27 (owner, 2026-11-01): the storyboard picture's 3 icons moved HERE. Given only when the
   * editor is opened FROM A SHOT (Pin / Extract need a shot). The top bar shows them as plain words:
   * "Extract characters · Pin as reference · Download". The host passes the SAME functions the card
   * used (lib/extract-shot-characters, VisualPromptBuilder handlePinAsReference, vpb.downloadImage).
   * Absent = nothing rendered (Bible, Muybridge, Department desk doors unchanged).
   */
  shotActions?: {
    onExtractCharacters: () => void | Promise<unknown>;
    extracting?: boolean;
    onPinAsReference?: () => void;
    pinned?: boolean;
    onDownload: () => void;
  };
  counter?: string;
  /**
   * OPTIONAL context/briefing panel (image left / context right, like the MuyBridge
   * motion panel). When present, the tool shows the calling entity's identity fields
   * plus a live preview of the outgoing prompt. When ABSENT the tool renders exactly
   * as before (full-width stage) — backward-compat for all 7 consumers.
   *
   * `fields` are read-only identity rows (what's being sent to the model). The final
   * prompt = promptBase (identity summary) + the Describe box, so the Describe box
   * carries only the CHANGE and there is no duplication of identity data.
   */
  contextPanel?: {
    title: string;
    fields: Array<{ label: string; value: string }>;
    /** Identity summary prepended to the Describe text to form the final prompt. */
    promptBase?: string;
    /** v1.14 "Cast as" reference photos (durable media keys) — loaded into References on open. */
    refs?: Array<{ mediaKey: string; label: string }>;
  };
}

/* ─── Component ──────────────────────────────────────────────── */

/** Aspect ratios offered for NEW images — shared with the storyboard (src/lib/aspect-options.ts). */
import { ASPECTS } from '@/lib/aspect-options';
import { pictureSpec, pictureValuesToSend, pickedModelOptions, type PictureValues } from '@/lib/picture-settings';
import { PictureSettingsRows } from '@/components/PictureSettingsRows';
import { maskCompositeOp } from '@/lib/compose-brush';
import { bracketKey } from '@/lib/compose-stroke';
import { composeRecipePatch, savedComposeDocKey } from '@/lib/compose-reopen';
import { BridgeError, bridgeError } from '@/components/image-editor/bridge-error';
import { removeBackground } from '@/components/image-editor/remove-background';
import { AiLocalSwitch, LocalToolColumn } from '@/components/image-editor/LocalToolColumn';
import { FIT_VIEW, zoomAround, stepZoom, wheelZoom, panFrom, fromCentre, MIN_ZOOM, MAX_ZOOM, type StageView } from '@/lib/stage-view';
import { layerShortcut, type LayerCommand } from '@/lib/compose-layer-ops';
import { nextLasso, nextMarquee, selectionShortcut, type SelectionKey } from '@/lib/compose-selection';
import { isFreeTransformKey } from '@/lib/compose-free-transform';
import { ComposeFreeTransformHandles } from '@/components/image-editor/ComposeFreeTransform';
import { ComposeSelectionOverlay } from '@/components/image-editor/ComposeSelection';
import { ComposeRemoveOverlay } from '@/components/image-editor/ComposeRemove';
import { CutOutChoice, freeCutOutPicture, useCutOutChoice } from '@/components/image-editor/CutOutChoice';
import { cutOutReadyLine } from '@/lib/cut-out-free';
import { ComposeDepthOverlay } from '@/components/image-editor/ComposeDepth';
import { nextWand } from '@/lib/compose-wand';
import { useComposeLayers, ComposeLayersCanvas, ComposeTransformHandles, ComposeLayerList, ComposeToolSettings, LOCAL_TOOL_KEYS, LOCAL_TOOLS, isBrushLocalTool, isSelectionLocalTool, localToolEditMode, isTypingTarget, BASE_LAYER_ID, type LocalToolId } from '@/components/image-editor/ComposeLayers';

/** How a reference image should be used — one click drops the sentence into the prompt. */
const REF_USES: Array<{ key: string; label: string; hint: string; text: (tag: string) => string }> = [
  { key: 'copy', label: 'Copy', hint: 'Keep it as close to this image as possible', text: t => `Match ${t} as closely as possible.` },
  { key: 'style', label: 'Style', hint: 'Borrow only its look: colors, light, medium, mood', text: t => `Use only the visual style of ${t} (colors, lighting, medium, mood), not its content.` },
  { key: 'character', label: 'Character', hint: 'Keep who it is: face, hair, outfit — change everything else freely', text: t => `Keep the character's identity from ${t} (face, hair, outfit), but reimagine the rest freely.` },
];

export function ImageEditLightbox({
  imageUrl,
  layout = 'full',
  mediaKey,
  label,
  onImageEdited,
  contextPanel,
  onClose,
  onPrev,
  onNext,
  onRegenerate,
  onDelete,
  onViewFull,
  shotActions,
  initialPrompt,
  initialMentions,
  heldRefIds,
  initialMode,
  initialRecipe,
  priorVersions,
  recordedTakes, versionTags,
}: ImageEditLightboxProps) {
  const { t } = useI18n();
  const outputTarget = useOutputTarget(s => s.target);
  // Shape of the NEW image. 'auto' keeps the current image's shape (the old behaviour).
  const [aspect, setAspect] = useState<string>('auto');
  const [editPrompt, setEditPrompt] = useState(initialPrompt ?? '');
  // Negative prompt — appended as "Avoid: …" so it works on ANY engine (Gemini has no
  // dedicated negative param; appending is the portable approach).
  const [negativePrompt, setNegativePrompt] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Current image shown/edited — starts at the source, advances to each result so the
  // editor STAYS OPEN showing what it produced (and you can iterate). Resets if the
  // source prop changes (e.g. nav to another asset).
  const [currentUrl, setCurrentUrl] = useState(imageUrl);
  useEffect(() => { setCurrentUrl(imageUrl); }, [imageUrl]);

  // ── Variant gallery ──────────────────────────────────────────────
  // Every generation is kept as a thumbnail (nothing is thrown away). The
  // displayed image advances to each new result; click any thumbnail to flip
  // back to it and make IT the selected/active image. `onImageEdited` still
  // fires per result exactly as before, so all consumers save as they always did.
  const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const seedVariants = useCallback(() => {
    const base = imageUrl && imageUrl !== BLANK ? [imageUrl] : [];
    // If the host's list already holds the shown image (a shot's takes), keep ITS order.
    const all = (priorVersions || []).filter(u => u && u !== BLANK);
    if (base.length && all.includes(base[0])) return all.filter((u, i) => all.indexOf(u) === i);
    const earlier = all.filter(u => !base.includes(u));
    return [...earlier, ...base];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, (priorVersions || []).join('|')]);
  const [variants, setVariants] = useState<string[]>(seedVariants);
  // Merge (never replace): earlier images arrive async, and nothing already in the strip may vanish.
  useEffect(() => { setVariants(prev => { const seed = seedVariants(); return [...seed, ...prev.filter(u => !seed.includes(u))]; }); }, [seedVariants]);
  // Provenance wrapper: every version remembers WHICH TOOL produced it (Generate, Inpaint,
  // Expand, Recreate, Upscale, Generate). Keyed by url so it survives reorders.
  // No "Original" / "Earlier" tags (owner 2026-11-01): the version in use shows a gold "Selected" tag; the
  // others show the tool that made them, or nothing. Host-supplied tags (versionTags) are plain strings.
  type VersionTool = 'Generate' | 'Inpaint' | 'Recreate' | 'Expand' | 'Upscale' | 'Angle' | 'Face' | 'Coverage' | 'Cutout' | 'Relight' | 'Change' | 'Crop' | 'Adjust' | 'Layers' | 'Compose';
  const [versionTool, setVersionTool] = useState<Record<string, string>>(() => ({ ...(versionTags || {}) }));
  const versionTagsKey = JSON.stringify(versionTags || {});
  useEffect(() => {
    setVersionTool(prev => {
      const next = { ...prev };
      for (const [u, tag] of Object.entries(versionTags || {})) if (u && tag && !next[u]) next[u] = tag;
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versionTagsKey]);
  // Commit a freshly produced image: show it + append to the gallery (deduped) + tag its origin.
  // Every version holds its own RECIPE (how it was made). Keyed by url, like versionTool.
  const [versionRecipe, setVersionRecipe] = useState<Record<string, ImageRecipe>>({});
  useEffect(() => { if (initialRecipe && imageUrl) setVersionRecipe({ [imageUrl]: initialRecipe }); }, [initialRecipe, imageUrl]);
  // Re-attach saved recipes on open. The editor is opened from many doors (Bible card, Bin,
  // Muybridge...) and most don't pass a recipe. But every generated image's recipe is saved on
  // its Bin item, and Bin items carry the content fingerprint of their bytes. So: fingerprint each
  // version we're showing and look its recipe up in the Bin. Works from every door, no caller changes.
  const variantsKey = variants.join('|');
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { useProjectStore } = await import('@/stores/project-store');
      const { isImageRecipe } = await import('@/lib/image-recipe');
      const { sha256Hex } = await import('@/lib/media-dedupe');
      const byHash = new Map<string, ImageRecipe>();
      for (const a of useProjectStore.getState().project?.binAssets ?? []) {
        const r = a.lineage?.recipe?.params;
        if (a.contentHash && isImageRecipe(r)) byHash.set(a.contentHash, r);
      }
      if (byHash.size === 0) return;
      const found: Record<string, ImageRecipe> = {};
      for (const url of variants) {
        if (!url || url === BLANK) continue;
        try {
          const blob = await (await fetch(url)).blob();
          const r = byHash.get(await sha256Hex(blob));
          if (r) found[url] = r;
        } catch { /* unreadable url: no recipe to show, nothing to report */ }
      }
      if (alive && Object.keys(found).length) setVersionRecipe(prev => ({ ...found, ...prev }));
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantsKey]);
  // buildRecipe is defined further down (it reads panel state); a ref breaks the declaration-order cycle.
  const buildRecipeRef = useRef<((tool: string, sent: ImageRecipe['sent'], resultUrl?: string) => Promise<ImageRecipe>) | null>(null);
  const lastRecipeRef = useRef<ImageRecipe | null>(null);
  // Commit a freshly produced image: show it + append to the gallery (deduped) + tag its origin + snapshot its recipe.
  // UNDO — every new version remembers the version it was made FROM. Ctrl+Z / the Undo button
  // step back to it (and Ctrl+Shift+Z / Ctrl+Y forward again). Nothing is deleted: undo = select.
  const currentUrlRef = useRef(currentUrl);
  useEffect(() => { currentUrlRef.current = currentUrl; }, [currentUrl]);
  const [madeFrom, setMadeFrom] = useState<Record<string, string>>({});
  // `recipePatch` (local tools only, e.g. Compose): fields that replace the built recipe's — the tool's own facts
  // (layer count, size, composeDocKey) instead of the AI panel's model/prompt, which the local tool never sent.
  const commitResult = useCallback(async (url: string, tool: VersionTool = 'Generate', response?: unknown, recipePatch?: Partial<ImageRecipe>) => {
    const parent = currentUrlRef.current;
    if (parent && parent !== url && parent !== BLANK) setMadeFrom(prev => (prev[url] ? prev : { ...prev, [url]: parent }));
    // Snapshot the recipe BEFORE anything clears the prompt box.
    const sent = (response as { metadata?: { sent?: ImageRecipe['sent'] } } | undefined)?.metadata?.sent ?? null;
    const recipePromise = buildRecipeRef.current ? buildRecipeRef.current(tool, sent, url) : null;
    setCurrentUrl(url);
    setVariants(prev => (prev.includes(url) ? prev : [...prev, url]));
    setVersionTool(prev => (prev[url] ? prev : { ...prev, [url]: tool }));
    if (recipePromise) {
      try {
        const built = await recipePromise;
        const recipe: ImageRecipe = recipePatch ? sanitizeRecipe({ ...built, ...recipePatch }) : built;
        lastRecipeRef.current = recipe;
        setVersionRecipe(prev => ({ ...prev, [url]: recipe }));
      } catch (err) {
        appToast.warning(`Saved the image, but couldn't record how it was made: ${err instanceof Error ? err.message : 'unknown error'}`, 'Image editor');
      }
    }
  }, []);
  // "This is the one" — flip to a kept variant and make it the active/attached image.
  const selectVariant = useCallback((url: string) => {
    setCurrentUrl(url);
    onImageEdited?.(url, { mode: 'select', selected: true, isSelection: true });
  }, [onImageEdited]);

  const undoTarget = currentUrl ? madeFrom[currentUrl] : undefined;
  const redoTarget = currentUrl ? Object.keys(madeFrom).filter(u => madeFrom[u] === currentUrl && variants.includes(u)).pop() : undefined;
  const undoVersionRef = useRef<(() => void) | null>(null);
  const redoVersionRef = useRef<(() => void) | null>(null);
  undoVersionRef.current = () => {
    if (undoTarget && variants.includes(undoTarget)) { selectVariant(undoTarget); setNotice('Undo — back to the version before'); window.setTimeout(() => setNotice(null), 2000); }
    else { setNotice('Nothing to undo'); window.setTimeout(() => setNotice(null), 1600); }
  };
  redoVersionRef.current = () => {
    if (redoTarget) { selectVariant(redoTarget); setNotice('Redo'); window.setTimeout(() => setNotice(null), 1600); }
  };

  const [recipeOpenFor, setRecipeOpenFor] = useState<string | null>(null);
  // Right panel tab. The Recipe tab only exists when the image on screen has a recipe.
  const [panelTab, setPanelTab] = useState<'tool' | 'recipe'>('tool');
  const recipeShownUrl = (recipeOpenFor && versionRecipe[recipeOpenFor]) ? recipeOpenFor
    : (currentUrl && versionRecipe[currentUrl]) ? currentUrl : null;
  // DELETE this picture — everywhere it lives (Bin, Bible card takes, stored file). Right here, no
  // detour. Confirms first; loud on failure; the strip moves to the neighbouring version.
  const [deleting, setDeleting] = useState(false);
  const handleDeleteCurrent = useCallback(async () => {
    const url = currentUrl;
    if (!url || url === BLANK || deleting) return;
    if (!(await askConfirm({ message: 'Delete this image? It will be removed from this editor, the Bin and the card. This cannot be undone.', okLabel: 'Delete', danger: true }))) return;
    setDeleting(true);
    try {
      const { deleteImage } = await import('@/lib/delete-image');
      await deleteImage(url);
      const i = variants.indexOf(url);
      const rest = variants.filter(v => v !== url);
      setVariants(rest);
      setVersionRecipe(prev => { const n = { ...prev }; delete n[url]; return n; });
      setRecipeOpenFor(null);
      setPanelTab('tool');
      const next = rest[Math.min(Math.max(i, 0), rest.length - 1)];
      if (next) { setCurrentUrl(next); onImageEdited?.(next, { mode: 'select', selected: true, isSelection: true }); }
      else { onDelete?.(); onClose(); }
      appToast.success('Image deleted', undefined, 'Image editor');
    } catch (err) {
      appToast.error("Couldn't delete this image", err instanceof Error ? err.message : String(err), 'Image editor');
    } finally {
      setDeleting(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUrl, variants, deleting, onImageEdited, onDelete, onClose]);

  // Self-healing: if the blob URL was revoked, try to re-resolve from media store
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const handleImgError = useCallback(async () => {
    if (imgLoadFailed) return; // Only try once per URL
    setImgLoadFailed(true);
    console.warn('[Lightbox] Image failed to load, attempting recovery...', currentUrl?.slice(0, 60));

    // Determine the media key — either explicit or by scanning the project
    let key = mediaKey;
    if (!key) {
      try {
        const { useProjectStore } = await import('@/stores/project-store');
        const project = useProjectStore.getState().project;
        if (project) {
          // Scan shotRows for a matching imageRef
          for (const row of project.shotRows) {
            if (row.media?.imageRef) {
              // Check if this shot's resolved URL matches our broken URL
              const { resolveMediaUrl } = await import('@/lib/media-url-cache');
              const resolvedUrl = await resolveMediaUrl(row.media.imageRef);
              if (resolvedUrl) {
                // Found a working URL — use it directly
                setCurrentUrl(resolvedUrl);
                setImgLoadFailed(false);
                console.log('[Lightbox] Recovered via shotRow scan:', row.media.imageRef);
                return;
              }
            }
          }
          // Scan binAssets
          for (const asset of (project.binAssets || [])) {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const resolvedUrl = await resolveMediaUrl(asset.mediaKey);
            if (resolvedUrl) {
              key = asset.mediaKey;
              break;
            }
          }
        }
      } catch { /* scan failed, continue with any key we have */ }
    }

    if (key) {
      try {
        // Try media-url-cache first (fastest)
        const { resolveMediaUrl } = await import('@/lib/media-url-cache');
        const url = await resolveMediaUrl(key);
        if (url) { setCurrentUrl(url); setImgLoadFailed(false); return; }
        // Try direct media store (re-creates blob URL from IDB)
        const { getMediaUrl } = await import('@/lib/media-store');
        const url2 = await getMediaUrl(key);
        if (url2) { setCurrentUrl(url2); setImgLoadFailed(false); return; }
      } catch (err) {
        console.warn('[Lightbox] Recovery via media key failed:', err);
      }
    }

    console.warn('[Lightbox] Could not recover image');
  }, [currentUrl, mediaKey, imgLoadFailed]);

  // True pixel resolution of the displayed image (updates on every result, so an
  // upscale visibly bumps the number — that's the upscale's confirmation too).
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);
  // Brief confirmation toast (e.g. after upscale, where the image looks unchanged).
  const [notice, setNotice] = useState<string | null>(null);

  // ── Capability-aware engine selection (the redesign's core) ──
  // The user's picked engine PER capability, persisted as they switch tools. Value =
  // Studio-Bridge provider id, sent to the bridge as `preferredProvider`. Empty = use the
  // capability's default (priority-0/1). "Model" here means the concrete model reached via
  // whatever key/route the provider uses — never the aggregator name (fal.ai ≠ a model).
  // v1.16: ONE remembered model choice per job, shared with the storyboard (src/stores/image-engine-store.ts)
  const engineByCapability = useImageEngine(s => s.byCapability);

  // ── Power-window modes (DIRECTIVE_UNIFY_IMAGE_EDITOR) ──
  // One editor, contextual controls per mode. 'area' drives the mask canvas.
  // EditMode type moved to module level
  const TOOL_NAME: Record<EditMode, string> = {
    describe: 'Generate', area: 'Inpaint', recreate: 'Recreate', upscale: 'Upscale', expand: 'Expand',
    angle: 'Angle', face: 'Face', coverage: 'Coverage', removebg: 'Remove BG', relight: 'Relight', change: 'Change', extras: 'Extras',
    crop: 'Crop', adjust: 'Adjust', layers: 'Layers',
  };
  const [mode, setMode] = useState<EditMode>(initialMode ?? 'describe');
  // AI | Local tab — AI = all model tools, Local = Crop + Adjust (local ops).
  // Opening in crop/adjust mode opens on Local; picking a tool on the other tab switches it.
  const [toolTab, setToolTab] = useState<'ai' | 'local'>(() => {
    const m = initialMode ?? 'describe';
    return isLocalMode(m) ? 'local' : 'ai';
  });
  // Job 24 — the picked Local tool (Move · Crop · Adjust · Eraser · Restore · Blur · Clone · Cut out · Match color).
  // Crop / Adjust run in their own modes; every other Local tool runs on the layer doc (mode 'layers').
  const [localTool, setLocalTool] = useState<LocalToolId>(() => (initialMode === 'crop' || initialMode === 'adjust' ? initialMode : 'move'));
  // Set every render (below) → the V / C / E / S keys pick a Local tool.
  const localKeyRef = useRef<((t: LocalToolId, cycle?: boolean) => void) | null>(null);
  // Job 38 — set while a Local brush tool is picked: [ ] / Shift+[ ] step its size / hardness.
  const brushKeysRef = useRef<((k: 'size' | 'hardness', dir: 1 | -1) => void) | null>(null);
  // Full-screen mode — Esc exits full screen first, second Esc closes the editor.
  const [isFullScreen, setIsFullScreen] = useState(false);
  // Right-panel active tab (mockup: Prompt / Reference / Settings)
  // Character details line: collapsed by default (one slim row), click to edit fields.
  const [briefOpen, setBriefOpen] = useState(false);
  // Stage zoom + pan (view-only; does not change the image or the layout). 1 = fit.
  // Job 35: ONE view state + the pure math in lib/stage-view (buttons, wheel and Space+drag all use it).
  // The transform sits on `.iel-zoomlayer`, which holds the picture AND every tool overlay (mask, layers,
  // crop), so zoom is real in every mode and tool pointer math (getBoundingClientRect) stays true.
  const [view, setView] = useState<StageView>(FIT_VIEW);
  const zoom = view.zoom;
  const pan = view.pan;
  const panDrag = useRef<{ from: { x: number; y: number }; orig: { x: number; y: number } } | null>(null);
  const [panning, setPanning] = useState(false);
  // Space held = Photoshop hand tool (grab cursor; drag pans in any tool/mode).
  const [spaceHeld, setSpaceHeld] = useState(false);
  const zoomStep = (dir: 1 | -1) => setView(v => zoomAround(v, stepZoom(v.zoom, dir)));
  const resetView = () => { setView(FIT_VIEW); };
  const startPan = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    panDrag.current = { from: { x: e.clientX, y: e.clientY }, orig: { ...pan } };
    setPanning(true);
  };
  // Capture phase: with Space held the hand wins over every tool underneath (mask brush, layers, crop).
  const onStagePointerDownCapture = (e: React.PointerEvent) => {
    if (spaceHeld && e.button === 0) startPan(e);
  };
  const onStagePointerDown = (e: React.PointerEvent) => {
    if (panDrag.current || e.button !== 0) return;
    // Plain drag pans only when zoomed in and no tool owns the drag.
    if (zoom <= 1 || isMaskMode || mode === 'expand' || mode === 'crop' || mode === 'layers') return;
    startPan(e);
  };
  const onStagePointerMove = (e: React.PointerEvent) => {
    const d = panDrag.current;
    if (!d) return;
    setView(v => ({ ...v, pan: panFrom(d.orig, d.from, { x: e.clientX, y: e.clientY }) }));
  };
  const onStagePointerUp = (e: React.PointerEvent) => {
    if (panDrag.current) { (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId); panDrag.current = null; setPanning(false); }
  };

  // Editable briefing fields — Alejandro can change Hair/Wardrobe/etc. right here and the
  // change flows into the outgoing prompt as an explicit override. Keyed by field label;
  // empty = untouched (shows the original prop value). Resets when the briefing changes.
  const [fieldEdits, setFieldEdits] = useState<Record<string, string>>({});
  useEffect(() => { setFieldEdits({}); }, [contextPanel?.title]);
  const fieldValue = useCallback(
    (label: string, original: string) => (label in fieldEdits ? fieldEdits[label] : original),
    [fieldEdits],
  );
  // The identity summary actually sent: base summary + any edited-field overrides appended
  // as clear "Label: newValue" change instructions (so "change the hair" reaches the model).
  const effectivePromptBase = useMemo(() => {
    const base = contextPanel?.promptBase?.trim() || '';
    if (!contextPanel) return base;
    const overrides = contextPanel.fields
      .filter(f => f.label in fieldEdits && fieldEdits[f.label].trim() && fieldEdits[f.label].trim() !== f.value.trim())
      .map(f => `${f.label}: ${fieldEdits[f.label].trim()}`);
    return overrides.length ? `${base} — updated ${overrides.join(', ')}.`.trim() : base;
  }, [contextPanel, fieldEdits]);

  // The character details are written INTO the prompt box (visible, editable), not added behind
  // the user's back and not behind a "Use as prompt" button. When a detail field is edited, the
  // details sentence in the box is swapped for the new one; if the user rewrote it, we leave it alone.
  const promptBaseRef = useRef('');
  useEffect(() => {
    const base = effectivePromptBase;
    const prev = promptBaseRef.current;
    if (base === prev) return;
    setEditPrompt(p => {
      if (prev && p.includes(prev)) return p.replace(prev, base);
      if (!prev && base && !p.includes(base)) return p.trim() ? `${base}\n${p}` : base;
      return p;
    });
    promptBaseRef.current = base;
  }, [effectivePromptBase]);

  // ── Derived: the active tool's capability + its verified engine options (BYOK) ──
  // Recomputed per render so a key added in Settings surfaces without remount.
  const activeCapability: Capability | null = MODE_CAPABILITY[mode as _EditModeForCap] ?? null;
  // Job 45 — Rem BG can run FREE on this computer (BiRefNet lite) or on the paid engine; shared pick with Layers → Cut out.
  const cutOutPick = useCutOutChoice();
  const freeRemBg = mode === 'removebg' && cutOutPick.choice === 'free';
  const engineOptions: EditorProviderOption[] = React.useMemo(
    () => (activeCapability ? getEditorProviderOptions(activeCapability) : []),
    [activeCapability, currentUrl], // currentUrl dep = cheap re-eval when the tool re-opens
  );
  // The chosen engine for this capability (persisted), else the capability default (first).
  // Stored pick = "providerId|modelId" so two models from ONE provider (Nano Banana 2 vs
  // Nano Banana Pro, both Google) are really different picks — before, picking Pro silently
  // ran Nano Banana 2 (same provider id). Legacy picks (provider id only) still resolve.
  // Shared with the storyboard's picker (image-editor-providers.ts resolveEnginePick) so
  // both surfaces agree on the exact same resolution precedence.
  const storedPick = (activeCapability && engineByCapability[activeCapability]) || '';
  const selectedEngine: EditorProviderOption | undefined = resolveEnginePick(engineOptions, storedPick);
  const selectedProviderId = selectedEngine?.providerId || '';
  /** Send the exact model the user picked (Studio Bridge honors providerOptions.model), so the
   *  model that runs — and the name + price in Usage — is the one on screen. */
  // Read through a ref: the tool callbacks memoize on selectedProviderId, which does NOT change
  // between Nano Banana 2 and Pro (same provider) — a closure would send the stale model.
  const selectedEngineRef = useRef(selectedEngine);
  selectedEngineRef.current = selectedEngine;
  const withPickedModel = <T extends Record<string, unknown>>(r: T): T => {
    const eng = selectedEngineRef.current;
    if (!eng) return r;
    const po = (r.providerOptions as Record<string, unknown> | undefined) || {};
    // Exact model id + the model's picture settings as SENT (one shared rule — pickedModelOptions).
    const picked = pickedModelOptions(eng, useImageEngine.getState().promptByModel[eng.providerId]);
    if (!picked) return r;
    return { ...r, providerOptions: { ...po, ...picked } };
  };
  // The picked model's picture-settings spec + the values that will be sent (choice else
  // maker's default). Null when the model has no spec — then no rows, nothing hidden either.
  const picSpec = pictureSpec(selectedProviderId);
  const promptChosen = useImageEngine((st) => st.promptByModel[selectedProviderId]);
  const picSent = picSpec ? pictureValuesToSend(selectedProviderId, promptChosen) : null;
  // Mask brush lights up ONLY for mask-capable engines (Gemini edits conversationally, no
  // mask; OpenAI gpt-image / FLUX.1 Fill take an explicit mask). No verified engine yet →
  // fall back to allowing the mask (legacy Google mask route still handles it).
  const engineSupportsMask = engineOptions.length === 0 ? true : !!selectedEngine?.supportsMask;
  const pickEngine = useCallback((pick: string) => {
    if (!activeCapability) return;
    useImageEngine.getState().setEngine(activeCapability, pick); // "providerId|modelId"
  }, [activeCapability]);

  // Expand (outpaint) — target aspect to extend the frame TO, keeping all original
  // pixels (no resolution loss). The new border is generated.
  const [expandRatio, setExpandRatio] = useState<ExpandRatio>('9:16'); // the ONE list: EXPAND_RATIOS (the AD's expandPicture ratio reads it too)
  // Hole #42 · "Add space": to fit a shape (two sides) or all round, N% (zoom out — frameAllRound, the AD's allRound).
  const [expandSpace, setExpandSpace] = useState<ExpandSpaceMode>('shape');
  const [expandPct, setExpandPct] = useState<string>(String(EXPAND_ALL_ROUND_DEFAULT));
  // Free placement of the original inside the target frame — drag to move, corner to
  // scale. Stored as fractions of the frame (fx/fy = top-left, fw = width). Height
  // derives from the image + frame aspect so the original is never distorted. Whatever
  // the image doesn't cover is the new area that gets outpainted.
  const [place, setPlace] = useState<{ fx: number; fy: number; fw: number }>({ fx: 0, fy: 0, fw: 1 });
  const expandFrameRef = useRef<HTMLDivElement>(null);
  const expandDrag = useRef<{ mode: 'move' | 'resize'; startX: number; startY: number; orig: { fx: number; fy: number; fw: number }; frameW: number; frameH: number } | null>(null);

  // Reset placement to a centered contain-fit whenever the ratio or image changes.
  useEffect(() => {
    if (!naturalDims) return;
    setPlace(placeForRatio(naturalDims.w, naturalDims.h, expandRatio)); // same placement as the AD's expandPicture ratio
  }, [expandRatio, naturalDims]);

  const onExpandPointerDown = (e: React.PointerEvent, m: 'move' | 'resize') => {
    e.preventDefault(); e.stopPropagation();
    const rect = expandFrameRef.current?.getBoundingClientRect();
    if (!rect) return;
    expandDrag.current = { mode: m, startX: e.clientX, startY: e.clientY, orig: place, frameW: rect.width, frameH: rect.height };
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* noop */ }
  };
  const onExpandPointerMove = (e: React.PointerEvent) => {
    const d = expandDrag.current;
    if (!d || !naturalDims) return;
    const imgAR = naturalDims.w / naturalDims.h;
    const [tw, th] = expandRatio.split(':').map(Number);
    const frameAR = tw / th;
    const dxF = (e.clientX - d.startX) / d.frameW;
    const dyF = (e.clientY - d.startY) / d.frameH;
    if (d.mode === 'move') {
      const fw = d.orig.fw;
      const fh = fw * frameAR / imgAR;
      const fx = Math.max(0, Math.min(1 - fw, d.orig.fx + dxF));
      const fy = Math.max(0, Math.min(1 - fh, d.orig.fy + dyF));
      setPlace({ fx, fy, fw });
    } else {
      let fw = Math.max(0.12, Math.min(1 - d.orig.fx, d.orig.fw + dxF));
      let fh = fw * frameAR / imgAR;
      if (d.orig.fy + fh > 1) { fh = 1 - d.orig.fy; fw = fh * imgAR / frameAR; }
      setPlace({ fx: d.orig.fx, fy: d.orig.fy, fw });
    }
  };
  const onExpandPointerUp = () => { expandDrag.current = null; };

  // Recreate — attached reference images ("use these to create this image").
  // References persist across EVERY tool (never cleared on tool switch). Identity by id, not position.
  const [references, setReferences] = useState<Array<{ id: string; dataUrl: string; label: string }>>([]);
  const refInputRef = useRef<HTMLInputElement>(null);
  // v1.14: the character's cast reference photos come in as References automatically (once per open).
  const castRefSig = (contextPanel?.refs ?? []).map(r => r.mediaKey).join('|');
  useEffect(() => {
    const want = contextPanel?.refs ?? [];
    if (!want.length) return;
    let alive = true;
    void (async () => {
      try {
        const { resolveMediaUrls } = await import('@/lib/media-url-cache');
        const m = await resolveMediaUrls(want.map(r => r.mediaKey));
        const loaded: Array<{ id: string; dataUrl: string; label: string }> = [];
        const missing: string[] = [];
        for (const r of want) {
          const u = m.get(r.mediaKey);
          if (!u) { missing.push(r.label); continue; }
          loaded.push({ id: `cast-${r.mediaKey}`, dataUrl: await imageUrlToDataUrl(u), label: r.label.slice(0, 20) });
        }
        if (!alive) return;
        if (loaded.length) setReferences(prev => [...loaded.filter(l => !prev.some(p => p.id === l.id)), ...prev]);
        if (missing.length) appToast.error(`${missing.length} cast reference photo${missing.length > 1 ? 's' : ''} could not be loaded.`, missing.join(', '), 'Image editor');
      } catch (err) {
        appToast.error('The cast reference photos could not be loaded.', err instanceof Error ? err.message : String(err), 'Image editor');
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castRefSig]);

  // "@Sal" in the prompt (picked from the @ list, or typed / recooked) → Sal's saved picture is a
  // Reference (id `bible-<entityId>`), shown in References BEFORE Generate — the same picture
  // "New picture with Sal" loads (bible-canvas bibleReferenceOf). Dropped again when the words lose it.
  const [mentionLinks, setMentionLinks] = useState<MentionLink[]>(() => initialMentions ?? []);
  const mentionBox = useBibleMentionBox({ value: editPrompt, setValue: setEditPrompt, links: mentionLinks, setLinks: setMentionLinks, note: 'added to References' });
  const mentionSig = mentionBox.found.map(f => f.entity.id).join('|');
  // REFERENCE PICTURES (owner 2026-11-13 follow-up): the tools that SEND the words (and so the wired card). A wired
  // no-picture card still in the words holds only those — the line is bible-mentions' ONE rule. Typed @mentions stay words.
  const sendsWords = mode === 'describe' || mode === 'area' || mode === 'recreate' || mode === 'relight' || mode === 'change' || mode === 'expand';
  const foundEntities = mentionBox.found.map(f => f.entity);
  const heldIds = sendsWords ? refsWithoutPicture((heldRefIds ?? []).filter(id => mentionSig.split('|').includes(id)), foundEntities).map(e => e.id) : [];
  const heldLine = refsWithoutPictureLine(heldIds, foundEntities);
  useEffect(() => {
    const want = mentionSig ? mentionSig.split('|') : [];
    setReferences(prev => prev.filter(r => !r.id.startsWith('bible-') || want.includes(r.id.slice(6))));
    if (!want.length) return;
    let alive = true;
    void (async () => {
      const { bibleReferenceOf } = await import('@/components/vpb/bible-canvas');
      const { resolveMediaUrl } = await import('@/lib/media-url-cache');
      const problems: string[] = [];
      for (const id of want) {
        try {
          const r = bibleReferenceOf(id);
          const u = await resolveMediaUrl(r.mediaKey);
          if (!u) { problems.push(`${r.label}'s picture could not be read.`); continue; }
          const dataUrl = await imageUrlToDataUrl(u);
          if (!alive) return;
          setReferences(prev => prev.some(p => p.id === `bible-${id}`) ? prev : [...prev, { id: `bible-${id}`, dataUrl, label: r.label.slice(0, 20) }]);
        } catch (err) {
          problems.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (alive && problems.length) appToast.warning(`Not sent as a reference: ${problems.join(' ')}`, 'Image editor');
    })();
    return () => { alive = false; };
  }, [mentionSig]);

  // Upscale state — scale + a face-refine variant.
  const [upscaleScale, setUpscaleScale] = useState<2 | 4>(2);
  const [faceRefine, setFaceRefine] = useState(false);
  const [isUpscaling, setIsUpscaling] = useState(false);

  // Angle — rotate the subject to a new camera angle (Qwen Multi-Angle). Presets (ANGLE_PRESETS) live in
  // lib/image-tools/picture-actions so the AD's anglePicture offers the SAME looks.
  const [anglePreset, setAnglePreset] = useState('front34');
  const [isAngling, setIsAngling] = useState(false);

  // Coverage — a SET of shots from one image (loops character-angle over a preset shot-list).
  const [coveragePreset, setCoveragePreset] = useState('Auto');
  const [coverageCount, setCoverageCount] = useState(6);
  const [coverageProgress, setCoverageProgress] = useState<{ done: number; total: number } | null>(null);

  // Face / skin detail + Remove-background busy flags (each its own metered bridge call).
  const [isFacing, setIsFacing] = useState(false);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  // v1.22 Relight / Change: true while running; 'waiting' once a slow model (IC-Light) is queued
  const [isInstructing, setIsInstructing] = useState<false | 'working' | 'waiting'>(false);
  const [isSplitting, setIsSplitting] = useState(false);

  // Mask drawing state
  const [isMaskMode, setIsMaskMode] = useState(false);
  const [brushSize, setBrushSize] = useState(40);
  // Mask softness — feather (gaussian blur) applied to the exported mask edges.
  // Research: 4–12px blends the edit seamlessly; too much (20+) bleeds into preserved
  // areas. Default 8 (conservative). Applied at the source's natural resolution.
  const [softness, setSoftness] = useState(8);
  const [hasMask, setHasMask] = useState(false);
  // Brush vs eraser (refine the mask), + an undo stack of mask snapshots.
  const [brushTool, setBrushTool] = useState<'brush' | 'eraser'>('brush');
  const maskHistory = useRef<ImageData[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const isDrawing = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Set while the Layers tool is open → Ctrl+Z / Ctrl+Shift+Z go to its history.
  const layersKeysRef = useRef<{ undo: () => void; redo: () => void } | null>(null);
  // Job 39 — set while the Layers doc is open → Photoshop layer keys run layer commands.
  const layerCmdRef = useRef<((cmd: LayerCommand) => void) | null>(null);
  // Job 40 — set while the Layers doc is open → Photoshop selection keys (true = handled; false = not with no selection).
  const selCmdRef = useRef<((k: SelectionKey) => boolean) | null>(null);
  // Job 42 — set while the Layers doc is open → Ctrl+T Free transform; while live, Enter / Esc own the keyboard.
  const freeKeyRef = useRef<{ live: boolean; start: () => void; apply: () => void; cancel: () => void; busy: () => void } | null>(null);
  // Keyboard navigation (only when not in mask mode and not typing)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isMaskMode) return; // Don't navigate while drawing
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      // Job 42 — Free transform. Live: Enter = apply (ONE undo step), Esc / Ctrl+Z = cancel, the other editor keys wait.
      const fx = freeKeyRef.current;
      if (fx && !isTypingTarget(e.target) && !document.querySelector('.bin-ql-overlay')) {
        const app = document.querySelector('.iel-app');
        const ae = document.activeElement;
        const inEditor = !ae || ae === document.body || !!app?.contains(ae);
        if (inEditor && fx.live) {
          const own = e.key === 'Enter' || e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && k === 'z');
          const editorKey = !!LOCAL_TOOL_KEYS[k] || !!selectionShortcut(e) || !!layerShortcut(e) || !!bracketKey(e) || isFreeTransformKey(e);
          if (own || editorKey) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const toolKey = !own && !(e.ctrlKey || e.metaKey || e.altKey) ? LOCAL_TOOL_KEYS[k] : undefined;
            if (e.key === 'Enter') fx.apply();
            else if (own) fx.cancel();
            else if (toolKey) localKeyRef.current?.(toolKey, e.shiftKey); // a tool key applies first, like a tool click
            else fx.busy();
            return;
          }
        } else if (inEditor && isFreeTransformKey(e)) {
          // NB a normal Chrome / Firefox window keeps Ctrl+T (new tab) — the Free transform word / V-handles always work.
          e.preventDefault();
          e.stopImmediatePropagation();
          fx.start();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) {
        e.preventDefault();
        // Layers tool open: Ctrl+Z steps its OWN history (strokes + layer ops) and never also
        // steps the versions strip — one press, one undo. stopImmediatePropagation so the
        // window-level Ctrl+Z doors underneath (storyboard, Muybridge canvas, Finish) don't also pop.
        const lk = layersKeysRef.current;
        if (lk) { e.stopImmediatePropagation(); if (k === 'y' || e.shiftKey) lk.redo(); else lk.undo(); return; }
        if (k === 'y' || e.shiftKey) redoVersionRef.current?.(); else undoVersionRef.current?.();
        return;
      }
      // Job 40 — a half-drawn Polygonal lasso owns Enter / Esc / Backspace (its own listener) — step aside.
      const polyLive = !!document.querySelector('.iel-sel-poly-live');
      // Job 40 — Photoshop selection keys (Ctrl+A · Ctrl+D · Ctrl+Shift+I / Shift+F7 · Delete · Ctrl+J / Ctrl+Shift+J
      // with a selection). Before the layer keys so Ctrl+J with a selection = Layer via copy, else Duplicate.
      const sk = selCmdRef.current && !polyLive ? selectionShortcut(e) : null;
      if (sk && !isTypingTarget(e.target) && !document.querySelector('.bin-ql-overlay')) {
        const app = document.querySelector('.iel-app');
        const ae = document.activeElement;
        if (!ae || ae === document.body || !!app?.contains(ae) || !!(ae as HTMLElement).closest?.('.iel-lmenu')) {
          if (selCmdRef.current?.(sk)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
        }
      }
      // Job 39 — Photoshop layer keys (Ctrl+J duplicate · Ctrl+E merge down · Ctrl+] / Ctrl+[ order ·
      // Ctrl+Shift+Alt+N new layer) while the Layers doc is open, inside the editor, not typing.
      const lc = layerCmdRef.current ? layerShortcut(e) : null;
      if (lc && !isTypingTarget(e.target) && !document.querySelector('.bin-ql-overlay')) {
        const app = document.querySelector('.iel-app');
        const ae = document.activeElement;
        if (!ae || ae === document.body || !!app?.contains(ae) || !!(ae as HTMLElement).closest?.('.iel-lmenu')) {
          e.preventDefault();
          e.stopImmediatePropagation();
          layerCmdRef.current?.(lc);
          return;
        }
      }
      // Job 24 — Local tool keys (V Move · C Crop · E Eraser · S Clone): only while the editor has focus and you
      // are not typing (fields, renames, contentEditable), and never with Ctrl / Cmd / Alt (Alt+click = Clone source).
      const lt = LOCAL_TOOL_KEYS[k];
      // Job 38 — brush keys: [ ] size, Shift+[ ] hardness, while a Local brush tool is picked.
      const bk = bracketKey(e);
      if (bk && brushKeysRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        brushKeysRef.current(bk.k, bk.dir);
        return;
      }
      if (lt && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target) && localKeyRef.current) {
        const app = document.querySelector('.iel-app');
        const ae = document.activeElement;
        const inEditor = !ae || ae === document.body || !!app?.contains(ae);
        if (inEditor && !document.querySelector('.bin-ql-overlay')) {
          e.preventDefault();
          localKeyRef.current(lt, e.shiftKey);
          return;
        }
      }
      if (e.key === 'Escape') {
        if (polyLive) return; // Job 40 — Esc drops the half-drawn polygon, nothing else
        // Full-screen exits first; second Esc closes the editor.
        if (isFullScreen) { setIsFullScreen(false); return; }
        // A viewer opened ON TOP of this editor (e.g. Muybridge "View full resolution" →
        // BinQuickLook, portalled to <body>) owns Escape: let it close alone, keep the editor
        // (and any unsaved edits) open. Both listeners are capture-phase and the editor
        // registered first, so this guard is the only thing that can yield priority.
        if (e.defaultPrevented
          || document.querySelector('.bin-ql-overlay')
          || document.querySelector('[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"]')) return;
        e.preventDefault();
        onClose();
      }
      if (e.key === 'ArrowLeft' && onPrev) onPrev();
      if (e.key === 'ArrowRight' && onNext) onNext();
    };
    // capture phase: the Bible card underneath stops key events from bubbling, so listen on the way DOWN
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose, onPrev, onNext, isMaskMode, isFullScreen]);

  // Sync canvas size with image
  useEffect(() => {
    if (!isMaskMode) return;
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;

    const syncSize = () => {
      canvas.width = img.clientWidth;
      canvas.height = img.clientHeight;
      // Set up the drawing context
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255, 60, 60, 0.5)';
        ctx.lineWidth = brushSize;
      }
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, [isMaskMode, brushSize]);

  // Drawing handlers
  const getCanvasPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    // Job 35: the canvas sits in the zoom layer — map screen px → canvas px (true at any zoom).
    const sx = rect.width ? canvas.width / rect.width : 1;
    const sy = rect.height ? canvas.height / rect.height : 1;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    isDrawing.current = true;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    // Snapshot for undo (cap the stack)
    try {
      maskHistory.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (maskHistory.current.length > 20) maskHistory.current.shift();
      setCanUndo(true);
    } catch { /* tainted canvas — skip undo snapshot */ }
    // Brush adds to the mask; eraser removes from it
    ctx.globalCompositeOperation = maskCompositeOp(brushTool === 'eraser' ? 'eraser' : 'restore');
    ctx.strokeStyle = 'rgba(255, 60, 60, 0.5)';
    ctx.lineWidth = brushSize;
    const pos = getCanvasPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(pos.x + 0.1, pos.y + 0.1);
    ctx.stroke();
    if (brushTool === 'brush') setHasMask(true);
  };

  // Undo the last brush/eraser stroke
  const undoMask = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const prev = maskHistory.current.pop();
    if (prev) ctx.putImageData(prev, 0, 0);
    setCanUndo(maskHistory.current.length > 0);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const endDraw = () => {
    isDrawing.current = false;
  };

  // Clear mask
  const clearMask = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasMask(false);
    maskHistory.current = [];
    setCanUndo(false);
  };

  // Toggle mask mode

  // Generate mask as base64 (black = preserve, white = edit)
  const getMaskBase64 = (): string | null => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !hasMask) return null;

    // Create a new canvas at the actual image's natural resolution
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = img.naturalWidth;
    maskCanvas.height = img.naturalHeight;
    const ctx = maskCanvas.getContext('2d')!;

    // Fill with black (preserve everything)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

    // Scale the drawn mask to natural size and draw as white
    const scaleX = img.naturalWidth / canvas.width;
    const scaleY = img.naturalHeight / canvas.height;

    // Get the drawing canvas image data to find painted areas
    const srcCtx = canvas.getContext('2d')!;
    const srcData = srcCtx.getImageData(0, 0, canvas.width, canvas.height);

    // Draw white pixels where user painted (any non-zero alpha)
    ctx.fillStyle = '#ffffff';
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const idx = (y * canvas.width + x) * 4;
        if (srcData.data[idx + 3] > 10) { // alpha > 10
          ctx.fillRect(
            Math.floor(x * scaleX),
            Math.floor(y * scaleY),
            Math.ceil(scaleX) + 1,
            Math.ceil(scaleY) + 1,
          );
        }
      }
    }

    // ── Feather the mask edges (soft/gradient mask = seamless inpaint) ──
    // Gaussian-blur the white-on-black mask so the edit blends instead of leaving a
    // hard halo. Feather scales to natural resolution so it looks consistent.
    if (softness > 0) {
      const featherPx = Math.max(1, Math.round(softness * scaleX));
      const out = document.createElement('canvas');
      out.width = maskCanvas.width;
      out.height = maskCanvas.height;
      const octx = out.getContext('2d')!;
      octx.fillStyle = '#000000';
      octx.fillRect(0, 0, out.width, out.height);
      octx.filter = `blur(${featherPx}px)`;
      octx.drawImage(maskCanvas, 0, 0);
      return out.toDataURL('image/png').split(',')[1] || null;
    }

    // Export as base64 (hard mask when softness = 0)
    const dataUrl = maskCanvas.toDataURL('image/png');
    return dataUrl.split(',')[1] || null;
  };

  /** One error path for every tool: short plain message in the app's alarm (toast + bell log,
   *  raw provider detail kept there), plus a compact inline line in the editor. Never silent. */
  const reportError = useCallback((err: unknown, fallback: string) => {
    const message = err instanceof Error ? err.message : fallback;
    const detail = err instanceof BridgeError ? err.detail : (err instanceof Error ? err.stack : undefined);
    appToast.error(message, detail, 'Image editor');
    setEditError(message);
  }, []);

  /** Send edit request — routes to Google (Gemini) or FLUX.2 based on provider toggle */
  const handleEdit = useCallback(async () => {
    if (!editPrompt.trim() || isEditing) return;

    setIsEditing(true);
    setEditError(null);

    // Compose the OUTGOING prompt exactly as the context panel previews it:
    //   promptBase (entity identity summary) + the Describe box (the change),
    // then the portable negative-prompt suffix. When there is no contextPanel,
    // promptBase is undefined and this reduces to the original behaviour.
    const describeText = editPrompt.trim(); // character details are already IN the box
    const promptText = describeText + (negativePrompt.trim() ? `. Avoid: ${negativePrompt.trim()}` : '');

    try {
      // Generate = a NEW image from the prompt + the references the user attached. It must NOT
      // send the current image (that's what Recreate is for). Only Inpaint edits the current image.
      const isGenerate = mode !== 'area';
      const existingImageDataUri = isGenerate ? '' : await imageUrlToDataUrlForApi(currentUrl);
      const refImages = isGenerate
        ? await Promise.all(references.map(async (r, i) => ({
            type: 'reference', label: `@${i + 1} ${r.label}`, dataUrl: await imageUrlToDataUrlForApi(r.dataUrl, 1536),
          })))
        : [];

      const maskBase64 = getMaskBase64();

      // Route selection (BRIDGE-S3, 2026-11-06): inpaint now has proven bridge manifests
      // (nano-banana, fal-flux-fill) — EVERY edit, masked or not, goes through the Bridge.
      // The legacy /api/generate-image Google-only mask fallback is GONE: it hard-coded
      // nano-banana/gemini-3.1-flash-image-preview and a Google-key-only error message,
      // bypassing whatever key the user actually holds. The mask rides along whenever
      // present; the Bridge picks the provider (the user's engine pick if one was made).
      const maskViaBridge = !!maskBase64;

      let data: Record<string, unknown>;
      {
        // The ONE picture request (lib/image-make.ts) — the AD's generateImage calls the same function.
        const made = await makePicture({
          capability: mode === 'area' ? 'inpaint' : 'text-to-image',
          prompt: promptText,
          ...(existingImageDataUri ? { image: existingImageDataUri } : {}),
          ...(refImages.length > 0 ? { references: refImages as Array<{ type: 'reference'; label: string; dataUrl: string }> } : {}),
          // Masked area edit → pass the mask (WHITE = edit).
          ...(maskViaBridge ? { mask: `data:image/png;base64,${maskBase64}` } : {}),
          // Preserve the SOURCE's shape (snapped to a supported ratio) and honor the selected output resolution.
          aspectRatio: aspect !== 'auto' && mode !== 'area' ? aspect : snapAspectRatio(naturalDims?.w, naturalDims?.h),
          resolution: targetToImageSize(outputTarget),
          engine: selectedEngineRef.current,
          toError: (err, status) => bridgeError(err, `Edit failed (${status})`),
        });
        data = made.data;
      }

      // Normalize result: bridge → outputBase64/outputUrl/cdnUrl; legacy → base64/url.
      let newImageUrl = '';
      if (data.outputBase64) newImageUrl = ensureDataUrl(data.outputBase64 as string);
      else if (data.base64) newImageUrl = ensureDataUrl(data.base64 as string);
      else newImageUrl = (data.cdnUrl as string) || (data.outputUrl as string) || (data.url as string) || '';

      if (!newImageUrl) throw new Error('Edit returned no image data');

      // Honesty check from what the bridge ACTUALLY sent (metadata.sent, bridgedev t_6e548296):
      // a model that can't take references silently drops them — say so, never pretend.
      const sentInfo = (data.metadata as { sent?: { imageCount?: number; provider?: string } | null } | undefined)?.sent;
      if (isGenerate && refImages.length > 0 && sentInfo && (sentInfo.imageCount ?? 0) < refImages.length) {
        appToast.warning(`${selectedEngine?.modelName || sentInfo.provider || 'This model'} ignored your ${refImages.length > 1 ? `${refImages.length} reference images` : 'reference image'}. Pick a model that takes references (e.g. Nano Banana) and try again.`, 'Image editor');
      }

      await commitResult(newImageUrl, mode === 'area' ? 'Inpaint' : 'Generate', data);   // show the result + keep it as a variant + stay open for iteration
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined,
        mode: maskBase64 ? 'area' : 'describe',
        prompt: editPrompt.trim(),
        negative: negativePrompt.trim() || undefined,
        masked: !!maskBase64,
      });
      setEditPrompt('');
      clearMask();
      setIsMaskMode(false);
    } catch (err) {
      reportError(err, 'Edit failed');
    } finally {
      setIsEditing(false);
    }
  }, [editPrompt, negativePrompt, currentUrl, isEditing, onImageEdited, selectedProviderId, engineSupportsMask, naturalDims, outputTarget, aspect, mode, reportError, references, selectedEngine]);

  /** Upscale — one-click 2×/4× through the metered Studio Bridge (any upscaler key). */
  const handleUpscale = useCallback(async () => {
    if (isUpscaling || isEditing) return;
    setIsUpscaling(true);
    setEditError(null);
    try {
      // The ONE Upscale run (lib/image-tools/picture-actions) — the AD's upscalePicture calls the same function.
      const { url: newImageUrl, data } = await upscalePicture({ source: currentUrl, scale: upscaleScale, face: faceRefine, engine: selectedEngineRef.current });
      await commitResult(newImageUrl, 'Upscale', data);   // show the upscaled result + keep as variant + stay open
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'upscale', scale: `${upscaleScale}×`, face: faceRefine });
      setNotice(`Upscaled ${upscaleScale}×${faceRefine ? ' · face refined' : ''}`);
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, 'Upscale failed');
    } finally {
      setIsUpscaling(false);
    }
  }, [currentUrl, isUpscaling, isEditing, upscaleScale, faceRefine, selectedProviderId, onImageEdited, reportError]);

  /** Angle — rotate the subject to a new camera angle via Qwen Multi-Angle (character-angle). */
  const handleAngle = useCallback(async () => {
    if (isAngling || isEditing) return;
    const preset = ANGLE_PRESETS.find(p => p.id === anglePreset) ?? ANGLE_PRESETS[0];
    setIsAngling(true);
    setEditError(null);
    try {
      // The ONE Angle run (lib/image-tools/picture-actions) — the AD's anglePicture calls the same function.
      const { url: newImageUrl, data } = await anglePicture({ source: currentUrl, angle: { h: preset.h, v: preset.v, zoom: preset.zoom }, engine: selectedEngineRef.current });
      await commitResult(newImageUrl, 'Angle', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'angle', angle: preset.label });
      setNotice(`New angle · ${preset.label}`);
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, 'Angle failed');
    } finally {
      setIsAngling(false);
    }
  }, [currentUrl, isAngling, isEditing, anglePreset, selectedProviderId, onImageEdited, reportError]);

  /** Face / skin detail — natural face retouch through the bridge (image-edit capability). */
  const handleFace = useCallback(async () => {
    if (isFacing || isEditing) return;
    setIsFacing(true);
    setEditError(null);
    try {
      // The SAME run as the AD's enhanceFace (lib/image-tools/picture-actions facePicture).
      const { url: newImageUrl, data } = await facePicture({ source: currentUrl, engine: selectedEngineRef.current });
      await commitResult(newImageUrl, 'Face', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'face' });
      setNotice('Face / skin refined');
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, 'Face detail failed');
    } finally {
      setIsFacing(false);
    }
  }, [currentUrl, isFacing, isEditing, selectedProviderId, onImageEdited, reportError]);

  /** EXTRAS — split a group image into separate characters (background actors / extras).
   *  Each person found becomes a new character card in the Bible, with their own portrait saved
   *  durably through the Bible's one save path. Moved here from the Bible card (Alejandro 2026-10-09). */
  // ═══ LOCAL TOOLS — Crop · Adjust. Browser canvas, $0, nothing sent anywhere. ═══
  // Each Apply makes a NEW version (the original is kept in the strip) and saves like any tool.
  const [cropAspect, setCropAspect] = useState<string>('free');
  const [cropRect, setCropRect] = useState<CropRect>(FULL_RECT);
  const [cropTurns, setCropTurns] = useState(0);
  const [adjust, setAdjust] = useState<Adjustments>(NO_ADJUST);
  const [isLocalOp, setIsLocalOp] = useState(false);
  // The crop frame must be EXACTLY the picture's shape, so box % = picture %. Measure the stage
  // and fit the picture into it in pixels (CSS aspect-ratio + max-height squashed it before:
  // the frame stayed wide while the picture was letterboxed inside → crops landed off-target).
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setStageSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Job 35 — mouse wheel zooms around the cursor (native listener: React's wheel is passive, can't preventDefault).
  const wheelBlocked = mode === 'expand';
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el || wheelBlocked) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey && Math.abs(e.deltaY) < 1) return; // ignore no-op pinch noise
      e.preventDefault();
      const cursor = fromCentre(e.clientX, e.clientY, el.getBoundingClientRect());
      setView(v => wheelZoom(v, e.deltaY, cursor, e.deltaMode));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelBlocked]);
  // Job 35 — hold Space = hand tool (Photoshop). Never while typing; capture phase so a focused button
  // doesn't get "clicked" by the space bar; released on keyup / window blur.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.bin-ql-overlay')) return; // a viewer above us owns the keys
      e.preventDefault();
      if (!e.repeat) setSpaceHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      setSpaceHeld(false);
      if (!isTypingTarget(e.target)) e.preventDefault();
    };
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('blur', blur); };
  }, []);
  const cropFrameSize = (() => {
    if (!stageSize || !naturalDims) return null;
    const pad = 32, ar = naturalDims.w / naturalDims.h;
    let w = Math.max(50, stageSize.w - pad), h = w / ar;
    if (h > stageSize.h - pad) { h = Math.max(50, stageSize.h - pad); w = h * ar; }
    return { w: Math.floor(w), h: Math.floor(h) };
  })();
  const cropBoxRef = useRef<HTMLDivElement>(null);
  const cropDrag = useRef<{ kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; start: CropRect } | null>(null);
  const aspectRatioFor = useCallback((id: string): number | null => {
    const a = CROP_ASPECTS.find(p => p.id === id);
    if (!a || a.ratio === null) return null;
    if (a.ratio === 'original') return naturalDims ? naturalDims.w / naturalDims.h : null;
    return a.ratio;
  }, [naturalDims]);
  const pickCropAspect = useCallback((id: string) => {
    setCropAspect(id);
    if (naturalDims) setCropRect(id === 'free' ? FULL_RECT : centeredRectForAspect(naturalDims.w, naturalDims.h, aspectRatioFor(id)));
  }, [naturalDims, aspectRatioFor]);
  // New image on screen (or tool reopened) → fresh crop box and neutral sliders.
  useEffect(() => { setCropRect(FULL_RECT); setCropAspect('free'); setCropTurns(0); setAdjust(NO_ADJUST); }, [currentUrl]);
  const onCropPointerDown = (e: React.PointerEvent, kind: 'move' | 'nw' | 'ne' | 'sw' | 'se') => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    cropDrag.current = { kind, x: e.clientX, y: e.clientY, start: cropRect };
  };
  const onCropPointerMove = (e: React.PointerEvent) => {
    const d = cropDrag.current; const box = cropBoxRef.current;
    if (!d || !box || !naturalDims) return;
    const b = box.getBoundingClientRect();
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height;
    if (d.kind === 'move') setCropRect(clampRect({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }));
    else setCropRect(resizeFromCorner(d.start, d.kind, dx, dy, naturalDims.w, naturalDims.h, aspectRatioFor(cropAspect)));
  };
  const onCropPointerUp = () => { cropDrag.current = null; };

  const commitLocal = useCallback(async (url: string, tool: 'Crop' | 'Adjust' | 'Compose', meta: Record<string, unknown>, msg: string, recipePatch?: Partial<ImageRecipe>) => {
    await commitResult(url, tool, undefined, recipePatch);
    onImageEdited?.(url, { recipe: lastRecipeRef.current ?? undefined, mode: tool.toLowerCase(), ...meta });
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2400);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onImageEdited]);

  const handleCrop = useCallback(async () => {
    if (isLocalOp || !currentUrl || currentUrl === BLANK || !naturalDims) return;
    if (isFullRect(cropRect) && cropTurns % 4 === 0) { setNotice('Nothing to crop — drag the corners first'); window.setTimeout(() => setNotice(null), 2400); return; }
    setIsLocalOp(true); setEditError(null);
    try {
      const out = await cropImage(currentUrl, cropRect, cropTurns);
      await commitLocal(out.url, 'Crop', { crop: rectToPixels(cropRect, naturalDims.w, naturalDims.h), turns: cropTurns % 4 }, `Cropped to ${out.w}×${out.h}`);
    } catch (err) {
      reportError(err, 'Crop failed');
    } finally { setIsLocalOp(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocalOp, currentUrl, naturalDims, cropRect, cropTurns, commitLocal, reportError]);

  const handleAdjust = useCallback(async () => {
    if (isLocalOp || !currentUrl || currentUrl === BLANK) return;
    if (isNoAdjust(adjust)) return;
    setIsLocalOp(true); setEditError(null);
    try {
      const url = await adjustImage(currentUrl, adjust);
      await commitLocal(url, 'Adjust', { adjust }, 'Adjustments applied');
    } catch (err) {
      reportError(err, 'Adjust failed');
    } finally { setIsLocalOp(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocalOp, currentUrl, adjust, commitLocal, reportError]);

  // ── Layers (Compose step 3) — doc, brushes and history live in image-editor/ComposeLayers.tsx ──
  // The versions strip offered to "+ Add layer · Take" — identity is the url; the letter is only the name.
  const layerTakes = useMemo(() => variants.filter(v => v && v !== BLANK).map((url) => {
    const i = variants.indexOf(url);
    return { url, name: i < 26 ? `Take ${String.fromCharCode(65 + i)}` : `Take ${i + 1}` };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [variantsKey]);
  const layers = useComposeLayers({
    pictureUrl: currentUrl && currentUrl !== BLANK ? currentUrl : null,
    // Any Local tool opens the layer doc from the picture (the Layers list is always in the Local panel).
    active: isLocalMode(mode),
    reportError,
    notify: (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice(null), 1800); },
    takes: layerTakes,
    // A version flattened by Compose carries its saved doc's key → the panel offers "Saved layers: Open · Start fresh".
    savedDocKey: currentUrl ? savedComposeDocKey(versionRecipe[currentUrl]) : null,
  });
  layersKeysRef.current = mode === 'layers' && layers.ready ? { undo: layers.undo, redo: layers.redo } : null;
  layerCmdRef.current = mode === 'layers' && layers.ready && layers.runLayerCommand ? layers.runLayerCommand : null;
  selCmdRef.current = mode === 'layers' && layers.ready && layers.runSelectionKey ? layers.runSelectionKey : null;

  const handleLayers = useCallback(async () => {
    if (isLocalOp || !layers.ready) return;
    setIsLocalOp(true); setEditError(null);
    try {
      const out = await layers.flatten();
      // Version tag "Compose"; the recipe carries the saved doc's key (options.composeDocKey), so it is stored with
      // the picture's Bin lineage like every other tool's recipe and the layers can be reopened after the editor closes.
      await commitLocal(out.url, 'Compose', { composeDocKey: out.docKey }, `Layers flattened — ${out.width}×${out.height}`,
        composeRecipePatch({ docKey: out.docKey, layers: out.layers, width: out.width, height: out.height }));
    } catch (err) {
      reportError(err, 'Flatten failed');
    } finally { setIsLocalOp(false); }
  }, [isLocalOp, layers, commitLocal, reportError]);

  // Live preview of Adjust uses CSS filters (fast, approximate); Apply runs the exact pixel math.
  const adjustPreviewFilter = (() => {
    const a = adjust;
    if (isNoAdjust(a)) return undefined;
    const bright = Math.pow(2, a.exposure / 100) * (1 + (a.shadows + a.highlights) / 100 * 0.12);
    const parts = [`brightness(${bright.toFixed(3)})`, `contrast(${Math.max(0, 1 + a.contrast / 100).toFixed(3)})`, `saturate(${Math.max(0, 1 + a.saturation / 100).toFixed(3)})`];
    if (a.warmth > 0) parts.push(`sepia(${(a.warmth / 100 * 0.3).toFixed(3)})`);
    if (a.warmth < 0) parts.push(`hue-rotate(${(a.warmth / 100 * 12).toFixed(1)}deg)`);
    return parts.join(' ');
  })();

  const handleExtras = useCallback(async () => {
    if (isSplitting || isEditing || !currentUrl || currentUrl === BLANK) return;
    setIsSplitting(true);
    setEditError(null);
    try {
      const groupName = (label || 'Extra').split(' · ')[0].trim() || 'Extra';
      const { googleKey } = getProviderConfig();
      const response = await fetchWithTimeout('/api/bible/extract-individuals', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ imageUrl: await imageUrlToDataUrlForApi(currentUrl, 2048), groupName, googleKey }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; individuals?: { name: string; description: string; imageUrl: string }[] };
      if (!response.ok) throw new Error(data.error || `Split into characters failed (${response.status})`);
      const people = data.individuals ?? [];
      if (!people.length) throw new Error('No people were found in this image.');
      const { useBibleStore } = await import('@/stores/bible-store');
      const { persistBibleImage } = await import('@/lib/bible-media');
      let saved = 0;
      for (const p of people) {
        const id = `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        useBibleStore.getState().addCharacterBible({
          id, name: p.name, description: p.description, shotIds: [],
          appearance: { raceOrSpecies: '', gender: 'Unspecified', age: '', hair: '', clothing: p.description, distinguishing: '' },
          personality: '', firstAppearanceShotId: '',
        } as Parameters<ReturnType<typeof useBibleStore.getState>['addCharacterBible']>[0]);
        if (await persistBibleImage('character', id, p.imageUrl)) saved++;
      }
      if (saved < people.length) {
        reportError(null, `Made ${people.length} characters, but ${people.length - saved} portrait(s) couldn't be saved.`);
      } else {
        appToast.success(`${saved} character${saved === 1 ? '' : 's'} added to the Story Bible`, undefined, 'Image editor');
      }
    } catch (err) {
      reportError(err, 'Split into characters failed');
    } finally {
      setIsSplitting(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSplitting, isEditing, currentUrl, label, reportError]);

  /** Remove background — subject cut-out → transparent PNG (remove-background capability). */
  const handleRemoveBg = useCallback(async () => {
    if (isRemovingBg || isEditing) return;
    setIsRemovingBg(true);
    setEditError(null);
    try {
      if (cutOutPick.choice === 'free') {
        // FREE: the FULL-size picture, cut on this computer (never sent anywhere) → a new version, like Crop/Adjust.
        const { url: freeUrl } = await freeCutOutPicture(currentUrl);
        await commitResult(freeUrl, 'Cutout');
        onImageEdited?.(freeUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'removebg', engine: 'free-birefnet-lite' });
        setNotice('Background removed (free, on this computer)');
        window.setTimeout(() => setNotice(null), 2800);
        return;
      }
      const existingImageDataUri = await imageUrlToDataUrlForApi(currentUrl, 2048);
      // THE one Remove background call (image-editor/remove-background.ts) — shared with Layers → Cut out.
      const { url: newImageUrl, data } = await removeBackground(existingImageDataUri, {
        preferredProvider: selectedProviderId || undefined,
        withModel: withPickedModel,
        fetchImpl: fetchWithTimeout,
      });
      await commitResult(newImageUrl, 'Cutout', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'removebg' });
      setNotice('Background removed');
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, 'Remove background failed');
    } finally {
      setIsRemovingBg(false);
    }
  }, [currentUrl, isRemovingBg, isEditing, selectedProviderId, onImageEdited, reportError, cutOutPick.choice]);

  /** v1.22 Relight / Change — the same shot, changed by a written instruction. Goes through
   *  runBridgeJob so a slow model (IC-Light, ~2½ min) is queued and checked on, not cut off. */
  const handleInstruct = useCallback(async (kind: 'relight' | 'change') => {
    if (isInstructing || isEditing) return;
    const instruction = editPrompt.trim();
    if (!instruction) return;
    setIsInstructing('working');
    setEditError(null);
    try {
      // The ONE Change / Relight run (lib/image-tools/picture-actions) — the AD's editPicture calls the same function.
      // Full picture, the source's shape and the Resolution picker, like every other edit tool.
      const { url: newImageUrl, data } = await changePicture({
        source: currentUrl, instruction, kind,
        aspectRatio: snapAspectRatio(naturalDims?.w, naturalDims?.h),
        resolution: targetToImageSize(outputTarget),
        engine: selectedEngineRef.current,
        onProgress: () => setIsInstructing('waiting'),
      });
      await commitResult(newImageUrl, kind === 'relight' ? 'Relight' : 'Change', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: kind });
      setNotice(kind === 'relight' ? 'Relit' : 'Changed');
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, kind === 'relight' ? 'Relight failed' : 'Change failed');
    } finally {
      setIsInstructing(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUrl, isInstructing, isEditing, editPrompt, selectedProviderId, naturalDims, outputTarget, onImageEdited, reportError]);

  /** Coverage — a SET of shots from one image. Loops character-angle over a preset shot-list,
   *  committing EACH result as its own tagged version so the film strip fills with the set. */
  const handleCoverage = useCallback(async () => {
    if (coverageProgress || isEditing) return;
    const shots = coverageShots(coveragePreset, coverageCount);
    setEditError(null);
    setCoverageProgress({ done: 0, total: shots.length });
    try {
      const existingImageDataUri = await imageUrlToDataUrlForApi(currentUrl, 1536);
      let lastUrl = '';
      for (let i = 0; i < shots.length; i++) {
        const shot = shots[i];
        const response = await fetchWithTimeout('/api/studio-bridge', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            request: withPickedModel({
              type: 'image',
              capability: 'character-angle',
              prompt: '',
              image: existingImageDataUri,
              providerOptions: { horizontal_angle: shot.h, vertical_angle: shot.v, zoom: shot.zoom },
            }),
            preferredProvider: selectedProviderId || undefined,
            providerKeys: getProviderConfig(),
          }),
        });
        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw bridgeError(err, `Coverage shot ${i + 1}/${shots.length} failed (${response.status})`);
        }
        const data = await response.json();
        recordUsageFromResponse(data);
        // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...} means
        // the job is still running and already billed — never a quiet skip of this shot.
        if (data.pending) throw new Error(data.message);
        const url = data.outputBase64 ? ensureDataUrl(data.outputBase64) : (data.cdnUrl || data.outputUrl || data.url || '');
        if (url) { await commitResult(url, 'Coverage', data); lastUrl = url; }
        setCoverageProgress({ done: i + 1, total: shots.length });
      }
      if (lastUrl) onImageEdited?.(lastUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'coverage', count: shots.length });
      setNotice(`Coverage · ${shots.length} shots`);
      window.setTimeout(() => setNotice(null), 3200);
    } catch (err) {
      reportError(err, 'Coverage failed');
    } finally {
      setCoverageProgress(null);
    }
  }, [currentUrl, coverageProgress, isEditing, coveragePreset, coverageCount, selectedProviderId, onImageEdited, reportError]);

  /** Recreate — generate from the current image + attached references through the bridge. */
  const handleRecreate = useCallback(async () => {
    if (!editPrompt.trim() || isEditing) return;
    setIsEditing(true);
    setEditError(null);
    try {
      // The ONE Recreate run (lib/image-tools/picture-actions) — the AD's recreatePicture calls the same function.
      const { url: newImageUrl, data } = await recreatePicture({
        source: currentUrl,
        instruction: editPrompt, // character details are already IN the box
        negative: negativePrompt,
        references: references.map(r => ({ label: r.label, dataUrl: r.dataUrl })),
        aspectRatio: aspect !== 'auto' ? aspect : undefined,
        engine: selectedEngineRef.current,
        preferredProvider: selectedProviderId || undefined,
      });
      await commitResult(newImageUrl, 'Recreate', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined,
        mode: 'recreate',
        prompt: editPrompt.trim(),
        negative: negativePrompt.trim() || undefined,
        references: references.length,
      });
      setEditPrompt('');
    } catch (err) {
      // ▼ FULL STACK TRACE — check browser console for the repeating frames
      console.error('[ImageEditLightbox] Recreate FULL STACK:', err instanceof Error ? err.stack : err);
      reportError(err, 'Recreate failed');
    } finally {
      setIsEditing(false);
    }
  }, [editPrompt, negativePrompt, currentUrl, isEditing, references, selectedProviderId, onImageEdited, aspect, reportError]);

  /** Expand (outpaint) — extend the frame to a target aspect, keeping ALL original
   *  pixels (no resolution loss) and generating the new border. Uses the mask-respecting
   *  legacy route (like Area edit) so the original is preserved. */
  const handleExpand = useCallback(async () => {
    if (isEditing) return;
    setIsEditing(true);
    setEditError(null);
    try {
      // The ONE Expand run (lib/image-tools/picture-actions) — the AD's expandPicture calls the same function.
      // Canvas sized so the original maps to its placed fraction at NATIVE resolution (no downscale).
      // Hole #42: "all round" = frameAllRound (bad percent → its loud error, before anything is paid for).
      const round = expandSpace === 'round';
      const made = await expandPicture({
        source: currentUrl,
        frame: (w, h) => (round ? frameAllRound(w, h, expandPct) : frameFromPlace(w, h, expandRatio, place)),
        prompt: editPrompt,
        engine: selectedEngineRef.current,
        engineSupportsMask,
      });
      const { url: newImageUrl, data } = made;
      await commitResult(newImageUrl, 'Expand', data);
      onImageEdited?.(newImageUrl, { recipe: lastRecipeRef.current ?? undefined, mode: 'expand', ...(round ? {} : { ratio: expandRatio }) });
      // AD-F4: exactly the asked shape (trimmed a few px when the engine rounded) — or the real reason it is not.
      setNotice(round
        ? `Expanded ${String(expandPct).trim().replace(/%?$/, '%')} all round (${made.width}×${made.height})`
        : made.shapeNote ?? `Expanded to ${expandRatio} (${made.width}×${made.height})`);
      window.setTimeout(() => setNotice(null), 2800);
    } catch (err) {
      reportError(err, 'Expand failed');
    } finally {
      setIsEditing(false);
    }
  }, [currentUrl, isEditing, expandRatio, expandSpace, expandPct, place, editPrompt, selectedProviderId, engineSupportsMask, onImageEdited, reportError]);

  /** Add a reference image (upload) for Recreate. */
  const addReference = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl) setReferences(prev => [...prev, { id: newRefId(), dataUrl, label: file.name.slice(0, 20) }]);
    };
    reader.readAsDataURL(file);
  }, []);

  /** A dropped/uploaded StoryTown PNG may carry its recipe — offer to load it (never auto-run). */
  const [foundRecipe, setFoundRecipe] = useState<ImageRecipe | null>(null);
  const offerRecipeFrom = useCallback(async (file: File) => {
    if (file.type !== 'image/png') return;
    try { const r = await readRecipeFromPng(file); if (r) setFoundRecipe(r); } catch { /* most PNGs have no recipe — not an error */ }
  }, []);

  /** Add a reference image from a URL (Bin asset). */
  const addReferenceFromUrl = useCallback(async (url: string, label: string) => {
    try {
      // Convert blob:/http: URL to data URL for the API
      const { imageUrlToDataUrl } = await import('@/lib/image-utils');
      const dataUrl = await imageUrlToDataUrl(url);
      if (dataUrl) setReferences(prev => [...prev, { id: newRefId(), dataUrl, label: label.slice(0, 20) }]);
    } catch (err) {
      // Fallback: use URL as-is (works for data: URLs). Otherwise say so — never a silent drop.
      if (url.startsWith('data:')) setReferences(prev => [...prev, { id: newRefId(), dataUrl: url, label: label.slice(0, 20) }]);
      else setEditError(`Couldn't add that reference: ${err instanceof Error ? err.message : 'unreadable image'}`);
    }
  }, []);

  // Drag-and-drop reference zone state
  const [refDragOver, setRefDragOver] = useState(false);

  // Bin drawer open state (for the Bin toggle button)
  const binOpen = usePipelineUIStore(s => s.showBin);

  /** Handle drops on the reference zone — from Bin (x-bin-asset) or Finder (files). */
  const handleRefDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRefDragOver(false);

    // 1. Check for Bin asset drag (application/x-bin-asset)
    const binData = e.dataTransfer.getData('application/x-bin-asset');
    if (binData) {
      try {
        const payload = JSON.parse(binData) as { mediaKey: string; label: string; imageUrl?: string };
        if (payload.imageUrl) {
          await addReferenceFromUrl(payload.imageUrl, payload.label || payload.mediaKey);
        } else if (payload.mediaKey) {
          // Resolve from media store
          const { resolveMediaUrl } = await import('@/lib/media-url-cache');
          const url = await resolveMediaUrl(payload.mediaKey);
          if (url) await addReferenceFromUrl(url, payload.label || payload.mediaKey);
        }
      } catch (err) {
        console.warn('[Lightbox] Failed to process bin asset drop:', err);
      }
      return;
    }

    // 2. Check for file drops (from Finder / desktop)
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    for (const file of files) {
      addReference(file);
      void offerRecipeFrom(file);
    }
  }, [addReference, addReferenceFromUrl]);

  /** Switch mode (and drive the mask canvas for Area edit). */
  const selectMode = useCallback((m: EditMode) => {
    setMode(m);
    setIsMaskMode(m === 'area');
    setEditError(null);
  }, []);

  /** The contextual Generate/Run action for the active mode. */
  const runActiveMode = useCallback(() => {
    if (heldLine) { appToast.error(heldLine, undefined, 'Edit'); return; } // never sent — said loudly (Ctrl+Enter too)
    if (mode === 'recreate') return handleRecreate();
    if (mode === 'upscale') return handleUpscale();
    if (mode === 'expand') return handleExpand();
    if (mode === 'angle') return handleAngle();
    if (mode === 'face') return handleFace();
    if (mode === 'coverage') return handleCoverage();
    if (mode === 'removebg') return handleRemoveBg();
    if (mode === 'relight') return handleInstruct('relight');
    if (mode === 'change') return handleInstruct('change');
    if (mode === 'extras') return handleExtras();
    if (mode === 'crop') return handleCrop();
    if (mode === 'adjust') return handleAdjust();
    if (mode === 'layers') return handleLayers();
    return handleEdit(); // describe + area
  }, [heldLine, mode, handleLayers, handleRecreate, handleUpscale, handleExpand, handleAngle, handleFace, handleCoverage, handleRemoveBg, handleInstruct, handleExtras, handleCrop, handleAdjust, handleEdit]);

  // ═══ RECIPE: build · load · embed · read ═══
  /** Snapshot everything that made this image. Keys are never included. */
  const buildRecipe = useCallback(async (tool: string, sent: ImageRecipe['sent'], resultUrl?: string): Promise<ImageRecipe> => {
    const refThumbs = await Promise.all(references.map(async (r, i) => ({
      tag: `@${i + 1}`, label: r.label, thumb: await makeRecipeThumb(r.dataUrl),
    })));
    const fields = contextPanel ? contextPanel.fields.map(f => ({ label: f.label, value: fieldValue(f.label, f.value) })) : [];
    const edited = contextPanel ? contextPanel.fields.filter(f => f.label in fieldEdits && fieldEdits[f.label].trim() !== f.value.trim()).map(f => f.label) : [];
    const options: Record<string, unknown> = {};
    if (aspect !== 'auto' && (mode === 'describe' || mode === 'recreate')) options.aspect = aspect;
    if (mode === 'expand') { options.expandRatio = expandRatio; options.expandSpace = expandSpace; if (expandSpace === 'round') options.expandAllRound = expandPct; }
    if (mode === 'upscale') { options.upscaleScale = upscaleScale; options.faceRefine = faceRefine; }
    if (mode === 'angle') options.anglePreset = anglePreset;
    if (mode === 'coverage') { options.coveragePreset = coveragePreset; options.coverageCount = coverageCount; }
    // EVERY picture setting as SENT, under its field's label — the honest record of what
    // reached the model (the person's choice when valid, else the maker's default).
    const pid = selectedEngineRef.current?.providerId ?? '';
    const pspec = pictureSpec(pid);
    const psent = pictureValuesToSend(pid, useImageEngine.getState().promptByModel[pid]);
    if (pspec && psent) {
      for (const f of pspec.fields) {
        if (f.kind === 'info') continue;
        const v = psent[f.key];
        if (v === undefined) continue;
        options[f.label] = f.kind === 'onoff' ? (v ? 'On' : 'Off')
          : f.kind === 'choice' ? (f.options.find(o => o.value === v)?.label ?? v)
          : v;
      }
    }
    // The TRUE output size, read from the result image itself — the asked target ("4K")
    // often comes back smaller (e.g. 832×1248), and the recipe must not lie. Only when
    // the image can't be decoded does the asked target go in, marked "(asked)".
    const dims = resultUrl ? await readImageSize(resultUrl) : null;
    const size = recipeSizeText(dims?.w, dims?.h, TARGET_LABEL[outputTarget]);
    const fromIdx = variants.indexOf(currentUrl);
    return sanitizeRecipe({
      v: 1, app: 'storytown', tool, mode,
      capability: activeCapability ?? undefined,
      providerId: selectedProviderId || sent?.provider || undefined,
      modelName: selectedEngine?.modelName,
      resolution: outputTarget,
      size,
      prompt: editPrompt.trim(),
      negative: negativePrompt.trim() || undefined,
      context: contextPanel ? { title: contextPanel.title, fields, edited } : undefined,
      references: refThumbs,
      options,
      sent,
      madeFrom: fromIdx >= 0 ? `v${fromIdx + 1}${versionTool[currentUrl] ? ` · ${versionTool[currentUrl]}` : ''}` : undefined,
      createdAt: Date.now(),
    });
  }, [references, contextPanel, fieldValue, fieldEdits, mode, expandRatio, expandSpace, expandPct, upscaleScale, faceRefine, anglePreset, coveragePreset, coverageCount, variants, currentUrl, activeCapability, selectedProviderId, selectedEngine, outputTarget, aspect, editPrompt, negativePrompt, versionTool]);
  buildRecipeRef.current = buildRecipe;

  /** Put a "how to use @N" sentence into the prompt. One sentence per reference: picking another
   *  option for the same @N replaces it instead of piling up. The text is plain and editable. */
  const insertRefUse = useCallback((tag: string, sentence: string) => {
    setEditPrompt(prev => {
      let cleaned = prev;
      for (const u of REF_USES) cleaned = cleaned.split(u.text(tag)).join('');
      cleaned = cleaned.replace(/[ \t]{2,}/g, ' ').trim();
      return cleaned ? `${cleaned} ${sentence}` : sentence;
    });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const MODE_BY_TOOL: Record<string, EditMode> = { Generate: 'describe', Inpaint: 'area', Recreate: 'recreate', Expand: 'expand', Upscale: 'upscale', Angle: 'angle', Face: 'face', Coverage: 'coverage', Cutout: 'removebg', Relight: 'relight', Change: 'change' };
  /** Put a recipe back into the panel: tool, prompt, Avoid, character edits, references, model, resolution,
   *  tool options. NEVER generates — the user's explicit click is the only thing that spends. */
  const loadRecipe = useCallback((r: ImageRecipe) => {
    const m = (r.mode as EditMode) in TOOL_NAME ? (r.mode as EditMode) : (MODE_BY_TOOL[r.tool] ?? 'describe');
    selectMode(m);
    {
      // Recipes made before the details lived in the box don't contain them: put them back in front.
      const base = promptBaseRef.current;
      const p = r.prompt || '';
      setEditPrompt(base && r.context && !p.includes(base) ? (p ? `${base}\n${p}` : base) : p);
    }
    setNegativePrompt(r.negative || '');
    if (r.context && contextPanel) {
      const next: Record<string, string> = {};
      for (const f of r.context.fields) {
        const orig = contextPanel.fields.find(x => x.label === f.label);
        if (orig && orig.value.trim() !== f.value.trim()) next[f.label] = f.value;
      }
      setFieldEdits(next);
    }
    const refs = r.references.filter(x => x.thumb).map(x => ({ id: newRefId(), dataUrl: x.thumb as string, label: x.label }));
    setReferences(refs);
    const cap = MODE_CAPABILITY[m as _EditModeForCap];
    if (cap && r.providerId) useImageEngine.getState().setEngine(cap, r.providerId as string);
    if (r.resolution === '720p' || r.resolution === '1080p' || r.resolution === '4k') useOutputTarget.getState().setTarget(r.resolution);
    const o = r.options || {};
    setAspect(typeof o.aspect === 'string' ? o.aspect : 'auto');
    if (typeof o.expandRatio === 'string') setExpandRatio(o.expandRatio as typeof expandRatio);
    setExpandSpace(o.expandSpace === 'round' ? 'round' : 'shape');
    if (typeof o.expandAllRound === 'string' || typeof o.expandAllRound === 'number') setExpandPct(String(o.expandAllRound));
    if (o.upscaleScale === 2 || o.upscaleScale === 4) setUpscaleScale(o.upscaleScale);
    if (typeof o.faceRefine === 'boolean') setFaceRefine(o.faceRefine);
    if (typeof o.anglePreset === 'string') setAnglePreset(o.anglePreset);
    if (typeof o.coveragePreset === 'string') setCoveragePreset(o.coveragePreset);
    if (typeof o.coverageCount === 'number') setCoverageCount(o.coverageCount);
    const lost = r.references.length - refs.length;
    setNotice(lost > 0 ? `Recipe loaded · ${lost} reference${lost > 1 ? 's' : ''} missing` : 'Recipe loaded');
    window.setTimeout(() => setNotice(null), 2400);
    setRecipeOpenFor(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextPanel, selectMode]);

  // Open with a saved recipe (Bin Recook / re-imported PNG) — load once, never auto-run.
  const loadedInitialRecipe = useRef(false);
  useEffect(() => {
    if (initialRecipe && !loadedInitialRecipe.current) { loadedInitialRecipe.current = true; loadRecipe(initialRecipe); }
  }, [initialRecipe, loadRecipe]);

  /** Which version's recipe card is open (url), or null. */

  /** Download image — through the authorship door (saveExport: notice + Content Credentials + true extension) */
  const handleDownload = useCallback(async () => {
    // Project rule: every exported file gets a project-related, UNIQUE name (no duplicates),
    // so it stays sync-safe in an NLE.
    const { useProjectStore } = await import('@/stores/project-store');
    const projName = (useProjectStore.getState().project?.name || 'StoryTown').replace(/[^a-zA-Z0-9]+/g, '');
    const base = (label || 'edit').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'edit';
    const uid = Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 6);
    const filename = `${projName}_${base}_${uid}.png`;
    const recipe = versionRecipe[currentUrl];
    // Authorship: pass the lightbox's Bin key when it has one (never a guessed source).
    const exportOpts = { mediaKey: mediaKey ?? null };
    // Plain save (no recipe) — still through the authorship door (notice + Content Credentials).
    const savePlain = async () => {
      try {
        const res = await fetch(currentUrl);
        if (!res.ok) throw new Error(`could not read the picture (${res.status})`);
        await saveExport(await res.blob(), filename, exportOpts);
      } catch (err) {
        appToast.error('Download failed', `${filename}: ${err instanceof Error ? err.message : String(err)}`, 'Image editor');
      }
    };
    if (!recipe) { await savePlain(); return; }
    // Like ComfyUI: hide the recipe inside the PNG so dropping it back into StoryTown restores it.
    // Recipe goes in FIRST — the notice must be stamped onto the final bytes.
    let png: Blob;
    try {
      const src = await (await fetch(currentUrl)).blob();
      png = await embedRecipeInPng(await blobToPng(src), recipe);
    } catch (err) {
      appToast.warning(`Downloaded without its recipe: ${err instanceof Error ? err.message : 'could not embed it'}`, 'Image editor');
      await savePlain();
      return;
    }
    try {
      await saveExport(png, filename, exportOpts);
    } catch (err) {
      appToast.error('Download failed', `${filename}: ${err instanceof Error ? err.message : String(err)}`, 'Image editor');
    }
  }, [currentUrl, label, versionRecipe, mediaKey]);

  const needsPrompt = mode === 'describe' || mode === 'area' || mode === 'recreate' || mode === 'relight' || mode === 'change';
  // Which tools actually send the prompt / the references (others send prompt: '' — see the handlers).
  const usesPrompt = mode === 'describe' || mode === 'area' || mode === 'recreate' || mode === 'expand' || mode === 'relight' || mode === 'change';
  const usesRefs = mode === 'recreate' || mode === 'describe';
  const editedCount = contextPanel
    ? contextPanel.fields.filter(f => f.label in fieldEdits && fieldEdits[f.label].trim() !== f.value.trim()).length
    : 0;
  // "Also sent" = what reaches the model that the user did NOT type or pick in this panel.
  // Built from the same constants the requests use, so it can't drift from what's sent.
  // (Film look / lens look / mood board are NOT sent by this editor today; when a caller adds
  // one, it must be listed here too.)
  const alsoSent: Array<{ source: string; text: string }> = [];
  if (mode === 'expand') alsoSent.push({ source: 'Expand tool instruction', text: `"${EXPAND_INSTRUCTION}"` });
  if (mode === 'recreate' && references.length > 0) {
    alsoSent.push({ source: 'Recreate tool instruction', text: `Tells the model which image is the base and that @1${references.length > 1 ? `–@${references.length}` : ''} ${references.length > 1 ? 'are' : 'is a'} visual reference${references.length > 1 ? 's' : ''}.` });
  }
  if (negativePrompt.trim() && needsPrompt) alsoSent.push({ source: 'from your Avoid box', text: `". Avoid: ${negativePrompt.trim()}" is added to the end` });
  const currentVersionIdx = variants.indexOf(currentUrl);
  const currentVersionTool = versionTool[currentUrl];
  const genBusy = isEditing || isUpscaling || isAngling || isFacing || isRemovingBg || !!isInstructing || isSplitting || isLocalOp || coverageProgress !== null;
  const genLabel = coverageProgress ? `Coverage… ${coverageProgress.done}/${coverageProgress.total}`
    : isInstructing === 'waiting' ? 'Working… (this model takes a few minutes)'
    : (freeRemBg && cutOutPick.state.phase === 'loading') ? cutOutReadyLine(cutOutPick.state.pct)
    : genBusy ? 'Working…'
    : mode === 'upscale' ? `Upscale ${upscaleScale}×`
      : mode === 'expand' ? (expandSpace === 'round' ? `Expand ${String(expandPct).trim().replace(/%?$/, '%')} all round` : `Expand to ${expandRatio}`)
        : mode === 'recreate' ? 'Recreate'
          : mode === 'area' ? 'Inpaint area'
            : mode === 'angle' ? `Angle · ${(ANGLE_PRESETS.find(p => p.id === anglePreset) ?? ANGLE_PRESETS[0]).label}`
              : mode === 'coverage' ? `Shoot ${Math.max(2, Math.min(9, coverageCount))} shots`
                : mode === 'face' ? 'Refine face / skin'
                  : mode === 'removebg' ? 'Remove background'
                  : mode === 'relight' ? 'Relight'
                  : mode === 'change' ? 'Change'
                    : mode === 'extras' ? 'Split into characters'
                    : mode === 'crop' ? 'Apply crop'
                    : mode === 'adjust' ? 'Apply adjustments'
                    : mode === 'layers' ? 'Save as new version'
                    : 'Generate';
  const genDisabled = genBusy || (needsPrompt && !editPrompt.trim()) || !!heldLine
    // a model tool with no model the user's keys reach can't run (the panel says which key it needs)
    || (!!activeCapability && engineOptions.length === 0 && !freeRemBg)
    || ((mode === 'extras' || isLocalMode(mode)) && (!currentUrl || currentUrl === BLANK))
    || (mode === 'crop' && isFullRect(cropRect) && cropTurns % 4 === 0)
    || (mode === 'adjust' && isNoAdjust(adjust))
    || (mode === 'layers' && !layers.ready);

  // Vertical tool rail — working tools map to modes; the rest are honestly marked "coming".
  // kind: 'model' routes to a provider (spends) · 'local' canvas op ($0) · 'soon' not wired yet.
  const pickTool = (m: EditMode) => {
    // Picking a tool switches the tab: Crop/Adjust → Local, everything else → AI.
    setToolTab(isLocalMode(m) ? 'local' : 'ai');
    selectMode(m);
    setPanelTab('tool');
  };
  // Job 24 — pick a Local tool: Crop / Adjust → their modes; the rest → the layer doc with that brush (or none).
  // The layer doc opens from the picture by itself (hook `active` = any Local mode), as the old Layers button did.
  const pickLocalTool = (t: LocalToolId, cycle = false) => {
    // Job 40 — Shift+M / Shift+L switch to the other tool of the group (Rectangle ↔ Ellipse, Lasso ↔ Polygonal).
    if (cycle && t === 'marquee' && layers.setMarqueeShape) layers.setMarqueeShape(nextMarquee(layers.marqueeShape ?? 'rect'));
    if (cycle && t === 'lasso' && layers.setLassoKind) layers.setLassoKind(nextLasso(layers.lassoKind ?? 'free'));
    // Job 41 — Shift+W: Magic wand ↔ Quick selection.
    if (cycle && t === 'wand' && layers.setWandKind) layers.setWandKind(nextWand(layers.wandKind ?? 'magic'));
    setLocalTool(t);
    // Job 42 — picking another tool while Free transform is live applies it first (one undo step).
    if (layers.freeTransform) layers.applyFreeTransform?.();
    setToolTab('local');
    selectMode(localToolEditMode(t));
    setPanelTab('tool');
    layers.setTool(isBrushLocalTool(t) ? t : null);
    if (t === 'move') layers.setTransformMode('move');
  };
  localKeyRef.current = pickLocalTool;
  // Derived so a mode set from elsewhere (recipe reuse, opening in Crop) always shows the right tool.
  const shownLocalTool: LocalToolId = mode === 'crop' || mode === 'adjust' ? mode
    : (localTool === 'crop' || localTool === 'adjust' ? 'move' : localTool);
  const localToolDef = LOCAL_TOOLS.find(t => t.id === shownLocalTool) ?? LOCAL_TOOLS[0];
  /** The panel head / tab word: the picked Local tool on the Local side, else the mode's name. */
  const toolLabel = isLocalMode(mode) ? localToolDef.label : TOOL_NAME[mode];
  brushKeysRef.current = mode === 'layers' && isBrushLocalTool(shownLocalTool) && layers.stepBrush ? layers.stepBrush
    // Job 41 — `[` `]` / Shift+`[` `]` size + hardness of the Quick selection brush too.
    : mode === 'layers' && shownLocalTool === 'wand' && layers.wandKind === 'quick' && layers.stepQuick ? layers.stepQuick
    // Job 44 — and of the Remove brush.
    : mode === 'layers' && shownLocalTool === 'remove' && layers.stepRemove ? layers.stepRemove : null;
  /** Job 42 — V / Move in Move (not Perspective) mode: where "Show transform controls" applies. */
  const freeIdle = mode === 'layers' && shownLocalTool === 'move' && layers.transformMode === 'move';
  // Job 42 — Free transform keys: Ctrl+T starts; while live Enter applies, Esc cancels, other editor keys wait.
  freeKeyRef.current = mode === 'layers' && layers.ready && layers.startFreeTransform
    ? {
      live: !!layers.freeTransform,
      start: () => { layers.startFreeTransform?.(); },
      apply: () => layers.applyFreeTransform?.(),
      cancel: () => layers.cancelFreeTransform?.(),
      busy: () => { setNotice('Free transform is on — Enter applies, Esc cancels'); window.setTimeout(() => setNotice(null), 1800); },
    }
    : null;

  return createPortal(
    <div className={`iel-backdrop${layout === 'drawer' ? ' is-drawer' : ''}${isFullScreen ? ' is-fullscreen' : ''}${binOpen && layout !== 'drawer' ? ' bin-open' : ''}`} onClick={layout === 'drawer' ? undefined : onClose}>
      <div className={`iel-app${isFullScreen ? ' is-fullscreen' : ''}`} onClick={(e) => e.stopPropagation()}>

        {/* ═══ TOP BAR — scene nav · single Model · single Resolution ═══ */}
        <div className="iel-top">
          <span className="iel-scene" title={label}>{label || 'Image'}</span>
          {(onPrev || onNext) && (
            <span className="iel-navpair">
              <button onClick={() => onPrev?.()} disabled={!onPrev} aria-label="Previous">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <button onClick={() => onNext?.()} disabled={!onNext} aria-label="Next">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            </span>
          )}
          {currentVersionIdx >= 0 && (
            <span className="iel-vinfo">
              Viewing <b>v{currentVersionIdx + 1}</b>{currentVersionTool ? ` · made with ${currentVersionTool}` : ''}
            </span>
          )}
          {/* Job 35: true resolution + below-output warning, in the top bar next to "Viewing vN".
              Floor follows the live output target (720p/1080p/4K). Below floor → click jumps to Upscale. */}
          {naturalDims && currentUrl && (() => {
            const ok = meetsFloor(naturalDims.w, naturalDims.h, outputTarget);
            const resLabel = TARGET_LABEL[outputTarget];
            return (
              <button
                type="button"
                data-testid="iel-res-badge"
                className={`iel-res-badge${ok ? '' : ' iel-res-badge--warn iel-res-badge--btn'}`}
                onClick={ok ? undefined : () => setMode('upscale')}
                title={ok ? `True size of this picture (meets ${resLabel})` : `Below ${resLabel} output — click to upscale`}
                disabled={ok}
              >
                {naturalDims.w}×{naturalDims.h}{ok ? '' : ` · below ${resLabel} — upscale`}
              </button>
            );
          })()}
          <span className="iel-top-spacer" />

          {/* Host hook — plain-text neighbour of the top bar (scene nav · Model · Resolution): lets the
              caller raise its own full-size viewer on the ORIGINAL picture. Muybridge passes this to
              open BinQuickLook (Download + Loupe) over this overlay. Rendered only when given. */}
          {onViewFull && (
            <button
              type="button"
              className="iel-viewfull iel-collapse-btn iel-collapse-1"
              onClick={onViewFull}
              title="Open the full-resolution picture in the viewer (download it from there)"
              aria-label="View full resolution"
            >
              <TopIcon d={ICO_FULLRES} />
              <span className="iel-lbl">View full resolution</span>
            </button>
          )}

          {/* Job 27: the shot picture's actions, as plain words (only when opened from a shot). */}
          {shotActions && (
            <span className="iel-shot-actions" data-testid="iel-shot-actions">
              <button
                type="button"
                className="iel-viewfull iel-collapse-btn iel-collapse-1"
                onClick={() => { void shotActions.onExtractCharacters(); }}
                disabled={shotActions.extracting}
                title="Extract the characters in this picture into the Visual Bible"
                aria-label={shotActions.extracting ? 'Extracting characters…' : 'Extract characters'}
              >
                <TopIcon d={ICO_EXTRACT} />
                <span className="iel-lbl">{shotActions.extracting ? 'Extracting characters…' : 'Extract characters'}</span>
              </button>
              {shotActions.onPinAsReference && (
                <button
                  type="button"
                  className={`iel-viewfull iel-collapse-btn iel-collapse-1${shotActions.pinned ? ' is-on' : ''}`}
                  onClick={shotActions.onPinAsReference}
                  aria-pressed={!!shotActions.pinned}
                  title={shotActions.pinned ? 'Pinned — available in the @ menu of other shots (click to unpin)' : 'Pin this picture as a reference for other shots'}
                  aria-label={shotActions.pinned ? 'Pinned as reference' : 'Pin as reference'}
                >
                  <TopIcon d={ICO_PIN} />
                  <span className="iel-lbl">{shotActions.pinned ? 'Pinned as reference' : 'Pin as reference'}</span>
                </button>
              )}
              <button type="button" className="iel-viewfull iel-collapse-btn iel-collapse-2" onClick={shotActions.onDownload} title="Download this picture" aria-label="Download">
                <TopIcon d={ICO_DOWNLOAD} />
                <span className="iel-lbl">Download
                </span>
              </button>
            </span>
          )}
          {/* Job 35: the ONE Download + Delete — top bar only (the canvas copies are gone). A shot passes its own
              Download (above); everywhere else the editor's handleDownload is the door. Delete = handleDeleteCurrent. */}
          {currentUrl && !shotActions && (
            <button type="button" className="iel-viewfull iel-collapse-btn iel-collapse-2" data-testid="iel-download" onClick={() => { void handleDownload(); }} title="Download this version" aria-label="Download">
              <TopIcon d={ICO_DOWNLOAD} />
              <span className="iel-lbl">Download</span>
            </button>
          )}
          {currentUrl && (
            <button
              type="button"
              className="iel-viewfull iel-delete iel-collapse-btn iel-collapse-2"
              data-testid="iel-delete"
              onClick={() => { void handleDeleteCurrent(); }}
              disabled={deleting}
              title="Delete this image everywhere: here, the Bin and the card"
              aria-label={deleting ? 'Deleting…' : 'Delete'}
            >
              <TopIcon d={ICO_DELETE} />
              <span className="iel-lbl">{deleting ? 'Deleting…' : 'Delete'}</span>
            </button>
          )}

          {/* Model — capability-aware; MODEL name primary, ACCESS ROUTE secondary */}
          {freeRemBg ? (
            <span className="iel-engine-empty" title="Runs on this computer — free, the picture never leaves it">Model · Cut out · BiRefNet lite · Free (on this computer)</span>
          ) : activeCapability && (
            engineOptions.length > 0 ? (
              <ImageModelMenu options={engineOptions} selected={selectedEngine} onPick={pickEngine} capability={activeCapability ?? undefined}>
                <span className="iel-engine-k">Model · {TOOL_NAME[mode]}</span>
                <span className="iel-engine-val">
                  <span className="iel-engine-model">{selectedEngine?.modelName || 'Model'}</span>
                  {selectedEngine?.route && <span className="iel-engine-route">{selectedEngine.route}{selectedEngine.untested ? ' · Not yet test-run on StoryTown' : ''}</span>}
                </span>
              </ImageModelMenu>
            ) : (
              <span className="iel-engine-empty" title={missingKeyLine(activeCapability, TOOL_NAME[mode])}>{needsKeyChip(activeCapability)}</span>
            )
          )}

          {/* Resolution — single source, dropdown (writes the shared output-target store) */}
          <Select value={outputTarget} onValueChange={(v) => useOutputTarget.getState().setTarget(v as '720p' | '1080p' | '4k')}>
            <SelectTrigger className="iel-engine-trigger iel-res-trigger" aria-label="Output resolution">
              <span className="iel-engine-k">Resolution</span>
              <span className="iel-engine-val"><span className="iel-engine-model">{TARGET_LABEL[outputTarget]}</span></span>
            </SelectTrigger>
            <SelectContent className="iel-engine-content">
              {(['720p', '1080p', '4k'] as const).map(r => (
                <SelectItem key={r} value={r} className="iel-engine-item"><span className="iel-engine-model">{TARGET_LABEL[r]}</span></SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Aspect ratio — Generate and Recreate only (other tools keep the image's shape) */}
          {(mode === 'describe' || mode === 'recreate') && (
            <Select value={aspect} onValueChange={setAspect}>
              <SelectTrigger className="iel-engine-trigger iel-res-trigger" aria-label="Aspect ratio">
                <span className="iel-engine-k">Aspect</span>
                <span className="iel-engine-val"><span className="iel-engine-model">{ASPECTS.find(a => a.v === aspect)?.label ?? aspect}</span></span>
              </SelectTrigger>
              <SelectContent className="iel-engine-content">
                {ASPECTS.map(a => (
                  <SelectItem key={a.v} value={a.v} className="iel-engine-item">
                    <span className="iel-engine-model">{a.label}</span>
                    <span className="iel-engine-route">{a.hint}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Full-screen button — expands the stage; Esc exits (first Esc), second Esc closes */}
          <button
            className={`iel-icobtn ${isFullScreen ? 'is-active' : ''}`}
            onClick={() => setIsFullScreen(f => !f)}
            title={isFullScreen ? 'Exit full screen (Esc)' : 'Full screen (Esc)'}
            aria-label="Toggle full screen"
          >
            {isFullScreen ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
              </svg>
            )}
          </button>

          <button className={`iel-icobtn ${binOpen ? 'is-active' : ''}`} onClick={() => usePipelineUIStore.getState().toggleBin()} title={binOpen ? 'Close Bin' : 'Open Bin'} aria-label="Toggle Bin">
            {/* Same Bin icon as the app's top bar — one icon per tool, everywhere (owner 2026-11-02). */}
            <IconlyHoverIcon gif={ICONLY_PICKS.bin.gif} png={ICONLY_PICKS.bin.png} size={15} alt="Bin" />
          </button>
          <button className="iel-icobtn" onClick={onClose} title="Close" aria-label="Close">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        {/* ═══ BODY — stage | tool rail | right panel  (no left rail) ═══ */}
        <div className={`iel-body${toolTab === 'local' ? ' is-local' : ''}`}>
          <div className="iel-stage">
            <div
              className={`iel-image-wrap${spaceHeld ? ' is-hand' : ''}${panning ? ' is-panning' : ''}`}
              ref={stageWrapRef}
              data-testid="iel-stage"
              onPointerDownCapture={onStagePointerDownCapture}
              onPointerDown={onStagePointerDown}
              onPointerMove={onStagePointerMove}
              onPointerUp={onStagePointerUp}
              onPointerCancel={onStagePointerUp}
            >
            {/* Job 35: the zoom layer — picture + every tool overlay move together (real zoom in every tool). */}
            <div
              className="iel-zoomlayer"
              data-testid="iel-zoomlayer"
              style={mode === 'expand' ? undefined : { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: panning ? 'none' : 'transform 0.08s ease-out' }}
            >
          {currentUrl ? (
            <img
              ref={imgRef}
              src={currentUrl}
              alt={label || 'Image'}
              className={isEditing ? 'iel-editing' : mode === 'describe' ? 'iel-img-notsent' : ''}
              style={mode === 'expand' || mode === 'crop' || (mode === 'layers' && layers.ready) ? { visibility: 'hidden' } : { cursor: zoom > 1 && !isMaskMode ? (panning ? 'grabbing' : 'grab') : undefined, filter: mode === 'adjust' ? adjustPreviewFilter : undefined }}
              draggable={false}
              onLoad={(e) => { setNaturalDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }); setImgLoadFailed(false); }}
              onError={handleImgError}
            />
          ) : (
            /* Empty workbench — no image yet. Fixed-size stage so the layout never jumps. */
            <div className="iel-empty-stage">
              <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" opacity="0.4">
                <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
              </svg>
              <span>Describe your image below, then Generate</span>
            </div>
          )}
          {/* Expand preview — the target-aspect canvas; the tinted/dashed border IS the
              new area that Expand will outpaint. The image stays at its real proportion. */}
          {mode === 'expand' && naturalDims && expandSpace === 'round' && (() => {
            // Hole #42 · all round: the SAME frameAllRound math the run uses — same shape, original centred,
            // N% of the width each side and N% of the height top and bottom. A bad percent shows its plain reason.
            let f: { width: number; height: number; x: number; y: number } | null = null;
            let why = '';
            try { f = frameAllRound(naturalDims.w, naturalDims.h, expandPct); } catch (e) { why = e instanceof Error ? e.message : String(e); }
            if (!f) return <div className="iel-expand-frame" style={{ aspectRatio: `${naturalDims.w} / ${naturalDims.h}` }}><span className="iel-expand-frame__hint">{why}</span></div>;
            return (
              <div className="iel-expand-frame" style={{ aspectRatio: `${f.width} / ${f.height}` }}>
                <div className="iel-expand-img" style={{ left: `${(f.x / f.width) * 100}%`, top: `${(f.y / f.height) * 100}%`, width: `${(naturalDims.w / f.width) * 100}%`, height: `${(naturalDims.h / f.height) * 100}%`, cursor: 'default' }}>
                  <img src={currentUrl} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} />
                </div>
                <span className="iel-expand-frame__hint">{naturalDims.w}×{naturalDims.h} → {f.width}×{f.height} · tinted = new area</span>
              </div>
            );
          })()}
          {mode === 'expand' && naturalDims && expandSpace === 'shape' && (() => {
            const imgAR = naturalDims.w / naturalDims.h;
            const [tw, th] = expandRatio.split(':').map(Number);
            const frameAR = tw / th;
            const fh = place.fw * frameAR / imgAR;
            return (
              <div
                ref={expandFrameRef}
                className="iel-expand-frame"
                style={{ aspectRatio: expandRatio.replace(':', ' / ') }}
                onPointerMove={onExpandPointerMove}
                onPointerUp={onExpandPointerUp}
                onPointerLeave={onExpandPointerUp}
              >
                <div
                  className="iel-expand-img"
                  style={{ left: `${place.fx * 100}%`, top: `${place.fy * 100}%`, width: `${place.fw * 100}%`, height: `${fh * 100}%` }}
                  onPointerDown={(e) => onExpandPointerDown(e, 'move')}
                >
                  <img src={currentUrl} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} />
                  <div className="iel-expand-handle" onPointerDown={(e) => onExpandPointerDown(e, 'resize')} />
                </div>
                <span className="iel-expand-frame__hint">Drag to move · corner to resize · tinted = new area</span>
              </div>
            );
          })()}
          {/* Crop — the whole image at its real proportion; the box is what's kept, outside is dimmed.
              Drag inside to move, corners to resize. Aspect presets lock the shape. */}
          {mode === 'crop' && naturalDims && currentUrl && (
            <div className="iel-crop-frame" style={cropFrameSize ? { width: cropFrameSize.w, height: cropFrameSize.h } : { visibility: 'hidden' }} onPointerMove={onCropPointerMove} onPointerUp={onCropPointerUp} onPointerLeave={onCropPointerUp}>
              {/* The preview never rotates (drag directions stay true); the turn is applied on Apply. */}
              <div ref={cropBoxRef} className="iel-crop-inner">
                <img src={currentUrl} alt="" draggable={false} />
                <div
                  className="iel-crop-box"
                  style={{ left: `${cropRect.x * 100}%`, top: `${cropRect.y * 100}%`, width: `${cropRect.w * 100}%`, height: `${cropRect.h * 100}%` }}
                  onPointerDown={(e) => onCropPointerDown(e, 'move')}
                >
                  <span className="iel-crop-third v1" /><span className="iel-crop-third v2" /><span className="iel-crop-third h1" /><span className="iel-crop-third h2" />
                  {(['nw', 'ne', 'sw', 'se'] as const).map(c => (
                    <span key={c} className={`iel-crop-handle ${c}`} onPointerDown={(e) => onCropPointerDown(e, c)} />
                  ))}
                </div>
              </div>
              <span className="iel-crop-size">{(() => { const p = rectToPixels(cropRect, naturalDims.w, naturalDims.h); return cropTurns % 2 ? `${p.sh}×${p.sw}` : `${p.sw}×${p.sh}`; })()}{cropTurns % 4 ? ` · turns ${(cropTurns % 4) * 90}° on Apply` : ''}</span>
            </div>
          )}
          {/* Layers: the live composite at real picture pixels, painted by the Compose brushes */}
          {mode === 'layers' && layers.ready && <ComposeLayersCanvas api={layers} autoPick={shownLocalTool === 'move'} />}
          {/* Layers: Move / Scale / Rotate / corner-pin handles for the selected layer (Compose step 4).
              Job 40 — not while a selection tool is picked or a selection exists (Move then drags the selected pixels). */}
          {mode === 'layers' && layers.ready && !layers.freeTransform && !isSelectionLocalTool(shownLocalTool) && shownLocalTool !== 'remove' && shownLocalTool !== 'depth' && !layers.selection
            && !(freeIdle && layers.showHandles) && <ComposeTransformHandles api={layers} bare={freeIdle && !layers.showHandles} />}
          {/* Job 42 — Free transform box + 8 handles: the live Ctrl+T session, or V/Move with Show transform controls On */}
          {mode === 'layers' && layers.ready && <ComposeFreeTransformHandles api={layers} idle={freeIdle && !!layers.showHandles} />}
          {/* Job 40 — marching ants (always) + Marquee / Lasso drawing (only with a selection tool) */}
          {mode === 'layers' && layers.ready && !layers.freeTransform && <ComposeSelectionOverlay api={layers} tool={isSelectionLocalTool(shownLocalTool) ? shownLocalTool : null} />}
          {/* Job 44 — Remove (J): brush ring + red stroke; release = fill on a new layer */}
          {mode === 'layers' && layers.ready && !layers.freeTransform && shownLocalTool === 'remove' && <ComposeRemoveOverlay api={layers} />}
          {/* Job 46 — Depth: click the picture = the focus point (gold ring); the model loads on first pick */}
          {mode === 'layers' && layers.ready && !layers.freeTransform && shownLocalTool === 'depth' && <ComposeDepthOverlay api={layers} />}
          {/* Mask canvas overlay */}
          {isMaskMode && (
            <canvas
              ref={canvasRef}
              className="iel-mask-canvas"
              onMouseDown={startDraw}
              onMouseMove={draw}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
              style={{ cursor: `crosshair` }}
            />
          )}
            </div>{/* /iel-zoomlayer */}
          {/* Brief confirmation toast (e.g. after upscale) — outside the zoom layer: never scaled */}
          {notice && <div className="iel-notice">{notice}</div>}
          {isEditing && (
            <div className="iel-editing-overlay">
              <svg className="iel-spin" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12a9 9 0 1 1-6.2-8.6" />
              </svg>
              <span>{t('imageEdit.editing')}</span>
            </div>
          )}
            </div>{/* /iel-image-wrap */}

            {/* Generate makes a NEW image: the one on screen is NOT sent. Say so on the image itself,
                with a one-click way to the tool that DOES use it. */}
            {mode === 'describe' && currentUrl && !isEditing && (
              <div className="iel-notsent" onClick={(e) => e.stopPropagation()}>
                <span className="iel-notsent-ico" aria-hidden>⊘</span>
                <span>Generate makes a new image. This one isn't used.</span>
                <button onClick={() => selectMode('recreate')} title="Recreate redoes THIS image">Redo it →</button>
              </div>
            )}

            {/* A dropped StoryTown PNG carried its recipe — offer it (never auto-load, never auto-run) */}
            {foundRecipe && (
              <div className="iel-foundrecipe" onClick={(e) => e.stopPropagation()}>
                <span>This image carries a StoryTown recipe · {recipeLine(foundRecipe)}</span>
                <button onClick={() => { loadRecipe(foundRecipe); setFoundRecipe(null); }}>Load recipe</button>
                <button className="is-ghost" onClick={() => setFoundRecipe(null)}>Just use as reference</button>
              </div>
            )}

            {/* Image actions — on the image itself (replaces the old "Settings" tab) */}
            {currentUrl && (versionRecipe[currentUrl] || (undoTarget && variants.includes(undoTarget)) || onRegenerate) && (
              <div className="iel-imgacts" onClick={(e) => e.stopPropagation()}>
                {versionRecipe[currentUrl] && (
                  <button
                    className="is-reuse"
                    onClick={() => { loadRecipe(versionRecipe[currentUrl]); setPanelTab('tool'); }}
                    title="Put this image's prompt, references, model and settings back in the panel so you can tweak and generate again. Nothing runs until you press Generate."
                  >↺ Reuse prompt</button>
                )}
                {undoTarget && variants.includes(undoTarget) && (
                  <button onClick={() => undoVersionRef.current?.()} title="Back to the version this one was made from (Ctrl+Z). Nothing is deleted.">↶ Undo</button>
                )}
                {onRegenerate && <button onClick={onRegenerate} title="Run the original request again">Re-generate</button>}
              </div>
            )}

            {/* Zoom control — view-only, bottom-right of stage (never changes the image/layout) */}
            {currentUrl && mode !== 'expand' && (
              <div className="iel-zoom" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => zoomStep(-1)} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out (wheel down)">−</button>
                <button className="iel-zoom-val" data-testid="iel-zoom-val" onClick={resetView} title="Fit (click) · wheel zooms at the cursor · hold Space and drag to move the picture">{Math.round(zoom * 100)}%</button>
                <button onClick={() => zoomStep(1)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (wheel up)">+</button>
              </div>
            )}

            {/* Mask toolbar — floats over the stage when painting an area */}
            {isMaskMode && (
              <div className="iel-mask-toolbar">
                <div className="iel-mask-tools">
                  <button className={`iel-mask-tool ${brushTool === 'brush' ? 'is-active' : ''}`} onClick={() => setBrushTool('brush')} title="Brush">Brush</button>
                  <button className={`iel-mask-tool ${brushTool === 'eraser' ? 'is-active' : ''}`} onClick={() => setBrushTool('eraser')} title="Eraser">Eraser</button>
                  <button className="iel-mask-tool" onClick={undoMask} disabled={!canUndo} title="Undo last stroke">Undo</button>
                </div>
                <div className="iel-brush-size">
                  <label>Size</label>
                  <input type="range" min="10" max="100" value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                </div>
                <div className="iel-brush-size">
                  <label>Soft</label>
                  <input type="range" min="0" max="20" value={softness} onChange={(e) => setSoftness(Number(e.target.value))} title="Feathers the mask edge so the edit blends (4–12 is ideal)" />
                </div>
                {hasMask && <button className="iel-mask-clear" onClick={clearMask}>{t('common.clear')}</button>}
              </div>
            )}
          </div>{/* /iel-stage */}

          {/* ═══ TOOL RAIL — AI | Local tabs at top, then tools grouped by tab ═══ */}
          <div className="iel-trail">
            {/* Job 24 — big AI | Local switch: both words always shown, picked side gold (owner mockup) */}
            <AiLocalSwitch tab={toolTab} onPick={(t) => { if (t === 'local') pickLocalTool(shownLocalTool); else setToolTab('ai'); }} />

            {/* AI tab tools — all model-based tools */}
            {toolTab === 'ai' && (
              <>
            {/* v1.12.3: grouped — Make · Character · Finish · Free (local). No status dots; Filters removed. */}
            <span className="iel-trail-group" role="group" aria-label="Make a picture">
              <button data-tip="Generate / describe a new image" aria-label="Generate" className={`iel-tool ${mode === 'describe' ? 'is-active' : ''}`} onClick={() => pickTool('describe')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.generate.gif} png={ICONLY_PICKS.generate.png} size={18} /><span className="iel-tool-nm">Generate</span>
            </button>
              <button data-tip="Recreate from reference images" aria-label="Recreate" className={`iel-tool ${mode === 'recreate' ? 'is-active' : ''}`} onClick={() => pickTool('recreate')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.recreate.gif} png={ICONLY_PICKS.recreate.png} size={18} /><span className="iel-tool-nm">Recreate</span>
            </button>
              <button data-tip="Inpaint — paint an area and describe the change" aria-label="Inpaint" className={`iel-tool ${mode === 'area' ? 'is-active' : ''}`} onClick={() => pickTool('area')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.inpaint.gif} png={ICONLY_PICKS.inpaint.png} size={18} /><span className="iel-tool-nm">Inpaint</span>
            </button>
              <button data-tip="Change — say what to change on the whole picture (keep the rest)" aria-label="Change" className={`iel-tool ${mode === 'change' ? 'is-active' : ''}`} onClick={() => pickTool('change')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.change.gif} png={ICONLY_PICKS.change.png} size={18} /><span className="iel-tool-nm">Change</span>
            </button>
              <button data-tip="Expand — outpaint the frame" aria-label="Expand" className={`iel-tool ${mode === 'expand' ? 'is-active' : ''}`} onClick={() => pickTool('expand')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.expand.gif} png={ICONLY_PICKS.expand.png} size={18} /><span className="iel-tool-nm">Expand</span>
            </button>
            </span>
            <span className="iel-trail-sep" aria-hidden />
            <span className="iel-trail-group" role="group" aria-label="Character">
              <button data-tip="Angle — rotate the subject to a new camera angle" aria-label="Angle" className={`iel-tool ${mode === 'angle' ? 'is-active' : ''}`} onClick={() => pickTool('angle')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.angle.gif} png={ICONLY_PICKS.angle.png} size={18} /><span className="iel-tool-nm">Angle</span>
            </button>
              <button data-tip="Coverage — a set of shots from this one image" aria-label="Coverage" className={`iel-tool ${mode === 'coverage' ? 'is-active' : ''}`} onClick={() => pickTool('coverage')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.coverage.gif} png={ICONLY_PICKS.coverage.png} size={18} /><span className="iel-tool-nm">Coverage</span>
            </button>
              <button data-tip="Face / skin detail — natural retouch" aria-label="Face" className={`iel-tool ${mode === 'face' ? 'is-active' : ''}`} onClick={() => pickTool('face')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.face.gif} png={ICONLY_PICKS.face.png} size={18} /><span className="iel-tool-nm">Face</span>
            </button>
              <button data-tip="Relight — new light on the same shot (describe the light)" aria-label="Relight" className={`iel-tool ${mode === 'relight' ? 'is-active' : ''}`} onClick={() => pickTool('relight')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.relight.gif} png={ICONLY_PICKS.relight.png} size={18} /><span className="iel-tool-nm">Relight</span>
            </button>
            </span>
            <span className="iel-trail-sep" aria-hidden />
            <span className="iel-trail-group" role="group" aria-label="Finish">
              <button data-tip="Upscale resolution" aria-label="Upscale" className={`iel-tool ${mode === 'upscale' ? 'is-active' : ''}`} onClick={() => pickTool('upscale')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.upscale.gif} png={ICONLY_PICKS.upscale.png} size={18} /><span className="iel-tool-nm">Upscale</span>
            </button>
              <button data-tip="Remove background — subject cut-out → transparent PNG" aria-label="Remove background" className={`iel-tool ${mode === 'removebg' ? 'is-active' : ''}`} onClick={() => pickTool('removebg')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.removeBg.gif} png={ICONLY_PICKS.removeBg.png} size={18} /><span className="iel-tool-nm">Rem BG</span>
            </button>
              <button data-tip="Extras — split a group image into separate characters (background actors)" aria-label="Extras" className={`iel-tool ${mode === 'extras' ? 'is-active' : ''}`} onClick={() => pickTool('extras')}>
              <IconlyHoverIcon gif={ICONLY_PICKS.extras.gif} png={ICONLY_PICKS.extras.png} size={18} /><span className="iel-tool-nm">Extras</span>
            </button>
            </span>
              </>
            )}

            {/* Local tab tools — every tool its own button under COMPOSE · PAINT · PICTURE (no Layers button:
                the layer list is always in the panel) */}
            {toolTab === 'local' && (
              <LocalToolColumn picked={isLocalMode(mode) ? shownLocalTool : null} onPick={pickLocalTool} />
            )}
          </div>

          {/* ═══ RIGHT PANEL — ONE panel, no tabs (dogfood 2026-10-08):
                character line (collapsed) · prompt · references · tool options ·
                pinned footer (Also sent + action). Fixed width; only the middle scrolls. ═══ */}
          <div className="iel-rpanel" onClick={(e) => e.stopPropagation()}>
            {recipeShownUrl && !isLocalMode(mode) && (
              <div className="iel-ptabs" role="tablist">
                <button role="tab" aria-selected={panelTab === 'tool'} className={panelTab === 'tool' ? 'is-on' : ''} onClick={() => setPanelTab('tool')}>{toolLabel}</button>
                <button role="tab" aria-selected={panelTab === 'recipe'} className={panelTab === 'recipe' ? 'is-on' : ''} onClick={() => setPanelTab('recipe')}>Recipe</button>
              </div>
            )}
            {panelTab === 'recipe' && recipeShownUrl && !isLocalMode(mode) && (() => {
              const r = versionRecipe[recipeShownUrl];
              const vi = variants.indexOf(recipeShownUrl);
              return (
                <>
                  <div className="iel-pcontent iel-recipe-pane">
                    <div className="iel-recipe-head">
                      <b>How v{vi + 1} was made</b>
                      <span className="iel-dim">{new Date(r.createdAt).toLocaleString()}</span>
                    </div>
                  <div className="iel-recipe-body">
                      <div className="iel-recipe-row"><span>Tool</span><b>{r.tool}</b></div>
                      <div className="iel-recipe-row"><span>Model</span><b>{r.modelName || r.sent?.model || r.providerId || '—'}</b></div>
                      <div className="iel-recipe-row" title={r.size ? undefined : 'The real output size could not be read — this is the target that was asked.'}><span>Size</span><b>{r.size || r.resolution?.toUpperCase() || '—'}</b></div>
                      {r.madeFrom && <div className="iel-recipe-row"><span>Made from</span><b>{r.madeFrom}</b></div>}
                      <div className="iel-recipe-k">Your prompt</div>
                      <div className="iel-recipe-text">{r.prompt || <span className="iel-dim">(none)</span>}</div>
                      {r.negative && (<><div className="iel-recipe-k">Avoid</div><div className="iel-recipe-text">{r.negative}</div></>)}
                      {r.context && r.context.fields.length > 0 && (
                        <>
                          <div className="iel-recipe-k">Character details sent</div>
                          <div className="iel-recipe-text">{r.context.fields.map(f => `${f.label}: ${f.value}${r.context?.edited?.includes(f.label) ? ' (edited)' : ''}`).join(' · ')}</div>
                        </>
                      )}
                      {r.references.length > 0 && (
                        <>
                          <div className="iel-recipe-k">References</div>
                          <div className="iel-recipe-refs">
                            {r.references.map(x => (
                              <span key={x.tag} className="iel-recipe-ref" title={x.label}>
                                {x.thumb ? <img src={x.thumb} alt={x.label} /> : <span className="iel-dim">?</span>}
                                <i>{x.tag}</i>
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                      {r.options && Object.keys(r.options).length > 0 && (
                        <div className="iel-recipe-row"><span>Options</span><b>{Object.entries(r.options).map(([k, val]) => `${k}: ${String(val)}`).join(' · ')}</b></div>
                      )}
                      <div className="iel-recipe-k">Exactly what the model received</div>
                      <div className="iel-recipe-text iel-recipe-sent">
                        {r.sent
                          ? <>{r.sent.prompt ?? <span className="iel-dim">(no text prompt)</span>}<br /><span className="iel-dim">{r.sent.imageCount} image{r.sent.imageCount === 1 ? '' : 's'} attached{r.sent.mask ? ' + mask' : ''}{r.sent.model ? ` · ${r.sent.model}` : ''}</span></>
                          : <span className="iel-dim">Not recorded for this version.</span>}
                      </div>
                    </div>
                  </div>
                  <div className="iel-pfoot">
                    <button className="iel-genbtn" onClick={() => { loadRecipe(r); setPanelTab('tool'); }}>↺ Reuse this recipe</button>
                    <span className="iel-hint">Puts the tool, prompt, references, model and resolution back. Nothing runs until you press the button.</span>
                  </div>
                </>
              );
            })()}
            {!(panelTab === 'recipe' && recipeShownUrl && !isLocalMode(mode)) && (<>
            <div className="iel-pcontent">
              {isLocalMode(mode) ? (
              <div className="iel-lsec-h" title={localToolDef.line}>PROPERTIES<span>{localToolDef.label}</span></div>
              ) : (
              <div className="iel-toolhead">
                <b>{TOOL_NAME[mode]}</b>
                <span className="iel-dim"> · {mode === 'extras' ? 'uses Google Gemini' : activeCapability ? (selectedEngine?.modelName ? `uses ${selectedEngine.modelName}` : needsKeyChip(activeCapability).toLowerCase()) : 'local'}</span>
              </div>
              )}
              {mode === 'layers' && <div className="iel-local iel-layers"><ComposeToolSettings api={layers} tool={shownLocalTool} /></div>}

              {/* 1 · Character line — one slim row, click to open the editable fields */}
              {contextPanel && usesPrompt && (
                <div className={`iel-brief${briefOpen ? ' is-open' : ''}`}>
                  <button type="button" className="iel-brief-bar" onClick={() => setBriefOpen(o => !o)} aria-expanded={briefOpen}>
                    <span className="iel-brief-chev">▸</span>
                    <span className="iel-brief-title">{contextPanel.title.replace(/\s*[—-]\s*sent to model\s*$/i, '')}</span>
                    <span className="iel-brief-meta">{contextPanel.fields.length} {contextPanel.fields.length === 1 ? 'detail' : 'details'}</span>
                    {editedCount > 0 && <span className="iel-brief-edited">{editedCount} edited</span>}
                  </button>
                  {briefOpen && (
                    <div className="iel-brief-fields">
                      {contextPanel.fields.map(f => (
                        <label key={f.label} className="iel-brief-field">
                          <span className="iel-brief-k">{f.label}</span>
                          <input
                            className={`iel-brief-input${(f.label in fieldEdits && fieldEdits[f.label].trim() !== f.value.trim()) ? ' is-edited' : ''}`}
                            value={fieldValue(f.label, f.value)}
                            placeholder={f.value}
                            onChange={(e) => setFieldEdits(prev => ({ ...prev, [f.label]: e.target.value }))}
                            onContextMenu={(e) => e.stopPropagation()}
                            disabled={isEditing}
                            spellCheck
                          />
                        </label>
                      ))}
                      <span className="iel-hint">These details are sent with your prompt. Edit one to change it for this image.</span>
                    </div>
                  )}
                </div>
              )}

              {/* 2 · Prompt — or an honest note when this tool doesn't use one */}
              {usesPrompt ? (
                <div>
                  <div className="iel-field-row">
                    <label className="iel-field-lbl">{mode === 'area' ? 'What goes in the painted area?' : mode === 'expand' ? 'Describe the new area (optional)' : mode === 'recreate' ? 'How to redo this image' : 'Prompt'}</label>
                  </div>
                  <textarea
                    ref={inputRef}
                    className="iel-ta"
                    rows={4}
                    spellCheck
                    placeholder={mode === 'area' ? 'e.g. a leather jacket' : mode === 'relight' ? 'Describe the light — e.g. warm sunset from the left, soft and low' : mode === 'change' ? 'Say what to change — e.g. make it a sunny afternoon, keep her and the sign' : mode === 'recreate' ? 'Describe how to redo this image… (@1, @2 point at references)' : 'Describe the new image… (@1, @2 point at references)'}
                    value={editPrompt}
                    onChange={mentionBox.onChange}
                    onBlur={mentionBox.onBlur}
                    onKeyDown={(e) => { if (mentionBox.onKeyDown(e)) return; if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); runActiveMode(); } }}
                    onContextMenu={(e) => e.stopPropagation()}
                    disabled={isEditing}
                  />
                  {mentionBox.menu}
                  {mentionBox.sends}
                  {mode !== 'expand' && <input type="text" className="iel-neg" spellCheck placeholder="Avoid (optional) — e.g. extra fingers, text, blur" value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} onContextMenu={(e) => e.stopPropagation()} disabled={isEditing} />}
                </div>
              ) : (
                <div className="iel-noprompt">
                  {TOOL_NAME[mode]}{' '}doesn&apos;t use a prompt — it works only from the image, so nothing you type is sent.
                </div>
              )}

              {/* 3 · References — right under the prompt. KEPT on every tool; shown where the tool uses them. */}
              {usesRefs ? (
                <div>
                  <label className="iel-field-lbl">References <span className="iel-dim">— type @1, @2 in the prompt</span></label>
                  <div
                    className={`iel-ref-dropzone ${refDragOver ? 'iel-ref-dropzone--active' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setRefDragOver(true); }}
                    onDragLeave={() => setRefDragOver(false)}
                    onDrop={handleRefDrop}
                  >
                    <div className="iel-refs-grid">
                      {references.map((r, i) => (
                        <div className="iel-ref-tile" key={r.id} title={`@${i + 1} — ${r.label}`}>
                          <img src={r.dataUrl} alt={r.label} />
                          <span className="iel-ref-badge">@{i + 1}</span>
                          <button type="button" className="iel-ref-remove" onClick={() => setReferences(prev => prev.filter(x => x.id !== r.id))} aria-label="Remove reference" title="Remove this reference">×</button>
                          {/* Hover: tell the model HOW to use this reference — drops a plain sentence into the prompt. */}
                          <div className="iel-ref-use" role="group" aria-label={`How to use @${i + 1}`}>
                            {REF_USES.map(u => (
                              <button
                                key={u.key}
                                type="button"
                                title={u.hint}
                                onClick={(e) => { e.stopPropagation(); insertRefUse(`@${i + 1}`, u.text(`@${i + 1}`)); }}
                              >{u.label}</button>
                            ))}
                          </div>
                        </div>
                      ))}
                      <button type="button" className="iel-ref-add" onClick={() => refInputRef.current?.click()} title="Add a reference — or drop one from the Bin">+</button>
                    </div>
                  </div>
                </div>
              ) : references.length > 0 && !isLocalMode(mode) ? (
                <span className="iel-hint">{references.length} reference{references.length > 1 ? 's' : ''} kept — {TOOL_NAME[mode]} doesn&apos;t use them.</span>
              ) : null}
              <input ref={refInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { Array.from(e.target.files || []).forEach(f => { addReference(f); void offerRecipeFrom(f); }); e.target.value = ''; }} />

              {/* 3b · The picked model's picture settings — ONE row per field of its spec, whichever
                  kind (slider / onoff / choice / text; info is never drawn, rows filtered by
                  showWhen(field, modelId) — Job 25). Shows up by itself for ANY model with
                  a spec; the values go through useImageEngine.setPromptSetting. */}
              {picSpec && picSent && !isLocalMode(mode) && (
                <div className="iel-ctl-block iel-promptset">
                  <PictureSettingsRows
                    spec={picSpec}
                    sent={picSent}
                    raw={promptChosen}
                    disabled={isEditing}
                    modelName={selectedEngine?.modelName}
                    modelId={selectedEngine?.modelId}
                    onChange={(key, value) =>
                      useImageEngine.getState().setPromptSetting(selectedProviderId, { [key]: value } as unknown as PictureValues)}
                  />
                </div>
              )}

              {/* 4 · Tool options — only when the tool has any */}
              {mode === 'upscale' && (
                <div className="iel-ctl-block">
                  <label className="iel-field-lbl">Scale</label>
                  <div className="iel-seg">
                    <button className={upscaleScale === 2 ? 'is-active' : ''} onClick={() => setUpscaleScale(2)}>2×</button>
                    <button className={upscaleScale === 4 ? 'is-active' : ''} onClick={() => setUpscaleScale(4)}>4×</button>
                  </div>
                  <button className={`iel-chip ${faceRefine ? 'is-active' : ''}`} onClick={() => setFaceRefine(f => !f)} title="Also refine the face">Refine face</button>
                </div>
              )}
              {mode === 'expand' && (
                <div className="iel-ctl-block">
                  <label className="iel-field-lbl">Add space</label>
                  <div className="iel-seg">
                    <button className={expandSpace === 'shape' ? 'is-active' : ''} onClick={() => setExpandSpace('shape')}>To fit shape</button>
                    <button className={expandSpace === 'round' ? 'is-active' : ''} onClick={() => setExpandSpace('round')}>All round</button>
                  </div>
                  {expandSpace === 'round' ? (<>
                    <label className="iel-field-lbl" htmlFor="iel-expand-pct">Space on every side (%)</label>
                    <Input id="iel-expand-pct" type="number" size="sm" min={1} max={EXPAND_ALL_ROUND_MAX} step={1} inputMode="numeric"
                      style={{ width: 96 }} value={expandPct} disabled={isEditing}
                      onChange={(e) => setExpandPct(e.target.value)} onContextMenu={(e) => e.stopPropagation()} />
                    <span className="iel-hint">Zoom out: {expandPct || '?'}% of the width on the left and right, {expandPct || '?'}% of the height on top and bottom. Same shape, picture centred, 1–{EXPAND_ALL_ROUND_MAX}%.</span>
                  </>) : (<>
                  <label className="iel-field-lbl">Target aspect</label>
                  <div className="iel-seg iel-seg--wrap">
                    {EXPAND_RATIOS.map(r => (
                      <button key={r} className={expandRatio === r ? 'is-active' : ''} onClick={() => setExpandRatio(r)}>{r}</button>
                    ))}
                  </div>
                  <span className="iel-hint">Adds space on two sides to reach the shape. Drag on the stage to place · corner to resize · tinted = new area</span>
                  </>)}
                </div>
              )}
              {mode === 'angle' && (
                <div className="iel-ctl-block">
                  <label className="iel-field-lbl">Camera angle</label>
                  <div className="iel-seg iel-seg--wrap">
                    {ANGLE_PRESETS.map(p => (
                      <button key={p.id} className={anglePreset === p.id ? 'is-active' : ''} onClick={() => setAnglePreset(p.id)}>{p.label}</button>
                    ))}
                  </div>
                  <span className="iel-hint">Turns the subject to a new camera angle, keeping identity, wardrobe &amp; lighting.</span>
                </div>
              )}
              {mode === 'coverage' && (
                <div className="iel-ctl-block">
                  <label className="iel-field-lbl">Coverage set</label>
                  <div className="iel-seg iel-seg--wrap">
                    {(['Auto', 'Front-Back', 'Orbit 360°'] as const).map(p => (
                      <button key={p} className={coveragePreset === p ? 'is-active' : ''} onClick={() => setCoveragePreset(p)}>{p}</button>
                    ))}
                  </div>
                  <label className="iel-field-lbl" style={{ marginTop: 8 }}>How many shots · {Math.max(2, Math.min(9, coverageCount))}</label>
                  <input type="range" min={2} max={9} value={coverageCount} onChange={(e) => setCoverageCount(Number(e.target.value))} className="iel-range" />
                  <span className="iel-hint">Runs the angle model once per shot — each result is saved as its own version below.</span>
                </div>
              )}
              {mode === 'face' && <span className="iel-hint">Natural face &amp; skin retouch — no upscale, keeps a realistic look.</span>}
              {mode === 'removebg' && <span className="iel-hint">Cuts the subject out to a transparent PNG.</span>}
              {mode === 'removebg' && <CutOutChoice disabled={isRemovingBg} busy={isRemovingBg && freeRemBg && cutOutPick.state.phase === 'ready' ? 'Cutting out…' : null} />}
              {mode === 'relight' && <span className="iel-hint">New light on the same shot. Describe where the light comes from, its colour and how hard it is. Saved as a new version.</span>}
              {mode === 'relight' && selectedProviderId === 'fal-iclight' && (
                <span className="iel-hint iel-hint--heads-up">IC-Light also repaints the place around the subject to match the new light (a street can become a park), and takes a few minutes. To keep the same scene, pick Nano Banana.</span>
              )}
              {mode === 'change' && <span className="iel-hint">Changes the picture the way you say, keeping the rest. Name what must stay. Saved as a new version.</span>}
              {mode === 'crop' && (
                <div className="iel-local">
                  <label className="iel-field-lbl">Ratio</label>
                  <div className="iel-seg iel-seg--wrap">
                    {CROP_ASPECTS.map(a => (
                      <button key={a.id} className={cropAspect === a.id ? 'is-active' : ''} onClick={() => pickCropAspect(a.id)}>{a.label}</button>
                    ))}
                  </div>
                  <label className="iel-field-lbl iel-field-lbl--sub">Rotate</label>
                  <div className="iel-seg">
                    <button onClick={() => setCropTurns(n => n + 3)} title="Turn left 90°">↺ 90°</button>
                    <button onClick={() => setCropTurns(n => n + 1)} title="Turn right 90°">↻ 90°</button>
                    <button onClick={() => { setCropRect(FULL_RECT); setCropAspect('free'); setCropTurns(0); }}>Reset</button>
                  </div>
                  <span className="iel-hint">Drag the box to move it, the corners to resize. Saved as a new version.</span>
                </div>
              )}
              {mode === 'adjust' && (
                <div className="iel-local">
                  {ADJUST_SLIDERS.map(s => (
                    <div key={s.key} className="iel-adj-row">
                      <label className="iel-adj-lbl" onDoubleClick={() => setAdjust(a => ({ ...a, [s.key]: 0 }))} title="Double-click to reset">
                        {s.label}<span className={adjust[s.key] ? 'iel-adj-val is-on' : 'iel-adj-val'}>{adjust[s.key] > 0 ? `+${adjust[s.key]}` : adjust[s.key]}</span>
                      </label>
                      <input type="range" min={-100} max={100} step={1} value={adjust[s.key]} className="iel-range" onChange={(e) => setAdjust(a => ({ ...a, [s.key]: Number(e.target.value) }))} />
                    </div>
                  ))}
                  <div className="iel-seg" style={{ marginTop: 6 }}>
                    <button onClick={() => setAdjust(NO_ADJUST)} disabled={isNoAdjust(adjust)}>Reset all</button>
                  </div>
                  <span className="iel-hint">Live preview; Apply makes the full-size version.</span>
                </div>
              )}

              {/* Job 38 — Local side = Photoshop: PROPERTIES (above, ends with the tool's own action) then LAYERS.
                  Nothing else; the pinned footer is AI-only. */}
              {isLocalMode(mode) && (
                <>
                  {(mode === 'crop' || mode === 'adjust') && layers.selectedId !== BASE_LAYER_ID && (
                    <span className="iel-hint iel-hint--warn">{mode === 'crop' ? 'Crop' : 'Adjust'} works on the whole picture for now, not only the picked layer. Save as new version first to keep your layer work.</span>
                  )}
                  {editError && (
                    <div className="iel-inline-error" role="alert">
                      <span>{editError}</span>
                      <button onClick={() => setEditError(null)} aria-label="Dismiss">×</button>
                    </div>
                  )}
                  <button className="iel-genbtn iel-genbtn--local" onClick={runActiveMode} disabled={genDisabled}>{genLabel}</button>
                  <hr className="iel-local-line" />
                  <ComposeLayerList api={layers} />
                </>
              )}
              {mode === 'extras' && <span className="iel-hint">Finds each person in this image (up to 5) and adds each one to the Story Bible as their own character, with a clean portrait. Good for background actors and crowds.</span>}
              {mode === 'area' && <span className="iel-hint">Paint over the area to change on the image. Brush, eraser and size are on the image.</span>}

              {activeCapability && engineOptions.length === 0 && !freeRemBg && (
                <div className="iel-newnote">{missingKeyLine(activeCapability, TOOL_NAME[mode])}</div>
              )}
            </div>

            {/* 5 · Pinned footer — never scrolls away. "Also sent" lists ONLY what goes to the
                 model that the user didn't type or pick in this panel; hidden when there's nothing. */}
            {!isLocalMode(mode) && (
            <div className="iel-pfoot">
              {alsoSent.length > 0 && (
                <div className="iel-alsosent">
                  <span className="iel-alsosent-k">Also sent — you didn&apos;t type this</span>
                  <ul>{alsoSent.map(a => <li key={a.source}>{a.text} <span className="iel-dim">· {a.source}</span></li>)}</ul>
                </div>
              )}
              {editError && (
                <div className="iel-inline-error" role="alert">
                  <span>{editError}</span>
                  <button onClick={() => setEditError(null)} aria-label="Dismiss">×</button>
                </div>
              )}
              <NoPictureHold ids={heldIds} className="iel-inline-error" testId="iel-held" />
              <button className="iel-genbtn" onClick={runActiveMode} disabled={genDisabled}>{genLabel}</button>
            </div>
            )}
            </>)}
          </div>
        </div>{/* /iel-body */}

        {/* ═══ BOTTOM — the one and only versions strip. ALWAYS shown (Inpaint too) so no tool resizes the editor. ═══ */}
        {(
          <div className="iel-bottom" onClick={(e) => e.stopPropagation()}>
            <span className="iel-vcount">{variants.length > 1 ? `${variants.length} versions` : 'Versions'}</span>
            {(recordedTakes ?? 0) > variants.length && (
              <span className="iel-vstrip-missing" role="alert">
                {recordedTakes} takes recorded for this shot — {recordedTakes! - variants.length} didn&apos;t load (picture missing in this browser and the cloud)
              </span>
            )}
            <div className="iel-vstrip">
              {variants.length > 1 || (variants.length === 1 && versionRecipe[variants[0]]) ? variants.map((v, i) => (
                <div key={v} className="iel-vt-wrap">
                  <button
                    className={`iel-vt${v === currentUrl ? ' is-active' : ''}`}
                    onClick={() => {
                      // Layers → "+ Add layer · Take": the click adds this version as a layer (by url) instead of selecting it.
                      if (isLocalMode(mode) && layers.takePick) { layers.pickTake(v); return; }
                      selectVariant(v); setRecipeOpenFor(null);
                    }}
                    title={`${versionTool[v] || 'Version'} — v${i + 1}${versionRecipe[v] ? ` · ${recipeLine(versionRecipe[v])}` : ''}${isLocalMode(mode) && layers.takePick ? ' · click to add as a layer' : v === currentUrl ? ' · selected' : ' · click to select'}`}
                  >
                    <img src={v} alt={`Version ${i + 1}`} />
                    {v === currentUrl
                      ? <span className="iel-vt-tag is-selected">Selected</span>
                      : versionTool[v] ? <span className="iel-vt-tag">{versionTool[v]}</span> : null}
                    {v === currentUrl && <span className="iel-vt-check">✓</span>}
                  </button>
                  {versionRecipe[v] && (
                    <button
                      className={`iel-vt-recipe${panelTab === 'recipe' && recipeOpenFor === v ? ' is-open' : ''}`}
                      onClick={() => { setRecipeOpenFor(v); setPanelTab('recipe'); }}
                      title="Recipe — how this version was made"
                      aria-label="Show recipe"
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>
                    </button>
                  )}
                </div>
              )) : (
                <span className="iel-vstrip-empty">Every image you generate is kept here as a version — tagged by the tool that made it.</span>
              )}
            </div>
          </div>
        )}

      </div>{/* /iel-app */}
    </div>,
    document.body,
  );
}
