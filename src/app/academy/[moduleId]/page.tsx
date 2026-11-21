import { notFound } from "next/navigation";
import { lessons } from "../../../academy/content/lessons";
import LessonView from "../../../academy/LessonView";
export function generateStaticParams() {
  return lessons.map((l) => ({ moduleId: l.module_id }));
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ moduleId: string }>;
}) {
  const { moduleId } = await params;
  const lesson = lessons.find((l) => l.module_id === moduleId);
  return {
    title: lesson
      ? `${moduleId} ${lesson.title} | Academy`
      : "Lesson not found | Academy",
  };
}
export default async function ModulePage({
  params,
}: {
  params: Promise<{ moduleId: string }>;
}) {
  const { moduleId } = await params;
  const lesson = lessons.find((l) => l.module_id === moduleId);
  if (!lesson) notFound();
  return <LessonView lesson={lesson} />;
}
