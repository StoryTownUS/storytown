import { redirect } from 'next/navigation';
import { guides, docHref } from '../content';

// The Docs tab opens the first guide (like martini.film/docs → its first page).
export default function DocsIndex() {
    redirect(docHref(guides[0]));
}
