import { describe, expect, it } from 'vitest';
import { formatSectionHeading } from '../src/domain/citation/citationFormatter';
import {
  markdownLatexToLaTeX,
  parseMarkdownLatexBlocks,
  renderLatexMathToUnicode,
} from '../src/domain/editor/markdownLatex';
import type { ResearchProject } from '../src/domain/entities/types';
import {
  exportProjectToLaTeX,
  exportProjectToMarkdown,
  exportProjectToTypst,
  getLayoutDefaultsForTypstStyle,
} from '../src/domain/export/exporters';

const sampleProject: ResearchProject = {
  schemaVersion: 1,
  id: 'proj-test',
  title: 'Test Manuscript',
  updatedAt: '2026-01-01T00:00:00.000Z',
  references: [],
  noteCards: [],
  noteRelations: [],
  sections: [
    {
      id: 'sec-1',
      title: 'Introduction',
      order: 0,
      content: 'This is **bold** and *italic* with $E = mc^2$ and:\n\n$$\n\\sum_{i=1}^{n} x_i\n$$',
      links: [],
      revisions: [],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
};

describe('APA/ABNT headings & Markdown + LaTeX engine', () => {
  it('formats section headings without numbers in APA and numbered in ABNT', () => {
    expect(formatSectionHeading('Introduction', 0, 'apa')).toBe('Introduction');
    expect(formatSectionHeading('Method', 1, 'apa')).toBe('Method');
    expect(formatSectionHeading('Introduction', 0, 'abnt')).toBe('1. Introduction');
    expect(formatSectionHeading('Method', 1, 'abnt')).toBe('2. Method');
  });

  it('parses Markdown blocks and inline LaTeX math cleanly', () => {
    const input = [
      '### Subheading',
      '',
      'A **bold** claim with *italic* text, `code`, and $E = mc^2$.',
      '',
      '> Direct block quote',
      '',
      '- Item one',
      '- Item two',
      '',
      '$$',
      '\\alpha + \\beta = \\gamma',
      '$$',
    ].join('\n');

    const blocks = parseMarkdownLatexBlocks(input);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'blockquote',
      'list',
      'math_block',
    ]);

    const para = blocks[1];
    expect(para?.type).toBe('paragraph');
    if (para?.type === 'paragraph') {
      expect(para.tokens.some((t) => t.type === 'bold')).toBe(true);
      expect(para.tokens.some((t) => t.type === 'italic')).toBe(true);
      expect(para.tokens.some((t) => t.type === 'code')).toBe(true);
      expect(para.tokens.some((t) => t.type === 'math' && t.display.includes('mc²'))).toBe(true);
    }
  });

  it('renders common LaTeX math symbols to readable Unicode', () => {
    expect(renderLatexMathToUnicode('\\alpha + \\beta \\leq \\gamma')).toBe('α + β ≤ γ');
    expect(renderLatexMathToUnicode('\\frac{a}{b} + \\sqrt{x}')).toBe('(a)/(b) + √(x)');
  });

  it('converts Markdown to LaTeX while preserving inline and display math verbatim', () => {
    const tex = markdownLatexToLaTeX(
      '### Model\nWe use **weights** $w_i$ and *bias*.\n\n$$\n\\sum_{i=1}^{n} w_i\n$$\n\n- First item'
    );
    expect(tex).toContain('\\subsection{Model}');
    expect(tex).toContain('\\textbf{weights} $w_i$');
    expect(tex).toContain('\\textit{bias}');
    expect(tex).toContain('\\[\n\\sum_{i=1}^{n} w_i\n\\]');
    expect(tex).toContain('\\begin{itemize}');
    expect(tex).toContain('\\item First item');
  });

  it('exports unnumbered APA sections and numbered ABNT sections in Markdown and LaTeX', () => {
    const mdApa = exportProjectToMarkdown(sampleProject, 'apa');
    const mdAbnt = exportProjectToMarkdown(sampleProject, 'abnt');
    expect(mdApa).toContain('## Introduction');
    expect(mdApa).not.toContain('## 1. Introduction');
    expect(mdAbnt).toContain('## 1. Introduction');

    const texApa = exportProjectToLaTeX(sampleProject, 'apa');
    const texAbnt = exportProjectToLaTeX(sampleProject, 'abnt');
    expect(texApa).toContain('\\section*{Introduction}');
    expect(texAbnt).toContain('\\section{Introduction}');
    expect(texApa).toContain('$E = mc^2$');
  });

  it('integrates all Document Setup fields into exportProjectToTypst', () => {
    const fullProject: ResearchProject = {
      ...sampleProject,
      references: [
        {
          id: 'r1',
          citeKey: 'vaswani2017attention',
          authors: ['Vaswani, Ashish'],
          year: 2017,
          title: 'Attention is all you need',
          venue: 'NeurIPS',
          type: 'artigo',
          tags: [],
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      sections: [
        {
          ...sampleProject.sections[0]!,
          content: 'As shown by @vaswani2017attention and [@vaswani2017attention, p. 3].',
        },
      ],
      documentConfig: {
        pageSize: 'legal',
        orientation: 'landscape',
        columns: 2,
        fontFamily: 'serif',
        fontSizePt: 11,
        lineSpacing: 1.5,
        margins: 'wide',
        subtitle: 'Subtítulo do Estudo',
        dateText: 'Dezembro de 2026',
        language: 'portuguese',
        includeToc: true,
        typstBibStyle: 'ieee',
        authors: [
          {
            id: 'a1',
            name: 'João Silva',
            affiliation: 'USP',
            email: 'joao@usp.br',
            corresponding: true,
          },
        ],
        keywords: 'typst, escrita acadêmica',
      },
    };

    const typ = exportProjectToTypst(fullProject, 'abnt');
    expect(typ).toContain('paper: "us-legal", flipped: true, margin: (x: 3.5cm, y: 3.5cm), columns: 2');
    expect(typ).toContain('font: ("New Computer Modern", "Georgia", "Liberation Serif"), size: 11pt, lang: "pt"');
    expect(typ).toContain('leading: 0.95em');
    expect(typ).toContain('Subtítulo do Estudo');
    expect(typ).toContain('João Silva\\* (USP) — joao\\@usp.br');
    expect(typ).toContain('Dezembro de 2026');
    expect(typ).toContain('*Palavras-chave:* typst, escrita acadêmica');
    expect(typ).toContain('#outline()');
    expect(typ).toContain('@vaswani2017attention and #cite(<vaswani2017attention>, supplement: [p. 3]).');
    expect(typ).toContain('#bibliography("trama-references.bib", style: "ieee")');
  });

  it('preserves image notes and labels in exportProjectToTypst', () => {
    const imgProject: ResearchProject = {
      ...sampleProject,
      sections: [
        {
          ...sampleProject.sections[0]!,
          content:
            '![Diagram A | Note: Source A](trama-asset://diag_a.png){#fig:diaga}\n\n![Diagram B | Fonte: Autor](trama-asset://diag_b.png)'
        }
      ]
    };
    const typ = exportProjectToTypst(imgProject, 'abnt');
    expect(typ).toContain('#figure(image("assets/diag_a.png", width: 80%), caption: [Diagram A (Source A)]) <fig:diaga>');
    expect(typ).toContain('#figure(image("assets/diag_b.png", width: 80%), caption: [Diagram B (Autor)])');
  });

  it('returns appropriate typography, margins, and columns for each Typst style', () => {
    expect(getLayoutDefaultsForTypstStyle('abnt.csl')).toEqual({
      pageSize: 'a4',
      columns: 1,
      fontFamily: 'times',
      fontSizePt: 12,
      lineSpacing: 1.5,
      margins: 'abnt',
    });
    expect(getLayoutDefaultsForTypstStyle('apa')).toEqual({
      pageSize: 'letter',
      columns: 1,
      fontFamily: 'times',
      fontSizePt: 12,
      lineSpacing: 2.0,
      margins: 'apa',
    });
    expect(getLayoutDefaultsForTypstStyle('ieee')).toEqual({
      pageSize: 'letter',
      columns: 2,
      fontFamily: 'times',
      fontSizePt: 10,
      lineSpacing: 1.0,
      margins: 'ieee',
    });
  });

  it('escapes Typst comment sequences, brackets, and tilde while preserving diacritics', () => {
    const edgeProject: ResearchProject = {
      ...sampleProject,
      sections: [
        {
          ...sampleProject.sections[0]!,
          content:
            'Ver https://example.org/a//b e /* not a comment */ em Conceição, São Paulo. Nota[^1].\n\n[^1]: Ver [exemplo] com ~ til.'
        }
      ]
    };
    const typ = exportProjectToTypst(edgeProject, 'abnt');
    expect(typ).toContain('https:\\/\\/example.org/a\\/\\/b');
    expect(typ).toContain('/#emph[ not a comment ]/');
    expect(typ).toContain('Conceição, São Paulo');
    expect(typ).toContain('#footnote[Ver \\[exemplo\\] com \\~ til.]');
  });
});
