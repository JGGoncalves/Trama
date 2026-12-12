import {
  buildDocumentNumericOrder,
  extractCitedReferencesFromTexts,
  formatBibliographyList,
  formatMediaCaption,
  formatSectionHeading,
  getCslStyleMeta,
  getMediaListHeadings,
  renderTextWithCitationStyle,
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

  const cfg = project.documentConfig;
  const paperMap: Record<NonNullable<typeof cfg>['pageSize'], string> = {
    a4: 'a4paper',
    letter: 'letterpaper',
    a5: 'a5paper',
    legal: 'legalpaper',
    executive: 'executivepaper'
  };
  const paperOpt = cfg ? paperMap[cfg.pageSize] : 'a4paper';
  const docOpts = [
    `${cfg?.fontSizePt ?? 12}pt`,
    paperOpt,
    ...(cfg?.columns === 2 ? ['twocolumn'] : [])
  ].join(',');

  const babelLang = cfg?.language ?? 'english';
  const preambleExtra: string[] = [];
  if (cfg) {
    const geomParts: string[] = [paperOpt];
    if (cfg.orientation === 'landscape') geomParts.push('landscape');
    const marginMap: Record<NonNullable<typeof cfg>['margins'], string> = {
      abnt: 'top=3cm,left=3cm,bottom=2cm,right=2cm',
      apa: 'margin=1in',
      ieee: 'top=0.75in,bottom=0.75in,left=0.625in,right=0.625in',
      compact: 'margin=1.5cm',
      wide: 'margin=3.5cm',
      standard: 'margin=2.5cm'
    };
    geomParts.push(marginMap[cfg.margins]);
    preambleExtra.push(`\\usepackage[${geomParts.join(',')}]{geometry}`);

    if (cfg.fontFamily === 'times') preambleExtra.push('\\usepackage{mathptmx}');
    else if (cfg.fontFamily === 'palatino') preambleExtra.push('\\usepackage{mathpazo}');
    else if (cfg.fontFamily === 'sans')
      preambleExtra.push('\\usepackage{helvet}', '\\renewcommand{\\familydefault}{\\sfdefault}');
    else if (cfg.fontFamily === 'garamond') preambleExtra.push('\\usepackage{ebgaramond}');

    if (cfg.lineSpacing === 1.5) {
      preambleExtra.push('\\usepackage{setspace}', '\\onehalfspacing');
    } else if (cfg.lineSpacing === 2.0) {
      preambleExtra.push('\\usepackage{setspace}', '\\doublespacing');
    }
  }

  const authorLine =
    cfg && cfg.authors.length > 0
      ? `\\author{${cfg.authors
          .map((a) => {
            const name = escapeLaTeX(a.name);
            const metaParts = [a.affiliation, a.email, a.corresponding ? 'Corresponding author' : '']
              .filter(Boolean)
              .map((x) => escapeLaTeX(x!));
            return metaParts.length > 0 ? `${name}\\thanks{${metaParts.join(' — ')}}` : name;
          })
          .join(' \\and ')}}`
      : null;

  const titleLine = cfg?.subtitle?.trim()
    ? `\\title{${escapeLaTeX(project.title)} \\\\ \\large ${escapeLaTeX(cfg.subtitle.trim())}}`
    : `\\title{${escapeLaTeX(project.title)}}`;

  const dateLine = cfg?.dateText?.trim() ? `\\date{${escapeLaTeX(cfg.dateText.trim())}}` : null;

  const abstractLines: string[] = [];
  if (cfg?.abstractText?.trim()) {
    abstractLines.push(
      '\\begin{abstract}',
      escapeLaTeX(cfg.abstractText.trim()),
      ...(cfg.keywords?.trim() ? [`\\par\\textbf{Keywords:} ${escapeLaTeX(cfg.keywords.trim())}`] : []),
      '\\end{abstract}'
    );
  }

  return [
    `\\documentclass[${docOpts}]{article}`,
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[T1]{fontenc}',
    `\\usepackage[${babelLang}]{babel}`,
    '\\usepackage{amsmath,amssymb,graphicx}',
    ...preambleExtra,
    titleLine,
    ...(authorLine ? [authorLine] : []),
    ...(dateLine ? [dateLine] : []),
    '\\begin{document}',
    '\\maketitle',
    ...abstractLines,
    ...(cfg?.includeToc ? ['\\tableofcontents'] : []),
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

function escapeTypst(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/#/g, '\\#')
    .replace(/\$/g, '\\$')
    .replace(/</g, '\\<')
    .replace(/>/g, '\\>')
    .replace(/@/g, '\\@')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_');
}

function markdownToTypstBody(raw: string): string {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\s*---pagebreak---\s*/gi, '\n\n#pagebreak()\n\n')
    .split('\n');

  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    if (trimmed === '#pagebreak()') {
      out.push('#pagebreak()');
      continue;
    }
    if (trimmed.startsWith('### ')) {
      out.push(`=== ${escapeTypst(trimmed.slice(4))}`);
      continue;
    }
    if (trimmed.startsWith('## ')) {
      out.push(`== ${escapeTypst(trimmed.slice(3))}`);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      out.push(`#quote(block: true)[${escapeTypst(trimmed.slice(2))}]`);
      continue;
    }
    // Extract **bold**, *italic*, and $math$ before escaping Typst specials
    const tokens: string[] = [];
    const tokenized = trimmed
      .replace(/\*\*([^*]+)\*\*/g, (_m, inner: string) => {
        const idx = tokens.length;
        tokens.push(`#strong[${escapeTypst(inner)}]`);
        return `@@TYPSTTOK${idx}@@`;
      })
      .replace(/\*([^*]+)\*/g, (_m, inner: string) => {
        const idx = tokens.length;
        tokens.push(`#emph[${escapeTypst(inner)}]`);
        return `@@TYPSTTOK${idx}@@`;
      })
      .replace(/\$([^$]+)\$/g, (_m, inner: string) => {
        const idx = tokens.length;
        tokens.push(`$${inner}$`);
        return `@@TYPSTTOK${idx}@@`;
      });
    let converted = escapeTypst(tokenized);
    converted = converted.replace(/\\@\\@TYPSTTOK(\d+)\\@\\@/g, (_m, i: string) => tokens[Number(i)] ?? '');
    out.push(converted);
  }
  return out.join('\n');
}

export function exportProjectToTypst(
  project: ResearchProject,
  style: CitationStyle = 'abnt'
): string {
  const cfg = project.documentConfig;
  const styleMeta = getCslStyleMeta(style);
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const allTexts = orderedSections.map((s) => s.content);
  const allLinkedIds = orderedSections.flatMap((s) => s.links.map((l) => l.referenceId));
  const numericOrder = buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);

  const paper = cfg?.pageSize === 'letter' ? 'us-letter' : cfg?.pageSize ?? 'a4';
  const marginBlock =
    cfg?.margins === 'abnt'
      ? '(top: 3cm, left: 3cm, bottom: 2cm, right: 2cm)'
      : cfg?.margins === 'apa'
        ? '(x: 1in, y: 1in)'
        : cfg?.margins === 'ieee'
          ? '(top: 0.75in, bottom: 0.75in, x: 0.625in)'
          : cfg?.margins === 'compact'
            ? '(x: 1.5cm, y: 1.5cm)'
            : cfg?.margins === 'wide'
              ? '(x: 3.5cm, y: 3.5cm)'
              : '(x: 2.5cm, y: 2.5cm)';
  const font =
    cfg?.fontFamily === 'sans'
      ? '("Helvetica Neue", "Arial")'
      : cfg?.fontFamily === 'palatino'
        ? '("Palatino", "Georgia")'
        : cfg?.fontFamily === 'garamond'
          ? '("EB Garamond", "Georgia")'
          : '("Times New Roman", "Georgia")';
  const langCode =
    cfg?.language === 'portuguese' ? 'pt' : cfg?.language === 'spanish' ? 'es' : 'en';

  const body = orderedSections
    .map((sec) => {
      const rendered = renderTextWithCitationStyle(
        sec.content,
        project.references,
        style,
        new Map(numericOrder)
      );
      const heading = formatSectionHeading(sec.title, sec.order, style);
      const headingBlock = styleMeta.centeredLevel1
        ? `#align(center)[= ${escapeTypst(heading)}]`
        : `= ${escapeTypst(heading)}`;
      return `${headingBlock}\n\n${markdownToTypstBody(rendered) || '// Section in progress'}`;
    })
    .join('\n\n');

  const citedRefs = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
  const refsForBib = citedRefs.length > 0 ? citedRefs : project.references;
  const formattedRefs = formatBibliographyList(refsForBib, style, numericOrder);

  const isApa = style === 'apa';
  const pageHeader = isApa
    ? 'header: align(right)[#context counter(page).display()], numbering: none'
    : 'numbering: "1"';
  const parRule = isApa
    ? 'leading: 1.3em, justify: false, first-line-indent: (amount: 0.5in, all: true)'
    : `leading: ${cfg?.lineSpacing === 2.0 ? '1.3em' : cfg?.lineSpacing === 1.5 ? '0.95em' : '0.65em'}, justify: true`;

  return [
    `#set page(paper: "${paper}", flipped: ${cfg?.orientation === 'landscape'}, margin: ${marginBlock}, columns: ${cfg?.columns ?? 1}, ${pageHeader})`,
    `#set text(font: ${font}, size: ${cfg?.fontSizePt ?? 12}pt, lang: "${langCode}")`,
    `#set par(${parRule})`,
    '',
    `#align(center)[`,
    `  #text(size: 1.45em, weight: "bold")[${escapeTypst(project.title)}]`,
    ...(cfg?.subtitle?.trim()
      ? [`  \\ #text(size: 1.08em, style: "italic")[${escapeTypst(cfg.subtitle.trim())}]`]
      : []),
    ...(cfg && cfg.authors.length > 0
      ? [
          `  \\ #text(size: 0.95em)[${escapeTypst(
            cfg.authors
              .map(
                (a) =>
                  `${a.name}${a.corresponding ? '*' : ''}${a.affiliation ? ` (${a.affiliation})` : ''}`
              )
              .join(' • ')
          )}]`
        ]
      : []),
    ...(cfg?.dateText?.trim() ? [`  \\ #text(size: 0.9em)[${escapeTypst(cfg.dateText.trim())}]`] : []),
    `]`,
    '',
    ...(cfg?.abstractText?.trim()
      ? [
          `#block(inset: 10pt, stroke: (left: 2pt + luma(160)))[`,
          `  *Abstract:* ${escapeTypst(cfg.abstractText.trim())}`,
          ...(cfg.keywords?.trim()
            ? [`  \\ *Keywords:* ${escapeTypst(cfg.keywords.trim())}`]
            : []),
          `]`,
          ''
        ]
      : []),
    ...(cfg?.includeToc ? ['#outline()', ''] : []),
    body,
    ...(formattedRefs.length > 0
      ? [
          '',
          ...(style === 'apa' || style === 'abnt' ? ['#pagebreak()', ''] : []),
          styleMeta.centeredLevel1
            ? `#align(center)[= ${escapeTypst(styleMeta.bibliographyHeading)}]`
            : `= ${escapeTypst(styleMeta.bibliographyHeading)}`,
          '',
          ...formattedRefs.map((entry) =>
            isApa
              ? `#block(below: 8pt)[#par(first-line-indent: 0pt, hanging-indent: 0.5in)[${escapeTypst(entry)}]]`
              : `#block(below: 8pt)[${escapeTypst(entry)}]`
          )
        ]
      : []),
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
