import { useEffect, useState } from 'react';
import { FolderOpen, Moon, RotateCcw, Settings, Sparkles, Sun, X } from 'lucide-react';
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
import type { AppSettings, DefaultEditorViewMode } from '../state/useAppSettings';

interface SettingsModalProps {
  settings: AppSettings;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onOpenOnboarding: () => void;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  theme,
  onToggleTheme,
  onUpdateSettings,
  onResetSettings,
  onOpenOnboarding,
  onClose
}: SettingsModalProps) {
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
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

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-panel stack"
        style={{ width: 'min(600px, 100%)', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Settings size={18} />
            <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>General Settings</h3>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        {/* Appearance & Editor */}
        <div className="card stack" style={{ background: 'var(--bg-page)', gap: 12 }}>
          <strong style={{ fontSize: 13 }}>Appearance & Editor</strong>

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 500 }}>Color Theme</div>
              <span className="topbar-meta">Switch between paper Light and Dark workspace.</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={onToggleTheme}>
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </button>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="field">
              <label>Default Editor Mode</label>
              <select
                className="select"
                value={settings.defaultEditorViewMode}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultEditorViewMode: e.target.value as DefaultEditorViewMode
                  })
                }
              >
                <option value="edit">Write (3-column)</option>
                <option value="split">Split (Live Preview)</option>
                <option value="full_document">Full Paper</option>
              </select>
            </div>

            <div className="field">
              <label>Editor Font Size</label>
              <select
                className="select"
                value={settings.editorFontSize}
                onChange={(e) =>
                  onUpdateSettings({
                    editorFontSize: Number(e.target.value) as AppSettings['editorFontSize']
                  })
                }
              >
                <option value={14}>14 px (Compact)</option>
                <option value={15}>15 px (Default)</option>
                <option value={16}>16 px (Comfortable)</option>
                <option value={18}>18 px (Large)</option>
              </select>
            </div>
          </div>

          <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={settings.showWordCount}
              onChange={(e) => onUpdateSettings({ showWordCount: e.target.checked })}
            />
            Show live word and character count in the Editor footer
          </label>
        </div>

        {/* Academic Norm & Citations */}
        <div className="card stack" style={{ background: 'var(--bg-page)', gap: 12 }}>
          <strong style={{ fontSize: 13 }}>Academic Norms & Citations</strong>

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="field">
              <label>Default Citation Style (CSL)</label>
              <select
                className="select"
                value={settings.defaultCitationStyle}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultCitationStyle: e.target.value as CitationStyle
                  })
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
              <label>Default Citation Placement</label>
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
          </div>
        </div>

        {/* Workspace & Onboarding */}
        <div className="card stack" style={{ background: 'var(--bg-page)', gap: 10 }}>
          <strong style={{ fontSize: 13 }}>Workspace & Setup</strong>

          {isDesktop && (
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>Desktop Workspace Folder</div>
                {workspacePath && (
                  <div
                    className="topbar-meta mono"
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {workspacePath}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => openDesktopWorkspaceFolder()}
              >
                <FolderOpen size={14} />
                Open Folder
              </button>
            </div>
          )}

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onClose();
                onOpenOnboarding();
              }}
            >
              <Sparkles size={14} />
              Open Initial Setup Wizard
            </button>

            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onResetSettings}
              title="Restore default settings"
            >
              <RotateCcw size={13} />
              Reset Defaults
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
