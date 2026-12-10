import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderProps {
  pdfProxyUrl: string;
  title: string;
  originalUrl: string;
  sessionToken: string | null;
}

export function PdfReader({
  pdfProxyUrl,
  title,
  originalUrl,
  sessionToken,
}: PdfReaderProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [mode, setMode] = useState<'pages' | 'text'>('pages');
  const [extractedPages, setExtractedPages] = useState<string[]>([]);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let objectUrlToRevoke: string | null = null;

    async function loadPdf() {
      setLoadingDoc(true);
      setError('');
      setNumPages(0);
      setPageNumber(1);
      setExtractedPages([]);

      try {
        const headers: Record<string, string> = {};
        if (sessionToken) {
          headers.Authorization = `Bearer ${sessionToken}`;
        }

        const res = await fetch(pdfProxyUrl, { headers });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(
            typeof errJson?.error === 'string'
              ? errJson.error
              : `Unable to load PDF (${res.status})`
          );
        }

        const arrayBuffer = await res.arrayBuffer();
        if (cancelled) return;

        const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
        objectUrlToRevoke = URL.createObjectURL(blob);
        setBlobUrl(objectUrlToRevoke);

        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
        });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.cleanup().catch(() => {});
          await loadingTask.destroy().catch(() => {});
          return;
        }

        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to open PDF document.'
          );
        }
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    }

    loadPdf();

    return () => {
      cancelled = true;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
      if (pdfDocRef.current) {
        pdfDocRef.current.cleanup().catch(() => {});
        pdfDocRef.current = null;
      }
      if (loadingTaskRef.current) {
        loadingTaskRef.current.destroy().catch(() => {});
        loadingTaskRef.current = null;
      }
    };
  }, [pdfProxyUrl, sessionToken]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || mode !== 'pages' || pageNumber < 1 || pageNumber > numPages) {
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function renderPage() {
      if (!doc || !canvas) return;
      setRenderingPage(true);
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        });
        await renderTask.promise;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name !== 'RenderingCancelledException' && !cancelled) {
          setError('Failed to render PDF page.');
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [numPages, pageNumber, scale, mode]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    if (!doc || mode !== 'text' || extractedPages.length > 0) return;

    let cancelled = false;

    async function extractAllText() {
      if (!doc) return;
      const pagesText: string[] = [];
      const limit = Math.min(doc.numPages, 60);
      for (let i = 1; i <= limit; i++) {
        if (cancelled) return;
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        pagesText.push(text);
      }
      if (!cancelled) {
        setExtractedPages(pagesText);
      }
    }

    extractAllText().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [mode, extractedPages.length]);

  if (loadingDoc) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
        <p className="mt-3 text-sm">Loading PDF document...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/60 dark:bg-red-950/40">
        <p className="text-sm font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
        <a
          href={originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          Open Original PDF
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* PDF Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            disabled={pageNumber <= 1 || mode !== 'pages'}
            aria-label="Previous PDF page"
            className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="px-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            Page {pageNumber} of {numPages}
          </span>

          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            disabled={pageNumber >= numPages || mode !== 'pages'}
            aria-label="Next PDF page"
            className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'pages' && (
            <div className="flex items-center gap-1 border-r border-slate-200 pr-2 dark:border-slate-800">
              <button
                type="button"
                onClick={() =>
                  setScale((s) => Math.max(0.6, Number((s - 0.2).toFixed(2))))
                }
                aria-label="Zoom out PDF"
                className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ZoomOut className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-12 text-center font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setScale((s) => Math.min(2.4, Number((s + 0.2).toFixed(2))))
                }
                aria-label="Zoom in PDF"
                className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ZoomIn className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div
            role="group"
            aria-label="PDF view mode"
            className="flex items-center rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
          >
            <button
              type="button"
              onClick={() => setMode('pages')}
              aria-pressed={mode === 'pages'}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'pages'
                  ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Pages
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              aria-pressed={mode === 'text'}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'text'
                  ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <FileText className="h-3 w-3" aria-hidden="true" />
              Text
            </button>
          </div>

          {blobUrl && (
            <a
              href={blobUrl}
              download={`${title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'document'}.pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download
            </a>
          )}
        </div>
      </div>

      {mode === 'pages' ? (
        <div className="relative flex justify-center overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-950">
          {renderingPage && (
            <div className="absolute right-4 top-4 rounded-md bg-white/90 px-2.5 py-1 text-xs text-slate-600 shadow-sm dark:bg-slate-900/90 dark:text-slate-300">
              Rendering...
            </div>
          )}
          <canvas
            ref={canvasRef}
            data-testid="pdf-canvas"
            className="rounded shadow-sm bg-white"
          />
        </div>
      ) : (
        <div className="mx-auto max-w-[70ch] space-y-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          {extractedPages.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Extracting text from PDF...
            </p>
          ) : (
            extractedPages.map((pageText, idx) => (
              <section key={idx} className="space-y-2 border-b border-slate-100 pb-5 last:border-b-0 last:pb-0 dark:border-slate-800">
                <div className="font-mono text-xs text-slate-400 tabular-nums">
                  Page {idx + 1}
                </div>
                <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {pageText || '(No selectable text on this page)'}
                </p>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
