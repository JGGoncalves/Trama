export type ReferenceType =
  | 'artigo'
  | 'livro'
  | 'capitulo'
  | 'tese_dissertacao'
  | 'documento_site';

export type ReadingStatus = 'to_read' | 'reading' | 'noted' | 'cited';

export const READING_STATUS_LABELS: Record<ReadingStatus, string> = {
  to_read: 'To Read',
  reading: 'Reading',
  noted: 'Noted',
  cited: 'Cited'
};

export interface Reference {
  id: string;
  citeKey: string;
  title: string;
  authors: string[];
  year: number;
  type: ReferenceType;
  identifier?: string;
  pdfUrl?: string;
  venue?: string;
  abstract?: string;
  notes?: string;
  tags: string[];
  readingStatus?: ReadingStatus;
  relevance?: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
  updatedAt: string;
}

export type NoteCardType =
  | 'citacao_direta'
  | 'parafrase'
  | 'nota_analitica'
  | 'metodologia'
  | 'resultado_empirico'
  | 'contra_argumento';

export const NOTE_CARD_TYPE_LABELS: Record<NoteCardType, string> = {
  citacao_direta: 'Direct Quote',
  parafrase: 'Paraphrase',
  nota_analitica: 'Analytical Note',
  metodologia: 'Methodology',
  resultado_empirico: 'Empirical Finding',
  contra_argumento: 'Counter-Argument'
};

export type NoteRelationKind =
  | 'corrobora'
  | 'contradiz'
  | 'aprofunda'
  | 'exemplifica'
  | 'antecede';

export interface NoteRelation {
  id: string;
  sourceCardId: string;
  targetCardId: string;
  kind: NoteRelationKind;
  createdAt: string;
}

export interface PdfHighlightRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  height: number;
  pageNumber: number;
}

export interface PdfHighlightPosition {
  type: 'text' | 'area';
  boundingRect: PdfHighlightRect;
  rects: PdfHighlightRect[];
  usePdfCoordinates?: boolean;
}

export interface NoteCard {
  id: string;
  referenceId: string;
  type: NoteCardType;
  content: string;
  sourceQuote?: string;
  observation?: string;
  location?: string;
  pdfPosition?: PdfHighlightPosition;
  concepts: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SectionCitationLink {
  id: string;
  referenceId: string;
  noteCardId?: string;
  insertedAt: string;
}

export interface SectionRevision {
  id: string;
  savedAt: string;
  content: string;
}

export type SectionReviewStatus = 'draft' | 'needs_citation' | 'reviewed';

export interface Section {
  id: string;
  title: string;
  order: number;
  content: string;
  status?: SectionReviewStatus;
  wordTarget?: number;
  links: SectionCitationLink[];
  revisions?: SectionRevision[];
  updatedAt: string;
}

export interface AuthorEntry {
  id: string;
  name: string;
  affiliation?: string;
  email?: string;
  corresponding?: boolean;
}

export interface DocumentLayoutConfig {
  pageSize: 'a4' | 'letter' | 'a5' | 'legal' | 'executive';
  orientation?: 'portrait' | 'landscape';
  columns: 1 | 2;
  fontFamily?: 'serif' | 'times' | 'palatino' | 'sans' | 'garamond';
  fontSizePt: 9 | 10 | 11 | 12;
  lineSpacing: 1.0 | 1.5 | 2.0;
  margins: 'abnt' | 'apa' | 'ieee' | 'standard' | 'compact' | 'wide';
  subtitle?: string;
  dateText?: string;
  language?: 'english' | 'portuguese' | 'spanish';
  includeToc?: boolean;
  typstBibStyle?: string;
  typstMode?: 'managed' | 'custom';
  authors: AuthorEntry[];
  abstractText?: string;
  keywords?: string;
}

export interface ResearchProject {
  schemaVersion: 1;
  id: string;
  title: string;
  description?: string;
  documentConfig?: DocumentLayoutConfig;
  wordTarget?: number;
  references: Reference[];
  noteCards: NoteCard[];
  noteRelations?: NoteRelation[];
  sections: Section[];
  updatedAt: string;
}

export type GraphNodeKind = 'reference' | 'note_card' | 'concept' | 'section';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  subtitle?: string;
  entityId: string;
  degree: number;
}

export type GraphEdgeKind =
  | 'authored_note'
  | 'has_concept'
  | 'cited_in'
  | NoteRelationKind;

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}_${random}`;
}

export function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const clean = normalizeTag(tag);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

const CITEKEY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'how',
  'para', 'como', 'sobre', 'uma', 'uns', 'umas', 'das', 'dos', 'com', 'por'
]);

export function generateCiteKey(authors: string[], year: number, title: string): string {
  const firstAuthor = authors[0]?.trim() ?? 'anon';
  const lastName = firstAuthor.includes(',')
    ? (firstAuthor.split(',')[0] ?? 'anon')
    : (firstAuthor.split(/\s+/).at(-1) ?? 'anon');

  const cleanAuthor = lastName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'anon';

  const words = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g) ?? [];

  const meaningful = words.find((w) => !CITEKEY_STOP_WORDS.has(w)) ?? words[0] ?? 'obra';
  return `${cleanAuthor}${year}${meaningful}`;
}

export function disambiguateCiteKey(baseKey: string, existingKeys: Iterable<string>): string {
  const taken = new Set(Array.from(existingKeys, (k) => k.toLowerCase()));
  if (!taken.has(baseKey.toLowerCase())) return baseKey;
  const suffixes = 'abcdefghijklmnopqrstuvwxyz';
  for (const ch of suffixes) {
    const candidate = `${baseKey}${ch}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${baseKey}_${Date.now().toString(36)}`;
}

export interface CreateReferenceInput {
  title: string;
  authors: string[];
  year: number;
  type: ReferenceType;
  identifier?: string;
  pdfUrl?: string;
  venue?: string;
  abstract?: string;
  notes?: string;
  tags?: string[];
  citeKey?: string;
  readingStatus?: ReadingStatus;
  relevance?: 1 | 2 | 3 | 4 | 5;
}

export function createReference(input: CreateReferenceInput): Reference {
  const now = new Date().toISOString();
  const authors = input.authors.map((a) => a.trim()).filter(Boolean);
  const title = input.title.trim();
  return {
    id: createId('ref'),
    citeKey: input.citeKey?.trim() || generateCiteKey(authors, input.year, title),
    title,
    authors,
    year: input.year,
    type: input.type,
    identifier: input.identifier?.trim() || undefined,
    pdfUrl: input.pdfUrl?.trim() || undefined,
    venue: input.venue?.trim() || undefined,
    abstract: input.abstract?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    tags: normalizeTags(input.tags ?? []),
    readingStatus: input.readingStatus,
    relevance: input.relevance,
    createdAt: now,
    updatedAt: now
  };
}

export interface CreateNoteCardInput {
  referenceId: string;
  type: NoteCardType;
  content: string;
  sourceQuote?: string;
  observation?: string;
  location?: string;
  pdfPosition?: PdfHighlightPosition;
  concepts?: string[];
}

export function createNoteCard(input: CreateNoteCardInput): NoteCard {
  const now = new Date().toISOString();
  return {
    id: createId('card'),
    referenceId: input.referenceId,
    type: input.type,
    content: input.content.trim(),
    sourceQuote: input.sourceQuote?.trim() || undefined,
    observation: input.observation?.trim() || undefined,
    location: input.location?.trim() || undefined,
    pdfPosition: input.pdfPosition,
    concepts: normalizeTags(input.concepts ?? []),
    createdAt: now,
    updatedAt: now
  };
}

export type ProjectTemplateKind = 'imrad' | 'tcc' | 'revisao_sistematica' | 'projeto_pesquisa';

const TEMPLATE_SECTIONS: Record<ProjectTemplateKind, string[]> = {
  imrad: ['Introduction', 'Methodology', 'Results', 'Discussion', 'Conclusion'],
  tcc: ['Introduction', 'Literature Review', 'Methodology', 'Analysis & Results', 'Final Remarks'],
  revisao_sistematica: ['Research Question & Protocol', 'Search & Selection Strategy', 'Study Synthesis', 'Gaps & Future Agenda'],
  projeto_pesquisa: ['Topic & Problem', 'Objectives', 'Rationale', 'Theoretical Framework', 'Methodology', 'Timeline']
};

export function createProjectFromTemplate(
  title: string,
  template: ProjectTemplateKind,
  description?: string
): ResearchProject {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: createId('proj'),
    title: title.trim() || 'New Research Project',
    description: description?.trim() || undefined,
    references: [],
    noteCards: [],
    noteRelations: [],
    sections: TEMPLATE_SECTIONS[template].map((secTitle, idx) => createSection(secTitle, idx)),
    updatedAt: now
  };
}

export function createSection(title: string, order: number, content = ''): Section {
  return {
    id: createId('sec'),
    title: title.trim(),
    order,
    content,
    links: [],
    revisions: [],
    updatedAt: new Date().toISOString()
  };
}

export function extractPageNumber(location?: string): number | null {
  if (!location) return null;
  const pageMatch = location.match(/\b(?:p\.?|p[áa]g\.?|page)\s*(\d+)/i) ?? location.match(/\b(\d+)\b/);
  if (!pageMatch?.[1]) return null;
  const num = Number.parseInt(pageMatch[1], 10);
  return Number.isInteger(num) && num > 0 ? num : null;
}
