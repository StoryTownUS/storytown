/* ═══════════════════════════════════════════════════════════════
   t_6b49b1b5 — the 3D set's sharp area (what the Main picture saw) shaded very lightly on a plan SVG.
   No box, no label: one faint polygon with the tooltip "Sharpest part of the 3D set". Blocking + Floor plan.
   The zone comes from props (page → sceneSharpZone); nothing is computed here.
   ═══════════════════════════════════════════════════════════════ */

import { SHARP_ZONE_TITLE, type SharpZone } from '@/lib/set3d/sharp-zone';

export default function SharpZoneShade({ zone }: { zone?: Pick<SharpZone, 'polygon'> | null }) {
    if (!zone || zone.polygon.length < 3) return null;
    return (
        <polygon points={zone.polygon.map((p) => `${p.x},${p.y}`).join(' ')} fill="currentColor" fillOpacity={0.05} stroke="none"
            data-sharp-zone="">
            <title>{SHARP_ZONE_TITLE}</title>
        </polygon>
    );
}
