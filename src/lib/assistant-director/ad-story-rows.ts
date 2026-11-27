/* write-page (2026-11-26): THE finder for a Story → Beats / Story → Treatment row — by its id, its number ("beat 3", "2")
   or words it contains; `says` = words it must contain (a mismatch is refused, the rows listed). No store imports: the
   Write doors (ad-write-doors) and THE lookup (ad-lookup story-beat / treatment-section) both use it. */
const short = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n)}…` : t);
type Row = { id: string; text: string };
export const WHERE = { beat: 'Story → Beats', section: 'Story → Treatment' } as const;

/** THE finder for a beat / treatment section: id, its number, or words it contains; `says` must be in it too. */
export function pickRow<T extends Row>(rows: readonly T[], ref: unknown, what: 'beat' | 'section', says?: unknown): { row: T; n: number } | { error: string; fits?: { row: T; n: number }[] } {
    const r = String(ref ?? '').trim();
    const list = (xs: readonly { b: T; i: number }[]) => xs.slice(0, 12).map(({ b, i }) => `${i + 1} · "${short(b.text || '(empty)', 50)}"`).join('; ');
    const all = rows.map((b, i) => ({ b, i }));
    if (!rows.length) return { error: `There is no ${what} in ${WHERE[what]} yet.` };
    if (!r) return { error: `Say which ${what} (its number or its words). ${WHERE[what]}: ${list(all)}.` };
    let hit: { b: T; i: number } | undefined = all.find(({ b }) => b.id === r);
    if (!hit) {
        const num = r.match(/^(?:beat|section|#)?\s*(\d+)$/i);
        if (num) {
            hit = all[Number(num[1]) - 1];
            if (!hit) return { error: `There is no ${what} ${num[1]} — ${WHERE[what]} has ${rows.length}: ${list(all)}.` };
        } else {
            const w = r.toLowerCase();
            const fits = all.filter(({ b }) => b.text.toLowerCase().includes(w));
            if (!fits.length) return { error: `No ${what} says "${r}". ${WHERE[what]}: ${list(all)}.` };
            if (fits.length > 1) return { error: `"${r}" fits ${fits.length} ${what}s: ${list(fits)}. Say which (its number).`, fits: fits.map(({ b, i }) => ({ row: b, n: i + 1 })) };
            hit = fits[0];
        }
    }
    const s = String(says ?? '').trim();
    if (s && !hit.b.text.toLowerCase().includes(s.toLowerCase())) {
        return { error: `${what[0].toUpperCase()}${what.slice(1)} ${hit.i + 1} reads "${short(hit.b.text, 80)}" — not "${s}". ${WHERE[what]}: ${list(all)}.` };
    }
    return { row: hit.b, n: hit.i + 1 };
}

/** How THE lookup (ad-lookup story-beat / treatment-section) names a row: "Beat 2 (\"Leo pulls the gun.\")". */
export const rowName = (what: 'beat' | 'section', n: number, text: string) => `${what === 'beat' ? 'Beat' : 'Section'} ${n} ("${short(text || '(empty)', 50)}")`;

