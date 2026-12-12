import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/data/seed/seedProject';
import { extractPageNumber } from '../src/domain/entities/types';
import { exportNoteCardsToMarkdown } from '../src/domain/export/exporters';
import { previewObsidianImport } from '../src/domain/import/obsidianImporter';

describe('Fase 3 — Leitura PDF e Triagem Obsidian Essencial', () => {
  it('extracts page numbers from various location formats', () => {
    expect(extractPageNumber('p. 42')).toBe(42);
    expect(extractPageNumber('cap. 2, pág. 108')).toBe(108);
    expect(extractPageNumber('15')).toBe(15);
    expect(extractPageNumber('sem numero')).toBeNull();
  });

  it('triages Obsidian notes by daily note, excluded folder and required tag', () => {
    const seed = createSeedProject();
    const preview = previewObsidianImport(
      [
        { fileName: '2026-12-11.md', relativePath: '2026-12-11.md', content: 'Nota diária' },
        { fileName: 'template.md', relativePath: 'Templates/template.md', content: 'Modelo' },
        {
          fileName: 'zettelkasten-1.md',
          relativePath: 'Pesquisa/zettelkasten-1.md',
          content: '---\nsource: ahrens2022smart\ntags: [pesquisa]\n---\nConteúdo válido #fichamento'
        }
      ],
      seed.references,
      {
        ignoreDailyNotes: true,
        excludedFolders: ['Templates'],
        requiredTag: 'pesquisa'
      }
    );

    expect(preview).toHaveLength(3);
    expect(preview[0]?.selectedByDefault).toBe(false);
    expect(preview[0]?.skipReason).toContain('Daily note');
    expect(preview[1]?.selectedByDefault).toBe(false);
    expect(preview[1]?.skipReason).toContain('Excluded folder');
    expect(preview[2]?.selectedByDefault).toBe(true);
    expect(preview[2]?.matchedReferenceLabel).toBe('@ahrens2022smart');
  });

  it('exports note cards as portable Markdown with YAML frontmatter and wikilinks', () => {
    const seed = createSeedProject();
    const md = exportNoteCardsToMarkdown(seed);
    expect(md).toContain('source: ahrens2022smart');
    expect(md).toContain('[[atomic notes]]');
  });
});
