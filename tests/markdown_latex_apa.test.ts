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
});
