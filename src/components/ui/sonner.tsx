"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";
// Activate sonner error/warning logging to the Bell
import '@/lib/sonner-logger';

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			position="top-center"
			offset={20}
			// useful-error-popups (owner 2026-11-27): every pop-up can be closed — Sonner's own close button (a real
			// <button>, keyboard-reachable), top-right via Sonner's own position vars. It closes the pop-up only; the Bell keeps its line.
			closeButton
			style={{ '--toast-close-button-start': 'unset', '--toast-close-button-end': '0', '--toast-close-button-transform': 'translate(35%, -35%)' } as React.CSSProperties}
			toastOptions={{
				closeButtonAriaLabel: 'Close',
				classNames: {
					toast:
						"group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
					description: "group-[.toast]:text-muted-foreground",
					actionButton:
						"group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
					cancelButton:
						"group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
				},
			}}
			expand={false}
			richColors
			{...props}
		/>
	);
};

export { Toaster };
