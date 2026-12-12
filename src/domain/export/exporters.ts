import {
  extractCitedReferencesFromTexts,
  formatMediaCaption,
  formatSectionHeading,
  getCslStyleMeta,
  getMediaListHeadings,
  type CitationStyle
} from '../citation/citationFormatter';
import {
  extractMediaListsFromSections,
  markdownLatexToLaTeX
} from '../editor/markdownLatex';
import {
  NOTE_CARD_TYPE_LABELS,
  type Reference,
  type ReferenceType,
  type ResearchProject
} from '../entities/types';
import { hasBlockingErrors, validateProjectStructure } from '../validators/validators';

const BIBTEX_TYPE_MAP: Record<ReferenceType, string> = {
  artigo: 'article',
  livro: 'book',
  capitulo: 'incollection',
  tese_dissertacao: 'phdthesis',
  documento_site: 'misc'
};

function escapeBibTeX(value: string): string {
  return value.replace(/[{}]/g, (ch) => (ch === '{' ? '\\{' : '\\}'));
}

export function referenceToBibTeX(ref: Reference): string {
  const entryType = BIBTEX_TYPE_MAP[ref.type];
  const fields: Array<[string, string]> = [
    ['title', ref.title],
    ['author', ref.authors.join(' and ')],
    ['year', String(ref.year)]
  ];

  if (ref.venue) {
    const venueField =
      ref.type === 'artigo'
        ? 'journal'
        : ref.type === 'livro' || ref.type === 'capitulo'
          ? 'publisher'
          : 'howpublished';
    fields.push([venueField, ref.venue]);
  }

  if (ref.identifier) {
    const idLower = ref.identifier.toLowerCase();
    if (idLower.startsWith('http://') || idLower.startsWith('https://')) {
      fields.push(['url', ref.identifier]);
    } else if (idLower.startsWith('10.') || idLower.includes('doi.org')) {
      fields.push(['doi', ref.identifier]);
    } else {
      fields.push(['isbn', ref.identifier]);
    }
  }

  if (ref.tags.length > 0) {
    fields.push(['keywords', ref.tags.join(', ')]);
  }

  const body = fields
    .map(([key, val]) => `  ${key} = {${escapeBibTeX(val)}}`)
    .join(',\n');

  return `@${entryType}{${ref.citeKey},\n${body}\n}`;
}

export function exportReferencesToBibTeX(references: Reference[]): string {
  return references.map(referenceToBibTeX).join('\n\n');
}

export function exportProjectToMarkdown(
  project: ResearchProject,
  style: CitationStyle = 'apa'
): string {
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const refById = new Map(project.references.map((r) => [r.id, r]));

  const parts: string[] = [`# ${project.title}`];
  if (project.description?.trim()) {
    parts.push('', project.description.trim());
  }

  for (const section of orderedSections) {
    parts.push('', `## ${formatSectionHeading(section.title, section.order, style)}`);
    if (section.content.trim()) {
      parts.push('', section.content.trim());
    }
  }

  const mediaLists = extractMediaListsFromSections(orderedSections);
  const mediaHeadings = getMediaListHeadings(style);

  if (mediaLists.figures.length > 0) {
    parts.push('', `## ${mediaHeadings.figures}`);
    for (const fig of mediaLists.figures) {
      const fmt = formatMediaCaption('figure', fig.number, fig.caption, fig.note, style);
      parts.push(`- ${fmt.listEntry} *(${fig.sectionTitle})*`);
    }
  }

  if (mediaLists.tables.length > 0) {
    parts.push('', `## ${mediaHeadings.tables}`);
    for (const tbl of mediaLists.tables) {
      const fmt = formatMediaCaption('table', tbl.number, tbl.caption, tbl.note, style);
      parts.push(`- ${fmt.listEntry} *(${tbl.sectionTitle})*`);
    }
  }

  const citedRefs = extractCitedReferencesFromTexts(
    orderedSections.map((s) => s.content),
    project.references,
    orderedSections.flatMap((s) => s.links.map((l) => l.referenceId))
  );

  const refsToList = citedRefs.length > 0 ? citedRefs : project.references;

  if (refsToList.length > 0) {
    parts.push('', '## References');
    for (const ref of refsToList) {
      const authors = ref.authors.join('; ');
      const venuePart = ref.venue ? ` *${ref.venue}*.` : '';
      const idPart = ref.identifier ? ` (${ref.identifier})` : '';
      parts.push(`- **${ref.citeKey}** — ${authors} (${ref.year}). ${ref.title}.${venuePart}${idPart}`);
    }
  }

  if (citedRefs.length > 0 && refsToList.length < refById.size) {
    parts.push(
      '',
      `> *Note: ${refById.size - refsToList.length} library reference(s) are not yet linked to any section.*`
    );
  }

  return parts.join('\n').trim() + '\n';
}

export function exportProjectToJson(project: ResearchProject): string {
  return JSON.stringify(project, null, 2);
}

export function exportNoteCardsToMarkdown(project: ResearchProject): string {
  const refById = new Map(project.references.map((r) => [r.id, r]));
  return project.noteCards
    .map((card) => {
      const ref = refById.get(card.referenceId);
      const yamlLines = [
        '---',
        `id: ${card.id}`,
        `type: ${NOTE_CARD_TYPE_LABELS[card.type]}`,
        ref ? `source: ${ref.citeKey}` : 'source: unknown',
        card.location ? `location: "${card.location.replace(/"/g, '\\"')}"` : null,
        card.concepts.length > 0 ? `tags: [${card.concepts.join(', ')}]` : null,
        '---'
      ].filter(Boolean);

      const wikiConcepts =
        card.concepts.length > 0
          ? `\n\nConcepts: ${card.concepts.map((c) => `[[${c}]]`).join(' ')}`
          : '';

      return `${yamlLines.join('\n')}\n${card.content}${wikiConcepts}`;
    })
    .join('\n\n---\n\n');
}

function escapeLaTeX(text: string): string {
  return text
    .replace(/([%$&#_])/g, '\\$1')
    .replace(/\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g, (_m, key: string, loc?: string) =>
      loc ? `\\cite[${loc}]{${key}}` : `\\cite{${key}}`
    );
}

export function exportProjectToLaTeX(
  project: ResearchProject,
  style: CitationStyle = 'abnt'
): string {
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const meta = getCslStyleMeta(style);
  const sectionCmd = meta.numberedHeadings ? 'section' : 'section*';
  const body = orderedSections
    .map((sec) => {
      const secBody = sec.content.trim()
        ? markdownLatexToLaTeX(sec.content.trim())
        : '% Section in progress';
      return `\\${sectionCmd}{${escapeLaTeX(sec.title)}}\n${secBody}`;
    })
    .join('\n\n');

  const mediaLists = extractMediaListsFromSections(orderedSections);
  const extraLists: string[] = [];
  if (mediaLists.figures.length > 0) extraLists.push('\\listoffigures');
  if (mediaLists.tables.length > 0) extraLists.push('\\listoftables');

  return [
    '\\documentclass[12pt,a4paper]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage[english]{babel}',
    '\\usepackage{amsmath,amssymb,graphicx}',
    `\\title{${escapeLaTeX(project.title)}}`,
    '\\begin{document}',
    '\\maketitle',
    ...extraLists,
    '',
    body,
    '',
    '\\bibliographystyle{plain}',
    '\\bibliography{trama-references}',
    '\\end{document}',
    ''
  ].join('\n');
}

export function parseProjectJson(raw: string): ResearchProject {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON file: expected a project object.');
  }

  const candidate = parsed as Partial<ResearchProject>;
  if (
    candidate.schemaVersion !== 1 ||
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    !Array.isArray(candidate.references) ||
    !Array.isArray(candidate.noteCards) ||
    !Array.isArray(candidate.sections)
  ) {
    throw new Error('Incompatible or incomplete project schema.');
  }

  const project = candidate as ResearchProject;
  const issues = validateProjectStructure(project);
  if (hasBlockingErrors(issues)) {
    throw new Error(`Project integrity error: ${issues[0]?.message ?? 'unknown error'}`);
  }

  return project;
}
