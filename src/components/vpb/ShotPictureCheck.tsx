/* Shot plan Step 9 (decision 5): the "Check" button on a shot's picture. It asks first (a look is a paid call), then runs THE check
   (lib/shot-picture-check checkShotPicture, the AD's lookAtPicture { shot }) and says what came back. */
import React from 'react';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm } from '@/components/ui/confirm-host';

export default function ShotPictureCheck({ shotId }: { shotId: string }) {
    const [busy, setBusy] = React.useState(false);
    const click = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!(await askConfirm({ title: 'Check the picture', message: 'Your AI brain looks at this picture: who is in it left to right, and which side the doors and windows are. It uses your key.', okLabel: 'Check' }))) return;
        setBusy(true);
        try {
            const r = await (await import('@/lib/shot-picture-check')).checkShotPicture(shotId);
            if (r.ok) appToast.success(r.message, undefined, 'Storyboard');
            else if (r.looked) appToast.warning(r.message, 'Storyboard');
            else appToast.error('The picture was not checked', r.message, 'Storyboard');
        } catch (x) {
            appToast.error('The picture was not checked', x instanceof Error ? x.message : String(x), 'Storyboard');
        } finally { setBusy(false); }
    };
    return <button type="button" className="vpb-desc-tab-link nodrag" data-shot-picture-check={shotId} disabled={busy} title="Look at this picture and compare it with the shot" onClick={(e) => void click(e)}>{busy ? 'Checking…' : 'Check'}</button>;
}
