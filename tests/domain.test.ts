import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/data/seed/seedProject';
import { createNoteCard, createReference, generateCiteKey } from '../src/domain/entities/types';
import {
  exportProjectToJson,
  exportProjectToMarkdown,
  exportReferencesToBibTeX,
  parseProjectJson
} from '../src/domain/export/exporters';
import {
  buildKnowledgeGraph,
  findResearchGaps,
  getConnectedNodeIds
} from '../src/domain/graph/graph';
import { importObsidianMarkdownFiles } from '../src/domain/import/obsidianImporter';
import { filterReferences, searchQuickCitations } from '../src/domain/search/search';
import {
  hasBlockingErrors,
  validateNoteCard,
  validateProjectStructure,
  validateReference
} from '../src/domain/validators/validators';

describe('Domain entities & validators', () => {
  it('generates clean citeKeys from author, year and title', () => {
    expect(generateCiteKey(['Mariana Silva'], 2024, 'Grafos de Conhecimento')).toBe(
      'silva2024grafos'
    );
  });

  it('flags missing location as warning on direct quotes without blocking', () => {
    const issues = validateNoteCard({
      referenceId: 'ref_1',
      type: 'citacao_direta',
      content: 'Texto literal citado.'
    });
    expect(hasBlockingErrors(issues)).toBe(false);
    expect(issues.some((i) => i.severity === 'warning' && i.field === 'location')).toBe(true);
  });

  it('rejects reference without title or authors', () => {
    const issues = validateReference({ title: '', authors: [], year: 2024, type: 'artigo' });
    expect(hasBlockingErrors(issues)).toBe(true);
  });

  it('validates seed project structural integrity', () => {
    const seed = createSeedProject();
    expect(validateProjectStructure(seed)).toEqual([]);
  });
});

describe('Search, Graph, Export & Obsidian Import', () => {
  it('filters references by author, tag and query', () => {
    const seed = createSeedProject();
    expect(filterReferences(seed.references, { author: 'Ahrens' })).toHaveLength(1);
    expect(filterReferences(seed.references, { tag: 'atomic notes' })).toHaveLength(2);
    expect(filterReferences(seed.references, { query: 'portability' })).toHaveLength(1);
  });

  it('searches quick citations across note cards and references', () => {
    const seed = createSeedProject();
    const matches = searchQuickCitations(seed.references, seed.noteCards, 'orphan');
    expect(matches.some((m) => m.citationMarker === '[@silva2024graphs, p. 12]')).toBe(true);

    const atOnly = searchQuickCitations(seed.references, seed.noteCards, '@');
    expect(atOnly.length).toBeGreaterThan(0);

    const atKey = searchQuickCitations(seed.references, seed.noteCards, '@ahrens');
    expect(atKey.some((m) => m.reference.citeKey === 'ahrens2022smart')).toBe(true);
  });

  it('builds knowledge graph, highlights neighborhood and detects gaps', () => {
    const seed = createSeedProject();
    const graph = buildKnowledgeGraph(seed, { includeSections: true });
    expect(graph.nodes.length).toBeGreaterThan(10);
    expect(graph.edges.length).toBeGreaterThan(10);

    const neighbors = getConnectedNodeIds(graph, 'ref_ahrens_2022');
    expect(neighbors.has('card_1')).toBe(true);

    const gaps = findResearchGaps(seed);
    expect(gaps.unusedNoteCards).toContain('card_2');
    expect(gaps.sectionsWithoutCitations).toContain('sec_conclusao');
  });

  it('exports Markdown, BibTeX and roundtrips JSON backup', () => {
    const seed = createSeedProject();
    const md = exportProjectToMarkdown(seed);
    expect(md).toContain('# Knowledge Management and Structured Academic Writing');
    expect(md).toContain('## Introduction');

    const bib = exportReferencesToBibTeX(seed.references);
    expect(bib).toContain('@book{ahrens2022smart');
    expect(bib).toContain('@article{silva2024graphs');

    const json = exportProjectToJson(seed);
    const restored = parseProjectJson(json);
    expect(restored.id).toBe(seed.id);
    expect(restored.references).toHaveLength(seed.references.length);
  });

  it('imports Obsidian markdown notes with frontmatter, #tags and [[wikilinks]]', () => {
    const ref = createReference({
      citeKey: 'ahrens2022smart',
      title: 'How to Take Smart Notes',
      authors: ['Sönke Ahrens'],
      year: 2022,
      type: 'livro'
    });

    const result = importObsidianMarkdownFiles(
      [
        {
          fileName: 'nota-1.md',
          content: [
            '---',
            'source: ahrens2022smart',
            'pagina: p. 42',
            'tags: [zettelkasten, escrita]',
            '---',
            'Conexões entre [[notas atomicas]] melhoram a #revisao.'
          ].join('\n')
        }
      ],
      [ref]
    );

    expect(result.importedCards).toHaveLength(1);
    expect(result.createdReferences).toHaveLength(0);
    expect(result.importedCards[0]?.referenceId).toBe(ref.id);
    expect(result.importedCards[0]?.location).toBe('p. 42');
    expect(result.importedCards[0]?.concepts).toContain('notas atomicas');
    expect(result.importedCards[0]?.concepts).toContain('revisao');

    const extra = createNoteCard({
      referenceId: ref.id,
      type: 'parafrase',
      content: 'Teste'
    });
    expect(extra.referenceId).toBe(ref.id);
  });
});
