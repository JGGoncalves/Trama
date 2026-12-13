import {
  createNoteCard,
  createReference,
  normalizeTags,
  type NoteCard,
  type NoteCardType,
  type Reference
} from '../entities/types';

export interface ObsidianMarkdownFile {
  fileName: string;
  relativePath?: string;
  content: string;
}

export interface ObsidianTriageOptions {
  ignoreDailyNotes?: boolean;
  excludedFolders?: string[];
  requiredTag?: string;
}

export interface ObsidianPreviewItem {
  fileName: string;
  relativePath: string;
  inferredType: NoteCardType;
  location?: string;
  concepts: string[];
  matchedReferenceLabel: string;
  willCreateReference: boolean;
  excerpt: string;
  selectedByDefault: boolean;
  skipReason?: string;
}

export interface ObsidianImportResult {
  importedCards: NoteCard[];
  createdReferences: Reference[];
  warnings: string[];
}

interface ParsedFrontmatter {
  fields: Record<string, string>;
  listFields: Record<string, string[]>;
  body: string;
}

function parseFrontmatter(raw: string): ParsedFrontmatter {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { fields: {}, listFields: {}, body: normalized };
  }

  let endIdx = -1;
  let bodyStart = -1;
  if (normalized.startsWith('---\n---\n') || normalized === '---\n---') {
    endIdx = 3;
    bodyStart = normalized.length >= 8 ? 8 : normalized.length;
  } else {
    const midIdx = normalized.indexOf('\n---\n', 4);
    if (midIdx !== -1) {
      endIdx = midIdx;
      bodyStart = midIdx + 5;
    } else if (normalized.endsWith('\n---')) {
      endIdx = normalized.length - 4;
      bodyStart = normalized.length;
    }
  }
  if (endIdx === -1) {
    return { fields: {}, listFields: {}, body: normalized };
  }

  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(bodyStart);
  const fields: Record<string, string> = {};
  const listFields: Record<string, string[]> = {};

  let currentListKey: string | null = null;
  for (const line of yamlBlock.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('- ') && currentListKey) {
      const item = trimmed.slice(2).trim().replace(/^["']|["']$/g, '');
      if (item) {
        listFields[currentListKey] = [...(listFields[currentListKey] ?? []), item];
      }
      continue;
    }

    currentListKey = null;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();

    if (!val) {
      currentListKey = key;
      listFields[key] = listFields[key] ?? [];
      continue;
    }

    if (val.startsWith('[') && val.endsWith(']') && !val.startsWith('[[')) {
      listFields[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      fields[key] = val.replace(/^["']|["']$/g, '');
    }
  }

  return { fields, listFields, body };
}

function splitInlineTagsField(val?: string): string[] {
  if (!val) return [];
  return val
    .split(/[,;]|\s+/)
    .map((s) => s.trim().replace(/^#/, '').replace(/[-_]/g, ' '))
    .filter(Boolean);
}

function extractInlineTags(body: string): string[] {
  const matches = body.match(/(^|\s)#([a-zA-Z0-9À-ÿ_-]+(?:\/[a-zA-Z0-9À-ÿ_-]+)*)/g) ?? [];
  return matches.map((m) => m.trim().slice(1).replace(/[-_]/g, ' '));
}

function extractWikiLinks(body: string): string[] {
  const results: string[] = [];
  const regex = /(^|[^!])\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let match: RegExpExecArray | null = regex.exec(body);
  while (match !== null) {
    if (match[2]) results.push(match[2].trim());
    match = regex.exec(body);
  }
  return results;
}

function inferNoteType(fields: Record<string, string>, body: string): NoteCardType {
  const rawType = (fields['type'] ?? fields['tipo'] ?? '').toLowerCase();
  if (rawType.includes('citacao') || rawType.includes('quote')) return 'citacao_direta';
  if (rawType.includes('parafrase')) return 'parafrase';
  if (rawType.includes('analitica') || rawType.includes('insight')) return 'nota_analitica';
  if (body.trimStart().startsWith('>')) return 'citacao_direta';
  return 'nota_analitica';
}

function isDailyNoteFile(fileName: string): boolean {
  return /^\d{4}-\d{2}-\d{2}\.md$/i.test(fileName.trim());
}

export function previewObsidianImport(
  files: ObsidianMarkdownFile[],
  existingReferences: Reference[],
  options: ObsidianTriageOptions = {}
): ObsidianPreviewItem[] {
  const excluded = (options.excludedFolders ?? [])
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);
  const reqTag = options.requiredTag?.trim().toLowerCase().replace(/^#/, '').replace(/[-_]/g, ' ') ?? '';

  return files.map((file) => {
    const relPath = file.relativePath ?? file.fileName;
    const trimmed = file.content.trim();

    if (!trimmed) {
      return {
        fileName: file.fileName,
        relativePath: relPath,
        inferredType: 'nota_analitica',
        concepts: [],
        matchedReferenceLabel: '—',
        willCreateReference: false,
        excerpt: '',
        selectedByDefault: false,
        skipReason: 'Empty file'
      };
    }

    if (options.ignoreDailyNotes && isDailyNoteFile(file.fileName)) {
      return {
        fileName: file.fileName,
        relativePath: relPath,
        inferredType: 'nota_analitica',
        concepts: [],
        matchedReferenceLabel: '—',
        willCreateReference: false,
        excerpt: trimmed.slice(0, 90),
        selectedByDefault: false,
        skipReason: 'Daily note (YYYY-MM-DD)'
      };
    }

    const lowerPath = relPath.toLowerCase();
    const inExcludedFolder = excluded.some(
      (folder) => lowerPath.startsWith(`${folder}/`) || lowerPath.includes(`/${folder}/`)
    );
    if (inExcludedFolder) {
      return {
        fileName: file.fileName,
        relativePath: relPath,
        inferredType: 'nota_analitica',
        concepts: [],
        matchedReferenceLabel: '—',
        willCreateReference: false,
        excerpt: trimmed.slice(0, 90),
        selectedByDefault: false,
        skipReason: 'Excluded folder'
      };
    }

    const { fields, listFields, body } = parseFrontmatter(trimmed);
    const hasFrontmatter = trimmed.startsWith('---\n');
    const cleanBody = hasFrontmatter ? body.trim() : body.trim() || trimmed;
    if (!cleanBody) {
      return {
        fileName: file.fileName,
        relativePath: relPath,
        inferredType: inferNoteType(fields, ''),
        concepts: [],
        matchedReferenceLabel: '—',
        willCreateReference: false,
        excerpt: '',
        selectedByDefault: false,
        skipReason: 'Empty note body'
      };
    }
    const concepts = normalizeTags([
      ...(listFields['tags'] ?? []),
      ...(listFields['tag'] ?? []),
      ...(listFields['concepts'] ?? []),
      ...(listFields['conceitos'] ?? []),
      ...splitInlineTagsField(fields['tags'] ?? fields['tag']),
      ...splitInlineTagsField(fields['concepts'] ?? fields['conceitos']),
      ...extractInlineTags(cleanBody),
      ...extractWikiLinks(cleanBody)
    ]);

    if (reqTag && !concepts.includes(reqTag)) {
      return {
        fileName: file.fileName,
        relativePath: relPath,
        inferredType: inferNoteType(fields, cleanBody),
        concepts,
        matchedReferenceLabel: '—',
        willCreateReference: false,
        excerpt: cleanBody.slice(0, 90),
        selectedByDefault: false,
        skipReason: `Missing tag #${reqTag}`
      };
    }

    const sourceHint =
      fields['citekey'] ??
      fields['source'] ??
      fields['fonte'] ??
      fields['reference'] ??
      fields['referencia'];

    let matchedRef: Reference | undefined;
    let willCreateReference = false;
    let matchedReferenceLabel = 'Imported Obsidian Notes';

    if (sourceHint) {
      const hintClean = sourceHint.replace(/^\[\[|\]\]$/g, '').trim().toLowerCase();
      matchedRef = existingReferences.find(
        (r) =>
          r.citeKey.toLowerCase() === hintClean ||
          (hintClean.length >= 6 && r.title.toLowerCase().includes(hintClean))
      );
      if (matchedRef) {
        matchedReferenceLabel = `@${matchedRef.citeKey}`;
      } else {
        willCreateReference = true;
        matchedReferenceLabel = `New ref: ${sourceHint.replace(/^\[\[|\]\]$/g, '').trim()}`;
      }
    }

    return {
      fileName: file.fileName,
      relativePath: relPath,
      inferredType: inferNoteType(fields, cleanBody),
      location: fields['location'] ?? fields['page'] ?? fields['pagina'],
      concepts,
      matchedReferenceLabel,
      willCreateReference,
      excerpt: cleanBody.slice(0, 120),
      selectedByDefault: true
    };
  });
}

export function importObsidianMarkdownFiles(
  files: ObsidianMarkdownFile[],
  existingReferences: Reference[]
): ObsidianImportResult {
  const importedCards: NoteCard[] = [];
  const createdReferences: Reference[] = [];
  const warnings: string[] = [];

  const allRefs = [...existingReferences];
  let fallbackObsidianRef: Reference | null =
    allRefs.find((r) => r.citeKey === 'obsidian_vault') ?? null;

  const ensureFallbackRef = (): Reference => {
    if (fallbackObsidianRef) return fallbackObsidianRef;
    fallbackObsidianRef = createReference({
      citeKey: 'obsidian_vault',
      title: 'Imported Obsidian Notes (unlinked)',
      authors: ['Personal Vault'],
      year: new Date().getFullYear(),
      type: 'documento_site',
      tags: ['obsidian', 'imported']
    });
    createdReferences.push(fallbackObsidianRef);
    allRefs.push(fallbackObsidianRef);
    return fallbackObsidianRef;
  };

  for (const file of files) {
    const trimmedContent = file.content.trim();
    if (!trimmedContent) {
      warnings.push(`Arquivo "${file.fileName}" ignorado por estar vazio.`);
      continue;
    }

    const { fields, listFields, body } = parseFrontmatter(trimmedContent);
    const hasFrontmatter = trimmedContent.startsWith('---\n');
    const cleanBody = hasFrontmatter ? body.trim() : body.trim() || trimmedContent;
    if (!cleanBody) {
      warnings.push(`File "${file.fileName}" skipped (empty note body).`);
      continue;
    }

    const sourceHint =
      fields['citekey'] ??
      fields['source'] ??
      fields['fonte'] ??
      fields['reference'] ??
      fields['referencia'];

    let matchedRef: Reference | undefined;
    if (sourceHint) {
      const hintClean = sourceHint.replace(/^\[\[|\]\]$/g, '').trim().toLowerCase();
      matchedRef = allRefs.find(
        (r) =>
          r.citeKey.toLowerCase() === hintClean ||
          (hintClean.length >= 6 && r.title.toLowerCase().includes(hintClean))
      );

      if (!matchedRef) {
        const yearNum = Number.parseInt(fields['year'] ?? fields['ano'] ?? '', 10);
        const created = createReference({
          title: sourceHint.replace(/^\[\[|\]\]$/g, '').trim(),
          authors: [fields['author'] ?? fields['autor'] ?? 'Unknown Author'],
          year: Number.isInteger(yearNum) ? yearNum : new Date().getFullYear(),
          type: 'artigo',
          tags: ['imported']
        });
        createdReferences.push(created);
        allRefs.push(created);
        matchedRef = created;
      }
    }

    const targetRef = matchedRef ?? ensureFallbackRef();
    const noteType = inferNoteType(fields, cleanBody);
    const location = fields['location'] ?? fields['page'] ?? fields['pagina'];

    const concepts = normalizeTags([
      ...(listFields['tags'] ?? []),
      ...(listFields['tag'] ?? []),
      ...(listFields['concepts'] ?? []),
      ...(listFields['conceitos'] ?? []),
      ...splitInlineTagsField(fields['tags'] ?? fields['tag']),
      ...splitInlineTagsField(fields['concepts'] ?? fields['conceitos']),
      ...extractInlineTags(cleanBody),
      ...extractWikiLinks(cleanBody)
    ]);

    const card = createNoteCard({
      referenceId: targetRef.id,
      type: noteType,
      content: cleanBody,
      location,
      concepts
    });

    if (noteType === 'citacao_direta' && !location) {
      warnings.push(`"${file.fileName}" imported as direct quote without page/location.`);
    }

    importedCards.push(card);
  }

  return { importedCards, createdReferences, warnings };
}
