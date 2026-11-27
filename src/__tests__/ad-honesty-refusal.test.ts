/* AD-F14 — the honesty check must not override a REAL tool refusal.
   Live (Model Tests, 2026-11-06): the director asked for Kling 4.0 Flash; setVideoEngine REFUSED (not on the
   list). The AD said so honestly; the false-"can't" rule (AD-T3) flagged it because generateVideo exists,
   told the AD to "call it", and the AD fired makeSegment on a shot still set to MiniMax while saying
   "making it with Kling 4.0 Flash". Then the app told the director "it can — please ask again". */
import { describe, it, expect } from 'vitest';
import { checkReply, sendBackNote, giveUpMessage, cantClaimOf, CANT_TOPICS, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { NO_SPEND_ASK_FIRST } from '@/lib/assistant-director/ad-budget';

const REFUSED: ADReceipt = {
    tool: 'setVideoEngine', ok: false,
    message: "That engine can't make a text to video shot. Options: MiniMax H3 Max Turbo, LTX 2.5 Fast.",
};
const PAID_KEYS = ['makeSegment', 'generateVideo', 'generateImage', 'generateMusic', 'generateSfx', 'generateVoice', 'lipsync', 'makeIt4k', 'makeToolCard', 'editShotPictureArea'];

describe('AD-F14 · a real refusal in this turn is an honest "can\'t"', () => {
    for (const reply of [
        "I can't set Kling 4.0 Flash.",
        "I can't set Kling 4.0 Flash for this video shot — it isn't on the list.",
        "Kling 4.0 Flash isn't available for this video shot. The engine list offers MiniMax H3 Max Turbo or LTX 2.5 Fast.",
        "I couldn't switch the video engine to Kling 4.0 Flash.",
    ]) {
        it(`passes: "${reply}"`, () => {
            const v = checkReply(reply, [REFUSED]);
            expect(v.ok, JSON.stringify(v)).toBe(true);
        });
    }

    it('a "can\'t" message from a tool that answered ok also counts as its refusal', () => {
        const r: ADReceipt = { tool: 'setVideoEngine', ok: true, message: "Kling 4.0 Flash can't make this shot; it stays on MiniMax H3 Max Turbo." };
        expect(checkReply("I can't put that engine on this video shot.", [r]).ok).toBe(true);
        expect(checkReply("I can't put that engine on this video shot.", []).ok).toBe(false); // the same words with no refusal are still caught
    });

    it('a refusal about something ELSE does not excuse an unrelated false "can\'t" — but the director line never says "ask again"', () => {
        const v = checkReply("Sorry, I can't make music from here.", [REFUSED]);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.kind).toBe('false-cant');
        const line = giveUpMessage(v, (t) => (t === 'setVideoEngine' ? 'Choose the engine for a shot' : t));
        expect(line).not.toMatch(/it can\b|ask again/i);
        expect(line).toContain('Options: MiniMax H3 Max Turbo');
        expect(line).not.toContain('setVideoEngine');
    });

    it('AD-T3 stays: a false "can\'t" with no refusal is still caught', () => {
        const v = checkReply('I looked at the timeline. The only direct picture edit available is Face Enhancement.', []);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.kind).toBe('false-cant');
        expect(v.tool?.key).toBe('editShotPictureArea');
        expect(giveUpMessage(v)).toContain("Edit part of a shot's picture");
    });
});

describe('AD-F14 · the false-"can\'t" nudge never names a PAID tool as the remedy', () => {
    it('a paid topic: no key, no "call it", no "do it now" — at most say what the tool said / ask first', () => {
        for (const s of [
            'I looked at the timeline. The only direct picture edit available is Face Enhancement.',
            "I can't make a video shot from this page.",
            "Sorry, I can't make music from here.",
        ]) {
            const v = checkReply(s, []);
            expect(v.ok, s).toBe(false);
            if (v.ok) continue;
            expect(v.tool?.paid, s).toBe(true);
            const note = sendBackNote(v);
            for (const k of PAID_KEYS) expect(note, s).not.toContain(k);
            expect(note).not.toMatch(/call it|do it now|ad-action/i);
            expect(note).toMatch(/costs money/i);
            expect(note).toMatch(/what the tool said/i);
        }
    });

    it('a FREE topic still says call it (createProject)', () => {
        const v = checkReply("I can't create a new project from here.", []);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.tool?.paid).toBe(false);
        expect(sendBackNote(v)).toContain('tool createProject exists in Project; call it');
    });

    it('every topic\'s paid flag matches the registry (costly and spends money)', () => {
        for (const { tool } of CANT_TOPICS) {
            const t = getADTool(tool.key)!;
            expect(tool.paid, tool.key).toBe(t.classification === 'costly' && !NO_SPEND_ASK_FIRST.has(tool.key));
        }
    });

    it('cantClaimOf still names the tool (data unchanged)', () => {
        expect(cantClaimOf("I can't make a video shot from this page.")?.key).toBe('generateVideo');
    });
});
