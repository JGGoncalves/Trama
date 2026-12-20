export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'code'; value: string }
  | { type: 'math'; latex: string; display: string }
  | { type: 'link'; label: string; url: string }
  | { type: 'footnote'; id: string; number: number };

export type TableAlignment = 'left' | 'center' | 'right';

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; tokens: InlineToken[] }
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'blockquote'; tokens: InlineToken[] }
  | { type: 'list'; ordered: boolean; items: InlineToken[][] }
  | {
      type: 'table';
      tableNumber: number;
      caption?: string;
      note?: string;
      isAdapted?: boolean;
      referenceId?: string;
      headers: InlineToken[][];
      alignments: TableAlignment[];
      rows: InlineToken[][][];
    }
  | {
      type: 'figure';
      caption: string;
      note?: string;
      isAdapted?: boolean;
      referenceId?: string;
      src: string;
      figureNumber: number;
      label?: string;
    }
  | { type: 'code_block'; language: string; code: string }
  | { type: 'math_block'; latex: string; display: string }
  | { type: 'hr' }
  | { type: 'page_break' }
  | { type: 'footnotes'; items: Array<{ id: string; number: number; tokens: InlineToken[] }> };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableSeparator(line: string): TableAlignment[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const alignments: TableAlignment[] = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) {
      alignments.push('center');
    } else if (cell.endsWith(':')) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

export const FIGURE_LINE_REGEX = /^!\[([^\]]*)\]\(([^)]+)\)(?:\{#([a-zA-Z0-9_:-]+)\})?$/;
export const TABLE_META_REGEX = /^(?:Table|Tabela)\s*:\s*(.+)$/i;

export function splitCaptionAndNote(raw: string): {
  caption: string;
  note?: string;
  isAdapted?: boolean;
} {
  const idx = raw.indexOf('|');
  if (idx === -1) {
    return { caption: raw.trim() };
  }
  const caption = raw.slice(0, idx).trim();
  const rawNote = raw
    .slice(idx + 1)
    .trim()
    .replace(/^(?:Note|Fonte|Source)\s*[:.]\s*/i, '')
    .trim();
  const isAdapted = /^(?:adapted\s+from|adaptado\s+de)\b/i.test(rawNote);
  return { caption, note: rawNote || undefined, isAdapted };
}

const LATEX_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\varepsilon': 'ε',
  '\\zeta': 'ζ',
  '\\eta': 'η',
  '\\theta': 'θ',
  '\\iota': 'ι',
  '\\kappa': 'κ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\nu': 'ν',
  '\\xi': 'ξ',
  '\\pi': 'π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\tau': 'τ',
  '\\upsilon': 'υ',
  '\\phi': 'φ',
  '\\varphi': 'φ',
  '\\chi': 'χ',
  '\\psi': 'ψ',
  '\\omega': 'ω',
  '\\Gamma': 'Γ',
  '\\Delta': 'Δ',
  '\\Theta': 'Θ',
  '\\Lambda': 'Λ',
  '\\Xi': 'Ξ',
  '\\Pi': 'Π',
  '\\Sigma': 'Σ',
  '\\Phi': 'Φ',
  '\\Psi': 'Ψ',
  '\\Omega': 'Ω',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\iint': '∬',
  '\\oint': '∮',
  '\\partial': '∂',
  '\\nabla': '∇',
  '\\infty': '∞',
  '\\leq': '≤',
  '\\le': '≤',
  '\\geq': '≥',
  '\\ge': '≥',
  '\\neq': '≠',
  '\\ne': '≠',
  '\\approx': '≈',
  '\\equiv': '≡',
  '\\sim': '∼',
  '\\propto': '∝',
  '\\times': '×',
  '\\cdot': '·',
  '\\div': '÷',
  '\\pm': '±',
  '\\mp': '∓',
  '\\to': '→',
  '\\rightarrow': '→',
  '\\leftarrow': '←',
  '\\leftrightarrow': '↔',
  '\\Rightarrow': '⇒',
  '\\Leftarrow': '⇐',
  '\\Leftrightarrow': '⇔',
  '\\mapsto': '↦',
  '\\in': '∈',
  '\\notin': '∉',
  '\\subset': '⊂',
  '\\subseteq': '⊆',
  '\\supset': '⊃',
  '\\supseteq': '⊇',
  '\\cup': '∪',
  '\\cap': '∩',
  '\\emptyset': '∅',
  '\\forall': '∀',
  '\\exists': '∃',
  '\\neg': '¬',
  '\\land': '∧',
  '\\lor': '∨',
  '\\dots': '…',
  '\\ldots': '…',
  '\\cdots': '⋯',
  '\\degree': '°',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ', 'y': 'ʸ', 'T': 'ᵀ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
  'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ',
  'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
  'v': 'ᵥ', 'x': 'ₓ',
};

const BLACKBOARD_MAP: Record<string, string> = {
  R: 'ℝ',
  N: 'ℕ',
  Z: 'ℤ',
  Q: 'ℚ',
  C: 'ℂ',
  P: 'ℙ',
  E: '𝔼',
};

function mapScriptChars(input: string, table: Record<string, string>, fallbackPrefix: string): string {
  const mapped = [...input].map((ch) => table[ch]);
  if (mapped.every((m) => m !== undefined)) {
    return mapped.join('');
  }
  return `${fallbackPrefix}${input}`;
}

export function isLikelyInlineMath(inner: string): boolean {
  if (!inner || /^\s|\s$/.test(inner) || inner.includes('\n')) return false;
  if (/^\d+(?:[.,]\d+)?\s+/.test(inner) && !/[\\=^_+*/<>]/.test(inner)) {
    return false;
  }
  return true;
}

/**
 * Converts common LaTeX math expressions into clean, readable Unicode math
 * for offline Live Preview and Word (.docx) export without external dependencies.
 */
export function renderLatexMathToUnicode(latex: string): string {
  let out = latex.trim();

  out = out.replace(/\\mathbb\{([A-Z])\}/g, (_m, ch: string) => BLACKBOARD_MAP[ch] ?? ch);
  for (let pass = 0; pass < 3; pass += 1) {
    const prev = out;
    out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1');
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
    if (out === prev) break;
  }

  for (const [cmd, sym] of Object.entries(LATEX_SYMBOLS)) {
    const escaped = cmd.replace(/\\/g, '\\\\');
    out = out.replace(new RegExp(`${escaped}(?![a-zA-Z])`, 'g'), sym);
  }

  out = out.replace(/\^\{([^{}]+)\}/g, (_m, g: string) => mapScriptChars(g, SUPERSCRIPT_MAP, '^'));
  out = out.replace(/\^([a-zA-Z0-9+\-])/g, (_m, g: string) => mapScriptChars(g, SUPERSCRIPT_MAP, '^'));

  out = out.replace(/_\{([^{}]+)\}/g, (_m, g: string) => mapScriptChars(g, SUBSCRIPT_MAP, '_'));
  out = out.replace(/_([a-zA-Z0-9+\-])/g, (_m, g: string) => mapScriptChars(g, SUBSCRIPT_MAP, '_'));

  return out.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Converts common LaTeX math expressions to Typst math syntax inside $...$ / $ ... $.
 */
export function latexMathToTypstMath(latex: string): string {
  let out = latex.trim();
  out = out.replace(/\\(?:left|right)([()\[\]|.])/g, (_m, d: string) => (d === '.' ? '' : d));
  for (let pass = 0; pass < 3; pass += 1) {
    const prev = out;
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, 'frac($1, $2)');
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)');
    out = out.replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '"$1"');
    if (out === prev) break;
  }
  const cmdMap: Array<[RegExp, string]> = [
    [/\\leq?(?![a-zA-Z])/g, '<='],
    [/\\geq?(?![a-zA-Z])/g, '>='],
    [/\\neq?(?![a-zA-Z])/g, '!='],
    [/\\approx(?![a-zA-Z])/g, 'approx'],
    [/\\times(?![a-zA-Z])/g, 'times'],
    [/\\cdot(?![a-zA-Z])/g, 'dot'],
    [/\\pm(?![a-zA-Z])/g, 'plus.minus'],
    [/\\infty(?![a-zA-Z])/g, 'infinity'],
    [/\\to(?![a-zA-Z])/g, '->'],
    [/\\rightarrow(?![a-zA-Z])/g, '->'],
    [/\\leftarrow(?![a-zA-Z])/g, '<-'],
    [/\\Rightarrow(?![a-zA-Z])/g, '=>'],
    [/\\mathbb\{([A-Z])\}/g, '$1'],
    [/\\([a-zA-Z]+)(?![a-zA-Z])/g, '$1']
  ];
  for (const [re, rep] of cmdMap) {
    out = out.replace(re, rep);
  }
  out = out.replace(/\^\{([^{}]+)\}/g, '^($1)');
  out = out.replace(/_\{([^{}]+)\}/g, '_($1)');
  return out.replace(/\s+/g, ' ').trim();
}

export function parseInlineTokens(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const prev = tokens.at(-1);
    if (prev && prev.type === 'text') {
      prev.value += value;
    } else {
      tokens.push({ type: 'text', value });
    }
  };

  while (cursor < input.length) {
    // Inline math: $...$ (not $$, not currency prose like "$100 or $200")
    if (input[cursor] === '$' && input[cursor + 1] !== '$') {
      const end = input.indexOf('$', cursor + 1);
      if (end > cursor + 1) {
        const latex = input.slice(cursor + 1, end);
        if (isLikelyInlineMath(latex)) {
          tokens.push({ type: 'math', latex, display: renderLatexMathToUnicode(latex) });
          cursor = end + 1;
          continue;
        }
      }
    }

    // Inline code: `...`
    if (input[cursor] === '`') {
      const end = input.indexOf('`', cursor + 1);
      if (end > cursor + 1) {
        tokens.push({ type: 'code', value: input.slice(cursor + 1, end) });
        cursor = end + 1;
        continue;
      }
    }

    // Bold: **...** or __...__
    if (
      (input[cursor] === '*' && input[cursor + 1] === '*') ||
      (input[cursor] === '_' && input[cursor + 1] === '_')
    ) {
      const delim = input.slice(cursor, cursor + 2);
      const end = input.indexOf(delim, cursor + 2);
      if (end > cursor + 2) {
        const inner = input.slice(cursor + 2, end);
        tokens.push({ type: 'bold', children: parseInlineTokens(inner) });
        cursor = end + 2;
        continue;
      }
    }

    // Italic: *...* or _..._
    if (input[cursor] === '*' || input[cursor] === '_') {
      const delim = input[cursor]!;
      const end = input.indexOf(delim, cursor + 1);
      if (end > cursor + 1) {
        const inner = input.slice(cursor + 1, end);
        tokens.push({ type: 'italic', children: parseInlineTokens(inner) });
        cursor = end + 1;
        continue;
      }
    }

    // Footnote reference: [^id]
    if (input[cursor] === '[' && input[cursor + 1] === '^') {
      const closeBracket = input.indexOf(']', cursor + 2);
      if (closeBracket > cursor + 2 && input[closeBracket + 1] !== ':') {
        const id = input.slice(cursor + 2, closeBracket).trim();
        const numMatch = /^\d+$/.exec(id);
        tokens.push({
          type: 'footnote',
          id,
          number: numMatch ? Number.parseInt(id, 10) : 0
        });
        cursor = closeBracket + 1;
        continue;
      }
    }

    // Link: [label](url)
    if (input[cursor] === '[') {
      const closeBracket = input.indexOf(']', cursor + 1);
      if (closeBracket > cursor + 1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = input.slice(cursor + 1, closeBracket);
          const url = input.slice(closeBracket + 2, closeParen);
          tokens.push({ type: 'link', label, url });
          cursor = closeParen + 1;
          continue;
        }
      }
    }

    pushText(input[cursor]!);
    cursor += 1;
  }

  return tokens;
}

export function parseMarkdownLatexBlocks(
  input: string,
  options?: { figureOffset?: number; tableOffset?: number }
): MarkdownBlock[] {
  const rawLines = input
    .replace(/\r\n/g, '\n')
    .replace(/\s*---pagebreak---\s*/gi, '\n\n---pagebreak---\n\n')
    .split('\n');
  const footnoteDefs = new Map<string, string>();
  const lines: string[] = [];
  for (const rawLine of rawLines) {
    const fnMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/.exec(rawLine.trim());
    if (fnMatch) {
      footnoteDefs.set(fnMatch[1]!, fnMatch[2]!.trim());
    } else {
      lines.push(rawLine);
    }
  }
  const blocks: MarkdownBlock[] = [];
  let figureCounter = options?.figureOffset ?? 0;
  let tableCounter = options?.tableOffset ?? 0;
  let pendingTableMeta: { caption: string; note?: string } | null = null;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^(?:---pagebreak---|#pagebreak\(\))$/i.test(trimmed)) {
      blocks.push({ type: 'page_break' });
      i += 1;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1; // skip closing ```
      blocks.push({ type: 'code_block', language, code: codeLines.join('\n') });
      continue;
    }

    // Display LaTeX math block $$...$$ (single line or multi-line)
    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        const latex = trimmed.slice(2, -2).trim();
        blocks.push({ type: 'math_block', latex, display: renderLatexMathToUnicode(latex) });
        i += 1;
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length) {
        const current = (lines[i] ?? '').trim();
        if (current.endsWith('$$')) {
          mathLines.push(current.slice(0, -2));
          i += 1;
          break;
        }
        mathLines.push(lines[i] ?? '');
        i += 1;
      }
      const latex = mathLines.join('\n').trim();
      blocks.push({ type: 'math_block', latex, display: renderLatexMathToUnicode(latex) });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Headings # .. ##### or Typst = .. =====
    const headingMatch = /^(#{1,5}|={1,5})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1]!.length) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, tokens: parseInlineTokens(headingMatch[2]!.trim()) });
      i += 1;
      continue;
    }

    // Blockquote >
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', tokens: parseInlineTokens(quoteLines.join(' ')) });
      continue;
    }

    // Unordered or Ordered list
    const isUl = /^[-*+]\s+/.test(trimmed);
    const isOl = /^\d+\.\s+/.test(trimmed);
    if (isUl || isOl) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        const match = isUl ? /^[-*+]\s+(.+)$/.exec(cur) : /^\d+\.\s+(.+)$/.exec(cur);
        if (!match) break;
        items.push(parseInlineTokens(match[1]!.trim()));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: isOl, items });
      continue;
    }

    // Optional Table/Tabela: Caption | Note line right before a Markdown table
    const tableMetaMatch = TABLE_META_REGEX.exec(trimmed);
    if (
      tableMetaMatch &&
      i + 2 < lines.length &&
      (lines[i + 1] ?? '').trim().includes('|') &&
      parseTableSeparator(lines[i + 2] ?? '') !== null
    ) {
      pendingTableMeta = splitCaptionAndNote(tableMetaMatch[1] ?? '');
      i += 1;
      continue;
    }

    // Figure ![caption | note](src){#fig:id}
    const figureMatch = FIGURE_LINE_REGEX.exec(trimmed);
    if (figureMatch) {
      figureCounter += 1;
      const { caption, note, isAdapted } = splitCaptionAndNote(figureMatch[1] ?? '');
      blocks.push({
        type: 'figure',
        caption,
        note,
        isAdapted,
        src: (figureMatch[2] ?? '').trim(),
        figureNumber: figureCounter,
        label: figureMatch[3]
      });
      i += 1;
      continue;
    }

    // Markdown Table (header | row + | --- | --- |)
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const sepAlignments = parseTableSeparator(lines[i + 1] ?? '');
      if (sepAlignments) {
        tableCounter += 1;
        const headerCells = splitTableRow(trimmed).map((c) => parseInlineTokens(c));
        const rows: InlineToken[][][] = [];
        i += 2;
        while (i < lines.length) {
          const rowTrim = (lines[i] ?? '').trim();
          if (!rowTrim || !rowTrim.includes('|')) break;
          rows.push(splitTableRow(rowTrim).map((c) => parseInlineTokens(c)));
          i += 1;
        }
        blocks.push({
          type: 'table',
          tableNumber: tableCounter,
          caption: pendingTableMeta?.caption,
          note: pendingTableMeta?.note,
          headers: headerCells,
          alignments: sepAlignments,
          rows
        });
        pendingTableMeta = null;
        continue;
      }
    }

    // Paragraph (collect contiguous non-block lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? '';
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        curTrim.startsWith('$$') ||
        /^(?:---pagebreak---|#pagebreak\(\))$/i.test(curTrim) ||
        /^(#{1,5}|={1,5})\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,})$/.test(curTrim) ||
        TABLE_META_REGEX.test(curTrim) ||
        FIGURE_LINE_REGEX.test(curTrim) ||
        (curTrim.includes('|') && i + 1 < lines.length && parseTableSeparator(lines[i + 1] ?? '') !== null)
      ) {
        if (paraLines.length === 0) {
          paraLines.push(cur);
          i += 1;
        }
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    blocks.push({ type: 'paragraph', tokens: parseInlineTokens(paraLines.join(' ')) });
  }

  if (footnoteDefs.size > 0) {
    let fnIdx = 0;
    const items = Array.from(footnoteDefs.entries()).map(([id, text]) => {
      fnIdx += 1;
      const numMatch = /^\d+$/.exec(id);
      return {
        id,
        number: numMatch ? Number.parseInt(id, 10) : fnIdx,
        tokens: parseInlineTokens(text)
      };
    });
    blocks.push({ type: 'footnotes', items });
  }

  return blocks;
}

export function resolveMediaCrossReferences(
  text: string,
  media: { figures: Array<{ number: number; label?: string }>; tables: Array<{ number: number; label?: string }> },
  style: string
): string {
  const figWord = style === 'abnt' ? 'Figura' : style === 'ieee' || style === 'mla' ? 'Fig.' : 'Figure';
  const tblWord = style === 'abnt' ? 'Tabela' : 'Table';
  return text.replace(/\[@(fig|tbl):([a-zA-Z0-9_-]+)\]/gi, (full, kind: string, target: string) => {
    const isFig = kind.toLowerCase() === 'fig';
    const list = isFig ? media.figures : media.tables;
    const byLabel = list.find((m) => m.label?.toLowerCase() === `${kind.toLowerCase()}:${target.toLowerCase()}` || m.label?.toLowerCase() === target.toLowerCase());
    if (byLabel) return `${isFig ? figWord : tblWord} ${byLabel.number}`;
    const num = Number.parseInt(target, 10);
    if (Number.isInteger(num) && num > 0 && num <= list.length) {
      return `${isFig ? figWord : tblWord} ${num}`;
    }
    return full;
  });
}

export interface MediaListItem {
  number: number;
  caption: string;
  note?: string;
  label?: string;
  sectionTitle: string;
}

export function extractMediaListsFromSections(
  sections: Array<{ title: string; content: string }>
): { figures: MediaListItem[]; tables: MediaListItem[] } {
  const figures: MediaListItem[] = [];
  const tables: MediaListItem[] = [];

  for (const sec of sections) {
    const blocks = parseMarkdownLatexBlocks(sec.content, {
      figureOffset: figures.length,
      tableOffset: tables.length
    });
    for (const blk of blocks) {
      if (blk.type === 'figure') {
        figures.push({
          number: blk.figureNumber,
          caption: blk.caption,
          note: blk.note,
          label: blk.label,
          sectionTitle: sec.title
        });
      } else if (blk.type === 'table') {
        tables.push({
          number: blk.tableNumber,
          caption: blk.caption ?? '',
          note: blk.note,
          sectionTitle: sec.title
        });
      }
    }
  }

  return { figures, tables };
}

function escapeLatexTextOnly(text: string): string {
  const tokens: string[] = [];
  const tokenized = text.replace(
    /\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g,
    (_m, key: string, loc?: string) => {
      const idx = tokens.length;
      const safeLoc = loc ? loc.replace(/([%&#_])/g, '\\$1') : '';
      tokens.push(loc ? `\\cite[${safeLoc}]{${key}}` : `\\cite{${key}}`);
      return `@@TRAMALTXCITE${idx}@@`;
    }
  );
  const escaped = tokenized.replace(/([%&#_])/g, '\\$1');
  return escaped.replace(/@@TRAMALTXCITE(\d+)@@/g, (_m, idx: string) => tokens[Number(idx)] ?? '');
}

function convertInlineMarkdownToLaTeX(text: string): string {
  // Preserve inline $...$ math segments without escaping $ or _ inside math
  const segments = text.split(/(\$[^$\n]+\$)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith('$') && seg.endsWith('$') && seg.length >= 2 && isLikelyInlineMath(seg.slice(1, -1))) {
        return seg;
      }
      let out = escapeLatexTextOnly(seg.replace(/\$/g, '\\$'));
      out = out.replace(/\*\*([^*]+)\*\*/g, '\\textbf{$1}');
      out = out.replace(/\*([^*]+)\*/g, '\\textit{$1}');
      out = out.replace(/`([^`]+)`/g, '\\texttt{$1}');
      return out;
    })
    .join('');
}

/**
 * Converts Markdown + LaTeX math + [@citeKey] syntax into valid LaTeX body code,
 * preserving $...$ and $$...$$ math blocks verbatim.
 */
export function markdownLatexToLaTeX(input: string): string {
  const lines = input
    .replace(/\r\n/g, '\n')
    .replace(/\s*---pagebreak---\s*/gi, '\n\n---pagebreak---\n\n')
    .split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed) {
      out.push('');
      i += 1;
      continue;
    }

    if (/^(?:---pagebreak---|#pagebreak\(\))$/i.test(trimmed)) {
      out.push('\\newpage');
      i += 1;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        out.push(`\\[\n${trimmed.slice(2, -2).trim()}\n\\]`);
        i += 1;
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        if (cur.endsWith('$$')) {
          mathLines.push(cur.slice(0, -2));
          i += 1;
          break;
        }
        mathLines.push(lines[i] ?? '');
        i += 1;
      }
      out.push(`\\[\n${mathLines.join('\n').trim()}\n\\]`);
      continue;
    }

    const headingMatch = /^(#{1,5}|={1,5})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const cmd = level <= 3 ? 'subsection' : 'subsubsection';
      out.push(`\\${cmd}{${convertInlineMarkdownToLaTeX(headingMatch[2]!.trim())}}`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`\\begin{quote}\n${convertInlineMarkdownToLaTeX(quoteLines.join(' '))}\n\\end{quote}`);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? '').trim())) {
        items.push(`  \\item ${convertInlineMarkdownToLaTeX((lines[i] ?? '').trim().replace(/^[-*+]\s+/, ''))}`);
        i += 1;
      }
      out.push(`\\begin{itemize}\n${items.join('\n')}\n\\end{itemize}`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push(`  \\item ${convertInlineMarkdownToLaTeX((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''))}`);
        i += 1;
      }
      out.push(`\\begin{enumerate}\n${items.join('\n')}\n\\end{enumerate}`);
      continue;
    }

    const figureMatch = FIGURE_LINE_REGEX.exec(trimmed);
    if (figureMatch) {
      const caption = convertInlineMarkdownToLaTeX((figureMatch[1] ?? '').trim());
      const src = (figureMatch[2] ?? '').trim();
      const labelLine = figureMatch[3] ? `  \\label{${figureMatch[3]}}\n` : '';
      out.push(
        `\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.85\\linewidth]{${src}}\n  \\caption{${caption}}\n${labelLine}\\end{figure}`
      );
      i += 1;
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length) {
      const sepAlignments = parseTableSeparator(lines[i + 1] ?? '');
      if (sepAlignments) {
        const colSpec = sepAlignments.map((a) => (a === 'center' ? 'c' : a === 'right' ? 'r' : 'l')).join(' ');
        const headerRow = splitTableRow(trimmed).map(convertInlineMarkdownToLaTeX).join(' & ');
        const bodyRows: string[] = [];
        i += 2;
        while (i < lines.length) {
          const rowTrim = (lines[i] ?? '').trim();
          if (!rowTrim || !rowTrim.includes('|')) break;
          bodyRows.push(`  ${splitTableRow(rowTrim).map(convertInlineMarkdownToLaTeX).join(' & ')} \\\\`);
          i += 1;
        }
        out.push(
          `\\begin{table}[htbp]\n  \\centering\n  \\begin{tabular}{${colSpec}}\n  \\hline\n  ${headerRow} \\\\\n  \\hline\n${bodyRows.join('\n')}\n  \\hline\n  \\end{tabular}\n\\end{table}`
        );
        continue;
      }
    }

    out.push(convertInlineMarkdownToLaTeX(trimmed));
    i += 1;
  }

  return out.join('\n');
}
