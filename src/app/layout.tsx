import type { Metadata } from "next";
import { DM_Sans, Playfair_Display, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "@/styles/theme-auto-tokens.css"; // light theme: auto colour tokens (dark = exact old values)
import "@/styles/story-dev.css";
import "@/styles/review.css";
import "@/styles/muybridge.css";
import "@/styles/script-notes.css";
import "@/styles/welcome.css";
import "@/styles/campaign.css";
import "@/styles/screenplay.css";
import "@/styles/onboarding.css";
import "@/styles/error-log.css";
import "@/styles/st-design.css";
import "@/components/icons/ad-icon.css";
import Providers from "./Providers";
import HtmlLangSync from "@/components/HtmlLangSync";
import HoverTips from "@/components/HoverTips";
import { OpenThoughtProvider } from "@/components/open-thought/OpenThoughtProvider";
import { PostHogProvider } from "@/lib/posthog";
import { Toaster } from "@/components/ui/sonner";
import { ConfirmHost } from "@/components/ui/confirm-host";
import { HeaderSlotProvider } from "@/lib/header-slot";

const dmSans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
  weight: ["300", "400", "500", "600", "700"],
});

const playfair = Playfair_Display({
  variable: "--font-serif",
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  // Absolute base so favicon + opengraph-image URLs resolve for crawlers/share cards.
  metadataBase: new URL("https://storytown.us"),
  title: "Story Town — Creative System",
  description:
    "Create stories in any style, from idea to fully realized productions. Stay in control every step.",
  openGraph: {
    title: "Story Town — The Narrative Generative System",
    description:
      "Create stories in any style, from idea to fully realized productions. Stay in control every step.",
    url: "https://storytown.us",
    siteName: "Story Town",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply theme before paint: saved preference, else default to DARK
            (light theme is unfinished). Avoids a flash of the wrong theme. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('storytellingTown_theme');document.documentElement.setAttribute('data-theme',(t==='light'||t==='dark')?t:'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();",
          }}
        />
      </head>
      <body className={`${dmSans.variable} ${playfair.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
        <HoverTips />
        <PostHogProvider>
          <Providers>
            <HtmlLangSync />
            <HeaderSlotProvider>
              <OpenThoughtProvider>
                {children}
                <Toaster />
                <ConfirmHost />
              </OpenThoughtProvider>
            </HeaderSlotProvider>
          </Providers>
        </PostHogProvider>
      </body>
    </html>
  );
}
