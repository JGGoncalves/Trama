import { useEffect } from 'react';
import { HelpCircle, X } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUT_ROWS: Array<[string, string]> = [
  ['⌘K / Ctrl+K', 'Open Command Palette & Project Search'],
  ['⌘, / Ctrl+,', 'Open General Settings'],
  ['⌘F / Ctrl+F', 'Find & Replace inside the Editor'],
  ['⌘Z / ⌘⇧Z', 'Undo / Redo inside the Editor'],
  ['[ or @', 'Inline autocomplete for Notes & References'],
  ['⌘V / Drag & Drop', 'Paste or drop an image as a Figure (trama-asset://)'],
  ['$...$ / $$...$$', 'Inline or Display LaTeX equations'],
  ['[^1] / [^1]: ...', 'Academic footnote & explanation'],
  ['[@fig:1] / [@tbl:1]', 'Dynamic Figure or Table cross-reference'],
  ['Esc', 'Close active modal or exit PDF Fullscreen']
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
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
        style={{ width: 'min(540px, 100%)', gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <HelpCircle size={18} />
            <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>
              Shortcuts & Academic Syntax
            </h3>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label="Close shortcuts"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="stack" style={{ gap: 6 }}>
          {SHORTCUT_ROWS.map(([keys, desc]) => (
            <div
              key={keys}
              className="card row"
              style={{
                justifyContent: 'space-between',
                padding: '8px 12px',
                background: 'var(--bg-page)'
              }}
            >
              <span className="mono" style={{ fontWeight: 600 }}>
                {keys}
              </span>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
