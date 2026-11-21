import Link from "next/link";
import type { Metadata } from "next";
import ProgressProvider from "../../academy/ProgressProvider";
import "./academy.css";
export const metadata: Metadata = {
  title: "The Artificial Filmmaker Academy | StoryTown",
  description:
    "A personal research classroom for agents, memory, learning, and filmmaking judgment.",
};
export default function AcademyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="aca">
      <a className="aca-skip" href="#academy-main">
        Skip to content
      </a>
      <header className="aca-top">
        <Link href="/academy" className="aca-brand">
          <span className="aca-brand-mark">AF</span>
          <span>
            THE ARTIFICIAL FILMMAKER<small>ACADEMY / STORYTOWN</small>
          </span>
        </Link>
        <nav aria-label="Academy navigation">
          <Link href="/academy">Curriculum</Link>
          <Link href="/academy/1.1">Classroom ↗</Link>
        </nav>
      </header>
      <ProgressProvider>
        <main id="academy-main" className="aca-main">
          {children}
        </main>
      </ProgressProvider>
      <footer className="aca-bottom">
        <span>THE ARTIFICIAL FILMMAKER ACADEMY</span>
        <span>Direction. Evidence. Understanding.</span>
      </footer>
    </div>
  );
}
