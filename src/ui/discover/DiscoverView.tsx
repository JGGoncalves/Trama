import { useEffect, useMemo, useState } from 'react';
import { renderLatexMathToUnicode } from '../../domain/editor/markdownLatex';

function formatDiscoverAbstract(text: string): string {
  return text.replace(/\$([^$]+)\$/g, (_m, inner: string) => {
    const cleaned = inner
      .replace(/\\(?:left|right)\b/g, '')
      .replace(/\\(?:mathcal|mathrm|mathbf|mathit|text|operatorname)\{([^}]*)\}/g, '$1')
      .replace(/\\([a-zA-Z]+)/g, (_cm, cmd: string) => (cmd.length === 1 ? cmd : `\\${cmd}`));
    return renderLatexMathToUnicode(cleaned).replace(/\s+/g, ' ').trim();
  });
}
import {
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Plus,
  Search,
  X
} from 'lucide-react';
import {
  desktopAwareFetch,
  downloadOpenAccessPdf,
  openExternalUrl
} from '../../data/adapters/desktopBridge';
import { getCachedPdfThumbnail, loadPdfFirstPageThumbnail } from './pdfThumbnail';
import type { Reference, ReferenceType } from '../../domain/entities/types';
import { fetchReferenceByDoi } from '../../domain/import/doiLookup';
import {
  searchOpenDatabase,
  type OpenDatabaseSource
} from '../../domain/import/openDatabases';
import { findDuplicateReference } from '../../domain/validators/duplicates';

interface DiscoverViewProps {
  references: Reference[];
  onAddExistingReference: (ref: Reference) => Promise<Reference | undefined | void>;
  onPdfAttached: (refId: string) => void;
  onOpenLibrary?: () => void;
}

type DiscoverSource = 'doi' | OpenDatabaseSource;
type SortMode = 'relevance' | 'newest';
type LibraryFilter = 'all' | 'new' | 'saved';

const TYPE_LABELS: Record<ReferenceType, string> = {
  artigo: 'Article',
  livro: 'Book',
  capitulo: 'Chapter',
  tese_dissertacao: 'Thesis',
  documento_site: 'Document / Web'
};

interface ParsedQuery {
  freeText: string;
  doi?: string;
  yearFrom?: number;
  yearTo?: number;
  author?: string;
}

function parseDiscoverQuery(raw: string): ParsedQuery {
  let remaining = raw.trim();
  let doi: string | undefined;
  let author: string | undefined;
  let yearFrom: number | undefined;
  let yearTo: number | undefined;

  const doiMatch = remaining.match(/\bdoi:\s*([^\s]+)/i);
  if (doiMatch?.[1]) {
    doi = doiMatch[1].replace(/[.,;)]+$/, '');
    remaining = remaining.replace(doiMatch[0], ' ');
  }

  const authorMatch = remaining.match(/\bauthor:\s*(?:"([^"]+)"|([^\s]+))/i);
  if (authorMatch) {
    author = (authorMatch[1] ?? authorMatch[2] ?? '').trim();
    remaining = remaining.replace(authorMatch[0], ' ');
  }

  const yearMatch = remaining.match(/\byear:\s*(\d{4})(?:-(\d{4}))?/i);
  if (yearMatch?.[1]) {
    yearFrom = Number.parseInt(yearMatch[1], 10);
    yearTo = yearMatch[2] ? Number.parseInt(yearMatch[2], 10) : yearFrom;
    remaining = remaining.replace(yearMatch[0], ' ');
  }

  const cleanText = remaining.replace(/\s+/g, ' ').trim();
  const freeText = author ? [cleanText, author].filter(Boolean).join(' ') : cleanText;
  return { freeText, doi, yearFrom, yearTo, author };
}

const failedCoverIds = new Set<string>();

function extractIsbnForCover(identifier?: string): string | null {
  if (!identifier) return null;
  const cleaned = identifier.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (cleaned.length === 10 || cleaned.length === 13) return cleaned;
  return null;
}

function getArticleWebsiteUrl(ref: Reference): string | null {
  const id = ref.identifier?.trim() ?? '';
  if (id) {
    if (/^https?:\/\//i.test(id)) {
      if (/arxiv\.org\/pdf\//i.test(id)) {
        return id.replace(/arxiv\.org\/pdf\//i, 'arxiv.org/abs/').replace(/\.pdf$/i, '');
      }
      return id;
    }
    const doiClean = id.replace(/^doi:\s*/i, '').trim();
    if (/^10\.\d{4,9}\//i.test(doiClean)) {
      return `https://doi.org/${doiClean}`;
    }
    const arxivMatch = id.match(/^(?:arxiv:\s*)?([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z-]+\/\d{7}(?:v\d+)?)$/i);
    if (arxivMatch?.[1]) {
      return `https://arxiv.org/abs/${arxivMatch[1]}`;
    }
  }
  if (ref.pdfUrl && /arxiv\.org\/pdf\//i.test(ref.pdfUrl)) {
    return ref.pdfUrl.replace(/\/pdf\//i, '/abs/').replace(/\.pdf$/i, '');
  }
  return null;
}

function getEditorialCoverTag(cand: Reference): string {
  const venueLower = (cand.venue ?? '').toLowerCase();
  const idLower = (cand.identifier ?? '').toLowerCase();
  if (venueLower.includes('arxiv') || idLower.includes('arxiv')) return 'ARXIV';
  if (cand.type === 'livro') return 'BOOK';
  if (cand.type === 'capitulo') return 'CHPT';
  if (cand.type === 'tese_dissertacao') return 'THES';
  if (cand.pdfUrl) return 'PDF';
  if (idLower.startsWith('10.')) return 'DOI';
  return 'DOC';
}

function DiscoverCoverTile({ cand }: { cand: Reference }) {
  const isbn = cand.type === 'livro' ? extractIsbnForCover(cand.identifier) : null;
  const cachedPdf = cand.pdfUrl ? getCachedPdfThumbnail(cand.id) : null;
  const initialUrl =
    cachedPdf ??
    (isbn && !failedCoverIds.has(cand.id)
      ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`
      : null);
  const [imgUrl, setImgUrl] = useState<string | null>(initialUrl);

  useEffect(() => {
    if (imgUrl || !cand.pdfUrl || failedCoverIds.has(cand.id)) return;
    let cancelled = false;
    loadPdfFirstPageThumbnail(cand.id, cand.pdfUrl).then((url) => {
      if (cancelled) return;
      if (url) {
        setImgUrl(url);
      } else {
        failedCoverIds.add(cand.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cand.id, cand.pdfUrl, imgUrl]);

  if (imgUrl) {
    return (
      <div
        style={{
          width: 68,
          height: 102,
          borderRadius: 6,
          overflow: 'hidden',
          border: '1px solid var(--border)',
          background: 'var(--bg-subtle)',
          alignSelf: 'start',
          flexShrink: 0
        }}
      >
        <img
          src={imgUrl}
          alt={cand.title}
          loading="lazy"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => {
            failedCoverIds.add(cand.id);
            setImgUrl(null);
          }}
        />
      </div>
    );
  }

  const tag = getEditorialCoverTag(cand);
  return (
    <div
      style={{
        width: 68,
        height: 102,
        borderRadius: 6,
        border: '1px solid var(--border)',
        borderLeft: `4px solid ${cand.pdfUrl ? 'var(--accent)' : 'var(--border-strong)'}`,
        background: 'var(--bg-subtle)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        padding: 4,
        alignSelf: 'start',
        flexShrink: 0
      }}
    >
      <span
        className="mono"
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.06em',
          color: cand.pdfUrl ? 'var(--accent-hover)' : 'var(--text-primary)'
        }}
      >
        {tag}
      </span>
      <span
        style={{
          width: 24,
          height: 1,
          background: 'var(--border-strong)'
        }}
      />
      <span className="topbar-meta mono" style={{ fontSize: 10.5 }}>
        {cand.year}
      </span>
    </div>
  );
}

export function DiscoverView({
  references,
  onAddExistingReference,
  onPdfAttached,
  onOpenLibrary
}: DiscoverViewProps) {
  const [source, setSource] = useState<DiscoverSource>('openalex');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('relevance');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [oaOnly, setOaOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState<ReferenceType | 'all'>('all');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Reference[]>([]);
  const [selected, setSelected] = useState<Reference | null>(null);
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [copiedCite, setCopiedCite] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) {
      setShowPdfPreview(false);
      setCopiedCite(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  async function handleSearch() {
    const clean = query.trim();
    if (!clean) return;
    const parsed = parseDiscoverQuery(clean);
    if (parsed.yearFrom !== undefined) setYearFrom(String(parsed.yearFrom));
    if (parsed.yearTo !== undefined) setYearTo(String(parsed.yearTo));

    setBusy(true);
    setError(null);
    setStatus(null);
    setResults([]);
    setSelected(null);
    try {
      if (source === 'doi' || parsed.doi) {
        const ref = await fetchReferenceByDoi(parsed.doi ?? clean, desktopAwareFetch);
        setResults([ref]);
        setSelected(ref);
      } else {
        const searchTerm = parsed.freeText || clean;
        const items = await searchOpenDatabase(source, searchTerm, desktopAwareFetch);
        if (items.length === 0) {
          setError(
            source === 'isbn'
              ? 'No book found for this ISBN on OpenLibrary.'
              : 'No results found for this query.'
          );
        } else {
          setResults(items);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : typeof err === 'string' && err ? err : 'Search failed.'
      );
    } finally {
      setBusy(false);
    }
  }

  const filteredResults = useMemo(() => {
    const minY = yearFrom.trim() ? Number.parseInt(yearFrom, 10) : null;
    const maxY = yearTo.trim() ? Number.parseInt(yearTo, 10) : null;

    const out = results.filter((item) => {
      if (oaOnly && !item.pdfUrl) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (minY !== null && Number.isFinite(minY) && item.year < minY) return false;
      if (maxY !== null && Number.isFinite(maxY) && item.year > maxY) return false;
      if (libraryFilter !== 'all') {
        const isSaved = Boolean(findDuplicateReference(item, references));
        if (libraryFilter === 'saved' && !isSaved) return false;
        if (libraryFilter === 'new' && isSaved) return false;
      }
      return true;
    });

    if (sortMode === 'newest') {
      return [...out].sort((a, b) => b.year - a.year);
    }
    return out;
  }, [results, oaOnly, typeFilter, yearFrom, yearTo, libraryFilter, sortMode, references]);

  async function handleImport(candidate: Reference, alsoDownloadPdf: boolean) {
    setImportingId(candidate.id);
    setError(null);
    setStatus(null);
    try {
      const existing = findDuplicateReference(candidate, references);
      const saved = existing
        ? existing.existing
        : ((await onAddExistingReference(candidate)) ?? candidate);

      if (alsoDownloadPdf && (candidate.pdfUrl || saved.pdfUrl)) {
        const pdfUrl = candidate.pdfUrl ?? saved.pdfUrl!;
        try {
          const dl = await downloadOpenAccessPdf(saved.id, saved.citeKey, pdfUrl);
          onPdfAttached(saved.id);
          setStatus(
            existing
              ? `Attached PDF (${dl.fileName}) to existing @${saved.citeKey}.`
              : `Imported @${saved.citeKey} and downloaded ${dl.fileName}.`
          );
        } catch {
          void openExternalUrl(pdfUrl);
          setStatus(
            existing
              ? `Opened @${saved.citeKey} PDF in a new tab (browser CORS prevented auto-save).`
              : `Imported @${saved.citeKey} and opened its PDF in a new tab (browser CORS prevented auto-save).`
          );
        }
      } else {
        setStatus(
          existing
            ? `Already in library as @${saved.citeKey}.`
            : `Imported @${saved.citeKey} — ${saved.title}`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import reference.');
    } finally {
      setImportingId(null);
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Discover</h2>
          <span className="topbar-meta">
            Search open databases with <span className="mono">author:</span>,{' '}
            <span className="mono">doi:</span>, or <span className="mono">year:2020-2025</span> and
            inspect before importing.
          </span>
        </div>
        {onOpenLibrary && (
          <button type="button" className="btn btn-sm" onClick={onOpenLibrary}>
            <BookOpen size={14} />
            Open Library ({references.length})
          </button>
        )}
      </div>

      <div className="card stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <select
            className="select"
            style={{ width: 225 }}
            value={source}
            onChange={(e) => {
              setSource(e.target.value as DiscoverSource);
              setError(null);
              setStatus(null);
            }}
          >
            <option value="openalex">OpenAlex (Title / Author / DOI)</option>
            <option value="semanticscholar">Semantic Scholar (AI TL;DR + OA)</option>
            <option value="arxiv">arXiv (Preprints / ID)</option>
            <option value="isbn">OpenLibrary (ISBN)</option>
            <option value="doi">Crossref + Unpaywall (DOI)</option>
          </select>
          <div style={{ position: 'relative', flex: '1 1 280px' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder={
                source === 'doi'
                  ? 'Paste DOI (e.g., 10.1590/... or https://doi.org/...)'
                  : source === 'isbn'
                    ? 'Enter 10 or 13-digit ISBN'
                    : source === 'arxiv'
                      ? 'Search keywords or arXiv ID (e.g., 1706.03762)'
                      : 'Search title, author:Vaswani, year:2017-2024, or doi:...'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSearch();
              }}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !query.trim()}
            onClick={() => void handleSearch()}
          >
            <Globe size={15} />
            {busy ? 'Searching...' : 'Search'}
          </button>
        </div>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="select"
            style={{ width: 145, padding: '4px 8px', fontSize: 12 }}
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            title="Sort results"
          >
            <option value="relevance">Sort: Relevance</option>
            <option value="newest">Sort: Newest</option>
          </select>
          <select
            className="select"
            style={{ width: 135, padding: '4px 8px', fontSize: 12 }}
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
            style={{ width: 130, padding: '4px 8px', fontSize: 12 }}
            value={libraryFilter}
            onChange={(e) => setLibraryFilter(e.target.value as LibraryFilter)}
          >
            <option value="all">All results</option>
            <option value="new">New only</option>
            <option value="saved">In Library</option>
          </select>
          <input
            type="number"
            className="input"
            style={{ width: 78, padding: '4px 6px', fontSize: 12 }}
            placeholder="From"
            value={yearFrom}
            onChange={(e) => setYearFrom(e.target.value)}
          />
          <input
            type="number"
            className="input"
            style={{ width: 78, padding: '4px 6px', fontSize: 12 }}
            placeholder="To"
            value={yearTo}
            onChange={(e) => setYearTo(e.target.value)}
          />
          <label className="row" style={{ gap: 5, fontSize: 12, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={oaOnly}
              onChange={(e) => setOaOnly(e.target.checked)}
            />
            OA / PDF only
          </label>
          {results.length > 0 && (
            <span className="topbar-meta" style={{ marginLeft: 'auto', fontSize: 11.5 }}>
              {filteredResults.length} of {results.length} result(s)
            </span>
          )}
        </div>

        {status && <div className="alert alert-warning">{status}</div>}
        {error && <div className="alert alert-error">{error}</div>}
      </div>

      {filteredResults.length > 0 ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
            gap: 12
          }}
        >
          {filteredResults.map((cand) => {
            const dup = findDuplicateReference(cand, references);
            const isSelected = selected?.id === cand.id;
            return (
              <div
                key={cand.id}
                className="card"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '68px minmax(0, 1fr)',
                  gap: 12,
                  alignItems: 'start',
                  cursor: 'pointer',
                  borderColor: isSelected ? 'var(--accent)' : undefined,
                  padding: 12
                }}
                onClick={() => setSelected(cand)}
              >
                <DiscoverCoverTile cand={cand} />

                <div className="stack" style={{ gap: 6, minWidth: 0, justifyContent: 'space-between' }}>
                  <div className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                      <span className="badge" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                        {TYPE_LABELS[cand.type]}
                      </span>
                      {cand.pdfUrl && (
                        <span
                          className="badge badge-accent"
                          style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                        >
                          OA PDF
                        </span>
                      )}
                      {dup && (
                        <span
                          className="badge badge-success"
                          style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                        >
                          In Library
                        </span>
                      )}
                    </div>
                    <strong
                      style={{
                        fontSize: 13.5,
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden'
                      }}
                    >
                      {cand.title}
                    </strong>
                    <div
                      className="topbar-meta"
                      style={{
                        fontSize: 11.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                      title={cand.authors.join('; ')}
                    >
                      {cand.authors.join('; ')}
                    </div>
                    {cand.venue && (
                      <div
                        className="topbar-meta"
                        style={{
                          fontSize: 11.5,
                          fontStyle: 'italic',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                        title={cand.venue}
                      >
                        {cand.venue}
                      </div>
                    )}
                    {cand.abstract && (
                      <p
                        className="muted"
                        style={{
                          margin: 0,
                          fontSize: 11.5,
                          lineHeight: 1.4,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden'
                        }}
                      >
                        {formatDiscoverAbstract(cand.abstract)}
                      </p>
                    )}
                  </div>

                  <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                    <span className="topbar-meta" style={{ fontSize: 11 }}>
                      Click for preview
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm ${dup ? '' : 'btn-primary'}`}
                      disabled={Boolean(dup) || importingId === cand.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleImport(cand, false);
                      }}
                    >
                      {!dup && <Plus size={12} />}
                      {dup ? 'In Library' : importingId === cand.id ? 'Importing...' : 'Import'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        !busy && (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 36 }}>
            {results.length > 0
              ? 'No results match the active filters.'
              : 'Search by title, author, keywords, DOI, or ISBN to browse and preview papers before importing.'}
          </div>
        )
      )}

      {selected && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelected(null)}
        >
          <div
            className="modal-panel stack"
            style={{ maxWidth: 720, gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="row"
              style={{
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'nowrap',
                gap: 8
              }}
            >
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', minWidth: 0, flex: 1 }}>
                <span className="badge">{TYPE_LABELS[selected.type]}</span>
                <span className="badge">{selected.year}</span>
                {selected.venue && <span className="badge">{selected.venue}</span>}
                {selected.pdfUrl ? (
                  <span className="badge badge-accent">Open Access PDF</span>
                ) : (
                  <span className="badge">No direct PDF link</span>
                )}
                {findDuplicateReference(selected, references) && (
                  <span className="badge badge-success">In Library</span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ flexShrink: 0 }}
                aria-label="Close preview"
                onClick={() => setSelected(null)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="stack" style={{ gap: 4 }}>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>{selected.title}</h3>
              <span className="topbar-meta">{selected.authors.join('; ')}</span>
              {selected.identifier && (
                <span className="topbar-meta mono" style={{ fontSize: 11.5 }}>
                  {selected.identifier}
                </span>
              )}
            </div>

            <div
              className="row"
              style={{
                justifyContent: 'space-between',
                background: 'var(--bg-subtle)',
                padding: '6px 10px',
                borderRadius: 6
              }}
            >
              <span className="mono" style={{ fontSize: 12 }}>
                [@{selected.citeKey}]
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={async () => {
                  await navigator.clipboard?.writeText(`[@${selected.citeKey}]`);
                  setCopiedCite(true);
                  window.setTimeout(() => setCopiedCite(false), 1500);
                }}
              >
                <Copy size={12} />
                {copiedCite ? 'Copied' : 'Copy citation'}
              </button>
            </div>

            <div
              className="card stack"
              style={{ background: 'var(--bg-page)', padding: 12, gap: 6 }}
            >
              <strong style={{ fontSize: 12.5 }}>Abstract</strong>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {selected.abstract
                  ? formatDiscoverAbstract(selected.abstract)
                  : 'No abstract available from this source.'}
              </p>
            </div>

            {selected.pdfUrl && showPdfPreview && (
              <div className="card stack" style={{ padding: 8, gap: 6 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="topbar-meta" style={{ fontSize: 11.5 }}>
                    <FileText size={12} style={{ verticalAlign: 'middle' }} /> Inline PDF preview
                    (some publishers block iframe embedding via CSP/CORS).
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setShowPdfPreview(false)}
                  >
                    Hide preview
                  </button>
                </div>
                <iframe
                  title={`PDF Preview: ${selected.title}`}
                  src={selected.pdfUrl}
                  style={{
                    width: '100%',
                    height: 360,
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    background: '#fff'
                  }}
                />
              </div>
            )}

            {selected.tags.length > 0 && (
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {selected.tags.map((tag) => (
                  <span key={tag} className="badge">
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div className="row" style={{ gap: 6 }}>
                {(() => {
                  const articleUrl = getArticleWebsiteUrl(selected);
                  if (!articleUrl) return null;
                  return (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => void openExternalUrl(articleUrl)}
                    >
                      <ExternalLink size={13} />
                      Open Article Page
                    </button>
                  );
                })()}
                {selected.pdfUrl && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowPdfPreview((v) => !v)}
                    >
                      <Eye size={13} />
                      {showPdfPreview ? 'Hide PDF Preview' : 'Preview PDF'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => void openExternalUrl(selected.pdfUrl!)}
                    >
                      <ExternalLink size={13} />
                      Open PDF URL
                    </button>
                  </>
                )}
              </div>
              <div className="row" style={{ gap: 8 }}>
                {(() => {
                  const existing = findDuplicateReference(selected, references);
                  return (
                    <button
                      type="button"
                      className="btn"
                      disabled={Boolean(existing) || importingId === selected.id}
                      onClick={() => void handleImport(selected, false)}
                    >
                      {!existing && <Plus size={14} />}
                      {existing
                        ? `In Library (@${existing.existing.citeKey})`
                        : importingId === selected.id
                          ? 'Importing...'
                          : 'Import Reference'}
                    </button>
                  );
                })()}
                {selected.pdfUrl && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={importingId === selected.id}
                    onClick={() => void handleImport(selected, true)}
                  >
                    <Download size={14} />
                    {importingId === selected.id ? 'Working...' : 'Import + Download PDF'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
