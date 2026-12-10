import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectReadableFormat,
  extractArticleFromHtml,
  isPublicIpAddress,
  parseCsvToTable,
  parseFeedToBlocks,
  parseMarkdownToBlocks,
} from './reader';

test('isPublicIpAddress rejects private, loopback, link-local, and mapped IPv4/IPv6', () => {
  assert.equal(isPublicIpAddress('8.8.8.8'), true);
  assert.equal(isPublicIpAddress('1.1.1.1'), true);
  assert.equal(isPublicIpAddress('127.0.0.1'), false);
  assert.equal(isPublicIpAddress('10.1.2.3'), false);
  assert.equal(isPublicIpAddress('172.16.0.1'), false);
  assert.equal(isPublicIpAddress('192.168.1.50'), false);
  assert.equal(isPublicIpAddress('169.254.169.254'), false);
  assert.equal(isPublicIpAddress('::1'), false);
  assert.equal(isPublicIpAddress('fe80::1'), false);
  assert.equal(isPublicIpAddress('::ffff:127.0.0.1'), false);
  assert.equal(isPublicIpAddress('2606:4700:4700::1111'), true);
});

test('detectReadableFormat identifies PDF, Markdown, CSV, JSON, RSS, XML, Text, and HTML', () => {
  assert.equal(
    detectReadableFormat('https://example.com/file', 'application/octet-stream', Buffer.from('%PDF-1.7')),
    'pdf'
  );
  assert.equal(
    detectReadableFormat('https://example.com/paper.pdf', 'text/html'),
    'pdf'
  );
  assert.equal(
    detectReadableFormat('https://example.com/README.md', 'text/plain'),
    'markdown'
  );
  assert.equal(
    detectReadableFormat('https://example.com/data.csv', 'text/csv'),
    'csv'
  );
  assert.equal(
    detectReadableFormat('https://example.com/api', 'application/json; charset=utf-8'),
    'json'
  );
  assert.equal(
    detectReadableFormat('https://example.com/feed.xml', 'application/xml', Buffer.from('<rss version="2.0"><channel></channel></rss>')),
    'feed'
  );
  assert.equal(
    detectReadableFormat('https://example.com/notes.txt', 'text/plain'),
    'text'
  );
  assert.equal(
    detectReadableFormat('https://example.com/post', 'text/html; charset=utf-8'),
    'article'
  );
});

test('parseMarkdownToBlocks extracts title, headings, lists, code, and safe links', () => {
  const md = `# Kliento Guide

Welcome to **Kliento** with [docs](https://example.com/docs) and [bad](javascript:alert(1)).

## Setup

- Step one
- Step two

\`\`\`bash
docker compose up -d
\`\`\`
`;
  const parsed = parseMarkdownToBlocks(md, 'Fallback');
  assert.equal(parsed.title, 'Kliento Guide');
  assert.equal(parsed.blocks[0].type, 'paragraph');
  if (parsed.blocks[0].type === 'paragraph') {
    const goodLink = parsed.blocks[0].spans.find((s) => s.text === 'docs');
    const badLink = parsed.blocks[0].spans.find((s) => s.text === 'bad');
    assert.equal(goodLink?.href, 'https://example.com/docs');
    assert.equal(badLink?.href, undefined);
  }
  assert.equal(parsed.blocks[1].type, 'heading');
  assert.equal(parsed.blocks[2].type, 'list');
  assert.equal(parsed.blocks[3].type, 'code');
});

test('parseCsvToTable handles quoted cells and commas', () => {
  const csv = 'Name,Role,Note\n"Ada, Lovelace",Engineer,"Writes ""clean"" code"\nBob,Ops,Docker\n';
  const parsed = parseCsvToTable(csv);
  assert.deepEqual(parsed.headers, ['Name', 'Role', 'Note']);
  assert.deepEqual(parsed.rows, [
    ['Ada, Lovelace', 'Engineer', 'Writes "clean" code'],
    ['Bob', 'Ops', 'Docker'],
  ]);
});

test('parseFeedToBlocks extracts RSS entries and filters unsafe links', () => {
  const rss = `<?xml version="1.0"?>
  <rss version="2.0"><channel>
    <title>Dev Feed</title>
    <item>
      <title>Release 1.0</title>
      <link>https://example.com/r1</link>
      <pubDate>2026-12-01</pubDate>
      <description><![CDATA[<p>Hello <b>world</b></p>]]></description>
    </item>
    <item>
      <title>Bad Entry</title>
      <link>javascript:alert(1)</link>
    </item>
  </channel></rss>`;
  const feed = parseFeedToBlocks(rss, 'Fallback', 'https://example.com');
  assert.equal(feed.title, 'Dev Feed');
  assert.equal(feed.blocks.length, 2);
  if (feed.blocks[0].type === 'feed-item') {
    assert.equal(feed.blocks[0].url, 'https://example.com/r1');
    assert.equal(feed.blocks[0].summary, 'Hello world');
  }
  if (feed.blocks[1].type === 'feed-item') {
    assert.equal(feed.blocks[1].url, undefined);
  }
});

test('extractArticleFromHtml strips scripts/nav and extracts structured article blocks', () => {
  const html = `<!doctype html><html><head>
    <title>Minimalist Design</title>
    <meta name="author" content="Jane Doe">
  </head><body>
    <nav><a href="/home">Nav noise</a></nav>
    <script>alert("xss")</script>
    <article>
      <h1>Minimalist Design</h1>
      <p>Read the <a href="/guide">full guide</a> and avoid <a href="javascript:alert(1)">unsafe links</a>.</p>
      <blockquote>Simplicity is about subtracting the obvious.</blockquote>
    </article>
  </body></html>`;

  const article = extractArticleFromHtml(
    html,
    'https://example.com/blog/post',
    'Fallback'
  );
  assert.equal(article.title, 'Minimalist Design');
  assert.equal(article.byline, 'Jane Doe');
  assert.equal(article.blocks[0].type, 'paragraph');
  if (article.blocks[0].type === 'paragraph') {
    const relLink = article.blocks[0].spans.find((s) => s.text === 'full guide');
    const unsafe = article.blocks[0].spans.find((s) => s.text === 'unsafe links');
    assert.equal(relLink?.href, 'https://example.com/guide');
    assert.equal(unsafe?.href, undefined);
  }
  assert.equal(article.blocks[1].type, 'blockquote');
});
