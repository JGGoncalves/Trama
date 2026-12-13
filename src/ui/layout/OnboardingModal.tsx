import { useEffect, useState } from 'react';
import { BookOpen, FileUp, FolderOpen, FolderPlus, Moon, Sun, X } from 'lucide-react';
import { TramaLogo } from './TramaLogo';
import {
  getDesktopWorkspacePath,
  isTauriDesktop,
  openDesktopWorkspaceFolder,
  pickDesktopWorkspaceFolder
} from '../../data/adapters/desktopBridge';
import type { ProjectTemplateKind } from '../../domain/entities/types';

interface OnboardingModalProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onCreateProject: (title: string, template: ProjectTemplateKind) => Promise<void>;
  onStartWithSample: (title?: string) => Promise<void> | void;
  onOpenObsidianImport: () => void;
  onWorkspaceFolderChanged?: () => Promise<void> | void;
  onClose: () => void;
}

export function OnboardingModal({
  theme,
  onToggleTheme,
  onCreateProject,
  onStartWithSample,
  onOpenObsidianImport,
  onWorkspaceFolderChanged,
  onClose
}: OnboardingModalProps) {
  const [projectTitle, setProjectTitle] = useState('');
  const [template, setTemplate] = useState<ProjectTemplateKind>('imrad');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  async function handleCreate() {
    setError(null);
    setCreating(true);
    try {
      await onCreateProject(projectTitle.trim() || 'Untitled Research Paper', template);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-panel stack"
        style={{ width: 'min(640px, 100%)', gap: 16 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div className="row" style={{ gap: 12 }}>
            <TramaLogo size={40} />
            <div>
              <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Welcome to Trama</h2>
              <span className="topbar-meta">
                Local-first academic research, atomic notes, and structured writing.
              </span>
            </div>
          </div>

          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onToggleTheme}
              title="Toggle Light / Dark theme"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onClose}
              aria-label="Close setup"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {isDesktop && (
          <div
            className="card row"
            style={{ justifyContent: 'space-between', background: 'var(--bg-page)', padding: 10 }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 12.5 }}>Local Workspace Folder</strong>
              {workspacePath && (
                <div
                  className="topbar-meta mono"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {workspacePath}
                </div>
              )}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  const chosen = await pickDesktopWorkspaceFolder();
                  if (chosen) {
                    setWorkspacePath(chosen);
                    await onWorkspaceFolderChanged?.();
                  }
                }}
              >
                Change
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => openDesktopWorkspaceFolder()}
              >
                <FolderOpen size={14} />
                Open
              </button>
            </div>
          </div>
        )}

        {/* Option 1: Create a new research project */}
        {error && <div className="alert alert-error">{error}</div>}

        <div
          className="card stack"
          style={{ background: 'var(--bg-page)', borderColor: 'var(--accent)', gap: 10 }}
        >
          <div className="row" style={{ gap: 8 }}>
            <FolderPlus size={16} color="var(--accent-hover)" />
            <strong style={{ fontSize: 14 }}>Create New Research Project</strong>
          </div>
          <div className="grid-2" style={{ gap: 10 }}>
            <input
              className="input"
              placeholder="Manuscript title (e.g., AI in Literature Reviews)"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
            />
            <select
              className="select"
              value={template}
              onChange={(e) => setTemplate(e.target.value as ProjectTemplateKind)}
            >
              <option value="imrad">Scientific Article (IMRaD)</option>
              <option value="tcc">Thesis / Monograph</option>
              <option value="revisao_sistematica">Systematic Review</option>
              <option value="projeto_pesquisa">Research Proposal</option>
            </select>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={creating}
              onClick={handleCreate}
            >
              {creating ? 'Creating...' : 'Create & Start Writing'}
            </button>
          </div>
        </div>

        {/* Option 2 & 3: Import Obsidian or Explore Sample */}
        <div className="grid-2" style={{ gap: 12 }}>
          <button
            type="button"
            className="card stack"
            style={{ textAlign: 'left', cursor: 'pointer', gap: 6 }}
            onClick={() => {
              onOpenObsidianImport();
              onClose();
            }}
          >
            <div className="row" style={{ gap: 8 }}>
              <FileUp size={16} />
              <strong style={{ fontSize: 13.5 }}>Import Obsidian Vault</strong>
            </div>
            <span className="topbar-meta">
              Bring existing Markdown atomic notes and YAML frontmatter into Trama.
            </span>
          </button>

          <button
            type="button"
            className="card stack"
            style={{ textAlign: 'left', cursor: 'pointer', gap: 6 }}
            onClick={async () => {
              setError(null);
              try {
                await onStartWithSample(projectTitle.trim() || undefined);
                onClose();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to load sample project.');
              }
            }}
          >
            <div className="row" style={{ gap: 8 }}>
              <BookOpen size={16} />
              <strong style={{ fontSize: 13.5 }}>Load Sample Project (Optional)</strong>
            </div>
            <span className="topbar-meta">
              Loads an open-access paper (arXiv) with sample notes, graph links, and citations.
            </span>
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <div
          className="card stack"
          style={{ background: 'var(--bg-page)', padding: '10px 12px', gap: 6 }}
        >
          <strong style={{ fontSize: 12.5 }}>Quick-Start Guide</strong>
          <div className="grid-2" style={{ gap: 8, fontSize: 12 }}>
            <div>
              <strong>1. Library:</strong> Add or discover open-access papers and download PDFs.
            </div>
            <div>
              <strong>2. PDF Reader:</strong> Highlight passages to classify quotes or paraphrases.
            </div>
            <div>
              <strong>3. Atomic Notes:</strong> Refine ideas, add observations, and view Synthesis Matrix.
            </div>
            <div>
              <strong>4. Editor:</strong> Type <code>[@</code> to cite inline and export to APA/ABNT/IEEE.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
