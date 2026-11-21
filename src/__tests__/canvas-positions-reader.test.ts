/* ═══════════════════════════════════════════════════════════════
   Canvas card-positions READ door (t_057366aa). The AD's "Arrange the
   canvas" was unverifiable because nothing could read where the cards sit.
   `readCanvasPositions()` is that reader: the canvas registers it while
   mounted and nulls it on unmount, so `null` = "Muybridge isn't mounted"
   (the caller says so, never a guessed position).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, afterEach } from 'vitest';
import {
    registerCanvasPositionsReader,
    readCanvasPositions,
} from '@/components/vpb/ltx/muybridge-handle';

afterEach(() => {
    registerCanvasPositionsReader(null);
});

describe('readCanvasPositions — the canvas positions door', () => {
    it('returns null when nothing is registered (Muybridge not mounted)', () => {
        registerCanvasPositionsReader(null);
        expect(readCanvasPositions()).toBeNull();
    });

    it('returns the registered list once the canvas registers', () => {
        registerCanvasPositionsReader(() => [{ id: 'a', x: 1, y: 2 }]);
        expect(readCanvasPositions()).toEqual([{ id: 'a', x: 1, y: 2 }]);
    });

    it('returns null again after the canvas unregisters', () => {
        registerCanvasPositionsReader(() => [{ id: 'a', x: 1, y: 2 }]);
        expect(readCanvasPositions()).not.toBeNull();
        registerCanvasPositionsReader(null);
        expect(readCanvasPositions()).toBeNull();
    });

    it('reads through to the live function (never a cached copy)', () => {
        let list = [{ id: 'a', x: 0, y: 0 }];
        registerCanvasPositionsReader(() => list);
        expect(readCanvasPositions()).toEqual([{ id: 'a', x: 0, y: 0 }]);
        list = [{ id: 'a', x: 100, y: 50 }];
        expect(readCanvasPositions()).toEqual([{ id: 'a', x: 100, y: 50 }]);
    });
});
