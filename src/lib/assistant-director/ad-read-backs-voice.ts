/** Read-backs (CONFIRMS) for the voice + line-read tools (S24, ad-voice-tools.ts). Each reads the SAVED project (and the
 *  media vault for a made sound) after the step, BY ID, and compares with what was asked — never the tool's own words. */
import { type Confirm, type ChangeVerdict, yes, no, data, str, project, plural } from './ad-read-back-kit';
import { findTechLine, readsOfLine, spokenWords } from '@/lib/line-reads';
import { readsInFlight } from '@/lib/line-reads-run';

const entity = (id: unknown) => project()?.bibleEntities.find((e) => e.id === str(id));
async function inVault(key: unknown, what: string): Promise<ChangeVerdict | null> {
    const k = str(key);
    if (!k || /^(blob|data):/.test(k)) return no(`${what} has no saved media key`);
    const blob = await (await import('@/lib/media-store')).getMedia(k).catch(() => null);
    return blob && blob.size > 0 ? null : no(`${what} is not in the media vault`);
}

export const VOICE_READ_BACKS: Readonly<Record<string, Confirm>> = {
    pickCharacterVoice: (_a, r) => {
        const d = data(r), e = entity(d.entityId);
        if (!e) return no('the character is not in the Story Bible');
        return e.voice?.id === str(d.voice) ? yes(`${e.name}'s card voice is ${e.voice.id}`) : no(`${e.name}'s card voice reads ${e.voice?.id || 'none'}`);
    },
    previewVoice: async (_a, r) => {
        const d = data(r), e = entity(d.entityId);
        const t = e?.voice?.previews?.find((x) => x.id === str(d.takeId));
        if (!t) return no('the sample is not on the character card');
        return (await inVault(t.mediaKey, 'the sample')) ?? yes(`a ${t.voiceId} sample is on ${e!.name}'s card and in the vault`);
    },
    makeLineRead: async (_a, r) => {
        const d = data(r), p = project();
        const read = p?.lineReads?.find((x) => x.id === str(d.readId));
        if (!p || !read || read.techLineId !== str(d.techLineId)) return no('the read is not on that line');
        const at = findTechLine(p, read.techLineId);
        if (!at || at.line.kind !== 'dialogue') return no('the read\'s line is not a dialogue line');
        if (read.words !== spokenWords(read.lineText)) return no('the words read are not the line\'s spoken words');
        if (read.voiceId !== entity(read.speakerId)?.voice?.id) return no('the read is not in the speaker\'s card voice');
        // the pick BEFORE the step (read from the store by the tool before it ran) must still be the pick; none → this one
        const n = readsOfLine(p, read.techLineId).length, pick = p.lineReadPick?.[read.techLineId], was = str(d.pickBefore);
        if (was ? pick !== was : pick !== read.id) return no(was ? 'the new read replaced the selected read' : 'the line\'s only read is not its selected read');
        // KR3-5: every take of a several-take call is on the line and in the vault
        const more = ((d.readIds as string[] | undefined) ?? []).filter((id) => id !== read.id);
        for (const id of more) {
            const t = p.lineReads?.find((x) => x.id === id);
            if (!t || t.techLineId !== read.techLineId) return no('a take is not on that line');
            const lost = await inVault(t.mediaKey, 'a take');
            if (lost) return lost;
        }
        return (await inVault(read.mediaKey, 'the read')) ?? yes(`${more.length ? `${more.length + 1} takes of the line are` : `read ${n} of the line is`} saved${was ? '; the selected read is unchanged' : ' and selected'}`);
    },
    makeSceneReads: (_a, r) => {
        const d = data(r), p = project(), lines = (d.lines as string[] | undefined) ?? [];
        if (!lines.length) return no('no line was started');
        const lost = lines.filter((id) => !readsInFlight.has(id) && !(p?.lineReads ?? []).some((x) => x.techLineId === id));
        return lost.length ? no(`${plural(lost.length, 'line')} neither reading nor read`) : yes(`${plural(lines.length, 'line')} reading or read`);
    },
    pickLineRead: (_a, r) => {
        const d = data(r);
        return project()?.lineReadPick?.[str(d.techLineId)] === str(d.readId) ? yes('the line\'s selected read is that take') : no('the line\'s selected read is another take');
    },
};
