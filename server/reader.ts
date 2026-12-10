import dns from 'node:dns/promises';
import net from 'node:net';
import {
  extractDomain,
  isPublicHttpHostname,
  normalizeUrl,
} from '../src/lib/bookmarkUtils.ts';
import type {
  ReadableFormat,
  ReaderBlock,
  ReaderDocument,
  ReaderInlineSpan,
} from '../src/lib/readerTypes.ts';

const MAX_REDIRECTS = 4;
const FETCH_TIMEOUT_MS = 10_000;
export const MAX_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

export function isPublicIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 169 && b === 254) return false; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
    if (a === 192 && b === 0 && parts[2] === 0) return false;
    if (a === 192 && b === 168) return false; // RFC1918
    if (a >= 224) return false; // Multicast & reserved
    return true;
  }

  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return false;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      return net.isIPv4(mapped) ? isPublicIpAddress(mapped) : false;
    }
    if (lower.startsWith('fc') || lower.startsWith('fd')) return false; // Unique local
    if (
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    ) {
      return false; // Link-local fe80::/10
    }
    if (lower.startsWith('ff')) return false; // Multicast
    return true;
  }

  return false;
}

export async function assertPublicUrlAndResolve(rawUrl: string): Promise<URL> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) {
    throw new Error('Please provide a valid http:// or https:// URL.');
  }

  const parsed = new URL(normalized);
  if (!isPublicHttpHostname(parsed.hostname)) {
    throw new Error('Local, private, and loopback addresses cannot be fetched.');
  }

  const hostBare = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostBare)) {
    if (!isPublicIpAddress(hostBare)) {
      throw new Error('Private IP addresses cannot be fetched.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostBare, { all: true });
  if (records.length === 0) {
    throw new Error('Unable to resolve website hostname.');
  }
  for (const rec of records) {
    if (!isPublicIpAddress(rec.address)) {
      throw new Error('Resolved address is private or unreachable.');
    }
  }

  return parsed;
}

async function readResponseWithLimit(
  response: globalThis.Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLenHeader = response.headers.get('content-length');
  if (contentLenHeader) {
    const declared = Number(contentLenHeader);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      throw new Error(
        `File is too large to preview (${Math.round(declared / (1024 * 1024))} MB limit exceeded).`
      );
    }
  }

  if (!response.body) {
    return Buffer.alloc(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('File exceeds the maximum readable preview size.');
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

export async function fetchSafeRemoteResource(
  rawUrl: string,
  maxBytes: number = MAX_PDF_BYTES
): Promise<{ finalUrl: string; contentType: string; buffer: Buffer }> {
  let currentUrl = (await assertPublicUrlAndResolve(rawUrl)).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; KlientoReader/1.0; +https://github.com)',
          Accept:
            'application/pdf, text/html, text/markdown, text/plain, application/json, text/csv, application/xml, application/rss+xml, application/atom+xml, */*;q=0.8',
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get('location')
      ) {
        if (hop === MAX_REDIRECTS) {
          throw new Error('Too many redirects while loading website.');
        }
        const location = response.headers.get('location')!;
        const resolvedNext = new URL(location, currentUrl).toString();
        currentUrl = (await assertPublicUrlAndResolve(resolvedNext)).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(
          `Website returned HTTP ${response.status} when loading reader view.`
        );
      }

      const contentType = (
        response.headers.get('content-type') || 'application/octet-stream'
      ).toLowerCase();
      const isPdf =
        contentType.includes('application/pdf') ||
        currentUrl.toLowerCase().split('?')[0].endsWith('.pdf');
      const effectiveLimit = isPdf
        ? maxBytes
        : Math.min(maxBytes, MAX_TEXT_BYTES);

      const buffer = await readResponseWithLimit(response, effectiveLimit);
      return {
        finalUrl: currentUrl,
        contentType,
        buffer,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Unable to load website.');
}

// --- Format Detection ---

export function detectReadableFormat(
  url: string,
  contentType: string,
  buffer?: Buffer
): ReadableFormat {
  const ct = contentType.toLowerCase();
  const pathname = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  })();

  if (
    buffer &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return 'pdf';
  }
  if (ct.includes('application/pdf') || pathname.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    ct.includes('text/markdown') ||
    ct.includes('text/x-markdown') ||
    pathname.endsWith('.md') ||
    pathname.endsWith('.markdown') ||
    pathname.endsWith('.mdx')
  ) {
    return 'markdown';
  }
  if (
    ct.includes('text/csv') ||
    ct.includes('text/tab-separated-values') ||
    pathname.endsWith('.csv') ||
    pathname.endsWith('.tsv')
  ) {
    return 'csv';
  }
  if (
    ct.includes('application/json') ||
    ct.includes('+json') ||
    pathname.endsWith('.json')
  ) {
    return 'json';
  }
  if (
    ct.includes('application/rss+xml') ||
    ct.includes('application/atom+xml') ||
    pathname.endsWith('.rss') ||
    pathname.endsWith('.atom')
  ) {
    return 'feed';
  }
  if (
    ct.includes('application/xml') ||
    ct.includes('text/xml') ||
    pathname.endsWith('.xml')
  ) {
    const preview = buffer ? buffer.subarray(0, 1024).toString('utf8') : '';
    if (/<rss[\s>]|<feed[\s>]/i.test(preview)) {
      return 'feed';
    }
    return 'xml';
  }
  if (
    ct.includes('text/plain') ||
    ct.includes('text/yaml') ||
    ct.includes('application/yaml') ||
    pathname.endsWith('.txt') ||
    pathname.endsWith('.text') ||
    pathname.endsWith('.log') ||
    pathname.endsWith('.rst') ||
    pathname.endsWith('.adoc') ||
    pathname.endsWith('.yaml') ||
    pathname.endsWith('.yml') ||
    pathname.endsWith('.toml') ||
    pathname.endsWith('.ini')
  ) {
    return 'text';
  }
  return 'article';
}

// --- Safe Entity Decoding & Inline Parsing ---

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function safeHref(raw: string, baseUrl?: string): string | undefined {
  const cleaned = decodeHtmlEntities(raw).trim();
  if (!cleaned) return undefined;
  try {
    const resolved = baseUrl ? new URL(cleaned, baseUrl) : new URL(cleaned);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function stripAllTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

// --- Markdown Parser ---

export function parseInlineMarkdown(text: string): ReaderInlineSpan[] {
  const spans: ReaderInlineSpan[] = [];
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;

  for (const match of text.matchAll(tokenRegex)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      spans.push({ text: text.slice(lastIndex, index) });
    }
    const token = match[0];
    if (token.startsWith('`')) {
      spans.push({ text: token.slice(1, -1), code: true });
    } else if (token.startsWith('**')) {
      spans.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('*')) {
      spans.push({ text: token.slice(1, -1), italic: true });
    } else if (token.startsWith('[')) {
      const label = match[2];
      const href = safeHref(match[3]);
      spans.push(href ? { text: label, href } : { text: label });
    }
    lastIndex = index + token.length;
  }

  if (lastIndex < text.length) {
    spans.push({ text: text.slice(lastIndex) });
  }
  return spans.length > 0 ? spans : [{ text }];
}

export function parseMarkdownToBlocks(
  markdown: string,
  fallbackTitle: string
): { title: string; blocks: ReaderBlock[]; wordCount: number } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReaderBlock[] = [];
  let title = fallbackTitle;
  let i = 0;
  let totalWords = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const code = codeLines.join('\n');
      blocks.push({ type: 'code', language: lang, code });
      totalWords += countWords(code);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const headingText = headingMatch[2].replace(/\s+#*$/, '').trim();
      if (level === 1 && title === fallbackTitle) {
        title = headingText;
      } else {
        blocks.push({ type: 'heading', level, text: headingText });
      }
      totalWords += countWords(headingText);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const joined = quoteLines.join(' ');
      blocks.push({ type: 'blockquote', spans: parseInlineMarkdown(joined) });
      totalWords += countWords(joined);
      continue;
    }

    // Unordered or ordered list
    if (/^([-*+]|\d+\.)\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: ReaderInlineSpan[][] = [];
      while (
        i < lines.length &&
        (ordered
          ? /^\d+\.\s+/.test(lines[i].trim())
          : /^[-*+]\s+/.test(lines[i].trim()))
      ) {
        const itemText = lines[i].trim().replace(/^([-*+]|\d+\.)\s+/, '');
        items.push(parseInlineMarkdown(itemText));
        totalWords += countWords(itemText);
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Pipe table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const splitCells = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitCells(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^([-*+]|\d+\.)\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const paraText = paraLines.join(' ');
    blocks.push({ type: 'paragraph', spans: parseInlineMarkdown(paraText) });
    totalWords += countWords(paraText);
  }

  return { title, blocks, wordCount: totalWords };
}

// --- CSV / TSV Parser ---

export function parseCsvToTable(
  raw: string,
  delimiter: ',' | '\t' = ','
): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  const text = raw.replace(/\r\n/g, '\n');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      if (rows.length >= 501) break;
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = rows[0];
  const bodyRows = rows.slice(1).map((r) => {
    const padded = [...r];
    while (padded.length < headers.length) padded.push('');
    return padded.slice(0, headers.length);
  });

  return { headers, rows: bodyRows };
}

// --- RSS / Atom Feed Parser ---

export function parseFeedToBlocks(
  xml: string,
  fallbackTitle: string,
  baseUrl: string
): { title: string; blocks: ReaderBlock[] } {
  const extractTag = (chunk: string, tag: string): string => {
    const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = chunk.match(regex);
    if (!match) return '';
    return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  };

  const feedTitle = stripAllTags(extractTag(xml, 'title')) || fallbackTitle;
  const blocks: ReaderBlock[] = [];

  const itemRegex = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const match of xml.matchAll(itemRegex)) {
    const chunk = match[2];
    const itemTitle = stripAllTags(extractTag(chunk, 'title')) || 'Untitled entry';
    let linkRaw = extractTag(chunk, 'link');
    if (!linkRaw) {
      const atomLink = chunk.match(/<link[^>]+href=["']([^"']+)["']/i);
      if (atomLink) linkRaw = atomLink[1];
    }
    const url = safeHref(linkRaw, baseUrl);
    const date = stripAllTags(
      extractTag(chunk, 'pubDate') ||
        extractTag(chunk, 'published') ||
        extractTag(chunk, 'updated')
    );
    const summaryRaw =
      extractTag(chunk, 'description') ||
      extractTag(chunk, 'summary') ||
      extractTag(chunk, 'content');
    const summary = stripAllTags(summaryRaw).slice(0, 320);

    blocks.push({
      type: 'feed-item',
      title: itemTitle,
      url,
      date: date || undefined,
      summary: summary || undefined,
    });

    if (blocks.length >= 60) break;
  }

  return { title: feedTitle, blocks };
}

// --- HTML Article Extractor (Zero-XSS, Structured Output) ---

function parseHtmlInlineSpans(
  fragmentHtml: string,
  baseUrl: string
): ReaderInlineSpan[] {
  const spans: ReaderInlineSpan[] = [];
  const inlineTokenRegex =
    /(<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>|<(strong|b)\b[^>]*>([\s\S]*?)<\/\4>|<(em|i)\b[^>]*>([\s\S]*?)<\/\6>|<code\b[^>]*>([\s\S]*?)<\/code>)/gi;

  let lastIndex = 0;
  for (const match of fragmentHtml.matchAll(inlineTokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const plain = stripAllTags(fragmentHtml.slice(lastIndex, idx));
      if (plain) spans.push({ text: plain });
    }

    if (match[2] !== undefined) {
      const label = stripAllTags(match[3]);
      const href = safeHref(match[2], baseUrl);
      if (label) {
        spans.push(href ? { text: label, href } : { text: label });
      }
    } else if (match[5] !== undefined) {
      const txt = stripAllTags(match[5]);
      if (txt) spans.push({ text: txt, bold: true });
    } else if (match[7] !== undefined) {
      const txt = stripAllTags(match[7]);
      if (txt) spans.push({ text: txt, italic: true });
    } else if (match[8] !== undefined) {
      const txt = stripAllTags(match[8]);
      if (txt) spans.push({ text: txt, code: true });
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < fragmentHtml.length) {
    const tail = stripAllTags(fragmentHtml.slice(lastIndex));
    if (tail) spans.push({ text: tail });
  }

  // Normalize inter-span spacing cleanly
  return spans.filter((s) => s.text.length > 0);
}

export function extractArticleFromHtml(
  html: string,
  baseUrl: string,
  fallbackTitle: string
): {
  title: string;
  byline?: string;
  publishedAt?: string;
  blocks: ReaderBlock[];
  wordCount: number;
} {
  const titleMatch =
    html.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    ) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const bylineMatch = html.match(
    /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i
  );
  const dateMatch = html.match(
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i
  );

  let title = titleMatch ? stripAllTags(titleMatch[1]) : fallbackTitle;
  if (!title) title = fallbackTitle;

  const byline = bylineMatch ? stripAllTags(bylineMatch[1]) : undefined;
  const publishedAt = dateMatch ? stripAllTags(dateMatch[1]).slice(0, 32) : undefined;

  // Strip non-content structural chrome
  let cleaned = html
    .replace(
      /<(script|style|noscript|svg|template|iframe|canvas|nav|footer|aside|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi,
      ' '
    )
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Prefer <article> or <main> container when substantial
  const articleMatch = cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  const chosen =
    (articleMatch && stripAllTags(articleMatch[1]).length > 200
      ? articleMatch[1]
      : null) ||
    (mainMatch && stripAllTags(mainMatch[1]).length > 200
      ? mainMatch[1]
      : null) ||
    (bodyMatch ? bodyMatch[1] : cleaned);

  cleaned = chosen;

  const blocks: ReaderBlock[] = [];
  let totalWords = 0;

  const blockRegex =
    /<(h1|h2|h3|h4|p|blockquote|pre|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi;

  for (const match of cleaned.matchAll(blockRegex)) {
    const tag = match[1].toLowerCase();
    const inner = match[2];

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const headingText = stripAllTags(inner);
      if (!headingText || headingText.length > 220) continue;
      if (tag === 'h1' && headingText === title) continue;
      const level = Number(tag[1]) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingText });
      totalWords += countWords(headingText);
    } else if (tag === 'pre') {
      const code = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
      if (!code) continue;
      blocks.push({ type: 'code', code });
      totalWords += countWords(code);
    } else if (tag === 'blockquote') {
      const spans = parseHtmlInlineSpans(inner, baseUrl);
      const text = spans.map((s) => s.text).join(' ').trim();
      if (text.length < 4) continue;
      blocks.push({ type: 'blockquote', spans });
      totalWords += countWords(text);
    } else if (tag === 'ul' || tag === 'ol') {
      const items: ReaderInlineSpan[][] = [];
      for (const li of inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
        const spans = parseHtmlInlineSpans(li[1], baseUrl);
        const text = spans.map((s) => s.text).join(' ').trim();
        if (text) {
          items.push(spans);
          totalWords += countWords(text);
        }
      }
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: tag === 'ol', items });
      }
    } else if (tag === 'p') {
      const spans = parseHtmlInlineSpans(inner, baseUrl);
      const text = spans.map((s) => s.text).join(' ').trim();
      if (text.length < 2) continue;
      blocks.push({ type: 'paragraph', spans });
      totalWords += countWords(text);
    }

    if (blocks.length >= 400) break;
  }

  // Fallback if page has text without clean semantic <p> tags
  if (blocks.length === 0) {
    const plain = stripAllTags(cleaned);
    if (plain) {
      blocks.push({ type: 'paragraph', spans: [{ text: plain.slice(0, 12000) }] });
      totalWords = countWords(plain);
    }
  }

  return {
    title,
    byline,
    publishedAt,
    blocks,
    wordCount: totalWords,
  };
}

export async function buildReaderDocument(
  rawUrl: string,
  fallbackTitle: string,
  pdfProxyUrl: string
): Promise<ReaderDocument> {
  const { finalUrl, contentType, buffer } = await fetchSafeRemoteResource(
    rawUrl,
    MAX_PDF_BYTES
  );
  const kind = detectReadableFormat(finalUrl, contentType, buffer);
  const domain = extractDomain(finalUrl);

  if (kind === 'pdf') {
    const fileTitle = (() => {
      try {
        const seg = decodeURIComponent(
          new URL(finalUrl).pathname.split('/').pop() || ''
        );
        return seg || fallbackTitle || domain;
      } catch {
        return fallbackTitle || domain;
      }
    })();

    return {
      kind: 'pdf',
      url: rawUrl,
      finalUrl,
      domain,
      title: fallbackTitle && fallbackTitle !== domain ? fallbackTitle : fileTitle,
      contentType,
      pdfProxyUrl,
    };
  }

  const text = buffer.toString('utf8');

  if (kind === 'markdown') {
    const parsed = parseMarkdownToBlocks(text, fallbackTitle || domain);
    return {
      kind: 'markdown',
      url: rawUrl,
      finalUrl,
      domain,
      title: parsed.title,
      wordCount: parsed.wordCount,
      readingMinutes: Math.max(1, Math.round(parsed.wordCount / 220)),
      contentType,
      blocks: parsed.blocks,
      rawText: text,
    };
  }

  if (kind === 'csv') {
    const delimiter = finalUrl.toLowerCase().endsWith('.tsv') ? '\t' : ',';
    const table = parseCsvToTable(text, delimiter);
    return {
      kind: 'csv',
      url: rawUrl,
      finalUrl,
      domain,
      title: fallbackTitle || domain,
      contentType,
      blocks:
        table.headers.length > 0
          ? [{ type: 'table', headers: table.headers, rows: table.rows }]
          : [],
      rawText: text,
    };
  }

  if (kind === 'json') {
    let formatted = text;
    try {
      formatted = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // Keep original text if invalid JSON
    }
    return {
      kind: 'json',
      url: rawUrl,
      finalUrl,
      domain,
      title: fallbackTitle || domain,
      contentType,
      rawText: formatted,
    };
  }

  if (kind === 'feed') {
    const feed = parseFeedToBlocks(text, fallbackTitle || domain, finalUrl);
    return {
      kind: 'feed',
      url: rawUrl,
      finalUrl,
      domain,
      title: feed.title,
      contentType,
      blocks: feed.blocks,
      rawText: text,
    };
  }

  if (kind === 'xml' || kind === 'text') {
    const words = countWords(text);
    return {
      kind,
      url: rawUrl,
      finalUrl,
      domain,
      title: fallbackTitle || domain,
      wordCount: words,
      readingMinutes: Math.max(1, Math.round(words / 220)),
      contentType,
      rawText: text,
    };
  }

  const article = extractArticleFromHtml(
    text,
    finalUrl,
    fallbackTitle || domain
  );
  return {
    kind: 'article',
    url: rawUrl,
    finalUrl,
    domain,
    title: article.title,
    byline: article.byline,
    publishedAt: article.publishedAt,
    wordCount: article.wordCount,
    readingMinutes: Math.max(1, Math.round(article.wordCount / 220)),
    contentType,
    blocks: article.blocks,
  };
}
