import { createReference, type Reference, type ReferenceType } from '../entities/types';

export type OpenDatabaseSource = 'openalex' | 'arxiv' | 'isbn';

interface OpenAlexWork {
  title?: string;
  publication_year?: number;
  doi?: string;
  type?: string;
  authorships?: Array<{ author?: { display_name?: string } }>;
  primary_location?: { source?: { display_name?: string }; pdf_url?: string };
  best_oa_location?: { pdf_url?: string };
  open_access?: { oa_url?: string };
  topics?: Array<{ display_name?: string }>;
}

function mapOpenAlexType(rawType?: string): ReferenceType {
  if (rawType === 'book' || rawType === 'monograph') return 'livro';
  if (rawType === 'book-chapter') return 'capitulo';
  if (rawType === 'dissertation') return 'tese_dissertacao';
  return 'artigo';
}

export function mapOpenAlexWork(work: OpenAlexWork): Reference {
  const title = work.title?.trim() || 'Untitled work';
  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim() ?? '')
    .filter(Boolean);
  const year = work.publication_year ?? new Date().getFullYear();
  const doi = work.doi?.replace(/^https?:\/\/doi\.org\//i, '');

  const pdfUrl =
    work.best_oa_location?.pdf_url ??
    work.primary_location?.pdf_url ??
    work.open_access?.oa_url;

  return createReference({
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: mapOpenAlexType(work.type),
    identifier: doi,
    pdfUrl,
    venue: work.primary_location?.source?.display_name,
    tags: (work.topics ?? []).slice(0, 4).map((t) => t.display_name ?? '').filter(Boolean)
  });
}

export async function searchOpenAlex(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const clean = query.trim();
  if (!clean) return [];
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(clean)}&per-page=8`;
  const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`OpenAlex returned status ${res.status}.`);
  const data = (await res.json()) as { results?: OpenAlexWork[] };
  return (data.results ?? []).map(mapOpenAlexWork);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return decodeXmlEntities((match?.[1] ?? '').replace(/\s+/g, ' ').trim());
}

export function parseArxivAtomXml(xml: string): Reference[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  return entries.map((entry) => {
    const title = extractXmlTag(entry, 'title') || 'Preprint arXiv';
    const summary = extractXmlTag(entry, 'summary');
    const published = extractXmlTag(entry, 'published');
    const idUrl = extractXmlTag(entry, 'id');
    const yearMatch = published.match(/^(\d{4})/);
    const year = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : new Date().getFullYear();

    const authorBlocks = entry.match(/<author>[\s\S]*?<\/author>/gi) ?? [];
    const authors = authorBlocks.map((ab) => extractXmlTag(ab, 'name')).filter(Boolean);

    const arxivPdfUrl = idUrl
      ? idUrl.replace('/abs/', '/pdf/').replace(/^http:/, 'https:') + '.pdf'
      : undefined;

    return createReference({
      title,
      authors: authors.length > 0 ? authors : ['Unknown Author'],
      year,
      type: 'artigo',
      identifier: idUrl || undefined,
      pdfUrl: arxivPdfUrl,
      venue: 'arXiv Preprint',
      abstract: summary || undefined,
      tags: ['arxiv', 'preprint']
    });
  });
}

export async function searchArxiv(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const clean = query.trim();
  if (!clean) return [];
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(clean)}&max_results=6`;
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`arXiv returned status ${res.status}.`);
  const xml = await res.text();
  return parseArxivAtomXml(xml);
}

interface OpenLibraryBookData {
  title?: string;
  authors?: Array<{ name?: string }>;
  publishers?: Array<{ name?: string }>;
  publish_date?: string;
}

export function normalizeIsbn(raw: string): string {
  return raw.replace(/[^0-9Xx]/g, '').toUpperCase();
}

export function mapOpenLibraryBook(isbn: string, data: OpenLibraryBookData): Reference {
  const yearMatch = (data.publish_date ?? '').match(/(\d{4})/);
  const year = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : new Date().getFullYear();
  const authors = (data.authors ?? []).map((a) => a.name?.trim() ?? '').filter(Boolean);

  return createReference({
    title: data.title?.trim() || `Book ISBN ${isbn}`,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: 'livro',
    identifier: isbn,
    venue: data.publishers?.[0]?.name,
    tags: ['book', 'isbn']
  });
}

export async function fetchBookByIsbn(
  rawIsbn: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const isbn = normalizeIsbn(rawIsbn);
  if (isbn.length !== 10 && isbn.length !== 13) {
    throw new Error('Invalid ISBN. Enter 10 or 13 digits.');
  }
  const key = `ISBN:${isbn}`;
  const url = `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`;
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`OpenLibrary returned status ${res.status}.`);
  const json = (await res.json()) as Record<string, OpenLibraryBookData>;
  const book = json[key];
  if (!book) return [];
  return [mapOpenLibraryBook(isbn, book)];
}

export async function searchOpenDatabase(
  source: OpenDatabaseSource,
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  if (source === 'openalex') return searchOpenAlex(query, fetchFn);
  if (source === 'arxiv') return searchArxiv(query, fetchFn);
  return fetchBookByIsbn(query, fetchFn);
}
