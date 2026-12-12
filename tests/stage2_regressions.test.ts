import { describe, expect, it } from 'vitest';
import {
  disambiguateCiteKey,
  generateCiteKey,
  type Reference,
} from '../src/domain/entities/types';
import { parseArxivAtomXml } from '../src/domain/import/openDatabases';
import { findDuplicateReference } from '../src/domain/validators/duplicates';

function makeReference(overrides: Partial<Reference>): Reference {
  return {
    id: overrides.id ?? 'ref-1',
    citeKey: overrides.citeKey ?? 'silva2024study',
    title: overrides.title ?? 'A Study on Academic Knowledge Graphs',
    authors: overrides.authors ?? ['Maria Silva'],
    year: overrides.year ?? 2024,
    type: overrides.type ?? 'artigo',
    identifier: overrides.identifier,
    tags: overrides.tags ?? [],
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

describe('Stage 2 regressions: citeKey, duplicates, and arXiv XML decoding', () => {
  it('skips leading stop-words in generateCiteKey', () => {
    expect(generateCiteKey(['Charles Darwin'], 1859, 'On the Origin of Species')).toBe(
      'darwin1859origin',
    );
    expect(generateCiteKey(['Ana Souza'], 2023, 'The Role of Open Innovation')).toBe(
      'souza2023role',
    );
  });

  it('disambiguates colliding citeKeys with alphabetical suffixes', () => {
    expect(disambiguateCiteKey('silva2024study', ['other2024paper'])).toBe('silva2024study');
    expect(disambiguateCiteKey('silva2024study', ['silva2024study'])).toBe('silva2024studya');
    expect(
      disambiguateCiteKey('silva2024study', [
        'silva2024study',
        'silva2024studya',
        'silva2024studyb',
      ]),
    ).toBe('silva2024studyc');
  });

  it('does not falsely block distinct references sharing a citeKey across different years or DOIs', () => {
    const existing = [
      makeReference({
        id: 'ref-1',
        citeKey: 'silva2024study',
        title: 'First Study on Graphs',
        year: 2024,
        identifier: '10.1000/first',
      }),
    ];

    // Different year + different title + same citeKey -> should NOT be flagged as duplicate
    const diffYear = findDuplicateReference(
      {
        citeKey: 'silva2024study',
        title: 'Completely Different Paper',
        year: 2025,
        identifier: '10.1000/second',
      },
      existing,
    );
    expect(diffYear).toBeNull();

    // Same year + same citeKey, but distinct DOIs -> should NOT be flagged as duplicate
    const diffDoiSameYear = findDuplicateReference(
      {
        citeKey: 'silva2024study',
        title: 'Another Paper in the Same Year',
        year: 2024,
        identifier: '10.1000/second',
      },
      existing,
    );
    expect(diffDoiSameYear).toBeNull();

    // Same DOI -> MUST be detected as duplicate
    const sameDoi = findDuplicateReference(
      {
        citeKey: 'silva2024other',
        title: 'Renamed Title',
        year: 2024,
        identifier: 'https://doi.org/10.1000/FIRST',
      },
      existing,
    );
    expect(sameDoi?.reason).toBe('identifier');
  });

  it('decodes XML entities when parsing arXiv Atom feeds', () => {
    const sampleAtom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>http://arxiv.org/abs/2501.01234v1</id>
    <published>2025-01-15T00:00:00Z</published>
    <title>Graphs &amp; Reasoning: &quot;Alpha&quot; &lt; &apos;Beta&apos; &gt; Zero&#39;s</title>
    <summary>We study A &amp; B under &lt;strict&gt; bounds &amp; &quot;quotes&quot;.</summary>
    <author><name>Jane O&#39;Connor</name></author>
    <link title="pdf" href="http://arxiv.org/pdf/2501.01234v1" rel="related" type="application/pdf"/>
  </entry>
</feed>`;

    const refs = parseArxivAtomXml(sampleAtom);
    expect(refs).toHaveLength(1);
    const ref = refs[0];
    expect(ref).toBeDefined();
    expect(ref?.title).toBe('Graphs & Reasoning: "Alpha" < \'Beta\' > Zero\'s');
    expect(ref?.abstract).toBe('We study A & B under <strict> bounds & "quotes".');
    expect(ref?.authors).toEqual(["Jane O'Connor"]);
    expect(ref?.year).toBe(2025);
  });
});
