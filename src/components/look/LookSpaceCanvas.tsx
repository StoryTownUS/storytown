'use client';

/* ═══════════════════════════════════════════════════════════════
   LOOK SPACE CANVAS — the open creative space (Directive #72 B,
   evolved from the Visual DNA mood board per owner direction).

   An infinite canvas: drop images, video clips, audio — anything
   that captures the look — as free-floating reference cards.
   The ComfyUI machine (SOURCE → RECIPE → RESULT) lives on the
   same canvas: feed a reference in, test free on the local GPU,
   save the result as a named Look the film inherits.

   ponytail: reference cards are session-media (object URLs /
   data URIs); only image refs persist as thumbnails via the
   existing mood-board confirm flow. Vault-backed refs
   (putMediaToBin) when references need to survive reload.
   ═══════════════════════════════════════════════════════════════ */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ReactFlow,
    ReactFlowProvider,
    Background,
    BackgroundVariant,
    Controls,
    Panel,
    useNodesState,
    useEdgesState,
    useReactFlow,
    type Edge,
    type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { runWorkflow } from '@/lib/ai/comfyui-client';
import { useLookStore, useFilmLookId, getFilmLook, lookKind, type LookPreset } from '@/stores/look-store';
import { defaultsFor } from './look-frame';
import { useBibleStore } from '@/stores/bible-store';
import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { DEFAULT_VISUAL_STYLE, visualStyleToQuery, visualStyleToPexelsColor } from '@/lib/imageTypes';
import { putMedia, getMedia } from '@/lib/media-store';
import { scopedKey } from '@/lib/user-storage';
import ReferenceBrowser from './ReferenceBrowser';
import {
    lookNodeTypes, fileToDownscaledDataUri, s, Ico, RECIPE_NAME, recipeName,
    type Wf, type TestOutput,
} from './look-nodes';
import { StSelect } from '@/components/ui/select';
// (frame helpers are used by the recipe card in look-nodes.tsx)

export interface LookSpaceCanvasProps {
    /** Notify host of current IMAGE reference data-URIs (for Visual-DNA analyze). */
    onImagesChange?: (dataUris: string[]) => void;
    /** Pre-load this image as the recipe source (per-entity door). */
    initialSourceImage?: string;
    /** Controlled reference-browser open state — when the host owns the
     *  "Browse references" trigger (e.g. folded into the Visual Signature panel). */
    browserOpen?: boolean;
    onBrowserOpenChange?: (open: boolean) => void;
    /** Read the references into signature WORDS (the host owns the vision call).
     *  Presented beside "train a look" because both make a look — one as weights,
     *  one as words. Absent → the button is not shown. */
    onExtractStyle?: () => void;
    extracting?: boolean;
    canExtract?: boolean;
}

let refSeq = 0;
let takeSeq = 0;

function LookSpaceCanvasInner({ onImagesChange, initialSourceImage, browserOpen: controlledOpen, onBrowserOpenChange, onExtractStyle, extracting, canExtract }: LookSpaceCanvasProps) {
    const [workflows, setWorkflows] = useState<Wf[]>([]);
    const [connected, setConnected] = useState<boolean | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [values, setValues] = useState<Record<string, string | number>>({});
    // ponytail: runTest used to read `values` by calling setValues with an updater and
    // grabbing the argument. React doesn't run that updater synchronously, so `inputs`
    // came out EMPTY and every recipe failed its own required-input check before a single
    // byte reached ComfyUI. A ref is the honest way to read current state in a callback.
    const valuesRef = useRef(values);
    valuesRef.current = values;
    const [testing, setTesting] = useState(false);
    const [, setOutputs] = useState<TestOutput[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [internalOpen, setInternalOpen] = useState(false);
    // ── Tier 3: train a style LoRA from the collected references ──
    const [showTrain, setShowTrain] = useState(false);   // the "train a look" mode pill
    const [trainOpen, setTrainOpen] = useState(false);
    const [trainName, setTrainName] = useState('');
    const [trainTrigger, setTrainTrigger] = useState('');
    const [trainSteps, setTrainSteps] = useState('1000');
    const [trainJob, setTrainJob] = useState<{ promptId: string; name: string; outputName: string; trigger?: string } | null>(null);
    const [trainStatus, setTrainStatus] = useState<'idle' | 'uploading' | 'training' | 'done' | 'error'>('idle');
    // Controlled by the host when the "Browse references" trigger lives in the
    // Visual Signature panel; otherwise the canvas owns its own button + state.
    const controlled = onBrowserOpenChange !== undefined;
    const browserOpen = controlled ? !!controlledOpen : internalOpen;
    const setBrowserOpen = (v: boolean) => (controlled ? onBrowserOpenChange!(v) : setInternalOpen(v));

    // Seed the reference browser from the film's active grammar — the presets
    // and the reference library become one gesture.
    const visualStyle = useProjectStore(st => st.project?.visualStyle ?? DEFAULT_VISUAL_STYLE);
    const seedQuery = useMemo(() => visualStyleToQuery(visualStyle), [visualStyle]);
    const seedColor = useMemo(() => visualStyleToPexelsColor(visualStyle), [visualStyle]);

    const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
    const [edges, setEdges] = useEdgesState<Edge>([]);
    const { screenToFlowPosition } = useReactFlow();
    const wrapperRef = useRef<HTMLDivElement>(null);

    const presets = useLookStore(s => s.presets);
    const savePreset = useLookStore(s => s.savePreset);
    const deletePreset = useLookStore(s => s.deletePreset);
    const applyToEntity = useLookStore(s => s.applyToEntity);
    // The star in this dock hangs the look on the FILM (Directive #76) — the same
    // decision the Storyboard's look picker makes, so there is only one film look.
    const activeLookId = useFilmLookId();
    const setActiveLook = useLookStore(s => s.setFilmLook);
    const bibles = useBibleStore(s => s.productionBibles);
    const showToast = useToastStore(s => s.showToast);

    const entities = useMemo(() => [
        ...(bibles?.characters || []).map(c => ({ id: c.id, name: `@${c.name}` })),
        ...(bibles?.locations || []).map(l => ({ id: l.id, name: `📍 ${l.name}` })),
        ...(bibles?.objects || []).map(o => ({ id: o.id, name: `◆ ${o.name}` })),
    ], [bibles]);

    const selected = workflows.find(w => w.id === selectedId) || null;
    const firstImageField = selected?.inputs.find(i => i.type === 'image')?.fieldName;

    useEffect(() => {
        // GPU-APP-FIXES: "connected" = the user's own GPU answered /system_stats with its token.
        import('@/lib/ai/comfyui-client')
            .then(({ comfyKeyHeaders }) => fetch('/api/look/workflows', { headers: comfyKeyHeaders() }))
            .then(r => r.json())
            .then(d => {
                // The Look Space authors the LOOK (stills: character, style, image).
                // Video/audio recipes belong to Muybridge/Finish, not here.
                const look = ((d.workflows || []) as Wf[])
                    .filter(w => !/video|speech|audio|music|sound|voice/i.test(w.capability));
                setWorkflows(look);
                setConnected(!!d.connected);
                if (look.length) setSelectedId(prev => prev || look[0].id);
            })
            .catch(e => setError(`Could not list workflows: ${e.message}`));
    }, []);

    const setVal = useCallback((fieldName: string, v: string | number) =>
        setValues(prev => ({ ...prev, [fieldName]: v })), []);

    /* Toggling must read the CURRENT membership, not a value captured when the
       data-push effect last ran. That effect depends on `nodes.length`, so removing
       a card from the training set (length unchanged) left every card holding a
       stale `inLora` — and "+ Train set" then computed !true = false and appeared
       to do nothing. Same stale-closure trap as the `values` read above. */
    const toggleLoraById = useCallback((id: string) => {
        setNodes(nds => nds.map(n => n.id === id
            ? { ...n, data: { ...n.data, inLora: !(n.data as any).inLora } }
            : n));
    }, [setNodes]);

    const removeRef = useCallback((id: string) => {
        setNodes(nds => nds.filter(n => n.id !== id));
    }, [setNodes]);

    /* ── Add reference cards from files (drop / paste / browse) ──
       References auto-arrange into a tidy grid below the machine so picking
       many from the browser never piles them up. A drop at a point (`at`)
       honors that spot; otherwise they slot into the next free grid cell. */
    const addRefs = useCallback(async (files: File[] | FileList, at?: { x: number; y: number }) => {
        const built: Omit<Node, 'position'>[] = [];
        for (const file of Array.from(files)) {
            const kind = file.type.startsWith('image/') ? 'image'
                : file.type.startsWith('video/') ? 'video'
                : file.type.startsWith('audio/') ? 'audio' : null;
            if (!kind) continue;
            const url = kind === 'image'
                ? await fileToDownscaledDataUri(file)
                : URL.createObjectURL(file); // ponytail: session-only for clips/sound
            built.push({
                id: `ref-${++refSeq}-${Math.random().toString(36).slice(2, 6)}`,
                type: 'lookRef',
                data: { kind, url, name: file.name },
                deletable: true,
            });
        }
        if (!built.length) return;
        // Grid region below the machine: 6 columns, growing downward.
        const COLS = 6, CW = 200, CH = 236, OX = 40, OY = 720;
        setNodes(nds => {
            const start = nds.filter(n => n.type === 'lookRef').length;
            const placed = built.map((n, j) => {
                const idx = start + j;
                const position = at && built.length === 1
                    ? at
                    : { x: OX + (idx % COLS) * CW, y: OY + Math.floor(idx / COLS) * CH };
                return { ...n, position } as Node;
            });
            return [...nds, ...placed];
        });
    }, [setNodes]);

    /* ── Drop & paste anywhere on the canvas ── */
    const onDrop = useCallback((e: React.DragEvent) => {
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        addRefs(e.dataTransfer.files, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    }, [addRefs, screenToFlowPosition]);

    useEffect(() => {
        const handler = (e: ClipboardEvent) => {
            const files = Array.from(e.clipboardData?.items || [])
                .filter(it => /^(image|video|audio)\//.test(it.type))
                .map(it => it.getAsFile())
                .filter(Boolean) as File[];
            if (files.length) addRefs(files);
        };
        document.addEventListener('paste', handler);
        return () => document.removeEventListener('paste', handler);
    }, [addRefs]);

    /* ── Report image refs up (Visual-DNA analyze uses them) ── */
    useEffect(() => {
        if (!onImagesChange) return;
        const imgs = nodes
            .filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image')
            .map(n => (n.data as any).url as string);
        onImagesChange(imgs);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodes]);

    const runTest = useCallback(async () => {
        if (!selectedId) return;
        setTesting(true);
        setError(null);
        setOutputs([]);
        try {
            const currentValues = valuesRef.current;
            const inputs: Record<string, string | number> = { ...defaultsFor(selected), ...currentValues };
            // Auto-apply the active look: if it's a trained LoRA and this recipe has a
            // LoRA slot, drop the file in + prepend its trigger word. No-op for recipes
            // without a lora input (PuLID/Redux carry a look through their own adapters).
            const active = getFilmLook();
            const wf0 = workflows.find(w => w.id === selectedId);
            if (active?.kind === 'lora' && active.loraName && wf0) {
                const loraField = wf0.inputs.find(i => i.type === 'lora' || i.fieldName === 'lora_name');
                if (loraField) {
                    inputs[loraField.fieldName] = active.loraName;
                    const textField = wf0.inputs.find(i => i.type === 'text' || i.fieldName === 'prompt' || i.fieldName.includes('text'));
                    if (active.trigger && textField) {
                        const cur = String(inputs[textField.fieldName] ?? '').trim();
                        if (!cur.toLowerCase().includes(active.trigger.toLowerCase()))
                            inputs[textField.fieldName] = cur ? `${active.trigger}, ${cur}` : active.trigger;
                    }
                }
            }
            // Browser → box, direct: no serverless hop, so no 300s cap and it works from
            // the deployed site (Vercel isn't on the tailnet; this machine is).
            const outs = (await runWorkflow(selectedId, inputs)) as TestOutput[];
            setOutputs(outs);
            // Contact sheet: the render lands ON the canvas as a take card
            const wf = workflows.find(w => w.id === selectedId);
            const mediaFields = new Set((wf?.inputs || []).filter(i => i.type === 'image' || i.type === 'video' || i.type === 'audio').map(i => i.fieldName));
            const params = Object.fromEntries(Object.entries(currentValues).filter(([k]) => !mediaFields.has(k)));
            // Directive #76: a borrowed look IS its picture, so the take has to carry the
            // style reference forward — the params above strip every media field.
            const styleField = (wf?.inputs || []).find(i => i.role === 'style_image');
            const styleRef = styleField ? String(currentValues[styleField.fieldName] ?? '') : '';
            const summary = Object.entries(params).filter(([, v]) => v !== '' && v != null)
                .map(([k, v]) => `${k}: ${String(v).slice(0, 24)}`).join(' · ');
            takeSeq += 1;
            const takeNumber = takeSeq;
            setNodes(nds => [...nds.filter(n => n.type !== 'lookGhost'), {
                id: `take-${takeNumber}`,
                type: 'lookTake',
                position: { x: 740 + ((takeNumber - 1) % 3) * 250, y: 40 + Math.floor((takeNumber - 1) / 3) * 320 },
                data: { outputs: outs, takeNumber, params, paramSummary: summary, workflowId: selectedId, capability: wf?.capability, styleRef, name: '' },
                deletable: true,
            }]);
            setEdges(es => es.filter(e => e.target !== 'ghost'));
            showToast(`Take ${takeNumber} on the canvas — made on your GPU`, 'success');
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            setError(msg);
            showToast(`Test render failed: ${msg}`, 'error');
        } finally {
            setTesting(false);
        }
    }, [selectedId, showToast]);

    const setTakeName = useCallback((id: string, name: string) => {
        setNodes(nds => nds.map(n => n.id === id ? { ...n, data: { ...n.data, name } } : n));
    }, [setNodes]);

    const saveTake = useCallback((id: string) => {
        setNodes(nds => {
            const take = nds.find(n => n.id === id);
            const d = take?.data as any;
            if (!d?.name?.trim()) return nds;
            /* Directive #76: what survives the take is a KIND, not a thumbnail.
               "Borrow a look" saves the picture it borrowed from, into the media vault
               (a data URI in localStorage would blow the quota on the second look).
               Trained looks are minted by the training flow, which already knows its
               file and trigger; every other recipe still saves as name + poster. */
            void (async () => {
                const name = d.name.trim();
                const isReference = d.capability === 'style-transfer' && d.styleRef;
                let referenceKey: string | undefined;
                if (isReference) {
                    const key = scopedKey(`st_look_ref_${Date.now().toString(36)}`);
                    try {
                        await putMedia(key, await (await fetch(d.styleRef)).blob());
                        referenceKey = key;
                    } catch {
                        showToast('Could not store the reference picture — the look saved without it.', 'warning');
                    }
                }
                const p = savePreset({
                    name,
                    workflowId: d.workflowId,
                    capability: d.capability || '',
                    params: d.params || {},
                    kind: referenceKey ? 'reference' : 'signature',
                    referenceKey,
                    previewUrl: (d.outputs?.[0] as TestOutput | undefined)?.url,
                });
                showToast(
                    referenceKey
                        ? `Saved look "${p.name}" — hang it on the film in the Storyboard →`
                        : `Saved look "${p.name}" — apply it to a Bible entity →`,
                    'success',
                );
            })();
            return nds;
        });
    }, [setNodes, savePreset, showToast]);

    /* ── Build the fixed machine when the recipe changes (refs untouched) ──
       Redesign: no more References well + Source stations. Reference cards feed
       the Recipe's role-labeled slots directly, so the machine is just
       Recipe → Test frames. New workflows get their slots for free. */
    useEffect(() => {
        setNodes(nds => {
            const refs = nds.filter(n => n.type === 'lookRef' || n.type === 'lookTake');
            const hasTakes = nds.some(n => n.type === 'lookTake');
            if (!selected) return refs;
            return [
                ...refs,
                { id: 'recipe', type: 'lookRecipe', position: { x: 340, y: 40 }, data: { workflow: selected }, deletable: false },
                ...(hasTakes ? [] : [{
                    id: 'ghost', type: 'lookGhost', position: { x: 760, y: 80 },
                    data: {}, deletable: false, selectable: false, draggable: false,
                } as Node]),
            ];
        });
        const dashed = { stroke: 'rgba(255,255,255,0.16)', strokeDasharray: '4 5' };
        setEdges(!selected ? [] : [
            { id: 'e-recipe-ghost', source: 'recipe', target: 'ghost', style: dashed, deletable: false },
        ]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedId, workflows.length]);

    /* ── Per-entity door: pre-load the entity image as the source ── */
    useEffect(() => {
        if (initialSourceImage && firstImageField && !values[firstImageField]) {
            setVal(firstImageField, initialSourceImage);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialSourceImage, firstImageField]);

    /* ── Push live state + callbacks into node data (positions preserved) ── */
    useEffect(() => {
        // Roled image inputs of the active recipe → the reference card feeds the
        // right slot ("Use as identity" for PuLID, "Use as style ref" for Redux).
        const imageTargets = (selected?.inputs || [])
            .filter(i => i.type === 'image')
            .map(i => ({ fieldName: i.fieldName, role: i.role }));
        setNodes(nds => nds.map(n => ({
            ...n,
            data: {
                ...n.data,
                values, setVal, testing, connected,
                runTest, setTakeName, saveTake,
                remove: removeRef,
                toggleLora: () => toggleLoraById(n.id),
                imageTargets,
                useAsTarget: (fieldName: string, url: string) => setVal(fieldName, url),
                ...(n.id === 'recipe' && selected
                    ? { workflow: selected, missingSource: !!firstImageField && !values[firstImageField] }
                    : {}),
            },
        })));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [values, testing, connected, runTest, setTakeName, saveTake, toggleLoraById, selected, firstImageField, nodes.length]);

    /* ── Tier 3: the training set is CURATED — only cards explicitly added ── */
    const loraRefs = nodes.filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image' && (n.data as any).inLora);
    const selectedToAdd = nodes.filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image'
        && n.selected && !(n.data as any).inLora);

    const setInLora = useCallback((ids: string[], on: boolean) => {
        const idset = new Set(ids);
        setNodes(nds => nds.map(n => idset.has(n.id) ? { ...n, data: { ...n.data, inLora: on } } : n));
    }, [setNodes]);
    const addSelectedToLora = useCallback(() => {
        const ids = selectedToAdd.map(n => n.id);
        if (ids.length) setInLora(ids, true);
    }, [selectedToAdd, setInLora]);

    const trainLook = useCallback(async () => {
        const images = nodes.filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image' && (n.data as any).inLora)
            .map(n => (n.data as any).url as string);
        if (images.length < 15) { showToast('A style LoRA needs at least 15 images in the training set — add a few more.', 'error'); return; }
        const { getProviderConfig } = await import('@/lib/providerStore');
        setTrainStatus('uploading');
        try {
            const res = await fetch('/api/look/train', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    datasetName: trainName, triggerWord: trainTrigger, steps: Number(trainSteps) || 1000,
                    images, providerKeys: getProviderConfig(),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Training failed to start');
            const job = { promptId: data.promptId, name: trainName, outputName: data.outputName, trigger: data.trigger || trainTrigger };
            setTrainJob(job); setTrainStatus('training');
            try { localStorage.setItem('st_look_train_job', JSON.stringify(job)); } catch { /* quota */ }
            showToast(`Training "${data.outputName}" — ~15-40 min, GPU is busy until it finishes.`, 'success');
        } catch (e) {
            setTrainStatus('error');
            showToast(`Train failed: ${e instanceof Error ? e.message : 'error'}`, 'error');
        }
    }, [nodes, trainName, trainTrigger, trainSteps, showToast]);

    // Resume a training job across reloads (#71 — long jobs must not re-fire).
    useEffect(() => {
        try {
            const raw = localStorage.getItem('st_look_train_job');
            if (raw) { setTrainJob(JSON.parse(raw)); setTrainStatus('training'); }
        } catch { /* ignore */ }
    }, []);

    // Poll the training job to completion.
    useEffect(() => {
        if (!trainJob) return;
        let alive = true;
        let warned = false;
        const tick = async () => {
            try {
                // GPU-APP-FIXES: the machine's address + token ride in the header (was the server's env, no token).
                const { comfyKeyHeaders } = await import('@/lib/ai/comfyui-client');
                const r = await fetch(`/api/look/train?job=${encodeURIComponent(trainJob.promptId)}&name=${encodeURIComponent(trainJob.name)}`, { headers: comfyKeyHeaders() });
                const d = await r.json();
                if (!alive) return;
                if (!r.ok && d.error) {   // loud once; the job is kept so a fixed token resumes it
                    if (!warned) { warned = true; showToast(`Can't check the training: ${d.error}`, 'error'); }
                    return;
                }
                if (d.status === 'completed') {
                    setTrainStatus('done');
                    // Remember the trained LoRA as a look and make it the active project look —
                    // from here every generation auto-applies it (lora_name + trigger word).
                    const loraName = d.loraName || `${trainJob.name}.safetensors`;
                    const look = savePreset({
                        name: trainJob.name, workflowId: 'lora-training', capability: 'style-lora',
                        kind: 'lora', trigger: trainJob.trigger || trainJob.name, loraName,
                        params: { lora_name: loraName },
                    });
                    setActiveLook(look.id);
                    showToast(`Look "${trainJob.name}" is trained and now active — every generation uses it. Turn it off in Saved looks.`, 'success');
                    localStorage.removeItem('st_look_train_job'); setTrainJob(null);
                } else if (d.status === 'failed') {
                    setTrainStatus('error');
                    showToast(`Training failed: ${d.error || 'see the render box'}`, 'error');
                    localStorage.removeItem('st_look_train_job'); setTrainJob(null);
                }
            } catch { /* transient — keep polling */ }
        };
        const id = setInterval(tick, 15000);
        void tick();
        return () => { alive = false; clearInterval(id); };
    }, [trainJob, showToast, savePreset, setActiveLook]);

    /* ── Durability: references survive close/reopen (IndexedDB, not localStorage —
       a training set of full-size images would blow the localStorage quota). ── */
    const REFS_KEY = scopedKey('st_look_refs');
    const restored = useRef(false);
    useEffect(() => {
        if (restored.current) return;
        restored.current = true;
        (async () => {
            try {
                const blob = await getMedia(REFS_KEY);
                if (!blob) return;
                const saved = JSON.parse(await blob.text()) as { id: string; url: string; name: string; inLora?: boolean; position?: { x: number; y: number } }[];
                if (!saved.length) return;
                setNodes(nds => {
                    const have = new Set(nds.map(n => n.id));
                    const add: Node[] = saved.filter(sn => !have.has(sn.id)).map((sn, i) => ({
                        id: sn.id, type: 'lookRef',
                        position: sn.position || { x: 40 + (i % 6) * 200, y: 720 + Math.floor(i / 6) * 236 },
                        data: { kind: 'image', url: sn.url, name: sn.name, inLora: sn.inLora },
                        deletable: true,
                    }));
                    return add.length ? [...nds, ...add] : nds;
                });
            } catch { /* corrupt cache — ignore */ }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Save whenever the reference set changes (add/remove/toggle) — debounced.
    const refSig = nodes.filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image')
        .map(n => `${n.id}:${(n.data as any).inLora ? 1 : 0}`).join('|');
    useEffect(() => {
        if (!restored.current) return;
        const t = setTimeout(() => {
            const data = nodes.filter(n => n.type === 'lookRef' && (n.data as any).kind === 'image')
                .map(n => ({ id: n.id, url: (n.data as any).url, name: (n.data as any).name, inLora: !!(n.data as any).inLora, position: n.position }));
            putMedia(REFS_KEY, new Blob([JSON.stringify(data)], { type: 'application/json' })).catch(() => { /* quota/idb */ });
        }, 800);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refSig]);

    return (
        <div ref={wrapperRef} className={s.space}
            onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
            onDrop={onDrop}
        >
            <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                nodeTypes={lookNodeTypes}
                nodesConnectable={false}
                proOptions={{ hideAttribution: true }}
                fitView
                minZoom={0.3}
                maxZoom={1.6}
            >
                <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="rgba(255,255,255,0.055)" />
                <Controls showInteractive={false} position="bottom-right" />

                {/* ── Recipe picker + status ── */}
                <Panel position="top-left" style={{ margin: 14 }}>
                    {/* Two verbs, said out loud. MAKE produces a look you keep; SHOOT
                       renders a test frame with one. They used to share an undifferentiated
                       pill row while the biggest button on screen ("Confirm & Extract
                       Style") sat in the opposite corner belonging to neither — so people
                       reasonably clicked it expecting it to train. */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', maxWidth: '52vw' }}>
                        <span className={s.overline} style={{ marginRight: 2 }}>Make a look</span>
                        <button className={showTrain ? s.chipActive : s.chip}
                            onClick={() => setShowTrain(v => !v)} title="Train a reusable LoRA from this set of references — weights, local box only">
                            ✦ train it
                        </button>
                        {onExtractStyle && (
                            <button className={s.chip} onClick={onExtractStyle}
                                disabled={extracting || !canExtract}
                                title={canExtract
                                    ? 'Read the references into words (stock, grade, grain) — travels to any engine, cloud included'
                                    : 'Add at least 5 image references first'}>
                                {extracting ? 'reading…' : '✎ describe it'}
                            </button>
                        )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', maxWidth: '52vw', marginTop: 7 }}>
                        <span className={s.overline} style={{ marginRight: 2 }}>Shoot a test</span>
                        {workflows.map(w => (
                            <button key={w.id}
                                className={w.id === selectedId && !showTrain ? s.chipActive : s.chip}
                                onClick={() => { setShowTrain(false); setSelectedId(w.id); setValues({}); setOutputs([]); }}
                                title={`${RECIPE_NAME[w.capability ?? '']?.blurb ?? ''}  ·  ${w.id}`}>
                                {recipeName(w)}
                            </button>
                        ))}
                        {workflows.length === 0 && connected !== null && (
                            <span className={s.hint}>
                                No recipes yet — the render machine delivers them into /workflows/
                            </span>
                        )}
                        <span className={s.status}>
                            <i className={`${s.dot} ${connected ? s.dotLive : connected === null ? '' : s.dotDead}`} />
                            {connected === null ? 'Checking GPU…' : connected ? 'Local GPU ready' : 'GPU unreachable'}
                        </span>
                        {activeLookId && (() => {
                            const al = presets.find(p => p.id === activeLookId);
                            return al ? (
                                <span className={s.chipActive} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                                    title={al.kind === 'lora' ? `Trained LoRA "${al.loraName}" — auto-applied to any recipe with a LoRA slot` : 'Active look'}>
                                    ★ Look: {al.name}
                                    <button className="nodrag" onClick={() => setActiveLook(null)} title="Turn off the active look"
                                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}>
                                        <Ico n="close" size={11} />
                                    </button>
                                </span>
                            ) : null;
                        })()}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                        {/* When the host folds "Browse references" into the Visual Signature
                            panel, it owns the trigger — hide the canvas copy to avoid two. */}
                        {!controlled && (
                            <button className={`nodrag ${s.btn}`} onClick={() => setBrowserOpen(true)}
                                title="Search real film stills & photos, drop them onto the canvas"
                                style={{ fontSize: 11, padding: '7px 11px' }}>
                                <Ico n="ref" size={12} /> Browse references
                            </button>
                        )}
                        <span className={s.hint} style={{ color: 'var(--lk-ink-4)' }}>
                            {controlled ? 'Drop images, clips or sound anywhere · ⌘V' : '…or drop / ⌘V anything anywhere'}
                        </span>
                    </div>
                    {error && (
                        <div className={s.alert} style={{ marginTop: 10 }}>
                            <Ico n="warn" size={14} /><span>{error}</span>
                        </div>
                    )}

                    {/* ── Train a look — revealed by the "train a look" mode pill (Tier 3) ── */}
                    {showTrain && (
                    <div className={`nodrag ${s.panel}`} style={{ marginTop: 12, width: 300 }}>
                        <div className={s.panelHead}>Train a look (LoRA)</div>
                        {trainStatus === 'training' || trainJob ? (
                            <div className={s.body} style={{ padding: 11 }}>
                                <div className={s.status}><span className={s.spin}><Ico n="spinner" size={13} /></span>
                                    Training “{trainJob?.outputName}” — GPU busy (~15–40 min).</div>
                                <div className={s.hint} style={{ marginTop: 6 }}>
                                    Keep working; it resumes if you reload. You’ll be notified when the LoRA is ready.
                                </div>
                            </div>
                        ) : (
                            <div className={s.body} style={{ padding: 11 }}>
                                {/* The training set is CURATED — only cards you add. The ×
                                    here removes from the SET; it never deletes the canvas card. */}
                                <div className={s.overline} style={{ marginBottom: 6 }}>
                                    Training set · {loraRefs.length < 15 ? `${loraRefs.length} of 15 needed` : `${loraRefs.length} images`}
                                </div>
                                {loraRefs.length > 0 ? (
                                    <div className={s.scroll} style={{
                                        display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4,
                                        maxHeight: 128, overflowY: 'auto', marginBottom: 9,
                                    }}>
                                        {loraRefs.map(n => (
                                            <div key={n.id} style={{ position: 'relative', aspectRatio: '1' }}>
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={(n.data as any).url} alt="" style={{
                                                    width: '100%', height: '100%', objectFit: 'cover',
                                                    borderRadius: 5, border: '1px solid var(--lk-line)', display: 'block',
                                                }} />
                                                <button className="nodrag" title="Remove from training set (keeps the card)"
                                                    onClick={() => setInLora([n.id], false)} style={{
                                                        position: 'absolute', top: 1, right: 1, width: 14, height: 14,
                                                        borderRadius: 4, border: 'none', background: 'rgba(0,0,0,0.6)',
                                                        color: '#fff', display: 'flex', alignItems: 'center',
                                                        justifyContent: 'center', cursor: 'pointer', padding: 0,
                                                    }}><Ico n="close" size={8} /></button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className={s.hint} style={{ marginBottom: 9 }}>
                                        Select reference cards (shift-click, or shift-drag a box) and add them below — or use <b style={{ color: 'var(--lk-ink-2)' }}>＋ Train set</b> on a card.
                                    </div>
                                )}
                                {selectedToAdd.length > 0 && (
                                    <button className={`nodrag ${s.btn}`} onClick={addSelectedToLora}
                                        style={{ width: '100%', marginBottom: 9 }}>
                                        <Ico n="feed" size={12} /> Add {selectedToAdd.length} selected to set
                                    </button>
                                )}
                                <div className={s.hint} style={{ marginBottom: 9 }}>
                                    Vary the compositions — the LoRA learns what’s <i>common</i> (the look), so mixed framings keep it from baking in a layout.
                                </div>
                                {!trainOpen ? (
                                    <button className={loraRefs.length >= 15 ? s.btnPrimary : s.btn}
                                        disabled={loraRefs.length < 15}
                                        onClick={() => setTrainOpen(true)} style={{ width: '100%' }}>
                                        <Ico n="recipe" size={12} /> Train this look
                                    </button>
                                ) : (
                            <>
                                <span className={s.label}>Look name</span>
                                <input className={s.field} value={trainName} placeholder="annunciation-noir"
                                    onChange={e => setTrainName(e.target.value)} style={{ marginBottom: 8 }} />
                                <span className={s.label}>Trigger word <span className={s.mono} style={{ marginLeft: 4 }}>prompt token</span></span>
                                <div className={s.hint} style={{ marginBottom: 4 }}>Say this word in prompts later to summon the look.</div>
                                <input className={s.field} value={trainTrigger} placeholder="annstyle"
                                    onChange={e => setTrainTrigger(e.target.value)} style={{ marginBottom: 8 }} />
                                {/* Steps = how many times the trainer looks at an image and nudges
                                    the weights. A raw number box asks the filmmaker to know a number
                                    they have no way to know; the slider names what each end MEANS and
                                    makes the useful range the only reachable one. */}
                                <span className={s.label}>How hard to train</span>
                                <div className={s.hint} style={{ marginBottom: 6 }}>
                                    {(() => {
                                        const n = Number(trainSteps) || 1000;
                                        return n <= 600
                                            ? 'Light — quick to check the look takes at all. May be too faint to see.'
                                            : n <= 1200
                                                ? 'Standard — enough for a style. Start here.'
                                                : 'Strong — takes longer, and can start copying your reference compositions, not just their look.';
                                    })()}
                                </div>
                                <input type="range" min={400} max={2000} step={100}
                                    value={Number(trainSteps) || 1000}
                                    onChange={e => setTrainSteps(e.target.value)}
                                    style={{ width: '100%', accentColor: 'var(--lk-accent)', marginBottom: 2 }} />
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                                    <span className={s.mono}>400</span>
                                    <span className={s.mono} style={{ color: 'var(--lk-accent)' }}>
                                        {Number(trainSteps) || 1000} steps · roughly {Math.round((Number(trainSteps) || 1000) * 2.2 / 60)} min
                                    </span>
                                    <span className={s.mono}>2000</span>
                                </div>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button className={s.btnPrimary} style={{ flex: 1 }}
                                        disabled={!trainName.trim() || trainStatus === 'uploading'}
                                        onClick={trainLook}>
                                        {trainStatus === 'uploading'
                                            ? <><span className={s.spin}><Ico n="spinner" size={12} /></span> Uploading {loraRefs.length}…</>
                                            : <><Ico n="recipe" size={12} /> Start training</>}
                                    </button>
                                    <button className={s.btnQuiet} onClick={() => setTrainOpen(false)}>Cancel</button>
                                </div>
                            </>
                                )}
                            </div>
                        )}
                    </div>
                    )}
                </Panel>

                {/* ── Saved looks dock ── */}
                <Panel position="top-right" style={{ margin: 14 }}>
                    <div className={`${s.panel} ${s.scroll}`} style={{ width: 228, maxHeight: '58vh', overflowY: 'auto' }}>
                        <div className={s.panelHead}>Saved looks</div>
                        {presets.length === 0 && (
                            <div className={s.hint}>
                                Nothing saved yet. A look never summoned is an outtake; one applied becomes the film.
                            </div>
                        )}
                        {presets.map((p: LookPreset) => (
                            <div key={p.id} className={s.node} style={{
                                marginBottom: 10,
                                border: activeLookId === p.id ? '1px solid var(--lk-accent)' : undefined,
                            }}>
                                {p.previewUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={p.previewUrl} alt={p.name}
                                        style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', display: 'block' }} />
                                )}
                                <div style={{ padding: 9 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                        <div className={s.truncate} style={{ fontSize: 12, fontWeight: 700 }}>{p.name}</div>
                                        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                                            <button className={s.ghostBtn}
                                                title={activeLookId === p.id ? 'This is the film’s look — click to take it off' : 'Hang this look on the film'}
                                                onClick={() => setActiveLook(activeLookId === p.id ? null : p.id)}
                                                style={{ color: activeLookId === p.id ? 'var(--lk-accent)' : undefined, fontSize: 13, lineHeight: 1 }}>
                                                {activeLookId === p.id ? '★' : '☆'}
                                            </button>
                                            <button className={s.ghostBtn} onClick={() => deletePreset(p.id)} title="Delete look">
                                                <Ico n="close" size={11} />
                                            </button>
                                        </div>
                                    </div>
                                    <div className={`${s.mono} ${s.truncate}`} style={{ margin: '3px 0 7px' }}>
                                        {lookKind(p) === 'lora' ? `trained · trigger “${p.trigger}” · local`
                                            : lookKind(p) === 'reference' ? `borrowed · ${p.workflowId} · local`
                                                : `${p.workflowId} · ${p.capability}`}
                                        {activeLookId === p.id ? ' · the film’s look' : ''}
                                    </div>
                                    <StSelect value=""
                                        onChange={e => {
                                            if (!e.target.value) return;
                                            applyToEntity(e.target.value, p.id);
                                            showToast(`"${p.name}" applied — that entity now renders through this look`, 'success');
                                        }}>
                                        <option value="" disabled>Apply to Bible entity…</option>
                                        {entities.map(en => <option key={en.id} value={en.id}>{en.name}</option>)}
                                    </StSelect>
                                </div>
                            </div>
                        ))}
                    </div>
                </Panel>
            </ReactFlow>

            <ReferenceBrowser
                open={browserOpen}
                onClose={() => setBrowserOpen(false)}
                seedQuery={seedQuery}
                seedColor={seedColor}
                onPick={(file, title) => {
                    void addRefs([file]);
                    showToast(`Added "${title.slice(0, 32)}" as a reference`, 'success');
                }}
            />
        </div>
    );
}

export default function LookSpaceCanvas(props: LookSpaceCanvasProps) {
    return (
        <ReactFlowProvider>
            <LookSpaceCanvasInner {...props} />
        </ReactFlowProvider>
    );
}
