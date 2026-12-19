import {
  formatCardInsertionForSection,
  stripCitationMarkers
} from '../../domain/citation/citationFormatter';
import {
  createId,
  createNoteCard,
  createReference,
  createSection,
  disambiguateCiteKey,
  normalizeTags,
  type CreateNoteCardInput,
  type CreateReferenceInput,
  type DocumentLayoutConfig,
  type NoteCard,
  type NoteCardType,
  type NoteRelationKind,
  type Reference,
  type ResearchProject,
  type Section
} from '../../domain/entities/types';
import {
  exportProjectToJson,
  exportProjectToMarkdown,
  exportReferencesToBibTeX,
  parseProjectJson
} from '../../domain/export/exporters';
import { generateSectionOutlineFromCards } from '../../domain/graph/graph';
import { parseBibTeX } from '../../domain/import/bibtexImporter';
import { findDuplicateReference } from '../../domain/validators/duplicates';
import type { ProjectStorageAdapter } from '../ports/storage';
import { createSeedProject } from '../seed/seedProject';

export class ProjectRepository {
  private readonly adapter: ProjectStorageAdapter;

  constructor(adapter: ProjectStorageAdapter) {
    this.adapter = adapter;
  }

  async loadOrSeed(): Promise<ResearchProject> {
    const existing = await this.adapter.load();
    if (existing) return existing;
    const seeded = createSeedProject();
    await this.adapter.save(seeded);
    return seeded;
  }

  async save(project: ResearchProject): Promise<ResearchProject> {
    const updated: ResearchProject = {
      ...project,
      updatedAt: new Date().toISOString()
    };
    await this.adapter.save(updated);
    return updated;
  }

  async updateProjectMetadata(
    project: ResearchProject,
    title: string,
    description?: string,
    wordTarget?: number,
    documentConfig?: DocumentLayoutConfig
  ): Promise<ResearchProject> {
    const cleanTitle = title.trim() || project.title;
    const cleanDescription = description?.trim() ? description.trim() : undefined;
    return this.save({
      ...project,
      title: cleanTitle,
      description: cleanDescription,
      wordTarget: wordTarget !== undefined ? wordTarget : project.wordTarget,
      documentConfig: documentConfig !== undefined ? documentConfig : project.documentConfig
    });
  }

  async resetToSeed(): Promise<ResearchProject> {
    const seeded = createSeedProject();
    await this.adapter.save(seeded);
    return seeded;
  }

  async addReference(project: ResearchProject, input: CreateReferenceInput): Promise<ResearchProject> {
    const raw = createReference(input);
    const uniqueKey = disambiguateCiteKey(
      raw.citeKey,
      project.references.map((r) => r.citeKey)
    );
    const ref: Reference = { ...raw, citeKey: uniqueKey };
    return this.save({
      ...project,
      references: [ref, ...project.references]
    });
  }

  async addExistingReference(project: ResearchProject, ref: Reference): Promise<ResearchProject> {
    const uniqueKey = disambiguateCiteKey(
      ref.citeKey,
      project.references.map((r) => r.citeKey)
    );
    return this.save({
      ...project,
      references: [{ ...ref, citeKey: uniqueKey }, ...project.references]
    });
  }

  async addReferencesBatch(
    project: ResearchProject,
    candidates: Reference[]
  ): Promise<{
    project: ResearchProject;
    added: Reference[];
    skippedDuplicates: string[];
  }> {
    const added: Reference[] = [];
    const skippedDuplicates: string[] = [];
    const pool = [...project.references];

    for (const candidate of candidates) {
      const dup = findDuplicateReference(candidate, pool);
      if (dup && dup.reason !== 'citeKey') {
        skippedDuplicates.push(`${candidate.citeKey} (@${dup.existing.citeKey})`);
        continue;
      }
      const uniqueKey = disambiguateCiteKey(
        candidate.citeKey,
        pool.map((r) => r.citeKey)
      );
      const item = { ...candidate, citeKey: uniqueKey };
      added.push(item);
      pool.unshift(item);
    }

    const updated =
      added.length > 0
        ? await this.save({ ...project, references: [...added, ...project.references] })
        : project;

    return { project: updated, added, skippedDuplicates };
  }

  async importBibTeX(
    project: ResearchProject,
    rawBib: string
  ): Promise<{
    project: ResearchProject;
    addedCount: number;
    skippedDuplicates: string[];
    warnings: string[];
  }> {
    const parsed = parseBibTeX(rawBib);
    const batch = await this.addReferencesBatch(project, parsed.references);

    return {
      project: batch.project,
      addedCount: batch.added.length,
      skippedDuplicates: batch.skippedDuplicates.map((s) => `duplicata ${s}`),
      warnings: parsed.warnings
    };
  }

  async removeReference(project: ResearchProject, referenceId: string): Promise<ResearchProject> {
    const removedCardIds = new Set(
      project.noteCards.filter((c) => c.referenceId === referenceId).map((c) => c.id)
    );
    return this.save({
      ...project,
      references: project.references.filter((r) => r.id !== referenceId),
      noteCards: project.noteCards.filter((c) => c.referenceId !== referenceId),
      noteRelations: (project.noteRelations ?? []).filter(
        (rel) => !removedCardIds.has(rel.sourceCardId) && !removedCardIds.has(rel.targetCardId)
      ),
      sections: project.sections.map((s) => ({
        ...s,
        links: s.links.filter((l) => l.referenceId !== referenceId)
      }))
    });
  }

  async updateReference(
    project: ResearchProject,
    referenceId: string,
    patch: Partial<CreateReferenceInput>
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      references: project.references.map((r) => {
        if (r.id !== referenceId) return r;
        const nextAuthors =
          patch.authors && patch.authors.length > 0 ? patch.authors : r.authors;
        const nextTags = patch.tags ? normalizeTags(patch.tags) : r.tags;
        return {
          ...r,
          title: patch.title?.trim() || r.title,
          authors: nextAuthors,
          year: patch.year ?? r.year,
          type: patch.type ?? r.type,
          identifier: patch.identifier !== undefined ? patch.identifier.trim() || undefined : r.identifier,
          pdfUrl: patch.pdfUrl !== undefined ? patch.pdfUrl.trim() || undefined : r.pdfUrl,
          venue: patch.venue !== undefined ? patch.venue.trim() || undefined : r.venue,
          abstract: patch.abstract !== undefined ? patch.abstract.trim() || undefined : r.abstract,
          notes: patch.notes !== undefined ? patch.notes.trim() || undefined : r.notes,
          readingStatus: 'readingStatus' in patch ? patch.readingStatus : r.readingStatus,
          relevance: 'relevance' in patch ? patch.relevance : r.relevance,
          tags: nextTags,
          updatedAt: now
        };
      })
    });
  }

  async addNoteCard(project: ResearchProject, input: CreateNoteCardInput): Promise<ResearchProject> {
    const card: NoteCard = createNoteCard(input);
    return this.save({
      ...project,
      noteCards: [card, ...project.noteCards]
    });
  }

  async addNoteCardAndCiteInSection(
    project: ResearchProject,
    input: CreateNoteCardInput,
    sectionId: string,
    citationMarker: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    const card: NoteCard = createNoteCard(input);
    return this.save({
      ...project,
      noteCards: [card, ...project.noteCards],
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const formatted = formatCardInsertionForSection(input.type, input.content, citationMarker);
        const separator = formatted.block ? '\n\n' : ' ';
        const nextContent = sec.content.trim()
          ? `${sec.content.trimEnd()}${separator}${formatted.text}`
          : formatted.text;
        const hasValidRef = Boolean(input.referenceId?.trim());
        return {
          ...sec,
          content: nextContent,
          links: hasValidRef
            ? [
                ...sec.links,
                {
                  id: createId('link'),
                  referenceId: input.referenceId,
                  noteCardId: card.id,
                  insertedAt: now
                }
              ]
            : sec.links,
          updatedAt: now
        };
      })
    });
  }

  async citeExistingCardInSection(
    project: ResearchProject,
    card: NoteCard,
    sectionId: string,
    citationMarker: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const formatted = formatCardInsertionForSection(card.type, card.content, citationMarker);
        const separator = formatted.block ? '\n\n' : ' ';
        const nextContent = sec.content.trim()
          ? `${sec.content.trimEnd()}${separator}${formatted.text}`
          : formatted.text;
        const hasValidRef = Boolean(card.referenceId?.trim());
        const alreadyLinked = sec.links.some(
          (l) => l.referenceId === card.referenceId && l.noteCardId === card.id
        );
        return {
          ...sec,
          content: nextContent,
          links:
            !hasValidRef || alreadyLinked
              ? sec.links
              : [
                  ...sec.links,
                  {
                    id: createId('link'),
                    referenceId: card.referenceId,
                    noteCardId: card.id,
                    insertedAt: now
                  }
                ],
          updatedAt: now
        };
      })
    });
  }

  async updateNoteCard(
    project: ResearchProject,
    noteCardId: string,
    patch: {
      referenceId?: string;
      type?: NoteCardType;
      content?: string;
      observation?: string;
      location?: string;
      concepts?: string[];
    }
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      noteCards: project.noteCards.map((c) => {
        if (c.id !== noteCardId) return c;
        return {
          ...c,
          referenceId: patch.referenceId ?? c.referenceId,
          type: patch.type ?? c.type,
          content: patch.content !== undefined ? patch.content.trim() : c.content,
          observation:
            patch.observation !== undefined ? patch.observation.trim() || undefined : c.observation,
          location:
            patch.location !== undefined ? patch.location.trim() || undefined : c.location,
          concepts: patch.concepts !== undefined ? normalizeTags(patch.concepts) : c.concepts,
          updatedAt: now
        };
      })
    });
  }

  async removeNoteCard(project: ResearchProject, noteCardId: string): Promise<ResearchProject> {
    return this.save({
      ...project,
      noteCards: project.noteCards.filter((c) => c.id !== noteCardId),
      noteRelations: (project.noteRelations ?? []).filter(
        (rel) => rel.sourceCardId !== noteCardId && rel.targetCardId !== noteCardId
      ),
      sections: project.sections.map((s) => ({
        ...s,
        links: s.links.filter((l) => l.noteCardId !== noteCardId)
      }))
    });
  }

  async addSection(project: ResearchProject, title: string): Promise<ResearchProject> {
    const nextOrder = project.sections.length;
    const section: Section = createSection(title, nextOrder);
    return this.save({
      ...project,
      sections: [...project.sections, section]
    });
  }

  async removeSection(project: ResearchProject, sectionId: string): Promise<ResearchProject> {
    if (project.sections.length <= 1) return project;
    const remaining = project.sections
      .filter((s) => s.id !== sectionId)
      .sort((a, b) => a.order - b.order)
      .map((s, idx) => ({ ...s, order: idx }));
    return this.save({
      ...project,
      sections: remaining
    });
  }

  async updateSectionWordTarget(
    project: ResearchProject,
    sectionId: string,
    wordTarget?: number
  ): Promise<ResearchProject> {
    return this.save({
      ...project,
      sections: project.sections.map((sec) =>
        sec.id === sectionId ? { ...sec, wordTarget } : sec
      )
    });
  }

  async mergeDuplicateReferences(
    project: ResearchProject,
    keepRefId: string,
    dropRefId: string
  ): Promise<ResearchProject> {
    if (keepRefId === dropRefId) return project;
    const keepRef = project.references.find((r) => r.id === keepRefId);
    const dropRef = project.references.find((r) => r.id === dropRefId);
    if (!keepRef || !dropRef) return project;

    const mergedTags = normalizeTags([...keepRef.tags, ...dropRef.tags]);
    const escapedDropKey = dropRef.citeKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const citeReplaceRegex = new RegExp(`@${escapedDropKey}(?![a-zA-Z0-9_-])`, 'gi');
    const now = new Date().toISOString();
    return this.save({
      ...project,
      references: project.references
        .filter((r) => r.id !== dropRefId)
        .map((r) =>
          r.id === keepRefId
            ? {
                ...r,
                identifier: r.identifier ?? dropRef.identifier,
                pdfUrl: r.pdfUrl ?? dropRef.pdfUrl,
                venue: r.venue ?? dropRef.venue,
                abstract: r.abstract ?? dropRef.abstract,
                notes: r.notes ?? dropRef.notes,
                readingStatus: r.readingStatus ?? dropRef.readingStatus,
                relevance: r.relevance ?? dropRef.relevance,
                tags: mergedTags,
                updatedAt: now
              }
            : r
        ),
      noteCards: project.noteCards.map((c) =>
        c.referenceId === dropRefId ? { ...c, referenceId: keepRefId, updatedAt: now } : c
      ),
      sections: project.sections.map((s) => {
        const seenLinks = new Set<string>();
        const dedupedLinks = s.links
          .map((l) => (l.referenceId === dropRefId ? { ...l, referenceId: keepRefId } : l))
          .filter((l) => {
            const k = `${l.referenceId}::${l.noteCardId ?? ''}`;
            if (seenLinks.has(k)) return false;
            seenLinks.add(k);
            return true;
          });
        return {
          ...s,
          content: s.content.replace(citeReplaceRegex, `@${keepRef.citeKey}`),
          links: dedupedLinks
        };
      })
    });
  }

  async restoreReferenceSnapshot(
    project: ResearchProject,
    ref: Reference,
    cards: NoteCard[]
  ): Promise<ResearchProject> {
    const existingIds = new Set(project.references.map((r) => r.id));
    if (existingIds.has(ref.id)) return project;
    const existingCardIds = new Set(project.noteCards.map((c) => c.id));
    const cardsToRestore = cards.filter((c) => !existingCardIds.has(c.id));
    return this.save({
      ...project,
      references: [ref, ...project.references],
      noteCards: [...cardsToRestore, ...project.noteCards]
    });
  }

  async updateSectionContent(
    project: ResearchProject,
    sectionId: string,
    content: string,
    title?: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) =>
        sec.id === sectionId
          ? { ...sec, content, title: title !== undefined ? title : sec.title, updatedAt: now }
          : sec
      )
    });
  }

  async reorderSection(
    project: ResearchProject,
    sectionId: string,
    direction: 'up' | 'down'
  ): Promise<ResearchProject> {
    const ordered = [...project.sections].sort((a, b) => a.order - b.order);
    const index = ordered.findIndex((s) => s.id === sectionId);
    if (index === -1) return project;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= ordered.length) return project;

    const current = ordered[index];
    const swap = ordered[targetIndex];
    if (!current || !swap) return project;

    ordered[index] = swap;
    ordered[targetIndex] = current;

    const reindexed = ordered.map((sec, idx) => ({ ...sec, order: idx }));
    return this.save({
      ...project,
      sections: reindexed
    });
  }

  async linkCitationToSection(
    project: ResearchProject,
    sectionId: string,
    referenceId: string,
    noteCardId?: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const alreadyLinked = sec.links.some(
          (l) => l.referenceId === referenceId && l.noteCardId === noteCardId
        );
        if (alreadyLinked) return sec;
        return {
          ...sec,
          links: [
            ...sec.links,
            {
              id: createId('link'),
              referenceId,
              noteCardId,
              insertedAt: now
            }
          ],
          updatedAt: now
        };
      })
    });
  }

  async unlinkCitationFromSection(
    project: ResearchProject,
    sectionId: string,
    linkId: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const removed = sec.links.find((l) => l.id === linkId);
        if (!removed) return sec;
        const remainingLinks = sec.links.filter((l) => l.id !== linkId);
        const stillLinked = remainingLinks.some((l) => l.referenceId === removed.referenceId);
        let nextContent = sec.content;
        if (!stillLinked) {
          const ref = project.references.find((r) => r.id === removed.referenceId);
          if (ref) {
            nextContent = stripCitationMarkers(sec.content, ref.citeKey);
          }
        }
        return { ...sec, links: remainingLinks, content: nextContent, updatedAt: now };
      })
    });
  }

  async addNoteRelation(
    project: ResearchProject,
    sourceCardId: string,
    targetCardId: string,
    kind: NoteRelationKind
  ): Promise<ResearchProject> {
    if (sourceCardId === targetCardId) return project;
    const existing = project.noteRelations ?? [];
    const duplicate = existing.some(
      (r) =>
        r.sourceCardId === sourceCardId &&
        r.targetCardId === targetCardId &&
        r.kind === kind
    );
    if (duplicate) return project;

    return this.save({
      ...project,
      noteRelations: [
        ...existing,
        {
          id: createId('rel'),
          sourceCardId,
          targetCardId,
          kind,
          createdAt: new Date().toISOString()
        }
      ]
    });
  }

  async addSectionFromGraph(
    project: ResearchProject,
    title: string,
    selectedCardIds: string[]
  ): Promise<ResearchProject> {
    const newSec = generateSectionOutlineFromCards(title, selectedCardIds, project);
    return this.save({
      ...project,
      sections: [...project.sections, newSec]
    });
  }

  async saveSectionRevision(
    project: ResearchProject,
    sectionId: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const revisions = [
          { id: createId('rev'), savedAt: now, content: sec.content },
          ...(sec.revisions ?? [])
        ].slice(0, 15);
        return { ...sec, revisions, updatedAt: now };
      })
    });
  }

  async restoreSectionRevision(
    project: ResearchProject,
    sectionId: string,
    revisionId: string
  ): Promise<ResearchProject> {
    const now = new Date().toISOString();
    return this.save({
      ...project,
      sections: project.sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        const rev = (sec.revisions ?? []).find((r) => r.id === revisionId);
        if (!rev) return sec;
        return { ...sec, content: rev.content, updatedAt: now };
      })
    });
  }

  async importJsonBackup(rawJson: string): Promise<ResearchProject> {
    const parsed = parseProjectJson(rawJson);
    return this.save(parsed);
  }

  exportMarkdown(project: ResearchProject): string {
    return exportProjectToMarkdown(project);
  }

  exportBibTeX(project: ResearchProject): string {
    return exportReferencesToBibTeX(project.references);
  }

  exportJson(project: ResearchProject): string {
    return exportProjectToJson(project);
  }
}
