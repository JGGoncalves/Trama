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

function replaceNestedCommand(
  source: string,
  commandPattern: RegExp,
  render: (inner: string, opt?: string) => string
): string {
  let out = '';
  let idx = 0;
  while (idx < source.length) {
    commandPattern.lastIndex = idx;
    const match = commandPattern.exec(source);
    if (!match || match.index === undefined) {
      out += source.slice(idx);
      break;
    }
    out += source.slice(idx, match.index);
    const braceStart = match.index + match[0].length - 1;
    let depth = 1;
    let cursor = braceStart + 1;
    while (cursor < source.length && depth > 0) {
      const ch = source[cursor];
      if (ch === '\\') {
        cursor += 2;
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) {
      out += source.slice(match.index);
      break;
    }
    const inner = source.slice(braceStart + 1, cursor - 1);
    out += render(inner, match[1]);
    idx = cursor;
  }
  return out;
}

function latexBodyToMarkdown(raw: string): string {
  const footnoteDefs: string[] = [];
  let text = raw
    .replace(/\\newpage\b/g, '\n\n#pagebreak()\n\n')
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => `\n$$\n${expr.trim()}\n$$\n`)
    .replace(/\\cite[pt]?(?:\[([^\]]*)\])?\{([^}]+)\}/g, (_m, loc: string | undefined, keys: string) => {
      const cleanLoc = loc?.trim();
      return keys
        .split(',')
        .map((k) => (cleanLoc ? `[@${k.trim()}, ${cleanLoc}]` : `[@${k.trim()}]`))
        .join('; ');
    })
    .replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g, (_m, body: string) =>
      body
        .split(/\\item\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `- ${s}`)
        .join('\n')
    )
    .replace(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g, (_m, body: string) =>
      body
        .split(/\\item\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s, idx) => `${idx + 1}. ${s}`)
        .join('\n')
    )
    .replace(/\\begin\{quote\}([\s\S]*?)\\end\{quote\}/g, (_m, body: string) =>
      body
        .trim()
        .split('\n')
        .map((line) => `> ${line.trim()}`)
        .join('\n')
    );

  text = replaceNestedCommand(text, /\\footnote\{/g, (inner) => {
    const n = footnoteDefs.length + 1;
    footnoteDefs.push(`[^${n}]: ${inner.replace(/\s+/g, ' ').trim()}`);
    return `[^${n}]`;
  });
  text = replaceNestedCommand(text, /\\textbf\{/g, (inner) => `**${inner}**`);
  text = replaceNestedCommand(text, /\\(?:emph|textit)\{/g, (inner) => `*${inner}*`);
  text = replaceNestedCommand(text, /\\subsection\*?\{/g, (inner) => `== ${inner}`);
  text = replaceNestedCommand(text, /\\subsubsection\*?\{/g, (inner) => `=== ${inner}`);
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  if (footnoteDefs.length > 0) {
    text = `${text}\n\n${footnoteDefs.join('\n')}`;
  }
  return text;
}

function latexInlineToMarkdown(raw: string): string {
  let out = raw;
  out = replaceNestedCommand(out, /\\textbf\{/g, (inner) => `**${inner}**`);
  out = replaceNestedCommand(out, /\\(?:emph|textit)\{/g, (inner) => `*${inner}*`);
  return unescapeLaTeX(out);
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
  const titleParts = rawTitle
    .split(/\\\\/)
    .map((p) => latexInlineToMarkdown(p.replace(/\\large\s*/g, '')));
  const title = titleParts[0] || 'Imported LaTeX Manuscript';
  const subtitle = titleParts[1] || undefined;

  const rawAuthor = extractBraceArg(rawTex, 'author');
  const authors: AuthorEntry[] = rawAuthor
    ? rawAuthor
        .split(/\\and/)
        .map((chunk) => {
          const thanks = extractBraceArg(chunk, 'thanks');
          const cleanedChunk = replaceNestedCommand(chunk, /\\thanks\{/g, () => '');
          const name = unescapeLaTeX(cleanedChunk);
          return {
            id: createId('auth'),
            name,
            affiliation: thanks ? unescapeLaTeX(thanks) : undefined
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

  const sections: Section[] = [];
  const sectionMatches: Array<{ title: string; bodyStart: number; matchStart: number }> = [];
  const secCmdRegex = /\\section\*?\{/g;
  let secMatch: RegExpExecArray | null = secCmdRegex.exec(bodySource);
  while (secMatch !== null) {
    const braceStart = secMatch.index + secMatch[0].length - 1;
    let depth = 1;
    let cursor = braceStart + 1;
    while (cursor < bodySource.length && depth > 0) {
      if (bodySource[cursor] === '\\') {
        cursor += 2;
        continue;
      }
      if (bodySource[cursor] === '{') depth += 1;
      else if (bodySource[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    if (depth === 0) {
      sectionMatches.push({
        title: latexInlineToMarkdown(bodySource.slice(braceStart + 1, cursor - 1)),
        matchStart: secMatch.index,
        bodyStart: cursor
      });
    }
    secCmdRegex.lastIndex = cursor;
    secMatch = secCmdRegex.exec(bodySource);
  }

  if (sectionMatches.length === 0) {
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
    for (let i = 0; i < sectionMatches.length; i += 1) {
      const cur = sectionMatches[i]!;
      const end = i + 1 < sectionMatches.length ? sectionMatches[i + 1]!.matchStart : bodySource.length;
      const secTitle = cur.title || `Section ${i + 1}`;
      const secBody = latexBodyToMarkdown(bodySource.slice(cur.bodyStart, end));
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
