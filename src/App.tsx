import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  Download,
  FileText,
  FolderPlus,
  Globe,
  HelpCircle,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  Trash2
} from 'lucide-react';
import type { ProjectTemplateKind } from './domain/entities/types';
import { formatInlineCitation } from './domain/search/search';
import { listDesktopWorkspacePdfs } from './data/adapters/desktopBridge';
import { listStoredPdfReferenceIds } from './data/adapters/pdfStorage';
import { useProjectStore } from './ui/state/useProjectStore';
import { useAppSettings } from './ui/state/useAppSettings';
import { LibraryView } from './ui/library/LibraryView';
import { DiscoverView } from './ui/discover/DiscoverView';
import { NotesView } from './ui/notes/NotesView';
import { PdfReaderView } from './ui/reader/PdfReaderView';
import { KnowledgeGraphView } from './ui/graph/KnowledgeGraphView';
import { SectionEditorView } from './ui/editor/SectionEditorView';
import { ExportModal } from './ui/layout/ExportModal';
import { GuidedTourModal } from './ui/layout/GuidedTourModal';
import { tr } from './ui/i18n/tr';
import { OnboardingModal } from './ui/layout/OnboardingModal';
import { SettingsModal } from './ui/layout/SettingsModal';
import { ShortcutsModal } from './ui/layout/ShortcutsModal';
import { TramaLogo } from './ui/layout/TramaLogo';
import { CommandPalette, type CommandItem } from './ui/layout/CommandPalette';

type TabKey = 'discover' | 'library' | 'notes' | 'reader' | 'graph' | 'editor';
type ThemeMode = 'light' | 'dark';

export function App() {
  const {
    project,
    workspaces,
    loading,
    loadError,
    reloadWorkspace,
    addReference,
    addReferencesBatch,
    updateReference,
    mergeDuplicateReferences,
    restoreReferenceSnapshot,
    addExistingReference,
    importBibTeX,
    removeReference,
    addNoteCard,
    addNoteCardAndCiteInSection,
    citeExistingCardInSection,
    updateNoteCard,
    removeNoteCard,
    addSection,
    removeSection,
    updateSectionWordTarget,
    updateSectionContent,
    reorderSection,
    linkCitationToSection,
    unlinkCitationFromSection,
    addNoteRelation,
    addSectionFromGraph,
    saveSectionRevision,
    restoreSectionRevision,
    createWorkspace,
    importLaTeX,
    loadSampleWorkspace,
    switchWorkspace,
    deleteWorkspace,
    importObsidianFiles,
    importJsonBackup,
    resetToSeed,
    updateProjectMetadata
  } = useProjectStore();

  const [activeTab, setActiveTab] = useState<TabKey>('library');
  const [noteRefFilter, setNoteRefFilter] = useState<string>('');
  const [readerRefId, setReaderRefId] = useState<string>('');
  const [readerInitialPage, setReaderInitialPage] = useState<number | undefined>(undefined);
  const [editorInitialSectionId, setEditorInitialSectionId] = useState<string | undefined>(undefined);
  const [storedPdfRefIds, setStoredPdfRefIds] = useState<Set<string>>(new Set());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('trama.theme') === 'dark' ? 'dark' : 'light';
    }
    return 'light';
  });

  const { settings, updateSettings, resetSettings } = useAppSettings();
  const lang = settings.general.language;
  const [exportOpen, setExportOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return !window.localStorage.getItem('trama.tour.seen');
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectTemplate, setNewProjectTemplate] = useState<ProjectTemplateKind>('imrad');
  const [newProjectError, setNewProjectError] = useState('');
  const [projectToDelete, setProjectToDelete] = useState<{ id: string; title: string } | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('trama:onboarded:v1') !== 'true';
    }
    return false;
  });

  function closeOnboarding() {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('trama:onboarded:v1', 'true');
    }
    setOnboardingOpen(false);
  }

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('trama.theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    async function syncStoredPdfs() {
      const ids = new Set<string>(await listStoredPdfReferenceIds().catch(() => []));
      if (project) {
        const diskPdfs = await listDesktopWorkspacePdfs();
        const diskLower = new Set(diskPdfs.map((n) => n.toLowerCase()));
        for (const ref of project.references) {
          const byKey = `${ref.citeKey}.pdf`.toLowerCase();
          const byTitle = `${ref.title.replace(/[?:/\\*<>|"]/g, '').trim()}.pdf`.toLowerCase();
          if (diskLower.has(byKey) || diskLower.has(byTitle)) {
            ids.add(ref.id);
          }
        }
      }
      setStoredPdfRefIds(ids);
    }
    void syncStoredPdfs();
  }, [project?.id, project?.references.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (projectToDelete) setProjectToDelete(null);
        else if (newProjectOpen) setNewProjectOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newProjectOpen, projectToDelete]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const commands = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'nav_discover', label: 'Go to Discover', category: 'Navigation', onSelect: () => setActiveTab('discover') },
      { id: 'nav_lib', label: 'Go to Library', category: 'Navigation', onSelect: () => setActiveTab('library') },
      { id: 'nav_notes', label: 'Go to Atomic Notes', category: 'Navigation', onSelect: () => setActiveTab('notes') },
      { id: 'nav_pdf', label: 'Go to PDF Reader', category: 'Navigation', onSelect: () => setActiveTab('reader') },
      { id: 'nav_graph', label: 'Go to Knowledge Graph', category: 'Navigation', onSelect: () => setActiveTab('graph') },
      { id: 'nav_editor', label: 'Go to Manuscript Editor', category: 'Navigation', onSelect: () => setActiveTab('editor') },
      { id: 'act_theme', label: 'Toggle Light / Dark Theme', category: 'Appearance', onSelect: toggleTheme },
      { id: 'act_settings', label: 'Open General Settings', category: 'Settings', onSelect: () => setSettingsOpen(true) },
      { id: 'act_shortcuts', label: 'Keyboard Shortcuts & Syntax Guide', category: 'Help', onSelect: () => setShortcutsOpen(true) },
      { id: 'act_export', label: 'Open Export & Backup', category: 'Action', onSelect: () => setExportOpen(true) },
      { id: 'act_tour', label: 'Open Guided Tour', category: 'Action', onSelect: () => setTourOpen(true) },
      { id: 'act_new_proj', label: 'New Research Project', category: 'Project', onSelect: () => setNewProjectOpen(true) }
    ];
    if (!project) return base;
    const refItems: CommandItem[] = project.references.map((r) => ({
      id: `ref_${r.id}`,
      label: `@${r.citeKey} — ${r.title} (${r.year})`,
      category: 'Reference',
      onSelect: () => {
        setNoteRefFilter(r.id);
        setActiveTab('library');
      }
    }));
    const noteItems: CommandItem[] = project.noteCards.map((c) => ({
      id: `note_${c.id}`,
      label: `${c.content.slice(0, 72)}${c.content.length > 72 ? '…' : ''} ${c.concepts.map((t) => `#${t}`).join(' ')}`,
      category: 'Atomic Note',
      onSelect: () => {
        setNoteRefFilter(c.referenceId);
        setActiveTab('notes');
      }
    }));
    const secItems: CommandItem[] = project.sections.map((s) => ({
      id: `sec_${s.id}`,
      label: s.title,
      category: 'Section',
      onSelect: () => {
        setEditorInitialSectionId(s.id);
        setActiveTab('editor');
      }
    }));
    return [...base, ...refItems, ...noteItems, ...secItems];
  }, [project]);

  const noteCountByRef = useMemo(() => {
    const map = new Map<string, number>();
    if (!project) return map;
    for (const card of project.noteCards) {
      map.set(card.referenceId, (map.get(card.referenceId) ?? 0) + 1);
    }
    return map;
  }, [project]);

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
        Loading workspace...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="stack" style={{ padding: 40, maxWidth: 460, margin: '60px auto', textAlign: 'center', alignItems: 'center' }}>
        <div className="alert alert-error" style={{ width: '100%' }}>
          {loadError ?? 'Unable to load workspace.'}
        </div>
        <button className="btn btn-primary" onClick={() => void reloadWorkspace()}>
          Retry Loading Workspace
        </button>
      </div>
    );
  }

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <div
          className="brand"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: sidebarCollapsed ? 'center' : 'space-between',
            width: '100%',
            padding: sidebarCollapsed ? 0 : '0 4px'
          }}
        >
          {!sidebarCollapsed && (
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap', minWidth: 0 }}>
              <TramaLogo size={28} />
              <div style={{ minWidth: 0 }}>
                <h1 className="brand-title" style={{ fontSize: 20, lineHeight: 1.1 }}>
                  Trama
                </h1>
                <p className="brand-subtitle">Research & Writing</p>
              </div>
            </div>
          )}
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav className="nav-list" style={{ width: '100%' }}>
          <button
            data-tour-id="discover"
            className={`nav-item ${activeTab === 'discover' ? 'active' : ''}`}
            onClick={() => setActiveTab('discover')}
            title={tr(lang, 'nav.discover')}
          >
            <span className="nav-item-left">
              <Globe size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.discover')}
            </span>
          </button>

          <button
            data-tour-id="library"
            className={`nav-item ${activeTab === 'library' ? 'active' : ''}`}
            onClick={() => setActiveTab('library')}
            title={tr(lang, 'nav.library')}
          >
            <span className="nav-item-left">
              <BookOpen size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.library')}
            </span>
            {!sidebarCollapsed && <span className="nav-count">{project.references.length}</span>}
          </button>

          <button
            data-tour-id="notes"
            className={`nav-item ${activeTab === 'notes' ? 'active' : ''}`}
            onClick={() => {
              setNoteRefFilter('');
              setActiveTab('notes');
            }}
            title={tr(lang, 'nav.notes')}
          >
            <span className="nav-item-left">
              <StickyNote size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.notes')}
            </span>
            {!sidebarCollapsed && <span className="nav-count">{project.noteCards.length}</span>}
          </button>

          <button
            data-tour-id="reader"
            className={`nav-item ${activeTab === 'reader' ? 'active' : ''}`}
            onClick={() => setActiveTab('reader')}
            title={tr(lang, 'nav.reader')}
          >
            <span className="nav-item-left">
              <BookOpenCheck size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.reader')}
            </span>
          </button>

          <button
            data-tour-id="graph"
            className={`nav-item ${activeTab === 'graph' ? 'active' : ''}`}
            onClick={() => setActiveTab('graph')}
            title={tr(lang, 'nav.graph')}
          >
            <span className="nav-item-left">
              <Network size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.graph')}
            </span>
          </button>

          <button
            data-tour-id="editor"
            className={`nav-item ${activeTab === 'editor' ? 'active' : ''}`}
            onClick={() => setActiveTab('editor')}
            title={tr(lang, 'nav.editor')}
          >
            <span className="nav-item-left">
              <FileText size={17} />
              {!sidebarCollapsed && tr(lang, 'nav.editor')}
            </span>
            {!sidebarCollapsed && <span className="nav-count">{project.sections.length}</span>}
          </button>
        </nav>

        <div className="sidebar-footer" style={{ width: '100%' }}>
          {!sidebarCollapsed && workspaces.length > 1 && (
            <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              <select
                className="select"
                style={{ flex: 1, minWidth: 0 }}
                value={project.id}
                onChange={(e) => switchWorkspace(e.target.value)}
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ flexShrink: 0, color: 'var(--danger)' }}
                title="Delete current project"
                aria-label="Delete current project"
                onClick={() => {
                  if (workspaces.length <= 1) return;
                  setProjectToDelete({ id: project.id, title: project.title });
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}

          <button
            className="btn btn-sm"
            onClick={() => setPaletteOpen(true)}
            title="Search / Commands (Cmd/Ctrl + K)"
            style={
              sidebarCollapsed
                ? { justifyContent: 'center', width: '100%' }
                : { justifyContent: 'space-between', width: '100%', color: 'var(--text-muted)' }
            }
          >
            <span className="row" style={{ gap: 6 }}>
              <Search size={14} />
              {!sidebarCollapsed && 'Search...'}
            </span>
            {!sidebarCollapsed && <span className="mono">⌘K</span>}
          </button>

          <div
            className="row"
            style={{
              gap: 6,
              flexDirection: sidebarCollapsed ? 'column' : 'row',
              width: '100%'
            }}
          >
            <button
              className="btn btn-sm"
              onClick={() => setNewProjectOpen(true)}
              title="New project"
              style={sidebarCollapsed ? { justifyContent: 'center', width: '100%' } : { flex: 1 }}
            >
              <FolderPlus size={14} />
              {!sidebarCollapsed && 'New'}
            </button>

            <button
              className="btn btn-sm"
              onClick={() => setExportOpen(true)}
              title="Export & Backup"
              style={sidebarCollapsed ? { justifyContent: 'center', width: '100%' } : { flex: 1 }}
            >
              <Download size={14} />
              {!sidebarCollapsed && 'Export'}
            </button>
          </div>

          <div
            className="row"
            style={{
              justifyContent: sidebarCollapsed ? 'center' : 'space-between',
              flexDirection: sidebarCollapsed ? 'column' : 'row',
              gap: 4,
              paddingTop: 4,
              borderTop: '1px solid var(--border-subtle)',
              width: '100%'
            }}
          >
            <button
              className="btn btn-sm btn-ghost"
              onClick={toggleTheme}
              title={theme === 'light' ? 'Switch to Dark mode' : 'Switch to Light mode'}
              aria-label={theme === 'light' ? 'Switch to Dark mode' : 'Switch to Light mode'}
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setSettingsOpen(true)}
              title="General Settings (⌘,)"
              aria-label="General Settings"
            >
              <Settings size={14} />
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setShortcutsOpen(true)}
              title="Shortcuts & Syntax Guide"
              aria-label="Shortcuts & Syntax Guide"
            >
              <HelpCircle size={14} />
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setOnboardingOpen(true)}
              title="Initial Setup"
              aria-label="Initial Setup"
            >
              <Sparkles size={14} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <main className="content-scroll">
          {activeTab === 'discover' && (
            <DiscoverView
              references={project.references}
              onAddExistingReference={addExistingReference}
              onPdfAttached={(refId) =>
                setStoredPdfRefIds((prev) => new Set(prev).add(refId))
              }
              onOpenLibrary={() => setActiveTab('library')}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              projectId={project.id}
              references={project.references}
              noteCards={project.noteCards}
              sections={project.sections}
              noteCountByRef={noteCountByRef}
              storedPdfRefIds={storedPdfRefIds}
              onAddReference={addReference}
              onUpdateReference={updateReference}
              onMergeDuplicates={mergeDuplicateReferences}
              onRestoreReferenceSnapshot={restoreReferenceSnapshot}
              onAddExistingReference={addExistingReference}
              onAddExistingReferencesBatch={async (refs) => {
                await addReferencesBatch(refs);
              }}
              onImportBibTeX={importBibTeX}
              onRemoveReference={removeReference}
              onOpenNotesForRef={(refId) => {
                setNoteRefFilter(refId);
                setActiveTab('notes');
              }}
              onOpenReaderForRef={(refId) => {
                setReaderRefId(refId);
                setReaderInitialPage(undefined);
                setActiveTab('reader');
              }}
              onOpenSectionInEditor={(sectionId) => {
                setEditorInitialSectionId(sectionId);
                setActiveTab('editor');
              }}
              onPdfAttached={(refId) =>
                setStoredPdfRefIds((prev) => new Set(prev).add(refId))
              }
            />
          )}

          {activeTab === 'notes' && (
            <NotesView
              references={project.references}
              noteCards={project.noteCards}
              sections={project.sections}
              initialRefFilter={noteRefFilter}
              onAddNoteCard={addNoteCard}
              onUpdateNoteCard={updateNoteCard}
              onRemoveNoteCard={removeNoteCard}
              onImportObsidian={importObsidianFiles}
              onOpenPdfPage={(refId, page) => {
                setReaderRefId(refId);
                setReaderInitialPage(page);
                setActiveTab('reader');
              }}
              onOpenSectionInEditor={(sectionId) => {
                setEditorInitialSectionId(sectionId);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'reader' && (
            <PdfReaderView
              references={project.references}
              noteCards={project.noteCards}
              sections={project.sections}
              initialRefId={readerRefId}
              initialPage={readerInitialPage}
              onAddNoteCard={addNoteCard}
              onRemoveNoteCard={removeNoteCard}
              onSaveAndCiteInSection={async (input, sectionId) => {
                const ref = project.references.find((r) => r.id === input.referenceId);
                if (!ref) return;
                const marker = formatInlineCitation(ref, input.location);
                await addNoteCardAndCiteInSection(input, sectionId, marker);
                setEditorInitialSectionId(sectionId);
              }}
              onCiteExistingCardInSection={async (card, sectionId) => {
                const ref = project.references.find((r) => r.id === card.referenceId);
                if (!ref) return;
                const marker = formatInlineCitation(ref, card.location);
                await citeExistingCardInSection(card, sectionId, marker);
                setEditorInitialSectionId(sectionId);
              }}
              onPdfAttached={(refId) =>
                setStoredPdfRefIds((prev) => new Set(prev).add(refId))
              }
              onGoToEditor={() => setActiveTab('editor')}
            />
          )}

          {activeTab === 'graph' && (
            <KnowledgeGraphView
              project={project}
              onAddNoteRelation={addNoteRelation}
              onCreateSectionFromGraph={async (title, cardIds) => {
                const newSecId = await addSectionFromGraph(title, cardIds);
                if (newSecId) setEditorInitialSectionId(newSecId);
                setActiveTab('editor');
              }}
              onInsertNotesIntoSection={async (sectionId, cardIds) => {
                const sec = project.sections.find((s) => s.id === sectionId);
                if (!sec) return;
                const refById = new Map(project.references.map((r) => [r.id, r]));
                const bullets = cardIds
                  .map((id) => project.noteCards.find((c) => c.id === id))
                  .filter((c): c is NonNullable<typeof c> => Boolean(c))
                  .map((c) => {
                    const ref = refById.get(c.referenceId);
                    const marker = ref
                      ? ` [@${ref.citeKey}${c.location ? `, ${c.location}` : ''}]`
                      : '';
                    return `- ${c.content}${marker}`;
                  });
                if (bullets.length === 0) return;
                const nextContent = sec.content.trim()
                  ? `${sec.content.trimEnd()}\n\n${bullets.join('\n')}`
                  : bullets.join('\n');
                await updateSectionContent(sectionId, nextContent, sec.title);
                setEditorInitialSectionId(sectionId);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'editor' && (
            <SectionEditorView
              project={project}
              initialSectionId={editorInitialSectionId}
              defaultCitationStyle={settings.defaultCitationStyle}
              defaultCitationPlacement={settings.defaultCitationPlacement}
              defaultViewMode={settings.defaultEditorViewMode}
              editorFontSize={settings.editorFontSize}
              showWordCount={settings.showWordCount}
              onAddSection={addSection}
              onRemoveSection={removeSection}
              onUpdateSectionWordTarget={updateSectionWordTarget}
              onUpdateSection={updateSectionContent}
              onUpdateProjectMetadata={updateProjectMetadata}
              onImportLaTeX={importLaTeX}
              onReorderSection={reorderSection}
              onLinkCitation={linkCitationToSection}
              onUnlinkCitation={unlinkCitationFromSection}
              onSaveRevision={saveSectionRevision}
              onRestoreRevision={restoreSectionRevision}
            />
          )}
        </main>
      </div>

      {exportOpen && (
        <ExportModal
          project={project}
          defaultCitationStyle={settings.defaultCitationStyle}
          onClose={() => setExportOpen(false)}
          onImportJsonBackup={importJsonBackup}
          onResetToSeed={resetToSeed}
        />
      )}

      {paletteOpen && (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      )}

      {newProjectOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setNewProjectOpen(false)}>
          <div className="modal-panel stack" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>New Research Project</h3>
            <div className="field">
              <label>Project title</label>
              <input
                className="input"
                placeholder="e.g., Open Innovation & Knowledge Graphs"
                value={newProjectTitle}
                onChange={(e) => setNewProjectTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Structure template</label>
              <select
                className="select"
                value={newProjectTemplate}
                onChange={(e) => setNewProjectTemplate(e.target.value as ProjectTemplateKind)}
              >
                <option value="imrad">Research Paper (IMRaD)</option>
                <option value="tcc">Thesis / Monograph</option>
                <option value="revisao_sistematica">Systematic Review</option>
                <option value="projeto_pesquisa">Research Proposal</option>
              </select>
            </div>
            {newProjectError && (
              <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{newProjectError}</div>
            )}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn"
                onClick={() => {
                  setNewProjectError('');
                  setNewProjectOpen(false);
                }}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    setNewProjectError('');
                    await createWorkspace(newProjectTitle || 'New Project', newProjectTemplate);
                    setNewProjectTitle('');
                    setNewProjectOpen(false);
                  } catch (err) {
                    setNewProjectError(
                      err instanceof Error ? err.message : 'Could not create project.'
                    );
                  }
                }}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          theme={theme}
          onToggleTheme={toggleTheme}
          onUpdateSettings={updateSettings}
          onResetSettings={resetSettings}
          onOpenOnboarding={() => setOnboardingOpen(true)}
          onOpenTour={() => setTourOpen(true)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {tourOpen && (
        <GuidedTourModal
          onNavigate={(tab) => setActiveTab(tab)}
          onClose={() => {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem('trama.tour.seen', '1');
            }
            setTourOpen(false);
          }}
        />
      )}

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}

      {onboardingOpen && (
        <OnboardingModal
          theme={theme}
          onToggleTheme={toggleTheme}
          onCreateProject={async (title, template) => {
            await createWorkspace(title, template);
            setActiveTab('editor');
          }}
          onStartWithSample={async (title) => {
            await loadSampleWorkspace(title);
            setActiveTab('library');
          }}
          onOpenObsidianImport={() => setActiveTab('notes')}
          onClose={closeOnboarding}
        />
      )}

      {projectToDelete && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setProjectToDelete(null)}
        >
          <div
            className="modal-panel stack"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0 }}>Delete Research Project</h3>
            <p className="muted" style={{ margin: 0 }}>
              Are you sure you want to delete <strong>{projectToDelete.title}</strong>? This action
              cannot be undone.
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setProjectToDelete(null)}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  const targetId = projectToDelete.id;
                  setProjectToDelete(null);
                  await deleteWorkspace(targetId);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
