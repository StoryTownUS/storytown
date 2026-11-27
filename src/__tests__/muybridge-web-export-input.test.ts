/* ═══════════════════════════════════════════════════════════════
   Muybridge 6b — toWebExportInput: pure helper tests.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { toWebExportInput, type WebExportEditorModel } from '@/components/vpb/ltx/web-export-input';
import { rememberPathKey } from '@/components/vpb/ltx/ltx-persist';
import type { Asset, TimelineClip, Track } from '@ltx-editor/types/project-model';

function track(enabled = true): Track {
    return { id: `t-${Math.random()}`, name: 'V', muted: false, locked: false, enabled } as Track;
}

function clip(overrides: Partial<TimelineClip>): TimelineClip {
    return {
        id: 'c',
        assetId: null,
        type: 'video',
        startTime: 0,
        duration: 5,
        trimStart: 0,
        trimEnd: 0,
        speed: 1,
        reversed: false,
        muted: false,
        volume: 1,
        trackIndex: 0,
        asset: null,
        flipH: false,
        flipV: false,
        opacity: 100,
        ...overrides,
    } as TimelineClip;
}

const settings = { codec: 'h264' as const, width: 1920, height: 1080, fps: 24, quality: 18 };

describe('toWebExportInput', () => {
    beforeEach(() => {
        // liveMediaKeyFor's live maps are module-level — nothing to reset; each test uses a
        // distinct path so they never collide.
    });

    it('maps a video clip to a WebExportClip, carrying the clip as .source', () => {
        const model: WebExportEditorModel = {
            projectId: 'p1',
            clips: [clip({ id: 'v1', type: 'video', asset: { path: '/a.mp4' } as Asset })],
            tracks: [track()],
            assets: [],
            subtitles: [],
            letterbox: null,
        };
        const input = toWebExportInput(model, settings);
        expect(input.clips).toHaveLength(1);
        expect(input.clips[0].id).toBe('v1');
        expect(input.clips[0].type).toBe('video');
        expect(input.clips[0].source?.id).toBe('v1');
        expect(input.settings).toBe(settings);
    });

    it('resolves a durable mediaKey via liveMediaKeyFor when one is known for the path', () => {
        rememberPathKey('/known.mp4', 'media-key-123');
        const model: WebExportEditorModel = {
            projectId: 'p1',
            clips: [clip({ id: 'v1', type: 'video', asset: { path: '/known.mp4' } as Asset })],
            tracks: [track()],
            assets: [],
            subtitles: [],
            letterbox: null,
        };
        const input = toWebExportInput(model, settings);
        expect(input.clips[0].mediaKey).toBe('media-key-123');
    });

    it('text and adjustment clips pass through (typed, carried for the next card)', () => {
        const model: WebExportEditorModel = {
            projectId: 'p1',
            clips: [
                clip({ id: 'txt', type: 'text', duration: 2 }),
                clip({ id: 'adj', type: 'adjustment', duration: 2 }),
            ],
            tracks: [track(), track()],
            assets: [],
            subtitles: [],
            letterbox: null,
        };
        const input = toWebExportInput(model, settings);
        expect(input.clips.map(c => c.type)).toEqual(['text', 'adjustment']);
        // No media key for a non-media clip type.
        expect(input.clips.every(c => c.mediaKey == null)).toBe(true);
    });

    it('drops clips on a disabled track', () => {
        const model: WebExportEditorModel = {
            projectId: 'p1',
            clips: [
                clip({ id: 'on', trackIndex: 0 }),
                clip({ id: 'off', trackIndex: 1 }),
            ],
            tracks: [track(true), track(false)],
            assets: [],
            subtitles: [],
            letterbox: null,
        };
        const input = toWebExportInput(model, settings);
        expect(input.clips.map(c => c.id)).toEqual(['on']);
    });

    it('passes subtitles and letterbox through unchanged', () => {
        const subtitles = [{ text: 'hi', startTime: 0, endTime: 1, style: { fontSize: 32, fontFamily: 'sans-serif', fontWeight: 'normal' as const, color: '#fff', backgroundColor: 'transparent', position: 'bottom', italic: false } }];
        const letterbox = { ratio: 2.35, color: '#000', opacity: 1 };
        const model: WebExportEditorModel = {
            projectId: 'p1',
            clips: [],
            tracks: [],
            assets: [],
            subtitles,
            letterbox,
        };
        const input = toWebExportInput(model, settings);
        expect(input.subtitles).toBe(subtitles);
        expect(input.letterbox).toBe(letterbox);
    });
});
