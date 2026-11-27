/**
 * GET /api/visual-pack
 *
 * Scans the public/visual-pack/ directory for available reference images.
 * Returns a JSON index mapping folder names to image URL arrays.
 *
 * This route reads the filesystem — only works when running locally.
 */

import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

const VISUAL_PACK_DIR = path.join(process.cwd(), 'public', 'visual-pack');
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

export async function GET() {
    try {
        if (!fs.existsSync(VISUAL_PACK_DIR)) {
            return NextResponse.json({ assets: {} });
        }

        const assets: Record<string, string[]> = {};

        // Read all subdirectories
        const entries = fs.readdirSync(VISUAL_PACK_DIR, { withFileTypes: true });

        for (const entry of entries) {
            if (!entry.isDirectory()) continue;

            const folderPath = path.join(VISUAL_PACK_DIR, entry.name);
            const files = fs.readdirSync(folderPath);

            const images = files
                .filter((file) => {
                    const ext = path.extname(file).toLowerCase();
                    return IMAGE_EXTENSIONS.has(ext);
                })
                .map((file) => `/visual-pack/${entry.name}/${file}`);

            if (images.length > 0) {
                assets[entry.name] = images;
            }
        }

        // Count total images
        const totalImages = Object.values(assets).reduce((sum, arr) => sum + arr.length, 0);
        const categoryCount = Object.keys(assets).length;

        return NextResponse.json({
            assets,
            totalImages,
            categoryCount,
        });
    } catch (error) {
        console.error('Visual pack scan error:', error);
        return NextResponse.json(
            { error: 'Failed to scan visual pack directory', assets: {} },
            { status: 500 },
        );
    }
}
