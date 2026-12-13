/**
 * BIG PROJECTS SAVE SAFELY (owner GO 2026-11-13, LOCKS.md). Live: a 1000-clip film failed to save —
 * "Setting the value of 'st:ltx-project:<id>' exceeded the quota" — because the cut (~1.1 MB) + shots (~0.35 MB)
 * lived in localStorage (~5 MB for the whole site). Now they live in IndexedDB (lib/project-data-store).
 *  a. a generated 1000-clip film saves and re-opens identically with localStorage capped at 5 MB — zero project keys there;
 *  b. migration: a localStorage-only film moves to IndexedDB, verified, keys removed; the newer copy wins;
 *  c. no module writes project-sized data to localStorage (static scan of setItem call sites against an allowlist);
 *  d. a failed save is loud (Bell + the save indicator), the real cause in plain words.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async () => new Map() }));
vi.mock('@/lib/local-footage', () => ({
    LOCAL_PREFIX: 'local:', isLocalPath: (p?: string) => !!p && p.startsWith('local:'), localIdOf: () => undefined,
    urlForLocal: async () => null, linkState: async () => 'ok', getRecord: async () => null,
}));

/* A browser localStorage capped at 5 MB (UTF-16 chars × 2 bytes, keys included) that throws like Chrome. */
const CAP = 5 * 1024 * 1024;
const ls = new Map<string, string>();
const used = () => [...ls].reduce((n, [k, v]) => n + (k.length + v.length) * 2, 0);
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => {
        const before = ls.get(k);
        ls.set(k, String(v));
        if (used() > CAP) {
            if (before === undefined) ls.delete(k); else ls.set(k, before);
            throw new DOMException(`Failed to execute 'setItem' on 'Storage': Setting the value of '${k}' exceeded the quota.`, 'QuotaExceededError');
        }
    },
    removeItem: (k: string) => { ls.delete(k); },
    clear: () => ls.clear(),
    key: (i: number) => [...ls.keys()][i] ?? null,
    get length() { return ls.size; },
};

import { getProjectData, setProjectData, flushProjectData, openProjectData, saveProblem, isProjectDataKey, __resetProjectData } from '@/lib/project-data-store';
import { saveLtxProject, loadLtxProject } from '@/components/vpb/ltx/ltx-persist';
import { useSegments, segmentStorageKey, segmentsSavedAtKey } from '@/stores/segment-store';
import { useErrorLogStore, kindOf } from '@/stores/error-log-store';
import { buildSpeedTestFilm, SPEED_TEST_SIZES } from '@/lib/dev-speed-test';

const errors = () => useErrorLogStore.getState().entries.filter((e) => kindOf(e) === 'error');
const projectKeysInLocalStorage = () => [...ls.keys()].filter(isProjectDataKey);

beforeEach(async () => {
    await __resetProjectData();
    ls.clear();
    useErrorLogStore.getState().clearAll();
    useSegments.setState({ projectId: '', segments: [], openId: null, selectedIds: [] });
});

describe('a. a 1000-clip film saves and re-opens identically, localStorage capped at 5 MB', () => {
    it('saves cut + shots to IndexedDB, never localStorage, and reads them back the same', async () => {
        // Fill localStorage the way a real site does (sign-in, Bell, prefs, other films' leftovers): 4.5 MB.
        ls.set('other-site-data', 'x'.repeat(Math.floor((4.5 * 1024 * 1024) / 2)));
        const pid = 'big-film';
        const keys = { clips: [1, 2, 3, 4].map((i) => `vid:${i}`), pictures: [1, 2, 3, 4].map((i) => `pic:${i}`) };
        const film = buildSpeedTestFilm(pid, keys, SPEED_TEST_SIZES['1000']);
        const clipCount = film.saved.project.timelines.reduce((n, t) => n + t.clips.length, 0);
        expect(clipCount).toBeGreaterThanOrEqual(1000);
        expect(JSON.stringify(film.saved).length + JSON.stringify(film.segments).length).toBeGreaterThan(1_100_000);   // the size that broke localStorage

        expect(await openProjectData(pid)).toBe(true);
        expect(saveLtxProject(pid, film.saved.project)).toBe(true);
        useSegments.getState().useProject(pid);
        useSegments.getState().setAll(film.segments);
        expect(await flushProjectData()).toBe(true);

        expect(projectKeysInLocalStorage()).toEqual([]);
        expect(errors()).toEqual([]);
        expect(saveProblem()).toBeNull();

        // A fresh page: memory gone, only IndexedDB left.
        const savedCut = getProjectData(`st:ltx-project:${pid}`)!;
        const savedSegs = getProjectData(segmentStorageKey(pid))!;
        await __resetProjectData(true);
        useSegments.setState({ projectId: '', segments: [], openId: null, selectedIds: [] });
        const reopened = await loadLtxProject(pid);
        expect(getProjectData(`st:ltx-project:${pid}`)).toBe(savedCut);
        expect(getProjectData(segmentStorageKey(pid))).toBe(savedSegs);
        const clipsOf = (p: { timelines: Array<{ id: string; clips: Array<{ id: string; assetId?: string | null; startTime: number; duration: number }> }> }) =>
            p.timelines.map((t) => [t.id, t.clips.map((c) => [c.id, c.assetId, c.startTime, c.duration])]);
        expect(clipsOf(reopened!)).toEqual(clipsOf(film.saved.project));
        expect(reopened!.assets.map((a) => a.id)).toEqual(film.saved.project.assets.map((a) => a.id));
        useSegments.getState().useProject(pid);
        expect(useSegments.getState().segments).toEqual(film.segments);
        expect(projectKeysInLocalStorage()).toEqual([]);
    }, 60_000);
});

describe('b. one-time migration off localStorage', () => {
    const cut = (savedAt: number, clips: number) => JSON.stringify({ project: { id: 'm', timelines: [{ id: 'tl', clips: Array.from({ length: clips }, (_, i) => ({ id: `c${i}` })) }], assets: [] }, mediaKeys: {}, savedAt });

    it('a localStorage-only film moves to IndexedDB, is read back, then its localStorage keys are removed', async () => {
        ls.set('st:ltx-project:m', cut(100, 3));
        ls.set('st:ltx-history:m', JSON.stringify([{ at: 50, clips: 2, raw: cut(50, 2) }]));
        ls.set(segmentStorageKey('m'), JSON.stringify([{ id: 's1' }]));
        ls.set(segmentsSavedAtKey('m'), '100');
        expect(getProjectData('st:ltx-project:m')).toBe(cut(100, 3));   // the old key reads as a fallback
        expect(await openProjectData('m')).toBe(true);
        expect(projectKeysInLocalStorage()).toEqual([]);
        await __resetProjectData(true);                                  // fresh page: IndexedDB only
        expect(await openProjectData('m')).toBe(true);
        expect(getProjectData('st:ltx-project:m')).toBe(cut(100, 3));
        expect(JSON.parse(getProjectData('st:ltx-history:m')!)[0].at).toBe(50);
        expect(getProjectData(segmentStorageKey('m'))).toBe(JSON.stringify([{ id: 's1' }]));
        expect(getProjectData(segmentsSavedAtKey('m'))).toBe('100');
        expect(errors()).toEqual([]);
    });

    it('the NEWER copy wins (saved-at stamps), whichever side holds it', async () => {
        // IndexedDB newer than an old localStorage copy → IndexedDB kept, the stale localStorage copy removed.
        setProjectData('st:ltx-project:m', cut(300, 5));
        setProjectData(segmentStorageKey('m'), '[{"id":"new"}]');
        setProjectData(segmentsSavedAtKey('m'), '300');
        await flushProjectData();
        await __resetProjectData(true);
        ls.set('st:ltx-project:m', cut(100, 9));
        ls.set(segmentStorageKey('m'), '[{"id":"old"}]');
        ls.set(segmentsSavedAtKey('m'), '100');
        await openProjectData('m');
        expect(getProjectData('st:ltx-project:m')).toBe(cut(300, 5));
        expect(getProjectData(segmentStorageKey('m'))).toBe('[{"id":"new"}]');
        expect(projectKeysInLocalStorage()).toEqual([]);

        // localStorage newer (another tab of an older build saved last) → localStorage wins, moved over.
        await __resetProjectData(true);
        ls.set('st:ltx-project:m', cut(900, 7));
        ls.set(segmentStorageKey('m'), '[{"id":"newest"}]');
        ls.set(segmentsSavedAtKey('m'), '900');
        await openProjectData('m');
        expect(getProjectData('st:ltx-project:m')).toBe(cut(900, 7));
        expect(getProjectData(segmentStorageKey('m'))).toBe('[{"id":"newest"}]');
        expect(projectKeysInLocalStorage()).toEqual([]);
        await __resetProjectData(true);
        await openProjectData('m');
        expect(getProjectData('st:ltx-project:m')).toBe(cut(900, 7));   // and it really is in IndexedDB
    });

    it('a failed move keeps the localStorage copy (still read) and says so', async () => {
        ls.set('st:ltx-project:m', cut(100, 3));
        const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('disk full', 'QuotaExceededError'); });
        try { expect(await openProjectData('m')).toBe(true); } finally { put.mockRestore(); }
        expect(ls.get('st:ltx-project:m')).toBe(cut(100, 3));
        expect(getProjectData('st:ltx-project:m')).toBe(cut(100, 3));
        expect(errors().length).toBe(1);
        expect(errors()[0].message).toMatch(/old copy is kept/);
    });
});

describe('c. no module writes project-sized data to localStorage', () => {
    /* Every `localStorage.setItem(<key>, …)` in src must be listed here. TINY_PREFS = small settings/flags.
       OLDER = stores from before this lock that are not the film's timeline/shots (each its own follow-up to move);
       nothing may be ADDED to OLDER. The film's growing data goes through lib/project-data-store (IndexedDB). */
    const TINY_PREFS: Record<string, string[]> = {
        'academy/ProgressProvider.tsx': ['STORAGE_KEY'],
        'lib/observability/model-page-filter.ts': ['FILTER_STORE_KEY'], // models-page-filters: the Models page's last filters per tab (< 1 KB)
        'lib/authorship/app/credit.ts': ['PERSONAL_CREDIT_KEY'], // personal mode: the proof credit (a name, ≤ 80 chars)
        'lib/personal-account/account.ts': ['ACCOUNT_KEY', 'SEEN_KEY'], // personal copy: the account's 2 tokens + email/name (~2 KB), a '1' flag
        'lib/personal-account/licence.ts': ['KEY'], // personal copy: the licence tick {version, ISO date, recorded, reason} (< 300 B)
        'lib/personal-account/update-check.ts': ['KEY', 'DISMISS_KEY'], // personal copy: the update check {checked_at, latest, reason} (< 300 B) + the dismissed version string
        'app/dev/speed-test/page.tsx': ["'storytown-active-project-id'"],
        'app/(pipeline)/layout.tsx': ["'storytown-zoom-level'"],
        'components/AppHeader.tsx': ["'storytown-active-project-id'"],
        'components/assistant-director/AssistantDirectorOverlay.tsx': ['SPOT_KEY'],
        'components/settings/BrainAlarm.tsx': ['BELLED_KEY'], // AD-FIX L1: the day+alarm the spend Bell line last rang for
        'components/bible/BibleStudio.tsx': ["'storytown-bible-card-w'"],
        'components/bible/ScreenplayViewer.tsx': ["'storytown-bible-screenplay-width'"],
        'components/KeyGate.tsx': ['DISMISS_KEY'],
        'components/training/TrainingStage.tsx': ['PREVIEW_SIZE_KEY'], // Training previews S/M/L (one letter)
        'lib/app-events/host.ts': ['storeKey()', 'SESSION_KEY'], // app events not sent yet (usually empty; ≤ 500 rows, text cut) + the tab's id (sessionStorage)
        'lib/usage-outbox.ts': ['QUEUE_KEY'], // cost rows the server couldn't save, until saved (usually empty; ≤ 500 rows × ~300 B) — COST RECORDS NEVER VANISH
        'components/look/LookSpaceCanvas.tsx': ["'st_look_train_job'"],
        'components/SafariSoftStop.tsx': ['KEY'],
        'components/ScreenplayEditor.tsx': ["'storytellingTown_theme'", "'storytown-active-project-id'"],
        'components/SettingsPanel.tsx': ["'storytellingTown_theme'"],
        'components/VisualDnaIndicator.tsx': ['STORAGE_KEY'],
        'components/vpb/BinDrawer.tsx': ['BIN_EXPANDED_STORAGE_KEY', 'BIN_WIDTH_STORAGE_KEY', 'THUMB_SIZE_STORAGE_KEY'],
        'components/vpb/ltx/muybridge-handle.ts': ['ARRANGE_DIRECTION_KEY + arrangeScope()'],
        'components/vpb/MemoryHud.tsx': ["'st:memhud'"],
        'components/vpb/MuybridgePanel.tsx': ['pendingRenderKey(projectId'],
        'components/wizard/WizardShell.tsx': ["'storytown-settings-seen'"],
        '_legacy/open-thought/OpenThoughtPanel.tsx': ["'ot_textSize'", "'ot_voice'"],
        'lib/ai-chat/migration.ts': ["'storytown-chat-migrated'"],
        'lib/cut-out-free.ts': ['CUT_OUT_ENGINE_KEY'],
        'lib/gpu-check.ts': ['DISMISS_KEY'],
        'lib/job-status/gpu-runs.ts': ['KEY'], // run-time memory: ≤ RUNS_KEPT (100) small timing rows, never film data
        'lib/guest-pass-client.ts': ['scopedKey(STORAGE_KEY_RAW)'],
        'lib/idb-repository.ts': ['MIGRATION_FLAG'],
        'lib/idb-to-supabase-migration.ts': ['key'],
        'lib/language-store.ts': ['STORAGE_KEY'],
        'lib/llm/llm-keys-client.ts': ["'storytown-selected-brain'"],
        'lib/municipalityStore.ts': ['STORAGE_KEY'],
        'lib/providerStore.ts': ['scopedKey(STORAGE_KEY_RAW)'],
        'lib/settings-ui.ts': ['KEY_CHECKS_STORAGE', 'WINDOW_SIZE_STORAGE'],
        'lib/user-storage.ts': ['scopedKey(rawKey)', 'sweepFlag', 'userKey', 'PERSONAL_CLAIM_KEY'],
        'stores/image-engine-store.ts': ['PROMPT_KEY', 'STORAGE_KEY'],
        'stores/project-store.ts': ["'_reorder_count'", "'storytown-active-project-id'", 'UNSAVED_KEY'],
        'vendor/ltx-editor/frontend/contexts/DevFlagsContext.tsx': ['STORAGE_KEY'],
        'vendor/ltx-editor/frontend/contexts/KeyboardShortcutsContext.tsx': ['STORAGE_KEY'],
        'vendor/ltx-editor/frontend/lib/generation-recovery.ts': ['GENERATION_RECOVERY_KEY'],
        'vendor/ltx-editor/frontend/lib/upgrade-prompt-dismissals.ts': ['KEY'],
        'vendor/ltx-editor/frontend/views/editor/video-editor-utils.ts': ['LAYOUT_PRESETS_KEY', 'LAYOUT_STORAGE_KEY'],
        'vendor/ltx-editor/frontend/views/VideoEditor.tsx': ['editorOpenStorageKey'],
    };
    const OLDER: Record<string, string[]> = {
        'components/lab/MoodBoard.tsx': ['scopedKey(STORAGE_KEY_RAW)', 'scopedKey(STYLE_KEY_RAW)'],   // Lab mood board
        'hooks/storage/use-local-storage.ts': ['key'],                       // generic hook (callers: prefs)
        'lib/ai-chat/migration.ts': ["'storytown-ai-chat'"],                 // one-time chat migration
        'lib/assistant-director/ad-record-host.ts': ['key'],                 // AD record (loud on failure)
        'lib/lab/workflowMemory.ts': ['scopedKey(STORAGE_KEY)'],             // Lab
        'lib/local-repository.ts': ['key'],                                  // legacy signed-out repo (IdbRepository migrates it)
        'lib/projectStore.ts': ['key'],                                      // legacy
        'lib/usageStore.ts': ['scopedKey(STORAGE_KEY)'],                     // usage ledger
        'services/api.ts': ['indexKey', 'key'],                              // legacy manifests
        'stores/project-store.ts': ['screenplayKey'],                        // screenplay seed (one doc, once)
        'stores/story-store.ts': ['projectStorageKey(pid)', 'projectStorageKey(projectId)'],
        'vendor/ltx-editor/frontend/hooks/useProjectReferencesMigration.ts': ['getProjectStorageKey(projectId)', 'LEGACY_PROJECTS_STORAGE_KEY'],
        'vendor/ltx-editor/frontend/lib/project-storage.ts': ['PROJECT_IDS_STORAGE_KEY', 'getProjectStorageKey(projectId)'],   // vendor's own, unused by Story Town's editor
    };
    const SRC = join(__dirname, '..');
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p);
        return /\.(ts|tsx)$/.test(n) ? [p] : [];
    });
    const sites = files(SRC).flatMap((f) => {
        const text = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
        return [...text.matchAll(/localStorage\s*\.\s*setItem\(\s*([^,]+?)\s*,/g)].map((m) => ({ file: relative(SRC, f), key: m[1].replace(/\s+/g, ' ') }));
    });

    it('finds the call sites (the scan itself works)', () => { expect(sites.length).toBeGreaterThan(40); });

    it('every localStorage.setItem key is an allowlisted tiny pref (or a listed older store) — never the film', () => {
        const bad = sites.filter((s) => !(TINY_PREFS[s.file]?.includes(s.key) || OLDER[s.file]?.includes(s.key)));
        expect(bad, 'new localStorage write — a tiny pref goes in TINY_PREFS; film data goes through lib/project-data-store').toEqual([]);
    });

    it('the film modules write no localStorage at all, and no write names a film key family', () => {
        const film = ['components/vpb/ltx/ltx-persist.ts', 'stores/segment-store.ts', 'components/vpb/ltx/MuybridgeAutosave.tsx', 'components/vpb/ltx/LtxEditorMount.tsx'];
        expect(sites.filter((s) => film.includes(s.file))).toEqual([]);
        expect(sites.filter((s) => /ltx-project|ltx-history|segments|segmentStorageKey|segmentsSavedAtKey/i.test(s.key))).toEqual([]);
        const store = readFileSync(join(SRC, 'lib/project-data-store.ts'), 'utf8');
        expect(store).not.toMatch(/\.setItem\(/);   // the store only ever READS + REMOVES old localStorage keys
    });
});

describe('d. a failed save is loud — Bell + the save indicator, the real cause in plain words', () => {
    it('IndexedDB full → Bell error naming the cause + saveProblem; a later good save clears the indicator', async () => {
        const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); });
        try {
            expect(saveLtxProject('d', { version: 2, id: 'd', name: 'x', createdAt: 1, updatedAt: 1, bins: {}, assets: [], activeTimelineId: 'tl',
                timelines: [{ id: 'tl', name: 'T', createdAt: 1, tracks: [], subtitles: [], clips: [{ id: 'c1' }] }] } as any)).toBe(true);
            expect(await flushProjectData()).toBe(false);
        } finally { put.mockRestore(); }
        expect(errors().length).toBe(1);
        expect(errors()[0].message).toMatch(/could not be saved on this computer.*no more room/);
        expect(saveProblem()).toMatch(/no more room/);
        // The change is still pending and lands on the next try.
        expect(await flushProjectData()).toBe(true);
        expect(saveProblem()).toBeNull();
        await __resetProjectData(true);
        await openProjectData('d');
        expect(JSON.parse(getProjectData('st:ltx-project:d')!).project.timelines[0].clips).toHaveLength(1);
    });

    it('the shots save fails loudly the same way (one store, one alarm path)', async () => {
        const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('nope', 'UnknownError'); });
        try {
            useSegments.getState().useProject('d2');
            useSegments.getState().setAll([{ id: 's1' } as any]);
            expect(await flushProjectData()).toBe(false);
        } finally { put.mockRestore(); }
        expect(errors()[0]?.message).toMatch(/could not be saved on this computer/);
        expect(saveProblem()).not.toBeNull();
    });

    it('no silent catch: the store has no empty catch around a write', () => {
        const src = readFileSync(join(__dirname, '..', 'lib/project-data-store.ts'), 'utf8');
        expect(src).toMatch(/bell\(words, 'error'/);
        expect(src).not.toMatch(/catch\s*\{\s*\}/);
    });
});
