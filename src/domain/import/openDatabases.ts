import { createReference, type Reference, type ReferenceType } from '../entities/types';

async function safeFetchWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  headers?: Record<string, string>,
  timeoutMs = 15000
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetchFn(url, {
      ...(headers ? { headers } : {}),
      ...(controller ? { signal: controller.signal } : {})
    });
  } catch (err) {
    if (controller?.signal.aborted) {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type OpenDatabaseSource = 'openalex' | 'semanticscholar' | 'arxiv' | 'isbn';

interface OpenAlexWork {
  title?: string | null;
  publication_year?: number;
  doi?: string;
  type?: string;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: Array<{ author?: { display_name?: string } }>;
  primary_location?: { source?: { display_name?: string }; pdf_url?: string };
  best_oa_location?: { pdf_url?: string };
  open_access?: { oa_url?: string };
  topics?: Array<{ display_name?: string }>;
}

const OPENALEX_MAILTO = 'trama-app@users.noreply.github.com';

function reconstructOpenAlexAbstract(index?: Record<string, number[]> | null): string | undefined {
  if (!index || typeof index !== 'object') return undefined;
  const words: Array<{ pos: number; word: string }> = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0) {
        words.push({ pos, word });
      }
    }
  }
  if (words.length === 0) return undefined;
  words.sort((a, b) => a.pos - b.pos);
  return words.map((w) => w.word).join(' ').trim() || undefined;
}

function stripOpenAlexHtml(raw?: string | null): string {
  return (raw ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function mapOpenAlexType(rawType?: string): ReferenceType {
  if (rawType === 'book' || rawType === 'monograph') return 'livro';
  if (rawType === 'book-chapter') return 'capitulo';
  if (rawType === 'dissertation') return 'tese_dissertacao';
  return 'artigo';
}

export function mapOpenAlexWork(work: OpenAlexWork): Reference {
  const title = stripOpenAlexHtml(work.title) || 'Untitled work';
  const authors = (work.authorships ?? [])
    .map((a) => a.author?.display_name?.trim() ?? '')
    .filter(Boolean);
  const year = work.publication_year ?? new Date().getFullYear();
  const doi = work.doi?.replace(/^https?:\/\/doi\.org\//i, '');
  const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);

  const oaUrl = work.open_access?.oa_url?.trim();
  const pdfUrl =
    work.best_oa_location?.pdf_url ??
    work.primary_location?.pdf_url ??
    (oaUrl && /\.pdf(?:$|\?)/i.test(oaUrl) ? oaUrl : undefined);

  return createReference({
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: mapOpenAlexType(work.type),
    identifier: doi,
    pdfUrl,
    venue: work.primary_location?.source?.display_name,
    abstract,
    tags: (work.topics ?? []).slice(0, 4).map((t) => t.display_name ?? '').filter(Boolean)
  });
}

export async function searchOpenAlex(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const clean = query.trim();
  if (!clean) return [];

  const doiMatch = clean.match(/10\.\d{4,9}\/[^\s"<>]+/i);
  if (doiMatch) {
    const cleanDoi = doiMatch[0].replace(/[.,;)]+$/, '');
    const doiUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(cleanDoi)}?mailto=${OPENALEX_MAILTO}`;
    try {
      const doiRes = await safeFetchWithTimeout(doiUrl, fetchFn, { Accept: 'application/json' });
      if (doiRes.ok) {
        const work = JSON.parse(await doiRes.text()) as OpenAlexWork;
        if (work && work.title) return [mapOpenAlexWork(work)];
      }
    } catch {
      // Fall through to standard keyword search
    }
  }

  const url = `https://api.openalex.org/works?search=${encodeURIComponent(clean)}&per-page=8&mailto=${OPENALEX_MAILTO}`;
  const res = await safeFetchWithTimeout(url, fetchFn, { Accept: 'application/json' });
  if (!res.ok) throw new Error(`OpenAlex returned status ${res.status}.`);
  const data = JSON.parse(await res.text()) as { results?: OpenAlexWork[] };
  return (data.results ?? []).map(mapOpenAlexWork);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return decodeXmlEntities((match?.[1] ?? '').replace(/\s+/g, ' ').trim());
}

export function parseArxivAtomXml(xml: string): Reference[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  return entries
    .filter((entry) => {
      const id = extractXmlTag(entry, 'id');
      const title = extractXmlTag(entry, 'title');
      return !id.includes('arxiv.org/api/errors') && title.toLowerCase() !== 'error';
    })
    .map((entry) => {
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

function extractArxivId(query: string): string | null {
  const trimmed = query.trim();
  const urlMatch = trimmed.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/\d{7}(?:v\d+)?)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const prefixMatch = trimmed.match(/^(?:arxiv:\s*)?([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/\d{7}(?:v\d+)?)$/i);
  return prefixMatch?.[1] ?? null;
}

export async function searchArxiv(
  query: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference[]> {
  const clean = query.trim();
  if (!clean) return [];
  const arxivId = extractArxivId(clean);
  const url = arxivId
    ? `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`
    : `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(clean)}&max_results=6`;

  try {
    const res = await safeFetchWithTimeout(url, fetchFn);
    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        return await searchOpenAlex(arxivId ? `10.48550/arXiv.${arxivId.replace(/v\d+$/i, '')}` : clean, fetchFn);
      }
      throw new Error(`arXiv returned status ${res.status}.`);
    }
    const xml = await res.text();
    const parsed = parseArxivAtomXml(xml);
    if (parsed.length > 0) return parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isNetworkOrRateLimit =
      msg.includes('Failed to fetch') ||
      msg.includes('Load failed') ||
      msg.includes('NetworkError') ||
      msg.includes('timed out') ||
      msg.includes('429') ||
      msg.includes('50');
    if (isNetworkOrRateLimit) {
      return await searchOpenAlex(
        arxivId ? `10.48550/arXiv.${arxivId.replace(/v\d+$/i, '')}` : clean,
        fetchFn
      );
    }
    throw err;
  }
  return [];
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
  const res = await safeFetchWithTimeout(url, fetchFn);
  if (!res.ok) throw new Error(`OpenLibrary returned status ${res.status}.`);
  const json = JSON.parse(await res.text()) as Record<string, OpenLibraryBookData>;
  const book = json[key];
  if (book) return [mapOpenLibraryBook(isbn, book)];

  // Fallback to OpenLibrary edition JSON API if bibkeys data payload is empty
  try {
    const editionRes = await safeFetchWithTimeout(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`, fetchFn);
    if (editionRes.ok) {
      const ed = JSON.parse(await editionRes.text()) as {
        title?: string;
        publishers?: string[];
        publish_date?: string;
      };
      if (ed.title) {
        return [
          mapOpenLibraryBook(isbn, {
            title: ed.title,
            publishers: (ed.publishers ?? []).map((name) => ({ name })),
            publish_date: ed.publish_date
          })
        ];
      }
    }
  } catch {
    // No-op: return empty when edition fallback also yields no book
  }
  return [];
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
  const hasTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
  const isDefaultBrowserFetch = fetchFn === fetch || fetchFn.name === 'desktopAwareFetch';
  if (typeof window !== 'undefined' && !hasTauri && isDefaultBrowserFetch) {
    return searchOpenAlex(clean, fetchFn);
  }
  const fields = 'title,year,authors,venue,abstract,tldr,openAccessPdf,externalIds';
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(clean)}&limit=8&fields=${fields}`;
  try {
    const res = await safeFetchWithTimeout(url, fetchFn, { Accept: 'application/json' });
    if (!res.ok) {
      return await searchOpenAlex(clean, fetchFn);
    }
    const data = JSON.parse(await res.text()) as { data?: SemanticScholarPaper[] };
    return (data.data ?? []).map(mapSemanticScholarPaper);
  } catch {
    // Public Semantic Scholar endpoint frequently rate-limits (429), times out, or blocks browser CORS;
    // transparently fall back to OpenAlex so academic discovery still succeeds.
    return await searchOpenAlex(clean, fetchFn);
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
