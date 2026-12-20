import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpenCheck,
  Download,
  ExternalLink,
  FileUp,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { desktopAwareFetch, downloadOpenAccessPdf, openExternalUrl } from '../../data/adapters/desktopBridge';
import { savePdfForReference } from '../../data/adapters/pdfStorage';
import {
  READING_STATUS_LABELS,
  generateCiteKey,
  type CreateReferenceInput,
  type NoteCard,
  type ReadingStatus,
  type Reference,
  type ReferenceType,
  type Section
} from '../../domain/entities/types';
import { fetchReferenceByDoi } from '../../domain/import/doiLookup';
import { extractReferenceFromPdfBuffer } from '../../domain/import/pdfReferenceImport';
import {
  searchOpenDatabase,
  type OpenDatabaseSource
} from '../../domain/import/openDatabases';
import { parseRisReferences } from '../../domain/import/risImporter';
import { filterReferences } from '../../domain/search/search';
import { findDuplicateReference } from '../../domain/validators/duplicates';
import { hasBlockingErrors, validateReference } from '../../domain/validators/validators';

interface LibraryViewProps {
  projectId?: string;
  references: Reference[];
  noteCards?: NoteCard[];
  sections?: Section[];
  noteCountByRef: Map<string, number>;
  storedPdfRefIds: Set<string>;
  onAddReference: (input: CreateReferenceInput) => Promise<void>;
  onUpdateReference?: (id: string, patch: Partial<CreateReferenceInput>) => Promise<void>;
  onMergeDuplicates?: (keepId: string, dropId: string) => Promise<void>;
  onRestoreReferenceSnapshot?: (ref: Reference, cards: NoteCard[]) => Promise<void>;
  onAddExistingReference: (ref: Reference) => Promise<Reference | undefined | void>;
  onAddExistingReferencesBatch?: (refs: Reference[]) => Promise<void>;
  onImportBibTeX: (
    rawBib: string
  ) => Promise<{ addedCount: number; skippedDuplicates: string[]; warnings: string[] }>;
  onRemoveReference: (id: string) => Promise<void>;
  onOpenNotesForRef: (refId: string) => void;
  onOpenReaderForRef: (refId: string) => void;
  onOpenSectionInEditor?: (sectionId: string) => void;
  onPdfAttached: (refId: string) => void;
}

const TYPE_LABELS: Record<ReferenceType, string> = {
  artigo: 'Article',
  livro: 'Book',
  capitulo: 'Chapter',
  tese_dissertacao: 'Thesis',
  documento_site: 'Document / Web'
};

function loadScreeningMap(projectId?: string): Record<string, 'to_screen' | 'included' | 'excluded'> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const scopedKey = projectId ? `trama:screening:v1:${projectId}` : 'trama:screening:v1';
    const raw = window.localStorage.getItem(scopedKey) ?? window.localStorage.getItem('trama:screening:v1');
    return raw ? (JSON.parse(raw) as Record<string, 'to_screen' | 'included' | 'excluded'>) : {};
  } catch {
    return {};
  }
}

export function LibraryView({
  projectId,
  references,
  noteCards = [],
  sections = [],
  noteCountByRef,
  storedPdfRefIds,
  onAddReference,
  onUpdateReference,
  onMergeDuplicates,
  onRestoreReferenceSnapshot,
  onAddExistingReference,
  onAddExistingReferencesBatch,
  onImportBibTeX,
  onRemoveReference,
  onOpenNotesForRef,
  onOpenReaderForRef,
  onOpenSectionInEditor,
  onPdfAttached
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<ReferenceType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [screeningFilter, setScreeningFilter] = useState<'all' | 'to_screen' | 'included' | 'excluded'>('all');
  const [hoveredScreeningRefId, setHoveredScreeningRefId] = useState<string | null>(null);
  const [screeningMap, setScreeningMap] = useState<Record<string, 'to_screen' | 'included' | 'excluded'>>(() =>
    loadScreeningMap(projectId)
  );
  const [tagFilter, setTagFilter] = useState('');
  const [recentlyDeleted, setRecentlyDeleted] = useState<{
    ref: Reference;
    cards: NoteCard[];
  } | null>(null);

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'discover' | 'new'>('none');
  const [discoverTab, setDiscoverTab] = useState<'open' | 'bib'>('open');
  const [selectedRef, setSelectedRef] = useState<Reference | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [pdfDownloadNotice, setPdfDownloadNotice] = useState<string | null>(null);

  const [lookupSource, setLookupSource] = useState<'doi' | OpenDatabaseSource>('openalex');
  const [lookupInput, setLookupInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<Reference[]>([]);

  const [bibText, setBibText] = useState('');
  const [bibSummary, setBibSummary] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [authorsRaw, setAuthorsRaw] = useState('');
  const [yearRaw, setYearRaw] = useState(String(new Date().getFullYear()));
  const [type, setType] = useState<ReferenceType>('artigo');
  const [identifier, setIdentifier] = useState('');
  const [venue, setVenue] = useState('');
  const [abstract, setAbstract] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [editingRef, setEditingRef] = useState(false);
  const [editRefTitle, setEditRefTitle] = useState('');
  const [editRefAuthors, setEditRefAuthors] = useState('');
  const [editRefYear, setEditRefYear] = useState('');
  const [editRefType, setEditRefType] = useState<ReferenceType>('artigo');
  const [editRefVenue, setEditRefVenue] = useState('');
  const [editRefIdentifier, setEditRefIdentifier] = useState('');
  const [editRefTags, setEditRefTags] = useState('');
  const [editRefAbstract, setEditRefAbstract] = useState('');
  const [editRefStatus, setEditRefStatus] = useState<ReadingStatus>('to_read');
  const [editRefRelevance, setEditRefRelevance] = useState<number>(0);

  useEffect(() => {
    setScreeningMap(loadScreeningMap(projectId));
    setRecentlyDeleted(null);
    setSelectedRef(null);
  }, [projectId]);

  useEffect(() => {
    if (!selectedRef) {
      setEditingRef(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedRef(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedRef]);

  function startEditSelectedRef(ref: Reference) {
    setEditRefTitle(ref.title);
    setEditRefAuthors(ref.authors.join('; '));
    setEditRefYear(String(ref.year));
    setEditRefType(ref.type);
    setEditRefVenue(ref.venue ?? '');
    setEditRefIdentifier(ref.identifier ?? '');
    setEditRefTags(ref.tags.join(', '));
    setEditRefAbstract(ref.abstract ?? '');
    setEditRefStatus(ref.readingStatus ?? 'to_read');
    setEditRefRelevance(ref.relevance ?? 0);
    setEditingRef(true);
  }

  async function handleSaveEditRef(e: FormEvent) {
    e.preventDefault();
    if (!selectedRef || !onUpdateReference) return;
    const parsedYear = Number.parseInt(editRefYear, 10);
    const authors = editRefAuthors
      .split(';')
      .map((a) => a.trim())
      .filter(Boolean);
    const tags = editRefTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    await onUpdateReference(selectedRef.id, {
      title: editRefTitle.trim() || selectedRef.title,
      authors: authors.length > 0 ? authors : selectedRef.authors,
      year: Number.isInteger(parsedYear) ? parsedYear : selectedRef.year,
      type: editRefType,
      venue: editRefVenue,
      identifier: editRefIdentifier,
      tags,
      abstract: editRefAbstract,
      readingStatus: editRefStatus,
      relevance:
        editRefRelevance >= 1 && editRefRelevance <= 5
          ? (editRefRelevance as 1 | 2 | 3 | 4 | 5)
          : undefined
    });
    setEditingRef(false);
    setSelectedRef(null);
  }

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const ref of references) {
      for (const tag of ref.tags) set.add(tag);
    }
    return Array.from(set).sort();
  }, [references]);

  const citedSectionsByRefId = useMemo(() => {
    const map = new Map<string, Array<{ id: string; title: string }>>();
    for (const ref of references) {
      const secList: Array<{ id: string; title: string }> = [];
      for (const sec of sections) {
        const linked = sec.links.some((l) => l.referenceId === ref.id);
        const inline = sec.content.includes(`@${ref.citeKey}`);
        if (linked || inline) {
          secList.push({ id: sec.id, title: sec.title });
        }
      }
      if (secList.length > 0) {
        map.set(ref.id, secList);
      }
    }
    return map;
  }, [references, sections]);

  const filtered = useMemo(() => {
    const base = filterReferences(references, {
      query,
      type: typeFilter,
      tag: tagFilter || undefined
    });
    const withStatus =
      statusFilter === 'all'
        ? base
        : base.filter((r) => (r.readingStatus ?? 'to_read') === statusFilter);
    if (screeningFilter === 'all') return withStatus;
    return withStatus.filter((r) => {
      const autoIncluded = (citedSectionsByRefId.get(r.id)?.length ?? 0) > 0;
      const effective = screeningMap[r.id] ?? (autoIncluded ? 'included' : 'to_screen');
      return effective === screeningFilter;
    });
  }, [references, query, typeFilter, tagFilter, statusFilter, screeningFilter, screeningMap, citedSectionsByRefId]);

  const duplicatePair = useMemo(() => {
    for (let i = 1; i < references.length; i++) {
      const candidate = references[i]!;
      const match = findDuplicateReference(candidate, references.slice(0, i));
      if (match) {
        return { keep: match.existing, drop: candidate, reason: match.reason };
      }
    }
    return null;
  }, [references]);

  const liveDuplicate = useMemo(() => {
    const year = Number.parseInt(yearRaw, 10);
    if (!title.trim() || !Number.isInteger(year)) return null;
    const authors = authorsRaw
      .split(';')
      .map((a) => a.trim())
      .filter(Boolean);
    return findDuplicateReference(
      {
        title,
        year,
        identifier: identifier || undefined,
        citeKey: generateCiteKey(authors, year, title)
      },
      references
    );
  }, [title, yearRaw, identifier, authorsRaw, references]);

  async function handleLookup() {
    if (!lookupInput.trim()) return;
    setLookupBusy(true);
    setLookupError(null);
    setLookupStatus(null);
    setSearchResults([]);
    try {
      if (lookupSource === 'doi') {
        const ref = await fetchReferenceByDoi(lookupInput, desktopAwareFetch);
        const dup = findDuplicateReference(ref, references);
        if (dup) {
          setLookupError(`Already in library as @${dup.existing.citeKey}.`);
          return;
        }
        const saved = (await onAddExistingReference(ref)) ?? ref;
        setLookupStatus(`Imported @${saved.citeKey} — ${saved.title}`);
        setLookupInput('');
      } else {
        const results = await searchOpenDatabase(lookupSource, lookupInput, desktopAwareFetch);
        if (results.length === 0) {
          setLookupError(
            lookupSource === 'isbn'
              ? 'No book found for this ISBN on OpenLibrary.'
              : 'No results found for this query.'
          );
        } else {
          setSearchResults(results);
        }
      }
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : typeof err === 'string' && err ? err : 'Search failed.'
      );
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleBibFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBibText(await file.text());
  }

  async function handleBibImport() {
    if (!bibText.trim()) return;
    if (/^\s*TY\s{1,2}-/m.test(bibText)) {
      const risRefs = parseRisReferences(bibText);
      const toAdd: Reference[] = [];
      let skipped = 0;
      for (const ref of risRefs) {
        if (findDuplicateReference(ref, [...references, ...toAdd])) {
          skipped += 1;
        } else {
          toAdd.push(ref);
        }
      }
      if (toAdd.length > 0) {
        if (onAddExistingReferencesBatch) {
          await onAddExistingReferencesBatch(toAdd);
        } else {
          for (const ref of toAdd) {
            await onAddExistingReference(ref);
          }
        }
      }
      setBibSummary(
        `Imported ${toAdd.length} RIS reference(s)${skipped > 0 ? ` (${skipped} duplicate(s) skipped)` : ''}.`
      );
      if (toAdd.length > 0) setBibText('');
      return;
    }
    const res = await onImportBibTeX(bibText);
    const dupMsg =
      res.skippedDuplicates.length > 0
        ? ` (${res.skippedDuplicates.length} duplicate(s) skipped)`
        : '';
    setBibSummary(`Imported ${res.addedCount} reference(s)${dupMsg}.`);
    if (res.addedCount > 0) setBibText('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const authors = authorsRaw
      .split(';')
      .map((a) => a.trim())
      .filter(Boolean);
    const year = Number.parseInt(yearRaw, 10);

    const issues = validateReference({ title, authors, year, type });
    if (hasBlockingErrors(issues)) {
      setFormError(issues.map((i) => i.message).join(' '));
      return;
    }

    await onAddReference({
      title,
      authors,
      year,
      type,
      identifier,
      venue,
      abstract,
      tags: tagsRaw.split(',').map((t) => t.trim()).filter(Boolean)
    });

    setTitle('');
    setAuthorsRaw('');
    setIdentifier('');
    setVenue('');
    setAbstract('');
    setTagsRaw('');
    setFormError(null);
    setActiveDrawer('none');
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Library</h2>
          <span className="topbar-meta">
            {filtered.length} of {references.length} references
          </span>
        </div>
        <div className="row">
          <label
            className="btn"
            style={{ cursor: 'pointer' }}
            title="Create a new reference directly from a local .pdf file"
          >
            <FileUp size={15} />
            Import PDF
            <input
              type="file"
              accept="application/pdf"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setLookupError(null);
                setLookupStatus('Reading PDF metadata...');
                try {
                  const buffer = await file.arrayBuffer();
                  const candidate = await extractReferenceFromPdfBuffer(
                    file.name,
                    buffer,
                    desktopAwareFetch
                  );
                  const dup = findDuplicateReference(candidate, references);
                  let targetRef = dup ? dup.existing : candidate;
                  if (!dup) {
                    targetRef = (await onAddExistingReference(candidate)) ?? candidate;
                  }
                  await savePdfForReference(
                    targetRef.id,
                    file.name,
                    buffer,
                    targetRef.citeKey
                  );
                  onPdfAttached(targetRef.id);
                  setLookupStatus(
                    dup
                      ? `Attached "${file.name}" to existing @${targetRef.citeKey}.`
                      : `Imported @${targetRef.citeKey} from "${file.name}" and attached PDF.`
                  );
                } catch (err) {
                  setLookupStatus(null);
                  setLookupError(
                    err instanceof Error ? err.message : 'Failed to import PDF reference.'
                  );
                }
              }}
            />
          </label>
          <button
            className="btn btn-primary"
            onClick={() => setActiveDrawer((d) => (d === 'new' ? 'none' : 'new'))}
          >
            <Plus size={15} />
            {activeDrawer === 'new' ? 'Close' : 'New Reference'}
          </button>
        </div>
      </div>

      {activeDrawer !== 'discover' && lookupStatus && (
        <div className="alert alert-warning">{lookupStatus}</div>
      )}
      {activeDrawer !== 'discover' && lookupError && (
        <div className="alert alert-error">{lookupError}</div>
      )}

      {activeDrawer === 'discover' && (
        <div className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 6 }}>
              <button
                className={`btn btn-sm ${discoverTab === 'open' ? 'btn-primary' : ''}`}
                onClick={() => setDiscoverTab('open')}
              >
                Open Databases
              </button>
              <button
                className={`btn btn-sm ${discoverTab === 'bib' ? 'btn-primary' : ''}`}
                onClick={() => setDiscoverTab('bib')}
              >
                BibTeX (.bib)
              </button>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setActiveDrawer('none')}>
              <X size={14} />
            </button>
          </div>

          {discoverTab === 'open' ? (
            <>
              <div className="row">
                <select
                  className="select"
                  style={{ width: 195 }}
                  value={lookupSource}
                  onChange={(e) => {
                    setLookupSource(e.target.value as 'doi' | OpenDatabaseSource);
                    setSearchResults([]);
                    setLookupError(null);
                  }}
                >
                  <option value="openalex">OpenAlex (Title / Author)</option>
                  <option value="semanticscholar">Semantic Scholar (AI TL;DR + OA)</option>
                  <option value="arxiv">arXiv (Preprints)</option>
                  <option value="isbn">OpenLibrary (ISBN)</option>
                  <option value="doi">Crossref + Unpaywall (DOI)</option>
                </select>
                <input
                  className="input"
                  style={{ flex: '1 1 260px' }}
                  placeholder={
                    lookupSource === 'doi'
                      ? 'Paste DOI (e.g., 10.1590/...)'
                      : lookupSource === 'isbn'
                        ? 'Enter 10 or 13-digit ISBN'
                        : 'Search title, author, or topic...'
                  }
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLookup();
                  }}
                />
                <button className="btn btn-primary" disabled={lookupBusy} onClick={handleLookup}>
                  {lookupBusy ? 'Searching...' : 'Search'}
                </button>
              </div>
              {lookupStatus && <div className="alert alert-warning">{lookupStatus}</div>}
              {lookupError && <div className="alert alert-error">{lookupError}</div>}
              {searchResults.length > 0 && (
                <div className="stack" style={{ maxHeight: 220, overflowY: 'auto', gap: 6 }}>
                  {searchResults.map((cand) => {
                    const dup = findDuplicateReference(cand, references);
                    return (
                      <div
                        key={cand.id}
                        className="card row"
                        style={{
                          justifyContent: 'space-between',
                          padding: 10,
                          background: 'var(--bg-page)'
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div className="row" style={{ gap: 6 }}>
                            <strong style={{ fontSize: 13 }}>{cand.title}</strong>
                            {cand.pdfUrl && <span className="badge badge-accent">OA PDF</span>}
                          </div>
                          <div className="topbar-meta">
                            {cand.authors.join('; ')} ({cand.year})
                            {cand.venue ? ` • ${cand.venue}` : ''}
                          </div>
                          {cand.abstract && (
                            <div
                              className="muted"
                              style={{
                                fontSize: 11.5,
                                marginTop: 4,
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden'
                              }}
                            >
                              {cand.abstract}
                            </div>
                          )}
                        </div>
                        {dup ? (
                          <span className="badge">Saved (@{dup.existing.citeKey})</span>
                        ) : (
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={async () => {
                              const saved = (await onAddExistingReference(cand)) ?? cand;
                              setLookupStatus(`Added @${saved.citeKey}`);
                              setSearchResults((prev) => prev.filter((r) => r.id !== cand.id));
                            }}
                          >
                            + Add
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="stack">
              <input
                type="file"
                accept=".bib,text/plain"
                className="input"
                onChange={handleBibFileUpload}
              />
              <textarea
                className="textarea mono"
                placeholder="Or paste @article{...} / @book{...} entries here..."
                value={bibText}
                onChange={(e) => setBibText(e.target.value)}
              />
              {bibSummary && <div className="alert alert-warning">{bibSummary}</div>}
              <div>
                <button className="btn btn-primary" onClick={handleBibImport}>
                  Import BibTeX
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeDrawer === 'new' && (
        <form className="card stack" onSubmit={handleSubmit}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 14 }}>New Reference</strong>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setActiveDrawer('none')}
            >
              <X size={14} />
            </button>
          </div>
          {formError && <div className="alert alert-error">{formError}</div>}
          {liveDuplicate && (
            <div className="alert alert-warning">
              Possible duplicate of <strong>@{liveDuplicate.existing.citeKey}</strong> (
              {liveDuplicate.existing.title}).
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label>Title *</label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <label>Authors * (separated by ;)</label>
              <input
                className="input"
                placeholder="e.g., Ashish Vaswani; Noam Shazeer"
                value={authorsRaw}
                onChange={(e) => setAuthorsRaw(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Year *</label>
              <input
                className="input"
                type="number"
                value={yearRaw}
                onChange={(e) => setYearRaw(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Type</label>
              <select
                className="select"
                value={type}
                onChange={(e) => setType(e.target.value as ReferenceType)}
              >
                {Object.entries(TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>DOI / ISBN / URL</label>
              <input
                className="input"
                placeholder="10.37725/... or https://..."
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Journal / Publisher</label>
              <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label>Tags (comma-separated)</label>
            <input
              className="input"
              placeholder="open innovation, methodology"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Abstract</label>
            <textarea
              className="textarea"
              value={abstract}
              onChange={(e) => setAbstract(e.target.value)}
            />
          </div>

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              Save Reference
            </button>
          </div>
        </form>
      )}

      <div className="row">
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Filter by title, author, year, citeKey, or tag..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          className="select"
          style={{ width: 165 }}
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as ReferenceType | 'all')}
        >
          <option value="all">All types</option>
          {Object.entries(TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 145 }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ReadingStatus | 'all')}
        >
          <option value="all">All statuses</option>
          {Object.entries(READING_STATUS_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 145 }}
          value={screeningFilter}
          onChange={(e) =>
            setScreeningFilter(e.target.value as 'all' | 'to_screen' | 'included' | 'excluded')
          }
        >
          <option value="all">All screening</option>
          <option value="to_screen">To Screen</option>
          <option value="included">Included</option>
          <option value="excluded">Excluded</option>
        </select>
        <select
          className="select"
          style={{ width: 175 }}
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
        >
          <option value="">All tags</option>
          {allTags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </select>
      </div>

      {recentlyDeleted && onRestoreReferenceSnapshot && (
        <div
          className="alert alert-warning row"
          style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 10 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            Deleted <strong>@{recentlyDeleted.ref.citeKey}</strong> ({recentlyDeleted.cards.length}{' '}
            note(s)).
          </span>
          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <button
              className="btn btn-sm btn-primary"
              onClick={async () => {
                const snap = recentlyDeleted;
                setRecentlyDeleted(null);
                await onRestoreReferenceSnapshot(snap.ref, snap.cards);
              }}
            >
              Undo
            </button>
            <button
              className="btn btn-sm btn-ghost"
              aria-label="Dismiss undo"
              onClick={() => setRecentlyDeleted(null)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {duplicatePair && onMergeDuplicates && (
        <div
          className="alert alert-warning row"
          style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 10 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            Potential duplicate detected: <strong>@{duplicatePair.keep.citeKey}</strong> &amp;{' '}
            <strong>@{duplicatePair.drop.citeKey}</strong> ({duplicatePair.reason}).
          </span>
          <button
            className="btn btn-sm btn-primary"
            style={{ flexShrink: 0 }}
            onClick={() => onMergeDuplicates(duplicatePair.keep.id, duplicatePair.drop.id)}
          >
            Merge Duplicates
          </button>
        </div>
      )}

      {pdfDownloadNotice && (
        <div
          className="alert alert-warning row"
          style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 10 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>{pdfDownloadNotice}</span>
          <button
            className="btn btn-sm btn-ghost"
            style={{ flexShrink: 0 }}
            aria-label="Dismiss notice"
            onClick={() => setPdfDownloadNotice(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      <div className="stack" style={{ gap: 10 }}>
        {filtered.map((ref) => {
          const noteCount = noteCountByRef.get(ref.id) ?? 0;
          const hasPdf = storedPdfRefIds.has(ref.id);
          return (
            <div
              key={ref.id}
              className="obsidian-list-card clickable-card stack"
              style={{ gap: 6 }}
              onClick={() => setSelectedRef(ref)}
            >
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                    <span className="badge badge-accent">{TYPE_LABELS[ref.type]}</span>
                    <span className="badge mono">@{ref.citeKey}</span>
                    <span className="badge">{ref.year}</span>
                    {hasPdf && <span className="badge badge-success">PDF</span>}
                    {(() => {
                      const citedIn = citedSectionsByRefId.get(ref.id) ?? [];
                      const isLockedIncluded = citedIn.length > 0;
                      const scr = isLockedIncluded ? 'included' : (screeningMap[ref.id] ?? 'to_screen');
                      const nextScr: 'to_screen' | 'included' | 'excluded' =
                        scr === 'to_screen' ? 'included' : scr === 'included' ? 'excluded' : 'to_screen';
                      const label =
                        scr === 'included' ? 'Included' : scr === 'excluded' ? 'Excluded' : 'To Screen';
                      const cls =
                        scr === 'included'
                          ? 'badge-success'
                          : scr === 'excluded'
                            ? 'badge-danger'
                            : '';
                      return (
                        <div
                          style={{ position: 'relative', display: 'inline-block' }}
                          onMouseEnter={() => {
                            if (isLockedIncluded) setHoveredScreeningRefId(ref.id);
                          }}
                          onMouseLeave={() => {
                            if (hoveredScreeningRefId === ref.id) setHoveredScreeningRefId(null);
                          }}
                        >
                          <button
                            type="button"
                            className={`badge ${cls}`}
                            style={{ cursor: isLockedIncluded ? 'default' : 'pointer', border: 'none' }}
                            title={
                              isLockedIncluded
                                ? 'Locked as Included while cited in the paper'
                                : 'Click to cycle systematic review screening status'
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isLockedIncluded) return;
                              setScreeningMap((prev) => {
                                const next = { ...prev, [ref.id]: nextScr };
                                if (typeof window !== 'undefined' && window.localStorage) {
                                  const key = projectId
                                    ? `trama:screening:v1:${projectId}`
                                    : 'trama:screening:v1';
                                  window.localStorage.setItem(key, JSON.stringify(next));
                                }
                                return next;
                              });
                            }}
                          >
                            {label}
                          </button>
                          {isLockedIncluded && hoveredScreeningRefId === ref.id && (
                            <div
                              className="card stack"
                              style={{
                                position: 'absolute',
                                top: '100%',
                                left: 0,
                                zIndex: 30,
                                minWidth: 190,
                                padding: 8,
                                gap: 4,
                                marginTop: 4,
                                boxShadow: '0 6px 20px rgba(0,0,0,0.22)'
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="topbar-meta" style={{ fontSize: 11 }}>
                                Cited in (click to open):
                              </div>
                              {citedIn.map((sec) => (
                                <button
                                  key={sec.id}
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  style={{ justifyContent: 'flex-start', padding: '4px 6px' }}
                                  onClick={() => {
                                    setHoveredScreeningRefId(null);
                                    onOpenSectionInEditor?.(sec.id);
                                  }}
                                >
                                  {sec.title}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <h3 style={{ margin: 0, fontSize: 15.5 }}>{ref.title}</h3>
                  <div className="topbar-meta">
                    {ref.authors.join('; ')}
                    {ref.venue ? ` • ${ref.venue}` : ''}
                  </div>
                </div>
                <div className="row card-hover-actions" style={{ gap: 6 }} onClick={(e) => e.stopPropagation()}>
                  {!hasPdf && ref.pdfUrl && (
                    <button
                      className="btn btn-sm"
                      disabled={downloadingPdfId === ref.id}
                      onClick={async () => {
                        setDownloadingPdfId(ref.id);
                        setPdfDownloadNotice(null);
                        try {
                          await downloadOpenAccessPdf(ref.id, ref.citeKey, ref.pdfUrl!);
                          onPdfAttached(ref.id);
                          setPdfDownloadNotice(`Downloaded ${ref.citeKey}.pdf to local storage.`);
                        } catch {
                          window.open(ref.pdfUrl, '_blank', 'noopener,noreferrer');
                          setPdfDownloadNotice(
                            `Opened ${ref.citeKey} PDF in a new tab (browser CORS prevented auto-save; download & attach it in Read PDF).`
                          );
                        } finally {
                          setDownloadingPdfId(null);
                        }
                      }}
                    >
                      <Download size={13} />
                      {downloadingPdfId === ref.id ? 'Downloading...' : 'Download PDF'}
                    </button>
                  )}
                  <button className="btn btn-sm" onClick={() => onOpenReaderForRef(ref.id)}>
                    <BookOpenCheck size={13} />
                    Read PDF
                  </button>
                  <button className="btn btn-sm" onClick={() => onOpenNotesForRef(ref.id)}>
                    Notes ({noteCount})
                  </button>
                  {(ref.identifier || ref.pdfUrl) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Open article source website"
                      onClick={() => {
                        const rawId = ref.identifier?.trim() ?? '';
                        const target = /^https?:\/\//i.test(rawId)
                          ? rawId
                          : /^10\.\d{4,}\//i.test(rawId)
                            ? `https://doi.org/${rawId}`
                            : /^arxiv:/i.test(rawId)
                              ? `https://arxiv.org/abs/${rawId.replace(/^arxiv:/i, '').trim()}`
                              : (ref.pdfUrl?.trim() ?? '');
                        if (target) void openExternalUrl(target);
                      }}
                    >
                      <ExternalLink size={13} />
                      Website
                    </button>
                  )}
                </div>
              </div>

              {ref.tags.length > 0 && (
                <div className="row" style={{ gap: 5 }}>
                  {ref.tags.map((tag) => (
                    <span key={tag} className="badge">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
            {references.length === 0
              ? 'No references yet. Use Discover, Import PDF, or New Reference to add your first source.'
              : 'No references match the current filters.'}
          </div>
        )}
      </div>

      {selectedRef && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedRef(null)}
        >
          <div className="modal-panel stack" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge badge-accent">{TYPE_LABELS[selectedRef.type]}</span>
                <span className="badge mono">@{selectedRef.citeKey}</span>
                <span className="badge">{selectedRef.year}</span>
                {storedPdfRefIds.has(selectedRef.id) && (
                  <span className="badge badge-success">PDF Attached</span>
                )}
              </div>
              <button
                className="btn btn-sm btn-ghost"
                aria-label="Close reference details"
                onClick={() => setSelectedRef(null)}
              >
                <X size={15} />
              </button>
            </div>

            {editingRef ? (
              <form className="stack" onSubmit={handleSaveEditRef}>
                <div className="field">
                  <label>Title</label>
                  <input
                    className="input"
                    value={editRefTitle}
                    onChange={(e) => setEditRefTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Authors (separated by ;)</label>
                    <input
                      className="input"
                      value={editRefAuthors}
                      onChange={(e) => setEditRefAuthors(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Year</label>
                    <input
                      className="input"
                      type="number"
                      value={editRefYear}
                      onChange={(e) => setEditRefYear(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Type</label>
                    <select
                      className="select"
                      value={editRefType}
                      onChange={(e) => setEditRefType(e.target.value as ReferenceType)}
                    >
                      {Object.entries(TYPE_LABELS).map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Venue / Journal / Publisher</label>
                    <input
                      className="input"
                      value={editRefVenue}
                      onChange={(e) => setEditRefVenue(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>DOI / ISBN / URL</label>
                    <input
                      className="input"
                      value={editRefIdentifier}
                      onChange={(e) => setEditRefIdentifier(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Tags (comma-separated)</label>
                    <input
                      className="input"
                      value={editRefTags}
                      onChange={(e) => setEditRefTags(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Reading Status</label>
                    <select
                      className="select"
                      value={editRefStatus}
                      onChange={(e) => setEditRefStatus(e.target.value as ReadingStatus)}
                    >
                      {Object.entries(READING_STATUS_LABELS).map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Relevance (0–5 stars)</label>
                    <select
                      className="select"
                      value={editRefRelevance}
                      onChange={(e) => setEditRefRelevance(Number(e.target.value))}
                    >
                      <option value={0}>Unrated</option>
                      <option value={1}>★ (1)</option>
                      <option value={2}>★★ (2)</option>
                      <option value={3}>★★★ (3)</option>
                      <option value={4}>★★★★ (4)</option>
                      <option value={5}>★★★★★ (5)</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>Abstract</label>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={editRefAbstract}
                    onChange={(e) => setEditRefAbstract(e.target.value)}
                  />
                </div>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingRef(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-primary">
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>{selectedRef.title}</h3>
                <span className="topbar-meta">
                  {selectedRef.authors.join('; ')}
                  {selectedRef.venue ? ` • ${selectedRef.venue}` : ''}
                  {selectedRef.identifier ? ` • ${selectedRef.identifier}` : ''}
                </span>

                {selectedRef.abstract && (
                  <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    {selectedRef.abstract}
                  </p>
                )}

                {selectedRef.notes && (
                  <div className="card" style={{ background: 'var(--bg-page)', padding: 10 }}>
                    <strong>Notes:</strong> {selectedRef.notes}
                  </div>
                )}
              </>
            )}

            <div
              className="row"
              style={{
                justifyContent: 'space-between',
                paddingTop: 10,
                borderTop: '1px solid var(--border)'
              }}
            >
              <div className="row">
                {onUpdateReference && !editingRef && (
                  <button
                    className="btn btn-sm"
                    onClick={() => startEditSelectedRef(selectedRef)}
                  >
                    <Pencil size={13} />
                    Edit
                  </button>
                )}
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <Paperclip size={13} />
                  {storedPdfRefIds.has(selectedRef.id) ? 'Replace PDF' : 'Attach PDF'}
                  <input
                    type="file"
                    accept="application/pdf"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        await savePdfForReference(
                          selectedRef.id,
                          file.name,
                          await file.arrayBuffer(),
                          selectedRef.citeKey
                        );
                        onPdfAttached(selectedRef.id);
                      } catch (err) {
                        setPdfDownloadNotice(
                          err instanceof Error ? err.message : 'Failed to attach PDF file.'
                        );
                      }
                    }}
                  />
                </label>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    const refToDelete = selectedRef;
                    const linkedCards = noteCards.filter((c) => c.referenceId === refToDelete.id);
                    setSelectedRef(null);
                    setRecentlyDeleted({ ref: refToDelete, cards: linkedCards });
                    await onRemoveReference(refToDelete.id);
                  }}
                >
                  <Trash2 size={13} />
                  Delete
                </button>
              </div>

              <div className="row">
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const id = selectedRef.id;
                    setSelectedRef(null);
                    onOpenReaderForRef(id);
                  }}
                >
                  Open PDF Reader
                </button>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const id = selectedRef.id;
                    setSelectedRef(null);
                    onOpenNotesForRef(id);
                  }}
                >
                  View Notes ({noteCountByRef.get(selectedRef.id) ?? 0})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
