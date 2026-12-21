import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  BookMarked,
  ChevronDown,
  Columns2,
  FileText,
  History,
  Image as ImageIcon,
  Italic,
  List,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Printer,
  Quote,
  Redo2,
  Search,
  Table2,
  Trash2,
  Undo2,
  Unlink
} from 'lucide-react';
import { saveImageAsset, syncProjectImageAssetsToDesktop } from '../../data/adapters/imageStorage';
import {
  formatDesktopBibliographyHayagriva,
  isTauriDesktop,
  previewDesktopTypstPdf,
  printDesktopOrWebWindow,
  readDesktopCustomTypst,
  writeDesktopCustomTypst
} from '../../data/adapters/desktopBridge';
import { exportProjectToTypst, exportReferencesToBibTeX } from '../../domain/export/exporters';
import { checkSectionCoherence } from '../../domain/assistant/coherenceChecker';
import {
  buildDocumentNumericOrder,
  extractCitedReferencesFromTexts,
  formatBibliographyList,
  formatInlineCitationStyled,
  formatMediaCaption,
  formatSectionHeading,
  getCslStyleMeta,
  getMediaListHeadings,
  renderTextWithCitationStyle,
  type CitationPlacement,
  type CitationStyle
} from '../../domain/citation/citationFormatter';
import {
  extractMediaListsFromSections,
  parseMarkdownLatexBlocks,
  resolveMediaCrossReferences
} from '../../domain/editor/markdownLatex';
import { MarkdownLatexPreview } from './MarkdownLatexPreview';
import {
  TYPST_NATIVE_BIB_STYLES,
  getLayoutDefaultsForTypstStyle,
  mapTypstBibStyleToCitationStyle
} from '../../domain/export/exporters';
import {
  createId,
  type AuthorEntry,
  type DocumentLayoutConfig,
  type ResearchProject
} from '../../domain/entities/types';
import { searchQuickCitations, type QuickCitationMatch } from '../../domain/search/search';

interface SectionEditorViewProps {
  project: ResearchProject;
  initialSectionId?: string;
  defaultCitationStyle?: CitationStyle;
  defaultCitationPlacement?: CitationPlacement;
  defaultViewMode?: EditorViewMode;
  editorFontSize?: number;
  showWordCount?: boolean;
  onAddSection: (title: string) => Promise<void>;
  onRemoveSection?: (sectionId: string) => Promise<void>;
  onUpdateSectionWordTarget?: (sectionId: string, wordTarget?: number) => Promise<void>;
  onUpdateSection: (sectionId: string, content: string, title?: string) => Promise<void>;
  onUpdateProjectMetadata?: (
    title: string,
    description?: string,
    wordTarget?: number,
    documentConfig?: DocumentLayoutConfig
  ) => Promise<void>;
  onImportLaTeX?: (rawTex: string) => Promise<void>;
  onReorderSection: (sectionId: string, direction: 'up' | 'down') => Promise<void>;
  onLinkCitation: (sectionId: string, referenceId: string, noteCardId?: string) => Promise<void>;
  onUnlinkCitation: (sectionId: string, linkId: string) => Promise<void>;
  onSaveRevision: (sectionId: string) => Promise<void>;
  onRestoreRevision: (sectionId: string, revisionId: string) => Promise<void>;
}

type EditorViewMode = 'edit' | 'split' | 'full_document';

export function SectionEditorView({
  project,
  initialSectionId,
  defaultCitationStyle = 'apa',
  defaultCitationPlacement = 'parenthetical',
  defaultViewMode = 'edit',
  editorFontSize = 15,
  showWordCount = true,
  onAddSection,
  onRemoveSection,
  onUpdateSectionWordTarget,
  onUpdateSection,
  onUpdateProjectMetadata,
  onImportLaTeX,
  onReorderSection,
  onLinkCitation,
  onUnlinkCitation,
  onSaveRevision,
  onRestoreRevision
}: SectionEditorViewProps) {
  const orderedSections = useMemo(
    () => [...project.sections].sort((a, b) => a.order - b.order),
    [project.sections]
  );

  const [activeSectionId, setActiveSectionId] = useState<string>(
    initialSectionId || orderedSections[0]?.id || ''
  );

  useEffect(() => {
    if (initialSectionId) {
      setActiveSectionId(initialSectionId);
    }
  }, [initialSectionId]);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [citeIncludeText, setCiteIncludeText] = useState<'ref_only' | 'with_quote'>('ref_only');
  const [headingMenuOpen, setHeadingMenuOpen] = useState(false);
  const headingMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!headingMenuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (headingMenuRef.current && !headingMenuRef.current.contains(e.target as Node)) {
        setHeadingMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [headingMenuOpen]);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(() =>
    mapTypstBibStyleToCitationStyle(project.documentConfig?.typstBibStyle, defaultCitationStyle)
  );
  const styleMeta = getCslStyleMeta(citationStyle);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState(project.title);
  const [metaDescription, setMetaDescription] = useState(project.description ?? '');
  const [docConfig, setDocConfig] = useState<DocumentLayoutConfig>(
    () =>
      project.documentConfig ?? {
        pageSize: 'a4',
        columns: 1,
        fontSizePt: 12,
        lineSpacing: 1.5,
        margins: 'standard',
        authors: []
      }
  );
  const [citationPlacement, setCitationPlacement] =
    useState<CitationPlacement>(defaultCitationPlacement);
  const [viewMode, setViewMode] = useState<EditorViewMode>(defaultViewMode);
  useEffect(() => {
    setCitationStyle(
      mapTypstBibStyleToCitationStyle(project.documentConfig?.typstBibStyle, defaultCitationStyle)
    );
  }, [defaultCitationStyle]);

  useEffect(() => {
    setCitationPlacement(defaultCitationPlacement);
  }, [defaultCitationPlacement]);

  const [focusMode, setFocusMode] = useState(false);
  const [targetVenue, setTargetVenue] = useState(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`trama:submission:${project.id}`) : null;
      return raw ? ((JSON.parse(raw) as { venue?: string }).venue ?? '') : '';
    } catch {
      return '';
    }
  });
  const [submissionDeadline, setSubmissionDeadline] = useState(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`trama:submission:${project.id}`) : null;
      return raw ? ((JSON.parse(raw) as { deadline?: string }).deadline ?? '') : '';
    } catch {
      return '';
    }
  });
  const [sectionStatusMap, setSectionStatusMap] = useState<Record<string, 'draft' | 'needs_citation' | 'reviewed'>>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('trama:section-status:v1') : null;
      return raw ? (JSON.parse(raw) as Record<string, 'draft' | 'needs_citation' | 'reviewed'>) : {};
    } catch {
      return {};
    }
  });
  const [showHistory, setShowHistory] = useState(false);
  const [bracketTrigger, setBracketTrigger] = useState<{ start: number; query: string } | null>(
    null
  );
  const [bracketIndex, setBracketIndex] = useState(0);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [customTypActive, setCustomTypActive] = useState(false);
  const [customTypDraft, setCustomTypDraft] = useState('');
  const [customTypLoaded, setCustomTypLoaded] = useState(false);
  const [customTypBusy, setCustomTypBusy] = useState(false);
  const [customTypStatus, setCustomTypStatus] = useState<string | null>(null);
  const [customTypError, setCustomTypError] = useState<string | null>(null);
  const [confirmRestoreManaged, setConfirmRestoreManaged] = useState(false);
  const isDesktopCustomTypst = isTauriDesktop() && docConfig.typstMode === 'custom';
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setCustomTypLoaded(false);
    setCustomTypDraft('');
    setCustomTypStatus(null);
    setCustomTypError(null);
    setConfirmRestoreManaged(false);
  }, [project.id]);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const activeSection =
    orderedSections.find((s) => s.id === activeSectionId) ?? orderedSections[0] ?? null;

  const [draftTitle, setDraftTitle] = useState(activeSection?.title ?? '');
  const [draftContent, setDraftContent] = useState(activeSection?.content ?? '');
  const deferredDraftContent = useDeferredValue(draftContent);
  const draftContentRef = useRef(draftContent);
  draftContentRef.current = draftContent;
  const draftTitleRef = useRef(draftTitle);
  draftTitleRef.current = draftTitle;
  const deletedSectionIdsRef = useRef<Set<string>>(new Set());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ sectionId: string; content: string; title: string } | null>(null);

  const pushUndo = (prevValue: string) => {
    const stack = undoStackRef.current;
    if (stack.at(-1) !== prevValue) {
      stack.push(prevValue);
      if (stack.length > 60) stack.shift();
      redoStackRef.current = [];
    }
  };

  const handleUndo = () => {
    if (!activeSection) return;
    const prev = undoStackRef.current.pop();
    if (prev === undefined) return;
    const caret = textareaRef.current?.selectionStart;
    redoStackRef.current.push(draftContent);
    setDraftContent(prev);
    flushSave(activeSection.id, prev, draftTitle);
    if (caret !== undefined) {
      restoreCaret(textareaRef.current, Math.min(caret, prev.length));
    }
  };

  const handleRedo = () => {
    if (!activeSection) return;
    const next = redoStackRef.current.pop();
    if (next === undefined) return;
    const caret = textareaRef.current?.selectionStart;
    undoStackRef.current.push(draftContent);
    setDraftContent(next);
    flushSave(activeSection.id, next, draftTitle);
    if (caret !== undefined) {
      restoreCaret(textareaRef.current, Math.min(caret, next.length));
    }
  };

  const flushPendingSave = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (pending) {
      pendingSaveRef.current = null;
      if (deletedSectionIdsRef.current.has(pending.sectionId)) return;
      setSaveStatus('saving');
      void onUpdateSection(pending.sectionId, pending.content, pending.title).finally(() =>
        setSaveStatus('saved')
      );
    }
  };

  useEffect(() => {
    if (!isDesktopCustomTypst) {
      setCustomTypActive(false);
      return;
    }
    if (!customTypActive || customTypLoaded) return;
    let cancelled = false;
    setCustomTypBusy(true);
    setCustomTypError(null);
    const managedTyp = exportProjectToTypst(
      { ...project, documentConfig: docConfig },
      citationStyle
    );
    readDesktopCustomTypst(managedTyp)
      .then((content) => {
        if (!cancelled && content !== null) {
          setCustomTypDraft(content);
          setCustomTypLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCustomTypError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setCustomTypBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDesktopCustomTypst, customTypActive, customTypLoaded, project, docConfig, citationStyle]);

  async function handleSaveCustomTypst(): Promise<boolean> {
    setCustomTypBusy(true);
    setCustomTypError(null);
    setCustomTypStatus(null);
    try {
      const ok = await writeDesktopCustomTypst(customTypDraft);
      if (ok) {
        setCustomTypStatus('Saved editor/trama-custom.typ.');
        return true;
      }
      setCustomTypError('Desktop workspace is required to save trama-custom.typ.');
      return false;
    } catch (err) {
      setCustomTypError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setCustomTypBusy(false);
    }
  }

  // Flush pendente ao trocar de seção ou desmontar o editor
  useEffect(() => {
    flushPendingSave();
    undoStackRef.current = [];
    redoStackRef.current = [];
    setBracketTrigger(null);
    setQuickOpen(false);
    setFindOpen(false);
    setShowHistory(false);
    setDraftTitle(activeSection?.title ?? '');
    setDraftContent(activeSection?.content ?? '');
    setSaveStatus('saved');
    return () => {
      flushPendingSave();
    };
  }, [activeSection?.id]);

  // Sincroniza atualização externa (ex.: restaurar revisão ou citar do Leitor PDF)
  useEffect(() => {
    if (!activeSection) return;
    if (activeSection.content !== draftContent && saveTimerRef.current === null) {
      setDraftContent(activeSection.content);
    }
  }, [activeSection?.content, activeSection?.links.length]);

  const flushSave = (secId: string, nextContent: string, nextTitle: string) => {
    setSaveStatus('saving');
    pendingSaveRef.current = { sectionId: secId, content: nextContent, title: nextTitle };
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      pendingSaveRef.current = null;
      if (deletedSectionIdsRef.current.has(secId)) return;
      void onUpdateSection(secId, nextContent, nextTitle).finally(() => setSaveStatus('saved'));
    }, 800);
  };

  const coherenceFindings = useMemo(
    () =>
      activeSection
        ? checkSectionCoherence({ ...activeSection, content: deferredDraftContent }, project.references)
        : [],
    [activeSection, deferredDraftContent, project.references]
  );

  const wordCount = useMemo(() => {
    const text = deferredDraftContent.trim();
    return text ? text.split(/\s+/).length : 0;
  }, [deferredDraftContent]);

  const totalProjectWords = useMemo(() => {
    return orderedSections.reduce((sum, sec) => {
      const content = sec.id === activeSection?.id ? deferredDraftContent : sec.content;
      const trimmed = content.trim();
      return sum + (trimmed ? trimmed.split(/\s+/).length : 0);
    }, 0);
  }, [orderedSections, activeSection?.id, deferredDraftContent]);

  const refById = useMemo(
    () => new Map(project.references.map((r) => [r.id, r])),
    [project.references]
  );
  const cardById = useMemo(
    () => new Map(project.noteCards.map((c) => [c.id, c])),
    [project.noteCards]
  );

  const quickMatches = useMemo(
    () => searchQuickCitations(project.references, project.noteCards, quickQuery),
    [project.references, project.noteCards, quickQuery]
  );

  const bracketMatches = useMemo(
    () =>
      bracketTrigger
        ? searchQuickCitations(project.references, project.noteCards, bracketTrigger.query).slice(
            0,
            8
          )
        : [],
    [project.references, project.noteCards, bracketTrigger]
  );

  const activeSectionRefs = useMemo(() => {
    if (!activeSection) return [];
    const cited = extractCitedReferencesFromTexts(
      [deferredDraftContent],
      project.references,
      activeSection.links.map((l) => l.referenceId)
    );
    return formatBibliographyList(cited, citationStyle);
  }, [activeSection, deferredDraftContent, project.references, citationStyle]);

  const liveSections = useMemo(
    () =>
      orderedSections.map((s) =>
        s.id === activeSection?.id ? { ...s, content: deferredDraftContent, title: draftTitle } : s
      ),
    [orderedSections, activeSection?.id, deferredDraftContent, draftTitle]
  );

  const fullDocumentNumericOrder = useMemo(() => {
    const allTexts = liveSections.map((s) => s.content);
    const allLinkedIds = liveSections.flatMap((s) => s.links.map((l) => l.referenceId));
    return buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);
  }, [liveSections, project.references]);

  const fullDocumentRefsFallback = useMemo(() => {
    const allTexts = liveSections.map((s) => s.content);
    const allLinkedIds = liveSections.flatMap((s) => s.links.map((l) => l.referenceId));
    const cited = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
    return formatBibliographyList(cited, citationStyle, fullDocumentNumericOrder);
  }, [liveSections, project.references, citationStyle, fullDocumentNumericOrder]);

  const [hayagrivaFullRefs, setHayagrivaFullRefs] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (viewMode !== 'full_document' || !isTauriDesktop() || project.references.length === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      const allTexts = liveSections.map((s) => s.content);
      const allLinkedIds = liveSections.flatMap((s) => s.links.map((l) => l.referenceId));
      const cited = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
      const citeKeys = (cited.length > 0 ? cited : project.references).map((r) => r.citeKey);
      const bib = exportReferencesToBibTeX(project.references);
      const styleId = docConfig.typstBibStyle || citationStyle;
      const locale =
        docConfig.language === 'portuguese'
          ? 'pt-BR'
          : docConfig.language === 'spanish'
            ? 'es-ES'
            : 'en-US';
      formatDesktopBibliographyHayagriva(bib, styleId, citeKeys, locale)
        .then((res) => {
          if (!cancelled && res?.ok && res.bibliography.length > 0) {
            setHayagrivaFullRefs(res.bibliography);
          } else if (!cancelled) {
            setHayagrivaFullRefs(null);
          }
        })
        .catch(() => {
          if (!cancelled) setHayagrivaFullRefs(null);
        });
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    viewMode,
    liveSections,
    project.references,
    docConfig.typstBibStyle,
    docConfig.language,
    citationStyle
  ]);

  const fullDocumentRefs = hayagrivaFullRefs ?? fullDocumentRefsFallback;

  const mediaLists = useMemo(
    () => extractMediaListsFromSections(liveSections),
    [liveSections]
  );

  const sectionMediaOffsets = useMemo(() => {
    const map = new Map<string, { figureOffset: number; tableOffset: number }>();
    let figCount = 0;
    let tblCount = 0;
    for (const sec of liveSections) {
      map.set(sec.id, { figureOffset: figCount, tableOffset: tblCount });
      const blocks = parseMarkdownLatexBlocks(sec.content);
      for (const b of blocks) {
        if (b.type === 'figure') figCount += 1;
        else if (b.type === 'table') tblCount += 1;
      }
    }
    return map;
  }, [liveSections]);

  const mediaListHeadings = getMediaListHeadings(citationStyle);

  async function handleAddSection() {
    if (!newSectionTitle.trim()) return;
    await onAddSection(newSectionTitle.trim());
    setNewSectionTitle('');
  }

  function clearPendingDebounce() {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
  }

  function restoreCaret(el: HTMLTextAreaElement | null, start: number, end = start) {
    if (!el) return;
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, end);
    });
  }

  async function applyFormat(prefix: string, suffix = '', fallback = 'text') {
    if (!activeSection) return;
    clearPendingDebounce();
    const el = textareaRef.current;
    const text = draftContentRef.current;
    const title = draftTitleRef.current;
    if (!el) {
      const next = `${text}\n${prefix}${fallback}${suffix}`;
      draftContentRef.current = next;
      setDraftContent(next);
      await onUpdateSection(activeSection.id, next, title);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const selected = text.slice(start, end) || fallback;
    const next = text.slice(0, start) + prefix + selected + suffix + text.slice(end);
    const caretPos = start + prefix.length + selected.length + suffix.length;
    pushUndo(text);
    draftContentRef.current = next;
    setDraftContent(next);
    el.setSelectionRange(caretPos, caretPos);
    restoreCaret(el, caretPos);
    setSaveStatus('saving');
    await onUpdateSection(activeSection.id, next, title);
    setSaveStatus('saved');
  }

  async function insertImageFile(file: File) {
    if (!activeSection) return;
    const assetUri = await saveImageAsset(file);
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[|[\]]/g, '') || 'Figure caption';
    await applyFormat(`\n![${cleanName} | Note: Own elaboration](${assetUri})\n`, '', '');
  }

  async function handleUnlinkSource(linkId: string) {
    if (!activeSection) return;
    clearPendingDebounce();
    pushUndo(draftContent);
    await onUpdateSection(activeSection.id, draftContent, draftTitle);
    await onUnlinkCitation(activeSection.id, linkId);
  }

  async function handleInsertCitation(match: QuickCitationMatch, replaceFrom?: number) {
    if (!activeSection) return;
    clearPendingDebounce();
    const el = textareaRef.current;
    const currentText = draftContent;
    const citeToken =
      citationPlacement === 'narrative'
        ? formatInlineCitationStyled(
            match.reference,
            citationStyle,
            'narrative',
            match.noteCard?.location
          )
        : match.citationMarker;
    const rawBody = (match.noteCard?.sourceQuote || match.noteCard?.content || '').trim();
    const noteBody = rawBody.replace(/^[“"]|[”"]$/g, '').trim();
    let insertText = citeToken;
    if (citeIncludeText === 'with_quote' && noteBody && replaceFrom === undefined) {
      const wordCount = noteBody.split(/\s+/).filter(Boolean).length;
      if (citationPlacement === 'narrative') {
        insertText = wordCount >= 40 ? `${citeToken}:\n\n> ${noteBody}\n` : `${citeToken}: "${noteBody}"`;
      } else {
        insertText = wordCount >= 40 ? `\n\n> ${noteBody} ${citeToken}\n\n` : `"${noteBody}" ${citeToken}`;
      }
    }

    let nextContent = currentText;
    let caretPos = currentText.length;
    if (el && replaceFrom !== undefined) {
      const end = el.selectionEnd ?? currentText.length;
      nextContent = currentText.slice(0, replaceFrom) + insertText + currentText.slice(end);
      caretPos = replaceFrom + insertText.length;
    } else if (el) {
      const start = el.selectionStart ?? currentText.length;
      const end = el.selectionEnd ?? currentText.length;
      const prefix = start > 0 && !/\s$/.test(currentText.slice(0, start)) ? ' ' : '';
      nextContent =
        currentText.slice(0, start) + prefix + insertText + currentText.slice(end);
      caretPos = start + prefix.length + insertText.length;
    } else {
      nextContent = currentText ? `${currentText} ${insertText}` : insertText;
      caretPos = nextContent.length;
    }

    pushUndo(currentText);
    setDraftContent(nextContent);
    setQuickOpen(false);
    setQuickQuery('');
    setBracketTrigger(null);
    restoreCaret(el, caretPos);
    setSaveStatus('saving');
    await onUpdateSection(activeSection.id, nextContent, draftTitle);
    await onLinkCitation(activeSection.id, match.reference.id, match.noteCard?.id);
    setSaveStatus('saved');
  }

  function handleEditorChange(value: string, selectionStart?: number | null) {
    if (!activeSection) return;
    pushUndo(draftContent);
    setDraftContent(value);
    flushSave(activeSection.id, value, draftTitle);
    const cursor = selectionStart ?? textareaRef.current?.selectionStart ?? value.length;
    const beforeCursor = value.slice(0, cursor);
    const bracketMatch = beforeCursor.match(/\[{1,2}(?!\^)([^\]\n[]*)$/);
    const atMatch = beforeCursor.match(/(?:^|\s)(@[^\s\]\n[]*)$/);
    if (bracketMatch && bracketMatch.index !== undefined) {
      setBracketTrigger({ start: bracketMatch.index, query: bracketMatch[1] ?? '' });
      setBracketIndex(0);
    } else if (atMatch && atMatch[1] !== undefined) {
      const start = beforeCursor.length - atMatch[1].length;
      setBracketTrigger({ start, query: atMatch[1] });
      setBracketIndex(0);
    } else {
      setBracketTrigger(null);
    }
  }

  useEffect(() => {
    setMetaTitle(project.title);
    setMetaDescription(project.description ?? '');
    setDocConfig(
      project.documentConfig ?? {
        pageSize: 'a4',
        columns: 1,
        fontSizePt: 12,
        lineSpacing: 1.5,
        margins: 'standard',
        authors: []
      }
    );
  }, [project.id, project.title, project.description, project.documentConfig]);

  async function handleSaveProjectMetadata() {
    if (!onUpdateProjectMetadata) return;
    await onUpdateProjectMetadata(metaTitle, metaDescription, project.wordTarget, docConfig);
    setEditingMeta(false);
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="row" style={{ gap: 8 }}>
            <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>{project.title}</h2>
            {onUpdateProjectMetadata && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Document Setup (Page, Authors, Abstract)"
                onClick={() => setEditingMeta((v) => !v)}
              >
                <Pencil size={13} />
                Document Setup
              </button>
            )}
          </div>
          <span className="topbar-meta">
            Type <span className="mono">[</span> or <span className="mono">@</span> to cite notes
            and references inline.
          </span>
        </div>

        <div className="row">
          <select
            className="select"
            style={{ width: 175 }}
            value={docConfig.typstBibStyle ?? ''}
            onChange={(e) => {
              const nextBibStyle = e.target.value || undefined;
              const styleDefaults = getLayoutDefaultsForTypstStyle(nextBibStyle);
              const nextDocConfig = { ...docConfig, ...styleDefaults, typstBibStyle: nextBibStyle };
              setDocConfig(nextDocConfig);
              setCitationStyle(mapTypstBibStyleToCitationStyle(nextBibStyle, defaultCitationStyle));
              if (onUpdateProjectMetadata) {
                void onUpdateProjectMetadata(
                  metaTitle,
                  metaDescription,
                  project.wordTarget,
                  nextDocConfig
                );
              }
            }}
            title="Typst Bibliography Style (synced with Document Setup & Live Preview)"
          >
            {TYPST_NATIVE_BIB_STYLES.map((st) => (
              <option key={st.id || 'auto'} value={st.id}>
                {st.id ? st.label.replace(/^Typst Native:\s*/, 'Typst: ') : 'Auto (CSL)'}
              </option>
            ))}
          </select>

          <button
            className={`btn btn-sm ${viewMode === 'edit' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('edit')}
          >
            Write
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'split' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('split')}
          >
            <Columns2 size={14} />
            Split
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'full_document' ? 'btn-primary' : ''}`}
            onClick={() => {
              flushPendingSave();
              setQuickOpen(false);
              setBracketTrigger(null);
              setViewMode('full_document');
            }}
          >
            <FileText size={14} />
            Full Paper
          </button>

          {viewMode === 'full_document' && (
            <button
              className="btn btn-sm btn-primary"
              onClick={() => void printDesktopOrWebWindow()}
              title="Print or Save as PDF"
            >
              <Printer size={14} />
              Save PDF
            </button>
          )}

          {viewMode !== 'full_document' && activeSection && (
            <select
              className="select"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
              value={sectionStatusMap[activeSection.id] ?? activeSection.status ?? 'draft'}
              onChange={(e) => {
                const nextStatus = e.target.value as 'draft' | 'needs_citation' | 'reviewed';
                setSectionStatusMap((prev) => {
                  const next = { ...prev, [activeSection.id]: nextStatus };
                  if (typeof window !== 'undefined' && window.localStorage) {
                    window.localStorage.setItem('trama:section-status:v1', JSON.stringify(next));
                  }
                  return next;
                });
              }}
              title="Section review status"
            >
              <option value="draft">Status: Draft</option>
              <option value="needs_citation">Status: Needs Citation</option>
              <option value="reviewed">Status: Reviewed</option>
            </select>
          )}

          {viewMode !== 'full_document' && (
            <button
              className={`btn btn-sm ${focusMode ? 'btn-primary' : ''}`}
              onClick={() => setFocusMode((v) => !v)}
            >
              {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              {focusMode ? 'Exit Focus' : 'Focus'}
            </button>
          )}
        </div>
      </div>

      {editingMeta && (
        <div
          className="card stack"
          style={{ background: 'var(--bg-page)', borderColor: 'var(--accent)', gap: 8 }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 13 }}>Document Setup (Typst Helper)</strong>
            <div className="row" style={{ gap: 6 }}>
              <select
                className="select"
                style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                value={docConfig.typstMode ?? 'managed'}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    typstMode: e.target.value as 'managed' | 'custom'
                  })
                }
                title="Managed regenerates trama-manuscript.typ on compile. Custom compiles editor/trama-custom.typ without overwriting it."
              >
                <option value="managed">Typst: Managed</option>
                <option value="custom">Typst: Custom (trama-custom.typ)</option>
              </select>
              {onImportLaTeX && (
                <label className="btn btn-sm btn-primary" style={{ cursor: 'pointer' }}>
                  Import .tex
                  <input
                    type="file"
                    accept=".tex,.latex"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const raw = await file.text();
                      await onImportLaTeX(raw);
                      setEditingMeta(false);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="grid-2" style={{ gap: 8 }}>
            <input
              className="input"
              value={metaTitle}
              onChange={(e) => setMetaTitle(e.target.value)}
              placeholder="Manuscript title"
            />
            <input
              className="input"
              value={docConfig.subtitle ?? ''}
              onChange={(e) => setDocConfig({ ...docConfig, subtitle: e.target.value })}
              placeholder="Subtitle (optional)"
            />
          </div>
          <textarea
            className="textarea"
            rows={2}
            value={metaDescription}
            onChange={(e) => setMetaDescription(e.target.value)}
            placeholder="Short subtitle or project description (optional)"
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10
            }}
          >
            <div className="field" style={{ minWidth: 0 }}>
              <label>Page Size</label>
              <select
                className="select"
                value={docConfig.pageSize}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    pageSize: e.target.value as DocumentLayoutConfig['pageSize']
                  })
                }
              >
                <option value="a4">A4 (210 × 297 mm)</option>
                <option value="letter">US Letter</option>
                <option value="a5">A5</option>
                <option value="legal">US Legal</option>
                <option value="executive">Executive</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 100 }}>
              <label>Orientation</label>
              <select
                className="select"
                value={docConfig.orientation ?? 'portrait'}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    orientation: e.target.value as 'portrait' | 'landscape'
                  })
                }
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 105 }}>
              <label>Columns</label>
              <select
                className="select"
                value={docConfig.columns}
                onChange={(e) =>
                  setDocConfig({ ...docConfig, columns: Number(e.target.value) as 1 | 2 })
                }
              >
                <option value={1}>1 Column</option>
                <option value={2}>2 Columns (IEEE)</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 120 }}>
              <label>Font Family</label>
              <select
                className="select"
                value={docConfig.fontFamily ?? 'serif'}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    fontFamily: e.target.value as DocumentLayoutConfig['fontFamily']
                  })
                }
              >
                <option value="serif">Computer Modern / Serif</option>
                <option value="times">Times New Roman</option>
                <option value="palatino">Palatino</option>
                <option value="garamond">EB Garamond</option>
                <option value="sans">Helvetica / Sans</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 85 }}>
              <label>Font Size</label>
              <select
                className="select"
                value={docConfig.fontSizePt}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    fontSizePt: Number(e.target.value) as 9 | 10 | 11 | 12
                  })
                }
              >
                <option value={9}>9 pt</option>
                <option value={10}>10 pt</option>
                <option value={11}>11 pt</option>
                <option value={12}>12 pt</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 100 }}>
              <label>Line Spacing</label>
              <select
                className="select"
                value={docConfig.lineSpacing}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    lineSpacing: Number(e.target.value) as 1.0 | 1.5 | 2.0
                  })
                }
              >
                <option value={1.0}>1.0 (Single)</option>
                <option value={1.5}>1.5 (ABNT)</option>
                <option value={2.0}>2.0 (APA)</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 135 }}>
              <label>Margins</label>
              <select
                className="select"
                value={docConfig.margins}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    margins: e.target.value as DocumentLayoutConfig['margins']
                  })
                }
              >
                <option value="abnt">ABNT (3cm / 2cm)</option>
                <option value="apa">APA 7 (1in / 2.54cm)</option>
                <option value="ieee">IEEE (0.75in / 0.625in)</option>
                <option value="standard">Standard (2.5cm)</option>
                <option value="compact">Compact (1.5cm)</option>
                <option value="wide">Wide (3.5cm)</option>
              </select>
            </div>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>Typst Bibliography Style</label>
              <select
                className="select"
                value={docConfig.typstBibStyle ?? ''}
                onChange={(e) => {
                  const nextBibStyle = e.target.value || undefined;
                  const styleDefaults = getLayoutDefaultsForTypstStyle(nextBibStyle);
                  setDocConfig({
                    ...docConfig,
                    ...styleDefaults,
                    typstBibStyle: nextBibStyle
                  });
                  setCitationStyle(
                    mapTypstBibStyleToCitationStyle(nextBibStyle, defaultCitationStyle)
                  );
                }}
              >
                {TYPST_NATIVE_BIB_STYLES.map((st) => (
                  <option key={st.id || 'auto'} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 130 }}>
              <label>Language (Typst / LaTeX)</label>
              <select
                className="select"
                value={docConfig.language ?? 'english'}
                onChange={(e) =>
                  setDocConfig({
                    ...docConfig,
                    language: e.target.value as 'english' | 'portuguese' | 'spanish'
                  })
                }
              >
                <option value="english">English</option>
                <option value="portuguese">Português</option>
                <option value="spanish">Español</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <label>Date (optional)</label>
              <input
                className="input"
                placeholder="e.g., December 2026"
                value={docConfig.dateText ?? ''}
                onChange={(e) => setDocConfig({ ...docConfig, dateText: e.target.value })}
              />
            </div>
            <label className="row" style={{ gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 18 }}>
              <input
                type="checkbox"
                checked={Boolean(docConfig.includeToc)}
                onChange={(e) => setDocConfig({ ...docConfig, includeToc: e.target.checked })}
              />
              Include Table of Contents
            </label>
          </div>

          <div className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 12.5 }}>Authors & Co-authors</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setDocConfig((prev) => ({
                    ...prev,
                    authors: [
                      ...prev.authors,
                      { id: createId('auth'), name: '', affiliation: '', email: '', corresponding: false }
                    ]
                  }))
                }
              >
                <Plus size={13} />
                Add Author
              </button>
            </div>
            {docConfig.authors.map((auth, idx) => (
              <div key={auth.id} className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1.2, minWidth: 140 }}
                  placeholder={`Author ${idx + 1} name`}
                  value={auth.name}
                  onChange={(e) =>
                    setDocConfig((prev) => ({
                      ...prev,
                      authors: prev.authors.map((a) =>
                        a.id === auth.id ? { ...a, name: e.target.value } : a
                      )
                    }))
                  }
                />
                <input
                  className="input"
                  style={{ flex: 1.2, minWidth: 140 }}
                  placeholder="Affiliation / University"
                  value={auth.affiliation ?? ''}
                  onChange={(e) =>
                    setDocConfig((prev) => ({
                      ...prev,
                      authors: prev.authors.map((a) =>
                        a.id === auth.id ? { ...a, affiliation: e.target.value } : a
                      )
                    }))
                  }
                />
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 120 }}
                  placeholder="Email or ORCID"
                  value={auth.email ?? ''}
                  onChange={(e) =>
                    setDocConfig((prev) => ({
                      ...prev,
                      authors: prev.authors.map((a) =>
                        a.id === auth.id ? { ...a, email: e.target.value } : a
                      )
                    }))
                  }
                />
                <label className="row" style={{ gap: 4, fontSize: 11.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(auth.corresponding)}
                    onChange={(e) =>
                      setDocConfig((prev) => ({
                        ...prev,
                        authors: prev.authors.map((a) =>
                          a.id === auth.id ? { ...a, corresponding: e.target.checked } : a
                        )
                      }))
                    }
                  />
                  Corr.
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ color: 'var(--danger)' }}
                  aria-label="Remove author"
                  onClick={() =>
                    setDocConfig((prev) => ({
                      ...prev,
                      authors: prev.authors.filter((a) => a.id !== auth.id)
                    }))
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          <textarea
            className="textarea"
            rows={2}
            value={docConfig.abstractText ?? ''}
            onChange={(e) => setDocConfig({ ...docConfig, abstractText: e.target.value })}
            placeholder="Abstract (optional — rendered in Full Paper, Typst PDF, and Word)"
          />
          <input
            className="input"
            value={docConfig.keywords ?? ''}
            onChange={(e) => setDocConfig({ ...docConfig, keywords: e.target.value })}
            placeholder="Keywords (comma-separated, e.g., open innovation, knowledge graphs)"
          />
          <div className="grid-2" style={{ gap: 8 }}>
            <input
              className="input"
              value={targetVenue}
              onChange={(e) => {
                const v = e.target.value;
                setTargetVenue(v);
                if (typeof window !== 'undefined' && window.localStorage) {
                  window.localStorage.setItem(
                    `trama:submission:${project.id}`,
                    JSON.stringify({ venue: v, deadline: submissionDeadline })
                  );
                }
              }}
              placeholder="Target journal or conference (e.g., CHI 2026)"
            />
            <input
              type="date"
              className="input"
              value={submissionDeadline}
              onChange={(e) => {
                const d = e.target.value;
                setSubmissionDeadline(d);
                if (typeof window !== 'undefined' && window.localStorage) {
                  window.localStorage.setItem(
                    `trama:submission:${project.id}`,
                    JSON.stringify({ venue: targetVenue, deadline: d })
                  );
                }
              }}
              title="Submission deadline"
            />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setMetaTitle(project.title);
                setMetaDescription(project.description ?? '');
                setDocConfig(
                  project.documentConfig ?? {
                    pageSize: 'a4',
                    columns: 1,
                    fontSizePt: 12,
                    lineSpacing: 1.5,
                    margins: 'standard',
                    authors: []
                  }
                );
                setCitationStyle(
                  mapTypstBibStyleToCitationStyle(
                    project.documentConfig?.typstBibStyle,
                    defaultCitationStyle
                  )
                );
                setEditingMeta(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleSaveProjectMetadata}
            >
              Save
            </button>
          </div>
        </div>
      )}

      {viewMode === 'full_document' ? (
        <div
          className="card stack printable-manuscript"
          style={{
            padding:
              docConfig.margins === 'abnt'
                ? '36px 30px 26px 36px'
                : docConfig.margins === 'apa'
                  ? '32px 32px'
                  : docConfig.margins === 'ieee'
                    ? '24px 20px'
                    : docConfig.margins === 'wide'
                      ? '40px 44px'
                      : docConfig.margins === 'compact'
                        ? '20px 22px'
                        : '28px 34px',
            maxWidth:
              docConfig.orientation === 'landscape'
                ? 1040
                : docConfig.pageSize === 'a4'
                  ? 820
                  : docConfig.pageSize === 'a5'
                    ? 620
                    : 860,
            fontFamily:
              docConfig.fontFamily === 'sans'
                ? 'var(--font-sans)'
                : docConfig.fontFamily === 'times'
                  ? '"Times New Roman", Georgia, serif'
                  : docConfig.fontFamily === 'palatino'
                    ? '"Palatino Linotype", Palatino, Georgia, serif'
                    : docConfig.fontFamily === 'garamond'
                      ? 'Garamond, Georgia, serif'
                      : 'var(--font-serif)',
            fontSize: `${docConfig.fontSizePt}pt`,
            lineHeight: docConfig.lineSpacing,
            margin: '0 auto',
            width: '100%'
          }}
        >
          <h1 style={{ margin: 0, fontFamily: 'inherit', textAlign: 'center' }}>
            {project.title}
          </h1>
          {docConfig.subtitle?.trim() && (
            <div style={{ textAlign: 'center', fontSize: '1.08em', color: 'var(--text-secondary)' }}>
              {docConfig.subtitle}
            </div>
          )}
          {docConfig.authors.length > 0 && (
            <div style={{ textAlign: 'center', fontSize: '0.92em', color: 'var(--text-secondary)' }}>
              {docConfig.authors.map((a: AuthorEntry, i: number) => (
                <span key={a.id}>
                  {i > 0 ? ' • ' : ''}
                  <strong>{a.name}</strong>
                  {a.corresponding ? '*' : ''}
                  {a.affiliation ? ` (${a.affiliation})` : ''}
                </span>
              ))}
            </div>
          )}
          {project.description && (
            <p
              style={{
                margin: 0,
                color: 'var(--text-secondary)',
                fontStyle: 'italic',
                textAlign: 'center'
              }}
            >
              {project.description}
            </p>
          )}
          {docConfig.abstractText?.trim() && (
            <div
              style={{
                padding: '10px 14px',
                background: 'var(--bg-page)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.92em'
              }}
            >
              <strong>Abstract: </strong>
              {docConfig.abstractText}
              {docConfig.keywords?.trim() && (
                <div style={{ marginTop: 4 }}>
                  <strong>Keywords: </strong>
                  {docConfig.keywords}
                </div>
              )}
            </div>
          )}
          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%' }} />

          <div
            style={{
              columnCount: docConfig.columns,
              columnGap: 24
            }}
          >
          {liveSections.map((sec) => {
            const sectionNumericOrder = new Map(fullDocumentNumericOrder);
            const offsets = sectionMediaOffsets.get(sec.id) ?? { figureOffset: 0, tableOffset: 0 };
            return (
              <section key={sec.id} className="stack" style={{ gap: 6 }}>
                <h2
                  style={{
                    margin: '8px 0 2px',
                    fontFamily: 'inherit',
                    fontSize: 19,
                    breakAfter: 'avoid',
                    pageBreakAfter: 'avoid',
                    textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
                  }}
                >
                  {formatSectionHeading(sec.title, sec.order, citationStyle)}
                </h2>
                <MarkdownLatexPreview
                  text={resolveMediaCrossReferences(
                    renderTextWithCitationStyle(
                      sec.content,
                      project.references,
                      citationStyle,
                      sectionNumericOrder
                    ),
                    mediaLists,
                    citationStyle
                  )}
                  citationStyle={citationStyle}
                  figureOffset={offsets.figureOffset}
                  tableOffset={offsets.tableOffset}
                  emptyText="No content drafted yet."
                />
              </section>
            );
          })}
          </div>

          {(mediaLists.figures.length > 0 || mediaLists.tables.length > 0) && (
            <>
              <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%' }} />
              <div className="grid-2" style={{ gap: 16 }}>
                {mediaLists.figures.length > 0 && (
                  <section className="stack" style={{ gap: 6 }}>
                    <h2
                      style={{
                        margin: 0,
                        fontFamily: 'var(--font-serif)',
                        fontSize: 17,
                        textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
                      }}
                    >
                      {mediaListHeadings.figures} ({mediaLists.figures.length})
                    </h2>
                    {mediaLists.figures.map((fig) => {
                      const fmt = formatMediaCaption(
                        'figure',
                        fig.number,
                        fig.caption,
                        fig.note,
                        citationStyle
                      );
                      return (
                        <div key={`lof-${fig.number}`} style={{ fontSize: 13, lineHeight: 1.5 }}>
                          <span>{fmt.listEntry}</span>{' '}
                          <span className="topbar-meta">({fig.sectionTitle})</span>
                        </div>
                      );
                    })}
                  </section>
                )}

                {mediaLists.tables.length > 0 && (
                  <section className="stack" style={{ gap: 6 }}>
                    <h2
                      style={{
                        margin: 0,
                        fontFamily: 'var(--font-serif)',
                        fontSize: 17,
                        textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
                      }}
                    >
                      {mediaListHeadings.tables} ({mediaLists.tables.length})
                    </h2>
                    {mediaLists.tables.map((tbl) => {
                      const fmt = formatMediaCaption(
                        'table',
                        tbl.number,
                        tbl.caption,
                        tbl.note,
                        citationStyle
                      );
                      return (
                        <div key={`lot-${tbl.number}`} style={{ fontSize: 13, lineHeight: 1.5 }}>
                          <span>{fmt.listEntry}</span>{' '}
                          <span className="topbar-meta">({tbl.sectionTitle})</span>
                        </div>
                      );
                    })}
                  </section>
                )}
              </div>
            </>
          )}

          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%' }} />
          <section className="stack" style={{ gap: 8 }}>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-serif)',
                fontSize: 19,
                textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
              }}
            >
              {styleMeta.bibliographyHeading} ({fullDocumentRefs.length})
            </h2>
            {fullDocumentRefs.length > 0 ? (
              fullDocumentRefs.map((entry, idx) => (
                <p key={idx} style={{ margin: 0, lineHeight: 1.6 }}>
                  {entry}
                </p>
              ))
            ) : (
              <span className="topbar-meta">No references cited across sections yet.</span>
            )}
          </section>
        </div>
      ) : (
        <div
          className="editor-layout"
          style={focusMode ? { gridTemplateColumns: '1fr' } : undefined}
        >
          {!focusMode && (
            <div className="card stack" style={{ gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Sections</strong>
              <div className="stack" style={{ gap: 5 }}>
                {isDesktopCustomTypst && (
                  <button
                    type="button"
                    onClick={() => setCustomTypActive(true)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: customTypActive ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      border: customTypActive
                        ? '1px solid var(--accent-border)'
                        : '1px solid transparent',
                      color: 'var(--text-primary)',
                      fontWeight: customTypActive ? 600 : 500,
                      textAlign: 'left',
                      cursor: 'pointer'
                    }}
                    title="Edit raw editor/trama-custom.typ directly"
                  >
                    <span className="mono" style={{ fontSize: 12 }}>
                      trama-custom.typ
                    </span>
                    <span className="badge" style={{ fontSize: 10 }}>
                      Typst
                    </span>
                  </button>
                )}
                {orderedSections.map((sec, idx) => {
                  const isSelected = !customTypActive && activeSection?.id === sec.id;
                  return (
                    <div
                      key={sec.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) auto',
                        alignItems: 'center',
                        columnGap: 6,
                        padding: '6px 8px',
                        borderRadius: 6,
                        background: isSelected ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        border: isSelected ? '1px solid var(--accent-border)' : '1px solid transparent'
                      }}
                    >
                      <button
                        onClick={() => {
                          setCustomTypActive(false);
                          setActiveSectionId(sec.id);
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          textAlign: 'left',
                          cursor: 'pointer',
                          minWidth: 0,
                          padding: 0,
                          overflowWrap: 'normal',
                          wordBreak: 'normal',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          fontWeight: isSelected ? 600 : 500,
                          color: 'var(--text-primary)'
                        }}
                      >
                        {formatSectionHeading(sec.title, idx, citationStyle)}
                      </button>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 22px)',
                          gap: 1,
                          justifyItems: 'center'
                        }}
                      >
                        <button
                          className="btn btn-sm btn-ghost"
                          style={{ padding: '2px 0', width: 22, justifyContent: 'center' }}
                          disabled={idx === 0}
                          onClick={() => onReorderSection(sec.id, 'up')}
                          title="Move up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          className="btn btn-sm btn-ghost"
                          style={{ padding: '2px 0', width: 22, justifyContent: 'center' }}
                          disabled={idx === orderedSections.length - 1}
                          onClick={() => onReorderSection(sec.id, 'down')}
                          title="Move down"
                        >
                          <ArrowDown size={12} />
                        </button>
                        {onRemoveSection && orderedSections.length > 1 ? (
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{
                              padding: '2px 0',
                              width: 22,
                              justifyContent: 'center',
                              color: 'var(--danger)'
                            }}
                            onClick={() => {
                              deletedSectionIdsRef.current.add(sec.id);
                              if (pendingSaveRef.current?.sectionId === sec.id) {
                                clearPendingDebounce();
                              }
                              void onRemoveSection(sec.id);
                            }}
                            title="Delete section"
                            aria-label={`Delete ${sec.title}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: 'nowrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="New section..."
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddSection();
                  }}
                />
                <button
                  className="btn btn-sm btn-primary"
                  style={{ flexShrink: 0 }}
                  aria-label="Add section"
                  title="Add section"
                  onClick={handleAddSection}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="card stack">
            {isDesktopCustomTypst && customTypActive ? (
              <>
                <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <strong className="mono" style={{ fontSize: 15 }}>
                      editor/trama-custom.typ
                    </strong>
                    <div className="topbar-meta" style={{ fontSize: 11.5 }}>
                      Visual Document Setup does not overwrite this file. Bibliography (.bib) and
                      abnt.csl stay synced.
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {confirmRestoreManaged ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={customTypBusy}
                          onClick={async () => {
                            setConfirmRestoreManaged(false);
                            const managedTyp = exportProjectToTypst(
                              { ...project, documentConfig: docConfig },
                              citationStyle
                            );
                            setCustomTypDraft(managedTyp);
                            setCustomTypBusy(true);
                            setCustomTypError(null);
                            try {
                              await writeDesktopCustomTypst(managedTyp);
                              setCustomTypStatus(
                                'Restored trama-custom.typ from Managed Document Setup.'
                              );
                            } catch (err) {
                              setCustomTypError(err instanceof Error ? err.message : String(err));
                            } finally {
                              setCustomTypBusy(false);
                            }
                          }}
                        >
                          Confirm Restore
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setConfirmRestoreManaged(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={customTypBusy}
                        onClick={() => setConfirmRestoreManaged(true)}
                      >
                        Restore from Managed
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={customTypBusy || !customTypLoaded}
                      onClick={() => void handleSaveCustomTypst()}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={customTypBusy || !customTypLoaded}
                      onClick={async () => {
                        const saved = await handleSaveCustomTypst();
                        if (!saved) return;
                        try {
                          const managedTyp = exportProjectToTypst(
                            { ...project, documentConfig: docConfig },
                            citationStyle
                          );
                          const bib = exportReferencesToBibTeX(project.references);
                          await syncProjectImageAssetsToDesktop([
                            ...liveSections.map((s) => s.content),
                            customTypDraft
                          ]);
                          const res = await previewDesktopTypstPdf(managedTyp, bib, true);
                          if (res?.ok) setCustomTypStatus(res.message);
                          else if (res) setCustomTypError(res.message);
                        } catch (err) {
                          setCustomTypError(err instanceof Error ? err.message : String(err));
                        }
                      }}
                    >
                      Save &amp; Preview
                    </button>
                  </div>
                </div>
                {customTypStatus && <div className="alert alert-warning">{customTypStatus}</div>}
                {customTypError && <div className="alert alert-error">{customTypError}</div>}
                <textarea
                  className="textarea mono"
                  style={{
                    minHeight: 340,
                    height: 'calc(100vh - 300px)',
                    lineHeight: 1.5,
                    padding: 16,
                    fontSize: 12.5
                  }}
                  value={customTypDraft}
                  onChange={(e) => setCustomTypDraft(e.target.value)}
                  placeholder="Loading editor/trama-custom.typ..."
                  disabled={customTypBusy && !customTypLoaded}
                />
              </>
            ) : activeSection ? (
              <>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <input
                    className="input"
                    style={{
                      fontWeight: 600,
                      fontFamily: 'var(--font-serif)',
                      fontSize: 17,
                      maxWidth: 320
                    }}
                    value={draftTitle}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setDraftTitle(nextTitle);
                      flushSave(activeSection.id, draftContent, nextTitle);
                    }}
                  />

                  <div className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Bold"
                      onClick={() => applyFormat('**', '**', 'bold')}
                    >
                      <Bold size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Italic"
                      onClick={() => applyFormat('*', '*', 'italic')}
                    >
                      <Italic size={13} />
                    </button>
                    <div ref={headingMenuRef} style={{ position: 'relative' }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${headingMenuOpen ? 'btn-primary' : 'btn-ghost'}`}
                        title="Insert Heading (Levels 2–5, Typst == to =====)"
                        onClick={() => setHeadingMenuOpen((v) => !v)}
                        style={{ gap: 4 }}
                      >
                        Heading
                        <ChevronDown size={12} />
                      </button>
                      {headingMenuOpen && (
                        <div
                          className="card stack"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            zIndex: 40,
                            minWidth: 225,
                            padding: 4,
                            gap: 2,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)'
                          }}
                        >
                          {[
                            {
                              id: '2',
                              label: 'H2 — Section',
                              marker: '==',
                              prefix: '\n== ',
                              suffix: '',
                              fallback: 'Subheading Level 2'
                            },
                            {
                              id: '3',
                              label: 'H3 — Subsection',
                              marker: '===',
                              prefix: '\n=== ',
                              suffix: '',
                              fallback: 'Subheading Level 3'
                            },
                            {
                              id: '4',
                              label: 'H4 — Sub-subsection',
                              marker: '====',
                              prefix: '\n==== ',
                              suffix: '\nParagraph text continues on the same line.',
                              fallback: 'Subheading Level 4'
                            },
                            {
                              id: '5',
                              label: 'H5 — Level 5',
                              marker: '=====',
                              prefix: '\n===== ',
                              suffix: '\nParagraph text continues on the same line.',
                              fallback: 'Subheading Level 5'
                            }
                          ].map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{
                                justifyContent: 'space-between',
                                width: '100%',
                                padding: '6px 8px',
                                fontSize: 12
                              }}
                              onClick={() => {
                                void applyFormat(item.prefix, item.suffix, item.fallback);
                                setHeadingMenuOpen(false);
                              }}
                            >
                              <span>{item.label}</span>
                              <span className="mono muted" style={{ fontSize: 11 }}>
                                {item.marker}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Bullet list"
                      onClick={() => applyFormat('\n- ', '', 'List item')}
                    >
                      <List size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Block quote"
                      onClick={() => applyFormat('\n> ', '', 'Direct block quote')}
                    >
                      <Quote size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost mono"
                      style={{ fontSize: 11.5 }}
                      title="Inline math ($...$, Typst & LaTeX)"
                      onClick={() => applyFormat('$', '$', 'E = mc^2')}
                    >
                      $x$
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost mono"
                      style={{ fontSize: 11.5 }}
                      title="Display equation ($$...$$, Typst math)"
                      onClick={() => applyFormat('\n$$\n', '\n$$\n', 'sum_(i=1)^n x_i')}
                    >
                      $$
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Insert Table (Typst #figure(table(...)))"
                      onClick={() =>
                        applyFormat(
                          '\nTable: Summary of results | Note: Source or explanatory note.\n| Column 1 | Column 2 | Column 3 |\n| :--- | :---: | ---: |\n| ',
                          ' | Value | 0.95 |\n',
                          'Item'
                        )
                      }
                    >
                      <Table2 size={13} />
                    </button>
                    <label
                      className="btn btn-sm btn-ghost"
                      style={{ cursor: 'pointer' }}
                      title="Insert Figure (Typst #figure(image(...)), or drag/paste into editor)"
                    >
                      <ImageIcon size={13} />
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void insertImageFile(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Insert Page Break (Typst #pagebreak())"
                      onClick={() => applyFormat('\n\n#pagebreak()\n\n', '', '')}
                    >
                      Page Break
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Undo (Cmd/Ctrl+Z)"
                      disabled={undoStackRef.current.length === 0}
                      onClick={handleUndo}
                    >
                      <Undo2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Redo (Cmd/Ctrl+Shift+Z)"
                      disabled={redoStackRef.current.length === 0}
                      onClick={handleRedo}
                    >
                      <Redo2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Find & Replace (Cmd/Ctrl+F)"
                      onClick={() => {
                        setFindOpen((v) => {
                          const next = !v;
                          if (next) window.setTimeout(() => findInputRef.current?.focus(), 0);
                          return next;
                        });
                      }}
                    >
                      <Search size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost mono"
                      style={{ fontSize: 11.5 }}
                      title="Insert Footnote (Typst #footnote[...])"
                      onClick={() => {
                        const nextNum = (draftContent.match(/\[\^\d+\]/g)?.length ?? 0) + 1;
                        void applyFormat(
                          `[^${nextNum}]`,
                          `\n\n[^${nextNum}]: Footnote explanation.`,
                          ''
                        );
                      }}
                    >
                      [^1]
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => setQuickOpen((v) => !v)}
                    >
                      <BookMarked size={14} />
                      Cite
                    </button>
                  </div>
                </div>

                {findOpen && (
                  <div
                    className="card row"
                    style={{ background: 'var(--bg-page)', padding: '8px 10px', gap: 6 }}
                  >
                    <input
                      ref={findInputRef}
                      className="input"
                      style={{ flex: 1, minWidth: 140 }}
                      placeholder="Find in section..."
                      value={findQuery}
                      onChange={(e) => setFindQuery(e.target.value)}
                    />
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 140 }}
                      placeholder="Replace with..."
                      value={replaceQuery}
                      onChange={(e) => setReplaceQuery(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!findQuery}
                      onClick={() => {
                        if (!activeSection || !findQuery) return;
                        const idx = draftContent.indexOf(findQuery);
                        if (idx === -1) return;
                        pushUndo(draftContent);
                        const next =
                          draftContent.slice(0, idx) +
                          replaceQuery +
                          draftContent.slice(idx + findQuery.length);
                        setDraftContent(next);
                        flushSave(activeSection.id, next, draftTitle);
                      }}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!findQuery}
                      onClick={() => {
                        if (!activeSection || !findQuery || !draftContent.includes(findQuery)) return;
                        pushUndo(draftContent);
                        const next = draftContent.split(findQuery).join(replaceQuery);
                        setDraftContent(next);
                        flushSave(activeSection.id, next, draftTitle);
                      }}
                    >
                      Replace All
                    </button>
                  </div>
                )}

                {quickOpen && (
                  <div
                    className="card stack"
                    style={{ background: 'var(--bg-page)', borderColor: 'var(--accent)' }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div style={{ position: 'relative', flex: 1 }}>
                        <Search
                          size={14}
                          style={{
                            position: 'absolute',
                            left: 10,
                            top: 10,
                            color: 'var(--text-muted)'
                          }}
                        />
                        <input
                          className="input"
                          style={{ paddingLeft: 30, width: '100%' }}
                          autoFocus
                          placeholder="Search notes, concepts, authors, or titles..."
                          value={quickQuery}
                          onChange={(e) => setQuickQuery(e.target.value)}
                        />
                      </div>
                      <div className="row" style={{ gap: 8, width: '100%', flexWrap: 'wrap' }}>
                      <select
                        className="select"
                        style={{ flex: 1, minWidth: 165 }}
                        value={citationPlacement}
                        onChange={(e) => setCitationPlacement(e.target.value as CitationPlacement)}
                      >
                        <option value="parenthetical">Parenthetical [@key]</option>
                        <option value="narrative">Narrative (Author, yr)</option>
                      </select>
                      <select
                        className="select"
                        style={{ flex: 1, minWidth: 175 }}
                        value={citeIncludeText}
                        onChange={(e) =>
                          setCiteIncludeText(e.target.value as 'ref_only' | 'with_quote')
                        }
                        title="Choose whether to insert only the reference or include the direct quote text"
                      >
                        <option value="ref_only">Reference only</option>
                        <option value="with_quote">Direct quote + reference</option>
                      </select>
                      </div>
                    </div>
                    <div className="stack" style={{ maxHeight: 200, overflowY: 'auto', gap: 6 }}>
                      {quickMatches.map((m, idx) => (
                        <button
                          key={`${m.reference.id}_${m.noteCard?.id ?? 'ref'}_${idx}`}
                          onClick={() => handleInsertCitation(m)}
                          className="card"
                          style={{
                            textAlign: 'left',
                            cursor: 'pointer',
                            padding: 9,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4
                          }}
                        >
                          <div className="row" style={{ justifyContent: 'space-between' }}>
                            <span className="badge badge-accent">
                              {m.kind === 'note_card' ? 'Note' : 'Reference'}
                            </span>
                            <span className="mono">{m.citationMarker}</span>
                          </div>
                          <span style={{ fontSize: 13 }}>{m.preview}</span>
                        </button>
                      ))}
                      {quickMatches.length === 0 && (
                        <span className="topbar-meta">
                          No matching references or notes found in library.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div
                  className={viewMode === 'split' ? 'grid-2' : ''}
                  style={{ alignItems: 'stretch' }}
                >
                  <div
                    style={{ position: 'relative' }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingImage(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.dataTransfer) {
                        e.dataTransfer.dropEffect = 'copy';
                      }
                      setIsDraggingImage(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDraggingImage(false);
                      }
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingImage(false);
                      const files = Array.from(e.dataTransfer?.files ?? []).filter(
                        (f) =>
                          f.type.startsWith('image/') ||
                          /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(f.name)
                      );
                      if (files.length === 0) return;
                      for (const file of files) {
                        await insertImageFile(file);
                      }
                    }}
                  >
                    {isDraggingImage && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          zIndex: 15,
                          background: 'var(--accent-soft)',
                          border: '2px dashed var(--accent)',
                          borderRadius: 'var(--radius-sm)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 600,
                          color: 'var(--accent-hover)',
                          pointerEvents: 'none'
                        }}
                      >
                        Drop image here to insert Figure
                      </div>
                    )}
                    <textarea
                      ref={textareaRef}
                      className="textarea"
                      style={{
                        minHeight: 340,
                        height: 'calc(100vh - 340px)',
                        lineHeight: 1.75,
                        padding: 16,
                        fontSize: editorFontSize
                      }}
                      placeholder="Write in Markdown + LaTeX ($...$). Type [ or @ to cite, or paste/drop images..."
                      value={draftContent}
                      onChange={(e) => handleEditorChange(e.target.value, e.target.selectionStart)}
                      onPaste={(e) => {
                        const items = Array.from(e.clipboardData?.items ?? []);
                        const imgItem = items.find((it) => it.type.startsWith('image/'));
                        const file =
                          imgItem?.getAsFile() ??
                          Array.from(e.clipboardData?.files ?? []).find((f) =>
                            f.type.startsWith('image/')
                          );
                        if (file) {
                          e.preventDefault();
                          void insertImageFile(file);
                        }
                      }}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
                          e.preventDefault();
                          if (e.shiftKey) handleRedo();
                          else handleUndo();
                          return;
                        }
                        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
                          e.preventDefault();
                          setFindOpen((v) => {
                            const next = !v;
                            if (next) window.setTimeout(() => findInputRef.current?.focus(), 0);
                            return next;
                          });
                          return;
                        }
                        if (!bracketTrigger || bracketMatches.length === 0) return;
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setBracketIndex((i) => (i + 1) % bracketMatches.length);
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setBracketIndex(
                            (i) => (i - 1 + bracketMatches.length) % bracketMatches.length
                          );
                        } else if (e.key === 'Enter' || e.key === 'Tab') {
                          const chosen = bracketMatches[bracketIndex];
                          if (chosen) {
                            e.preventDefault();
                            handleInsertCitation(chosen, bracketTrigger.start);
                          }
                        } else if (e.key === 'Escape') {
                          setBracketTrigger(null);
                        }
                      }}
                    />

                    {bracketTrigger && (
                      <div
                        className="card stack"
                        style={{
                          position: 'absolute',
                          left: 12,
                          right: 12,
                          bottom: 12,
                          maxHeight: 230,
                          overflowY: 'auto',
                          gap: 4,
                          zIndex: 20,
                          borderColor: 'var(--accent)',
                          boxShadow: '0 12px 30px rgba(0,0,0,0.22)'
                        }}
                      >
                        <div className="row" style={{ justifyContent: 'space-between' }}>
                          <span className="topbar-meta">
                            Suggestions for{' '}
                            <span className="mono">{bracketTrigger.query || '['}</span> (↑↓ Enter)
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setBracketTrigger(null)}
                          >
                            Esc
                          </button>
                        </div>
                        {bracketMatches.map((m, idx) => (
                          <button
                            key={`${m.reference.id}_${m.noteCard?.id ?? 'ref'}_b_${idx}`}
                            ref={(el) => {
                              if (idx === bracketIndex && el) {
                                el.scrollIntoView({ block: 'nearest' });
                              }
                            }}
                            type="button"
                            onClick={() => handleInsertCitation(m, bracketTrigger.start)}
                            style={{
                              textAlign: 'left',
                              padding: '8px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--border)',
                              background:
                                idx === bracketIndex ? 'var(--accent-soft)' : 'var(--bg-surface)',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              gap: 10
                            }}
                          >
                            <span style={{ fontSize: 13 }}>
                              <strong>{m.kind === 'note_card' ? 'Note:' : 'Ref:'}</strong>{' '}
                              {m.preview.slice(0, 80)}
                              {m.preview.length > 80 ? '…' : ''}
                            </span>
                            <span className="mono">{m.citationMarker}</span>
                          </button>
                        ))}
                        {bracketMatches.length === 0 && (
                          <span className="topbar-meta">No matching notes or references.</span>
                        )}
                      </div>
                    )}
                  </div>

                  {viewMode === 'split' && (
                    <div
                      className="card stack"
                      style={{
                        minHeight: 'calc(100vh - 300px)',
                        maxHeight: 'calc(100vh - 300px)',
                        background: 'var(--bg-page)',
                        padding: 18,
                        overflowY: 'auto'
                      }}
                    >
                      <strong style={{ fontSize: 13, color: 'var(--accent-hover)' }}>
                        Live Preview ({citationStyle.toUpperCase()})
                      </strong>
                      <MarkdownLatexPreview
                        text={resolveMediaCrossReferences(
                          renderTextWithCitationStyle(
                            deferredDraftContent,
                            project.references,
                            citationStyle,
                            fullDocumentNumericOrder
                          ),
                          mediaLists,
                          citationStyle
                        )}
                        citationStyle={citationStyle}
                        figureOffset={sectionMediaOffsets.get(activeSection.id)?.figureOffset ?? 0}
                        tableOffset={sectionMediaOffsets.get(activeSection.id)?.tableOffset ?? 0}
                        emptyText="Empty section."
                      />

                      <hr
                        style={{ border: 'none', borderTop: '1px solid var(--border)', width: '100%' }}
                      />
                      <strong style={{ fontSize: 13 }}>
                        Section {styleMeta.bibliographyHeading} ({activeSectionRefs.length})
                      </strong>
                      <span className="topbar-meta" style={{ fontSize: 11.5 }}>
                        Preview of this section only; full bibliography appears in Full Paper &amp; Export.
                      </span>
                      {activeSectionRefs.length > 0 ? (
                        activeSectionRefs.map((entry, idx) => (
                          <span key={idx} style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                            {entry}
                          </span>
                        ))
                      ) : (
                        <span className="topbar-meta">No citations in this section.</span>
                      )}
                    </div>
                  )}
                </div>

                {viewMode === 'edit' && activeSectionRefs.length > 0 && (
                  <div className="card stack" style={{ gap: 5, background: 'var(--bg-page)', padding: 12 }}>
                    <strong style={{ fontSize: 12 }}>
                      Section References ({citationStyle.toUpperCase()})
                    </strong>
                    {activeSectionRefs.map((entry, idx) => (
                      <span key={idx} style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {entry}
                      </span>
                    ))}
                  </div>
                )}

                <div className="row" style={{ justifyContent: 'space-between' }}>
                  {showWordCount ? (
                    <div className="row" style={{ gap: 10 }}>
                      <span className="topbar-meta">
                        {wordCount} words{activeSection.wordTarget ? ` / ${activeSection.wordTarget}` : ''} • Total: {totalProjectWords} words • {draftContent.length} chars
                      </span>
                      {activeSection.wordTarget && wordCount >= activeSection.wordTarget && (
                        <span className="badge badge-success" style={{ fontSize: 11 }}>
                          Goal reached
                        </span>
                      )}
                      {onUpdateSectionWordTarget && (
                        <input
                          type="number"
                          min={0}
                          step={50}
                          className="input"
                          style={{ width: 92, padding: '2px 6px', fontSize: 11.5 }}
                          placeholder="Goal..."
                          title="Section word target"
                          value={activeSection.wordTarget ?? ''}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10);
                            void onUpdateSectionWordTarget(
                              activeSection.id,
                              Number.isFinite(val) && val > 0 ? val : undefined
                            );
                          }}
                        />
                      )}
                      <span
                        className="badge"
                        style={{
                          fontSize: 11,
                          background: saveStatus === 'saving' ? 'var(--warning-soft)' : 'var(--success-soft)',
                          color: saveStatus === 'saving' ? 'var(--warning)' : 'var(--success)'
                        }}
                      >
                        {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
                      </span>
                    </div>
                  ) : (
                    <span className="topbar-meta">
                      {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
                    </span>
                  )}
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        flushPendingSave();
                        void onSaveRevision(activeSection.id);
                      }}
                    >
                      <History size={13} />
                      Save Snapshot
                    </button>
                    {(activeSection.revisions?.length ?? 0) > 0 && (
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => setShowHistory((v) => !v)}
                      >
                        History ({activeSection.revisions?.length ?? 0})
                      </button>
                    )}
                  </div>
                </div>

                {showHistory && (activeSection.revisions?.length ?? 0) > 0 && (
                  <div className="card stack" style={{ gap: 6, background: 'var(--bg-page)' }}>
                    {(activeSection.revisions ?? []).slice(0, 5).map((rev) => (
                      <div key={rev.id} className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="topbar-meta">
                          {new Date(rev.savedAt).toLocaleTimeString('en-US')}
                        </span>
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            clearPendingDebounce();
                            pushUndo(draftContent);
                            void onRestoreRevision(activeSection.id, rev.id);
                          }}
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span className="topbar-meta">Create a section to start writing.</span>
            )}
          </div>

          {!focusMode && (
            <div className="stack">
              <div className="card stack" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13 }}>
                  Linked Sources ({activeSection?.links.length ?? 0})
                </strong>
                {activeSection && activeSection.links.length > 0 ? (
                  activeSection.links.map((link) => {
                    const ref = refById.get(link.referenceId);
                    const card = link.noteCardId ? cardById.get(link.noteCardId) : undefined;
                    return (
                      <div
                        key={link.id}
                        style={{
                          padding: 9,
                          borderRadius: 8,
                          background: 'var(--bg-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4
                        }}
                      >
                        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 6 }}>
                          <span
                            className="mono"
                            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
                          >
                            @{ref?.citeKey ?? 'source'}
                          </span>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ padding: '2px 5px', flexShrink: 0 }}
                            title="Unlink source and remove its citation markers from this section"
                            onClick={() => void handleUnlinkSource(link.id)}
                          >
                            <Unlink size={12} />
                          </button>
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {card
                            ? `${card.content.slice(0, 95)}${card.content.length > 95 ? '…' : ''}`
                            : ref?.title}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <span className="topbar-meta">
                    No linked notes yet. Type <span className="mono">[</span> or{' '}
                    <span className="mono">@</span> in the editor to cite.
                  </span>
                )}
              </div>

              {coherenceFindings.length > 0 && (
                <div className="card stack" style={{ gap: 6 }}>
                  <strong style={{ fontSize: 13 }}>Writing Checks</strong>
                  {coherenceFindings.map((f, idx) => (
                    <div
                      key={idx}
                      className={`alert ${f.severity === 'warning' ? 'alert-warning' : ''}`}
                      style={{ padding: 8, fontSize: 12 }}
                    >
                      {f.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
