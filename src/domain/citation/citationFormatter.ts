import type { NoteCardType, Reference } from '../entities/types';

export type CitationStyle = 'apa' | 'abnt' | 'ieee' | 'vancouver' | 'chicago' | 'mla';
export type CitationPlacement = 'parenthetical' | 'narrative';

export interface CslStyleMeta {
  id: CitationStyle;
  label: string;
  numberedHeadings: boolean;
  centeredLevel1: boolean;
  bibliographyHeading: string;
  citationMode: 'author-date' | 'numeric' | 'author-page';
}

export const CSL_STYLE_CATALOG: CslStyleMeta[] = [
  {
    id: 'apa',
    label: 'APA 7',
    numberedHeadings: false,
    centeredLevel1: true,
    bibliographyHeading: 'References',
    citationMode: 'author-date'
  },
  {
    id: 'abnt',
    label: 'ABNT',
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: 'REFERÊNCIAS',
    citationMode: 'author-date'
  },
  {
    id: 'ieee',
    label: 'IEEE',
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: 'References',
    citationMode: 'numeric'
  },
  {
    id: 'vancouver',
    label: 'Vancouver',
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: 'References',
    citationMode: 'numeric'
  },
  {
    id: 'chicago',
    label: 'Chicago',
    numberedHeadings: false,
    centeredLevel1: false,
    bibliographyHeading: 'Bibliography',
    citationMode: 'author-date'
  },
  {
    id: 'mla',
    label: 'MLA 9',
    numberedHeadings: false,
    centeredLevel1: false,
    bibliographyHeading: 'Works Cited',
    citationMode: 'author-page'
  }
];

export function getCslStyleMeta(style: CitationStyle): CslStyleMeta {
  return CSL_STYLE_CATALOG.find((s) => s.id === style) ?? CSL_STYLE_CATALOG[0]!;
}

/**
 * Formats a section heading according to the active academic norm.
 * APA 7, Chicago, and MLA Level 1 headings are unnumbered; ABNT, IEEE, and Vancouver use progressive numbering.
 */
export function formatSectionHeading(title: string, order: number, style: CitationStyle): string {
  const cleanTitle = title.trim();
  const meta = getCslStyleMeta(style);
  if (!meta.numberedHeadings) {
    return cleanTitle;
  }
  return `${order + 1}. ${cleanTitle}`;
}

export interface FormattedMediaCaption {
  label: string;
  title: string;
  notePrefix: string;
  noteText?: string;
  inlineTitle: boolean;
  italicTitle: boolean;
  uppercaseLabel: boolean;
  listEntry: string;
}

export function getMediaListHeadings(style: CitationStyle): {
  figures: string;
  tables: string;
} {
  if (style === 'abnt') {
    return { figures: 'Lista de Figuras', tables: 'Lista de Tabelas' };
  }
  return { figures: 'List of Figures', tables: 'List of Tables' };
}

/**
 * Formats Figure and Table captions, notes/sources, and automatic list entries
 * according to the active academic norm (APA 7, ABNT, IEEE, Vancouver, Chicago, MLA 9).
 */
export function formatMediaCaption(
  kind: 'figure' | 'table',
  number: number,
  rawTitle: string,
  rawNote: string | undefined,
  style: CitationStyle,
  options?: { isAdapted?: boolean; referenceLabel?: string }
): FormattedMediaCaption {
  const title = rawTitle.trim() || (kind === 'figure' ? `Untitled figure ${number}` : `Untitled table ${number}`);
  let noteText = rawNote?.trim() || undefined;
  if (options?.isAdapted && options.referenceLabel) {
    const adaptedPrefix = style === 'abnt' ? `Adaptado de ${options.referenceLabel}` : `Adapted from ${options.referenceLabel}`;
    noteText = noteText ? `${adaptedPrefix}. ${noteText}` : `${adaptedPrefix}.`;
  }

  switch (style) {
    case 'apa': {
      const label = kind === 'figure' ? `Figure ${number}` : `Table ${number}`;
      return {
        label,
        title,
        notePrefix: 'Note.',
        noteText,
        inlineTitle: false,
        italicTitle: true,
        uppercaseLabel: false,
        listEntry: `${label}. ${title}`
      };
    }
    case 'abnt': {
      const label = kind === 'figure' ? `Figura ${number}` : `Tabela ${number}`;
      return {
        label,
        title,
        notePrefix: 'Fonte:',
        noteText,
        inlineTitle: true,
        italicTitle: false,
        uppercaseLabel: false,
        listEntry: `${label} – ${title}`
      };
    }
    case 'ieee': {
      const label = kind === 'figure' ? `Fig. ${number}.` : `TABLE ${number}`;
      return {
        label,
        title,
        notePrefix: 'Note:',
        noteText,
        inlineTitle: true,
        italicTitle: false,
        uppercaseLabel: kind === 'table',
        listEntry: `${label} ${title}`
      };
    }
    case 'vancouver': {
      const label = kind === 'figure' ? `Figure ${number}.` : `Table ${number}.`;
      return {
        label,
        title,
        notePrefix: 'Note:',
        noteText,
        inlineTitle: true,
        italicTitle: false,
        uppercaseLabel: false,
        listEntry: `${label} ${title}`
      };
    }
    case 'chicago': {
      const label = kind === 'figure' ? `Figure ${number}.` : `Table ${number}.`;
      return {
        label,
        title,
        notePrefix: 'Source:',
        noteText,
        inlineTitle: true,
        italicTitle: false,
        uppercaseLabel: false,
        listEntry: `${label} ${title}`
      };
    }
    case 'mla': {
      const label = kind === 'figure' ? `Fig. ${number}.` : `Table ${number}.`;
      return {
        label,
        title,
        notePrefix: 'Source:',
        noteText,
        inlineTitle: true,
        italicTitle: false,
        uppercaseLabel: false,
        listEntry: `${label} ${title}`
      };
    }
  }
}

function extractLastName(fullName: string): string {
  const clean = fullName.trim();
  if (!clean) return 'Autor';
  if (clean.includes(',')) {
    return (clean.split(',')[0] ?? clean).trim();
  }
  const parts = clean.split(/\s+/);
  return parts.at(-1) ?? clean;
}

function formatAuthorInverted(fullName: string): string {
  const clean = fullName.trim();
  if (!clean) return 'AUTOR';
  if (clean.includes(',')) return clean;
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return clean;
  const last = parts.at(-1) ?? '';
  const given = parts.slice(0, -1).join(' ');
  return `${last}, ${given}`;
}

export function formatInlineCitationStyled(
  ref: Reference,
  style: CitationStyle,
  placement: CitationPlacement = 'parenthetical',
  location?: string,
  numericIndex?: number
): string {
  const lastNames = ref.authors.map(extractLastName);
  const locPart = location?.trim() ? `, ${location.trim()}` : '';

  if (style === 'ieee') {
    const idx = numericIndex ?? 1;
    return location?.trim() ? `[${idx}, ${location.trim()}]` : `[${idx}]`;
  }

  if (style === 'vancouver') {
    const idx = numericIndex ?? 1;
    return location?.trim() ? `(${idx}, ${location.trim()})` : `(${idx})`;
  }

  if (style === 'mla') {
    const pageOnly = location?.trim() ? ` ${location.trim().replace(/^p\.\s*/i, '')}` : '';
    const mlaAuthors =
      lastNames.length >= 3
        ? `${lastNames[0] ?? 'Author'} et al.`
        : lastNames.length === 2
          ? `${lastNames[0]} and ${lastNames[1]}`
          : (lastNames[0] ?? 'Author');
    if (placement === 'parenthetical') {
      return `(${mlaAuthors}${pageOnly})`;
    }
    return pageOnly ? `${mlaAuthors} (${pageOnly.trim()})` : mlaAuthors;
  }

  if (style === 'chicago') {
    const chiAuthors =
      lastNames.length >= 4
        ? `${lastNames[0] ?? 'Author'} et al.`
        : lastNames.length === 2
          ? `${lastNames[0]} and ${lastNames[1]}`
          : lastNames.length === 3
            ? `${lastNames[0]}, ${lastNames[1]}, and ${lastNames[2]}`
            : (lastNames[0] ?? 'Author');
    if (placement === 'parenthetical') {
      return `(${chiAuthors} ${ref.year}${locPart})`;
    }
    return `${chiAuthors} (${ref.year}${locPart})`;
  }

  if (style === 'abnt') {
    const etAl = lastNames.length > 3;
    const authorLabelUpper = etAl
      ? `${(lastNames[0] ?? 'AUTOR').toUpperCase()} et al.`
      : lastNames.map((n) => n.toUpperCase()).join('; ');

    if (placement === 'parenthetical') {
      return `(${authorLabelUpper}, ${ref.year}${locPart})`;
    }

    const authorLabelNarrative = etAl
      ? `${lastNames[0] ?? 'Autor'} et al.`
      : lastNames.length === 2
        ? `${lastNames[0]} e ${lastNames[1]}`
        : lastNames.join(', ');

    return `${authorLabelNarrative} (${ref.year}${locPart})`;
  }

  // APA 7
  const etAlApa = lastNames.length >= 3;
  const apaParentheticalAuthors = etAlApa
    ? `${lastNames[0] ?? 'Author'} et al.`
    : lastNames.length === 2
      ? `${lastNames[0]} & ${lastNames[1]}`
      : (lastNames[0] ?? 'Author');

  if (placement === 'parenthetical') {
    return `(${apaParentheticalAuthors}, ${ref.year}${locPart})`;
  }

  const apaNarrativeAuthors = etAlApa
    ? `${lastNames[0] ?? 'Author'} et al.`
    : lastNames.length === 2
      ? `${lastNames[0]} and ${lastNames[1]}`
      : (lastNames[0] ?? 'Author');

  return `${apaNarrativeAuthors} (${ref.year}${locPart})`;
}

export function formatBibliographyEntry(
  ref: Reference,
  style: CitationStyle,
  numericIndex?: number
): string {
  if (style === 'ieee') {
    const ieeeAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const [last, given] = inverted.split(',').map((s) => s.trim());
      if (!given) return last ?? 'Author';
      const initials = given
        .split(/\s+/)
        .map((p) => `${p[0]?.toUpperCase() ?? ''}.`)
        .join(' ');
      return `${initials} ${last}`;
    });
    const authorsStr =
      ieeeAuthors.length > 3 ? `${ieeeAuthors[0]} et al.` : ieeeAuthors.join(', ');
    const venuePart = ref.venue ? ` ${ref.venue},` : '';
    const idPart = ref.identifier
      ? ref.identifier.startsWith('10.')
        ? ` doi: ${ref.identifier}.`
        : ` ${ref.identifier}.`
      : '';
    const idx = numericIndex ?? 1;
    return `[${idx}] ${authorsStr}, "${ref.title},"${venuePart} ${ref.year}.${idPart}`
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (style === 'vancouver') {
    const vanAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const [last, given] = inverted.split(',').map((s) => s.trim());
      if (!given) return last ?? 'Author';
      const initials = given
        .split(/\s+/)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('');
      return `${last} ${initials}`;
    });
    const authorsStr =
      vanAuthors.length > 6
        ? `${vanAuthors.slice(0, 6).join(', ')}, et al`
        : vanAuthors.join(', ');
    const venuePart = ref.venue ? ` ${ref.venue}.` : '';
    const idx = numericIndex ?? 1;
    return `${idx}. ${authorsStr}. ${ref.title}.${venuePart} ${ref.year}.`
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (style === 'chicago') {
    const first = formatAuthorInverted(ref.authors[0] ?? 'Author');
    const rest = ref.authors.slice(1);
    const authorsStr =
      rest.length > 0 ? `${first}, and ${rest.join(', ')}` : first;
    const venuePart = ref.venue ? ` ${ref.venue}.` : '';
    const idPart = ref.identifier ? ` ${ref.identifier}.` : '';
    return `${authorsStr}. ${ref.year}. "${ref.title}."${venuePart}${idPart}`
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (style === 'mla') {
    const first = formatAuthorInverted(ref.authors[0] ?? 'Author');
    const authorsStr =
      ref.authors.length >= 3
        ? `${first}, et al`
        : ref.authors.length === 2
          ? `${first}, and ${ref.authors[1]}`
          : first;
    const venuePart = ref.venue ? ` ${ref.venue},` : '';
    const idPart = ref.identifier ? ` ${ref.identifier}.` : '';
    return `${authorsStr}. "${ref.title}."${venuePart} ${ref.year}.${idPart}`
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (style === 'abnt') {
    const formattedAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const commaIdx = inverted.indexOf(',');
      if (commaIdx === -1) return inverted.toUpperCase();
      return `${inverted.slice(0, commaIdx).toUpperCase()}${inverted.slice(commaIdx)}`;
    });

    const authorsStr =
      formattedAuthors.length > 3
        ? `${formattedAuthors[0]} et al.`
        : formattedAuthors.join('; ');

    const venuePart = ref.venue ? ` ${ref.venue},` : '';
    const idPart = ref.identifier
      ? ref.identifier.startsWith('http')
        ? ` Disponível em: ${ref.identifier}.`
        : ` DOI/ID: ${ref.identifier}.`
      : '';

    return `${authorsStr.replace(/\.$/, '')}. ${ref.title}.${venuePart} ${ref.year}.${idPart}`
      .replace(/\s+/g, ' ')
      .trim();
  }

  // APA 7
  const apaAuthors = ref.authors.map((a) => {
    const inverted = formatAuthorInverted(a);
    const [last, given] = inverted.split(',').map((s) => s.trim());
    if (!given) return last ?? 'Author';
    const initials = given
      .split(/\s+/)
      .map((p) => `${p[0]?.toUpperCase() ?? ''}.`)
      .join(' ');
    return `${last}, ${initials}`;
  });

  const authorsStr =
    apaAuthors.length > 1
      ? `${apaAuthors.slice(0, -1).join(', ')}, & ${apaAuthors.at(-1)}`
      : (apaAuthors[0] ?? 'Author');

  const venuePart = ref.venue ? ` ${ref.venue}.` : '';
  const idPart = ref.identifier ? ` ${ref.identifier}` : '';
  return `${authorsStr} (${ref.year}). ${ref.title}.${venuePart}${idPart}`.replace(/\s+/g, ' ').trim();
}

export function formatBibliographyList(
  references: Reference[],
  style: CitationStyle,
  numericOrder?: Map<string, number>
): string[] {
  const meta = getCslStyleMeta(style);
  if (meta.citationMode === 'numeric') {
    const ordered = numericOrder
      ? [...references].sort((a, b) => {
          const oa = numericOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const ob = numericOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return oa - ob;
        })
      : references;
    return ordered.map((r, idx) =>
      formatBibliographyEntry(r, style, numericOrder?.get(r.id) ?? idx + 1)
    );
  }

  const sorted = [...references].sort((a, b) => {
    const aLast = extractLastName(a.authors[0] ?? '').toLowerCase();
    const bLast = extractLastName(b.authors[0] ?? '').toLowerCase();
    if (aLast !== bLast) return aLast.localeCompare(bLast);
    return a.year - b.year;
  });

  return sorted.map((r) => formatBibliographyEntry(r, style));
}

export function buildDocumentNumericOrder(
  texts: string[],
  references: Reference[],
  extraReferenceIds: string[] = []
): Map<string, number> {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const refById = new Map(references.map((r) => [r.id, r]));
  const order = new Map<string, number>();

  const regex = /\[@([a-zA-Z0-9_-]+)(?:,\s*[^\]]+)?\]/g;
  for (const text of texts) {
    let match: RegExpExecArray | null = regex.exec(text);
    while (match !== null) {
      const ref = refByKey.get((match[1] ?? '').toLowerCase());
      if (ref && !order.has(ref.id)) {
        order.set(ref.id, order.size + 1);
      }
      match = regex.exec(text);
    }
    regex.lastIndex = 0;
  }

  for (const id of extraReferenceIds) {
    const ref = refById.get(id);
    if (ref && !order.has(ref.id)) {
      order.set(ref.id, order.size + 1);
    }
  }

  return order;
}

export function renderTextWithCitationStyle(
  text: string,
  references: Reference[],
  style: CitationStyle,
  sharedNumericOrder?: Map<string, number>
): string {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const numericOrder = sharedNumericOrder ?? new Map<string, number>();
  return text.replace(/\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g, (full, key: string, loc?: string) => {
    const ref = refByKey.get(key.toLowerCase());
    if (!ref) return full;
    let numIdx = numericOrder.get(ref.id);
    if (numIdx === undefined) {
      numIdx = numericOrder.size + 1;
      numericOrder.set(ref.id, numIdx);
    }
    return formatInlineCitationStyled(ref, style, 'parenthetical', loc, numIdx);
  });
}

/**
 * Removes every `[@citeKey]` / `[@citeKey, p. 12]` marker of one reference from a text,
 * also cleaning the extra whitespace left behind. Used when a source is unlinked from a section.
 */
export function stripCitationMarkers(text: string, citeKey: string): string {
  const escaped = citeKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`[ \\t]?\\[@${escaped}(?:,\\s*[^\\]]+)?\\]`, 'gi');
  return text.replace(regex, '').replace(/[ \t]+([.,;:!?])/g, '$1');
}

export function exportReferencesToCslJson(references: Reference[]): string {
  const typeMap: Record<Reference['type'], string> = {
    artigo: 'article-journal',
    livro: 'book',
    capitulo: 'chapter',
    tese_dissertacao: 'thesis',
    documento_site: 'webpage'
  };

  const items = references.map((ref) => {
    const authors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const [family, given] = inverted.split(',').map((s) => s.trim());
      return given ? { family: family ?? a, given } : { family: family ?? a };
    });

    const item: Record<string, unknown> = {
      id: ref.citeKey,
      type: typeMap[ref.type],
      title: ref.title,
      author: authors,
      issued: { 'date-parts': [[ref.year]] }
    };

    if (ref.venue) item['container-title'] = ref.venue;
    if (ref.identifier) {
      if (ref.identifier.startsWith('http')) {
        item.URL = ref.identifier;
      } else {
        item.DOI = ref.identifier;
      }
    }
    if (ref.abstract) item.abstract = ref.abstract;
    return item;
  });

  return JSON.stringify(items, null, 2);
}

/**
 * Formats a NoteCard passage + citationMarker for insertion into a manuscript section,
 * differentiating all 6 academic card types (direct quote short/long, paraphrase, analytical note,
 * methodology, empirical finding, and counter-argument).
 */
export function formatCardInsertionForSection(
  type: NoteCardType,
  content: string,
  citationMarker: string
): { text: string; block: boolean } {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return { text: citationMarker, block: false };
  }

  switch (type) {
    case 'citacao_direta': {
      const stripped = clean.replace(/^["“]|["”]$/g, '').trim();
      const wordCount = stripped.split(/\s+/).filter(Boolean).length;
      if (wordCount > 40) {
        return { text: `> "${stripped}" ${citationMarker}`, block: true };
      }
      return { text: `"${stripped}" ${citationMarker}`, block: false };
    }
    case 'parafrase':
      return { text: `${clean} ${citationMarker}`, block: false };
    case 'nota_analitica':
      return { text: `**Analytical note:** ${clean} ${citationMarker}`, block: true };
    case 'metodologia':
      return { text: `**Methodological note:** ${clean} ${citationMarker}`, block: true };
    case 'resultado_empirico':
      return { text: `**Empirical finding:** ${clean} ${citationMarker}`, block: true };
    case 'contra_argumento':
      return { text: `**Counter-argument:** ${clean} ${citationMarker}`, block: true };
  }
}

export function extractCitedReferencesFromTexts(
  texts: string[],
  references: Reference[],
  extraReferenceIds: string[] = []
): Reference[] {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const refById = new Map(references.map((r) => [r.id, r]));
  const found = new Map<string, Reference>();

  for (const id of extraReferenceIds) {
    const ref = refById.get(id);
    if (ref) found.set(ref.id, ref);
  }

  const regex = /\[@([a-zA-Z0-9_-]+)(?:,\s*[^\]]+)?\]/g;
  for (const text of texts) {
    let match: RegExpExecArray | null = regex.exec(text);
    while (match !== null) {
      const key = (match[1] ?? '').toLowerCase();
      const ref = refByKey.get(key);
      if (ref) found.set(ref.id, ref);
      match = regex.exec(text);
    }
    regex.lastIndex = 0;
  }

  return Array.from(found.values());
}
