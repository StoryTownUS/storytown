'use client';
// A docs screenshot: full column width on the page; one click opens it full screen (native <dialog>, no library).
import { useRef } from 'react';

export function LearnShot({ src, alt }: { src: string; alt: string }) {
    const box = useRef<HTMLDialogElement>(null);
    const close = () => box.current?.close();
    return (
        <>
            <button type="button" className="learn-shot" onClick={() => box.current?.showModal()} title="Click to see full screen">
                <img src={src} alt={alt} loading="lazy" />
            </button>
            <dialog ref={box} className="learn-zoom" aria-label={alt} onClick={close}>
                <img src={src} alt={alt} />
                <button type="button" className="learn-zoom__close" onClick={close} aria-label="Close">×</button>
            </dialog>
        </>
    );
}
