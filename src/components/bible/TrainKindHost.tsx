'use client';
/** "What do you want to train?" opened from OUTSIDE the page (Settings → Training "+ New LoRA", owner 2026-11-20: it
 *  opened BEHIND the Settings window). Settings closes (like its other links) and the menu opens here, on the page.
 *  Same pattern as ui/confirm-host (askConfirm): a module-level `show` + ONE host mounted outside Settings
 *  ((pipeline)/layout.tsx), and the same z-[2000000] so it sits above every window. */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { TrainKindMenu } from './TrainKindMenu';
import { useCreateProjectLora } from './ProjectLorasPanel';

let show: (() => void) | null = null;
let queued = false;

/** Open the menu on the page (the host shows it as soon as it mounts — never a silent drop). */
export function openTrainKindMenu() {
    if (show) show();
    else queued = true;
}

export function TrainKindHost() {
    const [open, setOpen] = useState(false);
    const create = useCreateProjectLora();
    useEffect(() => {
        show = () => setOpen(true);
        if (queued) { queued = false; setOpen(true); }
        return () => { show = null; };
    }, []);
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="train-menu-window z-[2000000] p-5" data-train-kind-host="">
                <DialogTitle className="sr-only">What do you want to train?</DialogTitle>
                {open && <TrainKindMenu onCancel={() => setOpen(false)}
                    onCreate={async (n, k, a) => { const err = await create(n, k, a); if (!err) setOpen(false); return err; }} />}
            </DialogContent>
        </Dialog>
    );
}
