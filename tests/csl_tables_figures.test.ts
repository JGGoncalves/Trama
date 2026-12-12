import { describe, expect, it } from 'vitest';
import {
  exportReferencesToCslJson,
  formatBibliographyList,
  formatCardInsertionForSection,
  formatMediaCaption,
  formatSectionHeading,
  getMediaListHeadings,
  renderTextWithCitationStyle,
} from '../src/domain/citation/citationFormatter';
import {
  extractMediaListsFromSections,
  markdownLatexToLaTeX,
  parseMarkdownLatexBlocks,
} from '../src/domain/editor/markdownLatex';
import type { Reference } from '../src/domain/entities/types';

const refs: Reference[] = [
  {
    id: 'r1',
    citeKey: 'ahrens2022smart',
    title: 'How to Take Smart Notes',
    authors: ['Sönke Ahrens'],
    year: 2022,
    type: 'livro',
    venue: 'CreateSpace',
    identifier: '9781542866507',
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r2',
    citeKey: 'chesbrough2026open',
    title: 'How to make open innovation work better?',
    authors: ['Henry Chesbrough', 'Sea Matilda Bez'],
    year: 2026,
    type: 'artigo',
    venue: 'M@n@gement',
    identifier: '10.37725/mgmt.2026.9967',
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Tables, Figures, and Expanded CSL Catalog', () => {
  it('parses Markdown tables and figures with auto-numbering and converts them to LaTeX', () => {
    const md = [
      '| Model | Score | Rank |',
      '| :--- | :---: | ---: |',
      '| Baseline | 0.81 | 2 |',
      '| **Trama** | 0.94 | 1 |',
      '',
      '![Architecture overview](arch.png){#fig:arch}',
      '',
      '![Second chart](chart.png)',
    ].join('\n');

    const blocks = parseMarkdownLatexBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual(['table', 'figure', 'figure']);

    const table = blocks[0];
    if (table?.type === 'table') {
      expect(table.alignments).toEqual(['left', 'center', 'right']);
      expect(table.rows).toHaveLength(2);
    }

    const fig1 = blocks[1];
    const fig2 = blocks[2];
    expect(fig1?.type === 'figure' && fig1.figureNumber).toBe(1);
    expect(fig2?.type === 'figure' && fig2.figureNumber).toBe(2);

    const tex = markdownLatexToLaTeX(md);
    expect(tex).toContain('\\begin{table}[htbp]');
    expect(tex).toContain('\\begin{tabular}{l c r}');
    expect(tex).toContain('\\textbf{Trama} & 0.94 & 1 \\\\');
    expect(tex).toContain('\\begin{figure}[htbp]');
    expect(tex).toContain('\\includegraphics[width=0.85\\linewidth]{arch.png}');
    expect(tex).toContain('\\label{fig:arch}');
  });

  it('formats inline citations, bibliography, and headings across APA, ABNT, IEEE, Vancouver, Chicago, and MLA', () => {
    const sample = 'Claim [@ahrens2022smart, p. 24] and [@chesbrough2026open, p. 3].';

    expect(renderTextWithCitationStyle(sample, refs, 'ieee')).toBe(
      'Claim [1, p. 24] and [2, p. 3].',
    );
    expect(renderTextWithCitationStyle(sample, refs, 'vancouver')).toBe(
      'Claim (1, p. 24) and (2, p. 3).',
    );
    expect(renderTextWithCitationStyle(sample, refs, 'chicago')).toBe(
      'Claim (Ahrens 2022, p. 24) and (Chesbrough and Bez 2026, p. 3).',
    );
    expect(renderTextWithCitationStyle(sample, refs, 'mla')).toBe(
      'Claim (Ahrens 24) and (Chesbrough and Bez 3).',
    );

    expect(formatSectionHeading('Introduction', 0, 'apa')).toBe('Introduction');
    expect(formatSectionHeading('Introduction', 0, 'chicago')).toBe('Introduction');
    expect(formatSectionHeading('Introduction', 0, 'mla')).toBe('Introduction');
    expect(formatSectionHeading('Introduction', 0, 'abnt')).toBe('1. Introduction');
    expect(formatSectionHeading('Introduction', 0, 'ieee')).toBe('1. Introduction');
    expect(formatSectionHeading('Introduction', 0, 'vancouver')).toBe('1. Introduction');

    const ieeeBib = formatBibliographyList(refs, 'ieee');
    expect(ieeeBib[0]).toContain('[1] S. Ahrens');
    const vanBib = formatBibliographyList(refs, 'vancouver');
    expect(vanBib[0]).toContain('1. Ahrens S.');
  });

  it('exports references to valid CSL-JSON', () => {
    const json = exportReferencesToCslJson(refs);
    const parsed = JSON.parse(json) as Array<Record<string, unknown>>;
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.id).toBe('ahrens2022smart');
    expect(parsed[1]?.DOI).toBe('10.37725/mgmt.2026.9967');
  });

  it('formats section insertions distinctly for all 6 NoteCard types including long block quotes', () => {
    const marker = '[@peshevski2025agent, p. 1]';

    const shortQuote = formatCardInsertionForSection('citacao_direta', 'Short quote text.', marker);
    expect(shortQuote).toEqual({
      text: '"Short quote text." [@peshevski2025agent, p. 1]',
      block: false,
    });

    const longWords = Array.from({ length: 45 }, (_, i) => `word${i + 1}`).join(' ');
    const longQuote = formatCardInsertionForSection('citacao_direta', longWords, marker);
    expect(longQuote.block).toBe(true);
    expect(longQuote.text.startsWith('> "')).toBe(true);
    expect(longQuote.text).toContain(marker);

    expect(formatCardInsertionForSection('parafrase', 'Paraphrased insight.', marker)).toEqual({
      text: 'Paraphrased insight. [@peshevski2025agent, p. 1]',
      block: false,
    });
    expect(formatCardInsertionForSection('nota_analitica', 'Critical synthesis.', marker).text).toBe(
      '**Analytical note:** Critical synthesis. [@peshevski2025agent, p. 1]',
    );
    expect(formatCardInsertionForSection('metodologia', 'Case study design.', marker).text).toBe(
      '**Methodological note:** Case study design. [@peshevski2025agent, p. 1]',
    );
    expect(formatCardInsertionForSection('resultado_empirico', '97% coverage.', marker).text).toBe(
      '**Empirical finding:** 97% coverage. [@peshevski2025agent, p. 1]',
    );
    expect(formatCardInsertionForSection('contra_argumento', 'Ignores latency.', marker).text).toBe(
      '**Counter-argument:** Ignores latency. [@peshevski2025agent, p. 1]',
    );
  });

  it('formats figure/table captions, notes, and automatic lists per norm (APA, ABNT, IEEE)', () => {
    const sections = [
      {
        title: 'Introduction',
        content: '![System flow | Source: Own elaboration](flow.png)',
      },
      {
        title: 'Results',
        content: [
          'Table: Model accuracy | Note: Tested on 500 notes.',
          '| Model | F1 |',
          '| :--- | ---: |',
          '| Trama | 0.94 |',
        ].join('\n'),
      },
    ];

    const media = extractMediaListsFromSections(sections);
    expect(media.figures).toHaveLength(1);
    expect(media.figures[0]).toMatchObject({
      number: 1,
      caption: 'System flow',
      note: 'Own elaboration',
      sectionTitle: 'Introduction',
    });
    expect(media.tables).toHaveLength(1);
    expect(media.tables[0]).toMatchObject({
      number: 1,
      caption: 'Model accuracy',
      note: 'Tested on 500 notes.',
      sectionTitle: 'Results',
    });

    const apaFig = formatMediaCaption('figure', 1, 'System flow', 'Own elaboration', 'apa');
    expect(apaFig.label).toBe('Figure 1');
    expect(apaFig.notePrefix).toBe('Note.');
    expect(apaFig.italicTitle).toBe(true);

    const abntFig = formatMediaCaption('figure', 1, 'System flow', 'Elaboração própria', 'abnt');
    expect(abntFig.label).toBe('Figura 1');
    expect(abntFig.notePrefix).toBe('Fonte:');
    expect(abntFig.listEntry).toBe('Figura 1 – System flow');

    const ieeeTbl = formatMediaCaption('table', 1, 'Model accuracy', undefined, 'ieee');
    expect(ieeeTbl.label).toBe('TABLE 1');
    expect(ieeeTbl.uppercaseLabel).toBe(true);

    expect(getMediaListHeadings('abnt')).toEqual({
      figures: 'Lista de Figuras',
      tables: 'Lista de Tabelas',
    });
    expect(getMediaListHeadings('apa')).toEqual({
      figures: 'List of Figures',
      tables: 'List of Tables',
    });
  });
});
