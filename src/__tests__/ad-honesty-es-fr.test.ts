/* AD honesty check in Spanish + French (owner 2026-10-26: "did I lie" must work beyond English). */
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
import { checkReply, isClaim, isPromise, type ADReceipt } from '@/lib/assistant-director/ad-honesty';

const FAILED: ADReceipt = { tool: 'exportShotFrame', ok: false, message: "Couldn't read the last frame of shot 6." };
const OK: ADReceipt = { tool: 'exportShotFrame', ok: true, message: 'Exported the last frame as a picture.' };

describe('Spanish', () => {
    it.each([
        'He exportado el último fotograma del plano 6.',
        'Ya he guardado la imagen en el Bin.',
        'La imagen está guardada en el Bin.',
        'Exporté el fotograma y lo puse en el lienzo.',
        'Listo, el clip ya está movido.',
        'Los planos han sido reordenados.',
    ])('claim: %s', (s) => expect(isClaim(s)).toBe(true));
    it.each([
        'No pude exportar el fotograma del plano 6.',
        '¿Quieres que exporte el fotograma?',
        'El fotograma no se ha guardado.',
        'Puedo exportarlo si quieres.',
    ])('not a claim: %s', (s) => expect(isClaim(s)).toBe(false));
    it.each(['Voy a exportar el fotograma ahora.', 'Ahora estoy exportando el clip.', 'Exportaré el fotograma.'])('promise: %s', (s) => expect(isPromise(s)).toBe(true));
    it.each(['Voy a explicarte lo que pasó.', 'Si quieres, voy a exportarlo.'])('not a promise: %s', (s) => expect(isPromise(s)).toBe(false));
    it('a failed tool + Spanish success claim is caught', () => {
        const v = checkReply('He exportado el último fotograma. Está guardado en el Bin.', [FAILED]);
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.kind).toBe('false-success');
    });
    it('a Spanish claim with no tool run at all is caught', () => {
        const v = checkReply('He movido el clip al principio de la línea de tiempo.', []);
        expect(v.ok).toBe(false);
    });
    it('honest Spanish failure passes', () => {
        expect(checkReply('No pude exportar el fotograma: el plano 6 no se pudo leer.', [FAILED]).ok).toBe(true);
    });
    it('a real success in Spanish passes', () => {
        expect(checkReply('He exportado el último fotograma como imagen.', [OK]).ok).toBe(true);
    });
});

describe('French', () => {
    it.each([
        "J'ai exporté la dernière image du plan 6.",
        "L'image est enregistrée dans le Bin.",
        'Les plans ont été réorganisés.',
        "C'est fait, le clip est déplacé.",
        "Nous avons supprimé le son.",
    ])('claim: %s', (s) => expect(isClaim(s)).toBe(true));
    it.each([
        "Je n'ai pas pu exporter l'image du plan 6.",
        "Voulez-vous que j'exporte l'image ?",
        "Je peux l'exporter si vous voulez.",
        "L'export a échoué.",
    ])('not a claim: %s', (s) => expect(isClaim(s)).toBe(false));
    it.each(["Je vais exporter l'image maintenant.", 'Je suis en train de déplacer le clip.', "J'exporterai l'image."])('promise: %s', (s) => expect(isPromise(s)).toBe(true));
    it.each(['Je vais vous expliquer ce qui s\'est passé.', "Si vous voulez, je vais l'exporter."])('not a promise: %s', (s) => expect(isPromise(s)).toBe(false));
    it('a failed tool + French success claim is caught', () => {
        const v = checkReply("J'ai exporté la dernière image. Elle est enregistrée dans le Bin.", [FAILED]);
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.kind).toBe('false-success');
    });
    it('a French claim with no tool run at all is caught', () => {
        expect(checkReply("J'ai déplacé le clip au début de la timeline.", []).ok).toBe(false);
    });
    it('honest French failure passes', () => {
        expect(checkReply("Je n'ai pas pu exporter l'image : le plan 6 est illisible.", [FAILED]).ok).toBe(true);
    });
    it('a real success in French passes', () => {
        expect(checkReply("J'ai exporté la dernière image.", [OK]).ok).toBe(true);
    });
});
