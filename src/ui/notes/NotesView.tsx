import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, FileUp, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { suggestRelatedNoteCards } from '../../domain/assistant/coherenceChecker';
import {
  extractPageNumber,
  type CreateNoteCardInput,
  type NoteCard,
  type NoteCardType,
  type Reference,
  type Section
} from '../../domain/entities/types';
import type { ObsidianImportResult, ObsidianMarkdownFile } from '../../domain/import/obsidianImporter';
import { formatInlineCitation } from '../../domain/search/search';
import { hasBlockingErrors, validateNoteCard } from '../../domain/validators/validators';
import { ObsidianImportModal } from './ObsidianImportModal';

interface NotesViewProps {
  references: Reference[];
  noteCards: NoteCard[];
  sections: Section[];
  initialRefFilter?: string;
  onAddNoteCard: (input: CreateNoteCardInput) => Promise<unknown>;
  onUpdateNoteCard: (
    noteCardId: string,
    patch: {
      referenceId?: string;
      type?: NoteCardType;
      content?: string;
      observation?: string;
      location?: string;
      concepts?: string[];
    }
  ) => Promise<void>;
  onRemoveNoteCard: (id: string) => Promise<void>;
  onImportObsidian: (files: ObsidianMarkdownFile[]) => Promise<ObsidianImportResult>;
  onOpenPdfPage?: (refId: string, page: number) => void;
  onOpenSectionInEditor?: (sectionId: string) => void;
}

const CARD_TYPE_LABELS: Record<NoteCardType, string> = {
  citacao_direta: 'Direct Quote',
  parafrase: 'Paraphrase',
  nota_analitica: 'Analytical Note',
  metodologia: 'Methodology',
  resultado_empirico: 'Empirical Finding',
  contra_argumento: 'Counter-Argument'
};

export function NotesView({
  references,
  noteCards,
  sections,
  initialRefFilter = '',
  onAddNoteCard,
  onUpdateNoteCard,
  onRemoveNoteCard,
  onImportObsidian,
  onOpenPdfPage,
  onOpenSectionInEditor
}: NotesViewProps) {
  const [refFilter, setRefFilter] = useState(initialRefFilter);
  const [typeFilter, setTypeFilter] = useState<NoteCardType | 'all'>('all');
  const [usageFilter, setUsageFilter] = useState<'all' | 'uncited' | 'cited'>('all');

  useEffect(() => {
    setRefFilter(initialRefFilter);
  }, [initialRefFilter]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [showObsidianModal, setShowObsidianModal] = useState(false);

  const [selectedCard, setSelectedCard] = useState<NoteCard | null>(null);

  useEffect(() => {
    if (!selectedCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCard(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCard]);
  const [editingCard, setEditingCard] = useState(false);
  const [editType, setEditType] = useState<NoteCardType>('citacao_direta');
  const [editRefId, setEditRefId] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editConceptsRaw, setEditConceptsRaw] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editObservation, setEditObservation] = useState('');

  const [paraphraseSource, setParaphraseSource] = useState<NoteCard | null>(null);
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'matrix'>('cards');
  const [matrixCopied, setMatrixCopied] = useState(false);

  const [referenceId, setReferenceId] = useState(references[0]?.id ?? '');
  const [type, setType] = useState<NoteCardType>('citacao_direta');
  const [content, setContent] = useState('');
  const [observation, setObservation] = useState('');
  const [showObservation, setShowObservation] = useState(false);
  const [location, setLocation] = useState('');
  const [conceptsRaw, setConceptsRaw] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const refById = useMemo(() => new Map(references.map((r) => [r.id, r])), [references]);

  const sectionsByCardId = useMemo(() => {
    const map = new Map<string, Array<{ id: string; title: string }>>();
    for (const sec of sections) {
      for (const link of sec.links) {
        if (!link.noteCardId) continue;
        const arr = map.get(link.noteCardId) ?? [];
        if (!arr.some((s) => s.id === sec.id)) arr.push({ id: sec.id, title: sec.title });
        map.set(link.noteCardId, arr);
      }
    }
    for (const card of noteCards) {
      if ((map.get(card.id)?.length ?? 0) > 0) continue;
      const ref = refById.get(card.referenceId);
      if (!ref) continue;
      const expectedInline = card.location ? `@${ref.citeKey}, ${card.location}` : `@${ref.citeKey}`;
      for (const sec of sections) {
        if (sec.content.includes(expectedInline)) {
          const arr = map.get(card.id) ?? [];
          if (!arr.some((s) => s.id === sec.id)) arr.push({ id: sec.id, title: sec.title });
          map.set(card.id, arr);
        }
      }
    }
    return map;
  }, [sections, noteCards, refById]);

  const relatedCards = useMemo(
    () => (selectedCard ? suggestRelatedNoteCards(selectedCard, noteCards, 3) : []),
    [selectedCard, noteCards]
  );

  const liveIssues = useMemo(
    () => validateNoteCard({ referenceId, type, content, location }),
    [referenceId, type, content, location]
  );

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return noteCards.filter((card) => {
      if (refFilter && card.referenceId !== refFilter) return false;
      if (typeFilter !== 'all' && card.type !== typeFilter) return false;
      if (usageFilter !== 'all') {
        const isCited = (sectionsByCardId.get(card.id)?.length ?? 0) > 0;
        if (usageFilter === 'uncited' && isCited) return false;
        if (usageFilter === 'cited' && !isCited) return false;
      }
      if (q) {
        const ref = refById.get(card.referenceId);
        const hay =
          `${card.content} ${card.concepts.join(' ')} ${card.location ?? ''} ${ref?.title ?? ''} ${ref?.citeKey ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [noteCards, refFilter, typeFilter, usageFilter, search, refById, sectionsByCardId]);

  function startParaphraseFrom(card: NoteCard) {
    setSelectedCard(null);
    setParaphraseSource(card);
    setReferenceId(card.referenceId);
    setType('parafrase');
    setLocation(card.location ?? '');
    setConceptsRaw(card.concepts.join(', '));
    setContent('');
    setObservation('');
    setShowObservation(false);
    setFormError(null);
    setShowForm(true);
  }

  function openCardModal(card: NoteCard, startInEditMode = false) {
    setSelectedCard(card);
    setEditingCard(startInEditMode);
    setEditType(card.type);
    setEditRefId(card.referenceId);
    setEditLocation(card.location ?? '');
    setEditConceptsRaw(card.concepts.join(', '));
    setEditContent(card.content);
    setEditObservation(card.observation ?? '');
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!selectedCard || !editContent.trim()) return;
    await onUpdateNoteCard(selectedCard.id, {
      referenceId: editRefId,
      type: editType,
      location: editLocation,
      concepts: editConceptsRaw.split(',').map((c) => c.trim()).filter(Boolean),
      content: editContent,
      observation: editObservation.trim() || undefined
    });
    setEditingCard(false);
    setSelectedCard(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const targetRefId = referenceId;
    const issues = validateNoteCard({ referenceId: targetRefId, type, content, location });
    if (hasBlockingErrors(issues)) {
      setFormError(
        issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join(' ')
      );
      return;
    }

    await onAddNoteCard({
      referenceId: targetRefId,
      type,
      content,
      sourceQuote: paraphraseSource
        ? (paraphraseSource.sourceQuote ?? paraphraseSource.content)
        : undefined,
      observation,
      location,
      concepts: conceptsRaw.split(',').map((c) => c.trim()).filter(Boolean)
    });

    setContent('');
    setObservation('');
    setShowObservation(false);
    setLocation('');
    setConceptsRaw('');
    setParaphraseSource(null);
    setFormError(null);
    setShowForm(false);
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Atomic Notes</h2>
          <span className="topbar-meta">
            {filteredCards.length} of {noteCards.length} notes
          </span>
        </div>
        <div className="row">
          <button
            className={`btn ${viewMode === 'matrix' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode((m) => (m === 'cards' ? 'matrix' : 'cards'))}
          >
            {viewMode === 'matrix' ? 'Card View' : 'Synthesis Matrix'}
          </button>
          <button className="btn" onClick={() => setShowObsidianModal(true)}>
            <FileUp size={15} />
            Import Markdown
          </button>
          <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
            <Plus size={15} />
            {showForm ? 'Close' : 'New Note'}
          </button>
        </div>
      </div>

      {showForm && (
        <form className="card stack" onSubmit={handleSubmit}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 14 }}>New Atomic Note (one idea per card)</strong>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setShowForm(false);
                setParaphraseSource(null);
              }}
            >
              <X size={14} />
            </button>
          </div>

          {paraphraseSource && (
            <div className="card" style={{ background: 'var(--bg-page)', padding: 10 }}>
              <span className="topbar-meta">Source quote to paraphrase:</span>
              <p style={{ margin: '4px 0 0', fontStyle: 'italic', fontSize: 13 }}>
                &ldquo;{paraphraseSource.content}&rdquo;
              </p>
            </div>
          )}

          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="grid-2">
            <div className="field">
              <label>Reference (optional)</label>
              <select
                className="select"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
              >
                <option value="">Standalone note (no reference)</option>
                {references.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.citeKey} — {r.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Note Type</label>
              <select
                className="select"
                value={type}
                onChange={(e) => setType(e.target.value as NoteCardType)}
              >
                {Object.entries(CARD_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Page / Location</label>
              <input
                className="input"
                placeholder="e.g., p. 42 or ch. 2, p. 15"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Concepts / Tags (comma-separated)</label>
              <input
                className="input"
                placeholder="open innovation, methodology"
                value={conceptsRaw}
                onChange={(e) => setConceptsRaw(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setShowObservation((prev) => !prev)}
            >
              {showObservation ? 'Hide observation' : '+ Add observation'}
            </button>
            {showObservation && (
              <div className="field" style={{ marginTop: 6 }}>
                <label>Observation (how to use this note in the paper)</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={observation}
                  onChange={(e) => setObservation(e.target.value)}
                  placeholder="e.g., Contrast this finding with Vaswani et al. (2017) in Discussion..."
                />
              </div>
            )}
          </div>

          {liveIssues
            .filter((i) => i.severity === 'warning')
            .map((w, idx) => (
              <div key={idx} className="alert alert-warning">
                {w.message}
              </div>
            ))}

          <div className="field">
            <label>Content *</label>
            <textarea
              className="textarea"
              placeholder="Write a single atomic idea, quote, or synthesis..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              Save Note
            </button>
          </div>
        </form>
      )}

      <div className="row">
        <input
          className="input"
          style={{ flex: '1 1 240px' }}
          placeholder="Filter notes by text, concept, or source..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="select"
          style={{ width: 210 }}
          value={refFilter}
          onChange={(e) => setRefFilter(e.target.value)}
        >
          <option value="">All references</option>
          {references.map((r) => (
            <option key={r.id} value={r.id}>
              @{r.citeKey} ({r.year})
            </option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 175 }}
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as NoteCardType | 'all')}
        >
          <option value="all">All types</option>
          {Object.entries(CARD_TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 155 }}
          value={usageFilter}
          onChange={(e) => setUsageFilter(e.target.value as 'all' | 'uncited' | 'cited')}
          title="Filter by citation usage in manuscript"
        >
          <option value="all">All usage</option>
          <option value="uncited">Uncited only</option>
          <option value="cited">Cited in paper</option>
        </select>
      </div>

      {viewMode === 'matrix' ? (
        <div className="card stack" style={{ overflowX: 'auto' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <strong style={{ fontSize: 14 }}>Literature Synthesis Matrix</strong>
              <div className="topbar-meta">
                Cross-reference of sources, note types, concepts, and observations
              </div>
            </div>
            <button
              className="btn btn-sm"
              disabled={filteredCards.length === 0}
              onClick={async () => {
                if (filteredCards.length === 0) return;
                const escCell = (val: string) =>
                  val.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim();
                const header = '| Reference | Type | Concepts | Content | Observation |';
                const sep = '| --- | --- | --- | --- | --- |';
                const rows = filteredCards.map((c) => {
                  const r = refById.get(c.referenceId);
                  const refLabel = r ? `@${r.citeKey}` : 'Standalone';
                  const concepts = escCell(c.concepts.join(', ') || '—');
                  const contentCell = escCell(c.content);
                  const obs = escCell(c.observation ?? '—');
                  return `| ${escCell(refLabel)} | ${CARD_TYPE_LABELS[c.type]} | ${concepts} | ${contentCell} | ${obs} |`;
                });
                const md = [header, sep, ...rows].join('\n');
                if (navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(md);
                  setMatrixCopied(true);
                  setTimeout(() => setMatrixCopied(false), 1800);
                }
              }}
            >
              {matrixCopied ? 'Copied Markdown!' : 'Copy Markdown Table'}
            </button>
          </div>
          {filteredCards.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                <th style={{ padding: '8px 10px' }}>Reference</th>
                <th style={{ padding: '8px 10px' }}>Type</th>
                <th style={{ padding: '8px 10px' }}>Concepts</th>
                <th style={{ padding: '8px 10px' }}>Note</th>
              </tr>
            </thead>
            <tbody>
              {filteredCards.map((card) => {
                const ref = refById.get(card.referenceId);
                return (
                  <tr
                    key={card.id}
                    style={{ borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                    onClick={() => openCardModal(card, false)}
                  >
                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }} className="mono">
                      {ref ? `@${ref.citeKey}` : 'Standalone'}
                    </td>
                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                      <span className="badge">{CARD_TYPE_LABELS[card.type]}</span>
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      {card.concepts.length > 0 ? card.concepts.map((c) => `#${c}`).join(' ') : '—'}
                    </td>
                    <td style={{ padding: '8px 10px' }}>
                      <div>
                        {card.content.length > 140
                          ? `${card.content.slice(0, 140)}…`
                          : card.content}
                      </div>
                      {card.observation && (
                        <div className="topbar-meta" style={{ marginTop: 3 }}>
                          <strong>Obs:</strong> {card.observation}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          )}
        </div>
      ) : (
        <div className="grid-2">
        {filteredCards.map((card) => {
          const ref = refById.get(card.referenceId);
          const usedIn = sectionsByCardId.get(card.id) ?? [];
          const marker = ref ? formatInlineCitation(ref, card.location) : '';
          return (
            <div
              key={card.id}
              className="obsidian-list-card clickable-card stack"
              style={{ gap: 8 }}
              onClick={() => openCardModal(card, false)}
            >
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 6 }}>
                  <span
                    className={`badge ${
                      card.type === 'citacao_direta'
                        ? 'badge-accent'
                        : card.type === 'parafrase'
                          ? 'badge-success'
                          : ''
                    }`}
                  >
                    {CARD_TYPE_LABELS[card.type]}
                  </span>
                  {card.location && <span className="badge mono">{card.location}</span>}
                  {usedIn.length > 0 && usedIn[0] && (
                    <button
                      type="button"
                      className="badge badge-success"
                      style={{ cursor: 'pointer', border: 'none' }}
                      title={`Open "${usedIn[0].title}" in Editor`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSectionInEditor?.(usedIn[0]!.id);
                      }}
                    >
                      Cited in {usedIn[0].title}
                      {usedIn.length > 1 ? ` (+${usedIn.length - 1})` : ''}
                    </button>
                  )}
                </div>

                {marker && (
                  <button
                    className="btn btn-sm btn-ghost"
                    title={`Copy ${marker}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigator.clipboard?.writeText(marker);
                      setCopiedCardId(card.id);
                      setTimeout(() => setCopiedCardId(null), 1500);
                    }}
                  >
                    <Copy size={13} />
                    {copiedCardId === card.id ? 'Copied' : 'Cite'}
                  </button>
                )}
              </div>

              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{card.content}</p>
              {card.observation && (
                <div
                  className="topbar-meta"
                  style={{
                    padding: '6px 10px',
                    borderLeft: '2px solid var(--accent)',
                    background: 'var(--bg-subtle)',
                    borderRadius: '0 var(--radius-sm) var(--radius-sm) 0'
                  }}
                >
                  <strong>Obs:</strong> {card.observation}
                </div>
              )}

              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="topbar-meta mono">
                  {ref ? `@${ref.citeKey}` : 'Standalone Note'}
                </span>
                {card.concepts.length > 0 && (
                  <div className="row" style={{ gap: 5 }}>
                    {card.concepts.slice(0, 3).map((c) => (
                      <span key={c} className="badge">
                        #{c}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        </div>
      )}

      {filteredCards.length === 0 && (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
          No notes found. Create a new note, highlight a PDF, or import Markdown files.
        </div>
      )}

      {showObsidianModal && (
        <ObsidianImportModal
          references={references}
          onClose={() => setShowObsidianModal(false)}
          onImport={onImportObsidian}
        />
      )}

      {selectedCard && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedCard(null)}
        >
          <div className="modal-panel stack" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-accent">{CARD_TYPE_LABELS[selectedCard.type]}</span>
                {selectedCard.location && <span className="badge mono">{selectedCard.location}</span>}
              </div>
              <button
                className="btn btn-sm btn-ghost"
                aria-label="Close note details"
                onClick={() => setSelectedCard(null)}
              >
                <X size={15} />
              </button>
            </div>

            {editingCard ? (
              <form className="stack" onSubmit={handleSaveEdit}>
                <div className="grid-2">
                  <div className="field">
                    <label>Reference</label>
                    <select
                      className="select"
                      value={editRefId}
                      onChange={(e) => setEditRefId(e.target.value)}
                    >
                      <option value="">Standalone note (no reference)</option>
                      {references.map((r) => (
                        <option key={r.id} value={r.id}>
                          @{r.citeKey} — {r.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Type</label>
                    <select
                      className="select"
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as NoteCardType)}
                    >
                      {Object.entries(CARD_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Page / Location</label>
                    <input
                      className="input"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Concepts / Tags (comma-separated)</label>
                    <input
                      className="input"
                      value={editConceptsRaw}
                      onChange={(e) => setEditConceptsRaw(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Content</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 140 }}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Observation (optional)</label>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={editObservation}
                    onChange={(e) => setEditObservation(e.target.value)}
                    placeholder="How to use this note in the paper..."
                  />
                </div>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => openCardModal(selectedCard, false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.7 }}>
                  {selectedCard.content}
                </p>
                <div className="topbar-meta">
                  Source:{' '}
                  {refById.get(selectedCard.referenceId) ? (
                    <>
                      <strong>@{refById.get(selectedCard.referenceId)!.citeKey}</strong> —{' '}
                      {refById.get(selectedCard.referenceId)!.title}
                    </>
                  ) : (
                    <span>Standalone Note (no reference linked)</span>
                  )}
                </div>

                {selectedCard.concepts.length > 0 && (
                  <div className="row" style={{ gap: 6 }}>
                    {selectedCard.concepts.map((c) => (
                      <span key={c} className="badge">
                        #{c}
                      </span>
                    ))}
                  </div>
                )}

                {relatedCards.length > 0 && (
                  <div
                    className="stack"
                    style={{ gap: 6, paddingTop: 10, borderTop: '1px solid var(--border)' }}
                  >
                    <strong style={{ fontSize: 13 }}>Related Notes</strong>
                    {relatedCards.map((rel) => (
                      <button
                        type="button"
                        key={rel.card.id}
                        className="card"
                        style={{
                          padding: 8,
                          background: 'var(--bg-page)',
                          fontSize: 12.5,
                          textAlign: 'left',
                          cursor: 'pointer'
                        }}
                        onClick={() => openCardModal(rel.card, false)}
                      >
                        <div>
                          {rel.card.content.length > 115
                            ? `${rel.card.content.slice(0, 115).replace(/[.,;:!?\s]+$/, '')}…`
                            : rel.card.content}
                        </div>
                        {rel.sharedConcepts.length > 0 && (
                          <span className="topbar-meta">
                            Shared: {rel.sharedConcepts.map((c) => `#${c}`).join(' ')}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                <div
                  className="row"
                  style={{
                    justifyContent: 'space-between',
                    paddingTop: 10,
                    borderTop: '1px solid var(--border)'
                  }}
                >
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      const id = selectedCard.id;
                      setSelectedCard(null);
                      await onRemoveNoteCard(id);
                    }}
                  >
                    <Trash2 size={13} />
                    Delete
                  </button>

                  <div className="row">
                    {onOpenPdfPage && selectedCard.referenceId && (() => {
                      const pg = extractPageNumber(selectedCard.location);
                      if (!pg) return null;
                      return (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            const refId = selectedCard.referenceId;
                            setSelectedCard(null);
                            onOpenPdfPage(refId, pg);
                          }}
                        >
                          Open PDF (p. {pg})
                        </button>
                      );
                    })()}
                    {selectedCard.type === 'citacao_direta' && (
                      <button
                        className="btn btn-sm"
                        onClick={() => startParaphraseFrom(selectedCard)}
                      >
                        <RefreshCw size={13} />
                        Paraphrase
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => setEditingCard(true)}
                    >
                      <Pencil size={13} />
                      Edit Note
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
