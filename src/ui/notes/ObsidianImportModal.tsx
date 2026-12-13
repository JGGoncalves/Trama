import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { FileUp, X } from 'lucide-react';
import type { Reference } from '../../domain/entities/types';
import {
  previewObsidianImport,
  type ObsidianImportResult,
  type ObsidianMarkdownFile
} from '../../domain/import/obsidianImporter';

interface ObsidianImportModalProps {
  references: Reference[];
  onClose: () => void;
  onImport: (files: ObsidianMarkdownFile[]) => Promise<ObsidianImportResult>;
}

export function ObsidianImportModal({
  references,
  onClose,
  onImport
}: ObsidianImportModalProps) {
  const [files, setFiles] = useState<ObsidianMarkdownFile[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [ignoreDailyNotes, setIgnoreDailyNotes] = useState(true);
  const [excludedFoldersRaw, setExcludedFoldersRaw] = useState('Daily, Templates, Personal');
  const [requiredTag, setRequiredTag] = useState('');
  const [deselectedPaths, setDeselectedPaths] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<ObsidianImportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const allCandidates = useMemo(() => {
    const list: ObsidianMarkdownFile[] = [...files];
    if (pastedText.trim()) {
      list.push({
        fileName: 'pasted-note.md',
        relativePath: 'pasted-note.md',
        content: pastedText
      });
    }
    return list;
  }, [files, pastedText]);

  const previewItems = useMemo(
    () =>
      previewObsidianImport(allCandidates, references, {
        ignoreDailyNotes,
        excludedFolders: excludedFoldersRaw.split(',').map((s) => s.trim()),
        requiredTag: requiredTag.trim() || undefined
      }),
    [allCandidates, references, ignoreDailyNotes, excludedFoldersRaw, requiredTag]
  );

  const selectedFiles = useMemo(() => {
    const allowedPaths = new Set(
      previewItems
        .filter((item) => item.selectedByDefault && !deselectedPaths.has(item.relativePath))
        .map((item) => item.relativePath)
    );
    return allCandidates.filter((f) => allowedPaths.has(f.relativePath ?? f.fileName));
  }, [allCandidates, previewItems, deselectedPaths]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []).filter((f) =>
      f.name.toLowerCase().endsWith('.md')
    );
    e.target.value = '';
    const loaded: ObsidianMarkdownFile[] = await Promise.all(
      selected.map(async (f) => ({
        fileName: f.name,
        relativePath: f.webkitRelativePath || f.name,
        content: await f.text()
      }))
    );
    setFiles(loaded);
    setDeselectedPaths(new Set());
    setResult(null);
    setErrorMsg(null);
  }

  function toggleItem(relPath: string) {
    setDeselectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) next.delete(relPath);
      else next.add(relPath);
      return next;
    });
  }

  async function handleRunImport() {
    if (selectedFiles.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await onImport(selectedFiles);
      setResult(res);
      if (res.importedCards.length > 0) {
        setFiles([]);
        setPastedText('');
        setDeselectedPaths(new Set());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import Markdown notes.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel stack" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>
            Import Markdown Notes
          </h3>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
          Select <span className="mono">.md</span> files from your vault. YAML frontmatter,{' '}
          <span className="mono">#tags</span>, and <span className="mono">[[wikilinks]]</span> are
          mapped into standalone Trama notes.
        </p>

        <input
          type="file"
          accept=".md,text/markdown"
          multiple
          onChange={handleFileChange}
          className="input"
        />

        <div className="grid-2">
          <div className="field">
            <label>Exclude folders (comma-separated)</label>
            <input
              className="input"
              value={excludedFoldersRaw}
              onChange={(e) => setExcludedFoldersRaw(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Require #tag (optional)</label>
            <input
              className="input"
              placeholder="e.g., research"
              value={requiredTag}
              onChange={(e) => setRequiredTag(e.target.value)}
            />
          </div>
        </div>

        <label className="row" style={{ gap: 6, fontSize: 13, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={ignoreDailyNotes}
            onChange={(e) => setIgnoreDailyNotes(e.target.checked)}
          />
          Ignore daily notes (YYYY-MM-DD.md)
        </label>

        {previewItems.length > 0 && (
          <div className="stack" style={{ maxHeight: 190, overflowY: 'auto', gap: 6 }}>
            <span className="topbar-meta">
              {selectedFiles.length} of {previewItems.length} note(s) selected
            </span>
            {previewItems.map((item, idx) => {
              const checked =
                item.selectedByDefault && !deselectedPaths.has(item.relativePath);
              return (
                <label
                  key={`${item.relativePath}:${idx}`}
                  className="card"
                  style={{
                    padding: 8,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    cursor: item.selectedByDefault ? 'pointer' : 'not-allowed',
                    opacity: item.selectedByDefault ? 1 : 0.55
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={!item.selectedByDefault}
                    checked={checked}
                    onChange={() => toggleItem(item.relativePath)}
                  />
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 13 }}>{item.relativePath}</strong>
                      <span className="badge">
                        {item.skipReason ?? item.matchedReferenceLabel}
                      </span>
                    </div>
                    {item.excerpt && <span className="topbar-meta">{item.excerpt}</span>}
                  </div>
                </label>
              );
            })}
          </div>
        )}

        <textarea
          className="textarea mono"
          style={{ minHeight: 68 }}
          placeholder={`Or paste a Markdown note here...\n---\nsource: ahrens2022smart\npage: p. 42\n---`}
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
        />

        {errorMsg && <div className="alert alert-error">{errorMsg}</div>}

        {result && (
          <div className="alert alert-warning">
            Imported {result.importedCards.length} note(s) and created{' '}
            {result.createdReferences.length} reference(s).
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || selectedFiles.length === 0}
            onClick={handleRunImport}
          >
            <FileUp size={15} />
            {busy ? 'Importing...' : `Import (${selectedFiles.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
