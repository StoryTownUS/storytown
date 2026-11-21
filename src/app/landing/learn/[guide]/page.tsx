import { permanentRedirect } from 'next/navigation';

// Old guide URL (/learn/<id>) → its Docs page (/learn/docs/<id>).
export default async function OldGuideUrl({ params }: { params: Promise<{ guide: string }> }) {
    const { guide } = await params;
    permanentRedirect(`/learn/docs/${encodeURIComponent(guide)}`);
}
