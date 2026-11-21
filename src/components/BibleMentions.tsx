'use client';
/* ═══════════════════════════════════════════════════════════════
   BibleMentions — the ONE "@" autocomplete for every prompt box.

   useMentionMenu   — the list itself (type "@" → filter → ↑/↓ + Enter/Tab or click picks,
                      Esc closes ONLY the list — the key never reaches the canvas/timeline).
                      The Storyboard shot card (VpbShotCard) and every Muybridge box use it.
   useBibleMentionBox — a Muybridge prompt box: the list = the Story Bible's characters /
                      locations / props (by id, picture thumbnail), a pick saves a
                      MentionLink { id, text } (lib/bible-mentions), and `sends` shows what
                      the words will send BEFORE anything is spent + a plain warning for an
                      "@Name" that names nothing.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import ReactDOM from 'react-dom';
import './bible-mentions.css';
import type { BibleEntity } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { MENTION_KINDS, keepLinks, mentionsIn, missingWarning, type MentionLink } from '@/lib/bible-mentions';

export interface MentionItem {
    /** unique in the list */
    key: string;
    type: 'character' | 'location' | 'object';
    /** written after "@" */
    label: string;
    /** shown in the list (defaults to label) */
    displayLabel?: string;
    /** picture thumbnail URL */
    thumb?: string;
    entityId?: string;
}

type Field = HTMLInputElement | HTMLTextAreaElement;
const ICON: Record<MentionItem['type'], string> = { character: '👤', location: '📍', object: '📦' };
const KIND: Record<MentionItem['type'], string> = { character: 'character', location: 'location', object: 'prop' };

/** Stop a key at this field: React parents AND document listeners (React Flow's own). */
function stopKey(e: React.KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation?.();
}

export function useMentionMenu<T extends MentionItem>(opts: {
    items: T[];
    value: string;
    setValue: (next: string) => void;
    onPick?: (item: T, next: string) => void;
}) {
    const { items, value, setValue, onPick } = opts;
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState('');
    const [active, setActive] = React.useState(0);
    const [rect, setRect] = React.useState<{ top: number; left: number; width: number } | null>(null);
    const startRef = React.useRef(-1);

    const filtered = React.useMemo(
        () => (open ? items.filter(a => a.label.toLowerCase().includes(query.toLowerCase())) : []),
        [open, items, query],
    );

    /** Call from the field's onChange (after the value is set): opens / filters / closes the list. */
    const track = React.useCallback((el: Field) => {
        const before = el.value.slice(0, el.selectionStart ?? el.value.length);
        const at = before.lastIndexOf('@');
        const q = at === -1 ? ' ' : before.slice(at + 1);
        // the query is one word (same rule the Storyboard card always had)
        if (at === -1 || q.includes(' ') || q.includes('\n')) { setOpen(false); return; }
        startRef.current = at;
        setQuery(q);
        setActive(0);
        setOpen(true);
        const r = el.getBoundingClientRect();
        setRect({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 220) });
    }, []);

    const close = React.useCallback(() => setOpen(false), []);

    const pick = (item: T) => {
        const s = startRef.current;
        const next = s !== -1
            ? `${value.slice(0, s)}@${item.label} ${value.slice(s + 1 + query.length)}`
            : `${value}@${item.label} `;
        setValue(next);
        setOpen(false);
        onPick?.(item, next);
    };

    /** Call first in the field's onKeyDown; true = the list used the key (stop there). */
    const onKeyDown = (e: React.KeyboardEvent): boolean => {
        if (!open) return false;
        if (e.key === 'Escape') { stopKey(e); setOpen(false); return true; }
        if (!filtered.length) return false;
        if (e.key === 'ArrowDown') { stopKey(e); setActive(i => (i + 1) % filtered.length); return true; }
        if (e.key === 'ArrowUp') { stopKey(e); setActive(i => (i - 1 + filtered.length) % filtered.length); return true; }
        if (e.key === 'Enter' || e.key === 'Tab') { stopKey(e); pick(filtered[Math.min(active, filtered.length - 1)]); return true; }
        return false;
    };

    const menu = typeof window !== 'undefined' && open && filtered.length > 0 && rect
        ? ReactDOM.createPortal(
            <div className="bm-menu st-ctx" role="listbox" aria-label="Story Bible" style={{ top: rect.top, left: rect.left, width: rect.width }}>
                {filtered.map((a, i) => (
                    <button
                        key={a.key}
                        type="button"
                        role="option"
                        aria-selected={i === active}
                        className={`bm-item${i === active ? ' is-active' : ''}`}
                        onMouseDown={(e) => { e.preventDefault(); pick(a); }}
                        onMouseEnter={() => setActive(i)}
                    >
                        {a.thumb
                            ? <img className="bm-thumb" src={a.thumb} alt="" />
                            : <span className="bm-thumb bm-thumb--none">{ICON[a.type]}</span>}
                        <span className="bm-name">{a.displayLabel || a.label}</span>
                        <span className="bm-kind">{KIND[a.type]}</span>
                    </button>
                ))}
            </div>,
            document.body,
        )
        : null;

    return { open, filtered, track, onKeyDown, close, menu };
}

const NO_ENTITIES: BibleEntity[] = [];

/** The Story Bible entries the @ list offers, each with its saved picture (resolved by MediaKey). */
export function useBibleMentionItems(): MentionItem[] {
    const entities = useProjectStore(s => s.project?.bibleEntities ?? NO_ENTITIES);
    const pool = React.useMemo(() => entities.filter(e => MENTION_KINDS.includes(e.type)), [entities]);
    const [thumbs, setThumbs] = React.useState<Map<string, string>>(new Map());
    const keys = pool.map(e => e.media?.imageRef).filter((k): k is string => !!k);
    const sig = keys.join('|');
    React.useEffect(() => {
        if (!keys.length) return;
        let alive = true;
        import('@/lib/media-url-cache')
            .then(({ resolveMediaUrls }) => resolveMediaUrls(keys))
            .then(m => { if (alive) setThumbs(m); })
            .catch(err => console.warn('[bible-mentions] thumbnails could not be read', err));
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sig]);
    return React.useMemo(() => pool.map(e => ({
        key: e.id,
        entityId: e.id,
        type: e.type as MentionItem['type'],
        label: e.name,
        thumb: (e.media?.imageRef && thumbs.get(e.media.imageRef)) || (e.imageUrl && !e.imageUrl.startsWith('blob:') ? e.imageUrl : undefined),
    })), [pool, thumbs]);
}

/**
 * A Muybridge prompt box. `links` = the box's saved picks (omit for a box with nowhere to
 * keep them — its "@Name"s then resolve by name, like the AD's words). `note` says how the
 * names reach the model in THIS box (reference pictures / words).
 */
export function useBibleMentionBox(opts: {
    value: string;
    setValue: (next: string) => void;
    links?: MentionLink[];
    setLinks?: (next: MentionLink[]) => void;
    note?: string;
}) {
    const { value, setValue, links, setLinks, note } = opts;
    const items = useBibleMentionItems();
    const entities = useProjectStore(s => s.project?.bibleEntities ?? NO_ENTITIES);
    const m = useMentionMenu({
        items, value, setValue,
        onPick: (item, next) => {
            if (!setLinks || !item.entityId) return;
            setLinks([...keepLinks(next, links).filter(l => l.text !== item.label), { id: item.entityId, text: item.label }]);
        },
    });
    const { found, missing } = React.useMemo(() => mentionsIn(value, links, entities), [value, links, entities]);
    const thumbOf = (id: string) => items.find(i => i.entityId === id)?.thumb;

    const onChange = (e: React.ChangeEvent<Field>) => {
        const next = e.target.value;
        setValue(next);
        if (setLinks && links?.length) {
            const kept = keepLinks(next, links);
            if (kept.length !== links.length) setLinks(kept);
        }
        m.track(e.target);
    };

    const sends = (found.length > 0 || missing.length > 0) ? (
        <div className="bm-sends nodrag" data-testid="bible-mention-sends">
            {found.length > 0 && (
                <div className="bm-sends__row">
                    <span className="bm-sends__k">Story Bible{note ? ` — ${note}` : ''}:</span>
                    {found.map(({ entity }) => (
                        <span key={entity.id} className="bm-chip" title={entity.name}>
                            {thumbOf(entity.id) ? <img src={thumbOf(entity.id)} alt="" /> : <span>{ICON[entity.type as MentionItem['type']] ?? '•'}</span>}
                            {entity.name}
                        </span>
                    ))}
                </div>
            )}
            {missing.map(n => <div key={n} className="bm-sends__warn" role="alert">{missingWarning(n)}</div>)}
        </div>
    ) : null;

    return { onChange, onKeyDown: m.onKeyDown, onBlur: () => window.setTimeout(m.close, 150), menu: m.menu, sends, found, missing };
}
