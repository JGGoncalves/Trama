import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/data/seed/seedProject';
import {
  extractCitedReferencesFromTexts,
  formatBibliographyList,
  renderTextWithCitationStyle
} from '../src/domain/citation/citationFormatter';
import { exportProjectToDocxBuffer } from '../src/domain/export/docxExporter';
import {
  exportProjectToLaTeX,
  exportProjectToMarkdown,
  exportReferencesToBibTeX
} from '../src/domain/export/exporters';
import { buildKnowledgeGraph } from '../src/domain/graph/graph';
import { validateProjectStructure } from '../src/domain/validators/validators';

describe('Fluxo completo com PDF Chesbrough & Bez (2026)', () => {
  it('stores reference, 4 atomic note cards, graph relations and section citations', async () => {
    const project = createSeedProject();
    expect(validateProjectStructure(project)).toEqual([]);

    const ref = project.references.find((r) => r.citeKey === 'chesbrough2026open');
    expect(ref?.title).toBe('How to make open innovation work better? Leverage your competitors');
    expect(ref?.authors).toEqual(['Henry Chesbrough', 'Sea Matilda Bez']);
    expect(ref?.year).toBe(2026);

    const cards = project.noteCards.filter((c) => c.referenceId === ref?.id);
    expect(cards).toHaveLength(4);

    const graph = buildKnowledgeGraph(project, { includeSections: true });
    expect(
      graph.edges.some(
        (e) => e.source === 'card_chesbrough_2' && e.target === 'card_chesbrough_1' && e.kind === 'aprofunda'
      )
    ).toBe(true);

    const intro = project.sections.find((s) => s.id === 'sec_intro');
    const renderedAbnt = renderTextWithCitationStyle(intro?.content ?? '', project.references, 'abnt');
    expect(renderedAbnt).toContain('(CHESBROUGH; BEZ, 2026, p. 2)');

    const renderedApa = renderTextWithCitationStyle(intro?.content ?? '', project.references, 'apa');
    expect(renderedApa).toContain('(Chesbrough & Bez, 2026, p. 2)');

    const cited = extractCitedReferencesFromTexts(
      project.sections.map((s) => s.content),
      project.references
    );
    const abntBib = formatBibliographyList(cited, 'abnt');
    expect(abntBib.some((entry) => entry.includes('CHESBROUGH, Henry; BEZ, Sea Matilda.'))).toBe(true);

    expect(exportReferencesToBibTeX(project.references)).toContain('@article{chesbrough2026open');
    expect(exportProjectToMarkdown(project)).toContain('chesbrough2026open');
    expect(exportProjectToLaTeX(project)).toContain('\\cite[p. 2]{chesbrough2026open}');

    const docx = await exportProjectToDocxBuffer(project, 'abnt');
    expect(docx.byteLength).toBeGreaterThan(1000);
  });
});
