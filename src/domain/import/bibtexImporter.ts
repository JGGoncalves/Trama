import {
  createReference,
  type CreateReferenceInput,
  type ReferenceType
} from '../entities/types';

export interface BibTeXImportResult {
  references: ReturnType<typeof createReference>[];
  warnings: string[];
}

const BIBTEX_TO_REF_TYPE: Record<string, ReferenceType> = {
  article: 'artigo',
  book: 'livro',
  incollection: 'capitulo',
  inbook: 'capitulo',
  phdthesis: 'tese_dissertacao',
  mastersthesis: 'tese_dissertacao',
  misc: 'documento_site',
  online: 'documento_site',
  inproceedings: 'artigo'
};

function extractBalancedBlock(
  input: string,
  startIdx: number,
  openCh = '{',
  closeCh = '}'
): { content: string; endIdx: number } | null {
  let depth = 0;
  for (let i = startIdx; i < input.length; i++) {
    const ch = input[i];
    let backslashes = 0;
    for (let j = i - 1; j >= 0 && input[j] === '\\'; j--) backslashes += 1;
    if (backslashes % 2 === 1) continue;
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        return { content: input.slice(startIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function stripProtectingBraces(raw: string): string {
  return raw
    .replace(/\\([{}])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBibFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;

  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i] ?? '')) i += 1;
    if (i >= body.length) break;

    const eqIdx = body.indexOf('=', i);
    if (eqIdx === -1) break;

    const key = body.slice(i, eqIdx).trim().toLowerCase();
    i = eqIdx + 1;
    while (i < body.length && /\s/.test(body[i] ?? '')) i += 1;
    if (i >= body.length) break;

    let value = '';
    const opener = body[i];
    if (opener === '{') {
      const block = extractBalancedBlock(body, i, '{', '}');
      if (!block) break;
      value = block.content;
      i = block.endIdx + 1;
    } else if (opener === '"') {
      let closeQuote = -1;
      for (let j = i + 1; j < body.length; j += 1) {
        if (body[j] === '"' && body[j - 1] !== '\\') {
          closeQuote = j;
          break;
        }
      }
      if (closeQuote === -1) break;
      value = body.slice(i + 1, closeQuote).replace(/\\"/g, '"');
      i = closeQuote + 1;
    } else {
      const nextComma = body.indexOf(',', i);
      const end = nextComma === -1 ? body.length : nextComma;
      value = body.slice(i, end).trim();
      i = end;
    }

    if (key) {
      fields[key] = stripProtectingBraces(value);
    }
  }

  return fields;
}

export function parseBibTeX(rawBib: string): BibTeXImportResult {
  const references: ReturnType<typeof createReference>[] = [];
  const warnings: string[] = [];

  let cursor = 0;
  while (cursor < rawBib.length) {
    const atIdx = rawBib.indexOf('@', cursor);
    if (atIdx === -1) break;

    const headerMatch = /^([a-zA-Z]+)\s*([{(])/.exec(rawBib.slice(atIdx + 1));
    if (!headerMatch) {
      cursor = atIdx + 1;
      continue;
    }

    const entryType = headerMatch[1]!.toLowerCase();
    const openCh = headerMatch[2]!;
    const closeCh = openCh === '(' ? ')' : '}';
    const delimIdx = atIdx + 1 + headerMatch[0].length - 1;
    const block = extractBalancedBlock(rawBib, delimIdx, openCh, closeCh);
    if (!block) {
      warnings.push(`Entrada @${entryType} malformada (delimitadores não fechados).`);
      cursor = delimIdx + 1;
      continue;
    }

    cursor = block.endIdx + 1;
    if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') {
      continue;
    }

    const firstComma = block.content.indexOf(',');
    if (firstComma === -1) {
      warnings.push(`Entrada @${entryType} ignorada por não conter campos.`);
      continue;
    }

    const citeKey = block.content.slice(0, firstComma).trim();
    const fields = parseBibFields(block.content.slice(firstComma + 1));

    const title = fields['title'];
    if (!title) {
      warnings.push(`Entrada @${entryType}{${citeKey}} ignorada: título ausente.`);
      continue;
    }

    const authorsRaw = fields['author'] ?? fields['editor'] ?? 'Unknown Author';
    const authors = authorsRaw
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean);

    const yearMatch = (fields['year'] ?? fields['date'] ?? '').match(/\b(19\d{2}|20\d{2})\b/);
    const yearParsed = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : NaN;
    const year = Number.isInteger(yearParsed) ? yearParsed : new Date().getFullYear();

    const tags = (fields['keywords'] ?? '')
      .split(/[,;]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const input: CreateReferenceInput = {
      citeKey: citeKey || undefined,
      title,
      authors,
      year,
      type: BIBTEX_TO_REF_TYPE[entryType] ?? 'documento_site',
      identifier: fields['doi'] ?? fields['isbn'] ?? fields['url'],
      venue: fields['journal'] ?? fields['booktitle'] ?? fields['publisher'] ?? fields['school'],
      abstract: fields['abstract'],
      tags
    };

    references.push(createReference(input));
  }

  return { references, warnings };
}
