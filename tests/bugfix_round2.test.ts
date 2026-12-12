import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../src/data/adapters/memoryAdapter';
import { ProjectRepository } from '../src/data/repository/projectRepository';
import {
  buildDocumentNumericOrder,
  formatBibliographyList,
  renderTextWithCitationStyle,
} from '../src/domain/citation/citationFormatter';
import { exportProjectToMarkdown } from '../src/domain/export/exporters';
import {
  buildKnowledgeGraph,
  generateSectionOutlineFromCards,
} from '../src/domain/graph/graph';
import type { ResearchProject } from '../src/domain/entities/types';

const multiSectionProject: ResearchProject = {
  schemaVersion: 1,
  id: 'proj-global-num',
  title: 'Global Numbering Test',
  updatedAt: '2026-01-01T00:00:00.000Z',
  references: [
    {
      id: 'r1',
      citeKey: 'ahrens2022smart',
      title: 'How to Take Smart Notes',
      authors: ['Sönke Ahrens'],
      year: 2022,
      type: 'livro',
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r2',
      citeKey: 'goodfellow2016deep',
      title: 'Deep Learning',
      authors: ['Ian Goodfellow', 'Yoshua Bengio'],
      year: 2016,
      type: 'livro',
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  noteCards: [
    {
      id: 'c1',
      referenceId: 'r1',
      type: 'metodologia',
      content: 'Use atomic notes.',
      concepts: ['zettel'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  noteRelations: [],
  sections: [
    {
      id: 's1',
      title: 'Introduction',
      order: 0,
      content: 'First claim [@ahrens2022smart, p. 12].',
      links: [],
      revisions: [],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 's2',
      title: 'Methods',
      order: 1,
      content: 'Second claim [@goodfellow2016deep, p. 98].',
      links: [],
      revisions: [],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
};

describe('Round 2 bugfixes: global IEEE/Vancouver numbering, Markdown refs, English labels, updateReference', () => {
  it('keeps IEEE and Vancouver numbering consistent across multiple sections', () => {
    const texts = multiSectionProject.sections.map((s) => s.content);
    const order = buildDocumentNumericOrder(texts, multiSectionProject.references);

    const s1Rendered = renderTextWithCitationStyle(
      texts[0]!,
      multiSectionProject.references,
      'ieee',
      new Map(order),
    );
    const s2Rendered = renderTextWithCitationStyle(
      texts[1]!,
      multiSectionProject.references,
      'ieee',
      new Map(order),
    );

    expect(s1Rendered).toBe('First claim [1, p. 12].');
    expect(s2Rendered).toBe('Second claim [2, p. 98].');

    const bib = formatBibliographyList(multiSectionProject.references, 'ieee', order);
    expect(bib[0]).toContain('[1] S. Ahrens');
    expect(bib[1]).toContain('[2] I. Goodfellow');
  });

  it('includes inline [@citeKey] references in Markdown export even without section.links', () => {
    const md = exportProjectToMarkdown(multiSectionProject, 'apa');
    expect(md).toContain('**goodfellow2016deep**');
    expect(md).toContain('**ahrens2022smart**');
  });

  it('uses English labels for NoteCard types in graph nodes and generated outlines', () => {
    const graph = buildKnowledgeGraph(multiSectionProject);
    const cardNode = graph.nodes.find((n) => n.id === 'c1');
    expect(cardNode?.subtitle).toBe('Methodology');

    const outline = generateSectionOutlineFromCards('Draft', ['c1'], multiSectionProject);
    expect(outline.content).toContain('**(Methodology)**');
    expect(outline.content).not.toContain('metodologia');
  });

  it('updates reference metadata via ProjectRepository.updateReference', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter(multiSectionProject));
    const updated = await repo.updateReference(multiSectionProject, 'r2', {
      title: 'Deep Learning (2nd ed.)',
      year: 2017,
    });
    const ref = updated.references.find((r) => r.id === 'r2');
    expect(ref?.title).toBe('Deep Learning (2nd ed.)');
    expect(ref?.year).toBe(2017);
  });
});
