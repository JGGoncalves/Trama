import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../src/data/adapters/memoryAdapter';
import { ProjectRepository } from '../src/data/repository/projectRepository';

describe('ProjectRepository with MemoryStorageAdapter', () => {
  it('loads seed project on first run and persists updates', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    const initial = await repo.loadOrSeed();
    expect(initial.references.length).toBeGreaterThan(0);

    const withRef = await repo.addReference(initial, {
      title: 'Nova Fonte Teste',
      authors: ['João Oliveira'],
      year: 2025,
      type: 'artigo',
      tags: ['teste']
    });
    expect(withRef.references).toHaveLength(initial.references.length + 1);

    const reloaded = await repo.loadOrSeed();
    expect(reloaded.references).toHaveLength(initial.references.length + 1);
  });

  it('reorders sections and links/unlinks citations', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    let project = await repo.loadOrSeed();

    const firstId = project.sections[0]?.id ?? '';
    project = await repo.reorderSection(project, firstId, 'down');
    const moved = project.sections.find((s) => s.id === firstId);
    expect(moved?.order).toBe(1);

    const refId = project.references[0]?.id ?? '';
    const secId = 'sec_conclusao';
    project = await repo.linkCitationToSection(project, secId, refId);
    const updatedSec = project.sections.find((s) => s.id === secId);
    expect(updatedSec?.links).toHaveLength(1);

    const linkId = updatedSec?.links[0]?.id ?? '';
    project = await repo.unlinkCitationFromSection(project, secId, linkId);
    const afterUnlink = project.sections.find((s) => s.id === secId);
    expect(afterUnlink?.links).toHaveLength(0);
  });

  it('updates an existing note card and saves+cites atomically from reader', async () => {
    const repo = new ProjectRepository(new MemoryStorageAdapter());
    let project = await repo.loadOrSeed();
    const cardId = project.noteCards[0]?.id ?? '';

    project = await repo.updateNoteCard(project, cardId, {
      content: 'Conteúdo revisado da ficha',
      location: 'p. 99',
      concepts: ['revisado']
    });
    const edited = project.noteCards.find((c) => c.id === cardId);
    expect(edited?.content).toBe('Conteúdo revisado da ficha');
    expect(edited?.location).toBe('p. 99');

    const refId = project.references[0]?.id ?? '';
    project = await repo.addNoteCardAndCiteInSection(
      project,
      { referenceId: refId, type: 'citacao_direta', content: 'Trecho do PDF', location: 'p. 15' },
      'sec_metodologia',
      '[@ahrens2022smart, p. 15]'
    );
    const sec = project.sections.find((s) => s.id === 'sec_metodologia');
    expect(sec?.content).toContain('[@ahrens2022smart, p. 15]');
    expect(sec?.links.length).toBeGreaterThanOrEqual(1);
  });
});
