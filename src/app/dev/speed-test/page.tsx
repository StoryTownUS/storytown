'use client';
/* DEV ONLY — builds a throwaway LOCAL test film for the canvas speed benchmark (owner GO 2026-11-13).
   /dev/speed-test?size=1000 → "Speed Test 1000" (60 scenes, 1000 shots with takes, ~1300 cards + cables);
   /dev/speed-test?size=78   → "Speed Test 78" (the live "AD Full Run" shape).
   /dev/speed-test?size=kinds → "Speed Test kinds": a few shots + one card of EVERY kind (light-size round 2).
   Media = eight tiny ffmpeg testsrc files stored ONCE in the Bin (putMediaToBin + MediaKey) and reused by key.
   The project id carries DEV_LOCAL_ID_PREFIX → never cloud-synced, never counted toward plan limits.
   No AI, no cost. 404 outside development. Measure with `node scripts/perf-canvas.mjs`. */
import { useEffect, useState } from 'react';
import { notFound } from 'next/navigation';

export default function DevSpeedTestPage() {
    if (process.env.NODE_ENV !== 'development') notFound();
    const [msg, setMsg] = useState('Building…');
    useEffect(() => {
        void (async () => {
            try {
                const asked = new URLSearchParams(location.search).get('size');
                const sizeName = asked === '78' || asked === 'kinds' ? asked : '1000';
                const [{ buildSpeedTestFilm, SPEED_TEST_SIZES, SPEED_BIBLE_ID }, { DEV_LOCAL_ID_PREFIX }, { createProject, MediaKey }, { IdbRepository }, { useProjectStore }, { putMediaToBin }, { segmentStorageKey, segmentsSavedAtKey }, { setProjectData, flushProjectData }] = await Promise.all([
                    import('@/lib/dev-speed-test'), import('@/lib/dev-local-project'), import('@/lib/schema'),
                    import('@/lib/idb-repository'), import('@/stores/project-store'), import('@/lib/bin-media'), import('@/stores/segment-store'), import('@/lib/project-data-store'),
                ]);
                const pid = DEV_LOCAL_ID_PREFIX + crypto.randomUUID().slice(DEV_LOCAL_ID_PREFIX.length);
                const keys = {
                    clips: [1, 2, 3, 4].map(i => MediaKey.editTakeVideo(pid, `speed-clip${i}`)),
                    pictures: [1, 2, 3, 4].map(i => MediaKey.editTakeImage(pid, `speed-pic${i}`)),
                    extra: { pic32: MediaKey.editTakeImage(pid, 'speed-pic32'), pic916: MediaKey.editTakeImage(pid, 'speed-pic916'),
                        clip916: MediaKey.editTakeVideo(pid, 'speed-clip916'), tone: `edit-take-audio:${pid}:speed-tone` },
                };
                const film = buildSpeedTestFilm(pid, keys, SPEED_TEST_SIZES[sizeName]);
                const p = createProject(`Speed Test ${sizeName}`);
                Object.assign(p, { id: pid, scenes: film.scenes, canvasWiring: film.canvasWiring });
                if (sizeName === 'kinds') p.bibleEntities = [{ id: SPEED_BIBLE_ID, type: 'character', name: 'Sal', description: 'A tall man in a grey coat',
                    shotIds: [], source: 'user', wardrobe: 'Grey coat, red scarf', media: { imageRef: keys.pictures[0] } } as unknown as NonNullable<typeof p.bibleEntities>[number]];
                await new IdbRepository().saveProject(p);
                // An earlier test film's cut/segments (old builds wrote them to localStorage) — only ever ours (by id marker).
                for (const k of Object.keys(localStorage)) if (k.includes(`:${DEV_LOCAL_ID_PREFIX}`)) localStorage.removeItem(k);
                // BIG SAVE: the film's cut + shots live in IndexedDB (lib/project-data-store), never localStorage.
                setProjectData(`st:ltx-project:${pid}`, JSON.stringify(film.saved));
                setProjectData(segmentStorageKey(pid), JSON.stringify(film.segments));
                setProjectData(segmentsSavedAtKey(pid), String(Date.now()));
                if (!(await flushProjectData())) throw new Error('the test film could not be saved to IndexedDB');
                localStorage.setItem('storytown-active-project-id', pid);
                if (!(await useProjectStore.getState().loadProjectByIdAsync(pid))) throw new Error('the new project did not open');
                setMsg('Storing the test media…');
                const files = [...keys.clips.map((k, i) => [k, `clip${i + 1}.mp4`, 'shot'] as const), ...keys.pictures.map((k, i) => [k, `pic${i + 1}.jpg`, 'import'] as const),
                    ...(sizeName === 'kinds' ? [[keys.extra.pic32, 'pic32.jpg', 'import'], [keys.extra.pic916, 'pic916.jpg', 'import'],
                        [keys.extra.clip916, 'clip916.mp4', 'shot'], [keys.extra.tone, 'tone.m4a', 'import']] as const : [])];
                for (const [mediaKey, name, type] of files) {
                    const r = await fetch(`/dev/speed-test/media/${name}`);
                    if (!r.ok) throw new Error(`test media ${name}: HTTP ${r.status}`);
                    await putMediaToBin(await r.blob(), { mediaKey, type, label: `Speed test ${name}` });
                }
                setMsg(`Built "Speed Test ${sizeName}": ${film.segments.length} shots, ${film.cards} cards, ${film.cables} cables. Opening the canvas…`);
                location.href = '/muybridge';
            } catch (e) {
                setMsg(`Could not build the test film: ${e instanceof Error ? e.message : String(e)}`);
            }
        })();
    }, []);
    return <pre data-speed-test-status style={{ padding: 24, color: 'var(--foreground)' }}>{msg}</pre>;
}
