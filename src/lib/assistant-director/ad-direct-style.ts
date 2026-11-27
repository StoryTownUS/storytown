/* H-RUN-3 (setDirectorStyle): free text ("Hitchcock-style suspense") was saved as if it were a preset.
   Now: a preset name (or its alias) is used as is; words that NAME one preset ("an intimate drama") map to it
   and the reply says so plainly; anything else is refused with the list. Presets = beat-extractor STYLE_ALIAS_MAP. */
import { STYLE_ALIAS_MAP } from '@/lib/beat-extractor';

export function directingStyleFor(asked: string): { style?: string; message: string } {
    const ids = Object.keys(STYLE_ALIAS_MAP);
    const key = asked.trim().toLowerCase().replace(/[\s_]+/g, '-');
    if (ids.includes(key)) return { style: key, message: `Directing style set to "${key}".` };
    const named = ids.filter((id) => new RegExp(`(^|[^a-z])${id.replace(/-/g, '[- ]')}([^a-z]|$)`, 'i').test(asked));
    if (named.length === 1) {
        return { style: named[0], message: `"${asked}" is not a preset, so I used the preset it names: "${named[0]}". Directing style set to "${named[0]}".` };
    }
    return { message: `"${asked}" is not a directing style preset — nothing changed. Pick one: ${ids.join(', ')}.` };
}
