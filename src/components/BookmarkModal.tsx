import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { fetchUrlTitle } from '../lib/api';
import {
  normalizeUrl,
  parseTags,
  type Bookmark,
  type QuickSaveDraft,
} from '../lib/bookmarkUtils';

interface BookmarkModalProps {
  open: boolean;
  editing: Bookmark | null;
  initialDraft?: QuickSaveDraft | null;
  sessionToken: string | null;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    url: string;
    title: string;
    note: string;
    tags: string[];
    pinned: boolean;
    unread: boolean;
  }) => Promise<void>;
}

export function BookmarkModal({
  open,
  editing,
  initialDraft,
  sessionToken,
  onClose,
  onSave,
}: BookmarkModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [note, setNote] = useState('');
  const [pinned, setPinned] = useState(false);
  const [unread, setUnread] = useState(false);
  const [fetchingTitle, setFetchingTitle] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setUrl(editing.url);
      setTitle(editing.title);
      setTagsText(editing.tags.join(', '));
      setNote(editing.note);
      setPinned(editing.pinned);
      setUnread(editing.unread);
    } else if (initialDraft) {
      setUrl(initialDraft.url);
      setTitle(initialDraft.title);
      setTagsText('');
      setNote('');
      setPinned(false);
      setUnread(false);
    } else {
      setUrl('');
      setTitle('');
      setTagsText('');
      setNote('');
      setPinned(false);
      setUnread(false);
    }
    setError('');
    setFetchingTitle(false);
    setSubmitting(false);
  }, [open, editing, initialDraft]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleFetchTitle() {
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError('Enter a valid http:// or https:// URL first.');
      return;
    }
    setError('');
    setFetchingTitle(true);
    try {
      const res = await fetchUrlTitle(normalized, sessionToken);
      if (res.title) {
        setTitle(res.title);
      } else {
        setError('No page title could be read from that URL.');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to fetch page title.'
      );
    } finally {
      setFetchingTitle(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError('Please enter a valid http:// or https:// website URL.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await onSave({
        id: editing?.id,
        url: normalized,
        title: title.trim(),
        note: note.trim(),
        tags: parseTags(tagsText),
        pinned,
        unread,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save bookmark.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bookmark-modal-title"
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <h2
            id="bookmark-modal-title"
            className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            {editing ? 'Edit Bookmark' : 'Add Bookmark'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bookmark dialog"
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="bookmark-url"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Website URL
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="bookmark-url"
                type="text"
                autoFocus
                required
                placeholder="https://example.com/article"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleFetchTitle}
                disabled={fetchingTitle}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {fetchingTitle && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                Fetch Title
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="bookmark-title"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Title
            </label>
            <input
              id="bookmark-title"
              type="text"
              placeholder="Optional — defaults to domain name"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bookmark-tags"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Tags
            </label>
            <input
              id="bookmark-tags"
              type="text"
              placeholder="docker, reading, docs (comma-separated)"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bookmark-note"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Note
            </label>
            <textarea
              id="bookmark-note"
              rows={2}
              placeholder="Short context or why this page matters"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1.5 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-700"
              />
              <span>Pin to top</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={unread}
                onChange={(e) => setUnread(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-700"
              />
              <span>Mark as unread</span>
            </label>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {editing ? 'Save Changes' : 'Save Bookmark'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
