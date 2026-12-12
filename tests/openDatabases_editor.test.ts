import { describe, expect, it } from 'vitest';
import { createSeedProject } from '../src/data/seed/seedProject';
import { extractCitedReferencesFromTexts } from '../src/domain/citation/citationFormatter';
import {
  mapOpenAlexWork,
  mapOpenLibraryBook,
  normalizeIsbn,
  parseArxivAtomXml
} from '../src/domain/import/openDatabases';

describe('Bases abertas (OpenAlex, arXiv, ISBN) e Referências dinâmicas', () => {
  it('maps OpenAlex work metadata into a Reference', () => {
    const ref = mapOpenAlexWork({
      title: 'Knowledge Graphs in Academic Writing',
      publication_year: 2025,
      doi: 'https://doi.org/10.1234/openalex.1',
      type: 'article',
      authorships: [{ author: { display_name: 'Ana Souza' } }],
      primary_location: { source: { display_name: 'Journal of Digital Scholarship' } },
      best_oa_location: { pdf_url: 'https://example.org/paper.pdf' },
      topics: [{ display_name: 'Knowledge Graphs' }]
    });

    expect(ref.title).toBe('Knowledge Graphs in Academic Writing');
    expect(ref.authors).toEqual(['Ana Souza']);
    expect(ref.identifier).toBe('10.1234/openalex.1');
    expect(ref.pdfUrl).toBe('https://example.org/paper.pdf');
    expect(ref.type).toBe('artigo');
  });

  it('parses arXiv Atom XML entries into References', () => {
    const xml = `
      <feed>
        <entry>
          <id>http://arxiv.org/abs/2501.00001v1</id>
          <published>2025-01-05T00:00:00Z</published>
          <title>Structured Note-Taking for Researchers</title>
          <summary>An empirical evaluation.</summary>
          <author><name>Carlos Lima</name></author>
        </entry>
      </feed>
    `;
    const refs = parseArxivAtomXml(xml);
    expect(refs).toHaveLength(1);
    expect(refs[0]?.year).toBe(2025);
    expect(refs[0]?.authors).toEqual(['Carlos Lima']);
    expect(refs[0]?.venue).toBe('arXiv Preprint');
    expect(refs[0]?.pdfUrl).toBe('https://arxiv.org/pdf/2501.00001v1.pdf');
  });

  it('normalizes ISBN and maps OpenLibrary book data', () => {
    expect(normalizeIsbn('978-85-273-0079-7')).toBe('9788527300797');
    const book = mapOpenLibraryBook('9788527300797', {
      title: 'Como se faz uma tese',
      authors: [{ name: 'Umberto Eco' }],
      publishers: [{ name: 'Perspectiva' }],
      publish_date: '2015'
    });
    expect(book.type).toBe('livro');
    expect(book.year).toBe(2015);
    expect(book.venue).toBe('Perspectiva');
  });

  it('extracts cited references dynamically from section texts and links', () => {
    const seed = createSeedProject();
    const cited = extractCitedReferencesFromTexts(
      ['As argued in [@ahrens2022smart, p. 24] and [@nunes2023portability, p. 91].'],
      seed.references
    );
    expect(cited.map((r) => r.citeKey)).toEqual(['ahrens2022smart', 'nunes2023portability']);
  });
});
