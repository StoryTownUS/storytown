"use client";

/**
 * askConfirm — StoryTown's own yes/no box. Replaces the browser's window.confirm.
 *
 * Why: window.confirm is the grey "localhost:3000 says…" box. It looks foreign AND it FREEZES the
 * whole page (nothing renders, the AD stops, test drivers hang) until someone clicks.
 * (Live 2026-10-26: "Clear this conversation?" froze the test browser.)
 *
 *   if (!(await askConfirm({ message: 'Delete this image?', okLabel: 'Delete', danger: true }))) return;
 *
 * askText — the same box with one text field (replaces window.prompt): resolves the typed words, or null on Cancel.
 *
 *   const d = await askText({ message: 'Direction for Scene 1', placeholder: 'e.g. …', okLabel: 'Add' });
 *
 * One <ConfirmHost/> is mounted in app/layout.tsx. Escape / Cancel / clicking outside = false.
 * Errors that used window.alert → toast.error from sonner (already mounted), never a silent drop.
 */
import * as React from "react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "./alert-dialog";

export interface ConfirmOptions {
	/** The question, plain words. */
	message: string;
	/** Optional short title above the message. */
	title?: string;
	/** Label of the yes button (default "OK"). Use the verb: "Delete", "Clear", "Sign out". */
	okLabel?: string;
	cancelLabel?: string;
	/** Red yes button for actions that destroy something. */
	danger?: boolean;
	/** Optional quiet line under the question (e.g. a film joke on Sign out). */
	aside?: string;
}

interface Pending extends ConfirmOptions {
	resolve: (yes: boolean, text: string) => void;
	/** Set = the box shows a text field (askText). */
	input?: { placeholder?: string; value?: string };
}

let show: ((p: Pending) => void) | null = null;
const queue: Pending[] = [];

/** Ask the user yes/no in StoryTown's own box. Resolves true only on an explicit yes. */
export function askConfirm(opts: ConfirmOptions | string): Promise<boolean> {
	const o = typeof opts === "string" ? { message: opts } : opts;
	return new Promise<boolean>((resolve) => enqueue({ ...o, resolve: (yes) => resolve(yes) }));
}

/** Ask for one line of text in the same box. Resolves the words (trimmed), or null on Cancel / Escape / outside click. */
export function askText(opts: ConfirmOptions & { placeholder?: string; value?: string }): Promise<string | null> {
	const { placeholder, value, ...o } = opts;
	return new Promise((resolve) => enqueue({ ...o, input: { placeholder, value }, resolve: (yes, text) => resolve(yes ? text.trim() : null) }));
}

function enqueue(p: Pending) {
	if (show) show(p);
	else queue.push(p); // host not mounted yet — shown as soon as it mounts, never auto-answered
}

export function ConfirmHost() {
	const [items, setItems] = React.useState<Pending[]>([]);
	React.useEffect(() => {
		show = (p) => setItems((cur) => [...cur, p]);
		if (queue.length) setItems((cur) => [...cur, ...queue.splice(0)]);
		return () => { show = null; };
	}, []);
	const current = items[0];
	const [text, setText] = React.useState("");
	React.useEffect(() => { setText(current?.input?.value ?? ""); }, [current]);
	const answer = (yes: boolean) => {
		if (!current) return;
		current.resolve(yes, text);
		setItems((cur) => cur.slice(1));
	};
	/* TRAP: the app's ask box must sit above EVERY window (Bible Details z 2000, some panels 999999).
	   At the default z-50 it opened hidden behind the card window and the owner couldn't read it. */
	return (
		<AlertDialog open={!!current} onOpenChange={(open) => { if (!open) answer(false); }}>
			{current && (
				<AlertDialogContent data-testid="st-confirm" className="z-[2000000]" overlayClassName="z-[1999999]">
					<AlertDialogHeader>
						{current.title ? <AlertDialogTitle>{current.title}</AlertDialogTitle> : <AlertDialogTitle className="sr-only">Confirm</AlertDialogTitle>}
						{/* Long messages (owner 2026-11-20: the 3 caption previews ran off the screen, buttons unreachable): keep the
						    message's own line breaks and scroll INSIDE the box, so the buttons always stay on screen. */}
						<AlertDialogDescription style={{ whiteSpace: "pre-line", maxHeight: "60vh", overflowY: "auto", paddingRight: 6 }}>{current.message}</AlertDialogDescription>
						{current.aside && <p className="st-alert-aside">{current.aside}</p>}
						{current.input && (
							<input autoFocus aria-label={current.title ?? current.message} className="st-alert-input" value={text}
								placeholder={current.input.placeholder} onChange={(e) => setText(e.target.value)}
								onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); answer(true); } }} />
						)}
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel onClick={() => answer(false)}>{current.cancelLabel ?? "Cancel"}</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => answer(true)}
							className={current.danger ? "bg-red-600 text-white hover:bg-red-700" : "st-alert-ok"}
						>
							{current.okLabel ?? "OK"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			)}
		</AlertDialog>
	);
}
