import type { Reference } from '../entities/types';

export interface DuplicateMatch {
  existing: Reference;
  reason: 'identifier' | 'citeKey' | 'title_year';
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeIdentifier(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/i, '')
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//, 'arxiv:')
    .replace(/\.pdf$/i, '')
    .replace(/(arxiv:[^/]+)v\d+$/i, '$1')
    .replace(/[^a-z0-9./_-]/g, '');
}

export function findDuplicateReference(
  candidate: Pick<Reference, 'title' | 'year' | 'identifier' | 'citeKey'>,
  existingReferences: Reference[]
): DuplicateMatch | null {
  const candId = candidate.identifier ? normalizeIdentifier(candidate.identifier) : '';
  const candTitle = normalizeText(candidate.title);
  const candKey = candidate.citeKey.trim().toLowerCase();

  for (const ref of existingReferences) {
    if (candId && ref.identifier && normalizeIdentifier(ref.identifier) === candId) {
      return { existing: ref, reason: 'identifier' };
    }
    if (candTitle && ref.year === candidate.year && normalizeText(ref.title) === candTitle) {
      return { existing: ref, reason: 'title_year' };
    }
    if (
      candKey &&
      ref.citeKey.toLowerCase() === candKey &&
      ref.year === candidate.year &&
      (!candId || !ref.identifier)
    ) {
      return { existing: ref, reason: 'citeKey' };
    }
  }

  return null;
}
