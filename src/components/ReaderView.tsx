import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { fetchReaderDocument } from '../lib/api';
import type { Bookmark } from '../lib/bookmarkUtils';
import type {
  ReaderBlock,
  ReaderDocument,
  ReaderInlineSpan,
} from '../lib/readerTypes';
import { PdfReader } from './PdfReader';

interface ReaderViewProps {
  bookmark: Bookmark;
  sessionToken: string | null;
  dark: boolean;
  onToggleDark: () => void;
  onClose: () => void;
}

const FORMAT_LABELS: Record<ReaderDocument['kind'], string> = {
  pdf: 'PDF Document',
  article: 'Article Reader',
  markdown: 'Markdown',
  text: 'Plain Text',
  json: 'JSON',
  csv: 'CSV Table',
  xml: 'XML',
  feed: 'Web Feed',
};

function renderSpans(spans: ReaderInlineSpan[]) {
  return spans.map((span, idx) => {
    let node: React.ReactNode = span.text;

    if (span.code) {
      node = (
        <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.875em] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
          {node}
        </code>
      );
    }
    if (span.bold) {
      node = <strong className="font-semibold text-slate-900 dark:text-slate-100">{node}</strong>;
    }
    if (span.italic) {
      node = <em className="italic">{node}</em>;
    }
    if (span.href) {
      node = (
        <a
          href={span.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 underline decoration-blue-600/30 underline-offset-2 hover:decoration-blue-600 dark:text-blue-400"
        >
          {node}
        </a>
      );
    }

    return <span key={idx}>{node}</span>;
  });
}

function renderBlock(block: ReaderBlock, idx: number, serif: boolean) {
  switch (block.type) {
    case 'heading': {
      if (block.level <= 2) {
        return (
          <h2
            key={idx}
            className="mt-8 mb-3 font-display text-xl font-semibold tracking-tight text-slate-900 first:mt-0 dark:text-slate-100"
          >
            {block.text}
          </h2>
        );
      }
      return (
        <h3
          key={idx}
          className="mt-6 mb-2 font-display text-lg font-semibold text-slate-900 first:mt-0 dark:text-slate-100"
        >
          {block.text}
        </h3>
      );
    }
    case 'paragraph':
      return (
        <p
          key={idx}
          className={`my-4 leading-[1.75] text-slate-800 dark:text-slate-200 ${
            serif ? 'font-serif' : ''
          }`}
        >
          {renderSpans(block.spans)}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={idx}
          className="my-5 rounded-lg border border-slate-200 bg-slate-50 px-5 py-3.5 text-slate-700 italic dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"
        >
          {renderSpans(block.spans)}
        </blockquote>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag
          key={idx}
          className={`my-4 space-y-2 pl-6 text-slate-800 dark:text-slate-200 ${
            block.ordered ? 'list-decimal' : 'list-disc'
          }`}
        >
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="leading-[1.7]">
              {renderSpans(item)}
            </li>
          ))}
        </Tag>
      );
    }
    case 'code':
      return (
        <pre
          key={idx}
          className="my-5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
        >
          <code>{block.code}</code>
        </pre>
      );
    case 'hr':
      return (
        <hr
          key={idx}
          className="my-8 border-slate-200 dark:border-slate-800"
        />
      );
    case 'table':
      return (
        <div
          key={idx}
          className="my-6 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                {block.headers.map((header, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {block.rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300"
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'feed-item':
      return (
        <article
          key={idx}
          className="border-b border-slate-100 py-4 last:border-b-0 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            {block.url ? (
              <a
                href={block.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-display text-base font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
              >
                {block.title}
              </a>
            ) : (
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {block.title}
              </h3>
            )}
            {block.date && (
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {block.date}
              </span>
            )}
          </div>
          {block.summary && (
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {block.summary}
            </p>
          )}
        </article>
      );
  }
}

export function ReaderView({
  bookmark,
  sessionToken,
  dark,
  onToggleDark,
  onClose,
}: ReaderViewProps) {
  const [doc, setDoc] = useState<ReaderDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [fontSize, setFontSize] = useState<15 | 17 | 19>(17);
  const [serif, setSerif] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setShowRaw(false);

    fetchReaderDocument(bookmark.id, sessionToken)
      .then((res) => {
        if (!active) return;
        setDoc(res.document);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load website inside the minimal reader.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookmark.id, sessionToken, reloadKey]);

  async function handleCopyRaw() {
    if (!doc?.rawText) return;
    try {
      await navigator.clipboard.writeText(doc.rawText);
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Reader: ${bookmark.title}`}
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      {/* Minimal Reader Top Bar */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Index
            </button>

            <div className="hidden items-center gap-2 text-xs text-slate-500 sm:flex dark:text-slate-400">
              <span>{doc ? FORMAT_LABELS[doc.kind] : 'Minimal Reader'}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate font-mono">{bookmark.domain}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {doc && doc.kind !== 'pdf' && (
              <>
                {doc.rawText && doc.blocks && (
                  <button
                    type="button"
                    onClick={() => setShowRaw((r) => !r)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {showRaw ? 'Formatted' : 'Raw Source'}
                  </button>
                )}

                {doc.kind === 'article' || doc.kind === 'markdown' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSerif((s) => !s)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {serif ? 'Sans' : 'Serif'}
                    </button>

                    <div
                      role="group"
                      aria-label="Reader text size"
                      className="flex items-center rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
                    >
                      {([15, 17, 19] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setFontSize(sz)}
                          aria-pressed={fontSize === sz}
                          className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                            fontSize === sz
                              ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {sz === 15 ? 'S' : sz === 17 ? 'M' : 'L'}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            )}

            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {dark ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <a
              href={bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <span>Open Original</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      {/* Reader Content */}
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {loading ? (
          <div
            aria-label="Loading reader content"
            className="mx-auto max-w-[68ch] space-y-4 rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="h-7 w-3/4 rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
            <div className="mt-6 space-y-3 pt-4">
              <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-11/12 rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-4/5 rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Could not load in minimal reader
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {error}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry
              </button>
              <a
                href={bookmark.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Open Original Website
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : doc ? (
          doc.kind === 'pdf' && doc.pdfProxyUrl ? (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {doc.title}
                </h1>
                <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {doc.finalUrl}
                </p>
              </div>
              <PdfReader
                pdfProxyUrl={doc.pdfProxyUrl}
                title={doc.title}
                originalUrl={doc.finalUrl}
                sessionToken={sessionToken}
              />
            </div>
          ) : doc.rawText && (showRaw || !doc.blocks) ? (
            <div className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                    {doc.title}
                  </h1>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                    <span>{FORMAT_LABELS[doc.kind]}</span>
                    {doc.wordCount !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{doc.wordCount} words</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyRaw}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {copiedRaw ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copiedRaw ? 'Copied' : 'Copy Text'}
                </button>
              </div>
              <pre className="mt-5 overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {doc.rawText}
              </pre>
            </div>
          ) : (
            <article
              style={{ fontSize: `${fontSize}px` }}
              className="mx-auto max-w-[70ch] rounded-xl border border-slate-200 bg-white px-6 py-8 sm:px-10 sm:py-10 dark:border-slate-800 dark:bg-slate-900"
            >
              <header className="border-b border-slate-100 pb-6 dark:border-slate-800">
                <h1 className="font-display text-2xl font-bold leading-snug tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                  {doc.title}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono">{doc.domain}</span>
                  {doc.byline && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>By {doc.byline}</span>
                    </>
                  )}
                  {doc.publishedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {doc.publishedAt.slice(0, 10)}
                      </span>
                    </>
                  )}
                  {doc.readingMinutes !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {doc.readingMinutes} min read
                      </span>
                    </>
                  )}
                </div>
              </header>

              <div className="mt-6">
                {doc.blocks && doc.blocks.length > 0 ? (
                  doc.blocks.map((block, idx) => renderBlock(block, idx, serif))
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No extractable body text found on this page. Use Open Original to view the full site.
                  </p>
                )}
              </div>
            </article>
          )
        ) : null}
      </div>
    </div>
  );
}
