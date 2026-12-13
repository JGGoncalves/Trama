import type { NoteCard, Reference, ReferenceType } from '../entities/types';

export interface ReferenceFilter {
  query?: string;
  author?: string;
  year?: number | null;
  tag?: string;
  type?: ReferenceType | 'all';
}

function normalizeQuery(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterReferences(references: Reference[], filter: ReferenceFilter): Reference[] {
  const query = filter.query ? normalizeQuery(filter.query) : '';
  const authorFilter = filter.author ? normalizeQuery(filter.author) : '';
  const tagFilter = filter.tag ? normalizeQuery(filter.tag) : '';

  return references.filter((ref) => {
    if (filter.type && filter.type !== 'all' && ref.type !== filter.type) {
      return false;
    }
    if (filter.year && ref.year !== filter.year) {
      return false;
    }
    if (authorFilter) {
      const matchesAuthor = ref.authors.some((a) => normalizeQuery(a).includes(authorFilter));
      if (!matchesAuthor) return false;
    }
    if (tagFilter) {
      const matchesTag = ref.tags.some((t) => normalizeQuery(t) === tagFilter);
      if (!matchesTag) return false;
    }
    if (query) {
      const haystack = normalizeQuery(
        [
          ref.title,
          ref.citeKey,
          ref.authors.join(' '),
          String(ref.year),
          ref.identifier ?? '',
          ref.notes ?? '',
          ref.tags.join(' '),
          ref.abstract ?? '',
          ref.venue ?? ''
        ].join(' ')
      );
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export interface QuickCitationMatch {
  kind: 'note_card' | 'reference';
  reference: Reference;
  noteCard?: NoteCard;
  citationMarker: string;
  preview: string;
}

export function formatInlineCitation(ref: Reference, location?: string): string {
  return location ? `[@${ref.citeKey}, ${location}]` : `[@${ref.citeKey}]`;
}

export function searchQuickCitations(
  references: Reference[],
  noteCards: NoteCard[],
  query: string
): QuickCitationMatch[] {
  const q = normalizeQuery(query).replace(/^[@[\]]+/, '');
  const refById = new Map(references.map((r) => [r.id, r]));
  const matches: QuickCitationMatch[] = [];

  for (const card of noteCards) {
    const ref = refById.get(card.referenceId);
    if (!ref) continue;

    const haystack = normalizeQuery(
      [card.content, card.concepts.join(' '), card.location ?? '', ref.title, ref.authors.join(' '), ref.citeKey].join(
        ' '
      )
    );
    if (!q || haystack.includes(q)) {
      matches.push({
        kind: 'note_card',
        reference: ref,
        noteCard: card,
        citationMarker: formatInlineCitation(ref, card.location),
        preview: card.content
      });
    }
  }

  for (const ref of references) {
    const haystack = normalizeQuery([ref.title, ref.authors.join(' '), String(ref.year), ref.citeKey, ref.tags.join(' ')].join(' '));
    if (!q || haystack.includes(q)) {
      matches.push({
        kind: 'reference',
        reference: ref,
        citationMarker: formatInlineCitation(ref),
        preview: `${ref.authors.join(', ')} (${ref.year}). ${ref.title}`
      });
    }
  }

  return matches.slice(0, 25);
}
