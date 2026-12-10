import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  Moon,
  Plus,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { BookmarkModal } from './components/BookmarkModal';
import { BookmarkRow } from './components/BookmarkRow';
import { DockerView } from './components/DockerView';
import { ExtensionView } from './components/ExtensionView';
import { LockScreen } from './components/LockScreen';
import { ReaderView } from './components/ReaderView';
import { SettingsView } from './components/SettingsView';
import {
  createBookmark,
  fetchAuthStatus,
  fetchBookmarks,
  logoutWorkspace,
  patchBookmark,
  removeBookmark,
  type AuthStatus,
} from './lib/api';
import {
  filterAndSortBookmarks,
  getTagCounts,
  parseQuickSaveParams,
  type Bookmark,
  type CollectionView,
  type QuickSaveDraft,
  type SortOption,
} from './lib/bookmarkUtils';

type AppPage = 'index' | 'extension' | 'docker' | 'settings';

export default function App() {
  const [page, setPage] = useState<AppPage>('index');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [view, setView] = useState<CollectionView>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [compact, setCompact] = useState(false);

  const [dark, setDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('kliento-theme') === 'dark';
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBookmark, setEditingBookmark] = useState<Bookmark | null>(null);
  const [quickSaveDraft, setQuickSaveDraft] = useState<QuickSaveDraft | null>(null);
  const [readingBookmark, setReadingBookmark] = useState<Bookmark | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      localStorage.setItem('kliento-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('kliento-theme', 'light');
    }
  }, [dark]);

  const loadWorkspace = useCallback(async (token: string | null) => {
    setLoading(true);
    setError('');
    try {
      const status = await fetchAuthStatus(token);
      setAuthStatus(status);
      if (status.authenticated) {
        const res = await fetchBookmarks(token);
        setBookmarks(res.bookmarks);
      } else {
        setBookmarks([]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach bookmark server.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace(sessionToken);
  }, [loadWorkspace, sessionToken]);

  useEffect(() => {
    if (!authStatus?.authenticated) return;
    const draft = parseQuickSaveParams(window.location.search);
    if (!draft) return;
    setEditingBookmark(null);
    setQuickSaveDraft(draft);
    setPage('index');
    setModalOpen(true);
    window.history.replaceState({}, '', window.location.pathname);
  }, [authStatus?.authenticated]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        page === 'index' &&
        !modalOpen &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [page, modalOpen]);

  const counts = useMemo(() => {
    let all = 0;
    let pinned = 0;
    let unread = 0;
    let archived = 0;

    for (const item of bookmarks) {
      if (item.archived) {
        archived += 1;
      } else {
        all += 1;
        if (item.pinned) pinned += 1;
        if (item.unread) unread += 1;
      }
    }
    return { all, pinned, unread, archived };
  }, [bookmarks]);

  const tagCounts = useMemo(() => getTagCounts(bookmarks), [bookmarks]);

  const visibleBookmarks = useMemo(
    () =>
      filterAndSortBookmarks(bookmarks, {
        view,
        tag: selectedTag,
        query,
        sort,
      }),
    [bookmarks, view, selectedTag, query, sort]
  );

  async function handleSaveBookmark(data: {
    id?: string;
    url: string;
    title: string;
    note: string;
    tags: string[];
    pinned: boolean;
    unread: boolean;
  }) {
    if (data.id) {
      const res = await patchBookmark(
        data.id,
        {
          url: data.url,
          title: data.title,
          note: data.note,
          tags: data.tags,
          pinned: data.pinned,
          unread: data.unread,
        },
        sessionToken
      );
      setBookmarks((prev) =>
        prev.map((item) => (item.id === res.bookmark.id ? res.bookmark : item))
      );
    } else {
      const res = await createBookmark(data, sessionToken);
      setBookmarks((prev) => {
        const withoutExisting = prev.filter((b) => b.id !== res.bookmark.id);
        return [res.bookmark, ...withoutExisting];
      });
    }
  }

  async function handleTogglePin(bookmark: Bookmark) {
    try {
      const res = await patchBookmark(
        bookmark.id,
        { pinned: !bookmark.pinned },
        sessionToken
      );
      setBookmarks((prev) =>
        prev.map((item) => (item.id === res.bookmark.id ? res.bookmark : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pin.');
    }
  }

  async function handleToggleUnread(bookmark: Bookmark) {
    try {
      const res = await patchBookmark(
        bookmark.id,
        { unread: !bookmark.unread },
        sessionToken
      );
      setBookmarks((prev) =>
        prev.map((item) => (item.id === res.bookmark.id ? res.bookmark : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  }

  async function handleToggleArchive(bookmark: Bookmark) {
    try {
      const res = await patchBookmark(
        bookmark.id,
        { archived: !bookmark.archived },
        sessionToken
      );
      setBookmarks((prev) =>
        prev.map((item) => (item.id === res.bookmark.id ? res.bookmark : item))
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to archive bookmark.'
      );
    }
  }

  async function handleDelete(bookmark: Bookmark) {
    try {
      await removeBookmark(bookmark.id, sessionToken);
      setBookmarks((prev) => prev.filter((item) => item.id !== bookmark.id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete bookmark.'
      );
    }
  }

  async function handleLogout() {
    await logoutWorkspace(sessionToken).catch(() => {});
    setSessionToken(null);
    setBookmarks([]);
    setPage('index');
  }

  if (authStatus && authStatus.locked && !authStatus.authenticated) {
    return (
      <LockScreen
        onUnlocked={(token) => {
          setSessionToken(token);
        }}
      />
    );
  }

  const navItems: Array<{ id: AppPage; label: string }> = [
    { id: 'index', label: 'Index' },
    { id: 'extension', label: 'Extension' },
    { id: 'docker', label: 'Docker' },
    { id: 'settings', label: 'Settings' },
  ];

  const collectionItems: Array<{
    id: CollectionView;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'All Bookmarks', count: counts.all },
    { id: 'pinned', label: 'Pinned', count: counts.pinned },
    { id: 'unread', label: 'Unread', count: counts.unread },
    { id: 'archived', label: 'Archived', count: counts.archived },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-2.5 px-4 py-3.5 sm:px-6 md:flex-nowrap lg:px-8">
          <a
            href="#index"
            onClick={(e) => {
              e.preventDefault();
              setPage('index');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Kliento
          </a>

          <nav
            aria-label="Primary navigation"
            className="order-3 flex w-full items-center justify-between gap-4 border-t border-slate-100 pt-2.5 text-sm font-medium md:order-none md:w-auto md:justify-center md:gap-7 md:border-t-0 md:pt-0 dark:border-slate-800"
          >
            {navItems.map((item) => {
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`border-b-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-600 text-slate-900 dark:border-blue-400 dark:text-slate-100'
                      : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingBookmark(null);
                setQuickSaveDraft(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap shrink-0 sm:px-4 sm:text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Bookmark</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {page === 'index' && (
          <div className="flex flex-col gap-8 md:flex-row md:items-start">
            {/* Sidebar */}
            <aside
              aria-label="Bookmark collections and tags"
              className="w-full shrink-0 space-y-6 md:w-56 lg:w-60"
            >
              <div>
                <h2 className="px-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Collections
                </h2>
                <div className="mt-2 grid grid-cols-2 gap-1 md:grid-cols-1">
                  {collectionItems.map((col) => {
                    const active = view === col.id && !selectedTag;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => {
                          setView(col.id);
                          setSelectedTag(null);
                        }}
                        className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 whitespace-nowrap ${
                          active
                            ? 'bg-slate-200/75 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <span className="truncate">{col.label}</span>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {col.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between px-2.5">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Tags
                  </h2>
                  {selectedTag && (
                    <button
                      type="button"
                      onClick={() => setSelectedTag(null)}
                      className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {tagCounts.length === 0 ? (
                  <p className="mt-2 px-2.5 text-xs text-slate-400 dark:text-slate-500">
                    No tags yet
                  </p>
                ) : (
                  <div className="mt-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 md:flex-col md:gap-1 md:overflow-visible md:pb-0">
                    {tagCounts.map((item) => {
                      const active = selectedTag === item.tag;
                      return (
                        <button
                          key={item.tag}
                          type="button"
                          onClick={() => {
                            if (view === 'archived') setView('all');
                            setSelectedTag(active ? null : item.tag);
                          }}
                          className={`flex shrink-0 items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            active
                              ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          <span className="truncate font-mono text-xs">
                            #{item.tag}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                            {item.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>

            {/* Main Index Pane */}
            <div className="min-w-0 flex-1 space-y-4">
              {/* Workspace Toolbar */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <label htmlFor="bookmark-search" className="sr-only">
                    Search bookmarks
                  </label>
                  <input
                    id="bookmark-search"
                    ref={searchInputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search titles, domains, notes, or tags..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label htmlFor="bookmark-sort" className="sr-only">
                    Sort bookmarks
                  </label>
                  <select
                    id="bookmark-sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortOption)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="title">Title A–Z</option>
                  </select>

                  <div
                    role="group"
                    aria-label="List density"
                    className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => setCompact(false)}
                      aria-pressed={!compact}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        !compact
                          ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Detailed
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompact(true)}
                      aria-pressed={compact}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        compact
                          ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Compact
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDark((prev) => !prev)}
                    aria-label={
                      dark ? 'Switch to light theme' : 'Switch to dark theme'
                    }
                    className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {dark ? (
                      <Sun className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Moon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Active Context Header */}
              <div className="flex items-center justify-between gap-4 px-1 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span>
                    {view === 'all' && 'All Bookmarks'}
                    {view === 'pinned' && 'Pinned'}
                    {view === 'unread' && 'Unread'}
                    {view === 'archived' && 'Archived'}
                  </span>
                  {selectedTag && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        #{selectedTag}
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono tabular-nums">
                  {visibleBookmarks.length}{' '}
                  {visibleBookmarks.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              {/* Bookmark Index Surface */}
              {loading ? (
                <div
                  aria-label="Loading bookmarks"
                  className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800/80 dark:border-slate-800 dark:bg-slate-900"
                >
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="flex items-start gap-3.5 px-5 py-4">
                      <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
                        <div className="h-3.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleBookmarks.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <BookmarkIcon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {query || selectedTag
                      ? 'No matching bookmarks'
                      : 'No bookmarks here yet'}
                  </h3>
                  <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                    {query || selectedTag
                      ? 'Try clearing your search query or switching collections.'
                      : 'Add a URL manually or send tabs directly from the browser extension.'}
                  </p>
                  <div className="mt-5 flex justify-center gap-3">
                    {(query || selectedTag) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setSelectedTag(null);
                          setView('all');
                        }}
                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Reset Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBookmark(null);
                        setQuickSaveDraft(null);
                        setModalOpen(true);
                      }}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                    >
                      Add Bookmark
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="bookmark-list"
                  className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800/80 dark:border-slate-800 dark:bg-slate-900"
                >
                  {visibleBookmarks.map((bookmark) => (
                    <BookmarkRow
                      key={bookmark.id}
                      bookmark={bookmark}
                      compact={compact}
                      onReadHere={(item) => setReadingBookmark(item)}
                      onSelectTag={(tag) => {
                        if (view === 'archived') setView('all');
                        setSelectedTag((prev) => (prev === tag ? null : tag));
                      }}
                      onTogglePin={handleTogglePin}
                      onToggleUnread={handleToggleUnread}
                      onToggleArchive={handleToggleArchive}
                      onEdit={(item) => {
                        setEditingBookmark(item);
                        setModalOpen(true);
                      }}
                      onDelete={handleDelete}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {page === 'extension' && (
          <ExtensionView
            sessionToken={sessionToken}
            onBookmarkIngested={(bookmark) => {
              setBookmarks((prev) => {
                const without = prev.filter((b) => b.id !== bookmark.id);
                return [bookmark, ...without];
              });
            }}
          />
        )}

        {page === 'docker' && <DockerView />}

        {page === 'settings' && authStatus && (
          <SettingsView
            authStatus={authStatus}
            sessionToken={sessionToken}
            bookmarks={bookmarks}
            onAuthChanged={(token, locked) => {
              setSessionToken(token);
              setAuthStatus({
                locked,
                envLocked: authStatus.envLocked,
                authenticated: true,
              });
            }}
            onLogout={handleLogout}
          />
        )}
      </main>

      <BookmarkModal
        open={modalOpen}
        editing={editingBookmark}
        initialDraft={quickSaveDraft}
        sessionToken={sessionToken}
        onClose={() => {
          setModalOpen(false);
          setEditingBookmark(null);
          setQuickSaveDraft(null);
        }}
        onSave={handleSaveBookmark}
      />

      {readingBookmark && (
        <ReaderView
          bookmark={readingBookmark}
          sessionToken={sessionToken}
          dark={dark}
          onToggleDark={() => setDark((prev) => !prev)}
          onClose={() => setReadingBookmark(null)}
        />
      )}
    </div>
  );
}
