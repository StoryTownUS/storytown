'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import LoadingOverlay from '@/components/LoadingOverlay';
import { ImageEditLightbox } from '@/components/ImageEditLightbox';
import '@/components/ImageEditLightbox.css';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useBibleStore } from '@/stores/bible-store';
import { useProjectStore } from '@/stores/project-store';
import { useBibleView } from '@/hooks/use-bible-view';
import * as bibleActions from '@/lib/bible-actions';
import { persistBibleImage } from '@/lib/bible-media';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import type { ImageProviderConfig } from '@/lib/imageTypes';
import type { CharacterBible, LocationBible, LocationAngle, ObjectBible } from '@/lib/agents/types';
import type { GeneratedConcept } from '@/lib/types';
// ContinuityReport type (continuity-resolver removed in v0.2)
type ContinuityReport = { issues: Array<{ id: string; description: string; severity: string; message?: string; suggestion?: string }> };
import type { FilmStock, ColorGrade, GrainTexture, EraStyle, VisualStyle } from '@/lib/imageTypes';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { CAMERA_BODY_OPTIONS, LENS_TYPE_OPTIONS } from '@/lib/camera-vocabulary';
import { clientPipelineStart, clientPipelineDone, clientPipelineError, clientPipelineWire } from '@/lib/pipeline-client';
import { resolveModel } from '@/lib/ai/model-registry';
import { appToast } from '@/hooks/use-app-toast';
import MoodBoard, { MoodBoardReferenceStrip, getSavedReferences, getStyleDescription } from '@/components/lab/MoodBoard';
import { useI18n } from '@/lib/i18n';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import './VisualBiblePanel.css';
import { engineMenu } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';

import { StSelect } from '@/components/ui/select';
interface VisualBiblePanelProps {
    concept: GeneratedConcept;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
}

type Entity = (CharacterBible & { _type: 'character' }) | (LocationBible & { _type: 'location' }) | (ObjectBible & { _type: 'object' });

export default function VisualBiblePanel({ concept, onToast }: VisualBiblePanelProps) {
    const municipalityProfile = usePipelineUIStore(s => s.municipalityProfile);
    // READS: derived from project-store (single source of truth)
    const bibles = useBibleView();
    // bible-store kept only for: visualStyle (UI config), isExtractingBibles (loading flag), setProductionBibles (bulk import)
    const bible = useBibleStore();
    const { t } = useI18n();
    const isExtracting = bible.isExtractingBibles;

    // State
    const [isAutoRolling, setIsAutoRolling] = useState(false);
    const [rollingIds, setRollingIds] = useState<Set<string>>(new Set());
    const hasAutoRolled = useRef(false);
    const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [isScanning, setIsScanning] = useState(false);
    const [continuityReport, setContinuityReport] = useState<ContinuityReport | null>(null);

    // Drag state
    const [dragId, setDragId] = useState<string | null>(null);
    const [dragOverZone, setDragOverZone] = useState<'trash' | 'reroll' | null>(null);

    // Angle generation state
    const [generatingAnglesId, setGeneratingAnglesId] = useState<string | null>(null);
    const [reRollingAngleId, setReRollingAngleId] = useState<string | null>(null);
    const [expandedAngle, setExpandedAngle] = useState<{ imageUrl: string; label: string } | null>(null);
    const [reRollNote, setReRollNote] = useState('');  // Guided re-roll tweak note
    const [heroLightboxUrl, setHeroLightboxUrl] = useState<string | null>(null);  // Hero image lightbox
    const [showMoodBoard, setShowMoodBoard] = useState(false); // Visual DNA mood board

    // Style picker state
    const [showStylePicker, setShowStylePicker] = useState(false);
    const visualStyle = useProjectStore(s => s.project?.visualStyle ?? DEFAULT_VISUAL_STYLE);
    const _setVisualStyle = useProjectStore(s => s.setVisualStyle);

    // Gate: user must confirm style/provider before auto-generation starts
    const [userConfirmedGeneration, setUserConfirmedGeneration] = useState(false);

    // Provider selector state
    const [providers, setProviders] = useState<ImageProviderConfig[]>([]);
    const [providerOverrideId, setProviderOverrideId] = useState<string | null>(null);
    const [modelOverrideId, setModelOverrideId] = useState<string | null>(null);
    const [showProviderDropdown, setShowProviderDropdown] = useState(false);
    const providerDropdownRef = useRef<HTMLDivElement>(null);

    // Fetch all providers on mount (show all, API validates keys at generation time)
    useEffect(() => {
        fetch('/api/providers').then(r => r.json()).then(data => {
            if (data.providers) {
                setProviders(data.providers as ImageProviderConfig[]);
            }
        }).catch(() => {
            appToast.error('Failed to load image providers', 'Check your API keys in Settings');
        });
    }, []);

    // Close dropdown on outside click
    useEffect(() => {
        if (!showProviderDropdown) return;
        const handler = (e: MouseEvent) => {
            if (providerDropdownRef.current && !providerDropdownRef.current.contains(e.target as Node)) {
                setShowProviderDropdown(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showProviderDropdown]);

    // ── MODEL-FIRST, ROUTE-SECOND ARCHITECTURE ──
    // The model is LOCKED: Nano Banana Pro (Gemini).
    // The user's API keys determine the ROUTE, not the model.
    // NO silent fallback to DALL-E or any other model.
    // If no compatible key exists → error, never degraded output.
    const resolveProvider = useCallback(() => {
        // Manual override (advanced users / testing only)
        if (providerOverrideId) {
            const p = providers.find(pr => pr.id === providerOverrideId);
            if (p) {
                const m = modelOverrideId ? p.models.find(mo => mo.id === modelOverrideId) : p.models[0];
                return { providerId: p.id, modelId: m?.id || p.models[0].id, name: m?.name || p.name, cost: m?.costPerImage };
            }
        }
        const providerConfig = getProviderConfig();

        // Route 1: Google AI API key → nano-banana direct
        if (providerConfig.googleKey) {
            return { providerId: 'nano-banana', modelId: resolveModel('image', 'composite'), name: 'Nano Banana Pro', cost: 0.134 };
        }

        // Route 1b: Server has GOOGLE_AI_API_KEY env var
        const nanoBananaServer = providers.find(p => p.id === 'nano-banana' && p.available);
        if (nanoBananaServer) {
            return { providerId: 'nano-banana', modelId: resolveModel('image', 'composite'), name: 'Nano Banana Pro', cost: 0.134 };
        }

        // Route 2: fal.ai key → same Nano Banana Pro model via fal.ai gateway
        if (providerConfig.falKey) {
            return { providerId: 'fal-nano-banana', modelId: 'fal-ai/nano-banana-pro', name: 'Nano Banana Pro (fal.ai)', cost: null };
        }
        const falServer = providers.find(p => p.id === 'fal-nano-banana' && p.available);
        if (falServer) {
            return { providerId: 'fal-nano-banana', modelId: 'fal-ai/nano-banana-pro', name: 'Nano Banana Pro (fal.ai)', cost: null };
        }

        // NO FALLBACK — do not degrade to a different model
        return { providerId: null, modelId: null, name: 'No compatible key', cost: null };
    }, [providerOverrideId, modelOverrideId, providers]);

    const FILM_STOCKS: { value: FilmStock; label: string }[] = [
        { value: 'none', label: 'Default' },
        { value: 'kodak-portra-400', label: 'Kodak Portra' },
        { value: 'kodak-ektar-100', label: 'Kodak Ektar' },
        { value: 'fuji-velvia-50', label: 'Fuji Velvia' },
        { value: 'ilford-hp5', label: 'Ilford B&W' },
        { value: 'cinestill-800t', label: 'CineStill 800T' },
        { value: 'arri-alexa', label: 'ARRI Alexa' },
        { value: 'red-v-raptor', label: 'RED V-Raptor' },
    ];

    const COLOR_GRADES: { value: ColorGrade; label: string }[] = [
        { value: 'none', label: 'None' },
        { value: 'teal-orange', label: 'Teal & Orange' },
        { value: 'warm-golden-hour', label: 'Golden Hour' },
        { value: 'cool-moonlight', label: 'Moonlight' },
        { value: 'bleach-bypass', label: 'Bleach Bypass' },
        { value: 'desaturated-matte', label: 'Matte' },
        { value: 'high-contrast-bw', label: 'High Contrast B&W' },
        { value: 'neon-noir', label: 'Neon Noir' },
    ];

    const GRAINS: { value: GrainTexture; label: string }[] = [
        { value: 'none', label: 'None' },
        { value: 'clean-digital', label: 'Clean Digital' },
        { value: '35mm-subtle', label: '35mm Subtle' },
        { value: '35mm-heavy', label: '35mm Gritty' },
        { value: '16mm-vintage', label: '16mm Vintage' },
        { value: 'super8-lo-fi', label: 'Super 8' },
    ];

    const ERAS: { value: EraStyle; label: string }[] = [
        { value: 'none', label: 'None' },
        { value: 'modern-clean', label: 'Modern' },
        { value: '90s-indie', label: '90s Indie' },
        { value: '80s-neon', label: '80s Neon' },
        { value: '70s-cinema', label: '70s Cinema' },
        { value: '60s-pop', label: '60s Pop' },
        { value: 'noir-classic', label: 'Film Noir' },
        { value: 'documentary', label: 'Documentary' },
    ];

    const updateStyle = (partial: Partial<VisualStyle>) => {
        _setVisualStyle({ ...visualStyle, ...partial });
    };

    // ─── API Functions ───

    const autoRollAll = useCallback(async (chars: CharacterBible[], locs: LocationBible[], objs?: ObjectBible[]) => {
        const charsNeed = chars.filter((c) => !c.imageUrl);
        const locsNeed = locs.filter((l) => !l.imageUrl);
        const objsNeed = (objs || []).filter((o) => !o.imageUrl);
        if (charsNeed.length === 0 && locsNeed.length === 0 && objsNeed.length === 0) return;
        setIsAutoRolling(true);
        setRollingIds(new Set([...charsNeed.map(c => c.id), ...locsNeed.map(l => l.id), ...objsNeed.map(o => o.id)]));
        try {
            const providerConfig = getProviderConfig();
            const resolved = resolveProvider();
            const userApiKey = resolved.providerId === 'nano-banana' || resolved.providerId === 'google' ? providerConfig.googleKey
                : resolved.providerId === 'fal-nano-banana' ? providerConfig.falKey
                : resolved.providerId === 'openai' ? providerConfig.openaiKey
                    : resolved.providerId === 'siliconflow' ? providerConfig.siliconflowKey
                        : providerConfig.googleKey || providerConfig.falKey || providerConfig.openaiKey || undefined;
            const worldContext = bibles?.worldContext;
            const moodBoardRefs = getSavedReferences();
            const visualDnaStyle = getStyleDescription();
            const _authHeaders = await getAuthHeaders();
            const res = await fetch('/api/bible-auto-roll', { method: 'POST', headers: _authHeaders, body: JSON.stringify({ characters: charsNeed, locations: locsNeed, objects: objsNeed, worldContext, visualStyle, userApiKey, providerId: resolved.providerId, modelId: resolved.modelId, moodBoardRefs, visualDnaStyle }) });
            const data = await res.json();
            // ── Usage tracking: record bible auto-roll batch cost ──
            recordUsageFromResponse(data);
            if (!res.ok) throw new Error(data.error || 'Auto-roll failed');
            
            // #70: durable media, not disappearing pointers. Each generated image
            // is written to the media vault (IDB, MediaKey grammar) and the entity
            // gets the KEY (media.imageRef) + a session display URL — never a bare
            // document-lifetime blob: URL. One helper, both callers (see re-roll).
            // #70B: awaited and LOUD — a per-entity error or failed save surfaces
            // as a toast, never as a silent blank card.
            const results = [
                ...((data.characters || []) as { id: string; imageUrl: string | null; error?: string }[]).map(r => ({ ...r, _t: 'character' as const })),
                ...((data.locations || []) as { id: string; imageUrl: string | null; error?: string }[]).map(r => ({ ...r, _t: 'location' as const })),
                ...((data.objects || []) as { id: string; imageUrl: string | null; error?: string }[]).map(r => ({ ...r, _t: 'object' as const })),
            ];
            let ok = 0;
            let failed = 0;
            let firstError: string | null = null;
            for (const r of results) {
                if (r.imageUrl) {
                    const saved = await persistBibleImage(r._t, r.id, r.imageUrl);
                    if (saved) { ok++; } else { failed++; firstError = firstError || `save failed for ${r.id}`; }
                } else {
                    failed++;
                    firstError = firstError || r.error || 'no image returned';
                }
            }
            if (failed > 0) onToast?.(`${ok} of ${results.length} images generated — ${failed} FAILED: ${firstError}`, 'error');
            else onToast?.(`Generated ${ok} images`, 'success');
        } catch (err) { onToast?.(err instanceof Error ? err.message : 'Failed', 'error'); }
        finally { setIsAutoRolling(false); setRollingIds(new Set()); }
    }, [bible, onToast, bibles]);

    const reRollEntity = useCallback(async (entity: CharacterBible | LocationBible | ObjectBible, type: 'character' | 'location' | 'object', userNote?: string) => {
        setRollingIds(prev => new Set(prev).add(entity.id));
        try {
            const providerConfig = getProviderConfig();
            const resolved = resolveProvider();
            const userApiKey = resolved.providerId === 'nano-banana' || resolved.providerId === 'google' ? providerConfig.googleKey
                : resolved.providerId === 'openai' ? providerConfig.openaiKey
                    : resolved.providerId === 'siliconflow' ? providerConfig.siliconflowKey
                        : providerConfig.googleKey || providerConfig.openaiKey || undefined;
            const worldContext = bibles?.worldContext;
            const moodBoardRefs = getSavedReferences();
            const visualDnaStyle = getStyleDescription();
            const _authHeaders = await getAuthHeaders();
            const res = await fetch('/api/bible-auto-roll', { method: 'POST', headers: _authHeaders, body: JSON.stringify({ characters: type === 'character' ? [entity] : [], locations: type === 'location' ? [entity] : [], objects: type === 'object' ? [entity] : [], worldContext, visualStyle, userApiKey, providerId: resolved.providerId, modelId: resolved.modelId, userNote, moodBoardRefs, visualDnaStyle }) });
            const data = await res.json();
            // ── Usage tracking: record bible re-roll cost ──
            recordUsageFromResponse(data);
            if (!res.ok) throw new Error(data.error || 'Re-roll failed');
            const result = (type === 'character' ? data.characters : type === 'location' ? data.locations : data.objects)?.[0];
            if (result?.imageUrl) {
                // #70: same durable path as auto-roll — one helper, both callers.
                // #70B: loud — a failed save is an error, not a silent blank card.
                const saved = await persistBibleImage(type, entity.id, result.imageUrl);
                if (saved) onToast?.(`Re-rolled ${entity.name}`, 'success');
                else onToast?.(`Re-rolled ${entity.name} but the image could NOT be saved — check the console`, 'error');
            } else {
                onToast?.(`Re-roll failed: ${result?.error || 'no image returned'}`, 'error');
            }
        } catch (err) { onToast?.(err instanceof Error ? err.message : 'Failed', 'error'); }
        finally { setRollingIds(prev => { const n = new Set(prev); n.delete(entity.id); return n; }); }
    }, [bible, onToast, bibles]);

    const handleExtract = useCallback(async () => {
        bible.setIsExtractingBibles(true);
        try {
            const municipality = municipalityProfile;
            const proj = useProjectStore.getState().project;
            const anchor = {
                storyVision: proj?.storyVision || '',
                storyWorld: proj?.storyWorld || '',
                projectName: proj?.name || '',
            };
            const _authHeaders = await getAuthHeaders();
            const res = await fetch('/api/extract-bibles', { method: 'POST', headers: _authHeaders, body: JSON.stringify({ concept, municipality, anchor, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Extraction failed');
            // Record usage for the extract-bibles call
            try { const { recordUsageFromResponse } = await import('@/lib/fetchAI'); recordUsageFromResponse(data); } catch { /* best-effort */ }
            bible.setProductionBibles(data);
            onToast?.(`Extracted ${data.characters?.length || 0} characters, ${data.locations?.length || 0} locations, ${data.objects?.length || 0} props`, 'info');
            await autoRollAll(data.characters || [], data.locations || [], data.objects || []);
        } catch (err) { onToast?.(err instanceof Error ? err.message : 'Extraction failed', 'error'); }
        finally { bible.setIsExtractingBibles(false); }
    }, [concept, bible, municipalityProfile, onToast, autoRollAll]);

    const runContinuityScan = useCallback(async () => {
        if (!bibles) return;
        setIsScanning(true);
        try {
            const _authHeaders = await getAuthHeaders();
            const res = await fetch('/api/continuity-scan', { method: 'POST', headers: _authHeaders, body: JSON.stringify({ concept, bibles }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Scan failed');
            setContinuityReport(data);
            onToast?.(data.issues.length === 0 ? 'Continuity is clean!' : `Found ${data.issues.length} issue${data.issues.length > 1 ? 's' : ''}`, data.issues.length === 0 ? 'success' : 'warning');
        } catch (err) { onToast?.(err instanceof Error ? err.message : 'Scan failed', 'error'); }
        finally { setIsScanning(false); }
    }, [concept, bibles, onToast]);

    useEffect(() => {
        if (bibles && !hasAutoRolled.current && !isAutoRolling && userConfirmedGeneration) {
            if ([...bibles.characters, ...bibles.locations, ...(bibles.objects || [])].some(e => !e.imageUrl)) {
                hasAutoRolled.current = true;
                autoRollAll(bibles.characters, bibles.locations, bibles.objects || []);
            }
        }
    }, [bibles, isAutoRolling, autoRollAll, userConfirmedGeneration]);

    // ─── Field Updates ───

    const updateChar = (charId: string, field: string, value: string) => {
        if (field.startsWith('appearance.')) { const sub = field.split('.')[1]; const c = bibles?.characters.find(x => x.id === charId); if (c) bibleActions.updateCharacter(charId, { appearance: { ...c.appearance, [sub]: value } }); }
        else bibleActions.updateCharacter(charId, { [field]: value } as Partial<CharacterBible>);
    };

    const updateLoc = (locId: string, field: string, value: string) => {
        if (field === 'keyFeatures') bibleActions.updateLocation(locId, { keyFeatures: value.split(',').map(s => s.trim()).filter(Boolean) });
        else bibleActions.updateLocation(locId, { [field]: value } as Partial<LocationBible>);
    };

    const handleImageUpload = (file: File, id: string, type: 'character' | 'location' | 'object') => {
        const url = URL.createObjectURL(file);
        const existing = type === 'character' ? bibles?.characters.find(c => c.id === id) : type === 'location' ? bibles?.locations.find(l => l.id === id) : bibles?.objects?.find(o => o.id === id);
        const variants = [...(existing?.imageVariants || []), url];
        if (type === 'character') bibleActions.updateCharacter(id, { imageUrl: url, imageVariants: variants });
        else if (type === 'location') bibleActions.updateLocation(id, { imageUrl: url, imageVariants: variants });
        else bibleActions.updateObject(id, { imageUrl: url, imageVariants: variants });
    };

    const selectVariant = (id: string, type: 'character' | 'location' | 'object', url: string) => {
        if (type === 'character') bibleActions.updateCharacter(id, { imageUrl: url });
        else if (type === 'location') bibleActions.updateLocation(id, { imageUrl: url });
        else bibleActions.updateObject(id, { imageUrl: url });
    };

    const deleteVariant = (id: string, type: 'character' | 'location' | 'object', variantUrl: string) => {
        const entity = type === 'character' ? bibles?.characters.find(c => c.id === id)
            : type === 'location' ? bibles?.locations.find(l => l.id === id)
            : bibles?.objects?.find(o => o.id === id);
        if (!entity) return;

        const newVariants = (entity.imageVariants || []).filter(v => v !== variantUrl);
        const isActive = entity.imageUrl === variantUrl;
        const newImageUrl = isActive ? (newVariants[newVariants.length - 1] || undefined) : entity.imageUrl;

        const update = { imageVariants: newVariants, imageUrl: newImageUrl };
        if (type === 'character') bibleActions.updateCharacter(id, update as any);
        else if (type === 'location') bibleActions.updateLocation(id, update as any);
        else bibleActions.updateObject(id, update as any);

        onToast?.('Variant removed', 'info');
    };

    // ─── Angle Generation ───

    const INTERIOR_ANGLES: { framingType: LocationAngle['framingType']; label: string; promptHint: string }[] = [
        { framingType: 'wide', label: 'Wide Establishing', promptHint: 'ultra-wide establishing shot from the DOORWAY looking IN, 18mm rectilinear lens, camera at chest height, the ENTIRE room visible edge to edge including floor and ceiling, maximum spatial context, symmetrical composition' },
        { framingType: 'medium', label: 'Corner Perspective', promptHint: 'DIAGONAL medium shot from the FAR CORNER of the room, 35mm lens, camera aimed across the longest axis, strong perspective lines converging to vanishing point, foreground objects large and blurred, deep background sharp, two walls visible forming a V' },
        { framingType: 'detail', label: 'Detail Close-up', promptHint: 'EXTREME CLOSE-UP of a single key object or surface, 100mm macro lens, camera only inches away, razor-thin depth of field, rest of the room is completely blurred bokeh, filling the entire frame with texture and material detail, no wider context visible' },
        { framingType: 'exterior', label: 'Bird\'s Eye Overview', promptHint: 'DIRECTLY OVERHEAD bird\'s eye view looking STRAIGHT DOWN from the ceiling, 14mm fisheye, the floor plan layout visible below like an architectural diagram, furniture and objects seen from ABOVE as shapes, no walls visible — only the floor and objects ON it' },
    ];

    const EXTERIOR_ANGLES: { framingType: LocationAngle['framingType']; label: string; promptHint: string }[] = [
        { framingType: 'wide', label: 'Wide Establishing', promptHint: 'ultra-wide establishing shot, 18mm lens, eye-level from across the street, the FULL building or area visible including sky above and ground below, pedestrian perspective, maximum environmental context' },
        { framingType: 'medium', label: 'Elevated 3/4 View', promptHint: 'ELEVATED three-quarter angle from a rooftop or second-story window ACROSS THE STREET, 35mm lens, looking DOWN at roughly 30-40 degrees, showing the roofline, entrance, and surrounding area from above, aerial perspective without being directly overhead' },
        { framingType: 'detail', label: 'Ground-Level Detail', promptHint: 'EXTREME LOW ANGLE from the ground, 24mm lens placed ON THE PAVEMENT looking UP at the building or structure, foreground textures like cobblestones or grass blades dominating the lower frame, the location towering above, dramatic perspective distortion' },
    ];

    const generateLocationAngles = useCallback(async (loc: LocationBible) => {
        const NODE_ID = 'gen-location-angles';
        const NODE_LABEL = 'Location Angle Generator';
        const t0 = performance.now();

        console.log('[ANGLES] Starting angle generation for:', loc.name, 'id:', loc.id, 'env:', loc.environment);
        setGeneratingAnglesId(loc.id);

        // ── Pipeline: node:start ──
        clientPipelineStart(NODE_ID, NODE_LABEL, {
            locationId: loc.id,
            locationName: loc.name,
            environment: loc.environment,
        });

        // Wire: bible-auto-roll → gen-location-angles
        clientPipelineWire('bible-auto-roll', NODE_ID, {
            locationName: loc.name,
            hasHeroImage: !!loc.imageUrl,
        });

        try {
            // Map bible framingTypes to our explicit AngleName map
            type AngleTemplate = { framingType: LocationAngle['framingType']; label: string; angleName: string };

            const INTERIOR_TEMPLATES: AngleTemplate[] = [
                { framingType: 'wide', label: 'Wide Establishing', angleName: 'wide-establishing' },
                { framingType: 'medium', label: 'Reverse View', angleName: 'corner-perspective' },
                { framingType: 'exterior', label: 'Exterior / Surroundings', angleName: 'exterior' },
            ];

            const EXTERIOR_TEMPLATES: AngleTemplate[] = [
                { framingType: 'wide', label: 'Wide Establishing', angleName: 'wide-establishing' },
                { framingType: 'medium', label: 'Overhead View', angleName: 'overhead' },
                { framingType: 'detail', label: 'Low Angle', angleName: 'low-angle' },
            ];

            const templatesToUse = loc.environment === 'exterior'
                ? EXTERIOR_TEMPLATES
                : loc.environment === 'mixed'
                    ? [...INTERIOR_TEMPLATES, { framingType: 'detail' as const, label: 'Overhead View', angleName: 'overhead' as const }]
                    : INTERIOR_TEMPLATES;

            console.log('[ANGLES] Templates to generate:', templatesToUse.map(t => t.label));

            // Build a ProviderResult from the hero image for the provider
            // Ensure we have a valid reference URL

            const angles: LocationAngle[] = [];

            for (let ti = 0; ti < templatesToUse.length; ti++) {
                const tmpl = templatesToUse[ti];
                try {
                    let imgUrl: string | null = null;

                    if (ti === 0 && loc.imageUrl) {
                        // Wide establishing — the hero IS the wide shot
                        imgUrl = loc.imageUrl;
                        console.log('[ANGLES] Wide Establishing — using existing hero image');
                    } else {
                        // Call the unified backend ImageRouter
                        console.log('[ANGLES] Generating via /api/generate-image:', tmpl.label, tmpl.angleName);
                        const _cfg = getProviderConfig();
                        const _authHeaders = await getAuthHeaders();
                        const res = await fetch('/api/generate-image', {
                            method: 'POST',
                            headers: _authHeaders,
                            body: JSON.stringify({
                                shotPrompt: `Create an angle variant of ${loc.name}`,
                                stage: 'bible-angle',
                                existingImage: loc.imageUrl,
                                angleName: tmpl.angleName,
                                config: { provider: 'gemini-angles', model: resolveModel('image', 'composite'), size: '16:9' },
                                userApiKey: _cfg.googleKey,
                                bflKey: _cfg.bflKey,
                                falKey: _cfg.falKey,
                                openaiKey: _cfg.openaiKey,
                                replicateKey: _cfg.replicateKey,
                                stabilityKey: _cfg.stabilityKey,
                                siliconflowKey: _cfg.siliconflowKey,
                                klingKey: _cfg.klingKey,
                            })
                        });
                        
                        const result = await res.json();
                        // ── Usage tracking: record angle generation cost ──
                        recordUsageFromResponse(result);
                        if (!res.ok) throw new Error(result.error || 'Failed to generate angle');
                        
                        imgUrl = result.url || result.imageUrl || (result.base64 ? `data:image/png;base64,${result.base64}` : null);
                        console.log('[ANGLES] Provider success:', tmpl.label, '| provider:', result.provider);

                        // ── Pipeline: per-angle wire ──
                        clientPipelineWire(NODE_ID, 'extract-bibles', {
                            angleIndex: ti,
                            angleName: tmpl.angleName,
                            provider: result.provider,
                        });
                    }

                    if (imgUrl) {
                        angles.push({
                            id: `angle-${tmpl.framingType}-${Date.now()}`,
                            label: tmpl.label,
                            imageUrl: imgUrl,
                            cameraPosition: tmpl.label,
                            framingType: tmpl.framingType,
                            spatialKeywords: [],
                        });
                    }
                } catch (err) {
                    console.error('[ANGLES] Error generating', tmpl.label, ':', err);
                    onToast?.(`Failed to generate ${tmpl.label}: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
                }
            }

            console.log('[ANGLES] Generated', angles.length, 'angles. Storing for loc.id:', loc.id);
            if (angles.length > 0) {
                bibleActions.updateLocation(loc.id, { angles });
                const wideAngle = angles.find(a => a.framingType === 'wide');
                if (wideAngle?.imageUrl && !loc.imageUrl) {
                    bibleActions.updateLocation(loc.id, { imageUrl: wideAngle.imageUrl });
                }
                onToast?.(`Generated ${angles.length} angles for ${loc.name}`, 'success');
            } else {
                onToast?.('Failed to generate angles', 'error');
            }

            // ── Pipeline: node:done ──
            clientPipelineDone(NODE_ID, NODE_LABEL, {
                output: {
                    locationName: loc.name,
                    anglesGenerated: angles.length,
                },
                durationMs: Math.round(performance.now() - t0),
            });

        } catch (error) {
            // ── Pipeline: node:error ──
            clientPipelineError(NODE_ID, NODE_LABEL,
                error instanceof Error ? error.message : 'Angle generation failed'
            );
            onToast?.('Failed to generate angles', 'error');
        } finally {
            setGeneratingAnglesId(null);
        }
    }, [bible, onToast]);

    const reRollAngle = useCallback(async (loc: LocationBible, angleIdx: number) => {
        const angle = loc.angles?.[angleIdx];
        if (!angle) return;
        setReRollingAngleId(angle.id);
        const resolved = resolveProvider();
        if (!resolved.providerId) { onToast?.('Select an image model first (top of Story Bible)', 'error'); setReRollingAngleId(null); return; }
        const providerConfig = getProviderConfig();
        const userApiKey = resolved.providerId === 'nano-banana' || resolved.providerId === 'google' ? providerConfig.googleKey
            : resolved.providerId === 'openai' ? providerConfig.openaiKey
                : resolved.providerId === 'siliconflow' ? providerConfig.siliconflowKey
                    : providerConfig.googleKey || providerConfig.openaiKey || undefined;
        const wc = bibles?.worldContext;
        const worldPrefix = wc ? `${wc.era}, ${wc.region}, ${wc.architecturalStyle}, ${wc.colorPalette}, ${wc.atmosphere}, ${wc.season}` : '';
        const allAngles = loc.environment === 'exterior' ? EXTERIOR_ANGLES : INTERIOR_ANGLES;
        const tmpl = allAngles.find(t => t.framingType === angle.framingType) || allAngles[0];

        try {
            const prompt = [
                worldPrefix,
                `Cinematic ${tmpl.promptHint} of ${loc.name}`,
                loc.environment,
                loc.timeOfDay && loc.timeOfDay !== 'unspecified' ? loc.timeOfDay : '',
                loc.keyFeatures.length > 0 ? loc.keyFeatures.join(', ') : '',
                'cinematic atmosphere, film color grading, volumetric lighting',
                'ABSOLUTELY NO PEOPLE, NO HUMANS, NO FIGURES — empty space only',
            ].filter(Boolean).join(', ');


            const _authHeaders = await getAuthHeaders();
            const res = await fetch('/api/generate-image', {
                method: 'POST',
                headers: _authHeaders,
                body: JSON.stringify({
                    shotPrompt: prompt,
                    visualStyle: visualStyle,
                    config: { provider: resolved.providerId, model: resolved.modelId || '', size: '16:9' },
                    userApiKey,
                    bflKey: providerConfig.bflKey,
                    falKey: providerConfig.falKey,
                    openaiKey: providerConfig.openaiKey,
                    replicateKey: providerConfig.replicateKey,
                    stabilityKey: providerConfig.stabilityKey,
                    siliconflowKey: providerConfig.siliconflowKey,
                    klingKey: providerConfig.klingKey,
                }),
            });
            const data = await res.json();
            // ── Usage tracking: record angle re-roll cost ──
            recordUsageFromResponse(data);
            const imgUrl = data.url || data.imageUrl;

            if (res.ok && imgUrl) {
                const newAngles = [...loc.angles];
                newAngles[angleIdx] = {
                    ...angle,
                    imageUrl: imgUrl,
                    imageVariants: [...(angle.imageVariants || []), imgUrl],
                };
                bibleActions.updateLocation(loc.id, { angles: newAngles });
                onToast?.(`Re-rolled ${angle.label}`, 'success');
            } else {
                onToast?.(`Re-roll failed: ${data.error || 'Unknown error'}`, 'error');
            }
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : 'Re-roll failed', 'error');
        }
        setReRollingAngleId(null);
    }, [bible, onToast, bibles, resolveProvider, visualStyle]);

    const deleteAngle = useCallback((loc: LocationBible, angleIdx: number) => {
        const newAngles = loc.angles.filter((_, i) => i !== angleIdx);
        bibleActions.updateLocation(loc.id, { angles: newAngles });
    }, []);

    // ─── Drag Handlers ───

    const onDragStart = (e: React.DragEvent, entityId: string) => {
        setDragId(entityId);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', entityId);
    };

    const onDragEnd = () => { setDragId(null); setDragOverZone(null); };

    const onDropZone = (zone: 'trash' | 'reroll') => {
        if (!dragId || !bibles) return;
        const charEntity = bibles.characters.find(c => c.id === dragId);
        const locEntity = bibles.locations.find(l => l.id === dragId);
        const objEntity = (bibles.objects || []).find(o => o.id === dragId);

        if (zone === 'trash') {
            if (charEntity) bibleActions.removeCharacter(dragId);
            else if (locEntity) bibleActions.removeLocation(dragId);
            else if (objEntity) bibleActions.removeObject(dragId);
            if (selectedEntity?.id === dragId) setSelectedEntity(null);
            onToast?.(`Removed ${charEntity?.name || locEntity?.name || objEntity?.name || 'entity'}`, 'info');
        } else if (zone === 'reroll') {
            if (charEntity) reRollEntity(charEntity, 'character');
            else if (locEntity) reRollEntity(locEntity, 'location');
            else if (objEntity) reRollEntity(objEntity, 'object');
        }

        setDragId(null);
        setDragOverZone(null);
    };

    // ─── Drag-to-scroll for lanes ───
    const useDragScroll = () => {
        const ref = useRef<HTMLDivElement>(null);
        const isDown = useRef(false);
        const startX = useRef(0);
        const scrollLeft = useRef(0);

        const onMouseDown = (e: React.MouseEvent) => {
            if (e.button !== 0) return;
            isDown.current = true;
            startX.current = e.pageX - (ref.current?.offsetLeft || 0);
            scrollLeft.current = ref.current?.scrollLeft || 0;
            if (ref.current) ref.current.style.cursor = 'grabbing';
        };
        const onMouseLeave = () => { isDown.current = false; if (ref.current) ref.current.style.cursor = 'grab'; };
        const onMouseUp = () => { isDown.current = false; if (ref.current) ref.current.style.cursor = 'grab'; };
        const onMouseMove = (e: React.MouseEvent) => {
            if (!isDown.current) return;
            e.preventDefault();
            const x = e.pageX - (ref.current?.offsetLeft || 0);
            const walk = (x - startX.current) * 1.5;
            if (ref.current) ref.current.scrollLeft = scrollLeft.current - walk;
        };

        return { ref, onMouseDown, onMouseLeave, onMouseUp, onMouseMove };
    };

    const charScroll = useDragScroll();
    const locScroll = useDragScroll();

    // ─── Add Entity ───
    const addCharacter = () => {
        const id = `char-${Date.now()}`;
        bibleActions.addCharacter({ id, name: 'New Character', appearance: { raceOrSpecies: '', gender: '', hair: '', clothing: '', age: '', distinguishing: '' }, personality: '', firstAppearanceShotId: '', shotIds: [] });
        setSelectedEntity({ id, name: 'New Character', appearance: { raceOrSpecies: '', gender: '', hair: '', clothing: '', age: '', distinguishing: '' }, personality: '', firstAppearanceShotId: '', shotIds: [], _type: 'character' });
        setIsEditing(true);
    };

    const addLocation = () => {
        const id = `loc-${Date.now()}`;
        bibleActions.addLocation({ id, name: 'New Location', angles: [], environment: 'mixed', timeOfDay: '', keyFeatures: [], shotIds: [] });
        setSelectedEntity({ id, name: 'New Location', angles: [], environment: 'mixed' as const, timeOfDay: '', keyFeatures: [], shotIds: [], _type: 'location' });
        setIsEditing(true);
    };

    const addObject = () => {
        const id = `obj-${Date.now()}`;
        bibleActions.addObject({ id, name: 'New Prop', description: '', significance: '', visualDetails: '', shotIds: [] });
        setSelectedEntity({ id, name: 'New Prop', description: '', significance: '', visualDetails: '', shotIds: [], _type: 'object' });
        setIsEditing(true);
    };

    // Compute active provider info (used in both empty state and header)
    const resolved = resolveProvider();
    const activeModelName = resolved.name;
    const hasOverride = !!providerOverrideId;

    // ─── Empty State ───
    if (!bibles) {
        return (
            <div className="lb-panel">
                <div className="lb-empty">
                    <h3>{t('bible.title')}</h3>
                    <p>Cast your characters, scout your locations, and lock your visual identity.</p>

                    {/* ─── Model Selector (choose BEFORE building) ─── */}
                    <div className="lb-model-selector-empty" ref={providerDropdownRef}>
                        <button
                            className={`lb-provider-btn ${providerOverrideId ? 'has-override' : ''}`}
                            onClick={() => setShowProviderDropdown(!showProviderDropdown)}
                            title="Click to change image model"
                        >
                            <span className={`lb-provider-dot ${resolved.providerId ? 'lb-dot-active' : 'lb-dot-inactive'}`} />
                            <span className="lb-provider-name">{activeModelName}</span>
                            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" style={{ opacity: 0.4 }}>
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </button>

                        {showProviderDropdown && providers.length > 0 && (
                            <div className="lb-provider-dropdown">
                                <button
                                    className={`lb-provider-option ${!providerOverrideId ? 'active' : ''}`}
                                    onClick={() => { setProviderOverrideId(null); setModelOverrideId(null); setShowProviderDropdown(false); }}
                                >
                                    <span className="lb-provider-option-name">{t('bible.auto')}</span>
                                    <span className="lb-provider-option-desc">{t('bible.autoProvider')}</span>
                                </button>
                                <div className="lb-provider-divider" />
                                {providers.map(p => (
                                    <div key={p.id} className="lb-provider-group">
                                        {p.models.length === 1 ? (
                                            <button
                                                className={`lb-provider-option ${providerOverrideId === p.id ? 'active' : ''}`}
                                                onClick={() => { setProviderOverrideId(p.id); setModelOverrideId(p.models[0].id); setShowProviderDropdown(false); }}
                                            >
                                                <span className="lb-provider-option-name">{p.name}</span>
                                                <span className="lb-provider-option-desc">{p.models[0].name}</span>
                                            </button>
                                        ) : (
                                            <>
                                                <div className="lb-provider-section-header">{p.name}</div>
                                                {p.models.map(m => (
                                                    <button
                                                        key={m.id}
                                                        className={`lb-provider-option lb-provider-model-option ${providerOverrideId === p.id && modelOverrideId === m.id ? 'active' : ''}`}
                                                        onClick={() => { setProviderOverrideId(p.id); setModelOverrideId(m.id); setShowProviderDropdown(false); }}
                                                    >
                                                        <span className="lb-provider-option-name">{m.name}</span>
                                                    </button>
                                                ))}
                                            </>
                                        )}
                                    </div>
                                ))}
                                <LockedPictureEngines shown={providers} />
                            </div>
                        )}
                    </div>

                    {/* ─── Look & Style Picker (choose BEFORE building) ─── */}
                    <div className="lb-style-bar lb-style-bar-empty">
                        <button className="lb-style-toggle" onClick={() => setShowStylePicker(!showStylePicker)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M14.31 8l5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16L3.95 6.06M14.31 16H2.83M16.62 12l-5.74 9.94" /></svg>
                            Look & Style
                            <span className="lb-style-summary">
                                {visualStyle.filmStock !== 'none' ? FILM_STOCKS.find(f => f.value === visualStyle.filmStock)?.label : ''}
                                {visualStyle.colorGrade !== 'none' ? (visualStyle.filmStock !== 'none' ? ' · ' : '') + COLOR_GRADES.find(c => c.value === visualStyle.colorGrade)?.label : ''}
                                {visualStyle.filmStock === 'none' && visualStyle.colorGrade === 'none' ? 'Default' : ''}
                            </span>
                            <svg className={`lb-style-chevron ${showStylePicker ? 'open' : ''}`} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
                        </button>

                        {showStylePicker && (
                            <div className="lb-style-panel">
                                <div className="lb-style-row">
                                    <span className="lb-style-label">{t('bible.camera')}</span>
                                    <div className="lb-style-chips">
                                        {FILM_STOCKS.map(f => (
                                            <button key={f.value} className={`lb-chip ${visualStyle.filmStock === f.value ? 'active' : ''}`} onClick={() => updateStyle({ filmStock: f.value })}>{f.label}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="lb-style-row">
                                    <span className="lb-style-label">{t('bible.colorGrade')}</span>
                                    <div className="lb-style-chips">
                                        {COLOR_GRADES.map(c => (
                                            <button key={c.value} className={`lb-chip ${visualStyle.colorGrade === c.value ? 'active' : ''}`} onClick={() => updateStyle({ colorGrade: c.value })}>{c.label}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="lb-style-row">
                                    <span className="lb-style-label">{t('bible.grain')}</span>
                                    <div className="lb-style-chips">
                                        {GRAINS.map(g => (
                                            <button key={g.value} className={`lb-chip ${visualStyle.grain === g.value ? 'active' : ''}`} onClick={() => updateStyle({ grain: g.value })}>{g.label}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="lb-style-row">
                                    <span className="lb-style-label">{t('bible.era')}</span>
                                    <div className="lb-style-chips">
                                        {ERAS.map(e => (
                                            <button key={e.value} className={`lb-chip ${visualStyle.era === e.value ? 'active' : ''}`} onClick={() => updateStyle({ era: e.value })}>{e.label}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="lb-style-row">
                                    <span className="lb-style-label">Camera Body</span>
                                    <div className="lb-style-chips">
                                        <button className={`lb-chip ${!visualStyle.cameraBody || visualStyle.cameraBody === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: 'none' })}>Default</button>
                                        {CAMERA_BODY_OPTIONS.map(c => (
                                            <button key={c.value} className={`lb-chip ${visualStyle.cameraBody === c.value ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: c.value })}>{c.label}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="lb-style-row">
                                    <span className="lb-style-label">Lens Type</span>
                                    <div className="lb-style-chips">
                                        <button className={`lb-chip ${!visualStyle.lensType || visualStyle.lensType === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ lensType: 'none' })}>Default</button>
                                        {LENS_TYPE_OPTIONS.map(l => (
                                            <button key={l.value} className={`lb-chip ${visualStyle.lensType === l.value ? 'active' : ''}`} onClick={() => updateStyle({ lensType: l.value })}>{l.label}</button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    <button className="lb-primary-btn" onClick={handleExtract} disabled={isExtracting}>
                        {isExtracting ? <><svg className="lb-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg> Analyzing…</> : 'Build World'}
                    </button>
                </div>
            </div>
        );
    }

    // ─── Needs Generation Confirmation? ───
    const needsImages = [...bibles.characters, ...bibles.locations, ...(bibles.objects || [])].some(e => !e.imageUrl);
    const needsConfirmation = needsImages && !userConfirmedGeneration && !isAutoRolling;

    // ─── Build Entity Lists ───
    const characters: Entity[] = bibles.characters.map(c => ({ ...c, _type: 'character' as const }));
    const locations: Entity[] = bibles.locations.map(l => ({ ...l, _type: 'location' as const }));
    const objects: Entity[] = (bibles.objects || []).map(o => ({ ...o, _type: 'object' as const }));
    const allEntities = [...characters, ...locations, ...objects];
    const useStrip = allEntities.length > 8;

    // ─── Refresh selected entity from store ───
    const activeEntity = selectedEntity ? (
        selectedEntity._type === 'character'
            ? bibles.characters.find(c => c.id === selectedEntity.id)
            : selectedEntity._type === 'location'
                ? bibles.locations.find(l => l.id === selectedEntity.id)
                : (bibles.objects || []).find(o => o.id === selectedEntity.id)
    ) : null;
    const activeType = selectedEntity?._type || 'character';

    // ─── Inline SVG icons (no emoji) ───
    const PersonIcon = () => (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
        </svg>
    );
    const MapPinIcon = () => (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" />
        </svg>
    );
    const BoxIcon = () => (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            <polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
    );

    // ─── Render Slide Card ───
    const renderSlide = (entity: Entity, index?: number, total?: number) => {
        const isRolling = rollingIds.has(entity.id);
        const isSelected = selectedEntity?.id === entity.id;
        const orientation = entity._type === 'character' ? 'sheet' : entity._type === 'object' ? 'object' : 'landscape';

        return (
            <div
                key={entity.id}
                className={`lb-slide ${orientation} ${isSelected ? 'selected' : ''}`}
                draggable
                onDragStart={(e) => onDragStart(e, entity.id)}
                onDragEnd={onDragEnd}
                onClick={() => { setSelectedEntity(entity); setIsEditing(false); }}
            >
                {entity.imageUrl ? (
                    <>
                        <img src={entity.imageUrl} alt={entity.name} draggable={false} />
                        {isRolling && (
                            <div className="lb-slide-overlay-spinner">
                                <svg className="lb-spin" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg>
                                <span>Generating…</span>
                            </div>
                        )}
                    </>
                ) : isRolling ? (
                    <div className="lb-slide-rolling"><svg className="lb-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg><span style={{marginTop:6,fontSize:10,opacity:0.7}}>Generating…</span></div>
                ) : (
                    <div className="lb-slide-empty">
                        <span className="lb-slide-empty-label">{entity.name}</span>
                        <button className="lb-slide-retry" onClick={(e) => { e.stopPropagation(); reRollEntity(entity, entity._type); }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg>
                            Generate
                        </button>
                    </div>
                )}
                <div className="lb-slide-info">
                    <span className="lb-slide-name">{entity.name}</span>
                    <span className="lb-slide-type">
                        {entity._type === 'character' ? <PersonIcon /> : entity._type === 'object' ? <BoxIcon /> : <MapPinIcon />}
                        {entity._type === 'character' ? ' Character' : entity._type === 'object' ? ' Prop' : ' Location'}
                    </span>
                    {/* Move arrows */}
                    {index !== undefined && total !== undefined && (
                        <span className="lb-slide-move-btns">
                            <button
                                className="lb-slide-move-btn"
                                disabled={index === 0}
                                onClick={(e) => { e.stopPropagation(); bibleActions.reorderEntity(entity._type, entity.id, 'up'); }}
                                title="Move left"
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="15 18 9 12 15 6" /></svg>
                            </button>
                            <button
                                className="lb-slide-move-btn"
                                disabled={index === total - 1}
                                onClick={(e) => { e.stopPropagation(); bibleActions.reorderEntity(entity._type, entity.id, 'down'); }}
                                title="Move right"
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="9 18 15 12 9 6" /></svg>
                            </button>
                        </span>
                    )}
                </div>
            </div>
        );
    };

    // ─── Bento Grid — auto-flowing, visually balanced ───
    const renderBentoGrid = () => {
        // Interleave types for visual balance: portrait → landscape → object → ...
        // This creates rhythm (tall, wide, medium) instead of chunky blocks
        const chars = [...characters];
        const locs = [...locations];
        const objs = [...objects];
        const interleaved: Entity[] = [];
        const maxLen = Math.max(chars.length, locs.length, objs.length);
        for (let i = 0; i < maxLen; i++) {
            if (i < chars.length) interleaved.push(chars[i]);
            if (i < locs.length) interleaved.push(locs[i]);
            if (i < objs.length) interleaved.push(objs[i]);
        }
        const count = Math.min(interleaved.length, 12);

        return (
            <div className={`lb-bento lb-grid-${Math.min(count, 8)}`}>
                {interleaved.slice(0, 12).map((entity) => renderSlide(entity))}
            </div>
        );
    };

    // ─── Film Strip Lanes for larger projects ───
    const renderLightbox = () => (
        <div className="lb-lightbox">
            {characters.length > 0 && (
                <div className="lb-lane">
                    <div className="lb-lane-header">
                        <span className="lb-lane-label">{t('bible.characters')}</span>
                        <span className="lb-lane-count">{characters.length}</span>
                        <button className="lb-lane-add" onClick={addCharacter}>+</button>
                    </div>
                    <div className="lb-lane-strip" ref={charScroll.ref} onMouseDown={charScroll.onMouseDown} onMouseLeave={charScroll.onMouseLeave} onMouseUp={charScroll.onMouseUp} onMouseMove={charScroll.onMouseMove}>
                        {characters.map((c, i) => renderSlide(c, i, characters.length))}
                    </div>
                </div>
            )}
            {locations.length > 0 && (
                <div className="lb-lane">
                    <div className="lb-lane-header">
                        <span className="lb-lane-label">{t('bible.locations')}</span>
                        <span className="lb-lane-count">{locations.length}</span>
                        <button className="lb-lane-add" onClick={addLocation}>+</button>
                    </div>
                    <div className="lb-lane-strip" ref={locScroll.ref} onMouseDown={locScroll.onMouseDown} onMouseLeave={locScroll.onMouseLeave} onMouseUp={locScroll.onMouseUp} onMouseMove={locScroll.onMouseMove}>
                        {locations.map((l, i) => renderSlide(l, i, locations.length))}
                    </div>
                </div>
            )}
            {objects.length > 0 && (
                <div className="lb-lane">
                    <div className="lb-lane-header">
                        <span className="lb-lane-label">{t('bible.props')}</span>
                        <span className="lb-lane-count">{objects.length}</span>
                        <button className="lb-lane-add" onClick={addObject}>+</button>
                    </div>
                    <div className="lb-lane-strip">
                        {objects.map((o, i) => renderSlide(o, i, objects.length))}
                    </div>
                </div>
            )}
        </div>
    );

    // ─── Detail Panel ───
    const renderDetailPanel = () => {
        if (!activeEntity || !selectedEntity) return null;
        const isChar = activeType === 'character';
        const isLoc = activeType === 'location';
        const isObj = activeType === 'object';
        const char = isChar ? activeEntity as CharacterBible : null;
        const loc = isLoc ? activeEntity as LocationBible : null;
        const obj = isObj ? activeEntity as ObjectBible : null;

        // Navigation: find current index in allEntities
        const currentIdx = allEntities.findIndex(e => e.id === selectedEntity.id);
        const hasPrev = currentIdx > 0;
        const hasNext = currentIdx < allEntities.length - 1;
        const goTo = (idx: number) => { setSelectedEntity(allEntities[idx]); setIsEditing(false); };

        if (typeof document === 'undefined') return null;

        return createPortal(
            <div className="lb-detail-overlay" onClick={() => setSelectedEntity(null)}>
                {/* Prev arrow */}
                {hasPrev && (
                    <button className="lb-nav-arrow lb-nav-prev" onClick={(e) => { e.stopPropagation(); goTo(currentIdx - 1); }}>
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
                    </button>
                )}

                <div className="lb-detail" onClick={(e) => e.stopPropagation()}>
                    {/* Close */}
                    <button className="lb-detail-close" onClick={() => setSelectedEntity(null)}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                    </button>

                    {/* Image */}
                    <div className="lb-detail-image">
                        {activeEntity.imageUrl ? <img src={activeEntity.imageUrl} alt={activeEntity.name} onClick={() => setHeroLightboxUrl(activeEntity.imageUrl!)} style={{ cursor: 'zoom-in' }} /> : <div className="lb-detail-empty" />}
                    </div>

                    {/* Variant strip */}
                    {activeEntity.imageVariants && activeEntity.imageVariants.length > 1 && (
                        <div className="lb-variant-strip">
                            {activeEntity.imageVariants.map((v, i) => (
                                <div key={i} className={`lb-variant-thumb ${v === activeEntity.imageUrl ? 'active' : ''}`}>
                                    <img src={v} alt={`v${i + 1}`} onClick={() => selectVariant(activeEntity.id, activeType, v)} />
                                    <button
                                        className="lb-variant-delete"
                                        onClick={(e) => { e.stopPropagation(); deleteVariant(activeEntity.id, activeType, v); }}
                                        title="Remove this variant"
                                    >
                                        ×
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Actions bar */}
                    <div className="lb-detail-actions">
                        <button className={`lb-action-btn ${rollingIds.has(activeEntity.id) ? 'lb-action-spinning' : ''}`} onClick={() => { reRollEntity(activeEntity, activeType, reRollNote || undefined); setReRollNote(''); }} disabled={rollingIds.has(activeEntity.id)} title="Re-roll">
                            {rollingIds.has(activeEntity.id) ? (
                                <svg className="lb-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg>
                            ) : (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 4v6h6M23 20v-6h-6" /><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" /></svg>
                            )}
                        </button>
                        <label className="lb-action-btn" title="Upload">
                            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, activeEntity.id, activeType); e.target.value = ''; }} />
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                        </label>
                        <div className="lb-action-spacer" />
                        <button className={`lb-edit-toggle ${isEditing ? 'active' : ''}`} onClick={() => setIsEditing(!isEditing)}>{isEditing ? 'Lock' : 'Edit'}</button>
                    </div>

                    {/* Tweak note — simple user instruction for re-roll */}
                    <div className="lb-tweak-row">
                        <input
                            className="lb-tweak-input"
                            type="text"
                            placeholder="What to change? e.g. 'longer handle', 'more rustic'..."
                            value={reRollNote}
                            onChange={(e) => setReRollNote(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && reRollNote.trim()) { reRollEntity(activeEntity, activeType, reRollNote); setReRollNote(''); } }}
                        />
                    </div>

                    {/* ─── ANGLE FILMSTRIP (above fields for quick access) ─── */}
                    {loc && (
                        <div className="lb-angle-section">
                            <div className="lb-angle-header">
                                <label>Location Angles</label>
                                <button
                                    className="lb-angle-generate-btn"
                                    onClick={() => generateLocationAngles(loc)}
                                    disabled={generatingAnglesId === loc.id}
                                >
                                    {generatingAnglesId === loc.id ? (
                                        <><svg className="lb-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg> Generating…</>
                                    ) : loc.angles && loc.angles.length > 0 ? 'Re-generate' : 'Generate Angles'}
                                </button>
                            </div>
                            {loc.angles && loc.angles.length > 0 ? (
                                <div className="lb-angle-filmstrip">
                                    {loc.angles.map((angle, ai) => (
                                        <div key={angle.id} className="lb-angle-card">
                                            <div className="lb-angle-img" onClick={() => angle.imageUrl && setExpandedAngle({ imageUrl: angle.imageUrl, label: angle.label })} style={{ cursor: angle.imageUrl ? 'zoom-in' : 'default' }}>
                                                {angle.imageUrl && <img src={angle.imageUrl} alt={angle.label} style={reRollingAngleId === angle.id ? { opacity: 0.3 } : undefined} />}
                                                {reRollingAngleId === angle.id && (
                                                    <div className="lb-angle-rolling-overlay">
                                                        <svg className="lb-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg>
                                                        <span>Re-rolling…</span>
                                                    </div>
                                                )}
                                                {!angle.imageUrl && reRollingAngleId !== angle.id && (
                                                    <div className="lb-angle-empty" />
                                                )}
                                            </div>
                                            <div className="lb-angle-info">
                                                <span className="lb-angle-label">{angle.label}</span>
                                                <span className="lb-angle-type">{angle.framingType}</span>
                                            </div>
                                            <div className="lb-angle-actions">
                                                <button className="lb-angle-action-btn" onClick={() => reRollAngle(loc, ai)} disabled={!!reRollingAngleId} title="Re-roll this angle">
                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 4v6h6M23 20v-6h-6" /><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" /></svg>
                                                </button>
                                                {isEditing && (
                                                    <button className="lb-angle-action-btn lb-angle-delete-btn" onClick={() => deleteAngle(loc, ai)} title="Delete angle">
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="lb-angle-empty-state">
                                    <span>No angles yet — generate 3-4 camera perspectives for this location.</span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Fields */}
                    <div className="lb-detail-fields">
                        <div className="lb-field"><label>{t('bible.name')}</label>{isEditing ? <input key={`name-${activeEntity.id}`} defaultValue={activeEntity.name} onBlur={e => isChar ? updateChar(activeEntity.id, 'name', e.target.value) : isObj ? bible.updateObjectBible(activeEntity.id, { name: e.target.value }) : updateLoc(activeEntity.id, 'name', e.target.value)} /> : <span>{activeEntity.name}</span>}</div>
                        {char && <>
                            {[
                                { k: 'appearance.raceOrSpecies', l: 'Race/Species', v: char.appearance.raceOrSpecies },
                                { k: 'appearance.gender', l: 'Gender', v: char.appearance.gender },
                                { k: 'appearance.hair', l: 'Hair/Fur', v: char.appearance.hair }, 
                                { k: 'appearance.clothing', l: 'Wardrobe', v: char.appearance.clothing }, 
                                { k: 'appearance.age', l: 'Age', v: char.appearance.age }, 
                                { k: 'appearance.distinguishing', l: 'Features', v: char.appearance.distinguishing }, 
                                { k: 'personality', l: 'Personality', v: char.personality }
                            ].map(f => (
                                <div key={f.k} className="lb-field"><label>{f.l}</label>{isEditing ? <input key={`${f.k}-${activeEntity.id}`} defaultValue={f.v} onBlur={e => updateChar(activeEntity.id, f.k, e.target.value)} /> : <span>{f.v || '—'}</span>}</div>
                            ))}
                        </>}
                        {loc && <>
                            <div className="lb-field"><label>{t('bible.environment')}</label>{isEditing ? <StSelect key={`env-${activeEntity.id}`} defaultValue={loc.environment} onChange={e => updateLoc(activeEntity.id, 'environment', e.target.value)}><option value="interior">{t('bible.interior')}</option><option value="exterior">{t('bible.exterior')}</option><option value="mixed">{t('bible.mixed')}</option></StSelect> : <span>{loc.environment}</span>}</div>
                            <div className="lb-field"><label>{t('bible.timeOfDay')}</label>{isEditing ? <input key={`time-${activeEntity.id}`} defaultValue={loc.timeOfDay} onBlur={e => updateLoc(activeEntity.id, 'timeOfDay', e.target.value)} /> : <span>{loc.timeOfDay || '—'}</span>}</div>
                            <div className="lb-field"><label>{t('bible.keyFeatures')}</label>{isEditing ? <textarea key={`feat-${activeEntity.id}`} defaultValue={loc.keyFeatures.join(', ')} onBlur={e => updateLoc(activeEntity.id, 'keyFeatures', e.target.value)} rows={2} /> : <div className="lb-tags">{loc.keyFeatures.map((f, i) => <span key={i} className="lb-tag">{f}</span>)}</div>}</div>
                        </>}
                        {obj && <>
                            {[{ k: 'description', l: 'Description', v: obj.description }, { k: 'significance', l: 'Significance', v: obj.significance }, { k: 'visualDetails', l: 'Visual Details', v: obj.visualDetails }].map(f => (
                                <div key={f.k} className="lb-field"><label>{f.l}</label>{isEditing ? <textarea key={`${f.k}-${activeEntity.id}`} defaultValue={f.v} onBlur={e => bible.updateObjectBible(activeEntity.id, { [f.k]: e.target.value })} rows={2} /> : <span>{f.v || '—'}</span>}</div>
                            ))}
                        </>}
                    </div>

                    {/* Delete */}
                    {isEditing && (
                        <button className="lb-danger-btn" onClick={async () => { const { askConfirm } = await import('@/components/ui/confirm-host'); if (!(await askConfirm({ message: `Remove ${activeEntity.name || 'this card'} from the Bible? Ctrl+Z brings it back.`, okLabel: 'Remove', danger: true }))) return; if (isChar) bible.removeCharacterBible(activeEntity.id); else if (isLoc) bible.removeLocationBible(activeEntity.id); else bible.removeObjectBible(activeEntity.id); setSelectedEntity(null); }}>{t('common.delete')}</button>
                    )}
                </div>

                {/* Next arrow */}
                {hasNext && (
                    <button className="lb-nav-arrow lb-nav-next" onClick={(e) => { e.stopPropagation(); goTo(currentIdx + 1); }}>
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                    </button>
                )}
            </div>,
            document.body
        );
    };

    // resolved/activeModelName/activeCostPerImage/hasOverride are computed above (before empty-state check)

    return (
        <div className="lb-panel">
            {/* Golden ripple circles during batch generation */}
            <LoadingOverlay visible={isAutoRolling} message="Generating Story Bible…" />
            <div className="lb-header">
                <h2>{t('bible.title')}</h2>
                <div className="lb-header-info">
                    {/* Clickable provider selector */}
                    <div className="lb-provider-selector" ref={providerDropdownRef}>
                        <button
                            className={`lb-provider-btn ${hasOverride ? 'has-override' : ''}`}
                            onClick={() => setShowProviderDropdown(!showProviderDropdown)}
                            title="Click to change image model"
                        >
                            <span className={`lb-provider-dot ${resolved.providerId ? 'lb-dot-active' : 'lb-dot-inactive'}`} />
                            <span className="lb-provider-name">{activeModelName}</span>
                            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" style={{ opacity: 0.4 }}>
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </button>

                        {showProviderDropdown && providers.length > 0 && (
                            <div className="lb-provider-dropdown">
                                {/* Auto option */}
                                <button
                                    className={`lb-provider-option ${!providerOverrideId ? 'active' : ''}`}
                                    onClick={() => { setProviderOverrideId(null); setModelOverrideId(null); setShowProviderDropdown(false); }}
                                >
                                    <span className="lb-provider-option-name">Auto</span>
                                    <span className="lb-provider-option-desc">Best available provider</span>
                                </button>
                                <div className="lb-provider-divider" />

                                {providers.map(p => (
                                    <div key={p.id} className="lb-provider-group">
                                        {p.models.length === 1 ? (
                                            <button
                                                className={`lb-provider-option ${providerOverrideId === p.id ? 'active' : ''}`}
                                                onClick={() => { setProviderOverrideId(p.id); setModelOverrideId(p.models[0].id); setShowProviderDropdown(false); }}
                                            >
                                                <span className="lb-provider-option-name">{p.name}</span>
                                                <span className="lb-provider-option-desc">{p.models[0].name}</span>
                                            </button>
                                        ) : (
                                            <>
                                                <div className="lb-provider-section-header">{p.name}</div>
                                                {p.models.map(m => (
                                                    <button
                                                        key={m.id}
                                                        className={`lb-provider-option lb-provider-model-option ${providerOverrideId === p.id && modelOverrideId === m.id ? 'active' : ''}`}
                                                        onClick={() => { setProviderOverrideId(p.id); setModelOverrideId(m.id); setShowProviderDropdown(false); }}
                                                    >
                                                        <span className="lb-provider-option-name">{m.name}</span>
                                                    </button>
                                                ))}
                                            </>
                                        )}
                                    </div>
                                ))}
                                <LockedPictureEngines shown={providers} />
                            </div>
                        )}
                    </div>
                    {visualStyle.filmStock !== 'none' && <span className="lb-look-badge">{FILM_STOCKS.find(f => f.value === visualStyle.filmStock)?.label}</span>}
                    {visualStyle.colorGrade !== 'none' && <span className="lb-look-badge">{COLOR_GRADES.find(c => c.value === visualStyle.colorGrade)?.label}</span>}
                </div>
                <div className="lb-header-actions">
                    {isAutoRolling && <span className="lb-rolling-badge"><svg className="lb-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg> Generating…</span>}
                    <button
                        className="lb-secondary-btn"
                        onClick={() => setShowMoodBoard(true)}
                        title="Create the visual DNA of your show or movie"
                        style={{
                            background: 'linear-gradient(135deg, rgba(124,58,237,0.15), rgba(59,130,246,0.10))',
                            borderColor: '#7c3aed44',
                            color: '#c4b5fd',
                        }}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 15c6.667-6 13.333 0 20-6" />
                            <path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993" />
                            <path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993" />
                        </svg>
                        Mood Board
                    </button>
                    <button className="lb-primary-btn" onClick={() => { setUserConfirmedGeneration(true); handleExtract(); }} disabled={isExtracting || isAutoRolling}>
                        {isExtracting ? <><svg className="lb-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg> Extracting…</> : 'Re-roll All'}
                    </button>
                    <button className="lb-secondary-btn" onClick={runContinuityScan} disabled={isScanning}>
                        {isScanning ? <><svg className="lb-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.2-8.6" /></svg> Scanning…</> : 'Check Continuity'}
                    </button>
                </div>
            </div>

            {/* ─── Look & Style Picker ─── */}
            <div className="lb-style-bar">
                <button className="lb-style-toggle" onClick={() => setShowStylePicker(!showStylePicker)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M14.31 8l5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16L3.95 6.06M14.31 16H2.83M16.62 12l-5.74 9.94" /></svg>
                    Look & Style
                    <span className="lb-style-summary">
                        {visualStyle.filmStock !== 'none' ? FILM_STOCKS.find(f => f.value === visualStyle.filmStock)?.label : ''}
                        {visualStyle.colorGrade !== 'none' ? (visualStyle.filmStock !== 'none' ? ' · ' : '') + COLOR_GRADES.find(c => c.value === visualStyle.colorGrade)?.label : ''}
                        {visualStyle.filmStock === 'none' && visualStyle.colorGrade === 'none' ? 'Default' : ''}
                    </span>
                    <svg className={`lb-style-chevron ${showStylePicker ? 'open' : ''}`} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
                </button>

                {showStylePicker && (
                    <div className="lb-style-panel">
                        <div className="lb-style-row">
                            <span className="lb-style-label">Camera / Film</span>
                            <div className="lb-style-chips">
                                {FILM_STOCKS.map(f => (
                                    <button key={f.value} className={`lb-chip ${visualStyle.filmStock === f.value ? 'active' : ''}`} onClick={() => updateStyle({ filmStock: f.value })}>{f.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="lb-style-row">
                            <span className="lb-style-label">Color Grade</span>
                            <div className="lb-style-chips">
                                {COLOR_GRADES.map(c => (
                                    <button key={c.value} className={`lb-chip ${visualStyle.colorGrade === c.value ? 'active' : ''}`} onClick={() => updateStyle({ colorGrade: c.value })}>{c.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="lb-style-row">
                            <span className="lb-style-label">Grain</span>
                            <div className="lb-style-chips">
                                {GRAINS.map(g => (
                                    <button key={g.value} className={`lb-chip ${visualStyle.grain === g.value ? 'active' : ''}`} onClick={() => updateStyle({ grain: g.value })}>{g.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="lb-style-row">
                            <span className="lb-style-label">Era</span>
                            <div className="lb-style-chips">
                                {ERAS.map(e => (
                                    <button key={e.value} className={`lb-chip ${visualStyle.era === e.value ? 'active' : ''}`} onClick={() => updateStyle({ era: e.value })}>{e.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="lb-style-row">
                            <span className="lb-style-label">Camera Body</span>
                            <div className="lb-style-chips">
                                <button className={`lb-chip ${!visualStyle.cameraBody || visualStyle.cameraBody === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: 'none' })}>Default</button>
                                {CAMERA_BODY_OPTIONS.map(c => (
                                    <button key={c.value} className={`lb-chip ${visualStyle.cameraBody === c.value ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: c.value })}>{c.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="lb-style-row">
                            <span className="lb-style-label">Lens Type</span>
                            <div className="lb-style-chips">
                                <button className={`lb-chip ${!visualStyle.lensType || visualStyle.lensType === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ lensType: 'none' })}>Default</button>
                                {LENS_TYPE_OPTIONS.map(l => (
                                    <button key={l.value} className={`lb-chip ${visualStyle.lensType === l.value ? 'active' : ''}`} onClick={() => updateStyle({ lensType: l.value })}>{l.label}</button>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Generate Confirmation Banner */}
            {needsConfirmation && (
                <div className="lb-confirm-banner">
                    <div className="lb-confirm-text">
                        <span className="lb-confirm-label">Ready to generate?</span>
                        <span className="lb-confirm-hint">Choose your style and provider above, then generate.</span>
                    </div>
                    <button
                        className="lb-primary-btn"
                        onClick={() => setUserConfirmedGeneration(true)}
                        disabled={!resolved.providerId}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                        Generate All Images
                    </button>
                </div>
            )}

            {/* Continuity Issues */}
            {continuityReport && continuityReport.issues.length > 0 && (
                <div className="lb-issues">
                    <div className="lb-issues-header">
                        <span>{continuityReport.issues.length} issue{continuityReport.issues.length > 1 ? 's' : ''}</span>
                        <button className="lb-dismiss" onClick={() => setContinuityReport(null)}>{t('common.dismiss')}</button>
                    </div>
                    {continuityReport.issues.map((issue, i) => (
                        <div key={i} className="lb-issue"><span>{issue.message}</span><span className="lb-issue-fix">{issue.suggestion}</span></div>
                    ))}
                </div>
            )}

            {/* Add buttons (for bento mode) */}
            {!useStrip && (
                <div className="lb-add-bar">
                    <button className="lb-add-btn" onClick={addCharacter}>+ Character</button>
                    <button className="lb-add-btn" onClick={addLocation}>+ Location</button>
                    <button className="lb-add-btn" onClick={addObject}>+ Prop</button>
                </div>
            )}

            {/* Main Content */}
            {useStrip ? renderLightbox() : renderBentoGrid()}

            {/* Drag Drop Zones — portaled to body to escape carousel transform */}
            {dragId && typeof document !== 'undefined' && createPortal(
                <div className="lb-drop-zones">
                    <div
                        className={`lb-drop-zone lb-drop-trash ${dragOverZone === 'trash' ? 'active' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); setDragOverZone('trash'); }}
                        onDragLeave={() => setDragOverZone(null)}
                        onDrop={(e) => { e.preventDefault(); onDropZone('trash'); }}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                        <span>{t('common.remove')}</span>
                    </div>
                    <div
                        className={`lb-drop-zone lb-drop-reroll ${dragOverZone === 'reroll' ? 'active' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); setDragOverZone('reroll'); }}
                        onDragLeave={() => setDragOverZone(null)}
                        onDrop={(e) => { e.preventDefault(); onDropZone('reroll'); }}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 4v6h6M23 20v-6h-6" /><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" /></svg>
                        <span>{t('bible.reroll')}</span>
                    </div>
                </div>,
                document.body
            )}

            {/* Hero Image Lightbox — click hero image to edit with brush */}
            {heroLightboxUrl && activeEntity && (
                <ImageEditLightbox
                    imageUrl={heroLightboxUrl}
                    label={activeEntity.name}
                    onClose={() => setHeroLightboxUrl(null)}
                    onDelete={() => {
                        // Clear the entity's hero image
                        if (activeType === 'location') {
                            bible.updateLocationBible(activeEntity.id, { imageUrl: '' });
                        } else if (activeType === 'character') {
                            bible.updateCharacterBible(activeEntity.id, { imageUrl: '' });
                        } else {
                            bible.updateObjectBible(activeEntity.id, { imageUrl: '' });
                        }
                        setHeroLightboxUrl(null);
                    }}
                    onImageEdited={(newUrl) => {
                        // Update the entity image in the bible store
                        if (activeType === 'location') {
                            bible.updateLocationBible(activeEntity.id, { imageUrl: newUrl });
                        } else if (activeType === 'character') {
                            bible.updateCharacterBible(activeEntity.id, { imageUrl: newUrl });
                        }
                        setHeroLightboxUrl(newUrl);
                    }}
                />
            )}

            {/* Angle Lightbox — reusable ImageEditLightbox with Gemini edit */}
            {expandedAngle && (() => {
                const allAngles = (bibles?.locations || []).flatMap(l => l.angles || []);
                const currentIdx = allAngles.findIndex(a => a.imageUrl === expandedAngle.imageUrl);
                const hasPrev = currentIdx > 0;
                const hasNext = currentIdx >= 0 && currentIdx < allAngles.length - 1;
                return (
                    <ImageEditLightbox
                        imageUrl={expandedAngle.imageUrl}
                        label={expandedAngle.label}
                        counter={currentIdx >= 0 ? `(${currentIdx + 1}/${allAngles.length})` : undefined}
                        onClose={() => setExpandedAngle(null)}
                        onPrev={hasPrev ? () => {
                            const a = allAngles[currentIdx - 1];
                            if (a?.imageUrl) setExpandedAngle({ imageUrl: a.imageUrl, label: a.label });
                        } : undefined}
                        onNext={hasNext ? () => {
                            const a = allAngles[currentIdx + 1];
                            if (a?.imageUrl) setExpandedAngle({ imageUrl: a.imageUrl, label: a.label });
                        } : undefined}
                        onImageEdited={(newUrl) => {
                            // Find which location + angle index this belongs to and update
                            for (const loc of (bibles?.locations || [])) {
                                const ai = (loc.angles || []).findIndex(a => a.imageUrl === expandedAngle.imageUrl);
                                if (ai >= 0) {
                                    const updatedAngles = [...(loc.angles || [])];
                                    updatedAngles[ai] = { ...updatedAngles[ai], imageUrl: newUrl };
                                    bible.updateLocationBible(loc.id, { angles: updatedAngles });
                                    setExpandedAngle({ imageUrl: newUrl, label: expandedAngle.label });
                                    break;
                                }
                            }
                        }}
                    />
                );
            })()}

            {/* Detail Panel */}
            {renderDetailPanel()}

            {/* Reference strip — persistent mood board thumbnails */}
            <MoodBoardReferenceStrip />

            {/* Mood Board Overlay */}
            <MoodBoard
                isOpen={showMoodBoard}
                onClose={() => setShowMoodBoard(false)}
                onConfirm={(images) => {
                    setShowMoodBoard(false);
                    onToast?.(`${images.length} reference images saved — ready for Visual DNA training`, 'success');
                }}
            />
        </div>
    );
}

/** GRAYED-MENUS lock (owner 2026-11-11): every text-to-image model in the grid that these keys can't reach is
 *  still listed — grayed, not selectable, with what unlocks it ("add a Runway key"). One helper: `engineMenu`. */
function LockedPictureEngines({ shown }: { shown: ReadonlyArray<{ id: string; models: ReadonlyArray<{ id: string }> }> }) {
    const rows = React.useMemo(() => {
        const have = new Set(shown.flatMap((p) => p.models.map((m) => `${p.id}|${m.id}`)));
        return engineMenu('text-to-image', browserTruthContext()).filter((e) => e.disabled && !have.has(e.id));
    }, [shown]);
    if (!rows.length) return null;
    return (
        <>
            <div className="lb-provider-divider" />
            {rows.map((e) => (
                <button key={e.id} className="lb-provider-option" disabled aria-disabled style={{ opacity: 0.45, cursor: 'not-allowed' }} title={e.engine.truth.reason} data-cell={e.id}>
                    <span className="lb-provider-option-name">{e.engine.name} · {e.engine.doorName}</span>
                    <span className="lb-provider-option-desc">{e.unlock}</span>
                </button>
            ))}
        </>
    );
}
