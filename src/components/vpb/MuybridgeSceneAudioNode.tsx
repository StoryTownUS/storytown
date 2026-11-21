'use client';
import { withLightBox } from './card/light-box';

import { memo, useCallback } from 'react';
import { Handle, Position } from '@xyflow/react';
import SceneAudioLane from './SceneAudioLane';
import type { StoryScene } from '@/lib/types';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { useProjectStore } from '@/stores/project-store';

/**
 * #64 Scene Audio Node — one per scene, green ports, naming law.
 *
 * Self-sufficient: reads the live scene from useProjectStore (not frozen
 * node data) and writes directly through store.updateScene. This prevents
 * the "frozen input" bug where MuybridgeNodeGraph bakes a stale scene
 * snapshot into data.scene at mount time, and keystrokes never land
 * because the controlled input reads from that frozen snapshot.
 *
 * Guard: if the scene doesn't exist in the store yet (loading / stale
 * localStorage), falls back to data.scene for display, and renders a
 * placeholder if neither exists.
 *
 * Naming law: "Scene Audio · {scene.location}"
 */

export interface MuybridgeSceneAudioNodeData {
    scene: StoryScene;
    sceneShots: ShotDisplayInput[];
    onUpdateScene: (sceneId: string, updates: Partial<StoryScene>) => void;
    onToast?: (msg: string, type: 'success' | 'info' | 'warning' | 'error') => void;
}

function MuybridgeSceneAudioNode({ id, data }: { id: string; data: Record<string, unknown> }) {
    // Derive scene ID: prefer data.scene.id, fall back to React Flow node id
    const dataScene = data.scene as StoryScene | undefined;
    const sceneId = dataScene?.id ?? id.replace('sceneAudio-', '');

    // ── Live scene from the store (always current) ──
    // Zustand gotcha: _mutate does [...project.scenes] (new array) but the
    // scene OBJECTS inside are mutated in place via Object.assign. So a
    // selector like `s.project?.scenes.find(...)` returns the same reference
    // and Object.is skips the re-render. Fix: select the mutation timestamp
    // (updatedAt changes on every updateScene call) to force re-renders,
    // then read the full scene imperatively.
    const sceneUpdatedAt = useProjectStore(
        s => s.project?.scenes.find(x => x.id === sceneId)?.updatedAt ?? 0
    );

    // Re-read the live scene on every updatedAt change
    const storeScene = sceneUpdatedAt
        ? useProjectStore.getState().project?.scenes.find(x => x.id === sceneId)
        : undefined;

    // Build a live StoryScene view: store fields override frozen snapshot
    const scene: StoryScene | undefined = storeScene
        ? { ...(dataScene || {} as StoryScene), ...(storeScene as unknown as Partial<StoryScene>) }
        : dataScene;

    const sceneShots = (data.sceneShots || []) as ShotDisplayInput[];
    const onToast = data.onToast as ((msg: string, type: 'success' | 'info' | 'warning' | 'error') => void) | undefined;

    // ── Write directly through the store ──
    const handleUpdate = useCallback(
        (updates: Partial<StoryScene>) => {
            if (sceneId) {
                useProjectStore.getState().updateScene(sceneId, updates as any);
            }
        },
        [sceneId],
    );

    // Guard: stale data from localStorage — render placeholder until rehydration
    if (!scene || !scene.id) {
        return (
            <div className="muybridge-scene-audio-node" style={{ opacity: 0.4 }}>
                <div className="muybridge-scene-audio-node__header">
                    <span className="muybridge-scene-audio-node__icon">♫</span>
                    <span className="muybridge-scene-audio-node__title">Scene Audio · loading…</span>
                </div>
            </div>
        );
    }

    return (
        <div className="muybridge-scene-audio-node">
            {/* Input handle — green (audio kind) — top */}
            <Handle
                type="target"
                position={Position.Top}
                id="audio-in"
                className="muybridge-rf-handle muybridge-rf-handle--input muybridge-rf-handle--top muybridge-rf-handle--audio"
            />

            {/* Header — naming law */}
            <div className="muybridge-scene-audio-node__header">
                <span className="muybridge-scene-audio-node__icon">♫</span>
                <span className="muybridge-scene-audio-node__title">
                    Scene Audio · {scene.location || scene.id}
                </span>
            </div>

            {/* Body — reuses existing SceneAudioLane (view, not copy) */}
            <div className="muybridge-scene-audio-node__body">
                <SceneAudioLane
                    scene={scene}
                    sceneShots={sceneShots}
                    onUpdateScene={handleUpdate}
                    onToast={onToast}
                />
            </div>

            {/* Output handle — green (audio kind) — bottom */}
            <Handle
                type="source"
                position={Position.Bottom}
                id="audio-out"
                className="muybridge-rf-handle muybridge-rf-handle--output muybridge-rf-handle--bottom muybridge-rf-handle--audio"
            />
        </div>
    );
}

/** LIGHT BOX (light-size round 2): never on the canvas — saved scene-audio cards are filtered out when the canvas loads
 *  (MuybridgeNodeGraph `extra.type !== 'sceneAudioNode'`, #64); the type stays registered for old saves. */
export default withLightBox(memo(MuybridgeSceneAudioNode), { never: "filtered out on load (extra.type !== 'sceneAudioNode', #64)" });
