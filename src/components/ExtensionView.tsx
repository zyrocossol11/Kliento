import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, KeyRound, Send, Trash2 } from 'lucide-react';
import {
  createBookmark,
  deleteExtensionToken,
  fetchExtensionTokens,
  generateExtensionToken,
  type ExtensionTokenRecord,
} from '../lib/api';
import { formatShortDate, type Bookmark } from '../lib/bookmarkUtils';

interface ExtensionViewProps {
  sessionToken: string | null;
  onBookmarkIngested: (bookmark: Bookmark) => void;
}

export function ExtensionView({
  sessionToken,
  onBookmarkIngested,
}: ExtensionViewProps) {
  const [tokens, setTokens] = useState<ExtensionTokenRecord[]>([]);
  const [hasEnvToken, setHasEnvToken] = useState(false);
  const [label, setLabel] = useState('Firefox & Chrome');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [testUrl, setTestUrl] = useState('https://nginx.org/en/docs/');
  const [testTitle, setTestTitle] = useState('NGINX Documentation');
  const [testTags, setTestTags] = useState('infra, proxy');
  const [testResult, setTestResult] = useState('');

  const serverOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchExtensionTokens(sessionToken)
      .then((res) => {
        if (!active) return;
        setTokens(res.tokens);
        setHasEnvToken(res.hasEnvToken);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load extension tokens.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await generateExtensionToken(label, sessionToken);
      setNewToken(res.token);
      setTokens((prev) => [res.record, ...prev]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate token.'
      );
    }
  }

  async function handleRevoke(id: string) {
    setError('');
    try {
      await deleteExtensionToken(id, sessionToken);
      setTokens((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to revoke token.'
      );
    }
  }

  async function handleCopy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setError('Clipboard access unavailable in this context.');
    }
  }

  async function handleTestCapture(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setTestResult('');
    try {
      const authToUse = newToken || sessionToken;
      const res = await createBookmark(
        {
          url: testUrl,
          title: testTitle,
          note: 'Captured via extension API test',
          tags: testTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          pinned: false,
          unread: false,
          source: 'extension',
        },
        authToUse
      );
      onBookmarkIngested(res.bookmark);
      setTestResult(
        res.created
          ? `Saved "${res.bookmark.title}" to the index.`
          : `Updated existing entry for "${res.bookmark.title}".`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Extension test request failed.'
      );
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Browser Extension
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Install the companion Manifest V3 extension in Chrome or Firefox to send
          any active tab straight to your self-hosted index via toolbar click,
          context menu, or keyboard shortcut.
        </p>
      </div>

      {/* Download & Server Endpoint */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              1. Download Extension Package
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Unzip and load unpacked in Chrome (<code className="text-xs">chrome://extensions</code>) or Firefox (<code className="text-xs">about:debugging</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/api/extension/download?browser=chrome"
              download="kliento-chrome-extension.zip"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Chrome (.zip)
            </a>
            <a
              href="/api/extension/download?browser=firefox"
              download="kliento-firefox-extension.zip"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Firefox (.zip)
            </a>
          </div>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Server Index URL
              </div>
              <div className="mt-1 truncate font-mono text-sm text-slate-900 dark:text-slate-100">
                {serverOrigin}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(serverOrigin, 'origin')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedKey === 'origin' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedKey === 'origin' ? 'Copied' : 'Copy URL'}
            </button>
          </div>
        </div>
      </section>

      {/* Extension API Tokens */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              2. Extension API Tokens
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Create a bearer token for your browser extension popup. Tokens are
              hashed on the server and shown once upon creation.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="token-label" className="sr-only">
            Token label
          </label>
          <input
            id="token-label"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Work Laptop Firefox"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Generate Token
          </button>
        </form>

        {newToken && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/70 dark:bg-blue-950/40">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <div className="text-xs font-medium text-blue-800 dark:text-blue-300">
                  New Extension Token (copy now — shown once)
                </div>
                <div className="mt-1 break-all font-mono text-xs text-slate-900 dark:text-slate-100">
                  {newToken}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(newToken, 'token')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'token' ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedKey === 'token' ? 'Copied' : 'Copy Token'}
              </button>
            </div>
          </div>
        )}

        {hasEnvToken && (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            An <code className="font-mono">EXTENSION_TOKEN</code> environment variable is also active on this server.
          </p>
        )}

        <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {loading ? (
            <div className="py-4 text-sm text-slate-500">Loading tokens...</div>
          ) : tokens.length === 0 ? (
            <div className="py-4 text-sm text-slate-500 dark:text-slate-400">
              No extension tokens created yet. Generate one above to connect Chrome or Firefox.
            </div>
          ) : (
            tokens.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.label}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                    <span>{item.prefix}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Created {formatShortDate(item.createdAt)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(item.id)}
                  aria-label={`Revoke token "${item.label}"`}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Simulate / Test Extension Endpoint */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          3. Test Extension Ingestion
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Verify the exact <code className="font-mono text-xs">POST /api/bookmarks</code> payload used by the browser extension.
        </p>

        <form onSubmit={handleTestCapture} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="test-ext-url"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Tab URL
            </label>
            <input
              id="test-ext-url"
              type="text"
              value={testUrl}
              onChange={(e) => setTestUrl(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label
              htmlFor="test-ext-title"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Tab Title
            </label>
            <input
              id="test-ext-title"
              type="text"
              value={testTitle}
              onChange={(e) => setTestTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label
              htmlFor="test-ext-tags"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Tags
            </label>
            <input
              id="test-ext-tags"
              type="text"
              value={testTags}
              onChange={(e) => setTestTags(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Send Test Bookmark
            </button>
            {testResult && (
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                {testResult}
              </span>
            )}
          </div>
        </form>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
