import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  FileCode2,
  FolderOpen,
  GitBranch,
  Moon,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  X
} from 'lucide-react';
import {
  getDesktopWorkspacePath,
  isTauriDesktop,
  openDesktopWorkspaceFolder
} from '../../data/adapters/desktopBridge';
import {
  CSL_STYLE_CATALOG,
  type CitationPlacement,
  type CitationStyle
} from '../../domain/citation/citationFormatter';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DefaultEditorViewMode
} from '../state/useAppSettings';
import { tr, type I18nKey } from '../i18n/tr';

interface SettingsModalProps {
  settings: AppSettings;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onOpenOnboarding: () => void;
  onOpenTour?: () => void;
  onClose: () => void;
}

type SettingsSectionId =
  | 'general'
  | 'workspace'
  | 'discovery'
  | 'notes'
  | 'typst'
  | 'mcp'
  | 'diagnostics';

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  keywords: string;
}> = [
  { id: 'general', label: 'Geral', keywords: 'tema idioma zoom atalhos theme language' },
  { id: 'workspace', label: 'Workspace & Arquivos', keywords: 'pasta backup cache thumb-cache' },
  { id: 'discovery', label: 'Descoberta & Biblioteca', keywords: 'openalex arxiv crossref duplicatas citekey' },
  { id: 'notes', label: 'Notas & Grafo', keywords: 'wikilinks gaps notas folder' },
  { id: 'typst', label: 'Editor & Typst/ABNT', keywords: 'abnt apa fonte margem custom managed' },
  { id: 'mcp', label: 'CLI & MCP (Agentes)', keywords: 'cli mcp dry-run escrita agente json-rpc' },
  { id: 'diagnostics', label: 'Diagnóstico', keywords: 'bug relatorio schema cache status' }
];

export function SettingsModal({
  settings,
  theme,
  onToggleTheme,
  onUpdateSettings,
  onResetSettings,
  onOpenOnboarding,
  onOpenTour,
  onClose
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const lang = settings.general.language;
  const t = (key: I18nKey) => tr(lang, key);
  const isDesktop = isTauriDesktop();

  useEffect(() => {
    if (isDesktop) {
      getDesktopWorkspacePath()
        .then((p) => setWorkspacePath(p))
        .catch(() => {});
    }
  }, [isDesktop]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        t(`settings.section.${s.id}` as I18nKey).toLowerCase().includes(q) ||
        s.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery, lang]);

  function resetCurrentSection() {
    switch (activeSection) {
      case 'general':
        onUpdateSettings({
          general: DEFAULT_APP_SETTINGS.general,
          editorFontSize: DEFAULT_APP_SETTINGS.editorFontSize,
          showWordCount: DEFAULT_APP_SETTINGS.showWordCount
        });
        break;
      case 'workspace':
        onUpdateSettings({ workspace: DEFAULT_APP_SETTINGS.workspace });
        break;
      case 'discovery':
        onUpdateSettings({ discovery: DEFAULT_APP_SETTINGS.discovery });
        break;
      case 'notes':
        onUpdateSettings({ notesGraph: DEFAULT_APP_SETTINGS.notesGraph });
        break;
      case 'typst':
        onUpdateSettings({
          defaultCitationStyle: DEFAULT_APP_SETTINGS.defaultCitationStyle,
          defaultCitationPlacement: DEFAULT_APP_SETTINGS.defaultCitationPlacement,
          defaultEditorViewMode: DEFAULT_APP_SETTINGS.defaultEditorViewMode,
          typst: DEFAULT_APP_SETTINGS.typst
        });
        break;
      case 'mcp':
        onUpdateSettings({ mcp: DEFAULT_APP_SETTINGS.mcp });
        break;
      case 'diagnostics':
        onResetSettings();
        break;
    }
  }

  async function handleCopyBugReport() {
    const report = JSON.stringify(
      {
        app: 'Trama',
        runtime: isDesktop ? 'desktop-tauri' : 'browser',
        schemaVersion: settings.schemaVersion,
        theme,
        defaultCitationStyle: settings.defaultCitationStyle,
        typstMode: settings.typst.defaultMode,
        mcpWriteTools: settings.mcp.enableWriteTools,
        mcpRequireDryRun: settings.mcp.requireDryRun,
        timestamp: new Date().toISOString()
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(report);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Clipboard unavailable in headless environments
    }
  }

  const sectionIcon = (id: SettingsSectionId) => {
    switch (id) {
      case 'general':
        return <Settings size={14} />;
      case 'workspace':
        return <FolderOpen size={14} />;
      case 'discovery':
        return <BookOpen size={14} />;
      case 'notes':
        return <GitBranch size={14} />;
      case 'typst':
        return <FileCode2 size={14} />;
      case 'mcp':
        return <Terminal size={14} />;
      case 'diagnostics':
        return <Activity size={14} />;
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-panel"
        style={{
          width: 'min(860px, 100%)',
          maxHeight: '85vh',
          padding: 0,
          display: 'grid',
          gridTemplateColumns: '220px minmax(0, 1fr)',
          overflow: 'hidden'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <aside
          style={{
            background: 'var(--bg-subtle)',
            borderRight: '1px solid var(--border)',
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}
        >
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 9,
                top: 10,
                color: 'var(--text-muted)'
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 28, fontSize: 12.5 }}
              placeholder={t('settings.search')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <nav className="nav-list" style={{ gap: 2 }}>
            {filteredSections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`nav-item ${activeSection === s.id ? 'active' : ''}`}
                style={{ fontSize: 13, padding: '8px 10px' }}
                onClick={() => setActiveSection(s.id)}
              >
                <span className="nav-item-left" style={{ gap: 8 }}>
                  {sectionIcon(s.id)}
                  <span>{t(`settings.section.${s.id}` as I18nKey)}</span>
                </span>
              </button>
            ))}
          </nav>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {onOpenTour && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  onClose();
                  onOpenTour();
                }}
              >
                <Sparkles size={13} />
                {t('settings.guidedTour')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onClose();
                onOpenOnboarding();
              }}
            >
              <Sparkles size={13} />
              {t('settings.setupGuide')}
            </button>
          </div>
        </aside>

        <section
          className="stack"
          style={{
            padding: 20,
            overflowY: 'auto',
            gap: 14,
            background: 'var(--bg-surface)'
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>
              {t(`settings.section.${activeSection}` as I18nKey)}
            </h3>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={resetCurrentSection}>
                <RotateCcw size={13} />
                {t('settings.reset')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onClose}
                aria-label="Close settings"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {activeSection === 'general' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="card row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ fontSize: 13 }}>{t('settings.theme')}</strong>
                  <div className="topbar-meta">{t('settings.themeDesc')}</div>
                </div>
                <button type="button" className="btn btn-sm" onClick={onToggleTheme}>
                  {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
                  {theme === 'light' ? t('settings.themeDark') : t('settings.themeLight')}
                </button>
              </div>
              <div className="field">
                <label>{t('settings.language')}</label>
                <select
                  className="select"
                  value={settings.general.language}
                  onChange={(e) =>
                    onUpdateSettings({
                      general: {
                        ...settings.general,
                        language: e.target.value as AppSettings['general']['language']
                      }
                    })
                  }
                >
                  <option value="en">English</option>
                  <option value="pt-BR">Português (BR)</option>
                  <option value="es">Español</option>
                </select>
              </div>
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={settings.showWordCount}
                  onChange={(e) => onUpdateSettings({ showWordCount: e.target.checked })}
                />
                {t('settings.showWordCount')}
              </label>
            </div>
          )}

          {activeSection === 'workspace' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="card stack" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Pasta do Workspace</strong>
                <div className="topbar-meta mono">
                  {isDesktop
                    ? workspacePath ?? 'Desktop workspace ativo'
                    : 'Modo navegador (IndexedDB / LocalStorage)'}
                </div>
                {isDesktop && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void openDesktopWorkspaceFolder()}
                    >
                      <FolderOpen size={14} />
                      Abrir pasta
                    </button>
                  </div>
                )}
              </div>
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={settings.workspace.autoBackup}
                  onChange={(e) =>
                    onUpdateSettings({
                      workspace: { ...settings.workspace, autoBackup: e.target.checked }
                    })
                  }
                />
                Snapshots/backups automáticos antes de escritas críticas
              </label>
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={settings.workspace.enableThumbCache}
                  onChange={(e) =>
                    onUpdateSettings({
                      workspace: { ...settings.workspace, enableThumbCache: e.target.checked }
                    })
                  }
                />
                Cache de miniaturas em <span className="mono">.trama/thumb-cache/</span>
              </label>
            </div>
          )}

          {activeSection === 'discovery' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="field">
                <label>Fonte primária</label>
                <select
                  className="select"
                  value={settings.discovery.primarySource}
                  onChange={(e) =>
                    onUpdateSettings({
                      discovery: {
                        ...settings.discovery,
                        primarySource: e.target.value as AppSettings['discovery']['primarySource']
                      }
                    })
                  }
                >
                  <option value="openalex">OpenAlex</option>
                  <option value="semantic_scholar">Semantic Scholar</option>
                  <option value="arxiv">arXiv</option>
                  <option value="crossref">Crossref / Unpaywall</option>
                </select>
              </div>
              <div className="field">
                <label>Política de duplicatas</label>
                <select
                  className="select"
                  value={settings.discovery.duplicatePolicy}
                  onChange={(e) =>
                    onUpdateSettings({
                      discovery: {
                        ...settings.discovery,
                        duplicatePolicy: e.target.value as AppSettings['discovery']['duplicatePolicy']
                      }
                    })
                  }
                >
                  <option value="ask">Perguntar antes de mesclar</option>
                  <option value="skip">Ignorar duplicatas</option>
                  <option value="merge">Mesclar automaticamente</option>
                </select>
              </div>
            </div>
          )}

          {activeSection === 'notes' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="field">
                <label>Pasta de notas</label>
                <input
                  className="input mono"
                  value={settings.notesGraph.notesFolder}
                  onChange={(e) =>
                    onUpdateSettings({
                      notesGraph: { ...settings.notesGraph, notesFolder: e.target.value }
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Formato de wikilinks</label>
                <select
                  className="select"
                  value={settings.notesGraph.wikilinkFormat}
                  onChange={(e) =>
                    onUpdateSettings({
                      notesGraph: {
                        ...settings.notesGraph,
                        wikilinkFormat: e.target.value as AppSettings['notesGraph']['wikilinkFormat']
                      }
                    })
                  }
                >
                  <option value="[[Title]]">[[Title]]</option>
                  <option value="[[id|Title]]">[[id|Title]]</option>
                </select>
              </div>
            </div>
          )}

          {activeSection === 'typst' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="field">
                <label>Estilo bibliográfico padrão</label>
                <select
                  className="select"
                  value={settings.defaultCitationStyle}
                  onChange={(e) =>
                    onUpdateSettings({ defaultCitationStyle: e.target.value as CitationStyle })
                  }
                >
                  {CSL_STYLE_CATALOG.map((style) => (
                    <option key={style.id} value={style.id}>
                      {style.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Modo de citação padrão</label>
                <select
                  className="select"
                  value={settings.defaultCitationPlacement}
                  onChange={(e) =>
                    onUpdateSettings({
                      defaultCitationPlacement: e.target.value as CitationPlacement
                    })
                  }
                >
                  <option value="parenthetical">Parenthetical [@key]</option>
                  <option value="narrative">Narrative (Author, yr)</option>
                </select>
              </div>
              <div className="field">
                <label>Modo padrão do Editor</label>
                <select
                  className="select"
                  value={settings.defaultEditorViewMode}
                  onChange={(e) =>
                    onUpdateSettings({
                      defaultEditorViewMode: e.target.value as DefaultEditorViewMode
                    })
                  }
                >
                  <option value="edit">Write</option>
                  <option value="split">Split</option>
                  <option value="full_document">Full Paper</option>
                </select>
              </div>
              <div className="field">
                <label>Modo Typst padrão</label>
                <select
                  className="select"
                  value={settings.typst.defaultMode}
                  onChange={(e) =>
                    onUpdateSettings({
                      typst: {
                        ...settings.typst,
                        defaultMode: e.target.value as AppSettings['typst']['defaultMode']
                      }
                    })
                  }
                >
                  <option value="managed">Managed (Document Setup)</option>
                  <option value="custom">Custom (trama-custom.typ protegido)</option>
                </select>
              </div>
            </div>
          )}

          {activeSection === 'mcp' && (
            <div className="stack" style={{ gap: 12 }}>
              {!isDesktop && (
                <div className="card topbar-meta">
                  Você está no navegador. O <strong>trama-cli</strong> e o servidor{' '}
                  <strong>MCP</strong> operam sobre um workspace em disco (Desktop / Node.js).
                </div>
              )}
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={settings.mcp.enableWriteTools}
                  onChange={(e) =>
                    onUpdateSettings({
                      mcp: { ...settings.mcp, enableWriteTools: e.target.checked }
                    })
                  }
                />
                Habilitar ferramentas MCP de escrita controlada
              </label>
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={settings.mcp.requireDryRun}
                  onChange={(e) =>
                    onUpdateSettings({
                      mcp: { ...settings.mcp, requireDryRun: e.target.checked }
                    })
                  }
                />
                Exigir <span className="mono">--dry-run</span> por padrão em operações de escrita
              </label>
              <div className="card stack" style={{ gap: 4 }}>
                <strong style={{ fontSize: 12.5 }}>Comando de conexão MCP (stdio JSON-RPC)</strong>
                <code className="mono" style={{ fontSize: 11.5 }}>
                  node src/cli/tramaCli.ts mcp serve
                </code>
              </div>
            </div>
          )}

          {activeSection === 'diagnostics' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="card stack" style={{ gap: 6, fontSize: 13 }}>
                <div>
                  Runtime: <strong>{isDesktop ? 'Desktop (Tauri v2)' : 'Navegador'}</strong>
                </div>
                <div>
                  Schema de Settings: <span className="mono">v{settings.schemaVersion}</span>
                </div>
                <div>
                  Cache de miniaturas:{' '}
                  <span className="mono">
                    {settings.workspace.enableThumbCache ? 'habilitado' : 'desabilitado'}
                  </span>
                </div>
              </div>
              <div>
                <p className="topbar-meta" style={{ margin: '0 0 8px' }}>
                  {t('settings.privacyNote')}
                </p>
                <pre
                  className="card mono"
                  style={{ margin: '0 0 10px', fontSize: 11.5, overflowX: 'auto' }}
                >
                  {JSON.stringify(
                    {
                      app: 'Trama',
                      runtime: isDesktop ? 'desktop-tauri' : 'browser',
                      schemaVersion: settings.schemaVersion,
                      theme,
                      defaultCitationStyle: settings.defaultCitationStyle,
                      typstMode: settings.typst.defaultMode,
                      mcpWriteTools: settings.mcp.enableWriteTools,
                      mcpRequireDryRun: settings.mcp.requireDryRun
                    },
                    null,
                    2
                  )}
                </pre>
                <button type="button" className="btn btn-sm" onClick={() => void handleCopyBugReport()}>
                  {copiedReport ? t('settings.copiedReport') : t('settings.copyBugReport')}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
