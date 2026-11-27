"use client";

import * as React from "react";
import { Select as SelectPrimitive } from "radix-ui";
import { Check } from "lucide-react";
import { ArrowUpIcon, ArrowDownIcon } from "@hugeicons/core-free-icons";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/utils/ui";
import { HugeiconsIcon } from "@hugeicons/react";

const Select = SelectPrimitive.Root;

const SelectGroup = SelectPrimitive.Group;

const SelectValue = SelectPrimitive.Value;

const selectItemVariants = cva(
	"st-ctx-item relative flex cursor-pointer select-none items-center gap-1.5 px-2 py-1 outline-hidden data-disabled:pointer-events-none [&>svg]:size-4 [&>svg]:shrink-0",
	{
		variants: {
			variant: {
				default: "",
				destructive:
					"text-destructive data-[highlighted]:bg-destructive/5 data-[highlighted]:text-destructive",
			},
		},
		defaultVariants: {
			variant: "default",
		},
	},
);

const selectTriggerVariants = cva(
	"border-border ring-offset-background placeholder:text-muted-foreground flex h-7 w-auto cursor-pointer items-center justify-between gap-1 rounded-md border px-2.5 text-sm whitespace-nowrap transition-none focus:border-primary focus:ring-0 focus:ring-primary/10 focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
	{
		variants: {
			variant: {
				default: "bg-accent",
				outline: "bg-background hover:bg-accent/50",
			},
			size: {
				default: "",
				sm: "",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

const SelectTrigger = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.Trigger>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> &
		VariantProps<typeof selectTriggerVariants> & {
			icon?: React.ReactNode;
		}
>(({ className, children, icon, variant, size, ...props }, ref) => (
	<SelectPrimitive.Trigger
		ref={ref}
		className={cn(selectTriggerVariants({ variant, size }), className)}
		{...props}
	>
		<div className="flex items-center gap-1.5">
			{icon && (
				<span className="text-muted-foreground [&_svg]:size-3.5 shrink-0">
					{icon}
				</span>
			)}
			{children}
		</div>
		<SelectPrimitive.Icon asChild>
			<HugeiconsIcon icon={ArrowDownIcon} className="size-4" />
		</SelectPrimitive.Icon>
	</SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
	<SelectPrimitive.ScrollUpButton
		ref={ref}
		className={cn(
			"flex cursor-default items-center justify-center py-1",
			className,
		)}
		{...props}
	>
		<HugeiconsIcon icon={ArrowUpIcon} className="size-4" />
	</SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
	<SelectPrimitive.ScrollDownButton
		ref={ref}
		className={cn(
			"flex cursor-default items-center justify-center py-1",
			className,
		)}
		{...props}
	>
		<HugeiconsIcon icon={ArrowDownIcon} className="size-4" />
	</SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName =
	SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.Content>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", ...props }, ref) => (
	<SelectPrimitive.Portal>
		<SelectPrimitive.Content
			ref={ref}
			className={cn(
				"st-ctx z-50 max-h-(--radix-select-content-available-height) min-w-32 overflow-hidden p-1",
				className,
			)}
			position={position}
			onCloseAutoFocus={(e) => {
				e.preventDefault();
				e.stopPropagation();
			}}
			{...props}
		>
			<SelectScrollUpButton />
			<SelectPrimitive.Viewport
				className={cn(
					position === "popper" &&
						"h-(--radix-select-trigger-height) w-full min-w-(--radix-select-trigger-width)",
				)}
			>
				{children}
			</SelectPrimitive.Viewport>
			<SelectScrollDownButton />
		</SelectPrimitive.Content>
	</SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.Label>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
	<SelectPrimitive.Label
		ref={ref}
		className={cn(
			"px-2 pb-1 pt-0.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground",
			className,
		)}
		{...props}
	/>
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.Item>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> & {
		variant?: VariantProps<typeof selectItemVariants>["variant"];
	}
>(({ className, children, variant = "default", ...props }, ref) => (
	<SelectPrimitive.Item
		ref={ref}
		className={cn(selectItemVariants({ variant }), "pl-6 pr-2", className)}
		{...props}
	>
		<span className="absolute left-1.5 flex size-3.5 items-center justify-center">
			<SelectPrimitive.ItemIndicator>
				<Check className="size-3.5" />
			</SelectPrimitive.ItemIndicator>
		</span>
		<SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
	</SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
	React.ElementRef<typeof SelectPrimitive.Separator>,
	React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
	<SelectPrimitive.Separator
		ref={ref}
		className={cn("bg-border mx-1 my-1 h-px", className)}
		{...props}
	/>
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

/* ═══ StSelect — THE drop-down of the app (owner GO 2026-11-14: "once we change one menu visually, all of the menus
   should change"). Same shape as a native <select> so a call site keeps its value / onChange / disabled / <option> /
   <optgroup> as they were: `e.target.value` is the picked option's value (identity by value, never by index).
   The look lives ONLY in st-design.css (".st-select" trigger + ".st-ctx" menu block): a call site's className is for
   layout (width / margin / flex), never colour, corners or font — `one-menu-look-lock.test.ts` enforces it.
   A disabled <option> keeps its reason: its `title` shows as a second line under the label. ═══ */

export type StSelectChange = { target: { value: string }; currentTarget: { value: string } };
type StOpt = { kind: "opt"; value: string; label: React.ReactNode; text: string; disabled: boolean; title?: string; data: Record<string, unknown> };
type StGroup = { kind: "group"; label: string; opts: StOpt[] };

/** Radix can't hold an empty value, so '' rides as a sentinel and comes back as ''. */
const ST_EMPTY = "__st_empty__";
const toItem = (v: string) => (v === "" ? ST_EMPTY : v);
const fromItem = (v: string) => (v === ST_EMPTY ? "" : v);

function textOf(n: React.ReactNode): string {
	if (n == null || typeof n === "boolean") return "";
	if (typeof n === "string" || typeof n === "number") return String(n);
	if (Array.isArray(n)) return n.map(textOf).join("");
	if (React.isValidElement<{ children?: React.ReactNode }>(n)) return textOf(n.props.children);
	return "";
}

type OptProps = { value?: string | number; disabled?: boolean; title?: string; children?: React.ReactNode; label?: string };
/** Read <option>/<optgroup> children (through arrays and fragments) into a plain list. */
export function readStOptions(children: React.ReactNode): Array<StOpt | StGroup> {
	const out: Array<StOpt | StGroup> = [];
	const walk = (n: React.ReactNode, into: Array<StOpt | StGroup>) => {
		React.Children.forEach(n, (c) => {
			if (!React.isValidElement<OptProps>(c)) return;
			if (c.type === React.Fragment) return walk(c.props.children, into);
			if (c.type === "option") {
				const text = textOf(c.props.children);
				const data = Object.fromEntries(Object.entries(c.props).filter(([k]) => k.startsWith("data-"))); // probes / tests keep their hooks
				into.push({ kind: "opt", value: c.props.value == null ? text : String(c.props.value), label: c.props.children, text, disabled: !!c.props.disabled, title: c.props.title, data });
			} else if (c.type === "optgroup") {
				const g: StGroup = { kind: "group", label: c.props.label ?? "", opts: [] };
				walk(c.props.children, g.opts as Array<StOpt | StGroup>);
				into.push(g);
			}
		});
	};
	walk(children, out);
	return out;
}

/** The only style a call site may give the button: where it sits and how wide it is (never colour / corners / font). */
export type StSelectLayout = Pick<React.CSSProperties, "width" | "minWidth" | "maxWidth" | "flex" | "flexShrink" | "flexGrow"
	| "alignSelf" | "margin" | "marginTop" | "marginBottom" | "marginLeft" | "marginRight" | "gridColumn">;

export interface StSelectProps {
	value?: string | number;
	defaultValue?: string | number;
	onChange?: (e: StSelectChange) => void;
	disabled?: boolean;
	/** "field" (default) = the boxed form field; "text" = a card-header pick: plain words + ▾, no box (owner v1.97).
	 *  Both looks are the one block in st-design.css; the opened list is the same. */
	variant?: "field" | "text";
	/** layout only (width / margin / flex) — the look is the one block in st-design.css */
	className?: string;
	style?: StSelectLayout;
	id?: string;
	title?: string;
	children?: React.ReactNode;
	"aria-label"?: string;
	[data: `data-${string}`]: string | number | boolean | undefined;
}

export function StSelect({ value, defaultValue, onChange, disabled, variant = "field", className, children, ...rest }: StSelectProps) {
	const [inner, setInner] = React.useState(defaultValue == null ? "" : String(defaultValue));
	const cur = value == null ? inner : String(value);
	const list = readStOptions(children);
	const flat = list.flatMap((x) => (x.kind === "group" ? x.opts : [x]));
	// A value no option holds shows the first option, as a native <select> does.
	const shown = flat.find((o) => o.value === cur) ?? flat[0];
	const stop = (e: React.SyntheticEvent) => e.stopPropagation(); // never selects / drags the card under it
	const item = (o: StOpt) => (
		<SelectPrimitive.Item key={`o:${o.value}`} {...o.data} value={toItem(o.value)} disabled={o.disabled} data-st-value={o.value}
			title={o.disabled ? undefined : o.title} className="st-ctx-item st-select-row">
			<SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
			{o.disabled && o.title && !o.text.includes(o.title) && <span className="st-select-why">{o.title}</span>}
		</SelectPrimitive.Item>
	);
	return (
		<SelectPrimitive.Root value={toItem(cur)} disabled={disabled}
			onValueChange={(v) => { const val = fromItem(v); if (value == null) setInner(val); onChange?.({ target: { value: val }, currentTarget: { value: val } }); }}>
			<SelectPrimitive.Trigger {...rest} data-value={cur} className={cn("st-select nodrag nopan nowheel", variant === "text" && "st-select--text", className)}
				onPointerDown={stop} onMouseDown={stop} onDoubleClick={stop}>
				<span className="st-select-value"><SelectPrimitive.Value>{shown?.label}</SelectPrimitive.Value></span>
				<SelectPrimitive.Icon asChild><HugeiconsIcon icon={ArrowDownIcon} className="st-select-chev" /></SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal>
				<SelectPrimitive.Content position="popper" side="bottom" align="start" sideOffset={4} collisionPadding={8}
					className="st-ctx st-select-menu" onPointerDown={stop} onMouseDown={stop} onWheel={stop} onDoubleClick={stop}>
					<SelectScrollUpButton />
					<SelectPrimitive.Viewport>
						{list.map((x, i) => x.kind === "opt" ? item(x) : (
							<SelectPrimitive.Group key={`g:${i}:${x.label}`}>
								<SelectPrimitive.Label className="st-select-group">{x.label}</SelectPrimitive.Label>
								{x.opts.map(item)}
							</SelectPrimitive.Group>
						))}
					</SelectPrimitive.Viewport>
					<SelectScrollDownButton />
				</SelectPrimitive.Content>
			</SelectPrimitive.Portal>
		</SelectPrimitive.Root>
	);
}

export {
	Select,
	SelectGroup,
	SelectValue,
	SelectTrigger,
	SelectContent,
	SelectLabel,
	SelectItem,
	SelectSeparator,
	SelectScrollUpButton,
	SelectScrollDownButton,
};
