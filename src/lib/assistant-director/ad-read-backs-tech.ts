/** Read-backs (CONFIRMS) for the technical-script tools on Coverage (Step 3, ad-tech-line-tools.ts).
 *  Each reads the SAVED project after the step, BY ID, and compares with what was ASKED — never the tool's own words. */
import type { ShotRow, TechLine } from '@/lib/schema';
import { type Confirm, type ConfirmCtx, yes, no, arg, data, str, project, plural } from './ad-read-back-kit';
import { linesOfShot } from '@/lib/technical-script/tech-lines';

const row = (id: unknown): ShotRow | undefined => project()?.shotRows.find((r) => r.id === str(id));
const linesOf = (sceneId: unknown): TechLine[] => project()?.scenes.find((s) => s.id === str(sceneId))?.techLines ?? [];
const line = (sceneId: unknown, id: unknown) => linesOf(sceneId).find((t) => t.id === str(id));
const addedRows = (ctx: ConfirmCtx | undefined) => (ctx?.changes ?? []).filter((c) => c.key.startsWith('project.shotRows[') && c.before === undefined && /\]$/.test(c.key));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const shootableIds = (sceneId: unknown) => linesOf(sceneId).filter((t) => t.kind !== 'divider').map((t) => t.id);

export const TECH_READ_BACKS: Readonly<Record<string, Confirm>> = {
    newShotOverLines: (_a, r, ctx) => {
        const d = data(r), s = row(d.shotId), asked = (d.lines as string[] | undefined) ?? [];
        if (!s) return no('the new shot is not in the shot list');
        if (!same(linesOfShot(s), asked)) return no(`the shot covers ${plural(linesOfShot(s).length, 'line')}, not the ${asked.length} asked`);
        const n = addedRows(ctx).length;
        if (ctx && n > 1) return no(`${n} shots were added, not one`);
        return yes(`one new shot over ${plural(asked.length, 'line')} (by id)`);
    },
    addInsertOnLine: (_a, r) => {
        const d = data(r), s = row(d.shotId);
        if (!s) return no('the insert is not in the shot list');
        if (!same(linesOfShot(s), [str(d.lineId)])) return no('the insert is not on that one line');
        if (s.shotFraming !== 'INS') return no(`the insert's size is ${s.shotFraming ?? 'none'}, not Insert`);
        const others = (project()?.shotRows ?? []).filter((x) => x.id !== s.id && linesOfShot(x).includes(str(d.lineId))).length;
        return yes(`an Insert on the line${others ? `, beside ${plural(others, 'other shot')} on it` : ''}`);
    },
    mergeShotWithNext: (_a, r) => {
        const d = data(r), s = row(d.shotId);
        if (!s) return no('the merged shot is gone');
        if (!same(linesOfShot(s), (d.lines as string[]) ?? [])) return no('the merged shot does not cover the lines of both');
        return yes(`the shot covers ${plural(linesOfShot(s).length, 'line')}`);
    },
    splitShotAtLine: (_a, r) => {
        const d = data(r), a = row(d.shotId), b = row(d.newShotId);
        if (!a || !b) return no('one of the two shots is not in the shot list');
        if (linesOfShot(b)[0] !== str(d.lineId)) return no('the new shot does not start at that line');
        if (linesOfShot(a).includes(str(d.lineId))) return no('the first shot still covers that line');
        return yes(`two shots: ${plural(linesOfShot(a).length, 'line')} + ${plural(linesOfShot(b).length, 'line')}`);
    },
    editTechLine: (args, r) => {
        const t = line(data(r).sceneId, data(r).lineId);
        const want = arg(args, 'text').replace(/\s+/g, ' ');
        return t && t.text === want ? yes('the line reads the new words') : no(`the line reads "${t?.text ?? '(gone)'}"`);
    },
    splitTechLine: (_a, r) => {
        const d = data(r), ids = linesOf(d.sceneId).map((t) => t.id);
        const i = ids.indexOf(str(d.lineId));
        if (i < 0 || ids[i + 1] !== str(d.newLineId)) return no('the two halves are not side by side in the technical script');
        return yes('two lines where there was one, side by side');
    },
    joinTechLines: (_a, r) => {
        const d = data(r);
        if (!line(d.sceneId, d.lineId)) return no('the joined line is gone');
        if (d.removedLineId && line(d.sceneId, d.removedLineId)) return no('the next line is still there');
        const lost = shootableIds(d.sceneId).filter((id) => !(project()?.shotRows ?? []).some((x) => linesOfShot(x).includes(id)));
        return lost.length ? no(`${plural(lost.length, 'line')} now have no shot`) : yes('one joined line, every line still has a shot');
    },
    setWhoIsOnLine: (_a, r) => {
        const d = data(r), t = line(d.sceneId, d.lineId);
        if (!t) return no('the line is gone');
        if (d.staging !== undefined) {
            const st = JSON.stringify(t.staging?.find((s) => s.who === str(d.personId)) ?? null);
            if (st !== JSON.stringify(d.staging)) return no('where they are on the line is not saved as asked');
        }
        const now = t.presence[str(d.personId)] ?? null;
        if (d.state === undefined) return yes(`saved: ${str(d.words) || 'the line says nothing about them'}`);
        return now === (d.state ?? null) ? yes(`saved: ${now ?? 'not on the line'}`) : no(`the line says ${now ?? 'not on the line'}`);
    },
    removeTechLine: (_a, r) => {
        const d = data(r);
        if (line(d.sceneId, d.lineId)) return no('the line is still in the technical script');
        const gone = ((d.shotIds as string[]) ?? []).filter((id) => !row(id));
        return gone.length ? no(`${plural(gone.length, 'shot')} on it were lost`) : yes('the line is out; its shots are kept');
    },
    rereadScene: (_a, r) => {
        const d = data(r), ids = shootableIds(d.sceneId);
        if (!ids.length) return no('the scene has no technical lines after the re-read');
        const open = ids.filter((id) => !(project()?.shotRows ?? []).some((x) => x.sceneId === str(d.sceneId) && linesOfShot(x).includes(id)));
        return open.length ? no(`${plural(open.length, 'line')} have no shot`) : yes(`${plural(ids.length, 'line')}, each with a shot`);
    },
};
