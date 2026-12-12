import { createReference, type Reference, type ReferenceType } from '../entities/types';

export interface CrossrefWorkLike {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string; name?: string }>;
  published?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
  'published-online'?: { 'date-parts'?: number[][] };
  'container-title'?: string[];
  publisher?: string;
  abstract?: string;
  type?: string;
  subject?: string[];
}

export function normalizeDoi(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();
}

function mapCrossrefType(rawType?: string): ReferenceType {
  switch (rawType) {
    case 'book':
    case 'monograph':
    case 'edited-book':
      return 'livro';
    case 'book-chapter':
    case 'book-section':
      return 'capitulo';
    case 'dissertation':
      return 'tese_dissertacao';
    case 'journal-article':
    case 'proceedings-article':
      return 'artigo';
    default:
      return 'documento_site';
  }
}

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function mapCrossrefWorkToReference(work: CrossrefWorkLike): Reference {
  const title = work.title?.[0]?.trim() || 'Untitled work';
  const authors = (work.author ?? [])
    .map((a) => {
      if (a.given && a.family) return `${a.given} ${a.family}`.trim();
      return (a.family ?? a.name ?? '').trim();
    })
    .filter(Boolean);

  const year =
    work.published?.['date-parts']?.[0]?.[0] ??
    work['published-print']?.['date-parts']?.[0]?.[0] ??
    work['published-online']?.['date-parts']?.[0]?.[0] ??
    new Date().getFullYear();

  return createReference({
    title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    year,
    type: mapCrossrefType(work.type),
    identifier: work.DOI,
    venue: work['container-title']?.[0] ?? work.publisher,
    abstract: work.abstract ? stripHtmlTags(work.abstract) : undefined,
    tags: work.subject ?? []
  });
}

export async function fetchUnpaywallPdfUrl(
  rawDoi: string,
  fetchFn: typeof fetch = fetch
): Promise<string | undefined> {
  const doi = normalizeDoi(rawDoi);
  if (!doi || !doi.startsWith('10.')) return undefined;
  try {
    const url = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=trama-app@users.noreply.github.com`;
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      best_oa_location?: { url_for_pdf?: string | null; url?: string | null } | null;
      oa_locations?: Array<{ url_for_pdf?: string | null; url?: string | null }>;
    };
    const pdfUrl =
      data.best_oa_location?.url_for_pdf ??
      data.oa_locations?.find((loc) => loc.url_for_pdf)?.url_for_pdf ??
      data.best_oa_location?.url ??
      undefined;
    return pdfUrl || undefined;
  } catch {
    return undefined;
  }
}

export async function fetchReferenceByDoi(
  rawDoi: string,
  fetchFn: typeof fetch = fetch
): Promise<Reference> {
  const doi = normalizeDoi(rawDoi);
  if (!doi || !doi.startsWith('10.')) {
    throw new Error('Invalid DOI. Expected format: 10.xxxx/...');
  }

  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  const response = await fetchFn(url, {
    headers: { Accept: 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`Could not resolve DOI (status ${response.status}).`);
  }

  const json = (await response.json()) as { message?: CrossrefWorkLike };
  if (!json.message) {
    throw new Error('Unexpected response from Crossref API.');
  }

  const ref = mapCrossrefWorkToReference(json.message);
  if (!ref.pdfUrl) {
    const oaPdf = await fetchUnpaywallPdfUrl(doi, fetchFn);
    if (oaPdf) {
      return { ...ref, pdfUrl: oaPdf };
    }
  }
  return ref;
}
