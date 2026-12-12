import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '../src/data/adapters/memoryAdapter';
import { ProjectRepository } from '../src/data/repository/projectRepository';
import { createSeedProject } from '../src/data/seed/seedProject';
import {
  parseMarkdownLatexBlocks,
  resolveMediaCrossReferences,
} from '../src/domain/editor/markdownLatex';
import { buildZipUint8Array } from '../src/domain/export/zipExporter';
import { exportReferencesToRis, parseRisReferences } from '../src/domain/import/risImporter';
import { stripCitationMarkers } from '../src/domain/citation/citationFormatter';

describe('Power features: RIS, ZIP bundle, footnotes, cross-refs, section removal & duplicate merge', () => {
  it('parses and exports RIS bibliographic files', () => {
    const risInput = `TY  - JOUR
TI  - Open Innovation in Practice
AU  - Henry Chesbrough
AU  - Sea Matilda Bez
PY  - 2026
JO  - Management Journal
DO  - 10.37725/mgmt.2026.9967
KW  - open innovation
ER  - `;

    const parsed = parseRisReferences(risInput);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe('Open Innovation in Practice');
    expect(parsed[0]?.authors).toEqual(['Henry Chesbrough', 'Sea Matilda Bez']);
    expect(parsed[0]?.year).toBe(2026);
    expect(parsed[0]?.identifier).toBe('10.37725/mgmt.2026.9967');

    const exported = exportReferencesToRis(parsed);
    expect(exported).toContain('TY  - JOUR');
    expect(exported).toContain('TI  - Open Innovation in Practice');
    expect(exported).toContain('ER  - ');
  });

  it('builds a valid uncompressed ZIP archive with UTF-8 filenames', () => {
    const encoder = new TextEncoder();
    const zipBytes = buildZipUint8Array([
      { name: 'trama-manuscript.md', data: encoder.encode('# Hello Trama') },
      { name: 'assets/fig1.png', data: new Uint8Array([137, 80, 78, 71]) },
    ]);

    // Local file header signature PK\x03\x04
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
    expect(zipBytes[2]).toBe(0x03);
    expect(zipBytes[3]).toBe(0x04);
    expect(zipBytes.length).toBeGreaterThan(80);
  });

  it('parses footnotes [^1] and resolves [@fig:N] / [@tbl:N] cross-references by norm', () => {
    const md = 'See [@fig:1] and [@tbl:1] for details[^1].\n\n[^1]: Methodological note.';
    const resolvedApa = resolveMediaCrossReferences(
      md,
      { figures: [{ number: 1 }], tables: [{ number: 1 }] },
      'apa',
    );
    expect(resolvedApa).toContain('See Figure 1 and Table 1');

    const resolvedAbnt = resolveMediaCrossReferences(
      md,
      { figures: [{ number: 1 }], tables: [{ number: 1 }] },
      'abnt',
    );
    expect(resolvedAbnt).toContain('See Figura 1 and Tabela 1');

    const blocks = parseMarkdownLatexBlocks(resolvedApa);
    expect(blocks.some((b) => b.type === 'footnotes')).toBe(true);
  });

  it('unlinking a source strips its [@key] markers from the section text', async () => {
    expect(stripCitationMarkers('Claim [@abc2020x, p. 4]. Next [@other1999y].', 'abc2020x')).toBe(
      'Claim. Next [@other1999y].',
    );

    const seed = createSeedProject();
    const repo = new ProjectRepository(new MemoryStorageAdapter(seed));
    const sec = seed.sections.find((s) => s.links.length > 0)!;
    const link = sec.links[0]!;
    const ref = seed.references.find((r) => r.id === link.referenceId)!;
    const onlyThisLink = {
      ...seed,
      sections: seed.sections.map((s) =>
        s.id === sec.id
          ? {
              ...s,
              links: [link],
              content: `Text [@${ref.citeKey}, p. 9] more.`,
            }
          : s,
      ),
    };
    const updated = await repo.unlinkCitationFromSection(onlyThisLink, sec.id, link.id);
    const after = updated.sections.find((s) => s.id === sec.id)!;
    expect(after.links).toHaveLength(0);
    expect(after.content).not.toContain(`[@${ref.citeKey}`);
  });

  it('supports removing sections, setting word targets, merging duplicates, and restoring deleted refs', async () => {
    const seed = createSeedProject();
    const repo = new ProjectRepository(new MemoryStorageAdapter(seed));

    const withTarget = await repo.updateSectionWordTarget(seed, seed.sections[0]!.id, 800);
    expect(withTarget.sections[0]?.wordTarget).toBe(800);

    const afterRemove = await repo.removeSection(withTarget, withTarget.sections[1]!.id);
    expect(afterRemove.sections.length).toBe(seed.sections.length - 1);

    const keepId = afterRemove.references[0]!.id;
    const dropRef = afterRemove.references[1]!;
    const merged = await repo.mergeDuplicateReferences(afterRemove, keepId, dropRef.id);
    expect(merged.references.some((r) => r.id === dropRef.id)).toBe(false);

    const restored = await repo.restoreReferenceSnapshot(merged, dropRef, []);
    expect(restored.references.some((r) => r.id === dropRef.id)).toBe(true);
  });
});
