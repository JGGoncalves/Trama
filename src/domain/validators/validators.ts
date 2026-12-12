import type { NoteCard, Reference, ResearchProject, Section } from '../entities/types';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  field: string;
  message: string;
}

export function validateReference(ref: Partial<Reference>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!ref.title?.trim()) {
    issues.push({ severity: 'error', field: 'title', message: 'Reference title is required.' });
  }
  if (!ref.authors || ref.authors.filter((a) => a.trim().length > 0).length === 0) {
    issues.push({ severity: 'error', field: 'authors', message: 'At least one author is required.' });
  }
  if (ref.year === undefined || !Number.isInteger(ref.year) || ref.year < 1000 || ref.year > 2100) {
    issues.push({ severity: 'error', field: 'year', message: 'Enter a valid year (1000–2100).' });
  }

  return issues;
}

export function validateNoteCard(card: Partial<NoteCard>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!card.referenceId?.trim()) {
    issues.push({ severity: 'error', field: 'referenceId', message: 'Note must be linked to a reference.' });
  }
  if (!card.content?.trim()) {
    issues.push({ severity: 'error', field: 'content', message: 'Note content cannot be empty.' });
  }
  if (card.type === 'citacao_direta' && !card.location?.trim()) {
    issues.push({
      severity: 'warning',
      field: 'location',
      message: 'Direct quotes should record a page or location for academic traceability.'
    });
  }

  return issues;
}

export function validateSection(section: Partial<Section>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!section.title?.trim()) {
    issues.push({ severity: 'error', field: 'title', message: 'Section title is required.' });
  }
  return issues;
}

export function hasBlockingErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

export function validateProjectStructure(project: ResearchProject): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const refIds = new Set(project.references.map((r) => r.id));
  const cardIds = new Set(project.noteCards.map((c) => c.id));

  for (const card of project.noteCards) {
    if (!refIds.has(card.referenceId)) {
      issues.push({
        severity: 'error',
        field: `noteCards.${card.id}`,
        message: `Note ${card.id} points to missing reference (${card.referenceId}).`
      });
    }
  }

  for (const section of project.sections) {
    for (const link of section.links) {
      if (!refIds.has(link.referenceId)) {
        issues.push({
          severity: 'error',
          field: `sections.${section.id}.links`,
          message: `Section "${section.title}" links to missing reference (${link.referenceId}).`
        });
      }
      if (link.noteCardId && !cardIds.has(link.noteCardId)) {
        issues.push({
          severity: 'error',
          field: `sections.${section.id}.links`,
          message: `Section "${section.title}" links to missing note (${link.noteCardId}).`
        });
      }
    }
  }

  return issues;
}
