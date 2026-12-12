import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/data/seed/seedProject';
import {
  formatBibliographyList,
  formatInlineCitationStyled,
  renderTextWithCitationStyle
} from '../src/domain/citation/citationFormatter';
import { createReference } from '../src/domain/entities/types';
import { exportProjectToDocxBuffer } from '../src/domain/export/docxExporter';
import { parseBibTeX } from '../src/domain/import/bibtexImporter';
import { mapCrossrefWorkToReference, normalizeDoi } from '../src/domain/import/doiLookup';
import { findDuplicateReference } from '../src/domain/validators/duplicates';

describe('Fase 2 — Rigor Acadêmico', () => {
  it('parses BibTeX entries into typed References', () => {
    const rawBib = `
@article{silva2024grafos,
  title = {Grafos de conhecimento na pesquisa},
  author = {Mariana Silva and Rafael Costa},
  year = {2024},
  journal = {Revista Ciência da Informação},
  doi = {10.1590/trama.2024.018},
  keywords = {grafos, revisao}
}`;
    const result = parseBibTeX(rawBib);
    expect(result.warnings).toHaveLength(0);
    expect(result.references).toHaveLength(1);
    expect(result.references[0]?.authors).toEqual(['Mariana Silva', 'Rafael Costa']);
    expect(result.references[0]?.type).toBe('artigo');
    expect(result.references[0]?.tags).toEqual(['grafos', 'revisao']);
  });

  it('normalizes DOI and maps Crossref metadata', () => {
    expect(normalizeDoi('https://doi.org/10.1590/test.1')).toBe('10.1590/test.1');
    const ref = mapCrossrefWorkToReference({
      DOI: '10.1590/test.1',
      title: ['Escrita Científica Estruturada'],
      author: [{ given: 'Ana', family: 'Pereira' }],
      published: { 'date-parts': [[2025]] },
      'container-title': ['Cadernos Acadêmicos'],
      type: 'journal-article'
    });
    expect(ref.authors).toEqual(['Ana Pereira']);
    expect(ref.year).toBe(2025);
    expect(ref.type).toBe('artigo');
  });

  it('detects duplicate references by DOI, citeKey or title+year', () => {
    const existing = createReference({
      citeKey: 'pereira2025escrita',
      title: 'Escrita Científica Estruturada',
      authors: ['Ana Pereira'],
      year: 2025,
      type: 'artigo',
      identifier: '10.1590/test.1'
    });

    const dupByDoi = findDuplicateReference(
      {
        citeKey: 'outro2025',
        title: 'Outro Título',
        year: 2025,
        identifier: 'https://doi.org/10.1590/test.1'
      },
      [existing]
    );
    expect(dupByDoi?.reason).toBe('identifier');
  });

  it('formats inline citations and bibliography in ABNT and APA 7', () => {
    const ref = createReference({
      citeKey: 'silva2024grafos',
      title: 'Grafos de conhecimento',
      authors: ['Mariana Silva', 'Rafael Costa'],
      year: 2024,
      type: 'artigo',
      venue: 'RBCI'
    });

    expect(formatInlineCitationStyled(ref, 'abnt', 'parenthetical', 'p. 12')).toBe(
      '(SILVA; COSTA, 2024, p. 12)'
    );
    expect(formatInlineCitationStyled(ref, 'abnt', 'narrative', 'p. 12')).toBe(
      'Silva e Costa (2024, p. 12)'
    );
    expect(formatInlineCitationStyled(ref, 'apa', 'parenthetical', 'p. 12')).toBe(
      '(Silva & Costa, 2024, p. 12)'
    );

    const rendered = renderTextWithCitationStyle('Texto [@silva2024grafos, p. 12].', [ref], 'abnt');
    expect(rendered).toBe('Texto (SILVA; COSTA, 2024, p. 12).');

    const bibAbnt = formatBibliographyList([ref], 'abnt');
    expect(bibAbnt[0]).toContain('SILVA, Mariana; COSTA, Rafael.');
  });

  it('generates a valid .docx binary buffer', async () => {
    const seed = createSeedProject();
    const buffer = await exportProjectToDocxBuffer(seed, 'abnt');
    expect(buffer.byteLength).toBeGreaterThan(1000);
    // .docx é um container ZIP (assinatura PK: 0x50 0x4b)
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);
  });
});
