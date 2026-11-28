/* Owner 2026-11-27: the dev MCP bridge's capture tools — file naming / NN counter, the run-log line, loud errors. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { runFolderName, nextNumber, captureFile, runLogLine, appendRunLog, startRecorder, appRegion, screenshotPng } from '../../scripts/ad-mcp-capture';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));

describe('capture file names', () => {
    it('run folder: today + slug, a dated name kept, default "run"', () => {
        const now = new Date('2026-11-27T10:00:00Z');
        expect(runFolderName(undefined, now)).toBe('2026-11-27-run');
        expect(runFolderName('Train a LoRA!', now)).toBe('2026-11-27-train-a-lora');
        expect(runFolderName('2026-11-20-orchestra', now)).toBe('2026-11-20-orchestra');
    });

    it('NN counts up across pictures and videos, after whatever is already there', () => {
        const dir = tmp();
        expect(nextNumber(path.join(dir, 'missing'))).toBe(1);
        const a = captureFile(dir, 'Story Bible', 'png'); fs.writeFileSync(a, 'x');
        const b = captureFile(dir, 'make it', 'mp4'); fs.writeFileSync(b, 'x');
        fs.writeFileSync(path.join(dir, 'run-log.md'), '');
        expect(path.basename(a)).toBe('01-story-bible.png');
        expect(path.basename(b)).toBe('02-make-it.mp4');
        fs.writeFileSync(path.join(dir, '09-later.png'), 'x');
        expect(path.basename(captureFile(dir, 'next', 'png'))).toBe('10-next.png');
    });
});

describe('run-log line', () => {
    it('time, step, file, last tool + its note (one line)', () => {
        const line = runLogLine({ time: new Date('2026-11-27T10:00:00Z'), step: 'Open the\nBible', file: '/r/03-bible.png', last: { tool: 'openSection', note: '[studio] openSection done:\nBible' } });
        expect(line).toBe('- 2026-11-27T10:00:00.000Z · step: Open the Bible · 03-bible.png · last tool: openSection — [studio] openSection done: Bible\n');
        expect(runLogLine({ time: new Date(0), file: 'a.png' })).toContain('last tool: (no tool called yet)');
    });

    it('writes a header once, then appends', () => {
        const dir = tmp();
        appendRunLog(dir, 'one\n'); appendRunLog(dir, 'two\n');
        expect(fs.readFileSync(path.join(dir, 'run-log.md'), 'utf8')).toBe(`# Run log — ${path.basename(dir)}\n\none\ntwo\n`);
    });
});

describe('loud errors, never a fake path', () => {
    const fakeSpawn = (act: (c: EventEmitter & { stderr: EventEmitter }) => void) => ((() => {
        const c = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
        setTimeout(() => act(c), 5);
        return c;
    }) as unknown as typeof import('node:child_process').spawn);

    it('no recorder installed', async () => {
        const spawn = fakeSpawn((c) => c.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })));
        await expect(startRecorder('/x/01-a.mp4', '10x10+0+0', spawn, 200)).rejects.toThrow(/No recorder/);
    });

    it('recorder dies right away → its own words', async () => {
        const spawn = fakeSpawn((c) => { c.stderr.emit('data', 'gsr error: bad region'); c.emit('exit', 1); });
        await expect(startRecorder('/x/01-a.mp4', '10x10+0+0', spawn, 200)).rejects.toThrow(/bad region/);
    });

    it('no window for the CDP port / window not on screen', () => {
        const page = { innerWidth: 1896, innerHeight: 900, dpr: 1 };
        const hypr = (ws: number) => (a: string[]) => JSON.stringify(a[0] === 'clients'
            ? [{ pid: 7, at: [12, 38], size: [1896, 1030], workspace: { id: 3 }, monitor: 0 }]
            : [{ id: 0, activeWorkspace: { id: ws }, scale: 1 }]);
        const cmd = () => 'chromium --ozone-platform=wayland --remote-debugging-port=9400\0\0'; // Chromium's real shape: one space-joined string
        expect(() => appRegion(9401, page, hypr(3), cmd)).toThrow(/No window found/);
        expect(() => appRegion(9400, page, hypr(1), cmd)).toThrow(/workspace 3/);
        // on screen: the app area = the bottom innerHeight of the window (bars cropped off)
        expect(appRegion(9400, page, hypr(3), cmd)).toBe('1896x900+12+168');
    });

    it('CDP screenshot with no picture throws', async () => {
        await expect(screenshotPng(async () => ({}))).rejects.toThrow(/no picture/);
    });
});
