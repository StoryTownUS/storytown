/* ═══════════════════════════════════════════════════════════════
   #36.5 — MP4 Dimension Parser (zero dependencies)

   Reads width×height from the tkhd (track header) box in an MP4
   container. Walks the ISO base media file format box tree:
   moov → trak → tkhd → width/height (fixed-point 16.16).

   Only reads the first ~8KB — enough to find the moov atom in
   most files (especially AI-generated ones where moov is at the
   start). Returns null if the container is not MP4 or the boxes
   can't be found.

   No external dependencies. ~30 lines of actual logic.
   ═══════════════════════════════════════════════════════════════ */

/** Parse width×height from an MP4 buffer's tkhd box */
export function parseMp4Dimensions(
    buffer: ArrayBuffer,
): { width: number; height: number } | null {
    const view = new DataView(buffer);
    const len = buffer.byteLength;

    // Walk top-level boxes looking for 'moov'
    let offset = 0;
    while (offset + 8 <= len) {
        const boxSize = view.getUint32(offset);
        const boxType = String.fromCharCode(
            view.getUint8(offset + 4),
            view.getUint8(offset + 5),
            view.getUint8(offset + 6),
            view.getUint8(offset + 7),
        );

        if (boxSize < 8) break; // Invalid box

        if (boxType === 'moov') {
            return findTkhdInContainer(view, offset + 8, offset + boxSize);
        }

        offset += boxSize;
    }

    return null; // No moov box found
}

/** Recursively search for tkhd inside moov → trak */
function findTkhdInContainer(
    view: DataView,
    start: number,
    end: number,
): { width: number; height: number } | null {
    let offset = start;

    while (offset + 8 <= end) {
        const boxSize = view.getUint32(offset);
        const boxType = String.fromCharCode(
            view.getUint8(offset + 4),
            view.getUint8(offset + 5),
            view.getUint8(offset + 6),
            view.getUint8(offset + 7),
        );

        if (boxSize < 8) break;
        const boxEnd = Math.min(offset + boxSize, end);

        if (boxType === 'trak') {
            // Recurse into trak to find tkhd
            const result = findTkhdInContainer(view, offset + 8, boxEnd);
            if (result) return result;
        }

        if (boxType === 'tkhd') {
            return parseTkhd(view, offset + 8, boxEnd);
        }

        offset += boxSize;
    }

    return null;
}

/** Parse width/height from a tkhd box (version 0 or 1) */
function parseTkhd(
    view: DataView,
    start: number,
    end: number,
): { width: number; height: number } | null {
    if (start >= end) return null;

    const version = view.getUint8(start);

    // tkhd layout:
    // version 0: 4 (version+flags) + 4 (creation) + 4 (modification) + 4 (track_id) + 4 (reserved) + 4 (duration) + 8 (reserved) + 2 (layer) + 2 (alt_group) + 2 (volume) + 2 (reserved) + 36 (matrix) + 4 (width) + 4 (height)
    // version 1: 4 (version+flags) + 8 (creation) + 8 (modification) + 4 (track_id) + 4 (reserved) + 8 (duration) + 8 (reserved) + 2 (layer) + 2 (alt_group) + 2 (volume) + 2 (reserved) + 36 (matrix) + 4 (width) + 4 (height)

    let widthOffset: number;
    if (version === 0) {
        // width at offset 76 from box data start
        widthOffset = start + 4 + 4 + 4 + 4 + 4 + 4 + 8 + 2 + 2 + 2 + 2 + 36; // = start + 76
    } else {
        // version 1: width at offset 88 from box data start
        widthOffset = start + 4 + 8 + 8 + 4 + 4 + 8 + 8 + 2 + 2 + 2 + 2 + 36; // = start + 88
    }

    if (widthOffset + 8 > end) return null;

    // Width and height are stored as fixed-point 16.16 values
    const rawWidth = view.getUint32(widthOffset);
    const rawHeight = view.getUint32(widthOffset + 4);

    const width = rawWidth >> 16;   // Integer part of 16.16 fixed-point
    const height = rawHeight >> 16;

    if (width <= 0 || height <= 0 || width > 16384 || height > 16384) {
        return null; // Implausible values
    }

    return { width, height };
}
