import {
  createId,
  type AuthorEntry,
  type DocumentLayoutConfig,
  type Section
} from '../entities/types';

export interface ParsedLaTeXDocument {
  title: string;
  documentConfig: DocumentLayoutConfig;
  sections: Section[];
}

function unescapeLaTeX(raw: string): string {
  return raw
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\#/g, '#')
    .replace(/\\_/g, '_')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\textasciicircum\{\}/g, '^')
    .replace(/\s+/g, ' ')
    .trim();
}

function latexBodyToMarkdown(raw: string): string {
  return raw
    .replace(/\\cite[pt]?\{([^}]+)\}/g, (_m, keys: string) =>
      keys
        .split(',')
        .map((k) => `[@${k.trim()}]`)
        .join('; ')
    )
    .replace(/\\textbf\{([^}]+)\}/g, '**$1**')
    .replace(/\\(?:emph|textit)\{([^}]+)\}/g, '*$1*')
    .replace(/\\begin\{quote\}([\s\S]*?)\\end\{quote\}/g, (_m, body: string) =>
      body
        .trim()
        .split('\n')
        .map((line) => `> ${line.trim()}`)
        .join('\n')
    )
    .replace(/\\subsection\*?\{([^}]+)\}/g, '## $1')
    .replace(/\\subsubsection\*?\{([^}]+)\}/g, '### $1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBraceArg(source: string, command: string): string | undefined {
  const idx = source.indexOf(`\\${command}{`);
  if (idx === -1) return undefined;
  let depth = 0;
  const start = idx + command.length + 2;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      if (depth === 0) return source.slice(start, i);
      depth -= 1;
    }
  }
  return undefined;
}

export function importLaTeXToProject(rawTex: string): ParsedLaTeXDocument {
  const now = new Date().toISOString();
  const docClassMatch = rawTex.match(/\\documentclass(?:\[([^\]]*)\])?\{([^}]+)\}/);
  const opts = (docClassMatch?.[1] ?? '').toLowerCase();
  const geomMatch = rawTex.match(/\\usepackage\[([^\]]*)\]\{geometry\}/);
  const geomOpts = (geomMatch?.[1] ?? '').toLowerCase();
  const combinedOpts = `${opts},${geomOpts}`;

  let pageSize: DocumentLayoutConfig['pageSize'] = 'a4';
  if (combinedOpts.includes('letterpaper')) pageSize = 'letter';
  else if (combinedOpts.includes('a5paper')) pageSize = 'a5';
  else if (combinedOpts.includes('legalpaper')) pageSize = 'legal';
  else if (combinedOpts.includes('executivepaper')) pageSize = 'executive';

  let fontSizePt: DocumentLayoutConfig['fontSizePt'] = 12;
  if (combinedOpts.includes('9pt')) fontSizePt = 9;
  else if (combinedOpts.includes('10pt')) fontSizePt = 10;
  else if (combinedOpts.includes('11pt')) fontSizePt = 11;

  const columns: 1 | 2 = combinedOpts.includes('twocolumn') ? 2 : 1;
  const orientation: 'portrait' | 'landscape' = combinedOpts.includes('landscape')
    ? 'landscape'
    : 'portrait';

  let margins: DocumentLayoutConfig['margins'] = 'standard';
  if (geomOpts.includes('top=3cm') && geomOpts.includes('left=3cm')) margins = 'abnt';
  else if (geomOpts.includes('1in')) margins = 'apa';
  else if (geomOpts.includes('0.75in')) margins = 'ieee';
  else if (geomOpts.includes('1.5cm')) margins = 'compact';
  else if (geomOpts.includes('3.5cm')) margins = 'wide';

  let lineSpacing: 1.0 | 1.5 | 2.0 = 1.0;
  if (/\\onehalfspacing/.test(rawTex)) lineSpacing = 1.5;
  else if (/\\doublespacing/.test(rawTex)) lineSpacing = 2.0;

  let fontFamily: DocumentLayoutConfig['fontFamily'] = 'serif';
  if (/\\usepackage\{mathptmx\}/.test(rawTex)) fontFamily = 'times';
  else if (/\\usepackage\{mathpazo\}/.test(rawTex)) fontFamily = 'palatino';
  else if (/\\usepackage\{helvet\}/.test(rawTex)) fontFamily = 'sans';
  else if (/\\usepackage\{ebgaramond\}/.test(rawTex)) fontFamily = 'garamond';

  const rawTitle = extractBraceArg(rawTex, 'title') ?? 'Imported LaTeX Manuscript';
  const titleParts = rawTitle.split(/\\\\/).map((p) => unescapeLaTeX(p.replace(/\\large\s*/g, '')));
  const title = titleParts[0] || 'Imported LaTeX Manuscript';
  const subtitle = titleParts[1] || undefined;

  const rawAuthor = extractBraceArg(rawTex, 'author');
  const authors: AuthorEntry[] = rawAuthor
    ? rawAuthor
        .split(/\\and/)
        .map((chunk) => {
          const thanksMatch = chunk.match(/\\thanks\{([^}]*)\}/);
          const name = unescapeLaTeX(chunk.replace(/\\thanks\{[^}]*\}/g, ''));
          return {
            id: createId('auth'),
            name,
            affiliation: thanksMatch?.[1] ? unescapeLaTeX(thanksMatch[1]) : undefined
          };
        })
        .filter((a) => a.name.length > 0)
    : [];

  const abstractMatch = rawTex.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
  const abstractText = abstractMatch?.[1]
    ? unescapeLaTeX(abstractMatch[1].replace(/\\par\\textbf\{Keywords:\}[^\n]*/g, ''))
    : undefined;

  const dateText = extractBraceArg(rawTex, 'date');
  const includeToc = /\\tableofcontents/.test(rawTex);

  const docBodyMatch = rawTex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  const bodySource = (docBodyMatch?.[1] ?? rawTex)
    .replace(/\\maketitle/g, '')
    .replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, '')
    .replace(/\\tableofcontents/g, '')
    .replace(/\\bibliographystyle\{[^}]*\}/g, '')
    .replace(/\\bibliography\{[^}]*\}/g, '');

  const sectionRegex = /\\section\*?\{([^}]+)\}/g;
  const matches = Array.from(bodySource.matchAll(sectionRegex));
  const sections: Section[] = [];

  if (matches.length === 0) {
    const cleaned = latexBodyToMarkdown(bodySource);
    sections.push({
      id: createId('sec'),
      title: 'Body',
      order: 0,
      content: cleaned,
      links: [],
      updatedAt: now
    });
  } else {
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i]!;
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? bodySource.length) : bodySource.length;
      const secTitle = unescapeLaTeX(m[1] ?? `Section ${i + 1}`);
      const secBody = latexBodyToMarkdown(bodySource.slice(start, end));
      sections.push({
        id: createId('sec'),
        title: secTitle,
        order: i,
        content: secBody,
        links: [],
        updatedAt: now
      });
    }
  }

  return {
    title,
    documentConfig: {
      pageSize,
      orientation,
      columns,
      fontFamily,
      fontSizePt,
      lineSpacing,
      margins,
      subtitle,
      dateText: dateText ? unescapeLaTeX(dateText) : undefined,
      includeToc,
      authors,
      abstractText
    },
    sections
  };
}
