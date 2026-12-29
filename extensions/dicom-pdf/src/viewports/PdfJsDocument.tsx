import React, { useEffect, useRef, useState } from 'react';

type PdfRenderTask = {
  promise: Promise<void>;
  cancel: () => void;
};

type PdfViewport = {
  width: number;
  height: number;
};

type PdfPageProxy = {
  pageNumber: number;
  getViewport: (params: { scale: number }) => PdfViewport;
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewport;
    transform?: number[];
  }) => PdfRenderTask;
};

type PdfDocumentProxy = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
  destroy: () => Promise<void> | void;
};

type PdfPageProps = {
  page: PdfPageProxy;
  scale: number;
};

type PdfJsDocumentProps = {
  url: string;
  onError?: (error: unknown) => void;
};

// pdf.js is loaded on demand so studies without PDFs do not pay for it.
let pdfjsPromise: Promise<any> | null = null;
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(
      /* webpackChunkName: "pdfjs" */ 'pdfjs-dist/legacy/build/pdf.mjs'
    ).then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
        import.meta.url
      ).toString();
      return pdfjs;
    });
    pdfjsPromise.catch(() => {
      pdfjsPromise = null;
    });
  }
  return pdfjsPromise;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const PAGE_GAP = 12;

function PdfPage({ page, scale }: PdfPageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    const pixelRatio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale });
    canvas.width = Math.floor(viewport.width * pixelRatio);
    canvas.height = Math.floor(viewport.height * pixelRatio);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const task = page.render({
      canvasContext: context,
      viewport,
      transform: pixelRatio !== 1 ? [pixelRatio, 0, 0, pixelRatio, 0, 0] : undefined,
    });
    task.promise.catch(error => {
      if (error?.name !== 'RenderingCancelledException') {
        console.warn('Failed to render PDF page', error);
      }
    });
    return () => task.cancel();
  }, [page, scale]);

  return (
    <canvas
      ref={canvasRef}
      className="bg-white shadow"
      data-cy="pdf-page"
    />
  );
}

/**
 * Renders a PDF with pdf.js inside the viewport, so it does not depend on the
 * browser's built-in PDF viewer (unavailable in sandboxed iframes and on most
 * mobile browsers). Calls onError when pdf.js cannot open the document.
 */
function PdfJsDocument({ url, onError }: PdfJsDocumentProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onErrorRef = useRef(onError);
  const [loadedDoc, setLoadedDoc] = useState<{
    url: string;
    pages: PdfPageProxy[];
    baseWidth: number;
  } | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null); // null = fit to width
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    let cancelled = false;
    let pdfDocument: PdfDocumentProxy | null = null;

    (async () => {
      const pdfjs = await loadPdfJs();
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = new Uint8Array(await response.arrayBuffer());
      pdfDocument = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
      const loaded: PdfPageProxy[] = [];
      for (let i = 1; i <= pdfDocument.numPages; i++) {
        loaded.push(await pdfDocument.getPage(i));
      }
      if (cancelled) {
        return;
      }
      const maxWidth = loaded.length
        ? Math.max(...loaded.map(p => p.getViewport({ scale: 1 }).width))
        : 0;
      setLoadedDoc({ url, pages: loaded, baseWidth: maxWidth });
    })().catch(error => {
      if (!cancelled) {
        console.warn('pdf.js failed to open the document', error);
        onErrorRef.current?.(error);
      }
    });

    return () => {
      cancelled = true;
      pdfDocument?.destroy();
    };
  }, [url]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    let frame: number | null = null;
    const observer = new ResizeObserver(entries => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(() => setContainerWidth(entries[0].contentRect.width));
    });
    observer.observe(element);
    return () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      observer.disconnect();
    };
  }, []);

  const pages = loadedDoc?.url === url ? loadedDoc.pages : [];
  const baseWidth = loadedDoc?.url === url ? loadedDoc.baseWidth : 0;

  const fitScale =
    baseWidth && containerWidth ? Math.max((containerWidth - 32) / baseWidth, MIN_ZOOM) : 1;
  const scale = zoom ?? fitScale;

  const changeZoom = (factor: number) =>
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(scale * factor * 100) / 100)));

  const onScroll = () => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    const canvases = element.querySelectorAll('canvas');
    const middle = element.scrollTop + element.clientHeight / 2;
    let index = 0;
    canvases.forEach((canvas, i) => {
      if (canvas.offsetTop <= middle) {
        index = i;
      }
    });
    setCurrentPage(index + 1);
  };

  const buttonClass =
    'rounded px-2 py-1 text-primary hover:bg-primary/20 disabled:opacity-40';

  return (
    <div className="flex h-full w-full flex-col">
      <div
        className="border-input flex shrink-0 flex-wrap items-center gap-2 whitespace-nowrap border-b px-2 py-1 text-sm"
        // Prevent viewer shortcuts from receiving toolbar clicks.
        onMouseDown={event => event.stopPropagation()}
      >
        <span data-cy="pdf-page-indicator">
          {pages.length ? `Página ${currentPage} de ${pages.length}` : 'Cargando documento…'}
        </span>
        <span className="flex-1" />
        <button
          className={buttonClass}
          onClick={() => changeZoom(1 / 1.25)}
          disabled={!pages.length}
          title="Alejar"
        >
          −
        </button>
        <span className="w-12 text-center">{Math.round(scale * 100)}%</span>
        <button
          className={buttonClass}
          onClick={() => changeZoom(1.25)}
          disabled={!pages.length}
          title="Acercar"
        >
          +
        </button>
        <button
          className={buttonClass}
          onClick={() => setZoom(null)}
          disabled={!pages.length}
        >
          Ajustar al ancho
        </button>
        <a
          className={buttonClass}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir aparte
        </a>
        <a
          className={buttonClass}
          href={url}
          download="documento.pdf"
        >
          Descargar
        </a>
      </div>
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-auto"
        onScroll={onScroll}
        data-cy="pdf-pages"
      >
        <div
          className="flex flex-col items-center py-4"
          style={{ gap: PAGE_GAP, minWidth: 'fit-content' }}
        >
          {pages.map(page => (
            <PdfPage
              key={page.pageNumber}
              page={page}
              scale={scale}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default PdfJsDocument;
