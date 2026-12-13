import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../src/data/adapters/memoryAdapter';
import { ProjectRepository } from '../src/data/repository/projectRepository';
import { classifyHighlightedText } from '../src/domain/assistant/highlightClassifier';
import {
  extractMediaListsFromSections,
  parseInlineTokens,
  parseMarkdownLatexBlocks,
  renderLatexMathToUnicode,
  resolveMediaCrossReferences
} from '../src/domain/editor/markdownLatex';
import { createNoteCard, createReference, type ResearchProject } from '../src/domain/entities/types';
import {
  exportProjectToMarkdown,
  exportProjectToTypst,
  parseProjectJson,
  referenceToBibTeX
} from '../src/domain/export/exporters';
import { buildKnowledgeGraph, findResearchGaps } from '../src/domain/graph/graph';
import { parseBibTeX } from '../src/domain/import/bibtexImporter';
import { fetchReferenceByDoi, normalizeDoi } from '../src/domain/import/doiLookup';
import { importLaTeXToProject } from '../src/domain/import/latexImporter';
import {
  importObsidianMarkdownFiles,
  previewObsidianImport
} from '../src/domain/import/obsidianImporter';
import {
  fetchBookByIsbn,
  searchArxiv,
  searchOpenAlex,
  searchSemanticScholar
} from '../src/domain/import/openDatabases';
import { findDuplicateReference } from '../src/domain/validators/duplicates';
import { hasBlockingErrors, validateProjectStructure } from '../src/domain/validators/validators';

describe('Senior Audit Regressions', () => {
  it('parses escaped quotes, braces, parentheses entries, and date fallback in BibTeX', () => {
    const raw = `
@article(vaswani2017,
  title = "Attention Is All \\"You\\" Need in {AI}",
  author = {Ashish Vaswani and Noam Shazeer},
  date = {2017-06-12},
  journal = {NeurIPS}
)
@misc{broken, title =
@book{second2020,
  title = {Resilient \\{Systems\\}},
  author = {Alice Doe},
  year = {2020}
}`;
    const res = parseBibTeX(raw);
    expect(res.references.length).toBeGreaterThanOrEqual(2);
    expect(res.references[0]?.year).toBe(2017);
    expect(res.references[0]?.title).toContain('"You"');
    expect(res.references[0]?.title).toContain('AI');
    expect(res.references.some((r) => r.title.includes('Resilient'))).toBe(true);
  });

  it('normalizes doi: prefixes and arXiv URL/ID variants during duplicate detection', () => {
    const existing = [
      createReference({
        title: 'Attention Is All You Need',
        authors: ['Ashish Vaswani'],
        year: 2017,
        type: 'artigo',
        identifier: 'doi:10.48550/arXiv.1706.03762',
        tags: []
      }),
      createReference({
        title: 'Another Paper',
        authors: ['Jane Doe'],
        year: 2022,
        type: 'artigo',
        identifier: 'arXiv:2201.00001v2',
        tags: []
      })
    ];

    const dupDoi = findDuplicateReference(
      {
        title: 'Different Title Variance',
        year: 2017,
        identifier: 'https://doi.org/10.48550/arxiv.1706.03762',
        citeKey: 'vaswani2017other'
      },
      existing
    );
    expect(dupDoi?.existing.id).toBe(existing[0]!.id);

    const dupArxiv = findDuplicateReference(
      {
        title: 'Another Paper v2',
        year: 2022,
        identifier: 'https://arxiv.org/pdf/2201.00001.pdf',
        citeKey: 'doe2022other'
      },
      existing
    );
    expect(dupArxiv?.existing.id).toBe(existing[1]!.id);
  });

  it('handles Obsidian EOF frontmatter, [[wikilinks]] in source, embeds, and required hyphen tags', () => {
    const ref = createReference({
      title: 'Attention Is All You Need',
      authors: ['Ashish Vaswani'],
      year: 2017,
      type: 'artigo',
      tags: []
    });

    const files = [
      {
        fileName: 'note1.md',
        relativePath: 'Research/note1.md',
        content: `---\nsource: [[vaswani2017attention]]\ntags: [deep-learning, transformers]\n---\nScaled attention mechanism.\n![[diagram.png]]\n#nlp-research`
      },
      {
        fileName: 'empty-fm.md',
        relativePath: 'Research/empty-fm.md',
        content: `---\n---`
      }
    ];

    const preview = previewObsidianImport(files, [ref], { requiredTag: '#nlp-research' });
    expect(preview[0]?.selectedByDefault).toBe(true);
    expect(preview[1]?.selectedByDefault).toBe(false);

    const imported = importObsidianMarkdownFiles([files[0]!], [ref]);
    expect(imported.createdReferences).toHaveLength(0);
    expect(imported.importedCards).toHaveLength(1);
    expect(imported.importedCards[0]?.referenceId).toBe(ref.id);
    expect(imported.importedCards[0]?.concepts).not.toContain('diagram.png');
    expect(imported.importedCards[0]?.concepts).toContain('nlp research');
  });

  it('cleans up noteRelations on deletion and preserves metadata + rewrites multi-cites on merge', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    let project = await repo.loadOrSeed();

    const refA = createReference({
      title: 'Paper Alpha',
      authors: ['Alice Smith'],
      year: 2021,
      type: 'artigo',
      tags: ['ai']
    });
    const refB = createReference({
      title: 'Paper Alpha (Duplicate)',
      authors: ['Alice Smith'],
      year: 2021,
      type: 'artigo',
      notes: 'Important clinical caveat',
      readingStatus: 'reading',
      relevance: 5,
      tags: ['ml']
    });
    const batch = await repo.addReferencesBatch(project, [refA, refB]);
    project = batch.project;
    const savedA = batch.added[0]!;
    const savedB = batch.added[1]!;

    const c1 = createNoteCard({ referenceId: savedA.id, type: 'parafrase', content: 'Card A' });
    const c2 = createNoteCard({ referenceId: savedB.id, type: 'parafrase', content: 'Card B' });
    project = {
      ...project,
      noteCards: [...project.noteCards, c1, c2],
      noteRelations: [
        ...(project.noteRelations ?? []),
        {
          id: 'rel_test',
          sourceCardId: c1.id,
          targetCardId: c2.id,
          kind: 'corrobora',
          createdAt: new Date().toISOString()
        }
      ]
    };
    const secId = project.sections[0]!.id;
    project = await repo.updateSectionContent(
      project,
      secId,
      `See [@${savedA.citeKey}; @${savedB.citeKey}, p. 3] and @${savedB.citeKey}.`,
      project.sections[0]!.title
    );

    const merged = await repo.mergeDuplicateReferences(project, savedA.id, savedB.id);
    const kept = merged.references.find((r) => r.id === savedA.id);
    expect(kept?.notes).toContain('Important clinical caveat');
    expect(kept?.relevance).toBe(5);
    const updatedSec = merged.sections.find((s) => s.id === secId)!;
    expect(updatedSec.content).not.toContain(`@${savedB.citeKey}`);

    const afterDeleteCard = await repo.removeNoteCard(merged, c2.id);
    expect((afterDeleteCard.noteRelations ?? []).some((r) => r.targetCardId === c2.id)).toBe(false);
  });

  it('keeps currency prose out of math, preserves cross-ref labels, and converts display LaTeX math for Typst', () => {
    const tokens = parseInlineTokens('The budget rose from $100 to $200, while $N = 6$ holds.');
    const mathTokens = tokens.filter((t) => t.type === 'math');
    expect(mathTokens).toHaveLength(1);
    expect(mathTokens[0]?.type === 'math' && mathTokens[0].latex).toBe('N = 6');

    expect(renderLatexMathToUnicode('\\frac{\\sqrt{a}}{b}')).toBe('(√(a))/(b)');

    const sections = [
      {
        title: 'Methods',
        content:
          '== Subsection Title\nParagraph before.\n#pagebreak()\nSee [@fig:arch] below.\n\n![System Architecture | Fonte: Authors](trama-asset://img_1.png){#fig:arch}\n\n$$\n\\frac{a}{b} \\leq c\n$$'
      }
    ];
    const media = extractMediaListsFromSections(sections);
    expect(media.figures[0]?.label).toBe('fig:arch');
    expect(resolveMediaCrossReferences('See [@fig:arch]', media, 'abnt')).toBe('See Figura 1');

    const blocks = parseMarkdownLatexBlocks(sections[0]!.content);
    expect(blocks.some((b) => b.type === 'heading' && b.level === 2)).toBe(true);
    expect(blocks.some((b) => b.type === 'page_break')).toBe(true);

    const ref = createReference({
      title: 'Deep Learning & 100% Reliability',
      authors: ['Jane Doe'],
      year: 2024,
      type: 'capitulo',
      venue: 'Handbook_AI',
      tags: []
    });
    const bib = referenceToBibTeX(ref);
    expect(bib).toContain('booktitle = {Handbook\\_AI}');
    expect(bib).toContain('100\\%');
    expect(bib).toContain('\\&');

    const proj: ResearchProject = {
      id: 'proj_test',
      schemaVersion: 1,
      title: 'Test Paper',
      references: [ref],
      noteCards: [],
      sections: [
        {
          id: 's1',
          title: 'Methods',
          order: 0,
          content: sections[0]!.content,
          links: [{ id: 'l1', referenceId: ref.id, insertedAt: new Date().toISOString() }],
          revisions: [],
          updatedAt: new Date().toISOString()
        }
      ],
      noteRelations: [],
      updatedAt: new Date().toISOString()
    };

    const typ = exportProjectToTypst(proj, 'apa');
    expect(typ).toContain('See Figure 1');
    expect(typ).toContain('$ frac(a, b) <= c $');

    const md = exportProjectToMarkdown(proj, 'apa');
    expect(md).toContain('## Subsection Title');
    expect(md).toContain('---pagebreak---');
  });

  it('imports LaTeX with nested braces, footnotes, citations with locators, and lists', () => {
    const tex = `
\\title{Neural \\textbf{Attention}}
\\section{Methodology \\emph{Overview}}
According to \\cite[p. 4]{vaswani2017}\\footnote{See appendix}.
\\begin{itemize}
  \\item First step
  \\item Second step
\\end{itemize}
\\[ E = mc^2 \\]
\\newpage
Next section.`;
    const imported = importLaTeXToProject(tex);
    expect(imported.title).toBe('Neural **Attention**');
    expect(imported.sections[0]?.title).toBe('Methodology *Overview*');
    expect(imported.sections[0]?.content).toContain('[@vaswani2017, p. 4]');
    expect(imported.sections[0]?.content).toContain('- First step');
    expect(imported.sections[0]?.content).toContain('#pagebreak()');
    expect(imported.sections[0]?.content).toContain('$$\nE = mc^2\n$$');
    expect(imported.sections[0]?.content).toContain('[^1]: See appendix');
  });

  it('validates standalone notes, classifies caveats before sample keywords, and combines graph filters', () => {
    const cls = classifyHighlightedText('However, the small sample size was a major limitation.');
    expect(cls.suggestedType).toBe('contra_argumento');

    const r1 = createReference({
      title: 'Ref One',
      authors: ['Author A'],
      year: 2023,
      type: 'artigo',
      tags: ['nlp']
    });
    const cStandalone = createNoteCard({
      referenceId: '',
      type: 'nota_analitica',
      content: 'Standalone observation on #methodology',
      concepts: ['methodology']
    });
    const project: ResearchProject = {
      id: 'proj_graph',
      schemaVersion: 1,
      title: 'Graph Test',
      references: [r1],
      noteCards: [cStandalone],
      sections: [
        {
          id: 's1',
          title: 'Intro',
          order: 0,
          content: `Inline cite @${r1.citeKey}.`,
          links: [],
          revisions: [],
          updatedAt: new Date().toISOString()
        },
        {
          id: 's2',
          title: 'Discussion',
          order: 1,
          content: 'Empty draft.',
          links: [],
          revisions: [],
          updatedAt: new Date().toISOString()
        }
      ],
      noteRelations: [],
      updatedAt: new Date().toISOString()
    };

    expect(hasBlockingErrors(validateProjectStructure(project))).toBe(false);

    const gaps = findResearchGaps(project);
    expect(gaps.sectionsWithoutCitations).toEqual(['s2']);
    expect(gaps.singleReferenceSections).toEqual(['s1']);

    const graph = buildKnowledgeGraph(project, {
      sectionId: 's1',
      concept: 'nlp',
      includeSections: true
    });
    expect(graph.nodes.some((n) => n.id === 's2')).toBe(false);

    expect(() => parseProjectJson('{"id":""}')).toThrow();
  });

  it('hardens online article search across OpenAlex, Semantic Scholar, arXiv, ISBN, and DOI fallbacks', async () => {
    expect(normalizeDoi('DOI: https://doi.org/10.1145/3411764.3445518.')).toBe(
      '10.1145/3411764.3445518'
    );

    const openAlexMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('works/https://doi.org/')) {
        return new Response(
          JSON.stringify({
            title: '<i>Attention</i> Is All You Need',
            publication_year: 2017,
            doi: 'https://doi.org/10.48550/arXiv.1706.03762',
            authorships: [{ author: { display_name: 'Ashish Vaswani' } }],
            abstract_inverted_index: { Transformers: [0], replace: [1], recurrence: [2] }
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    const oaDoi = await searchOpenAlex('10.48550/arXiv.1706.03762', openAlexMock);
    expect(oaDoi).toHaveLength(1);
    expect(oaDoi[0]?.title).toBe('Attention Is All You Need');
    expect(oaDoi[0]?.abstract).toBe('Transformers replace recurrence');

    const arxivFallbackMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('export.arxiv.org')) {
        expect(url).toContain('id_list=1706.03762');
        throw new TypeError('Failed to fetch');
      }
      return openAlexMock(input);
    };
    const arxivRes = await searchArxiv('https://arxiv.org/abs/1706.03762', arxivFallbackMock);
    expect(arxivRes).toHaveLength(1);

    const s2FallbackMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('semanticscholar.org')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response(
        JSON.stringify({
          results: [{ title: 'OpenAlex Fallback Paper', publication_year: 2024 }]
        }),
        { status: 200 }
      );
    };
    const s2Res = await searchSemanticScholar('transformers', s2FallbackMock);
    expect(s2Res[0]?.title).toBe('OpenAlex Fallback Paper');

    const doiFallbackMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('crossref.org')) {
        return new Response('Rate limited', { status: 429 });
      }
      if (url.includes('unpaywall.org')) {
        return new Response(
          JSON.stringify({ best_oa_location: { url_for_pdf: 'https://arxiv.org/pdf/1706.03762.pdf' } }),
          { status: 200 }
        );
      }
      return openAlexMock(input);
    };
    const doiRef = await fetchReferenceByDoi('10.48550/arXiv.1706.03762', doiFallbackMock);
    expect(doiRef.title).toBe('Attention Is All You Need');
    expect(doiRef.pdfUrl).toBe('https://arxiv.org/pdf/1706.03762.pdf');

    const isbnFallbackMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('api/books')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          title: 'How to Take Smart Notes',
          publishers: ['CreateSpace'],
          publish_date: '2017'
        }),
        { status: 200 }
      );
    };
    const books = await fetchBookByIsbn('978-1542866507', isbnFallbackMock);
    expect(books[0]?.title).toBe('How to Take Smart Notes');
    expect(books[0]?.year).toBe(2017);
  });
});
