import {
  createId,
  generateCiteKey,
  normalizeTags,
  type Reference,
  type ReferenceType
} from '../entities/types';

function mapRisType(ty: string): ReferenceType {
  const upper = ty.trim().toUpperCase();
  if (upper === 'BOOK' || upper === 'EDBOOK') return 'livro';
  if (upper === 'CHAP' || upper === 'SER') return 'capitulo';
  if (upper === 'THES') return 'tese_dissertacao';
  if (upper === 'ELEC' || upper === 'GEN' || upper === 'WEB') return 'documento_site';
  return 'artigo';
}

function toRisType(type: ReferenceType): string {
  switch (type) {
    case 'livro':
      return 'BOOK';
    case 'capitulo':
      return 'CHAP';
    case 'tese_dissertacao':
      return 'THES';
    case 'documento_site':
      return 'ELEC';
    default:
      return 'JOUR';
  }
}

export function parseRisReferences(raw: string): Reference[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const results: Reference[] = [];
  const now = new Date().toISOString();

  let current: {
    ty: string;
    title: string;
    authors: string[];
    year?: number;
    venue?: string;
    identifier?: string;
    abstract?: string;
    tags: string[];
  } | null = null;

  const flush = () => {
    if (!current || !current.title.trim()) return;
    const year = current.year ?? new Date().getFullYear();
    const authors = current.authors.length > 0 ? current.authors : ['Unknown Author'];
    results.push({
      id: createId('ref'),
      citeKey: generateCiteKey(authors, year, current.title),
      title: current.title.trim(),
      authors,
      year,
      type: mapRisType(current.ty),
      venue: current.venue?.trim() || undefined,
      identifier: current.identifier?.trim() || undefined,
      abstract: current.abstract?.trim() || undefined,
      tags: normalizeTags(current.tags),
      createdAt: now,
      updatedAt: now
    });
  };

  for (const line of lines) {
    const match = /^([A-Z0-9]{2})\s{1,2}-\s*(.*)$/.exec(line.trim());
    if (!match) continue;
    const tag = match[1]!;
    const val = (match[2] ?? '').trim();

    if (tag === 'TY') {
      flush();
      current = { ty: val, title: '', authors: [], tags: [] };
      continue;
    }
    if (tag === 'ER') {
      flush();
      current = null;
      continue;
    }
    if (!current) continue;

    switch (tag) {
      case 'TI':
      case 'T1':
        if (!current.title) current.title = val;
        break;
      case 'AU':
      case 'A1':
        if (val) current.authors.push(val);
        break;
      case 'PY':
      case 'Y1': {
        const yMatch = /(\d{4})/.exec(val);
        if (yMatch?.[1]) current.year = Number.parseInt(yMatch[1], 10);
        break;
      }
      case 'JO':
      case 'JF':
      case 'T2':
      case 'PB':
        if (!current.venue) current.venue = val;
        break;
      case 'DO':
      case 'SN':
      case 'UR':
        if (!current.identifier) current.identifier = val;
        break;
      case 'AB':
      case 'N2':
        if (!current.abstract) current.abstract = val;
        break;
      case 'KW':
        if (val) current.tags.push(val);
        break;
    }
  }
  flush();

  return results;
}

export function exportReferencesToRis(references: Reference[]): string {
  return references
    .map((ref) => {
      const lines: string[] = [`TY  - ${toRisType(ref.type)}`, `TI  - ${ref.title}`];
      for (const author of ref.authors) {
        lines.push(`AU  - ${author}`);
      }
      lines.push(`PY  - ${ref.year}`);
      if (ref.venue) lines.push(`JO  - ${ref.venue}`);
      if (ref.identifier) {
        if (ref.identifier.startsWith('http')) lines.push(`UR  - ${ref.identifier}`);
        else lines.push(`DO  - ${ref.identifier}`);
      }
      if (ref.abstract) lines.push(`AB  - ${ref.abstract}`);
      for (const tag of ref.tags) {
        lines.push(`KW  - ${tag}`);
      }
      lines.push('ER  - ');
      return lines.join('\n');
    })
    .join('\n\n');
}
