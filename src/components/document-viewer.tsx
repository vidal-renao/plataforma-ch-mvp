"use client";

import { useEffect, useRef, useState } from "react";
import type { ExtractedField } from "@/services/extraction/types";

interface Props {
  url: string;
  kind: "pdf" | "image" | "email";
  highlight: ExtractedField | null;
  labels: { previous: string; next: string; noPreview: string; failed: string; download: string };
}

/** Visor local (pdf.js con su worker empaquetado, sin recursos externos). */
export function DocumentViewer({ url, kind, highlight, labels }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (highlight && highlight.page <= pages) setPage(highlight.page);
  }, [highlight, pages]);

  useEffect(() => {
    if (kind !== "pdf") return;
    let cancelled = false;
    let destroy: (() => void) | undefined;
    setRendered(false);
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = pdfjs.getDocument({ url });
      destroy = () => void task.destroy();
      const pdf = await task.promise;
      const current = await pdf.getPage(Math.min(page, pdf.numPages));
      const target = canvas.current;
      if (cancelled || !target) return;
      const viewport = current.getViewport({ scale: 1.5 });
      target.width = viewport.width;
      target.height = viewport.height;
      await current.render({ canvas: target, viewport }).promise;
      if (cancelled) return;
      setPages(pdf.numPages);
      setRendered(true);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [url, kind, page]);

  if (kind === "email" || failed) {
    return (
      <p className="text-sm">
        {failed ? labels.failed : labels.noPreview} <a className="underline" href={url}>{labels.download}</a>
      </p>
    );
  }
  const box = highlight && highlight.page === page ? highlight.bounding_box : null;
  const percent = (n: number) => `${n * 100}%`;

  return (
    <div>
      {pages > 1 && (
        <p className="mb-1 flex gap-3 text-sm">
          <button type="button" className="underline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{labels.previous}</button>
          {page} / {pages}
          <button type="button" className="underline" disabled={page >= pages} onClick={() => setPage(page + 1)}>{labels.next}</button>
        </p>
      )}
      <div className="relative border border-slate-300">
        {kind === "pdf" ? (
          <canvas ref={canvas} data-testid="viewer-canvas" data-rendered={rendered} className="block h-auto w-full" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- original privado servido con la sesión
          <img src={url} alt="" className="block h-auto w-full" />
        )}
        {box && (
          <div
            data-testid="highlight"
            data-field={highlight!.field_name}
            className="pointer-events-none absolute border-2 border-amber-600 bg-amber-300/30"
            style={{ left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }}
          />
        )}
      </div>
    </div>
  );
}
