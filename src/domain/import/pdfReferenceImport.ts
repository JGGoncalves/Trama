import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createReference, type Reference } from '../entities/types';
import { fetchReferenceByDoi } from './doiLookup';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function cleanPdfFilenameTitle(fileName: string): string {
  return (
    fileName
      .replace(/\.pdf$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Imported PDF Document'
  );
}

function parsePdfYear(rawDate?: string, pageText?: string): number {
  const metaMatch = rawDate?.match(/(19\d{2}|20\d{2})/);
  if (metaMatch?.[1]) return Number.parseInt(metaMatch[1], 10);
  const textMatch = pageText?.match(/\b(19\d{2}|20[0-2]\d)\b/);
  if (textMatch?.[1]) return Number.parseInt(textMatch[1], 10);
  return new Date().getFullYear();
}

function parseAuthorsString(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  const cleaned = raw.trim();
  if (/^(unknown|anonymous|microsoft word|latex|tex)$/i.test(cleaned)) return [];
  return cleaned
    .split(/\s*[;,]\s*|\s+and\s+/i)
    .map((a) => a.trim())
    .filter((a) => a.length >= 2 && a.length <= 80);
}

export async function extractReferenceFromPdfBuffer(
  fileName: string,
  buffer: ArrayBuffer,
  fetchFn: typeof fetch = fetch
): Promise<Reference> {
  let metaTitle = '';
  let metaAuthor = '';
  let metaDate = '';
  let page1Text = '';

  try {
    const doc = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
    try {
      const meta = await doc.getMetadata();
      const info = (meta?.info ?? {}) as Record<string, unknown>;
      metaTitle = typeof info.Title === 'string' ? info.Title.trim() : '';
      metaAuthor = typeof info.Author === 'string' ? info.Author.trim() : '';
      metaDate =
        typeof info.CreationDate === 'string'
          ? info.CreationDate
          : typeof info.ModDate === 'string'
            ? info.ModDate
            : '';
    } catch {
      // Metadata optional
    }

    if (doc.numPages >= 1) {
      const page = await doc.getPage(1);
      const content = await page.getTextContent();
      page1Text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
  } catch {
    // Fall back to filename if PDF text extraction fails
  }

  // Try resolving official metadata if a DOI is present on page 1
  const doiMatch = page1Text.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
  const cleanDoi = doiMatch?.[1] ? doiMatch[1].replace(/[.,;)]+$/, '') : undefined;
  if (cleanDoi) {
    try {
      return await fetchReferenceByDoi(cleanDoi, fetchFn);
    } catch {
      // Fall back to local PDF metadata
    }
  }

  const arxivMatch = page1Text.match(/arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)/i);
  const arxivId = arxivMatch?.[1];

  const badMetaTitle =
    !metaTitle ||
    metaTitle.length < 4 ||
    /^(untitled|microsoft word|document|\.pdf)/i.test(metaTitle);

  const title = !badMetaTitle ? metaTitle : cleanPdfFilenameTitle(fileName);
  const authors = parseAuthorsString(metaAuthor);
  const year = parsePdfYear(metaDate, page1Text);

  return createReference({
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: 'artigo',
    identifier: arxivId ? `arXiv:${arxivId}` : cleanDoi,
    pdfUrl: arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : undefined,
    venue: arxivId ? 'arXiv Preprint' : undefined,
    tags: ['pdf-import']
  });
}
