import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectReadableExtension,
  extractDomain,
  filterAndSortBookmarks,
  getTagCounts,
  isPublicHttpHostname,
  normalizeUrl,
  parseQuickSaveParams,
  parseTags,
  type Bookmark,
} from './bookmarkUtils';

test('normalizeUrl validates http/https and rejects unsafe schemes', () => {
  assert.equal(normalizeUrl('https://example.com/'), 'https://example.com');
  assert.equal(normalizeUrl('example.com/docs'), 'https://example.com/docs');
  assert.equal(normalizeUrl('http://192.168.1.10:3000/test'), 'http://192.168.1.10:3000/test');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('data:text/html,<script>'), null);
  assert.equal(normalizeUrl('   '), null);
});

test('extractDomain strips www prefix and lowercases host', () => {
  assert.equal(extractDomain('https://WWW.Docker.com/products'), 'docker.com');
  assert.equal(extractDomain('https://docs.python.org/3/'), 'docs.python.org');
});

test('parseTags cleans, deduplicates, and caps tags', () => {
  assert.deepEqual(
    parseTags(' #Docker, infra, docker, Dev Ops! '),
    ['docker', 'infra', 'dev-ops']
  );
  assert.deepEqual(parseTags(['Reading', 'READING', 'web']), ['reading', 'web']);
});

test('isPublicHttpHostname blocks loopback, private, and link-local addresses', () => {
  assert.equal(isPublicHttpHostname('example.com'), true);
  assert.equal(isPublicHttpHostname('localhost'), false);
  assert.equal(isPublicHttpHostname('127.0.0.1'), false);
  assert.equal(isPublicHttpHostname('10.0.0.5'), false);
  assert.equal(isPublicHttpHostname('172.16.4.2'), false);
  assert.equal(isPublicHttpHostname('192.168.1.1'), false);
  assert.equal(isPublicHttpHostname('169.254.169.254'), false);
  assert.equal(isPublicHttpHostname('::1'), false);
});

const sampleBookmarks: Bookmark[] = [
  {
    id: '1',
    url: 'https://docs.docker.com',
    title: 'Docker Docs',
    domain: 'docs.docker.com',
    note: 'Containers',
    tags: ['docker', 'infra'],
    pinned: true,
    unread: false,
    archived: false,
    source: 'web',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: '2',
    url: 'https://mozilla.org',
    title: 'Mozilla Add-ons',
    domain: 'mozilla.org',
    note: 'Firefox MV3',
    tags: ['firefox'],
    pinned: false,
    unread: true,
    archived: false,
    source: 'extension',
    createdAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
  },
  {
    id: '3',
    url: 'https://archive.org',
    title: 'Archive Entry',
    domain: 'archive.org',
    note: '',
    tags: ['history'],
    pinned: false,
    unread: false,
    archived: true,
    source: 'web',
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
  },
];

test('filterAndSortBookmarks handles views, tags, search, and pinning', () => {
  const all = filterAndSortBookmarks(sampleBookmarks, {
    view: 'all',
    tag: null,
    query: '',
    sort: 'newest',
  });
  assert.deepEqual(
    all.map((b) => b.id),
    ['1', '2']
  );

  const unread = filterAndSortBookmarks(sampleBookmarks, {
    view: 'unread',
    tag: null,
    query: '',
    sort: 'newest',
  });
  assert.deepEqual(
    unread.map((b) => b.id),
    ['2']
  );

  const archived = filterAndSortBookmarks(sampleBookmarks, {
    view: 'archived',
    tag: null,
    query: '',
    sort: 'newest',
  });
  assert.deepEqual(
    archived.map((b) => b.id),
    ['3']
  );

  const searched = filterAndSortBookmarks(sampleBookmarks, {
    view: 'all',
    tag: 'firefox',
    query: 'mv3',
    sort: 'newest',
  });
  assert.deepEqual(
    searched.map((b) => b.id),
    ['2']
  );
});

test('getTagCounts excludes archived bookmarks and counts active tags', () => {
  assert.deepEqual(getTagCounts(sampleBookmarks), [
    { tag: 'docker', count: 1 },
    { tag: 'firefox', count: 1 },
    { tag: 'infra', count: 1 },
  ]);
});

test('detectReadableExtension detects PDF and readable file formats', () => {
  assert.equal(detectReadableExtension('https://arxiv.org/pdf/2401.00001.pdf'), 'PDF');
  assert.equal(detectReadableExtension('https://raw.githubusercontent.com/org/repo/main/README.md'), 'Markdown');
  assert.equal(detectReadableExtension('https://example.com/data.csv?raw=1'), 'CSV');
  assert.equal(detectReadableExtension('https://example.com/config.json'), 'JSON');
  assert.equal(detectReadableExtension('https://example.com/article'), null);
});

test('parseQuickSaveParams extracts valid http/https drafts and rejects unsafe schemes', () => {
  assert.deepEqual(
    parseQuickSaveParams('?save=https%3A%2F%2Fexample.com%2Fdocs&title=Example+Docs'),
    { url: 'https://example.com/docs', title: 'Example Docs' }
  );
  assert.equal(parseQuickSaveParams('?save=javascript:alert(1)&title=Bad'), null);
  assert.equal(parseQuickSaveParams('?title=MissingUrl'), null);
  assert.equal(parseQuickSaveParams(''), null);
});

