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

  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { fields: {}, listFields: {}, body: normalized };
  }

  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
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

    if (val.startsWith('[') && val.endsWith(']')) {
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

function extractInlineTags(body: string): string[] {
  const matches = body.match(/(^|\s)#([a-zA-Z0-9À-ÿ_-]+)/g) ?? [];
  return matches.map((m) => m.trim().slice(1).replace(/[-_]/g, ' '));
}

function extractWikiLinks(body: string): string[] {
  const results: string[] = [];
  const regex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  let match: RegExpExecArray | null = regex.exec(body);
  while (match !== null) {
    if (match[1]) results.push(match[1].trim());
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
  const reqTag = options.requiredTag?.trim().toLowerCase().replace(/^#/, '') ?? '';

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
    const cleanBody = body.trim() || trimmed;
    const concepts = normalizeTags([
      ...(listFields['tags'] ?? []),
      ...(listFields['concepts'] ?? []),
      ...(listFields['conceitos'] ?? []),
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
          r.title.toLowerCase().includes(hintClean)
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
    const cleanBody = body.trim() || trimmedContent;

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
          r.title.toLowerCase().includes(hintClean)
      );

      if (!matchedRef) {
        const yearNum = Number.parseInt(fields['year'] ?? fields['ano'] ?? '', 10);
        const created = createReference({
          title: sourceHint.replace(/^\[\[|\]\]$/g, '').trim(),
          authors: [fields['author'] ?? fields['autor'] ?? 'Autor não informado'],
          year: Number.isInteger(yearNum) ? yearNum : new Date().getFullYear(),
          type: 'artigo',
          tags: ['obsidian']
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
      ...(listFields['concepts'] ?? []),
      ...(listFields['conceitos'] ?? []),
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
      warnings.push(`"${file.fileName}" importada como citação direta sem página/localização.`);
    }

    importedCards.push(card);
  }

  return { importedCards, createdReferences, warnings };
}
