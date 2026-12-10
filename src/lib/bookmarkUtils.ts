export type CollectionView = 'all' | 'pinned' | 'unread' | 'archived';
export type SortOption = 'newest' | 'oldest' | 'title';

export interface Bookmark {
  id: string;
  url: string;
  title: string;
  domain: string;
  note: string;
  tags: string[];
  pinned: boolean;
  unread: boolean;
  archived: boolean;
  source: 'web' | 'extension';
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkFilterOptions {
  view: CollectionView;
  tag: string | null;
  query: string;
  sort: SortOption;
}

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // Reject dangerous or non-HTTP schemes explicitly before adding default protocol
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return null;
    }
  }

  const candidate = schemeMatch ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.hostname.length > 253) {
      return null;
    }
    // Strip trailing slash on bare root path for clean deduplication
    if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return 'link';
  }
}

export function parseTags(raw: string | string[]): string[] {
  const parts = Array.isArray(raw) ? raw : raw.split(',');
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const cleaned = part
      .trim()
      .replace(/^#+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);

    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
    if (result.length >= 12) {
      break;
    }
  }

  return result;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function filterAndSortBookmarks(
  bookmarks: Bookmark[],
  options: BookmarkFilterOptions
): Bookmark[] {
  const q = options.query.trim().toLowerCase();

  const filtered = bookmarks.filter((item) => {
    if (options.view === 'archived') {
      if (!item.archived) return false;
    } else {
      if (item.archived) return false;
      if (options.view === 'pinned' && !item.pinned) return false;
      if (options.view === 'unread' && !item.unread) return false;
    }

    if (options.tag && !item.tags.includes(options.tag)) {
      return false;
    }

    if (q) {
      const haystack = [
        item.title,
        item.url,
        item.domain,
        item.note,
        item.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.view !== 'archived' && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (options.sort === 'title') {
      return a.title.localeCompare(b.title);
    }
    const timeA = new Date(a.createdAt).getTime();
    const timeB = new Date(b.createdAt).getTime();
    return options.sort === 'oldest' ? timeA - timeB : timeB - timeA;
  });
}

export function getTagCounts(bookmarks: Bookmark[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const bookmark of bookmarks) {
    if (bookmark.archived) continue;
    for (const tag of bookmark.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function isPublicHttpHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  // Block IPv4 private/loopback/link-local ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    return true;
  }

  // Block IPv6 loopback, link-local, unique-local, IPv4-mapped
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return false;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return false;
    }
    if (host.startsWith('::ffff:')) {
      return false;
    }
  }

  return host.includes('.');
}

const DOMAIN_ACCENTS = [
  'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
  'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
  'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
  'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
];

export function getDomainAccentClass(domain: string): string {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  return DOMAIN_ACCENTS[hash % DOMAIN_ACCENTS.length];
}

const READABLE_EXT_LABELS: Record<string, string> = {
  pdf: 'PDF',
  md: 'Markdown',
  markdown: 'Markdown',
  mdx: 'Markdown',
  txt: 'Text',
  text: 'Text',
  log: 'Log',
  rst: 'Text',
  adoc: 'AsciiDoc',
  json: 'JSON',
  csv: 'CSV',
  tsv: 'TSV',
  xml: 'XML',
  rss: 'RSS',
  atom: 'Atom',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
};

export function detectReadableExtension(url: string): string | null {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.toLowerCase();
    const lastSegment = pathname.split('/').pop() || '';
    const dotIdx = lastSegment.lastIndexOf('.');
    if (dotIdx <= 0) return null;
    const ext = lastSegment.slice(dotIdx + 1);
    return READABLE_EXT_LABELS[ext] ?? null;
  } catch {
    return null;
  }
}

export interface QuickSaveDraft {
  url: string;
  title: string;
}

export function parseQuickSaveParams(search: string): QuickSaveDraft | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const rawUrl = params.get('save');
    if (!rawUrl) return null;
    const normalized = normalizeUrl(rawUrl);
    if (!normalized) return null;
    const title = (params.get('title') || '').trim().slice(0, 240);
    return {
      url: normalized,
      title,
    };
  } catch {
    return null;
  }
}
