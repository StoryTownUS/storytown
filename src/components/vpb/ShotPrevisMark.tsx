'use client';

/* previs-3-print (2026-11-30) — the storyboard shot card's small "Previs" mark: shows only when the shot has a printed
   take. Click = play the PICKED take in the Bin's viewer (bin-quicklook-handle, the SAME viewer a double-click opens).
   More than one take → the take pick (StSelect, card-header look) = components/coverage/previs-print-actions
   pickPrevisTake (never deletes a take). Display only: the files are MediaKeys on the shot row. */

import { useProjectStore } from '@/stores/project-store';
import { StSelect } from '@/components/ui/select';
import { appToast } from '@/hooks/use-app-toast';
import { pickedPrevisTake } from '@/lib/set3d/previs-print';
import { openBinQuickLook } from './bin-quicklook-handle';
import './shot-previs-mark.css';

export default function ShotPrevisMark({ shotId }: { shotId: string }) {
    const takes = useProjectStore((s) => s.project?.shotRows.find((r) => r.id === shotId)?.previsTakes);
    const pickedN = useProjectStore((s) => pickedPrevisTake(s.project?.shotRows.find((r) => r.id === shotId))?.n);
    const picked = takes?.find((t) => t.n === pickedN);
    if (!takes?.length || !picked) return null;
    const play = (e: React.MouseEvent) => {
        e.stopPropagation();
        try { openBinQuickLook(picked.previsAssetId); } catch (err) {
            appToast.error('The previs did not open.', err instanceof Error ? err.message : String(err), 'Previs');
        }
    };
    const pick = async (n: number) => {
        try { const { pickPrevisTake } = await import('@/components/coverage/previs-print-actions'); appToast.success(pickPrevisTake(shotId, n)); } catch (err) {
            appToast.error('The previs take was not picked.', err instanceof Error ? err.message : String(err), 'Previs');
        }
    };
    return (
        <span className="vpb-previs-mark" data-shot-previs={picked.n} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="vpb-previs-mark__play" onClick={play} title={`Play Previs ${picked.shotName} · take ${picked.n}`}>▶ Previs</button>
            {takes.length > 1 && (
                <StSelect variant="text" value={picked.n} onChange={(e) => void pick(Number(e.target.value))} aria-label="Previs take" data-shot-previs-pick="">
                    {[...takes].sort((a, b) => b.n - a.n).map((t) => <option key={t.n} value={t.n}>take {t.n}</option>)}
                </StSelect>
            )}
        </span>
    );
}
