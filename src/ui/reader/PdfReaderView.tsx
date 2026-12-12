import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import {
  ArrowRight,
  BookmarkPlus,
  BookOpenCheck,
  FileUp,
  Highlighter,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Send,
  Trash2,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { loadPdfForReference, savePdfForReference } from '../../data/adapters/pdfStorage';
import { classifyHighlightedText } from '../../domain/assistant/highlightClassifier';
import {
  extractPageNumber,
  type CreateNoteCardInput,
  type NoteCard,
  type NoteCardType,
  type Reference,
  type Section
} from '../../domain/entities/types';
import { hasBlockingErrors, validateNoteCard } from '../../domain/validators/validators';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderViewProps {
  references: Reference[];
  noteCards: NoteCard[];
  sections: Section[];
  initialRefId?: string;
  initialPage?: number;
  onAddNoteCard: (input: CreateNoteCardInput) => Promise<unknown>;
  onRemoveNoteCard?: (id: string) => Promise<void>;
  onSaveAndCiteInSection: (input: CreateNoteCardInput, sectionId: string) => Promise<void>;
  onCiteExistingCardInSection: (card: NoteCard, sectionId: string) => Promise<void>;
  onPdfAttached?: (refId: string) => void;
  onGoToEditor: () => void;
}

const TYPE_LABELS: Record<NoteCardType, string> = {
  citacao_direta: 'Direct Quote',
  parafrase: 'Paraphrase',
  nota_analitica: 'Analytical Note',
  metodologia: 'Methodology',
  resultado_empirico: 'Empirical Finding',
  contra_argumento: 'Counter-Argument'
};

interface HighlightPopupState {
  text: string;
  originalText: string;
  page: number;
  type: NoteCardType;
  reason: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findHighlightRangeInSpan(
  spanRaw: string,
  noteRaw: string,
  allowKeywordFallback = true
): { start: number; end: number } | null {
  const spanLower = spanRaw.toLowerCase();
  const trimmedSpan = spanLower.trim();
  if (trimmedSpan.length < 4) return null;

  const parts = noteRaw
    .split(/\s*\[\.\.\.\]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 4);

  for (const part of parts) {
    const partLower = part.toLowerCase();

    // 1. Entire span is inside the note
    if (partLower.includes(trimmedSpan)) {
      return { start: 0, end: spanRaw.length };
    }

    // 2. Entire note part is inside this single span
    const fullIdx = spanLower.indexOf(partLower);
    if (fullIdx !== -1) {
      return { start: fullIdx, end: fullIdx + partLower.length };
    }

    // 3. Note starts inside this span (suffix of span == prefix of note)
    const minOverlap = Math.min(12, partLower.length);
    for (let len = Math.min(spanLower.length, partLower.length); len >= minOverlap; len -= 1) {
      const prefix = partLower.slice(0, len);
      const idx = spanLower.indexOf(prefix);
      if (idx !== -1 && idx + len >= spanLower.trimEnd().length - 2) {
        return { start: idx, end: spanRaw.length };
      }
    }

    // 4. Note ends inside this span (prefix of span == suffix of note)
    for (let len = Math.min(spanLower.length, partLower.length); len >= Math.min(8, partLower.length); len -= 1) {
      const suffix = partLower.slice(partLower.length - len);
      const trimmedLead = spanLower.length - spanLower.trimStart().length;
      if (spanLower.slice(trimmedLead).startsWith(suffix)) {
        return { start: trimmedLead, end: trimmedLead + len };
      }
    }
  }

  if (!allowKeywordFallback) return null;

  // 5. Paraphrase / analytical note fallback: 2+ meaningful keywords (>= 6 chars) in the same span
  const keywords = Array.from(
    new Set(
      noteRaw
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 6)
    )
  );
  if (keywords.length >= 2) {
    let minIdx = Number.POSITIVE_INFINITY;
    let maxEnd = -1;
    let hits = 0;
    for (const kw of keywords) {
      const idx = spanLower.indexOf(kw);
      if (idx !== -1) {
        hits += 1;
        if (idx < minIdx) minIdx = idx;
        if (idx + kw.length > maxEnd) maxEnd = idx + kw.length;
      }
    }
    if (hits >= 2 && minIdx < maxEnd) {
      return { start: minIdx, end: maxEnd };
    }
  }

  return null;
}

function applySpanMark(
  span: HTMLElement,
  range: { start: number; end: number } | null,
  bgColor: string
) {
  if (!span.dataset.origText) {
    span.dataset.origText = span.textContent ?? '';
  }
  const orig = span.dataset.origText;
  span.style.backgroundColor = '';
  if (!range || range.start >= range.end) {
    if (span.textContent !== orig) span.textContent = orig;
    return;
  }
  const before = orig.slice(0, range.start);
  const mid = orig.slice(range.start, range.end);
  const after = orig.slice(range.end);
  span.innerHTML = `${escapeHtml(before)}<mark style="background:${bgColor};color:transparent;border-radius:2px;padding:0;">${escapeHtml(mid)}</mark>${escapeHtml(after)}`;
}

export function PdfReaderView({
  references,
  noteCards,
  sections,
  initialRefId,
  initialPage,
  onAddNoteCard,
  onRemoveNoteCard,
  onSaveAndCiteInSection,
  onCiteExistingCardInSection,
  onPdfAttached,
  onGoToEditor
}: PdfReaderViewProps) {
  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.order - b.order),
    [sections]
  );

  const [selectedRefId, setSelectedRefId] = useState<string>(
    initialRefId || references[0]?.id || ''
  );
  const [targetSectionId, setTargetSectionId] = useState<string>(orderedSections[0]?.id ?? '');

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfName, setPdfName] = useState<string>('');
  const [numPages, setNumPages] = useState<number>(0);
  const [visiblePage, setVisiblePage] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.2);
  const [loadingPdf, setLoadingPdf] = useState(false);

  const [highlightPopup, setHighlightPopup] = useState<HighlightPopupState | null>(null);
  const [stagedPassages, setStagedPassages] = useState<Array<{ text: string; page: number }>>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [cardType, setCardType] = useState<NoteCardType>('citacao_direta');
  const [pageInput, setPageInput] = useState('1');
  const [conceptsInput, setConceptsInput] = useState('');
  const [contentInput, setContentInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [pdfSearchQuery, setPdfSearchQuery] = useState('');
  const [activeNoteHighlight, setActiveNoteHighlight] = useState<{ page?: number; text: string } | null>(null);
  const [pdfSearchMatches, setPdfSearchMatches] = useState<number[]>([]);
  const [pdfSearchIndex, setPdfSearchIndex] = useState(0);

  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialRefId) setSelectedRefId(initialRefId);
  }, [initialRefId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (!highlightPopup) return;
      const target = e.target as Node | null;
      if (popupRef.current && target && popupRef.current.contains(target)) return;
      if (pagesContainerRef.current && target && pagesContainerRef.current.contains(target)) return;
      setHighlightPopup(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [highlightPopup]);

  useEffect(() => {
    let cancelled = false;
    async function loadSaved() {
      if (!selectedRefId) return;
      setLoadingPdf(true);
      setPdfDoc(null);
      setPdfName('');
      setNumPages(0);
      setVisiblePage(1);
      setHighlightPopup(null);
      try {
        const refObj = references.find((r) => r.id === selectedRefId);
        const stored = await loadPdfForReference(
          selectedRefId,
          refObj?.citeKey,
          refObj?.title
        );
        if (!stored || cancelled) return;
        const doc = await pdfjsLib.getDocument({ data: stored.data.slice(0) }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setPdfName(stored.fileName);
        setNumPages(doc.numPages);
      } catch {
        // No saved PDF for this reference yet
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    }
    loadSaved();
    return () => {
      cancelled = true;
    };
  }, [selectedRefId]);

  useEffect(() => {
    let cancelled = false;
    async function renderAllPages() {
      const container = pagesContainerRef.current;
      if (!pdfDoc || !container) return;
      container.innerHTML = '';

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const width = Math.floor(viewport.width);
        const height = Math.floor(viewport.height);

        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-page-number', String(pageNum));
        wrapper.style.position = 'relative';
        wrapper.style.width = `${width}px`;
        wrapper.style.height = `${height}px`;
        wrapper.style.margin = '0 auto 18px auto';
        wrapper.style.background = '#ffffff';
        wrapper.style.boxShadow = '0 2px 10px rgba(0,0,0,0.12)';
        wrapper.style.setProperty('--scale-factor', String(scale));
        wrapper.style.setProperty('--total-scale-factor', String(scale));

        const badge = document.createElement('div');
        badge.textContent = `Page ${pageNum}`;
        badge.style.position = 'absolute';
        badge.style.top = '8px';
        badge.style.right = '10px';
        badge.style.fontSize = '11px';
        badge.style.padding = '2px 7px';
        badge.style.borderRadius = '999px';
        badge.style.background = 'rgba(243, 237, 227, 0.92)';
        badge.style.color = '#5d5346';
        badge.style.zIndex = '5';
        badge.style.pointerEvents = 'none';
        wrapper.appendChild(badge);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = width;
        canvas.height = height;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        canvas.style.display = 'block';
        wrapper.appendChild(canvas);

        const textLayerDiv = document.createElement('div');
        textLayerDiv.className = 'textLayer';
        textLayerDiv.style.position = 'absolute';
        textLayerDiv.style.inset = '0';
        textLayerDiv.style.setProperty('--scale-factor', String(scale));
        textLayerDiv.style.setProperty('--total-scale-factor', String(scale));
        wrapper.appendChild(textLayerDiv);

        container.appendChild(wrapper);

        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        }
        if (cancelled) return;

        const textContent = await page.getTextContent();
        if (cancelled) return;

        const textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport
        });
        await textLayer.render();

        // Highlight saved note passages on this page's TextLayer
        const pageNotes = noteCards.filter(
          (c) => c.referenceId === selectedRefId && extractPageNumber(c.location) === pageNum
        );
        if (pageNotes.length > 0) {
          const spans = Array.from(textLayerDiv.querySelectorAll<HTMLElement>('span'));
          for (const span of spans) {
            const orig = span.dataset.origText ?? span.textContent ?? '';
            if (orig.trim().length < 4) continue;
            for (const n of pageNotes) {
              const range = findHighlightRangeInSpan(
                orig,
                n.sourceQuote ?? n.content,
                !n.sourceQuote && n.type !== 'citacao_direta'
              );
              if (range) {
                applySpanMark(span, range, 'rgba(255, 224, 102, 0.45)');
                break;
              }
            }
          }
        }
      }
      if (!cancelled && initialPage && initialPage > 1) {
        scrollToPage(initialPage);
      }
    }

    renderAllPages();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, scale, noteCards, selectedRefId, initialPage]);

  // Apply search & clicked-note highlights without re-rendering PDF canvases
  useEffect(() => {
    const container = pagesContainerRef.current;
    if (!container) return;
    const searchLower = pdfSearchQuery.trim().toLowerCase();
    const noteNorm = activeNoteHighlight?.text.trim().toLowerCase() ?? '';
    const notePage = activeNoteHighlight?.page;

    const wrappers = Array.from(container.querySelectorAll<HTMLElement>('[data-page-number]'));
    for (const wrapper of wrappers) {
      const pageNum = Number(wrapper.getAttribute('data-page-number'));
      const pageNotes = noteCards.filter(
        (c) => c.referenceId === selectedRefId && extractPageNumber(c.location) === pageNum
      );
      const spans = Array.from(wrapper.querySelectorAll<HTMLElement>('.textLayer span'));
      for (const span of spans) {
        const rawSpan = span.dataset.origText ?? span.textContent ?? '';
        const spanLower = rawSpan.toLowerCase();
        if (rawSpan.trim().length < 3) {
          applySpanMark(span, null, '');
          continue;
        }
        if (searchLower.length >= 2) {
          const sIdx = spanLower.indexOf(searchLower);
          if (sIdx !== -1) {
            applySpanMark(
              span,
              { start: sIdx, end: sIdx + searchLower.length },
              'rgba(222, 132, 59, 0.45)'
            );
            continue;
          }
        }
        if (noteNorm.length >= 6 && (!notePage || notePage === pageNum)) {
          const activeRange = findHighlightRangeInSpan(rawSpan, noteNorm);
          if (activeRange) {
            applySpanMark(span, activeRange, 'rgba(222, 132, 59, 0.45)');
            continue;
          }
        }
        let savedRange: { start: number; end: number } | null = null;
        for (const n of pageNotes) {
          savedRange = findHighlightRangeInSpan(
            rawSpan,
            n.sourceQuote ?? n.content,
            !n.sourceQuote && n.type !== 'citacao_direta'
          );
          if (savedRange) break;
        }
        applySpanMark(span, savedRange, 'rgba(255, 224, 102, 0.45)');
      }
    }
  }, [pdfSearchQuery, activeNoteHighlight, noteCards, selectedRefId]);

  useEffect(() => {
    let cancelled = false;
    async function searchDoc() {
      const q = pdfSearchQuery.trim().toLowerCase();
      if (!pdfDoc || q.length < 2) {
        setPdfSearchMatches([]);
        setPdfSearchIndex(0);
        return;
      }
      const matchedPages: number[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const fullText = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .toLowerCase();
        if (fullText.includes(q)) {
          matchedPages.push(p);
        }
      }
      if (!cancelled) {
        setPdfSearchMatches(matchedPages);
        setPdfSearchIndex(0);
        if (matchedPages[0]) {
          scrollToPage(matchedPages[0]);
        }
      }
    }
    void searchDoc();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pdfSearchQuery]);

  const refCards = useMemo(
    () => noteCards.filter((c) => c.referenceId === selectedRefId),
    [noteCards, selectedRefId]
  );

  async function handleSelectPdf(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedRefId) return;
    setLoadingPdf(true);
    try {
      const buffer = await file.arrayBuffer();
      const refObj = references.find((r) => r.id === selectedRefId);
      await savePdfForReference(selectedRefId, file.name, buffer, refObj?.citeKey);
      onPdfAttached?.(selectedRefId);
      const doc = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
      setPdfDoc(doc);
      setPdfName(file.name);
      setNumPages(doc.numPages);
      setVisiblePage(1);
      setStatusMsg(`Saved "${file.name}" for this reference.`);
    } finally {
      setLoadingPdf(false);
    }
  }

  function scrollToPage(page: number) {
    const clamped = Math.max(1, numPages > 0 ? Math.min(page, numPages) : page);
    setVisiblePage(clamped);
    const el = pagesContainerRef.current?.querySelector(`[data-page-number="${clamped}"]`);
    el?.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  function handlePdfTextSelection() {
    const selection = window.getSelection();
    const selText = selection?.toString().replace(/\s+/g, ' ').trim();
    if (!selText || selText.length < 4) {
      setHighlightPopup(null);
      return;
    }

    let detectedPage = visiblePage;
    const anchor = selection?.anchorNode;
    const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement;
    const pageWrapper = anchorEl?.closest('[data-page-number]');
    const rawPage = pageWrapper?.getAttribute('data-page-number');
    if (rawPage) {
      const parsed = Number.parseInt(rawPage, 10);
      if (Number.isInteger(parsed) && parsed > 0) detectedPage = parsed;
    }

    const combinedText =
      stagedPassages.length > 0
        ? [...stagedPassages.map((p) => p.text), selText].join(' [...] ')
        : selText;
    const classification = classifyHighlightedText(combinedText);
    setHighlightPopup({
      text: combinedText,
      originalText: combinedText,
      page: detectedPage,
      type: classification.suggestedType,
      reason: classification.reason
    });
  }

  async function handleSaveHighlight(alsoCiteInEditor: boolean) {
    if (!highlightPopup || !selectedRefId) return;
    const input: CreateNoteCardInput = {
      referenceId: selectedRefId,
      type: highlightPopup.type,
      content: highlightPopup.text,
      sourceQuote: highlightPopup.originalText,
      location: `p. ${highlightPopup.page}`,
      concepts: conceptsInput
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    };

    if (alsoCiteInEditor && targetSectionId) {
      await onSaveAndCiteInSection(input, targetSectionId);
      const secTitle = orderedSections.find((s) => s.id === targetSectionId)?.title ?? 'section';
      setStatusMsg(`Saved to Notes and cited in "${secTitle}".`);
    } else {
      await onAddNoteCard(input);
      setStatusMsg('Saved to Notes.');
    }

    setHighlightPopup(null);
    setStagedPassages([]);
    window.getSelection()?.removeAllRanges();
  }

  async function handleSaveManualCard(e: FormEvent) {
    e.preventDefault();
    const location = pageInput.trim()
      ? `p. ${pageInput.trim().replace(/^p\.?\s*/i, '')}`
      : undefined;
    const issues = validateNoteCard({
      referenceId: selectedRefId,
      type: cardType,
      content: contentInput,
      location
    });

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
      referenceId: selectedRefId,
      type: cardType,
      content: contentInput,
      location,
      concepts: conceptsInput
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    });

    setContentInput('');
    setConceptsInput('');
    setFormError(null);
    setShowManualForm(false);
    setStatusMsg('Note saved.');
  }

  const renderHighlightBox = () => {
    if (!highlightPopup) return null;
    return (
      <div
        ref={popupRef}
        className="card stack"
        style={{
          borderColor: 'var(--accent)',
          background: 'var(--bg-page)',
          gap: 8,
          ...(isFullscreen
            ? {
                position: 'fixed',
                right: 24,
                bottom: 24,
                width: 390,
                zIndex: 60,
                boxShadow: '0 14px 36px rgba(0,0,0,0.28)'
              }
            : {})
        }}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Highlighter size={15} style={{ color: 'var(--accent)' }} />
            <strong style={{ fontSize: 13 }}>Selected (p. {highlightPopup.page})</strong>
            <select
              className="select"
              style={{ width: 150, padding: '4px 8px' }}
              value={highlightPopup.type}
              onChange={(e) =>
                setHighlightPopup({
                  ...highlightPopup,
                  type: e.target.value as NoteCardType
                })
              }
            >
              {Object.entries(TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setHighlightPopup(null)}
          >
            <X size={13} />
          </button>
        </div>

        <textarea
          className="textarea"
          rows={3}
          style={{ fontSize: 12.5, lineHeight: 1.45 }}
          value={highlightPopup.text}
          onChange={(e) =>
            setHighlightPopup({
              ...highlightPopup,
              text: e.target.value
            })
          }
          title="Edit passage or rewrite as a paraphrase before saving"
        />

        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            title="Pin this passage and select another part of the PDF to combine into one quote"
            onClick={() => {
              setStagedPassages((prev) =>
                prev.length === 0
                  ? [{ text: highlightPopup.text, page: highlightPopup.page }]
                  : prev
              );
              setStatusMsg('Passage pinned — select another passage in the PDF to append with [...]');
            }}
          >
            + Append
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => handleSaveHighlight(false)}
          >
            <BookmarkPlus size={14} />
            Save to Notes
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!targetSectionId}
            onClick={() => handleSaveHighlight(true)}
          >
            <Send size={13} />
            Cite in:
          </button>
          <select
            className="select"
            style={{ width: 145, padding: '4px 8px' }}
            value={targetSectionId}
            onChange={(e) => setTargetSectionId(e.target.value)}
          >
            {orderedSections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.order + 1}. {s.title}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  };

  return (
    <div
      className="stack"
      style={
        isFullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 40,
              background: 'var(--bg-page)',
              padding: 16,
              overflow: 'hidden'
            }
          : undefined
      }
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>PDF Reader</h2>
          <span className="topbar-meta">
            Scroll continuously and select any passage to save an atomic note or cite it.
          </span>
        </div>

        <div className="row">
          <select
            className="select"
            style={{ width: 260 }}
            value={selectedRefId}
            onChange={(e) => setSelectedRefId(e.target.value)}
          >
            {references.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.citeKey} — {r.title}
              </option>
            ))}
          </select>

          <label className="btn" style={{ cursor: 'pointer' }}>
            <FileUp size={15} />
            {pdfName ? 'Replace PDF' : 'Attach PDF'}
            <input
              type="file"
              accept="application/pdf"
              style={{ display: 'none' }}
              onChange={handleSelectPdf}
            />
          </label>

          <button
            type="button"
            className={`btn ${isFullscreen ? 'btn-primary' : ''}`}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen PDF Reader'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isFullscreen
            ? '1fr'
            : 'minmax(0, 1.75fr) minmax(290px, 1fr)',
          gap: 16,
          alignItems: 'start'
        }}
      >
        <div className="card stack" style={{ padding: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="topbar-meta">
              {loadingPdf
                ? 'Loading PDF...'
                : pdfName
                  ? `${pdfName} (${numPages} pages)`
                  : 'No PDF attached'}
            </span>
            {pdfDoc && (
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setScale((s) => Math.max(0.75, +(s - 0.15).toFixed(2)))}
                  title="Zoom out"
                >
                  <ZoomOut size={14} />
                </button>
                <span className="topbar-meta">{Math.round(scale * 100)}%</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
                  title="Zoom in"
                >
                  <ZoomIn size={14} />
                </button>
                <span className="topbar-meta" style={{ marginLeft: 6 }}>
                  Page:
                </span>
                <input
                  type="number"
                  min={1}
                  max={numPages || 1}
                  className="input"
                  style={{ width: 62, padding: '4px 6px' }}
                  value={visiblePage}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isInteger(n) && n > 0) scrollToPage(n);
                  }}
                />
                <div className="row" style={{ gap: 4, marginLeft: 8 }}>
                  <Search size={13} color="var(--text-muted)" />
                  <input
                    className="input"
                    style={{ width: 135, padding: '4px 8px', fontSize: 12 }}
                    placeholder="Find in PDF..."
                    value={pdfSearchQuery}
                    onChange={(e) => setPdfSearchQuery(e.target.value)}
                  />
                  {pdfSearchMatches.length > 0 && (
                    <>
                      <span className="topbar-meta">
                        {pdfSearchIndex + 1}/{pdfSearchMatches.length} (p.{pdfSearchMatches[pdfSearchIndex]})
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          const nextIdx = (pdfSearchIndex + 1) % pdfSearchMatches.length;
                          setPdfSearchIndex(nextIdx);
                          const p = pdfSearchMatches[nextIdx];
                          if (p) scrollToPage(p);
                        }}
                      >
                        Next
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {pdfDoc ? (
            <div
              ref={pagesContainerRef}
              onMouseUp={handlePdfTextSelection}
              style={{
                height: isFullscreen ? 'calc(100vh - 150px)' : 'calc(100vh - 230px)',
                minHeight: 540,
                overflowY: 'auto',
                background: 'var(--pdf-well)',
                borderRadius: 8,
                padding: 16
              }}
            />
          ) : loadingPdf ? null : (
            <div
              style={{
                height: 'calc(100vh - 230px)',
                minHeight: 520,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                background: 'var(--bg-page)',
                borderRadius: 8,
                border: '1px dashed var(--border-strong)',
                color: 'var(--text-muted)',
                padding: 24,
                textAlign: 'center'
              }}
            >
              <BookOpenCheck size={34} />
              <strong style={{ color: 'var(--text-primary)' }}>
                No PDF attached to @
                {references.find((r) => r.id === selectedRefId)?.citeKey ?? 'this reference'}
              </strong>
              <span style={{ fontSize: 13, maxWidth: 420 }}>
                Select a <span className="mono">.pdf</span> file from your computer to read in
                continuous scroll and capture highlights directly into Notes.
              </span>
              <label className="btn btn-primary" style={{ cursor: 'pointer', marginTop: 4 }}>
                <FileUp size={15} />
                Select .pdf file
                <input
                  type="file"
                  accept="application/pdf"
                  style={{ display: 'none' }}
                  onChange={handleSelectPdf}
                />
              </label>
            </div>
          )}
        </div>

        {!isFullscreen && (
        <div className="stack">
          {renderHighlightBox()}
          {statusMsg && (
            <div className="alert alert-warning row" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5 }}>{statusMsg}</span>
              <button type="button" className="btn btn-sm" onClick={onGoToEditor}>
                Editor <ArrowRight size={13} />
              </button>
            </div>
          )}

          <div className="card stack" style={{ gap: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 14 }}>Notes ({refCards.length})</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowManualForm((v) => !v)}
              >
                <Plus size={13} />
                {showManualForm ? 'Close' : 'Manual Note'}
              </button>
            </div>

            {orderedSections.length > 0 && (
              <div className="row" style={{ gap: 6 }}>
                <span className="topbar-meta" style={{ fontSize: 11.5 }}>
                  Cite target:
                </span>
                <select
                  className="select"
                  style={{ flex: 1, padding: '4px 8px', fontSize: 12 }}
                  value={targetSectionId}
                  onChange={(e) => setTargetSectionId(e.target.value)}
                  title="Target Editor section for Cite buttons"
                >
                  {orderedSections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.order + 1}. {s.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showManualForm && (
              <form
                className="stack"
                style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}
                onSubmit={handleSaveManualCard}
              >
                {formError && <div className="alert alert-error">{formError}</div>}
                <div className="grid-2">
                  <select
                    className="select"
                    value={cardType}
                    onChange={(e) => setCardType(e.target.value as NoteCardType)}
                  >
                    {Object.entries(TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    placeholder="Page (e.g., 42)"
                    value={pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                  />
                </div>
                <input
                  className="input"
                  placeholder="Concepts / tags (comma)"
                  value={conceptsInput}
                  onChange={(e) => setConceptsInput(e.target.value)}
                />
                <textarea
                  className="textarea"
                  placeholder="Write your paraphrase or analytical note..."
                  value={contentInput}
                  onChange={(e) => setContentInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Save to Notes
                </button>
              </form>
            )}

            <div
              className="stack"
              style={{ gap: 8, maxHeight: 'calc(100vh - 360px)', overflowY: 'auto' }}
            >
              {refCards.map((card) => {
                const pageNum = extractPageNumber(card.location);
                return (
                  <div
                    key={card.id}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      cursor: 'pointer'
                    }}
                    title="Click to jump to this page in the PDF"
                    onClick={() => {
                      if (pageNum) scrollToPage(pageNum);
                      setActiveNoteHighlight({
                        page: pageNum ?? undefined,
                        text: (card.sourceQuote ?? card.content).replace(/\s+/g, ' ').trim()
                      });
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="badge">{TYPE_LABELS[card.type]}</span>
                      <div className="row" style={{ gap: 4 }}>
                        {pageNum && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => scrollToPage(pageNum)}
                          >
                            p. {pageNum}
                          </button>
                        )}
                        {targetSectionId && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            title={`Insert into ${orderedSections.find((s) => s.id === targetSectionId)?.title ?? 'Editor'}`}
                            onClick={async (e) => {
                              e.stopPropagation();
                              await onCiteExistingCardInSection(card, targetSectionId);
                              const secTitle =
                                orderedSections.find((s) => s.id === targetSectionId)?.title ??
                                'Editor';
                              setStatusMsg(`Citation sent to "${secTitle}" in Editor.`);
                            }}
                          >
                            <Send size={12} />
                            Cite
                          </button>
                        )}
                        {onRemoveNoteCard && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--danger)', padding: '4px 6px' }}
                            title="Delete note"
                            aria-label="Delete note"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await onRemoveNoteCard(card.id);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    <span style={{ fontSize: 13 }}>{card.content}</span>
                  </div>
                );
              })}
              {refCards.length === 0 && (
                <span className="topbar-meta">
                  No notes yet. Highlight any passage in the PDF to create one.
                </span>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
      {isFullscreen && renderHighlightBox()}
    </div>
  );
}
