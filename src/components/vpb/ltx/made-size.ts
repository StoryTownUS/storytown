/* made-size — F-2/F-3 (paid live run 2026-11-23): the asked size vs the MADE file's real pixels, in plain words.
   Pure, no imports — the card run, Finish the film and the AD's makeToolCard all say it the same way. */
export interface MadeSize { w: number; h: number }
export const sizeWords = (z: MadeSize): string => `${z.w} × ${z.h}`;

/** null when nothing was asked or the made file is the asked size; else the plain words of the difference. */
export function sizeMismatch(asked: Record<string, unknown> | undefined, made: MadeSize | undefined, engineName = 'The engine'): string | null {
    const w = Number(asked?.width), h = Number(asked?.height);
    if (!(w > 0 && h > 0)) return null;
    if (!made) return `the made file's size could not be read, so ${w} × ${h} is not confirmed`;
    return made.w === w && made.h === h ? null : `${engineName} made ${sizeWords(made)}, not the ${w} × ${h} asked`;
}
