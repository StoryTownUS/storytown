/* Job 26 — the storyboard card's Size · Angle · Lens = the Coverage camera.
   The card reads the SAME ShotRow fields (shotFraming, cameraAngle, focalLength) through the SAME rows
   Coverage's camera card shows (lib/coverage/camera-card cameraRows('advanced') — sizes from lining.ts,
   angles from camera-vocabulary CAMERA_ANGLE_OPTIONS, lenses = lens.ts LENS_CHOICES, full frame 18–200mm)
   and writes through the SAME action (components/coverage/camera-actions setShotCamera: one undo step,
   cameraSetBy 'user', a lens change re-follows the cone). Card ↔ Coverage move together. Never a second list. */

import type { ShotRow } from '@/lib/schema';
import { cameraRows, chosenValue, rowChoices, type CameraChoice, type CameraFields } from '@/lib/coverage/camera-card';
import { lensName } from '@/lib/coverage/lens';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { appToast } from '@/hooks/use-app-toast';

export type CardCameraRowId = 'size' | 'angle' | 'lens';
export interface CardCameraRow {
    id: CardCameraRowId;
    label: string;
    choices: CameraChoice[];
    /** The chosen value (null = nothing saved → the default label shows). */
    value: string | null;
    valueLabel: string;
}

const CARD_ORDER: CardCameraRowId[] = ['size', 'angle', 'lens'];

/** The card's three pickers, in card order, for this shot (empty shot = Coverage's defaults). */
export function cardCameraRows(shot: Partial<Pick<ShotRow, 'shotFraming' | 'cameraAngle' | 'focalLength'>> | undefined): CardCameraRow[] {
    const fields = (shot ?? {}) as CameraFields;
    const rows = cameraRows('advanced');
    return CARD_ORDER.map((id) => {
        const row = rows.find((r) => r.id === id)!;
        const choices = rowChoices(row, fields);
        const value = chosenValue(fields, id, 'advanced');
        const valueLabel = (value !== null ? choices.find((c) => c.value === value)?.label : undefined)
            ?? (id === 'lens' ? lensName(null) : value ?? '');
        return { id, label: row.label, choices, value, valueLabel };
    });
}

/** One pick on the card = Coverage's camera action. Loud on failure; true = saved. */
export function pickCardCamera(shotId: string | null | undefined, row: CardCameraRowId, value: string): boolean {
    if (!shotId) {
        appToast.error('Could not change the camera', 'This card has no shot row yet.', 'vpb-shot-card');
        return false;
    }
    try {
        setShotCamera(shotId, { [row]: value });
        return true;
    } catch (e) {
        appToast.error('Could not change the camera', e instanceof Error ? e.message : String(e), 'vpb-shot-card');
        return false;
    }
}
