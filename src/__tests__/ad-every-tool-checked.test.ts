/**
 * GUARD (truth checks, owner 2026-11-11: "apply that to EVERY tool so the app checks itself").
 * Every AD tool — today's and any added later — sits in EXACTLY ONE of:
 *   MEDIA_CHECKED (the file is read back) · CONFIRMS (an independent read-back of the app, by id) · READ_ONLY (reads only).
 * SELF_CHECKED (the tool vouches for itself) is allowed ONLY for the short list below, each with its reason:
 * things outside the app that the app cannot read back itself. A new tool must get a real read-back.
 */
import { describe, it, expect } from 'vitest';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, MEDIA_CHECKED, READ_ONLY, SELF_CHECKED, NOT_CHECKED_YET, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';

/** The ONLY tools allowed to vouch for themselves — and why the app can't look for itself. Shrink, never grow quietly. */
const SELF_CHECK_ALLOWED: Readonly<Record<string, string>> = {
    exportProject: 'writes a file on the director\'s disk — a browser cannot read a download back',
    exportScreenplay: 'a downloaded file / print window outside the app',
    reportBug: 'the report lives on the server; its ok + messageId is the only receipt there is',
    rememberInProductionBook: 'a server row; the insert…select reads that row back from the server',
    rememberInMyNotes: 'a server row; the insert…select reads that row back from the server',
    forgetLine: 'a server row update; the updated row ids come back from the server',
    addGuestBudget: 'server-side guest budget; the tool re-loads the guest list from the server after',
    setGuestOn: 'server-side guest flag; the tool re-loads the guest list from the server after',
    runPictureToolCard: 'a paid run; the card\'s own Run answers only after putMediaToBin saved the result and the card holds it',
};

describe('every AD tool is checked (guard)', () => {
    for (const t of AD_TOOLS) {
        it(t.key, () => {
            const where = [
                MEDIA_CHECKED.has(t.key) && 'MEDIA_CHECKED',
                t.key in CONFIRMS && 'CONFIRMS',
                READ_ONLY.has(t.key) && 'READ_ONLY',
                t.key in SELF_CHECKED && 'SELF_CHECKED',
            ].filter(Boolean);
            expect(where, `${t.key} must be in exactly one of MEDIA_CHECKED / CONFIRMS / READ_ONLY (or the SELF allow-list)`).toHaveLength(1);
            if (where[0] === 'SELF_CHECKED') {
                expect(SELF_CHECK_ALLOWED[t.key], `${t.key} vouches for itself — give it a CONFIRMS read-back, or add it to SELF_CHECK_ALLOWED with a reason`).toBeTruthy();
            }
        });
    }
    it('the allow-list is short, every entry has a written reason, and names a real self-checked tool', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        for (const [k, why] of Object.entries(SELF_CHECK_ALLOWED)) {
            expect(keys.has(k), `${k} is not an AD tool`).toBe(true);
            expect(k in SELF_CHECKED, `${k} is allowed but not SELF_CHECKED any more — drop it from the list`).toBe(true);
            expect(why.length, k).toBeGreaterThan(20);
            expect(SELF_CHECKED[k].length, k).toBeGreaterThan(20);
        }
        expect(Object.keys(SELF_CHECK_ALLOWED).length).toBeLessThanOrEqual(12);
    });
    it('no named gap is left', () => {
        expect(Object.keys(NOT_CHECKED_YET)).toEqual([]);
    });
});

/* H-RUN-108 (live 2026-11-11): after writing Sal's look the AD said "I can't read the card's text back" and guessed
   the old look "may still sit in front". Every Story Bible write tool's read-back says the entry's words IN FULL,
   read from the Story Bible after the write (bible-actions readBibleEntry) — and bibleStatus entry=<name> reads it. */
describe('Story Bible write tools read the entry back in full (H-RUN-108)', () => {
    const OLD = 'a young man in a blue suit';
    const LOOK = 'grey stubble, a stained white apron, a burn scar on his left forearm';
    const seed = () => {
        useProjectStore.setState({ project: { id: 'p1', name: 'AD Full Run', bibleEntities: [], shotRows: [], scenes: [], binAssets: [] } as never });
        const e = useProjectStore.getState().addBibleEntity('character', 'Sal', '', { source: 'user' } as never);
        return e.id;
    };
    const run = async (key: string, args: Record<string, unknown>) => {
        const r = await getADTool(key)!.run(args);
        expect(r.ok, r.message).toBe(true);
        return confirmChange(key, args, r);
    };

    it('look/profile + wardrobe (create, then replace): the receipt holds the new words exactly, not the old', async () => {
        seed();
        await run('addBibleCards', { cards: { characters: [{ name: 'Sal', looks: OLD }] } });
        const r = await run('addBibleCards', { cards: { characters: [{ name: 'Sal', looks: LOOK, wardrobe: 'a paper hat', replace: true }] } });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain(`look "${LOOK}"`);
        expect(r.message).toContain('wardrobe "a paper hat"');
        expect(r.message).not.toContain(OLD);
    });

    it('new entry (create) and tier: read back from the Story Bible', async () => {
        seed();
        const made = await run('addBibleCards', { cards: { locations: [{ name: 'The Last Booth', description: 'a red vinyl booth under a buzzing neon sign' }] } });
        expect(made.message).toContain('The Last Booth (place) now reads: description "a red vinyl booth under a buzzing neon sign"');
        const tier = await run('setCastTier', { name: 'Sal', tier: 'supporting' });
        expect(tier.ok, tier.message).toBe(true);
        expect(tier.message).toMatch(/Sal \(character\) now reads: .*tier Supporting/i);
    });

    it('delete: the read-back says the entry is no longer in the Story Bible', async () => {
        const id = seed();
        const v = await CONFIRMS.deleteBibleCard({ cardId: id }, { ok: true, message: '' }, { changes: [] });
        expect(v.ok).toBe(false);
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, bibleEntities: [] } });
        const gone = await CONFIRMS.deleteBibleCard({ cardId: id }, { ok: true, message: '' }, { changes: [] });
        expect(gone.ok && gone.checked).toMatch(/no longer in the Story Bible/);
    });

    it('bibleStatus entry=<name> returns the full entry text (never cut)', async () => {
        seed();
        const long = `${LOOK}, `.repeat(20).trim();
        await run('addBibleCards', { cards: { characters: [{ name: 'Sal', looks: long }] } });
        const r = await getADTool('bibleStatus')!.run({ entry: 'sal' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain(long);
    });
});

/* Make box phase 2 (owner 2026-11-13): fillMakeBox is change-checked (CONFIRMS reads the box again), readMakeBox is
   look-only, and every refusal carries a TYPE (honesty step 12) so the AD reacts to the real reason. */
describe('Make box tools: checked, and every refusal typed', () => {
    it('fillMakeBox = CONFIRMS, readMakeBox = READ_ONLY', () => {
        expect('fillMakeBox' in CONFIRMS).toBe(true);
        expect(READ_ONLY.has('readMakeBox')).toBe(true);
    });
    it('refusals: bad mode / takes = bad-params, a gone shot / Bible id / Bin picture = wrong-target', async () => {
        useProjectStore.setState({ project: { id: 'p1', name: 'x', bibleEntities: [], shotRows: [], scenes: [], binAssets: [] } as never });
        const run = (a: Record<string, unknown>) => getADTool('fillMakeBox')!.run(a);
        expect((await run({ mode: 'sound' })).errorKind).toBe('bad-params');
        expect((await run({ mode: 'picture', takes: 9 })).errorKind).toBe('bad-params');
        expect((await run({ mode: 'video', target: 'no-such-shot' })).errorKind).toBe('wrong-target');
        expect((await run({ mode: 'picture', refs: ['no-such-entry'] })).errorKind).toBe('wrong-target');
        const { useSegments } = await import('@/stores/segment-store');
        useSegments.setState({ segments: [{ id: 's1', job: 'text-to-video', prompt: '', duration: 6 } as never] });
        expect((await run({ mode: 'video', target: 's1', firstFrame: 'no-such-bin-item' })).errorKind).toBe('wrong-target');
    });
});
