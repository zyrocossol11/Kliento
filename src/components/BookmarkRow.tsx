import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  BookOpenText,
  Check,
  ExternalLink,
  Pencil,
  Pin,
  Trash2,
} from 'lucide-react';
import {
  detectReadableExtension,
  formatShortDate,
  getDomainAccentClass,
  type Bookmark,
} from '../lib/bookmarkUtils';

interface BookmarkRowProps {
  bookmark: Bookmark;
  compact: boolean;
  onReadHere: (bookmark: Bookmark) => void;
  onSelectTag: (tag: string) => void;
  onTogglePin: (bookmark: Bookmark) => void;
  onToggleUnread: (bookmark: Bookmark) => void;
  onToggleArchive: (bookmark: Bookmark) => void;
  onEdit: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
}

export function BookmarkRow({
  bookmark,
  compact,
  onReadHere,
  onSelectTag,
  onTogglePin,
  onToggleUnread,
  onToggleArchive,
  onEdit,
  onDelete,
}: BookmarkRowProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const letter = (bookmark.domain[0] || 'B').toUpperCase();
  const accentClass = getDomainAccentClass(bookmark.domain);
  const formatLabel = detectReadableExtension(bookmark.url);

  return (
    <article
      className={`group flex flex-col gap-2.5 transition-colors duration-150 hover:bg-slate-50/80 sm:flex-row sm:items-start sm:justify-between sm:gap-4 dark:hover:bg-slate-800/40 ${
        compact ? 'px-4 py-2.5' : 'px-4 py-4 sm:px-5'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <div
          aria-hidden="true"
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-xs font-semibold ${accentClass}`}
        >
          {letter}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <a
              href={bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 font-display text-[15px] font-semibold text-slate-900 transition-colors hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-100 dark:hover:text-blue-400"
            >
              <span className="break-words">{bookmark.title}</span>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0 opacity-40 transition-opacity group-hover:opacity-80"
                aria-hidden="true"
              />
            </a>

            <span className="max-w-full truncate font-mono text-xs text-slate-500 dark:text-slate-400">
              {bookmark.domain}
            </span>
          </div>

          {!compact && bookmark.note && (
            <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {bookmark.note}
            </p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            {bookmark.tags.length > 0 && (
              <>
                <span className="inline-flex flex-wrap items-center gap-x-2">
                  {bookmark.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(tag)}
                      className="font-mono text-xs text-slate-600 transition-colors hover:text-blue-600 focus-visible:outline-none focus-visible:underline dark:text-slate-400 dark:hover:text-blue-400"
                    >
                      #{tag}
                    </button>
                  ))}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}

            <time
              dateTime={bookmark.createdAt}
              className="font-mono tabular-nums"
            >
              {formatShortDate(bookmark.createdAt)}
            </time>

            {bookmark.pinned && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  Pinned
                </span>
              </>
            )}

            {bookmark.unread && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  Unread
                </span>
              </>
            )}

            {bookmark.source === 'extension' && (
              <>
                <span aria-hidden="true">·</span>
                <span>Via extension</span>
              </>
            )}

            {formatLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {formatLabel}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap shrink-0 items-center gap-1.5 pl-11 sm:flex-nowrap sm:pl-0 sm:pt-0.5">
        {confirmingDelete ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onDelete(bookmark)}
              aria-label={`Confirm delete "${bookmark.title}"`}
              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 whitespace-nowrap shrink-0"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              aria-label={`Cancel delete "${bookmark.title}"`}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onReadHere(bookmark)}
              aria-label={`Read "${bookmark.title}" here`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Read here</span>
            </button>

            <div className="flex items-center gap-0.5 opacity-90 sm:opacity-60 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <button
              type="button"
              onClick={() => onTogglePin(bookmark)}
              aria-label={
                bookmark.pinned
                  ? `Unpin "${bookmark.title}"`
                  : `Pin "${bookmark.title}"`
              }
              title={bookmark.pinned ? 'Unpin' : 'Pin'}
              className={`rounded-md p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                bookmark.pinned
                  ? 'text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Pin className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onToggleUnread(bookmark)}
              aria-label={
                bookmark.unread
                  ? `Mark "${bookmark.title}" as read`
                  : `Mark "${bookmark.title}" as unread`
              }
              title={bookmark.unread ? 'Mark as read' : 'Mark as unread'}
              className={`rounded-md p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                bookmark.unread
                  ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/60'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {bookmark.unread ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onEdit(bookmark)}
              aria-label={`Edit "${bookmark.title}"`}
              title="Edit"
              className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onToggleArchive(bookmark)}
              aria-label={
                bookmark.archived
                  ? `Restore "${bookmark.title}"`
                  : `Archive "${bookmark.title}"`
              }
              title={bookmark.archived ? 'Restore' : 'Archive'}
              className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {bookmark.archived ? (
                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Archive className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              aria-label={`Delete "${bookmark.title}"`}
              title="Delete"
              className="rounded-md p-2 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
