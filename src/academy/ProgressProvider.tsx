"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  emptyProgress,
  parseProgress,
  STORAGE_KEY,
  type Progress,
  type Entry,
} from "./progress";
const Context = createContext<{
  progress: Progress;
  ready: boolean;
  error: string;
  update: (id: string, change: Partial<Entry>) => void;
  restore: (raw: string) => void;
}>({
  progress: emptyProgress(),
  ready: false,
  error: "",
  update: () => {},
  restore: () => {},
});
export const useProgress = () => useContext(Context);
export default function ProgressProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [progress, setProgress] = useState<Progress>(emptyProgress);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setProgress(parseProgress(raw));
    } catch {
      setError(
        "Saved progress could not be loaded. Export any visible notes before closing this page. Browser storage may be blocked or damaged.",
      );
    }
    setReady(true);
  }, []);
  const save = (next: Progress) => {
    setProgress(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setError("");
    } catch {
      setError(
        "Progress is available for this visit only: browser storage could not be written. Export your notes before leaving.",
      );
    }
  };
  const update = (id: string, change: Partial<Entry>) =>
    save({
      ...progress,
      lastLesson: id,
      lessons: {
        ...progress.lessons,
        [id]: { ...progress.lessons[id], ...change },
      },
    });
  const restore = (raw: string) => save(parseProgress(raw));
  return (
    <Context.Provider value={{ progress, ready, error, update, restore }}>
      {error && (
        <p className="aca-warning" role="alert">
          {error}
        </p>
      )}
      {children}
    </Context.Provider>
  );
}
