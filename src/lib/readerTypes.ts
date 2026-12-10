export type ReadableFormat =
  | 'pdf'
  | 'article'
  | 'markdown'
  | 'text'
  | 'json'
  | 'csv'
  | 'xml'
  | 'feed';

export interface ReaderInlineSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export type ReaderBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3 | 4;
      text: string;
    }
  | {
      type: 'paragraph';
      spans: ReaderInlineSpan[];
    }
  | {
      type: 'blockquote';
      spans: ReaderInlineSpan[];
    }
  | {
      type: 'list';
      ordered: boolean;
      items: ReaderInlineSpan[][];
    }
  | {
      type: 'code';
      language?: string;
      code: string;
    }
  | {
      type: 'hr';
    }
  | {
      type: 'table';
      headers: string[];
      rows: string[][];
    }
  | {
      type: 'feed-item';
      title: string;
      url?: string;
      date?: string;
      summary?: string;
    };

export interface ReaderDocument {
  kind: ReadableFormat;
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  byline?: string;
  publishedAt?: string;
  wordCount?: number;
  readingMinutes?: number;
  contentType: string;
  blocks?: ReaderBlock[];
  rawText?: string;
  pdfProxyUrl?: string;
}
