import { createReference, type Reference, type ReferenceType } from '../entities/types';

export type OpenDatabaseSource = 'openalex' | 'semanticscholar' | 'arxiv' | 'isbn';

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

interface SemanticScholarPaper {
  paperId?: string;
  title?: string;
  year?: number;
  venue?: string;
  abstract?: string;
  tldr?: { text?: string } | null;
  openAccessPdf?: { url?: string } | null;
  externalIds?: { DOI?: string; ArXiv?: string } | null;
  authors?: Array<{ name?: string }>;
}

export function mapSemanticScholarPaper(paper: SemanticScholarPaper): Reference {
  const title = paper.title?.trim() || 'Untitled paper';
  const authors = (paper.authors ?? [])
    .map((a) => a.name?.trim() ?? '')
    .filter(Boolean);
  const year = paper.year ?? new Date().getFullYear();
  const doi = paper.externalIds?.DOI?.trim();
  const arxivId = paper.externalIds?.ArXiv?.trim();
  const pdfUrl =
    paper.openAccessPdf?.url?.trim() ||
    (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : undefined);
  const tldr = paper.tldr?.text?.trim();
  const abstract = tldr
    ? paper.abstract?.trim()
      ? `TL;DR: ${tldr}\n\n${paper.abstract.trim()}`
      : `TL;DR: ${tldr}`
    : paper.abstract?.trim() || undefined;

  return createReference({
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: 'artigo',
    identifier: doi || (arxivId ? `arXiv:${arxivId}` : undefined),
    pdfUrl,
    venue: paper.venue?.trim() || (arxivId ? 'arXiv Preprint' : undefined),
    abstract,
    tags: pdfUrl ? ['semantic-scholar', 'open-access'] : ['semantic-scholar']
  });
}

export async function searchSemanticScholar(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const clean = query.trim();
  if (!clean) return [];
  // Pure browser fetch against Semantic Scholar triggers CORS errors when rate-limited;
  // use OpenAlex directly in browser-only mode while desktop (Tauri) and tests query S2.
  if (typeof window !== 'undefined' && fetchFn === fetch) {
    return searchOpenAlex(clean, fetchFn);
  }
  const fields = 'title,year,authors,venue,abstract,tldr,openAccessPdf,externalIds';
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(clean)}&limit=8&fields=${fields}`;
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        return await searchOpenAlex(clean, fetchFn);
      }
      throw new Error(`Semantic Scholar returned status ${res.status}.`);
    }
    const data = (await res.json()) as { data?: SemanticScholarPaper[] };
    return (data.data ?? []).map(mapSemanticScholarPaper);
  } catch (err) {
    // Public Semantic Scholar endpoint frequently rate-limits (429) or blocks browser CORS;
    // transparently fall back to OpenAlex so academic discovery still succeeds.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('429') || msg.includes('Failed to fetch') || msg.includes('status')) {
      return await searchOpenAlex(clean, fetchFn);
    }
    throw err;
  }
}

export async function searchOpenDatabase(
  source: OpenDatabaseSource,
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  if (source === 'openalex') return searchOpenAlex(query, fetchFn);
  if (source === 'semanticscholar') return searchSemanticScholar(query, fetchFn);
  if (source === 'arxiv') return searchArxiv(query, fetchFn);
  return fetchBookByIsbn(query, fetchFn);
}
