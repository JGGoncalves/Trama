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
  isLikelyInlineMath,
  latexMathToTypstMath,
  markdownLatexToLaTeX,
  resolveMediaCrossReferences
} from '../editor/markdownLatex';
import {
  NOTE_CARD_TYPE_LABELS,
  type DocumentLayoutConfig,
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
  return value
    .replace(/[{}]/g, (ch) => (ch === '{' ? '\\{' : '\\}'))
    .replace(/([%&#_])/g, '\\$1');
}

export function referenceToBibTeX(ref: Reference): string {
  const entryType = BIBTEX_TYPE_MAP[ref.type];
  const fields: Array<[string, string, boolean]> = [
    ['title', ref.title, false],
    ['author', ref.authors.join(' and '), false],
    ['year', String(ref.year), true]
  ];

  if (ref.venue) {
    const venueField =
      ref.type === 'artigo'
        ? 'journal'
        : ref.type === 'capitulo'
          ? 'booktitle'
          : ref.type === 'livro'
            ? 'publisher'
            : 'howpublished';
    fields.push([venueField, ref.venue, false]);
  }

  if (ref.identifier) {
    const idLower = ref.identifier.toLowerCase();
    if (idLower.startsWith('http://') || idLower.startsWith('https://')) {
      fields.push(['url', ref.identifier, true]);
    } else if (idLower.startsWith('10.') || idLower.includes('doi.org')) {
      fields.push(['doi', ref.identifier, true]);
    } else {
      fields.push(['isbn', ref.identifier, true]);
    }
  }

  if (ref.tags.length > 0) {
    fields.push(['keywords', ref.tags.join(', '), false]);
  }

  const body = fields
    .map(([key, val, raw]) => `  ${key} = {${raw ? val : escapeBibTeX(val)}}`)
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

  const mediaLists = extractMediaListsFromSections(orderedSections);

  for (const section of orderedSections) {
    parts.push('', `## ${formatSectionHeading(section.title, section.order, style)}`);
    if (section.content.trim()) {
      const resolved = resolveMediaCrossReferences(section.content.trim(), mediaLists, style)
        .replace(/^=====\s+/gm, '##### ')
        .replace(/^====\s+/gm, '#### ')
        .replace(/^===\s+/gm, '### ')
        .replace(/^==\s+/gm, '## ')
        .replace(/^=\s+/gm, '# ')
        .replace(/^#pagebreak\(\)\s*$/gim, '---pagebreak---');
      parts.push('', resolved);
    }
  }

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
  const tokens: string[] = [];
  const tokenized = text.replace(
    /\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g,
    (_m, key: string, loc?: string) => {
      const idx = tokens.length;
      const safeLoc = loc ? loc.replace(/([%$&#_])/g, '\\$1') : '';
      tokens.push(loc ? `\\cite[${safeLoc}]{${key}}` : `\\cite{${key}}`);
      return `@@TRAMACITE${idx}@@`;
    }
  );
  const escaped = tokenized.replace(/([%$&#_])/g, '\\$1');
  return escaped.replace(/@@TRAMACITE(\d+)@@/g, (_m, idx: string) => tokens[Number(idx)] ?? '');
}

export function exportProjectToLaTeX(
  project: ResearchProject,
  style: CitationStyle = 'abnt'
): string {
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const mediaLists = extractMediaListsFromSections(orderedSections);
  const meta = getCslStyleMeta(style);
  const sectionCmd = meta.numberedHeadings ? 'section' : 'section*';
  const body = orderedSections
    .map((sec) => {
      const resolved = resolveMediaCrossReferences(sec.content.trim(), mediaLists, style);
      const secBody = resolved
        ? markdownLatexToLaTeX(resolved)
        : '% Section in progress';
      return `\\${sectionCmd}{${escapeLaTeX(sec.title)}}\n${secBody}`;
    })
    .join('\n\n');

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
    .replace(/_/g, '\\_')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/~/g, '\\~')
    .replace(/\/\//g, '\\/\\/')
    .replace(/\/\*/g, '\\/*');
}

export const TYPST_NATIVE_BIB_STYLES: Array<{ id: string; label: string }> = [
  { id: '', label: 'Auto (Follow Editor Norm)' },
  { id: 'abnt.csl', label: 'Typst Native: ABNT (NBR 6023)' },
  { id: 'apa', label: 'Typst Native: APA 7' },
  { id: 'ieee', label: 'Typst Native: IEEE' },
  { id: 'chicago-author-date', label: 'Typst Native: Chicago (Author-Date)' },
  { id: 'chicago-notes', label: 'Typst Native: Chicago (Notes)' },
  { id: 'modern-language-association', label: 'Typst Native: MLA 9' },
  { id: 'vancouver', label: 'Typst Native: Vancouver' },
  { id: 'nature', label: 'Typst Native: Nature' },
  { id: 'harvard-cite-them-right', label: 'Typst Native: Harvard' },
  { id: 'springer-lecture-notes-in-computer-science', label: 'Typst Native: Springer LNCS' },
  { id: 'association-for-computing-machinery', label: 'Typst Native: ACM' }
];

export function mapTypstBibStyleToCitationStyle(
  typstBibStyle?: string,
  fallback: CitationStyle = 'abnt'
): CitationStyle {
  switch (typstBibStyle) {
    case 'abnt.csl':
      return 'abnt';
    case 'apa':
    case 'harvard-cite-them-right':
      return 'apa';
    case 'ieee':
    case 'springer-lecture-notes-in-computer-science':
    case 'association-for-computing-machinery':
      return 'ieee';
    case 'vancouver':
    case 'nature':
      return 'vancouver';
    case 'chicago-author-date':
    case 'chicago-notes':
      return 'chicago';
    case 'modern-language-association':
      return 'mla';
    default:
      return fallback;
  }
}

export function mapCitationStyleToTypstBibStyle(style: CitationStyle): string {
  switch (style) {
    case 'abnt':
      return 'abnt.csl';
    case 'apa':
      return 'apa';
    case 'ieee':
      return 'ieee';
    case 'vancouver':
      return 'vancouver';
    case 'chicago':
      return 'chicago-author-date';
    case 'mla':
      return 'modern-language-association';
  }
}

export function getLayoutDefaultsForTypstStyle(
  typstBibStyle?: string
): Partial<DocumentLayoutConfig> {
  switch (typstBibStyle) {
    case 'abnt.csl':
      return {
        pageSize: 'a4',
        columns: 1,
        fontFamily: 'times',
        fontSizePt: 12,
        lineSpacing: 1.5,
        margins: 'abnt'
      };
    case 'apa':
    case 'chicago-author-date':
    case 'chicago-notes':
    case 'modern-language-association':
      return {
        pageSize: 'letter',
        columns: 1,
        fontFamily: 'times',
        fontSizePt: 12,
        lineSpacing: 2.0,
        margins: 'apa'
      };
    case 'ieee':
    case 'association-for-computing-machinery':
      return {
        pageSize: 'letter',
        columns: 2,
        fontFamily: 'times',
        fontSizePt: 10,
        lineSpacing: 1.0,
        margins: 'ieee'
      };
    case 'springer-lecture-notes-in-computer-science':
      return {
        pageSize: 'a4',
        columns: 1,
        fontFamily: 'serif',
        fontSizePt: 10,
        lineSpacing: 1.0,
        margins: 'standard'
      };
    case 'vancouver':
    case 'nature':
      return {
        pageSize: 'a4',
        columns: 1,
        fontFamily: 'times',
        fontSizePt: 11,
        lineSpacing: 1.5,
        margins: 'standard'
      };
    case 'harvard-cite-them-right':
      return {
        pageSize: 'a4',
        columns: 1,
        fontFamily: 'times',
        fontSizePt: 12,
        lineSpacing: 1.5,
        margins: 'standard'
      };
    default:
      return {};
  }
}

function formatTypstInline(
  raw: string,
  footnotes: Map<string, string>,
  nativeRefKeys?: Set<string>
): string {
  const tokens: string[] = [];
  let tokenized = raw
    .replace(/\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g, (_m, key: string, loc?: string) => {
      const idx = tokens.length;
      if (loc && loc.trim()) {
        tokens.push(`#cite(<${key}>, supplement: [${escapeTypst(loc.trim())}])`);
      } else {
        tokens.push(`@${key}`);
      }
      return `@@TYPSTTOK${idx}@@`;
    });

  if (nativeRefKeys && nativeRefKeys.size > 0) {
    tokenized = tokenized.replace(/(^|[^\w\\])@([a-zA-Z0-9_-]+)/g, (full, prefix: string, key: string) => {
      if (!nativeRefKeys.has(key)) return full;
      const idx = tokens.length;
      tokens.push(`@${key}`);
      return `${prefix}@@TYPSTTOK${idx}@@`;
    });
  }

  tokenized = tokenized
    .replace(/\[\^([a-zA-Z0-9_-]+)\]/g, (full, id: string) => {
      const note = footnotes.get(id);
      if (!note) return full;
      const idx = tokens.length;
      tokens.push(`#footnote[${escapeTypst(note)}]`);
      return `@@TYPSTTOK${idx}@@`;
    })
    .replace(/\$\$([^$]+)\$\$/g, (_m, inner: string) => {
      const idx = tokens.length;
      tokens.push(`$ ${latexMathToTypstMath(inner)} $`);
      return `@@TYPSTTOK${idx}@@`;
    })
    .replace(/\$([^$\n]+)\$/g, (full, inner: string) => {
      if (!isLikelyInlineMath(inner)) return full;
      const idx = tokens.length;
      tokens.push(`$${latexMathToTypstMath(inner)}$`);
      return `@@TYPSTTOK${idx}@@`;
    })
    .replace(/\*\*([^*]+)\*\*/g, (_m, inner: string) => {
      const idx = tokens.length;
      tokens.push(`#strong[${escapeTypst(inner)}]`);
      return `@@TYPSTTOK${idx}@@`;
    })
    .replace(/\*([^*]+)\*/g, (_m, inner: string) => {
      const idx = tokens.length;
      tokens.push(`#emph[${escapeTypst(inner)}]`);
      return `@@TYPSTTOK${idx}@@`;
    });

  let converted = escapeTypst(tokenized);
  converted = converted.replace(
    /\\@\\@TYPSTTOK(\d+)\\@\\@/g,
    (_m, i: string) => tokens[Number(i)] ?? ''
  );
  return converted;
}

function markdownToTypstBody(
  raw: string,
  style: CitationStyle,
  nativeRefKeys?: Set<string>
): string {
  const rawLines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\s*---pagebreak---\s*/gi, '\n\n#pagebreak()\n\n')
    .split('\n');

  const footnotes = new Map<string, string>();
  const lines: string[] = [];
  for (const line of rawLines) {
    const fnMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/.exec(line.trim());
    if (fnMatch) {
      footnotes.set(fnMatch[1]!, fnMatch[2]!.trim());
    } else {
      lines.push(line);
    }
  }

  const out: string[] = [];
  let pendingTableCaption: string | null = null;
  let pendingTableNote: string | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    let trimmed = (lines[idx] ?? '').trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    if (trimmed === '#pagebreak()') {
      out.push('#pagebreak()');
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      const codeLines = [trimmed];
      idx += 1;
      while (idx < lines.length && !(lines[idx] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[idx] ?? '');
        idx += 1;
      }
      if (idx < lines.length) codeLines.push((lines[idx] ?? '').trim());
      out.push(codeLines.join('\n'));
      continue;
    }

    // Display math block $$...$$ (single or multi-line)
    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        out.push(`$ ${latexMathToTypstMath(trimmed.slice(2, -2))} $`);
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      idx += 1;
      while (idx < lines.length) {
        const cur = (lines[idx] ?? '').trim();
        if (cur.endsWith('$$')) {
          mathLines.push(cur.slice(0, -2));
          break;
        }
        mathLines.push(lines[idx] ?? '');
        idx += 1;
      }
      out.push(`$ ${latexMathToTypstMath(mathLines.join('\n'))} $`);
      continue;
    }

    // Table/Tabela: Caption | Note/Fonte/Source: ...
    const tblMetaMatch = /^(?:Table|Tabela):\s*(.+)$/i.exec(trimmed);
    if (tblMetaMatch) {
      const parts = tblMetaMatch[1]!.split(/\s*\|\s*(?:Note|Fonte|Source)\s*:\s*/i);
      pendingTableCaption = parts[0]?.trim() || null;
      pendingTableNote = parts[1]?.trim() || null;
      continue;
    }

    // Markdown table -> Typst #figure(table(...))
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const rows: string[][] = [];
      while (idx < lines.length) {
        const rowTrim = (lines[idx] ?? '').trim();
        if (!rowTrim.startsWith('|')) {
          idx -= 1;
          break;
        }
        const cells = rowTrim
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
        const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
        if (!isSeparator) rows.push(cells);
        idx += 1;
      }
      if (rows.length > 0) {
        const colCount = Math.max(1, rows[0]!.length);
        const cellCode = rows
          .flatMap((r, rIdx) =>
            r.map((c) =>
              rIdx === 0
                ? `[#strong[${formatTypstInline(c, footnotes, nativeRefKeys)}]]`
                : `[${formatTypstInline(c, footnotes, nativeRefKeys)}]`
            )
          )
          .join(', ');
        const strokeArg =
          style === 'apa'
            ? `, stroke: (_, y) => (top: if y == 0 { 0.8pt } else if y == 1 { 0.5pt } else { 0pt }, bottom: if y == ${rows.length - 1} { 0.8pt } else { 0pt })`
            : '';
        const tblExpr = `table(columns: ${colCount}${strokeArg}, ${cellCode})`;
        if (pendingTableCaption) {
          const cap = escapeTypst(
            pendingTableNote ? `${pendingTableCaption} (${pendingTableNote})` : pendingTableCaption
          );
          out.push(`#figure(${tblExpr}, caption: [${cap}])`);
        } else {
          out.push(`#${tblExpr}`);
        }
        pendingTableCaption = null;
        pendingTableNote = null;
      }
      continue;
    }

    // Figure: ![Caption | Note: ...](src){#label}
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)(?:\{#([a-zA-Z0-9_:-]+)\})?$/.exec(trimmed);
    if (imgMatch) {
      const rawAlt = imgMatch[1]?.trim() || 'Figure';
      const noteSplit = rawAlt.split(/\s*\|\s*(?:Note|Fonte|Source)\s*:\s*/i);
      const capText = noteSplit[0]?.trim() || rawAlt;
      const noteText = noteSplit[1]?.trim() || '';
      const fullCap = noteText ? `${capText} (${noteText})` : capText;
      const labelSuffix = imgMatch[3] ? ` <${imgMatch[3]}>` : '';
      const src = imgMatch[2]!.trim().replace(/^trama-asset:\/\//, 'assets/');
      if (src.startsWith('assets/') && !src.includes('..')) {
        const escapedSrc = src.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        out.push(
          `#figure(image("${escapedSrc}", width: 80%), caption: [${escapeTypst(fullCap)}])${labelSuffix}`
        );
      } else {
        out.push(`#align(center)[#emph[Figure: ${escapeTypst(fullCap)}]]`);
      }
      continue;
    }

    if (
      trimmed.startsWith('##### ') ||
      trimmed.startsWith('#### ') ||
      trimmed.startsWith('===== ') ||
      trimmed.startsWith('==== ')
    ) {
      const isLevel5 = trimmed.startsWith('##### ') || trimmed.startsWith('===== ');
      const titleRaw = trimmed.replace(/^(?:#{4,5}|={4,5})\s+/, '').trim().replace(/\.$/, '');
      if (style === 'apa') {
        const label = isLevel5
          ? `#strong[#emph[${escapeTypst(titleRaw)}.]]`
          : `#strong[${escapeTypst(titleRaw)}.]`;
        let nextIdx = idx + 1;
        while (nextIdx < lines.length && !(lines[nextIdx] ?? '').trim()) {
          nextIdx += 1;
        }
        const nextLine = (lines[nextIdx] ?? '').trim();
        if (nextLine && !nextLine.startsWith('#') && !nextLine.startsWith('=') && !nextLine.startsWith('>')) {
          idx = nextIdx;
          out.push(`${label} ${formatTypstInline(nextLine, footnotes, nativeRefKeys)}`);
        } else {
          out.push(label);
        }
      } else {
        out.push(`${isLevel5 ? '=====' : '===='} ${escapeTypst(titleRaw)}`);
      }
      continue;
    }
    if (trimmed.startsWith('### ') || trimmed.startsWith('=== ')) {
      out.push(`=== ${escapeTypst(trimmed.replace(/^(?:###|===)\s+/, ''))}`);
      continue;
    }
    if (trimmed.startsWith('## ') || trimmed.startsWith('== ')) {
      out.push(`== ${escapeTypst(trimmed.replace(/^(?:##|==)\s+/, ''))}`);
      continue;
    }
    if (trimmed.startsWith('# ') || trimmed.startsWith('= ')) {
      out.push(`== ${escapeTypst(trimmed.replace(/^(?:#|=)\s+/, ''))}`);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      const rawQuote =
        style === 'apa'
          ? trimmed.slice(2).trim().replace(/^[“"]|[”"]$/g, '')
          : trimmed.slice(2);
      const qBody = formatTypstInline(rawQuote, footnotes, nativeRefKeys);
      out.push(
        style === 'apa'
          ? `#pad(left: 0.5in)[#par(first-line-indent: 0pt)[${qBody}]]`
          : `#quote(block: true)[${qBody}]`
      );
      continue;
    }

    // Bullet lists & numbered lists
    if (/^[-*]\s+/.test(trimmed)) {
      out.push(`- ${formatTypstInline(trimmed.replace(/^[-*]\s+/, ''), footnotes, nativeRefKeys)}`);
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      out.push(`+ ${formatTypstInline(trimmed.replace(/^\d+\.\s+/, ''), footnotes, nativeRefKeys)}`);
      continue;
    }

    // In APA 7, auto-promote >=40-word inline direct quotes "..." (Citation). to block quotes
    if (style === 'apa') {
      trimmed = trimmed.replace(
        /[“"]([^”"]{80,})[”"]\s*(\([^)]+\))\./g,
        (full, quoteBody: string, cite: string) => {
          const words = quoteBody.trim().split(/\s+/).filter(Boolean).length;
          if (words < 40) return full;
          const cleanBody = quoteBody.trim().replace(/\.$/, '');
          return `\n#pad(left: 0.5in)[#par(first-line-indent: 0pt)[${escapeTypst(cleanBody)}. ${escapeTypst(cite)}]]\n`;
        }
      );
      if (trimmed.startsWith('\n#pad(left: 0.5in)')) {
        out.push(trimmed.trim());
        continue;
      }
    }

    out.push(formatTypstInline(trimmed, footnotes, nativeRefKeys));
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

  const paper =
    cfg?.pageSize === 'letter'
      ? 'us-letter'
      : cfg?.pageSize === 'legal'
        ? 'us-legal'
        : cfg?.pageSize === 'executive'
          ? 'us-executive'
          : cfg?.pageSize ?? 'a4';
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
      ? '("Helvetica Neue", "Arial", "Liberation Sans")'
      : cfg?.fontFamily === 'palatino'
        ? '("Palatino", "Georgia", "Liberation Serif")'
        : cfg?.fontFamily === 'garamond'
          ? '("EB Garamond", "Georgia", "Liberation Serif")'
          : cfg?.fontFamily === 'serif'
            ? '("New Computer Modern", "Georgia", "Liberation Serif")'
            : '("Times New Roman", "Georgia", "Liberation Serif")';
  const langCode =
    cfg?.language === 'portuguese' ? 'pt' : cfg?.language === 'spanish' ? 'es' : 'en';

  const nativeBibStyle = cfg?.typstBibStyle?.trim() ? cfg.typstBibStyle.trim() : null;
  const nativeRefKeys = nativeBibStyle
    ? new Set(project.references.map((r) => r.citeKey).filter(Boolean))
    : undefined;
  const effectiveStyle: CitationStyle =
    nativeBibStyle === 'apa' ? 'apa' : nativeBibStyle === 'abnt.csl' ? 'abnt' : style;
  const isApa = effectiveStyle === 'apa';

  const mediaLists = extractMediaListsFromSections(orderedSections);

  const body = orderedSections
    .map((sec) => {
      const withCrossRefs = resolveMediaCrossReferences(sec.content, mediaLists, effectiveStyle);
      const rendered = nativeBibStyle
        ? withCrossRefs
        : renderTextWithCitationStyle(
            withCrossRefs,
            project.references,
            style,
            new Map(numericOrder)
          );
      const heading = formatSectionHeading(sec.title, sec.order, effectiveStyle);
      return `= ${escapeTypst(heading)}\n\n${markdownToTypstBody(rendered, effectiveStyle, nativeRefKeys) || '// Section in progress'}`;
    })
    .join('\n\n');

  const citedRefs = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
  const refsForBib = citedRefs.length > 0 ? citedRefs : project.references;
  const formattedRefs = formatBibliographyList(refsForBib, style, numericOrder);

  const pageHeader = isApa
    ? 'header: align(right)[#context counter(page).display()], numbering: none'
    : 'numbering: "1"';
  const leadingValue =
    cfg?.lineSpacing === 2.0
      ? '1.5em'
      : cfg?.lineSpacing === 1.5
        ? '0.95em'
        : cfg?.lineSpacing === 1.0
          ? '0.65em'
          : isApa
            ? '1.5em'
            : '0.95em';
  const parRule = isApa
    ? `leading: ${leadingValue}, spacing: ${leadingValue}, justify: false, first-line-indent: (amount: 0.5in, all: true)`
    : `leading: ${leadingValue}, justify: true`;

  const fontSizePt = cfg?.fontSizePt ?? 12;
  const headingRules = isApa
    ? [
        `#show heading.where(level: 1): it => { set align(center); set text(weight: "bold", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
        `#show heading.where(level: 2): it => { set align(left); set text(weight: "bold", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
        `#show heading.where(level: 3): it => { set align(left); set text(weight: "bold", style: "italic", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
        `#show figure: set figure.caption(position: top)`,
        `#show figure.caption: it => align(left)[#strong[#it.supplement #context it.counter.display(it.numbering)] \\ #emph[#it.body]]`
      ]
    : styleMeta.centeredLevel1
      ? ['#show heading.where(level: 1): set align(center)']
      : [];

  const titleText =
    isApa && cfg?.subtitle?.trim()
      ? `${project.title}: ${cfg.subtitle.trim()}`
      : project.title;

  const validAuthors = (cfg?.authors ?? []).filter((a) => a.name.trim().length > 0);
  const abstractLabel =
    langCode === 'pt' ? 'Resumo' : langCode === 'es' ? 'Resumen' : 'Abstract';
  const keywordsLabel =
    langCode === 'pt' ? 'Palavras-chave' : langCode === 'es' ? 'Palabras clave' : 'Keywords';
  const hasAbstract = Boolean(cfg?.abstractText?.trim());
  const hasKeywords = Boolean(cfg?.keywords?.trim());

  return [
    `#set page(paper: "${paper}", flipped: ${cfg?.orientation === 'landscape'}, margin: ${marginBlock}, columns: ${cfg?.columns ?? 1}, ${pageHeader})`,
    `#set text(font: ${font}, size: ${fontSizePt}pt, lang: "${langCode}")`,
    ...headingRules,
    `#set par(${parRule})`,
    '',
    `#align(center)[`,
    `  #text(size: ${isApa ? `${fontSizePt}pt` : '1.45em'}, weight: "bold")[${escapeTypst(titleText)}]`,
    ...(!isApa && cfg?.subtitle?.trim()
      ? [`  \\ #text(size: 1.08em, style: "italic")[${escapeTypst(cfg.subtitle.trim())}]`]
      : []),
    ...(validAuthors.length > 0
      ? [
          `  \\ #text(size: ${isApa ? `${fontSizePt}pt` : '0.95em'})[${escapeTypst(
            validAuthors
              .map(
                (a) =>
                  `${a.name.trim()}${!isApa && a.corresponding ? '*' : ''}${a.affiliation?.trim() ? ` (${a.affiliation.trim()})` : ''}${a.email?.trim() ? ` — ${a.email.trim()}` : ''}`
              )
              .join(' • ')
          )}]`
        ]
      : []),
    ...(cfg?.dateText?.trim()
      ? [`  \\ #text(size: ${isApa ? `${fontSizePt}pt` : '0.9em'})[${escapeTypst(cfg.dateText.trim())}]`]
      : []),
    `]`,
    '',
    ...(hasAbstract || hasKeywords
      ? [
          `#block(inset: 10pt, stroke: (left: 2pt + luma(160)))[`,
          ...(hasAbstract
            ? [`  *${abstractLabel}:* ${escapeTypst(cfg!.abstractText!.trim())}`]
            : []),
          ...(hasKeywords
            ? [
                `  ${hasAbstract ? '\\ ' : ''}*${keywordsLabel}:* ${escapeTypst(cfg!.keywords!.trim())}`
              ]
            : []),
          `]`,
          ''
        ]
      : []),
    ...(cfg?.includeToc ? ['#outline()', ''] : []),
    body,
    ...(nativeBibStyle
      ? [
          '',
          ...(effectiveStyle === 'apa' || effectiveStyle === 'abnt' ? ['#pagebreak()', ''] : []),
          `#bibliography("trama-references.bib", style: "${nativeBibStyle}")`
        ]
      : formattedRefs.length > 0
        ? [
            '',
            ...(effectiveStyle === 'apa' || style === 'abnt' ? ['#pagebreak()', ''] : []),
            `= ${escapeTypst(styleMeta.bibliographyHeading)}`,
            '',
            ...formattedRefs.map((entry) =>
              isApa
                ? `#block(inset: (left: 0.5in), outset: (left: 0pt), below: 1em)[#set par(first-line-indent: -0.5in, leading: ${leadingValue}, spacing: ${leadingValue})\n${escapeTypst(entry)}]`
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
    !candidate.id.trim() ||
    typeof candidate.title !== 'string' ||
    !Array.isArray(candidate.references) ||
    !Array.isArray(candidate.noteCards) ||
    !Array.isArray(candidate.sections)
  ) {
    throw new Error('Incompatible or incomplete project schema.');
  }

  const validRefs = candidate.references.every(
    (r) =>
      Boolean(r) &&
      typeof r === 'object' &&
      typeof r.id === 'string' &&
      typeof r.title === 'string' &&
      typeof r.citeKey === 'string' &&
      Array.isArray(r.authors) &&
      typeof r.year === 'number'
  );
  const validCards = candidate.noteCards.every(
    (c) =>
      Boolean(c) &&
      typeof c === 'object' &&
      typeof c.id === 'string' &&
      typeof c.content === 'string' &&
      Array.isArray(c.concepts)
  );
  const validSections = candidate.sections.every(
    (s) =>
      Boolean(s) &&
      typeof s === 'object' &&
      typeof s.id === 'string' &&
      typeof s.title === 'string' &&
      typeof s.content === 'string' &&
      Array.isArray(s.links)
  );
  if (!validRefs || !validCards || !validSections) {
    throw new Error('Corrupted project entries in references, noteCards, or sections.');
  }

  const project = candidate as ResearchProject;
  const issues = validateProjectStructure(project);
  if (hasBlockingErrors(issues)) {
    throw new Error(`Project integrity error: ${issues[0]?.message ?? 'unknown error'}`);
  }

  return project;
}
