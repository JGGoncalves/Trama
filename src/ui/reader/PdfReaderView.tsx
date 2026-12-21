import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent
} from 'react';
import {
  AreaHighlight,
  MonitoredHighlightContainer,
  PdfHighlighter,
  PdfLoader,
  TextHighlight,
  useHighlightContainerContext,
  type Highlight,
  type PdfHighlighterUtils,
  type PdfLoaderProps,
  type PdfSelection,
  type ScaledPosition
} from 'react-pdf-highlighter-extended';
import 'react-pdf-highlighter-extended/dist/esm/style/AreaHighlight.css';
import 'react-pdf-highlighter-extended/dist/esm/style/PdfHighlighter.css';
import 'react-pdf-highlighter-extended/dist/esm/style/TextHighlight.css';
import extendedPdfWorkerUrl from 'react-pdf-highlighter-extended/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?url';
import { isTauriDesktop, setDesktopWindowFullscreen } from '../../data/adapters/desktopBridge';

type LoadedPdfDoc = Parameters<PdfLoaderProps['children']>[0];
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
  SquareDashedMousePointer,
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
  type PdfHighlightPosition,
  type Reference,
  type Section
} from '../../domain/entities/types';
import { hasBlockingErrors, validateNoteCard } from '../../domain/validators/validators';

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

interface TramaHighlight extends Highlight {
  cardId?: string;
  noteType?: NoteCardType;
  isSearchMatch?: boolean;
}

interface StagedPassage {
  text: string;
  page: number;
  pdfPosition?: PdfHighlightPosition;
}

interface HighlightPopupState {
  text: string;
  originalText: string;
  page: number;
  type: NoteCardType;
  reason: string;
  pdfPosition?: PdfHighlightPosition;
  currentRaw?: StagedPassage;
  areaImage?: string;
}

function scaledToPdfPosition(
  kind: 'text' | 'area',
  pos: ScaledPosition
): PdfHighlightPosition {
  return {
    type: kind,
    boundingRect: { ...pos.boundingRect },
    rects: pos.rects.map((r) => ({ ...r })),
    usePdfCoordinates: pos.usePdfCoordinates
  };
}

function pdfPositionToScaled(pos: PdfHighlightPosition): ScaledPosition {
  return {
    boundingRect: { ...pos.boundingRect },
    rects: pos.rects.map((r) => ({ ...r })),
    usePdfCoordinates: pos.usePdfCoordinates
  };
}

/**
 * Resolves a legacy text note (without stored pdfPosition) into a ScaledPosition
 * on its target page so even seed notes render as real TextHighlights.
 */
async function resolveTextMatchesOnPage(
  doc: LoadedPdfDoc,
  pageNumber: number,
  rawQuery: string,
  options: { minPartLength?: number; findAll?: boolean } = {}
): Promise<ScaledPosition[]> {
  if (pageNumber < 1 || pageNumber > doc.numPages) return [];
  const minPartLength = options.minPartLength ?? 6;
  const findAll = options.findAll ?? false;
  const parts = rawQuery
    .split(/\s*\[\.\.\.\]\s*/)
    .map((p) => p.replace(/-\s+/g, '').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= minPartLength);
  if (parts.length === 0) return [];

  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  interface ItemBox {
    str: string;
    lower: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  const boxes: ItemBox[] = [];
  for (const item of textContent.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = item.transform;
    const x = tx[4] ?? 0;
    const yBottom = tx[5] ?? 0;
    const h = Math.max(8, Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || item.height || 10);
    const w = Math.max(4, item.width || item.str.length * 4.5);
    const topY = viewport.height - yBottom - h;
    boxes.push({
      str: item.str,
      lower: item.str.toLowerCase(),
      x1: x,
      y1: topY,
      x2: x + w,
      y2: topY + h + 2
    });
  }

  let concat = '';
  const spans: Array<{ start: number; end: number; box: ItemBox }> = [];
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i]!;
    const prevEndsHyphen = i > 0 && boxes[i - 1]!.str.endsWith('-');
    if (concat.length > 0 && !prevEndsHyphen) {
      concat += ' ';
    } else if (prevEndsHyphen && concat.endsWith('-')) {
      concat = concat.slice(0, -1);
    }
    const start = concat.length;
    concat += box.lower;
    spans.push({ start, end: concat.length, box });
  }

  const collectRectsForRange = (idx: number, endIdx: number): ItemBox[] => {
    const out: ItemBox[] = [];
    for (const sp of spans) {
      if (sp.end > idx && sp.start < endIdx) {
        const boxLen = Math.max(1, sp.box.str.length);
        const overlapStart = Math.max(0, idx - sp.start);
        const overlapEnd = Math.min(boxLen, endIdx - sp.start);
        if (overlapEnd <= overlapStart) continue;
        const boxWidth = sp.box.x2 - sp.box.x1;
        out.push({
          ...sp.box,
          x1: sp.box.x1 + (overlapStart / boxLen) * boxWidth,
          x2: sp.box.x1 + (overlapEnd / boxLen) * boxWidth
        });
      }
    }
    return out;
  };

  const toScaledPosition = (matchedBoxes: ItemBox[]): ScaledPosition | null => {
    if (matchedBoxes.length === 0) return null;
    const rects = matchedBoxes.map((b) => ({
      x1: b.x1,
      y1: b.y1,
      x2: b.x2,
      y2: b.y2,
      width: viewport.width,
      height: viewport.height,
      pageNumber
    }));
    const boundingRect = {
      x1: Math.min(...rects.map((r) => r.x1)),
      y1: Math.min(...rects.map((r) => r.y1)),
      x2: Math.max(...rects.map((r) => r.x2)),
      y2: Math.max(...rects.map((r) => r.y2)),
      width: viewport.width,
      height: viewport.height,
      pageNumber
    };
    return { boundingRect, rects };
  };

  if (findAll && parts.length === 1) {
    const partLower = parts[0]!.toLowerCase();
    const positions: ScaledPosition[] = [];
    let cursor = 0;
    while (cursor < concat.length) {
      const idx = concat.indexOf(partLower, cursor);
      if (idx === -1) break;
      const pos = toScaledPosition(collectRectsForRange(idx, idx + partLower.length));
      if (pos) positions.push(pos);
      cursor = idx + Math.max(1, partLower.length);
    }
    return positions;
  }

  const matchedBoxes: ItemBox[] = [];
  for (const part of parts) {
    const partLower = part.toLowerCase();
    const words = partLower.split(/\s+/).filter((w) => w.length >= 3);
    const probe = partLower.slice(0, Math.min(48, partLower.length));
    let idx = concat.indexOf(probe);
    let endOffset = partLower.length;
    if (idx === -1 && words.length >= 4) {
      const startAnchor = words.slice(0, Math.min(5, words.length)).join(' ');
      idx = concat.indexOf(startAnchor);
      if (idx === -1 && words.length >= 7) {
        const prefixLen = words.slice(0, 2).join(' ').length + 1;
        const midAnchor = words.slice(2, 7).join(' ');
        const midIdx = concat.indexOf(midAnchor);
        if (midIdx !== -1) {
          idx = Math.max(0, midIdx - prefixLen);
          endOffset = partLower.length;
        }
      }
    }
    if (idx !== -1) {
      matchedBoxes.push(...collectRectsForRange(idx, idx + endOffset));
    }
  }

  const single = toScaledPosition(matchedBoxes);
  return single ? [single] : [];
}

async function resolveTextToScaledPosition(
  doc: LoadedPdfDoc,
  pageNumber: number,
  rawQuery: string
): Promise<ScaledPosition | null> {
  const matches = await resolveTextMatchesOnPage(doc, pageNumber, rawQuery, {
    minPartLength: 6,
    findAll: false
  });
  return matches[0] ?? null;
}

function TramaHighlightContainer({
  activeCardId,
  onSelectCard
}: {
  activeCardId: string | null;
  onSelectCard: (cardId: string) => void;
}) {
  const { highlight, isScrolledTo } = useHighlightContainerContext<TramaHighlight>();
  const highlighted = isScrolledTo || (activeCardId !== null && highlight.cardId === activeCardId);
  const handleClick = () => {
    if (highlight.cardId) {
      onSelectCard(highlight.cardId);
    }
  };

  if (highlight.type === 'area') {
    return (
      <MonitoredHighlightContainer>
        <div
          data-trama-card-id={highlight.cardId ?? ''}
          onClickCapture={handleClick}
          style={{ cursor: highlight.cardId ? 'pointer' : undefined }}
        >
          <AreaHighlight
            highlight={highlight}
            isScrolledTo={highlighted}
            style={{
              background: highlighted
                ? 'rgba(222, 132, 59, 0.34)'
                : 'rgba(255, 214, 70, 0.25)',
              border: '2px solid var(--accent)'
            }}
          />
        </div>
      </MonitoredHighlightContainer>
    );
  }

  return (
    <MonitoredHighlightContainer>
      <div data-trama-card-id={highlight.cardId ?? ''}>
        <TextHighlight
          highlight={highlight}
          isScrolledTo={highlighted}
          onClick={handleClick}
          style={
            highlight.isSearchMatch
              ? { background: 'rgba(222, 132, 59, 0.45)' }
              : highlighted
                ? { background: 'rgba(222, 132, 59, 0.42)', cursor: 'pointer' }
                : { background: 'rgba(255, 224, 102, 0.45)', cursor: 'pointer' }
          }
        />
      </div>
    </MonitoredHighlightContainer>
  );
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

  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoadKey, setPdfLoadKey] = useState<number>(0);
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDoc | null>(null);
  const [pdfName, setPdfName] = useState<string>('');
  const [numPages, setNumPages] = useState<number>(0);
  const [visiblePage, setVisiblePage] = useState<number>(1);
  const [pageDraft, setPageDraft] = useState<string>('1');
  const [scale, setScale] = useState<number>(1.0);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [areaSelectMode, setAreaSelectMode] = useState(false);

  const areaSelectModeRef = useRef(areaSelectMode);
  areaSelectModeRef.current = areaSelectMode;
  const visiblePageRef = useRef(visiblePage);
  visiblePageRef.current = visiblePage;
  const [stagedPassages, setStagedPassages] = useState<StagedPassage[]>([]);
  const stagedPassagesRef = useRef(stagedPassages);
  stagedPassagesRef.current = stagedPassages;

  const [highlightPopup, setHighlightPopup] = useState<HighlightPopupState | null>(null);
  const popupOpenedAtRef = useRef(0);
  const skipNextScaleSyncRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const readerContainerRef = useRef<HTMLDivElement | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [cardType, setCardType] = useState<NoteCardType>('citacao_direta');
  const [pageInput, setPageInput] = useState('1');
  const [conceptsInput, setConceptsInput] = useState('');
  const [contentInput, setContentInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [pdfSearchQuery, setPdfSearchQuery] = useState('');
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [legacyHighlights, setLegacyHighlights] = useState<TramaHighlight[]>([]);
  const [searchHighlights, setSearchHighlights] = useState<TramaHighlight[]>([]);
  const [pdfSearchIndex, setPdfSearchIndex] = useState(0);

  const highlighterUtilsRef = useRef<PdfHighlighterUtils | null>(null);
  const noteCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  function focusNoteCard(cardId: string) {
    setActiveCardId(cardId);
    const el = noteCardRefs.current.get(cardId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  useEffect(() => {
    if (initialRefId) setSelectedRefId(initialRefId);
    else if (!references.some((r) => r.id === selectedRefId)) {
      setSelectedRefId(references[0]?.id ?? '');
    }
  }, [initialRefId, references, selectedRefId]);

  useEffect(() => {
    if (!orderedSections.some((s) => s.id === targetSectionId)) {
      setTargetSectionId(orderedSections[0]?.id ?? '');
    }
  }, [orderedSections, targetSectionId]);

  useEffect(() => {
    if (skipNextScaleSyncRef.current) {
      skipNextScaleSyncRef.current = false;
      return;
    }
    const viewer = highlighterUtilsRef.current?.getViewer();
    if (viewer) {
      viewer.currentScaleValue = String(scale);
    }
  }, [scale]);

  useEffect(() => {
    setPageDraft(String(visiblePage));
  }, [visiblePage]);

  const exitFullscreen = useCallback(async () => {
    setIsFullscreen(false);
    if (isTauriDesktop()) {
      try {
        await setDesktopWindowFullscreen(false);
      } catch {
        // Fallback to CSS state only
      }
      return;
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Fallback to CSS state only
      }
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen;
    if (!next) {
      await exitFullscreen();
      return;
    }
    setIsFullscreen(true);
    if (isTauriDesktop()) {
      try {
        await setDesktopWindowFullscreen(true);
      } catch {
        // Fallback to CSS fullscreen overlay
      }
      return;
    }
    const el = readerContainerRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
      } catch {
        // Fallback to CSS fullscreen overlay
      }
    }
  }, [isFullscreen, exitFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!isTauriDesktop() && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        void exitFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, exitFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  useEffect(() => {
    return () => {
      if (isTauriDesktop()) {
        void setDesktopWindowFullscreen(false).catch(() => {});
      } else if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadSaved() {
      if (!selectedRefId) return;
      setLoadingPdf(true);
      setPdfBytes(null);
      setPdfDoc(null);
      setPdfName('');
      setNumPages(0);
      setVisiblePage(1);
      setHighlightPopup(null);
      setStagedPassages([]);
      setActiveCardId(null);
      setLegacyHighlights([]);
      try {
        const refObj = references.find((r) => r.id === selectedRefId);
        const stored = await loadPdfForReference(
          selectedRefId,
          refObj?.citeKey,
          refObj?.title
        );
        if (!stored || cancelled) return;
        setPdfBytes(new Uint8Array(stored.data.slice(0)));
        setPdfLoadKey((k) => k + 1);
        setPdfName(stored.fileName);
      } catch {
        // No saved PDF for this reference yet
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    }
    void loadSaved();
    return () => {
      cancelled = true;
    };
  }, [selectedRefId]);

  const refCards = useMemo(
    () => noteCards.filter((c) => c.referenceId === selectedRefId),
    [noteCards, selectedRefId]
  );

  // Resolve legacy/seed notes that don't yet have stored ScaledPosition coordinates
  useEffect(() => {
    let cancelled = false;
    async function resolveLegacy() {
      if (!pdfDoc) {
        setLegacyHighlights([]);
        return;
      }
      const resolved: TramaHighlight[] = [];
      for (const card of refCards) {
        if (card.pdfPosition) continue;
        const pageNum = extractPageNumber(card.location);
        if (!pageNum) continue;
        const query = card.sourceQuote ?? card.content;
        if (!query || query.trim().length < 6) continue;
        try {
          const pos = await resolveTextToScaledPosition(pdfDoc, pageNum, query);
          if (pos && !cancelled) {
            resolved.push({
              id: `legacy_${card.id}`,
              cardId: card.id,
              noteType: card.type,
              type: 'text',
              position: pos,
              content: { text: query }
            });
          }
        } catch {
          // Ignore unresolvable legacy note
        }
      }
      if (!cancelled) setLegacyHighlights(resolved);
    }
    void resolveLegacy();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, refCards]);

  // Debounced search highlights across the PDF (finds all occurrences per page, min 2 chars)
  useEffect(() => {
    let cancelled = false;
    const q = pdfSearchQuery.trim();
    if (!pdfDoc || q.length < 2) {
      setSearchHighlights([]);
      setPdfSearchIndex(0);
      return;
    }
    const timer = window.setTimeout(async () => {
      const matches: TramaHighlight[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        if (cancelled) return;
        try {
          const positions = await resolveTextMatchesOnPage(pdfDoc, p, q, {
            minPartLength: 2,
            findAll: true
          });
          positions.forEach((pos, idx) => {
            matches.push({
              id: `search_p${p}_${idx}`,
              type: 'text',
              isSearchMatch: true,
              position: pos,
              content: { text: q }
            });
          });
        } catch {
          // Skip page on error
        }
      }
      if (!cancelled) {
        setSearchHighlights(matches);
        setPdfSearchIndex(0);
        if (matches[0]) {
          try {
            highlighterUtilsRef.current?.scrollToHighlight(matches[0]);
          } catch {
            // Viewer not ready
          }
          setVisiblePage(matches[0].position.boundingRect.pageNumber);
        }
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pdfDoc, pdfSearchQuery]);

  const savedHighlights = useMemo<TramaHighlight[]>(() => {
    const out: TramaHighlight[] = [];
    for (const card of refCards) {
      if (!card.pdfPosition) continue;
      if (card.pdfPosition.type === 'text' && card.pdfPosition.rects.length > 0) {
        const byPage = new Map<number, typeof card.pdfPosition.rects>();
        for (const rect of card.pdfPosition.rects) {
          const pg = rect.pageNumber || card.pdfPosition.boundingRect.pageNumber;
          const bucket = byPage.get(pg);
          if (bucket) bucket.push(rect);
          else byPage.set(pg, [rect]);
        }
        if (byPage.size > 1) {
          for (const [pg, rects] of byPage.entries()) {
            out.push({
              id: `${card.id}_p${pg}`,
              cardId: card.id,
              noteType: card.type,
              type: 'text',
              position: {
                boundingRect: {
                  x1: Math.min(...rects.map((r) => r.x1)),
                  y1: Math.min(...rects.map((r) => r.y1)),
                  x2: Math.max(...rects.map((r) => r.x2)),
                  y2: Math.max(...rects.map((r) => r.y2)),
                  width: card.pdfPosition.boundingRect.width,
                  height: card.pdfPosition.boundingRect.height,
                  pageNumber: pg
                },
                rects: rects.map((r) => ({ ...r })),
                usePdfCoordinates: card.pdfPosition.usePdfCoordinates
              },
              content: { text: card.sourceQuote ?? card.content }
            });
          }
          continue;
        }
      }
      out.push({
        id: card.id,
        cardId: card.id,
        noteType: card.type,
        type: card.pdfPosition.type,
        position: pdfPositionToScaled(card.pdfPosition),
        content: { text: card.sourceQuote ?? card.content }
      });
    }
    return out;
  }, [refCards]);

  const stagedHighlights = useMemo<TramaHighlight[]>(() => {
    const out: TramaHighlight[] = [];
    stagedPassages.forEach((p, idx) => {
      if (!p.pdfPosition) return;
      out.push({
        id: `staged_${idx}`,
        type: p.pdfPosition.type,
        position: pdfPositionToScaled(p.pdfPosition),
        content: { text: p.text }
      });
    });
    return out;
  }, [stagedPassages]);

  const allHighlights = useMemo<TramaHighlight[]>(
    () => [...savedHighlights, ...legacyHighlights, ...stagedHighlights, ...searchHighlights],
    [savedHighlights, legacyHighlights, stagedHighlights, searchHighlights]
  );

  useEffect(() => {
    if (!pdfDoc) return;
    let activeBus: { on: (evt: string, fn: (e: { pageNumber?: number }) => void) => void; off: (evt: string, fn: (e: { pageNumber?: number }) => void) => void } | null = null;
    const onPageChanging = (evt: { pageNumber?: number }) => {
      if (evt.pageNumber) setVisiblePage(evt.pageNumber);
    };
    const attach = (): boolean => {
      const bus = highlighterUtilsRef.current?.getViewer()?.eventBus;
      if (!bus) return false;
      activeBus = bus;
      bus.on('pagechanging', onPageChanging);
      return true;
    };
    let tries = 0;
    const timer = attach()
      ? undefined
      : window.setInterval(() => {
          tries += 1;
          if (attach() || tries >= 20) {
            if (timer !== undefined) window.clearInterval(timer);
          }
        }, 75);
    return () => {
      if (timer !== undefined) window.clearInterval(timer);
      activeBus?.off('pagechanging', onPageChanging);
    };
  }, [pdfDoc]);

  function scrollToPage(page: number) {
    const clamped = Math.max(1, numPages > 0 ? Math.min(page, numPages) : page);
    setVisiblePage(clamped);
    try {
      const viewer = highlighterUtilsRef.current?.getViewer();
      if (viewer) {
        viewer.currentPageNumber = clamped;
      }
    } catch {
      // Viewer not ready yet
    }
  }

  function handleViewerClick(e: React.MouseEvent<HTMLDivElement>) {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    const hitEls = document.elementsFromPoint(e.clientX, e.clientY);
    for (const el of hitEls) {
      const host = el.closest?.('[data-trama-card-id]');
      const cardId = host?.getAttribute('data-trama-card-id');
      if (cardId) {
        focusNoteCard(cardId);
        return;
      }
    }
    if (highlightPopup && Date.now() - popupOpenedAtRef.current > 250) {
      setHighlightPopup(null);
    }
  }

  async function handleSelectPdf(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedRefId) return;
    setLoadingPdf(true);
    try {
      const buffer = await file.arrayBuffer();
      const refObj = references.find((r) => r.id === selectedRefId);
      await savePdfForReference(selectedRefId, file.name, buffer, refObj?.citeKey);
      onPdfAttached?.(selectedRefId);
      setPdfDoc(null);
      setPdfBytes(new Uint8Array(buffer.slice(0)));
      setPdfLoadKey((k) => k + 1);
      setPdfName(file.name);
      setVisiblePage(1);
      setStatusMsg(`Saved "${file.name}" for this reference.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to attach PDF.');
    } finally {
      setLoadingPdf(false);
    }
  }

  const handleEnableAreaSelection = useCallback(
    (event: MouseEvent) => areaSelectModeRef.current || event.altKey,
    []
  );

  const handleHighlighterSelection = useCallback((selection: PdfSelection) => {
    const selText = selection.content.text?.replace(/\s+/g, ' ').trim() ?? '';
    const isArea = selection.type === 'area';
    if (!isArea && selText.length < 4) {
      return;
    }

    const ghost = selection.makeGhostHighlight();
    const detectedPage = ghost.position.boundingRect.pageNumber || visiblePageRef.current;
    setVisiblePage(detectedPage);

    const effectiveText = selText || `[Figure / Table / Area on p. ${detectedPage}]`;
    const currentPdfPos = scaledToPdfPosition(selection.type, ghost.position);
    const currentRaw: StagedPassage = {
      text: effectiveText,
      page: detectedPage,
      pdfPosition: currentPdfPos
    };

    const staged = stagedPassagesRef.current;
    const combinedText =
      staged.length > 0
        ? [...staged.map((p) => p.text), effectiveText].join(' [...] ')
        : effectiveText;

    let combinedPdfPos = currentPdfPos;
    if (staged.length > 0 && !isArea) {
      const stagedRects = staged.flatMap((p) => p.pdfPosition?.rects ?? []);
      const allRects = [...stagedRects, ...currentPdfPos.rects];
      if (allRects.length > 0) {
        const firstAnchor = staged.find((p) => p.pdfPosition)?.pdfPosition ?? currentPdfPos;
        combinedPdfPos = {
          type: 'text',
          boundingRect: firstAnchor.boundingRect,
          rects: allRects,
          usePdfCoordinates: currentPdfPos.usePdfCoordinates
        };
      }
    }

    const firstPage = staged[0]?.page ?? detectedPage;
    const classification = classifyHighlightedText(combinedText);

    popupOpenedAtRef.current = Date.now();
    setHighlightPopup({
      text: combinedText,
      originalText: combinedText,
      page: firstPage,
      type: isArea ? 'resultado_empirico' : classification.suggestedType,
      reason: isArea
        ? 'Area selection (figure, table, or equation)'
        : classification.reason,
      pdfPosition: combinedPdfPos,
      currentRaw,
      areaImage: selection.content.image
    });
  }, []);

  const pdfLoaderDocument = useMemo(
    () => (pdfBytes ? { data: pdfBytes.slice(0) } : null),
    [pdfBytes]
  );

  async function handleSaveHighlight(alsoCiteInEditor: boolean) {
    if (!highlightPopup || !selectedRefId) return;
    if (!highlightPopup.text.trim()) {
      setStatusMsg('Highlight text cannot be empty.');
      return;
    }
    const refExists = references.some((r) => r.id === selectedRefId);
    if (!refExists) return;

    const input: CreateNoteCardInput = {
      referenceId: selectedRefId,
      type: highlightPopup.type,
      content: highlightPopup.text,
      sourceQuote: highlightPopup.originalText,
      location: `p. ${highlightPopup.page}`,
      pdfPosition: highlightPopup.pdfPosition,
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
    setConceptsInput('');
    highlighterUtilsRef.current?.removeGhostHighlight();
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
            onClick={() => {
              setHighlightPopup(null);
              setStagedPassages([]);
              highlighterUtilsRef.current?.removeGhostHighlight();
            }}
          >
            <X size={13} />
          </button>
        </div>

        {highlightPopup.areaImage && (
          <img
            src={highlightPopup.areaImage}
            alt="Selected PDF area"
            style={{
              maxHeight: 140,
              objectFit: 'contain',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: '#fff'
            }}
          />
        )}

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
          title="Edit passage or describe the captured figure/table before saving"
        />

        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            title="Pin this passage and select another part of the PDF to combine into one quote"
            onClick={() => {
              const editedUnstagedText =
                stagedPassages.length === 0 ? highlightPopup.text : highlightPopup.currentRaw?.text;
              const toPin: StagedPassage = highlightPopup.currentRaw
                ? {
                    ...highlightPopup.currentRaw,
                    text: editedUnstagedText || highlightPopup.currentRaw.text
                  }
                : {
                    text: highlightPopup.text,
                    page: highlightPopup.page,
                    pdfPosition: highlightPopup.pdfPosition
                  };
              const nextCount = stagedPassages.length + 1;
              setStagedPassages((prev) => [...prev, toPin]);
              setHighlightPopup(null);
              highlighterUtilsRef.current?.removeGhostHighlight();
              window.getSelection()?.removeAllRanges();
              setStatusMsg(
                `Passage pinned (${nextCount}) — select another passage in the PDF to append with [...]`
              );
            }}
          >
            + Append{stagedPassages.length > 0 ? ` (${stagedPassages.length})` : ''}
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
      ref={readerContainerRef}
      className="stack"
      style={
        isFullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              background: 'var(--bg-page)',
              padding: 12,
              overflow: 'hidden',
              width: '100vw',
              height: '100vh'
            }
          : undefined
      }
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>PDF Reader</h2>
          <span className="topbar-meta">
            Select text or hold <span className="mono">Alt</span> (or toggle Area) to highlight
            figures, tables, and equations.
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

          <button
            type="button"
            className={`btn ${isFullscreen ? 'btn-primary' : ''}`}
            onClick={() => void toggleFullscreen()}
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
                  ? `${pdfName}${numPages > 0 ? ` (${numPages} pages)` : ''}`
                  : 'No PDF attached'}
            </span>
            {pdfBytes && (
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${areaSelectMode ? 'btn-primary' : ''}`}
                  onClick={() => setAreaSelectMode((v) => !v)}
                  title="Toggle rectangular Area Select (or hold Alt/Option + drag)"
                >
                  <SquareDashedMousePointer size={13} />
                  Area
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setScale((s) => Math.max(0.5, +(s - 0.15).toFixed(2)))}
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
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const viewer = highlighterUtilsRef.current?.getViewer();
                    if (!viewer) return;
                    const nextMode =
                      viewer.currentScaleValue === 'page-width' ? 'page-fit' : 'page-width';
                    viewer.currentScaleValue = nextMode;
                    skipNextScaleSyncRef.current = true;
                    setScale(+(viewer.currentScale || 1).toFixed(2));
                  }}
                  title="Toggle auto Fit Width / Fit Height to screen"
                >
                  Fit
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
                  value={pageDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPageDraft(val);
                    const n = Number.parseInt(val, 10);
                    if (Number.isInteger(n) && n > 0 && n <= (numPages || n)) {
                      scrollToPage(n);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const n = Number.parseInt(pageDraft, 10);
                      if (Number.isInteger(n) && n > 0) scrollToPage(n);
                    }
                  }}
                  onBlur={() => {
                    const n = Number.parseInt(pageDraft, 10);
                    if (Number.isInteger(n) && n > 0) scrollToPage(n);
                    else setPageDraft(String(visiblePage));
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
                  {searchHighlights.length > 0 && (
                    <>
                      <span className="topbar-meta">
                        {pdfSearchIndex + 1}/{searchHighlights.length} (p.
                        {searchHighlights[pdfSearchIndex]?.position.boundingRect.pageNumber})
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          const nextIdx = (pdfSearchIndex + 1) % searchHighlights.length;
                          setPdfSearchIndex(nextIdx);
                          const h = searchHighlights[nextIdx];
                          if (h) {
                            try {
                              highlighterUtilsRef.current?.scrollToHighlight(h);
                            } catch {
                              // Viewer not ready
                            }
                            setVisiblePage(h.position.boundingRect.pageNumber);
                          }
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

          {pdfLoaderDocument ? (
            <div
              onClick={handleViewerClick}
              style={{
                position: 'relative',
                height: isFullscreen ? 'calc(100vh - 110px)' : 'calc(100vh - 230px)',
                minHeight: 540,
                background: 'var(--pdf-well)',
                borderRadius: 8,
                overflow: 'hidden'
              }}
            >
              <PdfLoader
                key={`${selectedRefId}:${pdfLoadKey}`}
                document={pdfLoaderDocument}
                workerSrc={extendedPdfWorkerUrl}
                beforeLoad={() => (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      height: '100%',
                      color: 'var(--text-muted)'
                    }}
                  >
                    Loading PDF...
                  </div>
                )}
                errorMessage={(err) => (
                  <div className="alert alert-error" style={{ margin: 16 }}>
                    Failed to render PDF: {err.message}
                  </div>
                )}
              >
                {(loadedDoc) => {
                  if (pdfDoc !== loadedDoc) {
                    window.queueMicrotask(() => {
                      setPdfDoc(loadedDoc);
                      setNumPages(loadedDoc.numPages);
                      if (initialPage && initialPage > 1) {
                        window.setTimeout(() => scrollToPage(initialPage), 120);
                      }
                    });
                  }
                  return (
                    <PdfHighlighter
                      pdfDocument={loadedDoc}
                      highlights={allHighlights}
                      pdfScaleValue={scale}
                      enableAreaSelection={handleEnableAreaSelection}
                      onSelection={handleHighlighterSelection}
                      utilsRef={(utils) => {
                        highlighterUtilsRef.current = utils;
                      }}
                      style={{ height: '100%', width: '100%' }}
                    >
                      <TramaHighlightContainer
                        activeCardId={activeCardId}
                        onSelectCard={focusNoteCard}
                      />
                    </PdfHighlighter>
                  );
                }}
              </PdfLoader>
            </div>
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
                <form className="stack" style={{ gap: 8 }} onSubmit={handleSaveManualCard}>
                  {formError && <div className="alert alert-error">{formError}</div>}
                  <div className="row">
                    <select
                      className="select"
                      style={{ flex: 1 }}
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
                      style={{ width: 80 }}
                      placeholder="Page"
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
                  const matchingHighlight = allHighlights.find((h) => h.cardId === card.id);
                  return (
                    <div
                      key={card.id}
                      ref={(node) => {
                        if (node) noteCardRefs.current.set(card.id, node);
                        else noteCardRefs.current.delete(card.id);
                      }}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        border:
                          activeCardId === card.id
                            ? '1px solid var(--accent)'
                            : '1px solid transparent',
                        background:
                          activeCardId === card.id ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        cursor: 'pointer'
                      }}
                      title="Click to jump to this highlight in the PDF"
                      onClick={() => {
                        setActiveCardId(card.id);
                        if (matchingHighlight) {
                          try {
                            highlighterUtilsRef.current?.scrollToHighlight(matchingHighlight);
                          } catch {
                            // Viewer not ready
                          }
                          setVisiblePage(matchingHighlight.position.boundingRect.pageNumber);
                        } else if (pageNum) {
                          scrollToPage(pageNum);
                        }
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="badge">{TYPE_LABELS[card.type]}</span>
                        <div className="row" style={{ gap: 4 }}>
                          {pageNum && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveCardId(card.id);
                                if (matchingHighlight) {
                                  try {
                                    highlighterUtilsRef.current?.scrollToHighlight(matchingHighlight);
                                  } catch {
                                    // Viewer not ready
                                  }
                                  setVisiblePage(matchingHighlight.position.boundingRect.pageNumber);
                                } else {
                                  scrollToPage(pageNum);
                                }
                              }}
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
