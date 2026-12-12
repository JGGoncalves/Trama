import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../src/data/adapters/memoryAdapter';
import { ProjectRepository } from '../src/data/repository/projectRepository';
import { createSeedProject } from '../src/data/seed/seedProject';
import {
  checkSectionCoherence,
  suggestRelatedNoteCards
} from '../src/domain/assistant/coherenceChecker';
import { createProjectFromTemplate } from '../src/domain/entities/types';
import { exportProjectToLaTeX } from '../src/domain/export/exporters';
import {
  buildKnowledgeGraph,
  findResearchGaps,
  generateSectionOutlineFromCards
} from '../src/domain/graph/graph';

describe('Fase 4 e 5 — Grafo Estratégico, LaTeX, Histórico e Coerência', () => {
  it('connects note cards with semantic relations in the graph', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    let project = await repo.loadOrSeed();
    project = await repo.addNoteRelation(project, 'card_1', 'card_2', 'aprofunda');

    const graph = buildKnowledgeGraph(project);
    expect(
      graph.edges.some(
        (e) => e.source === 'card_1' && e.target === 'card_2' && e.kind === 'aprofunda'
      )
    ).toBe(true);
  });

  it('generates a new section outline from selected graph cards', () => {
    const seed = createSeedProject();
    const sec = generateSectionOutlineFromCards('Theoretical Discussion', ['card_1', 'card_5'], seed);
    expect(sec.title).toBe('Theoretical Discussion');
    expect(sec.links).toHaveLength(2);
    expect(sec.content).toContain('[@ahrens2022smart, ch. 2, p. 24]');
  });

  it('detects advanced research gaps (single-reference sections and underutilized concepts)', () => {
    const seed = createSeedProject();
    const gaps = findResearchGaps(seed);
    expect(gaps.singleReferenceSections).toContain('sec_metodologia');
    expect(gaps.referencesWithoutNotes).toHaveLength(0);
  });

  it('saves and restores section revisions', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    let project = await repo.loadOrSeed();
    project = await repo.saveSectionRevision(project, 'sec_intro');
    const revId = project.sections[0]?.revisions?.[0]?.id ?? '';
    expect(revId).toBeTruthy();

    project = await repo.updateSectionContent(project, 'sec_intro', 'Texto alterado');
    expect(project.sections[0]?.content).toBe('Texto alterado');

    project = await repo.restoreSectionRevision(project, 'sec_intro', revId);
    expect(project.sections[0]?.content).toContain('[@ahrens2022smart');
  });

  it('exports LaTeX, checks section coherence, suggests related cards and creates templates', () => {
    const seed = createSeedProject();
    const tex = exportProjectToLaTeX(seed);
    expect(tex).toContain('\\section{Introduction}');
    expect(tex).toContain('\\cite[ch. 2, p. 24]{ahrens2022smart}');

    const suggestions = suggestRelatedNoteCards(seed.noteCards[0]!, seed.noteCards);
    expect(suggestions.length).toBeGreaterThan(0);

    const findings = checkSectionCoherence(
      {
        id: 'sec_x',
        title: 'Test',
        order: 0,
        content: '> Quote 1\n\n> Quote 2\n\nText with [@missing2025].',
        links: [],
        updatedAt: ''
      },
      seed.references
    );
    expect(findings.length).toBeGreaterThanOrEqual(2);

    const imrad = createProjectFromTemplate('New Paper', 'imrad');
    expect(imrad.sections.map((s) => s.title)).toContain('Methodology');
  });
});
