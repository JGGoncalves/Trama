import { useEffect, useMemo, useState } from 'react';
import { Command, X } from 'lucide-react';

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  commands: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel stack" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Command size={16} />
            <strong>Command Palette</strong>
          </div>
          <button
            className="btn btn-sm btn-ghost"
            aria-label="Close command palette"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <input
          className="input"
          autoFocus
          placeholder="Search commands, views, or actions..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="stack" style={{ maxHeight: 280, overflowY: 'auto', gap: 6 }}>
          {filtered.map((cmd) => (
            <button
              key={cmd.id}
              className="card"
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                padding: 10,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
              onClick={() => {
                cmd.onSelect();
                onClose();
              }}
            >
              <span>{cmd.label}</span>
              <span className="badge">{cmd.category}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <span className="topbar-meta">No matching commands.</span>
          )}
        </div>
      </div>
    </div>
  );
}
