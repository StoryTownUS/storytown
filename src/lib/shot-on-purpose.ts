/* Shot plan Step 7, decision 10: a shot warning the director broke ON PURPOSE (the shape of coverage/model RuleBreak, kept on
   the shot row). PURE. A mark holds only for the SAME finding: its key is what the warning says (who is missing / extra by id,
   or the two sizes), so a warning whose content changed comes back by itself. Facts (cast-belongs-to-the-scene, film-rules
   CAST_RULE_IDS) and "walked while out of the room" are never marked. */
import type { Framing, ShotOnPurpose, ShotRow } from '@/lib/schema';

export type ShotFinding = ShotOnPurpose['finding'];

const list = (ids: readonly string[]) => [...ids].sort().join(',');
export const frameKey = (a: { missing: readonly string[]; extra: readonly string[] }): string => `missing:${list(a.missing)}|extra:${list(a.extra)}`;
export const sizeKey = (set: Framing, measured: Framing): string => `${set}>${measured}`;

/** The mark on this shot for exactly this finding, if any. */
export const onPurposeOf = (row: Partial<Pick<ShotRow, 'agreementOnPurpose'>>, finding: ShotFinding, key: string): ShotOnPurpose | undefined =>
    row.agreementOnPurpose?.find((m) => m.finding === finding && m.key === key);
